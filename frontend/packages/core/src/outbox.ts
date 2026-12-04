import type { Ack, OutboxEntry, Packet } from './types.js';
import type { Storage } from './storage.js';

export const OUTBOX_PREFIX = 'outbox:';
export const BASE_RETRY_MS = 1000;
export const MAX_RETRY_MS = 30000;

export function computeBackoffMs(
  attempts: number,
  baseMs: number = BASE_RETRY_MS,
  maxMs: number = MAX_RETRY_MS
): number {
  const exp = Math.min(attempts, 10);
  return Math.min(maxMs, baseMs * Math.pow(2, exp));
}

export class OutboxManager {
  constructor(private readonly storage: Storage) {}

  private key(packetId: string): string {
    return `${OUTBOX_PREFIX}${packetId}`;
  }

  /**
   * Local-first rule: save to Storage as PENDING before any network call.
   */
  async enqueue(packet: Packet, now: number = Date.now()): Promise<OutboxEntry> {
    const existing = await this.storage.get<OutboxEntry>(this.key(packet.id));
    if (existing) {
      return existing;
    }
    const entry: OutboxEntry = {
      packet,
      state: 'PENDING',
      attempts: 0,
      createdAt: now,
      nextRetryAt: now,
    };
    await this.storage.set(this.key(packet.id), entry);
    return entry;
  }

  async markSent(packetId: string, now: number = Date.now()): Promise<OutboxEntry | undefined> {
    const entry = await this.storage.get<OutboxEntry>(this.key(packetId));
    if (!entry || entry.state === 'ACKED') return entry;
    const updated: OutboxEntry = {
      ...entry,
      state: 'SENT',
      attempts: entry.attempts + 1,
      nextRetryAt: now + computeBackoffMs(entry.attempts + 1),
    };
    await this.storage.set(this.key(packetId), updated);
    return updated;
  }

  async markFailedAttempt(
    packetId: string,
    error: string,
    now: number = Date.now()
  ): Promise<OutboxEntry | undefined> {
    const entry = await this.storage.get<OutboxEntry>(this.key(packetId));
    if (!entry || entry.state === 'ACKED') return entry;
    const attempts = entry.attempts + 1;
    const updated: OutboxEntry = {
      ...entry,
      state: 'PENDING',
      attempts,
      nextRetryAt: now + computeBackoffMs(attempts),
      lastError: error,
    };
    await this.storage.set(this.key(packetId), updated);
    return updated;
  }

  async handleAck(ack: Ack): Promise<OutboxEntry | undefined> {
    const entry = await this.storage.get<OutboxEntry>(this.key(ack.packetId));
    if (!entry) return undefined;
    const updated: OutboxEntry = {
      ...entry,
      state: 'ACKED',
      ackedAt: ack.ts,
      ackRoad: ack.road,
    };
    await this.storage.set(this.key(ack.packetId), updated);
    return updated;
  }

  async getEntry(packetId: string): Promise<OutboxEntry | undefined> {
    return this.storage.get<OutboxEntry>(this.key(packetId));
  }

  async listAll(): Promise<OutboxEntry[]> {
    const items = await this.storage.list<OutboxEntry>(OUTBOX_PREFIX);
    return items.sort((a, b) => a.createdAt - b.createdAt);
  }

  async listDue(now: number = Date.now()): Promise<OutboxEntry[]> {
    const all = await this.listAll();
    return all.filter(
      (entry) => entry.state !== 'ACKED' && entry.nextRetryAt <= now
    );
  }
}
