import { describe, expect, it } from 'vitest';
import {
  computeZonePulse,
  createPacket,
  mergePacket,
  type MergedIncident,
} from '../src/index.js';

describe('dedupe, merge rules & zone pulse', () => {
  it('ignores exact duplicate packet IDs when ver is not higher', () => {
    const pkt = createPacket({
      type: 'SOS_MEDICAL',
      zone: 'Z1',
      prio: 'P1',
      dev: 'kiosk-z1',
      ts: 1_000_000,
    });

    const first = mergePacket([], pkt, { arrivalTs: 1_001_000 });
    expect(first.action).toBe('inserted');

    const second = mergePacket(first.incidents, pkt, { arrivalTs: 1_002_000 });
    expect(second.action).toBe('ignored');
    expect(second.incidents).toHaveLength(1);
  });

  it('flags same zone + type within 5 minutes as possibleDuplicate', () => {
    const p1 = createPacket({
      type: 'SOS_FIRE',
      zone: 'Z4',
      prio: 'P1',
      dev: 'kiosk-z4a',
      ts: 1_000_000,
    });
    const p2 = createPacket({
      type: 'SOS_FIRE',
      zone: 'Z4',
      prio: 'P1',
      dev: 'kiosk-z4b',
      ts: 1_000_000 + 60_000,
    });

    const r1 = mergePacket([], p1);
    const r2 = mergePacket(r1.incidents, p2);
    expect(r2.incidents).toHaveLength(2);
    expect(r2.incidents[1].possibleDuplicate).toBe(true);
    expect(r2.incidents[1].duplicateOfId).toBe(p1.id);
  });

  it('resolves conflicts by higher ver, with controller always overriding', () => {
    const base = createPacket({
      type: 'SOS_SECURITY',
      zone: 'Z2',
      prio: 'P2',
      dev: 'gate-2',
      ts: 1_000_000,
      ver: 1,
    });

    let state: MergedIncident[] = mergePacket([], base).incidents;

    // Controller overrides at ver=2
    const controllerUpdate = { ...base, ver: 2 };
    state = mergePacket(state, controllerUpdate, {
      controllerOverride: true,
      statusOverride: 'VERIFIED',
      verifiedBy: 'ctrl-1',
    }).incidents;
    expect(state[0].status).toBe('VERIFIED');
    expect(state[0].controllerOverride).toBe(true);

    // Non-controller higher ver=5 must NOT override controller
    const rogueUpdate = { ...base, ver: 5 };
    const afterRogue = mergePacket(state, rogueUpdate, {
      controllerOverride: false,
      statusOverride: 'RESOLVED',
    });
    expect(afterRogue.action).toBe('ignored');
    expect(afterRogue.incidents[0].status).toBe('VERIFIED');
  });

  it('sorts late offline packets by original ts and marks receivedLate', () => {
    const newer = createPacket({
      type: 'SOS_MEDICAL',
      zone: 'Z6',
      prio: 'P2',
      dev: 'kiosk-z6',
      ts: 2_000_000,
    });
    const olderOffline = createPacket({
      type: 'SOS_FIRE',
      zone: 'Z7',
      prio: 'P1',
      dev: 'kiosk-z7',
      ts: 1_800_000, // 200s earlier (> 60s threshold)
    });

    let state = mergePacket([], newer, { arrivalTs: 2_001_000 }).incidents;
    state = mergePacket(state, olderOffline, { arrivalTs: 2_005_000 }).incidents;

    expect(state).toHaveLength(2);
    expect(state[0].id).toBe(olderOffline.id);
    expect(state[0].receivedLate).toBe(true);
    expect(state[1].id).toBe(newer.id);
    expect(state[1].receivedLate).toBe(false);
  });

  it('computes Zone Pulse levels accurately', () => {
    const p1 = createPacket({
      type: 'SOS_FIRE',
      zone: 'Z1',
      prio: 'P1',
      dev: 'd1',
      ts: 1_000_000,
    });
    const p2 = createPacket({
      type: 'SOS_SECURITY',
      zone: 'Z2',
      prio: 'P3',
      dev: 'd2',
      ts: 1_000_000,
    });

    let incidents = mergePacket([], p1).incidents;
    incidents = mergePacket(incidents, p2).incidents;

    const pulse = computeZonePulse(['Z1', 'Z2', 'Z3'], incidents);
    expect(pulse.find((z) => z.zone === 'Z1')?.level).toBe('CRITICAL');
    expect(pulse.find((z) => z.zone === 'Z2')?.level).toBe('BUSY');
    expect(pulse.find((z) => z.zone === 'Z3')?.level).toBe('CALM');
  });
});
