import type { IncidentStatus, MergedIncident, Packet } from './types.js';

export const DUPLICATE_WINDOW_MS = 5 * 60 * 1000; // 5 minutes
export const LATE_PACKET_THRESHOLD_MS = 60 * 1000; // 1 minute behind latest known ts

export interface StatusUpdatePayload {
  incidentId?: string;
  status?: IncidentStatus;
  verifiedBy?: string;
  assignedTeam?: string;
  controllerOverride?: boolean;
}

export function isSosPacket(packet: Packet): boolean {
  return (
    packet.type === 'SOS_MEDICAL' ||
    packet.type === 'SOS_FIRE' ||
    packet.type === 'SOS_SECURITY'
  );
}

/**
 * Checks whether an incoming SOS packet matches an existing incident in the same zone + type
 * within the dedupe window (default 5 minutes), with a different packet ID.
 */
export function findPossibleDuplicate(
  incoming: Packet,
  existing: MergedIncident[],
  windowMs: number = DUPLICATE_WINDOW_MS
): MergedIncident | undefined {
  if (!isSosPacket(incoming)) return undefined;
  return existing.find(
    (item) =>
      item.id !== incoming.id &&
      item.zone === incoming.zone &&
      item.type === incoming.type &&
      item.status !== 'RESOLVED' &&
      Math.abs(item.ts - incoming.ts) <= windowMs
  );
}

/**
 * Resolves conflicting updates between an existing incident and an incoming update.
 * Rule: controller always overrides; otherwise higher `ver` wins.
 */
export function shouldIncomingWin(
  existing: MergedIncident,
  incomingVer: number,
  incomingControllerOverride: boolean
): boolean {
  if (incomingControllerOverride && !existing.controllerOverride) {
    return true;
  }
  if (existing.controllerOverride && !incomingControllerOverride) {
    return false;
  }
  return incomingVer > existing.ver;
}

export interface MergePacketOptions {
  arrivalTs?: number;
  duplicateWindowMs?: number;
  lateThresholdMs?: number;
  controllerOverride?: boolean;
  statusOverride?: IncidentStatus;
  verifiedBy?: string;
  assignedTeam?: string;
}

/**
 * Merges a single incoming packet into an existing list of incidents (pure, immutable).
 * - Same id -> ignore (idempotent)
 * - Same zone + type within window -> flagged possibleDuplicate
 * - Higher ver or controller override -> updates status/details
 * - Late offline packet (ts older than latest known ts by threshold) -> flagged receivedLate & sorted by original ts
 */
export function mergePacket(
  incidents: MergedIncident[],
  packet: Packet,
  options: MergePacketOptions = {}
): { incidents: MergedIncident[]; action: 'ignored' | 'inserted' | 'updated' } {
  const arrivalTs = options.arrivalTs ?? Date.now();
  const duplicateWindowMs = options.duplicateWindowMs ?? DUPLICATE_WINDOW_MS;
  const lateThresholdMs = options.lateThresholdMs ?? LATE_PACKET_THRESHOLD_MS;

  const existingIdx = incidents.findIndex((i) => i.id === packet.id);
  if (existingIdx !== -1) {
    const current = incidents[existingIdx];
    const incomingOverride = options.controllerOverride ?? false;
    if (!shouldIncomingWin(current, packet.ver, incomingOverride)) {
      return { incidents, action: 'ignored' };
    }
    const updated: MergedIncident = {
      ...current,
      ver: Math.max(current.ver, packet.ver),
      payload: packet.payload ?? current.payload,
      status: options.statusOverride ?? current.status,
      verifiedBy: options.verifiedBy ?? current.verifiedBy,
      assignedTeam: options.assignedTeam ?? current.assignedTeam,
      controllerOverride: current.controllerOverride || incomingOverride,
      updatedAt: arrivalTs,
    };
    const next = [...incidents];
    next[existingIdx] = updated;
    return { incidents: sortByOriginalTs(next), action: 'updated' };
  }

  const latestTs = incidents.reduce((max, item) => Math.max(max, item.ts), 0);
  const receivedLate =
    latestTs > 0 && latestTs - packet.ts > lateThresholdMs;

  const dup = findPossibleDuplicate(packet, incidents, duplicateWindowMs);

  const created: MergedIncident = {
    id: packet.id,
    type: packet.type,
    zone: packet.zone,
    prio: packet.prio,
    ts: packet.ts,
    dev: packet.dev,
    ver: packet.ver,
    payload: packet.payload,
    status: options.statusOverride ?? 'REPORTED',
    verifiedBy: options.verifiedBy,
    assignedTeam: options.assignedTeam,
    possibleDuplicate: Boolean(dup),
    duplicateOfId: dup?.id,
    receivedLate,
    controllerOverride: options.controllerOverride ?? false,
    updatedAt: arrivalTs,
  };

  return {
    incidents: sortByOriginalTs([...incidents, created]),
    action: 'inserted',
  };
}

export function sortByOriginalTs(
  incidents: MergedIncident[]
): MergedIncident[] {
  return [...incidents].sort((a, b) => a.ts - b.ts);
}
