"""War Room side-channel service (Section 14).

Golden rule: War Room operations NEVER mutate ticket state.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import sqlite3
import time
import uuid
from typing import Any, Optional

from fastapi import HTTPException, status

from app.config import Settings
from app.db import Database, parse_iso, utc_iso, utc_now
from app.models import (
    ActorRole,
    WarRoomMessageCreate,
    WarRoomRole,
    WarRoomStatus,
)
from app.services.realtime import RealtimeHub


class WarRoomService:
    """Manages per-ticket War Rooms, E2EE chat packets, timeline, and observer links."""

    def __init__(self, db: Database, settings: Settings, realtime: RealtimeHub) -> None:
        self.db = db
        self.settings = settings
        self.realtime = realtime

    def _resolve_root_ticket_id(self, conn: sqlite3.Connection, ticket_id: str) -> str:
        """Linked duplicates share the parent ticket's War Room."""
        seen: set[str] = set()
        current = ticket_id
        while current not in seen:
            seen.add(current)
            row = conn.execute(
                "SELECT id, duplicate_of FROM tickets WHERE id = ?",
                (current,),
            ).fetchone()
            if not row:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ticket not found")
            if not row["duplicate_of"]:
                return row["id"]
            current = row["duplicate_of"]
        return ticket_id

    def ensure_open(
        self,
        conn: sqlite3.Connection,
        *,
        ticket_id: str,
        opened_by: str,
        actor_role: str,
        reason: str = "War Room opened",
    ) -> dict[str, Any]:
        """Open a War Room or re-open an existing room with the exact same room_id."""
        root_id = self._resolve_root_ticket_id(conn, ticket_id)
        now_iso = utc_iso()
        existing = conn.execute(
            "SELECT * FROM war_rooms WHERE ticket_id = ?",
            (root_id,),
        ).fetchone()

        if existing:
            if existing["status"] == WarRoomStatus.OPEN.value:
                return dict(existing)
            conn.execute(
                """
                UPDATE war_rooms
                SET status = ?, opened_at = ?, closed_at = NULL
                WHERE room_id = ?
                """,
                (WarRoomStatus.OPEN.value, now_iso, existing["room_id"]),
            )
            room_id = existing["room_id"]
        else:
            room_id = f"wr_{uuid.uuid4().hex[:16]}"
            conn.execute(
                """
                INSERT INTO war_rooms (room_id, ticket_id, status, opened_at, opened_by)
                VALUES (?, ?, ?, ?, ?)
                """,
                (room_id, root_id, WarRoomStatus.OPEN.value, now_iso, opened_by),
            )

        self.db.append_event(
            conn,
            ticket_id=root_id,
            action="ROOM_OPEN",
            actor_id=opened_by,
            actor_role=actor_role,
            reason=reason,
            channel="WAR_ROOM",
            ts_authority=now_iso,
            payload={"room_id": room_id},
        )
        room = dict(conn.execute("SELECT * FROM war_rooms WHERE room_id = ?", (room_id,)).fetchone())
        self.realtime.fire_and_forget(
            self.realtime.broadcast_room(room_id, "ROOM_OPEN", room)
        )
        return room

    def close_room_for_ticket(
        self,
        conn: sqlite3.Connection,
        *,
        ticket_id: str,
        closed_by: str,
        actor_role: str,
    ) -> Optional[dict[str, Any]]:
        """Close the War Room when its ticket closes and expire observer links."""
        root_id = self._resolve_root_ticket_id(conn, ticket_id)
        existing = conn.execute(
            "SELECT * FROM war_rooms WHERE ticket_id = ?",
            (root_id,),
        ).fetchone()
        if not existing or existing["status"] == WarRoomStatus.CLOSED.value:
            return dict(existing) if existing else None

        now_iso = utc_iso()
        conn.execute(
            """
            UPDATE war_rooms
            SET status = ?, closed_at = ?, observer_revoked_before = ?
            WHERE room_id = ?
            """,
            (WarRoomStatus.CLOSED.value, now_iso, now_iso, existing["room_id"]),
        )
        self.db.append_event(
            conn,
            ticket_id=root_id,
            action="ROOM_CLOSE",
            actor_id=closed_by,
            actor_role=actor_role,
            reason="Ticket closed; War Room archived and observer links expired",
            channel="WAR_ROOM",
            ts_authority=now_iso,
            payload={"room_id": existing["room_id"]},
        )
        room = dict(
            conn.execute("SELECT * FROM war_rooms WHERE room_id = ?", (existing["room_id"],)).fetchone()
        )
        self.realtime.fire_and_forget(
            self.realtime.broadcast_room(existing["room_id"], "ROOM_CLOSE", room)
        )
        return room

    def create_observer_link(
        self,
        ticket_id: str,
        *,
        label: str,
        ttl_seconds: Optional[int] = None,
    ) -> dict[str, Any]:
        with self.db.connection() as conn:
            root_id = self._resolve_root_ticket_id(conn, ticket_id)
            room = conn.execute("SELECT * FROM war_rooms WHERE ticket_id = ?", (root_id,)).fetchone()
            if not room or room["status"] != WarRoomStatus.OPEN.value:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="War Room must be OPEN to issue an observer link",
                )
            ttl = ttl_seconds or self.settings.observer_token_ttl_seconds
            now_epoch = int(time.time())
            payload = {
                "typ": "observer",
                "room_id": room["room_id"],
                "ticket_id": root_id,
                "label": label,
                "iat": now_epoch,
                "iat_iso": utc_iso(),
                "exp": now_epoch + ttl,
            }
            token = self._sign_token(payload)
            return {
                "room_id": room["room_id"],
                "ticket_id": root_id,
                "label": label,
                "token": token,
                "expires_at": utc_iso(utc_now()) if ttl == 0 else None,
                "expires_in_seconds": ttl,
                "timeline_url": f"/api/tickets/{root_id}/war-room?observer_token={token}",
            }

    def verify_observer_token(self, token: str) -> dict[str, Any]:
        payload = self._verify_token(token)
        if payload.get("typ") != "observer":
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid observer token")
        with self.db.connection() as conn:
            room = conn.execute(
                "SELECT * FROM war_rooms WHERE room_id = ?",
                (payload["room_id"],),
            ).fetchone()
            if not room or room["status"] != WarRoomStatus.OPEN.value:
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Observer link expired because War Room is closed",
                )
            revoked_before = room["observer_revoked_before"]
            if revoked_before and payload.get("iat_iso", "") <= revoked_before:
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Observer link was revoked when room previously closed",
                )
        return payload

    def post_message(
        self,
        ticket_id: str,
        *,
        sender_id: str,
        sender_role: ActorRole,
        req: WarRoomMessageCreate,
    ) -> dict[str, Any]:
        if sender_role == ActorRole.OBSERVER:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Observers are read-only and cannot access or post chat",
            )
        if len(req.ciphertext.encode("utf-8")) > self.settings.chat_max_bytes:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail=f"Chat ciphertext exceeds {self.settings.chat_max_bytes} bytes limit",
            )

        with self.db.connection() as conn:
            root_id = self._resolve_root_ticket_id(conn, ticket_id)
            room = conn.execute("SELECT * FROM war_rooms WHERE ticket_id = ?", (root_id,)).fetchone()
            if not room:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="War Room has not been opened")
            if room["status"] != WarRoomStatus.OPEN.value:
                raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="War Room is closed")

            if req.packet_id:
                dup = conn.execute(
                    "SELECT * FROM war_room_messages WHERE packet_id = ?",
                    (req.packet_id,),
                ).fetchone()
                if dup:
                    return dict(dup)

            now_dt = utc_now()
            now_iso = utc_iso(now_dt)
            dev_iso = req.ts_device or now_iso
            dev_dt = parse_iso(dev_iso) or now_dt
            received_late = (
                req.is_offline_packet
                or (now_dt - dev_dt).total_seconds() > self.settings.received_late_threshold_seconds
            )
            message_id = f"msg_{uuid.uuid4().hex[:20]}"

            conn.execute(
                """
                INSERT INTO war_room_messages (
                    message_id, room_id, ticket_id, sender_id, sender_role,
                    ciphertext, iv, key_id, packet_id, ts_device, ts_authority, received_late
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    message_id,
                    room["room_id"],
                    root_id,
                    sender_id,
                    sender_role.value,
                    req.ciphertext,
                    req.iv,
                    req.key_id,
                    req.packet_id,
                    dev_iso,
                    now_iso,
                    1 if received_late else 0,
                ),
            )

            action = "ROOM_UPDATE" if req.is_offline_packet else "ROOM_MESSAGE"
            self.db.append_event(
                conn,
                ticket_id=root_id,
                action=action,
                actor_id=sender_id,
                actor_role=sender_role.value,
                channel="LAN_RELAY" if req.is_offline_packet else "WAR_ROOM",
                packet_id=req.packet_id,
                ts_device=dev_iso,
                ts_authority=now_iso,
                received_late=received_late,
                payload={
                    "room_id": room["room_id"],
                    "message_id": message_id,
                    "key_id": req.key_id,
                    "ciphertext_bytes": len(req.ciphertext.encode("utf-8")),
                },
            )

            saved = dict(
                conn.execute("SELECT * FROM war_room_messages WHERE message_id = ?", (message_id,)).fetchone()
            )
            saved["received_late"] = bool(saved["received_late"])
            self.realtime.fire_and_forget(
                self.realtime.broadcast_room(room["room_id"], action, saved)
            )
            return saved

    def get_war_room_view(
        self,
        ticket_id: str,
        *,
        viewer_role: ActorRole,
    ) -> dict[str, Any]:
        """Return War Room summary, timeline, department panel, and (for non-observers) encrypted chat."""
        with self.db.connection() as conn:
            root_id = self._resolve_root_ticket_id(conn, ticket_id)
            ticket = conn.execute("SELECT * FROM tickets WHERE id = ?", (root_id,)).fetchone()
            room = conn.execute("SELECT * FROM war_rooms WHERE ticket_id = ?", (root_id,)).fetchone()
            if not room:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="War Room not opened for this ticket")

            events = conn.execute(
                """
                SELECT * FROM event_log
                WHERE ticket_id = ?
                ORDER BY ts_device ASC, seq ASC
                """,
                (root_id,),
            ).fetchall()

            timeline = [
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

            war_room_role = (
                WarRoomRole.OBSERVER.value
                if viewer_role == ActorRole.OBSERVER
                else (
                    WarRoomRole.CONTROLLER.value
                    if viewer_role == ActorRole.COMMANDER
                    else WarRoomRole.RESPONDER.value
                )
            )

            # Assumption A12: Observers see timeline only, never the encrypted chat.
            chat_messages: list[dict[str, Any]] = []
            if viewer_role != ActorRole.OBSERVER:
                msgs = conn.execute(
                    """
                    SELECT * FROM war_room_messages
                    WHERE room_id = ?
                    ORDER BY ts_device ASC, ts_authority ASC
                    """,
                    (room["room_id"],),
                ).fetchall()
                chat_messages = [
                    {
                        "message_id": m["message_id"],
                        "sender_id": m["sender_id"],
                        "sender_role": m["sender_role"],
                        "ciphertext": m["ciphertext"],
                        "iv": m["iv"],
                        "key_id": m["key_id"],
                        "ts_device": m["ts_device"],
                        "ts_authority": m["ts_authority"],
                        "received_late": bool(m["received_late"]),
                    }
                    for m in msgs
                ]

            # Mock DEMO department feeds (Section 14)
            demo_feeds = [
                {
                    "source": "Campus IT Ticket Feed",
                    "label": "DEMO",
                    "status": "CONNECTED_SIMULATED",
                    "summary": "Simulated feed; no live external dispatch claimed.",
                },
                {
                    "source": "Police Dispatch Log",
                    "label": "DEMO",
                    "status": "LOG_ONLY",
                    "summary": "External agency — use 112 hand-off card and log MANUAL receipt.",
                },
            ]

            return {
                "room_id": room["room_id"],
                "ticket_id": root_id,
                "requested_ticket_id": ticket_id,
                "room_status": room["status"],
                "opened_at": room["opened_at"],
                "closed_at": room["closed_at"],
                "viewer_war_room_role": war_room_role,
                "golden_rule": "Side channel only; never mutates ticket state.",
                "summary": {
                    "type": ticket["type"],
                    "priority": ticket["priority"],
                    "priority_score": ticket["priority_score"],
                    "zone": ticket["zone"],
                    "landmark": ticket["landmark"],
                    "level": ticket["level"],
                    "status": ticket["status"],
                },
                "department_panel": json.loads(ticket["dept_status_json"]),
                "demo_feeds": demo_feeds,
                "timeline": timeline,
                "chat_messages": chat_messages,
                "chat_redacted_for_observer": viewer_role == ActorRole.OBSERVER,
            }

    def export_room_archive(self, ticket_id: str) -> dict[str, Any]:
        """Commander archive export containing timeline and ciphertext chat history."""
        view = self.get_war_room_view(ticket_id, viewer_role=ActorRole.COMMANDER)
        view["exported_at"] = utc_iso()
        view["encryption_note"] = (
            "Chat payloads are E2EE ciphertext encrypted with event group key; "
            "commander holds group key for client-side decryption during post-event export."
        )
        return view

    def _sign_token(self, payload: dict[str, Any]) -> str:
        raw = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
        b64 = base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")
        sig = hmac.new(
            self.settings.secret_key.encode("utf-8"),
            b64.encode("ascii"),
            hashlib.sha256,
        ).hexdigest()
        return f"{b64}.{sig}"

    def _verify_token(self, token: str) -> dict[str, Any]:
        try:
            b64, sig = token.split(".", 1)
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Malformed token") from exc

        expected = hmac.new(
            self.settings.secret_key.encode("utf-8"),
            b64.encode("ascii"),
            hashlib.sha256,
        ).hexdigest()
        if not hmac.compare_digest(sig, expected):
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token signature")

        padding = "=" * (-len(b64) % 4)
        payload = json.loads(base64.urlsafe_b64decode(b64 + padding).decode("utf-8"))
        if int(payload.get("exp", 0)) < int(time.time()):
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token expired")
        return payload
