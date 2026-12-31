// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** A pretend authenticator for the tests: makes a passkey and signs with it, the way a phone or a hardware key does (WebAuthn, attestation "none"). */
import { createHash, generateKeyPairSync, sign } from 'node:crypto';

export const enc = (v: any): Buffer => { const head = (major: number, n: number) => (n < 24 ? Buffer.from([(major << 5) | n]) : n < 256 ? Buffer.from([(major << 5) | 24, n]) : Buffer.from([(major << 5) | 25, n >> 8, n & 255])); if (typeof v === 'number') return v >= 0 ? head(0, v) : head(1, -1 - v); if (Buffer.isBuffer(v)) return Buffer.concat([head(2, v.length), v]); if (typeof v === 'string') return Buffer.concat([head(3, Buffer.byteLength(v)), Buffer.from(v)]); if (v instanceof Map) return Buffer.concat([head(5, v.size), ...[...v].flatMap(([k, x]) => [enc(k), enc(x)])]); if (Array.isArray(v)) return Buffer.concat([head(4, v.length), ...v.map(enc)]); throw new Error('enc'); };
const u = (s: string) => Buffer.from(s, 'base64url'), sha = (b: Uint8Array | string) => createHash('sha256').update(b).digest();
export function device(kind: 'ec' | 'ed' | 'rsa', rp = 'board.example.com', tag = '') {
  const { publicKey, privateKey } = kind === 'ec' ? generateKeyPairSync('ec', { namedCurve: 'P-256' }) : kind === 'ed' ? generateKeyPairSync('ed25519') : generateKeyPairSync('rsa', { modulusLength: 2048 }); const j = publicKey.export({ format: 'jwk' }) as any; const id = Buffer.from('credential-' + kind + tag); let count = 0;
  const cose = kind === 'ec' ? new Map<number, any>([[1, 2], [3, -7], [-1, 1], [-2, u(j.x)], [-3, u(j.y)]]) : kind === 'ed' ? new Map<number, any>([[1, 1], [3, -8], [-1, 6], [-2, u(j.x)]]) : new Map<number, any>([[1, 3], [3, -257], [-1, u(j.n)], [-2, u(j.e)]]);
  const head = (flags: number, n: number) => { const c = Buffer.alloc(4); c.writeUInt32BE(n); return Buffer.concat([sha(rp), Buffer.from([flags]), c]); }; const client = (type: string, challenge: string, origin: string) => Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
  return {
    make(challenge: string, origin: string, flags = 0x45) { const len = Buffer.alloc(2); len.writeUInt16BE(id.length); const authData = Buffer.concat([head(flags, count), Buffer.alloc(16), len, id, enc(cose)]); return { clientDataJSON: client('webauthn.create', challenge, origin).toString('base64url'), attestationObject: enc(new Map<string, any>([['fmt', 'none'], ['attStmt', new Map()], ['authData', authData]])).toString('base64url') }; },
    use(challenge: string, origin: string, o: { flags?: number; type?: string; stay?: boolean } = {}) { if (!o.stay) count++; const d = head(o.flags ?? 0x05, count), cd = client(o.type ?? 'webauthn.get', challenge, origin); return { id: id.toString('base64url'), clientDataJSON: cd.toString('base64url'), authenticatorData: d.toString('base64url'), signature: sign(kind === 'ed' ? null : 'sha256', Buffer.concat([d, sha(cd)]), privateKey).toString('base64url') }; },
  };
}
