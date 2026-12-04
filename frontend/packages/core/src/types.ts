export type PacketType =
  | 'SOS_MEDICAL'
  | 'SOS_FIRE'
  | 'SOS_SECURITY'
  | 'ZONE_UPDATE'
  | 'CHECKIN'
  | 'STATUS_UPDATE'
  | 'ROOM_UPDATE';

export type PacketPriority = 'P1' | 'P2' | 'P3';

export interface Packet {
  id: string;
  type: PacketType;
  zone: string;
  prio: PacketPriority;
  ts: number;
  dev: string;
  ttl: number;
  ver: number;
  payload?: string;
  sig: string;
}

export type UnsignedPacket = Omit<Packet, 'sig'>;

export type RoadType = 'internet' | 'lan' | 'mesh';

export interface Ack {
  packetId: string;
  ackBy: string;
  ts: number;
  road: RoadType;
}

export type OutboxState = 'PENDING' | 'SENT' | 'ACKED';

export interface OutboxEntry {
  packet: Packet;
  state: OutboxState;
  attempts: number;
  createdAt: number;
  nextRetryAt: number;
  lastError?: string;
  ackedAt?: number;
  ackRoad?: RoadType;
}

export type IncidentStatus =
  | 'REPORTED'
  | 'VERIFIED'
  | 'ASSIGNED'
  | 'ON_THE_WAY'
  | 'RESOLVED';

export type UserRole =
  | 'attendee'
  | 'gate_staff'
  | 'volunteer'
  | 'responder'
  | 'controller';

export type WarRoomRole = 'controller' | 'responder' | 'observer';

export interface WarRoomTokenPayload {
  roomId: string;
  incidentId: string;
  role: WarRoomRole;
  exp: number;
}

export interface MergedIncident {
  id: string;
  type: PacketType;
  zone: string;
  prio: PacketPriority;
  ts: number;
  dev: string;
  ver: number;
  payload?: string;
  status: IncidentStatus;
  verifiedBy?: string;
  assignedTeam?: string;
  possibleDuplicate: boolean;
  duplicateOfId?: string;
  receivedLate: boolean;
  controllerOverride: boolean;
  updatedAt: number;
}

export type ZonePulseLevel = 'CALM' | 'BUSY' | 'ALERT' | 'CRITICAL';

export interface ZonePulse {
  zone: string;
  level: ZonePulseLevel;
  activeCount: number;
  p1Count: number;
  checkinCount: number;
  score: number;
}
