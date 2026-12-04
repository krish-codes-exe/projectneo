"""EventShield Authority Node configuration and domain constants."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv

load_dotenv()


def _env_int(name: str, default: int) -> int:
    raw = os.getenv(name)
    if raw is None or raw == "":
        return default
    return int(raw)


def _env_float(name: str, default: float) -> float:
    raw = os.getenv(name)
    if raw is None or raw == "":
        return default
    return float(raw)


@dataclass
class Settings:
    """Runtime settings for the EventShield Authority Node."""

    host: str = os.getenv("ES_HOST", "0.0.0.0")
    port: int = _env_int("ES_PORT", 8000)
    db_path: Path = Path(os.getenv("ES_DB_PATH", "data/eventshield.db"))
    upload_dir: Path = Path(os.getenv("ES_UPLOAD_DIR", "data/attachments"))
    secret_key: str = os.getenv("ES_SECRET_KEY", "eventshield-dev-authority-secret-key")
    observer_token_ttl_seconds: int = _env_int("ES_OBSERVER_TOKEN_TTL_SECONDS", 3600)
    auth_token_ttl_seconds: int = _env_int("ES_AUTH_TOKEN_TTL_SECONDS", 43200)

    # Awaiting review period: 2 minutes (120 seconds)
    t_feedback_seconds: int = _env_int("ES_T_FEEDBACK_SECONDS", 120)
    t_review_seconds: int = _env_int("ES_T_REVIEW_SECONDS", 120)

    t_accept_seconds: dict[str, int] = field(
        default_factory=lambda: {
            "P1": _env_int("ES_T_ACCEPT_P1_SECONDS", 60),
            "P2": _env_int("ES_T_ACCEPT_P2_SECONDS", 180),
            "P3": _env_int("ES_T_ACCEPT_P3_SECONDS", 300),
        }
    )
    t_verify_seconds: dict[str, int] = field(
        default_factory=lambda: {
            "P1": _env_int("ES_T_VERIFY_P1_SECONDS", 120),
            "P2": _env_int("ES_T_VERIFY_P2_SECONDS", 300),
            "P3": _env_int("ES_T_VERIFY_P3_SECONDS", 600),
        }
    )
    t_dept_seconds: dict[str, int] = field(
        default_factory=lambda: {
            "P1": _env_int("ES_T_DEPT_P1_SECONDS", 120),
            "P2": _env_int("ES_T_DEPT_P2_SECONDS", 300),
            "P3": _env_int("ES_T_DEPT_P3_SECONDS", 600),
        }
    )

    duplicate_window_seconds: int = _env_int("ES_DUPLICATE_WINDOW_SECONDS", 300)
    received_late_threshold_seconds: int = _env_int("ES_RECEIVED_LATE_THRESHOLD_SECONDS", 30)
    timer_tick_seconds: float = _env_float("ES_TIMER_TICK_SECONDS", 1.0)
    enable_background_scheduler: bool = os.getenv("ES_ENABLE_SCHEDULER", "true").lower() == "true"

    track_rate_limit_per_min: int = _env_int("ES_TRACK_RATE_LIMIT_PER_MIN", 30)
    chat_rate_limit_per_min: int = _env_int("ES_CHAT_RATE_LIMIT_PER_MIN", 60)
    chat_max_bytes: int = _env_int("ES_CHAT_MAX_BYTES", 4096)
    core_description_max_chars: int = _env_int("ES_CORE_DESCRIPTION_MAX_CHARS", 500)

    supabase_url: str = os.getenv("SUPABASE_URL", "")
    supabase_service_role_key: str = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "")
    frontend_dist_dir: Path = Path(
        os.getenv(
            "ES_FRONTEND_DIST",
            str(Path(__file__).resolve().parent.parent / "frontend" / "apps" / "web" / "dist"),
        )
    )


def get_settings() -> Settings:
    return Settings()
