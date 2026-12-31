// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Codes from an authenticator app: TOTP (RFC 6238) on HOTP (RFC 4226), with the usual settings every app understands: SHA-1, six digits, thirty seconds. */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
/** Base32 of RFC 4648, without the padding. */
export function base32(b: Uint8Array) {
  let out = '',
    bits = 0,
    v = 0;
  for (const x of b) {
    v = (v << 8) | x;
    bits += 8;
    while (bits >= 5) {
      out += ABC[(v >>> (bits - 5)) & 31];
      bits -= 5;
    }
    v &= (1 << bits) - 1;
  }
  return bits ? out + ABC[(v << (5 - bits)) & 31] : out;
}
export function unbase32(s: string) {
  const out: number[] = [];
  let bits = 0,
    v = 0;
  for (const ch of s.toUpperCase().replace(/[\s=-]/g, '')) {
    const i = ABC.indexOf(ch);
    if (i < 0) throw new Error('base32');
    v = ((v << 5) | i) & 0xfff;
    bits += 5;
    if (bits >= 8) {
      out.push((v >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}
export function hotp(key: Uint8Array, counter: number, digits = 6) {
  const m = Buffer.alloc(8);
  m.writeBigUInt64BE(BigInt(counter));
  const h = createHmac('sha1', key).update(m).digest();
  const o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 10 ** digits).padStart(digits, '0');
}
export const STEP = 30;
export const stepAt = (ms = Date.now()) => Math.floor(ms / 1000 / STEP);
export const totp = (key: Uint8Array, ms = Date.now(), digits = 6) => hotp(key, stepAt(ms), digits);
export const newSecret = () => base32(randomBytes(20));
/** Which time step this code belongs to, looking one step back and one ahead for clocks that are a little off; null when it fits none. Only steps after `last` count, so a code never works twice. */
export function stepOf(secret: string, code: string, last = 0, ms = Date.now()): number | null {
  const c = code.replace(/\s/g, '');
  if (!/^\d{6}$/.test(c)) return null;
  const key = unbase32(secret),
    now = stepAt(ms);
  let hit: number | null = null;
  for (const s of [now - 1, now, now + 1])
    if (timingSafeEqual(Buffer.from(hotp(key, s)), Buffer.from(c)) && s > last && hit === null) hit = s;
  return hit;
}
/** What the authenticator app reads from the QR code. */
export const otpUri = (secret: string, account: string, issuer: string) =>
  `otpauth://totp/${encodeURIComponent(issuer.replace(/:/g, ' '))}:${encodeURIComponent(account)}?secret=${secret}&issuer=${encodeURIComponent(issuer.replace(/:/g, ' '))}`;
/** Ten codes for the day the phone is gone. Fifty random bits each, shown as xxxxx-xxxxx. */
export const newCodes = () =>
  Array.from({ length: 10 }, () => {
    const s = base32(randomBytes(7)).slice(0, 10).toLowerCase();
    return s.slice(0, 5) + '-' + s.slice(5);
  });
export const tidyCode = (s: string) => s.toLowerCase().replace(/[^a-z2-7]/g, '');
