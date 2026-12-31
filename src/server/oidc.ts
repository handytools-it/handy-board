// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Sign-in with Google (OpenID Connect, the code flow). Only what is needed: the address to send a person to, the exchange of the code, and a strict check of the ID token. Written from OpenID Connect Core 1.0, RFC 7515/7517/7519 (JWT) and RFC 7636 (PKCE). */
import { createHash, createPublicKey, verify } from 'node:crypto';

const e = process.env;
export class OidcError extends Error {}
const no = (why: string): never => {
  throw new OidcError(why);
};
const json = (s: string) => {
  try {
    return JSON.parse(Buffer.from(s, 'base64url').toString('utf8'));
  } catch {
    return no('token');
  }
};

export interface Provider {
  id: 'google';
  name: string;
  clientId: string;
  issuers: string[];
  auth: string;
  token: string;
  keys: string;
  scope: string;
  secret: string;
}
/** Only for the tests: a pretend Google on this very computer. Any other address is ignored. */
const fake = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(e.OIDC_TEST_ISSUER ?? '') ? e.OIDC_TEST_ISSUER! : '';
const google: Provider | null =
  e.GOOGLE_CLIENT_ID && e.GOOGLE_CLIENT_SECRET
    ? {
        id: 'google',
        name: 'Google',
        clientId: e.GOOGLE_CLIENT_ID,
        issuers: fake ? [fake + '/google'] : ['https://accounts.google.com', 'accounts.google.com'],
        auth: fake ? fake + '/google/auth' : 'https://accounts.google.com/o/oauth2/v2/auth',
        token: fake ? fake + '/google/token' : 'https://oauth2.googleapis.com/token',
        keys: fake ? fake + '/google/keys' : 'https://www.googleapis.com/oauth2/v3/certs',
        scope: 'openid email profile',
        secret: e.GOOGLE_CLIENT_SECRET,
      }
    : null;
export const PROVIDERS = { google };
export const challengeOf = (verifier: string) => createHash('sha256').update(verifier).digest('base64url');
/** Where the browser goes to sign in. */
export function authUrl(
  p: Provider,
  o: { redirect: string; state: string; nonce: string; verifier: string; again?: boolean },
) {
  const q = new URLSearchParams({
    response_type: 'code',
    client_id: p.clientId,
    redirect_uri: o.redirect,
    scope: p.scope,
    state: o.state,
    nonce: o.nonce,
    code_challenge: challengeOf(o.verifier),
    code_challenge_method: 'S256',
  });
  if (o.again) {
    q.set('prompt', 'login');
    q.set('max_age', '0');
  }
  return `${p.auth}?${q}`;
}
interface Key {
  kid?: string;
  kty: string;
  alg?: string;
  use?: string;
}
const sets = new Map<string, { keys: Key[]; at: number }>();
async function keysOf(p: Provider, kid: string | undefined): Promise<Key[]> {
  const had = sets.get(p.keys),
    now = Date.now();
  if (had && now - had.at < 3600e3 && (had.keys.some((k) => k.kid === kid) || now - had.at < 60e3)) return had.keys;
  const r = await fetch(p.keys, { redirect: 'error', signal: AbortSignal.timeout(8000) });
  const t = await r.text();
  if (!r.ok || t.length > 200e3) no('keys');
  let l: any;
  try {
    l = JSON.parse(t).keys;
  } catch {
    no('keys');
  }
  if (!Array.isArray(l)) no('keys');
  sets.set(p.keys, { keys: l, at: now });
  return l;
}
/** Checks a signed token against the given keys and gives back what it says. Only RS256 and ES256, and the key has to be of the kind the token names. */
export function readJwt(token: string, keys: Key[]): Record<string, any> {
  const part = String(token).split('.');
  if (part.length !== 3) no('token');
  const head = json(part[0]);
  const kind = head.alg === 'RS256' ? 'RSA' : head.alg === 'ES256' ? 'EC' : no('alg');
  const fits = keys.filter(
    (k) =>
      k.kty === kind &&
      (!head.kid || k.kid === head.kid) &&
      (!k.alg || k.alg === head.alg) &&
      (!k.use || k.use === 'sig'),
  );
  if (fits.length !== 1) no('key');
  let ok = false;
  try {
    ok = verify(
      'sha256',
      Buffer.from(`${part[0]}.${part[1]}`),
      kind === 'EC'
        ? { key: createPublicKey({ key: fits[0] as any, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }
        : createPublicKey({ key: fits[0] as any, format: 'jwk' }),
      Buffer.from(part[2], 'base64url'),
    );
  } catch {
    ok = false;
  }
  if (!ok) no('signature');
  const c = json(part[1]);
  return c && typeof c === 'object' && !Array.isArray(c) ? c : no('token');
}
/** The rules an ID token has to meet before anybody is let in on its word. */
export function checkClaims(
  c: Record<string, any>,
  x: { issuers: string[]; clientId: string; nonce: string },
  now = Date.now(),
) {
  const s = now / 1000;
  if (typeof c.iss !== 'string' || !x.issuers.includes(c.iss)) no('issuer');
  const aud = Array.isArray(c.aud) ? c.aud : [c.aud];
  if (
    !aud.includes(x.clientId) ||
    (aud.length > 1 && c.azp !== x.clientId) ||
    (c.azp !== undefined && c.azp !== x.clientId)
  )
    no('audience');
  if (typeof c.exp !== 'number' || c.exp < s - 60) no('expired');
  if (typeof c.iat !== 'number' || c.iat > s + 300 || c.iat < s - 3600) no('time');
  if (typeof c.nonce !== 'string' || !c.nonce || c.nonce !== x.nonce) no('nonce');
  if (typeof c.sub !== 'string' || !c.sub || c.sub.length > 255) no('subject');
  const email =
    typeof c.email === 'string' && (c.email_verified === true || c.email_verified === 'true')
      ? c.email.trim().toLowerCase()
      : undefined;
  return {
    sub: c.sub as string,
    email,
    name: typeof c.name === 'string' ? c.name : undefined,
    authTime: typeof c.auth_time === 'number' ? c.auth_time : undefined,
  };
}
/** Trades the code for an ID token, straight between the two servers, and checks it. */
export async function redeem(p: Provider, o: { code: string; redirect: string; verifier: string; nonce: string }) {
  const form = new URLSearchParams({
    grant_type: 'authorization_code',
    code: o.code,
    redirect_uri: o.redirect,
    client_id: p.clientId,
    client_secret: p.secret,
    code_verifier: o.verifier,
  });
  const r = await fetch(p.token, {
    method: 'POST',
    redirect: 'error',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: form,
    signal: AbortSignal.timeout(10000),
  });
  const t = await r.text();
  if (!r.ok || t.length > 100e3) no('exchange');
  let id: unknown;
  try {
    id = JSON.parse(t).id_token;
  } catch {
    no('exchange');
  }
  if (typeof id !== 'string') no('exchange');
  const kid = json((id as string).split('.')[0])?.kid;
  return checkClaims(readJwt(id as string, await keysOf(p, kid)), {
    issuers: p.issuers,
    clientId: p.clientId,
    nonce: o.nonce,
  });
}
