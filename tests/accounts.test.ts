// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** The small pieces under accounts: codes of an authenticator app, the QR code, passkeys, tokens of Google. Published test vectors where they exist; keys made up here. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, generateKeyPairSync, sign, verify, type KeyObject } from 'node:crypto';
import {
  base32,
  unbase32,
  hotp,
  totp,
  stepOf,
  stepAt,
  otpUri,
  newCodes,
  newSecret,
  tidyCode,
} from '../src/server/totp';
import { cbor, checkNew, checkUse, PasskeyError } from '../src/server/webauthn';
import { authUrl, challengeOf, checkClaims, readJwt, OidcError } from '../src/server/oidc';
import { qr, checkBytes } from '../src/client/qr';
import { device } from './fixtures/passkey';

test('base32 as in RFC 4648', () => {
  const v: [string, string][] = [
    ['', ''],
    ['f', 'MY'],
    ['fo', 'MZXQ'],
    ['foo', 'MZXW6'],
    ['foob', 'MZXW6YQ'],
    ['fooba', 'MZXW6YTB'],
    ['foobar', 'MZXW6YTBOI'],
  ];
  for (const [a, b] of v) {
    assert.equal(base32(Buffer.from(a)), b);
    assert.equal(unbase32(b).toString(), a);
  }
  assert.equal(unbase32('mzxw 6ytb-oi==').toString(), 'foobar');
  assert.throws(() => unbase32('MZ1'));
  const long = Buffer.from(Array.from({ length: 200 }, (_, i) => (i * 37) & 255));
  assert.deepEqual(unbase32(base32(long)), long);
});
test('one-time codes as in RFC 4226 and RFC 6238', () => {
  const key = Buffer.from('12345678901234567890');
  assert.deepEqual(
    Array.from({ length: 10 }, (_, i) => hotp(key, i)),
    ['755224', '287082', '359152', '969429', '338314', '254676', '287922', '162583', '399871', '520489'],
  );
  const at: [number, string][] = [
    [59, '94287082'],
    [1111111109, '07081804'],
    [1111111111, '14050471'],
    [1234567890, '89005924'],
    [2000000000, '69279037'],
    [20000000000, '65353130'],
  ];
  for (const [s, code] of at) assert.equal(totp(key, s * 1000, 8), code);
});
test('a code works in its half minute and the ones next to it, and never twice', () => {
  const s = newSecret();
  assert.match(s, /^[A-Z2-7]{32}$/);
  const now = 1_800_000_000_000,
    key = unbase32(s),
    step = stepAt(now);
  assert.equal(stepOf(s, totp(key, now), 0, now), step);
  assert.equal(stepOf(s, totp(key, now - 30e3), 0, now), step - 1);
  assert.equal(stepOf(s, totp(key, now + 30e3), 0, now), step + 1);
  assert.equal(stepOf(s, totp(key, now - 60e3), 0, now), null, 'a minute old');
  assert.equal(stepOf(s, totp(key, now + 60e3), 0, now), null);
  assert.equal(stepOf(s, totp(key, now), step, now), null, 'the same code again');
  assert.equal(stepOf(s, totp(key, now - 30e3), step, now), null, 'an older code after a newer one');
  assert.equal(stepOf(s, totp(key, now + 30e3), step, now), step + 1);
  for (const bad of ['', '12345', '1234567', 'abcdef', '12 34 5x']) assert.equal(stepOf(s, bad, 0, now), null);
  const c = totp(key, now);
  assert.equal(stepOf(s, ` ${c.slice(0, 3)} ${c.slice(3)} `, 0, now), step, 'spaces do not matter');
  assert.equal(
    otpUri('ABC', 'ola@example.com', 'Handy: Board'),
    'otpauth://totp/Handy%20%20Board:ola%40example.com?secret=ABC&issuer=Handy%20%20Board',
  );
  const l = newCodes();
  assert.equal(new Set(l).size, 10);
  for (const k of l) {
    assert.match(k, /^[a-z2-7]{5}-[a-z2-7]{5}$/);
    assert.equal(tidyCode(' ' + k.toUpperCase() + ' ').length, 10);
  }
});

// ---- QR: read the picture back the way a phone does, with code that shares nothing with the one that drew it
const EXP: number[] = [],
  LOG: number[] = [];
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = x;
  LOG[x] = i;
  x = (x << 1) ^ (x & 128 ? 0x11d : 0);
}
function readQr(m: boolean[][]) {
  const n = m.length,
    v = (n - 17) / 4;
  let f = 0;
  for (const [y, x] of [
    [8, 0],
    [8, 1],
    [8, 2],
    [8, 3],
    [8, 4],
    [8, 5],
    [8, 7],
    [8, 8],
    [7, 8],
    [5, 8],
    [4, 8],
    [3, 8],
    [2, 8],
    [1, 8],
    [0, 8],
  ])
    f = (f << 1) | (m[y][x] ? 1 : 0);
  f ^= 0x5412;
  let other = 0;
  for (let i = 0; i < 7; i++) other = (other << 1) | (m[n - 1 - i][8] ? 1 : 0);
  for (let i = 0; i < 8; i++) other = (other << 1) | (m[8][n - 8 + i] ? 1 : 0);
  assert.equal(other ^ 0x5412, f, 'both copies of the format say the same');
  let r = f;
  for (let i = 14; i >= 10; i--) if (r & (1 << i)) r ^= 0x537 << (i - 10);
  assert.equal(r, 0, 'format bits pass their check');
  assert.equal(f >> 13, 1, 'level L');
  const mask = (f >> 10) & 7;
  const al = v === 1 ? [] : [6, ...(v >= 7 ? [(n - 13) / 2 + 6] : []), n - 7];
  const fn = (y: number, x: number) =>
    (y < 9 && x < 9) ||
    (y < 9 && x >= n - 8) ||
    (y >= n - 8 && x < 9) ||
    y === 6 ||
    x === 6 ||
    (v >= 7 && ((y < 6 && x >= n - 11) || (x < 6 && y >= n - 11))) ||
    al.some((cy) =>
      al.some(
        (cx) =>
          !((cy === 6 && cx === 6) || (cy === 6 && cx === n - 7) || (cy === n - 7 && cx === 6)) &&
          Math.abs(y - cy) <= 2 &&
          Math.abs(x - cx) <= 2,
      ),
    );
  const M = [
    (y: number, x: number) => (y + x) % 2,
    (y: number) => y % 2,
    (_: number, x: number) => x % 3,
    (y: number, x: number) => (y + x) % 3,
    (y: number, x: number) => (Math.floor(y / 2) + Math.floor(x / 3)) % 2,
    (y: number, x: number) => ((y * x) % 2) + ((y * x) % 3),
    (y: number, x: number) => (((y * x) % 2) + ((y * x) % 3)) % 2,
    (y: number, x: number) => (((y + x) % 2) + ((y * x) % 3)) % 2,
  ][mask];
  const bits: number[] = [];
  let up = true;
  for (let x = n - 1; x > 0; x -= 2) {
    if (x === 6) x--;
    for (let i = 0; i < n; i++) {
      const y = up ? n - 1 - i : i;
      for (const xx of [x, x - 1]) if (!fn(y, xx)) bits.push((m[y][xx] ? 1 : 0) ^ (M(y, xx) === 0 ? 1 : 0));
    }
    up = !up;
  }
  const words: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) words.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
  const [total, ec, nb] = (
    [
      [26, 7, 1],
      [44, 10, 1],
      [70, 15, 1],
      [100, 20, 1],
      [134, 26, 1],
      [172, 18, 2],
      [196, 20, 2],
      [242, 24, 2],
      [292, 30, 2],
    ] as const
  )[v - 1];
  assert.equal(words.length, total);
  const per = (total - ec * nb) / nb;
  const data: number[] = [];
  for (let b = 0; b < nb; b++) {
    const block = [
      ...Array.from({ length: per }, (_, i) => words[i * nb + b]),
      ...Array.from({ length: ec }, (_, i) => words[per * nb + i * nb + b]),
    ];
    for (let s = 0; s < ec; s++) {
      let syn = 0;
      for (const w of block) syn = (syn ? EXP[(LOG[syn] + s) % 255] : 0) ^ w;
      assert.equal(syn, 0, `block ${b} passes check ${s}`);
    }
    data.push(...block.slice(0, per));
  }
  const d = data.flatMap((w) => Array.from({ length: 8 }, (_, i) => (w >> (7 - i)) & 1));
  const num = (at: number, len: number) => d.slice(at, at + len).reduce((a, b) => (a << 1) | b, 0);
  assert.equal(num(0, 4), 4, 'byte mode');
  const len = num(4, 8);
  return { v, mask, text: Buffer.from(Array.from({ length: len }, (_, i) => num(12 + i * 8, 8))).toString('utf8') };
}
test('a QR code reads back as the text it was made from, in every size and with every mask', () => {
  assert.deepEqual(
    checkBytes([32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17], 10),
    [196, 35, 39, 119, 235, 215, 231, 226, 93, 23],
    'the worked example of the standard: HELLO WORLD at 1-M',
  );
  const uri = otpUri(newSecret(), 'bardzo.dlugi.adres.osoby@przyklad.example.com', 'Handy Board');
  const sizes = new Set<number>();
  for (const t of [
    'a',
    'zażółć gęślą jaźń',
    'x'.repeat(17),
    'x'.repeat(18),
    uri,
    'y'.repeat(50),
    'y'.repeat(70),
    'y'.repeat(100),
    'y'.repeat(120),
    'y'.repeat(140),
    'y'.repeat(190),
    'y'.repeat(230),
  ]) {
    const m = qr(t)!;
    const r = readQr(m);
    assert.equal(r.text, t);
    sizes.add(r.v);
    assert.ok(m.every((row) => row.length === m.length));
  }
  assert.deepEqual(
    [...sizes].sort((a, b) => a - b),
    [1, 2, 3, 4, 5, 6, 7, 8, 9],
    'every size was tried',
  );
  for (let k = 0; k < 8; k++) {
    const r = readQr(qr(uri, k)!);
    assert.equal(r.mask, k);
    assert.equal(r.text, uri);
  }
  assert.equal(qr('z'.repeat(231)), null, 'too long');
  const m = qr('a')!;
  for (const [y, x] of [
    [0, 0],
    [0, 14],
    [14, 0],
  ])
    for (let i = 0; i < 7; i++)
      assert.ok(m[y][x + i] && m[y + 6][x + i] && m[y + i][x] && m[y + i][x + 6], 'corner squares');
});

// ---- passkeys: a pretend authenticator
const u = (s: string) => Buffer.from(s, 'base64url');
test('a passkey is accepted only for this address, this challenge and with the person checked', () => {
  const X = { challenge: 'wyzwanie-1', origin: 'https://board.example.com', rpId: 'board.example.com' };
  for (const kind of ['ec', 'ed', 'rsa'] as const) {
    const d = device(kind);
    const k = checkNew(d.make(X.challenge, X.origin), X);
    assert.equal(k.id, Buffer.from('credential-' + kind).toString('base64url'));
    const key = { jwk: k.jwk, counter: k.counter };
    assert.equal(checkUse(d.use(X.challenge, X.origin), key, X), 1);
    key.counter = 1;
    assert.equal(checkUse(d.use(X.challenge, X.origin), key, X), 2);
    key.counter = 2;
    const no = (f: () => unknown, why: string) =>
      assert.throws(f, (e: any) => e instanceof PasskeyError && e.message === why, `${kind}: ${why}`);
    no(() => checkUse(d.use(X.challenge, X.origin, { stay: true }), key, X), 'counter');
    no(() => checkUse(d.use('inne', X.origin), key, X), 'challenge');
    no(() => checkUse(d.use(X.challenge, 'https://evil.example'), key, X), 'origin');
    no(() => checkUse(d.use(X.challenge, 'https://board.example.com.evil.example'), key, X), 'origin');
    no(() => checkUse(d.use(X.challenge, X.origin), key, { ...X, rpId: 'other.example.com' }), 'rp');
    no(() => checkUse(d.use(X.challenge, X.origin, { flags: 0x01 }), key, X), 'verification');
    no(() => checkUse(d.use(X.challenge, X.origin, { flags: 0x04 }), key, X), 'presence');
    no(() => checkUse(d.use(X.challenge, X.origin, { type: 'webauthn.create' }), key, X), 'type');
    const t = d.use(X.challenge, X.origin);
    const cd = JSON.parse(u(t.clientDataJSON).toString());
    no(
      () =>
        checkUse(
          { ...t, clientDataJSON: Buffer.from(JSON.stringify({ ...cd, extra: 1 })).toString('base64url') },
          key,
          X,
        ),
      'signature',
    );
    const s = u(t.signature);
    s[s.length - 3] ^= 1;
    no(() => checkUse({ ...t, signature: s.toString('base64url') }, key, X), 'signature');
    no(() => checkUse(device(kind).use(X.challenge, X.origin), { jwk: k.jwk, counter: 0 }, X), 'signature');
    no(() => checkNew(d.make(X.challenge, X.origin, 0x41), X), 'verification');
    no(() => checkNew(d.make(X.challenge, X.origin, 0x05), X), 'data');
    no(() => checkNew(d.make('inne', X.origin), X), 'challenge');
    no(() => checkNew(d.make(X.challenge, 'http://board.example.com'), X), 'origin');
    no(
      () =>
        checkNew({ ...d.make(X.challenge, X.origin), clientDataJSON: d.use(X.challenge, X.origin).clientDataJSON }, X),
      'type',
    );
  }
  assert.deepEqual(
    cbor(Buffer.from('a26161016162820203', 'hex'))[0],
    new Map<string, any>([
      ['a', 1],
      ['b', [2, 3]],
    ]),
    'an example from RFC 8949',
  );
  assert.equal(cbor(Buffer.from('3903e7', 'hex'))[0], -1000);
  assert.throws(() => cbor(Buffer.from('fb3ff199999999999a', 'hex')));
  assert.throws(() => cbor(Buffer.from('9f01ff', 'hex')), 'no lists without an end');
});

// ---- tokens of Google
const b64 = (x: string | Buffer) => Buffer.from(x).toString('base64url');
const jwt = (head: object, body: object, key: KeyObject | null, how?: (d: Buffer) => Buffer) => {
  const d = `${b64(JSON.stringify(head))}.${b64(JSON.stringify(body))}`;
  return `${d}.${how ? b64(how(Buffer.from(d))) : key ? b64(sign('sha256', Buffer.from(d), key)) : ''}`;
};
test('an ID token is read only with the right signature, of the kind the key is for', () => {
  const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 }),
    ec = generateKeyPairSync('ec', { namedCurve: 'P-256' }),
    other = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const keys = [
    { ...(rsa.publicKey.export({ format: 'jwk' }) as any), kid: 'r1', alg: 'RS256', use: 'sig' },
    { ...(ec.publicKey.export({ format: 'jwk' }) as any), kid: 'e1' },
  ];
  const body = { sub: '123', iss: 'x' };
  assert.deepEqual(readJwt(jwt({ alg: 'RS256', kid: 'r1' }, body, rsa.privateKey), keys), body);
  assert.deepEqual(
    readJwt(
      jwt({ alg: 'ES256', kid: 'e1' }, body, null, (d) =>
        sign('sha256', d, { key: ec.privateKey, dsaEncoding: 'ieee-p1363' }),
      ),
      keys,
    ),
    body,
  );
  const no = (t: string, why: string) =>
    assert.throws(
      () => readJwt(t, keys),
      (e: any) => e instanceof OidcError && e.message === why,
      why,
    );
  no(jwt({ alg: 'none' }, body, null), 'alg');
  no(jwt({ alg: 'none', kid: 'r1' }, body, null), 'alg');
  no(jwt({ alg: 'RS256', kid: 'r1' }, body, other.privateKey), 'signature');
  no(jwt({ alg: 'RS256', kid: 'zly' }, body, rsa.privateKey), 'key');
  no(jwt({ alg: 'RS256', kid: 'e1' }, body, rsa.privateKey), 'key');
  no(jwt({ alg: 'ES256', kid: 'r1' }, body, rsa.privateKey), 'key');
  // the old trick: the public key used as a shared secret
  no(
    jwt({ alg: 'HS256', kid: 'r1' }, body, null, (d) =>
      createHmac('sha256', rsa.publicKey.export({ type: 'spki', format: 'pem' }))
        .update(d)
        .digest(),
    ),
    'alg',
  );
  const good = jwt({ alg: 'RS256', kid: 'r1' }, body, rsa.privateKey).split('.');
  no(`${good[0]}.${b64(JSON.stringify({ ...body, sub: '999' }))}.${good[2]}`, 'signature');
  no(good.slice(0, 2).join('.'), 'token');
  no(`${good[0]}.${good[1]}.`, 'signature');
  no('a.b.c', 'token');
});
test('what an ID token says is believed only when every part fits', () => {
  const now = 1_800_000_000_000,
    s = now / 1000,
    X = { issuers: ['https://accounts.google.com', 'accounts.google.com'], clientId: 'my-client', nonce: 'n-1' };
  const ok = {
    iss: 'https://accounts.google.com',
    aud: 'my-client',
    exp: s + 600,
    iat: s - 5,
    nonce: 'n-1',
    sub: '110',
    email: 'Ola@Example.com',
    email_verified: true,
    name: 'Ola',
  };
  assert.deepEqual(checkClaims(ok, X, now), { sub: '110', email: 'ola@example.com', name: 'Ola', authTime: undefined });
  assert.equal(
    checkClaims(
      { ...ok, iss: 'accounts.google.com', aud: ['my-client'], azp: 'my-client', email_verified: 'true' },
      X,
      now,
    ).email,
    'ola@example.com',
  );
  assert.equal(
    checkClaims({ ...ok, email_verified: false }, X, now).email,
    undefined,
    'an address that is not verified is no address',
  );
  assert.equal(checkClaims({ ...ok, email_verified: undefined }, X, now).email, undefined);
  const no = (c: object, why: string) =>
    assert.throws(
      () => checkClaims({ ...ok, ...c }, X, now),
      (e: any) => e instanceof OidcError && e.message === why,
      why,
    );
  no({ iss: 'https://accounts.google.com.evil.example' }, 'issuer');
  no({ iss: undefined }, 'issuer');
  no({ aud: 'other-client' }, 'audience');
  no({ aud: ['my-client', 'other'] }, 'audience');
  no({ aud: ['my-client', 'other'], azp: 'other' }, 'audience');
  no({ azp: 'other' }, 'audience');
  no({ aud: undefined }, 'audience');
  no({ exp: s - 120 }, 'expired');
  no({ exp: undefined }, 'expired');
  no({ iat: s + 900 }, 'time');
  no({ iat: s - 7200 }, 'time');
  no({ nonce: 'n-2' }, 'nonce');
  no({ nonce: undefined }, 'nonce');
  no({ sub: '' }, 'subject');
  no({ sub: 5 }, 'subject');
});
test('the address to Google carries state, nonce and the PKCE challenge', () => {
  const g = {
    id: 'google' as const,
    name: 'Google',
    clientId: 'cid',
    issuers: [],
    auth: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: '',
    keys: '',
    scope: 'openid email profile',
    secret: '',
  };
  const q = new URL(
    authUrl(g, {
      redirect: 'https://b.example.com/api/oidc/google/callback',
      state: 'st',
      nonce: 'no',
      verifier: 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk',
    }),
  ).searchParams;
  assert.equal(q.get('code_challenge'), 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM', 'the example of RFC 7636');
  assert.equal(q.get('code_challenge_method'), 'S256');
  assert.deepEqual(
    [q.get('state'), q.get('nonce'), q.get('response_type'), q.get('client_id'), q.get('response_mode')],
    ['st', 'no', 'code', 'cid', null],
  );
  assert.equal(
    challengeOf('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'),
    'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
  );
});
