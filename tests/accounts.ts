// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Accounts: levels, invitations, the registration switch, the second step, passkeys, Google. Each check is something an attacker would try, or something a person must still be able to do. Google is a pretend one on this computer (tests/fixtures/oidc.ts). */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { generateKeyPairSync } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { totp, unbase32 } from '../src/server/totp';
import { device } from './fixtures/passkey';
import { fakeProvider } from './fixtures/oidc';
import { portOf } from './ports';

const PORT = portOf(import.meta.url),
  FAKE = portOf(import.meta.url, 1),
  B = `http://localhost:${PORT}`,
  data = mkdtempSync(path.join(tmpdir(), 'kba-'));
let log = '';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const fake = fakeProvider(FAKE, { google: { id: 'g-client', secret: 'g-secret-not-real' } });
const OUT = { GOOGLE_CLIENT_ID: 'g-client', GOOGLE_CLIENT_SECRET: 'g-secret-not-real', OIDC_TEST_ISSUER: fake.iss };
const ENV = (extra: Record<string, string>) => ({
  ...process.env,
  DATA_DIR: data,
  PORT: String(PORT),
  SETUP_TOKEN: 't',
  BASE_URL: '',
  DEMO: 'on',
  LINK_PREVIEWS: 'off',
  TRUST_PROXY: 'true',
  ALLOW_SIGNUP: '',
  GOOGLE_CLIENT_ID: '',
  GOOGLE_CLIENT_SECRET: '',
  OIDC_TEST_ISSUER: '',
  ...extra,
});
const start = async (extra: Record<string, string> = OUT): Promise<ChildProcess> => {
  const p = spawn(process.execPath, ['--no-warnings', 'dist/server.mjs'], { env: ENV(extra) });
  p.stderr!.on('data', (d) => (log += d));
  p.stdout!.on('data', (d) => (log += d));
  for (let i = 0; i < 80; i++) {
    try {
      if ((await fetch(B + '/api/health')).ok) break;
    } catch {
      await sleep(100);
    }
  }
  return p;
};
const stop = async (p: ChildProcess) => {
  p.kill();
  for (let i = 0; i < 50 && p.exitCode === null; i++) await sleep(100);
};
let srv = await start();
const bad: string[] = [];
const ok = (s: string) => console.log('  ok  ' + s);
const check = async (name: string, f: () => Promise<void> | void) => {
  try {
    await f();
    ok(name);
  } catch (e) {
    bad.push(name);
    console.log(`  BAD ${name}\n      ${(e as Error).message.split('\n').slice(0, 8).join('\n      ')}`);
  }
};
/** The cookies of one browser. */
class Jar {
  m = new Map<string, string>();
  get ck() {
    return [...this.m].map(([k, v]) => `${k}=${v}`).join('; ');
  }
  has(n: string) {
    return this.m.has(n);
  }
  take(l: string[]) {
    for (const c of l) {
      const kv = c.split(';')[0],
        i = kv.indexOf('='),
        k = kv.slice(0, i),
        v = kv.slice(i + 1);
      if (!v || /max-age=0/i.test(c)) this.m.delete(k);
      else this.m.set(k, v);
    }
    return this;
  }
}
/** Every request comes from its own address (the server is told to trust the proxy header here), so the limits per address do not get in the way of the checks. Limits per account still apply. */
let calls = 0;
const call = async (m: string, p: string, b?: any, jar?: Jar, h: Record<string, string> = {}) => {
  const form = b instanceof URLSearchParams;
  const r = await fetch(p.startsWith('http') ? p : B + p, {
    method: m,
    redirect: 'manual',
    headers: {
      ...(b !== undefined ? { 'content-type': form ? 'application/x-www-form-urlencoded' : 'application/json' } : {}),
      cookie: jar?.ck ?? '',
      'x-forwarded-for': `10.1.${(calls >> 8) & 255}.${calls++ & 255}`,
      ...h,
    },
    body: b === undefined ? undefined : form ? b : JSON.stringify(b),
  });
  const t = await r.text();
  let j: any = null;
  try {
    j = JSON.parse(t);
  } catch {
    /* text */
  }
  const set = r.headers.getSetCookie();
  jar?.take(set);
  return { s: r.status, j, t, h: r.headers, set, to: r.headers.get('location') ?? '' };
};
const sql = <T = any>(q: string, ...a: any[]): T[] => {
  const db = new DatabaseSync(path.join(data, 'board.db'));
  db.exec('PRAGMA busy_timeout=4000');
  try {
    const s = db.prepare(q);
    return /^\s*select/i.test(q) ? (s.all(...a) as T[]) : (s.run(...a), []);
  } finally {
    db.close();
  }
};
const PW = 'dlugie-haslo-1';
const me = async (j: Jar) => (await call('GET', '/api/me', undefined, j)).j.user;
const stale = (j: Jar) =>
  sql('UPDATE sessions SET fresh=? WHERE user_id=(SELECT id FROM users WHERE email=?)', Date.now() - 3600e3, j.email);
interface Jar {
  email: string;
}
const invite = async () => (await call('POST', '/api/invites', {}, boss)).j.path.split('#')[1] as string;
const join = async (name: string, email: string, token?: string) => {
  const j = new Jar();
  j.email = email;
  const r = await call('POST', '/api/register', { token: token ?? (await invite()), name, email, password: PW }, j);
  assert.equal(r.s, 200, `register ${email}: ${r.t}`);
  return j;
};
const login = async (email: string, password = PW, j = new Jar()) => {
  j.email = email;
  const r = await call('POST', '/api/login', { email, password }, j);
  return { j, r };
};
const idOf = (email: string) => sql('SELECT id FROM users WHERE email=?', email)[0]?.id as string;

// ---- installing: the first administrator
const boss = new Jar();
boss.email = 'a@example.com';
await check('two people racing for the setup link: one becomes the administrator, the other gets nothing', async () => {
  assert.equal(
    (await call('POST', '/api/setup', { token: 'zly', name: 'X', email: 'x@example.com', password: PW })).s,
    403,
  );
  const a = new Jar(),
    b = new Jar();
  const [r1, r2] = await Promise.all([
    call('POST', '/api/setup', { token: 't', name: 'Szef', email: 'a@example.com', password: PW }, a),
    call('POST', '/api/setup', { token: 't', name: 'Drugi', email: 'z@example.com', password: PW }, b),
  ]);
  assert.deepEqual([r1.s, r2.s].sort(), [200, 400]);
  assert.equal(sql('SELECT count(*) n FROM users')[0].n, 1);
  const won = r1.s === 200 ? a : b;
  if (won === b) sql("UPDATE users SET email='a@example.com', name='Szef'");
  boss.m = won.m;
  assert.equal((await me(boss)).owner, true);
  assert.equal(
    (await call('POST', '/api/setup', { token: 't', name: 'Trzeci', email: 'c@example.com', password: PW })).s,
    400,
  );
});

// ---- levels and invitations
let ola: Jar, jan: Jar;
await check('accounts come by invitation only, and an invited person is a user, whatever they send', async () => {
  const m = (await call('GET', '/api/me')).j;
  assert.equal(m.signup, false);
  assert.equal((await call('POST', '/api/register', { name: 'Obcy', email: 'obcy@example.com', password: PW })).s, 403);
  assert.equal(
    (await call('POST', '/api/register', { token: 'zgadywany', name: 'Obcy', email: 'obcy@example.com', password: PW }))
      .s,
    403,
  );
  const t = await invite();
  const j = new Jar();
  j.email = 'ola@example.com';
  assert.equal(
    (
      await call(
        'POST',
        '/api/register',
        { token: t, name: 'Ola', email: 'ola@example.com', password: PW, admin: true, level: 'admin', role: 'admin' },
        j,
      )
    ).s,
    200,
  );
  ola = j;
  assert.equal((await me(ola)).owner, false);
  assert.equal(sql('SELECT admin FROM users WHERE email=?', 'ola@example.com')[0].admin, 0);
  assert.equal(
    (await call('POST', '/api/register', { token: t, name: 'Druga', email: 'druga@example.com', password: PW })).s,
    403,
    'an invitation works once',
  );
  jan = await join('Jan', 'jan@example.com');
});
await check('a user reaches nothing that is for administrators', async () => {
  const id = idOf('jan@example.com');
  for (const [m, p, b] of [
    ['GET', '/api/users'],
    ['GET', '/api/invites'],
    ['POST', '/api/invites', {}],
    ['DELETE', '/api/invites/1'],
    ['GET', '/api/signin'],
    ['POST', '/api/signin', { signup: true }],
    ['POST', `/api/users/${id}/reset`],
    ['POST', `/api/users/${id}/second-off`],
    ['POST', `/api/users/${id}/signout`],
    ['DELETE', `/api/users/${id}`],
  ] as const) {
    const r = await call(m, p, b, ola);
    assert.equal(r.s, 403, `${m} ${p}`);
    assert.equal(r.j.error, 'admin');
    assert.equal((await call(m, p, b)).s, 401, `${m} ${p} without an account`);
  }
  assert.equal((await call('GET', '/api/me')).j.signup, false);
});
await check('pending invitations are listed and can be taken back; an old one is dead', async () => {
  const t1 = await invite(),
    t2 = await invite();
  let l = (await call('GET', '/api/invites', undefined, boss)).j;
  assert.equal(l.length, 2);
  assert.equal(l[0].by, 'Szef');
  assert.ok(l[0].expires > Date.now() + 6 * 864e5 && l[0].expires < Date.now() + 8 * 864e5);
  assert.ok(!JSON.stringify(l).includes(t1), 'the list does not hold the links');
  assert.equal((await call('DELETE', '/api/invites/' + l[0].id, undefined, boss)).s, 200);
  l = (await call('GET', '/api/invites', undefined, boss)).j;
  assert.equal(l.length, 1);
  assert.equal(
    (await call('POST', '/api/register', { token: t1, name: 'X', email: 'x1@example.com', password: PW })).s,
    403,
    'the one taken back is dead',
  );
  assert.equal(
    (await call('POST', '/api/register', { token: t2, name: 'X', email: 'x2@example.com', password: PW })).s,
    200,
    'the other still works',
  );
  const nm = (await call('POST', '/api/invites', { names: ['Ola', ' Janek '] }, boss)).j.paths;
  assert.equal(nm.length, 2);
  const named = async () => (await call('GET', '/api/invites', undefined, boss)).j.filter((i: any) => i.label);
  l = await named();
  assert.deepEqual(l.map((i: any) => i.label).sort(), ['Janek', 'Ola']);
  assert.ok(nm[0].endsWith(l.find((i: any) => i.label === 'Ola').tail), 'the name is on the right link');
  assert.equal((await call('PATCH', '/api/invites/' + l[0].id, { name: '' }, boss)).s, 400);
  assert.equal((await call('PATCH', '/api/invites/' + l[0].id, { name: 'Zosia' }, boss)).s, 200);
  assert.ok((await named()).some((i: any) => i.label === 'Zosia'));
  for (const i of await named()) await call('DELETE', '/api/invites/' + i.id, undefined, boss);
  assert.equal(
    (
      await call('POST', '/api/register', {
        token: nm[0].split('#')[1],
        name: 'X',
        email: 'x2@example.com',
        password: PW,
      })
    ).s,
    403,
    'taken back by its name',
  );
  const t3 = await invite();
  sql('UPDATE invites SET expires=?', Date.now() - 1000);
  assert.equal(
    (await call('POST', '/api/register', { token: t3, name: 'X', email: 'x3@example.com', password: PW })).s,
    403,
    'expired',
  );
  assert.equal((await call('GET', '/api/invites', undefined, boss)).j.length, 0);
});
await check('two people racing with one invitation: one account', async () => {
  for (let round = 0; round < 3; round++) {
    const t = await invite();
    const l = await Promise.all(
      [0, 1, 2, 3].map((i) =>
        call('POST', '/api/register', {
          token: t,
          name: 'Wyścig',
          email: `race${round}-${i}@example.com`,
          password: PW,
        }),
      ),
    );
    assert.deepEqual(l.map((r) => r.s).sort(), [200, 403, 403, 403]);
    assert.equal(sql('SELECT count(*) n FROM users WHERE email LIKE ?', `race${round}-%`)[0].n, 1);
  }
});
await check('the registration switch works at once, without a restart', async () => {
  const s = (await call('GET', '/api/signin', undefined, boss)).j;
  assert.equal(s.signup, false);
  assert.equal((await call('POST', '/api/signin', { signup: true }, boss)).j.signup, true);
  assert.equal((await call('GET', '/api/me')).j.signup, true);
  const j = new Jar();
  assert.equal(
    (await call('POST', '/api/register', { name: 'Wolny', email: 'wolny@example.com', password: PW }, j)).s,
    200,
  );
  assert.equal((await me(j)).owner, false);
  assert.equal((await call('POST', '/api/signin', { signup: false }, boss)).j.signup, false);
  assert.equal(
    (await call('POST', '/api/register', { name: 'Wolny2', email: 'wolny2@example.com', password: PW })).s,
    403,
  );
});
await check("an administrator does not get into other people's boards", async () => {
  const id = (await call('POST', '/api/boards', { title: 'Prywatna Oli' }, ola)).j.id;
  for (const p of [`/api/boards/${id}`, `/api/boards/${id}/export/json`, `/api/boards/${id}/share`])
    assert.equal((await call('GET', p, undefined, boss)).s, 403, p);
  assert.ok(!(await call('GET', '/api/boards', undefined, boss)).j.some((b: any) => b.id === id));
  assert.ok(!JSON.stringify((await call('GET', '/api/users', undefined, boss)).j).includes('Prywatna Oli'));
});
await check('the owner stays; a role is given and taken at once; a demo account gets none', async () => {
  const a = idOf('a@example.com'),
    o = idOf('ola@example.com');
  assert.equal((await call('DELETE', `/api/users/${a}`, undefined, boss)).j.error, 'self');
  assert.equal((await call('POST', `/api/users/${o}/role`, { role: 'admin' }, boss)).s, 200);
  assert.equal((await call('GET', '/api/users', undefined, ola)).s, 200);
  assert.equal((await call('POST', `/api/users/${o}/role`, { role: null }, boss)).s, 200);
  assert.equal((await call('GET', '/api/users', undefined, ola)).s, 403, 'the level is gone at once');
  const d = new Jar();
  await call('POST', '/api/demo', {}, d);
  const demo = await me(d);
  for (const [p, b] of [
    ['role', { role: 'admin' }],
    ['owner', { email: 'x@example.com', stay: true }],
  ] as const)
    assert.equal(
      (await call('POST', `/api/users/${demo.id}/${p}`, b, boss)).s,
      403,
      'a demo account cannot hold a role',
    );
  for (const p of ['/api/totp/start', '/api/passkeys/options'])
    assert.equal((await call('POST', p, {}, d)).j.error, 'demo', p);
});
await check('changing the locks needs a fresh proof of identity', async () => {
  const id = idOf('jan@example.com');
  stale(boss);
  for (const [m, p, b] of [
    ['POST', `/api/users/${id}/reset`],
    ['POST', `/api/users/${id}/role`, { role: 'admin' }],
    ['POST', `/api/users/${id}/second-off`],
    ['POST', `/api/users/${id}/signout`],
    ['DELETE', `/api/users/${id}`],
    ['POST', '/api/signin', { signup: true }],
    ['POST', '/api/totp/start'],
    ['POST', '/api/passkeys/options'],
    ['POST', '/api/totp/off'],
    ['POST', '/api/totp/codes'],
  ] as const) {
    const r = await call(m, p, b, boss);
    assert.equal(r.s, 403, `${m} ${p}`);
    assert.equal(r.j.error, 'fresh', `${m} ${p}`);
  }
  assert.equal((await call('GET', '/api/security', undefined, boss)).j.fresh, false);
  assert.equal((await call('POST', '/api/confirm', { password: 'zle-haslo-zle' }, boss)).s, 403);
  assert.equal((await call('POST', '/api/confirm', {}, boss)).s, 403);
  assert.equal((await call('POST', `/api/users/${id}/reset`, undefined, boss)).s, 403);
  assert.equal((await call('POST', '/api/confirm', { password: PW }, boss)).s, 200);
  assert.equal((await call('GET', '/api/security', undefined, boss)).j.fresh, true);
  assert.equal((await call('POST', `/api/users/${id}/reset`, undefined, boss)).s, 200);
  assert.equal(sql('SELECT admin FROM users WHERE id=?', id)[0].admin, 0);
  const w = (await login('wolny@example.com')).j;
  let last = 0;
  for (let i = 0; i < 12; i++) last = (await call('POST', '/api/confirm', { password: 'zgaduje-haslo-' + i }, w)).s;
  assert.equal(last, 429, 'guessing the password of a stolen session is limited');
});

// ---- second step
let secret = '',
  codes: string[] = [];
const code = (s: string, shift = 0) => totp(unbase32(s), Date.now() + shift * 30e3);
await check('the second step is switched on only with a right code, and the key is stored encrypted', async () => {
  const st = (await call('POST', '/api/totp/start', {}, jan)).j;
  secret = st.secret;
  assert.match(secret, /^[A-Z2-7]{32}$/);
  assert.ok(st.uri.startsWith('otpauth://totp/') && st.uri.includes(secret));
  const wrong = code(secret) === '000000' ? '111111' : '000000';
  assert.equal((await call('POST', '/api/totp/on', { t: st.t, code: wrong }, jan)).j.error, 'bad_code');
  assert.equal(
    (await call('POST', '/api/totp/on', { t: st.t, code: code(secret) }, ola)).s,
    400,
    'somebody else cannot finish it',
  );
  assert.equal((await call('GET', '/api/security', undefined, jan)).j.second, false);
  const other = (await login('jan@example.com')).j;
  const on = await call('POST', '/api/totp/on', { t: st.t, code: code(secret) }, jan);
  assert.equal(on.s, 200);
  codes = on.j.codes;
  assert.equal(codes.length, 10);
  assert.equal(await me(other), null, 'other sessions end');
  assert.ok(await me(jan));
  const row = sql('SELECT totp FROM users WHERE email=?', 'jan@example.com')[0];
  assert.ok(row.totp && !row.totp.includes(secret));
  assert.ok(
    !JSON.stringify(sql('SELECT * FROM recovery')).includes(codes[0].replace('-', '')),
    'recovery codes are stored as hashes',
  );
  const s = (await call('GET', '/api/security', undefined, jan)).j;
  assert.deepEqual([s.second, s.codes], [true, 10]);
  assert.equal((await call('POST', '/api/totp/start', {}, jan)).j.error, 'done');
});
await check('a password alone no longer opens the account', async () => {
  const { j, r } = await login('jan@example.com');
  assert.equal(r.s, 200);
  assert.deepEqual(r.j, { second: true });
  assert.ok(!j.has('kb_session'));
  assert.equal(await me(j), null);
  assert.equal((await call('GET', '/api/me', undefined, j)).j.second, true);
  for (const p of ['/api/boards', '/api/security', '/api/tokens', '/api/users'])
    assert.equal((await call('GET', p, undefined, j)).s, 401, p);
  assert.equal(
    (await call('POST', '/api/oauth/decide', { req: 'x', allow: true }, j)).s,
    401,
    'no agent can be connected from half a sign-in',
  );
  assert.equal((await call('POST', '/api/tokens', { name: 'x', level: 'edit' }, j)).s, 401);
  assert.equal((await call('POST', '/api/confirm', { password: PW }, j)).s, 401);
  assert.equal(
    (await call('POST', '/api/login/second', { code: code(secret) })).j.error,
    'step_gone',
    'a code without the first step is nothing',
  );
  let last: any;
  for (let i = 0; i < 5; i++) last = await call('POST', '/api/login/second', { code: '00000' + i }, j);
  assert.equal(last.j.error, 'bad_code');
  assert.equal(
    (await call('POST', '/api/login/second', { code: code(secret, 1) }, j)).j.error,
    'step_gone',
    'five wrong tries end the attempt',
  );
  assert.equal(await me(j), null);
});
/** A new account with the second step on. */
const guarded = async (name: string, email: string) => {
  const j = await join(name, email);
  const st = (await call('POST', '/api/totp/start', {}, j)).j;
  const cs = (await call('POST', '/api/totp/on', { t: st.t, code: code(st.secret) }, j)).j.codes as string[];
  return { j, secret: st.secret as string, codes: cs };
};
let tomek: Awaited<ReturnType<typeof guarded>>;
await check(
  'a code works once, also when it is sent twice at the same moment; an older code does not work after a newer one',
  async () => {
    tomek = await guarded('Tomek', 'tomek@example.com');
    const secret = tomek.secret;
    const a = (await login('tomek@example.com')).j,
      b = (await login('tomek@example.com')).j;
    const c = code(secret, 1);
    const [r1, r2] = await Promise.all([
      call('POST', '/api/login/second', { code: c }, a),
      call('POST', '/api/login/second', { code: c }, b),
    ]);
    assert.deepEqual([r1.s, r2.s].sort(), [200, 401]);
    const inn = r1.s === 200 ? a : b;
    assert.ok(await me(inn));
    assert.ok(inn.has('kb_session'));
    const again = (await login('tomek@example.com')).j;
    assert.equal((await call('POST', '/api/login/second', { code: c }, again)).s, 401, 'replay');
    assert.equal((await call('POST', '/api/login/second', { code: code(secret, 0) }, again)).s, 401, 'older code');
    tomek.j = inn;
    tomek.j.email = 'tomek@example.com';
  },
);
await check('a recovery code stands in for the phone, once, also in a race', async () => {
  let codes = tomek.codes;
  const a = (await login('tomek@example.com')).j,
    b = (await login('tomek@example.com')).j;
  const [r1, r2] = await Promise.all([
    call('POST', '/api/login/second', { code: codes[0] }, a),
    call('POST', '/api/login/second', { code: codes[0] }, b),
  ]);
  assert.deepEqual([r1.s, r2.s].sort(), [200, 401]);
  assert.equal((r1.s === 200 ? r1 : r2).j.codes, 9);
  const c = (await login('tomek@example.com')).j;
  assert.equal((await call('POST', '/api/login/second', { code: codes[0] }, c)).s, 401);
  assert.equal(
    (await call('POST', '/api/login/second', { code: codes[1].toUpperCase().replace('-', ' ') }, c)).s,
    200,
    'typed in capitals with a space',
  );
  assert.equal((await call('GET', '/api/security', undefined, c)).j.codes, 8);
  stale(tomek.j);
  assert.equal((await call('POST', '/api/totp/codes', {}, tomek.j)).j.error, 'fresh');
  assert.equal(
    (await call('POST', '/api/confirm', { password: PW }, tomek.j)).s,
    403,
    'the password alone is no proof when the second step is on',
  );
  assert.equal((await call('POST', '/api/confirm', { password: PW, code: codes[2] }, tomek.j)).s, 200);
  const fresh = (await call('POST', '/api/totp/codes', {}, tomek.j)).j.codes;
  assert.equal(fresh.length, 10);
  const d = (await login('tomek@example.com')).j;
  assert.equal(
    (await call('POST', '/api/login/second', { code: codes[3] }, d)).s,
    401,
    'old codes are dead after new ones are made',
  );
  assert.equal((await call('POST', '/api/login/second', { code: fresh[0] }, d)).s, 200);
  codes = fresh.slice(1);
  void codes;
});
await check('a link for a new password does not go around the second step', async () => {
  const link = (await call('POST', `/api/users/${idOf('jan@example.com')}/reset`, undefined, boss)).j.path.split(
    '#',
  )[1];
  sql(
    "INSERT INTO tokens(id,kind,user_id,name,hash,level,created) VALUES('stary','pat',?,'Agent','x','write',1)",
    idOf('jan@example.com'),
  );
  const j = new Jar();
  const r = await call('POST', '/api/reset', { token: link, password: 'nowe-dlugie-haslo-2' }, j);
  assert.equal(r.s, 200);
  assert.deepEqual(r.j, { second: true });
  assert.ok(!j.has('kb_session'));
  assert.equal(await me(j), null);
  assert.equal(await me(jan), null, 'old sessions end');
  assert.equal(sql("SELECT count(*) n FROM tokens WHERE id='stary'")[0].n, 0, 'keys of agents end too');
  assert.equal(
    (await call('POST', '/api/reset', { token: link, password: 'nowe-dlugie-haslo-3' })).s,
    403,
    'the link works once',
  );
  assert.equal((await call('POST', '/api/login/second', { code: codes[0] }, j)).s, 200);
  jan = j;
  jan.email = 'jan@example.com';
  assert.ok(await me(jan));
  codes = codes.slice(1);
  const two = new Jar();
  const l2 = (await call('POST', `/api/users/${idOf('ola@example.com')}/reset`, undefined, boss)).j.path.split('#')[1];
  const race = await Promise.all([
    call('POST', '/api/reset', { token: l2, password: PW }, two),
    call('POST', '/api/reset', { token: l2, password: 'inne-dlugie-haslo-9' }),
  ]);
  assert.deepEqual(race.map((x) => x.s).sort(), [200, 403], 'two people with one reset link');
  ola = (await login('ola@example.com', race[0].s === 200 ? PW : 'inne-dlugie-haslo-9')).j;
  if (race[0].s !== 200) {
    await call('POST', '/api/account', { old: 'inne-dlugie-haslo-9', password: PW }, ola);
  }
});
await check('guessing the code is limited for the account, whoever tries', async () => {
  const kuba = await guarded('Kuba', 'kuba@example.com');
  let last = 0,
    n = 0;
  for (let i = 0; i < 4 && last !== 429; i++) {
    const j = (await login('kuba@example.com')).j;
    for (let k = 0; k < 5 && last !== 429; k++) {
      last = (await call('POST', '/api/login/second', { code: String(100000 + n++) }, j)).s;
    }
  }
  assert.equal(last, 429);
  assert.ok(n <= 12, `tries before the stop: ${n}`);
  const j = (await login('kuba@example.com')).j;
  assert.equal(
    (await call('POST', '/api/login/second', { code: kuba.codes[0] }, j)).s,
    429,
    'even a right code waits now',
  );
  assert.equal(await me(j), null);
});
await check('who lost everything is helped by an administrator, or by the command on the server', async () => {
  assert.equal((await call('POST', `/api/users/${idOf('jan@example.com')}/second-off`, undefined, boss)).s, 200);
  let x = await login('jan@example.com', 'nowe-dlugie-haslo-2');
  assert.deepEqual(x.r.j, { ok: true });
  jan = x.j;
  assert.equal(sql('SELECT count(*) n FROM recovery WHERE user_id=?', idOf('jan@example.com'))[0].n, 0);
  const st = (await call('POST', '/api/totp/start', {}, jan)).j;
  assert.equal((await call('POST', '/api/totp/on', { t: st.t, code: code(st.secret) }, jan)).s, 200);
  assert.deepEqual((await login('jan@example.com', 'nowe-dlugie-haslo-2')).r.j, { second: true });
  const run = spawnSync(
    process.execPath,
    ['--no-warnings', 'dist/server.mjs', 'reset-link', 'jan@example.com', '--no-second-step'],
    { env: ENV({}), encoding: 'utf8' },
  );
  assert.equal(run.status, 0, run.stderr);
  const link = run.stdout.trim().split('#')[1];
  assert.ok(link);
  const j = new Jar();
  assert.deepEqual((await call('POST', '/api/reset', { token: link, password: PW }, j)).j, { ok: true });
  assert.ok(await me(j));
  jan = j;
  jan.email = 'jan@example.com';
  assert.equal(
    spawnSync(process.execPath, ['--no-warnings', 'dist/server.mjs', 'reset-link', 'nikt@example.com'], {
      env: ENV({}),
      encoding: 'utf8',
    }).status,
    1,
  );
  assert.equal((await call('POST', `/api/users/${idOf('jan@example.com')}/signout`, undefined, boss)).s, 200);
  assert.equal(await me(jan), null);
  jan = (await login('jan@example.com')).j;
  assert.ok(await me(jan));
});
await check(
  'a new password, "Sign out everywhere", the second step and a reset link also end what the account opened with a board link elsewhere',
  async () => {
    let pw = PW;
    const zofia = await join('Zofia', 'zofia@example.com'),
      uid = idOf('zofia@example.com');
    const board = (await call('POST', '/api/boards', { title: 'Z linkiem' }, boss)).j.id as string;
    assert.equal((await call('POST', `/api/boards/${board}/links`, { role: 'view', on: true }, boss)).s, 200);
    const key = (await call('GET', `/api/boards/${board}/share`, undefined, boss)).j.links.find(
      (l: any) => l.role === 'view',
    ).token as string;
    const visit = async (j: Jar) =>
      assert.equal((await call('POST', `/api/boards/${board}/enter`, { key, name: 'Zofia' }, j)).s, 200);
    /** What the board answers to the visit alone: the cookie of the visit without the one of the account, as in a browser where the account was signed out. */
    const open = async (j: Jar) => {
      const g = new Jar();
      for (const [k, v] of j.m) if (k.startsWith('kb_guest_')) g.m.set(k, v);
      assert.equal(g.m.size, 1);
      return (await call('GET', `/api/boards/${board}`, undefined, g)).s;
    };
    /** The same person in another browser: signed in, and on the board through the link. */
    const elsewhere = async () => {
      const j = (await login('zofia@example.com', pw)).j;
      assert.ok(await me(j), 'signed in elsewhere');
      await visit(j);
      assert.equal(await open(j), 200);
      return j;
    };
    const tied = () => sql('SELECT count(*) n FROM sessions WHERE as_user=? AND user_id IS NULL', uid)[0].n;
    let here = zofia;
    await visit(here);
    // a new password
    let there = await elsewhere();
    assert.equal(tied(), 2);
    pw = 'nowe-haslo-dlugie-5';
    assert.equal((await call('POST', '/api/account', { old: PW, password: pw }, here)).s, 200);
    assert.equal(await me(there), null);
    assert.notEqual(await open(there), 200, 'a new password ends the visit in the other browser');
    assert.equal(await open(here), 200, 'the browser that asked keeps its own visit');
    assert.ok(await me(here));
    // the second step switched on: what was opened with the password alone ends
    there = await elsewhere();
    const st = (await call('POST', '/api/totp/start', {}, here)).j;
    assert.equal((await call('POST', '/api/totp/on', { t: st.t, code: code(st.secret) }, here)).s, 200);
    assert.equal(await me(there), null);
    assert.notEqual(await open(there), 200, 'the second step ends the visit in the other browser');
    assert.equal(await open(here), 200);
    sql('UPDATE users SET totp=NULL,totp_last=0 WHERE id=?', uid);
    // "Sign out everywhere" by somebody who helps: nothing of this account stays open
    there = await elsewhere();
    assert.equal((await call('POST', `/api/users/${uid}/signout`, undefined, boss)).s, 200);
    assert.deepEqual([await me(here), await me(there)], [null, null]);
    assert.notEqual(await open(there), 200);
    assert.notEqual(await open(here), 200);
    assert.equal(tied(), 0);
    // a link for a new password
    here = await elsewhere();
    there = await elsewhere();
    const path = (await call('POST', `/api/users/${uid}/reset`, undefined, boss)).j.path as string;
    const fresh = new Jar();
    assert.equal(
      (await call('POST', '/api/reset', { token: path.split('#')[1], password: 'jeszcze-inne-haslo-7' }, fresh)).s,
      200,
    );
    assert.notEqual(await open(here), 200);
    assert.notEqual(await open(there), 200);
    assert.equal(tied(), 0);
    assert.equal(
      (await call('GET', `/api/boards/${board}`, undefined, boss)).s,
      200,
      'the board and other people are not touched',
    );
  },
);
await check('signing in tells nothing about who has an account, and makes a new session each time', async () => {
  const a = await call('POST', '/api/login', { email: 'nikt@example.com', password: PW }),
    b = await call('POST', '/api/login', { email: 'ola@example.com', password: 'zle-haslo-zle' });
  assert.deepEqual([a.s, a.j], [b.s, b.j]);
  const planted = new Jar();
  planted.m.set('kb_session', 'wybrane-przez-napastnika');
  const { j } = await login('ola@example.com', PW, planted);
  assert.notEqual(j.m.get('kb_session'), 'wybrane-przez-napastnika');
  assert.equal(await me(new Jar().take(['kb_session=wybrane-przez-napastnika'])), null);
  const one = (await login('ola@example.com')).j.m.get('kb_session'),
    two = (await login('ola@example.com')).j.m.get('kb_session');
  assert.notEqual(one, two);
  for (const c of (await call('POST', '/api/login', { email: 'ola@example.com', password: PW })).set)
    assert.match(c, /HttpOnly/i);
  assert.equal(
    (
      await call('POST', '/api/login', { email: 'ola@example.com', password: PW }, undefined, {
        origin: 'https://evil.example',
      })
    ).s,
    403,
    'no signing in from another site',
  );
});

// ---- passkeys
await check(
  'with a second step the password alone cannot change the password, and many codes at once count one by one',
  async () => {
    const { j, secret } = await guarded('Iga', 'iga@example.com');
    stale(j);
    assert.equal(
      (await call('POST', '/api/account', { old: PW, password: 'nowe-dlugie-haslo-7' }, j)).j.error,
      'fresh',
    );
    assert.equal((await login('iga@example.com')).r.j.second, true, 'the password is still the old one');
    const l = await login('iga@example.com');
    const good = code(secret);
    const all = await Promise.all(
      Array.from({ length: 60 }, (_, i) => String(100000 + i))
        .filter((x) => x !== good)
        .map((x) => call('POST', '/api/login/second', { code: x }, l.j)),
    );
    const tried = all.filter((r) => r.j.error === 'bad_code').length;
    assert.ok(tried <= 5, `${tried} codes were looked at`);
    const many = await Promise.all(
      Array.from({ length: 40 }, () =>
        call('POST', '/api/login', { email: 'nikt@example.com', password: 'zle-haslo' }, new Jar(), {
          'x-forwarded-for': '203.0.113.77',
        }),
      ),
    );
    assert.ok(many.filter((r) => r.s === 401).length <= 10, 'ten tries, also all at once');
  },
);
const HERE = { origin: B, rp: 'localhost' };
const key = device('ec', HERE.rp, '-ola');
await check(
  'a passkey is added only after a fresh proof, and only by the person the challenge was made for',
  async () => {
    stale(ola);
    assert.equal((await call('POST', '/api/passkeys/options', {}, ola)).j.error, 'fresh');
    await call('POST', '/api/confirm', { password: PW }, ola);
    const o = (await call('POST', '/api/passkeys/options', {}, ola)).j;
    assert.equal(o.rp.id, 'localhost');
    assert.deepEqual(o.algs, [-7, -8, -257]);
    assert.equal(
      (await call('POST', '/api/passkeys', { name: 'Kradziony', ...key.make(o.challenge, B) }, jan)).j.error,
      'bad_passkey',
      'another person cannot use the challenge',
    );
    assert.equal(
      (await call('POST', '/api/passkeys', { name: 'Klucz Oli', ...key.make(o.challenge, B) }, ola)).j.error,
      'bad_passkey',
      'the challenge is spent',
    );
    const o2 = (await call('POST', '/api/passkeys/options', {}, ola)).j;
    assert.equal(
      (
        await call(
          'POST',
          '/api/passkeys',
          { name: 'Zły adres', ...key.make(o2.challenge, 'https://evil.example') },
          ola,
        )
      ).j.error,
      'bad_passkey',
    );
    const o3 = (await call('POST', '/api/passkeys/options', {}, ola)).j;
    assert.equal(
      (await call('POST', '/api/passkeys', { name: 'Bez sprawdzenia osoby', ...key.make(o3.challenge, B, 0x41) }, ola))
        .j.error,
      'bad_passkey',
    );
    const o4 = (await call('POST', '/api/passkeys/options', {}, ola)).j;
    assert.equal(
      (await call('POST', '/api/passkeys', { name: 'Klucz Oli', ...key.make(o4.challenge, B) }, ola)).s,
      200,
    );
    const s = (await call('GET', '/api/security', undefined, ola)).j;
    assert.equal(s.passkeys.length, 1);
    assert.deepEqual([s.passkeys[0].name, s.passkeys[0].here], ['Klucz Oli', true]);
    assert.equal((await call('GET', '/api/me')).j.passkey, true);
    const o5 = (await call('POST', '/api/passkeys/options', {}, jan)).j;
    assert.equal(
      (await call('POST', '/api/passkeys', { name: 'Ten sam klucz', ...key.make(o5.challenge, B) }, jan)).j.error,
      'bad_passkey',
      'one key, one account',
    );
  },
);
const pkLogin = async (d = key, o: { origin?: string; ch?: string; stay?: boolean; flags?: number } = {}) => {
  const ch = o.ch ?? (await call('POST', '/api/passkey/options', {})).j.challenge;
  const j = new Jar();
  const body = d.use(ch, o.origin ?? B, { stay: o.stay, flags: o.flags });
  const r = await call('POST', '/api/passkey/login', body, j);
  return { j, r, body, ch };
};
await check('a passkey signs in without a password, and the same answer never works twice', async () => {
  const opt = await call('POST', '/api/passkey/options', {});
  assert.deepEqual(Object.keys(opt.j).sort(), ['challenge', 'rpId'], 'nothing about accounts');
  const a = await pkLogin();
  assert.equal(a.r.s, 200);
  assert.equal((await me(a.j)).email, 'ola@example.com');
  assert.equal((await call('POST', '/api/passkey/login', a.body, new Jar())).s, 401, 'replay of the same answer');
  assert.equal((await pkLogin(key, { stay: true })).r.s, 401, 'a counter that does not grow');
  assert.equal((await pkLogin(key, { ch: 'wymyslone-wyzwanie' })).r.s, 401);
  assert.equal((await pkLogin(key, { origin: 'https://evil.example' })).r.s, 401);
  assert.equal((await pkLogin(key, { flags: 0x01 })).r.s, 401, 'without the fingerprint or PIN');
  assert.equal((await pkLogin(device('ec', 'localhost', '-ola'))).r.s, 401, 'a different key under the same name');
  assert.equal((await pkLogin(device('ec', 'localhost', '-nikt'))).r.s, 401);
  const proof = (await call('POST', '/api/confirm/options', {}, ola)).j.challenge;
  assert.equal((await pkLogin(key, { ch: proof })).r.s, 401, 'a challenge for confirming does not sign in');
  const b = await pkLogin();
  assert.equal(b.r.s, 200);
});
await check("a passkey confirms a sensitive change, but only one's own", async () => {
  stale(ola);
  stale(jan);
  let o = (await call('POST', '/api/confirm/options', {}, jan)).j;
  assert.deepEqual(o.allow, []);
  assert.equal(
    (await call('POST', '/api/confirm', { passkey: key.use(o.challenge, B) }, jan)).s,
    403,
    'the key of Ola proves nothing for Jan',
  );
  assert.equal((await call('POST', '/api/totp/start', {}, jan)).j.error, 'fresh');
  o = (await call('POST', '/api/confirm/options', {}, ola)).j;
  assert.equal(o.allow.length, 1);
  assert.equal((await call('POST', '/api/confirm', { passkey: key.use(o.challenge, B) }, ola)).s, 200);
  assert.equal((await call('GET', '/api/security', undefined, ola)).j.fresh, true);
  await call('POST', '/api/confirm', { password: PW }, jan);
});
await check('with the second step on, a passkey still signs in by itself and nothing else does', async () => {
  const st = (await call('POST', '/api/totp/start', {}, ola)).j;
  secret = st.secret;
  codes = (await call('POST', '/api/totp/on', { t: st.t, code: code(secret) }, ola)).j.codes;
  assert.deepEqual((await login('ola@example.com')).r.j, { second: true });
  const a = await pkLogin();
  assert.equal(a.r.s, 200);
  assert.ok(await me(a.j));
  ola = a.j;
  ola.email = 'ola@example.com';
});

// ---- Google (a pretend one)
/** Goes the whole way: the start here, the sign-in "at Google", and back. `at` lets a check step in. */
const outside = async (
  p: 'google',
  j: Jar,
  body: any = {},
  o: { back?: Jar; headers?: Record<string, string> } = {},
) => {
  const st = await call('POST', `/api/oidc/${p}/start`, body, j);
  if (st.s !== 200) return { st, end: null as any, code: '' };
  const a = await fetch(st.j.url, { redirect: 'manual' });
  const end = await call('GET', a.headers.get('location')!, undefined, o.back ?? j);
  return {
    st,
    end,
    code: new URL(end.to, B).searchParams.get('oidc') ?? '',
    url: st.j.url as string,
    back: a.headers.get('location') ?? '',
  };
};
const says = (r: { end: any }, code: string) => {
  assert.equal(r.end.s, 303);
  assert.equal(r.end.to, '/?oidc=' + code);
};
await check('Google is offered, and the way there carries state, nonce and PKCE', async () => {
  const m = (await call('GET', '/api/me')).j;
  assert.deepEqual(m.google, true);
  const j = new Jar();
  const st = await call(
    'POST',
    '/api/oidc/google/start',
    {
      mode: 'in',
      redirect: 'https://evil.example',
      next: 'https://evil.example',
      redirect_uri: 'https://evil.example/cb',
    },
    j,
    { 'x-forwarded-host': 'evil.example', 'x-forwarded-proto': 'https', forwarded: 'host=evil.example' },
  );
  const q = new URL(st.j.url).searchParams;
  assert.equal(
    q.get('redirect_uri'),
    `${B}/api/oidc/google/callback`,
    'the way back is our own address, whatever the request says',
  );
  assert.ok(q.get('state')!.length >= 30 && q.get('nonce')!.length >= 30 && q.get('code_challenge')!.length >= 43);
  assert.equal(q.get('code_challenge_method'), 'S256');
  assert.ok(j.has('kb_oidc'));
  assert.ok(!st.t.includes('g-secret'), 'the secret stays on the server');
  for (const p of ['facebook', '__proto__', 'constructor'])
    assert.equal((await call('POST', `/api/oidc/${p}/start`, {}, new Jar())).s, 404);
  assert.equal(
    (await call('POST', '/api/oidc/google/callback', {}, undefined, { origin: fake.iss })).s,
    403,
    'no address takes a post from another site',
  );
});
await check('without an invitation nobody learns whose address has an account', async () => {
  for (const email of ['a@example.com', 'nikogo@example.com']) {
    const r = await call('POST', '/api/register', { token: 'zmyslone', name: 'X', email, password: PW });
    assert.equal(r.s, 403);
    assert.equal(r.j.error, 'invite');
  }
});
await check('without an invitation Google makes no account', async () => {
  const n = sql('SELECT count(*) n FROM users')[0].n;
  fake.who = { sub: 'g-obcy', email: 'obcy@example.com', email_verified: true, name: 'Obcy' };
  const j = new Jar();
  const r = await outside('google', j);
  says(r, 'invite');
  assert.equal(await me(j), null);
  assert.equal(sql('SELECT count(*) n FROM users')[0].n, n);
  assert.equal(sql('SELECT count(*) n FROM identities')[0].n, 0);
  const r2 = await outside('google', new Jar(), { invite: 'zgadywane-zaproszenie' });
  says(r2, 'invite');
  assert.equal(sql('SELECT count(*) n FROM users')[0].n, n);
});
let ewa: Jar;
await check('with an invitation Google makes an ordinary account, and next time opens the same one', async () => {
  const t = await invite();
  fake.who = { sub: 'g-ewa', email: 'Ewa@Example.com', email_verified: true, name: 'Ewa Nowak' };
  const j = new Jar();
  j.email = 'ewa@example.com';
  const r = await outside('google', j, { invite: t });
  says(r, 'in');
  const u = await me(j);
  assert.deepEqual([u.name, u.email, u.owner], ['Ewa Nowak', 'ewa@example.com', false]);
  assert.ok(!j.has('kb_oidc'));
  ewa = j;
  assert.equal(fake.problems.length, 0, 'the pretend Google found nothing wrong: ' + fake.problems.join());
  assert.equal((await call('GET', '/api/invites', undefined, boss)).j.length, 0, 'the invitation is used up');
  assert.equal(
    (await call('POST', '/api/register', { token: t, name: 'X', email: 'x9@example.com', password: PW })).s,
    403,
  );
  const again = new Jar();
  says(await outside('google', again), 'in');
  assert.equal((await me(again)).id, u.id);
  assert.equal(sql('SELECT count(*) n FROM users WHERE email=?', 'ewa@example.com')[0].n, 1);
  assert.equal((await login('ewa@example.com', '')).r.s, 401, 'no password opens an account that has none');
  assert.equal((await login('ewa@example.com', 'cokolwiek-dlugiego')).r.s, 401);
  const s = (await call('GET', '/api/security', undefined, ewa)).j;
  assert.deepEqual([s.password, s.identities], [false, [{ provider: 'google', email: 'ewa@example.com' }]]);
});
await check('the same e-mail address at Google does not open, or join, an account that is already here', async () => {
  const t = await invite();
  for (const sub of ['g-napastnik']) {
    fake.who = { sub, email: 'a@example.com', email_verified: true, name: 'Szef' };
    const j = new Jar();
    const r = await outside('google', j, { invite: t });
    says(r, 'email_taken');
    assert.equal(await me(j), null);
  }
  assert.equal(sql('SELECT count(*) n FROM identities WHERE sub=?', 'g-napastnik')[0].n, 0);
  assert.equal((await call('GET', '/api/invites', undefined, boss)).j.length, 1, 'the invitation is still good');
  sql('UPDATE settings SET value=? WHERE key=?', 'on', 'signup');
  says(await outside('google', new Jar()), 'email_taken');
  sql('UPDATE settings SET value=? WHERE key=?', 'off', 'signup');
  fake.who = { sub: 'g-niepewny', email: 'niepewny@example.com', email_verified: false, name: 'N' };
  says(await outside('google', new Jar(), { invite: t }), 'no_email');
  assert.equal(idOf('niepewny@example.com'), undefined, 'an address Google did not verify makes no account');
  assert.equal(
    (
      await call(
        'DELETE',
        '/api/invites/' + (await call('GET', '/api/invites', undefined, boss)).j[0].id,
        undefined,
        boss,
      )
    ).s,
    200,
  );
});
await check('an answer from Google counts only once, only in the browser that asked, and only for Google', async () => {
  fake.who = { sub: 'g-ewa', email: 'ewa@example.com', email_verified: true, name: 'Ewa' };
  const victim = new Jar();
  const r = await outside('google', new Jar(), {}, { back: victim });
  says(r, 'failed');
  assert.equal(await me(victim), null, 'a link made in another browser signs nobody in (login CSRF)');
  const j = new Jar();
  const ok = await outside('google', j);
  says(ok, 'in');
  const replay = await call('GET', ok.back!, undefined, j);
  assert.equal(replay.to, '/?oidc=failed', 'the same answer again');
  const tokens = fake.tokens;
  assert.equal(
    (await call('GET', '/api/oidc/google/callback?code=x&state=wymyslony', undefined, j)).to,
    '/?oidc=failed',
  );
  assert.equal((await call('GET', '/api/oidc/google/callback', undefined, j)).to, '/?oidc=failed');
  assert.equal(fake.tokens, tokens, 'nothing is sent to Google for a made-up state');
  const k = new Jar();
  const st = await call('POST', '/api/oidc/google/start', {}, k);
  const loc = (await fetch(st.j.url, { redirect: 'manual' })).headers.get('location')!;
  const mixed = await call('GET', loc.replace('/google/', '/other/'), undefined, k);
  assert.equal(mixed.to, '/?oidc=failed', 'an answer for Google on another address');
  assert.equal(await me(k), null);
  const c = new Jar();
  const st2 = await call('POST', '/api/oidc/google/start', {}, c);
  const cancel = await call(
    'GET',
    `/api/oidc/google/callback?error=access_denied&state=${new URL(st2.j.url).searchParams.get('state')}&redirect=https://evil.example&next=//evil.example`,
    undefined,
    c,
  );
  assert.equal(cancel.to, '/?oidc=cancelled', 'the way back never leaves this site');
});
await check('a token that does not fit in every part lets nobody in', async () => {
  fake.who = { sub: 'g-ewa', email: 'ewa@example.com', email_verified: true, name: 'Ewa' };
  for (const tw of ['nonce', 'aud', 'iss', 'exp', 'none', 'key', 'azp', 'old'] as const) {
    fake.twist = tw;
    const j = new Jar();
    const r = await outside('google', j);
    fake.twist = '';
    says(r, 'failed');
    assert.equal(await me(j), null, tw);
  }
  assert.equal(fake.problems.length, 0);
  says(await outside('google', new Jar()), 'in');
  assert.ok(!log.includes('g-secret-not-real') && !log.includes('PRIVATE KEY'), 'no secret in the log');
});
await check("connecting Google to an account: only from inside, only freshly proven, only one's own", async () => {
  fake.who = { sub: 'g-jan', email: 'jan.prywatny@example.com', email_verified: true, name: 'Jan' };
  assert.equal((await call('POST', '/api/oidc/google/start', { mode: 'link' })).s, 401);
  stale(jan);
  assert.equal((await call('POST', '/api/oidc/google/start', { mode: 'link' }, jan)).j.error, 'fresh');
  await call('POST', '/api/confirm', { password: PW }, jan);
  const stolen = await outside('google', jan, { mode: 'link' }, { back: ewa });
  says(stolen, 'failed');
  assert.equal(
    sql('SELECT count(*) n FROM identities WHERE sub=?', 'g-jan')[0].n,
    0,
    'an answer started by Jan connects nothing to Ewa',
  );
  const mine = new Jar();
  mine.m = new Map(jan.m);
  says(await outside('google', mine, { mode: 'link' }), 'linked');
  assert.deepEqual((await call('GET', '/api/security', undefined, jan)).j.identities, [
    { provider: 'google', email: 'jan.prywatny@example.com' },
  ]);
  const viaGoogle = new Jar();
  says(await outside('google', viaGoogle), 'in');
  assert.equal((await me(viaGoogle)).email, 'jan@example.com');
  await call('POST', '/api/confirm', { password: PW }, boss);
  says(
    await outside(
      'google',
      (() => {
        const b = new Jar();
        b.m = new Map(boss.m);
        return b;
      })(),
      { mode: 'link' },
    ),
    'elsewhere',
  );
  assert.equal(
    sql('SELECT count(*) n FROM identities WHERE sub=?', 'g-jan')[0].n,
    1,
    'one Google account, one account here',
  );
  assert.equal((await call('POST', '/api/oidc/google/start', { mode: 'link' }, jan)).j.error, 'done');
});
await check('the second step is asked after Google too', async () => {
  const st = (await call('POST', '/api/totp/start', {}, jan)).j;
  const cs = (await call('POST', '/api/totp/on', { t: st.t, code: code(st.secret) }, jan)).j.codes;
  fake.who = { sub: 'g-jan', email: 'jan.prywatny@example.com', email_verified: true, name: 'Jan' };
  const j = new Jar();
  says(await outside('google', j), 'in');
  assert.equal(await me(j), null);
  assert.equal((await call('GET', '/api/me', undefined, j)).j.second, true);
  assert.equal((await call('POST', '/api/login/second', { code: cs[0] }, j)).s, 200);
  assert.equal((await me(j)).email, 'jan@example.com');
  jan = j;
  jan.email = 'jan@example.com';
  stale(jan);
  const other = new Jar();
  other.m = new Map(jan.m);
  fake.who = { sub: 'g-ewa', email: 'ewa@example.com', email_verified: true, name: 'Ewa' };
  assert.equal((await outside('google', other, { mode: 'proof' })).st.s, 404);
  assert.equal(
    (await call('GET', '/api/security', undefined, jan)).j.fresh,
    false,
    "somebody else's Google account proves nothing",
  );
  fake.who = { sub: 'g-jan', email: 'jan.prywatny@example.com', email_verified: true, name: 'Jan' };
  const own = new Jar();
  own.m = new Map(jan.m);
  const pr = await outside('google', own, { mode: 'proof' });
  assert.equal(pr.st.s, 404, 'Google does not stand in for the password and the code');
  assert.equal((await call('GET', '/api/security', undefined, jan)).j.fresh, false);
  assert.equal((await call('POST', '/api/confirm', { password: PW, code: cs[1] }, jan)).s, 200);
});
await check('nobody removes their last way in', async () => {
  stale(ewa);
  assert.equal((await call('DELETE', '/api/identities/google', undefined, ewa)).j.error, 'fresh');
  assert.equal(
    (await call('POST', '/api/account', { password: 'haslo-ustawione-1' }, ewa)).j.error,
    'fresh',
    'a first password needs a proof too',
  );
  fake.who = { sub: 'g-ewa', email: 'ewa@example.com', email_verified: true, name: 'Ewa' };
  const own = new Jar();
  own.m = new Map(ewa.m);
  {
    const good = fake.who,
      bad = new Jar();
    bad.m = new Map(ewa.m);
    fake.who = { ...good, sub: 'g-jan' };
    says(await outside('google', bad, { mode: 'proof' }), 'failed');
    fake.who = good;
  }
  const pr = await outside('google', own, { mode: 'proof' });
  says(pr, 'proved');
  assert.equal(new URL(pr.url!).searchParams.get('prompt'), 'login');
  assert.equal((await call('DELETE', '/api/identities/google', undefined, ewa)).j.error, 'last_way');
  assert.equal((await call('POST', '/api/account', { password: 'haslo-ustawione-1' }, ewa)).s, 200);
  assert.equal((await call('DELETE', '/api/identities/google', undefined, ewa)).s, 200);
  assert.equal(sql('SELECT count(*) n FROM identities WHERE sub=?', 'g-ewa')[0].n, 0);
  assert.deepEqual((await login('ewa@example.com', 'haslo-ustawione-1')).r.j, { ok: true });
  says(await outside('google', new Jar()), 'email_taken');
  assert.equal(
    (
      await call(
        'DELETE',
        '/api/passkeys/' + encodeURIComponent((await call('GET', '/api/security', undefined, ola)).j.passkeys[0].id),
        undefined,
        ola,
      )
    ).s,
    200,
    'a passkey may go while the password stays',
  );
});
await check('an administrator switches Google off for everyone', async () => {
  await call('POST', '/api/confirm', { password: PW }, boss);
  const s = (await call('POST', '/api/signin', { google: false }, boss)).j;
  assert.deepEqual([s.google.set, s.google.on], [true, false]);
  assert.equal(s.google.back, `${B}/api/oidc/google/callback`);
  assert.equal((await call('GET', '/api/me')).j.google, undefined);
  assert.equal((await call('POST', '/api/oidc/google/start', {}, new Jar())).s, 404);
  fake.who = { sub: 'g-jan', email: 'jan.prywatny@example.com', email_verified: true, name: 'Jan' };
  assert.equal((await call('GET', '/api/oidc/google/callback?code=x&state=y')).to, '/?oidc=failed');
  assert.equal((await call('POST', '/api/signin', { google: true }, boss)).j.google.on, true);
});

// ---- in the browser
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome',
  args: ['--no-sandbox'],
});
try {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, locale: 'pl-PL' });
  const p = await ctx.newPage();
  const errs: string[] = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error' && !/401|403|Failed to load resource/.test(m.text())) errs.push(m.text());
  });
  const shot = async (name: string) => {
    if (!shots) return;
    for (const [w, h] of [
      [1360, 900],
      [390, 844],
    ]) {
      await p.setViewportSize({ width: w, height: h });
      await sleep(250);
      await p.screenshot({ path: path.join(shots, `${name}-${w}${process.env.LOOK === 'dark' ? '-dark' : ''}.png`) });
    }
    await p.setViewportSize({ width: 1360, height: 900 });
    await sleep(100);
  };
  const signIn = async (email: string, pw = PW) => {
    await p.goto(B + '/');
    await p.fill('input[type=email]', email);
    await p.fill('input[type=password]', pw);
    await p.click('button:has-text("Zaloguj się")');
  };
  const signOut = async () => {
    await p.goto(B + '/');
    await p.click('[aria-label="Wyloguj"]');
    await p.waitForSelector('input[type=email]');
  };
  const settings = async (tab: string) => {
    await p.click('[aria-label="Ustawienia"]');
    await p.click(`.setnav button:has-text("${tab}")`);
  };
  if (shots && process.env.LOOK === 'dark') {
    await signIn('a@example.com');
    await settings('Wygląd');
    await p.click('button:has-text("Ciemny")');
    await sleep(300);
    await p.keyboard.press('Escape');
    await signOut();
  }
  await check('somebody who wants only a password sees the two fields and one button, as before', async () => {
    await call('POST', '/api/signin', { google: false }, boss);
    sql('DELETE FROM passkeys');
    await p.goto(B + '/');
    await p.waitForSelector('input[type=email]');
    assert.equal(await p.locator('.gate form input').count(), 2);
    assert.equal(await p.locator('.gate .alt').count(), 0);
    assert.equal(await p.locator('.gate form button').count(), 1);
    await call('POST', '/api/signin', { google: true }, boss);
    await p.goto(B + '/');
    await p.waitForSelector('.alt');
    assert.deepEqual(await p.locator('.alt button').allInnerTexts(), ['Zaloguj się przez Google']);
    await shot('1-logowanie');
  });
  await check('invited in the browser: the registration page, then an account', async () => {
    assert.equal(
      await p.locator('a:has-text("Załóż konto")').count(),
      0,
      'no registration link while it is by invitation',
    );
    const t = await invite();
    await p.goto(`${B}/join#${t}`);
    await p.fill('input[autocomplete=name]', 'Ula');
    await p.fill('input[type=email]', 'ula@example.com');
    await p.fill('input[type=password]', PW);
    await shot('2-zaproszenie');
    await p.click('button:has-text("Utwórz konto")');
    await p.waitForSelector('[aria-label="Ustawienia"]');
    await settings('Konto');
    await p.waitForSelector('text=Drugi krok');
    assert.equal(await p.locator('.setnav button:has-text("Osoby")').count(), 0);
    assert.equal(await p.locator('.setnav button:has-text("Logowanie")').count(), 0);
    await shot('3-konto');
  });
  let ulaSecret = '';
  await check(
    'switching the second step on: the QR code holds the key, then the recovery codes are shown once',
    async () => {
      await p.click('button:has-text("Włącz drugi krok")');
      await p.waitForSelector('svg.qr');
      await p.click('summary:has-text("Nie mogę zeskanować")');
      ulaSecret = (await p.innerText('.sec.mono')).replace(/\s/g, '');
      assert.match(ulaSecret, /^[A-Z2-7]{32}$/);
      const read = await p.evaluate(async () => {
        const BD = (window as any).BarcodeDetector;
        if (!BD) return 'none';
        const svg = document.querySelector('svg.qr')!;
        const img = new Image();
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(svg));
        await img.decode();
        const c = document.createElement('canvas');
        c.width = c.height = 600;
        const g = c.getContext('2d')!;
        g.fillStyle = '#fff';
        g.fillRect(0, 0, 600, 600);
        g.drawImage(img, 0, 0, 600, 600);
        try {
          const r = await new BD({ formats: ['qr_code'] }).detect(c);
          return r[0]?.rawValue ?? 'unread';
        } catch (e) {
          return 'none';
        }
      });
      if (read === 'none')
        console.log('      (this browser has no reader of QR codes; the picture is checked in the unit tests only)');
      else {
        assert.ok(read.startsWith('otpauth://totp/'), "the browser's own reader reads the code: " + read);
        assert.ok(read.includes('secret=' + ulaSecret) && read.includes('ula%40example.com'));
      }
      await shot('4-drugi-krok');
      await p.fill('dialog[open] input[autocomplete=one-time-code]', '000000');
      await p.click('dialog[open] form footer button.btn:not(.quiet)');
      await p.waitForSelector('text=Ten kod nie pasuje');
      await p.fill('dialog[open] input[autocomplete=one-time-code]', code(ulaSecret));
      await p.click('dialog[open] form footer button.btn:not(.quiet)');
      await p.waitForSelector('.codes li');
      assert.equal(await p.locator('.codes li').count(), 10);
      await shot('5-kody');
      await p.click('button:has-text("Mam je zapisane")');
      await p.waitForSelector('text=Kodów zapasowych: 10');
    },
  );
  await check('signing in then asks for the code; a wrong one is refused, the right one lets in', async () => {
    await p.keyboard.press('Escape');
    await signOut();
    await signIn('ula@example.com');
    await p.waitForSelector('text=Kod z aplikacji uwierzytelniającej');
    await shot('6-kod');
    await p.fill('input[autocomplete=one-time-code]', '123123');
    await p.click('button:has-text("Zaloguj się")');
    await p.waitForSelector('text=Ten kod nie pasuje');
    await p.reload();
    await p.waitForSelector('text=Kod z aplikacji uwierzytelniającej');
    await p.fill('input[autocomplete=one-time-code]', code(ulaSecret, 1));
    await p.click('button:has-text("Zaloguj się")');
    await p.waitForSelector('[aria-label="Ustawienia"]');
    await signOut();
    await signIn('ula@example.com');
    await p.click('text=Wróć do logowania');
    await p.waitForSelector('input[type=email]');
    assert.equal(
      (await ctx.cookies()).some((c) => c.name === 'kb_step'),
      false,
    );
  });
  const cdp = await ctx.newCDPSession(p);
  await cdp.send('WebAuthn.enable');
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  await check(
    'a passkey made in the browser signs in without password and without code; an old proof is asked again',
    async () => {
      await signIn('ula@example.com');
      await p.waitForSelector('text=Kod z aplikacji uwierzytelniającej');
      const rc = sql('SELECT count(*) n FROM recovery WHERE user_id=?', idOf('ula@example.com'))[0].n;
      assert.equal(rc, 10);
      sql('UPDATE users SET totp_last=0 WHERE email=?', 'ula@example.com');
      await p.fill('input[autocomplete=one-time-code]', code(ulaSecret));
      await p.click('button:has-text("Zaloguj się")');
      await p.waitForSelector('[aria-label="Ustawienia"]');
      sql('UPDATE sessions SET fresh=? WHERE user_id=?', Date.now() - 3600e3, idOf('ula@example.com'));
      sql('UPDATE users SET totp_last=0 WHERE email=?', 'ula@example.com');
      await settings('Konto');
      await p.click('button:has-text("Dodaj klucz dostępu")');
      await p.fill('dialog[open] .askf input', 'Laptop Uli');
      await p.click('dialog[open] .askf button:has-text("OK")');
      await p.waitForSelector('text=Potwierdź, że to Ty');
      await shot('7-potwierdz');
      await p.fill('.proof input[type=password]', 'zle-haslo-zle');
      await p.fill('.proof input[autocomplete=one-time-code]', code(ulaSecret));
      await p.click('.proof button:has-text("Potwierdź")');
      await p.waitForSelector('.proof .err');
      await p.fill('.proof input[type=password]', PW);
      await p.fill('.proof input[autocomplete=one-time-code]', code(ulaSecret, 1));
      await p.click('.proof button:has-text("Potwierdź")');
      await p.waitForSelector('.rows b:has-text("Laptop Uli")');
      assert.equal((await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials.length, 1);
      await shot('8-klucz');
      await p.keyboard.press('Escape');
      await signOut();
      await p.waitForSelector('button:has-text("Zaloguj się kluczem dostępu")');
      await shot('9-logowanie-z-kluczem');
      await p.click('button:has-text("Zaloguj się kluczem dostępu")');
      await p.waitForSelector('[aria-label="Ustawienia"]');
      assert.equal((await p.evaluate(() => fetch('/api/me').then((r) => r.json()))).user.email, 'ula@example.com');
      await cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: false });
      await signOut();
      await p.click('button:has-text("Zaloguj się kluczem dostępu")');
      await sleep(1500);
      assert.equal(
        (await p.evaluate(() => fetch('/api/me').then((r) => r.json()))).user,
        null,
        'no fingerprint, no entry',
      );
      await cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: true });
    },
  );
  await check('Google in a real browser', async () => {
    const t = await invite();
    fake.who = { sub: 'g-olek', email: 'olek@example.com', email_verified: true, name: 'Olek' };
    await p.goto(`${B}/join#${t}`);
    await p.click('button:has-text("Załóż konto przez Google")');
    await p.waitForSelector('[aria-label="Ustawienia"]');
    assert.equal(new URL(p.url()).search, '', 'the address is clean again');
    assert.equal((await p.evaluate(() => fetch('/api/me').then((r) => r.json()))).user.email, 'olek@example.com');
    await signOut();
    fake.who = { sub: 'g-nikt', email: 'nikt@example.com', email_verified: true, name: 'Nikt' };
    await p.click('button:has-text("Zaloguj się przez Google")');
    await p.waitForSelector('text=konto zakłada się z zaproszenia');
    assert.equal(new URL(p.url()).search, '');
    await shot('10-bez-zaproszenia');
  });
  await check("the administrator's pages: people, invitations, signing in", async () => {
    await signIn('a@example.com');
    await p.waitForSelector('[aria-label="Ustawienia"]');
    await settings('Osoby');
    await p.waitForSelector('.rows li');
    assert.equal(await p.locator('button:has-text("Zaproś e-mailem")').count(), 0, 'no mailbox, no letters');
    const n0 = await p.locator('li:has-text("czeka na użycie")').count();
    await p.click('button:has-text("Zrób link")');
    await p.fill('.form.sub textarea', 'Ola\n\nJanek z sąsiedniego działu\nBasia');
    await p.click('.form.sub .btn:has-text("Zrób linki: 3")');
    await p.waitForSelector('text=Nowe linki');
    assert.equal(await p.locator('.form.sub li').count(), 3);
    await shot('10-linki');
    await p.click('.form.sub .btn:has-text("Gotowe")');
    await p.waitForFunction(
      (k) => [...document.querySelectorAll('li')].filter((x) => x.innerText.includes('czeka na użycie')).length === k,
      n0 + 3,
    );
    const n = await p.locator('li:has-text("czeka na użycie")').count();
    await shot('11-osoby');
    await p.click('[aria-label^="Cofnij zaproszenie"] >> nth=0');
    await p.waitForFunction((k) => document.querySelectorAll('[aria-label^="Cofnij zaproszenie"]').length === k, n - 1);
    await p.click('[aria-label="Więcej: Ula"]');
    await shot('12-osoba-menu');
    await p.click('.mi:has-text("Rola na serwerze")');
    await p.click('dialog[open] [role=radio]:has-text("Administrator")');
    await p.click('dialog[open] .btn:has-text("Zapisz")');
    await p.waitForSelector('li:has-text("ula@example.com") .tag:has-text("Administrator")');
    assert.equal(sql('SELECT role FROM users WHERE email=?', 'ula@example.com')[0].role, 'admin');
    await p.click('[aria-label="Więcej: Ula"]');
    await p.click('.mi:has-text("Rola na serwerze")');
    await p.click('dialog[open] [role=radio]:has-text("Bez roli")');
    await p.click('dialog[open] .btn:has-text("Zapisz")');
    await p.waitForFunction(
      () =>
        ![...document.querySelectorAll('.rows li')].some(
          (l) => l.textContent!.includes('ula@example.com') && l.querySelector('.tag'),
        ),
    );
    assert.equal(sql('SELECT role FROM users WHERE email=?', 'ula@example.com')[0].role, null);
    await p.click('[aria-label="Więcej: Szef"]');
    assert.equal(
      await p.locator('.mi:has-text("Rola na serwerze")').count(),
      0,
      'the owner does not give themself a role',
    );
    await p.keyboard.press('Escape');
    await p.click('.setnav button:has-text("Logowanie")');
    await p.waitForSelector('text=Adres serwera');
    await shot('13-logowanie-admin');
    await p.click('label.switch:has-text("Każdy może założyć konto")');
    await p.waitForSelector('text=Strona rejestracji jest otwarta');
    assert.equal((await call('GET', '/api/me')).j.signup, true);
    await p.keyboard.press('Escape');
    await signOut();
    await p.waitForSelector('a:has-text("Załóż konto")');
    await call('POST', '/api/signin', { signup: false }, boss);
    assert.deepEqual(errs, [], 'no errors in the page');
  });
} finally {
  await browser.close();
}

// ---- another start of the server: the switch outlives it, the address is fixed, and without keys nothing of Google shows
await stop(srv);
srv = await start({ ALLOW_SIGNUP: 'true', BASE_URL: 'https://board.example.test', ...OUT });
await check(
  'after a restart the switch in Settings still decides, not ALLOW_SIGNUP; with BASE_URL the address is fixed',
  async () => {
    assert.equal((await call('GET', '/api/me')).j.signup, false);
    assert.equal(
      (await call('POST', '/api/register', { name: 'Wolny3', email: 'wolny3@example.com', password: PW })).s,
      403,
    );
    const j = new Jar();
    const st = await call('POST', '/api/oidc/google/start', {}, j, { 'x-forwarded-host': 'evil.example' });
    assert.equal(
      new URL(st.j.url).searchParams.get('redirect_uri'),
      'https://board.example.test/api/oidc/google/callback',
    );
    assert.match(st.set.join(), /kb_oidc=[^;]+;.*Secure/i);
    const x = await login('a@example.com');
    assert.match(x.r.set.join(), /Secure/i);
    assert.match(x.r.set.join(), /SameSite=Lax/i);
    const s = (await call('GET', '/api/signin', undefined, x.j)).j;
    assert.deepEqual([s.address, s.fixed], ['https://board.example.test', true]);
    assert.ok(s.stale >= 1, 'passkeys of the old address are counted');
    const o = (await call('POST', '/api/passkey/options', {})).j;
    assert.equal(o.rpId, 'board.example.test');
    assert.equal(
      (await call('GET', '/api/security', undefined, (await login('ula@example.com')).j)).s,
      401,
      'Ula still needs her second step',
    );
  },
);
await stop(srv);
srv = await start({ TRUST_PROXY: '' });
await check('a made-up proxy header does not get around the limit on guessing passwords', async () => {
  let last = 0,
    n = 0;
  for (; n < 14 && last !== 429; n++)
    last = (await call('POST', '/api/login', { email: 'ola@example.com', password: 'zgaduje-' + n })).s;
  assert.equal(last, 429);
  assert.equal(n, 11);
});
await check('without keys there is no Google anywhere', async () => {
  const m = (await call('GET', '/api/me')).j;
  assert.deepEqual([m.google], [undefined]);
  for (const p of ['google']) {
    assert.equal((await call('POST', `/api/oidc/${p}/start`, {}, new Jar())).s, 404);
    assert.equal((await call('GET', `/api/oidc/${p}/callback?code=x&state=y`)).to, '/?oidc=failed');
  }
  const x = await login('a@example.com');
  const s = (await call('GET', '/api/signin', undefined, x.j)).j;
  assert.deepEqual([s.google.set], [false]);
});
const noise = log.split('\n').filter((l) => /uncaught|unhandled|at .*\(.*:\d+:\d+\)/i.test(l));
await check('no uncaught errors in the server log', () => assert.deepEqual(noise.slice(0, 3), []));
console.log(bad.length ? `\n${bad.length} problem(s)` : '\nAll good.');
if (bad.length) {
  process.exitCode = 1;
  if (process.env.LOG) console.log(log.slice(-3000));
}
srv.kill();
fake.stop();
setTimeout(() => process.exit(), 200);
