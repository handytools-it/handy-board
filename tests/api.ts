// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** The HTTP API for integrations, the list of changes, webhooks with changes, plugins, and the Jira example against a made-up Jira. */
import { choose } from './pick';
import { spawn } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { portOf } from './ports';

const PORT = portOf(import.meta.url),
  B = `http://localhost:${PORT}`,
  data = mkdtempSync(path.join(tmpdir(), 'kba-'));
let log = '';
const srv = spawn(process.execPath, ['--no-warnings', 'dist/server.mjs'], {
  env: { ...process.env, DATA_DIR: data, PORT: String(PORT), SETUP_TOKEN: 't', BASE_URL: '' },
});
srv.stderr.on('data', (d) => (log += d));
srv.stdout.on('data', (d) => (log += d));
process.on('exit', () => srv.kill());
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (what: string, f: () => any, ms = 12000) => {
  for (const t = Date.now(); Date.now() - t < ms; await sleep(100)) {
    const v = await f();
    if (v) return v;
  }
  throw new Error('waited in vain for ' + what);
};
await until('the server', () =>
  fetch(B + '/api/health').then(
    (r) => r.ok,
    () => false,
  ),
);
const bad: string[] = [];
const check = async (name: string, f: () => Promise<void>) => {
  try {
    await f();
    console.log('  ok  ' + name);
  } catch (e) {
    bad.push(name);
    console.log(`  BAD ${name}\n      ${(e as Error).message.split('\n').slice(0, 10).join('\n      ')}`);
  }
};
const web = async (m: string, p: string, b?: any, ck = '') => {
  const r = await fetch(B + p, {
    method: m,
    headers: { cookie: ck, ...(b !== undefined ? { 'content-type': 'application/json' } : {}) },
    body: b === undefined ? undefined : JSON.stringify(b),
  });
  return {
    s: r.status,
    j: (await r.json().catch(() => null)) as any,
    ck: (r.headers.get('set-cookie') ?? '').split(';')[0],
  };
};
const own = (
  await web('POST', '/api/setup', { token: 't', name: 'Ola Nowak', email: 'a@example.com', password: 'dlugie-haslo-1' })
).ck;
const inv = (await web('POST', '/api/invites', {}, own)).j.path.split('#')[1];
const other = (
  await web(
    'POST',
    '/api/register',
    { token: inv, name: 'Jan', email: 'b@example.com', password: 'dlugie-haslo-2' },
    '',
  )
).ck;
const id = (await web('POST', '/api/boards', { title: 'Integracje' }, own)).j.id as string,
  id2 = (await web('POST', '/api/boards', { title: 'Druga' }, own)).j.id as string;
const token = async (level: string, board?: string, ck = own) =>
  (await web('POST', '/api/tokens', { name: 'Robot', level, board }, ck)).j.token as string;
const W = await token('write'),
  V = `${B}/api/v1`;
/** Every answer in this file is compared with the OpenAPI description: nothing undescribed, nothing missing, the right kinds. */
const spec = (await fetch(V + '/openapi.json').then((r) => r.json())) as any;
const drift = new Set<string>();
const seen = new Set<string>();
const fit = (s: any, v: any, w: string): string[] => {
  if (s?.$ref) return fit(spec.components.schemas[s.$ref.split('/').pop()], v, w);
  if (s?.anyOf) {
    const l = s.anyOf.map((x: any) => fit(x, v, w));
    return l.some((x: string[]) => !x.length) ? [] : l[0];
  }
  if (s?.enum) return s.enum.includes(v) ? [] : [`${w}: ${v}`];
  const k = v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v;
  if (s?.type && s.type !== k && !(s.type === 'integer' && Number.isInteger(v)))
    return [`${w}: ${k} instead of ${s.type}`];
  if (k === 'array') return v.flatMap((x: any) => fit(s.items ?? {}, x, w + '[]'));
  if (k !== 'object' || !s?.properties)
    return k === 'object' && s?.additionalProperties?.type
      ? Object.values(v).flatMap((x) => fit(s.additionalProperties, x, w + '.*'))
      : [];
  return [
    ...(s.required ?? []).filter((x: string) => !(x in v)).map((x: string) => `${w}.${x} is missing`),
    ...Object.entries(v).flatMap(([x, y]) =>
      s.properties[x]
        ? fit(s.properties[x], y, `${w}.${x}`)
        : s.additionalProperties !== undefined
          ? []
          : [`${w}.${x} is not described`],
    ),
  ];
};
const compare = (m: string, p: string, code: number, j: any) => {
  const q = p.split('?')[0];
  const at =
    Object.keys(spec.paths).find((x) => x === q) ??
    Object.keys(spec.paths).find((x) => new RegExp('^' + x.replace(/\{\w+\}/g, '[^/]+') + '$').test(q));
  if (!at) return;
  const o = spec.paths[at][m.toLowerCase()];
  if (!o) return;
  const name = `${m} ${at} ${code}`;
  seen.add(name);
  const r = o.responses[code];
  if (!r) {
    drift.add(name + ' is not described');
    return;
  }
  const sc = r.content['application/json']?.schema;
  if (sc && j) for (const x of fit(sc, j, name)) drift.add(x);
};
const api = async (m: string, p: string, b?: any, t = W) => {
  const r = await fetch(V + p, {
    method: m,
    headers: {
      ...(t ? { authorization: 'Bearer ' + t } : {}),
      ...(b !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    body: b === undefined ? undefined : typeof b === 'string' ? b : JSON.stringify(b),
  });
  const j = (await r.json().catch(() => null)) as any;
  compare(m, p, r.status, j);
  return { s: r.status, j };
};
const E = `/boards/${id}/elements`;
for (const e of (await api('GET', E)).j.elements) await api('DELETE', `${E}/${e.id}`);

await check('add, read, change and delete elements', async () => {
  const a = await api('POST', E, {
    note: 'Start',
    elements: [
      { type: 'frame', ref: 'f', text: 'Zadania', width: 1200, height: 900 },
      { type: 'sticky', ref: 'n', text: 'Zadzwonić', frame: 'f', color: 'blue' },
      {
        type: 'card',
        text: 'Umowa',
        description: 'Sprawdzić',
        assignee: 'Jan',
        status: 'doing',
        tags: ['x'],
        frame: 'f',
      },
      { type: 'connector', from: 'n', to: 'f' },
    ],
  });
  assert.equal(a.s, 201, JSON.stringify(a.j));
  assert.equal(a.j.status, 'applied');
  assert.equal(a.j.elements.length, 4);
  const [f, n, c, l] = a.j.elements;
  assert.equal(a.j.refs.n, n.id);
  assert.equal(n.frame, f.id);
  assert.equal(c.assignee, 'Jan');
  assert.equal(l.from, n.id);
  assert.equal(l.type, 'connector');
  assert.ok(n.rev > 0 && n.rev <= a.j.cursor);
  const p = await api('PATCH', `${E}/${n.id}`, { text: 'Napisać', rev: n.rev });
  assert.equal(p.s, 200);
  assert.equal(p.j.element.text, 'Napisać');
  assert.ok(p.j.element.rev > n.rev);
  const old = await api('PATCH', `${E}/${n.id}`, { text: 'Stare', rev: n.rev });
  assert.equal(old.s, 409);
  assert.equal(old.j.error, 'changed');
  assert.equal(old.j.element.text, 'Napisać');
  const many = await api('PATCH', E, {
    elements: [
      { id: c.id, status: 'done' },
      { id: 'nieMaMnie', text: 'x' },
    ],
  });
  assert.equal(many.j.elements[0].status, 'done');
  assert.deepEqual(many.j.skipped, [{ id: 'nieMaMnie', reason: 'not_found' }]);
  assert.equal((await api('GET', `${E}?type=card`)).j.elements.length, 1);
  assert.equal(
    (await api('GET', `${E}?frame=${f.id}`)).j.elements.filter((e: any) => e.type !== 'connector').length,
    2,
  );
  assert.equal((await api('DELETE', `${E}/${n.id}`)).s, 200);
  assert.equal((await api('GET', `${E}/${n.id}`)).s, 404);
  assert.equal((await api('GET', `${E}/${l.id}`)).s, 404, 'a connector goes with its end');
  assert.equal((await api('GET', `/boards/${id}`)).j.title, 'Integracje');
});
await check('mistakes are named, and nothing is half done', async () => {
  const n = (await api('GET', E)).j.elements.length;
  const r = async (b: any) => {
    const x = await api('POST', E, b);
    assert.equal(x.s, 400, JSON.stringify(x.j));
    return x.j.message as string;
  };
  assert.match(await r({ elements: [{ type: 'sticky', tekst: 'x' }] }), /elements\.0.*tekst/s);
  assert.match(
    await r({
      elements: [
        { type: 'sticky', text: 'ok' },
        { type: 'sticky', source: 'jira' },
      ],
    }),
    /source and key/,
  );
  assert.match(await r({ elements: [{ type: 'custom', element: 'brak.tego' }] }), /not installed/);
  assert.match(await r('{'), /JSON/);
  assert.equal((await api('GET', E)).j.elements.length, n);
  assert.equal((await api('GET', '/nic')).s, 404);
  assert.equal((await api('GET', `/boards/${id}/changes?since=abc`)).s, 400);
});
await check('a token obeys its level, its board and its person', async () => {
  for (const t of ['', 'kbb_zly'])
    for (const p of ['/me', '/boards', E, `/boards/${id}/changes`, '/tools', '/custom-elements'])
      assert.equal((await api('GET', p, undefined, t)).s, 401, p);
  assert.equal((await fetch(V + '/boards', { headers: { cookie: own } })).status, 401, 'a cookie is not enough');
  const rd = await token('read'),
    pr = await token('propose'),
    one = await token('write', id2),
    alien = await token('write', undefined, other);
  const s = { type: 'sticky', text: 'x' };
  assert.equal((await api('GET', E, undefined, rd)).s, 200);
  assert.equal((await api('POST', E, { elements: [s] }, rd)).s, 403);
  assert.equal((await api('DELETE', `${E}/x`, undefined, rd)).s, 403);
  assert.equal((await api('PUT', `/boards/${id}/sync`, { source: 'a', elements: [] }, pr)).s, 403);
  assert.equal((await api('POST', '/boards', { title: 'x' }, pr)).s, 403);
  assert.equal((await api('POST', '/tools/add_elements', { board_id: id, elements: [s] }, rd)).s, 403);
  const p = await api('POST', E, { elements: [{ type: 'sticky', text: 'Propozycja' }] }, pr);
  assert.equal(p.j.status, 'proposed');
  assert.deepEqual(p.j.elements, []);
  assert.ok(!(await api('GET', E)).j.elements.some((e: any) => e.text === 'Propozycja'));
  assert.equal((await api('POST', E, { mode: 'apply', elements: [s] }, pr)).s, 400);
  for (const t of [one, alien])
    for (const [m, q, b] of [
      ['GET', `/boards/${id}`],
      ['GET', E],
      ['GET', `/boards/${id}/changes?since=0`],
      ['POST', E, { elements: [s] }],
      ['PUT', `/boards/${id}/sync`, { source: 'a', elements: [] }],
      ['PATCH', `${E}/x`, { text: 'x' }],
    ] as [string, string, any?][])
      assert.equal((await api(m, q, b, t)).s, 404, m + q);
  assert.deepEqual(
    (await api('GET', '/boards', undefined, one)).j.boards.map((b: any) => b.id),
    [id2],
  );
});
await check('changes can be followed from a cursor', async () => {
  const c0 = (await api('GET', `/boards/${id}/changes`)).j.cursor;
  const a = (
    await api('POST', E, {
      elements: [
        { type: 'sticky', text: 'Jeden' },
        { type: 'sticky', text: 'Dwa' },
      ],
    })
  ).j;
  const [x, y] = a.ids;
  let r = (await api('GET', `/boards/${id}/changes?since=${c0}`)).j;
  assert.deepEqual(
    r.changes.map((c: any) => [c.id, c.change]),
    [
      [x, 'created'],
      [y, 'created'],
    ],
  );
  assert.equal(r.changes[0].element.text, 'Jeden');
  assert.equal(r.changes[0].via, 'api');
  assert.match(r.changes[0].by, /Robot/);
  const c1 = r.cursor;
  await api('PATCH', `${E}/${x}`, { text: 'Raz' });
  await api('PATCH', `${E}/${x}`, { color: 'pink' });
  await api('DELETE', `${E}/${y}`);
  r = (await api('GET', `/boards/${id}/changes?since=${c1}`)).j;
  assert.deepEqual(
    r.changes.map((c: any) => [c.id, c.change, (c.fields ?? []).sort()]),
    [
      [x, 'updated', ['color', 'text']],
      [y, 'deleted', []],
    ],
  );
  assert.ok(
    !(await api('GET', `/boards/${id}/changes?since=${c0}`)).j.changes.some((c: any) => c.id === y),
    'what came and went is not mentioned',
  );
  const p1 = (await api('GET', `/boards/${id}/changes?since=${c1}&limit=1`)).j;
  assert.equal(p1.more, true);
  assert.deepEqual(
    (await api('GET', `/boards/${id}/changes?since=${p1.cursor}`)).j.changes.map((c: any) => c.id),
    [y],
  );
  assert.deepEqual((await api('GET', `/boards/${id}/changes?since=${r.cursor}`)).j.changes, []);
  assert.equal((await api('GET', `/boards/${id}/changes?since=999999999`)).j.reset, true);
  {
    const c2 = (await api('GET', `/boards/${id}/changes`)).j.cursor;
    await api('PATCH', `${E}/${x}`, { text: 'Raz, dwa' });
    const q = (await api('GET', `/boards/${id}/changes?since=${c2}`)).j;
    assert.deepEqual(
      q.changes.map((c: any) => [c.id, c.change, c.fields]),
      [[x, 'updated', ['text']]],
      'a text changed in place is reported as the field it is',
    );
    assert.equal((await api('GET', `${E}/${x}`)).j.text, 'Raz, dwa');
  }
});
await check('sync: the same list twice changes nothing, people keep their layout', async () => {
  const S = (elements: any[], more: any = {}) => api('PUT', `/boards/${id}/sync`, { source: 'crm', elements, ...more });
  const l = [
    { key: 'A-1', type: 'card', text: 'Pierwsza', status: 'todo' },
    { key: 'A-2', type: 'card', text: 'Druga', x: 5000, y: 5000 },
  ];
  const a = (await S(l)).j;
  assert.equal(a.created.length, 2);
  const e1 = a.created[0].id;
  const again = (await S(l)).j;
  assert.equal(again.unchanged, 2);
  assert.equal(again.cursor, a.cursor, 'nothing was written');
  await api('PATCH', `${E}/${a.created[1].id}`, { x: 7000 });
  const b = (await S([{ ...l[0], status: 'done' }, l[1]])).j;
  assert.deepEqual(b.updated, [{ key: 'A-1', id: e1 }]);
  assert.equal((await api('GET', `${E}/${a.created[1].id}`)).j.x, 7000, 'a moved card stays where people put it');
  const k = (await api('GET', `${E}?source=crm&key=A-1`)).j.elements;
  assert.equal(k.length, 1);
  assert.equal(k[0].status, 'done');
  assert.deepEqual((await S([{ ...l[0], text: 'Stara', rev: 1 }])).j.skipped, [
    { key: 'A-1', id: e1, reason: 'changed' },
  ]);
  assert.equal((await S([l[0], l[0]])).s, 400);
  const d = (await S([l[1]], { missing: 'delete' })).j;
  assert.deepEqual(d.deleted, [{ key: 'A-1', id: e1 }]);
  assert.equal((await S([], { missing: 'delete' })).j.deleted.length, 1);
});

// ---- webhook with changes
const got: { h: any; b: string }[] = [];
let answer = 200;
const ear = http
  .createServer((q, r) => {
    let b = '';
    q.on('data', (d) => (b += d));
    q.on('end', () => {
      got.push({ h: q.headers, b });
      r.statusCode = answer;
      r.end();
    });
  })
  .listen(portOf(import.meta.url, 1));
await check('a webhook carries the changes of one board, signed, and misses nothing after a failure', async () => {
  assert.equal(
    (await web('POST', '/api/hooks', { url: `http://localhost:${portOf(import.meta.url, 1)}/h`, kind: 'changes' }, own))
      .s,
    400,
    'a board has to be chosen',
  );
  const h = (
    await web(
      'POST',
      '/api/hooks',
      { url: `http://localhost:${portOf(import.meta.url, 1)}/h`, kind: 'changes', board_id: id },
      own,
    )
  ).j;
  await api('POST', `/boards/${id2}/elements`, { elements: [{ type: 'sticky', text: 'Inna tablica' }] });
  const x = (await api('POST', E, { elements: [{ type: 'sticky', text: 'Webhook' }] })).j.ids[0];
  await until('the first message', () => got.length);
  const m = got[0],
    j = JSON.parse(m.b);
  assert.equal(m.h['x-handyboard-event'], 'changes');
  assert.equal(
    m.h['x-handyboard-signature'],
    'sha256=' + createHmac('sha256', h.secret).update(`${m.h['x-handyboard-timestamp']}.${m.b}`).digest('hex'),
  );
  assert.equal(j.board_id, id);
  assert.deepEqual(
    j.changes.map((c: any) => [c.id, c.change]),
    [[x, 'created']],
  );
  assert.ok(!m.b.includes('Inna tablica'));
  answer = 500;
  got.length = 0;
  await api('PATCH', `${E}/${x}`, { text: 'Zgubione?' });
  await until('a failed try', () => got.length >= 2);
  answer = 200;
  got.length = 0;
  await until('another try', () => got.length, 20000);
  assert.equal(JSON.parse(got[0].b).changes[0].element.text, 'Zgubione?');
  await web('DELETE', '/api/hooks/' + h.id, undefined, own);
});

// ---- plugins
const risk = JSON.parse(readFileSync('examples/plugins/risk.json', 'utf8')),
  metric = JSON.parse(readFileSync('examples/plugins/metric.json', 'utf8'));
await check('only an administrator installs plugins, and a wrong file is refused with a reason', async () => {
  assert.equal((await web('POST', '/api/plugins', risk, other)).s, 403);
  assert.equal((await web('POST', '/api/plugins', risk)).s, 401);
  assert.equal((await web('DELETE', '/api/plugins/risk', undefined, other)).s, 403);
  const no = async (f: (p: any) => void, re: RegExp) => {
    const p = structuredClone(risk);
    f(p);
    const r = await web('POST', '/api/plugins', p, own);
    assert.equal(r.s, 400, JSON.stringify(r.j));
    assert.match(r.j.detail, re);
  };
  await no((p) => (p.handyboard_plugin = 2), /handyboard_plugin/);
  await no((p) => (p.elements[0].look[2].text = '{{brak}}'), /no field "brak"/);
  await no((p) => (p.elements[0].look[0].script = 'alert(1)'), /script/);
  await no((p) => (p.elements[0].look[0].fill = '"/><script>'), /look/);
  await no((p) => (p.elements[0].look[0] = { draw: 'path', d: 'M0 0"/><script>alert(1)</script>' }), /look/);
  await no((p) => (p.homepage = 'javascript:alert(1)'), /homepage/);
  await no((p) => (p.elements[0].fields[0].id = 'text'), /taken/);
  for (const p of [risk, metric]) assert.equal((await web('POST', '/api/plugins', p, own)).s, 200);
  assert.equal((await web('POST', '/api/plugins', risk, own)).j.updated, true);
  assert.equal((await api('GET', '/custom-elements')).j.elements.length, 2);
});
let riskId = '';
await check('a plugin element works through the API, is checked, and shows on pictures and to agents', async () => {
  const a = await api('POST', E, {
    elements: [
      {
        type: 'custom',
        element: 'risk.card',
        text: 'Dostawca się spóźni',
        x: -2000,
        y: -2000,
        data: { level: 'high', chance: 70, owner: 'Ola' },
      },
    ],
  });
  assert.equal(a.s, 201, JSON.stringify(a.j));
  const e = a.j.elements[0];
  riskId = e.id;
  assert.deepEqual(e.data, { level: 'high', chance: 70, owner: 'Ola' });
  assert.equal(e.width, 280);
  for (const [d, re] of [
    [{ level: 'mega' }, /one of/],
    [{ chance: 170 }, /at most 100/],
    [{ brak: 1 }, /no field "brak"/],
  ] as [any, RegExp][]) {
    const r = await api('PATCH', `${E}/${riskId}`, { data: d });
    assert.equal(r.s, 400);
    assert.match(r.j.message, re);
  }
  const c = (await api('GET', `/boards/${id}/changes`)).j.cursor;
  const p = await api('PATCH', `${E}/${riskId}`, { data: { chance: 40, owner: null } });
  assert.deepEqual(p.j.element.data, { level: 'high', chance: 40 });
  assert.deepEqual((await api('GET', `/boards/${id}/changes?since=${c}`)).j.changes[0].fields.sort(), [
    'data.chance',
    'data.owner',
  ]);
  const t = (await api('POST', '/tools/get_board', { board_id: id })).j.text;
  assert.match(t, /risk\.card.*Dostawca się spóźni.*40 %/);
  const svg = await (await fetch(`${B}/api/boards/${id}/export/svg`, { headers: { cookie: own } })).text();
  assert.match(svg, /Dostawca się spóźni/);
  const png = (await api('POST', '/tools/view_board', { board_id: id })).j.png;
  assert.ok(Buffer.from(png, 'base64').subarray(1, 4).toString() === 'PNG');
});
await check('boards answer the space they lie in, and a board can be made in a space of the person', async () => {
  const before = (await api('GET', '/boards')).j.boards[0];
  assert.deepEqual(
    Object.keys(before).sort(),
    ['id', 'role', 'space', 'title', 'updated', 'url'],
    'nothing an older program reads is gone',
  );
  assert.equal(before.space, null);
  assert.deepEqual((await api('GET', '/spaces')).j, { spaces: [] });
  assert.equal((await api('GET', '/boards/' + id)).j.space, null);
  const sp = (await web('POST', '/api/spaces', { name: 'Dział Integracji', leads: ['a@example.com'] }, own)).j
    .id as string;
  assert.ok(sp);
  assert.deepEqual((await api('GET', '/spaces')).j, {
    spaces: [{ id: sp, name: 'Dział Integracji', role: 'lead', boards: 0 }],
  });
  const made = await api('POST', '/boards', { title: 'Wspólna', space: sp });
  assert.equal(made.s, 201, JSON.stringify(made.j));
  assert.deepEqual(made.j.space, { id: sp, name: 'Dział Integracji' });
  assert.deepEqual((await api('GET', '/boards/' + made.j.id)).j.space, { id: sp, name: 'Dział Integracji' });
  assert.deepEqual((await api('GET', '/boards')).j.boards.find((b: any) => b.id === made.j.id).space, {
    id: sp,
    name: 'Dział Integracji',
  });
  assert.equal((await api('GET', '/spaces')).j.spaces[0].boards, 1);
  const alien = await token('write', undefined, other);
  assert.equal((await api('POST', '/boards', { title: 'Wcisk', space: sp }, alien)).s, 404);
  assert.equal((await api('POST', '/boards', { title: 'Wcisk', space: 'nieMa' })).s, 404);
  assert.ok(!(await api('GET', '/boards', undefined, alien)).j.boards.some((b: any) => b.id === made.j.id));
  assert.deepEqual((await api('GET', '/spaces', undefined, alien)).j, { spaces: [] });
  const one = await token('write', made.j.id);
  assert.equal(
    (await api('GET', '/boards', undefined, one)).j.boards[0].space,
    null,
    'a token for one board is not told about the space',
  );
  assert.equal((await api('GET', '/boards/' + made.j.id, undefined, one)).j.space, null);
  assert.deepEqual((await api('GET', '/spaces', undefined, one)).j, { spaces: [] });
  assert.equal((await api('GET', '/spaces', undefined, '')).s, 401);
  await web('DELETE', '/api/boards/' + made.j.id, undefined, own);
});
await check('OpenAPI describes every address the server has, by name, and points to nothing missing', async () => {
  assert.equal(spec.openapi, '3.1.0');
  const src = readFileSync('src/server/rest.ts', 'utf8');
  const real = [...src.matchAll(/^  on\(\s*'(\w+)',\s*'([^']*)'/gm)]
    .map((m) => `${m[1]} ${(m[2] || '/').replace(':id', '{id}').replace(':el', '{element}')}`)
    .filter((x) => x !== 'get /openapi.json' && x !== 'post /tools/:name')
    .sort();
  const told = Object.entries(spec.paths)
    .flatMap(([p, o]: any) => Object.keys(o).map((m) => `${m} ${p}`))
    .filter((x) => !x.startsWith('post /tools/'))
    .sort();
  assert.ok(real.length > 15);
  assert.deepEqual(told, real);
  assert.ok(
    spec.paths['/boards/{id}/elements'].post.requestBody.content['application/json'].schema.properties.elements,
  );
  const ids = Object.values(spec.paths).flatMap((o: any) => Object.values(o).map((x: any) => x.operationId));
  assert.equal(new Set(ids).size, ids.length);
  for (const r of JSON.stringify(spec).matchAll(/"\$ref":"([^"]+)"/g))
    assert.ok(r[1].startsWith('#/components/schemas/') && spec.components.schemas[r[1].split('/')[3]], r[1]);
  compare('GET', '/', 200, await fetch(V).then((r) => r.json()));
  await api('GET', '/me');
  const two = (
    await api('POST', E, {
      elements: [
        { type: 'sticky', text: '1' },
        { type: 'sticky', text: '2' },
      ],
    })
  ).j.ids;
  assert.deepEqual((await api('DELETE', `${E}?ids=${two.join(',')},nieMa`)).j.skipped, [
    { id: 'nieMa', reason: 'not_found' },
  ]);
  await api('GET', '/tools');
  const pic = await fetch(V + '/agent', { headers: { authorization: 'Bearer ' + W } });
  assert.match(pic.headers.get('content-type')!, /text\/plain/);
});

// ---- the same in a browser
const br = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox'] });
const ctx = await br.newContext({ viewport: { width: 1280, height: 800 }, locale: 'pl-PL' });
await ctx.addCookies([{ name: own.split('=')[0], value: own.split('=').slice(1).join('='), url: B }]);
const pg = await ctx.newPage();
const errs: string[] = [];
pg.on('pageerror', (e) => errs.push(e.message));
pg.on('console', (m) => m.type() === 'error' && !/status of 400/.test(m.text()) && errs.push(m.text()));
const shot = (n: string) => (process.env.SHOTS ? pg.screenshot({ path: `${process.env.SHOTS}/${n}.png` }) : undefined);
await check('people place a plugin element, fill in its fields and press its button', async () => {
  await pg.goto(`${B}/b/${id}#debug`);
  await pg.waitForFunction(() => (window as any).engine?.ready);
  await pg.click('.rail [aria-label="Wstaw"]');
  await pg.click('.ins .mi:has-text("Element z wtyczki")');
  await shot('plug-pick');
  await pg.locator('.customs button', { hasText: 'Ryzyko' }).click();
  const n = (await api('GET', `${E}?type=custom`)).j.elements.length;
  const spot = await pg.evaluate(() => {
    const E = (window as any).engine;
    E.setCam(9000, 9000, 1);
    return { x: 700, y: 420 };
  });
  await pg.mouse.click(spot.x, spot.y);
  const dlg = pg.locator('dialog');
  await dlg.waitFor();
  await dlg.locator('textarea').first().fill('Brak ludzi');
  await dlg.getByLabel('Szansa').fill('dużo');
  await dlg.getByRole('button', { name: 'Zapisz' }).click();
  await dlg.getByText('Wpisz liczbę od 0 do 100.').waitFor();
  await shot('plug-form');
  await dlg.getByLabel('Szansa').fill('85');
  await choose(dlg, 'label:has-text("Poziom") .sel > button', 'high');
  await dlg.getByLabel('Kto pilnuje').fill('Jan');
  await dlg.getByRole('button', { name: 'Zapisz' }).click();
  await dlg.waitFor({ state: 'detached' });
  await sleep(300);
  await shot('plug-board');
  const l = await until('the new element', async () => {
    const q = (await api('GET', `${E}?type=custom`)).j.elements;
    return q.length === n + 1 && q.find((e: any) => e.text === 'Brak ludzi' && e.data.owner) && q;
  });
  const e = l.find((q: any) => q.text === 'Brak ludzi');
  assert.deepEqual(e.data, { level: 'high', chance: 85, owner: 'Jan' });
  const c = (await api('GET', `/boards/${id}/changes`)).j.cursor;
  await pg.getByRole('button', { name: 'Zgłoś do rejestru' }).click();
  const h = await until(
    'the button in the changes',
    async () => (await api('GET', `/boards/${id}/changes?since=${c}`)).j.changes[0],
  );
  assert.deepEqual(h.fields, ['button']);
  assert.equal(h.element.button.id, 'report');
  assert.equal(h.via, 'person');
  assert.equal(h.by, 'Ola Nowak');
});
await check('a copy of a synced element is not a second one from the same system', async () => {
  const a = (
    await api('PUT', `/boards/${id}/sync`, {
      source: 'crm',
      elements: [{ key: 'K-1', type: 'card', text: 'Do skopiowania', link: 'https://example.com/K-1' }],
    })
  ).j.created[0].id;
  await pg.waitForFunction((i) => (window as any).engine.els.has(i), a);
  await pg.evaluate((i) => {
    const E = (window as any).engine;
    E.select([i]);
    E.fitSel();
  }, a);
  await pg.getByRole('link', { name: 'Otwórz: K-1' }).waitFor();
  await sleep(500);
  await shot('card-key');
  await pg.evaluate(() => (window as any).engine.duplicate());
  await until(
    'the copy',
    async () =>
      (await api('GET', `${E}?type=card`)).j.elements.filter((e: any) => e.text === 'Do skopiowania').length === 2,
  );
  assert.equal((await api('GET', `${E}?source=crm`)).j.elements.length, 1);
});
await check('a program does not write into or delete what somebody is typing in', async () => {
  const a = (
    await api('PUT', `/boards/${id}/sync`, {
      source: 'crm',
      elements: [{ key: 'T-1', type: 'card', text: 'Ktoś tu pisze' }],
    })
  ).j.created[0].id;
  await pg.waitForFunction((i) => (window as any).engine.els.has(i), a);
  await pg.evaluate((i) => (window as any).engine.edit(i), a);
  await until('the hold', async () => (await api('GET', `${E}/${a}`)).j.typing === 'Ola Nowak');
  for (const [m, b] of [
    ['PATCH', { text: 'x' }],
    ['DELETE', undefined],
  ] as [string, any][]) {
    const r = await api(m, `${E}/${a}`, b);
    assert.equal(r.s, 409, m);
    assert.equal(r.j.error, 'typing');
  }
  assert.deepEqual(
    (
      await api('PUT', `/boards/${id}/sync`, {
        source: 'crm',
        elements: [{ key: 'T-1', type: 'card', text: 'Nadpisane' }],
      })
    ).j.skipped,
    [{ key: 'T-1', id: a, reason: 'typing' }],
  );
  await pg.locator('dialog').getByRole('button', { name: 'Zapisz' }).click();
  await until('the release', async () => !(await api('GET', `${E}/${a}`)).j.typing);
  assert.equal((await api('DELETE', `${E}/${a}`)).s, 200);
});
await check('private notes stay private: masked now, announced once they are revealed', async () => {
  await pg.evaluate(() => {
    const E = (window as any).engine;
    E.doc.getMap('meta').set('priv', { id: 'pv1', by: 'Ola' });
    E.add([E.make('custom', { ct: 'risk.card', text: 'Tajne ryzyko', 'd.owner': 'Tajna osoba', w: 280, h: 170 })]);
  });
  const e = await until('the private element', async () =>
    (await api('GET', E)).j.elements.find((q: any) => q.private),
  );
  assert.equal(e.text, '(private)');
  assert.deepEqual(e.data, {});
  const all = JSON.stringify((await api('GET', `/boards/${id}/changes?since=0`)).j);
  assert.ok(!all.includes('Tajn'));
  const c = JSON.parse(all).cursor;
  await pg.evaluate(() => (window as any).engine.doc.getMap('meta').delete('priv'));
  const r = await until('the reveal', async () =>
    (await api('GET', `/boards/${id}/changes?since=${c}`)).j.changes.find((q: any) => q.id === e.id),
  );
  assert.equal(r.element.text, 'Tajne ryzyko');
});
await check(
  'a question: written and run through the API; the right option and the result come only with the result',
  async () => {
    const a = await api('POST', E, {
      elements: [
        { type: 'question', kind: 'choice', text: 'Stolica?', options: ['Kraków', 'Warszawa'], right: [1] },
        { type: 'question', kind: 'scale', text: 'Tempo?', labels: ['wolno', 'szybko'] },
        { type: 'question', kind: 'words', text: 'Słowo?' },
      ],
    });
    assert.equal(a.s, 201, JSON.stringify(a.j));
    const [q, sc, wo] = a.j.elements;
    assert.equal(q.type, 'question');
    assert.equal(q.kind, 'choice');
    assert.deepEqual(q.options, ['Kraków', 'Warszawa']);
    assert.equal(q.state, 'draft');
    for (const k of ['right', 'result', 'answers']) assert.equal(q[k], undefined, k);
    assert.deepEqual(sc.labels, ['wolno', 'szybko']);
    assert.equal(wo.kind, 'words');
    assert.equal(wo.options, undefined);
    const tool = (action: string, el = q.id) =>
      api('POST', '/tools/run_question', { board_id: id, element_id: el, action });
    assert.equal((await tool('show')).s, 400, 'not open yet');
    assert.equal((await tool('start')).s, 200);
    const open = (await api('GET', `${E}/${q.id}`)).j;
    assert.equal(open.state, 'open');
    assert.equal(open.answers, 0);
    assert.equal(open.right, undefined);
    assert.equal(open.result, undefined);
    assert.equal(
      (await api('PATCH', `${E}/${q.id}`, { options: ['a', 'b', 'c'] })).s,
      400,
      'the options hold while it is open',
    );
    assert.equal((await api('PATCH', `${E}/${q.id}`, { text: 'Stolica Polski?' })).s, 200);
    assert.ok(!JSON.stringify((await api('GET', `/boards/${id}/changes?since=0`)).j).includes('"right"'));
    assert.equal((await tool('show')).s, 200);
    const done = (await api('GET', `${E}/${q.id}`)).j;
    assert.equal(done.state, 'done');
    assert.equal(done.text, 'Stolica Polski?');
    assert.deepEqual(done.result, [0, 0]);
    assert.deepEqual(done.right, [1]);
    assert.equal(done.answers, 0);
    assert.equal((await tool('again')).s, 200);
    assert.equal((await api('GET', `${E}/${q.id}`)).j.state, 'open');
    const low = await token('propose');
    const p = await api(
      'POST',
      E,
      { elements: [{ type: 'question', kind: 'choice', text: 'Sekret?', options: ['a', 'b'], right: [0] }] },
      low,
    );
    assert.equal(p.s, 400, 'a proposal would show the right option to everybody');
    assert.equal(
      (await api('POST', '/tools/run_question', { board_id: id, element_id: sc.id, action: 'start' }, low)).s,
      403,
    );
    for (const e of [q, sc, wo]) assert.equal((await api('DELETE', `${E}/${e.id}`)).s, 200);
  },
);
await check(
  'settings: a plugin from a file, a webhook for changes, a token for a program; removing a plugin keeps the content',
  async () => {
    await pg.goto(B);
    await pg.locator('[aria-label="Ustawienia"], button:has-text("Ustawienia")').first().click();
    await pg.getByRole('button', { name: 'Wtyczki' }).click();
    await pg.getByText('Ryzyka 1.0.0').waitFor();
    const f = path.join(data, 'zla.json');
    writeFileSync(f, '{"handyboard_plugin":1}');
    await pg.setInputFiles('input[name=plugin]', f);
    await pg.locator('.err').waitFor();
    await pg.setInputFiles('input[name=plugin]', 'examples/plugins/metric.json');
    await pg.locator('.err').waitFor({ state: 'detached' });
    await shot('plug-settings');
    await pg.getByRole('button', { name: 'Usuń wtyczkę Ryzyka' }).click();
    await pg.locator('dialog').last().getByRole('button', { name: 'Usuń', exact: true }).click();
    await pg.getByText('Ryzyka 1.0.0').waitFor({ state: 'detached' });
    const e = (await api('GET', `${E}/${riskId}`)).j;
    assert.equal(e.text, 'Dostawca się spóźni');
    assert.equal(e.data.chance, 40);
    await pg.getByRole('button', { name: 'Agenci i API' }).click();
    await pg.getByRole('button', { name: 'Dodaj powiadomienie' }).click();
    await choose(pg, 'label:has-text("Co wysyłać") .sel > button', 'changes');
    await pg.locator('[name=hook-url]').fill('https://example.com/h');
    assert.ok(await pg.getByRole('button', { name: 'Dodaj', exact: true }).isDisabled());
    await shot('hook-settings');
    await pg.goto(`${B}/b/${id}#debug`);
    await pg.waitForFunction(() => (window as any).engine?.ready);
    await pg.evaluate((i) => {
      const E = (window as any).engine;
      E.select([i]);
      E.fitSel();
    }, riskId);
    await sleep(300);
    await shot('plug-missing');
    assert.equal((await web('POST', '/api/plugins', risk, own)).s, 200);
  },
);
await br.close();

// ---- the Jira example, against a made-up Jira that behaves like the documented addresses
type Issue = { id: string; summary: string; status: string; duedate: string | null; assignee: string | null };
const issues = new Map<string, Issue>([
  ['KAN-1', { id: '1', summary: 'Plan wydania', status: 'new', duedate: null, assignee: 'Ola' }],
  ['KAN-2', { id: '2', summary: 'Testy', status: 'indeterminate', duedate: '2027-02-01', assignee: null }],
]);
const wrote: string[] = [];
const jira = http
  .createServer((q, r) => {
    let b = '';
    q.on('data', (d) => (b += d));
    q.on('end', () => {
      const u = new URL(q.url!, 'http://x');
      const send = (s: number, j?: any) => {
        r.statusCode = s;
        r.end(j ? JSON.stringify(j) : '');
      };
      if (q.headers.authorization !== 'Basic ' + Buffer.from('a@example.com:klucz').toString('base64'))
        return send(401);
      const j = b ? JSON.parse(b) : null;
      const st = (k: string) => ({ statusCategory: { key: k } });
      if (u.pathname === '/rest/api/3/search/jql') {
        const all = [...issues];
        const at = +(u.searchParams.get('nextPageToken') ?? 0);
        return send(200, {
          issues: all.slice(at, at + 1).map(([key, i]) => ({
            id: i.id,
            key,
            fields: {
              summary: i.summary,
              status: st(i.status),
              duedate: i.duedate,
              assignee: i.assignee && { displayName: i.assignee },
            },
          })),
          ...(at + 1 < all.length ? { nextPageToken: String(at + 1), isLast: false } : { isLast: true }),
        });
      }
      if (q.method === 'POST' && u.pathname === '/rest/api/3/issue') {
        const id = String(issues.size + 1),
          key = 'KAN-' + id;
        issues.set(key, {
          id,
          summary: j.fields.summary,
          status: 'new',
          duedate: j.fields.duedate ?? null,
          assignee: null,
        });
        wrote.push('create ' + j.fields.summary);
        return send(201, { id, key });
      }
      const m = /^\/rest\/api\/3\/issue\/([\w-]+)(\/transitions)?$/.exec(u.pathname);
      const i = m && issues.get(m[1]);
      if (!i) return send(404);
      if (m![2]) {
        if (q.method === 'GET')
          return send(200, {
            transitions: [
              ['11', 'new'],
              ['21', 'indeterminate'],
              ['31', 'done'],
            ].map(([id, k]) => ({ id, to: st(k) })),
          });
        i.status = ({ 11: 'new', 21: 'indeterminate', 31: 'done' } as any)[j.transition.id];
        wrote.push(`${m![1]} ${i.status}`);
        return send(204);
      }
      if (j.fields.summary !== undefined) i.summary = j.fields.summary;
      if ('duedate' in j.fields) i.duedate = j.fields.duedate;
      wrote.push(`${m![1]} ${Object.keys(j.fields)}`);
      send(204);
    });
  })
  .listen(portOf(import.meta.url, 2));
await check('the Jira example keeps both sides in step, without echoes', async () => {
  const jt = await token('write', id2);
  const J = `/boards/${id2}/elements`;
  const round = () =>
    new Promise<string>((ok, no) => {
      const p = spawn(process.execPath, ['examples/jira-sync/sync.mjs', '--once'], {
        env: {
          ...process.env,
          BOARD_URL: B,
          BOARD_ID: id2,
          BOARD_TOKEN: jt,
          JIRA_URL: `http://localhost:${portOf(import.meta.url, 2)}`,
          JIRA_EMAIL: 'a@example.com',
          JIRA_API_TOKEN: 'klucz',
          JIRA_JQL: 'project = KAN',
          JIRA_PROJECT: 'KAN',
          STATE_FILE: path.join(data, 'jira.json'),
        },
      });
      let o = '';
      p.stdout.on('data', (d) => (o += d));
      p.stderr.on('data', (d) => (o += d));
      p.on('close', (c) => (c ? no(new Error(o)) : ok(o)));
    });
  await round();
  const cards = async () =>
    Object.fromEntries((await api('GET', `${J}?source=jira`)).j.elements.map((c: any) => [c.key, c]));
  let c = await cards();
  assert.equal(c['KAN-1'].text, 'Plan wydania');
  assert.equal(c['KAN-1'].assignee, 'Ola');
  assert.equal(c['KAN-2'].status, 'doing');
  assert.equal(c['KAN-2'].due, '2027-02-01');
  assert.equal(c['KAN-1'].link, `http://localhost:${portOf(import.meta.url, 2)}/browse/KAN-1`);
  const rev = c['KAN-1'].rev;
  assert.equal(await round(), '', 'a quiet round says nothing');
  assert.deepEqual(wrote, []);
  assert.equal((await cards())['KAN-1'].rev, rev);
  await api('PATCH', `${J}/${c['KAN-1'].id}`, { status: 'done', text: 'Plan wydania 2' });
  issues.get('KAN-2')!.summary = 'Testy ręczne';
  await round();
  assert.deepEqual([issues.get('KAN-1')!.status, issues.get('KAN-1')!.summary], ['done', 'Plan wydania 2']);
  c = await cards();
  assert.equal(c['KAN-2'].text, 'Testy ręczne');
  assert.equal(c['KAN-1'].status, 'done');
  const w = wrote.length;
  assert.equal(await round(), '');
  assert.equal(wrote.length, w, 'no echo');
  await api('POST', J, {
    elements: [
      { type: 'card', text: 'Nowe z tablicy', tags: ['jira'], status: 'doing' },
      { type: 'card', text: 'Zwykła karta' },
      { type: 'card', text: 'Podrobiona', source: 'jira', key: 'KAN-2', status: 'done' },
    ],
  });
  await round();
  await round();
  assert.deepEqual(issues.get('KAN-3'), {
    id: '3',
    summary: 'Nowe z tablicy',
    status: 'indeterminate',
    duedate: null,
    assignee: null,
  });
  assert.equal(issues.size, 3);
  assert.equal(issues.get('KAN-2')!.status, 'indeterminate', 'a card with a borrowed key changes nothing in Jira');
});
ear.close();
jira.close();
await check('every answer was as OpenAPI says', async () => {
  assert.deepEqual([...drift], []);
  for (const x of [
    'GET /boards/{id}/changes 200',
    'PUT /boards/{id}/sync 200',
    'PATCH /boards/{id}/elements/{element} 409',
    'POST /boards 201',
    'DELETE /boards/{id}/elements 200',
  ])
    assert.ok(seen.has(x), x);
});
await check('no errors in the browser or on the server', async () => {
  assert.deepEqual(errs, []);
  assert.ok(!/uncaught|unhandled|Error:/i.test(log), log.slice(-800));
});
srv.kill();
console.log(bad.length ? `\nFailed: ${bad.length}` : '\nAll good.');
process.exit(bad.length ? 1 : 0);
