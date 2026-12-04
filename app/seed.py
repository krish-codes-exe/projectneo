"""Default venue zones, zone adjacency graph, volunteers, and demo actors."""

from __future__ import annotations

import json
from datetime import timedelta

from app.auth import hash_pin
from app.config import Settings
from app.db import Database, utc_iso, utc_now
from app.models import ActorRole, CrowdLevel, VolunteerStatus

DEFAULT_ZONES = [
    {
        "id": "GATE_1",
        "name": "North Entrance Gate 1",
        "crowd_level": CrowdLevel.GREEN.value,
        "adjacent_zones": ["MAIN_STAGE", "PARKING_NORTH", "GATE_2"],
    },
    {
        "id": "GATE_2",
        "name": "East Gate 2",
        "crowd_level": CrowdLevel.GREEN.value,
        "adjacent_zones": ["GATE_1", "FOOD_COURT", "GATE_3"],
    },
    {
        "id": "GATE_3",
        "name": "South Gate 3",
        "crowd_level": CrowdLevel.GREEN.value,
        "adjacent_zones": ["GATE_2", "MEDICAL_TENT", "FOOD_COURT"],
    },
    {
        "id": "MAIN_STAGE",
        "name": "Main Stage Arena",
        "crowd_level": CrowdLevel.AMBER.value,
        "adjacent_zones": ["GATE_1", "FOOD_COURT", "BACKSTAGE", "MEDICAL_TENT"],
    },
    {
        "id": "FOOD_COURT",
        "name": "Central Food Court",
        "crowd_level": CrowdLevel.GREEN.value,
        "adjacent_zones": ["MAIN_STAGE", "GATE_2", "GATE_3", "MEDICAL_TENT"],
    },
    {
        "id": "MEDICAL_TENT",
        "name": "First Aid & Medical Tent",
        "crowd_level": CrowdLevel.GREEN.value,
        "adjacent_zones": ["MAIN_STAGE", "FOOD_COURT", "GATE_3"],
    },
    {
        "id": "BACKSTAGE",
        "name": "Backstage & Operations",
        "crowd_level": CrowdLevel.GREEN.value,
        "adjacent_zones": ["MAIN_STAGE", "PARKING_NORTH"],
    },
    {
        "id": "PARKING_NORTH",
        "name": "North Parking Lot",
        "crowd_level": CrowdLevel.GREEN.value,
        "adjacent_zones": ["GATE_1", "BACKSTAGE"],
    },
]


def seed_defaults(db: Database, settings: Settings) -> None:
    """Idempotently seed zones, demo actors, and initial volunteers if empty."""
    now_dt = utc_now()
    now_iso = utc_iso(now_dt)

    with db.connection() as conn:
        zone_count = conn.execute("SELECT COUNT(*) AS c FROM zones").fetchone()["c"]
        if zone_count == 0:
            for z in DEFAULT_ZONES:
                conn.execute(
                    "INSERT INTO zones (id, name, crowd_level, adjacent_zones_json) VALUES (?, ?, ?, ?)",
                    (z["id"], z["name"], z["crowd_level"], json.dumps(z["adjacent_zones"])),
                )

        actor_count = conn.execute("SELECT COUNT(*) AS c FROM actors").fetchone()["c"]
        if actor_count == 0:
            actors = [
                ("cmd_lead", ActorRole.COMMANDER.value, "Commander Lead", "1111", "BACKSTAGE", None),
                ("cmd_ops", ActorRole.COMMANDER.value, "Ops Commander", "1111", "BACKSTAGE", None),
                ("vol_1", ActorRole.VOLUNTEER.value, "Volunteer Asha", "2222", "GATE_3", None),
                ("vol_2", ActorRole.VOLUNTEER.value, "Volunteer Kabir", "2222", "MAIN_STAGE", None),
                ("vol_3", ActorRole.VOLUNTEER.value, "Volunteer Meera", "2222", "FOOD_COURT", None),
                ("dept_med", ActorRole.INTERNAL_DEPT.value, "Campus Medical Team", "3333", "MEDICAL_TENT", "MEDICAL"),
                ("dept_sec", ActorRole.INTERNAL_DEPT.value, "Campus Security/IT", "3333", "BACKSTAGE", "OTHER"),
            ]
            for aid, role, name, pin, zone, dept in actors:
                conn.execute(
                    """
                    INSERT INTO actors (actor_id, role, name, pin_hash, zone, department, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    (aid, role, name, hash_pin(pin, settings.secret_key), zone, dept, now_iso),
                )

        vol_count = conn.execute("SELECT COUNT(*) AS c FROM volunteers").fetchone()["c"]
        if vol_count == 0:
            vols = [
                ("vol_1", "Volunteer Asha", "GATE_3", VolunteerStatus.FREE.value, utc_iso(now_dt - timedelta(minutes=15))),
                ("vol_2", "Volunteer Kabir", "MAIN_STAGE", VolunteerStatus.FREE.value, utc_iso(now_dt - timedelta(minutes=10))),
                ("vol_3", "Volunteer Meera", "FOOD_COURT", VolunteerStatus.FREE.value, utc_iso(now_dt - timedelta(minutes=20))),
            ]
            for vid, name, zone, st, idle_at in vols:
                conn.execute(
                    """
                    INSERT INTO volunteers (id, name, zone, status, phone, last_idle_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    (vid, name, zone, st, None, idle_at, now_iso),
                )
