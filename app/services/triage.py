"""Deterministic auto-triage engine (Section 6)."""

from __future__ import annotations

import sqlite3
from dataclasses import dataclass
from datetime import timedelta

from app.db import parse_iso
from app.models import (
    COMPATIBLE_TYPE_GROUPS,
    CrowdLevel,
    Priority,
    ProblemType,
    Severity,
    TicketStatus,
)

SEVERITY_WEIGHTS: dict[Severity, int] = {
    Severity.LOW: 10,
    Severity.MEDIUM: 25,
    Severity.URGENT: 45,
}

TYPE_WEIGHTS: dict[ProblemType, int] = {
    ProblemType.STAMPEDE_RISK: 30,
    ProblemType.FIRE_SMOKE: 30,
    ProblemType.MEDICAL: 25,
    ProblemType.FIGHT: 15,
    ProblemType.SECURITY: 10,
    ProblemType.CROWD: 10,
    ProblemType.LOST_PERSON: 5,
    ProblemType.TECH_POWER_FAILURE: 5,
}

CROWD_BONUS: dict[CrowdLevel, int] = {
    CrowdLevel.GREEN: 0,
    CrowdLevel.AMBER: 5,
    CrowdLevel.RED: 10,
}


@dataclass
class TriageResult:
    score: int
    priority: Priority
    critical: bool
    possible_duplicates: list[str]
    breakdown: dict[str, int]


def are_types_compatible(a: ProblemType, b: ProblemType) -> bool:
    if a == b:
        return True
    return any(a in group and b in group for group in COMPATIBLE_TYPE_GROUPS)


def evaluate_triage(
    conn: sqlite3.Connection,
    *,
    ticket_id: str,
    problem_type: ProblemType,
    severity: Severity,
    zone: str,
    ts_authority_iso: str,
    duplicate_window_seconds: int = 300,
) -> TriageResult:
    """Compute deterministic priority score and find possible duplicate tickets."""
    zone_row = conn.execute(
        "SELECT crowd_level FROM zones WHERE id = ?",
        (zone,),
    ).fetchone()
    crowd_level = CrowdLevel(zone_row["crowd_level"]) if zone_row else CrowdLevel.GREEN

    # Find nearby active/recent tickets in the same zone within 5 minutes
    now_dt = parse_iso(ts_authority_iso)
    window_start = now_dt - timedelta(seconds=duplicate_window_seconds)

    candidates = conn.execute(
        """
        SELECT id, type, ts_authority, status, duplicate_of
        FROM tickets
        WHERE zone = ?
          AND id != ?
          AND duplicate_of IS NULL
          AND status != ?
        ORDER BY ts_authority ASC
        """,
        (zone, ticket_id, TicketStatus.CLOSED.value),
    ).fetchall()

    possible_duplicates: list[str] = []
    for row in candidates:
        row_dt = parse_iso(row["ts_authority"])
        if row_dt is None or row_dt < window_start:
            continue
        other_type = ProblemType(row["type"])
        if are_types_compatible(problem_type, other_type):
            possible_duplicates.append(row["id"])

    sev_w = SEVERITY_WEIGHTS[severity]
    type_w = TYPE_WEIGHTS[problem_type]
    dup_b = min(15, 5 * len(possible_duplicates))
    crowd_b = CROWD_BONUS[crowd_level]

    score = sev_w + type_w + dup_b + crowd_b
    if score >= 60:
        priority = Priority.P1
        critical = True
    elif score >= 40:
        priority = Priority.P2
        critical = False
    else:
        priority = Priority.P3
        critical = False

    return TriageResult(
        score=score,
        priority=priority,
        critical=critical,
        possible_duplicates=possible_duplicates,
        breakdown={
            "severity_weight": sev_w,
            "type_weight": type_w,
            "duplicate_bonus": dup_b,
            "crowd_bonus": crowd_b,
        },
    )
