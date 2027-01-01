// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Questions on a board, asked of the server: nobody gets answers or right options before the result is shown, nobody learns who answered what, only the server writes the state, and what is removed takes its answers along. */
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import * as Y from 'yjs';
import * as sync from 'y-protocols/sync';
import * as enc from 'lib0/encoding';
import * as dec from 'lib0/decoding';
import { portOf } from './ports';

const PORT = portOf(import.meta.url),
  B = `http://localhost:${PORT}`,
  V = B + '/api/v1',
  data = mkdtempSync(path.join(tmpdir(), 'kbask-'));
let log = '';
const srv = spawn(process.execPath, ['--no-warnings', 'dist/server.mjs'], {
  env: { ...process.env, DATA_DIR: data, PORT: String(PORT), SETUP_TOKEN: 't', BASE_URL: '' },
});
srv.stderr.on('data', (d) => (log += d));
srv.stdout.on('data', (d) => (log += d));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 80; i++) {
  try {
    if ((await fetch(B + '/api/health')).ok) break;
  } catch {
    await sleep(100);
  }
}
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
const call = async (m: string, p: string, b?: any, ck = '', h: any = {}) => {
  const r = await fetch(B + p, {
    method: m,
    redirect: 'manual',
    headers: { ...(b !== undefined ? { 'content-type': 'application/json' } : {}), cookie: ck, ...h },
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
const own = (
  await call('POST', '/api/setup', { token: 't', name: 'Szef', email: 'a@example.com', password: 'dlugie-haslo-1' })
).ck;
const invite = async () => (await call('POST', '/api/invites', {}, own)).j.path.split('#')[1];
const jan = (
    await call('POST', '/api/register', {
      token: await invite(),
      name: 'Jan',
      email: 'jan@example.com',
      password: 'dlugie-haslo-2',
    })
  ).ck,
  ewa = (
    await call('POST', '/api/register', {
      token: await invite(),
      name: 'Ewa',
      email: 'ewa@example.com',
      password: 'dlugie-haslo-3',
    })
  ).ck;
const id = (await call('POST', '/api/boards', { title: 'Quiz' }, own)).j.id as string;
for (const role of ['view', 'comment', 'edit']) await call('POST', `/api/boards/${id}/links`, { role, on: true }, own);
const links = Object.fromEntries(
  (await call('GET', `/api/boards/${id}/share`, undefined, own)).j.links.map((l: any) => [l.role, l.token]),
);
const enter = async (role: string, name: string, board = id, key = links[role]) =>
  (await call('POST', `/api/boards/${board}/enter`, { key, name })).ck;
const G: Record<string, string> = {};
for (const r of ['view', 'comment', 'edit']) G[r] = await enter(r, r);
for (const [e, ck] of [
  ['jan@example.com', jan],
  ['ewa@example.com', ewa],
]) {
  assert.equal((await call('POST', `/api/boards/${id}/members`, { email: e, role: 'edit' }, own)).s, 200);
  void ck;
}
type Conn = { ws: WebSocket; doc: Y.Doc; send(u: Uint8Array): void };
const conn = (ck: string, board = id) =>
  new Promise<Conn>((res, rej) => {
    const ws = new WebSocket(`ws://localhost:${PORT}/ws/${board}`, { headers: { cookie: ck } });
    ws.binaryType = 'arraybuffer';
    const doc = new Y.Doc();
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
      setTimeout(() => res({ ws, doc, send: (u) => ws.send(u) }), 250);
    });
  });
const push = async (c: Conn, f: () => void) => {
  const sv = Y.encodeStateVector(c.doc);
  c.doc.transact(f);
  const e = enc.createEncoder();
  enc.writeVarUint(e, 0);
  sync.writeUpdate(e, Y.encodeStateAsUpdate(c.doc, sv));
  c.send(enc.toUint8Array(e));
  await sleep(150);
};
const put = (d: Y.Doc, i: string, o: any) => {
    const m = new Y.Map();
    for (const k in o) m.set(k, o[k]);
    d.getMap('els').set(i, m);
  },
  at = (c: Conn, i: string) => (c.doc.getMap('els').get(i) as Y.Map<any> | undefined)?.toJSON() as any;
const A = (el: string, what: string, b: any = {}, ck = own, board = id) =>
    call('POST', `/api/boards/${board}/ask/${el}/${what}`, b, ck),
  answer = (el: string, value: unknown, ck: string, board = id) => A(el, 'answer', { value }, ck, board);
const token = async (level: string, ck = own) =>
  (await call('POST', '/api/tokens', { name: 'Robot', level }, ck)).j.token as string;
const api = async (m: string, p: string, b?: any, t = '') => {
  const r = await fetch(V + p, {
    method: m,
    headers: { authorization: 'Bearer ' + t, ...(b !== undefined ? { 'content-type': 'application/json' } : {}) },
    body: b === undefined ? undefined : JSON.stringify(b),
  });
  return { s: r.status, j: (await r.json().catch(() => null)) as any };
};
const db = () => new DatabaseSync(path.join(data, 'board.db'), { readOnly: true });
const rows = (sql: string, ...a: any[]) => {
  const d = db();
  try {
    return d.prepare(sql).all(...a) as any[];
  } finally {
    d.close();
  }
};
/** Everything a person can read about the board without being the server: the live document and every answer of the server that carries board content. */
const everything = async (ck: string, t?: string) => {
  const c = await conn(ck);
  const l = [JSON.stringify(c.doc.getMap('els').toJSON()), JSON.stringify(c.doc.getMap('meta').toJSON())];
  c.ws.close();
  for (const p of ['', '/export/json', '/export/md', '/export/svg', '/history', '/vote', '/share'])
    l.push((await call('GET', `/api/boards/${id}${p}`, undefined, ck)).t);
  if (t) {
    for (const p of [`/boards/${id}`, `/boards/${id}/elements`, `/boards/${id}/changes`, `/boards/${id}/outline`])
      l.push(JSON.stringify((await api('GET', p, undefined, t)).j));
    for (const tool of ['get_board', 'search'])
      l.push(
        JSON.stringify(
          (await api('POST', '/tools/' + tool, tool === 'search' ? { query: 'stolica' } : { board_id: id }, t)).j,
        ),
      );
  }
  return l.join('\n');
};

/** Somebody who leads without owning the board: a guest who was made a co-host. A person who only edits does not run a question. */
G.host = await enter('edit', 'wsp');
{
  const d = db();
  const g = (d.prepare("SELECT guest_id g FROM sessions WHERE guest_name='wsp'").get() as any).g;
  d.close();
  assert.equal((await call('POST', `/api/boards/${id}/host`, { id: g, on: true }, own)).s, 200);
}
const boss = await conn(own),
  ed = await conn(G.edit),
  co = await conn(G.host);
const Q = 'quiz1',
  W = 'words1',
  S = 'scale1';
await push(boss, () => {
  put(boss.doc, Q, {
    t: 'ask',
    x: 0,
    y: 0,
    w: 360,
    h: 260,
    z: 1,
    ask: 'choice',
    text: 'Stolica Polski?',
    opts: ['Kraków', 'Warszawa', 'Gdańsk'],
  });
  put(boss.doc, W, {
    t: 'ask',
    x: 400,
    y: 0,
    w: 360,
    h: 260,
    z: 2,
    ask: 'words',
    text: 'Jedno słowo o dzisiejszym dniu',
  });
  put(boss.doc, S, {
    t: 'ask',
    x: 800,
    y: 0,
    w: 360,
    h: 220,
    z: 3,
    ask: 'scale',
    text: 'Jak oceniasz?',
    ends: ['słabo', 'świetnie'],
  });
});

await check('every address refuses people without the right', async () => {
  const L: [string, string, any, string][] = [
    ['GET', '/ask', undefined, 'view'],
    ['GET', `/ask/${Q}/right`, undefined, 'edit'],
    ['POST', `/ask/${Q}/right`, { right: ['Warszawa'] }, 'edit'],
    ['POST', '/ask/marks', { pairs: [] }, 'edit'],
    ['POST', `/ask/${Q}/start`, {}, 'edit'],
    ['POST', `/ask/${Q}/show`, {}, 'edit'],
    ['POST', `/ask/${Q}/again`, {}, 'edit'],
    ['POST', `/ask/${Q}/answer`, { value: 0 }, 'comment'],
  ];
  const rank: any = { none: -1, stranger: -1, view: 0, comment: 1, edit: 2 },
    stranger = (
      await call('POST', '/api/register', {
        token: await invite(),
        name: 'Obcy',
        email: 'obcy@example.com',
        password: 'dlugie-haslo-4',
      })
    ).ck,
    holes: string[] = [];
  for (const [m, p, b, need] of L)
    for (const [who, ck] of [
      ['none', ''],
      ['stranger', stranger],
      ['view', G.view],
      ['comment', G.comment],
    ] as const) {
      const r = await call(m, `/api/boards/${id}${p}`, b, ck);
      if (rank[who] < rank[need] ? ![401, 403].includes(r.s) : r.s === 401 || (r.s === 403 && r.j?.error === 'role'))
        holes.push(`${who} ${m} ${p} -> ${r.s}`);
      if (r.s >= 500) holes.push(`${who} ${m} ${p} crashed`);
    }
  assert.deepEqual(holes, []);
  assert.equal(at(boss, Q).st, undefined, 'nothing started on the way');
});
await check('only the server writes the state, the count, the result and the right options', async () => {
  await push(ed, () => {
    put(ed.doc, 'forged', {
      t: 'ask',
      x: 0,
      y: 400,
      w: 360,
      h: 260,
      z: 9,
      ask: 'choice',
      text: 'Podrobione',
      opts: ['a', 'b'],
      st: 'done',
      n: 99,
      res: [50, 49],
      right: [0],
      host: 'ktos',
    });
    const m = ed.doc.getMap('els').get(Q) as Y.Map<any>;
    m.set('st', 'done');
    m.set('res', [0, 7, 0]);
    m.set('right', [1]);
    m.set('n', 7);
  });
  for (const c of [boss, await conn(G.view)]) {
    assert.equal(at(c, 'forged'), undefined, 'somebody who only edits adds no question');
    const q = at(c, Q);
    for (const k of ['st', 'n', 'res', 'right', 'host']) assert.equal(q[k], undefined, 'old element: ' + k);
  }
  await push(co, () => {
    put(co.doc, 'forged', {
      t: 'ask',
      x: 0,
      y: 400,
      w: 360,
      h: 260,
      z: 9,
      ask: 'choice',
      text: 'Podrobione',
      opts: ['a', 'b'],
      st: 'done',
      n: 99,
      res: [50, 49],
      right: [0],
      host: 'ktos',
    });
    const m = co.doc.getMap('els').get(Q) as Y.Map<any>;
    m.set('st', 'done');
    m.set('res', [0, 7, 0]);
    m.set('right', [1]);
    m.set('n', 7);
  });
  for (const c of [boss, await conn(G.view)]) {
    const f = at(c, 'forged'),
      q = at(c, Q);
    for (const k of ['st', 'n', 'res', 'right', 'host']) {
      assert.equal(f[k], undefined, 'new element: ' + k);
      assert.equal(q[k], undefined, 'old element: ' + k);
    }
    assert.deepEqual(f.opts, ['a', 'b'], 'the rest of the element is kept');
  }
  const t = await token('write');
  const a = await api('PATCH', `/boards/${id}/elements/${Q}`, { state: 'done', answers: 5, result: [1, 2, 3] }, t);
  assert.ok(a.s === 400 || at(boss, Q).st === undefined);
  await push(boss, () => boss.doc.getMap('els').delete('forged'));
});
await check('right options: kept by the server, shown to those who lead the board, to nobody else', async () => {
  assert.equal((await A(Q, 'right', { right: ['Warszawa', 'nie ma takiej'] })).s, 200);
  assert.deepEqual((await call('GET', `/api/boards/${id}/ask/${Q}/right`, undefined, own)).j, {
    right: ['Warszawa', 'nie ma takiej'],
  });
  assert.equal((await call('GET', `/api/boards/${id}/ask/${Q}/right`, undefined, G.edit)).j.error, 'leads');
  assert.deepEqual(
    (await call('GET', `/api/boards/${id}/ask/${Q}/right`, undefined, G.host)).j.right,
    ['Warszawa', 'nie ma takiej'],
    'a co-host leads too',
  );
  assert.equal((await A(Q, 'right', { right: ['Kraków'] }, G.edit)).s, 403, 'an editor cannot swap them blind');
  assert.equal((await A(W, 'right', { right: ['x'] })).j.right.length, 0, 'only a choice has right options');
  for (const [who, ck] of [
    ['guest who edits', G.edit],
    ['member who edits', jan],
    ['viewer', G.view],
  ] as const) {
    const all = await everything(ck, ck === jan ? await token('write', jan) : undefined);
    assert.ok(
      !/"right"\s*:\s*\[[^\]]/.test(all) &&
        !all.includes('askRight') &&
        !all.includes('nie ma takiej') &&
        !all.includes('(right)'),
      who,
    );
  }
  const mine = JSON.parse((await call('GET', `/api/boards/${id}/export/json`, undefined, own)).t);
  assert.deepEqual(mine.askRight, { [Q]: ['Warszawa', 'nie ma takiej'] }, 'the file of the owner carries them');
});
await check('starting: who leads the board; twice not; a choice needs two options', async () => {
  await push(boss, () =>
    put(boss.doc, 'thin', {
      t: 'ask',
      x: 0,
      y: 800,
      w: 360,
      h: 200,
      z: 5,
      ask: 'choice',
      text: 'Za mało',
      opts: ['tylko jedna', '  '],
    }),
  );
  assert.equal((await A('thin', 'start')).j.error, 'ask_empty');
  assert.equal((await A('nieMa', 'start')).s, 404);
  assert.equal((await answer(Q, 1, G.comment)).j.error, 'ask_closed', 'not before it is open');
  for (const ck of [G.edit, jan]) {
    const r = await A(Q, 'start', {}, ck);
    assert.deepEqual([r.s, r.j.error], [403, 'leads'], 'who only edits does not start');
  }
  assert.equal(at(boss, Q).st, undefined);
  assert.equal((await A(Q, 'start', {}, G.host)).s, 200);
  assert.equal((await A(Q, 'start', {}, own)).j.error, 'ask_open');
  assert.equal((await A(W, 'start')).s, 200);
  assert.equal((await A(S, 'start')).s, 200);
  await sleep(150);
  const q = at(boss, Q);
  assert.equal(q.st, 'on');
  assert.equal(q.n, 0);
  assert.equal(typeof q.host, 'string');
  assert.equal((await A(Q, 'right', { right: ['Kraków'] })).j.error, 'ask_open', 'marks stay while people answer');
});
await check('answers of the wrong kind are refused', async () => {
  for (const v of ['1', 3, -1, 1.5, [1], null, { a: 1 }, 99])
    assert.equal((await answer(Q, v, G.comment)).s, 400, 'choice ' + JSON.stringify(v));
  for (const v of [0, 6, 2.5, '3', ['3']])
    assert.equal((await answer(S, v, G.comment)).s, 400, 'scale ' + JSON.stringify(v));
  for (const v of [2, 'raz', [], ['', '  '], ['a', 'b', 'c', 'd'], ['x'.repeat(41)], [5], [['a']]])
    assert.equal((await answer(W, v, G.comment)).s, 400, 'words ' + JSON.stringify(v));
  assert.equal(rows('SELECT count(*) n FROM ask_answers')[0].n, 0);
  assert.equal(at(boss, Q).n, 0);
});
await check('who may answer: everybody who may vote, one answer each, a new one replaces the old', async () => {
  assert.equal((await answer(Q, 1, G.view)).s, 403);
  assert.deepEqual((await answer(Q, 0, G.comment)).j, { mine: 0 });
  assert.deepEqual((await answer(Q, 1, G.comment)).j, { mine: 1 });
  assert.equal((await answer(Q, 1, G.edit)).s, 200);
  assert.equal((await answer(Q, 2, jan)).s, 200);
  assert.equal((await answer(Q, 1, own)).s, 200);
  await sleep(150);
  assert.equal(at(boss, Q).n, 4);
  assert.deepEqual(
    (await answer(W, ['  Tajnesłowo ', 'tajnesłowo', 'Spokój'], G.comment)).j,
    { mine: ['Tajnesłowo', 'Spokój'] },
    'the same word twice counts once',
  );
  assert.equal((await answer(W, ['TAJNESŁOWO', 'kawa  z   mlekiem'], jan)).s, 200);
  assert.equal((await answer(S, 5, G.comment)).s, 200);
  assert.equal((await answer(S, 2, jan)).s, 200);
  assert.equal((await answer(S, 4, jan)).s, 200);
  assert.deepEqual((await call('GET', `/api/boards/${id}/ask`, undefined, G.comment)).j, {
    mine: { [Q]: 1, [W]: ['Tajnesłowo', 'Spokój'], [S]: 5 },
  });
  assert.deepEqual((await call('GET', `/api/boards/${id}/ask`, undefined, G.view)).j, { mine: {} });
});
await check(
  'while a question is open nobody reads the answers: not in the document, not in any answer of the server',
  async () => {
    const wt = await token('write'),
      jt = await token('write', jan);
    for (const [who, ck, t] of [
      ['owner', own, wt],
      ['member who edits', jan, jt],
      ['guest who edits', G.edit, undefined],
      ['guest who comments', G.comment, undefined],
      ['viewer', G.view, undefined],
    ] as const) {
      const all = await everything(ck, t),
        low = all.toLowerCase();
      assert.ok(
        !low.includes('tajnesłowo') && !low.includes('spokój') && !low.includes('mlekiem'),
        who + ' reads words',
      );
      const my = (await call('GET', `/api/boards/${id}/ask`, undefined, ck)).t.toLowerCase();
      assert.ok(
        ck === G.comment ? !my.includes('mlekiem') : !my.includes('spokój'),
        who + ' reads the words of others',
      );
      assert.ok(!/"res(ult)?"\s*:/.test(all), who + ' reads a result');
      assert.ok(!/"right"\s*:\s*\[[^\]]/.test(all) && !all.includes('(right)'), who + ' reads right options');
      const c = await conn(ck);
      for (const k of [Q, W, S]) {
        const e = at(c, k);
        assert.deepEqual(
          Object.keys(e).filter((x) => ['res', 'right'].includes(x)),
          [],
          who,
        );
        assert.equal(e.st, 'on');
      }
      assert.equal(at(c, S).n, 2);
      c.ws.close();
    }
    const g = await api('POST', '/tools/get_board', { board_id: id }, wt);
    assert.match(g.j.text, /question \(choice, open, 4 answers so far\): Stolica Polski\?/);
    assert.equal((await api('GET', `/boards/${id}/elements/${Q}`, undefined, wt)).j.state, 'open');
    assert.equal((await api('GET', `/boards/${id}/elements/${Q}`, undefined, wt)).j.answers, 4);
  },
);
await check(
  'while it is open its kind and options hold; its text can change; nobody answers under a cover',
  async () => {
    await push(ed, () => {
      const m = ed.doc.getMap('els').get(Q) as Y.Map<any>;
      m.set('text', 'Zmienione przez edytora');
      m.set('x', 40);
    });
    assert.equal(String(at(boss, Q).text), 'Stolica Polski?', 'who only edits does not rewrite a question');
    assert.equal(at(boss, Q).x, 40, 'but moves it');
    await push(co, () => {
      const m = co.doc.getMap('els').get(Q) as Y.Map<any>;
      m.set('opts', ['Warszawa', 'Kraków', 'Gdańsk']);
      m.set('ask', 'scale');
      m.set('text', 'Stolica Polski to?');
    });
    const q = at(boss, Q);
    assert.deepEqual(q.opts, ['Kraków', 'Warszawa', 'Gdańsk']);
    assert.equal(q.ask, 'choice');
    assert.equal(String(q.text), 'Stolica Polski to?');
    const wt = await token('write');
    assert.ok((await api('PATCH', `/boards/${id}/elements/${Q}`, { options: ['x', 'y'] }, wt)).s >= 400);
    assert.deepEqual(at(boss, Q).opts, ['Kraków', 'Warszawa', 'Gdańsk']);
    await push(boss, () => (boss.doc.getMap('els').get(S) as Y.Map<any>).set('hid', true));
    assert.equal((await answer(S, 3, G.edit)).j.error, 'covered');
    assert.equal((await answer(S, 3, own)).j.error, 'covered');
    await push(boss, () => (boss.doc.getMap('els').get(S) as Y.Map<any>).delete('hid'));
    await push(boss, () =>
      put(boss.doc, 'fr', { t: 'frame', x: 780, y: -40, w: 420, h: 320, z: 0, text: 'Zakryta ramka', hid: true }),
    );
    assert.equal((await answer(S, 3, G.edit)).j.error, 'covered', 'in a covered frame');
    await push(boss, () => boss.doc.getMap('els').delete('fr'));
    assert.equal(at(boss, S).n, 2);
  },
);
await check(
  'showing the result: who leads the board, also when somebody else began it; then counts and right options are on the board and the answers are gone',
  async () => {
    assert.equal((await A(Q, 'show', {}, jan)).j.error, 'leads', 'who only edits does not show the result');
    assert.equal((await A(Q, 'again', {}, jan)).j.error, 'leads');
    assert.equal((await A(Q, 'show', {}, G.edit)).j.error, 'leads');
    assert.equal(at(boss, Q).st, 'on');
    assert.equal((await A(Q, 'show', {}, G.host)).s, 200);
    await sleep(150);
    const q = at(boss, Q);
    assert.equal(q.st, 'done');
    assert.deepEqual(q.res, [0, 3, 1]);
    assert.deepEqual(q.right, [1]);
    assert.equal(q.n, 4);
    assert.equal(rows('SELECT count(*) n FROM ask_answers WHERE el=?', Q)[0].n, 0, 'who answered what is not kept');
    assert.equal((await answer(Q, 0, G.comment)).j.error, 'ask_closed');
    assert.equal((await A(Q, 'show')).j.error, 'ask_closed');
    assert.equal((await A(W, 'show')).s, 200);
    assert.equal((await A(S, 'show')).s, 200);
    await sleep(150);
    assert.deepEqual(at(boss, W).res, [
      ['Tajnesłowo', 2],
      ['Spokój', 1],
      ['kawa z mlekiem', 1],
    ]);
    assert.deepEqual(at(boss, S).res, [0, 0, 0, 1, 1]);
    assert.equal(at(boss, W).right, undefined);
    const t = await token('read'),
      e = (await api('GET', `/boards/${id}/elements/${Q}`, undefined, t)).j;
    assert.deepEqual(
      [e.type, e.kind, e.state, e.answers, e.result, e.right, e.options],
      ['question', 'choice', 'done', 4, [0, 3, 1], [1], ['Kraków', 'Warszawa', 'Gdańsk']],
    );
    const md = (await call('GET', `/api/boards/${id}/export/md`, undefined, G.view)).t;
    assert.match(md, /Warszawa: 3 \(right\)/);
    assert.match(md, /4: 1, 5: 1, average 4\.5/);
    assert.match(md, /Tajnesłowo \(2\)/);
    assert.deepEqual((await call('GET', `/api/boards/${id}/ask`, undefined, G.comment)).j, { mine: {} });
  },
);
await check('a shown result cannot be changed from a browser; starting again clears everything', async () => {
  await push(ed, () => {
    const m = ed.doc.getMap('els').get(Q) as Y.Map<any>;
    m.set('res', [9, 0, 0]);
    m.set('right', [0]);
    m.set('opts', ['Warszawa', 'x', 'y']);
    m.delete('st');
  });
  let q = at(boss, Q);
  assert.deepEqual([q.st, q.res, q.right, q.opts], ['done', [0, 3, 1], [1], ['Kraków', 'Warszawa', 'Gdańsk']]);
  assert.equal((await A(Q, 'again', {}, G.edit)).s, 403);
  assert.equal((await A(Q, 'again', {}, G.host)).s, 200);
  await sleep(150);
  q = at(boss, Q);
  assert.deepEqual([q.st, q.n, q.res, q.right], ['on', 0, undefined, undefined]);
  assert.equal((await answer(Q, 2, jan)).s, 200);
  assert.equal((await A(Q, 'again', { open: false }, own)).s, 200);
  await sleep(150);
  q = at(boss, Q);
  assert.deepEqual([q.st, q.n, q.res, q.host], [undefined, undefined, undefined, undefined]);
  assert.equal(rows('SELECT count(*) n FROM ask_answers WHERE el=?', Q)[0].n, 0);
  assert.deepEqual(
    (await call('GET', `/api/boards/${id}/ask/${Q}/right`, undefined, own)).j.right,
    ['Warszawa', 'nie ma takiej'],
    'the marks stay for the next round',
  );
  await push(boss, () => (boss.doc.getMap('els').get(Q) as Y.Map<any>).set('opts', ['Gdańsk', 'Kraków', 'Warszawa']));
  await A(Q, 'start');
  await answer(Q, 2, jan);
  await A(Q, 'show');
  await sleep(150);
  assert.deepEqual(at(boss, Q).right, [2], 'a mark follows its option when the order changes');
  assert.deepEqual(at(boss, Q).res, [0, 0, 1]);
});
await check(
  'limits: eight options, sixty words in a cloud, long texts cut, many answers at once slowed down',
  async () => {
    await push(boss, () => {
      put(boss.doc, 'big', {
        t: 'ask',
        x: 0,
        y: 1200,
        w: 360,
        h: 300,
        z: 6,
        ask: 'choice',
        text: 'p'.repeat(900),
        opts: Array.from({ length: 12 }, (_, i) => 'opcja ' + i + ' ' + 'x'.repeat(200)),
      });
      put(boss.doc, 'cloud', { t: 'ask', x: 400, y: 1200, w: 360, h: 300, z: 7, ask: 'words', text: 'Chmura' });
    });
    const t = await token('read'),
      e = (await api('GET', `/boards/${id}/elements/big`, undefined, t)).j;
    assert.equal(e.options.length, 8);
    assert.ok(e.options.every((o: string) => o.length === 120));
    assert.equal(e.text.length, 300);
    await A('cloud', 'start');
    const people = await Promise.all(Array.from({ length: 24 }, (_, i) => enter('comment', 'Gość ' + i)));
    await Promise.all(
      people.map((ck, i) => answer('cloud', [`słowo${i}a`, `słowo${i}b`, i % 2 ? 'wspólne' : `słowo${i}c`], ck)),
    );
    await sleep(150);
    assert.equal(at(boss, 'cloud').n, 24);
    await A('cloud', 'show');
    await sleep(150);
    const res = at(boss, 'cloud').res;
    assert.equal(res.length, 60);
    assert.deepEqual(res[0], ['wspólne', 12]);
    await A('cloud', 'again');
    const many = await Promise.all(Array.from({ length: 130 }, () => answer('cloud', ['a'], people[0])));
    assert.ok(many.filter((r) => r.s === 429).length >= 30, 'slowed down');
    assert.equal((await answer('cloud', ['b'], people[1])).s, 200, 'others are not touched');
    await A('cloud', 'show');
  },
);
await check(
  'a copy, a file and a new board carry the question without answers; right options go only with people who may see them',
  async () => {
    await A(S, 'again');
    await answer(S, 1, jan);
    const file = JSON.parse((await call('GET', `/api/boards/${id}/export/json`, undefined, own)).t),
      fq = file.els.find((e: any) => e.id === Q),
      fs = file.els.find((e: any) => e.id === S);
    for (const e of [fq, fs])
      for (const k of ['st', 'n', 'res', 'right', 'host']) assert.equal(e[k], undefined, 'file: ' + k);
    assert.ok(!JSON.stringify(file).includes('"who"'));
    const copy = (await call('POST', `/api/boards/${id}/copy`, { title: 'Kopia szefa' }, own)).j.id,
      cc = await conn(own, copy);
    for (const k of [Q, W, S])
      for (const f of ['st', 'n', 'res', 'right', 'host']) assert.equal(at(cc, k)[f], undefined, `copy ${k}.${f}`);
    cc.ws.close();
    assert.deepEqual((await call('GET', `/api/boards/${copy}/ask/${Q}/right`, undefined, own)).j.right, [
      'Warszawa',
      'nie ma takiej',
    ]);
    assert.equal(rows('SELECT count(*) n FROM ask_answers WHERE board_id=?', copy)[0].n, 0);
    const janCopy = (await call('POST', `/api/boards/${id}/copy`, { title: 'Kopia Jana' }, jan)).j.id;
    assert.deepEqual(
      (await call('GET', `/api/boards/${janCopy}/ask/${Q}/right`, undefined, jan)).j,
      { right: [] },
      'an editor does not get the marks by copying the board',
    );
    assert.ok(!(await call('GET', `/api/boards/${id}/export/json`, undefined, jan)).t.includes('askRight'));
    const fromFile = (
      await call('POST', '/api/boards', { title: 'Z pliku', els: file.els, askRight: file.askRight }, ewa)
    ).j.id;
    assert.deepEqual((await call('GET', `/api/boards/${fromFile}/ask/${Q}/right`, undefined, ewa)).j.right, [
      'Warszawa',
      'nie ma takiej',
    ]);
    // a duplicate on the same board, as the browser makes it: the marks go only with somebody who may see them, or an editor could open the copy, show its result and know the answers before the others
    await push(co, () =>
      put(co.doc, 'twin', {
        t: 'ask',
        x: 0,
        y: 1600,
        w: 360,
        h: 260,
        z: 8,
        ask: 'choice',
        text: 'Stolica Polski?',
        opts: ['Gdańsk', 'Kraków', 'Warszawa'],
      }),
    );
    for (const [m, u, b] of [
      ['POST', '/ask/marks', { pairs: [[Q, 'twin']] }],
      ['GET', '/ask/twin/right', undefined],
      ['POST', '/ask/twin/start', {}],
      ['POST', '/ask/twin/show', {}],
    ] as const)
      assert.equal((await call(m, `/api/boards/${id}${u}`, b, G.edit)).j.error, 'leads', 'who only edits: ' + u);
    await sleep(150);
    assert.equal(at(ed, 'twin').right, undefined, 'the copy knows nothing');
    assert.equal(at(ed, 'twin').st, undefined);
    assert.equal((await call('POST', `/api/boards/${id}/ask/marks`, { pairs: [[Q, 'twin']] }, own)).s, 200);
    assert.deepEqual((await call('GET', `/api/boards/${id}/ask/twin/right`, undefined, own)).j.right, [
      'Warszawa',
      'nie ma takiej',
    ]);
    // pasted to another board: only by somebody who may see the marks on the first one
    const far = await conn(jan, janCopy);
    await push(far, () =>
      put(far.doc, 'pasted', {
        t: 'ask',
        x: 0,
        y: 0,
        w: 360,
        h: 260,
        z: 50,
        ask: 'choice',
        text: 'Wklejone',
        opts: ['Gdańsk', 'Warszawa'],
      }),
    );
    far.ws.close();
    assert.equal(
      (await call('POST', `/api/boards/${janCopy}/ask/marks`, { from: id, pairs: [[Q, 'pasted']] }, jan)).s,
      200,
    );
    assert.deepEqual((await call('GET', `/api/boards/${janCopy}/ask/pasted/right`, undefined, jan)).j, { right: [] });
    assert.equal(
      (await call('POST', `/api/boards/${janCopy}/ask/marks`, { from: copy, pairs: [[Q, 'pasted']] }, jan)).s,
      403,
      'no board to copy from without access to it',
    );
  },
);
await check('agents: add a question with right answers, run it, and read only what everybody may read', async () => {
  const wt = await token('write'),
    pt = await token('propose'),
    add = await api(
      'POST',
      '/tools/add_elements',
      {
        board_id: id,
        elements: [
          {
            type: 'question',
            ref: 'q',
            kind: 'choice',
            text: 'Ile nóg ma pająk?',
            options: ['6', '8', '10'],
            right: [1],
          },
          { type: 'question', kind: 'scale', text: 'Nastrój', labels: ['zły', 'dobry'] },
        ],
      },
      wt,
    );
  assert.equal(add.s, 200, JSON.stringify(add.j));
  const qid =
    add.j.text.match(/q[^\w]+(\w{6,})/)?.[1] ??
    [...Object.keys(boss.doc.getMap('els').toJSON())].find((k) => at(boss, k).text === 'Ile nóg ma pająk?')!;
  await sleep(150);
  const e = at(boss, qid);
  assert.equal(e.t, 'ask');
  assert.deepEqual(e.opts, ['6', '8', '10']);
  assert.equal(e.right, undefined);
  assert.ok(e.h > 150, 'sized by its content');
  assert.deepEqual((await call('GET', `/api/boards/${id}/ask/${qid}/right`, undefined, own)).j.right, ['8']);
  const gb = (await api('POST', '/tools/get_board', { board_id: id }, wt)).j.text as string;
  assert.match(gb, /question \(choice, not open yet\): Ile nóg ma pająk\?/);
  assert.ok(
    !gb
      .split('\n')
      .filter((l) => /^\s+- (6|8|10)/.test(l))
      .some((l) => l.includes('right')),
  );
  for (const [body, why] of [
    [{ type: 'question', kind: 'words', text: 'x', options: ['a', 'b'] }, 'options'],
    [{ type: 'question', kind: 'choice', text: 'x', options: ['a', 'b'], right: [2] }, 'right'],
    [{ type: 'sticky', text: 'x', kind: 'choice' }, 'question'],
    [{ type: 'question', text: 'x', options: ['a', ' '] }, 'two'],
  ] as const) {
    const r = await api('POST', '/tools/add_elements', { board_id: id, elements: [body] }, wt);
    assert.ok(r.s >= 400 && new RegExp(why).test(JSON.stringify(r.j)), JSON.stringify(r.j));
  }
  const prop = await api(
    'POST',
    '/tools/add_elements',
    { board_id: id, elements: [{ type: 'question', text: 'W szkicu', options: ['a', 'b'], right: [0] }] },
    pt,
  );
  assert.ok(prop.s >= 400 && /proposal/.test(JSON.stringify(prop.j)));
  assert.ok(!(await everything(G.edit)).includes('W szkicu'), 'a refused call leaves nothing');
  // the agent of somebody who edits and does not lead: it marks no right answers, through any door, and nothing else of such a call stays
  assert.equal((await call('POST', `/api/boards/${id}/own-ai`, { on: true }, own)).s, 200);
  const jt = await token('write', jan),
    marks = async () => (await call('GET', `/api/boards/${id}/ask/${qid}/right`, undefined, own)).j.right;
  const bare = (
    await api(
      'POST',
      '/tools/add_elements',
      { board_id: id, elements: [{ type: 'question', ref: 'n', text: 'Bez odpowiedzi', options: ['a', 'b'] }] },
      wt,
    )
  ).j.text.match(/n[^\w]+(\w{6,})/)?.[1] as string;
  assert.ok(bare, 'a question without marks, written by the agent of the owner');
  for (const [m, p, b] of [
    ['POST', '/tools/update_elements', { board_id: id, updates: [{ id: bare, right: [0] }] }],
    ['POST', '/tools/update_elements', { board_id: id, updates: [{ id: qid, right: [0] }] }],
    [
      'PATCH',
      `/boards/${id}/elements`,
      {
        elements: [
          { id: bare, right: [0] },
          { id: qid, x: 4321 },
        ],
      },
    ],
    ['PATCH', `/boards/${id}/elements/${bare}`, { right: [1] }],
    [
      'POST',
      `/boards/${id}/elements`,
      { elements: [{ type: 'question', text: 'Podrzucone', options: ['a', 'b'], right: [0] }] },
    ],
  ] as const) {
    const r = await api(m, p, b, jt);
    assert.ok(r.s >= 400 && /lead/.test(JSON.stringify(r.j)), `${m} ${p}: ${r.s} ${JSON.stringify(r.j)}`);
  }
  assert.deepEqual(await marks(), ['8'], 'the marks of the owner stay');
  assert.deepEqual((await call('GET', `/api/boards/${id}/ask/${bare}/right`, undefined, own)).j.right, []);
  assert.notEqual(at(boss, qid).x, 4321, 'a refused call leaves nothing');
  assert.ok(!(await everything(G.edit)).includes('Podrzucone'));
  assert.equal((await api('PATCH', `/boards/${id}/elements/${bare}`, { right: [1] }, wt)).s, 200, 'who leads can');
  assert.deepEqual((await call('GET', `/api/boards/${id}/ask/${bare}/right`, undefined, own)).j.right, ['b']);
  assert.equal(
    (await api('POST', '/tools/run_question', { board_id: id, element_id: qid, action: 'start' }, pt)).s,
    403,
  );
  const run = (action: string, t = wt) =>
    api('POST', '/tools/run_question', { board_id: id, element_id: qid, action }, t);
  assert.match((await run('show')).j.message ?? '', /not open/);
  assert.equal((await run('start')).s, 200);
  assert.match((await run('start')).j.message ?? '', /already started/);
  await answer(qid, 1, G.comment);
  await answer(qid, 0, jan);
  assert.match((await api('POST', '/tools/get_board', { board_id: id }, wt)).j.text, /Ile nóg ma pająk\?/);
  assert.ok(
    !/8: \d|\(right\)/.test(
      ((await api('POST', '/tools/get_board', { board_id: id }, wt)).j.text as string)
        .split('Ile nóg ma pająk?')[1]
        .split('\n')
        .slice(0, 4)
        .join('\n'),
    ),
    'nothing about answers while open',
  );
  assert.match(
    (await api('POST', '/tools/update_elements', { board_id: id, updates: [{ id: qid, options: ['1', '2'] }] }, wt)).j
      .message ?? '',
    /answering this question now/,
  );
  assert.equal((await run('show')).s, 200);
  const after = (await api('POST', '/tools/get_board', { board_id: id }, wt)).j.text as string;
  assert.match(after, /- 8: 1 \(right\)/);
  assert.match(after, /- 6: 1\n/);
  assert.equal((await run('again')).s, 200);
  await sleep(100);
  assert.equal(at(boss, qid).st, 'on');
  await run('show');
  const viaApi = await api(
    'POST',
    `/boards/${id}/elements`,
    { elements: [{ type: 'question', kind: 'words', text: 'Przez API' }] },
    wt,
  );
  assert.equal(viaApi.s, 201);
  assert.deepEqual(
    [viaApi.j.elements[0].type, viaApi.j.elements[0].kind, viaApi.j.elements[0].state],
    ['question', 'words', 'draft'],
  );
});
await check('going back to an earlier version never opens a question again or brings answers back', async () => {
  await A(S, 'show');
  await A(S, 'again');
  await answer(S, 5, jan);
  assert.equal((await call('POST', `/api/boards/${id}/history`, { label: 'w trakcie' }, own)).s, 200);
  const snap = (await call('GET', `/api/boards/${id}/history`, undefined, own)).j.find(
    (s: any) => s.label === 'w trakcie',
  ).id;
  await A(S, 'show');
  await sleep(100);
  assert.equal(at(boss, S).st, 'done');
  assert.equal((await call('POST', `/api/boards/${id}/history/${snap}`, {}, own)).s, 200);
  await sleep(200);
  const s = at(boss, S);
  assert.deepEqual([s.st, s.n, s.res], [undefined, undefined, undefined]);
  assert.equal((await answer(S, 1, jan)).j.error, 'ask_closed');
});
await check('an account that is removed takes its answers with it', async () => {
  await A(W, 'again');
  await answer(W, ['zostaje'], G.comment);
  await answer(W, ['znika'], ewa);
  await sleep(100);
  assert.equal(at(boss, W).n, 2);
  const uid = (await call('GET', '/api/users', undefined, own)).j.find((u: any) => u.email === 'ewa@example.com').id;
  assert.equal(rows('SELECT count(*) n FROM ask_answers WHERE who=?', uid)[0].n, 1);
  assert.equal((await call('DELETE', `/api/users/${uid}`, undefined, own)).s, 200);
  await sleep(150);
  assert.equal(rows('SELECT count(*) n FROM ask_answers WHERE who=?', uid)[0].n, 0);
  assert.equal(at(boss, W).n, 1);
  await A(W, 'show');
  await sleep(100);
  assert.deepEqual(at(boss, W).res, [['zostaje', 1]]);
});
await check('a deleted question takes its answers and marks with it; a deleted board too', async () => {
  await A(Q, 'again');
  await answer(Q, 1, jan);
  assert.equal(rows('SELECT count(*) n FROM ask_answers WHERE board_id=? AND el=?', id, Q)[0].n, 1);
  await push(boss, () => boss.doc.getMap('els').delete(Q));
  assert.equal((await answer(Q, 1, jan)).s, 404);
  assert.equal(
    rows('SELECT count(*) n FROM ask_right WHERE board_id=? AND el=?', id, Q)[0].n,
    1,
    'still there, so that taking the deletion back works',
  );
  boss.ws.close();
  ed.ws.close();
  await call('DELETE', `/api/boards/${id}`, undefined, own);
  await call('POST', `/api/boards/${id}/untrash`, {}, own);
  assert.equal((await call('GET', `/api/boards/${id}/ask`, undefined, own)).s, 200);
  assert.equal(rows('SELECT count(*) n FROM ask_answers WHERE board_id=? AND el=?', id, Q)[0].n, 0);
  assert.equal(rows('SELECT count(*) n FROM ask_right WHERE board_id=? AND el=?', id, Q)[0].n, 0);
  assert.ok(rows('SELECT count(*) n FROM ask_right WHERE board_id=?', id)[0].n > 0, 'other questions keep theirs');
});
await check('a browser cannot change a running vote, start one or write the queue of hands', async () => {
  const b = (
      await call(
        'POST',
        '/api/boards',
        { title: 'Rules', els: [{ id: 'n1', t: 'sticky', x: 0, y: 0, w: 180, h: 180, z: 1, text: 'n1' }] },
        own,
      )
    ).j.id,
    c = await conn(own, b),
    m = () => c.doc.getMap<any>('meta');
  await sleep(200);
  const el = [...c.doc.getMap('els').keys()][0];
  await push(c, () => m().set('vote', { id: 'fake', on: true, per: 50, voters: 0, cast: 0, at: 1 }));
  await sleep(200);
  assert.equal(m().get('vote'), undefined);
  await push(c, () => m().set('hands', [{ u: 'x', n: 'X', at: Date.now() }]));
  await sleep(200);
  assert.equal(m().get('hands'), undefined);
  await call('POST', `/api/boards/${b}/vote/start`, { per: 1 }, own);
  await sleep(200);
  await push(c, () => m().set('vote', { ...m().get('vote'), per: 50 }));
  await sleep(200);
  assert.equal(m().get('vote').per, 1);
  assert.equal((await call('POST', `/api/boards/${b}/vote`, { el, n: 2 }, own)).j.error, 'limit');
  await call('POST', `/api/boards/${b}/vote/stop`, {}, own);
  await sleep(200);
  await push(c, () => m().delete('vote'));
  await sleep(200);
  assert.equal(m().get('vote'), undefined, 'a finished vote can be removed');
  c.ws.close();
});
await check('votes on a note that was deleted are free again', async () => {
  const n = (i: string, x: number) => ({ id: i, t: 'sticky', x, y: 0, w: 180, h: 180, z: 1, text: i }),
    b = (await call('POST', '/api/boards', { title: 'Votes', els: [n('n1', 0), n('n2', 300)] }, own)).j.id;
  const c = await conn(own, b);
  for (let i = 0; i < 50 && c.doc.getMap('els').size < 2; i++) await sleep(50);
  const [i1, i2] = [...c.doc.getMap('els').keys()];
  assert.equal((await call('POST', `/api/boards/${b}/vote/start`, { per: 2 }, own)).s, 200);
  const v1 = await call('POST', `/api/boards/${b}/vote`, { el: i1, n: 2 }, own);
  assert.equal(v1.j.left, 0, i1 + v1.t);
  assert.equal((await call('POST', `/api/boards/${b}/vote`, { el: i2, n: 1 }, own)).j.error, 'limit');
  await push(c, () => c.doc.getMap('els').delete(i1));
  await sleep(250);
  const v2 = await call('POST', `/api/boards/${b}/vote`, { el: i2, n: 2 }, own);
  assert.equal(v2.j.left, 0, v2.t);
  c.ws.close();
});
await check(
  'a vote goes only to what people see and to what the step is about; taking a vote back always works',
  async () => {
    const n = (i: string, x: number, o: object = {}) => ({
      id: i,
      t: 'sticky',
      x,
      y: 0,
      w: 180,
      h: 180,
      z: 1,
      text: i,
      ...o,
    });
    const b = (
      await call(
        'POST',
        '/api/boards',
        {
          title: 'Votes 2',
          els: [
            { id: 'frame001', t: 'frame', x: -20, y: -20, w: 420, h: 260, z: 0, text: 'Krok' },
            n('inside01', 0),
            n('inside02', 200),
            n('outside1', 600),
            n('covered1', 900, { hid: true }),
            { id: 'frame002', t: 'frame', x: 1180, y: -20, w: 240, h: 260, z: 0, text: 'Zakryta', hid: true },
            n('under001', 1200),
            {
              id: 'line0001',
              t: 'line',
              x: 0,
              y: 400,
              w: 100,
              h: 0,
              z: 9,
              from: { x: 0, y: 400 },
              to: { x: 100, y: 400 },
            },
          ],
        },
        own,
      )
    ).j.id;
    const c = await conn(own, b);
    for (let i = 0; i < 50 && c.doc.getMap('els').size < 8; i++) await sleep(50);
    assert.equal(c.doc.getMap('els').size, 8);
    const V = async (el: string, k: number) => (await call('POST', `/api/boards/${b}/vote`, { el, n: k }, own)).j;
    assert.equal((await call('POST', `/api/boards/${b}/vote/start`, { per: 3 }, own)).s, 200);
    assert.equal((await V('covered1', 1)).error, 'gone', 'not on a covered note');
    assert.equal((await V('under001', 1)).error, 'gone', 'not on what lies under a covered frame');
    assert.equal((await V('line0001', 1)).error, 'gone', 'not on a line');
    assert.equal((await V('frame001', 1)).error, 'gone', 'not on a frame');
    assert.equal((await V('outside1', 1)).left, 2);
    assert.equal((await call('POST', `/api/boards/${b}/vote/stop`, {}, own)).s, 200);
    assert.equal((await call('POST', `/api/boards/${b}/vote/start`, { per: 3, frame: 'frame001' }, own)).s, 200);
    assert.equal((await V('outside1', 1)).error, 'gone', 'not outside the frame of the step');
    assert.equal((await V('inside01', 2)).left, 1);
    assert.equal((await V('inside02', 1)).left, 0);
    await push(c, () => (c.doc.getMap('els').get('inside01') as any).set('hid', true));
    await sleep(250);
    assert.equal((await V('inside01', 3)).error, 'gone', 'covered in the meantime: no more votes on it');
    assert.equal((await V('inside01', 0)).left, 2, 'but a vote can be taken back');
    await push(c, () => c.doc.getMap('els').delete('inside02'));
    await sleep(250);
    assert.equal((await V('inside02', 0)).left, 3, 'also from a note that was deleted');
    c.ws.close();
  },
);
await check(
  'a board file as big as the export makes them can be read back, and what an export leaves out is said',
  async () => {
    const png = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
        'base64',
      ),
      files: Record<string, string> = {},
      els = [];
    for (let i = 0; i < 5; i++) {
      files[`p${i}.png`] = Buffer.concat([png, Buffer.alloc(6e6, i + 1)]).toString('base64');
      els.push({ id: 'p' + i, t: 'image', x: i * 300, y: 0, w: 200, h: 200, z: 1, text: '', src: `file:p${i}.png` });
    }
    const r = await call('POST', '/api/boards', { title: 'Big', els, files }, own);
    assert.equal(r.s, 200, r.t.slice(0, 200));
    const e = await fetch(`${B}/api/boards/${r.j.id}/export/json`, { headers: { cookie: own } });
    const j = await e.json();
    assert.equal(Object.keys(j.files).length, 5);
    assert.equal(e.headers.get('x-handyboard-left'), '0');
    assert.equal((await call('POST', '/api/boards', { title: 'Back', els: j.els, files: j.files }, own)).s, 200);
  },
);
await new Promise((r) => {
  srv.once('exit', r);
  srv.kill();
});
await check('the tables hold no names, and a board removed for good leaves nothing', () => {
  const d = new DatabaseSync(path.join(data, 'board.db'));
  d.exec('PRAGMA foreign_keys=ON');
  const cols = (t: string) => (d.prepare(`PRAGMA table_info(${t})`).all() as any[]).map((c) => c.name).sort();
  assert.deepEqual(cols('ask_answers'), ['at', 'board_id', 'el', 'val', 'who']);
  assert.deepEqual(cols('ask_right'), ['board_id', 'el', 'opts', 'who']);
  assert.ok((d.prepare('SELECT count(*) n FROM ask_right').get() as any).n > 0);
  d.prepare('DELETE FROM boards').run();
  assert.equal((d.prepare('SELECT count(*) n FROM ask_right').get() as any).n, 0);
  assert.equal((d.prepare('SELECT count(*) n FROM ask_answers').get() as any).n, 0);
  d.close();
});
assert.ok(!/TypeError|ReferenceError|SqliteError|unhandled/i.test(log), log.slice(-2000));
if (bad.length) {
  console.log(`\n${bad.length} failed: ${bad.join('; ')}`);
  process.exit(1);
}
console.log('\nQuestions keep their secrets.');
process.exit(0);
