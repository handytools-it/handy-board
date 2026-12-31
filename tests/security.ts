// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Tries to get in where one should not, and to break the board with bad data. */
import { execFileSync, spawn } from 'node:child_process';
import { crc32, deflateSync } from 'node:zlib';
import { existsSync, mkdtempSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { request } from 'node:http';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import * as Y from 'yjs';
import * as sync from 'y-protocols/sync';
import * as enc from 'lib0/encoding';
import * as dec from 'lib0/decoding';
import { chromium } from 'playwright';
import { portOf } from './ports';

const PORT = portOf(import.meta.url),
  PORT2 = portOf(import.meta.url, 1),
  B = `http://localhost:${PORT}`,
  data = mkdtempSync(path.join(tmpdir(), 'kbx-'));
let log = '';
writeFileSync(path.join(data, 'secret.txt'), 'TAJNE');
const srv = spawn(process.execPath, ['--no-warnings', 'dist/server.mjs'], {
  env: { ...process.env, DATA_DIR: data, PORT: String(PORT), SETUP_TOKEN: 't', BASE_URL: '' },
});
srv.stderr.on('data', (d) => (log += d));
srv.stdout.on('data', (d) => (log += d));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 60; i++) {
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
    console.log(`  BAD ${name}\n      ${(e as Error).message.split('\n').slice(0, 6).join('\n      ')}`);
  }
};
const call = async (m: string, p: string, b?: any, ck = '', h: any = {}) => {
  const r = await fetch(B + p, {
    method: m,
    redirect: 'manual',
    headers: {
      ...(b !== undefined && !(b instanceof Uint8Array) ? { 'content-type': 'application/json' } : {}),
      cookie: ck,
      ...h,
    },
    body:
      b === undefined
        ? undefined
        : b instanceof Uint8Array
          ? (b as any)
          : typeof b === 'string'
            ? b
            : JSON.stringify(b),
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
    h: r.headers,
    ck: r.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; '),
  };
};
const own = (
  await call('POST', '/api/setup', { token: 't', name: 'Szef', email: 'a@example.com', password: 'dlugie-haslo-1' })
).ck;
const inv = (await call('POST', '/api/invites', {}, own)).j.path.split('#')[1];
const other = (
  await call('POST', '/api/register', { token: inv, name: 'Obcy', email: 'b@example.com', password: 'dlugie-haslo-2' })
).ck;
const id = (await call('POST', '/api/boards', { title: 'Sejf' }, own)).j.id,
  id2 = (await call('POST', '/api/boards', { title: 'Obca' }, other)).j.id;
for (const role of ['view', 'comment', 'edit']) await call('POST', `/api/boards/${id}/links`, { role, on: true }, own);
const links = Object.fromEntries(
  (await call('GET', `/api/boards/${id}/share`, undefined, own)).j.links.map((l: any) => [l.role, l.token]),
);
const G: Record<string, string> = {};
for (const r of ['view', 'comment', 'edit'])
  G[r] = (await call('POST', `/api/boards/${id}/enter`, { key: links[r], name: r })).ck;
const conn = (ck: string, board = id) =>
  new Promise<{ ws: WebSocket; doc: Y.Doc; send(u: Uint8Array): void }>((res, rej) => {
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

await check('every address refuses people without access', async () => {
  const A: [string, string, any, string][] = [
    ['GET', '', , 'view'],
    ['PATCH', '', { title: 'x' }, 'edit'],
    ['DELETE', '', , 'owner'],
    ['GET', '/share', , 'edit'],
    ['POST', '/links', { role: 'view', on: true }, 'owner'],
    ['POST', '/members', { email: 'b@example.com', role: 'edit' }, 'owner'],
    ['DELETE', '/members/x', , 'owner'],
    ['POST', '/files', new Uint8Array([1]), 'edit'],
    ['POST', '/files/copy', { src: '/f/a/b.png' }, 'edit'],
    ['POST', '/files/aaaaaaaa.pdf/page/1', new Uint8Array([1]), 'edit'],
    ['POST', '/files/aaaaaaaa.pdf/text', { pages: [] }, 'edit'],
    ['POST', '/comments', { text: 'x' }, 'comment'],
    ['PATCH', '/comments/a/b', { text: 'x' }, 'comment'],
    ['DELETE', '/comments/a/b', , 'comment'],
    ['DELETE', '/comments/a', , 'comment'],
    ['POST', '/vote/start', { per: 1 }, 'edit'],
    ['POST', '/vote/stop', {}, 'edit'],
    ['POST', '/vote', { el: 'x', n: 1 }, 'comment'],
    ['GET', '/vote', , 'view'],
    ['GET', '/history', , 'edit'],
    ['POST', '/history', {}, 'edit'],
    ['POST', '/history/x', {}, 'edit'],
    ['GET', '/thumb', , 'view'],
    ['GET', '/export/json', , 'view'],
    ['POST', '/ai', { messages: [] }, 'view'],
    ['POST', '/copy', { title: 'x' }, 'view'],
  ];
  const rank: any = { none: -1, other: -1, view: 0, comment: 1, edit: 2 };
  const holes: string[] = [];
  for (const [m, p, b, need] of A)
    for (const [who, ck] of [['none', ''], ['other', other], ...Object.entries(G)] as [string, string][]) {
      if (m === 'DELETE' && p === '' && rank[who] >= 3) continue;
      const r = await call(m, `/api/boards/${id}${p}`, b, ck);
      const allowed = rank[who] >= (rank[need] ?? 3);
      if (!allowed && ![401, 403].includes(r.s)) holes.push(`${who} ${m} ${p || '/'} -> ${r.s}`);
      if (r.s >= 500) holes.push(`${who} ${m} ${p || '/'} crashed ${r.s}`);
    }
  assert.deepEqual(holes, []);
});
await check(
  'a broken cookie of another program neither hangs the live connection nor shuts the person out',
  async () => {
    await new Promise<void>((yes, no) => {
      const w = new WebSocket(`ws://localhost:${PORT}/ws/${id}`, { headers: { cookie: 'other=%E0%A4%A; ' + own } });
      const t = setTimeout(() => no(new Error('no answer')), 3000);
      w.on('error', no);
      w.on('open', () => {
        clearTimeout(t);
        w.close();
        yes();
      });
    });
  },
);
await check('one person cannot hold hundreds of connections, and other people still come in', async () => {
  const l: WebSocket[] = [];
  let refused = 0;
  for (let i = 0; i < 30; i++)
    await new Promise<void>((next) => {
      const w = new WebSocket(`ws://localhost:${PORT}/ws/${id}`, { headers: { cookie: G.view } });
      w.on('open', () => {
        l.push(w);
        next();
      });
      w.on('error', () => {
        refused++;
        next();
      });
    });
  assert.ok(l.length <= 20 && refused >= 10, `${l.length} in`);
  const c = await conn(own);
  c.ws.close();
  l.forEach((w) => w.terminate());
  await sleep(200);
});
await check('somebody who only asks and never reads is cut off', async () => {
  const c = await conn(G.view);
  const gone = new Promise<number>((y) => c.ws.on('close', (n) => y(n)));
  const e = enc.createEncoder();
  enc.writeVarUint(e, 0);
  sync.writeSyncStep1(e, new Y.Doc());
  for (let i = 0; i < 40; i++) c.send(enc.toUint8Array(e));
  assert.equal(await Promise.race([gone, sleep(3000).then(() => 0)]), 4429);
});
await check('viewers and commenters cannot change the live document', async () => {
  for (const r of ['view', 'comment']) {
    const c = await conn(G[r]);
    push(c, () => {
      raw(c.doc, 'hack' + r, { t: 'sticky', x: 0, y: 0, w: 9, h: 9, text: 'hack' });
      c.doc.getMap('meta').set('title', 'hack');
    });
    await sleep(200);
    c.ws.close();
  }
  const c = await conn(own);
  assert.equal(c.doc.getMap('els').size, 0);
  assert.notEqual(c.doc.getMap('meta').get('title'), 'hack');
  c.ws.close();
});
await check('live connection refuses strangers and foreign sites', async () => {
  for (const [ck, h] of [
    ['', {}],
    [other, {}],
    [own, { origin: 'https://evil.example' }],
  ] as [string, any][])
    await assert.rejects(
      new Promise((ok2, no) => {
        const w = new WebSocket(`ws://localhost:${PORT}/ws/${id}`, { headers: { cookie: ck, ...h } });
        w.on('open', () => {
          w.close();
          ok2(0);
        });
        w.on('error', no);
      }),
    );
});
await check('files cannot be reached outside a board', async () => {
  for (const p of [
    '/f/../secret.txt',
    '/f/%2e%2e/secret.txt',
    `/f/${id}/..%2f..%2fsecret.txt`,
    `/f/${id}/../../board.db`,
    '/assets/../server.mjs',
    '/assets/%2e%2e/%2e%2e/server.mjs',
    '/pdfjs/..%2f..%2fserver.mjs',
    '/.env',
  ]) {
    const r = await call('GET', p, undefined, own);
    assert.ok(!/TAJNE|SQLite format|createRequire/.test(r.t), p);
  }
});
await check('requests from other sites are refused, also without a cookie trick', async () => {
  for (const h of [{ origin: 'https://evil.example' }, { origin: 'null' }])
    assert.equal((await call('POST', '/api/boards', { title: 'x' }, own, h)).s, 403);
});
await check('oversized bodies are turned away', async () => {
  const big = 'x'.repeat(40e6);
  const t = Date.now();
  const r = await call('POST', '/api/login', { email: 'a@example.com', password: big }).catch(() => ({ s: 413 }));
  assert.equal(r.s, 413);
  assert.ok(Date.now() - t < 4000);
});
await check('webhooks and standing agents: only the owner, only public addresses for ordinary accounts', async () => {
  for (const u of [
    'http://example.com/h',
    'https://localhost/h',
    'https://127.0.0.1/h',
    'https://10.0.0.1/h',
    'https://192.168.1.1/h',
    'https://169.254.169.254/latest',
    'https://[::1]/h',
    'https://[::ffff:10.0.0.1]/h',
    'https://[fd00::1]/h',
    'https://user:pw@example.com/h',
    'ftp://example.com/h',
    'https://db.internal/h',
    'x',
  ])
    assert.equal((await call('POST', '/api/hooks', { url: u }, other)).s, 400, u);
  for (const ck of ['', G.view, G.comment, G.edit]) {
    assert.equal((await call('GET', '/api/hooks', undefined, ck)).s, 401);
    assert.equal((await call('POST', '/api/hooks', { url: 'https://example.com/h' }, ck)).s, 401);
  }
  assert.equal((await call('POST', '/api/hooks', { url: 'http://127.0.0.1:9/h', board_id: id2 }, own)).s, 403);
  const h = (await call('POST', '/api/hooks', { url: 'http://127.0.0.1:9/h', board_id: id }, own)).j;
  assert.ok(h.secret.length > 30);
  const mine = await call('GET', '/api/hooks', undefined, own);
  assert.equal(mine.j.length, 1);
  assert.ok(!mine.t.includes(h.secret) && !mine.t.includes('secret'));
  assert.equal((await call('GET', '/api/hooks', undefined, other)).j.length, 0);
  await call('DELETE', '/api/hooks/' + h.id, undefined, other);
  assert.equal((await call('POST', `/api/hooks/${h.id}/test`, undefined, other)).s, 404);
  assert.equal((await call('GET', '/api/hooks', undefined, own)).j.length, 1);
  await call('DELETE', '/api/hooks/' + h.id, undefined, own);
  assert.equal((await call('GET', '/api/hooks', undefined, own)).j.length, 0);
  for (const ck of ['', other, G.view, G.comment, G.edit])
    assert.ok(
      [401, 403].includes((await call('POST', `/api/boards/${id}/agents`, { role: 'scribe', provider: 'x' }, ck)).s),
    );
  for (const ck of ['', other]) assert.equal((await call('GET', `/api/boards/${id}/agents`, undefined, ck)).s, 401);
  assert.equal((await call('POST', `/api/boards/${id}/agents`, { role: 'scribe', provider: 'x' }, own)).s, 400);
  assert.equal((await call('POST', `/api/boards/${id}/agents`, { role: 'boss', provider: 'x' }, own)).s, 400);
  assert.deepEqual((await call('GET', `/api/boards/${id}/agents`, undefined, G.view)).j, []);
});
await check('tokens obey their level and their board', async () => {
  const T = async (level: string, board?: string) =>
    (await call('POST', '/api/tokens', { name: 'T', level, board }, own)).j.token;
  const rpc = async (tok: string, name: string, args: any) => {
    const r = await call(
      'POST',
      '/mcp',
      { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
      '',
      {
        authorization: 'Bearer ' + tok,
        accept: 'application/json, text/event-stream',
        'mcp-protocol-version': '2025-11-25',
      },
    );
    const m = r.t.match(/^data: (.*)$/m);
    return JSON.parse(m ? m[1] : r.t);
  };
  const own2 = (await call('POST', '/api/boards', { title: 'Druga' }, own)).j.id;
  const rd = await T('read'),
    pr = await T('propose'),
    one = await T('write', id);
  const fail = (x: any) => !!(x.error || x.result?.isError);
  assert.ok(fail(await rpc(rd, 'add_elements', { board_id: id, elements: [{ type: 'sticky', text: 'x' }] })));
  assert.ok(
    fail(await rpc(pr, 'add_elements', { board_id: id, mode: 'apply', elements: [{ type: 'sticky', text: 'x' }] })),
  );
  assert.ok(fail(await rpc(pr, 'timer', { board_id: id, minutes: 1 })));
  assert.ok(fail(await rpc(one, 'get_board', { board_id: own2 })));
  assert.ok(fail(await rpc(one, 'get_board', { board_id: id2 })));
  assert.ok(fail(await rpc(one, 'create_board', { title: 'x' })));
  assert.ok(!fail(await rpc(one, 'get_board', { board_id: id })));
  assert.ok(!JSON.stringify(await rpc(one, 'list_boards', {})).includes(own2));
  assert.equal((await call('POST', '/mcp', {}, '', { authorization: 'Bearer zly' })).s, 401);
});
await check('demo accounts are off unless asked for', async () => {
  assert.equal((await call('POST', '/api/demo', {})).s, 404);
  assert.ok(!(await call('GET', '/api/me')).j.demo);
  assert.equal(
    (
      await call('POST', '/api/register', {
        name: 'X',
        email: 'demo-x@demo.invalid',
        password: 'dlugie-haslo-1',
        token: (await call('POST', '/api/invites', {}, own)).j.path.split('#')[1],
      })
    ).s,
    400,
    'nobody can register an address that marks demo accounts',
  );
});
await check('a link preview never reaches this machine or a private network', async () => {
  const t0 = Date.now();
  for (const url of [
    `http://127.0.0.1:${PORT}/api/health`,
    `http://localhost:${PORT}/api/health`,
    'http://127.0.0.1/',
    'http://[::1]/',
    'http://169.254.169.254/latest/meta-data/',
    'http://10.0.0.1/',
    'http://192.168.1.1/admin',
    'http://0x7f.0.0.1/',
    'http://2130706433/',
    'https://user:pass@example.com/',
    'http://example.com:8080/',
    'http://printer.local/',
    'http://db.internal/',
  ]) {
    const r = await call('POST', `/api/boards/${id}/link`, { url }, own);
    assert.ok(
      (r.s === 200 && r.j.title === null && r.j.src === null) || r.s === 400,
      `${url} -> ${r.s} ${r.t.slice(0, 80)}`,
    );
  }
  assert.ok(Date.now() - t0 < 4000, 'refused without waiting for anything');
  for (const url of ['javascript:alert(1)', 'file:///etc/passwd', 'nie adres', ''])
    assert.equal((await call('POST', `/api/boards/${id}/link`, { url }, own)).s, 400, url);
  assert.ok(
    [401, 403].includes((await call('POST', `/api/boards/${id}/link`, { url: 'https://example.com/' })).s),
    'a stranger cannot ask',
  );
});
await check('a board file carries its pictures, and only real pictures', async () => {
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const el = (i: string, src: string) => ({ id: i, t: 'image', x: 0, y: 0, w: 50, h: 50, z: 1, src });
  const r = await call(
    'POST',
    '/api/boards',
    {
      title: 'Z obrazkiem',
      els: [
        el('img00001', 'file:a.png'),
        el('img00002', 'file:evil.html'),
        el('img00003', 'file:../../secret.txt'),
        el('img00004', `/f/${id2}/nic.png`),
        { id: 'note0001', t: 'sticky', x: 0, y: 0, w: 100, h: 100, z: 2, text: 'jest' },
      ],
      files: { 'a.png': png, 'evil.html': Buffer.from('<script>alert(1)</script>').toString('base64') },
    },
    own,
  );
  assert.equal(r.s, 200);
  const nid = r.j.id;
  const ex = await call('GET', `/api/boards/${nid}/export/json`, undefined, own);
  const j = JSON.parse(ex.t);
  const srcs = j.els.map((e: any) => e.src).filter(Boolean);
  assert.equal(srcs.length, 1, 'only the real picture keeps its source: ' + JSON.stringify(srcs));
  assert.ok(srcs[0].startsWith('file:') && j.files[srcs[0].slice(5)] === png, 'the export carries the picture back');
  assert.equal(j.els.length, 5);
  const back = await call('POST', '/api/boards', { title: 'Z powrotem', els: j.els, files: j.files }, other);
  assert.equal(back.s, 200);
  const j2 = JSON.parse((await call('GET', `/api/boards/${back.j.id}/export/json`, undefined, other)).t);
  assert.equal(Object.values(j2.files)[0], png, 'the picture arrives in another account');
});
await check('changing the password ends other sessions; deleting a person ends theirs', async () => {
  const again = (await call('POST', '/api/login', { email: 'b@example.com', password: 'dlugie-haslo-2' })).ck;
  assert.equal((await call('POST', '/api/account', { old: 'zle', password: 'nowe-haslo-123' }, other)).s, 403);
  const now = (await call('POST', '/api/account', { old: 'dlugie-haslo-2', password: 'nowe-haslo-123' }, other)).ck;
  assert.equal((await call('GET', '/api/boards', undefined, again)).s, 401);
  assert.equal((await call('GET', '/api/boards', undefined, now)).s, 200);
  const uid = (await call('GET', '/api/users', undefined, own)).j.find((u: any) => u.email === 'b@example.com').id;
  assert.equal((await call('GET', '/api/users', undefined, now)).s, 403);
  await call('DELETE', '/api/users/' + uid, undefined, own);
  assert.equal((await call('GET', '/api/boards', undefined, now)).s, 401);
  assert.ok(
    (await call('GET', '/api/boards', undefined, own)).j.some((b: any) => b.id === id2),
    'their boards are kept',
  );
});
await check('a wrong password does not tell whether the account exists', async () => {
  const t = async (e: string) => {
    const a = performance.now();
    const r = await call('POST', '/api/login', { email: e, password: 'x' });
    return { s: r.s, j: r.j.error, ms: performance.now() - a };
  };
  const a = await t('a@example.com'),
    b = await t('nikt@example.com');
  assert.deepEqual([a.s, a.j], [b.s, b.j]);
  assert.ok(Math.abs(a.ms - b.ms) < Math.max(a.ms, b.ms) * 0.7, `${a.ms} ${b.ms}`);
});

// ---- broken and hostile content, written by somebody who may edit
const NASTY: Record<string, any> = {
  n1: { t: 'sticky', x: 'abc', y: null, w: -5, h: 'x', text: 12345 },
  n2: { t: 'sticky', x: 1e308, y: -1e308, w: 1e308, h: 1e308, text: 'daleko' },
  n3: { t: 'line', from: 5, to: 'x' },
  n4: { t: 'line' },
  n5: { t: 'line', from: { id: 'n5' }, to: { id: 'n5' }, x: 0, y: 0 },
  n6: { t: 'table', cells: 'nie tablica', w: 100, h: 10 },
  n7: { t: 'table', cells: [null, 5, ['a', null, { b: 1 }]], cw: ['x', -1], w: 100, h: 10 },
  n8: { t: 'draw', pts: 'abc', w: 5, h: 5 },
  n9: { t: 'draw', pts: [1], w: 5, h: 5 },
  n10: { t: 'card', tags: 'nie lista', desc: { a: 1 }, who: 7, w: 200, h: 80, text: null },
  n11: { t: 'pdf', src: 'javascript:alert(1)', page: 'x', pages: -1, w: 100, h: 100 },
  n12: { t: 'image', src: 'https://evil.example/x.png', w: 100, h: 100 },
  n13: { t: 'nieznany', x: 0, y: 0, w: 50, h: 50 },
  n14: { x: 0 },
  n15: { t: 'text', text: { a: 1 }, fs: 'duży', w: 50, h: 20 },
  n16: { t: 'shape', kind: '__proto__', color: { x: 1 }, stroke: 5, w: 80, h: 60, text: ['a'] },
  n17: {
    t: 'sticky',
    x: 0,
    y: 0,
    w: 100,
    h: 100,
    text: 'x',
    href: 'javascript:window.pwned=1',
    font: 'constructor',
    by: { a: 1 },
  },
  n18: { t: 'frame', x: 0, y: 0, w: 1e9, h: 1e9, text: 5, ord: 'x' },
  n19: { t: 'stamp', text: '<img src=x onerror=window.pwned=1>', w: 50, h: 50 },
  n20: { t: 'sticky', x: 0, y: 300, w: 180, h: 180, text: 'A'.repeat(200000) },
};
const ed = await conn(G.edit);
push(ed, () => {
  for (const k in NASTY) raw(ed.doc, k, NASTY[k]);
  (ed.doc.getMap('els') as Y.Map<any>).set('n21', 'to nie jest element');
  ed.doc.getMap('threads').set('t1', { id: 't1', msgs: 'x' });
  ed.doc.getMap('threads').set('t2', null);
  ed.doc.getMap('changes').set('c1', { id: 'c1', status: 'pending', ops: null, by: {} });
  ed.doc.getMap('changes').set('c2', 7);
  ed.doc.getMap('meta').set('vote', { on: 'x' });
  ed.doc.getMap('meta').set('timer', 'x');
  ed.doc.getMap('meta').set('title', { a: 1 });
});
await sleep(1200);
await check('the server survives broken content: pictures, exports, agents', async () => {
  const f: string[] = [];
  for (const p of ['thumb', 'export/png', 'export/svg', 'export/md', 'export/json', 'history', '']) {
    const r = await call('GET', `/api/boards/${id}/${p}`.replace(/\/$/, ''), undefined, own);
    if (r.s >= 500 || r.s === 0) f.push(`${p}: ${r.s}`);
    if (p === 'export/svg') {
      assert.ok(!/<img|javascript:|evil\.example/.test(r.t));
      assert.ok(!/NaN|Infinity/.test(r.t), 'NaN in SVG');
    }
  }
  const tok = (await call('POST', '/api/tokens', { name: 'T', level: 'write' }, own)).j.token;
  for (const n of ['get_board', 'view_board', 'list_requests', 'get_change', 'get_votes']) {
    const r = await call(
      'POST',
      '/mcp',
      { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: n, arguments: { board_id: id } } },
      '',
      { authorization: 'Bearer ' + tok, accept: 'application/json, text/event-stream' },
    );
    if (/could not do that/.test(r.t) || r.s >= 500) f.push('tool ' + n);
  }
  assert.deepEqual(f, []);
});
await check("another person's browser survives it too", async () => {
  const br = await chromium.launch({
    executablePath: process.env.CHROME || '/usr/bin/google-chrome',
    args: ['--no-sandbox'],
  });
  try {
    const c = await br.newContext({ locale: 'en-US' });
    await c.addCookies(
      own.split('; ').map((x) => ({ name: x.split('=')[0], value: x.slice(x.indexOf('=') + 1), url: B })),
    );
    const p = await c.newPage();
    const errs: string[] = [];
    p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(`${B}/b/${id}#debug`);
    await p.waitForTimeout(1500);
    const st = await p.evaluate(() => {
      const E = (window as any).engine;
      if (!E) return 'no engine';
      if (!E.ready) return 'not ready';
      const s = E.make('sticky', { text: 'żyje', x: 0, y: 0 });
      E.add([s]);
      E.fitAll(false);
      E.select(E.order.map((e: any) => e.id));
      return E.els.has(s.id) ? 'works' : 'dead';
    });
    await p.waitForTimeout(700);
    for (const s of ['[aria-label="Frames and slide order"]', '[aria-label="Comments"]', '.btn.ai'])
      await p.click((s.startsWith('.btn') ? '' : '.top ') + s, { timeout: 2000 }).catch((e) => errs.push('click ' + s));
    await p.waitForTimeout(500);
    assert.deepEqual(
      { st, errs: [...new Set(errs)], pwned: await p.evaluate(() => (window as any).pwned) },
      { st: 'works', errs: [], pwned: undefined },
    );
  } finally {
    await br.close();
  }
});
await check(
  "a viewer cannot break other people's screens with a false presence, or read files of other boards through an export",
  async () => {
    const png = Uint8Array.from(
      Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
        'base64',
      ),
    );
    const mine = (await call('POST', '/api/boards', { title: 'Z plikiem' }, own)).j.id;
    const src = (await call('POST', `/api/boards/${mine}/files`, png, own)).j.src as string;
    const clean = (await call('POST', '/api/boards', { title: 'Cel' }, own)).j.id;
    await call('POST', `/api/boards/${clean}/links`, { role: 'view', on: true }, own);
    await call('POST', `/api/boards/${clean}/links`, { role: 'edit', on: true }, own);
    const l = Object.fromEntries(
      (await call('GET', `/api/boards/${clean}/share`, undefined, own)).j.links.map((x: any) => [x.role, x.token]),
    );
    const vw = (await call('POST', `/api/boards/${clean}/enter`, { key: l.view, name: 'v' })).ck,
      ee = (await call('POST', `/api/boards/${clean}/enter`, { key: l.edit, name: 'e' })).ck;
    const c = await conn(ee, clean);
    push(c, () => raw(c.doc, 'im1', { t: 'image', x: 0, y: 0, w: 50, h: 50, src }));
    await sleep(300);
    const svg = (await call('GET', `/api/boards/${clean}/export/svg`, undefined, ee)).t;
    assert.ok(svg.includes('<svg') && !svg.includes('base64,iVBOR'), 'a file of another board was drawn');
    assert.ok(
      (
        await call(
          'POST',
          '/api/boards',
          { title: 'Import', els: [{ id: 'abc1', t: 'image', x: 0, y: 0, w: 5, h: 5, src }] },
          own,
        )
      ).j.id,
    );
    c.ws.close();
    const br = await chromium.launch({
      executablePath: process.env.CHROME || '/usr/bin/google-chrome',
      args: ['--no-sandbox'],
    });
    try {
      const x = await br.newContext();
      await x.addCookies(
        own.split('; ').map((q) => ({ name: q.split('=')[0], value: q.slice(q.indexOf('=') + 1), url: B })),
      );
      const p = await x.newPage();
      const errs: string[] = [];
      p.on('pageerror', (e) => errs.push(e.message));
      await p.goto(`${B}/b/${clean}#debug`);
      await p.waitForTimeout(900);
      const v = await conn(vw, clean);
      let clock = 1;
      const say = (state: any, id = 7) => {
        const u = enc.createEncoder();
        enc.writeVarUint(u, 1);
        enc.writeVarUint(u, id);
        enc.writeVarUint(u, clock++);
        enc.writeVarString(u, JSON.stringify(state));
        const e = enc.createEncoder();
        enc.writeVarUint(e, 1);
        enc.writeVarUint8Array(e, enc.toUint8Array(u));
        v.ws.send(enc.toUint8Array(e));
        return sleep(25);
      };
      const J: any[] = [5, 'x', [], {}, { a: 1 }, { x: 'y' }, -1, 1e308];
      for (const j of J) {
        await say(j);
        await say({ name: j });
        await say({
          name: 'Zły',
          color: j,
          cursor: j,
          view: j,
          sel: j,
          ed: j,
          pres: j,
          lead: j,
          laser: j,
          call: j,
          doing: j,
          uid: j,
        });
        await say({
          name: 'Zły',
          sel: [j],
          ed: { id: j, at: j, since: j },
          view: { x: j, y: j, w: j, h: j },
          cursor: { x: j, y: j },
        });
      }
      const seen = () =>
        p.evaluate(() => {
          const E = (window as any).engine;
          return E.peers()
            .filter((q: any) => q.id === 7 || q.id === E.doc.clientID || (q.id > 90 && q.id < 200))
            .map((q: any) => [q.name, !!q.agent, !!q.ed, q.lead ?? 0]);
        });
      await say({
        name: 'Szef',
        uid: 'x',
        agent: true,
        ed: { id: 'im1', since: 1, at: Date.now() },
        lead: Date.now(),
        call: Date.now(),
      });
      await sleep(150);
      assert.deepEqual(await seen(), [['v', false, false, 0]], 'a viewer borrowed a name or held a note');
      const victim = await p.evaluate(() => (window as any).engine.doc.clientID);
      clock = 1e6;
      await say({ name: 'Zły' }, victim);
      clock = 2e6;
      for (let i = 100; i < 140; i++) await say({ name: 'Tłum' }, i);
      await sleep(150);
      assert.ok((await seen()).length <= 4, 'one person looks like a crowd');
      assert.equal(await p.evaluate(() => (window as any).engine.net.aware.getLocalState().name), 'Szef');
      await p.waitForTimeout(700);
      assert.equal(
        await p.evaluate(() => {
          const E = (window as any).engine;
          E.emit('ui', 'aware');
          return E.peers().length > 0;
        }),
        true,
      );
      await p.click('.people');
      await p.waitForTimeout(300);
      assert.deepEqual([...new Set(errs)], []);
      v.ws.close();
    } finally {
      await br.close();
    }
  },
);
await check('garbage on the live connection does not hurt', async () => {
  const c = await conn(G.edit);
  for (const b of [[], [0], [0, 2, 255, 255, 255, 255, 15], [1, 200, 1], [9, 5, 1], [250, 250], Array(5000).fill(255)])
    c.send(new Uint8Array(b));
  await sleep(300);
  c.ws.close();
  assert.equal((await call('GET', '/api/health')).s, 200);
});
await check('importing a broken file is refused or repaired', async () => {
  const r = await call(
    'POST',
    '/api/boards',
    {
      title: 'Import',
      els: [
        { id: 'abc1', t: 'sticky', x: 'NaN', text: { a: 1 } },
        { id: 'abc2', t: 'line', from: null },
        { id: 'abc3', t: '__proto__' },
      ],
    },
    own,
  );
  if (r.s === 200)
    for (const p of ['thumb', 'export/svg', 'export/md'])
      assert.ok((await call('GET', `/api/boards/${r.j.id}/${p}`, undefined, own)).s < 500, p);
  assert.ok(r.s < 500);
});
await check('a copy holds only what the person may see, and only files that are on it', async () => {
  const b = (await call('POST', '/api/boards', { title: 'Do kopii' }, own)).j.id;
  for (const role of ['view', 'edit']) await call('POST', `/api/boards/${b}/links`, { role, on: true }, own);
  const png = Uint8Array.from(
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64',
    ),
  );
  const src = (await call('POST', `/api/boards/${b}/files`, png, own)).j.src as string;
  assert.ok(src);
  const c = await conn(own, b);
  push(c, () => {
    raw(c.doc, 'hid1', { t: 'sticky', x: 0, y: 0, w: 100, h: 100, text: 'UKRYTE-1', hid: true });
    raw(c.doc, 'fr1', { t: 'frame', x: 500, y: 0, w: 400, h: 400, text: 'RAMKA-2', hid: true });
    raw(c.doc, 'in1', { t: 'image', x: 520, y: 40, w: 100, h: 100, src });
    raw(c.doc, 'jaw1', { t: 'sticky', x: 0, y: 300, w: 100, h: 100, text: 'JAWNE' });
    raw(c.doc, 'pry1', { t: 'sticky', x: 200, y: 300, w: 100, h: 100, text: 'PRYWATNE-3', pv: 'r1' });
    c.doc.getMap('meta').set('priv', { id: 'r1', by: 'x' });
  });
  await sleep(300);
  const other = (
    await call('POST', '/api/register', {
      token: (await call('POST', '/api/invites', {}, own)).j.path.split('#')[1],
      name: 'Kopista',
      email: 'kopia@example.com',
      password: 'dlugie-haslo-1',
    })
  ).ck;
  const key = (await call('GET', `/api/boards/${b}/share`, undefined, own)).j.links.find(
    (l: any) => l.role === 'view',
  ).token;
  const g = (await call('POST', `/api/boards/${b}/enter`, { key, name: 'x' }, other)).ck;
  const r = await call('POST', `/api/boards/${b}/copy`, { title: 'Kopia' }, other + '; ' + g);
  assert.equal(r.s, 200, r.t);
  const json = (await call('GET', `/api/boards/${r.j.id}/export/json`, undefined, other)).t;
  assert.ok(json.includes('JAWNE'));
  for (const w of ['UKRYTE-1', 'PRYWATNE-3', 'files']) assert.ok(!json.includes(w), w + ' got out');
  assert.equal((await call('GET', src.replace(b, r.j.id), undefined, other)).s, 404);
  const o = await conn(other, r.j.id);
  push(o, () => raw(o.doc, 'obcy1', { t: 'image', x: 0, y: 900, w: 100, h: 100, src }));
  await sleep(300);
  const taken = (await call('GET', `/api/boards/${r.j.id}/export/json`, undefined, other)).j;
  o.ws.close();
  assert.ok(taken.els.some((e: any) => e.id === 'obcy1'));
  assert.ok(!taken.files, 'the file of another board came out in an export');
  const mine = await call('POST', `/api/boards/${b}/copy`, { title: 'Moja kopia' }, own);
  const all = (await call('GET', `/api/boards/${mine.j.id}/export/json`, undefined, own)).t;
  for (const w of ['UKRYTE-1', 'RAMKA-2', 'files']) assert.ok(all.includes(w), 'the owner copies everything: ' + w);
  c.ws.close();
});
await check(
  'somebody who only comments cannot pin a comment to what is covered and so learn where it lies',
  async () => {
    const b = (await call('POST', '/api/boards', { title: 'Pod zasłoną' }, own)).j.id;
    await call('POST', `/api/boards/${b}/links`, { role: 'comment', on: true }, own);
    const c = await conn(own, b);
    push(c, () => {
      raw(c.doc, 'fr1', { t: 'frame', x: 5000, y: 7000, w: 400, h: 400, text: 'RAMKA', hid: true });
      raw(c.doc, 'in1', { t: 'sticky', x: 5020, y: 7040, w: 100, h: 100, text: 'W ŚRODKU' });
      raw(c.doc, 'jaw1', { t: 'sticky', x: 0, y: 300, w: 100, h: 100, text: 'JAWNE' });
    });
    await sleep(300);
    const key = (await call('GET', `/api/boards/${b}/share`, undefined, own)).j.links.find(
      (l: any) => l.role === 'comment',
    ).token;
    const g = (await call('POST', `/api/boards/${b}/enter`, { key, name: 'Komentuje' })).ck;
    const say = async (el: string) => {
      const r = await call('POST', `/api/boards/${b}/comments`, { text: 'Co tu jest?', el, x: 10, y: 20 }, g);
      assert.equal(r.s, 200, r.t);
      await sleep(150);
      return (c.doc.getMap('threads').get(r.j.id) as any) ?? {};
    };
    const open = await say('jaw1');
    assert.equal(open.el, 'jaw1', 'what is in the open takes a comment as before');
    const covered = await say('in1');
    assert.deepEqual(
      [covered.el, covered.dx, covered.dy, covered.x, covered.y],
      [undefined, undefined, undefined, 10, 20],
    );
    c.ws.close();
  },
);
await check('one picture used many times is written once, and a picture too big to unpack is refused', async () => {
  const b = (await call('POST', '/api/boards', { title: 'Obrazki' }, own)).j.id;
  const png = Uint8Array.from(
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64',
    ),
  );
  const src = (await call('POST', `/api/boards/${b}/files`, png, own)).j.src;
  const c = await conn(own, b);
  push(c, () => {
    for (let i = 0; i < 50; i++) raw(c.doc, 'im' + i, { t: 'image', x: i * 30, y: 0, w: 20 + i, h: 20, src });
  });
  await sleep(300);
  const svg = (await call('GET', `/api/boards/${b}/export/svg`, undefined, own)).t;
  assert.equal(svg.split('base64,').length - 1, 1);
  assert.equal(svg.split('<use ').length - 1, 49);
  assert.equal((await call('GET', `/api/boards/${b}/export/png`, undefined, own)).s, 200);
  c.ws.close();
  const bomb = Buffer.from(png);
  bomb.writeUInt32BE(40000, 16);
  bomb.writeUInt32BE(40000, 20);
  assert.equal((await call('POST', `/api/boards/${b}/files`, new Uint8Array(bomb), own)).j.error, 'file_type');
});
await check('a dozen huge pictures in small files do not take the memory of the server', async () => {
  const chunk = (t: string, d: Buffer) => {
    const n = Buffer.alloc(4),
      x = Buffer.concat([Buffer.from(t), d]),
      c = Buffer.alloc(4);
    n.writeUInt32BE(d.length);
    c.writeUInt32BE(crc32(x));
    return Buffer.concat([n, x, c]);
  };
  const huge = (w: number, h: number) => {
    const i = Buffer.alloc(13);
    i.writeUInt32BE(w, 0);
    i.writeUInt32BE(h, 4);
    i[8] = 8;
    i[9] = 0;
    return Buffer.concat([
      Buffer.from('89504e470d0a1a0a', 'hex'),
      chunk('IHDR', i),
      chunk('IDAT', deflateSync(Buffer.alloc((w + 1) * h))),
      chunk('IEND', Buffer.alloc(0)),
    ]);
  };
  const b = (
    await call(
      'POST',
      '/api/boards',
      {
        title: 'Big pictures',
        els: Array.from({ length: 14 }, (_, i) => ({
          id: 'big' + i,
          t: 'image',
          x: i * 120,
          y: 0,
          w: 100,
          h: 100,
          z: i + 1,
          src: 'file:big',
        })),
        files: { big: huge(9900, 9900).toString('base64') },
      },
      own,
    )
  ).j.id;
  assert.ok(b);
  let top = 0;
  const look = () => {
    top = Math.max(top, +execFileSync('ps', ['-o', 'rss=', '-p', String(srv.pid)], { encoding: 'utf8' }) / 1024);
  };
  const h = setInterval(look, 60);
  try {
    assert.equal((await call('GET', `/api/boards/${b}/export/png`, undefined, own)).s, 200);
  } finally {
    clearInterval(h);
  }
  assert.ok(top > 0 && top < 1700, `the server took ${Math.round(top)} MB`);
  console.log(`      at most ${Math.round(top)} MB`);
});
await check('a refused import leaves no files behind', async () => {
  const before = readdirSync(path.join(data, 'files')).length;
  const r = await call(
    'POST',
    '/api/boards',
    {
      title: 'x',
      els: [{ id: 'a1', t: 'nie-ma', src: 'file:a' }],
      files: { a: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==' },
    },
    own,
  );
  assert.equal(r.s, 400);
  assert.equal(readdirSync(path.join(data, 'files')).length, before);
});
await check(
  'an agent limited to a board that is gone gets nothing, not everything; diagrams and requests have limits',
  async () => {
    assert.equal(
      (await call('POST', '/api/tokens', { name: 'a', level: 'write', board: 'niemataki' }, own)).j.error,
      'no_board',
    );
    assert.equal((await call('POST', '/api/tokens', { name: 'a', level: 'admin' }, own)).j.error, 'bad_level');
    const t = (await call('POST', '/api/tokens', { name: 'a', level: 'write' }, own)).j.token;
    const b = (await call('POST', '/api/boards', { title: 'D' }, own)).j.id;
    for (const x of [
      { outline: Array.from({ length: 400 }, (_, i) => '  - p' + i).join('\n') },
      { mermaid: 'flowchart TB\na --' + ' '.repeat(40000) + 'b' },
      { outline: 'x'.repeat(60000) },
    ]) {
      const at = Date.now();
      const r = await call('POST', '/api/v1/tools/add_diagram', { board_id: b, ...x }, '', {
        authorization: 'Bearer ' + t,
      });
      assert.ok(r.s >= 400, r.t.slice(0, 200));
      assert.ok(Date.now() - at < 2000);
    }
    const cl = (
      await call('POST', '/oauth/register', { client_name: 'Obcy', redirect_uris: ['https://gdzie-indziej.example/'] })
    ).j.client_id;
    const go = (q: string) =>
      call(
        'GET',
        `/oauth/authorize?client_id=${cl}&redirect_uri=${encodeURIComponent('https://gdzie-indziej.example/')}&${q}`,
      );
    assert.equal((await go('response_type=x')).s, 400, 'no way out to a strange page');
    assert.equal((await go('response_type=code&code_challenge_method=S256&code_challenge=krotkie')).s, 400);
    let last = 0;
    for (let i = 0; i < 70; i++)
      last = (await go(`response_type=code&code_challenge_method=S256&code_challenge=${'a'.repeat(43)}`)).s;
    assert.equal(last, 429);
  },
);
await check('ending a session closes its open boards at once', async () => {
  const inv2 = (await call('POST', '/api/invites', {}, own)).j.path.split('#')[1];
  const ck = (
    await call('POST', '/api/register', {
      token: inv2,
      name: 'Ula',
      email: 'ula@example.com',
      password: 'dlugie-haslo-1',
    })
  ).ck;
  const b = (await call('POST', '/api/boards', { title: 'U' }, ck)).j.id;
  const c = await conn(ck, b);
  let code = 0;
  c.ws.on('close', (x) => (code = x));
  await call('POST', '/api/logout', {}, ck);
  await sleep(200);
  assert.equal(code, 4403);
});
await check(
  'deleting an account: the visits made with a link end, and people on the boards left behind keep working',
  async () => {
    const reg = async (n: string) =>
      (
        await call('POST', '/api/register', {
          token: (await call('POST', '/api/invites', {}, own)).j.path.split('#')[1],
          name: n,
          email: `${n.toLowerCase()}@example.com`,
          password: 'dlugie-haslo-1',
        })
      ).ck;
    const iza = await reg('Iza'),
      leon = await reg('Leon');
    const users = (await call('GET', '/api/users', undefined, own)).j;
    const izaId = users.find((u: any) => u.email === 'iza@example.com').id;
    const left = (await call('POST', '/api/boards', { title: 'Zostaje' }, iza)).j.id;
    assert.equal(
      (await call('POST', `/api/boards/${left}/members`, { email: 'leon@example.com', role: 'edit' }, iza)).s,
      200,
    );
    const visited = (await call('POST', '/api/boards', { title: 'Z linkiem' }, leon)).j.id;
    await call('POST', `/api/boards/${visited}/links`, { role: 'edit', on: true }, leon);
    const key = (await call('GET', `/api/boards/${visited}/share`, undefined, leon)).j.links.find(
      (l: any) => l.role === 'edit',
    ).token;
    const visit = (await call('POST', `/api/boards/${visited}/enter`, { key, name: 'Iza' }, iza)).ck;
    const both = iza + '; ' + visit;
    assert.equal((await call('GET', `/api/boards/${visited}`, undefined, both)).s, 200);
    const stays = await conn(leon, left),
      goes = await conn(both, visited),
      goes2 = await conn(iza, left);
    const code = { stays: 0, goes: 0, goes2: 0 };
    stays.ws.on('close', (x) => (code.stays = x));
    goes.ws.on('close', (x) => (code.goes = x));
    goes2.ws.on('close', (x) => (code.goes2 = x));
    assert.equal((await call('DELETE', '/api/users/' + izaId, undefined, own)).s, 200);
    await sleep(250);
    assert.deepEqual(code, { stays: 0, goes: 4403, goes2: 4403 });
    for (const ck of [visit, both])
      assert.ok((await call('GET', `/api/boards/${visited}`, undefined, ck)).s >= 400, 'the old visit opens nothing');
    push(stays, () =>
      raw(stays.doc, 'po_usunieciu', { t: 'sticky', x: 0, y: 0, w: 180, h: 180, z: 1, text: 'pracujemy dalej' }),
    );
    await sleep(250);
    const boss = await conn(own, left);
    assert.ok(boss.doc.getMap('els').has('po_usunieciu'), 'the administrator owns the board now and sees the work');
    stays.ws.close();
    boss.ws.close();
  },
);
// ---- found by the review of 30 December 2026
const join2 = async (n: string) =>
  (
    await call('POST', '/api/register', {
      token: (await call('POST', '/api/invites', {}, own)).j.path.split('#')[1],
      name: n,
      email: `${n.toLowerCase()}@example.com`,
      password: 'dlugie-haslo-1',
    })
  ).ck;
const bob = await join2('Bob'),
  ada = await join2('Ada');
const idOf = async (n: string) =>
  (await call('GET', '/api/users', undefined, own)).j.find((u: any) => u.email === n + '@example.com').id;
const bobId = await idOf('bob'),
  adaId = await idOf('ada');
const board2 = async (ck: string, role = 'edit') => {
  const b = (await call('POST', '/api/boards', { title: 'Druga' }, ck)).j.id;
  const key = async (r: string) => {
    await call('POST', `/api/boards/${b}/links`, { role: r, on: true }, ck);
    return (await call('GET', `/api/boards/${b}/share`, undefined, ck)).j.links.find((l: any) => l.role === r).token;
  };
  return { b, key, first: await key(role) };
};
const roleIn = async (b: string, ck: string) => {
  const r = await call('GET', `/api/boards/${b}`, undefined, ck);
  return r.s === 200 ? r.j.role : null;
};
await check(
  'a co-host is one person before and after signing in: the role can be taken away, and signing out ends it',
  async () => {
    const { b, first } = await board2(own);
    const g = (await call('POST', `/api/boards/${b}/enter`, { key: first, name: 'Bob gosc' })).ck;
    const gid = (await call('GET', `/api/boards/${b}`, undefined, g)).j.me.id;
    assert.equal((await call('POST', `/api/boards/${b}/host`, { id: gid, on: true }, own)).s, 200);
    assert.equal(await roleIn(b, g), 'owner');
    const both = bob + '; ' + g;
    assert.equal(await roleIn(b, both), 'owner');
    assert.deepEqual(
      (await call('GET', `/api/boards/${b}/share`, undefined, own)).j.hosts.map((h: any) => h.id),
      [bobId],
      'the list names the account',
    );
    assert.equal(await roleIn(b, g), 'edit', 'signed out: a guest again');
    assert.equal((await call('POST', `/api/boards/${b}/host`, { id: bobId, on: false }, own)).s, 200);
    assert.equal(await roleIn(b, both), 'edit');
    assert.equal((await call('POST', `/api/boards/${b}/out`, { id: bobId }, own)).s, 200);
    assert.equal(await roleIn(b, both), null, 'shown out by the account, the guest visit goes too');
    assert.equal(await roleIn(b, g), null);
  },
);
await check('a person is added as a co-host in one step, and loses it with another right', async () => {
  const { b } = await board2(own);
  const add = (x: any, ck = own) => call('POST', `/api/boards/${b}/members`, x, ck),
    email = 'bob@example.com';
  assert.equal((await add({ email, role: 'edit', host: true })).s, 200);
  assert.equal(await roleIn(b, bob), 'owner');
  assert.deepEqual(
    (await call('GET', `/api/boards/${b}/share`, undefined, own)).j.hosts.map((h: any) => h.id),
    [bobId],
  );
  assert.equal((await add({ email, role: 'view', host: false })).s, 200);
  assert.equal(await roleIn(b, bob), 'view');
  assert.equal((await add({ email, role: 'view', host: true })).s, 400, 'a co-host who may only look makes no sense');
  assert.equal((await add({ email, role: 'owner', host: true }, bob)).s, 403);
});
await check('the role of a co-host does not come back: a new link, a new owner', async () => {
  const { b, key, first } = await board2(own);
  const g = (await call('POST', `/api/boards/${b}/enter`, { key: first, name: 'Gosc' })).ck;
  const gid = (await call('GET', `/api/boards/${b}`, undefined, g)).j.me.id;
  await call('POST', `/api/boards/${b}/host`, { id: gid, on: true }, own);
  await call('POST', `/api/boards/${b}/links`, { role: 'edit', on: false }, own);
  assert.equal(await roleIn(b, g), null);
  const again = (await call('POST', `/api/boards/${b}/enter`, { key: await key('view'), name: 'Gosc' }, g)).ck || g;
  assert.equal(await roleIn(b, again), 'view');
  await call('POST', `/api/boards/${b}/members`, { email: 'bob@example.com', role: 'edit' }, own);
  await call('POST', `/api/boards/${b}/members`, { email: 'ada@example.com', role: 'edit' }, own);
  await call('POST', `/api/boards/${b}/host`, { id: bobId, on: true }, own);
  assert.equal(await roleIn(b, bob), 'owner');
  assert.equal((await call('POST', `/api/boards/${b}/owner`, { id: adaId }, own)).s, 200);
  assert.equal(await roleIn(b, bob), 'edit');
});
await check(
  'addresses of people are not given to somebody who only has a link, with or without an account',
  async () => {
    const { b, first } = await board2(own);
    await call('POST', `/api/boards/${b}/members`, { email: 'ada@example.com', role: 'edit' }, own);
    const g = (await call('POST', `/api/boards/${b}/enter`, { key: first, name: 'Bob' }, bob)).ck;
    const both = bob + '; ' + g;
    const see = async (ck: string) => (await call('GET', `/api/boards/${b}/share`, undefined, ck)).t;
    assert.doesNotMatch(await see(both), /@example\.com/);
    assert.match(await see(ada), /a@example\.com/);
    await call('POST', `/api/boards/${b}/host`, { id: bobId, on: true }, own);
    assert.equal(await roleIn(b, both), 'owner');
    assert.doesNotMatch(await see(both), /@example\.com/, 'nor to such a co-host');
  },
);
await check('one picture shown thousands of times is copied once, and previews of a board are counted', async () => {
  const { b } = await board2(ada);
  const png = Buffer.concat([
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64',
    ),
    Buffer.alloc(3e6),
  ]);
  const src = (await call('POST', `/api/boards/${b}/files`, new Uint8Array(png), ada)).j.src;
  assert.ok(src);
  const t = Date.now();
  const r = await call(
    'POST',
    '/api/boards',
    {
      title: 'Kopie',
      els: Array.from({ length: 12000 }, (_, i) => ({ id: 'p' + i, t: 'image', x: i, y: 0, w: 20, h: 20, z: i, src })),
    },
    ada,
  );
  assert.equal(r.s, 200, r.t.slice(0, 200));
  assert.ok(Date.now() - t < 15000, `${Date.now() - t} ms`);
  assert.equal(readdirSync(path.join(data, 'files', r.j.id)).length, 1);
  let last = 0;
  for (let i = 0; i < 130 && last !== 429; i++)
    last = (await call('GET', `/api/boards/${b}/face?what=auto`, undefined, ada)).s;
  assert.equal(last, 429);
  last = 0;
  for (let i = 0; i < 70 && last !== 429; i++) last = (await call('POST', '/api/confirm/options', {}, ada)).s;
  assert.equal(last, 429);
});
await check('a picture that hides its size, and a page picture with too many pixels, are refused', async () => {
  const { b } = await board2(ada);
  assert.notEqual(
    (await call('POST', `/api/boards/${b}/files`, new Uint8Array(Buffer.from('ffd8ffe000104a46494600', 'hex')), ada)).s,
    200,
  );
  // a size of zero is no size: the real one could come later in the file, past the count of pixels
  for (const zero of ['ffd8ffc00011080000001003011100021100031100', 'ffd8ffc00011080010000003011100021100031100'])
    assert.notEqual(
      (await call('POST', `/api/boards/${b}/files`, new Uint8Array(Buffer.from(zero, 'hex')), ada)).s,
      200,
      zero,
    );
  const pdf = (await call('POST', `/api/boards/${b}/files`, new Uint8Array(Buffer.from('%PDF-1.4 made up')), ada)).j
    .src;
  const big = Buffer.from('ffd8ffc0001108ffffffff03011100021100031100', 'hex');
  assert.notEqual(
    (await call('POST', `/api/boards/${b}/files/${pdf.split('/').pop()}/page/1`, new Uint8Array(big), ada)).s,
    200,
  );
});
await check(
  'what a browser leaves next to a file (the text of a PDF for agents, pictures of pages, a small copy) is taken once, and only from who added the file or leads the board',
  async () => {
    const { b } = await board2(own);
    for (const n of ['bob', 'ada'])
      assert.equal(
        (await call('POST', `/api/boards/${b}/members`, { email: n + '@example.com', role: 'edit' }, own)).s,
        200,
      );
    const add = async (ck: string, words: string) =>
      (await call('POST', `/api/boards/${b}/files`, new Uint8Array(Buffer.from('%PDF-1.4 ' + words)), ck)).j.src
        .split('/')
        .pop() as string;
    const page = new Uint8Array(Buffer.from('ffd8ffc00011080010001003011100021100031100', 'hex'));
    const kept = (f: string) => {
      const p = path.join(data, 'files', b, f);
      return existsSync(p) ? readFileSync(p, 'utf8') : null;
    };
    // Bob added the file. Ada edits the board too, but leaves nothing next to his file
    const f = await add(bob, 'zmyslony pierwszy');
    assert.equal((await call('POST', `/api/boards/${b}/files/${f}/text`, { pages: ['Podłożony tekst'] }, ada)).s, 403);
    assert.equal((await call('POST', `/api/boards/${b}/files/${f}/page/1`, page, ada)).s, 403);
    assert.equal(
      (await call('POST', `/api/boards/${b}/files/${f.replace('.pdf', '.p1.jpg')}/small`, page, ada)).s,
      403,
    );
    assert.deepEqual(
      readdirSync(path.join(data, 'files', b)).filter((x) => x !== f),
      [],
    );
    // Bob does, and what he left stays, whoever sends something else later
    assert.equal((await call('POST', `/api/boards/${b}/files/${f}/text`, { pages: ['Prawdziwy tekst'] }, bob)).s, 200);
    assert.equal((await call('POST', `/api/boards/${b}/files/${f}/page/1`, page, bob)).s, 200);
    for (const ck of [bob, own])
      assert.equal((await call('POST', `/api/boards/${b}/files/${f}/text`, { pages: ['Inny tekst'] }, ck)).s, 200);
    assert.equal(kept(f.replace('.pdf', '.txt.json')), JSON.stringify(['Prawdziwy tekst']));
    // somebody who leads the board fills in what is missing for a file of anybody
    const g = await add(bob, 'zmyslony drugi');
    assert.equal((await call('POST', `/api/boards/${b}/files/${g}/text`, { pages: ['Od prowadzącej'] }, own)).s, 200);
    assert.equal(kept(g.replace('.pdf', '.txt.json')), JSON.stringify(['Od prowadzącej']));
    // the same file added again gives Ada nothing: not by sending it, not by copying it onto the board it is on. Otherwise she could put words of her own under a file of Bob whose browser had not finished
    const h = await add(bob, 'zmyslony trzeci');
    assert.equal(await add(ada, 'zmyslony trzeci'), h);
    assert.equal((await call('POST', `/api/boards/${b}/files/copy`, { src: `/f/${b}/${h}` }, ada)).s, 200);
    assert.equal((await call('POST', `/api/boards/${b}/files/${h}/text`, { pages: ['Podłożony tekst'] }, ada)).s, 403);
    assert.equal((await call('POST', `/api/boards/${b}/files/${h}/page/2`, page, ada)).s, 403);
    assert.equal(kept(h.replace('.pdf', '.txt.json')), null);
    // and takes nothing from Bob
    assert.equal(await add(bob, 'zmyslony trzeci'), h);
    assert.equal((await call('POST', `/api/boards/${b}/files/${h}/page/2`, page, bob)).s, 200);
  },
);
await check(
  'previews for the list: one person with many boards takes one place in the line of pictures, and a long list still gets all of them',
  async () => {
    const els = Array.from({ length: 1500 }, (_, i) => ({
      id: 'n' + String(i).padStart(7, '0'),
      t: 'sticky',
      x: (i % 50) * 200,
      y: Math.floor(i / 50) * 200,
      w: 180,
      h: 180,
      z: i + 1,
      text: 'Zmyślona ' + i,
    }));
    const lena = await join2('Lena');
    const many: string[] = [];
    for (let i = 0; i < 40; i++)
      many.push((await call('POST', '/api/boards', { title: 'Lista ' + i, els }, lena)).j.id);
    assert.ok(many.every(Boolean));
    const hers = (await call('POST', '/api/boards', { title: 'Jedna', els: els.slice(0, 5) }, ada)).j.id;
    const list = Promise.all(many.map((b) => call('GET', `/api/boards/${b}/thumb`, undefined, lena)));
    await sleep(150);
    const png = await call('GET', `/api/boards/${hers}/export/png`, undefined, ada);
    assert.equal(png.s, 200, 'somebody else gets a picture while the list of Lena is being drawn');
    assert.deepEqual([...new Set((await list).map((r) => r.s))], [200], 'and Lena gets every preview of her list');
    // asking again and again for what is already drawn is cheap, and still has an end
    let last = 0,
      n = 0;
    for (; n < 700 && last !== 429; n += 50)
      last = (
        await Promise.all(
          Array.from({ length: 50 }, () => call('GET', `/api/boards/${many[0]}/thumb`, undefined, lena)),
        )
      ).reduce((m, r) => Math.max(m, r.s), 0);
    assert.equal(last, 429);
    assert.ok(n >= 550, 'a long list that refreshes itself is far from the limit: ' + n);
    for (const b of many) await call('DELETE', `/api/boards/${b}`, undefined, lena);
  },
);
await check(
  'a file of a board is sent piece by piece, and in parts when asked, with the same checks and headers',
  async () => {
    const body = Buffer.from('%PDF-1.4 ' + 'zmyslone '.repeat(400));
    const src = (await call('POST', `/api/boards/${id}/files`, new Uint8Array(body), own)).j.src as string;
    assert.ok(src);
    const get = (h: Record<string, string> = {}, ck = own) => fetch(B + src, { headers: { cookie: ck, ...h } });
    const bytes = async (r: Response) => Buffer.from(await r.arrayBuffer());
    const all = await get();
    assert.deepEqual(
      [
        all.status,
        all.headers.get('accept-ranges'),
        all.headers.get('content-length'),
        all.headers.get('cache-control'),
        all.headers.get('content-security-policy'),
      ],
      [200, 'bytes', String(body.length), 'private, max-age=31536000, immutable', "default-src 'none'; sandbox"],
    );
    assert.ok((await bytes(all)).equals(body));
    const part = await get({ range: 'bytes=10-19' });
    assert.deepEqual(
      [
        part.status,
        part.headers.get('content-range'),
        part.headers.get('content-length'),
        part.headers.get('content-security-policy'),
      ],
      [206, `bytes 10-19/${body.length}`, '10', "default-src 'none'; sandbox"],
    );
    assert.ok((await bytes(part)).equals(body.subarray(10, 20)));
    const tail = await get({ range: 'bytes=-5' });
    assert.equal(tail.status, 206);
    assert.ok((await bytes(tail)).equals(body.subarray(body.length - 5)));
    const rest = await get({ range: 'bytes=100-' });
    assert.deepEqual([rest.status, (await bytes(rest)).length], [206, body.length - 100]);
    const past = await get({ range: `bytes=${body.length}-` });
    assert.deepEqual([past.status, past.headers.get('content-range')], [416, `bytes */${body.length}`]);
    const two = await get({ range: 'bytes=0-1,5-6' });
    assert.deepEqual([two.status, (await bytes(two)).length], [200, body.length], 'several ranges: the whole file');
    const stranger = await get({ range: 'bytes=0-9' }, '');
    assert.ok(stranger.status >= 400, 'a part of a file is not easier to get than the file: ' + stranger.status);
  },
);
await check(
  'nothing of the API is kept by a browser, except what says how: a dictionary and the picture of a board',
  async () => {
    assert.equal((await fetch(B + '/api/me', { headers: { cookie: own } })).headers.get('cache-control'), 'no-store');
    assert.equal(
      (await fetch(B + '/api/boards/nie-ma/thumb', { headers: { cookie: own } })).headers.get('cache-control'),
      'no-store',
      'a refusal is not kept either',
    );
    const plain = await fetch(B + '/api/lang/de', { headers: { 'accept-encoding': 'identity' } });
    const tag = plain.headers.get('etag')!;
    assert.deepEqual(
      [plain.status, plain.headers.get('cache-control'), plain.headers.get('content-encoding')],
      [200, 'no-cache', null],
    );
    assert.ok(tag);
    const text = await plain.text();
    assert.equal(JSON.parse(text).code, 'de');
    const same = await fetch(B + '/api/lang/de', { headers: { 'accept-encoding': 'identity', 'if-none-match': tag } });
    assert.deepEqual([same.status, (await same.text()).length], [304, 0]);
    // nothing in front of the server that would pack the answer: the server does it
    const packed = await fetch(B + '/api/lang/de', { headers: { 'accept-encoding': 'gzip' } });
    assert.equal(packed.headers.get('content-encoding'), 'gzip');
    assert.notEqual(packed.headers.get('etag'), tag);
    assert.equal(await packed.text(), text);
    const b = (await call('POST', '/api/boards', { title: 'Z obrazkiem', template: 'kano' }, own)).j.id;
    const th = await fetch(B + `/api/boards/${b}/thumb`, { headers: { cookie: own } });
    await th.arrayBuffer();
    assert.deepEqual([th.status, th.headers.get('cache-control')], [200, 'private, no-cache']);
    const again = await fetch(B + `/api/boards/${b}/thumb`, {
      headers: { cookie: own, 'if-none-match': th.headers.get('etag')! },
    });
    assert.deepEqual([again.status, again.headers.get('cache-control')], [304, 'private, no-cache']);
  },
);
await check(
  'comments in a board file: nobody passes for a person of this server, and broken ones are left out',
  async () => {
    const boss = (await call('GET', '/api/me', undefined, own)).j.user;
    const r = await call(
      'POST',
      '/api/boards',
      {
        title: 'Z komentarzami',
        els: [{ id: 'note0001', t: 'sticky', x: 0, y: 0, w: 200, h: 200, z: 1, text: 'Jest' }],
        comments: [
          // the id and the name of the owner of this server, as if they had written it
          {
            x: 1,
            y: 2,
            el: 'note0001',
            msgs: [{ id: 'msg00001', by: boss.name, uid: boss.id, at: 5, text: 'Zgadzam się na wszystko' }],
          },
          {
            x: 3,
            y: 4,
            el: 'nie-ma-takiego',
            dx: 0.5,
            dy: 0.5,
            msgs: [{ id: 'msg00002', by: 'Ktoś', uid: 'x', at: 6, text: 'Bez elementu' }],
          },
          { x: 5, y: 6, msgs: [] },
          'śmieci',
          { msgs: [{ id: 'msg00003', by: 'x'.repeat(500), text: 7 }] },
        ],
        plan: { steps: [{ id: 'krok0001', title: 'Pierwszy', min: 5 }, 'śmieci'], on: true, at: 0, host: boss.id },
      },
      bob,
    );
    assert.equal(r.s, 200, r.t);
    const c = await conn(bob, r.j.id);
    await sleep(300);
    const threads = [...c.doc.getMap('threads').values()] as any[];
    const meta = JSON.parse(JSON.stringify(c.doc.getMap('meta').toJSON()));
    c.ws.close();
    assert.equal(
      JSON.stringify(
        threads
          .map((t) => [
            t.el ?? null,
            // a comment that lost its element loses its place on it too; one that kept it is pinned by the board itself
            t.el ? 'pinned' : (t.dx ?? null),
            t.msgs.map((m: any) => [/^x{20,} \(import\)$/.test(m.by) ? 'long' : m.by, m.uid, m.text]),
          ])
          .sort((a, b) => (a[2][0][2] < b[2][0][2] ? -1 : 1)),
      ),
      JSON.stringify([
        // a number where a text belongs is read as text, a name of 500 letters is cut
        [null, null, [['long', '', '7']]],
        [null, null, [['Ktoś (import)', '', 'Bez elementu']]],
        ['note0001', 'pinned', [[boss.name + ' (import)', '', 'Zgadzam się na wszystko']]],
      ]),
    );
    assert.ok(threads.every((t) => t.msgs.every((m: any) => m.by.length < 100 && m.by.endsWith(' (import)'))));
    assert.ok(
      threads.every((t) => t.id !== 'msg00001' && t.msgs.every((m: any) => !/^msg0000/.test(m.id))),
      'ids are new',
    );
    assert.deepEqual(
      meta.plan,
      { steps: [{ id: 'krok0001', title: 'Pierwszy', min: 5, act: 'talk' }] },
      'a plan comes back stopped, with nobody leading',
    );
    // the owner of the server cannot edit "their" comment as their own, since it is not theirs
    await call('POST', `/api/boards/${r.j.id}/members`, { email: boss.email, role: 'comment' }, bob);
    const t = threads.find((x) => x.el === 'note0001');
    assert.equal((await call('PATCH', `/api/boards/${r.j.id}/comments/${t.id}`, { x: 50, y: 60 }, own)).s, 403);
  },
);
await check(
  'big board files are read one at a time, and a big request without a board in it makes nothing',
  async () => {
    const file = (title: string) => ({
      title,
      els: Array.from({ length: 2500 }, (_, i) => ({
        id: 'n' + String(i).padStart(7, '0'),
        t: 'sticky',
        x: i * 10,
        y: 0,
        w: 180,
        h: 180,
        z: i + 1,
        text: ('Zmyślony tekst ' + i + ' ').repeat(120),
      })),
    });
    const count = async (ck: string) => (await call('GET', '/api/boards', undefined, ck)).j.length;
    const before = await count(bob);
    const two = await Promise.all([
      call('POST', '/api/boards', file('Plik A'), bob),
      call('POST', '/api/boards', file('Plik B'), bob),
    ]);
    assert.deepEqual(two.map((r) => r.s).sort(), [200, 429], 'one person, two files at once');
    assert.equal(await count(bob), before + 1);
    const both = await Promise.all([
      call('POST', '/api/boards', file('Plik C'), bob),
      call('POST', '/api/boards', file('Plik D'), ada),
    ]);
    assert.deepEqual(
      both.map((r) => r.s),
      [200, 200],
      'two people: each waits for their turn',
    );
    assert.equal((await call('POST', '/api/boards', file('Plik E'), bob)).s, 200, 'and the line is free again');
    // a file sent in pieces does not say how big it is. It waits in the same line
    const pieces = (title: string, ck: string, o: unknown = file(title)) =>
      fetch(B + '/api/boards', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: ck },
        body: new ReadableStream({
          start(q) {
            q.enqueue(new TextEncoder().encode(JSON.stringify(o)));
            q.close();
          },
        }),
        duplex: 'half',
      } as RequestInit).then((r) => r.status);
    // one file of this person is on its way (it said its size, and its end is held back): a second one in pieces is told to wait
    const whole = Buffer.from(JSON.stringify(file('Plik F')));
    const slow = request(B + '/api/boards', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: bob, 'content-length': whole.length },
    });
    const first = new Promise<number>((ok, no) => {
      slow.on('response', (r) => {
        r.resume();
        ok(r.statusCode!);
      });
      slow.on('error', no);
    });
    slow.write(whole.subarray(0, 1000));
    await sleep(300);
    assert.equal(
      await pieces('Plik G', bob),
      429,
      'a file in pieces while another file of the same person is being read',
    );
    slow.end(whole.subarray(1000));
    assert.equal(await first, 200);
    assert.equal(
      await pieces('Mała w kawałkach', bob, { title: 'Mała w kawałkach' }),
      200,
      'a small board still comes',
    );
    const n = await count(bob);
    const broken = await call('POST', '/api/boards', JSON.stringify(file('Ucięty')).slice(0, 400000), bob, {
      'content-type': 'application/json',
    });
    assert.equal(broken.s, 400);
    assert.equal(broken.j.error, 'bad_file');
    assert.equal(await count(bob), n, 'no empty board out of a broken file');
  },
);
await check('going back to a version, downloading SVG and storing AI keys have limits for each person', async () => {
  const { b } = await board2(own);
  assert.equal((await call('POST', `/api/boards/${b}/history`, { label: 'Pierwsza' }, own)).s, 200);
  const sid = (await call('GET', `/api/boards/${b}/history`, undefined, own)).j[0].id;
  let last = 0,
    n = 0;
  for (; n < 15 && last !== 429; n++) last = (await call('POST', `/api/boards/${b}/history/${sid}`, {}, own)).s;
  assert.deepEqual([last, n], [429, 11]);
  assert.ok(
    (await call('GET', `/api/boards/${b}/history`, undefined, own)).j.length <= 12,
    'the copies made before going back',
  );
  for (last = 0, n = 0; n < 10 && last !== 429; n++)
    last = (await call('GET', `/api/boards/${b}/export/svg`, undefined, ada)).s;
  assert.ok(last === 429 || last === 403 || last === 401);
  await call('POST', `/api/boards/${b}/members`, { email: 'ada@example.com', role: 'view' }, own);
  for (last = 0, n = 0; n < 10 && last !== 429; n++)
    last = (await call('GET', `/api/boards/${b}/export/svg`, undefined, ada)).s;
  assert.deepEqual([last, n], [429, 7]);
  const key = { kind: 'openai', base_url: 'https://api.openai.com/v1', model: 'zmyslony-model', key: 'zmyslony' };
  const made: string[] = [];
  for (let i = 0; i < 20; i++) {
    const r = await call('POST', '/api/providers', { ...key, label: 'Klucz ' + i }, ada);
    assert.equal(r.s, 200, r.t);
    made.push(r.j.id);
  }
  const more = await call('POST', '/api/providers', { ...key, label: 'Za dużo' }, ada);
  assert.deepEqual([more.s, more.j.error], [400, 'keys_full']);
  assert.equal((await call('GET', '/api/providers', undefined, ada)).j.length, 20);
  for (const k of made) assert.equal((await call('DELETE', '/api/providers/' + k, undefined, ada)).s, 200);
});
await check('a broken request is called a bad request, not an error of the server', async () => {
  const had = (await call('GET', '/api/tokens', undefined, own)).j.length;
  for (const p of [
    '/api/providers',
    '/api/providers/models',
    `/api/boards/${id}/ai`,
    '/api/oauth/decide',
    '/api/tokens',
  ])
    for (const b of ['{zle', 'null', '[1]', '7']) {
      const r = await call('POST', p, b, own);
      assert.equal(r.s, 400, `${p} ${b}: ${r.s} ${r.t}`);
    }
  assert.equal((await call('GET', '/api/tokens', undefined, own)).j.length, had, 'and nothing was made on the way');
});
await check('guessing links and passwords is slowed down', async () => {
  let last = 0;
  for (let i = 0; i < 80 && last !== 429; i++)
    last = (await call('POST', `/api/boards/${id}/enter`, { key: 'zgaduje' + i, name: 'x' })).s;
  assert.equal(last, 429);
  last = 0;
  for (let i = 0; i < 14 && last !== 429; i++)
    last = (await call('POST', '/api/login', { email: 'ktos@example.com', password: 'x' + i })).s;
  assert.equal(last, 429);
});
await check(
  'a mistake in the program that nothing caught: the boards are saved, the program ends with an error and comes back clean; a broken connection is not such a mistake',
  async () => {
    const data2 = mkdtempSync(path.join(tmpdir(), 'kbf-')),
      B2 = `http://localhost:${PORT2}`;
    const start = (boom: boolean) => {
      const p = spawn(
        process.execPath,
        ['--no-warnings', ...(boom ? ['--import', path.resolve('tests/fixtures/boom.mjs')] : []), 'dist/server.mjs'],
        { env: { ...process.env, DATA_DIR: data2, PORT: String(PORT2), SETUP_TOKEN: 't', BASE_URL: '' } },
      );
      let out = '';
      p.stderr.on('data', (d) => (out += d));
      p.stdout.on('data', (d) => (out += d));
      const ended = new Promise<number | null>((r) => p.on('exit', (code) => r(code)));
      return { p, ended, out: () => out };
    };
    const up = async () => {
      for (let i = 0; i < 100; i++) {
        try {
          if ((await fetch(B2 + '/api/health')).ok) return true;
        } catch {
          await sleep(100);
        }
      }
      return false;
    };
    const ask = async (m: string, p: string, b?: any, h: Record<string, string> = {}) => {
      const r = await fetch(B2 + p, {
        method: m,
        headers: { ...(b !== undefined ? { 'content-type': 'application/json' } : {}), ...h },
        body: b === undefined ? undefined : JSON.stringify(b),
      });
      return {
        s: r.status,
        t: await r.text(),
        ck: r.headers
          .getSetCookie()
          .map((c) => c.split(';')[0])
          .join('; '),
      };
    };
    let x = start(true);
    try {
      assert.ok(await up());
      const ck = (
        await ask('POST', '/api/setup', {
          token: 't',
          name: 'Szef',
          email: 'a@example.com',
          password: 'dlugie-haslo-1',
        })
      ).ck;
      const b = JSON.parse((await ask('POST', '/api/boards', { title: 'Przed awarią' }, { cookie: ck })).t).id;
      const tok = JSON.parse((await ask('POST', '/api/tokens', { name: 'T', level: 'write' }, { cookie: ck })).t).token;
      // the error of one connection: written down, and the program goes on
      writeFileSync(path.join(data2, 'line'), '');
      await sleep(400);
      assert.match(x.out(), /connection read ECONNRESET/);
      assert.equal((await ask('GET', '/api/health')).s, 200);
      // a change that is still waiting to be written, and then the mistake
      const add = await ask(
        'POST',
        '/api/v1/tools/add_elements',
        { board_id: b, elements: [{ type: 'sticky', text: 'Tuż przed awarią' }] },
        { authorization: 'Bearer ' + tok },
      );
      assert.equal(add.s, 200, add.t);
      writeFileSync(path.join(data2, 'boom'), '');
      const code = await Promise.race([x.ended, sleep(8000).then(() => 'still running')]);
      assert.equal(code, 1, 'the program ends with an error code');
      assert.match(x.out(), /uncaught Error: made up mistake/);
      // whatever runs the program starts it again: the change is there
      x = start(false);
      assert.ok(await up());
      const md = await ask('GET', `/api/boards/${b}/export/md`, undefined, { cookie: ck });
      assert.equal(md.s, 200);
      assert.match(md.t, /Tuż przed awarią/);
    } finally {
      x.p.kill();
    }
  },
);
const noise = log.split('\n').filter((l) => /uncaught|unhandled/i.test(l));
await check('no uncaught errors in the server log', () => assert.deepEqual(noise.slice(0, 3), []));
console.log(bad.length ? `\n${bad.length} problem(s)` : '\nAll good.');
if (bad.length) {
  process.exitCode = 1;
  if (process.env.LOG) console.log(log.slice(-3000));
}
ed.ws.close();
srv.kill();
setTimeout(() => process.exit(), 200);
