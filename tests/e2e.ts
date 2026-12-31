// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Drives the built app like a team would: an owner, a guest with a link, an agent over MCP, and the assistant on a stand-in model. */
import { choose } from './pick';
import { chromium, type Page } from 'playwright';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { portOf } from './ports';

const PORT = portOf(import.meta.url),
  B = `http://localhost:${PORT}`,
  SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const data = mkdtempSync(path.join(tmpdir(), 'kbb-'));
let log = '';
const run = () => {
  const p = spawn(process.execPath, ['--no-warnings', 'dist/server.mjs'], {
    env: {
      ...process.env,
      DATA_DIR: data,
      PORT: String(PORT),
      SETUP_TOKEN: 'setup-token',
      BASE_URL: '',
      LINK_PREVIEWS: 'off',
    },
  });
  p.stdout.on('data', (d) => (log += d));
  p.stderr.on('data', (d) => (log += d));
  return p;
};
let srv = run();
const up = async () => {
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(B + '/api/health')).ok) return;
    } catch {
      /* not yet */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not start\n' + log);
};
await up();
const seen: any[] = [],
  hooks: any[] = [];
const mock = createServer((q, r) => {
  let b = '';
  q.on('data', (d) => (b += d));
  q.on('end', () => {
    if (q.url!.split('?')[0].endsWith('/models')) {
      r.setHeader('content-type', 'application/json');
      return r.end(JSON.stringify({ data: [{ id: 'test-model' }] }));
    }
    if (q.url === '/hook') {
      hooks.push({ h: q.headers, b, j: JSON.parse(b) });
      return r.end('ok');
    }
    const j = JSON.parse(b);
    seen.push({ url: q.url, h: q.headers, j });
    r.setHeader('content-type', 'text/event-stream');
    const s = (o: any) => r.write(`data: ${JSON.stringify(o)}\n\n`);
    const anth = q.url!.includes('/v1/messages');
    const second = JSON.stringify(j.messages).includes(anth ? 'tool_result' : '"role":"tool"');
    const args = JSON.stringify({
      elements: [
        { type: 'sticky', text: 'Pomysł od modelu', color: 'teal' },
        { type: 'sticky', text: 'Drugi pomysł', color: 'teal' },
      ],
      note: 'dwa pomysły',
    });
    if (anth) {
      if (!second) {
        s({
          type: 'content_block_start',
          index: 0,
          content_block: { type: 'tool_use', id: 'tu_1', name: 'add_elements', input: {} },
        });
        s({
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'input_json_delta', partial_json: args.slice(0, 30) },
        });
        s({ type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: args.slice(30) } });
      } else {
        s({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
        s({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Proponuję dwie karteczki.' } });
      }
    } else if (!second) {
      s({
        choices: [
          {
            delta: {
              tool_calls: [{ index: 0, id: 'c1', function: { name: 'add_elements', arguments: args.slice(0, 20) } }],
            },
          },
        ],
      });
      s({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: args.slice(20) } }] } }] });
    } else s({ choices: [{ delta: { content: 'Gotowe z modelu lokalnego.' } }] });
    r.write('data: [DONE]\n\n');
    r.end();
  });
}).listen(portOf(import.meta.url, 1));

const br = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome',
  args: ['--no-sandbox'],
});
const errs: string[] = [];
const watch = (p: Page, n: string) => {
  p.on('pageerror', (e) => errs.push(`${n}: ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && !/401|403|404|400/.test(m.text()) && errs.push(`${n}: ${m.text()}`));
};
const ok = (s: string) => console.log('  ok  ' + s);
const shot = async (p: Page, n: string) => {
  if (SHOTS) {
    await p.waitForTimeout(350);
    await p.screenshot({ path: `${SHOTS}/${n}.png` });
  }
};
const st = (p: Page, f: string) => p.evaluate(`(() => { const E = window.engine; return ${f}; })()`) as Promise<any>;
const until = async (f: () => Promise<any>, what: string, ms = 6000) => {
  const t = Date.now();
  for (;;) {
    const v = await f().catch(() => null);
    if (v) return v;
    if (Date.now() - t > ms) throw new Error('timeout: ' + what);
    await new Promise((r) => setTimeout(r, 60));
  }
};
try {
  const c1 = await br.newContext({ viewport: { width: 1360, height: 820 }, locale: 'pl-PL' });
  const p = await c1.newPage();
  watch(p, 'owner');
  await p.goto(B + '/setup#setup-token');
  await p.fill('input[autocomplete=name]', 'Adam');
  await p.fill('input[type=email]', 'p@example.com');
  await p.fill('input[type=password]', 'dlugie-haslo-1');
  await p.click('button.btn');
  await p.waitForSelector('.home-p');
  await p.waitForSelector('.sheets article');
  ok('first run creates the administrator and the welcome board');
  assert.equal(
    (
      await fetch(B + '/api/setup', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token: 'setup-token', name: 'X', email: 'x@example.com', password: 'dlugie-haslo-1' }),
      })
    ).status,
    400,
  );
  ok('setup works only once');
  await p.click('text=Nowa tablica');
  await p.waitForSelector('.board');
  const id = p.url().split('/b/')[1];
  await p.goto(`${B}/b/${id}#debug`);
  await p.reload();
  await until(() => st(p, 'E.ready'), 'board ready');

  await p.keyboard.press('n');
  await p.mouse.click(420, 300);
  await p.waitForSelector('[role=textbox]');
  await p.keyboard.type('Wdrożenia są za długie');
  await p.keyboard.press('Escape');
  await until(() => st(p, 'E.order.length === 1 && E.order[0].text === "Wdrożenia są za długie"'), 'sticky');
  ok('sticky note with text');
  await p.evaluate(() => {
    const E = (window as any).engine;
    E.edit(E.order[0].id);
    for (const k of ['!', '?', 'Escape'])
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
  });
  await until(() => st(p, '!E.editing && E.order[0].text === "Wdrożenia są za długie!?"'), 'keys before the field');
  await p.evaluate(() => {
    const E = (window as any).engine;
    E.patch([E.order[0].id], { text: 'Wdrożenia są za długie' });
  });
  ok('keys pressed before the text field appears are kept, also when Escape comes first');
  /* Playwright puts letters like ó straight at the caret, with no key press, so the new field has to be there first */ await p.mouse.dblclick(
    760,
    300,
  );
  await until(() => p.evaluate(() => document.activeElement?.getAttribute('role') === 'textbox'), 'the new field');
  await p.keyboard.type('Brakuje testów');
  await p
    .waitForFunction(() => document.querySelector('[role=textbox]')?.textContent === 'Brakuje testów', null, {
      timeout: 5000,
    })
    .catch(async (x) => {
      console.log(
        'FIELD',
        JSON.stringify(
          await p.evaluate(() => ({
            t: document.querySelector('[role=textbox]')?.textContent,
            n: document.querySelectorAll('[role=textbox]').length,
            act:
              document.activeElement?.tagName +
              '.' +
              document.activeElement?.className +
              '/' +
              document.activeElement?.getAttribute('role'),
            tool: (window as any).engine.tool,
            editing: !!(window as any).engine.editing,
            order: (window as any).engine.order.map((e: any) => e.t + ':' + e.text),
          })),
        ),
      );
      throw x;
    });
  await p.keyboard.press('Escape');
  await until(() => st(p, 'E.order.length === 2'), 'dblclick sticky');
  ok('double-click adds a note');
  const at = async (t: string) =>
    (await st(
      p,
      `(() => { const e = E.order.find(x => x.text === ${JSON.stringify(t)}); if (!e) throw new Error('no element with this text; texts are: ' + JSON.stringify(E.order.map(x => x.text))); const s = E.toScreen({ x: e.x + e.w / 2, y: e.y + e.h / 2 }); const r = document.querySelector('canvas').getBoundingClientRect(); return { x: s.x + r.left, y: s.y + r.top }; })()`,
    )) as { x: number; y: number };
  const a = await at('Brakuje testów');
  await p.mouse.move(a.x, a.y);
  await p.mouse.down();
  await p.mouse.move(a.x + 40, a.y + 150, { steps: 6 });
  await p.mouse.up();
  const a2 = await at('Brakuje testów');
  assert.ok(Math.abs(a2.y - a.y - 150) < 12, 'moved');
  await p.keyboard.press('Control+z');
  const a3 = await at('Brakuje testów');
  assert.ok(Math.abs(a3.y - a.y) < 2, 'undone');
  ok('drag and undo');
  await p.keyboard.press('Escape');
  await p.keyboard.press('l');
  const b0 = await at('Wdrożenia są za długie');
  await p.mouse.move(b0.x, b0.y);
  await p.mouse.down();
  await p.mouse.move(a.x, a.y, { steps: 8 });
  await p.mouse.up();
  assert.ok(await st(p, 'E.order.some(e => e.t === "line" && e.from.id && e.to.id)'));
  ok('connector glued to both notes');
  await p.keyboard.press('Escape');
  await p.keyboard.press('p');
  await p.mouse.move(300, 560);
  await p.mouse.down();
  for (let i = 0; i < 20; i++) await p.mouse.move(300 + i * 9, 560 + Math.sin(i / 2) * 26);
  await p.mouse.up();
  assert.ok(await st(p, 'E.order.some(e => e.t === "draw" && e.pts.length > 10)'));
  ok('freehand drawing');
  await p.keyboard.press('v');
  await p.evaluate(() => {
    const d = new DataTransfer();
    d.setData('text/plain', 'Raz\nDwa\nTrzy');
    document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true }));
  });
  await until(() => st(p, 'E.order.filter(e => ["Raz","Dwa","Trzy"].includes(e.text)).length === 3'), 'paste list');
  ok('a pasted list becomes notes');
  await p.evaluate(() => {
    const d = new DataTransfer();
    d.setData('text/plain', 'flowchart LR\nA[Start] --> B{OK?}\nB -->|tak| C([Koniec])');
    document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true }));
  });
  await until(() => st(p, 'E.order.some(e => e.kind === "diamond" && e.text === "OK?")'), 'mermaid');
  ok('pasted Mermaid becomes shapes');
  await shot(p, '01-board');

  // guest
  await p.click('.share');
  await p.click('.lrow:nth-of-type(2) input, .dlg .lrow >> nth=1 >> input');
  const links = await until(async () => {
    const l = await p.evaluate(async (i) => (await (await fetch(`/api/boards/${i}/share`)).json()).links, id);
    return l.length && l;
  }, 'link');
  assert.equal(links[0].role, 'comment');
  await shot(p, '02-share');
  await p.keyboard.press('Escape');
  const c2 = await br.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2,
    locale: 'pl-PL',
  });
  const g = await c2.newPage();
  watch(g, 'guest');
  assert.equal((await c2.request.get(`${B}/api/boards/${id}`)).status(), 401);
  await g.goto(`${B}/b/${id}#k=${links[0].token}`);
  await g.fill('input', 'Ola');
  await g.click('button.btn');
  await g.waitForSelector('.board');
  await g.goto(`${B}/b/${id}#debug`);
  await g.reload();
  await until(() => st(g, 'E.ready && E.order.length > 5'), 'guest sees the board');
  ok('guest joins by link with a name only');
  await shot(g, '03-phone');
  assert.equal(await st(g, 'E.role'), 'comment');
  const n0 = await st(p, 'E.order.length');
  await g.evaluate(() => {
    const E = (window as any).engine;
    E.doc.transact(() => E.doc.getMap('els').delete(E.order[0].id));
  });
  await p.waitForTimeout(500);
  assert.equal(await st(p, 'E.order.length'), n0);
  ok('server drops writes from a comment-only link');
  await g.reload();
  await until(() => st(g, `E.ready && E.order.length === ${n0}`), 'guest resync');
  await p.waitForFunction(() => document.querySelectorAll('.people .av').length === 1);
  ok('people see each other');
  await g.evaluate(async (i) => {
    const E = (window as any).engine;
    const e = E.order.find((x: any) => x.text === 'Dwa');
    await fetch(`/api/boards/${i}/comments`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: '@agent rozwiń to, proszę', el: e.id }),
    });
  }, id);
  await until(() => st(p, 'E.threads.length === 1'), 'comment arrives');
  ok('guest comment appears live');

  // voting
  await p.evaluate(async (i) => {
    await fetch(`/api/boards/${i}/vote/start`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"per":2}',
    });
  }, id);
  await until(() => st(g, 'E.tool === "vote"'), 'vote mode');
  const v1 = await st(
    g,
    '(() => { E.fitAll(false); const e = E.order.find(x => x.text === "Dwa"); const s = E.toScreen({x:e.x+e.w/2,y:e.y+e.h/2}); const r = document.querySelector("canvas").getBoundingClientRect(); return {x:s.x+r.left,y:s.y+r.top}; })()',
  );
  await g.touchscreen.tap(v1.x, v1.y);
  await g.waitForTimeout(500);
  await g.touchscreen.tap(v1.x, v1.y);
  await until(() => st(p, 'E.meta.vote.cast === 2'), 'votes counted');
  await shot(g, '04-phone-vote');
  assert.equal(await st(p, 'E.meta.vote.results'), undefined);
  const over = await g.evaluate(async (i) => {
    const E = (window as any).engine;
    return (
      await fetch(`/api/boards/${i}/vote`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ el: E.order.find((x: any) => x.text === 'Raz').id, n: 1 }),
      })
    ).status;
  }, id);
  assert.equal(over, 400);
  await p.click('.vbar .btn:has-text("Zakończ")');
  await until(() => st(p, 'E.meta.vote && !E.meta.vote.on && Object.values(E.meta.vote.results)[0] === 2'), 'results');
  ok('dot voting: secret until closed, limit enforced');
  await p.waitForSelector('ol.res li');
  await shot(p, '05-vote-results');
  await p.click('.panel [aria-label="Zamknij"]');

  // agent over MCP with OAuth, the way a chat app connects
  const un = await fetch(B + '/mcp', { method: 'POST' });
  assert.equal(un.status, 401);
  const prm = await (await fetch(un.headers.get('www-authenticate')!.match(/resource_metadata="([^"]+)"/)![1])).json();
  assert.equal(prm.resource, B + '/mcp');
  const as = await (await fetch(prm.authorization_servers[0] + '/.well-known/oauth-authorization-server')).json();
  const cb = 'http://127.0.0.1:45454/callback';
  const reg = await (
    await fetch(as.registration_endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ client_name: 'Claude', redirect_uris: ['http://127.0.0.1/callback'] }),
    })
  ).json();
  assert.equal(
    (
      await fetch(as.registration_endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ redirect_uris: ['javascript:alert(1)'] }),
      })
    ).status,
    400,
  );
  const ver = randomBytes(32).toString('base64url');
  const au = new URL(as.authorization_endpoint);
  for (const [k, v] of Object.entries({
    response_type: 'code',
    client_id: reg.client_id,
    redirect_uri: cb,
    state: 'st8',
    code_challenge: createHash('sha256').update(ver).digest('base64url'),
    code_challenge_method: 'S256',
    resource: prm.resource,
    scope: 'boards:read boards:propose boards:write',
  }))
    au.searchParams.set(k, v);
  assert.equal(
    (
      await fetch(au.toString().replace(encodeURIComponent(cb), encodeURIComponent('https://evil.example/cb')), {
        redirect: 'manual',
      })
    ).status,
    400,
  );
  const q = await c1.newPage();
  let back = '';
  await q.route('http://127.0.0.1:45454/**', (r) => {
    back = r.request().url();
    return r.fulfill({ body: 'ok' });
  });
  await q.goto(au.toString());
  await q.waitForSelector('.levels');
  await shot(q, '06-consent');
  await q.click('button:text-is("Zezwól")');
  await until(async () => back, 'redirect back');
  await q.close();
  const bu = new URL(back);
  assert.equal(bu.searchParams.get('state'), 'st8');
  assert.equal(bu.searchParams.get('iss'), B);
  const form = (o: any) => fetch(as.token_endpoint, { method: 'POST', body: new URLSearchParams(o) });
  assert.equal((await form({ grant_type: 'authorization_code', code: 'nope', code_verifier: ver })).status, 400);
  const tok = await (
    await form({
      grant_type: 'authorization_code',
      code: bu.searchParams.get('code'),
      redirect_uri: cb,
      client_id: reg.client_id,
      code_verifier: ver,
    })
  ).json();
  assert.ok(tok.access_token);
  assert.equal(
    (
      await form({
        grant_type: 'authorization_code',
        code: bu.searchParams.get('code'),
        redirect_uri: cb,
        client_id: reg.client_id,
        code_verifier: ver,
      })
    ).status,
    400,
  );
  const t2 = await (
    await form({ grant_type: 'refresh_token', refresh_token: tok.refresh_token, client_id: reg.client_id })
  ).json();
  assert.ok(t2.access_token && t2.refresh_token !== tok.refresh_token);
  ok('OAuth: discovery, registration, consent, PKCE, refresh rotation');
  const mcp = async (token: string, mode: string) => {
    const c = new Client({ name: 'test', version: '1' }, { versionNegotiation: { mode } } as any);
    await c.connect(
      new StreamableHTTPClientTransport(new URL(B + '/mcp'), {
        requestInit: { headers: { Authorization: 'Bearer ' + token } },
      }),
    );
    return c;
  };
  for (const m of ['legacy', 'auto']) {
    const c = await mcp(t2.access_token, m);
    const names = (await c.listTools()).tools.map((t) => t.name);
    assert.ok(names.includes('add_elements') && !names.includes('create_board'));
    await c.close();
  }
  ok('MCP: both protocol generations, tools match the granted level');
  const ag = await mcp(t2.access_token, 'auto');
  const call = async (n: string, x: any) => {
    const r: any = await ag.callTool({ name: n, arguments: { board_id: id, ...x } });
    return { err: !!r.isError, text: r.content[0].text as string, all: r.content };
  };
  const rq = await call('list_requests', {});
  assert.match(rq.text, /rozwiń to/);
  const txt = (await call('get_board', {})).text;
  assert.match(txt, /Wdrożenia są za długie/);
  assert.match(txt, /## Connections/);
  assert.equal((await call('view_board', {})).all[1].mimeType, 'image/png');
  const ids = Object.fromEntries(
    [...txt.matchAll(/sticky\) (.+?)(?: \[\d+ votes\])? by .*?\{(\w+)\}/g)].map((m) => [m[1], m[2]]),
  );
  assert.equal((await call('add_elements', { elements: [{ type: 'sticky', text: 'x' }], mode: 'apply' })).err, true);
  const before = await st(p, 'E.order.length');
  await call('organize', {
    groups: [
      { title: 'Liczebniki z listy', ids: [ids.Raz, ids.Dwa, ids.Trzy] },
      { title: 'Dostarczanie trwa zbyt długo', ids: [ids['Wdrożenia są za długie'], ids['Brakuje testów']] },
    ],
    note: 'grupuję karteczki po znaczeniu',
  });
  await p.waitForSelector('.draft');
  assert.equal(await st(p, 'E.order.length'), before);
  await p.click('.draft .lk');
  await p.waitForTimeout(500);
  {
    const px = (await p.evaluate(() => {
      const E = (window as any).engine;
      const c = document.querySelector('canvas')!;
      const x = c.getContext('2d')!;
      const old = E.order.find((e: any) => e.text === 'Raz');
      E.zoomTo({ x: old.x - 60, y: old.y - 60, w: 400, h: 300 }, { anim: false });
      return new Promise((r) =>
        setTimeout(() => {
          const s = E.toScreen({ x: old.x + 12, y: old.y + 12 });
          const d = c.width / E.size.w;
          r({ alpha: x.globalAlpha, note: [...x.getImageData(s.x * d, s.y * d, 1, 1).data] });
        }, 300),
      );
    })) as any;
    assert.equal(px.alpha, 1);
    assert.ok(px.note[2] < 243 && px.note[2] > 200, 'the old place is faded but visible: ' + px.note);
    await p.click('.draft .lk');
    await p.waitForTimeout(500);
  }
  await shot(p, '07-agent-draft');
  ok('agent proposal is a draft, the board is unchanged');
  await p.click('.draft .btn:has-text("Przyjmij")');
  await until(() => st(p, 'E.order.filter(e => e.t === "frame").length === 2'), 'accepted');
  await shot(p, '08-accepted');
  await until(async () => /accepted/.test((await call('get_change', {})).text), 'agent learns the decision');
  await p.click('.toast button:has-text("Cofnij")');
  await until(() => st(p, 'E.order.filter(e => e.t === "frame").length === 0'), 'reverted');
  ok('accept and one-click undo');
  await call('comment', { thread_id: rq.text.match(/thread (\w+)/)![1], text: 'Rozwinięte.' });
  assert.match((await call('list_requests', {})).text, /No open/);
  ok('agent answers a request from a comment');

  // private writing
  await p.click('.top [aria-label="Warsztat"]');
  await p.click('.mi:has-text("Pisanie prywatne")');
  await p.keyboard.press('n');
  await p.mouse.click(1000, 640);
  await p.keyboard.type('Sekret');
  await p.keyboard.press('Escape');
  await until(() => st(g, 'E.order.some(e => e.text === "Sekret" && E.masked(e))'), 'masked for others');
  assert.doesNotMatch((await call('get_board', {})).text, /Sekret/);
  await p.click('.chip.warm');
  assert.match(
    await until(async () => {
      const t = (await call('get_board', {})).text;
      return /Sekret/.test(t) && t;
    }, 'revealed'),
    /Sekret/,
  );
  ok('private writing hides notes from people and agents until revealed');

  // assistant with own key, both API styles
  for (const [kind, url, reply] of [
    ['anthropic', `http://localhost:${portOf(import.meta.url, 1)}`, 'Proponuję dwie karteczki.'],
    ['openai', `http://localhost:${portOf(import.meta.url, 1)}/v1`, 'Gotowe z modelu lokalnego.'],
  ]) {
    const pid = await p.evaluate(
      async (o) => {
        const h = { 'content-type': 'application/json' };
        const m = await (
          await fetch('/api/providers/models', {
            method: 'POST',
            headers: h,
            body: JSON.stringify({ ...o, key: 'sk-tajny' }),
          })
        ).json();
        return (
          await (
            await fetch('/api/providers', {
              method: 'POST',
              headers: h,
              body: JSON.stringify({ ...o, label: o.kind, key: 'sk-tajny', model: m.models[0] }),
            })
          ).json()
        ).id;
      },
      { kind, base_url: url },
    );
    await p.evaluate((x) => localStorage.setItem('kb-prov', x), pid);
    await p.click('.btn.ai');
    await p.waitForSelector('.ask textarea');
    await p.waitForFunction((x) => document.querySelector<HTMLElement>('.ask .sel > button')?.dataset.value === x, pid);
    await p.fill('.ask textarea', 'Dodaj dwa pomysły');
    await p.keyboard.press('Enter');
    await p.waitForSelector(`.m.assistant:has-text("${reply}")`);
    await p.waitForSelector('.draft');
    if (kind === 'anthropic') await shot(p, '09-assistant');
    await p.click('.draft .btn:has-text("Przyjmij")');
    await p.click('.panel .lk');
    await p.click('.panel header .ib');
  }
  await until(() => st(p, 'E.order.filter(e => e.text === "Pomysł od modelu").length === 2'), 'assistant notes');
  assert.equal(seen[0].h['x-api-key'], 'sk-tajny');
  assert.equal(seen[2].h.authorization, 'Bearer sk-tajny');
  assert.ok(!JSON.stringify(seen[0].j.tools).includes('board_id'));
  assert.ok(!JSON.stringify(await p.evaluate(async () => (await fetch('/api/providers')).json())).includes('sk-tajny'));
  ok('assistant on own key: Anthropic and OpenAI-compatible APIs, key never returned');

  // a webhook for outside agents, and a standing agent with a role
  const json = (path: string, body?: any, method = 'POST') =>
    p.evaluate(
      async ([u, b, m]) => {
        const r = await fetch(u as string, {
          method: m as string,
          headers: { 'content-type': 'application/json' },
          body: b === null ? undefined : JSON.stringify(b),
        });
        return { s: r.status, j: await r.json().catch(() => ({})) };
      },
      [path, body ?? null, method] as const,
    );
  const say = (text: string) => json(`/api/boards/${id}/comments`, { text, x: 40, y: 40 });
  const hk = (await json('/api/hooks', { url: `http://localhost:${portOf(import.meta.url, 1)}/hook` })).j;
  assert.ok(hk.secret.length > 30);
  assert.ok(!JSON.stringify((await json('/api/hooks', undefined, 'GET')).j).includes(hk.secret));
  await say('@agent policz karteczki');
  const got = await until(async () => hooks.find((h) => h.j.event === 'request'), 'webhook');
  assert.equal(
    got.h['x-handyboard-signature'],
    'sha256=' + createHmac('sha256', hk.secret).update(`${got.h['x-handyboard-timestamp']}.${got.b}`).digest('hex'),
  );
  assert.deepEqual(Object.keys(got.j).sort(), [
    'at',
    'board_id',
    'board_title',
    'by',
    'element_id',
    'event',
    'text',
    'thread_id',
    'url',
  ]);
  assert.equal(got.j.text, '@agent policz karteczki');
  assert.equal(got.j.board_id, id);
  const nh = hooks.length;
  await call('comment', { text: '@agent pisze agent', x: 0, y: 0 });
  await say('zwykły komentarz');
  await p.waitForTimeout(400);
  assert.equal(hooks.length, nh);
  assert.equal((await json(`/api/hooks/${hk.id}/test`)).j.status, 200);
  assert.equal(hooks[hooks.length - 1].j.event, 'ping');
  ok('webhook: signed, carries only the one comment, agents and plain comments do not fire it');
  const prov = (await json('/api/providers', undefined, 'GET')).j.find((x: any) => x.kind === 'anthropic').id;
  const sa = await json(`/api/boards/${id}/agents`, { role: 'scribe', provider: prov, extra: 'Pisz krótko.' });
  assert.equal(sa.s, 200);
  const ns = seen.length,
    nn = await st(p, 'E.order.length'),
    nk = hooks.length;
  await say('Hej @skryba, zapisz ustalenia');
  await until(
    () => st(p, 'E.threads.some(t => t.msgs.some(m => m.agent && m.by === "Skryba (AI)" && /Proponuję/.test(m.text)))'),
    'standing agent answers',
    15000,
  );
  assert.match(seen[ns].j.system.map((x: any) => x.text).join('\n'), /scribe[\s\S]*Pisz krótko\./);
  assert.match(JSON.stringify(seen[ns].j.messages), /zapisz ustalenia/);
  assert.equal(await st(p, 'E.order.length'), nn);
  assert.match((await call('get_change', {})).text, /pending.*by Skryba \(AI\)/);
  assert.equal(hooks.length, nk);
  await p.waitForSelector('.draft');
  await p.click('.draft .btn:has-text("Odrzuć")');
  await p.click('.btn.ai');
  await p.waitForSelector('.standing li:has-text("@skryba")');
  await shot(p, '12-standing-agent');
  await choose(p, '.ask .sel > button', '+');
  await p.click('.setnav button:has-text("Agenci")');
  await p.waitForSelector(`li:has-text("localhost:${portOf(import.meta.url, 1)}/hook")`);
  await shot(p, '13-webhooks');
  await p.keyboard.press('Escape');
  await p.click('.panel header .ib');
  assert.equal((await json(`/api/boards/${id}/agents/${sa.j.id}`, undefined, 'DELETE')).s, 200);
  const ns2 = seen.length;
  await say('@skryba jeszcze raz');
  await p.waitForTimeout(600);
  assert.equal(seen.length, ns2);
  await json('/api/hooks/' + hk.id, undefined, 'DELETE');
  ok('standing agent: answers only when called by name, proposes a draft, stops when removed');

  // history, export, restart
  const h1 = await st(p, 'E.order.length');
  await p.evaluate(async (i) => {
    await fetch(`/api/boards/${i}/history`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"label":"wersja"}',
    });
  }, id);
  await p.keyboard.press('Control+a');
  await p.keyboard.press('Delete');
  await p.click('dialog:has-text("Usunąć razem z komentarzami?") button:has-text("Usuń")');
  await until(() => st(p, 'E.order.length === 0'), 'cleared');
  await p.waitForTimeout(300);
  await p.evaluate(async (i) => {
    const l = await (await fetch(`/api/boards/${i}/history`)).json();
    const r = await fetch(`/api/boards/${i}/history/${l.find((s: any) => s.label === 'wersja').id}`, {
      method: 'POST',
    });
    if (!r.ok) throw new Error('restore ' + r.status);
  }, id);
  await until(() => st(p, `E.order.length === ${h1}`), 'restored').catch(async (e) => {
    console.log(
      'expected',
      h1,
      'got',
      await st(p, 'E.order.length'),
      await p.evaluate(async (i) => (await fetch(`/api/boards/${i}/history`)).json(), id),
    );
    throw e;
  });
  ok('version history restores everything');
  for (const [f, sig] of [
    ['png', '89504e47'],
    ['svg', '3c737667'],
    ['md', '2320'],
    ['json', '7b'],
  ]) {
    const r = await c1.request.get(`${B}/api/boards/${id}/export/${f}`);
    assert.ok((await r.body()).toString('hex').startsWith(sig), f);
  }
  const [dl] = await Promise.all([
    p.waitForEvent('download'),
    (async () => {
      await p.click('.top [aria-label="Menu tablicy"]');
      await p.click('.mrow button:has-text("PDF")');
      await p.click('.pdfout .btn');
    })(),
  ]);
  assert.ok(await dl.path());
  ok('export: PNG, SVG, Markdown, JSON, PDF');
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
  );
  const uf = await c1.request.post(`${B}/api/boards/${id}/files`, {
    data: png,
    headers: { 'content-type': 'image/png' },
  });
  const src = (await uf.json()).src;
  assert.equal((await fetch(B + src)).status, 401);
  assert.equal((await c1.request.post(`${B}/api/boards/${id}/files`, { data: '<svg onload=alert(1)>' })).status(), 400);
  ok('images are private to the board, SVG uploads refused');
  assert.equal(
    (await c1.request.post(`${B}/api/boards`, { data: {}, headers: { origin: 'https://evil.example' } })).status(),
    403,
  );
  ok('requests from other sites are refused');
  // ---- the server says it cannot write the board down (its own check is in rooms.test.ts): the page shows it while it lasts
  await st(p, '(E.net.unsaved = true, E.net.on.status(), true)');
  await p.waitForSelector('.off[role=alert]:has-text("Serwer nie może zapisać tablicy")');
  await st(p, '(E.net.unsaved = false, E.net.on.status(), true)');
  await until(async () => (await p.locator('.off').count()) === 0, 'the note goes away');
  ok('while the server cannot save the board, the page says so, and stops saying it afterwards');
  // ---- closing a tab: the browser asks only while something here has not reached the server
  const warned = (pg: Page) =>
    pg.evaluate(() => {
      const ev = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(ev);
      return ev.defaultPrevented;
    });
  await until(async () => !(await warned(p)), 'everything sent');
  assert.equal(await warned(p), false, 'nothing unsent: no question');
  const first = await st(p, 'E.order[0].id');
  // a change nobody sees and no later check looks at: the width of the outline of the first element
  const write = (n: number) => st(p, `(E.patch([${JSON.stringify(first)}], { sw: ${n} }), true)`);
  const has = (n: number) => st(g, `E.order.find((e) => e.id === ${JSON.stringify(first)})?.sw === ${n}`);
  await write(3);
  await until(async () => !(await warned(p)), 'taken by the server', 4000);
  await until(() => has(3), 'the other person has it');
  ok('closing the tab asks nothing when there is nothing unsent, also right after a change was sent');
  // a connection that looks open and is dead, as after the lid of a laptop was closed: the server stands still, nothing is cut
  srv.kill('SIGSTOP');
  await write(4);
  assert.equal(await warned(p), true, 'sent and not taken yet: the question is there');
  await p.waitForSelector('.off', { timeout: 12000 });
  assert.equal(await warned(p), true);
  srv.kill('SIGCONT');
  await until(() => has(4), 'delivered after all', 20000);
  await until(async () => !(await warned(p)), 'and the question is gone', 8000);
  assert.equal(await p.locator('.off').count(), 0);
  ok(
    'a dead connection is noticed in seconds: the page says it is offline, warns before closing, and delivers when the server is back',
  );
  srv.kill('SIGTERM');
  await new Promise((r) => srv.on('exit', r));
  await p.waitForSelector('.off');
  assert.equal(await warned(p), false, 'offline with nothing changed: no question');
  await p.mouse.dblclick(300, 700);
  await p.keyboard.type('Pisane bez sieci');
  await p.keyboard.press('Escape');
  assert.equal(await warned(p), true, 'changed while offline: the browser asks before the tab closes');
  // leaving the board inside the program closes no tab, so the program asks by itself: at the button to the list, and at Back
  const askd = p.locator('dialog[open]:has-text("Wyjść z tablicy?")'),
    here = p.url();
  await p.click('.top [aria-label="Wszystkie tablice"]');
  await askd.waitFor();
  assert.equal(p.url(), here);
  await p.keyboard.press('Escape');
  await askd.waitFor({ state: 'detached' });
  await p.evaluate(() => {
    history.pushState(null, '', '/');
    dispatchEvent(new PopStateEvent('popstate'));
  });
  await askd.waitFor();
  assert.equal(p.url().split('#')[0], here.split('#')[0], 'the address is the board again while the question waits');
  await p.keyboard.press('Escape');
  await askd.waitFor({ state: 'detached' });
  assert.ok(
    await st(p, 'E.order.some((e) => e.text === "Pisane bez sieci")'),
    'the board and the change are still there',
  );
  srv = run();
  await up();
  await until(
    () => st(g, 'E.net.status === "on" && E.order.some(e => e.text === "Pisane bez sieci")'),
    'offline edit delivered',
    20000,
  );
  await until(async () => !(await warned(p)), 'nothing owed after the restart', 8000);
  ok('work continues through a server restart and syncs back, and the question before closing is there only meanwhile');
  await p.evaluate(async (i) => {
    await fetch(`/api/boards/${i}/links`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"role":"comment","on":false}',
    });
  }, id);
  await g.waitForSelector('.cover');
  ok('turning a link off removes its guests at once');
  await p.click('.home');
  await p.waitForSelector('.sheets article:nth-child(2)');
  await p.waitForTimeout(500);
  await shot(p, '10-home');
  await p.locator('.sheets a', { hasText: 'Zacznij tutaj' }).click();
  await p.waitForSelector('.board');
  await p.waitForTimeout(900);
  await shot(p, '11-welcome');
  await p.click('.home');
  assert.equal(await p.locator('button:has-text("Tablica z AI")').count(), 0);
  await p.click('button:has-text("Nowa tablica")');
  await p.waitForSelector('.empty');
  const seen0 = seen.length;
  await p.click('.empty .btn:has-text("Polecenia dla AI")');
  await p.fill('.ask textarea', 'Zbuduj retro dla zespołu płatności, 8 osób, 45 minut');
  await p.keyboard.press('Enter');
  await p.waitForSelector('.draft', { timeout: 20000 });
  const nb = { path: await p.evaluate(() => location.pathname) };
  const sent = JSON.stringify(seen.slice(seen0).map((x) => x.j));
  assert.ok(
    sent.includes('build a board from scratch') &&
      sent.includes('retro dla zespołu płatności') &&
      sent.includes('set_plan') &&
      sent.includes('add_template'),
    'the request reaches the model with the guidance and the tools for building',
  );
  await p.click('.draft .btn:has-text("Przyjmij")');
  await p.waitForSelector('.draft', { state: 'detached' });
  await p.goto(B + nb.path + '#debug');
  await p.reload();
  await p.waitForSelector('.board');
  await until(
    () => st(p, `location.pathname === '/b/' + E.id && E.order.some((e) => e.text === "Pomysł od modelu")`),
    'accepted proposal on the new board',
  );
  ok('a new board can be built by the assistant from an ordinary message');
  await st(p, `(() => { E.setCam(9000, 9000, 1); E.setTool('doc'); })()`);
  await p.mouse.click(330, 420);
  await p.waitForSelector('.doced');
  await p.keyboard.type('# Instrukcja');
  await p.keyboard.press('Enter');
  await p.keyboard.type('Zwykle zdanie i ');
  await p.keyboard.press('Control+b');
  await p.keyboard.type('mocne');
  await p.keyboard.press('Control+b');
  await p.keyboard.type(' slowo');
  await p.keyboard.press('Enter');
  await p.click('.docbar [aria-label="Lista z punktami"]');
  await p.keyboard.type('punkt');
  await p.keyboard.press('Enter');
  await p.keyboard.press('Tab');
  await p.keyboard.type('glebiej');
  await p.keyboard.press('Enter');
  await p.keyboard.press('Enter');
  await p.keyboard.press('Enter');
  await p.keyboard.type('Dalej');
  await p.click('.docbar [aria-label="Nagłówek"]');
  const shown = await p.evaluate(() => {
    const d = document.querySelector('.doced')!;
    return {
      text: d.textContent,
      marks: [...d.querySelectorAll('[data-m]')].map((x) => (x as HTMLElement).dataset.m).join(''),
      bold: d.querySelector('b')?.textContent,
      big: parseFloat((d.firstElementChild as HTMLElement).style.fontSize),
    };
  });
  assert.ok(
    !/[#*]/.test(shown.text!) && shown.bold === 'mocne' && shown.marks === '•–' && shown.big > 20,
    'the document is edited the way it looks: ' + JSON.stringify(shown),
  );
  await p.click('.docbar [aria-label^="Gotowe"]');
  const dc = await st(
    p,
    `(() => { const e = E.order.find((x) => x.t === 'doc'); return e && { text: e.text, h: e.h, editing: !!E.editing }; })()`,
  );
  assert.equal(dc.text, '# Instrukcja\nZwykle zdanie i **mocne** slowo\n- punkt\n  - glebiej\n## Dalej');
  assert.ok(dc.h >= 120 && !dc.editing);
  await st(p, `(() => { const e = E.order.find((x) => x.t === 'doc'); E.select([e.id]); E.edit(e.id); })()`);
  await p.waitForSelector('.doced');
  assert.equal(
    await p.evaluate(() =>
      [...document.querySelectorAll('.doced > div')]
        .map((x) => (x as HTMLElement).dataset.k + ':' + x.textContent)
        .join('|'),
    ),
    'h1:Instrukcja|p:Zwykle zdanie i mocne slowo|ul:punkt|ul:glebiej|h2:Dalej',
  );
  await p.keyboard.press('Escape');
  assert.equal(await st(p, `E.order.find((x) => x.t === 'doc').text`), dc.text, 'opening and closing changes nothing');
  ok('a document is written like in a text editor: a bar with headings, bold and lists, no marks on screen');
  // a pasted address becomes a card by itself: a film plays on the board after a click, any other page opens in a new tab
  await c1.route('https://www.youtube-nocookie.com/**', (r) =>
    r.fulfill({ contentType: 'text/html', body: '<html><body>player</body></html>' }),
  );
  await st(
    p,
    `(() => { E.setCam(20000, 9000, 1); E.paste('https://youtu.be/dQw4w9WgXcQ?t=42'); E.setCam(20500, 9000, 1); E.paste('https://example.com/strona?a=1'); E.setCam(20000, 8800, 0.8); E.select([]); })()`,
  );
  const cards = await st(p, `E.order.filter((e) => e.t === 'link').map((e) => ({ href: e.href, w: e.w, h: e.h }))`);
  assert.equal(cards.length, 2);
  assert.ok(
    cards[0].h > 225 && cards[1].h < 80,
    'a film has room for its picture, a plain link is a low card: ' + JSON.stringify(cards),
  );
  assert.equal(await p.locator('.film').count(), 0, 'nothing plays by itself');
  const go = p.locator('.link-go');
  assert.equal(await go.getAttribute('href'), 'https://example.com/strona?a=1');
  assert.equal(await go.getAttribute('target'), '_blank');
  assert.match((await go.getAttribute('rel'))!, /noopener/);
  await c1.route('https://www.youtube.com/**', (r) =>
    r.fulfill({ contentType: 'text/html', body: '<html><body>player</body></html>' }),
  );
  await p.click('.film-go');
  await p.waitForSelector('.film iframe');
  await p.click('button:has-text("Prosi o logowanie?")');
  await p.waitForSelector('.film iframe[src^="https://www.youtube.com/embed/dQw4w9WgXcQ"]');
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/film.png' });
  await p.click('button:has-text("Z moim kontem")');
  await p.waitForSelector('.film iframe[src^="https://www.youtube-nocookie.com/"]');
  assert.equal(
    await p.getAttribute('.film iframe', 'src'),
    'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0&start=42',
  );
  assert.equal(await p.locator('.film-go').count(), 0);
  await p.keyboard.press('Escape');
  await p.waitForSelector('.film', { state: 'detached' });
  assert.equal(await p.locator('.film-go').count(), 1);
  assert.match(
    (await (await c1.request.get(B + '/')).headers())['content-security-policy'],
    /frame-src https:\/\/www\.youtube-nocookie\.com https:\/\/www\.youtube\.com;/,
  );
  ok('a pasted address becomes a link card; a film plays on the board only after a click');
  const arrows = await st(
    p,
    `(() => { const f = E.make('frame', { x: 5000, y: 5000, w: 600, h: 400, text: 'Rama' }), t = E.make('text', { x: 5800, y: 5100, w: 160, h: 40, text: 'Sam tekst' }), tb = E.make('table', { x: 5800, y: 5300, w: 300, h: 120, cells: [['a', 'b'], ['c', 'd']] }); E.add([f, t, tb]); const kinds = {}; for (const e of [f, t, tb]) { E.tool = 'select'; E.sel = new Set([e.id]); kinds[e.t] = E.handles().filter((h) => String(h.h).startsWith('c-')).length; } const edge = E.endAt({ x: 5000, y: 5200 }), inner = E.endAt({ x: 5300, y: 5200 }), txt = E.endAt({ x: 5880, y: 5120 }); const l = E.make('line', { from: { id: t.id, side: 'left' }, to: { id: f.id, side: edge.side } }); E.add([l]); E.hover = null; return { kinds, edge, inner: inner.id || null, txt: txt.id === t.id, line: E.order.some((e) => e.id === l.id && e.from.id === t.id && e.to.id === f.id) }; })()`,
  );
  assert.deepEqual(arrows.kinds, { frame: 4, text: 4, table: 4 }, 'every kind of element offers arrow handles');
  assert.equal(arrows.edge.side, 'left');
  assert.ok(arrows.edge.id, 'a line end attaches to the border of a frame');
  assert.equal(arrows.inner, null, 'the inside of a frame stays free');
  assert.ok(arrows.txt && arrows.line);
  ok('an arrow can start from any element and attach to a frame border');
  assert.deepEqual(
    errs.filter((e) => !/ERR_CONNECTION_REFUSED/.test(e)),
    [],
  );
  ok('no errors in the browser console');
  console.log('\nAll good.');
} catch (e) {
  console.error('\nFAILED', e, '\n--- browser', errs, '\n--- server', log.slice(-1500));
  process.exitCode = 1;
} finally {
  await br.close();
  srv.kill();
  mock.close();
  setTimeout(() => process.exit(), 300);
}
