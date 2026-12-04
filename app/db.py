"""SQLite persistence layer with strictly append-only event_log triggers."""

from __future__ import annotations

import json
import sqlite3
import threading
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import TYPE_CHECKING, Any, Iterator, Optional

if TYPE_CHECKING:
    from app.services.supabase_sync import SupabaseSyncService


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def utc_iso(dt: Optional[datetime] = None) -> str:
    value = dt or utc_now()
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.isoformat().replace("+00:00", "Z")


def parse_iso(raw: Optional[str]) -> Optional[datetime]:
    if not raw:
        return None
    cleaned = raw.strip()
    if cleaned.endswith("Z"):
        cleaned = cleaned[:-1] + "+00:00"
    dt = datetime.fromisoformat(cleaned)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt


class Database:
    """Thread-safe SQLite database wrapper for the Authority Node."""

    def __init__(self, db_path: Path, supabase_sync: Optional["SupabaseSyncService"] = None) -> None:
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self.supabase_sync = supabase_sync
        self._tx_depth = 0
        self._pending_ticket_ids: set[str] = set()
        self._pending_events: list[dict[str, Any]] = []
        self._init_schema()

    @contextmanager
    def connection(self) -> Iterator[sqlite3.Connection]:
        with self._lock:
            self._tx_depth += 1
            conn = sqlite3.connect(str(self.db_path), check_same_thread=False, timeout=30.0)
            conn.row_factory = sqlite3.Row
            conn.execute("PRAGMA foreign_keys = ON;")
            conn.execute("PRAGMA journal_mode = WAL;")
            try:
                yield conn
                conn.commit()
                if self._tx_depth == 1 and self.supabase_sync and self.supabase_sync.enabled:
                    for tid in list(self._pending_ticket_ids):
                        trow = conn.execute("SELECT * FROM tickets WHERE id = ?", (tid,)).fetchone()
                        if trow:
                            self.supabase_sync.sync_ticket_row(dict(trow))
                    for ev in self._pending_events:
                        self.supabase_sync.sync_event(ev)
                    self._pending_ticket_ids.clear()
                    self._pending_events.clear()
            except Exception:
                conn.rollback()
                if self._tx_depth == 1:
                    self._pending_ticket_ids.clear()
                    self._pending_events.clear()
                raise
            finally:
                self._tx_depth -= 1
                conn.close()

    def _init_schema(self) -> None:
        with self.connection() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS zones (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    crowd_level TEXT NOT NULL DEFAULT 'GREEN',
                    adjacent_zones_json TEXT NOT NULL DEFAULT '[]'
                );

                CREATE TABLE IF NOT EXISTS actors (
                    actor_id TEXT PRIMARY KEY,
                    role TEXT NOT NULL,
                    name TEXT NOT NULL,
                    pin_hash TEXT NOT NULL,
                    zone TEXT,
                    department TEXT,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS volunteers (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    zone TEXT NOT NULL,
                    status TEXT NOT NULL DEFAULT 'FREE',
                    phone TEXT,
                    last_idle_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS tickets (
                    id TEXT PRIMARY KEY,
                    status TEXT NOT NULL,
                    priority TEXT NOT NULL,
                    priority_score INTEGER NOT NULL,
                    critical INTEGER NOT NULL DEFAULT 0,
                    type TEXT NOT NULL,
                    severity TEXT NOT NULL,
                    zone TEXT NOT NULL,
                    landmark TEXT NOT NULL DEFAULT '',
                    description TEXT NOT NULL DEFAULT '',
                    source TEXT NOT NULL,
                    assigned_to TEXT,
                    solved_by TEXT,
                    departments_json TEXT NOT NULL DEFAULT '[]',
                    external_departments_json TEXT NOT NULL DEFAULT '[]',
                    dept_status_json TEXT NOT NULL DEFAULT '{}',
                    duplicate_of TEXT,
                    possible_duplicates_json TEXT NOT NULL DEFAULT '[]',
                    level INTEGER NOT NULL DEFAULT 0,
                    reopen_count INTEGER NOT NULL DEFAULT 0,
                    miss_count INTEGER NOT NULL DEFAULT 0,
                    attempted_volunteers_json TEXT NOT NULL DEFAULT '[]',
                    ts_device TEXT NOT NULL,
                    ts_authority TEXT NOT NULL,
                    ts_accepted TEXT,
                    ts_resolved TEXT,
                    ts_awaiting_review TEXT,
                    ts_closed TEXT,
                    close_reason TEXT,
                    resolution_notes TEXT,
                    time_taken_seconds REAL,
                    time_on_site_seconds REAL,
                    attachment_refs_json TEXT NOT NULL DEFAULT '[]',
                    contact_ref TEXT,
                    feedback_choice TEXT,
                    feedback_comment TEXT,
                    needs_attention INTEGER NOT NULL DEFAULT 0,
                    locked INTEGER NOT NULL DEFAULT 0,
                    packet_id TEXT UNIQUE,
                    signature TEXT,
                    received_late INTEGER NOT NULL DEFAULT 0,
                    t_accept_deadline TEXT,
                    t_verify_deadline TEXT,
                    t_dept_deadline TEXT,
                    t_feedback_deadline TEXT,
                    t_review_deadline TEXT,
                    feedback_none_logged INTEGER NOT NULL DEFAULT 0,
                    review_reminded INTEGER NOT NULL DEFAULT 0
                );

                CREATE INDEX IF NOT EXISTS idx_tickets_status ON tickets(status);
                CREATE INDEX IF NOT EXISTS idx_tickets_zone_type ON tickets(zone, type);
                CREATE INDEX IF NOT EXISTS idx_tickets_assigned ON tickets(assigned_to);
                CREATE INDEX IF NOT EXISTS idx_tickets_duplicate_of ON tickets(duplicate_of);

                CREATE TABLE IF NOT EXISTS event_log (
                    event_id TEXT PRIMARY KEY,
                    ticket_id TEXT NOT NULL,
                    seq INTEGER NOT NULL,
                    ts_device TEXT NOT NULL,
                    ts_authority TEXT NOT NULL,
                    actor_id TEXT NOT NULL,
                    actor_role TEXT NOT NULL,
                    action TEXT NOT NULL,
                    from_state TEXT,
                    to_state TEXT,
                    level INTEGER NOT NULL DEFAULT 0,
                    reason TEXT,
                    channel TEXT NOT NULL DEFAULT 'AUTHORITY',
                    packet_id TEXT,
                    received_late INTEGER NOT NULL DEFAULT 0,
                    payload_json TEXT NOT NULL DEFAULT '{}',
                    UNIQUE(ticket_id, seq)
                );

                CREATE INDEX IF NOT EXISTS idx_event_log_ticket_seq ON event_log(ticket_id, seq);
                CREATE INDEX IF NOT EXISTS idx_event_log_action ON event_log(action);

                -- C1 Persistence Rule: event_log is strictly append-only (no UPDATE or DELETE)
                CREATE TRIGGER IF NOT EXISTS trg_event_log_no_update
                BEFORE UPDATE ON event_log
                BEGIN
                    SELECT RAISE(ABORT, 'event_log is append-only: UPDATE is forbidden');
                END;

                CREATE TRIGGER IF NOT EXISTS trg_event_log_no_delete
                BEFORE DELETE ON event_log
                BEGIN
                    SELECT RAISE(ABORT, 'event_log is append-only: DELETE is forbidden');
                END;

                CREATE TABLE IF NOT EXISTS attachments (
                    id TEXT PRIMARY KEY,
                    ticket_id TEXT NOT NULL,
                    kind TEXT NOT NULL,
                    filename TEXT NOT NULL,
                    content_type TEXT NOT NULL,
                    size_bytes INTEGER NOT NULL,
                    storage_path TEXT NOT NULL,
                    uploaded_at TEXT NOT NULL
                );

                CREATE INDEX IF NOT EXISTS idx_attachments_ticket ON attachments(ticket_id);

                CREATE TABLE IF NOT EXISTS war_rooms (
                    room_id TEXT PRIMARY KEY,
                    ticket_id TEXT UNIQUE NOT NULL,
                    status TEXT NOT NULL DEFAULT 'OPEN',
                    opened_at TEXT NOT NULL,
                    closed_at TEXT,
                    opened_by TEXT NOT NULL,
                    observer_revoked_before TEXT
                );

                CREATE TABLE IF NOT EXISTS war_room_messages (
                    message_id TEXT PRIMARY KEY,
                    room_id TEXT NOT NULL,
                    ticket_id TEXT NOT NULL,
                    sender_id TEXT NOT NULL,
                    sender_role TEXT NOT NULL,
                    ciphertext TEXT NOT NULL,
                    iv TEXT,
                    key_id TEXT NOT NULL,
                    packet_id TEXT UNIQUE,
                    ts_device TEXT NOT NULL,
                    ts_authority TEXT NOT NULL,
                    received_late INTEGER NOT NULL DEFAULT 0
                );

                CREATE INDEX IF NOT EXISTS idx_wr_messages_room ON war_room_messages(room_id, ts_device);

                CREATE TABLE IF NOT EXISTS notifications (
                    id TEXT PRIMARY KEY,
                    ticket_id TEXT NOT NULL,
                    target_role TEXT NOT NULL,
                    target_actor_id TEXT,
                    channel TEXT NOT NULL,
                    label TEXT NOT NULL DEFAULT 'REAL',
                    title TEXT NOT NULL,
                    body TEXT NOT NULL,
                    metadata_json TEXT NOT NULL DEFAULT '{}',
                    created_at TEXT NOT NULL,
                    acknowledged INTEGER NOT NULL DEFAULT 0
                );

                CREATE INDEX IF NOT EXISTS idx_notifications_target ON notifications(target_role, acknowledged);
                """
            )

    def append_event(
        self,
        conn: sqlite3.Connection,
        *,
        ticket_id: str,
        action: str,
        actor_id: str,
        actor_role: str,
        from_state: Optional[str] = None,
        to_state: Optional[str] = None,
        level: int = 0,
        reason: Optional[str] = None,
        channel: str = "AUTHORITY",
        packet_id: Optional[str] = None,
        ts_device: Optional[str] = None,
        ts_authority: Optional[str] = None,
        received_late: bool = False,
        payload: Optional[dict[str, Any]] = None,
    ) -> dict[str, Any]:
        """Append an immutable entry to event_log."""
        row = conn.execute(
            "SELECT COALESCE(MAX(seq), 0) AS max_seq FROM event_log WHERE ticket_id = ?",
            (ticket_id,),
        ).fetchone()
        next_seq = int(row["max_seq"]) + 1
        auth_ts = ts_authority or utc_iso()
        dev_ts = ts_device or auth_ts
        event_id = f"evt_{uuid.uuid4().hex}"
        payload_str = json.dumps(payload or {}, ensure_ascii=False)

        conn.execute(
            """
            INSERT INTO event_log (
                event_id, ticket_id, seq, ts_device, ts_authority,
                actor_id, actor_role, action, from_state, to_state,
                level, reason, channel, packet_id, received_late, payload_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                event_id,
                ticket_id,
                next_seq,
                dev_ts,
                auth_ts,
                actor_id,
                actor_role,
                action,
                from_state,
                to_state,
                level,
                reason,
                channel,
                packet_id,
                1 if received_late else 0,
                payload_str,
            ),
        )
        event_dict = {
            "event_id": event_id,
            "ticket_id": ticket_id,
            "seq": next_seq,
            "ts_device": dev_ts,
            "ts_authority": auth_ts,
            "actor_id": actor_id,
            "actor_role": actor_role,
            "action": action,
            "from_state": from_state,
            "to_state": to_state,
            "level": level,
            "reason": reason,
            "channel": channel,
            "packet_id": packet_id,
            "received_late": received_late,
            "payload": payload or {},
        }
        if self.supabase_sync and self.supabase_sync.enabled:
            self._pending_ticket_ids.add(ticket_id)
            self._pending_events.append(event_dict)
        return event_dict
