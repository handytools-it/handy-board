// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** A co-host: somebody without an account who runs the board together with its owner. In two real browsers. */
import { chromium, type Page } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { portOf } from './ports';

const PORT = portOf(import.meta.url),
  B = `http://localhost:${PORT}`,
  SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const srv = spawn(process.execPath, ['--no-warnings', 'dist/server.mjs'], {
  env: {
    ...process.env,
    DATA_DIR: mkdtempSync(path.join(tmpdir(), 'kbh-')),
    PORT: String(PORT),
    SETUP_TOKEN: 't',
    BASE_URL: '',
    LINK_PREVIEWS: 'off',
  },
  stdio: ['ignore', 'ignore', 'inherit'],
});
const until = async (f: () => Promise<any>, what: string, ms = 10000) => {
  const t = Date.now();
  for (;;) {
    const v = await f().catch(() => null);
    if (v) return v;
    if (Date.now() - t > ms) throw new Error('timeout: ' + what);
    await new Promise((r) => setTimeout(r, 60));
  }
};
const br = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome',
  args: ['--no-sandbox'],
});
const axe = readFileSync('node_modules/axe-core/axe.min.js', 'utf8'),
  errs: string[] = [];
const ok = (s: string) => console.log('  ok  ' + s),
  shot = async (p: Page, n: string) => {
    if (SHOTS) {
      await p.waitForTimeout(400);
      await p.screenshot({ path: `${SHOTS}/${n}.png` });
    }
  };
const st = (p: Page, f: string) => p.evaluate(`(() => { const E = window.engine; return ${f}; })()`) as Promise<any>;
const post = (p: Page, u: string, b: any = {}, m = 'POST') =>
  p.evaluate(
    async ([u, b, m]) => {
      const r = await fetch('/api' + u, {
        method: m as string,
        headers: { 'content-type': 'application/json' },
        body: m === 'GET' ? undefined : JSON.stringify(b),
      });
      return { s: r.status, j: await r.json().catch(() => null) };
    },
    [u, b, m] as const,
  ) as Promise<{ s: number; j: any }>;
const audit = async (p: Page, screen: string, within: string) => {
  await p.waitForTimeout(350);
  await p.evaluate(axe);
  const bad = await p.evaluate(
    async (w) =>
      (
        await (window as any).axe.run(document.querySelector(w), {
          runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'],
        })
      ).violations.map((v: any) => `${v.id}: ${v.nodes[0].html.slice(0, 160)}`),
    within,
  );
  assert.deepEqual(bad, [], screen);
};
const ctx = async (n: string) => {
  const c = await br.newContext({ viewport: { width: 1300, height: 820 }, locale: 'pl-PL', bypassCSP: true });
  const p = await c.newPage();
  p.on('pageerror', (e) => errs.push(`${n}: ${e.message}`));
  return p;
};
try {
  await until(async () => (await fetch(B + '/api/health')).ok, 'server');
  const p = await ctx('owner');
  await p.goto(B);
  assert.equal(
    (await post(p, '/setup', { token: 't', name: 'Ola', email: 'ola@example.com', password: 'dlugie-haslo-1' })).s,
    200,
  );
  const id = (await post(p, '/boards', { title: 'Warsztat' })).j.id;
  await post(p, `/boards/${id}/links`, { role: 'view', on: true });
  const key = (await post(p, `/boards/${id}/share`, {}, 'GET')).j.links[0].token;
  await p.goto(`${B}/b/${id}#debug`);
  await p.reload();
  await until(() => st(p, 'E.ready'), 'owner on the board');
  await st(p, "(E.add([{ ...E.make('sticky', { text: 'Zablokowana' }), x: 0, y: 0, lock: 'owner' }]), 1)");
  const g = await ctx('guest');
  await g.goto(`${B}/b/${id}`);
  await post(g, `/boards/${id}/enter`, { key, name: 'Kasia' });
  await g.goto(`${B}/b/${id}#debug`);
  await g.reload();
  await until(() => st(g, 'E.ready'), 'guest on the board');
  assert.equal(await st(g, 'E.role'), 'view');
  assert.equal(await g.locator('[aria-label="Warsztat"]').count(), 0);
  const kasia = await st(g, 'E.me.id');
  assert.equal(
    (await post(g, `/boards/${id}/host`, { id: kasia, on: true })).s,
    403,
    'nobody makes themself a co-host',
  );

  // somebody who edits works on the content and does not lead the meeting; the buttons follow the role at once, both ways
  assert.equal((await post(p, `/boards/${id}/links`, { role: 'edit', on: true })).s, 200);
  const key2 = (await post(p, `/boards/${id}/share`, {}, 'GET')).j.links.find((l: any) => l.role === 'edit').token;
  const e = await ctx('editor');
  await e.goto(`${B}/b/${id}`);
  await post(e, `/boards/${id}/enter`, { key: key2, name: 'Edek' });
  await e.goto(`${B}/b/${id}#debug`);
  await e.reload();
  await until(() => st(e, 'E.ready'), 'the editor on the board');
  assert.equal(await st(e, 'E.role'), 'edit');
  const edek = await st(e, 'E.me.id');
  const leadsNow = async () => {
    await e.click('.rail [aria-label="Wstaw"]');
    await e.waitForSelector('.opts.ins');
    const q = await e.locator('.opts.ins').getByText('Pytanie', { exact: true }).count();
    await e.keyboard.press('Escape');
    await st(e, "(E.setTool('select'), 1)");
    return [
      await e.locator('.top [aria-label="Warsztat"]').count(),
      await e.locator('.top [aria-label="Timer"]').count(),
      q,
      await e.locator('.top .title').isDisabled(),
    ];
  };
  assert.deepEqual(await leadsNow(), [0, 0, 0, true], 'no button for leading');
  await st(
    e,
    "(E.add([{ ...E.make('sticky', { text: 'Od Edka' }), x: 400, y: 0 }, { ...E.make('frame', { text: 'Slajd' }), x: 0, y: 600, w: 480, h: 270 }]), 1)",
  );
  await until(() => st(p, 'E.all.some((x) => x.text === "Od Edka")'), 'the editor writes');
  const note = await st(p, 'E.all.find((x) => x.text === "Od Edka").id');
  let flash = 0;
  await p.exposeFunction('flashed', () => {
    flash++;
  });
  await st(
    p,
    "(E.doc.on('afterTransaction', () => { if (E.doc.getMap('meta').get('timer') || E.doc.getMap('meta').get('priv') || E.doc.getMap('meta').get('wheel')) window.flashed(); }), 1)",
  );
  await st(
    e,
    `(E.cont(() => { const m = E.doc.getMap('meta'); m.set('timer', { end: Date.now() + 6e4, dur: 6e4, by: 'Edek' }); m.set('priv', { on: true, by: 'Edek' }); m.set('wheel', { names: ['a', 'b'] }); m.set('title', 'Przejęta'); E.doc.getMap('els').get('${note}').set('text', 'Od Edka, poprawione'); }), E.hide(['${note}']), E.patch(['${note}'], { hid: true }), E.gather(), E.lead(), E.set({ call: Date.now(), lead: Date.now(), pres: 'x', laser: { x: 1, y: 1 } }), 1)`,
  );
  await until(
    () => st(p, `E.els.get('${note}').text === 'Od Edka, poprawione'`),
    'the honest part of the same message arrives',
  );
  await until(
    () => st(e, '!E.meta.timer && !E.meta.priv && !E.meta.wheel && E.meta.title === "Warsztat"'),
    'the browser of the editor is put right',
  );
  await p.waitForTimeout(300);
  assert.equal(flash, 0, 'the owner never saw a timer, private writing or a wheel');
  assert.deepEqual(
    await st(
      p,
      `[E.meta.title, !!E.els.get('${note}').hid, E.peers().filter((x) => x.pres || x.lead || x.call || x.laser).length]`,
    ),
    ['Warsztat', false, 0],
  );
  for (const u of ['/vote/start', `/ask/${note}/start`, '/history/x'])
    assert.equal((await post(e, `/boards/${id}${u}`, { per: 3 })).j?.error, 'leads', u);
  ok('somebody who edits writes on the board and starts nothing for others, whatever their browser sends');
  assert.equal((await post(p, `/boards/${id}/host`, { id: edek, on: true })).s, 200);
  await until(() => st(e, 'E.role === "owner"'), 'the editor leads');
  await until(
    async () => JSON.stringify(await leadsNow()) === '[1,1,1,false]',
    'the buttons for leading come without a reload',
  );
  await st(
    e,
    "(E.cont(() => E.doc.getMap('meta').set('timer', { end: E.now() + 6e5, dur: 6e5, by: 'Edek' })), E.slide(0), E.lead(), 1)",
  );
  await until(
    () => st(p, 'E.meta.timer && E.peers().some((x) => x.name === "Edek" && x.pres && x.lead)'),
    'a timer and slides for everybody',
  );
  await p.waitForSelector('.slides');
  await shot(p, '00-prowadzi-edytor');
  assert.equal((await post(p, `/boards/${id}/host`, { id: edek, on: false })).s, 200);
  await until(() => st(e, 'E.role === "edit"'), 'an editor again');
  await e.waitForSelector('.toast:has-text("Nie współprowadzisz")');
  await until(() => st(p, '!E.peers().some((x) => x.pres || x.lead)'), 'the slides for everybody end');
  await p.waitForSelector('.slides', { state: 'detached' });
  await st(e, '(E.slide(null), 1)');
  await until(async () => JSON.stringify(await leadsNow()) === '[0,0,0,true]', 'the buttons go away without a reload');
  await e.click('.tclock');
  assert.equal(await e.locator('.pop-b button:has-text("Anuluj timer")').count(), 0);
  await e.keyboard.press('Escape');
  await st(e, "(E.cont(() => E.doc.getMap('meta').delete('timer')), 1)");
  await p.waitForTimeout(250);
  assert.ok(await st(p, '!!E.meta.timer'), 'the timer they began stays');
  await p.click('.tclock');
  await p.click('.pop-b button:has-text("Anuluj timer")');
  await until(() => st(e, '!E.meta.timer'), 'and the owner ends it');
  await st(e, "(E.add([{ ...E.make('sticky', { text: 'Dalej piszę' }), x: 800, y: 0 }]), 1)");
  await until(() => st(p, 'E.all.some((x) => x.text === "Dalej piszę")'), 'still an editor');
  await st(
    p,
    `(E.remove(E.all.filter((x) => x.t === 'frame' || x.text.includes('Edka') || x.text === 'Dalej piszę').map((x) => x.id)), 1)`,
  );
  await e.context().close();
  await until(() => st(p, 'E.peers().length === 1'), 'the editor has gone');
  ok('co-hosting given and taken away changes the buttons at once, and what the person began does not hang');

  await p.click('.people > button, .people summary, [aria-label="Osoby na tablicy"]');
  await p.click('[aria-label="Daj współprowadzenie: Kasia"]');
  await p.waitForSelector('dialog[open]');
  await audit(p, 'the question', 'dialog[open]');
  await shot(p, '01-pytanie');
  await p.click('dialog[open] .btn:has-text("Nadaj")');
  await until(() => st(g, 'E.role === "owner"'), 'the guest runs the board');
  await g.waitForSelector('.toast:has-text("Współprowadzisz")');
  await g.waitForSelector('[aria-label="Warsztat"]');
  await shot(g, '02-wspolprowadzi');
  await until(() => st(p, `E.net.hosts.includes("${kasia}")`), 'everybody knows');
  ok('one click and one question make a guest a co-host, at once and without a reload');

  await st(g, 'E.patch(E.all.map((e) => e.id), { lock: undefined })');
  await until(() => st(p, 'E.all.every((e) => !e.lock)'), 'the lock of the owner is lifted');
  assert.equal((await post(p, `/boards/${id}/vote/start`, { per: 3 })).s, 200);
  await until(() => st(g, 'E.meta.vote?.on && E.leads(E.meta.vote.host)'), 'leads the vote');
  assert.equal((await post(g, `/boards/${id}/vote/stop`)).s, 200);
  assert.equal((await post(g, `/boards/${id}/links`, { role: 'edit', on: true })).s, 200);
  assert.equal((await post(g, `/boards/${id}/door`, { on: true })).s, 200);
  assert.equal((await post(g, `/boards/${id}/pass`, { password: 'zmyslone' })).s, 200);
  // a person with an account gets it at once, while being added
  const inv = (await post(p, '/invites')).j.path.split('#')[1],
    ed = await ctx('account');
  await ed.goto(B);
  await post(ed, '/register', { token: inv, name: 'Edek', email: 'edek@example.com', password: 'dlugie-haslo-1' });
  await p.keyboard.press('Escape');
  await p.click('button.share');
  await p.fill(
    'dialog[open] [role=combobox][aria-label="Dodaj osobę"], dialog[open] input[aria-label="Dodaj osobę"]',
    'edek@example.com',
  );
  await p.click('dialog[open] form .sel button');
  await p.click('[role=option]:has-text("Współprowadzenie")');
  await p.waitForSelector('.hint:has-text("Prowadzi spotkanie razem z Tobą")');
  await audit(p, 'adding a co-host', 'dialog[open]');
  await shot(p, '02b-dodawanie');
  await p.click('dialog[open] form .btn:has-text("Dodaj")');
  await p.waitForSelector('.ppl li:has-text("Edek") button[role=combobox][data-value="host"]');
  await ed.goto(`${B}/b/${id}#debug`);
  await until(() => st(ed, 'window.engine?.ready && E.role === "owner"'), 'Edek runs the board');
  await p.click('.ppl li:has-text("Edek") button[role=combobox]');
  await p.click('[role=option]:has-text("Edycja")');
  await until(() => st(ed, 'E.role === "edit"'), 'and is an ordinary editor again, at once');
  await p.click('.ppl [aria-label="Usuń: Edek"]');
  await ed.context().close();
  await p.keyboard.press('Escape');
  ok('a person with an account is made a co-host while being added, and the same list takes it away');
  // co-hosting that ends another way (the person is taken off the board) is told to everybody at once: the crown does not stay until the next visit
  assert.equal(
    (await post(p, `/boards/${id}/members`, { email: 'edek@example.com', role: 'edit', host: true })).s,
    200,
  );
  const edward = (await post(p, `/boards/${id}/share`, {}, 'GET')).j.hosts.find((h: any) => h.name === 'Edek').id;
  await until(() => st(g, `E.net.hosts.includes("${edward}")`), 'everybody sees the co-host');
  assert.equal((await post(p, `/boards/${id}/members/${edward}`, {}, 'DELETE')).s, 200);
  await until(() => st(g, `!E.net.hosts.includes("${edward}")`), 'and that he no longer is one');
  ok('co-hosting that ends with leaving the board is told to everybody at once');
  await g.click('button.share');
  await g.waitForSelector('dialog[open] .lrow');
  const share = await g.locator('dialog[open]').innerText();
  assert.match(share, /Poczekalnia/);
  assert.ok(!share.includes('@'), 'a guest sees no addresses');
  assert.ok(!share.includes('Osoby z kontem'));
  await audit(g, 'sharing as a co-host', 'dialog[open]');
  await shot(g, '03-udostepnij');
  await g.keyboard.press('Escape');
  ok('a co-host lifts locks, ends votes, manages links, the waiting room and the password');

  for (const [u, b, m] of [
    [`/boards/${id}`, {}, 'DELETE'],
    [`/boards/${id}/owner`, { id: kasia }, 'POST'],
    [`/boards/${id}/space`, { space: null }, 'POST'],
    [`/boards/${id}/members`, { email: 'ola@example.com', role: 'view' }, 'POST'],
    [`/boards/${id}/out`, { id: await st(p, 'E.me.id') }, 'POST'],
    [`/boards/${id}/host`, { id: await st(p, 'E.me.id'), on: false }, 'POST'],
    ['/users', {}, 'GET'],
  ] as const) {
    const r = await post(g, u, b, m);
    assert.ok(r.s >= 400 && r.s < 500, `${m} ${u}: ${r.s}`);
  }
  assert.equal((await post(p, `/boards/${id}`, {}, 'GET')).j.mine, true);
  ok('the board itself stays with its owner, and nothing of the server opens');

  assert.equal((await post(p, `/boards/${id}/out`, { id: kasia })).j.error, 'is_host');
  await g.reload();
  await until(() => st(g, 'E.ready && E.role === "owner"'), 'still a co-host after a reload');
  await p.keyboard.press('Escape');
  await until(() => st(p, 'E.peers().some((x) => x.name === "Kasia")'), 'back on the list');
  await p.click('[aria-label="Osoby na tablicy"]');
  await p.waitForSelector('.pn small:has-text("Współprowadzi")');
  await shot(p, '04-lista');
  await audit(p, 'the list of people', '.plist');
  await p.click('[aria-label="Odbierz współprowadzenie: Kasia"]');
  await until(() => st(g, 'E.role === "view"'), 'taken away');
  assert.equal((await post(g, `/boards/${id}/door`, { on: false })).s, 403);
  await until(async () => (await g.locator('[aria-label="Warsztat"]').count()) === 0, 'no workshop button');
  ok('taking it away works at once');
  // nobody who leads is on the board: whoever edits or only looks still has reactions and their own hand
  assert.equal((await post(p, `/boards/${id}/door`, { on: false })).s, 200);
  assert.equal((await post(p, `/boards/${id}/pass`, { password: null })).s, 200);
  const key3 = (await post(p, `/boards/${id}/share`, {}, 'GET')).j.links.find((l: any) => l.role === 'edit').token;
  const e2 = await ctx('editor again');
  await e2.goto(`${B}/b/${id}`);
  const into = await post(e2, `/boards/${id}/enter`, { key: key3, name: 'Edek' });
  assert.equal(into.s, 200, JSON.stringify(into.j));
  await e2.goto(`${B}/b/${id}#debug`);
  await e2.reload();
  await until(() => st(e2, 'E.ready'), 'an editor on the board');
  assert.equal(await st(e2, 'E.role'), 'edit');
  await p.close();
  await until(() => st(e2, '!E.peers().some((x) => x.name === "Ola")'), 'the owner gone');
  await e2.getByRole('button', { name: 'Reakcja', exact: true }).click();
  await e2.click('.rx-pick button >> nth=0');
  await g.waitForSelector('.rx div:has-text("Edek")');
  for (const [who, name, other] of [
    [e2, 'Edek', g],
    [g, 'Kasia', e2],
  ] as const) {
    await who.click('.top [aria-label="Podnieś rękę"]');
    await other.waitForSelector(`.hands:has-text("${name}")`);
    assert.equal(await other.locator('.hands li button').count(), 0, 'nobody lowers the hand of another person');
    assert.equal((await post(other, `/boards/${id}/hand`, { up: false, who: await st(who, 'E.me.id') })).s, 403);
    await who.click('.top [aria-label="Opuść rękę"]');
    await until(() => st(other, '!(E.meta.hands ?? []).length'), 'the own hand down');
  }
  ok(
    'with nobody who leads on the board, reactions and hands still work, and a hand is lowered only by the person who raised it',
  );
  assert.deepEqual(errs, []);
  console.log('\nCo-hosts work.');
} finally {
  await br.close();
  srv.kill();
}
