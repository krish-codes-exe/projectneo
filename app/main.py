"""FastAPI application entrypoint and REST + WebSocket LAN Relay routes."""

from __future__ import annotations

import asyncio
import json
import uuid
from contextlib import asynccontextmanager
from typing import Optional

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile, WebSocket, WebSocketDisconnect, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.auth import AuthManager, hash_pin, optional_actor, require_roles, war_room_viewer
from app.config import Settings, get_settings
from app.db import Database, utc_iso
from app.models import (
    SUGGESTED_DEPARTMENTS,
    ActorRole,
    AuthUser,
    CloseTicketRequest,
    ContactAttachmentRequest,
    CoreTicketCreate,
    DeclineRequest,
    Department,
    DepartmentConfirmRequest,
    DispatchRequest,
    ExternalHandoff112Request,
    FeedbackRequest,
    LoginRequest,
    MergeDuplicateRequest,
    ObserverLinkRequest,
    OnSiteNotesRequest,
    PriorityOverrideRequest,
    ProblemType,
    ReopenTicketRequest,
    ResolveTicketRequest,
    TicketSource,
    TicketStatus,
    VerifyTicketRequest,
    VolunteerCreateRequest,
    VolunteerStatus,
    VolunteerUpdateStatusRequest,
    WarRoomMessageCreate,
    ZoneCreateRequest,
    ZoneCrowdUpdateRequest,
)
from app.rate_limit import SlidingWindowRateLimiter
from app.seed import seed_defaults
from app.services.analytics import AnalyticsService
from app.services.notifications import NotificationService
from app.services.realtime import RealtimeHub
from app.services.supabase_sync import SupabaseSyncService
from app.services.tickets import TicketService
from app.services.timers import TimerScheduler
from app.services.war_room import WarRoomService


def create_app(settings: Optional[Settings] = None) -> FastAPI:
    cfg = settings or get_settings()
    supabase_sync = SupabaseSyncService(cfg.supabase_url, cfg.supabase_service_role_key)
    db = Database(cfg.db_path, supabase_sync=supabase_sync)
    seed_defaults(db, cfg)

    if supabase_sync.enabled:
        with db.connection() as conn:
            z_rows = [
                {
                    "id": r["id"],
                    "name": r["name"],
                    "crowd_level": r["crowd_level"],
                    "adjacent_zones": json.loads(r["adjacent_zones_json"]),
                }
                for r in conn.execute("SELECT * FROM zones").fetchall()
            ]
            v_rows = [
                {
                    "id": r["id"],
                    "name": r["name"],
                    "zone": r["zone"],
                    "status": r["status"],
                    "phone": r["phone"],
                    "last_idle_at": r["last_idle_at"],
                    "updated_at": r["updated_at"],
                }
                for r in conn.execute("SELECT * FROM volunteers").fetchall()
            ]
        supabase_sync.sync_initial_reference_data(z_rows, v_rows)

    realtime = RealtimeHub()
    notifications = NotificationService(db)
    war_room = WarRoomService(db, cfg, realtime)
    ticket_service = TicketService(db, cfg, notifications, war_room, realtime)
    analytics = AnalyticsService(db)
    scheduler = TimerScheduler(db, cfg, ticket_service, notifications, realtime)
    auth_manager = AuthManager(db, cfg, war_room)
    rate_limiter = SlidingWindowRateLimiter()

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        realtime.set_loop(asyncio.get_running_loop())
        if cfg.enable_background_scheduler:
            await scheduler.start()
        try:
            yield
        finally:
            await scheduler.stop()
            supabase_sync.shutdown()

    app = FastAPI(
        title="EventShield Authority Node API",
        version="3.0.0",
        description=(
            "EventShield Incident Workflow v3 backend (LAN Relay & Supabase-ready Authority Node). "
            "Awaiting review period configured to 2 minutes (120 seconds)."
        ),
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    # Expose services on app.state for tests and extensions
    app.state.settings = cfg
    app.state.db = db
    app.state.realtime = realtime
    app.state.notifications = notifications
    app.state.war_room = war_room
    app.state.tickets = ticket_service
    app.state.analytics = analytics
    app.state.scheduler = scheduler
    app.state.auth = auth_manager
    app.state.rate_limiter = rate_limiter
    app.state.supabase_sync = supabase_sync

    # ---------- Health & Config ----------

    @app.get("/api/health")
    def health():
        return {
            "status": "ok",
            "service": "eventshield-authority",
            "version": "3.0.0",
            "awaiting_period_seconds": cfg.t_feedback_seconds,
            "t_review_seconds": cfg.t_review_seconds,
            "supabase_enabled": supabase_sync.enabled,
            "supabase_synced_count": supabase_sync.synced_count,
            "supabase_last_error": supabase_sync.last_error,
        }

    @app.get("/api/config/timers")
    def get_timer_config():
        return {
            "t_accept_seconds": cfg.t_accept_seconds,
            "t_verify_seconds": cfg.t_verify_seconds,
            "t_dept_seconds": cfg.t_dept_seconds,
            "t_feedback_seconds": cfg.t_feedback_seconds,
            "t_review_seconds": cfg.t_review_seconds,
            "duplicate_window_seconds": cfg.duplicate_window_seconds,
            "received_late_threshold_seconds": cfg.received_late_threshold_seconds,
        }

    # ---------- Auth ----------

    @app.post("/api/auth/login")
    def login(req: LoginRequest):
        return auth_manager.authenticate(req.actor_id, req.pin)

    # ---------- Zones & Volunteers ----------

    @app.get("/api/zones")
    def list_zones():
        with db.connection() as conn:
            rows = conn.execute("SELECT * FROM zones ORDER BY id ASC").fetchall()
        return [
            {
                "id": r["id"],
                "name": r["name"],
                "crowd_level": r["crowd_level"],
                "adjacent_zones": json.loads(r["adjacent_zones_json"]),
            }
            for r in rows
        ]

    @app.post("/api/zones", status_code=status.HTTP_201_CREATED)
    def create_zone(
        req: ZoneCreateRequest,
        _user: AuthUser = require_roles(auth_manager, ActorRole.COMMANDER),
    ):
        with db.connection() as conn:
            conn.execute(
                """
                INSERT INTO zones (id, name, crowd_level, adjacent_zones_json)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    name = excluded.name,
                    crowd_level = excluded.crowd_level,
                    adjacent_zones_json = excluded.adjacent_zones_json
                """,
                (req.id, req.name, req.crowd_level.value, json.dumps(req.adjacent_zones)),
            )
        return req.model_dump()

    @app.patch("/api/zones/{zone_id}/crowd")
    def update_zone_crowd(
        zone_id: str,
        req: ZoneCrowdUpdateRequest,
        _user: AuthUser = require_roles(auth_manager, ActorRole.COMMANDER),
    ):
        with db.connection() as conn:
            cur = conn.execute(
                "UPDATE zones SET crowd_level = ? WHERE id = ?",
                (req.crowd_level.value, zone_id),
            )
            if cur.rowcount == 0:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Zone not found")
        return {"zone_id": zone_id, "crowd_level": req.crowd_level.value}

    @app.get("/api/volunteers")
    def list_volunteers(
        _user: AuthUser = require_roles(auth_manager, ActorRole.COMMANDER, ActorRole.VOLUNTEER),
    ):
        with db.connection() as conn:
            rows = conn.execute("SELECT id, name, zone, status, last_idle_at, updated_at FROM volunteers").fetchall()
        return [dict(r) for r in rows]

    @app.post("/api/volunteers", status_code=status.HTTP_201_CREATED)
    def enroll_volunteer(
        req: VolunteerCreateRequest,
        _user: AuthUser = require_roles(auth_manager, ActorRole.COMMANDER),
    ):
        vol_id = req.id or f"vol_{uuid.uuid4().hex[:8]}"
        now_iso = utc_iso()
        with db.connection() as conn:
            zone_row = conn.execute("SELECT id FROM zones WHERE id = ?", (req.zone,)).fetchone()
            if not zone_row:
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Unknown zone")
            conn.execute(
                """
                INSERT INTO volunteers (id, name, zone, status, phone, last_idle_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (vol_id, req.name, req.zone, req.status.value, req.phone, now_iso, now_iso),
            )
            conn.execute(
                """
                INSERT OR IGNORE INTO actors (actor_id, role, name, pin_hash, zone, department, created_at)
                VALUES (?, ?, ?, ?, ?, NULL, ?)
                """,
                (vol_id, ActorRole.VOLUNTEER.value, req.name, hash_pin("2222", cfg.secret_key), req.zone, now_iso),
            )
        if req.status == VolunteerStatus.FREE:
            ticket_service.try_assign_waiting_tickets()
        return {"id": vol_id, "name": req.name, "zone": req.zone, "status": req.status.value}

    @app.patch("/api/volunteers/me/status")
    def update_my_volunteer_status(
        req: VolunteerUpdateStatusRequest,
        user: AuthUser = require_roles(auth_manager, ActorRole.VOLUNTEER),
    ):
        now_iso = utc_iso()
        with db.connection() as conn:
            row = conn.execute("SELECT * FROM volunteers WHERE id = ?", (user.actor_id,)).fetchone()
            if not row:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Volunteer profile not found")
            new_zone = req.zone or row["zone"]
            zone_row = conn.execute("SELECT id FROM zones WHERE id = ?", (new_zone,)).fetchone()
            if not zone_row:
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Unknown zone")
            last_idle = now_iso if req.status == VolunteerStatus.FREE else row["last_idle_at"]
            conn.execute(
                "UPDATE volunteers SET status = ?, zone = ?, last_idle_at = ?, updated_at = ? WHERE id = ?",
                (req.status.value, new_zone, last_idle, now_iso, user.actor_id),
            )
            conn.execute(
                "UPDATE actors SET zone = ? WHERE actor_id = ?",
                (new_zone, user.actor_id),
            )
        if req.status == VolunteerStatus.FREE:
            ticket_service.try_assign_waiting_tickets()
        return {"id": user.actor_id, "status": req.status.value, "zone": new_zone}

    # ---------- Ticket Creation & Attachments ----------

    @app.post("/api/tickets", status_code=status.HTTP_201_CREATED)
    def submit_ticket(
        req: CoreTicketCreate,
        actor: Optional[AuthUser] = optional_actor(auth_manager),
    ):
        if req.source == TicketSource.VOLUNTEER and (
            actor is None or actor.role not in {ActorRole.VOLUNTEER, ActorRole.COMMANDER}
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Authenticated volunteer or commander token required for VOLUNTEER source",
            )
        actor_id = actor.actor_id if actor else "reporter_qr"
        actor_role = actor.role if actor else ActorRole.REPORTER
        return ticket_service.ingest_ticket(req, actor_id=actor_id, actor_role=actor_role)

    @app.post("/api/tickets/{ticket_id}/attachments/media")
    async def upload_media_attachment(
        ticket_id: str,
        kind: str = Form(...),
        file: UploadFile = File(...),
    ):
        return await ticket_service.save_media_attachment(ticket_id, kind=kind, file=file)

    @app.post("/api/tickets/{ticket_id}/attachments/contact")
    def upload_contact_attachment(ticket_id: str, req: ContactAttachmentRequest):
        return ticket_service.attach_contact_phone(ticket_id, req.contact_phone)

    # ---------- Reporter Public Tracking & Advisory Feedback (No Login) ----------

    @app.get("/api/track/{ticket_id}")
    def track_ticket(ticket_id: str, request: Request):
        client_ip = request.client.host if request.client else "unknown"
        rate_limiter.check(f"track:{client_ip}", cfg.track_rate_limit_per_min)
        return ticket_service.get_tracking_view(ticket_id)

    @app.post("/api/track/{ticket_id}/feedback")
    def submit_reporter_feedback(ticket_id: str, req: FeedbackRequest, request: Request):
        client_ip = request.client.host if request.client else "unknown"
        rate_limiter.check(f"feedback:{client_ip}", cfg.track_rate_limit_per_min)
        return ticket_service.submit_feedback(ticket_id, req)

    # ---------- Ticket Listing & Workflow Actions ----------

    @app.get("/api/tickets")
    def list_tickets(
        status_filter: Optional[TicketStatus] = None,
        zone: Optional[str] = None,
        assigned_to: Optional[str] = None,
        user: AuthUser = require_roles(
            auth_manager, ActorRole.COMMANDER, ActorRole.VOLUNTEER, ActorRole.INTERNAL_DEPT
        ),
    ):
        if user.role == ActorRole.VOLUNTEER and assigned_to is None:
            # Volunteers can filter or view active tickets; contact_ref remains masked unless assigned_to == user
            pass
        return ticket_service.list_tickets(
            viewer=user,
            status_filter=status_filter,
            zone_filter=zone,
            assigned_to=assigned_to,
        )

    @app.get("/api/tickets/{ticket_id}")
    def get_ticket(
        ticket_id: str,
        user: AuthUser = require_roles(
            auth_manager, ActorRole.COMMANDER, ActorRole.VOLUNTEER, ActorRole.INTERNAL_DEPT
        ),
    ):
        return ticket_service.get_ticket_detail(ticket_id, viewer=user)

    @app.get("/api/tickets/{ticket_id}/suggested-departments")
    def suggested_departments(
        ticket_id: str,
        user: AuthUser = require_roles(auth_manager, ActorRole.COMMANDER),
    ):
        detail = ticket_service.get_ticket_detail(ticket_id, viewer=user)
        ptype = ProblemType(detail["type"])
        return {
            "ticket_id": ticket_id,
            "type": ptype.value,
            "suggested_departments": [d.value for d in SUGGESTED_DEPARTMENTS[ptype]],
        }

    @app.post("/api/tickets/{ticket_id}/accept")
    def accept_ticket(
        ticket_id: str,
        user: AuthUser = require_roles(auth_manager, ActorRole.VOLUNTEER, ActorRole.COMMANDER),
    ):
        return ticket_service.accept_ticket(ticket_id, actor=user)

    @app.post("/api/tickets/{ticket_id}/decline")
    def decline_ticket(
        ticket_id: str,
        req: DeclineRequest,
        user: AuthUser = require_roles(auth_manager, ActorRole.VOLUNTEER, ActorRole.COMMANDER),
    ):
        return ticket_service.decline_ticket(ticket_id, actor=user, reason=req.reason or "Declined")

    @app.post("/api/tickets/{ticket_id}/notes")
    def add_onsite_notes(
        ticket_id: str,
        req: OnSiteNotesRequest,
        user: AuthUser = require_roles(auth_manager, ActorRole.VOLUNTEER, ActorRole.COMMANDER),
    ):
        return ticket_service.add_onsite_note(ticket_id, actor=user, notes=req.notes)

    @app.post("/api/tickets/{ticket_id}/verify")
    def verify_ticket(
        ticket_id: str,
        req: VerifyTicketRequest,
        user: AuthUser = require_roles(auth_manager, ActorRole.COMMANDER),
    ):
        return ticket_service.verify_ticket(
            ticket_id,
            actor=user,
            departments=req.departments,
            external_departments=req.external_departments,
            notes=req.notes,
        )

    @app.post("/api/tickets/{ticket_id}/dispatch")
    def dispatch_ticket(
        ticket_id: str,
        req: DispatchRequest,
        user: AuthUser = require_roles(auth_manager, ActorRole.COMMANDER),
    ):
        return ticket_service.dispatch_ticket(ticket_id, actor=user, mode=req.mode, notes=req.notes)

    @app.post("/api/tickets/{ticket_id}/departments/{department}/confirm")
    def confirm_department(
        ticket_id: str,
        department: Department,
        req: DepartmentConfirmRequest,
        user: AuthUser = require_roles(auth_manager, ActorRole.COMMANDER, ActorRole.INTERNAL_DEPT),
    ):
        return ticket_service.confirm_department(
            ticket_id,
            department=department,
            actor=user,
            label=req.label,
            reference=req.reference,
            notes=req.notes,
        )

    @app.get("/api/tickets/{ticket_id}/handoff-card")
    def get_handoff_card(
        ticket_id: str,
        _user: AuthUser = require_roles(auth_manager, ActorRole.COMMANDER),
    ):
        return ticket_service.get_handoff_card(ticket_id)

    @app.post("/api/tickets/{ticket_id}/handoff-112")
    def log_handoff_112(
        ticket_id: str,
        req: ExternalHandoff112Request,
        user: AuthUser = require_roles(auth_manager, ActorRole.COMMANDER),
    ):
        return ticket_service.log_external_handoff(ticket_id, actor=user, req=req)

    @app.post("/api/tickets/{ticket_id}/resolve")
    def resolve_ticket(
        ticket_id: str,
        req: ResolveTicketRequest,
        user: AuthUser = require_roles(auth_manager, ActorRole.VOLUNTEER, ActorRole.COMMANDER),
    ):
        return ticket_service.resolve_ticket(
            ticket_id,
            actor=user,
            notes=req.notes,
            photo_ref=req.photo_ref,
        )

    @app.post("/api/tickets/{ticket_id}/close")
    def close_ticket(
        ticket_id: str,
        req: CloseTicketRequest,
        user: AuthUser = require_roles(auth_manager, ActorRole.COMMANDER),
    ):
        return ticket_service.close_ticket(
            ticket_id,
            actor=user,
            close_reason=req.close_reason,
            reason=req.reason,
        )

    @app.post("/api/tickets/{ticket_id}/reopen")
    def reopen_ticket(
        ticket_id: str,
        req: ReopenTicketRequest,
        user: AuthUser = require_roles(auth_manager, ActorRole.COMMANDER),
    ):
        return ticket_service.reopen_ticket(ticket_id, actor=user, reason=req.reason)

    @app.post("/api/tickets/{ticket_id}/priority")
    def override_priority(
        ticket_id: str,
        req: PriorityOverrideRequest,
        user: AuthUser = require_roles(auth_manager, ActorRole.COMMANDER),
    ):
        return ticket_service.override_priority(
            ticket_id,
            actor=user,
            new_priority=req.priority,
            reason=req.reason,
        )

    @app.post("/api/tickets/{ticket_id}/merge-duplicate")
    def merge_duplicate(
        ticket_id: str,
        req: MergeDuplicateRequest,
        user: AuthUser = require_roles(auth_manager, ActorRole.COMMANDER),
    ):
        return ticket_service.confirm_duplicate_merge(
            ticket_id,
            actor=user,
            parent_ticket_id=req.parent_ticket_id,
            reason=req.reason or "Confirmed duplicate",
        )

    # ---------- War Room (Side Channel Only) ----------

    @app.post("/api/tickets/{ticket_id}/war-room/open")
    def open_war_room(
        ticket_id: str,
        user: AuthUser = require_roles(auth_manager, ActorRole.COMMANDER),
    ):
        with db.connection() as conn:
            room = war_room.ensure_open(
                conn,
                ticket_id=ticket_id,
                opened_by=user.actor_id,
                actor_role=user.role.value,
                reason="Opened by commander",
            )
        return room

    @app.get("/api/tickets/{ticket_id}/war-room")
    def get_war_room(
        ticket_id: str,
        viewer: AuthUser = war_room_viewer(auth_manager),
    ):
        return war_room.get_war_room_view(ticket_id, viewer_role=viewer.role)

    @app.post("/api/tickets/{ticket_id}/war-room/messages", status_code=status.HTTP_201_CREATED)
    def post_war_room_message(
        ticket_id: str,
        req: WarRoomMessageCreate,
        user: AuthUser = require_roles(
            auth_manager, ActorRole.COMMANDER, ActorRole.VOLUNTEER, ActorRole.INTERNAL_DEPT
        ),
    ):
        rate_limiter.check(f"chat:{user.actor_id}:{ticket_id}", cfg.chat_rate_limit_per_min)
        return war_room.post_message(
            ticket_id,
            sender_id=user.actor_id,
            sender_role=user.role,
            req=req,
        )

    @app.post("/api/tickets/{ticket_id}/war-room/observer-link")
    def create_observer_link(
        ticket_id: str,
        req: ObserverLinkRequest,
        _user: AuthUser = require_roles(auth_manager, ActorRole.COMMANDER),
    ):
        return war_room.create_observer_link(
            ticket_id,
            label=req.label,
            ttl_seconds=req.ttl_seconds,
        )

    @app.get("/api/tickets/{ticket_id}/war-room/export")
    def export_war_room(
        ticket_id: str,
        _user: AuthUser = require_roles(auth_manager, ActorRole.COMMANDER),
    ):
        return war_room.export_room_archive(ticket_id)

    # ---------- Notifications, Analytics, & Admin ----------

    @app.get("/api/notifications")
    def list_notifications(
        unacknowledged_only: bool = False,
        ticket_id: Optional[str] = None,
        user: AuthUser = require_roles(
            auth_manager, ActorRole.COMMANDER, ActorRole.VOLUNTEER, ActorRole.INTERNAL_DEPT
        ),
    ):
        target_actor = user.actor_id if user.role == ActorRole.VOLUNTEER else None
        return notifications.list_notifications(
            target_role=user.role.value,
            target_actor_id=target_actor,
            ticket_id=ticket_id,
            unacknowledged_only=unacknowledged_only,
        )

    @app.post("/api/notifications/{notification_id}/ack")
    def ack_notification(
        notification_id: str,
        _user: AuthUser = require_roles(
            auth_manager, ActorRole.COMMANDER, ActorRole.VOLUNTEER, ActorRole.INTERNAL_DEPT
        ),
    ):
        if not notifications.acknowledge(notification_id):
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Notification not found")
        return {"acknowledged": True, "id": notification_id}

    @app.get("/api/analytics/summary")
    def get_analytics_summary(
        _user: AuthUser = require_roles(auth_manager, ActorRole.COMMANDER),
    ):
        return analytics.compute_summary()

    @app.post("/api/admin/timers/tick")
    def manual_timer_tick(
        _user: AuthUser = require_roles(auth_manager, ActorRole.COMMANDER),
    ):
        return scheduler.process_due_timers()

    @app.post("/api/admin/cleanup-sensitive")
    def cleanup_sensitive_data(
        _user: AuthUser = require_roles(auth_manager, ActorRole.COMMANDER),
    ):
        return ticket_service.cleanup_sensitive_event_data()

    # ---------- WebSocket LAN Relay (Level 2) ----------

    @app.websocket("/ws/dashboard")
    async def ws_dashboard(websocket: WebSocket, token: Optional[str] = None):
        if not token:
            await websocket.close(code=4401)
            return
        try:
            auth_manager.verify_bearer(f"Bearer {token}")
        except HTTPException:
            await websocket.close(code=4401)
            return

        await realtime.connect_dashboard(websocket)
        try:
            while True:
                await websocket.receive_text()
        except WebSocketDisconnect:
            await realtime.disconnect_dashboard(websocket)

    @app.websocket("/ws/war-room/{room_id}")
    async def ws_war_room(websocket: WebSocket, room_id: str, token: Optional[str] = None):
        if not token:
            await websocket.close(code=4401)
            return
        try:
            auth_manager.verify_bearer(f"Bearer {token}")
        except HTTPException:
            await websocket.close(code=4401)
            return

        await realtime.connect_room(room_id, websocket)
        try:
            while True:
                await websocket.receive_text()
        except WebSocketDisconnect:
            await realtime.disconnect_room(room_id, websocket)

    # ---------- Integrated Frontend PWA (Single-Origin Serving) ----------

    dist_dir = cfg.frontend_dist_dir.resolve()
    index_html = dist_dir / "index.html"
    if dist_dir.is_dir() and index_html.is_file():
        assets_dir = dist_dir / "assets"
        if assets_dir.is_dir():
            app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="frontend-assets")

        @app.get("/{full_path:path}", include_in_schema=False)
        def serve_frontend(full_path: str):
            if full_path == "api" or full_path.startswith("api/") or full_path == "ws" or full_path.startswith("ws/"):
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not Found")
            if full_path:
                candidate = (dist_dir / full_path).resolve()
                if candidate.is_relative_to(dist_dir) and candidate.is_file():
                    return FileResponse(candidate)
            return FileResponse(index_html)

    return app


app = create_app()
