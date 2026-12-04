"""Domain enums, state mappings, and Pydantic request/response schemas."""

from __future__ import annotations

from enum import Enum
from typing import Any, Optional

from pydantic import BaseModel, Field, field_validator


class ProblemType(str, Enum):
    MEDICAL = "MEDICAL"
    FIRE_SMOKE = "FIRE_SMOKE"
    SECURITY = "SECURITY"
    FIGHT = "FIGHT"
    CROWD = "CROWD"
    STAMPEDE_RISK = "STAMPEDE_RISK"
    LOST_PERSON = "LOST_PERSON"
    TECH_POWER_FAILURE = "TECH_POWER_FAILURE"


class Severity(str, Enum):
    LOW = "LOW"
    MEDIUM = "MEDIUM"
    URGENT = "URGENT"


class Priority(str, Enum):
    P1 = "P1"
    P2 = "P2"
    P3 = "P3"


class TicketSource(str, Enum):
    QR = "QR"
    VOLUNTEER = "VOLUNTEER"


class TicketStatus(str, Enum):
    DRAFT_LOCAL = "DRAFT_LOCAL"
    REPORTED = "REPORTED"
    TRIAGED = "TRIAGED"
    ASSIGNED = "ASSIGNED"
    ACCEPTED = "ACCEPTED"
    VERIFIED = "VERIFIED"
    DISPATCHED = "DISPATCHED"
    DEPT_CONFIRMED = "DEPT_CONFIRMED"
    RESOLVED = "RESOLVED"
    AWAITING_REVIEW = "AWAITING_REVIEW"
    REOPENED = "REOPENED"
    CLOSED = "CLOSED"


class CloseReason(str, Enum):
    RESOLVED = "RESOLVED"
    FALSE_ALARM = "FALSE_ALARM"
    DUPLICATE_MERGED = "DUPLICATE_MERGED"


class Department(str, Enum):
    POLICE = "POLICE"
    FIRE = "FIRE"
    MEDICAL = "MEDICAL"
    OTHER = "OTHER"


class DeptDispatchStatus(str, Enum):
    PENDING = "PENDING"
    REQUEST_SENT = "REQUEST_SENT"
    CONFIRMED = "CONFIRMED"


class DispatchLabel(str, Enum):
    MANUAL = "MANUAL"
    DEMO = "DEMO"
    REAL = "REAL"


class FallbackStage(str, Enum):
    IN_APP = "IN_APP"
    SMS = "SMS"
    CALL = "CALL"
    HANDOFF_112 = "HANDOFF_112"


class VolunteerStatus(str, Enum):
    FREE = "FREE"
    BUSY = "BUSY"
    OFFLINE = "OFFLINE"


class CrowdLevel(str, Enum):
    GREEN = "GREEN"
    AMBER = "AMBER"
    RED = "RED"


class ActorRole(str, Enum):
    REPORTER = "REPORTER"
    VOLUNTEER = "VOLUNTEER"
    COMMANDER = "COMMANDER"
    INTERNAL_DEPT = "INTERNAL_DEPT"
    OBSERVER = "OBSERVER"
    SYSTEM = "SYSTEM"


class FeedbackChoice(str, Enum):
    YES_RESOLVED = "YES_RESOLVED"
    NO_STILL_NEED_HELP = "NO_STILL_NEED_HELP"
    SKIP = "SKIP"


class WarRoomStatus(str, Enum):
    OPEN = "OPEN"
    CLOSED = "CLOSED"


class WarRoomRole(str, Enum):
    CONTROLLER = "CONTROLLER"
    RESPONDER = "RESPONDER"
    OBSERVER = "OBSERVER"


# Plain-language reporter status mapping (Section 10)
REPORTER_STATUS_LABELS: dict[TicketStatus, str] = {
    TicketStatus.DRAFT_LOCAL: "Saved on your phone, waiting to send",
    TicketStatus.REPORTED: "Received",
    TicketStatus.TRIAGED: "Received",
    TicketStatus.ASSIGNED: "A volunteer is on the way",
    TicketStatus.ACCEPTED: "A volunteer is on the way",
    TicketStatus.VERIFIED: "Being verified",
    TicketStatus.DISPATCHED: "Help requested",
    TicketStatus.DEPT_CONFIRMED: "Help confirmed",
    TicketStatus.RESOLVED: "Marked resolved, please confirm",
    TicketStatus.AWAITING_REVIEW: "Marked resolved, please confirm",
    TicketStatus.REOPENED: "Re-opened, assigning help",
    TicketStatus.CLOSED: "Closed",
}


# Suggested default departments (Section 8)
SUGGESTED_DEPARTMENTS: dict[ProblemType, list[Department]] = {
    ProblemType.MEDICAL: [Department.MEDICAL],
    ProblemType.FIRE_SMOKE: [Department.FIRE],
    ProblemType.SECURITY: [Department.POLICE],
    ProblemType.FIGHT: [Department.POLICE],
    ProblemType.CROWD: [Department.POLICE, Department.MEDICAL],
    ProblemType.STAMPEDE_RISK: [Department.POLICE, Department.MEDICAL],
    ProblemType.LOST_PERSON: [Department.OTHER],
    ProblemType.TECH_POWER_FAILURE: [Department.OTHER],
}


# Compatible problem types for 5-minute duplicate detection (Section 6)
COMPATIBLE_TYPE_GROUPS: list[set[ProblemType]] = [
    {ProblemType.CROWD, ProblemType.STAMPEDE_RISK},
    {ProblemType.SECURITY, ProblemType.FIGHT},
]


# Internal vs external default department classification (Section 8)
EXTERNAL_DEPARTMENTS: set[Department] = {Department.POLICE, Department.FIRE}
INTERNAL_DEPARTMENTS: set[Department] = {Department.MEDICAL, Department.OTHER}


# ---------- Request / Response Schemas ----------


class CoreTicketCreate(BaseModel):
    """Core ticket packet (~1 KB) sent over internet, local Wi-Fi, or mesh."""

    id: Optional[str] = Field(
        default=None,
        description="Device-generated unguessable Ticket ID (>=16 chars, >=128 bits recommended).",
    )
    type: ProblemType
    severity: Severity
    zone: str = Field(..., min_length=1, max_length=64)
    landmark: str = Field(default="", max_length=120)
    description: str = Field(default="", max_length=500)
    ts_device: Optional[str] = Field(
        default=None,
        description="ISO-8601 UTC timestamp when created on device.",
    )
    source: TicketSource = TicketSource.QR
    packet_id: Optional[str] = Field(default=None, max_length=128)
    signature: Optional[str] = Field(default=None, max_length=256)

    @field_validator("id")
    @classmethod
    def validate_ticket_id(cls, value: Optional[str]) -> Optional[str]:
        if value is not None:
            cleaned = value.strip()
            if len(cleaned) < 16:
                raise ValueError("Client-provided Ticket ID must be at least 16 characters (>=128 bits).")
            return cleaned
        return value


class TicketAckResponse(BaseModel):
    ack: bool = True
    duplicate_packet: bool = False
    ticket_id: str
    status: TicketStatus
    priority: Priority
    priority_score: int
    critical: bool
    level: int
    assigned_to: Optional[str] = None
    war_room_id: Optional[str] = None
    possible_duplicates: list[str] = Field(default_factory=list)
    ts_authority: str
    received_late: bool = False
    reporter_message: str


class ContactAttachmentRequest(BaseModel):
    contact_phone: str = Field(..., min_length=5, max_length=32)


class VolunteerUpdateStatusRequest(BaseModel):
    status: VolunteerStatus
    zone: Optional[str] = Field(default=None, min_length=1, max_length=64)


class VolunteerCreateRequest(BaseModel):
    id: Optional[str] = None
    name: str = Field(..., min_length=1, max_length=80)
    zone: str = Field(..., min_length=1, max_length=64)
    status: VolunteerStatus = VolunteerStatus.FREE
    phone: Optional[str] = None


class DeclineRequest(BaseModel):
    reason: Optional[str] = Field(default="Declined by volunteer", max_length=300)


class OnSiteNotesRequest(BaseModel):
    notes: str = Field(..., min_length=1, max_length=1000)


class VerifyTicketRequest(BaseModel):
    departments: Optional[list[Department]] = Field(
        default=None,
        description="Departments to dispatch. Uses suggested defaults if omitted.",
    )
    external_departments: Optional[list[Department]] = Field(
        default=None,
        description="Optional override specifying which selected departments are external agencies (e.g. external MEDICAL).",
    )
    notes: Optional[str] = Field(default=None, max_length=500)


class DispatchRequest(BaseModel):
    mode: DispatchLabel = DispatchLabel.DEMO
    notes: Optional[str] = Field(default=None, max_length=500)


class DepartmentConfirmRequest(BaseModel):
    label: DispatchLabel = DispatchLabel.MANUAL
    reference: Optional[str] = Field(default=None, max_length=120)
    notes: Optional[str] = Field(default=None, max_length=500)


class ExternalHandoff112Request(BaseModel):
    caller: str = Field(..., min_length=1, max_length=100)
    call_time: Optional[str] = Field(default=None, description="ISO-8601 timestamp of 112 call.")
    reference_number: Optional[str] = Field(default=None, max_length=100)
    outcome: str = Field(..., min_length=1, max_length=500)
    confirm_departments: list[Department] = Field(
        default_factory=lambda: [Department.POLICE, Department.FIRE],
        description="External departments confirmed via this 112 hand-off.",
    )


class ResolveTicketRequest(BaseModel):
    notes: str = Field(..., min_length=1, max_length=1500)
    photo_ref: Optional[str] = Field(default=None, max_length=256)


class FeedbackRequest(BaseModel):
    choice: FeedbackChoice
    comment: Optional[str] = Field(default=None, max_length=500)


class CloseTicketRequest(BaseModel):
    close_reason: CloseReason
    reason: Optional[str] = Field(default=None, max_length=500)


class ReopenTicketRequest(BaseModel):
    reason: str = Field(..., min_length=1, max_length=500)


class PriorityOverrideRequest(BaseModel):
    priority: Priority
    reason: str = Field(..., min_length=1, max_length=500)


class MergeDuplicateRequest(BaseModel):
    parent_ticket_id: str = Field(..., min_length=16, max_length=128)
    reason: Optional[str] = Field(default="Confirmed duplicate by commander", max_length=500)


class ZoneCrowdUpdateRequest(BaseModel):
    crowd_level: CrowdLevel


class ZoneCreateRequest(BaseModel):
    id: str = Field(..., min_length=1, max_length=64)
    name: str = Field(..., min_length=1, max_length=100)
    crowd_level: CrowdLevel = CrowdLevel.GREEN
    adjacent_zones: list[str] = Field(default_factory=list)


class WarRoomMessageCreate(BaseModel):
    ciphertext: str = Field(..., min_length=1, max_length=4096)
    iv: Optional[str] = Field(default=None, max_length=128)
    key_id: str = Field(default="event-group-v1", max_length=64)
    packet_id: Optional[str] = Field(default=None, max_length=128)
    ts_device: Optional[str] = None
    is_offline_packet: bool = False


class ObserverLinkRequest(BaseModel):
    label: str = Field(default="External Liaison", max_length=80)
    ttl_seconds: Optional[int] = Field(default=None, ge=60, le=86400)


class LoginRequest(BaseModel):
    actor_id: str
    pin: str


class TicketTrackingView(BaseModel):
    """Privacy-preserving reporter status view (Section 10)."""

    ticket_id: str
    followed_ticket_id: str
    status: TicketStatus
    status_label: str
    type: ProblemType
    zone: str
    ts_authority: str
    awaiting_feedback: bool
    feedback_submitted: Optional[FeedbackChoice] = None
    call_112_nudge: bool = False


class AuthUser(BaseModel):
    actor_id: str
    role: ActorRole
    name: str
    zone: Optional[str] = None
    room_id: Optional[str] = None
    ticket_id: Optional[str] = None
    metadata: dict[str, Any] = Field(default_factory=dict)
