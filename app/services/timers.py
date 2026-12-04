"""Authority-clock timer & escalation scheduler (Section 5)."""

from __future__ import annotations

import asyncio
import json
import logging
from datetime import datetime, timedelta
from typing import Optional

from app.config import Settings
from app.db import Database, parse_iso, utc_iso, utc_now
from app.models import ActorRole, DeptDispatchStatus, DispatchLabel, FallbackStage, TicketStatus
from app.services.notifications import NotificationService
from app.services.realtime import RealtimeHub
from app.services.tickets import TicketService

logger = logging.getLogger(__name__)


class TimerScheduler:
    """Runs T_ACCEPT, T_VERIFY, T_DEPT, T_FEEDBACK (2m), and T_REVIEW (2m) on the Authority Node."""

    def __init__(
        self,
        db: Database,
        settings: Settings,
        tickets: TicketService,
        notifications: NotificationService,
        realtime: RealtimeHub,
    ) -> None:
        self.db = db
        self.settings = settings
        self.tickets = tickets
        self.notifications = notifications
        self.realtime = realtime
        self._task: Optional[asyncio.Task] = None
        self._running = False

    async def start(self) -> None:
        if self._running:
            return
        self._running = True
        self._task = asyncio.create_task(self._loop())

    async def stop(self) -> None:
        self._running = False
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
            self._task = None

    async def _loop(self) -> None:
        while self._running:
            try:
                self.process_due_timers()
            except Exception as exc:
                logger.exception("TimerScheduler tick failed: %s", exc)
            await asyncio.sleep(self.settings.timer_tick_seconds)

    def process_due_timers(self, now: Optional[datetime] = None) -> dict[str, int]:
        """Evaluate all due timers against `now` (defaults to current Authority UTC clock)."""
        now_dt = now or utc_now()
        now_iso = utc_iso(now_dt)
        counts = {
            "t_accept_expired": 0,
            "t_verify_expired": 0,
            "t_dept_expired": 0,
            "t_feedback_expired": 0,
            "t_review_expired": 0,
        }

        with self.db.connection() as conn:
            # 1. T_ACCEPT (ASSIGNED -> no reply -> next nearest free volunteer; level +1 after 2 misses)
            due_accept = conn.execute(
                """
                SELECT * FROM tickets
                WHERE status = ?
                  AND t_accept_deadline IS NOT NULL
                  AND t_accept_deadline <= ?
                """,
                (TicketStatus.ASSIGNED.value, now_iso),
            ).fetchall()
            for row in due_accept:
                counts["t_accept_expired"] += 1
                self._handle_accept_expiry(conn, row, now_dt, now_iso)

            # 2. T_VERIFY (P1 from TRIAGED; P2/P3 from ACCEPTED -> level +1, re-alert commanders)
            due_verify = conn.execute(
                """
                SELECT * FROM tickets
                WHERE status IN (?, ?, ?)
                  AND t_verify_deadline IS NOT NULL
                  AND t_verify_deadline <= ?
                """,
                (
                    TicketStatus.TRIAGED.value,
                    TicketStatus.ASSIGNED.value,
                    TicketStatus.ACCEPTED.value,
                    now_iso,
                ),
            ).fetchall()
            for row in due_verify:
                counts["t_verify_expired"] += 1
                self._handle_verify_expiry(conn, row, now_dt, now_iso)

            # 3. T_DEPT (DISPATCHED -> fallback SMS -> CALL -> 112 prompt (L3))
            due_dept = conn.execute(
                """
                SELECT * FROM tickets
                WHERE status = ?
                  AND t_dept_deadline IS NOT NULL
                  AND t_dept_deadline <= ?
                """,
                (TicketStatus.DISPATCHED.value, now_iso),
            ).fetchall()
            for row in due_dept:
                counts["t_dept_expired"] += 1
                self._handle_dept_expiry(conn, row, now_dt, now_iso)

            # 4. T_FEEDBACK (AWAITING_REVIEW -> 2 min -> log FEEDBACK_NONE)
            due_feedback = conn.execute(
                """
                SELECT * FROM tickets
                WHERE status = ?
                  AND feedback_choice IS NULL
                  AND feedback_none_logged = 0
                  AND t_feedback_deadline IS NOT NULL
                  AND t_feedback_deadline <= ?
                """,
                (TicketStatus.AWAITING_REVIEW.value, now_iso),
            ).fetchall()
            for row in due_feedback:
                counts["t_feedback_expired"] += 1
                self._handle_feedback_expiry(conn, row, now_iso)

            # 5. T_REVIEW (AWAITING_REVIEW -> 2 min -> remind commander lead, level +1)
            due_review = conn.execute(
                """
                SELECT * FROM tickets
                WHERE status = ?
                  AND review_reminded = 0
                  AND t_review_deadline IS NOT NULL
                  AND t_review_deadline <= ?
                """,
                (TicketStatus.AWAITING_REVIEW.value, now_iso),
            ).fetchall()
            for row in due_review:
                counts["t_review_expired"] += 1
                self._handle_review_expiry(conn, row, now_iso)

        return counts

    def _handle_accept_expiry(self, conn, row, now_dt: datetime, now_iso: str) -> None:
        ticket_id = row["id"]
        old_vol = row["assigned_to"]
        attempted = set(json.loads(row["attempted_volunteers_json"]))
        if old_vol:
            attempted.add(old_vol)

        miss_count = int(row["miss_count"]) + 1
        old_level = int(row["level"])
        new_level = min(3, old_level + 1) if (miss_count % 2 == 0) else old_level

        self.db.append_event(
            conn,
            ticket_id=ticket_id,
            action="NO_REPLY",
            actor_id="authority_timer",
            actor_role=ActorRole.SYSTEM.value,
            from_state=row["status"],
            to_state=row["status"],
            level=new_level,
            reason=f"Volunteer {old_vol} did not accept within T_ACCEPT",
            ts_authority=now_iso,
            payload={"volunteer_id": old_vol, "miss_count": miss_count},
        )

        if new_level > old_level:
            self.db.append_event(
                conn,
                ticket_id=ticket_id,
                action="ESCALATE",
                actor_id="authority_timer",
                actor_role=ActorRole.SYSTEM.value,
                from_state=row["status"],
                to_state=row["status"],
                level=new_level,
                reason=f"Escalated after {miss_count} no-reply misses",
                ts_authority=now_iso,
            )
            self.notifications.create(
                conn,
                ticket_id=ticket_id,
                target_role=ActorRole.COMMANDER.value,
                channel="IN_APP",
                title=f"Ticket {ticket_id} escalated to L{new_level}",
                body=f"{miss_count} volunteer no-reply misses.",
                metadata={"level": new_level, "miss_count": miss_count},
            )

        conn.execute(
            """
            UPDATE tickets
            SET assigned_to = NULL, miss_count = ?, level = ?,
                attempted_volunteers_json = ?, t_accept_deadline = NULL
            WHERE id = ?
            """,
            (miss_count, new_level, json.dumps(sorted(attempted)), ticket_id),
        )
        self.tickets._assign_nearest_volunteer(conn, ticket_id=ticket_id, now_dt=now_dt, exclude_ids=attempted)

    def _handle_verify_expiry(self, conn, row, now_dt: datetime, now_iso: str) -> None:
        ticket_id = row["id"]
        old_level = int(row["level"])
        new_level = min(3, old_level + 1)
        verify_secs = self.settings.t_verify_seconds[row["priority"]]
        next_deadline = utc_iso(now_dt + timedelta(seconds=verify_secs)) if new_level < 3 else None

        conn.execute(
            "UPDATE tickets SET level = ?, t_verify_deadline = ? WHERE id = ?",
            (new_level, next_deadline, ticket_id),
        )
        self.db.append_event(
            conn,
            ticket_id=ticket_id,
            action="ESCALATE",
            actor_id="authority_timer",
            actor_role=ActorRole.SYSTEM.value,
            from_state=row["status"],
            to_state=row["status"],
            level=new_level,
            reason="T_VERIFY expired; re-alerting commanders",
            ts_authority=now_iso,
        )
        self.notifications.create(
            conn,
            ticket_id=ticket_id,
            target_role=ActorRole.COMMANDER.value,
            channel="IN_APP",
            title=f"Verification overdue ({row['priority']}): {ticket_id} -> L{new_level}",
            body="Commander verification required.",
            metadata={"level": new_level, "prompt_112": new_level >= 3},
        )

    def _handle_dept_expiry(self, conn, row, now_dt: datetime, now_iso: str) -> None:
        ticket_id = row["id"]
        dept_status = json.loads(row["dept_status_json"])
        old_level = int(row["level"])
        new_level = min(3, old_level + 1)

        stage_order = [
            FallbackStage.IN_APP.value,
            FallbackStage.SMS.value,
            FallbackStage.CALL.value,
            FallbackStage.HANDOFF_112.value,
        ]
        advanced_stages: list[str] = []
        any_more_fallback = False

        for dept_name, entry in dept_status.items():
            if entry["status"] == DeptDispatchStatus.CONFIRMED.value:
                continue
            curr_stage = entry.get("fallback_stage", FallbackStage.IN_APP.value)
            idx = stage_order.index(curr_stage) if curr_stage in stage_order else 0
            next_stage = stage_order[min(len(stage_order) - 1, idx + 1)]
            entry["fallback_stage"] = next_stage
            entry["updated_at"] = now_iso
            advanced_stages.append(f"{dept_name}:{next_stage}")

            if next_stage == FallbackStage.SMS.value:
                self.notifications.create(
                    conn,
                    ticket_id=ticket_id,
                    target_role=ActorRole.COMMANDER.value,
                    channel="SMS",
                    label=DispatchLabel.DEMO.value,
                    title=f"SMS fallback sent to {dept_name} (DEMO)",
                    body=f"No receipt for {ticket_id}; simulated SMS gateway triggered.",
                    metadata={"department": dept_name, "stage": next_stage},
                )
                any_more_fallback = True
            elif next_stage == FallbackStage.CALL.value:
                self.notifications.create(
                    conn,
                    ticket_id=ticket_id,
                    target_role=ActorRole.COMMANDER.value,
                    channel="CALL_PROMPT",
                    label=DispatchLabel.MANUAL.value,
                    title=f"Phone call fallback required for {dept_name}",
                    body=f"No SMS receipt for {ticket_id}. Commander: phone {dept_name} and log confirmation.",
                    metadata={"department": dept_name, "stage": next_stage},
                )
                any_more_fallback = True
            elif next_stage == FallbackStage.HANDOFF_112.value:
                new_level = 3
                self.notifications.create(
                    conn,
                    ticket_id=ticket_id,
                    target_role=ActorRole.COMMANDER.value,
                    channel="HANDOFF_112",
                    label=DispatchLabel.MANUAL.value,
                    title=f"112 Hand-off Prompt (L3) for {ticket_id}",
                    body=f"Department {dept_name} unconfirmed. Use 112 hand-off card immediately.",
                    metadata={"department": dept_name, "stage": next_stage, "level": 3},
                )

        next_deadline = (
            utc_iso(now_dt + timedelta(seconds=self.settings.t_dept_seconds[row["priority"]]))
            if any_more_fallback
            else None
        )
        conn.execute(
            """
            UPDATE tickets
            SET level = ?, dept_status_json = ?, t_dept_deadline = ?
            WHERE id = ?
            """,
            (new_level, json.dumps(dept_status), next_deadline, ticket_id),
        )
        self.db.append_event(
            conn,
            ticket_id=ticket_id,
            action="ESCALATE",
            actor_id="authority_timer",
            actor_role=ActorRole.SYSTEM.value,
            from_state=row["status"],
            to_state=row["status"],
            level=new_level,
            reason=f"T_DEPT expired; fallback steps: {', '.join(advanced_stages)}",
            ts_authority=now_iso,
            payload={"fallback_stages": advanced_stages},
        )

    def _handle_feedback_expiry(self, conn, row, now_iso: str) -> None:
        ticket_id = row["id"]
        conn.execute(
            "UPDATE tickets SET feedback_none_logged = 1, t_feedback_deadline = NULL WHERE id = ?",
            (ticket_id,),
        )
        self.db.append_event(
            conn,
            ticket_id=ticket_id,
            action="FEEDBACK_NONE",
            actor_id="authority_timer",
            actor_role=ActorRole.SYSTEM.value,
            from_state=row["status"],
            to_state=row["status"],
            level=row["level"],
            reason=f"No reporter feedback within {self.settings.t_feedback_seconds}s awaiting period",
            ts_authority=now_iso,
        )

    def _handle_review_expiry(self, conn, row, now_iso: str) -> None:
        ticket_id = row["id"]
        new_level = min(3, int(row["level"]) + 1)
        conn.execute(
            "UPDATE tickets SET review_reminded = 1, level = ?, t_review_deadline = NULL WHERE id = ?",
            (new_level, ticket_id),
        )
        self.db.append_event(
            conn,
            ticket_id=ticket_id,
            action="ESCALATE",
            actor_id="authority_timer",
            actor_role=ActorRole.SYSTEM.value,
            from_state=row["status"],
            to_state=row["status"],
            level=new_level,
            reason=f"T_REVIEW ({self.settings.t_review_seconds}s) expired; reminding commander lead to close or re-open",
            ts_authority=now_iso,
        )
        self.notifications.create(
            conn,
            ticket_id=ticket_id,
            target_role=ActorRole.COMMANDER.value,
            channel="IN_APP",
            title=f"Review overdue for {ticket_id} (L{new_level})",
            body="2-min awaiting review window elapsed. Please close or re-open ticket.",
            metadata={"level": new_level, "awaiting_review_reminder": True},
        )
