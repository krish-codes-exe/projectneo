import { ed25519 } from '@noble/curves/ed25519';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils';
import type { Packet, UnsignedPacket, WarRoomTokenPayload } from './types.js';
import { WarRoomTokenPayloadSchema } from './schema.js';

/**
 * Prototype single event keypair (documented in docs/SPEC.md).
 * Private key is for hackathon prototype/demo signing only.
 */
export const DEMO_EVENT_PRIVKEY_HEX =
  '0000000000000000000000000000000000000000000000000000000000000000';
export const DEMO_EVENT_PUBKEY_HEX =
  '3b6a27bcceb6a42d62a3a8d02a6f0d73653215771de243a63ac048a18b59da29';

export function derivePublicKeyHex(privateKeyHex: string): string {
  const pub = ed25519.getPublicKey(hexToBytes(privateKeyHex));
  return bytesToHex(pub);
}

/**
 * Canonical preimage excludes `ttl` so relays can decrement TTL without breaking signature.
 */
export function canonicalPacketPreimage(packet: UnsignedPacket): Uint8Array {
  const canonical = [
    'eventshield:v1',
    packet.id,
    packet.type,
    packet.zone,
    packet.prio,
    String(packet.ts),
    packet.dev,
    String(packet.ver),
    packet.payload ?? '',
  ].join('|');
  return sha256(utf8ToBytes(canonical));
}

export function signPacket(
  unsigned: UnsignedPacket,
  privateKeyHex: string = DEMO_EVENT_PRIVKEY_HEX
): Packet {
  const digest = canonicalPacketPreimage(unsigned);
  const sigBytes = ed25519.sign(digest, hexToBytes(privateKeyHex));
  return {
    ...unsigned,
    sig: bytesToHex(sigBytes),
  };
}

export function verifyPacketSignature(
  packet: Packet,
  publicKeyHex: string = DEMO_EVENT_PUBKEY_HEX
): boolean {
  try {
    const digest = canonicalPacketPreimage(packet);
    return ed25519.verify(
      hexToBytes(packet.sig),
      digest,
      hexToBytes(publicKeyHex)
    );
  } catch {
    return false;
  }
}

const BASE64_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function toBase64Url(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triplet = (b0 << 16) | (b1 << 8) | b2;
    out += BASE64_ALPHABET[(triplet >> 18) & 63];
    out += BASE64_ALPHABET[(triplet >> 12) & 63];
    if (i + 1 < bytes.length) out += BASE64_ALPHABET[(triplet >> 6) & 63];
    if (i + 2 < bytes.length) out += BASE64_ALPHABET[triplet & 63];
  }
  return out;
}

function fromBase64Url(str: string): Uint8Array {
  const bytes: number[] = [];
  for (let i = 0; i < str.length; i += 4) {
    const c0 = BASE64_ALPHABET.indexOf(str[i]);
    const c1 = BASE64_ALPHABET.indexOf(str[i + 1]);
    const c2 = i + 2 < str.length ? BASE64_ALPHABET.indexOf(str[i + 2]) : -1;
    const c3 = i + 3 < str.length ? BASE64_ALPHABET.indexOf(str[i + 3]) : -1;
    if (c0 < 0 || c1 < 0) throw new Error('Invalid base64url');
    bytes.push((c0 << 2) | (c1 >> 4));
    if (c2 >= 0) bytes.push(((c1 & 15) << 4) | (c2 >> 2));
    if (c3 >= 0) bytes.push(((c2 & 3) << 6) | c3);
  }
  return new Uint8Array(bytes);
}

function bytesToUtf8(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; ) {
    const b0 = bytes[i++];
    if (b0 < 0x80) {
      out += String.fromCharCode(b0);
    } else if ((b0 & 0xe0) === 0xc0) {
      const b1 = bytes[i++] & 0x3f;
      out += String.fromCharCode(((b0 & 0x1f) << 6) | b1);
    } else if ((b0 & 0xf0) === 0xe0) {
      const b1 = bytes[i++] & 0x3f;
      const b2 = bytes[i++] & 0x3f;
      out += String.fromCharCode(((b0 & 0x0f) << 12) | (b1 << 6) | b2);
    } else {
      const b1 = bytes[i++] & 0x3f;
      const b2 = bytes[i++] & 0x3f;
      const b3 = bytes[i++] & 0x3f;
      const cp = ((b0 & 0x07) << 18) | (b1 << 12) | (b2 << 6) | b3;
      const offset = cp - 0x10000;
      out += String.fromCharCode(
        0xd800 + (offset >> 10),
        0xdc00 + (offset & 0x3ff)
      );
    }
  }
  return out;
}

export function signWarRoomToken(
  payload: WarRoomTokenPayload,
  privateKeyHex: string = DEMO_EVENT_PRIVKEY_HEX
): string {
  const validated = WarRoomTokenPayloadSchema.parse(payload);
  const encoded = toBase64Url(utf8ToBytes(JSON.stringify(validated)));
  const digest = sha256(utf8ToBytes(encoded));
  const sig = bytesToHex(ed25519.sign(digest, hexToBytes(privateKeyHex)));
  return `${encoded}.${sig}`;
}

export function verifyWarRoomToken(
  token: string,
  now: number = Date.now(),
  publicKeyHex: string = DEMO_EVENT_PUBKEY_HEX
): { valid: true; payload: WarRoomTokenPayload } | { valid: false; reason: string } {
  const parts = token.split('.');
  if (parts.length !== 2) {
    return { valid: false, reason: 'Malformed token' };
  }
  const [encoded, sigHex] = parts;
  try {
    const digest = sha256(utf8ToBytes(encoded));
    const ok = ed25519.verify(
      hexToBytes(sigHex),
      digest,
      hexToBytes(publicKeyHex)
    );
    if (!ok) {
      return { valid: false, reason: 'Invalid signature' };
    }
    const jsonStr = bytesToUtf8(fromBase64Url(encoded));
    const parsed = WarRoomTokenPayloadSchema.parse(JSON.parse(jsonStr));
    if (now > parsed.exp) {
      return { valid: false, reason: 'Token expired' };
    }
    return { valid: true, payload: parsed };
  } catch {
    return { valid: false, reason: 'Token decode error' };
  }
}
