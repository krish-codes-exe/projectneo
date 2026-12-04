import type { Ack, Packet, Transport } from '@eventshield/core';

export interface PacketSubmitter {
  submitPacket(packet: Packet): Promise<Ack>;
}

/**
 * HttpTransport implements @eventshield/core's Transport interface over LAN/Internet
 * talking to the EventShield Authority Node API, with offline simulation support.
 */
export class HttpTransport implements Transport {
  public readonly id = 'http-authority';
  public readonly road = 'internet' as const;
  private offlineSimulated = false;
  private receiveCbs: Array<(packet: Packet) => void> = [];
  private peerCbs: Array<(peerId: string) => void> = [];
  private ackCbs: Array<(ack: Ack) => void> = [];

  constructor(private readonly backend: PacketSubmitter) {}

  setOfflineSimulated(offline: boolean): void {
    this.offlineSimulated = offline;
  }

  getOfflineSimulated(): boolean {
    return this.offlineSimulated;
  }

  async isAvailable(): Promise<boolean> {
    if (this.offlineSimulated) return false;
    return typeof navigator !== 'undefined' ? navigator.onLine : true;
  }

  async send(packet: Packet): Promise<void> {
    if (!(await this.isAvailable())) {
      throw new Error('Network road is offline');
    }
    const ack = await this.backend.submitPacket(packet);
    for (const cb of this.ackCbs) {
      cb(ack);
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
}
