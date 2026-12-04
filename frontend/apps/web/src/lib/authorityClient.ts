export type ProblemType =
  | 'MEDICAL'
  | 'FIRE_SMOKE'
  | 'SECURITY'
  | 'FIGHT'
  | 'CROWD'
  | 'STAMPEDE_RISK'
  | 'LOST_PERSON'
  | 'TECH_POWER_FAILURE';

export type Severity = 'LOW' | 'MEDIUM' | 'URGENT';
export type Priority = 'P1' | 'P2' | 'P3';
export type TicketSource = 'QR' | 'VOLUNTEER';

export type TicketStatus =
  | 'DRAFT_LOCAL'
  | 'REPORTED'
  | 'TRIAGED'
  | 'ASSIGNED'
  | 'ACCEPTED'
  | 'VERIFIED'
  | 'DISPATCHED'
  | 'DEPT_CONFIRMED'
  | 'RESOLVED'
  | 'AWAITING_REVIEW'
  | 'REOPENED'
  | 'CLOSED';

export type Department = 'POLICE' | 'FIRE' | 'MEDICAL' | 'OTHER';
export type DispatchLabel = 'MANUAL' | 'DEMO' | 'REAL';
export type CrowdLevel = 'GREEN' | 'AMBER' | 'RED';
export type VolunteerStatus = 'FREE' | 'BUSY' | 'OFFLINE';
export type CloseReason = 'RESOLVED' | 'FALSE_ALARM' | 'DUPLICATE_MERGED';
export type FeedbackChoice = 'YES_RESOLVED' | 'NO_STILL_NEED_HELP' | 'SKIP';

export type AuthorityActorRole =
  | 'REPORTER'
  | 'VOLUNTEER'
  | 'COMMANDER'
  | 'INTERNAL_DEPT'
  | 'OBSERVER'
  | 'SYSTEM';

export interface ZoneApiRecord {
  id: string;
  name: string;
  crowd_level: CrowdLevel;
  adjacent_zones: string[];
}

export interface VolunteerApiRecord {
  id: string;
  name: string;
  zone: string;
  status: VolunteerStatus;
  last_idle_at: string;
  updated_at: string;
}

export interface DeptDispatchEntry {
  status: 'PENDING' | 'REQUEST_SENT' | 'CONFIRMED';
  external: boolean;
  label: DispatchLabel | null;
  fallback_stage: string;
  message: string | null;
  reference?: string | null;
  updated_at: string;
}

export interface TicketApiRecord {
  id: string;
  status: TicketStatus;
  priority: Priority;
  priority_score: number;
  critical: boolean;
  type: ProblemType;
  severity: Severity;
  zone: string;
  landmark: string;
  description: string;
  source: TicketSource;
  assigned_to: string | null;
  solved_by: string | null;
  departments: Department[];
  external_departments: Department[];
  dept_status: Record<string, DeptDispatchEntry>;
  duplicate_of: string | null;
  possible_duplicates: string[];
  level: number;
  reopen_count: number;
  miss_count: number;
  ts_device: string;
  ts_authority: string;
  ts_accepted: string | null;
  ts_resolved: string | null;
  ts_awaiting_review: string | null;
  ts_closed: string | null;
  close_reason: CloseReason | null;
  resolution_notes: string | null;
  time_taken_seconds: number | null;
  time_on_site_seconds: number | null;
  attachment_refs: string[];
  contact_ref: string | null;
  has_contact: boolean;
  feedback_choice: FeedbackChoice | null;
  feedback_comment: string | null;
  needs_attention: boolean;
  locked: boolean;
  received_late: boolean;
  deadlines: {
    t_accept: string | null;
    t_verify: string | null;
    t_dept: string | null;
    t_feedback: string | null;
    t_review: string | null;
  };
}

export interface EventLogEntry {
  event_id: string;
  seq: number;
  action: string;
  actor_id: string;
  actor_role: string;
  from_state: string | null;
  to_state: string | null;
  level: number;
  reason: string | null;
  channel: string;
  ts_device: string;
  ts_authority: string;
  received_late: boolean;
  payload: Record<string, unknown>;
}

export interface TicketDetailApiRecord extends TicketApiRecord {
  event_log: EventLogEntry[];
}

export interface CoreTicketCreate {
  id?: string;
  type: ProblemType;
  severity: Severity;
  zone: string;
  landmark?: string;
  description?: string;
  ts_device?: string;
  source?: TicketSource;
  packet_id?: string;
  signature?: string;
}

export interface TicketAckResponse {
  ack: boolean;
  duplicate_packet: boolean;
  ticket_id: string;
  status: TicketStatus;
  priority: Priority;
  priority_score: number;
  critical: boolean;
  level: number;
  assigned_to: string | null;
  war_room_id: string | null;
  possible_duplicates: string[];
  ts_authority: string;
  received_late: boolean;
  reporter_message: string;
}

export interface TicketTrackingView {
  ticket_id: string;
  followed_ticket_id: string;
  status: TicketStatus;
  status_label: string;
  type: ProblemType;
  zone: string;
  ts_authority: string;
  awaiting_feedback: boolean;
  feedback_submitted: FeedbackChoice | null;
  call_112_nudge: boolean;
}

export interface AuthLoginResponse {
  access_token: string;
  token_type: string;
  actor_id: string;
  role: AuthorityActorRole;
  name: string;
}

export interface WarRoomMessage {
  message_id: string;
  room_id: string;
  ticket_id: string;
  sender_id: string;
  sender_role: string;
  ciphertext: string;
  iv: string | null;
  key_id: string;
  packet_id: string | null;
  ts_device: string;
  ts_authority: string;
  received_late: boolean;
}

export interface WarRoomView {
  room_id: string;
  ticket_id: string;
  status: 'OPEN' | 'CLOSED';
  opened_at: string;
  closed_at: string | null;
  opened_by: string;
  viewer_role: string;
  timeline: Array<{
    seq: number;
    action: string;
    actor_id: string;
    actor_role: string;
    from_state: string | null;
    to_state: string | null;
    level: number;
    reason: string | null;
    ts_authority: string;
  }>;
  messages?: WarRoomMessage[];
}

export interface HandoffCard {
  ticket_id: string;
  official_channel: string;
  zone: string;
  landmark: string;
  problem_type: ProblemType;
  priority: Priority;
  level: number;
  reported_at: string;
  description: string;
  departments: Department[];
  script: string;
}

export interface NotificationRecord {
  id: string;
  ticket_id: string;
  target_role: string;
  target_actor_id: string | null;
  channel: string;
  label: string;
  title: string;
  body: string;
  metadata_json?: string;
  metadata?: Record<string, unknown>;
  created_at: string;
  acknowledged: number | boolean;
}

export interface AnalyticsSummary {
  totals: {
    total_tickets: number;
    open_tickets: number;
    closed_tickets: number;
    received_late_tickets: number;
  };
  timings: {
    time_to_acknowledge: { count: number; avg_seconds: number | null; median_seconds: number | null };
    time_to_verify: { count: number; avg_seconds: number | null; median_seconds: number | null };
    time_to_dispatch: { count: number; avg_seconds: number | null; median_seconds: number | null };
    time_to_dept_confirmation: { count: number; avg_seconds: number | null; median_seconds: number | null };
    time_to_resolve: { count: number; avg_seconds: number | null; median_seconds: number | null };
  };
  escalations: {
    total_escalations: number;
    by_level: Record<string, number>;
  };
  rates: {
    false_alarm_count: number;
    false_alarm_rate: number;
    reopen_count: number;
    reopen_rate: number;
  };
  hotspots: {
    by_zone: Record<string, number>;
    by_type: Record<string, number>;
  };
  duplicates: {
    total_merged: number;
  };
}

const API_BASE = ((import.meta.env.VITE_API_BASE_URL as string | undefined) || '').replace(/\/$/, '');

export function getApiBase(): string {
  return API_BASE;
}

export function getWsUrl(path: string, token: string): string {
  if (API_BASE.startsWith('http://') || API_BASE.startsWith('https://')) {
    const wsBase = API_BASE.replace(/^http/, 'ws');
    return `${wsBase}${path}?token=${encodeURIComponent(token)}`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}${path}?token=${encodeURIComponent(token)}`;
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (typeof data?.detail === 'string') {
        message = data.detail;
      } else if (Array.isArray(data?.detail)) {
        message = data.detail.map((d: { msg?: string }) => d.msg ?? JSON.stringify(d)).join('; ');
      }
    } catch {
      // ignore non-JSON error body
    }
    throw new Error(message);
  }

  return (await res.json()) as T;
}

export const authorityClient = {
  health: () =>
    request<{
      status: string;
      service: string;
      version: string;
      awaiting_period_seconds: number;
      t_review_seconds: number;
    }>('/api/health'),

  login: (actorId: string, pin: string) =>
    request<AuthLoginResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ actor_id: actorId, pin }),
    }),

  listZones: () => request<ZoneApiRecord[]>('/api/zones'),

  updateZoneCrowd: (zoneId: string, crowdLevel: CrowdLevel, token: string) =>
    request<{ zone_id: string; crowd_level: CrowdLevel }>(
      `/api/zones/${encodeURIComponent(zoneId)}/crowd`,
      {
        method: 'PATCH',
        body: JSON.stringify({ crowd_level: crowdLevel }),
      },
      token
    ),

  listVolunteers: (token: string) =>
    request<VolunteerApiRecord[]>('/api/volunteers', {}, token),

  updateMyVolunteerStatus: (status: VolunteerStatus, zone: string | undefined, token: string) =>
    request<{ id: string; status: VolunteerStatus; zone: string }>(
      '/api/volunteers/me/status',
      {
        method: 'PATCH',
        body: JSON.stringify({ status, ...(zone ? { zone } : {}) }),
      },
      token
    ),

  submitTicket: (payload: CoreTicketCreate, token?: string | null) =>
    request<TicketAckResponse>(
      '/api/tickets',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      token
    ),

  attachContact: (ticketId: string, contactPhone: string) =>
    request<{ ticket_id: string; contact_attached: boolean }>(
      `/api/tickets/${encodeURIComponent(ticketId)}/attachments/contact`,
      {
        method: 'POST',
        body: JSON.stringify({ contact_phone: contactPhone }),
      }
    ),

  trackTicket: (ticketId: string) =>
    request<TicketTrackingView>(`/api/track/${encodeURIComponent(ticketId)}`),

  submitFeedback: (ticketId: string, choice: FeedbackChoice, comment?: string) =>
    request<{ ticket_id: string; choice: FeedbackChoice; status: TicketStatus; advisory_only: boolean }>(
      `/api/track/${encodeURIComponent(ticketId)}/feedback`,
      {
        method: 'POST',
        body: JSON.stringify({ choice, comment: comment || null }),
      }
    ),

  listTickets: (token: string) =>
    request<TicketApiRecord[]>('/api/tickets', {}, token),

  getTicketDetail: (ticketId: string, token: string) =>
    request<TicketDetailApiRecord>(`/api/tickets/${encodeURIComponent(ticketId)}`, {}, token),

  acceptTicket: (ticketId: string, token: string) =>
    request<TicketApiRecord>(
      `/api/tickets/${encodeURIComponent(ticketId)}/accept`,
      { method: 'POST' },
      token
    ),

  declineTicket: (ticketId: string, reason: string, token: string) =>
    request<TicketApiRecord>(
      `/api/tickets/${encodeURIComponent(ticketId)}/decline`,
      {
        method: 'POST',
        body: JSON.stringify({ reason }),
      },
      token
    ),

  addOnsiteNote: (ticketId: string, notes: string, token: string) =>
    request<EventLogEntry>(
      `/api/tickets/${encodeURIComponent(ticketId)}/notes`,
      {
        method: 'POST',
        body: JSON.stringify({ notes }),
      },
      token
    ),

  verifyTicket: (
    ticketId: string,
    departments: Department[] | undefined,
    notes: string | undefined,
    token: string
  ) =>
    request<TicketApiRecord>(
      `/api/tickets/${encodeURIComponent(ticketId)}/verify`,
      {
        method: 'POST',
        body: JSON.stringify({
          departments: departments && departments.length > 0 ? departments : null,
          notes: notes || null,
        }),
      },
      token
    ),

  dispatchTicket: (
    ticketId: string,
    mode: DispatchLabel,
    notes: string | undefined,
    token: string
  ) =>
    request<TicketApiRecord>(
      `/api/tickets/${encodeURIComponent(ticketId)}/dispatch`,
      {
        method: 'POST',
        body: JSON.stringify({ mode, notes: notes || null }),
      },
      token
    ),

  confirmDepartment: (
    ticketId: string,
    department: Department,
    label: DispatchLabel,
    reference: string | undefined,
    notes: string | undefined,
    token: string
  ) =>
    request<TicketApiRecord>(
      `/api/tickets/${encodeURIComponent(ticketId)}/departments/${encodeURIComponent(department)}/confirm`,
      {
        method: 'POST',
        body: JSON.stringify({
          label,
          reference: reference || null,
          notes: notes || null,
        }),
      },
      token
    ),

  getHandoffCard: (ticketId: string, token: string) =>
    request<HandoffCard>(`/api/tickets/${encodeURIComponent(ticketId)}/handoff-card`, {}, token),

  logHandoff112: (
    ticketId: string,
    body: {
      caller: string;
      reference_number?: string;
      outcome: string;
      confirm_departments: Department[];
    },
    token: string
  ) =>
    request<TicketApiRecord>(
      `/api/tickets/${encodeURIComponent(ticketId)}/handoff-112`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
      token
    ),

  resolveTicket: (ticketId: string, notes: string, token: string) =>
    request<TicketApiRecord>(
      `/api/tickets/${encodeURIComponent(ticketId)}/resolve`,
      {
        method: 'POST',
        body: JSON.stringify({ notes }),
      },
      token
    ),

  closeTicket: (
    ticketId: string,
    closeReason: CloseReason,
    reason: string | undefined,
    token: string
  ) =>
    request<TicketApiRecord>(
      `/api/tickets/${encodeURIComponent(ticketId)}/close`,
      {
        method: 'POST',
        body: JSON.stringify({ close_reason: closeReason, reason: reason || null }),
      },
      token
    ),

  reopenTicket: (ticketId: string, reason: string, token: string) =>
    request<TicketApiRecord>(
      `/api/tickets/${encodeURIComponent(ticketId)}/reopen`,
      {
        method: 'POST',
        body: JSON.stringify({ reason }),
      },
      token
    ),

  overridePriority: (ticketId: string, priority: Priority, reason: string, token: string) =>
    request<TicketApiRecord>(
      `/api/tickets/${encodeURIComponent(ticketId)}/priority`,
      {
        method: 'POST',
        body: JSON.stringify({ priority, reason }),
      },
      token
    ),

  mergeDuplicate: (
    childTicketId: string,
    parentTicketId: string,
    reason: string,
    token: string
  ) =>
    request<TicketApiRecord>(
      `/api/tickets/${encodeURIComponent(childTicketId)}/merge-duplicate`,
      {
        method: 'POST',
        body: JSON.stringify({ parent_ticket_id: parentTicketId, reason }),
      },
      token
    ),

  openWarRoom: (ticketId: string, token: string) =>
    request<{ room_id: string; ticket_id: string; status: string }>(
      `/api/tickets/${encodeURIComponent(ticketId)}/war-room/open`,
      { method: 'POST' },
      token
    ),

  getWarRoom: (ticketId: string, token: string) =>
    request<WarRoomView>(`/api/tickets/${encodeURIComponent(ticketId)}/war-room`, {}, token),

  postWarRoomMessage: (ticketId: string, text: string, token: string) =>
    request<WarRoomMessage>(
      `/api/tickets/${encodeURIComponent(ticketId)}/war-room/messages`,
      {
        method: 'POST',
        body: JSON.stringify({
          ciphertext: text,
          key_id: 'event-group-v1',
          ts_device: new Date().toISOString(),
        }),
      },
      token
    ),

  createObserverLink: (ticketId: string, label: string, ttlSeconds: number, token: string) =>
    request<{ observer_token: string; expires_at: string; room_id: string; ticket_id: string }>(
      `/api/tickets/${encodeURIComponent(ticketId)}/war-room/observer-link`,
      {
        method: 'POST',
        body: JSON.stringify({ label, ttl_seconds: ttlSeconds }),
      },
      token
    ),

  listNotifications: (token: string, unacknowledgedOnly = false) =>
    request<NotificationRecord[]>(
      `/api/notifications?unacknowledged_only=${unacknowledgedOnly ? 'true' : 'false'}`,
      {},
      token
    ),

  ackNotification: (notificationId: string, token: string) =>
    request<{ acknowledged: boolean; id: string }>(
      `/api/notifications/${encodeURIComponent(notificationId)}/ack`,
      { method: 'POST' },
      token
    ),

  getAnalyticsSummary: (token: string) =>
    request<AnalyticsSummary>('/api/analytics/summary', {}, token),
};
