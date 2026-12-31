// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Roles on the server: who may do what, that nobody climbs, that nobody touches the owner, stepping into a space, looking at the demo, and databases from before. The rules: docs/ROLES.md. */
import { spawn, type ChildProcess } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { portOf } from './ports';

const PORT = portOf(import.meta.url),
  EAR = portOf(import.meta.url, 1),
  B = `http://localhost:${PORT}`,
  PW = 'dlugie-haslo-1';
let log = '';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const start = async (dir: string, env: Record<string, string> = {}): Promise<ChildProcess> => {
  const p = spawn(process.execPath, ['--no-warnings', 'dist/server.mjs'], {
    env: {
      ...process.env,
      DATA_DIR: dir,
      PORT: String(PORT),
      SETUP_TOKEN: 't',
      BASE_URL: '',
      LINK_PREVIEWS: 'off',
      ...env,
    },
  });
  p.stderr!.on('data', (d) => (log += d));
  for (let i = 0; i < 200; i++) {
    if (
      await fetch(B + '/api/health').then(
        (r) => r.ok,
        () => false,
      )
    )
      return p;
    await sleep(60);
  }
  throw new Error('no server\n' + log);
};
const stop = (p: ChildProcess) =>
  new Promise<void>((done) => {
    p.once('exit', () => done());
    p.kill();
  });
const cli = (dir: string, ...a: string[]) =>
  new Promise<{ code: number | null; out: string }>((done) => {
    let out = '';
    const p = spawn(process.execPath, ['--no-warnings', 'dist/server.mjs', ...a], {
      env: { ...process.env, DATA_DIR: dir, PORT: String(PORT), BASE_URL: '' },
    });
    p.stdout!.on('data', (d) => (out += d));
    p.stderr!.on('data', (d) => (out += d));
    p.on('exit', (code) => done({ code, out }));
  });
const dbOf =
  (dir: string) =>
  <T = any>(q: string, ...a: any[]): T[] => {
    const db = new DatabaseSync(path.join(dir, 'board.db'));
    db.exec('PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON');
    try {
      const s = db.prepare(q);
      return /^\s*(select|pragma)/i.test(q) ? (s.all(...a) as T[]) : (s.run(...a), []);
    } finally {
      db.close();
    }
  };
const sha = (s: string) => createHash('sha256').update(s).digest('base64url'),
  rid = () => randomBytes(9).toString('base64url');
const bad: string[] = [];
const check = async (name: string, f: () => Promise<void> | void) => {
  try {
    await f();
    console.log('  ok  ' + name);
  } catch (e) {
    bad.push(name);
    console.log(`  BAD ${name}\n      ${(e as Error).stack!.split('\n').slice(0, 9).join('\n      ')}`);
  }
};
const call = async (m: string, p: string, b?: any, ck = '') => {
  const r = await fetch(B + p, {
    method: m,
    redirect: 'manual',
    headers: { ...(b !== undefined ? { 'content-type': 'application/json' } : {}), cookie: ck },
    body: b === undefined ? undefined : JSON.stringify(b),
  });
  const t = await r.text();
  let j: any = null;
  try {
    j = JSON.parse(t);
  } catch {
    /* text */
  }
  return {
    s: r.status,
    j,
    t,
    ck: r.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; '),
  };
};
interface Person {
  id: string;
  ck: string;
  email: string;
  name: string;
}

const data = mkdtempSync(path.join(tmpdir(), 'kbr-'));
let srv = await start(data, { DEMO: 'on' });
let sql = dbOf(data);
process.on('exit', () => srv.kill());
const session = (id: string) => {
  const t = rid() + rid();
  sql('INSERT INTO sessions(hash,user_id,expires,fresh) VALUES(?,?,?,?)', sha(t), id, Date.now() + 864e5, Date.now());
  return 'kb_session=' + t;
};
const mk = (name: string, email: string, role: string | null = null): Person => {
  const id = rid() + rid();
  sql(
    'INSERT INTO users(id,email,name,pass,admin,created,role) VALUES(?,?,?,?,0,?,?)',
    id,
    email,
    name,
    'x',
    Date.now(),
    role,
  );
  return { id, ck: session(id), email, name };
};
const ownCk = (
    await call('POST', '/api/setup', { token: 't', name: 'Szefowa', email: 'boss@example.com', password: PW })
  ).ck,
  own: Person = { id: sql('SELECT id FROM users')[0].id, ck: ownCk, email: 'boss@example.com', name: 'Szefowa' };
const PERMS = ['invite', 'help', 'remove', 'spaces', 'signin', 'extend', 'network', 'demo'] as const;
const me = async (p: Person) => (await call('GET', '/api/me', undefined, p.ck)).j.user;
const role = (of: Person, r: string | null, by = own) => call('POST', `/api/users/${of.id}/role`, { role: r }, by.ck);
const adam = mk('Adam Admin', 'adam@example.com', 'admin'),
  hela = mk('Hela Pomaga', 'hela@example.com', 'helper'),
  lena = mk('Lena Lider', 'lena@example.com'),
  olek = mk('Olek Zwykły', 'olek@example.com');
const board = async (title: string, who: Person, space?: string) => {
  const r = await call('POST', '/api/boards', { title, ...(space ? { space } : {}) }, who.ck);
  assert.equal(r.s, 200, r.t);
  return r.j.id as string;
};
const roleOn = async (who: Person, id: string) => {
  const r = await call('GET', '/api/boards/' + id, undefined, who.ck);
  return r.s === 200 ? (r.j.role as string) : null;
};
const heard: any[] = [];
const ear = http
  .createServer((q, r) => {
    let b = '';
    q.on('data', (d) => (b += d));
    q.on('end', () => {
      heard.push(b);
      r.end('{"data":[]}');
    });
  })
  .listen(EAR);

/** Every address that belongs to a permission, with a body the server accepts. The next check makes sure that none is missing here. */
const NOBODY = 'nieMaTakiego12345';
type Rule = [string, string, any, ...(typeof PERMS)[number][]];
const RULES: Rule[] = [
  ['GET', '/api/users', undefined, 'help', 'remove', 'spaces'],
  ['DELETE', '/api/users/:id', undefined, 'remove'],
  ['POST', '/api/users/:id/reset', undefined, 'help'],
  ['POST', '/api/users/:id/second-off', undefined, 'help'],
  ['POST', '/api/users/:id/signout', undefined, 'help'],
  ['GET', '/api/demo-accounts', undefined, 'demo'],
  ['GET', '/api/demo-accounts/:id/boards', undefined, 'demo'],
  ['DELETE', '/api/demo-accounts', undefined, 'demo'],
  ['DELETE', '/api/demo-accounts/:id', undefined, 'demo'],
  ['GET', '/api/invites', undefined, 'invite'],
  ['POST', '/api/invites', {}, 'invite'],
  ['PATCH', '/api/invites/:id', { name: 'Dla Oli' }, 'invite'],
  ['DELETE', '/api/invites/:id', undefined, 'invite'],
  ['GET', '/api/signin', undefined, 'signin'],
  ['POST', '/api/signin', {}, 'signin'],
  ['POST', '/api/plugins', {}, 'extend'],
  ['DELETE', '/api/plugins/:id', undefined, 'extend'],
  ['POST', '/api/lang', {}, 'extend'],
  ['DELETE', '/api/lang/:code', undefined, 'extend'],
  ['GET', '/api/spaces?all', undefined, 'spaces'],
];
const OWNER: [string, string, any][] = [
  ['POST', '/api/users/:id/role', { role: 'admin' }],
  ['POST', '/api/users/:id/owner', { email: 'olek@example.com', stay: true }],
  ['GET', '/api/roles', undefined],
  ['POST', '/api/roles', { name: 'Moja', perms: ['invite'] }],
  ['PATCH', '/api/roles/:id', { name: 'Moja', perms: [...PERMS] }],
  ['DELETE', '/api/roles/:id', undefined],
  ['POST', '/api/spaces/:id/enter', undefined],
];
const real = (p: string) => p.replace(/:\w+/, NOBODY);
/** Addresses for everybody, or checked by the rule for a board, a space, a visit of the demo or the local app. A new address has to be put here or above on purpose. */
const OPEN = new Set(
  `GET /api/health,GET /api/me,GET /api/lang,GET /api/lang/:code,GET /api/plugins,GET /api/spaces,GET /api/people,POST /api/spaces,GET /api/spaces/:id,PATCH /api/spaces/:id,DELETE /api/spaces/:id,POST /api/spaces/:id/seen,POST /api/spaces/:id/close,POST /api/spaces/:id/people,PATCH /api/spaces/:id/people/:uid,DELETE /api/spaces/:id/people/:uid`.split(
    ',',
  ),
);

try {
  await check('every address of the server is either on the list of permissions or known to need none', () => {
    const seen: string[] = [];
    for (const f of readdirSync('src/server'))
      for (const m of readFileSync('src/server/' + f, 'utf8').matchAll(
        /\bapp\.(get|post|patch|put|delete)\(\s*'(\/api\/[^']*)'/g,
      ))
        seen.push(`${m[1]!.toUpperCase()} ${m[2]}`);
    assert.ok(seen.length > 100, `${seen.length} addresses found`);
    const known = new Set([...RULES, ...OWNER].map(([m, p]) => `${m} ${p}`));
    const own_ =
      /^\w+ \/api\/(boards|providers|tokens|hooks|trash|oauth|demo|local|passkeys?|totp|identities|oidc|login|openrouter)(\/|$)|^\w+ \/api\/(in|setup|register|logout|account|reset|confirm|confirm\/options|security)$/;
    assert.deepEqual(
      seen.filter((x) => !known.has(x) && !OPEN.has(x) && !own_.test(x)),
      [],
      'addresses nobody has decided about',
    );
    for (const x of known) assert.ok(seen.includes(x) || x === 'GET /api/spaces?all', `${x} is gone from the server`);
  });

  const only: Record<string, ReturnType<typeof mk>> = {};
  await check('each permission opens its own addresses and no others', async () => {
    for (const p of PERMS) {
      const made = await call('POST', '/api/roles', { name: 'Tylko ' + p, perms: [p] }, own.ck);
      assert.equal(made.s, 200, made.t);
      const who = mk('Osoba ' + p, p + '@example.com');
      only[p] = who;
      assert.equal((await role(who, made.j.id)).s, 200);
      assert.deepEqual((await me(who)).can, [p]);
      for (const [m, u, b, ...need] of RULES) {
        const r = await call(m, real(u), b, who.ck);
        if (need.includes(p)) assert.ok(r.s !== 403 && r.s !== 401, `${p}: ${m} ${u} answered ${r.s} ${r.t}`);
        else
          assert.ok(r.s === 403 && ['admin', 'role'].includes(r.j.error), `${p} got through ${m} ${u}: ${r.s} ${r.t}`);
      }
      for (const [m, u, b] of OWNER) {
        const r = await call(m, real(u), b, who.ck);
        assert.deepEqual([r.s, r.j.error], [403, 'owner_only'], `${p}: ${m} ${u}`);
      }
    }
    for (const who of [olek, adam])
      for (const [m, u, b, ...need] of RULES) {
        const r = await call(m, real(u), b, who.ck);
        assert.equal(r.s === 403, who === olek, `${who.name} ${need}: ${m} ${u} ${r.s}`);
      }
    for (const [m, u, b] of OWNER) {
      assert.equal((await call(m, real(u), b, adam.ck)).j.error, 'owner_only', `an administrator: ${m} ${u}`);
      assert.equal((await call(m, real(u), b)).s, 401);
    }
  });

  await check('nobody touches the owner, and people with a role do not touch each other', async () => {
    const acts: [string, string][] = [
      ['DELETE', ''],
      ['POST', '/reset'],
      ['POST', '/second-off'],
      ['POST', '/signout'],
    ];
    for (const by of [adam, hela])
      for (const [m, p] of acts) {
        if (by === hela && !p) continue;
        assert.equal((await call(m, `/api/users/${own.id}${p}`, undefined, by.ck)).j.error, 'owner_safe', by.name + p);
        assert.equal(
          (await call(m, `/api/users/${by === adam ? hela.id : adam.id}${p}`, undefined, by.ck)).j.error,
          'higher',
          by.name + p,
        );
      }
    sql(
      "INSERT INTO users(id,email,name,pass,admin,created) VALUES('dm1','dm1@demo.invalid','Demo','',0,?)",
      Date.now(),
    );
    for (const by of [adam, own])
      for (const p of ['/reset', '/second-off', '/signout'])
        assert.equal(
          (await call('POST', '/api/users/dm1' + p, undefined, by.ck)).s,
          404,
          'no way into the account of a demo visitor: ' + p,
        );
    sql("DELETE FROM users WHERE id='dm1'");
    for (const by of [adam, hela, olek])
      for (const r of ['admin', null])
        for (const x of [by, own, lena])
          assert.equal((await role(x, r, by)).s, 403, `${by.name} gives ${r} to ${x.name}`);
    assert.equal((await call('GET', '/api/me', undefined, own.ck)).j.user.owner, true);
    assert.equal(sql('SELECT count(*) n FROM resets')[0].n, 0);
    for (const [m, p] of acts.slice(1))
      assert.equal((await call(m, `/api/users/${olek.id}${p}`, undefined, hela.ck)).s, 200, p);
    olek.ck = session(olek.id);
    assert.equal((await role(own, 'helper')).j.error, 'self');
    assert.equal((await call('DELETE', '/api/users/' + own.id, undefined, own.ck)).j.error, 'self');
    assert.throws(
      () => sql('UPDATE users SET owner=1 WHERE id=?', olek.id),
      /UNIQUE/,
      'the database itself refuses a second owner',
    );
  });

  await check('a role can be changed and taken away, and that counts at once', async () => {
    const r = (await call('POST', '/api/roles', { name: 'Zaprasza', perms: ['invite'] }, own.ck)).j.id;
    await role(olek, r);
    assert.equal((await call('GET', '/api/invites', undefined, olek.ck)).s, 200);
    assert.equal(
      (await call('POST', '/api/roles', { name: ' zaprasza ', perms: ['invite'] }, own.ck)).j.error,
      'role_name',
    );
    for (const b of [
      { name: 'X', perms: [] },
      { name: 'X', perms: ['roles'] },
      { name: '', perms: ['invite'] },
    ])
      assert.equal((await call('POST', '/api/roles', b, own.ck)).s, 400);
    await call('PATCH', '/api/roles/' + r, { name: 'Wtyczki', perms: ['extend'] }, own.ck);
    assert.equal((await call('GET', '/api/invites', undefined, olek.ck)).s, 403);
    assert.deepEqual((await me(olek)).can, ['extend']);
    const l = (await call('GET', '/api/users', undefined, own.ck)).j.find((u: any) => u.id === olek.id);
    assert.deepEqual([l.role, l.roleName, l.owner], [r, 'Wtyczki', false]);
    for (const id of ['admin', 'helper'])
      assert.ok(
        (await call('DELETE', '/api/roles/' + id, undefined, own.ck)).s === 404 &&
          (await call('PATCH', '/api/roles/' + id, { name: 'A', perms: ['invite'] }, own.ck)).s === 404,
        'ready roles stay as they are',
      );
    assert.equal((await call('DELETE', '/api/roles/' + r, undefined, own.ck)).s, 200);
    assert.deepEqual([(await me(olek)).can, sql('SELECT role FROM users WHERE id=?', olek.id)[0].role], [[], null]);
    assert.equal((await role(olek, 'nieMa')).s, 404);
    assert.equal((await role(olek, '__proto__')).s, 404);
  });

  await check('without a fresh proof of identity nothing about roles changes', async () => {
    sql('UPDATE sessions SET fresh=1 WHERE user_id=?', own.id);
    for (const [m, u, b] of OWNER)
      if (m !== 'GET') {
        const r = await call(m, u.replace(':id', olek.id), b, own.ck);
        assert.equal(r.j.error, 'fresh', `${m} ${u}`);
      }
    sql('UPDATE sessions SET fresh=? WHERE user_id=?', Date.now(), own.id);
  });

  await check(
    'boards of a deleted account go to the owner of the server, not to the helper who deleted it',
    async () => {
      const x = mk('Ela Odchodzi', 'ela@example.com'),
        id = await board('Prywatna Eli', x);
      assert.equal((await call('DELETE', '/api/users/' + x.id, undefined, adam.ck)).s, 200);
      assert.equal(await roleOn(adam, id), null);
      assert.equal(await roleOn(own, id), 'owner');
    },
  );

  let sp = '',
    b1 = '';
  await check('a helper looks after spaces but finds no way to their boards', async () => {
    sp = (await call('POST', '/api/spaces', { name: 'Zespół Leny' }, lena.ck)).j.id;
    b1 = await board('Plany zespołu', lena, sp);
    assert.ok((await call('GET', '/api/spaces?all', undefined, hela.ck)).j.some((s: any) => s.id === sp));
    // who is in which space is told on the list of people only to those who look after spaces
    const told = async (ck: string) =>
      (await call('GET', '/api/users', undefined, ck)).j.find((u: any) => u.email === lena.email).spaces;
    assert.equal(await told(own.ck), 'Zespół Leny');
    assert.equal(await told(only.spaces.ck), 'Zespół Leny');
    for (const p of ['help', 'remove']) assert.equal(await told(only[p].ck), undefined, p);
    assert.equal(
      (await call('POST', `/api/spaces/${sp}/people`, { emails: [hela.email] }, hela.ck)).j.error,
      'ask_lead',
    );
    const empty = (await call('POST', '/api/spaces', { name: 'Pusta', leads: [] }, hela.ck)).j.id,
      mine = (await call('POST', '/api/spaces', { name: 'Heli' }, hela.ck)).j.id;
    for (const b of [
      { to: 'person', id: hela.id },
      { to: 'space', id: mine },
    ])
      assert.equal((await call('POST', `/api/spaces/${sp}/close`, b, hela.ck)).j.error, 'peek');
    // the way round: into an empty space without a lead, and then in
    assert.equal(
      (await call('POST', `/api/spaces/${empty}/people`, { emails: [hela.email] }, hela.ck)).j.error,
      'ask_lead',
      'also when the space has no lead',
    );
    assert.equal((await call('POST', `/api/spaces/${sp}/people`, { emails: [olek.email] }, hela.ck)).j.added, 1);
    assert.equal((await call('POST', `/api/spaces/${sp}/people`, { emails: [olek.email] }, hela.ck)).j.added, 0);
    assert.equal(await roleOn(hela, b1), null);
    await call('POST', `/api/spaces/${sp}/people`, { emails: [hela.email] }, lena.ck);
    assert.equal(await roleOn(hela, b1), 'edit');
    assert.equal(
      (await call('PATCH', `/api/spaces/${sp}/people/${hela.id}`, { lead: true }, hela.ck)).j.error,
      'ask_lead',
      'a member does not make themself a lead',
    );
    assert.equal(
      (await call('POST', `/api/spaces/${sp}/people`, { emails: [hela.email], lead: true }, hela.ck)).j.error,
      'ask_lead',
    );
    await call('DELETE', `/api/spaces/${sp}/people/${hela.id}`, undefined, lena.ck);
    const inv = mk('Iga Zaprasza', 'iga@example.com');
    await role(
      inv,
      (await call('GET', '/api/roles', undefined, own.ck)).j.find((r: any) => r.name === 'Tylko invite').id,
    );
    assert.equal(
      (await call('POST', '/api/invites', { spaces: [sp] }, inv.ck)).j.error,
      'no_space',
      'an invitation is no way into a space either',
    );
    assert.equal((await call('POST', '/api/invites', { spaces: [sp] }, hela.ck)).s, 200);
    assert.deepEqual(
      (await call('GET', '/api/invites', undefined, inv.ck)).j.at(-1).spaces,
      [],
      'and does not name it',
    );
  });

  await check(
    'the owner steps into a space: seen by its people, out of reach of their own agents, and out again',
    async () => {
      const lone = (await call('POST', '/api/tokens', { name: 'Robot', level: 'write' }, own.ck)).j.token;
      const v1 = async (p: string) => {
        const r = await fetch(B + '/api/v1' + p, { headers: { authorization: 'Bearer ' + lone } });
        return { s: r.status, t: await r.text() };
      };
      assert.equal(await roleOn(own, b1), null, 'not before');
      assert.ok(!(await call('GET', '/api/boards', undefined, own.ck)).j.some((b: any) => b.id === b1));
      assert.equal((await call('POST', `/api/spaces/${sp}/enter`, undefined, own.ck)).s, 200);
      assert.equal(await roleOn(own, b1), 'owner');
      assert.ok(
        (await call('GET', '/api/boards', undefined, own.ck)).j.some((b: any) => b.id === b1 && b.space === sp),
      );
      const ppl = (await call('GET', '/api/spaces/' + sp, undefined, olek.ck)).j.people;
      assert.equal(ppl.find((p: any) => p.id === own.id)?.support, true, 'everybody in the space sees it');
      assert.equal((await v1('/boards/' + b1)).s, 404);
      for (const p of ['/boards', '/spaces']) assert.ok(!/Plany zespołu|Zespół Leny/.test((await v1(p)).t), p);
      assert.equal(
        (await call('DELETE', `/api/spaces/${sp}/people/${lena.id}`, undefined, lena.ck)).j.error,
        'last_lead',
        'somebody who only helps does not count as a lead',
      );
      assert.equal(
        (await call('PATCH', `/api/spaces/${sp}/people/${own.id}`, { lead: false }, lena.ck)).j.error,
        'owner_safe',
      );
      assert.equal((await call('DELETE', `/api/spaces/${sp}/people/${own.id}`, undefined, own.ck)).s, 200);
      assert.equal(await roleOn(own, b1), null);
      for (const p of [adam, lena])
        assert.equal((await call('POST', `/api/spaces/${sp}/enter`, undefined, p.ck)).j.error, 'owner_only');
      assert.equal((await call('POST', `/api/spaces/${NOBODY}/enter`, undefined, own.ck)).s, 404);
    },
  );

  await check('sharing with people of a space never shows less than they really have', async () => {
    const add = (r: string) => call('POST', `/api/boards/${b1}/members`, { email: olek.email, role: r }, lena.ck),
      shown = async () =>
        (await call('GET', `/api/boards/${b1}/share`, undefined, lena.ck)).j.members.find((m: any) => m.id === olek.id)
          ?.role;
    assert.equal((await add('view')).j.error, 'space_has');
    assert.equal(await shown(), undefined);
    assert.equal((await add('owner')).s, 200);
    assert.equal(await shown(), 'owner');
    assert.equal((await add('view')).s, 200);
    assert.equal(await shown(), undefined);
    assert.equal(await roleOn(olek, b1), 'edit');
    await call('POST', `/api/boards/${b1}/space`, { role: 'view' }, lena.ck);
    assert.equal(await roleOn(olek, b1), 'view');
    assert.equal((await add('edit')).s, 200);
    assert.equal(await shown(), 'edit');
    assert.equal(await roleOn(olek, b1), 'edit');
    const two = (await call('POST', '/api/spaces', { name: 'Druga Leny' }, lena.ck)).j.id;
    await call('POST', `/api/boards/${b1}/space`, { space: two }, lena.ck);
    assert.equal(
      sql('SELECT space_role r FROM boards WHERE id=?', b1)[0].r,
      'view',
      'moving a board on does not open it wider',
    );
  });

  await check('an AI key and a webhook inside the network work only as long as their owner may add them', async () => {
    const url = `http://localhost:${EAR}/v1`;
    const mkp = (p: Person, shared = false) =>
      call(
        'POST',
        '/api/providers',
        { kind: 'openai', base_url: url, model: 'm', label: 'Lokalny', key: 'k', shared },
        p.ck,
      );
    assert.equal((await mkp(olek)).j.error, 'url_admin_only');
    assert.equal((await mkp(hela)).j.error, 'url_admin_only');
    const id = (await mkp(adam, true)).j.id;
    assert.ok(id);
    const sees = async (p: Person) =>
      (await call('GET', '/api/providers', undefined, p.ck)).j.some((x: any) => x.id === id);
    assert.equal(await sees(olek), true);
    await role(adam, 'helper');
    assert.equal(await sees(olek), false);
    assert.equal(await sees(adam), false);
    const n = heard.length;
    assert.equal((await call('POST', '/api/providers/models', { id }, adam.ck)).j.error, 'url_admin_only');
    assert.equal(heard.length, n, 'nothing was sent');
    await role(adam, 'admin');
    assert.equal(await sees(olek), true);
  });

  await check(
    'whoever looks after the demo looks at a board of a visitor, changes nothing, takes nothing, and is seen',
    async () => {
      const ck = (await call('POST', '/api/demo', { lang: 'pl' })).ck,
        guest = { id: '', ck, email: '', name: '' };
      guest.id = (await me(guest)).id;
      const id = await board('Tablica gościa', guest);
      for (const p of [olek, hela]) {
        assert.equal(await roleOn(p, id), null, p.name);
        assert.equal((await call('GET', `/api/demo-accounts/${guest.id}/boards`, undefined, p.ck)).s, 403);
      }
      for (const p of [own, adam]) {
        assert.ok(
          (await call('GET', `/api/demo-accounts/${guest.id}/boards`, undefined, p.ck)).j.some((b: any) => b.id === id),
        );
        assert.equal(await roleOn(p, id), 'view');
        assert.ok(
          !(await call('GET', '/api/boards', undefined, p.ck)).j.some((b: any) => b.id === id),
          'not on their own list',
        );
      }
      for (const [m, p, b] of [
        ['PATCH', '', { title: 'Moja' }],
        ['DELETE', ''],
        ['POST', '/copy', { title: 'Kopia' }],
        ['POST', '/links', { role: 'view', on: true }],
        ['POST', '/ai', { provider: 'x', messages: [] }],
      ] as [string, string, any?][])
        assert.equal((await call(m, `/api/boards/${id}${p}`, b, own.ck)).s, 403, m + p);
      assert.equal(sql('SELECT count(*) n FROM boards WHERE title=?', 'Kopia')[0].n, 0);
      const t = (await call('POST', '/api/tokens', { name: 'R', level: 'read' }, own.ck)).j.token;
      assert.equal(
        (await fetch(`${B}/api/v1/boards/${id}`, { headers: { authorization: 'Bearer ' + t } })).status,
        404,
        'an agent does not follow',
      );
      assert.deepEqual(
        (await call('GET', `/api/demo-accounts/${olek.id}/boards`, undefined, own.ck)).j,
        [],
        'the address shows boards of the demo only',
      );
      assert.equal(await roleOn(own, await board('Prywatna Olka', olek)), null);
      const code = await new Promise<number>((done) => {
        const w = new WebSocket(`ws://localhost:${PORT}/ws/${id}`, { headers: { cookie: adam.ck } });
        w.on('open', () => void role(adam, null));
        w.on('close', (c) => done(c));
        setTimeout(() => done(0), 5000);
      });
      assert.equal(code, 4403, 'the open board closes when the role goes');
      await role(adam, 'admin');
    },
  );

  await check(
    'handing the server over: only with the right address, to somebody who can sign in, and the old owner is out of the spaces they stepped into',
    async () => {
      await call('POST', `/api/spaces/${sp}/enter`, undefined, own.ck);
      const give = (x: Person, b: any) => call('POST', `/api/users/${x.id}/owner`, b, own.ck);
      assert.equal((await give(lena, { email: 'olek@example.com', stay: true })).j.error, 'not_same');
      sql("UPDATE users SET pass='' WHERE id=?", olek.id);
      assert.equal((await give(olek, { email: olek.email, stay: true })).j.error, 'no_way_in');
      assert.equal((await give(lena, { email: 'Lena@Example.com', stay: true })).s, 200);
      assert.deepEqual(
        sql('SELECT id,admin,role FROM users WHERE owner=1').map((r) => ({ ...r })),
        [{ id: lena.id, admin: 1, role: null }],
      );
      assert.equal((await me(own)).owner, false);
      assert.equal(sql('SELECT role FROM users WHERE id=?', own.id)[0].role, 'admin');
      assert.equal(sql('SELECT count(*) n FROM space_members WHERE user_id=?', own.id)[0].n, 0);
      assert.equal((await call('POST', '/api/roles', { name: 'A', perms: ['invite'] }, own.ck)).j.error, 'owner_only');
      assert.equal((await call('DELETE', '/api/users/' + lena.id, undefined, own.ck)).j.error, 'owner_safe');
      await stop(srv);
      assert.equal((await cli(data, 'set-owner', 'nikt@example.com')).code, 1);
      const r = await cli(data, 'set-owner', own.email);
      assert.equal(r.code, 0, r.out);
      srv = await start(data, { DEMO: 'on' });
      assert.equal((await me(own)).owner, true);
      assert.equal((await call('GET', '/api/me', undefined, lena.ck)).j.user, null, 'the one before is signed out');
      assert.equal(sql('SELECT count(*) n FROM users WHERE owner=1')[0].n, 1);
    },
  );

  await check(
    'a database from before the roles: the oldest administrator owns the server, the others keep a role, and going back gives nobody more',
    async () => {
      await stop(srv);
      const d = mkdtempSync(path.join(tmpdir(), 'kbr0-'));
      const db = new DatabaseSync(path.join(d, 'board.db'));
      db.exec(
        'CREATE TABLE users(id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, pass TEXT NOT NULL, admin INT NOT NULL DEFAULT 0, created INT NOT NULL)',
      );
      for (const [id, a, t] of [
        ['u-late', 1, 300],
        ['u-first', 1, 100],
        ['u-older-plain', 0, 50],
        ['u-mid', 1, 200],
      ] as const)
        db.prepare('INSERT INTO users VALUES(?,?,?,?,?,?)').run(id, id + '@example.com', id, 'x', a, t);
      db.close();
      sql = dbOf(d);
      srv = await start(d);
      const rows = () => sql('SELECT id,admin,owner,role FROM users ORDER BY created').map((r) => ({ ...r }));
      const want = [
        { id: 'u-older-plain', admin: 0, owner: 0, role: null },
        { id: 'u-first', admin: 1, owner: 1, role: null },
        { id: 'u-mid', admin: 0, owner: 0, role: 'admin' },
        { id: 'u-late', admin: 0, owner: 0, role: 'admin' },
      ];
      assert.deepEqual(rows(), want);
      await stop(srv);
      srv = await start(d);
      assert.deepEqual(rows(), want, 'a second start changes nothing');
      // an older version ran in between and made somebody an administrator, and took it from the owner
      await stop(srv);
      sql("UPDATE users SET admin=1 WHERE id='u-older-plain'");
      sql("UPDATE users SET admin=0 WHERE id='u-first'");
      srv = await start(d);
      assert.deepEqual(
        sql('SELECT id FROM users WHERE owner=1 AND admin=1').map((r) => r.id),
        ['u-first'],
      );
      assert.equal(sql("SELECT role FROM users WHERE id='u-older-plain'")[0].role, 'admin');
      assert.equal(sql('SELECT count(*) n FROM users WHERE admin=1')[0].n, 1);
    },
  );
  assert.ok(!/TypeError|SQLITE|Error:/.test(log), 'errors in the server log:\n' + log.slice(0, 1500));
} finally {
  ear.close();
  await stop(srv);
}
if (bad.length) {
  console.log(`\n${bad.length} failed`);
  process.exit(1);
}
console.log('\nroles: all good');
process.exit(0);
