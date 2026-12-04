"""Optional asynchronous Supabase PostgREST mirror for Authority Node state.

Local SQLite remains the offline-first source of truth; when SUPABASE_URL and
SUPABASE_SERVICE_ROLE_KEY are configured, mutations are mirrored in order on a
background worker thread so LAN/offline operation is never blocked.
"""

from __future__ import annotations

import json
import logging
import re
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Optional

try:
    import httpx
except ImportError:
    httpx = None  # type: ignore[assignment]
    import requests

logger = logging.getLogger("eventshield.supabase")

_DASHBOARD_RE = re.compile(r"^https?://supabase\.com/dashboard/project/([a-z0-9-]+)", re.IGNORECASE)


def normalize_supabase_url(raw_url: str) -> str:
    cleaned = (raw_url or "").strip().rstrip("/")
    if not cleaned:
        return ""
    match = _DASHBOARD_RE.match(cleaned)
    if match:
        ref = match.group(1)
        normalized = f"https://{ref}.supabase.co"
        logger.warning(
            "SUPABASE_URL looks like a dashboard URL (%s); normalized to API URL %s",
            cleaned,
            normalized,
        )
        return normalized
    return cleaned


class SupabaseSyncService:
    """Non-blocking, ordered PostgREST mirror for zones, volunteers, tickets, event_log, and war rooms."""

    def __init__(self, supabase_url: str, service_role_key: str) -> None:
        self.base_url = normalize_supabase_url(supabase_url)
        self.key = (service_role_key or "").strip()
        self.enabled = bool(self.base_url and self.key)
        self.last_error: Optional[str] = None
        self.synced_count: int = 0
        self._executor: Optional[ThreadPoolExecutor] = (
            ThreadPoolExecutor(max_workers=1, thread_name_prefix="supabase-sync")
            if self.enabled
            else None
        )

        if self.enabled and self.key.startswith("sb_publishable_"):
            logger.warning(
                "SUPABASE_SERVICE_ROLE_KEY starts with 'sb_publishable_'; RLS may reject writes. "
                "Use the secret/service_role key from Supabase Project Settings -> API Keys."
            )

    def _headers(self, prefer: str = "resolution=merge-duplicates,return=minimal") -> dict[str, str]:
        return {
            "apikey": self.key,
            "Authorization": f"Bearer {self.key}",
            "Content-Type": "application/json",
            "Prefer": prefer,
        }

    def _post(self, table: str, payload: Any, *, on_conflict: Optional[str] = None, prefer: str = "resolution=merge-duplicates,return=minimal") -> None:
        if not self.enabled:
            return
        url = f"{self.base_url}/rest/v1/{table}"
        params = {"on_conflict": on_conflict} if on_conflict else None
        try:
            if httpx is not None:
                with httpx.Client(timeout=8.0) as client:
                    resp = client.post(url, params=params, headers=self._headers(prefer), json=payload)
            else:
                resp = requests.post(url, params=params, headers=self._headers(prefer), json=payload, timeout=8.0)
            if resp.status_code >= 400:
                self.last_error = f"{table} HTTP {resp.status_code}: {resp.text[:200]}"
                logger.warning("Supabase sync failed for %s: %s", table, self.last_error)
            else:
                self.last_error = None
                self.synced_count += 1
        except Exception as exc:
            self.last_error = f"{table}: {exc}"
            logger.warning("Supabase sync error for %s: %s", table, exc)

    def _submit(self, fn: Any, *args: Any, **kwargs: Any) -> None:
        if self._executor is not None:
            self._executor.submit(fn, *args, **kwargs)

    def sync_initial_reference_data(self, zones: list[dict[str, Any]], volunteers: list[dict[str, Any]]) -> None:
        if not self.enabled:
            return
        if zones:
            self._submit(self._post, "zones", zones, on_conflict="id")
        if volunteers:
            self._submit(self._post, "volunteers", volunteers, on_conflict="id")

    def sync_ticket_row(self, row_dict: dict[str, Any]) -> None:
        if not self.enabled:
            return
        payload = {
            "id": row_dict["id"],
            "status": row_dict["status"],
            "priority": row_dict["priority"],
            "priority_score": row_dict["priority_score"],
            "critical": bool(row_dict["critical"]),
            "type": row_dict["type"],
            "severity": row_dict["severity"],
            "zone": row_dict["zone"],
            "landmark": row_dict.get("landmark", ""),
            "description": row_dict.get("description", ""),
            "source": row_dict["source"],
            "assigned_to": row_dict.get("assigned_to"),
            "solved_by": row_dict.get("solved_by"),
            "departments": json.loads(row_dict.get("departments_json", "[]")),
            "dept_status": json.loads(row_dict.get("dept_status_json", "{}")),
            "duplicate_of": row_dict.get("duplicate_of"),
            "possible_duplicates": json.loads(row_dict.get("possible_duplicates_json", "[]")),
            "level": row_dict.get("level", 0),
            "reopen_count": row_dict.get("reopen_count", 0),
            "ts_device": row_dict["ts_device"],
            "ts_authority": row_dict["ts_authority"],
            "ts_closed": row_dict.get("ts_closed"),
            "close_reason": row_dict.get("close_reason"),
            "attachment_refs": json.loads(row_dict.get("attachment_refs_json", "[]")),
            "contact_ref": row_dict.get("contact_ref"),
            "locked": bool(row_dict.get("locked", 0)),
            "packet_id": row_dict.get("packet_id"),
        }
        self._submit(self._post, "tickets", payload, on_conflict="id")

    def sync_event(self, event: dict[str, Any]) -> None:
        if not self.enabled:
            return
        payload = {
            "ticket_id": event["ticket_id"],
            "seq": event["seq"],
            "ts_device": event["ts_device"],
            "ts_authority": event["ts_authority"],
            "actor_id": event["actor_id"],
            "actor_role": event["actor_role"],
            "action": event["action"],
            "from_state": event.get("from_state"),
            "to_state": event.get("to_state"),
            "level": event.get("level", 0),
            "reason": event.get("reason"),
            "channel": event.get("channel", "AUTHORITY"),
            "packet_id": event.get("packet_id"),
            "received_late": bool(event.get("received_late", False)),
            "payload": event.get("payload", {}),
        }
        self._submit(
            self._post,
            "event_log",
            payload,
            on_conflict="ticket_id,seq",
            prefer="resolution=ignore-duplicates,return=minimal",
        )

    def sync_war_room(self, room: dict[str, Any]) -> None:
        if not self.enabled:
            return
        payload = {
            "room_id": room["room_id"],
            "ticket_id": room["ticket_id"],
            "status": room["status"],
            "opened_at": room["opened_at"],
            "closed_at": room.get("closed_at"),
            "opened_by": room["opened_by"],
        }
        self._submit(self._post, "war_rooms", payload, on_conflict="room_id")

    def sync_war_room_message(self, msg: dict[str, Any]) -> None:
        if not self.enabled:
            return
        payload = {
            "room_id": msg["room_id"],
            "ticket_id": msg["ticket_id"],
            "sender_id": msg["sender_id"],
            "sender_role": msg["sender_role"],
            "ciphertext": msg["ciphertext"],
            "iv": msg.get("iv"),
            "key_id": msg["key_id"],
            "packet_id": msg.get("packet_id"),
            "ts_device": msg["ts_device"],
            "ts_authority": msg["ts_authority"],
            "received_late": bool(msg.get("received_late", False)),
        }
        self._submit(
            self._post,
            "war_room_messages",
            payload,
            on_conflict="packet_id",
            prefer="resolution=ignore-duplicates,return=minimal",
        )

    def shutdown(self) -> None:
        if self._executor is not None:
            self._executor.shutdown(wait=False)
