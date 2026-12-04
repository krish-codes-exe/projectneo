import { randomBytes } from '@noble/hashes/utils';
import type {
  Packet,
  PacketPriority,
  PacketType,
  UnsignedPacket,
} from './types.js';
import { PacketSchema, UnsignedPacketSchema } from './schema.js';
import { DEMO_EVENT_PRIVKEY_HEX, signPacket } from './crypto.js';

/**
 * Pure-JS RFC 4122 UUID v4 generator using @noble/hashes randomBytes
 * (avoids depending on browser window.crypto or Node crypto).
 */
export function generateUuidV4(): string {
  const bytes = randomBytes(16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export interface CreatePacketInput {
  id?: string;
  type: PacketType;
  zone: string;
  prio: PacketPriority;
  ts?: number;
  dev: string;
  ttl?: number;
  ver?: number;
  payload?: string;
}

export function createPacket(
  input: CreatePacketInput,
  privateKeyHex: string = DEMO_EVENT_PRIVKEY_HEX
): Packet {
  const unsigned: UnsignedPacket = UnsignedPacketSchema.parse({
    id: input.id ?? generateUuidV4(),
    type: input.type,
    zone: input.zone,
    prio: input.prio,
    ts: input.ts ?? Date.now(),
    dev: input.dev,
    ttl: input.ttl ?? 5,
    ver: input.ver ?? 1,
    ...(input.payload !== undefined && input.payload !== ''
      ? { payload: input.payload }
      : {}),
  });

  const signed = signPacket(unsigned, privateKeyHex);
  return PacketSchema.parse(signed);
}

export function canRelayPacket(packet: Packet): boolean {
  return packet.ttl > 0;
}

export function decrementTtl(packet: Packet): Packet | null {
  if (packet.ttl <= 0) return null;
  return {
    ...packet,
    ttl: packet.ttl - 1,
  };
}
