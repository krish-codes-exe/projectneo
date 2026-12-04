import { describe, expect, it } from 'vitest';
import {
  DEMO_EVENT_PRIVKEY_HEX,
  DEMO_EVENT_PUBKEY_HEX,
  PacketSchema,
  createPacket,
  decrementTtl,
  derivePublicKeyHex,
  getPacketByteSize,
  signWarRoomToken,
  verifyPacketSignature,
  verifyWarRoomToken,
} from '../src/index.js';

describe('crypto & packet schema', () => {
  it('derives the documented event public key from the prototype private key', () => {
    expect(derivePublicKeyHex(DEMO_EVENT_PRIVKEY_HEX)).toBe(
      DEMO_EVENT_PUBKEY_HEX
    );
  });

  it('signs and verifies a packet, and stays under 1 KB', () => {
    const pkt = createPacket({
      type: 'SOS_MEDICAL',
      zone: 'Z3',
      prio: 'P1',
      dev: 'kiosk-z3',
      payload: 'Fainted near east steps',
    });

    expect(verifyPacketSignature(pkt)).toBe(true);
    expect(getPacketByteSize(pkt)).toBeLessThanOrEqual(1024);
  });

  it('rejects tampered packet fields', () => {
    const pkt = createPacket({
      type: 'SOS_FIRE',
      zone: 'Z1',
      prio: 'P1',
      dev: 'kiosk-z1',
    });

    const tampered = { ...pkt, zone: 'Z9' };
    expect(verifyPacketSignature(tampered)).toBe(false);
  });

  it('preserves signature validity when TTL is decremented by relays', () => {
    const pkt = createPacket({
      type: 'SOS_SECURITY',
      zone: 'Z5',
      prio: 'P2',
      dev: 'gate-5',
      ttl: 4,
    });

    const relayed = decrementTtl(pkt);
    expect(relayed).not.toBeNull();
    expect(relayed?.ttl).toBe(3);
    expect(verifyPacketSignature(relayed!)).toBe(true);
  });

  it('enforces payload <= 140 chars and blocks PII (phone/email)', () => {
    expect(() =>
      createPacket({
        type: 'SOS_MEDICAL',
        zone: 'Z2',
        prio: 'P1',
        dev: 'kiosk-z2',
        payload: 'a'.repeat(141),
      })
    ).toThrow();

    expect(() =>
      createPacket({
        type: 'SOS_MEDICAL',
        zone: 'Z2',
        prio: 'P1',
        dev: 'kiosk-z2',
        payload: 'Call 9876543210 immediately',
      })
    ).toThrow();

    expect(() =>
      createPacket({
        type: 'SOS_MEDICAL',
        zone: 'Z2',
        prio: 'P1',
        dev: 'kiosk-z2',
        payload: 'Contact user@example.com',
      })
    ).toThrow();

    const valid = createPacket({
      type: 'SOS_MEDICAL',
      zone: 'Z2',
      prio: 'P1',
      dev: 'kiosk-z2',
      payload: 'Need stretcher at main stage left',
    });
    expect(PacketSchema.safeParse(valid).success).toBe(true);
  });

  it('signs and verifies War Room expiring tokens', () => {
    const now = 1_764_822_000_000;
    const token = signWarRoomToken({
      roomId: '11111111-1111-4111-8111-111111111111',
      incidentId: '22222222-2222-4222-8222-222222222222',
      role: 'responder',
      exp: now + 60_000,
    });

    const validRes = verifyWarRoomToken(token, now + 10_000);
    expect(validRes.valid).toBe(true);
    if (validRes.valid) {
      expect(validRes.payload.role).toBe('responder');
    }

    const expiredRes = verifyWarRoomToken(token, now + 120_000);
    expect(expiredRes.valid).toBe(false);

    const tamperedRes = verifyWarRoomToken(token + '00', now + 10_000);
    expect(tamperedRes.valid).toBe(false);
  });
});
