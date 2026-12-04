"""Zone-based nearest free volunteer assignment engine (Section 7)."""

from __future__ import annotations

import json
import sqlite3
from collections import deque
from typing import Optional

from app.models import TicketStatus, VolunteerStatus


def _zone_distance_order(conn: sqlite3.Connection, origin_zone: str) -> list[tuple[str, int]]:
    """Return zones ordered by BFS hop distance from origin_zone."""
    rows = conn.execute("SELECT id, adjacent_zones_json FROM zones").fetchall()
    adj: dict[str, list[str]] = {}
    for row in rows:
        adj[row["id"]] = json.loads(row["adjacent_zones_json"])

    if origin_zone not in adj:
        return [(origin_zone, 0)]

    visited: set[str] = {origin_zone}
    queue: deque[tuple[str, int]] = deque([(origin_zone, 0)])
    ordered: list[tuple[str, int]] = []

    while queue:
        zone_id, dist = queue.popleft()
        ordered.append((zone_id, dist))
        for neighbor in adj.get(zone_id, []):
            if neighbor not in visited:
                visited.add(neighbor)
                queue.append((neighbor, dist + 1))

    # Include any disconnected zones at the end as a last-resort fallback
    for zone_id in adj:
        if zone_id not in visited:
            ordered.append((zone_id, 999))
    return ordered


def find_nearest_free_volunteer(
    conn: sqlite3.Connection,
    *,
    ticket_zone: str,
    exclude_volunteer_ids: Optional[set[str]] = None,
) -> Optional[dict]:
    """
    Pick the nearest free volunteer by zone hop distance, breaking ties by longest idle time.
    A volunteer is free iff status == 'FREE' and not assigned_to any active non-closed ticket.
    """
    excluded = exclude_volunteer_ids or set()
    zone_distances = _zone_distance_order(conn, ticket_zone)

    for zone_id, distance in zone_distances:
        rows = conn.execute(
            """
            SELECT v.*
            FROM volunteers v
            WHERE v.zone = ?
              AND v.status = ?
              AND NOT EXISTS (
                  SELECT 1 FROM tickets t
                  WHERE t.assigned_to = v.id
                    AND t.status != ?
              )
            ORDER BY v.last_idle_at ASC
            """,
            (zone_id, VolunteerStatus.FREE.value, TicketStatus.CLOSED.value),
        ).fetchall()

        for row in rows:
            if row["id"] in excluded:
                continue
            return {
                "id": row["id"],
                "name": row["name"],
                "zone": row["zone"],
                "status": row["status"],
                "distance": distance,
                "last_idle_at": row["last_idle_at"],
            }

    return None
