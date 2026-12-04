"""Ticket lifecycle state machine & Authority Node business logic."""

from __future__ import annotations

import json
import secrets
import shutil
import sqlite3
import uuid
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Optional

from fastapi import HTTPException, UploadFile, status

from app.config import Settings
from app.db import Database, parse_iso, utc_iso, utc_now
from app.models import (
    EXTERNAL_DEPARTMENTS,
    REPORTER_STATUS_LABELS,
    SUGGESTED_DEPARTMENTS,
    ActorRole,
    AuthUser,
    CloseReason,
    CoreTicketCreate,
    Department,
    DeptDispatchStatus,
    DispatchLabel,
    ExternalHandoff112Request,
    FallbackStage,
    FeedbackChoice,
    FeedbackRequest,
    Priority,
    ProblemType,
    Severity,
    TicketAckResponse,
    TicketStatus,
    TicketTrackingView,
    VolunteerStatus,
)
from app.services.assignment import find_nearest_free_volunteer
from app.services.notifications import NotificationService
from app.services.realtime import RealtimeHub
from app.services.triage import evaluate_triage
from app.services.war_room import WarRoomService


class TicketService:
    """Orchestrates ticket ingestion, triage, assignment, verification, dispatch, resolution, and closing."""

    def __init__(
        self,
        db: Database,
        settings: Settings,
        notifications: NotificationService,
        war_room: WarRoomService,
        realtime: RealtimeHub,
    ) -> None:
        self.db = db
        self.settings = settings
        self.notifications = notifications
        self.war_room = war_room
        self.realtime = realtime

    def _get_ticket_row(self, conn: sqlite3.Connection, ticket_id: str) -> sqlite3.Row:
        row = conn.execute("SELECT * FROM tickets WHERE id = ?", (ticket_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ticket not found")
        return row

    def _serialize_ticket(
        self,
        row: sqlite3.Row,
        *,
        viewer: Optional[AuthUser] = None,
    ) -> dict[str, Any]:
        """Serialize a ticket row with role-based privacy for contact_ref."""
        can_see_contact = False
        if viewer:
            if viewer.role == ActorRole.COMMANDER:
                can_see_contact = True
            elif viewer.role == ActorRole.VOLUNTEER and row["assigned_to"] == viewer.actor_id:
                can_see_contact = True

        return {
            "id": row["id"],
            "status": row["status"],
            "priority": row["priority"],
            "priority_score": row["priority_score"],
            "critical": bool(row["critical"]),
            "type": row["type"],
            "severity": row["severity"],
            "zone": row["zone"],
            "landmark": row["landmark"],
            "description": row["description"],
            "source": row["source"],
            "assigned_to": row["assigned_to"],
            "solved_by": row["solved_by"],
            "departments": json.loads(row["departments_json"]),
            "external_departments": json.loads(row["external_departments_json"]),
            "dept_status": json.loads(row["dept_status_json"]),
            "duplicate_of": row["duplicate_of"],
            "possible_duplicates": json.loads(row["possible_duplicates_json"]),
            "level": row["level"],
            "reopen_count": row["reopen_count"],
            "miss_count": row["miss_count"],
            "ts_device": row["ts_device"],
            "ts_authority": row["ts_authority"],
            "ts_accepted": row["ts_accepted"],
            "ts_resolved": row["ts_resolved"],
            "ts_awaiting_review": row["ts_awaiting_review"],
            "ts_closed": row["ts_closed"],
            "close_reason": row["close_reason"],
            "resolution_notes": row["resolution_notes"],
            "time_taken_seconds": row["time_taken_seconds"],
            "time_on_site_seconds": row["time_on_site_seconds"],
            "attachment_refs": json.loads(row["attachment_refs_json"]),
            "contact_ref": row["contact_ref"] if can_see_contact else None,
            "has_contact": bool(row["contact_ref"]),
            "feedback_choice": row["feedback_choice"],
            "feedback_comment": row["feedback_comment"],
            "needs_attention": bool(row["needs_attention"]),
            "locked": bool(row["locked"]),
            "received_late": bool(row["received_late"]),
            "deadlines": {
                "t_accept": row["t_accept_deadline"],
                "t_verify": row["t_verify_deadline"],
                "t_dept": row["t_dept_deadline"],
                "t_feedback": row["t_feedback_deadline"],
                "t_review": row["t_review_deadline"],
            },
        }

    def ingest_ticket(
        self,
        req: CoreTicketCreate,
        *,
        actor_id: Optional[str] = None,
        actor_role: ActorRole = ActorRole.REPORTER,
    ) -> TicketAckResponse:
        """Receive core ticket packet -> REPORTED -> auto-triage (TRIAGED) -> assign (ASSIGNED)."""
        ticket_id = req.id or f"tk_{secrets.token_hex(16)}"
        packet_id = req.packet_id or f"pkt_{secrets.token_hex(12)}"
        now_dt = utc_now()
        now_iso = utc_iso(now_dt)

        dev_dt = parse_iso(req.ts_device) if req.ts_device else now_dt
        if dev_dt is None:
            dev_dt = now_dt
        dev_iso = utc_iso(dev_dt)
        received_late = (now_dt - dev_dt).total_seconds() > self.settings.received_late_threshold_seconds

        # Shorten description if needed to keep core packet lightweight
        description = req.description.strip()[: self.settings.core_description_max_chars]

        with self.db.connection() as conn:
            # Verify zone exists
            zone_row = conn.execute("SELECT id FROM zones WHERE id = ?", (req.zone,)).fetchone()
            if not zone_row:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Unknown zone '{req.zone}'",
                )

            # Idempotency check by ticket id or packet_id (Section 11)
            existing = conn.execute(
                "SELECT * FROM tickets WHERE id = ? OR packet_id = ?",
                (ticket_id, packet_id),
            ).fetchone()
            if existing:
                wr = conn.execute(
                    "SELECT room_id FROM war_rooms WHERE ticket_id = ?",
                    (existing["id"],),
                ).fetchone()
                return TicketAckResponse(
                    ack=True,
                    duplicate_packet=True,
                    ticket_id=existing["id"],
                    status=TicketStatus(existing["status"]),
                    priority=Priority(existing["priority"]),
                    priority_score=existing["priority_score"],
                    critical=bool(existing["critical"]),
                    level=existing["level"],
                    assigned_to=existing["assigned_to"],
                    war_room_id=wr["room_id"] if wr else None,
                    possible_duplicates=json.loads(existing["possible_duplicates_json"]),
                    ts_authority=existing["ts_authority"],
                    received_late=bool(existing["received_late"]),
                    reporter_message=REPORTER_STATUS_LABELS[TicketStatus(existing["status"])],
                )

            # 1. REPORTED
            conn.execute(
                """
                INSERT INTO tickets (
                    id, status, priority, priority_score, critical,
                    type, severity, zone, landmark, description, source,
                    level, ts_device, ts_authority, packet_id, signature, received_late
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    ticket_id,
                    TicketStatus.REPORTED.value,
                    Priority.P3.value,
                    0,
                    0,
                    req.type.value,
                    req.severity.value,
                    req.zone,
                    req.landmark.strip(),
                    description,
                    req.source.value,
                    0,
                    dev_iso,
                    now_iso,
                    packet_id,
                    req.signature,
                    1 if received_late else 0,
                ),
            )
            self.db.append_event(
                conn,
                ticket_id=ticket_id,
                action="REPORT",
                actor_id=actor_id or "reporter_anon",
                actor_role=actor_role.value,
                from_state=TicketStatus.DRAFT_LOCAL.value,
                to_state=TicketStatus.REPORTED.value,
                level=0,
                channel=req.source.value,
                packet_id=packet_id,
                ts_device=dev_iso,
                ts_authority=now_iso,
                received_late=received_late,
                payload={"zone": req.zone, "type": req.type.value, "severity": req.severity.value},
            )

            # 2. TRIAGED (immediate deterministic auto-triage)
            triage = evaluate_triage(
                conn,
                ticket_id=ticket_id,
                problem_type=req.type,
                severity=req.severity,
                zone=req.zone,
                ts_authority_iso=now_iso,
                duplicate_window_seconds=self.settings.duplicate_window_seconds,
            )

            level = 2 if triage.critical else 0
            t_verify_deadline = (
                utc_iso(now_dt + timedelta(seconds=self.settings.t_verify_seconds["P1"]))
                if triage.critical
                else None
            )

            conn.execute(
                """
                UPDATE tickets
                SET status = ?, priority = ?, priority_score = ?, critical = ?,
                    possible_duplicates_json = ?, level = ?, t_verify_deadline = ?
                WHERE id = ?
                """,
                (
                    TicketStatus.TRIAGED.value,
                    triage.priority.value,
                    triage.score,
                    1 if triage.critical else 0,
                    json.dumps(triage.possible_duplicates),
                    level,
                    t_verify_deadline,
                    ticket_id,
                ),
            )
            self.db.append_event(
                conn,
                ticket_id=ticket_id,
                action="TRIAGE",
                actor_id="authority_triage",
                actor_role=ActorRole.SYSTEM.value,
                from_state=TicketStatus.REPORTED.value,
                to_state=TicketStatus.TRIAGED.value,
                level=level,
                ts_authority=now_iso,
                payload={
                    "priority": triage.priority.value,
                    "score": triage.score,
                    "breakdown": triage.breakdown,
                    "critical": triage.critical,
                    "possible_duplicates": triage.possible_duplicates,
                },
            )

            # Also link back-reference on existing candidates so commanders see both sides
            for cand_id in triage.possible_duplicates:
                cand_row = conn.execute(
                    "SELECT possible_duplicates_json FROM tickets WHERE id = ?",
                    (cand_id,),
                ).fetchone()
                if cand_row:
                    existing_dups = set(json.loads(cand_row["possible_duplicates_json"]))
                    existing_dups.add(ticket_id)
                    conn.execute(
                        "UPDATE tickets SET possible_duplicates_json = ? WHERE id = ?",
                        (json.dumps(sorted(existing_dups)), cand_id),
                    )

            war_room_id: Optional[str] = None
            if triage.critical:
                # Alert commanders immediately at L2 and open War Room automatically
                self.notifications.create(
                    conn,
                    ticket_id=ticket_id,
                    target_role=ActorRole.COMMANDER.value,
                    channel="IN_APP",
                    title=f"CRITICAL P1: {req.type.value} in {req.zone}",
                    body=f"Score {triage.score}. Fast-path verification ready; War Room opened.",
                    metadata={"priority": "P1", "zone": req.zone, "level": 2},
                )
                room = self.war_room.ensure_open(
                    conn,
                    ticket_id=ticket_id,
                    opened_by="authority_triage",
                    actor_role=ActorRole.SYSTEM.value,
                    reason="Auto-opened for critical P1 ticket",
                )
                war_room_id = room["room_id"]

            # 3. ASSIGNED (nearest free volunteer)
            assigned_to = self._assign_nearest_volunteer(conn, ticket_id=ticket_id, now_dt=now_dt)
            updated = conn.execute("SELECT * FROM tickets WHERE id = ?", (ticket_id,)).fetchone()

            serialized = self._serialize_ticket(updated)
            self.realtime.fire_and_forget(
                self.realtime.broadcast_dashboard("TICKET_CREATED", serialized)
            )

            return TicketAckResponse(
                ack=True,
                duplicate_packet=False,
                ticket_id=ticket_id,
                status=TicketStatus(updated["status"]),
                priority=Priority(updated["priority"]),
                priority_score=updated["priority_score"],
                critical=bool(updated["critical"]),
                level=updated["level"],
                assigned_to=assigned_to,
                war_room_id=war_room_id,
                possible_duplicates=triage.possible_duplicates,
                ts_authority=now_iso,
                received_late=received_late,
                reporter_message=REPORTER_STATUS_LABELS[TicketStatus(updated["status"])],
            )

    def _assign_nearest_volunteer(
        self,
        conn: sqlite3.Connection,
        *,
        ticket_id: str,
        now_dt: datetime,
        exclude_ids: Optional[set[str]] = None,
    ) -> Optional[str]:
        row = self._get_ticket_row(conn, ticket_id)
        if row["status"] == TicketStatus.CLOSED.value:
            return None

        vol = find_nearest_free_volunteer(
            conn,
            ticket_zone=row["zone"],
            exclude_volunteer_ids=exclude_ids,
        )
        if not vol:
            self.notifications.create(
                conn,
                ticket_id=ticket_id,
                target_role=ActorRole.COMMANDER.value,
                channel="IN_APP",
                title=f"No free volunteer for {ticket_id}",
                body=f"Zone {row['zone']} ({row['priority']}) waiting for next free volunteer.",
                metadata={"zone": row["zone"], "priority": row["priority"]},
            )
            return None

        now_iso = utc_iso(now_dt)
        priority = row["priority"]
        accept_secs = self.settings.t_accept_seconds[priority]
        t_accept_deadline = utc_iso(now_dt + timedelta(seconds=accept_secs))

        attempted = json.loads(row["attempted_volunteers_json"])
        if vol["id"] not in attempted:
            attempted.append(vol["id"])

        current_status = TicketStatus(row["status"])
        # Preserve advanced state if P1 already verified on critical fast path
        if current_status in {TicketStatus.TRIAGED, TicketStatus.ASSIGNED, TicketStatus.REOPENED}:
            next_status = TicketStatus.ASSIGNED.value
        else:
            next_status = current_status.value

        conn.execute(
            """
            UPDATE tickets
            SET status = ?, assigned_to = ?, attempted_volunteers_json = ?, t_accept_deadline = ?
            WHERE id = ?
            """,
            (next_status, vol["id"], json.dumps(attempted), t_accept_deadline, ticket_id),
        )
        self.db.append_event(
            conn,
            ticket_id=ticket_id,
            action="ASSIGN",
            actor_id="authority_assignment",
            actor_role=ActorRole.SYSTEM.value,
            from_state=current_status.value,
            to_state=next_status,
            level=row["level"],
            ts_authority=now_iso,
            payload={
                "volunteer_id": vol["id"],
                "volunteer_name": vol["name"],
                "volunteer_zone": vol["zone"],
                "zone_distance": vol["distance"],
                "t_accept_deadline": t_accept_deadline,
            },
        )
        self.notifications.create(
            conn,
            ticket_id=ticket_id,
            target_role=ActorRole.VOLUNTEER.value,
            target_actor_id=vol["id"],
            channel="IN_APP",
            title=f"Assigned {priority} {row['type']} in {row['zone']}",
            body=f"Landmark: {row['landmark'] or 'N/A'}. Accept within {accept_secs}s.",
            metadata={"ticket_id": ticket_id, "deadline": t_accept_deadline},
        )
        return vol["id"]

    def try_assign_waiting_tickets(self) -> int:
        """Assign any unassigned active tickets when a volunteer becomes FREE."""
        assigned_count = 0
        now_dt = utc_now()
        with self.db.connection() as conn:
            waiting = conn.execute(
                """
                SELECT id FROM tickets
                WHERE assigned_to IS NULL
                  AND duplicate_of IS NULL
                  AND status IN (?, ?, ?)
                ORDER BY critical DESC, priority_score DESC, ts_authority ASC
                """,
                (
                    TicketStatus.TRIAGED.value,
                    TicketStatus.ASSIGNED.value,
                    TicketStatus.REOPENED.value,
                ),
            ).fetchall()
            for row in waiting:
                if self._assign_nearest_volunteer(conn, ticket_id=row["id"], now_dt=now_dt):
                    assigned_count += 1
        return assigned_count

    def accept_ticket(self, ticket_id: str, *, actor: AuthUser) -> dict[str, Any]:
        now_dt = utc_now()
        now_iso = utc_iso(now_dt)
        with self.db.connection() as conn:
            row = self._get_ticket_row(conn, ticket_id)
            if row["locked"]:
                raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Ticket is closed and locked")
            if row["assigned_to"] != actor.actor_id and actor.role != ActorRole.COMMANDER:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not assigned to this ticket")

            current = TicketStatus(row["status"])
            if current not in {TicketStatus.ASSIGNED, TicketStatus.TRIAGED}:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"Cannot accept ticket in state {current.value}",
                )

            # Start T_VERIFY for P2/P3 (P1 started at TRIAGED)
            t_verify_deadline = row["t_verify_deadline"]
            if not t_verify_deadline:
                verify_secs = self.settings.t_verify_seconds[row["priority"]]
                t_verify_deadline = utc_iso(now_dt + timedelta(seconds=verify_secs))

            conn.execute(
                """
                UPDATE tickets
                SET status = ?, ts_accepted = ?, t_accept_deadline = NULL, t_verify_deadline = ?
                WHERE id = ?
                """,
                (TicketStatus.ACCEPTED.value, now_iso, t_verify_deadline, ticket_id),
            )
            if row["assigned_to"]:
                conn.execute(
                    "UPDATE volunteers SET status = ?, updated_at = ? WHERE id = ?",
                    (VolunteerStatus.BUSY.value, now_iso, row["assigned_to"]),
                )

            self.db.append_event(
                conn,
                ticket_id=ticket_id,
                action="ACCEPT",
                actor_id=actor.actor_id,
                actor_role=actor.role.value,
                from_state=current.value,
                to_state=TicketStatus.ACCEPTED.value,
                level=row["level"],
                ts_authority=now_iso,
            )
            updated = self._get_ticket_row(conn, ticket_id)
            result = self._serialize_ticket(updated, viewer=actor)
            self.realtime.fire_and_forget(self.realtime.broadcast_dashboard("TICKET_UPDATED", result))
            return result

    def decline_ticket(self, ticket_id: str, *, actor: AuthUser, reason: str) -> dict[str, Any]:
        now_dt = utc_now()
        now_iso = utc_iso(now_dt)
        with self.db.connection() as conn:
            row = self._get_ticket_row(conn, ticket_id)
            if row["assigned_to"] != actor.actor_id and actor.role != ActorRole.COMMANDER:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not assigned to this ticket")
            if TicketStatus(row["status"]) != TicketStatus.ASSIGNED:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Ticket can only be declined while ASSIGNED",
                )

            attempted = set(json.loads(row["attempted_volunteers_json"]))
            if row["assigned_to"]:
                attempted.add(row["assigned_to"])

            miss_count = int(row["miss_count"]) + 1
            level = int(row["level"])
            if miss_count % 2 == 0 and level < 3:
                level += 1

            conn.execute(
                """
                UPDATE tickets
                SET assigned_to = NULL, miss_count = ?, level = ?,
                    attempted_volunteers_json = ?, t_accept_deadline = NULL
                WHERE id = ?
                """,
                (miss_count, level, json.dumps(sorted(attempted)), ticket_id),
            )
            self.db.append_event(
                conn,
                ticket_id=ticket_id,
                action="DECLINE",
                actor_id=actor.actor_id,
                actor_role=actor.role.value,
                from_state=TicketStatus.ASSIGNED.value,
                to_state=TicketStatus.ASSIGNED.value,
                level=level,
                reason=reason,
                ts_authority=now_iso,
                payload={"volunteer_id": actor.actor_id, "miss_count": miss_count},
            )
            self._assign_nearest_volunteer(conn, ticket_id=ticket_id, now_dt=now_dt, exclude_ids=attempted)
            updated = self._get_ticket_row(conn, ticket_id)
            result = self._serialize_ticket(updated, viewer=actor)
            self.realtime.fire_and_forget(self.realtime.broadcast_dashboard("TICKET_UPDATED", result))
            return result

    def add_onsite_note(self, ticket_id: str, *, actor: AuthUser, notes: str) -> dict[str, Any]:
        now_iso = utc_iso()
        with self.db.connection() as conn:
            row = self._get_ticket_row(conn, ticket_id)
            if row["locked"]:
                raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Ticket is closed and locked")
            event = self.db.append_event(
                conn,
                ticket_id=ticket_id,
                action="ON_SITE_NOTE",
                actor_id=actor.actor_id,
                actor_role=actor.role.value,
                from_state=row["status"],
                to_state=row["status"],
                level=row["level"],
                reason=notes,
                ts_authority=now_iso,
            )
            return event

    def verify_ticket(
        self,
        ticket_id: str,
        *,
        actor: AuthUser,
        departments: Optional[list[Department]] = None,
        external_departments: Optional[list[Department]] = None,
        notes: Optional[str] = None,
    ) -> dict[str, Any]:
        now_iso = utc_iso()
        with self.db.connection() as conn:
            row = self._get_ticket_row(conn, ticket_id)
            if row["locked"]:
                raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Ticket is closed and locked")

            current = TicketStatus(row["status"])
            priority = Priority(row["priority"])

            allowed = {TicketStatus.ACCEPTED}
            if priority == Priority.P1:
                # Critical fast path: verify without waiting for volunteer acceptance
                allowed.update({TicketStatus.TRIAGED, TicketStatus.ASSIGNED})

            if current not in allowed:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"Cannot verify ticket in state {current.value} (priority {priority.value})",
                )

            picked = departments or SUGGESTED_DEPARTMENTS[ProblemType(row["type"])]
            if not picked:
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="At least one department is required")

            ext_set = (
                {d.value for d in external_departments}
                if external_departments is not None
                else {d.value for d in picked if d in EXTERNAL_DEPARTMENTS}
            )
            dept_status = {
                d.value: {
                    "status": DeptDispatchStatus.PENDING.value,
                    "external": d.value in ext_set,
                    "label": None,
                    "fallback_stage": FallbackStage.IN_APP.value,
                    "message": None,
                    "updated_at": now_iso,
                }
                for d in picked
            }

            conn.execute(
                """
                UPDATE tickets
                SET status = ?, departments_json = ?, external_departments_json = ?,
                    dept_status_json = ?, t_verify_deadline = NULL
                WHERE id = ?
                """,
                (
                    TicketStatus.VERIFIED.value,
                    json.dumps([d.value for d in picked]),
                    json.dumps(sorted(ext_set)),
                    json.dumps(dept_status),
                    ticket_id,
                ),
            )
            self.db.append_event(
                conn,
                ticket_id=ticket_id,
                action="VERIFY",
                actor_id=actor.actor_id,
                actor_role=actor.role.value,
                from_state=current.value,
                to_state=TicketStatus.VERIFIED.value,
                level=row["level"],
                reason=notes,
                ts_authority=now_iso,
                payload={"departments": [d.value for d in picked], "external": sorted(ext_set)},
            )
            updated = self._get_ticket_row(conn, ticket_id)
            result = self._serialize_ticket(updated, viewer=actor)
            self.realtime.fire_and_forget(self.realtime.broadcast_dashboard("TICKET_UPDATED", result))
            return result

    def dispatch_ticket(
        self,
        ticket_id: str,
        *,
        actor: AuthUser,
        mode: DispatchLabel = DispatchLabel.DEMO,
        notes: Optional[str] = None,
    ) -> dict[str, Any]:
        now_dt = utc_now()
        now_iso = utc_iso(now_dt)
        with self.db.connection() as conn:
            row = self._get_ticket_row(conn, ticket_id)
            current = TicketStatus(row["status"])
            if current != TicketStatus.VERIFIED:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"Ticket must be VERIFIED before dispatch (currently {current.value})",
                )

            dept_status = json.loads(row["dept_status_json"])
            for dept_name, entry in dept_status.items():
                is_external = entry.get("external", dept_name in {d.value for d in EXTERNAL_DEPARTMENTS})
                entry["status"] = DeptDispatchStatus.REQUEST_SENT.value
                entry["label"] = mode.value
                entry["updated_at"] = now_iso
                if is_external:
                    # Rule C4: Never claim external police/fire dispatched without confirmation
                    entry["message"] = (
                        f"Request sent to {dept_name.title()} ({mode.value}) — awaiting 112 hand-off/confirmation"
                    )
                else:
                    entry["message"] = f"Request sent to internal {dept_name.title()} ({mode.value})"
                    self.notifications.create(
                        conn,
                        ticket_id=ticket_id,
                        target_role=ActorRole.INTERNAL_DEPT.value,
                        channel="IN_APP",
                        label=mode.value,
                        title=f"Department request: {dept_name} ({row['priority']})",
                        body=f"Zone {row['zone']}: {row['description'] or row['type']}",
                        metadata={"department": dept_name, "ticket_id": ticket_id},
                    )

            t_dept_deadline = utc_iso(now_dt + timedelta(seconds=self.settings.t_dept_seconds[row["priority"]]))
            conn.execute(
                """
                UPDATE tickets
                SET status = ?, dept_status_json = ?, t_dept_deadline = ?
                WHERE id = ?
                """,
                (TicketStatus.DISPATCHED.value, json.dumps(dept_status), t_dept_deadline, ticket_id),
            )
            self.db.append_event(
                conn,
                ticket_id=ticket_id,
                action="DISPATCH",
                actor_id=actor.actor_id,
                actor_role=actor.role.value,
                from_state=TicketStatus.VERIFIED.value,
                to_state=TicketStatus.DISPATCHED.value,
                level=row["level"],
                reason=notes,
                channel=mode.value,
                ts_authority=now_iso,
                payload={"dept_status": dept_status, "t_dept_deadline": t_dept_deadline},
            )
            updated = self._get_ticket_row(conn, ticket_id)
            result = self._serialize_ticket(updated, viewer=actor)
            self.realtime.fire_and_forget(self.realtime.broadcast_dashboard("TICKET_UPDATED", result))
            return result

    def confirm_department(
        self,
        ticket_id: str,
        *,
        department: Department,
        actor: AuthUser,
        label: DispatchLabel = DispatchLabel.MANUAL,
        reference: Optional[str] = None,
        notes: Optional[str] = None,
    ) -> dict[str, Any]:
        now_iso = utc_iso()
        with self.db.connection() as conn:
            row = self._get_ticket_row(conn, ticket_id)
            current = TicketStatus(row["status"])
            if current not in {TicketStatus.DISPATCHED, TicketStatus.DEPT_CONFIRMED}:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"Cannot confirm department in state {current.value}",
                )

            dept_status = json.loads(row["dept_status_json"])
            if department.value not in dept_status:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail=f"Department {department.value} is not assigned to this ticket",
                )

            dept_status[department.value]["status"] = DeptDispatchStatus.CONFIRMED.value
            dept_status[department.value]["label"] = label.value
            dept_status[department.value]["reference"] = reference
            dept_status[department.value]["updated_at"] = now_iso
            dept_status[department.value]["message"] = (
                f"{department.value.title()}: confirmation logged ({label.value})"
            )

            all_confirmed = all(
                v["status"] == DeptDispatchStatus.CONFIRMED.value for v in dept_status.values()
            )
            next_status = TicketStatus.DEPT_CONFIRMED.value if all_confirmed else current.value
            t_dept_deadline = None if all_confirmed else row["t_dept_deadline"]

            conn.execute(
                """
                UPDATE tickets
                SET status = ?, dept_status_json = ?, t_dept_deadline = ?
                WHERE id = ?
                """,
                (next_status, json.dumps(dept_status), t_dept_deadline, ticket_id),
            )
            self.db.append_event(
                conn,
                ticket_id=ticket_id,
                action="DEPT_CONFIRM",
                actor_id=actor.actor_id,
                actor_role=actor.role.value,
                from_state=current.value,
                to_state=next_status,
                level=row["level"],
                reason=notes,
                channel=label.value,
                ts_authority=now_iso,
                payload={"department": department.value, "reference": reference, "all_confirmed": all_confirmed},
            )
            updated = self._get_ticket_row(conn, ticket_id)
            result = self._serialize_ticket(updated, viewer=actor)
            self.realtime.fire_and_forget(self.realtime.broadcast_dashboard("TICKET_UPDATED", result))
            return result

    def get_handoff_card(self, ticket_id: str) -> dict[str, Any]:
        """Prefilled 112 hand-off script for commander (Section 8)."""
        with self.db.connection() as conn:
            row = self._get_ticket_row(conn, ticket_id)
            return {
                "ticket_id": row["id"],
                "official_channel": "112",
                "zone": row["zone"],
                "landmark": row["landmark"],
                "problem_type": row["type"],
                "priority": row["priority"],
                "level": row["level"],
                "reported_at": row["ts_authority"],
                "description": row["description"],
                "departments": json.loads(row["departments_json"]),
                "script": (
                    f"Emergency 112 hand-off for EventShield Ticket {row['id']}: "
                    f"{row['priority']} {row['type']} at {row['zone']} "
                    f"({row['landmark'] or 'no landmark'}). Reported at {row['ts_authority']}."
                ),
            }

    def log_external_handoff(
        self,
        ticket_id: str,
        *,
        actor: AuthUser,
        req: ExternalHandoff112Request,
    ) -> dict[str, Any]:
        """Log 112 call by commander (MANUAL) and optionally mark external departments CONFIRMED."""
        now_iso = utc_iso()
        call_time = req.call_time or now_iso
        with self.db.connection() as conn:
            row = self._get_ticket_row(conn, ticket_id)
            if row["locked"]:
                raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Ticket is closed and locked")

            dept_status = json.loads(row["dept_status_json"])
            for dept in req.confirm_departments:
                if dept.value in dept_status:
                    dept_status[dept.value]["status"] = DeptDispatchStatus.CONFIRMED.value
                    dept_status[dept.value]["label"] = DispatchLabel.MANUAL.value
                    dept_status[dept.value]["reference"] = req.reference_number
                    dept_status[dept.value]["updated_at"] = now_iso
                    dept_status[dept.value]["message"] = (
                        f"{dept.value.title()}: 112 call logged by {req.caller} at {call_time} (MANUAL)"
                    )

            current = TicketStatus(row["status"])
            all_confirmed = bool(dept_status) and all(
                v["status"] == DeptDispatchStatus.CONFIRMED.value for v in dept_status.values()
            )
            next_status = (
                TicketStatus.DEPT_CONFIRMED.value
                if current == TicketStatus.DISPATCHED and all_confirmed
                else current.value
            )
            t_dept_deadline = None if next_status == TicketStatus.DEPT_CONFIRMED.value else row["t_dept_deadline"]

            conn.execute(
                """
                UPDATE tickets
                SET status = ?, dept_status_json = ?, t_dept_deadline = ?
                WHERE id = ?
                """,
                (next_status, json.dumps(dept_status), t_dept_deadline, ticket_id),
            )
            self.db.append_event(
                conn,
                ticket_id=ticket_id,
                action="EXTERNAL_HANDOFF",
                actor_id=actor.actor_id,
                actor_role=actor.role.value,
                from_state=current.value,
                to_state=next_status,
                level=row["level"],
                reason=req.outcome,
                channel=DispatchLabel.MANUAL.value,
                ts_authority=now_iso,
                payload={
                    "caller": req.caller,
                    "call_time": call_time,
                    "reference_number": req.reference_number,
                    "outcome": req.outcome,
                    "confirmed_departments": [d.value for d in req.confirm_departments],
                },
            )
            updated = self._get_ticket_row(conn, ticket_id)
            result = self._serialize_ticket(updated, viewer=actor)
            self.realtime.fire_and_forget(self.realtime.broadcast_dashboard("TICKET_UPDATED", result))
            return result

    def resolve_ticket(
        self,
        ticket_id: str,
        *,
        actor: AuthUser,
        notes: str,
        photo_ref: Optional[str] = None,
    ) -> dict[str, Any]:
        """Submit resolution proof -> RESOLVED -> AWAITING_REVIEW (2 min awaiting period)."""
        now_dt = utc_now()
        now_iso = utc_iso(now_dt)
        with self.db.connection() as conn:
            row = self._get_ticket_row(conn, ticket_id)
            if row["locked"]:
                raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Ticket is closed and locked")
            current = TicketStatus(row["status"])
            if current != TicketStatus.DEPT_CONFIRMED:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"Ticket must be DEPT_CONFIRMED before resolution (currently {current.value})",
                )
            if actor.role == ActorRole.VOLUNTEER and row["assigned_to"] != actor.actor_id:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Only the assigned volunteer or a commander can submit resolution proof",
                )

            ts_auth_dt = parse_iso(row["ts_authority"]) or now_dt
            time_taken = round(max(0.0, (now_dt - ts_auth_dt).total_seconds()), 2)
            ts_acc_dt = parse_iso(row["ts_accepted"]) if row["ts_accepted"] else None
            time_on_site = (
                round(max(0.0, (now_dt - ts_acc_dt).total_seconds()), 2) if ts_acc_dt else None
            )

            attachment_refs = json.loads(row["attachment_refs_json"])
            if photo_ref and photo_ref not in attachment_refs:
                attachment_refs.append(photo_ref)

            # Awaiting period = 2 minutes (120 seconds by default)
            t_feedback_deadline = utc_iso(now_dt + timedelta(seconds=self.settings.t_feedback_seconds))
            t_review_deadline = utc_iso(now_dt + timedelta(seconds=self.settings.t_review_seconds))

            # Log RESOLVED milestone first, then enter AWAITING_REVIEW
            self.db.append_event(
                conn,
                ticket_id=ticket_id,
                action="RESOLVE",
                actor_id=actor.actor_id,
                actor_role=actor.role.value,
                from_state=TicketStatus.DEPT_CONFIRMED.value,
                to_state=TicketStatus.RESOLVED.value,
                level=row["level"],
                reason=notes,
                ts_authority=now_iso,
                payload={
                    "photo_ref": photo_ref,
                    "time_taken_seconds": time_taken,
                    "time_on_site_seconds": time_on_site,
                },
            )
            self.db.append_event(
                conn,
                ticket_id=ticket_id,
                action="AWAIT_REVIEW",
                actor_id="authority_workflow",
                actor_role=ActorRole.SYSTEM.value,
                from_state=TicketStatus.RESOLVED.value,
                to_state=TicketStatus.AWAITING_REVIEW.value,
                level=row["level"],
                ts_authority=now_iso,
                payload={
                    "t_feedback_deadline": t_feedback_deadline,
                    "t_review_deadline": t_review_deadline,
                    "awaiting_period_seconds": self.settings.t_feedback_seconds,
                },
            )

            conn.execute(
                """
                UPDATE tickets
                SET status = ?, solved_by = ?, resolution_notes = ?,
                    attachment_refs_json = ?, ts_resolved = ?, ts_awaiting_review = ?,
                    time_taken_seconds = ?, time_on_site_seconds = ?,
                    t_feedback_deadline = ?, t_review_deadline = ?,
                    feedback_none_logged = 0, review_reminded = 0
                WHERE id = ?
                """,
                (
                    TicketStatus.AWAITING_REVIEW.value,
                    actor.actor_id,
                    notes,
                    json.dumps(attachment_refs),
                    now_iso,
                    now_iso,
                    time_taken,
                    time_on_site,
                    t_feedback_deadline,
                    t_review_deadline,
                    ticket_id,
                ),
            )

            # Free the assigned volunteer once resolved
            if row["assigned_to"]:
                conn.execute(
                    "UPDATE volunteers SET status = ?, last_idle_at = ?, updated_at = ? WHERE id = ?",
                    (VolunteerStatus.FREE.value, now_iso, now_iso, row["assigned_to"]),
                )

            updated = self._get_ticket_row(conn, ticket_id)
            result = self._serialize_ticket(updated, viewer=actor)
            self.realtime.fire_and_forget(self.realtime.broadcast_dashboard("TICKET_UPDATED", result))
            freed_vol = row["assigned_to"]

        if freed_vol:
            self.try_assign_waiting_tickets()
        return result

    def submit_feedback(self, ticket_id: str, req: FeedbackRequest) -> dict[str, Any]:
        """Advisory reporter feedback (Rule C2: NEVER changes ticket state)."""
        now_iso = utc_iso()
        with self.db.connection() as conn:
            row = self._get_ticket_row(conn, ticket_id)
            target_id = row["duplicate_of"] or row["id"]
            target = self._get_ticket_row(conn, target_id)

            if TicketStatus(target["status"]) not in {TicketStatus.RESOLVED, TicketStatus.AWAITING_REVIEW}:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Feedback is only accepted while ticket is RESOLVED or AWAITING_REVIEW",
                )

            needs_attention = 1 if req.choice == FeedbackChoice.NO_STILL_NEED_HELP else int(target["needs_attention"])
            conn.execute(
                """
                UPDATE tickets
                SET feedback_choice = ?, feedback_comment = ?,
                    needs_attention = ?, t_feedback_deadline = NULL
                WHERE id = ?
                """,
                (req.choice.value, req.comment, needs_attention, target_id),
            )

            action_map = {
                FeedbackChoice.YES_RESOLVED: "FEEDBACK_YES",
                FeedbackChoice.NO_STILL_NEED_HELP: "FEEDBACK_NO",
                FeedbackChoice.SKIP: "FEEDBACK_SKIP",
            }
            self.db.append_event(
                conn,
                ticket_id=target_id,
                action=action_map[req.choice],
                actor_id="reporter_anon",
                actor_role=ActorRole.REPORTER.value,
                from_state=target["status"],
                to_state=target["status"],
                level=target["level"],
                reason=req.comment,
                ts_authority=now_iso,
                payload={"advisory_only": True, "choice": req.choice.value},
            )
            if req.choice == FeedbackChoice.NO_STILL_NEED_HELP:
                self.notifications.create(
                    conn,
                    ticket_id=target_id,
                    target_role=ActorRole.COMMANDER.value,
                    channel="IN_APP",
                    title=f"NEEDS_ATTENTION: Reporter still needs help on {target_id}",
                    body=req.comment or "Reporter selected 'No, still need help'. Review to re-open or close.",
                    metadata={"ticket_id": target_id, "needs_attention": True},
                )
            return {
                "ticket_id": target_id,
                "choice": req.choice.value,
                "status": target["status"],
                "advisory_only": True,
            }

    def close_ticket(
        self,
        ticket_id: str,
        *,
        actor: AuthUser,
        close_reason: CloseReason,
        reason: Optional[str] = None,
    ) -> dict[str, Any]:
        """Only a commander closes a ticket (Rule C2)."""
        if close_reason == CloseReason.FALSE_ALARM and (not reason or not reason.strip()):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Reason text is required when closing as FALSE_ALARM",
            )
        now_iso = utc_iso()
        with self.db.connection() as conn:
            row = self._get_ticket_row(conn, ticket_id)
            current = TicketStatus(row["status"])
            if current == TicketStatus.CLOSED:
                raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Ticket is already CLOSED")

            if close_reason == CloseReason.RESOLVED and current not in {
                TicketStatus.AWAITING_REVIEW,
                TicketStatus.RESOLVED,
            }:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Ticket must have resolution proof (AWAITING_REVIEW) before closing as RESOLVED",
                )

            conn.execute(
                """
                UPDATE tickets
                SET status = ?, close_reason = ?, ts_closed = ?, locked = 1,
                    t_accept_deadline = NULL, t_verify_deadline = NULL,
                    t_dept_deadline = NULL, t_feedback_deadline = NULL, t_review_deadline = NULL
                WHERE id = ?
                """,
                (TicketStatus.CLOSED.value, close_reason.value, now_iso, ticket_id),
            )

            # Release volunteer if still marked BUSY for this ticket
            if row["assigned_to"]:
                conn.execute(
                    "UPDATE volunteers SET status = ?, last_idle_at = ?, updated_at = ? WHERE id = ? AND status = ?",
                    (
                        VolunteerStatus.FREE.value,
                        now_iso,
                        now_iso,
                        row["assigned_to"],
                        VolunteerStatus.BUSY.value,
                    ),
                )

            self.db.append_event(
                conn,
                ticket_id=ticket_id,
                action="CLOSE",
                actor_id=actor.actor_id,
                actor_role=actor.role.value,
                from_state=current.value,
                to_state=TicketStatus.CLOSED.value,
                level=row["level"],
                reason=reason or close_reason.value,
                ts_authority=now_iso,
                payload={"close_reason": close_reason.value},
            )

            self.war_room.close_room_for_ticket(
                conn,
                ticket_id=ticket_id,
                closed_by=actor.actor_id,
                actor_role=actor.role.value,
            )

            updated = self._get_ticket_row(conn, ticket_id)
            result = self._serialize_ticket(updated, viewer=actor)
            self.realtime.fire_and_forget(self.realtime.broadcast_dashboard("TICKET_CLOSED", result))
            freed_vol = row["assigned_to"]

        if freed_vol:
            self.try_assign_waiting_tickets()
        return result

    def reopen_ticket(self, ticket_id: str, *, actor: AuthUser, reason: str) -> dict[str, Any]:
        """Commander re-opens ticket -> level +1, reason required, REOPENED -> ASSIGNED."""
        now_dt = utc_now()
        now_iso = utc_iso(now_dt)
        with self.db.connection() as conn:
            row = self._get_ticket_row(conn, ticket_id)
            current = TicketStatus(row["status"])
            if current not in {TicketStatus.AWAITING_REVIEW, TicketStatus.CLOSED}:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"Can only re-open from AWAITING_REVIEW or CLOSED (currently {current.value})",
                )

            new_reopen_count = int(row["reopen_count"]) + 1
            new_level = min(3, int(row["level"]) + 1)

            conn.execute(
                """
                UPDATE tickets
                SET status = ?, level = ?, reopen_count = ?, locked = 0,
                    ts_closed = NULL, close_reason = NULL, assigned_to = NULL,
                    attempted_volunteers_json = '[]', miss_count = 0,
                    t_feedback_deadline = NULL, t_review_deadline = NULL
                WHERE id = ?
                """,
                (TicketStatus.REOPENED.value, new_level, new_reopen_count, ticket_id),
            )
            self.db.append_event(
                conn,
                ticket_id=ticket_id,
                action="REOPEN",
                actor_id=actor.actor_id,
                actor_role=actor.role.value,
                from_state=current.value,
                to_state=TicketStatus.REOPENED.value,
                level=new_level,
                reason=reason,
                ts_authority=now_iso,
                payload={"reopen_count": new_reopen_count},
            )

            # Assumption A6: At 2 or more re-opens prompt a 112 hand-off
            if new_reopen_count >= 2:
                self.notifications.create(
                    conn,
                    ticket_id=ticket_id,
                    target_role=ActorRole.COMMANDER.value,
                    channel="IN_APP",
                    title=f"112 Hand-off Recommended ({new_reopen_count} re-opens)",
                    body=f"Ticket {ticket_id} re-opened {new_reopen_count} times. Consider 112 hand-off.",
                    metadata={"reopen_count": new_reopen_count, "prompt_112": True},
                )

            # Section 14: If War Room existed for this ticket, re-open with same room_id
            existing_room = conn.execute(
                "SELECT room_id FROM war_rooms WHERE ticket_id = ?",
                (ticket_id,),
            ).fetchone()
            if existing_room:
                self.war_room.ensure_open(
                    conn,
                    ticket_id=ticket_id,
                    opened_by=actor.actor_id,
                    actor_role=actor.role.value,
                    reason=f"Re-opened with ticket ({reason})",
                )

            # Immediately transition back to ASSIGNED
            self._assign_nearest_volunteer(conn, ticket_id=ticket_id, now_dt=now_dt)
            updated = self._get_ticket_row(conn, ticket_id)
            result = self._serialize_ticket(updated, viewer=actor)
            self.realtime.fire_and_forget(self.realtime.broadcast_dashboard("TICKET_REOPENED", result))
            return result

    def override_priority(
        self,
        ticket_id: str,
        *,
        actor: AuthUser,
        new_priority: Priority,
        reason: str,
    ) -> dict[str, Any]:
        now_iso = utc_iso()
        with self.db.connection() as conn:
            row = self._get_ticket_row(conn, ticket_id)
            if row["locked"]:
                raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Ticket is closed and locked")
            old_priority = row["priority"]
            critical = 1 if new_priority == Priority.P1 else 0
            conn.execute(
                "UPDATE tickets SET priority = ?, critical = ? WHERE id = ?",
                (new_priority.value, critical, ticket_id),
            )
            self.db.append_event(
                conn,
                ticket_id=ticket_id,
                action="PRIORITY_OVERRIDE",
                actor_id=actor.actor_id,
                actor_role=actor.role.value,
                from_state=row["status"],
                to_state=row["status"],
                level=row["level"],
                reason=reason,
                ts_authority=now_iso,
                payload={"old_priority": old_priority, "new_priority": new_priority.value},
            )
            if critical:
                self.war_room.ensure_open(
                    conn,
                    ticket_id=ticket_id,
                    opened_by=actor.actor_id,
                    actor_role=actor.role.value,
                    reason="Auto-opened after priority override to P1",
                )
            updated = self._get_ticket_row(conn, ticket_id)
            return self._serialize_ticket(updated, viewer=actor)

    def confirm_duplicate_merge(
        self,
        child_ticket_id: str,
        *,
        actor: AuthUser,
        parent_ticket_id: str,
        reason: str,
    ) -> dict[str, Any]:
        """Commander confirms duplicate merge -> child links to parent and closes as DUPLICATE_MERGED."""
        if child_ticket_id == parent_ticket_id:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Cannot merge ticket into itself")
        now_iso = utc_iso()
        with self.db.connection() as conn:
            child = self._get_ticket_row(conn, child_ticket_id)
            parent = self._get_ticket_row(conn, parent_ticket_id)
            if parent["duplicate_of"]:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Target parent is itself merged into another ticket",
                )

            conn.execute(
                """
                UPDATE tickets
                SET duplicate_of = ?, status = ?, close_reason = ?, ts_closed = ?, locked = 1,
                    t_accept_deadline = NULL, t_verify_deadline = NULL,
                    t_dept_deadline = NULL, t_feedback_deadline = NULL, t_review_deadline = NULL
                WHERE id = ?
                """,
                (
                    parent_ticket_id,
                    TicketStatus.CLOSED.value,
                    CloseReason.DUPLICATE_MERGED.value,
                    now_iso,
                    child_ticket_id,
                ),
            )
            self.db.append_event(
                conn,
                ticket_id=child_ticket_id,
                action="MERGE_DUPLICATE",
                actor_id=actor.actor_id,
                actor_role=actor.role.value,
                from_state=child["status"],
                to_state=TicketStatus.CLOSED.value,
                level=child["level"],
                reason=reason,
                ts_authority=now_iso,
                payload={"parent_ticket_id": parent_ticket_id},
            )
            self.db.append_event(
                conn,
                ticket_id=parent_ticket_id,
                action="LINK_DUPLICATE",
                actor_id=actor.actor_id,
                actor_role=actor.role.value,
                from_state=parent["status"],
                to_state=parent["status"],
                level=parent["level"],
                reason=reason,
                ts_authority=now_iso,
                payload={"child_ticket_id": child_ticket_id},
            )
            updated = self._get_ticket_row(conn, child_ticket_id)
            return self._serialize_ticket(updated, viewer=actor)

    async def save_media_attachment(
        self,
        ticket_id: str,
        *,
        kind: str,
        file: UploadFile,
    ) -> dict[str, Any]:
        if kind not in {"photo", "voice_note"}:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="kind must be 'photo' or 'voice_note'")
        content = await file.read()
        if not content:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Empty file")

        with self.db.connection() as conn:
            row = self._get_ticket_row(conn, ticket_id)
            att_id = f"att_{uuid.uuid4().hex[:16]}"
            safe_name = Path(file.filename or f"{kind}.bin").name
            dest_dir = self.settings.upload_dir / ticket_id
            dest_dir.mkdir(parents=True, exist_ok=True)
            dest_path = dest_dir / f"{att_id}_{safe_name}"
            dest_path.write_bytes(content)

            now_iso = utc_iso()
            conn.execute(
                """
                INSERT INTO attachments (id, ticket_id, kind, filename, content_type, size_bytes, storage_path, uploaded_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    att_id,
                    ticket_id,
                    kind,
                    safe_name,
                    file.content_type or "application/octet-stream",
                    len(content),
                    str(dest_path),
                    now_iso,
                ),
            )
            refs = json.loads(row["attachment_refs_json"])
            refs.append(att_id)
            conn.execute(
                "UPDATE tickets SET attachment_refs_json = ? WHERE id = ?",
                (json.dumps(refs), ticket_id),
            )
            self.db.append_event(
                conn,
                ticket_id=ticket_id,
                action="ATTACHMENT_ADDED",
                actor_id="attachment_uploader",
                actor_role=ActorRole.REPORTER.value,
                from_state=row["status"],
                to_state=row["status"],
                level=row["level"],
                channel="LAN_OR_INTERNET",
                ts_authority=now_iso,
                payload={"attachment_id": att_id, "kind": kind, "size_bytes": len(content)},
            )
            return {"attachment_id": att_id, "ticket_id": ticket_id, "kind": kind, "size_bytes": len(content)}

    def attach_contact_phone(self, ticket_id: str, contact_phone: str) -> dict[str, Any]:
        now_iso = utc_iso()
        with self.db.connection() as conn:
            row = self._get_ticket_row(conn, ticket_id)
            conn.execute("UPDATE tickets SET contact_ref = ? WHERE id = ?", (contact_phone.strip(), ticket_id))
            self.db.append_event(
                conn,
                ticket_id=ticket_id,
                action="CONTACT_ATTACHED",
                actor_id="reporter_anon",
                actor_role=ActorRole.REPORTER.value,
                from_state=row["status"],
                to_state=row["status"],
                level=row["level"],
                channel="LAN_OR_INTERNET",
                ts_authority=now_iso,
                payload={"redacted": True},
            )
            return {"ticket_id": ticket_id, "contact_attached": True}

    def get_tracking_view(self, ticket_id: str) -> TicketTrackingView:
        """Public no-login status view (Section 10). Never exposes personal/volunteer info."""
        with self.db.connection() as conn:
            row = self._get_ticket_row(conn, ticket_id)
            followed_id = row["duplicate_of"] or row["id"]
            followed = self._get_ticket_row(conn, followed_id)
            st = TicketStatus(followed["status"])
            label = REPORTER_STATUS_LABELS[st]

            # Section 10: Use "confirmed" only after confirmation is logged
            if st == TicketStatus.DISPATCHED:
                label = "Help requested"
            elif st == TicketStatus.DEPT_CONFIRMED:
                label = "Help confirmed"

            return TicketTrackingView(
                ticket_id=row["id"],
                followed_ticket_id=followed["id"],
                status=st,
                status_label=label,
                type=ProblemType(followed["type"]),
                zone=followed["zone"],
                ts_authority=followed["ts_authority"],
                awaiting_feedback=(st in {TicketStatus.RESOLVED, TicketStatus.AWAITING_REVIEW}),
                feedback_submitted=(
                    FeedbackChoice(followed["feedback_choice"]) if followed["feedback_choice"] else None
                ),
                call_112_nudge=(Severity(followed["severity"]) == Severity.URGENT and st != TicketStatus.CLOSED),
            )

    def get_ticket_detail(self, ticket_id: str, *, viewer: AuthUser) -> dict[str, Any]:
        with self.db.connection() as conn:
            row = self._get_ticket_row(conn, ticket_id)
            events = conn.execute(
                "SELECT * FROM event_log WHERE ticket_id = ? ORDER BY seq ASC",
                (ticket_id,),
            ).fetchall()
            data = self._serialize_ticket(row, viewer=viewer)
            data["event_log"] = [
                {
                    "event_id": e["event_id"],
                    "seq": e["seq"],
                    "action": e["action"],
                    "actor_id": e["actor_id"],
                    "actor_role": e["actor_role"],
                    "from_state": e["from_state"],
                    "to_state": e["to_state"],
                    "level": e["level"],
                    "reason": e["reason"],
                    "channel": e["channel"],
                    "ts_device": e["ts_device"],
                    "ts_authority": e["ts_authority"],
                    "received_late": bool(e["received_late"]),
                    "payload": json.loads(e["payload_json"]),
                }
                for e in events
            ]
            return data

    def list_tickets(
        self,
        *,
        viewer: AuthUser,
        status_filter: Optional[TicketStatus] = None,
        zone_filter: Optional[str] = None,
        assigned_to: Optional[str] = None,
    ) -> list[dict[str, Any]]:
        clauses = ["1=1"]
        params: list[Any] = []
        if status_filter:
            clauses.append("status = ?")
            params.append(status_filter.value)
        if zone_filter:
            clauses.append("zone = ?")
            params.append(zone_filter)
        if assigned_to:
            clauses.append("assigned_to = ?")
            params.append(assigned_to)

        sql = f"""
            SELECT * FROM tickets
            WHERE {' AND '.join(clauses)}
            ORDER BY critical DESC, priority_score DESC, ts_authority DESC
        """
        with self.db.connection() as conn:
            rows = conn.execute(sql, params).fetchall()
        return [self._serialize_ticket(r, viewer=viewer) for r in rows]

    def cleanup_sensitive_event_data(self) -> dict[str, int]:
        """Assumption A10: remove photos, voice notes, and phone numbers when event ends."""
        with self.db.connection() as conn:
            cur_contacts = conn.execute(
                "UPDATE tickets SET contact_ref = NULL WHERE contact_ref IS NOT NULL"
            ).rowcount
            att_count = conn.execute("SELECT COUNT(*) AS c FROM attachments").fetchone()["c"]
            conn.execute("DELETE FROM attachments")
            conn.execute("UPDATE tickets SET attachment_refs_json = '[]'")
        if self.settings.upload_dir.exists():
            shutil.rmtree(self.settings.upload_dir, ignore_errors=True)
        return {"contacts_cleared": cur_contacts, "attachments_removed": att_count}
