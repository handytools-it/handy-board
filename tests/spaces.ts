// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Spaces: who sees which board, what leaks to people outside, what stays behind when somebody leaves, races, old databases, demo and the local app. The rules: docs/SPACES.md. */
import { spawn, type ChildProcess } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import * as Y from 'yjs';
import * as sync from 'y-protocols/sync';
import * as enc from 'lib0/encoding';
import * as dec from 'lib0/decoding';
import { portOf } from './ports';

const PORT = portOf(import.meta.url),
  EAR = portOf(import.meta.url, 4),
  B = `http://localhost:${PORT}`;
let log = '';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async <T>(what: string, f: () => T | Promise<T>, ms = 8000): Promise<T> => {
  for (const t = Date.now(); Date.now() - t < ms; await sleep(60)) {
    const v = await f();
    if (v) return v;
  }
  throw new Error('waited in vain for ' + what);
};
const start = async (
  dir: string,
  port: number,
  env: Record<string, string> = {},
  args: string[] = [],
): Promise<ChildProcess> => {
  // a server left behind by an earlier run would answer in place of the new one, and the checks would talk to a stranger
  if (
    await fetch(`http://localhost:${port}/api/health`).then(
      () => true,
      () => false,
    )
  )
    throw new Error(`something already answers on port ${port}: a server left behind by an earlier run?`);
  const p = spawn(process.execPath, ['--no-warnings', 'dist/server.mjs', ...args], {
    env: {
      ...process.env,
      DATA_DIR: dir,
      PORT: String(port),
      SETUP_TOKEN: 't',
      BASE_URL: '',
      LINK_PREVIEWS: 'off',
      AGENT_WAIT_MS: '60000',
      ...env,
    },
  });
  p.stderr!.on('data', (d) => (log += d));
  p.stdout!.on('data', (d) => (log += d));
  await until(
    'the server on ' + port,
    () =>
      fetch(`http://localhost:${port}/api/health`).then(
        (r) => r.ok,
        () => false,
      ),
    15000,
  );
  return p;
};
const stop = (p: ChildProcess) =>
  new Promise<void>((done) => {
    p.once('exit', () => done());
    p.kill();
  });
const dirOf = (n: string) => mkdtempSync(path.join(tmpdir(), n));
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
const sha = (s: string) => createHash('sha256').update(s).digest('base64url');
const rid = () => randomBytes(9).toString('base64url');
const bad: string[] = [];
const check = async (name: string, f: () => Promise<void> | void) => {
  try {
    await f();
    console.log('  ok  ' + name);
  } catch (e) {
    bad.push(name);
    console.log(`  BAD ${name}\n      ${(e as Error).message.split('\n').slice(0, 8).join('\n      ')}`);
  }
};
const caller =
  (base: string) =>
  async (m: string, p: string, b?: any, ck = '', h: Record<string, string> = {}) => {
    const r = await fetch(base + p, {
      method: m,
      redirect: 'manual',
      headers: {
        ...(b !== undefined && !(b instanceof Uint8Array) ? { 'content-type': 'application/json' } : {}),
        cookie: ck,
        ...h,
      },
      body: b === undefined ? undefined : b instanceof Uint8Array ? (b as any) : JSON.stringify(b),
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
/** An account written straight into the database, with a session. Signing up is slowed down per address, and these tests need many people. */
const maker =
  (sql: ReturnType<typeof dbOf>) =>
  (name: string, email: string, admin = 0): Person => {
    const id = rid() + rid(),
      t = rid() + rid();
    sql(
      'INSERT INTO users(id,email,name,pass,role,created) VALUES(?,?,?,?,?,?)',
      id,
      email,
      name,
      '',
      admin ? 'admin' : null,
      Date.now(),
    );
    sql('INSERT INTO sessions(hash,user_id,expires,fresh) VALUES(?,?,?,?)', sha(t), id, Date.now() + 864e5, Date.now());
    return { id, ck: 'kb_session=' + t, email, name };
  };

const data = dirOf('kbs-');
let srv = await start(data, PORT);
const sql = dbOf(data),
  call = caller(B),
  mk = maker(sql);
// Agents of people who do not manage a board need the owner's yes (who-can.ts tries that). Here every new board has it, so these tests see what the space alone gives and takes
sql('CREATE TRIGGER yes AFTER INSERT ON boards BEGIN UPDATE boards SET agents=1 WHERE id=new.id; END');
// `chief` owns the server, `own` is an administrator: a person with a role, who looks after all spaces from outside
const chiefCk = (
  await call('POST', '/api/setup', {
    token: 't',
    name: 'Szefowa Ewa',
    email: 'ewa.szefowa@example.com',
    password: 'dlugie-haslo-1',
  })
).ck;
const chief: Person = {
  id: sql('SELECT id FROM users')[0].id,
  ck: chiefCk,
  email: 'ewa.szefowa@example.com',
  name: 'Szefowa Ewa',
};
const own = mk('Szef Adam', 'adam@example.com', 1);
const lena = mk('Lena Lider', 'lena@example.com'),
  marek = mk('Marek Nowy', 'marek@example.com'),
  sara = mk('Sara Druga', 'sara@example.com'),
  olek = mk('Olek Obcy', 'olek@example.com'),
  kasia = mk('Kasia Konsultantka', 'kasia@example.com');
const board = async (title: string, who: Person, space?: string) => {
  const r = await call('POST', '/api/boards', { title, ...(space ? { space } : {}) }, who.ck);
  assert.equal(r.s, 200, `${title}: ${r.t}`);
  return r.j.id as string;
};
const list = async (who: Person) => (await call('GET', '/api/boards', undefined, who.ck)).j as any[];
const on = async (who: Person, id: string) => (await list(who)).find((b) => b.id === id);
const role = async (who: Person, id: string, extra = '') => {
  const r = await call('GET', '/api/boards/' + id, undefined, who.ck + extra);
  return r.s === 200 ? (r.j.role as string) : null;
};
const token = async (who: Person, level = 'write', b?: string) => {
  const r = await call('POST', '/api/tokens', { name: 'Robot', level, board: b }, who.ck);
  assert.ok(r.j?.token, r.t);
  return r.j.token as string;
};
const v1 = async (m: string, p: string, t: string, b?: any) => {
  const r = await fetch(`${B}/api/v1${p}`, {
    method: m,
    headers: { authorization: 'Bearer ' + t, ...(b !== undefined ? { 'content-type': 'application/json' } : {}) },
    body: b === undefined ? undefined : JSON.stringify(b),
  });
  return { s: r.status, j: (await r.json().catch(() => null)) as any };
};
const conn = (ck: string, id: string) =>
  new Promise<{ ws: WebSocket; doc: Y.Doc; code: () => number; send(u: Uint8Array): void }>((res, rej) => {
    const ws = new WebSocket(`ws://localhost:${PORT}/ws/${id}`, { headers: { cookie: ck } });
    ws.binaryType = 'arraybuffer';
    const doc = new Y.Doc();
    let code = 0;
    ws.on('close', (c) => (code = c));
    ws.on('error', rej);
    ws.on('message', (m: ArrayBuffer) => {
      const d = dec.createDecoder(new Uint8Array(m));
      if (dec.readVarUint(d) === 0) {
        const e = enc.createEncoder();
        enc.writeVarUint(e, 0);
        sync.readSyncMessage(d, e, doc, 'net');
        if (enc.length(e) > 1) ws.send(enc.toUint8Array(e));
      }
    });
    ws.on('open', () => {
      const e = enc.createEncoder();
      enc.writeVarUint(e, 0);
      sync.writeSyncStep1(e, doc);
      ws.send(enc.toUint8Array(e));
      setTimeout(() => res({ ws, doc, code: () => code, send: (u) => ws.send(u) }), 250);
    });
  });
const push = (c: Awaited<ReturnType<typeof conn>>, f: () => void) => {
  const sv = Y.encodeStateVector(c.doc);
  c.doc.transact(f);
  const e = enc.createEncoder();
  enc.writeVarUint(e, 0);
  sync.writeUpdate(e, Y.encodeStateAsUpdate(c.doc, sv));
  c.send(enc.toUint8Array(e));
};
const raw = (d: Y.Doc, i: string, o: any) => {
  const m = new Y.Map();
  for (const k in o) m.set(k, o[k]);
  d.getMap('els').set(i, m);
};
const opens = (ck: string, id: string) =>
  new Promise<boolean>((yes) => {
    const w = new WebSocket(`ws://localhost:${PORT}/ws/${id}`, { headers: { cookie: ck } });
    w.on('open', () => {
      w.close();
      yes(true);
    });
    w.on('error', () => yes(false));
  });
/** Every way to read a board. Each has to refuse. */
const shut = async (who: Person, id: string, extra = '', file?: string) => {
  for (const [m, p, b] of [
    ['GET', `/api/boards/${id}`],
    ['GET', `/api/boards/${id}/share`],
    ['GET', `/api/boards/${id}/thumb`],
    ['GET', `/api/boards/${id}/face`],
    ['GET', `/api/boards/${id}/export/json`],
    ['GET', `/api/boards/${id}/export/md`],
    ['GET', `/api/boards/${id}/export/svg`],
    ['GET', `/api/boards/${id}/history`],
    ['GET', `/api/boards/${id}/talk`],
    ['GET', `/api/boards/${id}/agents`],
    ['GET', `/api/boards/${id}/vote`],
    ['POST', `/api/boards/${id}/copy`, { title: 'Kopia' }],
    ['POST', `/api/boards/${id}/comments`, { x: 1, y: 1, text: 'hej' }],
    ['PATCH', `/api/boards/${id}`, { title: 'Moja' }],
    ['DELETE', `/api/boards/${id}`],
    ['POST', `/api/boards/${id}/space`, { role: 'edit' }],
    ['POST', `/api/boards/${id}/links`, { role: 'view', on: true }],
    ...(file ? [['GET', file]] : []),
  ] as [string, string, any?][]) {
    const r = await call(m, p, b, who.ck + extra);
    assert.ok(r.s === 401 || r.s === 403 || r.s === 404, `${who.name}: ${m} ${p} answered ${r.s}`);
  }
  assert.equal(await opens(who.ck + extra, id), false, `${who.name}: the live connection opened`);
  assert.equal(await on(who, id), undefined, `${who.name}: the board is on the list`);
};
const png = Uint8Array.from(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
  ),
);
// One address on this computer hears webhooks, and plays a model that never answers
const heard: any[] = [];
const hung: http.ServerResponse[] = [];
const ear = http
  .createServer((q, r) => {
    let b = '';
    q.on('data', (d) => (b += d));
    q.on('end', () => {
      if (q.url!.startsWith('/v1')) {
        hung.push(r);
        return;
      }
      heard.push(JSON.parse(b));
      r.end();
    });
  })
  .listen(EAR);
const extra: ChildProcess[] = [];
process.on('exit', () => {
  srv.kill();
  for (const p of extra) p.kill();
});

let A = '',
  A2 = '',
  s1 = '',
  s2 = '',
  file = '';
try {
  await check(
    'an administrator makes a space for others, names are not doubled, and a space is nobody who could sign in',
    async () => {
      assert.equal((await call('POST', '/api/spaces', { name: 'Dział Agile', leads: [lena.email] }, lena.ck)).s, 403);
      assert.equal((await call('POST', '/api/spaces', { name: 'Dział Agile' })).s, 401);
      assert.equal(
        (await call('POST', '/api/spaces', { name: 'Dział Agile', leads: ['nikt@example.com'] }, own.ck)).j.error,
        'no_user',
      );
      assert.equal(sql('SELECT count(*) n FROM spaces')[0].n, 0, 'nothing is half made');
      const r = await call('POST', '/api/spaces', { name: 'Dział Agile', leads: [lena.email] }, own.ck);
      assert.equal(r.s, 200, r.t);
      A = r.j.id;
      const twice = await call('POST', '/api/spaces', { name: ' dział agile ' }, lena.ck);
      assert.equal(twice.s, 409);
      assert.equal(twice.j.error, 'space_name');
      const row = sql('SELECT email,pass,admin FROM users WHERE id=?', A)[0];
      assert.match(row.email, /@space\.invalid$/);
      assert.equal(row.pass, '');
      assert.equal(row.admin, 0);
      for (const password of ['', 'dlugie-haslo-1'])
        assert.ok((await call('POST', '/api/login', { email: row.email, password })).s >= 400);
      assert.ok(
        !(await call('GET', '/api/users', undefined, own.ck)).j.some((u: any) => u.id === A),
        'a space is not on the list of people',
      );
      for (const p of [`/api/users/${A}`, `/api/users/${A}/reset`, `/api/users/${A}/role`])
        assert.ok((await call(p.endsWith(A) ? 'DELETE' : 'POST', p, { role: 'admin' }, own.ck)).s >= 400, p);
      assert.equal(sql('SELECT count(*) n FROM spaces')[0].n, 1);
      assert.equal(sql('SELECT admin FROM users WHERE id=?', A)[0].admin, 0);
      assert.equal(sql('SELECT count(*) n FROM resets WHERE user_id=?', A)[0].n, 0);
      const inv = (await call('POST', '/api/invites', {}, own.ck)).j.path.split('#')[1];
      assert.ok(
        (
          await call('POST', '/api/register', {
            token: inv,
            name: 'Zły',
            email: 'ktos@space.invalid',
            password: 'dlugie-haslo-9',
          })
        ).s >= 400,
        'nobody takes an address of a space',
      );
      const mine = await board('Prywatna Leny', lena);
      assert.equal(
        (await call('POST', `/api/boards/${mine}/members`, { email: row.email, role: 'edit' }, lena.ck)).j.error,
        'no_user',
      );
      assert.equal((await call('POST', `/api/spaces/${A}/people`, { emails: [row.email] }, lena.ck)).j.added, 0);
    },
  );

  await check(
    'suggestions: only people one already has to do with, addresses only where they are seen anyway, and an id from elsewhere is no way in',
    async () => {
      const find = async (who: Person, q: string, not = '') =>
        (await call('GET', `/api/people?q=${encodeURIComponent(q)}${not ? '&not=' + not : ''}`, undefined, who.ck))
          .j as { people: any[]; mail?: boolean; in?: boolean };
      const names = async (who: Person, q: string, not = '') => (await find(who, q, not)).people.map((x) => x.name);
      assert.equal((await call('GET', '/api/people?q=')).s, 401);
      assert.deepEqual(await names(olek, ''), [], 'somebody new finds nobody');
      assert.deepEqual(await names(olek, 'example.com'), []);
      assert.deepEqual(await names(olek, 'mar'), []);
      assert.equal((await find(olek, 'marek@example.com')).mail, true);
      assert.equal((await find(olek, 'nikt@example.com')).mail, false);
      assert.deepEqual(
        (await find(olek, 'marek@example.com')).people,
        [],
        'a whole address says only that there is an account',
      );
      assert.equal((await find(olek, `${A}@space.invalid`)).mail, false, 'a space is nobody');
      assert.ok((await names(own, '')).length >= 6, 'who sees all accounts finds all');
      assert.deepEqual(await names(own, 'NOWY'), ['Marek Nowy']);
      assert.ok(!(await find(own, '')).people.some((x) => x.email?.endsWith('.invalid')));
      const s = (await call('POST', '/api/spaces', { name: 'Podpowiedzi' }, lena.ck)).j.id;
      const no = await call('POST', `/api/spaces/${s}/people`, { ids: [olek.id] }, lena.ck);
      assert.equal(no.s, 404);
      assert.equal(no.j.error, 'no_user');
      assert.equal((await call('POST', '/api/spaces', { name: 'Inna', ids: [olek.id] }, lena.ck)).s, 404);
      assert.equal(sql("SELECT count(*) n FROM users WHERE name='Inna'")[0].n, 0, 'nothing is half made');
      assert.equal(
        (await call('POST', `/api/spaces/${s}/people`, { emails: [marek.email, sara.email] }, lena.ck)).j.added,
        2,
      );
      assert.deepEqual(await find(lena, 'mar'), {
        people: [{ id: marek.id, name: 'Marek Nowy', email: marek.email, via: 'Podpowiedzi' }],
      });
      assert.deepEqual(await names(lena, 'mar', s), [], 'who is in the space already is left out');
      assert.equal((await find(lena, marek.email, s)).in, true);
      assert.equal((await find(olek, marek.email, s)).in, undefined, 'a stranger does not learn who is in a space');
      assert.deepEqual(
        (await find(marek, 'sar')).people,
        [{ id: sara.id, name: 'Sara Druga', via: 'Podpowiedzi' }],
        'no address for somebody who is not a lead',
      );
      assert.deepEqual(
        (await find(marek, 'sara@example')).people,
        [],
        'the hidden address cannot be guessed letter by letter',
      );
      const mine = (await call('POST', '/api/spaces', { name: 'Marka', ids: [sara.id] }, marek.ck)).j;
      assert.ok(
        (await call('GET', '/api/spaces/' + mine.id, undefined, marek.ck)).j.people.some((x: any) => x.id === sara.id),
        'picked by name',
      );
      const b = await board('Podpowiedziana', marek);
      assert.equal(
        (await call('POST', `/api/boards/${b}/members`, { id: olek.id, role: 'edit' }, marek.ck)).j.error,
        'no_user',
      );
      assert.equal((await call('POST', `/api/boards/${b}/members`, { id: lena.id, role: 'view' }, marek.ck)).s, 200);
      assert.equal((await call('POST', `/api/boards/${b}/members`, { role: 'view' }, marek.ck)).s, 400);
      assert.equal(await role(lena, b), 'view');
      await call('DELETE', `/api/boards/${b}/members/${lena.id}`, undefined, marek.ck);
      await call('DELETE', '/api/boards/' + b, undefined, marek.ck);
      for (const [x, w] of [
        [s, lena],
        [mine.id, marek],
      ] as [string, Person][])
        assert.equal((await call('DELETE', '/api/spaces/' + x, undefined, w.ck)).s, 200);
      assert.deepEqual(await names(lena, 'mar'), [], 'nothing in common any more');
    },
  );

  await check('a person added to a space sees all its boards at once; before that, nothing of them', async () => {
    s1 = await board('Retro działu', lena, A);
    file = (await call('POST', `/api/boards/${s1}/files`, png, lena.ck)).j.src;
    assert.match(file, /^\/f\//);
    assert.equal(
      (
        await v1('POST', `/boards/${s1}/elements`, await token(lena), {
          elements: [{ type: 'sticky', text: 'Tajne ustalenia działu' }],
        })
      ).s,
      201,
    );
    await shut(marek, s1, '', file);
    const r = await call(
      'POST',
      `/api/spaces/${A}/people`,
      { emails: [marek.email, sara.email, 'nikt@example.com'] },
      lena.ck,
    );
    assert.deepEqual(r.j, { added: 2, missing: ['nikt@example.com'] });
    for (const p of [marek, sara]) {
      const b = await on(p, s1);
      assert.equal(b.role, 'edit');
      assert.equal(b.space, A);
      assert.equal(b.owner, 'Dział Agile');
      assert.equal(b.mine, 0);
      assert.equal(b.by, 'Lena Lider');
      assert.equal(await role(p, s1), 'edit');
      assert.equal(await opens(p.ck, s1), true);
      assert.equal((await call('GET', file, undefined, p.ck)).s, 200);
    }
    assert.deepEqual((await call('GET', '/api/spaces', undefined, marek.ck)).j, [
      { id: A, name: 'Dział Agile', lead: false, people: 3, boards: 1, by: 'Lena Lider' },
    ]);
    const l = await on(lena, s1);
    assert.equal(l.role, 'owner');
    assert.equal(l.lead, 1);
    assert.equal(
      (await call('POST', `/api/spaces/${A}/people`, { emails: [olek.email] }, marek.ck)).s,
      403,
      'only a lead adds people',
    );
    assert.equal((await call('PATCH', `/api/spaces/${A}`, { name: 'Moje' }, marek.ck)).s, 403);
    const d = (await call('GET', '/api/spaces/' + A, undefined, marek.ck)).j;
    assert.equal(d.people.length, 3);
    assert.ok(
      d.people.every((p: any) => p.name && p.email === undefined),
      'people of a space see names, not addresses',
    );
    assert.ok((await call('GET', '/api/spaces/' + A, undefined, lena.ck)).j.people.every((p: any) => p.email));
  });

  await check('somebody outside a space learns nothing about it', async () => {
    assert.deepEqual((await call('GET', '/api/spaces', undefined, olek.ck)).j, []);
    const same = async (m: string, p: (id: string) => string, b?: any, who = olek) => {
      const of = (i: string) => (typeof b === 'function' ? b(i) : b);
      const [x, y] = [
        await call(m, p(A), of(A), who.ck),
        await call(m, p('nieMaTakiej1234567'), of('nieMaTakiej1234567'), who.ck),
      ];
      assert.ok(x.s >= 400, `${m} ${p(A)}: ${x.s}`);
      assert.deepEqual([x.s, x.t], [y.s, y.t], `${m} ${p('…')} tells a real space from a made-up one`);
    };
    await same('GET', (i) => '/api/spaces/' + i);
    await same('PATCH', (i) => '/api/spaces/' + i, { name: 'X' });
    await same('POST', (i) => `/api/spaces/${i}/people`, { emails: [olek.email] });
    await same('PATCH', (i) => `/api/spaces/${i}/people/${olek.id}`, { lead: true });
    await same('DELETE', (i) => `/api/spaces/${i}/people/${olek.id}`);
    await same('DELETE', (i) => `/api/spaces/${i}/people/${lena.id}`);
    await same(
      'POST',
      () => '/api/boards',
      (i: string) => ({ title: 'Wcisk', space: i }),
    );
    assert.equal(sql('SELECT count(*) n FROM boards WHERE title=?', 'Wcisk')[0].n, 0);
    const mine = await board('Prywatna Olka', olek);
    for (const i of [A, 'nieMaTakiej1234567']) {
      const r = await call('POST', `/api/boards/${mine}/space`, { space: i }, olek.ck);
      assert.deepEqual([r.s, r.j.error], [404, 'gone']);
      const c = await call('POST', `/api/boards/${mine}/copy`, { title: 'K', space: i }, olek.ck);
      assert.deepEqual([c.s, c.j.error], [404, 'no_space']);
    }
    assert.equal((await call('GET', '/api/spaces?all', undefined, olek.ck)).s, 403);
    assert.equal((await call('GET', '/api/users', undefined, lena.ck)).s, 403);
    // a consultant added to one board of the space: the board, and not a word about the space
    await call('POST', `/api/boards/${s1}/members`, { email: kasia.email, role: 'edit' }, lena.ck);
    const b = await on(kasia, s1);
    assert.deepEqual([b.role, b.owner, b.space, b.by, b.lead], ['edit', '', null, null, 0]);
    assert.deepEqual((await call('GET', '/api/spaces', undefined, kasia.ck)).j, []);
    const sh = (await call('GET', `/api/boards/${s1}/share`, undefined, kasia.ck)).j;
    assert.equal(sh.space, null);
    assert.equal(sh.owner.name, '');
    assert.ok(
      !JSON.stringify(sh).includes('Agile') && !JSON.stringify(sh).includes('@'),
      'no name of the space and no addresses for an outsider',
    );
    const t = await token(kasia),
      one = await token(kasia, 'write', s1);
    for (const k of [t, one]) {
      assert.deepEqual((await v1('GET', '/spaces', k)).j.spaces, []);
      const all = (await v1('GET', '/boards', k)).j.boards;
      assert.ok(all.every((x: any) => x.space === null));
      assert.equal((await v1('GET', '/boards/' + s1, k)).j.space, null);
      assert.doesNotMatch((await v1('POST', '/tools/list_boards', k, {})).j.text, /Agile/);
    }
    assert.equal((await v1('POST', '/boards', t, { title: 'Wcisk', space: A })).s, 404);
    assert.equal(sql('SELECT count(*) n FROM boards WHERE title=?', 'Wcisk')[0].n, 0);
  });

  await check(
    'an administrator outside a space sees its name, people and how many boards, and none of the boards',
    async () => {
      const all = (await call('GET', '/api/spaces?all', undefined, own.ck)).j;
      assert.deepEqual(all, [{ id: A, name: 'Dział Agile', people: 3, boards: 1, leads: 'Lena Lider', member: false }]);
      assert.ok(!JSON.stringify(all).includes('Retro'));
      await shut(own, s1, '', file);
      assert.ok(!(await call('GET', '/api/trash', undefined, own.ck)).j.some((b: any) => b.id === s1));
      const t = await token(own);
      assert.ok(!(await v1('GET', '/boards', t)).j.boards.some((b: any) => b.id === s1));
      assert.ok((await v1('GET', '/boards/' + s1, t)).s >= 400);
      assert.doesNotMatch(JSON.stringify((await v1('POST', '/tools/search', t, { query: 'Tajne' })).j), /ustalenia/);
      assert.match((await v1('POST', '/tools/search', await token(sara), { query: 'Tajne' })).j.text, /ustalenia/);
      const self = await call('POST', `/api/spaces/${A}/people`, { emails: [own.email] }, own.ck);
      assert.deepEqual([self.s, self.j.error], [403, 'ask_lead']);
      assert.equal(await role(own, s1), null);
      assert.equal((await call('GET', '/api/spaces/' + A, undefined, own.ck)).j.member, false);
      assert.equal((await call('POST', `/api/boards/${s1}/space`, { space: null }, own.ck)).s, 403);
      assert.equal((await call('POST', `/api/boards/${s1}/untrash`, undefined, own.ck)).s, 403);
      assert.equal((await call('DELETE', '/api/spaces/' + A, undefined, own.ck)).j.error, 'has_boards');
    },
  );

  await check(
    'who manages a board of a space is a right given on that board, to people of the space only',
    async () => {
      for (const p of [marek, sara])
        for (const [m, u, b] of [
          ['POST', `/api/boards/${s1}/links`, { role: 'view', on: true }],
          ['POST', `/api/boards/${s1}/members`, { email: olek.email, role: 'view' }],
          ['DELETE', `/api/boards/${s1}`],
          ['POST', `/api/boards/${s1}/door`, { on: true }],
          ['POST', `/api/boards/${s1}/space`, { role: 'view' }],
          ['POST', `/api/boards/${s1}/out`, { id: kasia.id }],
        ] as [string, string, any?][])
          assert.equal((await call(m, u, b, p.ck)).s, 403, `${p.name} ${m} ${u}`);
      assert.equal(
        (await call('POST', `/api/boards/${s1}/members`, { email: marek.email, role: 'owner' }, lena.ck)).s,
        200,
      );
      assert.equal(await role(marek, s1), 'owner');
      assert.equal((await on(marek, s1)).role, 'owner');
      assert.equal((await call('POST', `/api/boards/${s1}/links`, { role: 'edit', on: true }, marek.ck)).s, 200);
      assert.equal(
        (await call('POST', `/api/boards/${s1}/members`, { email: kasia.email, role: 'owner' }, lena.ck)).j.error,
        'not_in_space',
      );
      assert.equal(await role(kasia, s1), 'edit');
      const priv = await board('Prywatna Marka', marek);
      await call('POST', `/api/boards/${priv}/members`, { email: sara.email, role: 'edit' }, marek.ck);
      assert.equal(
        (await call('POST', `/api/boards/${priv}/members`, { email: sara.email, role: 'owner' }, marek.ck)).j.error,
        'not_in_space',
      );
      // even a row left in the database by hand gives an outsider no more than editing
      sql("UPDATE members SET role='owner' WHERE board_id=? AND user_id=?", s1, kasia.id);
      assert.equal(await role(kasia, s1), 'edit');
      assert.equal((await on(kasia, s1)).role, 'edit');
      assert.equal(
        (await call('GET', `/api/boards/${s1}/share`, undefined, lena.ck)).j.members.find((m: any) => m.id === kasia.id)
          .role,
        'edit',
      );
      sql("UPDATE members SET role='edit' WHERE board_id=? AND user_id=?", s1, kasia.id);
      // whoever makes a board starts with the right, and can lose it: making a board owns nothing
      s2 = await board('Plan kwartału', marek, A);
      assert.deepEqual(
        [(await on(marek, s2)).role, (await on(lena, s2)).role, (await on(sara, s2)).role],
        ['owner', 'owner', 'edit'],
      );
      assert.equal((await on(sara, s2)).by, 'Marek Nowy');
      assert.equal((await on(marek, s2)).mine, 0);
      assert.equal(
        (await call('POST', `/api/boards/${s2}/members`, { email: marek.email, role: 'edit' }, lena.ck)).s,
        200,
      );
      assert.equal(await role(marek, s2), 'edit');
      assert.equal((await call('DELETE', `/api/boards/${s2}`, undefined, marek.ck)).s, 403);
      await call('POST', `/api/boards/${s2}/members`, { email: marek.email, role: 'owner' }, lena.ck);
      const own2 = await call('POST', `/api/boards/${s1}/owner`, { id: marek.id }, lena.ck);
      assert.deepEqual([own2.s, own2.j.error], [400, 'space_board']);
      assert.equal(sql('SELECT owner_id o FROM boards WHERE id=?', s1)[0].o, A);
      // what people of the space may do is set per board
      assert.equal((await call('POST', `/api/boards/${s1}/space`, { role: 'view' }, marek.ck)).s, 200);
      assert.equal(await role(sara, s1), 'view');
      assert.equal((await on(sara, s1)).role, 'view');
      assert.equal(await role(lena, s1), 'owner');
      assert.ok((await call('PATCH', `/api/boards/${s1}`, { title: 'Nie' }, sara.ck)).s >= 400);
      await call('POST', `/api/boards/${s1}/space`, { role: 'edit' }, lena.ck);
      assert.equal(await role(sara, s1), 'edit');
      // addresses of people on a board of a space are for those who manage it
      const plain = (await call('GET', `/api/boards/${s1}/share`, undefined, sara.ck)).j;
      assert.equal(plain.canManage, false);
      assert.ok(!JSON.stringify(plain).includes('@example.com'), 'a plain person of the space got addresses');
      assert.deepEqual(plain.space, { id: A, name: 'Dział Agile', role: 'edit', people: 3, lead: false });
      assert.deepEqual(plain.links, []);
      const full = (await call('GET', `/api/boards/${s1}/share`, undefined, marek.ck)).j;
      assert.equal(full.canManage, true);
      assert.ok(full.members.every((m: any) => m.email));
      assert.equal(full.members.find((m: any) => m.id === marek.id).inSpace, true);
      assert.equal(full.members.find((m: any) => m.id === kasia.id).inSpace, undefined);
    },
  );

  await check(
    'anybody with an account makes a space of their own, learns nothing about other names, and is told once who invited them',
    async () => {
      const mk1 = await call(
        'POST',
        '/api/spaces',
        { name: 'Klub książki', people: [olek.email, 'nikt@example.com'] },
        kasia.ck,
      );
      assert.equal(mk1.s, 200, mk1.t);
      assert.deepEqual(mk1.j.missing, ['nikt@example.com']);
      const K = mk1.j.id;
      const seen = async (w: Person) =>
        (await call('GET', '/api/spaces', undefined, w.ck)).j.find((x: any) => x.id === K);
      assert.deepEqual(await seen(kasia), { id: K, name: 'Klub książki', lead: true, people: 2, boards: 0 });
      assert.equal((await seen(olek)).by, kasia.name);
      await call('POST', `/api/spaces/${K}/seen`, {}, olek.ck);
      assert.equal((await seen(olek)).by, undefined);
      assert.equal((await call('POST', '/api/spaces', { name: 'Klub książki' }, kasia.ck)).s, 409);
      const twin = await call('POST', '/api/spaces', { name: 'Dział Agile' }, kasia.ck);
      assert.equal(twin.s, 200, 'the name of a space of other people is not given away');
      assert.equal((await call('PATCH', '/api/spaces/' + twin.j.id, { name: 'klub KSIĄŻKI' }, kasia.ck)).s, 409);
      assert.equal((await call('DELETE', '/api/spaces/' + twin.j.id, undefined, olek.ck)).s, 404);
      assert.equal((await call('DELETE', '/api/spaces/' + twin.j.id, undefined, kasia.ck)).s, 200);
      assert.equal((await call('DELETE', '/api/spaces/' + K, undefined, olek.ck)).s, 403);
      const b = await board('Lista lektur', kasia, K);
      const adm = (await call('GET', '/api/spaces?all', undefined, own.ck)).j.find((x: any) => x.id === K);
      assert.deepEqual([adm.leads, adm.people, adm.boards], [kasia.name, 2, 1]);
      await shut(own, b);
      assert.equal(
        (await call('POST', `/api/spaces/${K}/people`, { emails: [sara.email] }, own.ck)).j.added,
        1,
        'an administrator looks after its people',
      );
      assert.equal(await role(sara, b), 'edit');
      assert.equal((await call('DELETE', `/api/spaces/${K}/people/${sara.id}`, undefined, own.ck)).s, 200);
      assert.equal(await role(sara, b), null);
      assert.equal((await call('DELETE', '/api/spaces/' + K, undefined, kasia.ck)).j.error, 'has_boards');
      const many = mk('Jan Dużo', 'jan@example.com');
      for (let i = 0; i < 20; i++)
        assert.equal((await call('POST', '/api/spaces', { name: 'Seria ' + i }, many.ck)).s, 200);
      assert.equal((await call('POST', '/api/spaces', { name: 'Seria 21' }, many.ck)).j.error, 'too_many_spaces');
      sql('DELETE FROM users WHERE id IN (SELECT space_id FROM space_members WHERE user_id=?)', many.id);
      sql('DELETE FROM users WHERE id=?', many.id);
      // closing it: every way, and who may choose what
      const close = (w: Person, b: any, id = K) => call('POST', `/api/spaces/${id}/close`, b, w.ck);
      const bin = await board('W koszu', kasia, K);
      await call('DELETE', '/api/boards/' + bin, undefined, kasia.ck);
      assert.equal((await close(sara, { to: 'new', name: 'Moje' })).s, 404);
      assert.equal((await close(olek, { to: 'new', name: 'Moje' })).s, 403);
      assert.equal((await close(kasia, { to: 'space', id: A })).j.error, 'no_space');
      assert.equal((await close(kasia, { to: 'space', id: K })).j.error, 'no_space');
      assert.equal(
        (await close(kasia, { to: 'person', id: sara.id })).j.error,
        'no_user',
        'a lead gives boards only to people of the space',
      );
      assert.equal((await close(kasia, { to: 'person', id: A })).j.error, 'no_user');
      assert.equal((await close(kasia, { to: 'new' })).s, 400);
      assert.equal(
        (await close(own, { to: 'person', id: own.id })).j.error,
        'peek',
        'an administrator does not get in past the lead',
      );
      assert.equal((await call('GET', '/api/spaces/' + K, undefined, kasia.ck)).j.boards, 1, 'nothing changed so far');
      sql("UPDATE users SET role='admin' WHERE id=?", olek.id);
      assert.equal(
        (await close(olek, { to: 'person', id: olek.id })).j.error,
        'peek',
        'a helper who is only a member does not take the boards either',
      );
      sql('UPDATE users SET role=NULL WHERE id=?', olek.id);
      await call('PATCH', `/api/spaces/${K}/people/${olek.id}`, { lead: true }, kasia.ck);
      const live = await conn(olek.ck, b);
      const r1 = await close(kasia, { to: 'new', name: 'Klub filmowy' });
      assert.equal(r1.s, 200, r1.t);
      assert.equal(r1.j.boards, 2);
      const F = r1.j.space;
      assert.deepEqual(
        sql('SELECT user_id FROM space_members WHERE space_id=? AND lead=1', F).map((x: any) => x.user_id),
        [kasia.id],
        'whoever makes the new space is its only lead',
      );
      assert.equal(sql('SELECT count(*) n FROM space_members WHERE space_id=?', F)[0].n, 1, 'nobody comes along');
      assert.deepEqual([await role(kasia, b), await role(olek, b), (await on(kasia, b)).lead], ['owner', null, 1]);
      await until('the board to close for the people who stay behind', () => live.code());
      assert.equal(live.code(), 4403);
      assert.equal((await call('GET', '/api/spaces/' + K, undefined, kasia.ck)).s, 404);
      assert.ok(
        (await call('GET', '/api/trash', undefined, kasia.ck)).j.some((x: any) => x.id === bin),
        'the trash went along',
      );
      const r2 = await close(own, { to: 'new', name: 'Klub drugi' }, F);
      assert.equal(r2.s, 200, r2.t);
      assert.deepEqual(
        [await role(kasia, b), await role(olek, b), await role(own, b)],
        ['owner', null, null],
        'the leads stay leads, the administrator still sees nothing',
      );
      await call('POST', `/api/boards/${b}/members`, { email: olek.email, role: 'comment' }, kasia.ck);
      const mine2 = (await call('POST', '/api/spaces', { name: 'Sary', people: [kasia.email] }, sara.ck)).j.id;
      assert.equal((await close(kasia, { to: 'space', id: mine2 }, r2.j.space)).s, 200);
      assert.deepEqual([await role(sara, b), await role(kasia, b), await role(olek, b)], ['owner', 'owner', 'comment']);
      const r4 = await close(own, { to: 'person', id: olek.id }, mine2);
      assert.equal(r4.s, 200, r4.t);
      assert.deepEqual(
        [await role(olek, b), await role(kasia, b), await role(sara, b), (await on(olek, b)).space],
        ['owner', 'edit', null, null],
      );
      assert.equal(sql('SELECT count(*) n FROM spaces WHERE id IN (?,?,?,?)', K, F, r2.j.space, mine2)[0].n, 0);
      for (const x of [b, bin]) sql('DELETE FROM boards WHERE id=?', x);
    },
  );

  await check('a refused request does not make the server check everybody again', async () => {
    const id = await board('Spokojna', lena);
    await call('POST', `/api/boards/${id}/members`, { email: marek.email, role: 'edit' }, lena.ck);
    const live = await conn(marek.ck, id);
    sql('DELETE FROM members WHERE board_id=? AND user_id=?', id, marek.id);
    assert.equal((await call('POST', '/api/spaces', { name: 'Nic' })).s, 401);
    assert.equal((await call('POST', '/api/spaces', { name: 'Nic', leads: [] }, marek.ck)).s, 403);
    assert.equal((await call('POST', `/api/spaces/${A}/people`, { emails: [] }, lena.ck)).s, 400);
    await sleep(500);
    assert.equal(live.code(), 0, 'nobody was checked');
    const other = (await call('POST', '/api/spaces', { name: 'Obok' }, olek.ck)).j.id;
    await call('POST', `/api/spaces/${other}/people`, { emails: [kasia.email] }, olek.ck);
    await sleep(400);
    assert.equal(live.code(), 0, 'a change in one space does not touch boards of others');
    assert.equal((await call('DELETE', '/api/spaces/' + other, undefined, olek.ck)).s, 200);
    const bs = await board('Do przestrzeni', lena);
    await call('POST', `/api/boards/${bs}/space`, { space: A }, lena.ck);
    const l2 = await conn(marek.ck, bs);
    assert.equal(
      (await call('POST', `/api/boards/${id}/members`, { email: kasia.email, role: 'view' }, lena.ck)).s,
      200,
    );
    await until('the check after a real change', () => live.code());
    assert.deepEqual([live.code(), l2.code()], [4403, 0]);
    l2.ws.close();
    await call('DELETE', '/api/boards/' + bs, undefined, lena.ck);
  });
  await check('the list of boards and the check of one board always agree', async () => {
    const t = await board('W koszu', marek, A);
    await call('DELETE', `/api/boards/${t}`, undefined, marek.ck);
    const v = await board('Tylko do oglądania', lena, A);
    await call('POST', `/api/boards/${v}/space`, { role: 'view' }, lena.ck);
    const c = await board('Do komentowania', lena, A);
    await call('POST', `/api/boards/${c}/space`, { role: 'comment' }, lena.ck);
    await call('POST', `/api/boards/${c}/members`, { email: sara.email, role: 'edit' }, lena.ck);
    await call('POST', `/api/boards/${v}/members`, { email: kasia.email, role: 'comment' }, lena.ck);
    const out = await board('Z wyproszeniem', lena, A);
    await call('POST', `/api/boards/${out}/members`, { email: kasia.email, role: 'edit' }, lena.ck);
    for (const p of [sara, kasia])
      assert.equal((await call('POST', `/api/boards/${out}/out`, { id: p.id }, lena.ck)).s, 200, p.name);
    const ids = sql('SELECT id FROM boards').map((b: any) => b.id as string);
    assert.ok(ids.length >= 9);
    for (const p of [own, lena, marek, sara, olek, kasia]) {
      const l = await list(p);
      for (const id of ids) {
        const one = await role(p, id);
        assert.equal(
          l.find((b) => b.id === id)?.role ?? null,
          one,
          `${p.name} on ${sql('SELECT title FROM boards WHERE id=?', id)[0].title}`,
        );
        assert.equal(await opens(p.ck, id), !!one, `${p.name}: live connection to ${id}`);
      }
    }
    assert.deepEqual(
      [
        await role(sara, v),
        await role(sara, c),
        await role(kasia, v),
        await role(marek, c),
        await role(sara, out),
        await role(kasia, out),
        await role(marek, out),
        await role(marek, t),
      ],
      ['view', 'edit', 'comment', 'comment', null, null, 'edit', null],
    );
    // shown out of one board: the rest of the space stays, and coming back is one click of somebody who manages
    assert.equal(await role(sara, s1), 'edit');
    assert.equal((await call('POST', `/api/boards/${out}/back`, { id: sara.id }, lena.ck)).s, 200);
    assert.equal(await role(sara, out), 'edit');
    const no = await call('POST', `/api/boards/${s1}/out`, { id: lena.id }, marek.ck);
    assert.deepEqual([no.s, no.j.error], [400, 'manages']);
    assert.equal(await role(lena, s1), 'owner');
    sql('INSERT INTO banned(board_id,who,name,at) VALUES(?,?,?,?)', s1, lena.id, 'Lena', Date.now());
    assert.equal(await role(lena, s1), 'owner', 'a lead cannot be locked out of a board of the space');
    sql('DELETE FROM banned WHERE board_id=? AND who=?', s1, lena.id);
    for (const id of [v, c, out]) await call('DELETE', `/api/boards/${id}`, undefined, lena.ck);
  });

  await check('the trash of a space is for those who manage the board', async () => {
    const t = sql("SELECT id FROM boards WHERE title='W koszu'")[0].id;
    const has = async (p: Person) => (await call('GET', '/api/trash', undefined, p.ck)).j.some((b: any) => b.id === t);
    assert.deepEqual(
      [await has(marek), await has(lena), await has(sara), await has(kasia), await has(own), await has(olek)],
      [true, true, false, false, false, false],
    );
    for (const p of [sara, kasia, own, olek]) {
      await call('POST', `/api/boards/${t}/untrash`, undefined, p.ck);
      assert.ok(sql('SELECT deleted d FROM boards WHERE id=?', t)[0].d, p.name + ' brought a board back');
    }
    await call('POST', `/api/boards/${t}/untrash`, undefined, marek.ck);
    assert.equal(sql('SELECT deleted d FROM boards WHERE id=?', t)[0].d, null);
    assert.equal(await role(sara, t), 'edit');
    await call('DELETE', `/api/boards/${t}`, undefined, lena.ck);
  });

  let allT = '',
    oneT = '';
  await check(
    'leaving a space takes every way in: the right on a board, a guest visit, an agent, an open board, a token',
    async () => {
      const key = (await call('GET', `/api/boards/${s1}/share`, undefined, lena.ck)).j.links.find(
        (l: any) => l.role === 'edit',
      ).token;
      const visit =
        '; ' + (await call('POST', `/api/boards/${s1}/enter`, { key, name: 'Marek jako gość' }, marek.ck)).ck;
      assert.equal(sql('SELECT count(*) n FROM sessions WHERE as_user=? AND board_id=?', marek.id, s1)[0].n, 1);
      allT = await token(marek);
      oneT = await token(marek, 'write', s1);
      const pid = rid();
      sql(
        "INSERT INTO providers(id,user_id,shared,kind,label,base_url,model,created) VALUES(?,?,0,'openai','Klucz Marka','http://localhost:1/v1','m',?)",
        pid,
        marek.id,
        Date.now(),
      );
      sql(
        "INSERT INTO board_agents(id,board_id,user_id,provider_id,role,created) VALUES(?,?,?,?,'scribe',?)",
        rid(),
        s1,
        marek.id,
        pid,
        Date.now(),
      );
      sql(
        "INSERT INTO hooks(id,kind,user_id,board_id,url,secret_enc,created) VALUES(?,'request',?,?,'http://localhost:1/h','x',?)",
        rid(),
        marek.id,
        s1,
        Date.now(),
      );
      assert.equal((await call('GET', '/api/hooks', undefined, marek.ck)).j[0].board, 'Retro działu');
      assert.equal(
        (await call('GET', '/api/tokens', undefined, marek.ck)).j.find((t: any) => t.board === s1)?.boardTitle,
        'Retro działu',
      );
      assert.match((await v1('POST', '/tools/search', allT, { query: 'Tajne' })).j.text, /ustalenia/);
      assert.equal((await v1('GET', '/boards/' + s1, oneT)).s, 200);
      const live = await conn(marek.ck, s1),
        guestLive = await conn(marek.ck + visit, s1),
        stays = await conn(sara.ck, s1);
      const wait = v1('POST', '/tools/wait_for_message', allT, { board_id: s1 });
      await until(
        'the agent sits at the board',
        async () => (await call('GET', `/api/boards/${s1}/talk`, undefined, marek.ck)).j.agent,
      );
      const t0 = Date.now();
      assert.equal(
        (await call('DELETE', `/api/spaces/${A}/people/${marek.id}`, undefined, sara.ck)).s,
        403,
        'a plain person removes nobody',
      );
      assert.equal((await call('DELETE', `/api/spaces/${A}/people/${marek.id}`, undefined, lena.ck)).s, 200);
      await until('the open boards to close', () => live.code() && guestLive.code());
      assert.deepEqual([live.code(), guestLive.code(), stays.code()], [4403, 4403, 0]);
      stays.ws.close();
      const w = await wait;
      assert.ok(Date.now() - t0 < 5000, 'the waiting agent was let go only after ' + (Date.now() - t0) + ' ms');
      assert.match(w.j.text ?? w.j.message ?? '', /ended|access|not/i);
      await call('PATCH', `/api/boards/${s1}`, { title: 'Retro po odejściu' }, lena.ck);
      await until(
        'the new name',
        () => sql('SELECT title FROM boards WHERE id=?', s1)[0].title === 'Retro po odejściu',
      );
      await shut(marek, s1, '', file);
      await shut(marek, s1, visit, file);
      await shut(marek, s2);
      assert.equal(
        sql(
          'SELECT count(*) n FROM members WHERE user_id=? AND board_id IN (SELECT id FROM boards WHERE owner_id=?)',
          marek.id,
          A,
        )[0].n,
        0,
      );
      assert.equal(sql('SELECT count(*) n FROM sessions WHERE as_user=?', marek.id)[0].n, 0);
      assert.equal(
        sql('SELECT count(*) n FROM board_agents WHERE user_id=?', marek.id)[0].n,
        0,
        'the standing agent on the key of that person is gone',
      );
      assert.equal((await call('GET', '/api/hooks', undefined, marek.ck)).j[0].board, null);
      const tk = (await call('GET', '/api/tokens', undefined, marek.ck)).j;
      assert.ok(
        !JSON.stringify(tk).includes('Retro'),
        'the list of tokens gives away the name of a board: ' + JSON.stringify(tk),
      );
      assert.deepEqual((await call('GET', '/api/spaces', undefined, marek.ck)).j, []);
      assert.equal((await call('GET', '/api/spaces/' + A, undefined, marek.ck)).s, 404);
      assert.ok(!(await v1('GET', '/boards', allT)).j.boards.some((b: any) => [s1, s2].includes(b.id)));
      for (const k of [allT, oneT]) {
        assert.ok((await v1('GET', '/boards/' + s1, k)).s >= 400);
        assert.ok((await v1('GET', `/boards/${s1}/elements`, k)).s >= 400);
        assert.ok(
          (await v1('POST', '/tools/get_board', k, { board_id: s1 })).s >= 400 ||
            /access|not/i.test((await v1('POST', '/tools/get_board', k, { board_id: s1 })).j.text ?? ''),
        );
      }
      assert.doesNotMatch(JSON.stringify((await v1('POST', '/tools/search', allT, { query: 'Tajne' })).j), /ustalenia/);
      assert.deepEqual((await v1('GET', '/spaces', allT)).j.spaces, []);
      // the boards did not go anywhere, and the person who made one is still named
      assert.equal(await role(sara, s2), 'edit');
      assert.equal((await on(lena, s2)).by, 'Marek Nowy');
      assert.equal(sql('SELECT owner_id o FROM boards WHERE id=?', s2)[0].o, A);
      assert.ok(
        await on(marek, sql("SELECT id FROM boards WHERE title='Prywatna Marka'")[0].id),
        'private boards stay',
      );
      // back in the space: the same as everybody, nothing kept from before
      await call('POST', `/api/spaces/${A}/people`, { emails: [marek.email] }, lena.ck);
      assert.deepEqual([await role(marek, s1), await role(marek, s2)], ['edit', 'edit']);
      assert.equal(
        (await v1('GET', '/boards/' + s1, allT)).s,
        200,
        'a token for all boards follows its person back in',
      );
    },
  );

  await check('a person may leave on their own, but the last lead stays until there is another', async () => {
    for (const [m, p, b, who] of [
      ['PATCH', `/api/spaces/${A}/people/${lena.id}`, { lead: false }, lena],
      ['DELETE', `/api/spaces/${A}/people/${lena.id}`, undefined, lena],
      ['DELETE', `/api/spaces/${A}/people/${lena.id}`, undefined, own],
      ['PATCH', `/api/spaces/${A}/people/${lena.id}`, { lead: false }, own],
    ] as [string, string, any, Person][]) {
      const r = await call(m, p, b, who.ck);
      assert.deepEqual([r.s, r.j.error], [409, 'last_lead'], `${who.name} ${m}`);
    }
    assert.equal((await call('PATCH', `/api/spaces/${A}/people/${sara.id}`, { lead: true }, marek.ck)).s, 403);
    assert.equal(
      (await call('PATCH', `/api/spaces/${A}/people/${olek.id}`, { lead: true }, lena.ck)).s,
      404,
      'a lead is somebody of the space',
    );
    assert.equal((await call('PATCH', `/api/spaces/${A}/people/${sara.id}`, { lead: true }, lena.ck)).s, 200);
    assert.equal(await role(sara, s1), 'owner');
    assert.equal(
      (await call('PATCH', `/api/spaces/${A}/people/${sara.id}`, { lead: false }, own.ck)).s,
      200,
      'an administrator names and unnames leads',
    );
    assert.equal(await role(sara, s1), 'edit');
    await call('PATCH', `/api/spaces/${A}/people/${sara.id}`, { lead: true }, own.ck);
    assert.equal((await call('DELETE', `/api/spaces/${A}/people/${marek.id}`, undefined, marek.ck)).s, 200);
    await shut(marek, s1);
    await call('POST', `/api/spaces/${A}/people`, { emails: [marek.email] }, sara.ck);
    assert.equal((await call('PATCH', `/api/spaces/${A}`, { name: 'Dział Agile i Lean' }, sara.ck)).s, 200);
    assert.equal((await on(marek, s1)).owner, 'Dział Agile i Lean');
    assert.equal((await call('PATCH', `/api/spaces/${A}/people/${sara.id}`, { lead: false }, lena.ck)).s, 200);
  });

  await check('a board goes into a space by its owner, and out of it only by a lead', async () => {
    const p = await board('Szkic Marka', marek);
    await call('POST', `/api/boards/${p}/members`, { email: kasia.email, role: 'comment' }, marek.ck);
    await call('POST', `/api/boards/${p}/members`, { email: sara.email, role: 'view' }, marek.ck);
    const prov = sql('SELECT id FROM providers WHERE user_id=?', marek.id)[0].id;
    for (const [u, r] of [
      [marek.id, 'scribe'],
      [kasia.id, 'critic'],
    ])
      sql(
        'INSERT INTO board_agents(id,board_id,user_id,provider_id,role,created) VALUES(?,?,?,?,?,?)',
        rid(),
        p,
        u,
        prov,
        r,
        Date.now(),
      );
    assert.equal(
      (await call('POST', `/api/boards/${p}/space`, { space: A }, kasia.ck)).s,
      403,
      'only the owner moves a private board',
    );
    assert.equal((await call('POST', `/api/boards/${p}/space`, { space: A }, lena.ck)).s, 403);
    assert.equal((await call('POST', `/api/boards/${p}/space`, {}, marek.ck)).j.error, 'bad_space');
    assert.equal((await call('POST', `/api/boards/${p}/space`, { role: 'view' }, marek.ck)).j.error, 'bad_space');
    const live = await conn(kasia.ck, p);
    assert.equal((await call('POST', `/api/boards/${p}/space`, { space: A, role: 'comment' }, marek.ck)).s, 200);
    const row = sql('SELECT owner_id o,space_role r,author a FROM boards WHERE id=?', p)[0];
    assert.deepEqual([row.o, row.r, row.a], [A, 'comment', marek.id]);
    assert.deepEqual(
      [
        await role(marek, p),
        await role(lena, p),
        await role(sara, p),
        await role(kasia, p),
        await role(olek, p),
        await role(own, p),
      ],
      ['owner', 'owner', 'comment', 'comment', null, null],
    );
    const m = await on(marek, p);
    assert.deepEqual([m.mine, m.owner, m.space, m.by], [0, 'Dział Agile i Lean', A, 'Marek Nowy']);
    await sleep(200);
    assert.equal(live.code(), 0, 'somebody added one by one works on');
    live.ws.close();
    assert.deepEqual(
      sql('SELECT user_id u FROM board_agents WHERE board_id=?', p).map((x: any) => x.u),
      [marek.id],
      'the key of another person does not start to work for a whole space',
    );
    // out again: not the person who manages it, only a lead; and it becomes the private board of that lead
    const key = await (async () => {
      await call('POST', `/api/boards/${p}/links`, { role: 'view', on: true }, marek.ck);
      return (await call('GET', `/api/boards/${p}/share`, undefined, marek.ck)).j.links[0].token;
    })();
    const visit = '; ' + (await call('POST', `/api/boards/${p}/enter`, { key, name: 'Sara gość' }, sara.ck)).ck;
    await call('POST', `/api/boards/${p}/members`, { email: sara.email, role: 'owner' }, marek.ck);
    sql('DELETE FROM members WHERE board_id=? AND user_id=?', p, sara.id);
    const no = await call('POST', `/api/boards/${p}/space`, { space: null }, marek.ck);
    assert.deepEqual([no.s, no.j.error], [403, 'lead']);
    const saraLive = await conn(sara.ck, p),
      marekLive = await conn(marek.ck, p);
    assert.equal((await call('POST', `/api/boards/${p}/space`, { space: null }, lena.ck)).s, 200);
    await until('the board to close for people of the space', () => saraLive.code());
    assert.deepEqual([saraLive.code(), marekLive.code()], [4403, 0]);
    marekLive.ws.close();
    assert.deepEqual(
      [await role(lena, p), await role(marek, p), await role(sara, p), await role(kasia, p)],
      ['owner', 'edit', null, 'comment'],
    );
    const l = await on(lena, p);
    assert.deepEqual([l.mine, l.owner, l.space], [1, 'Lena Lider', null]);
    assert.equal(await role(sara, p, visit), null, 'the guest visit of somebody of the space ended with the move');
    assert.equal(sql('SELECT count(*) n FROM sessions WHERE as_user=? AND board_id=?', sara.id, p)[0].n, 0);
    assert.equal((await call('GET', `/api/boards/${p}/share`, undefined, lena.ck)).j.space, null);
    // from one space to another: a lead of the first who is in the second
    const r2 = await call('POST', '/api/spaces', { name: 'Projekt Wisła', leads: [sara.email] }, own.ck);
    A2 = r2.j.id;
    await call('POST', `/api/spaces/${A2}/people`, { emails: [olek.email] }, sara.ck);
    await call('POST', `/api/boards/${p}/space`, { space: A }, lena.ck);
    const gone = await call('POST', `/api/boards/${p}/space`, { space: A2 }, lena.ck);
    assert.deepEqual([gone.s, gone.j.error], [404, 'gone'], 'a space one is not in is no place to move to');
    await call('POST', `/api/spaces/${A2}/people`, { emails: [lena.email] }, sara.ck);
    await call('POST', `/api/boards/${p}/members`, { email: marek.email, role: 'owner' }, lena.ck);
    assert.equal((await call('POST', `/api/boards/${p}/space`, { space: A2 }, marek.ck)).s, 403);
    assert.equal((await call('POST', `/api/boards/${p}/space`, { space: A2, role: 'edit' }, lena.ck)).s, 200);
    assert.deepEqual(
      [await role(lena, p), await role(sara, p), await role(olek, p), await role(marek, p), await role(kasia, p)],
      ['owner', 'owner', 'edit', 'edit', 'comment'],
      'manage from the old space is plain editing in the new one',
    );
    assert.equal((await on(olek, p)).owner, 'Projekt Wisła');
    assert.equal((await on(marek, p)).owner, '');
  });

  await check(
    'an invitation puts the new account into its spaces in one go, and one link makes one account',
    async () => {
      assert.equal(
        (await call('POST', '/api/invites', { spaces: ['nieMaTakiej1234567'] }, own.ck)).j.error,
        'no_space',
      );
      assert.equal((await call('POST', '/api/invites', { spaces: [A] }, lena.ck)).s, 403);
      const inv = (await call('POST', '/api/invites', { spaces: [A, A2] }, own.ck)).j.path.split('#')[1];
      assert.deepEqual(
        (await call('GET', '/api/invites', undefined, own.ck)).j.find((i: any) => i.spaces?.length)?.spaces.sort(),
        ['Dział Agile i Lean', 'Projekt Wisła'],
      );
      const two = await Promise.all(
        [1, 2].map((i) =>
          call('POST', '/api/register', {
            token: inv,
            name: 'Nowa ' + i,
            email: `nowa${i}@example.com`,
            password: 'dlugie-haslo-' + i,
          }),
        ),
      );
      assert.deepEqual(two.map((r) => r.s).sort(), [200, 403], JSON.stringify(two.map((r) => r.t)));
      assert.equal(sql("SELECT count(*) n FROM users WHERE email LIKE 'nowa%'")[0].n, 1);
      const nowa = two.find((r) => r.s === 200)!.ck;
      const l = (await call('GET', '/api/boards', undefined, nowa)).j;
      assert.ok(
        l.some((b: any) => b.id === s1 && b.role === 'edit') && l.some((b: any) => b.id === s2),
        'the first list already has the boards of the space',
      );
      assert.deepEqual(
        (await call('GET', '/api/spaces', undefined, nowa)).j.map((s: any) => [s.name, s.lead]),
        [
          ['Dział Agile i Lean', false],
          ['Projekt Wisła', false],
        ],
      );
      assert.match(
        (await call('GET', '/api/users', undefined, own.ck)).j.find((u: any) => u.email.startsWith('nowa')).spaces,
        /Agile.*Wisła|Wisła.*Agile/,
      );
      // the space of an invitation is gone by the time the person comes: an account, no space, no error
      const tmp = (await call('POST', '/api/spaces', { name: 'Na chwilę', leads: [lena.email] }, own.ck)).j.id;
      const inv2 = (await call('POST', '/api/invites', { spaces: [tmp, A] }, own.ck)).j.path.split('#')[1];
      assert.equal((await call('DELETE', '/api/spaces/' + tmp, undefined, own.ck)).s, 200);
      const r = await call('POST', '/api/register', {
        token: inv2,
        name: 'Spóźniona',
        email: 'pozna@example.com',
        password: 'dlugie-haslo-7',
      });
      assert.equal(r.s, 200, r.t);
      assert.deepEqual(
        (await call('GET', '/api/spaces', undefined, r.ck)).j.map((s: any) => s.id),
        [A],
      );
      const plain = (await call('POST', '/api/invites', {}, own.ck)).j.path.split('#')[1];
      const z = await call('POST', '/api/register', {
        token: plain,
        name: 'Zwykła',
        email: 'zwykla@example.com',
        password: 'dlugie-haslo-8',
      });
      assert.deepEqual((await call('GET', '/api/spaces', undefined, z.ck)).j, []);
      assert.ok(
        !(await call('GET', '/api/boards', undefined, z.ck)).j.some((b: any) => b.space || [s1, s2].includes(b.id)),
        'an account without a space sees nothing new',
      );
    },
  );

  await check(
    'an agent with a token works in the spaces of its person, and a token for one board knows no space',
    async () => {
      const t = await token(sara),
        one = await token(sara, 'write', s1);
      assert.deepEqual(
        (await v1('GET', '/spaces', t)).j.spaces.map((s: any) => [s.id, s.role]).sort(),
        [
          [A, 'member'],
          [A2, 'lead'],
        ].sort(),
      );
      assert.deepEqual((await v1('GET', '/spaces', one)).j.spaces, []);
      const made = await v1('POST', '/boards', t, { title: 'Od agenta', space: A });
      assert.equal(made.s, 201, JSON.stringify(made.j));
      assert.deepEqual(made.j.space, { id: A, name: 'Dział Agile i Lean' });
      assert.equal(sql('SELECT owner_id o FROM boards WHERE id=?', made.j.id)[0].o, A);
      assert.equal(await role(marek, made.j.id), 'edit');
      assert.equal(await role(sara, made.j.id), 'owner');
      assert.deepEqual((await v1('GET', '/boards', t)).j.boards.find((b: any) => b.id === s1).space, {
        id: A,
        name: 'Dział Agile i Lean',
      });
      assert.deepEqual((await v1('GET', '/boards/' + s1, t)).j.space, { id: A, name: 'Dział Agile i Lean' });
      assert.equal((await v1('GET', '/boards', one)).j.boards[0].space, null);
      assert.equal((await v1('GET', '/boards/' + s1, one)).j.space, null);
      const text = (await v1('POST', '/tools/list_boards', t, {})).j.text;
      assert.match(text, /space "Dział Agile i Lean"/);
      assert.match(text, new RegExp(A));
      assert.doesNotMatch((await v1('POST', '/tools/list_boards', one, {})).j.text, /Agile/);
      const viaTool = await v1('POST', '/tools/create_board', t, { title: 'Narzędziem', space: A2 });
      assert.equal(viaTool.s, 200, JSON.stringify(viaTool.j));
      assert.equal(sql("SELECT owner_id o FROM boards WHERE title='Narzędziem'")[0].o, A2);
      assert.ok(
        (await v1('POST', '/tools/create_board', await token(olek), { title: 'Obcym', space: A })).s >= 400 ||
          sql("SELECT count(*) n FROM boards WHERE title='Obcym' AND owner_id=?", A)[0].n === 0,
      );
      assert.equal(sql("SELECT count(*) n FROM boards WHERE title='Obcym' AND owner_id=?", A)[0].n, 0);
      await call('DELETE', '/api/boards/' + made.j.id, undefined, sara.ck);
    },
  );

  await check(
    'webhooks follow the person: nothing after leaving, and nothing about covered things to somebody who only looks',
    async () => {
      const h = await call('POST', '/api/hooks', { url: `http://localhost:${EAR}/h` }, own.ck);
      assert.equal(h.s, 200, h.t);
      await call('POST', `/api/spaces/${A}/people`, { emails: [own.email] }, lena.ck);
      assert.equal(await role(own, s2), 'edit');
      const say = async (text: string, el?: string) => {
        heard.length = 0;
        const r = await call(
          'POST',
          `/api/boards/${s2}/comments`,
          { x: 3, y: 3, text, ...(el ? { el } : {}) },
          lena.ck,
        );
        assert.equal(r.s, 200, r.t);
        await sleep(700);
        return heard.length;
      };
      assert.equal(await say('@agent policz karteczki'), 1);
      assert.equal(heard[0].board_title, 'Plan kwartału');
      const c = await conn(lena.ck, s2);
      push(c, () => {
        raw(c.doc, 'zakryta1', { t: 'sticky', x: 0, y: 0, w: 100, h: 100, text: 'Podwyżki', hid: true });
        raw(c.doc, 'jawna1', { t: 'sticky', x: 300, y: 0, w: 100, h: 100, text: 'Jawne' });
      });
      await sleep(300);
      c.ws.close();
      assert.equal(await say('@agent to o podwyżkach', 'zakryta1'), 1, 'whoever edits sees covered things anyway');
      await call('POST', `/api/boards/${s2}/space`, { role: 'view' }, lena.ck);
      assert.equal(await role(own, s2), 'view');
      assert.equal(
        await say('@agent jeszcze o podwyżkach', 'zakryta1'),
        0,
        'a comment on a covered note left the server',
      );
      assert.equal(await say('@agent a to jawne', 'jawna1'), 1);
      await call('POST', `/api/boards/${s2}/space`, { role: 'edit' }, lena.ck);
      // the assistant of somebody who is taken out stops in the middle of its answer
      const pr = await call(
        'POST',
        '/api/providers',
        { kind: 'openai', base_url: `http://localhost:${EAR}/v1`, label: 'Udawany', model: 'm', key: 'sk-zmyslony' },
        own.ck,
      );
      assert.equal(pr.s, 200, pr.t);
      const ai = await fetch(`${B}/api/boards/${s2}/ai`, {
        method: 'POST',
        headers: { cookie: own.ck, 'content-type': 'application/json' },
        body: JSON.stringify({ provider: pr.j.id, messages: [{ role: 'user', text: 'Podsumuj' }] }),
      });
      assert.equal(ai.status, 200);
      const body = ai.text();
      await until('the model to be asked', () => hung.length);
      const t0 = Date.now();
      assert.equal((await call('DELETE', `/api/spaces/${A}/people/${own.id}`, undefined, lena.ck)).s, 200);
      const said = await body;
      assert.ok(Date.now() - t0 < 4000, 'the stream ended after ' + (Date.now() - t0) + ' ms');
      assert.match(said, /no longer have access/);
      for (const r of hung) r.destroy();
      assert.equal(await say('@agent po odejściu'), 0, 'a webhook for all boards told about a board its person lost');
      await shut(own, s2);
    },
  );

  await check('a space goes only when it is empty, and takes nothing of anybody with it', async () => {
    assert.equal((await call('DELETE', '/api/spaces/' + A, undefined, lena.ck)).s, 409);
    const boards = sql('SELECT id FROM boards WHERE owner_id=? AND deleted IS NULL', A2).map(
      (b: any) => b.id as string,
    );
    assert.ok(boards.length >= 2);
    const r = await call('DELETE', '/api/spaces/' + A2, undefined, own.ck);
    assert.deepEqual([r.s, r.j.error], [409, 'has_boards']);
    assert.equal(sql('SELECT count(*) n FROM boards WHERE owner_id=?', A2)[0].n, boards.length);
    const keep = boards[0];
    assert.equal((await call('POST', `/api/boards/${keep}/space`, { space: null }, sara.ck)).s, 200);
    for (const b of boards.slice(1))
      assert.equal((await call('DELETE', '/api/boards/' + b, undefined, sara.ck)).s, 200);
    const people = sql('SELECT count(*) n FROM users')[0].n;
    assert.equal((await call('DELETE', '/api/spaces/' + A2, undefined, own.ck)).s, 200);
    assert.equal(sql('SELECT count(*) n FROM users')[0].n, people - 1, 'only the row of the space went');
    assert.equal(
      sql(
        'SELECT count(*) n FROM boards WHERE id IN (' +
          boards
            .slice(1)
            .map(() => '?')
            .join(',') +
          ')',
        ...boards.slice(1),
      )[0].n,
      0,
      'what lay in its trash is gone',
    );
    assert.equal(await role(sara, keep), 'owner');
    assert.equal((await on(sara, keep)).mine, 1);
    assert.equal(await role(olek, keep), null);
    assert.deepEqual((await call('GET', '/api/spaces', undefined, olek.ck)).j, []);
    assert.equal((await call('GET', '/api/spaces/' + A2, undefined, sara.ck)).s, 404);
    assert.deepEqual(
      (await call('GET', '/api/trash', undefined, sara.ck)).j.filter((b: any) => boards.includes(b.id)),
      [],
    );
    assert.equal(
      (await call('POST', '/api/spaces', { name: 'Projekt Wisła', leads: [] }, own.ck)).s,
      200,
      'the name is free again, and a space may start without a lead',
    );
    const empty = (await call('GET', '/api/spaces?all', undefined, own.ck)).j.find(
      (s: any) => s.name === 'Projekt Wisła',
    );
    assert.deepEqual([empty.people, empty.leads], [0, null]);
    assert.equal(
      (await call('POST', `/api/spaces/${empty.id}/people`, { emails: [own.email], lead: true }, own.ck)).j.error,
      'ask_lead',
      'also a space without a lead is no way in for an administrator',
    );
    assert.equal((await call('DELETE', '/api/spaces/' + empty.id, undefined, own.ck)).s, 200);
  });

  await check(
    'deleting an account leaves the boards of the space where they are, also when it was the only lead',
    async () => {
      const priv = sql("SELECT id FROM boards WHERE title='Prywatna Leny'")[0].id;
      const before = sql('SELECT id FROM boards WHERE owner_id=? ORDER BY id', A).map((b: any) => b.id);
      const live = await conn(marek.ck, s1);
      assert.equal((await call('DELETE', '/api/users/' + lena.id, undefined, own.ck)).s, 200);
      await sleep(300);
      assert.deepEqual(
        sql('SELECT id FROM boards WHERE owner_id=? ORDER BY id', A).map((b: any) => b.id),
        before,
      );
      assert.equal(live.code(), 0, 'people of the space work on');
      live.ws.close();
      assert.equal(
        sql('SELECT owner_id o FROM boards WHERE id=?', priv)[0].o,
        chief.id,
        'private boards pass to the owner of the server',
      );
      await shut(own, s1);
      assert.equal(await role(marek, s1), 'edit');
      assert.equal((await on(marek, s2)).by, 'Marek Nowy');
      assert.equal((await on(marek, s1)).by, null);
      const sp = (await call('GET', '/api/spaces?all', undefined, own.ck)).j.find((s: any) => s.id === A);
      assert.equal(sp.leads, null);
      assert.equal((await call('POST', `/api/spaces/${A}/people`, { emails: [olek.email] }, marek.ck)).s, 403);
      assert.equal(
        (await call('PATCH', `/api/spaces/${A}/people/${marek.id}`, { lead: true }, own.ck)).s,
        200,
        'the administrator names a new lead without stepping in',
      );
      await shut(own, s1);
      assert.equal(await role(marek, s1), 'owner');
    },
  );

  await check('a demo account and the local app have no spaces, and their addresses refuse', async () => {
    const d = dirOf('kbsd-'),
      port = portOf(import.meta.url, 1),
      c2 = caller(`http://localhost:${port}`);
    const p = await start(d, port, {
      DEMO: 'on',
      OPERATOR_NAME: 'Testowa Pracownia',
      OPERATOR_CONTACT: 'demo@example.com',
    });
    extra.push(p);
    const boss = (
      await c2('POST', '/api/setup', { token: 't', name: 'Szef', email: 'a@example.com', password: 'dlugie-haslo-1' })
    ).ck;
    const sp = (await c2('POST', '/api/spaces', { name: 'Dział', leads: ['a@example.com'] }, boss)).j.id;
    const demo = (await c2('POST', '/api/demo', { lang: 'pl' })).ck;
    const me = (await c2('GET', '/api/me', undefined, demo)).j.user;
    assert.equal(me.demo, true);
    for (const [m, u, b] of [
      ['GET', '/api/spaces'],
      ['GET', '/api/spaces/' + sp],
      ['POST', `/api/spaces/${sp}/people`, { emails: [me.email] }],
      ['DELETE', `/api/spaces/${sp}/people/${me.id}`],
    ] as [string, string, any?][]) {
      const r = await c2(m, u, b, demo);
      assert.deepEqual([r.s, r.j.error], [403, 'demo'], `${m} ${u}`);
    }
    const mine = (await c2('GET', '/api/boards', undefined, demo)).j[0].id;
    for (const [u, b] of [
      ['/api/boards', { title: 'W dziale', space: sp }],
      [`/api/boards/${mine}/space`, { space: sp }],
      [`/api/boards/${mine}/copy`, { title: 'K', space: sp }],
    ] as [string, any][])
      assert.equal((await c2('POST', u, b, demo)).s, 403, u);
    assert.deepEqual(
      (await c2('POST', `/api/spaces/${sp}/people`, { emails: [me.email] }, boss)).j,
      { added: 0, missing: [me.email] },
      'a demo visitor cannot be put into a space',
    );
    assert.equal(dbOf(d)('SELECT count(*) n FROM boards WHERE owner_id=?', sp)[0].n, 0);
    assert.ok(!(await c2('GET', '/api/boards', undefined, demo)).j.some((x: any) => x.space));
    await stop(p);
    const dl = dirOf('kbsl-'),
      pl = portOf(import.meta.url, 2),
      c3 = caller(`http://localhost:${pl}`);
    const q = await start(dl, pl, { HOST: '' }, ['--local', '--no-open']);
    extra.push(q);
    await until('the key of the local app', () => existsSync(path.join(dl, 'local.json')));
    const ck = (
      await c3('POST', '/api/local/enter', {
        token: JSON.parse(readFileSync(path.join(dl, 'local.json'), 'utf8')).token,
      })
    ).ck;
    assert.ok(ck);
    const lb = (await c3('GET', '/api/boards', undefined, ck)).j[0].id;
    for (const [m, u, b] of [
      ['GET', '/api/spaces'],
      ['GET', '/api/spaces?all'],
      ['POST', '/api/spaces', { name: 'Dział' }],
      ['GET', '/api/spaces/x'],
      ['POST', '/api/spaces/x/people', { emails: ['a@example.com'] }],
      ['POST', `/api/boards/${lb}/space`, { space: 'x' }],
      ['POST', '/api/boards', { title: 'T', space: 'x' }],
    ] as [string, string, any?][]) {
      const r = await c3(m, u, b, ck);
      assert.deepEqual([r.s, r.j?.error], [403, 'local'], `${m} ${u}`);
    }
    assert.equal(dbOf(dl)('SELECT count(*) n FROM spaces')[0].n, 0);
    assert.equal((await c3('POST', '/api/invites', { spaces: ['x'] }, ck)).s >= 200, true);
    assert.equal(dbOf(dl)('SELECT count(*) n FROM invites WHERE spaces IS NOT NULL')[0].n, 0);
    await stop(q);
  });

  // The tables as version 0.8.0 made them, before there were spaces
  const OLD = `PRAGMA journal_mode=WAL;
CREATE TABLE users(id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, pass TEXT NOT NULL, admin INT NOT NULL DEFAULT 0, created INT NOT NULL, totp TEXT, totp_last INT NOT NULL DEFAULT 0);
CREATE TABLE sessions(hash TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id) ON DELETE CASCADE, guest_id TEXT, guest_name TEXT, board_id TEXT, link_id TEXT, expires INT NOT NULL, as_user TEXT, wait INT NOT NULL DEFAULT 0, fresh INT);
CREATE TABLE invites(hash TEXT PRIMARY KEY, created_by TEXT, expires INT NOT NULL, mail TEXT, tail TEXT, created INT);
CREATE TABLE boards(id TEXT PRIMARY KEY, title TEXT NOT NULL, owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, created INT NOT NULL, updated INT NOT NULL, deleted INT, doc BLOB, epoch INT NOT NULL DEFAULT 0, was BLOB, was_e INT, was_at INT, jseq INT NOT NULL DEFAULT 0, jfloor INT NOT NULL DEFAULT 0, door INT NOT NULL DEFAULT 0);
CREATE TABLE members(board_id TEXT REFERENCES boards(id) ON DELETE CASCADE, user_id TEXT REFERENCES users(id) ON DELETE CASCADE, role TEXT NOT NULL, PRIMARY KEY(board_id,user_id));
CREATE TABLE links(id TEXT PRIMARY KEY, board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE, role TEXT NOT NULL, token TEXT UNIQUE NOT NULL, UNIQUE(board_id, role));
CREATE TABLE banned(board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE, who TEXT NOT NULL, name TEXT NOT NULL, at INT NOT NULL, PRIMARY KEY(board_id,who));`;
  /** The list of boards exactly as 0.8.0 asked for it. */
  const OLD_LIST = `SELECT b.id,u.name owner,(b.owner_id=?) mine,CASE WHEN b.owner_id=? THEN 'owner' ELSE m.role END role FROM boards b JOIN users u ON u.id=b.owner_id LEFT JOIN members m ON m.board_id=b.id AND m.user_id=? AND NOT EXISTS(SELECT 1 FROM banned x WHERE x.board_id=b.id AND x.who=m.user_id) WHERE b.deleted IS NULL AND (b.owner_id=? OR m.user_id IS NOT NULL) ORDER BY b.id`;
  const oldList = (q: ReturnType<typeof dbOf>, uid: string) =>
    q(OLD_LIST, uid, uid, uid, uid)
      .filter((b: any) => b.role)
      .map((b: any) => [b.id, b.role, b.owner, b.mine]);

  await check('a database of 0.8.0 opens as it is: everybody has exactly the boards and rights they had', async () => {
    const d = dirOf('kbso-'),
      port = portOf(import.meta.url, 3),
      c4 = caller(`http://localhost:${port}`),
      q = dbOf(d);
    {
      const db = new DatabaseSync(path.join(d, 'board.db'));
      db.exec(OLD);
      db.close();
    }
    const mk4 = (n: string, e: string, admin: number): Person => {
      const id = rid() + rid(),
        t = rid() + rid();
      q('INSERT INTO users(id,email,name,pass,admin,created) VALUES(?,?,?,?,?,?)', id, e, n, '', admin, Date.now());
      q('INSERT INTO sessions(hash,user_id,expires,fresh) VALUES(?,?,?,?)', sha(t), id, Date.now() + 864e5, Date.now());
      return { id, ck: 'kb_session=' + t, email: e, name: n };
    };
    let seed = 20261230;
    const rnd = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % n;
    };
    const people = ['Ada', 'Bogdan', 'Celina', 'Darek', 'Ewa', 'Filip', 'Gosia', 'Henryk'].map((n, i) =>
      mk4(n, `${n.toLowerCase()}@example.com`, i === 0 ? 1 : 0),
    );
    const ids: string[] = [];
    for (let i = 0; i < 39; i++) {
      const id = 'b' + String(i).padStart(2, '0') + rid(),
        o = people[rnd(people.length)];
      ids.push(id);
      q(
        'INSERT INTO boards(id,title,owner_id,created,updated,deleted) VALUES(?,?,?,?,?,?)',
        id,
        'Tablica ' + i,
        o.id,
        1,
        1000 + i,
        rnd(7) === 0 ? 5 : null,
      );
      for (const p of people)
        if (p !== o && rnd(3) === 0)
          q('INSERT INTO members(board_id,user_id,role) VALUES(?,?,?)', id, p.id, ['view', 'comment', 'edit'][rnd(3)]);
      for (const p of people)
        if (rnd(9) === 0) q('INSERT INTO banned(board_id,who,name,at) VALUES(?,?,?,?)', id, p.id, p.name, 1);
    }
    const before = people.map((p) => oldList(q, p.id));
    assert.ok(before.flat().length > 60);
    const counts = () =>
      ['users', 'boards', 'members', 'banned', 'sessions'].map((t) => q(`SELECT count(*) n FROM ${t}`)[0].n);
    const was = counts();
    const p = await start(d, port);
    extra.push(p);
    assert.deepEqual(counts(), was, 'the update added or removed rows');
    assert.equal(q('SELECT count(*) n FROM spaces')[0].n, 0);
    assert.equal(q("SELECT count(*) n FROM boards WHERE space_role<>'edit' OR author IS NOT NULL")[0].n, 0);
    for (const [i, x] of people.entries()) {
      const now = ((await c4('GET', '/api/boards', undefined, x.ck)).j as any[])
        .map((b) => [b.id, b.role, b.owner, b.mine])
        .sort((a, b) => (a[0] < b[0] ? -1 : 1));
      assert.deepEqual(now, before[i], x.name);
      for (const b of now) assert.equal(b[2] !== '', true);
      assert.ok(
        (await c4('GET', '/api/boards', undefined, x.ck)).j.every((b: any) => b.space === null && b.lead === 0),
      );
      assert.deepEqual((await c4('GET', '/api/spaces', undefined, x.ck)).j, []);
    }
    for (const x of people.slice(0, 3))
      for (const id of ids) {
        const r = await c4('GET', '/api/boards/' + id, undefined, x.ck);
        const had = before[people.indexOf(x)].find((b: any) => b[0] === id);
        assert.equal(r.s === 200 ? r.j.role : null, had ? had[1] : null, `${x.name} on ${id}`);
      }
    assert.deepEqual(
      people.map((x) => oldList(q, x.id)),
      before,
      'the old program would still read the same after the update',
    );
    await stop(p);
  });

  await check('back on 0.8.0 nobody gains a board, and the next update finds a database it can work with', async () => {
    // what the people have now, with spaces
    const people = [chief, own, marek, sara, olek, kasia];
    const now = new Map<string, Map<string, string>>();
    for (const p of people) now.set(p.id, new Map((await list(p)).map((b) => [b.id, b.role])));
    const inA = sql('SELECT id FROM boards WHERE owner_id=? AND deleted IS NULL', A).map((b: any) => b.id as string);
    assert.ok(inA.length >= 2);
    await stop(srv);
    // 0.8.0 reads the same file: its list is the query above. It knows nothing of spaces, so a board of a space is a board of "somebody else"
    for (const p of people)
      for (const [id, r] of oldList(sql, p.id) as [string, string][]) {
        const had = now.get(p.id)!.get(id);
        assert.ok(had, `${p.name} would gain the board ${id} on 0.8.0`);
        assert.ok(
          r === had ||
            (r === 'edit' && had === 'owner') ||
            ['view', 'comment', 'edit', 'owner'].indexOf(r) <= ['view', 'comment', 'edit', 'owner'].indexOf(had),
          `${p.name} would have ${r} instead of ${had} on ${id}`,
        );
      }
    assert.deepEqual(
      (oldList(sql, own.id) as any[]).filter((b) => inA.includes(b[0])),
      [],
      'the administrator still sees no board of the space',
    );
    assert.deepEqual(
      oldList(sql, A),
      inA.sort().map((id) => [id, 'owner', 'Dział Agile i Lean', 1]),
      'only the space itself owns its boards, and nobody can sign in as it',
    );
    // the worst that 0.8.0 can do: delete the only lead, give the row of the space a password and a session, pass a board of the space to a person
    sql('DELETE FROM users WHERE id=?', marek.id);
    sql("UPDATE users SET pass='zmyslony-skrot', admin=1 WHERE id=?", A);
    sql(
      'INSERT INTO sessions(hash,user_id,expires,fresh) VALUES(?,?,?,?)',
      sha('ciastko-przestrzeni'),
      A,
      Date.now() + 864e5,
      Date.now(),
    );
    sql('INSERT INTO members(board_id,user_id,role) VALUES(?,?,?)', inA[0], A, 'edit');
    srv = await start(data, PORT);
    const row = sql('SELECT pass,admin FROM users WHERE id=?', A)[0];
    assert.deepEqual([row.pass, row.admin], ['', 0]);
    assert.equal(sql('SELECT count(*) n FROM sessions WHERE user_id=?', A)[0].n, 0);
    assert.equal(sql('SELECT count(*) n FROM members WHERE user_id=?', A)[0].n, 0);
    assert.equal((await call('GET', '/api/boards', undefined, 'kb_session=ciastko-przestrzeni')).s, 401);
    const sp = (await call('GET', '/api/spaces?all', undefined, own.ck)).j.find((s: any) => s.id === A);
    assert.deepEqual([sp.leads, sp.boards], [null, inA.length]);
    assert.equal(await role(sara, inA[0]), 'edit');
    await shut(own, inA[0]);
    assert.equal(
      (await call('POST', `/api/spaces/${A}/people`, { emails: [own.email], lead: true }, own.ck)).j.error,
      'ask_lead',
    );
    assert.equal((await call('POST', `/api/spaces/${A}/people`, { emails: [own.email], lead: true }, chief.ck)).s, 200);
    assert.equal(await role(own, inA[0]), 'owner');
  });
} finally {
  ear.close();
  for (const r of hung) r.destroy();
}
if (bad.length) {
  console.log(`\n${bad.length} failed:\n  ${bad.join('\n  ')}\n\n${log.slice(-3000)}`);
  process.exit(1);
}
console.log('\nSpaces hold.');
process.exit(0);
