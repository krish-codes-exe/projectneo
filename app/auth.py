"""Authentication, password/PIN hashing, and role-based access helpers."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time
from typing import Optional

from fastapi import Depends, Header, HTTPException, Query, status

from app.config import Settings
from app.db import Database
from app.models import ActorRole, AuthUser
from app.services.war_room import WarRoomService


def hash_pin(pin: str, secret_key: str) -> str:
    return hmac.new(secret_key.encode("utf-8"), pin.encode("utf-8"), hashlib.sha256).hexdigest()


class AuthManager:
    """Issues and verifies HMAC-SHA256 bearer tokens for Authority Node actors."""

    def __init__(self, db: Database, settings: Settings, war_room: WarRoomService) -> None:
        self.db = db
        self.settings = settings
        self.war_room = war_room

    def authenticate(self, actor_id: str, pin: str) -> dict[str, str]:
        with self.db.connection() as conn:
            row = conn.execute("SELECT * FROM actors WHERE actor_id = ?", (actor_id,)).fetchone()
            if not row:
                raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")
            expected = hash_pin(pin, self.settings.secret_key)
            if not hmac.compare_digest(row["pin_hash"], expected):
                raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")

            now_epoch = int(time.time())
            payload = {
                "typ": "actor",
                "actor_id": row["actor_id"],
                "role": row["role"],
                "name": row["name"],
                "zone": row["zone"],
                "department": row["department"],
                "iat": now_epoch,
                "exp": now_epoch + self.settings.auth_token_ttl_seconds,
            }
            token = self._sign(payload)
            return {
                "access_token": token,
                "token_type": "bearer",
                "actor_id": row["actor_id"],
                "role": row["role"],
                "name": row["name"],
            }

    def verify_bearer(self, authorization: Optional[str]) -> AuthUser:
        if not authorization or not authorization.lower().startswith("bearer "):
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Missing bearer token")
        token = authorization.split(" ", 1)[1].strip()
        payload = self._verify(token)
        if payload.get("typ") != "actor":
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid actor token")
        return AuthUser(
            actor_id=payload["actor_id"],
            role=ActorRole(payload["role"]),
            name=payload["name"],
            zone=payload.get("zone"),
            metadata={"department": payload.get("department")},
        )

    def resolve_war_room_viewer(
        self,
        *,
        authorization: Optional[str],
        observer_token: Optional[str],
        ticket_id: str,
    ) -> AuthUser:
        if observer_token:
            obs = self.war_room.verify_observer_token(observer_token)
            # Ensure token matches requested ticket (or its root)
            with self.db.connection() as conn:
                root_id = self.war_room._resolve_root_ticket_id(conn, ticket_id)
            if obs.get("ticket_id") != root_id:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Observer token is not valid for this ticket",
                )
            return AuthUser(
                actor_id=f"observer:{obs.get('label', 'guest')}",
                role=ActorRole.OBSERVER,
                name=obs.get("label", "Observer"),
                room_id=obs["room_id"],
                ticket_id=obs["ticket_id"],
            )
        return self.verify_bearer(authorization)

    def _sign(self, payload: dict) -> str:
        raw = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
        b64 = base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")
        sig = hmac.new(
            self.settings.secret_key.encode("utf-8"),
            b64.encode("ascii"),
            hashlib.sha256,
        ).hexdigest()
        return f"{b64}.{sig}"

    def _verify(self, token: str) -> dict:
        try:
            b64, sig = token.split(".", 1)
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Malformed bearer token") from exc
        expected = hmac.new(
            self.settings.secret_key.encode("utf-8"),
            b64.encode("ascii"),
            hashlib.sha256,
        ).hexdigest()
        if not hmac.compare_digest(sig, expected):
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid bearer signature")
        padding = "=" * (-len(b64) % 4)
        payload = json.loads(base64.urlsafe_b64decode(b64 + padding).decode("utf-8"))
        if int(payload.get("exp", 0)) < int(time.time()):
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Bearer token expired")
        return payload


def require_roles(auth_manager: AuthManager, *allowed: ActorRole):
    def _dep(authorization: Optional[str] = Header(default=None)) -> AuthUser:
        user = auth_manager.verify_bearer(authorization)
        if allowed and user.role not in allowed:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Role {user.role.value} is not permitted for this action",
            )
        return user

    return Depends(_dep)


def optional_actor(auth_manager: AuthManager):
    def _dep(authorization: Optional[str] = Header(default=None)) -> Optional[AuthUser]:
        if not authorization:
            return None
        return auth_manager.verify_bearer(authorization)

    return Depends(_dep)


def war_room_viewer(auth_manager: AuthManager):
    def _dep(
        ticket_id: str,
        authorization: Optional[str] = Header(default=None),
        observer_token: Optional[str] = Query(default=None),
    ) -> AuthUser:
        return auth_manager.resolve_war_room_viewer(
            authorization=authorization,
            observer_token=observer_token,
            ticket_id=ticket_id,
        )

    return Depends(_dep)
