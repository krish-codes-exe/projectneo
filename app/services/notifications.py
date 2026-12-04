"""Notification & simulated DEMO/MANUAL dispatch notification service."""

from __future__ import annotations

import json
import sqlite3
import uuid
from typing import Any, Optional

from app.db import Database, utc_iso


class NotificationService:
    """Stores and queries in-app alerts, DEMO SMS gateway messages, and 112 prompts."""

    def __init__(self, db: Database) -> None:
        self.db = db

    def create(
        self,
        conn: sqlite3.Connection,
        *,
        ticket_id: str,
        target_role: str,
        channel: str,
        title: str,
        body: str,
        label: str = "REAL",
        target_actor_id: Optional[str] = None,
        metadata: Optional[dict[str, Any]] = None,
    ) -> dict[str, Any]:
        notif_id = f"ntf_{uuid.uuid4().hex[:16]}"
        created_at = utc_iso()
        meta_json = json.dumps(metadata or {}, ensure_ascii=False)
        conn.execute(
            """
            INSERT INTO notifications (
                id, ticket_id, target_role, target_actor_id,
                channel, label, title, body, metadata_json, created_at, acknowledged
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
            """,
            (
                notif_id,
                ticket_id,
                target_role,
                target_actor_id,
                channel,
                label,
                title,
                body,
                meta_json,
                created_at,
            ),
        )
        return {
            "id": notif_id,
            "ticket_id": ticket_id,
            "target_role": target_role,
            "target_actor_id": target_actor_id,
            "channel": channel,
            "label": label,
            "title": title,
            "body": body,
            "metadata": metadata or {},
            "created_at": created_at,
            "acknowledged": False,
        }

    def list_notifications(
        self,
        *,
        target_role: Optional[str] = None,
        target_actor_id: Optional[str] = None,
        ticket_id: Optional[str] = None,
        unacknowledged_only: bool = False,
        limit: int = 100,
    ) -> list[dict[str, Any]]:
        clauses = ["1=1"]
        params: list[Any] = []
        if target_role:
            clauses.append("target_role = ?")
            params.append(target_role)
        if target_actor_id:
            clauses.append("(target_actor_id = ? OR target_actor_id IS NULL)")
            params.append(target_actor_id)
        if ticket_id:
            clauses.append("ticket_id = ?")
            params.append(ticket_id)
        if unacknowledged_only:
            clauses.append("acknowledged = 0")

        sql = f"""
            SELECT * FROM notifications
            WHERE {' AND '.join(clauses)}
            ORDER BY created_at DESC
            LIMIT ?
        """
        params.append(limit)
        with self.db.connection() as conn:
            rows = conn.execute(sql, params).fetchall()
        return [
            {
                "id": r["id"],
                "ticket_id": r["ticket_id"],
                "target_role": r["target_role"],
                "target_actor_id": r["target_actor_id"],
                "channel": r["channel"],
                "label": r["label"],
                "title": r["title"],
                "body": r["body"],
                "metadata": json.loads(r["metadata_json"]),
                "created_at": r["created_at"],
                "acknowledged": bool(r["acknowledged"]),
            }
            for r in rows
        ]

    def acknowledge(self, notification_id: str) -> bool:
        with self.db.connection() as conn:
            cur = conn.execute(
                "UPDATE notifications SET acknowledged = 1 WHERE id = ?",
                (notification_id,),
            )
            return cur.rowcount > 0
