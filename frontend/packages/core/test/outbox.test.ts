import { describe, expect, it } from 'vitest';
import {
  ConnectivityManager,
  FakeTransport,
  MemoryStorage,
  computeBackoffMs,
  createPacket,
} from '../src/index.js';

describe('outbox, ACK & connectivity manager', () => {
  it('saves as PENDING locally when all transports are offline, then flushes and ACKs on reconnect', async () => {
    const storage = new MemoryStorage();
    const internet = new FakeTransport({
      id: 'supabase-http',
      road: 'internet',
      available: false,
      autoAck: true,
    });

    const cm = new ConnectivityManager({
      storage,
      transports: [internet],
    });

    const pkt = createPacket({
      type: 'SOS_MEDICAL',
      zone: 'Z3',
      prio: 'P1',
      dev: 'kiosk-z3',
    });

    const initial = await cm.sendLocalFirst(pkt, 1_000);
    expect(initial.state).toBe('PENDING');
    expect(internet.sentPackets).toHaveLength(0);

    // Reconnect internet and flush
    internet.available = true;
    const flushed = await cm.flushOutbox(1_500);
    expect(flushed).toBe(1);

    const after = await cm.outbox.getEntry(pkt.id);
    expect(after?.state).toBe('ACKED');
    expect(after?.ackRoad).toBe('internet');
  });

  it('prefers Internet > LAN > Mesh and falls back to LAN when Internet fails', async () => {
    const storage = new MemoryStorage();
    const mesh = new FakeTransport({ id: 'mesh', road: 'mesh', available: true });
    const lan = new FakeTransport({ id: 'lan', road: 'lan', available: true });
    const internet = new FakeTransport({
      id: 'http',
      road: 'internet',
      available: true,
      failOnSend: true,
    });

    // Pass transports out of order to verify priority sorting
    const cm = new ConnectivityManager({
      storage,
      transports: [mesh, lan, internet],
    });

    const pkt = createPacket({
      type: 'SOS_FIRE',
      zone: 'Z1',
      prio: 'P1',
      dev: 'kiosk-z1',
    });

    const entry = await cm.sendLocalFirst(pkt, 2_000);
    expect(internet.sentPackets).toHaveLength(0);
    expect(lan.sentPackets).toHaveLength(1);
    expect(mesh.sentPackets).toHaveLength(0);
    expect(entry.state).toBe('ACKED');
    expect(entry.ackRoad).toBe('lan');
  });

  it('retries with exponential backoff on send failure', async () => {
    const storage = new MemoryStorage();
    const internet = new FakeTransport({
      id: 'http',
      road: 'internet',
      available: true,
      failOnSend: true,
    });

    const cm = new ConnectivityManager({
      storage,
      transports: [internet],
    });

    const pkt = createPacket({
      type: 'CHECKIN',
      zone: 'Z8',
      prio: 'P3',
      dev: 'vol-1',
    });

    const entry = await cm.sendLocalFirst(pkt, 10_000);
    expect(entry.state).toBe('PENDING');
    expect(entry.attempts).toBe(1);
    expect(entry.nextRetryAt).toBe(10_000 + computeBackoffMs(1));

    // Too early to retry
    const earlyFlush = await cm.flushOutbox(10_500);
    expect(earlyFlush).toBe(0);

    // Fix transport and flush after backoff
    internet.failOnSend = false;
    const okFlush = await cm.flushOutbox(entry.nextRetryAt + 1);
    expect(okFlush).toBe(1);
    const acked = await cm.outbox.getEntry(pkt.id);
    expect(acked?.state).toBe('ACKED');
  });
});
