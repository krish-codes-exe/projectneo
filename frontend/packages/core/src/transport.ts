import type { Ack, Packet, RoadType } from './types.js';

export interface Transport {
  id: string;
  road?: RoadType;
  isAvailable(): Promise<boolean>;
  send(packet: Packet): Promise<void>;
  onReceive(cb: (packet: Packet) => void): void;
  onPeer(cb: (peerId: string) => void): void;
  onAck?(cb: (ack: Ack) => void): void;
}

/**
 * FakeTransport for unit tests (supports simulating availability, failures, ACKs, and incoming packets).
 */
export class FakeTransport implements Transport {
  public readonly id: string;
  public readonly road: RoadType;
  public available: boolean;
  public failOnSend: boolean;
  public autoAck: boolean;
  public readonly sentPackets: Packet[] = [];

  private receiveCbs: Array<(packet: Packet) => void> = [];
  private peerCbs: Array<(peerId: string) => void> = [];
  private ackCbs: Array<(ack: Ack) => void> = [];

  constructor(options?: {
    id?: string;
    road?: RoadType;
    available?: boolean;
    failOnSend?: boolean;
    autoAck?: boolean;
  }) {
    this.id = options?.id ?? 'fake-transport';
    this.road = options?.road ?? 'internet';
    this.available = options?.available ?? true;
    this.failOnSend = options?.failOnSend ?? false;
    this.autoAck = options?.autoAck ?? true;
  }

  async isAvailable(): Promise<boolean> {
    return this.available;
  }

  async send(packet: Packet): Promise<void> {
    if (!this.available) {
      throw new Error(`Transport ${this.id} unavailable`);
    }
    if (this.failOnSend) {
      throw new Error(`Transport ${this.id} simulated send failure`);
    }
    this.sentPackets.push(packet);
    if (this.autoAck) {
      const ack: Ack = {
        packetId: packet.id,
        ackBy: this.id,
        ts: Date.now(),
        road: this.road,
      };
      for (const cb of this.ackCbs) {
        cb(ack);
      }
    }
  }

  onReceive(cb: (packet: Packet) => void): void {
    this.receiveCbs.push(cb);
  }

  onPeer(cb: (peerId: string) => void): void {
    this.peerCbs.push(cb);
  }

  onAck(cb: (ack: Ack) => void): void {
    this.ackCbs.push(cb);
  }

  emitReceive(packet: Packet): void {
    for (const cb of this.receiveCbs) {
      cb(packet);
    }
  }

  emitPeer(peerId: string): void {
    for (const cb of this.peerCbs) {
      cb(peerId);
    }
  }

  emitAck(ack: Ack): void {
    for (const cb of this.ackCbs) {
      cb(ack);
    }
  }
}
