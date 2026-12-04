"""Analytics dashboard computed from append-only event_log and tickets (Section 12)."""

from __future__ import annotations

import json
from collections import defaultdict
from statistics import median
from typing import Any, Optional

from app.db import Database, parse_iso
from app.models import CloseReason, TicketStatus


def _duration_stats(values: list[float]) -> dict[str, Optional[float]]:
    if not values:
        return {"count": 0, "avg_seconds": None, "median_seconds": None, "min_seconds": None, "max_seconds": None}
    sorted_vals = sorted(values)
    return {
        "count": len(sorted_vals),
        "avg_seconds": round(sum(sorted_vals) / len(sorted_vals), 2),
        "median_seconds": round(float(median(sorted_vals)), 2),
        "min_seconds": round(sorted_vals[0], 2),
        "max_seconds": round(sorted_vals[-1], 2),
    }


class AnalyticsService:
    """Computes response-time metrics, escalation counts, hotspots, and rates across all tickets."""

    def __init__(self, db: Database) -> None:
        self.db = db

    def compute_summary(self) -> dict[str, Any]:
        with self.db.connection() as conn:
            tickets = conn.execute("SELECT * FROM tickets").fetchall()
            events = conn.execute(
                "SELECT * FROM event_log ORDER BY ticket_id ASC, seq ASC"
            ).fetchall()

        events_by_ticket: dict[str, list[Any]] = defaultdict(list)
        for ev in events:
            events_by_ticket[ev["ticket_id"]].append(ev)

        ack_durations: list[float] = []
        verify_durations: list[float] = []
        dispatch_durations: list[float] = []
        confirm_durations: list[float] = []
        resolve_durations: list[float] = []

        total_tickets = len(tickets)
        open_tickets = 0
        closed_tickets = 0
        false_alarms = 0
        reopened_tickets = 0
        received_late_tickets = 0

        escalations_by_level: dict[str, int] = {"L0": 0, "L1": 0, "L2": 0, "L3": 0}
        escalations_per_ticket: dict[str, int] = {}
        total_escalations = 0

        no_reply_total = 0
        no_reply_by_volunteer: dict[str, int] = defaultdict(int)

        hotspots_by_zone: dict[str, int] = defaultdict(int)
        hotspots_by_type: dict[str, int] = defaultdict(int)
        hotspots_by_hour: dict[str, int] = defaultdict(int)
        hotspots_zone_type: dict[str, dict[str, int]] = defaultdict(lambda: defaultdict(int))
        duplicates_by_zone: dict[str, int] = defaultdict(int)

        for t in tickets:
            tid = t["id"]
            if t["status"] == TicketStatus.CLOSED.value:
                closed_tickets += 1
            else:
                open_tickets += 1

            if t["close_reason"] == CloseReason.FALSE_ALARM.value:
                false_alarms += 1
            if int(t["reopen_count"]) > 0:
                reopened_tickets += 1
            if int(t["received_late"]):
                received_late_tickets += 1
            if t["duplicate_of"]:
                duplicates_by_zone[t["zone"]] += 1

            hotspots_by_zone[t["zone"]] += 1
            hotspots_by_type[t["type"]] += 1
            hotspots_zone_type[t["zone"]][t["type"]] += 1

            ts_auth = parse_iso(t["ts_authority"])
            if ts_auth:
                hour_bucket = ts_auth.strftime("%Y-%m-%dT%H:00Z")
                hotspots_by_hour[hour_bucket] += 1

            # Extract first timestamps per milestone state from event_log
            first_state_ts: dict[str, Any] = {}
            ticket_esc_count = 0

            for ev in events_by_ticket.get(tid, []):
                ts_ev = parse_iso(ev["ts_authority"])
                to_state = ev["to_state"]
                if to_state and to_state not in first_state_ts and ts_ev:
                    first_state_ts[to_state] = ts_ev

                if ev["action"] == "ESCALATE":
                    total_escalations += 1
                    ticket_esc_count += 1
                    lvl_key = f"L{ev['level']}"
                    if lvl_key in escalations_by_level:
                        escalations_by_level[lvl_key] += 1

                if ev["action"] == "NO_REPLY":
                    no_reply_total += 1
                    payload = json.loads(ev["payload_json"])
                    vol_id = payload.get("volunteer_id")
                    if vol_id:
                        no_reply_by_volunteer[vol_id] += 1

            if ticket_esc_count > 0:
                escalations_per_ticket[tid] = ticket_esc_count

            t_reported = first_state_ts.get(TicketStatus.REPORTED.value) or ts_auth
            t_triaged = first_state_ts.get(TicketStatus.TRIAGED.value)
            t_accepted = first_state_ts.get(TicketStatus.ACCEPTED.value)
            t_verified = first_state_ts.get(TicketStatus.VERIFIED.value)
            t_dispatched = first_state_ts.get(TicketStatus.DISPATCHED.value)
            t_confirmed = first_state_ts.get(TicketStatus.DEPT_CONFIRMED.value)
            t_resolved = first_state_ts.get(TicketStatus.RESOLVED.value)

            if t_reported and t_accepted:
                ack_durations.append(max(0.0, (t_accepted - t_reported).total_seconds()))
            verify_start = t_accepted or t_triaged
            if verify_start and t_verified:
                verify_durations.append(max(0.0, (t_verified - verify_start).total_seconds()))
            if t_verified and t_dispatched:
                dispatch_durations.append(max(0.0, (t_dispatched - t_verified).total_seconds()))
            if t_dispatched and t_confirmed:
                confirm_durations.append(max(0.0, (t_confirmed - t_dispatched).total_seconds()))
            if t_reported and t_resolved:
                resolve_durations.append(max(0.0, (t_resolved - t_reported).total_seconds()))

        return {
            "totals": {
                "total_tickets": total_tickets,
                "open_tickets": open_tickets,
                "closed_tickets": closed_tickets,
                "received_late_tickets": received_late_tickets,
            },
            "timings": {
                "time_to_acknowledge": _duration_stats(ack_durations),
                "time_to_verify": _duration_stats(verify_durations),
                "time_to_dispatch": _duration_stats(dispatch_durations),
                "time_to_dept_confirmation": _duration_stats(confirm_durations),
                "time_to_resolve": _duration_stats(resolve_durations),
            },
            "escalations": {
                "total_escalations": total_escalations,
                "by_level": escalations_by_level,
                "per_ticket": escalations_per_ticket,
            },
            "no_reply": {
                "total": no_reply_total,
                "by_volunteer": dict(no_reply_by_volunteer),
            },
            "rates": {
                "false_alarm_count": false_alarms,
                "false_alarm_rate": round(false_alarms / total_tickets, 4) if total_tickets else 0.0,
                "reopen_count": reopened_tickets,
                "reopen_rate": round(reopened_tickets / total_tickets, 4) if total_tickets else 0.0,
            },
            "hotspots": {
                "by_zone": dict(hotspots_by_zone),
                "by_type": dict(hotspots_by_type),
                "by_hour": dict(hotspots_by_hour),
                "by_zone_and_type": {z: dict(types) for z, types in hotspots_zone_type.items()},
            },
            "duplicates": {
                "total_merged": sum(duplicates_by_zone.values()),
                "by_zone": dict(duplicates_by_zone),
            },
        }
