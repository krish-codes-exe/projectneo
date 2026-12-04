import type { Ack, OutboxEntry, Packet, RoadType } from './types.js';
import type { Storage } from './storage.js';
import type { Transport } from './transport.js';
import { OutboxManager } from './outbox.js';
import { PacketSchema } from './schema.js';
import { DEMO_EVENT_PUBKEY_HEX, verifyPacketSignature } from './crypto.js';
import { canRelayPacket, decrementTtl } from './packet.js';

const ROAD_PRIORITY: Record<RoadType, number> = {
  internet: 0,
  lan: 1,
  mesh: 2,
};

const SEEN_PREFIX = 'seen:';

export interface ConnectivityManagerOptions {
  storage: Storage;
  transports: Transport[];
  publicKeyHex?: string;
  enableRelay?: boolean;
  onPacketAccepted?: (packet: Packet, viaTransportId: string) => void;
  onAck?: (ack: Ack) => void;
}

export class ConnectivityManager {
  public readonly outbox: OutboxManager;
  private readonly storage: Storage;
  private readonly transports: Transport[];
  private readonly publicKeyHex: string;
  private readonly enableRelay: boolean;
  private readonly onPacketAccepted?: (
    packet: Packet,
    viaTransportId: string
  ) => void;
  private readonly onAckCb?: (ack: Ack) => void;

  constructor(options: ConnectivityManagerOptions) {
    this.storage = options.storage;
    this.outbox = new OutboxManager(options.storage);
    this.transports = [...options.transports].sort(
      (a, b) =>
        ROAD_PRIORITY[a.road ?? 'mesh'] - ROAD_PRIORITY[b.road ?? 'mesh']
    );
    this.publicKeyHex = options.publicKeyHex ?? DEMO_EVENT_PUBKEY_HEX;
    this.enableRelay = options.enableRelay ?? false;
    this.onPacketAccepted = options.onPacketAccepted;
    this.onAckCb = options.onAck;

    for (const transport of this.transports) {
      transport.onReceive((packet) => {
        void this.handleIncomingPacket(packet, transport);
      });
      if (transport.onAck) {
        transport.onAck((ack) => {
          void this.handleIncomingAck(ack);
        });
      }
    }
  }

  async getAvailableTransports(): Promise<Transport[]> {
    const available: Transport[] = [];
    for (const t of this.transports) {
      if (await t.isAvailable()) {
        available.push(t);
      }
    }
    return available;
  }

  /**
   * Local-first send: always persists to Storage as PENDING first,
   * then attempts immediate flush over available transports (Internet > LAN > Mesh).
   */
  async sendLocalFirst(
    packet: Packet,
    now: number = Date.now()
  ): Promise<OutboxEntry> {
    const entry = await this.outbox.enqueue(packet, now);
    await this.storage.set(`${SEEN_PREFIX}${packet.id}`, true);
    await this.flushOutbox(now);
    return (await this.outbox.getEntry(packet.id)) ?? entry;
  }

  async flushOutbox(now: number = Date.now()): Promise<number> {
    const due = await this.outbox.listDue(now);
    if (due.length === 0) return 0;

    const available = await this.getAvailableTransports();
    if (available.length === 0) return 0;

    let sentCount = 0;
    for (const entry of due) {
      let deliveredToAny = false;
      let lastErr = '';

      for (const transport of available) {
        try {
          await transport.send(entry.packet);
          deliveredToAny = true;
          // Higher-priority road succeeded; stop unless fallback is needed.
          break;
        } catch (err) {
          lastErr = err instanceof Error ? err.message : String(err);
        }
      }

      if (deliveredToAny) {
        await this.outbox.markSent(entry.packet.id, now);
        sentCount++;
      } else if (lastErr) {
        await this.outbox.markFailedAttempt(entry.packet.id, lastErr, now);
      }
    }

    return sentCount;
  }

  async handleIncomingAck(ack: Ack): Promise<void> {
    await this.outbox.handleAck(ack);
    this.onAckCb?.(ack);
  }

  async handleIncomingPacket(
    rawPacket: Packet,
    sourceTransport: Transport
  ): Promise<boolean> {
    const parsed = PacketSchema.safeParse(rawPacket);
    if (!parsed.success) return false;
    const packet = parsed.data;

    if (!verifyPacketSignature(packet, this.publicKeyHex)) {
      return false;
    }

    const seenKey = `${SEEN_PREFIX}${packet.id}`;
    const alreadySeen = await this.storage.get<boolean>(seenKey);
    if (alreadySeen) {
      return false;
    }

    await this.storage.set(seenKey, true);
    this.onPacketAccepted?.(packet, sourceTransport.id);

    if (this.enableRelay && canRelayPacket(packet)) {
      const relayed = decrementTtl(packet);
      if (relayed) {
        const available = await this.getAvailableTransports();
        for (const t of available) {
          if (t.id === sourceTransport.id) continue;
          try {
            await t.send(relayed);
          } catch {
            // Relay best-effort across other roads
          }
        }
      }
    }

    return true;
  }
}
