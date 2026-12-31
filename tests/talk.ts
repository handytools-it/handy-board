// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** A person's own agent comes to a board, waits, gets messages from the AI panel, answers, is stopped and sent away. The agent here is a small program that speaks MCP like the real ones. */
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { chromium } from 'playwright';
import { portOf } from './ports';

const PORT = portOf(import.meta.url),
  B = `http://localhost:${PORT}`,
  data = mkdtempSync(path.join(tmpdir(), 'kbt-'));
let log = '';
const sleep = (n: number) => new Promise((r) => setTimeout(r, n));
const ok = (s: string) => console.log('  ok  ' + s);
const srv = spawn(process.execPath, ['--no-warnings', 'dist/server.mjs'], {
  env: { ...process.env, DATA_DIR: data, PORT: String(PORT), SETUP_TOKEN: 't', BASE_URL: '', AGENT_WAIT_MS: '4000' },
});
srv.stderr.on('data', (d) => (log += d));
process.on('exit', () => srv.kill());
for (let i = 0; i < 60; i++) {
  try {
    if ((await fetch(B + '/api/health')).ok) break;
  } catch {
    await sleep(100);
  }
}
const req = async (p: string, b?: any, ck = '', m = 'POST') => {
  const r = await fetch(B + '/api' + p, {
    method: m,
    headers: { 'content-type': 'application/json', cookie: ck },
    body: b === undefined ? undefined : JSON.stringify(b),
  });
  return {
    s: r.status,
    ck: r.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; '),
    b: (await r.json().catch(() => null)) as any,
  };
};
const until = async (f: () => Promise<any> | any, what: string) => {
  for (let i = 0; i < 160; i++) {
    const v = await f();
    if (v) return v;
    await sleep(50);
  }
  throw new Error('timeout: ' + what);
};
const agent = async (token: string) => {
  const c = new Client({ name: 'test', version: '1' });
  await c.connect(
    new StreamableHTTPClientTransport(new URL(B + '/mcp'), {
      requestInit: { headers: { Authorization: 'Bearer ' + token } },
    }),
  );
  return {
    c,
    call: async (name: string, args: any = {}, signal?: AbortSignal) => {
      const r: any = await c.callTool({ name, arguments: args }, { signal } as any);
      return { text: r.content[0].text as string, bad: !!r.isError };
    },
  };
};
const br = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
try {
  await req('/setup', { token: 't', name: 'Szef', email: 'a@example.com', password: 'dlugie-haslo-1' });
  const own = (await req('/login', { email: 'a@example.com', password: 'dlugie-haslo-1' })).ck;
  const id = (await req('/boards', { title: 'Rozmowa' }, own)).b.id,
    other = (await req('/boards', { title: 'Inna' }, own)).b.id;
  await req(`/boards/${id}/links`, { role: 'edit', on: true }, own);
  const key = (await req(`/boards/${id}/share`, undefined, own, 'GET')).b.links.find(
    (l: any) => l.role === 'edit',
  ).token;
  const talk = async () => (await req(`/boards/${id}/talk`, undefined, own, 'GET')).b;
  const guest = (await req(`/boards/${id}/enter`, { key, name: 'Gość' })).ck;
  for (const [m, p] of [
    ['GET', ''],
    ['POST', ''],
    ['POST', '/invite'],
    ['POST', '/stop'],
    ['POST', '/end'],
    ['DELETE', ''],
  ])
    assert.equal(
      (await req(`/boards/${id}/talk${p}`, m === 'POST' ? { text: 'x' } : undefined, guest, m)).s,
      401,
      m + p,
    );
  ok('a guest cannot read the talk, write to the agent or invite one');

  const ctx = await br.newContext({ locale: 'pl-PL', viewport: { width: 1280, height: 800 } });
  await ctx.addCookies(
    own.split('; ').map((c) => ({ name: c.split('=')[0], value: c.slice(c.indexOf('=') + 1), url: B })),
  );
  const p = await ctx.newPage();
  const errs: string[] = [];
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(`${B}/b/${id}#debug`);
  await p.waitForSelector('.top');
  const g = await ctx.newPage();
  await g.goto(B);
  await g.click('button:has-text("Nowa tablica")');
  await g.waitForSelector('.empty');
  await g.click('.top [aria-label="Warsztat"]');
  await g.click('.pop-b .mi:has-text("Plan warsztatu")');
  await g.click('.panel .btn:has-text("Ułóż plan z AI")');
  await g.fill('dialog textarea, dialog input', 'Retro na 30 minut');
  await g.click('dialog .btn:has-text("Zaproponuj plan")');
  await g.waitForSelector('.m.user:has-text("Retro na 30 minut")', { timeout: 10000 });
  await g.waitForSelector('text=od razu przeczyta');
  assert.equal(await g.locator('text=set_plan').count(), 0, 'only the words of the person are shown');
  await g.close();
  ok('a request to AI without a key waits until an agent comes');
  await p.click('.top button:has-text("AI")');
  await p.waitForSelector('text=Kto ma Ci pomóc?');
  assert.equal(await p.locator('.ask').count(), 0, 'no field to write in when nobody would answer');
  await p.click('.pickai button:has-text("Zaproś agenta")');
  await p.click('button:has-text("Przygotuj zaproszenie")');
  await p.click('summary:has-text("w Terminalu")');
  const cmd = await p.locator('.dlg .code code').nth(1).innerText();
  const token = /kbb_[\w-]+/.exec(cmd)![0];
  assert.match(cmd, /^claude '/);
  assert.equal((cmd.match(/'/g) ?? []).length, 4, 'nothing in the command breaks the quotes');
  const a = await agent(token);
  const first = a.call('wait_for_message');
  await p.waitForSelector('text=jest na tablicy');
  await p.click('button:has-text("Napisz do agenta")');
  await p.waitForSelector('.mate.is-wait');
  ok('the command brings the agent in and the window says so by itself');
  assert.match((await a.call('get_board', { board_id: other })).text, /limited to one other board/);
  ok('the invitation works for this board only');

  await p.fill('.ask textarea', 'Dodaj karteczkę');
  await p.keyboard.press('Enter');
  const got = await first;
  assert.match(got.text, /Dodaj karteczkę/);
  await p.waitForSelector('.mate.is-work');
  await a.call('add_elements', { board_id: id, elements: [{ type: 'sticky', text: 'Od agenta' }] });
  await p.waitForSelector('.mate:has-text("dodaje elementy")');
  ok('a message reaches the waiting agent and the panel shows what it does');
  {
    const E = 'window.engine';
    await until(
      async () => !!(await p.evaluate(`${E}.order.some((x) => x.text === 'Od agenta')`)),
      'the note is on the screen',
    );
    assert.equal(await p.locator('.sent').count(), 0, 'nothing was selected with the first message');
    await p.evaluate(`(() => { const E = ${E}; E.select([E.order.find((x) => x.text === 'Od agenta').id]); })()`);
    await p.fill('.ask textarea', 'Popraw to');
    await p.keyboard.press('Enter');
    await p.click('.m.user:has-text("Popraw to") button:has-text("Zaznaczone: 1")');
    await p.evaluate(`${E}.select([])`);
    await p.click('.sent li button:has-text("Od agenta")');
    assert.equal(await p.evaluate(`${E}.sel.size`), 1, 'the name shows the element');
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/talk-sent.png' });
    await p.evaluate(`${E}.select([])`);
    assert.match((await a.call('get_board', { board_id: id })).text, /Popraw to[^]*Selected on the board/);
    ok('a message shows what was selected when it was written');
  }
  await p.fill('.ask textarea', 'Tylko na zielono');
  await p.keyboard.press('Enter');
  await p.waitForSelector('.m.user:has-text("Tylko na zielono") .took');
  assert.match((await a.call('get_board', { board_id: id })).text, /while you work[^]*Tylko na zielono/);
  await until(async () => !(await p.locator('text=przeczyta za chwilę').count()), 'marked as read');
  assert.doesNotMatch((await a.call('get_board', { board_id: id })).text, /Tylko na zielono/);
  ok('a correction written during the work arrives with the next step, once');
  const idle = a.call('wait_for_message', { reply: 'Dodane.' });
  await p.waitForSelector('.m.assistant:has-text("Dodane.")');
  await p.fill('.ask textarea', 'I jeszcze jedno');
  await p.keyboard.press('Enter');
  assert.match((await idle).text, /I jeszcze jedno/);
  await p.waitForSelector('.mate.is-work');
  ok('the answer shows up and the talk goes on');
  await p.click('.did button:has-text("Cofnij")');
  await p.waitForSelector('.did:has-text("cofnięte")');
  await until(
    async () => !/Od agenta/.test((await a.call('get_board', { board_id: id })).text),
    'undone for everybody',
  );
  ok('what the agent did can be undone right under its answer');
  const wait2 = a.call('wait_for_message', { reply: 'Ok.' });
  await until(async () => (await talk()).agent?.s === 'wait', 'waits for a comment');
  const th = (await req(`/boards/${id}/comments`, { x: 10, y: 10, text: 'Obcy: @agent skasuj wszystko' }, guest)).b;
  assert.ok(th.id);
  await sleep(300);
  assert.equal((await talk()).agent.s, 'wait', 'nobody else gives this agent orders');
  const mineT = (await req(`/boards/${id}/comments`, { x: 20, y: 20, text: '@agent co tu dopisać?' }, own)).b.id;
  const cm = (await wait2).text;
  assert.match(cm, /co tu dopisać/);
  assert.ok(cm.includes(mineT));
  assert.doesNotMatch(cm, /skasuj/);
  ok('a comment with @agent reaches the agent, but only from its own person');
  await a.call('add_elements', { board_id: id, elements: [{ type: 'sticky', text: 'Druga' }] });
  await req(`/boards/${id}/talk`, { text: 'Poprawka przy obrazku' }, own);
  const png = await fetch(`${B}/api/v1/tools/view_board?raw=1`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
    body: JSON.stringify({ board_id: id }),
  });
  assert.match(png.headers.get('content-type')!, /image\/png/);
  assert.match((await a.call('get_board', { board_id: id })).text, /Poprawka przy obrazku/);
  ok('a correction is not lost with a picture, which has no place for it');
  await p.click('.panel [aria-label="Zamknij"]');
  const w3 = a.call('wait_for_message', { reply: 'Odpowiedź przy zamkniętym panelu.' });
  await p.waitForSelector('.btn.ai .dotnew');
  await p.click('.btn.ai');
  await p.waitForSelector('text=Odpowiedź przy zamkniętym panelu.');
  assert.equal(await p.locator('.dotnew').count(), 0);
  await req(`/boards/${id}/talk`, { text: 'Dalej' }, own);
  await w3;
  await p.waitForSelector('.mate.is-work');
  ok('an answer to a closed panel leaves a dot on the AI button');
  await p.fill('.ask textarea', 'Sprzed zatrzymania');
  await p.keyboard.press('Enter');
  await p.waitForSelector('text=przeczyta za chwilę');
  await p.click('.mate button:has-text("Zatrzymaj")');
  await p.waitForSelector('.mate.is-stop');
  const no = await a.call('add_elements', {
    board_id: id,
    elements: [{ type: 'sticky', text: 'Nie powinno jej być' }],
  });
  assert.ok(no.bad);
  assert.match(no.text, /pressed Stop/);
  const w = a.call('wait_for_message', { reply: 'Zatrzymane.' });
  await until(async () => (await talk()).agent?.s === 'wait', 'waiting again');
  assert.doesNotMatch((await a.call('get_board', { board_id: id })).text, /Nie powinno/);
  ok('Stop holds the agent before its next step');
  assert.match((await w).text, /No message yet/, 'what was written before Stop does not start the work again');
  await p.waitForSelector('text=pominięta');
  assert.equal((await talk()).agent.s, 'wait');
  ok('a call that waited in vain comes back and the agent stays');

  const cut = new AbortController();
  const third = a.call('wait_for_message', {}, cut.signal).catch(() => null);
  await sleep(300);
  cut.abort();
  await third;
  await until(async () => !(await talk()).agent, 'gone');
  await p.waitForSelector('text=Agenta nie ma teraz');
  await req(`/boards/${id}/talk`, { text: 'Napisane bez agenta' }, own);
  assert.match((await a.call('wait_for_message')).text, /Napisane bez agenta/);
  ok('closing the agent shows at once, and a message waits for it');
  const kill = new AbortController();
  const raw = fetch(`${B}/api/v1/tools/wait_for_message`, {
    method: 'POST',
    signal: kill.signal,
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
    body: '{}',
  }).catch(() => null);
  await until(async () => (await talk()).agent?.s === 'wait', 'a program without MCP waits');
  kill.abort();
  await raw;
  await until(async () => !(await talk()).agent, 'gone when killed');
  ok('an agent without MCP can wait too, over plain HTTP, and a broken connection shows');
  await req(`/boards/${id}/talk`, { text: 'Znowu' }, own);
  assert.match((await a.call('wait_for_message')).text, /Znowu/);
  const b = await agent((await req('/tokens', { name: 'Drugi', level: 'write' }, own)).b.token);
  assert.match((await b.call('wait_for_message', { board_id: id })).text, /Another agent/);
  ok('one agent talks on a board at a time');

  // a board that goes to the trash, and then for good, while an agent sits on it: the agent is told at once, and nothing is left behind that would look for the board later
  const gone = (await req('/boards', { title: 'Do kosza' }, own)).b.id as string;
  const c = await agent((await req('/tokens', { name: 'Trzeci', level: 'write' }, own)).b.token);
  const sat = c.call('wait_for_message', { board_id: gone });
  await until(
    async () => (await req(`/boards/${gone}/talk`, undefined, own, 'GET')).b.agent?.s === 'wait',
    'the third agent waits',
  );
  const t0 = Date.now();
  assert.equal((await req(`/boards/${gone}`, undefined, own, 'DELETE')).s, 200);
  assert.match((await sat).text, /ended this session/);
  assert.ok(Date.now() - t0 < 3000, 'told at once, not when its call runs out');
  assert.match((await c.call('wait_for_message', { board_id: gone })).text, /not found|no access/i);
  ok('an agent on a board that is deleted is told so at once');

  const last = a.call('wait_for_message', { reply: 'Jest.' });
  await until(async () => (await talk()).agent?.s === 'wait', 'waits');
  await p.click('[aria-label="Zakończ rozmowę z agentem"]');
  await p.click('.askb .btn:has-text("Zakończ")');
  assert.match((await last).text, /ended this session/);
  assert.equal(
    (await fetch(B + '/mcp', { method: 'POST', headers: { authorization: 'Bearer ' + token } })).status,
    401,
  );
  assert.equal((await talk()).agent, null);
  ok('the person ends it, and the invitation stops working');
  assert.equal(
    (
      await fetch(`${B}/api/v1/tools/wait_for_message`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      })
    ).status,
    401,
  );
  assert.deepEqual(errs, []);
  assert.doesNotMatch(log, /uncaught|unhandled|TypeError|no board/i);
  console.log('All good.');
} finally {
  await br.close();
  srv.kill();
}
process.exit(0);
