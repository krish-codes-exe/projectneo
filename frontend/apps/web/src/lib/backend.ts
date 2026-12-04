import {
  generateUuidV4,
  type Ack,
  type IncidentStatus,
  type MergedIncident,
  type Packet,
  type PacketType,
} from '@eventshield/core';
import {
  authorityClient,
  getWsUrl,
  type AuthorityActorRole,
  type CrowdLevel,
  type ProblemType,
  type Severity,
  type TicketAckResponse,
  type TicketApiRecord,
  type ZoneApiRecord,
} from './authorityClient';

export interface ZoneRecord extends ZoneApiRecord {
  sector: string;
  grid_x: number;
  grid_y: number;
}

export interface TeamRecord {
  id: string;
  name: string;
  specialty: 'MEDICAL' | 'FIRE' | 'SECURITY';
  status: 'AVAILABLE' | 'BUSY' | 'OFF_DUTY';
  current_zone: string;
}

export interface TaskRecord {
  id: string;
  incident_id: string;
  team_id: string;
  zone: string;
  status: 'ASSIGNED' | 'ON_THE_WAY' | 'RESOLVED';
  notes?: string;
  is_demo?: boolean;
  created_at: string;
}

export interface ProfileRecord {
  id: string;
  anon_dev_id: string;
  role: 'attendee';
  name: string;
  phone: string;
  consent_given: boolean;
}

export interface AuthSession {
  userId: string;
  actorId: string;
  name: string;
  role: AuthorityActorRole;
  anonDevId: string;
  isAnonymous: boolean;
  accessToken?: string;
  profile?: ProfileRecord;
}

export interface SosPacketMetadata {
  problemType: ProblemType;
  severity: Severity;
  landmark?: string;
  contactPhone?: string;
}

const SESSION_STORAGE_KEY = 'eventshield_authority_session_v1';
const PACKET_META_KEY = 'eventshield_packet_meta_v1';
const TICKET_ACKS_KEY = 'eventshield_ticket_acks_v1';

const ZONE_LAYOUT: Record<string, { grid_x: number; grid_y: number; sector: string }> = {
  PARKING_NORTH: { grid_x: 0, grid_y: 0, sector: 'North' },
  GATE_1: { grid_x: 1, grid_y: 0, sector: 'North' },
  BACKSTAGE: { grid_x: 2, grid_y: 0, sector: 'Operations' },
  GATE_2: { grid_x: 2, grid_y: 1, sector: 'East' },
  MAIN_STAGE: { grid_x: 1, grid_y: 1, sector: 'Central' },
  FOOD_COURT: { grid_x: 1, grid_y: 2, sector: 'Central' },
  MEDICAL_TENT: { grid_x: 2, grid_y: 2, sector: 'East' },
  GATE_3: { grid_x: 1, grid_y: 3, sector: 'South' },
};

export function toZoneRecord(z: ZoneApiRecord, idx: number): ZoneRecord {
  const layout = ZONE_LAYOUT[z.id];
  if (layout) {
    return { ...z, ...layout };
  }
  return {
    ...z,
    sector: 'Venue',
    grid_x: idx % 4,
    grid_y: Math.floor(idx / 4) % 4,
  };
}

export function mapPacketTypeToProblemType(type: PacketType): ProblemType {
  if (type === 'SOS_MEDICAL') return 'MEDICAL';
  if (type === 'SOS_FIRE') return 'FIRE_SMOKE';
  return 'SECURITY';
}

export function mapProblemTypeToPacketType(type: ProblemType): Extract<
  PacketType,
  'SOS_MEDICAL' | 'SOS_FIRE' | 'SOS_SECURITY'
> {
  if (type === 'MEDICAL') return 'SOS_MEDICAL';
  if (type === 'FIRE_SMOKE') return 'SOS_FIRE';
  return 'SOS_SECURITY';
}

export function mapTicketToMergedIncident(t: TicketApiRecord): MergedIncident {
  let status: IncidentStatus = 'REPORTED';
  if (
    t.status === 'RESOLVED' ||
    t.status === 'AWAITING_REVIEW' ||
    t.status === 'CLOSED'
  ) {
    status = 'RESOLVED';
  } else if (t.status === 'DISPATCHED' || t.status === 'DEPT_CONFIRMED') {
    status = 'ON_THE_WAY';
  } else if (t.status === 'ASSIGNED' || t.status === 'ACCEPTED') {
    status = 'ASSIGNED';
  } else if (t.status === 'VERIFIED') {
    status = 'VERIFIED';
  }

  return {
    id: t.id,
    type: mapProblemTypeToPacketType(t.type),
    zone: t.zone,
    prio: t.priority,
    ts: Date.parse(t.ts_device) || Date.parse(t.ts_authority) || Date.now(),
    dev: t.source,
    ver: 1,
    payload: t.description || t.landmark || undefined,
    status,
    assignedTeam: t.assigned_to ?? undefined,
    possibleDuplicate: t.possible_duplicates.length > 0 || Boolean(t.duplicate_of),
    duplicateOfId: t.duplicate_of ?? undefined,
    receivedLate: t.received_late,
    controllerOverride: false,
    updatedAt: Date.parse(t.ts_authority) || Date.now(),
  };
}

export function savePacketMetadata(packetId: string, meta: SosPacketMetadata): void {
  try {
    const raw = localStorage.getItem(PACKET_META_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, SosPacketMetadata>) : {};
    map[packetId] = meta;
    localStorage.setItem(PACKET_META_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export function getPacketMetadata(packetId: string): SosPacketMetadata | undefined {
  try {
    const raw = localStorage.getItem(PACKET_META_KEY);
    if (!raw) return undefined;
    const map = JSON.parse(raw) as Record<string, SosPacketMetadata>;
    return map[packetId];
  } catch {
    return undefined;
  }
}

export function saveTicketAck(ack: TicketAckResponse): void {
  try {
    const raw = localStorage.getItem(TICKET_ACKS_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, TicketAckResponse>) : {};
    map[ack.ticket_id] = ack;
    localStorage.setItem(TICKET_ACKS_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

export function loadTicketAcks(): Record<string, TicketAckResponse> {
  try {
    const raw = localStorage.getItem(TICKET_ACKS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, TicketAckResponse>) : {};
  } catch {
    return {};
  }
}

class AuthorityBackend {
  public readonly isMockMode = false;

  async getSession(): Promise<AuthSession | null> {
    const raw = localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as AuthSession;
    } catch {
      return null;
    }
  }

  private saveSession(session: AuthSession): AuthSession {
    localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
    return session;
  }

  async registerAttendee(input: {
    email?: string;
    password?: string;
    name: string;
    phone: string;
    consentGiven: boolean;
  }): Promise<AuthSession> {
    const userId = generateUuidV4();
    const anonDevId = `rep-${userId.slice(0, 8)}`;
    const profile: ProfileRecord = {
      id: userId,
      anon_dev_id: anonDevId,
      role: 'attendee',
      name: input.name.trim(),
      phone: input.phone.trim(),
      consent_given: input.consentGiven,
    };
    return this.saveSession({
      userId,
      actorId: anonDevId,
      name: profile.name,
      role: 'REPORTER',
      anonDevId,
      isAnonymous: false,
      profile,
    });
  }

  async signInAnonymous(): Promise<AuthSession> {
    const userId = generateUuidV4();
    const anonDevId = `anon-${userId.slice(0, 8)}`;
    return this.saveSession({
      userId,
      actorId: anonDevId,
      name: 'Anonymous Reporter',
      role: 'REPORTER',
      anonDevId,
      isAnonymous: true,
    });
  }

  async signInActor(actorId: string, pin: string): Promise<AuthSession> {
    const res = await authorityClient.login(actorId.trim(), pin.trim());
    return this.saveSession({
      userId: res.actor_id,
      actorId: res.actor_id,
      name: res.name,
      role: res.role,
      anonDevId: res.actor_id,
      isAnonymous: false,
      accessToken: res.access_token,
    });
  }

  async signOut(): Promise<void> {
    localStorage.removeItem(SESSION_STORAGE_KEY);
  }

  async listZones(): Promise<ZoneRecord[]> {
    const zones = await authorityClient.listZones();
    return zones.map(toZoneRecord);
  }

  async submitPacket(packet: Packet): Promise<Ack> {
    const session = await this.getSession();
    const meta = getPacketMetadata(packet.id);
    const problemType = meta?.problemType ?? mapPacketTypeToProblemType(packet.type);
    const severity: Severity =
      meta?.severity ??
      (packet.prio === 'P1' ? 'URGENT' : packet.prio === 'P2' ? 'MEDIUM' : 'LOW');

    const isStaffSubmitter =
      Boolean(session?.accessToken) &&
      (session?.role === 'VOLUNTEER' || session?.role === 'COMMANDER');

    const ackResp = await authorityClient.submitTicket(
      {
        id: packet.id,
        type: problemType,
        severity,
        zone: packet.zone,
        landmark: meta?.landmark || '',
        description: packet.payload || '',
        ts_device: new Date(packet.ts).toISOString(),
        source: isStaffSubmitter ? 'VOLUNTEER' : 'QR',
        packet_id: packet.id,
        signature: packet.sig,
      },
      isStaffSubmitter ? session?.accessToken : undefined
    );

    saveTicketAck(ackResp);

    const contactPhone = meta?.contactPhone || session?.profile?.phone;
    if (contactPhone && contactPhone.trim().length >= 5) {
      try {
        await authorityClient.attachContact(ackResp.ticket_id, contactPhone.trim());
      } catch {
        // Non-blocking: core ticket is already ACKed
      }
    }

    return {
      packetId: packet.id,
      ackBy: 'eventshield-authority',
      ts: Date.now(),
      road: 'internet',
    };
  }

  subscribeDashboard(token: string, onEvent: () => void): () => void {
    let closed = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;

    const connect = () => {
      if (closed) return;
      try {
        ws = new WebSocket(getWsUrl('/ws/dashboard', token));
        ws.onmessage = () => {
          onEvent();
        };
        ws.onclose = () => {
          if (!closed) {
            reconnectTimer = window.setTimeout(connect, 3000);
          }
        };
        ws.onerror = () => {
          ws?.close();
        };
      } catch {
        reconnectTimer = window.setTimeout(connect, 5000);
      }
    };

    connect();
    const pollTimer = window.setInterval(onEvent, 12000);

    return () => {
      closed = true;
      window.clearInterval(pollTimer);
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
      }
      ws?.close();
    };
  }

  async updateZoneCrowd(zoneId: string, crowdLevel: CrowdLevel, token: string) {
    return authorityClient.updateZoneCrowd(zoneId, crowdLevel, token);
  }
}

export const backend = new AuthorityBackend();
