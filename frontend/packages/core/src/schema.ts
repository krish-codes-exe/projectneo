import { z } from 'zod';
import { utf8ToBytes } from '@noble/hashes/utils';

export const MAX_PACKET_BYTES = 1024;
export const MAX_PAYLOAD_CHARS = 140;

const PHONE_REGEX = /(?:\+?\d[\d\s-]{6,}\d)/;
const EMAIL_REGEX = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;

export function containsObviousPii(text: string): boolean {
  return PHONE_REGEX.test(text) || EMAIL_REGEX.test(text);
}

export const PacketTypeSchema = z.enum([
  'SOS_MEDICAL',
  'SOS_FIRE',
  'SOS_SECURITY',
  'ZONE_UPDATE',
  'CHECKIN',
  'STATUS_UPDATE',
  'ROOM_UPDATE',
]);

export const PacketPrioritySchema = z.enum(['P1', 'P2', 'P3']);

export const PayloadSchema = z
  .string()
  .max(MAX_PAYLOAD_CHARS, `payload must be <= ${MAX_PAYLOAD_CHARS} characters`)
  .refine((val) => !containsObviousPii(val), {
    message: 'payload must not contain phone numbers or email addresses (PII)',
  });

export const UnsignedPacketSchema = z.object({
  id: z.string().uuid(),
  type: PacketTypeSchema,
  zone: z.string().regex(/^[A-Z0-9_-]{1,16}$/, 'invalid zone code'),
  prio: PacketPrioritySchema,
  ts: z.number().int().positive(),
  dev: z.string().regex(/^[a-zA-Z0-9_-]{1,32}$/, 'invalid device id'),
  ttl: z.number().int().min(0).max(15),
  ver: z.number().int().min(1),
  payload: PayloadSchema.optional(),
});

export const PacketSchema = UnsignedPacketSchema.extend({
  sig: z.string().regex(/^[0-9a-f]{128}$/i, 'sig must be 128 hex chars'),
}).refine(
  (pkt) => utf8ToBytes(JSON.stringify(pkt)).length <= MAX_PACKET_BYTES,
  {
    message: `serialized packet exceeds ${MAX_PACKET_BYTES} bytes`,
  }
);

export const AckSchema = z.object({
  packetId: z.string().uuid(),
  ackBy: z.string().min(1).max(64),
  ts: z.number().int().positive(),
  road: z.enum(['internet', 'lan', 'mesh']),
});

export const WarRoomTokenPayloadSchema = z.object({
  roomId: z.string().uuid(),
  incidentId: z.string().uuid(),
  role: z.enum(['controller', 'responder', 'observer']),
  exp: z.number().int().positive(),
});

export function getPacketByteSize(packet: unknown): number {
  return utf8ToBytes(JSON.stringify(packet)).length;
}
