// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** A pretend Google on this computer, for the tests. It follows the code flow of OpenID Connect, checks what the server sends, and can be told to misbehave. No real account or key is involved. */
import { createServer } from 'node:http';
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';

const b64 = (x: string | Buffer) => Buffer.from(x).toString('base64url');
export type Twist = '' | 'nonce' | 'aud' | 'iss' | 'exp' | 'none' | 'key' | 'azp' | 'old';
export function fakeProvider(port: number, o: { google: { id: string; secret: string } }) {
  const iss = `http://127.0.0.1:${port}`, rsa = generateKeyPairSync('rsa', { modulusLength: 2048 }), rogue = generateKeyPairSync('rsa', { modulusLength: 2048 }); const codes = new Map<string, any>();
  const S = { who: { sub: 'g-1', email: 'nowa@example.com', email_verified: true as boolean, name: 'Nowa Osoba' as string | undefined }, twist: '' as Twist, problems: [] as string[], tokens: 0, lastAuth: null as URLSearchParams | null, iss, stop: () => srv.close() };
  const srv = createServer(async (req, res) => {
    const u = new URL(req.url!, iss), [, p, what] = u.pathname.split('/'); const client = o.google.id; const say = (code: number, body: string, head: Record<string, string> = {}) => { res.writeHead(code, { 'content-type': 'application/json', ...head }); res.end(body); };
    if (what === 'keys') return say(200, JSON.stringify({ keys: [{ ...rsa.publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' }] }));
    if (what === 'auth') {
      const q = u.searchParams; S.lastAuth = q; if (q.get('client_id') !== client || q.get('response_type') !== 'code') return say(400, '{}'); const code = b64(randomBytes(12)); codes.set(code, { p, nonce: q.get('nonce'), challenge: q.get('code_challenge'), redirect: q.get('redirect_uri'), who: { ...S.who }, twist: S.twist });
      return say(302, '', { location: `${q.get('redirect_uri')}?code=${code}&state=${encodeURIComponent(q.get('state')!)}` });
    }
    if (what === 'token' && req.method === 'POST') {
      let raw = ''; for await (const c of req) raw += c; const f = new URLSearchParams(raw); const k = codes.get(f.get('code') ?? ''); codes.delete(f.get('code') ?? ''); S.tokens++; const bad = (why: string) => { S.problems.push(why); say(400, JSON.stringify({ error: why })); };
      if (!k || k.p !== p) return bad('code'); if (f.get('redirect_uri') !== k.redirect) return bad('redirect'); if (f.get('client_id') !== client || f.get('grant_type') !== 'authorization_code') return bad('client');
      { if (f.get('client_secret') !== o.google.secret) return bad('secret'); if (!k.challenge || createHash('sha256').update(f.get('code_verifier') ?? '').digest('base64url') !== k.challenge) return bad('pkce'); }
      const now = Math.floor(Date.now() / 1000), w = k.who, tw: Twist = k.twist; const claims: any = { iss: tw === 'iss' ? 'http://evil.example' : `${iss}/${p}`, aud: tw === 'aud' ? 'somebody-else' : client, sub: w.sub, email: w.email, email_verified: w.email_verified, nonce: tw === 'nonce' ? 'other' : k.nonce, iat: tw === 'old' ? now - 7200 : now, exp: tw === 'exp' ? now - 600 : tw === 'old' ? now + 600 : now + 600, auth_time: now };
      if (w.name) claims.name = w.name; if (tw === 'azp') claims.azp = 'somebody-else'; const d = `${b64(JSON.stringify({ alg: tw === 'none' ? 'none' : 'RS256', kid: 'k1' }))}.${b64(JSON.stringify(claims))}`;
      return say(200, JSON.stringify({ access_token: 'x', id_token: `${d}.${tw === 'none' ? '' : b64(sign('sha256', Buffer.from(d), tw === 'key' ? rogue.privateKey : rsa.privateKey))}` }));
    }
    say(404, '{}');
  }).listen(port, '127.0.0.1');
  return S;
}
