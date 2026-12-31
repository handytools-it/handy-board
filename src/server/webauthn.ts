// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Passkeys (WebAuthn), only as much as this server needs: a new key without attestation ("none"), and a signature at sign-in. Written from the W3C Web Authentication specification and RFC 8949 (CBOR), RFC 9052/9053 (COSE). */
import { createHash, createPublicKey, timingSafeEqual, verify } from 'node:crypto';

const b64 = (s: string) => Buffer.from(String(s), 'base64url');
const sha256 = (b: Uint8Array | string) => createHash('sha256').update(b).digest();
export class PasskeyError extends Error {}
const no = (why: string): never => {
  throw new PasskeyError(why);
};

/** Reads one CBOR value and says where it ended. Only what authenticators send: whole numbers, bytes, text, lists, maps, true, false, null. */
export function cbor(b: Buffer, at = 0, depth = 0): [any, number] {
  if (depth > 8 || at >= b.length) no('cbor');
  const first = b[at++],
    major = first >> 5,
    info = first & 31;
  let n = info;
  if (info === 24) {
    n = b[at];
    at += 1;
  } else if (info === 25) {
    n = b.readUInt16BE(at);
    at += 2;
  } else if (info === 26) {
    n = b.readUInt32BE(at);
    at += 4;
  } else if (info === 27) {
    const big = b.readBigUInt64BE(at);
    at += 8;
    if (big > BigInt(Number.MAX_SAFE_INTEGER)) no('cbor');
    n = Number(big);
  } else if (info > 27) no('cbor');
  if (major === 0) return [n, at];
  if (major === 1) return [-1 - n, at];
  if (major === 2 || major === 3) {
    if (at + n > b.length) no('cbor');
    const v = b.subarray(at, at + n);
    return [major === 2 ? Buffer.from(v) : v.toString('utf8'), at + n];
  }
  if (major === 4) {
    const l: any[] = [];
    for (let i = 0; i < n; i++) {
      const [v, p] = cbor(b, at, depth + 1);
      l.push(v);
      at = p;
    }
    return [l, at];
  }
  if (major === 5) {
    const m = new Map<any, any>();
    for (let i = 0; i < n; i++) {
      const [k, p] = cbor(b, at, depth + 1);
      const [v, q] = cbor(b, p, depth + 1);
      m.set(k, v);
      at = q;
    }
    return [m, at];
  }
  if (major === 7 && info >= 20 && info <= 22) return [info === 21 ? true : info === 20 ? false : null, at];
  return no('cbor');
}
export interface Jwk {
  kty: string;
  crv?: string;
  x?: string;
  y?: string;
  n?: string;
  e?: string;
}
/** A public key as the authenticator wrote it (COSE) turned into the form Node reads. ES256, RS256 and Ed25519: what phones, computers and hardware keys use. */
export function coseKey(m: Map<number, any>): Jwk {
  const u = (v: any) => (Buffer.isBuffer(v) ? v.toString('base64url') : no('key'));
  const kty = m.get(1),
    alg = m.get(3);
  if (kty === 2 && alg === -7 && m.get(-1) === 1 && m.get(-2)?.length === 32 && m.get(-3)?.length === 32)
    return { kty: 'EC', crv: 'P-256', x: u(m.get(-2)), y: u(m.get(-3)) };
  if (kty === 3 && alg === -257 && m.get(-1)?.length >= 256) return { kty: 'RSA', n: u(m.get(-1)), e: u(m.get(-2)) };
  if (kty === 1 && alg === -8 && m.get(-1) === 6 && m.get(-2)?.length === 32)
    return { kty: 'OKP', crv: 'Ed25519', x: u(m.get(-2)) };
  return no('key');
}
export const ALGS = [-7, -8, -257];
const signedBy = (k: Jwk, data: Buffer, sig: Buffer) => {
  try {
    return verify(k.kty === 'OKP' ? null : 'sha256', data, createPublicKey({ key: k as any, format: 'jwk' }), sig);
  } catch {
    return false;
  }
};

export interface Expect {
  challenge: string;
  origin: string;
  rpId: string;
}
function clientData(json: Buffer, type: string, x: Expect) {
  let cd: any;
  try {
    cd = JSON.parse(json.toString('utf8'));
  } catch {
    no('client');
  }
  if (cd?.type !== type) no('type');
  const a = Buffer.from(String(cd.challenge)),
    b = Buffer.from(x.challenge);
  if (a.length !== b.length || !timingSafeEqual(a, b)) no('challenge');
  if (cd.origin !== x.origin) no('origin');
  if (cd.crossOrigin === true) no('origin');
}
function authData(d: Buffer, x: Expect) {
  if (d.length < 37) no('data');
  if (!timingSafeEqual(d.subarray(0, 32), sha256(x.rpId))) no('rp');
  const flags = d[32];
  if (!(flags & 1)) no('presence');
  if (!(flags & 4)) no('verification');
  return { flags, counter: d.readUInt32BE(33) };
}
/** Checks a new passkey. Gives back what has to be stored. */
export function checkNew(r: { clientDataJSON: string; attestationObject: string }, x: Expect) {
  clientData(b64(r.clientDataJSON), 'webauthn.create', x);
  const [att] = cbor(b64(r.attestationObject));
  const d: Buffer = att instanceof Map ? att.get('authData') : undefined;
  if (!Buffer.isBuffer(d)) no('data');
  const { flags, counter } = authData(d, x);
  if (!(flags & 0x40) || d.length < 55) no('data');
  const len = d.readUInt16BE(53);
  if (len < 1 || len > 1023 || d.length < 55 + len) no('data');
  const [key] = cbor(d, 55 + len);
  if (!(key instanceof Map)) no('key');
  return { id: d.subarray(55, 55 + len).toString('base64url'), jwk: coseKey(key), counter };
}
/** Checks a signature made with a stored passkey. Gives back the new value of its counter. */
export function checkUse(
  r: { clientDataJSON: string; authenticatorData: string; signature: string },
  key: { jwk: Jwk; counter: number },
  x: Expect,
) {
  const cd = b64(r.clientDataJSON),
    d = b64(r.authenticatorData);
  clientData(cd, 'webauthn.get', x);
  const { counter } = authData(d, x);
  if (!signedBy(key.jwk, Buffer.concat([d, sha256(cd)]), b64(r.signature))) no('signature');
  // a counter that does not grow means a copy of the key is in use
  if ((counter || key.counter) && counter <= key.counter) no('counter');
  return counter;
}
