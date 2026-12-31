// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** The help in the browser: the same component from the home page, the settings and a board; searching by title, by other words and without Polish letters; and who sees which topics: the owner, an ordinary account, a demo account, a guest with a link. On a desk, on a phone, in the dark, in Polish and in English. */
import { chromium, type Page } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { portOf } from './ports';

const PORT = portOf(import.meta.url),
  B = `http://localhost:${PORT}`,
  SHOTS = process.env.SHOTS,
  PW = 'dlugie-haslo-1';
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
let log = '';
const srv = spawn(process.execPath, ['--no-warnings', 'dist/server.mjs'], {
  env: {
    ...process.env,
    DATA_DIR: mkdtempSync(path.join(tmpdir(), 'kbhp-')),
    PORT: String(PORT),
    SETUP_TOKEN: 'setup-token',
    BASE_URL: '',
    LINK_PREVIEWS: 'off',
    DEMO: 'on',
    OPERATOR_NAME: 'Testowa Pracownia',
    OPERATOR_CONTACT: 'demo@example.com',
  },
});
srv.stdout.on('data', (d) => (log += d));
srv.stderr.on('data', (d) => (log += d));
const br = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome',
  args: ['--no-sandbox'],
});
const errs: string[] = [],
  out: string[] = [],
  axe = readFileSync('node_modules/axe-core/axe.min.js', 'utf8');
const ok = (s: string) => console.log('  ok  ' + s);
const shot = async (p: Page, n: string) => {
  if (SHOTS) {
    await p.waitForTimeout(350);
    await p.screenshot({ path: `${SHOTS}/${n}.png` });
  }
};
const until = async (f: () => Promise<any>, what: string, ms = 10000) => {
  const t = Date.now();
  for (;;) {
    const v = await f().catch(() => null);
    if (v) return v;
    if (Date.now() - t > ms) throw new Error('timeout: ' + what);
    await new Promise((r) => setTimeout(r, 80));
  }
};
const audit = async (p: Page, screen: string) => {
  await p.waitForTimeout(350);
  await p.evaluate(axe);
  const bad = await p.evaluate(async () =>
    (
      await (window as any).axe.run(document, {
        runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'],
      })
    ).violations.map((v: any) => `${v.id}: ${v.nodes[0].html.slice(0, 160)}`),
  );
  assert.deepEqual(bad, [], screen);
};
const page = async (n: string, o: { phone?: boolean; locale?: string } = {}) => {
  const c = await br.newContext({
    viewport: o.phone ? { width: 390, height: 780 } : { width: 1300, height: 820 },
    locale: o.locale ?? 'pl-PL',
    bypassCSP: true,
    hasTouch: !!o.phone,
    isMobile: !!o.phone,
  });
  const p = await c.newPage();
  p.on('request', (r) => {
    if (/^https?:/.test(r.url()) && !r.url().startsWith(B)) out.push(r.url());
  });
  p.on('pageerror', (e) => errs.push(`${n}: ${e.message}`));
  p.on(
    'console',
    (m) => m.type() === 'error' && !/status of 40[0-49]/.test(m.text()) && errs.push(`${n}: ${m.text()}`),
  );
  return p;
};
const req = (p: Page, m: string, u: string, b?: any) =>
  p.evaluate(
    async ([m, u, b]) => {
      const r = await fetch('/api' + u, {
        method: m,
        ...(b ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) } : {}),
      });
      return { s: r.status, j: await r.json().catch(() => null) };
    },
    [m, u, b] as const,
  ) as Promise<{ s: number; j: any }>;
const sign = async (p: Page, link: string, name: string, email: string) => {
  await p.goto(link);
  await p.fill('input[autocomplete=name]', name);
  await p.fill('input[type=email]', email);
  await p.fill('input[type=password]', PW);
  await p.click('.gate button.btn, form button.btn');
  await p.waitForSelector('[aria-label="Ustawienia"]');
};
const topics = async (p: Page) => {
  await p.waitForSelector('.hp-groups');
  return p.locator('.hp-groups [data-topic]').evaluateAll((l) => l.map((x) => (x as HTMLElement).dataset.topic!));
};
const find = async (p: Page, q: string) => {
  await p.fill('.hp-find input', q);
  await p.waitForTimeout(60);
  return p.locator('.hp-in [data-topic]').evaluateAll((l) => l.map((x) => (x as HTMLElement).dataset.topic!));
};
const fromMenu = async (p: Page, menu = 'Menu tablicy', name = 'Pomoc') => {
  await p.click(`[aria-label="${menu}"]`);
  await p.click(`.mi:text-is("${name}")`);
  await p.waitForSelector('dialog[open] .hp-find');
};
/** Opens every topic and gives back everything it says. */
const readAll = async (p: Page) => {
  let s = '';
  for (const id of await topics(p)) {
    await p.click(`[data-topic="${id}"]`);
    await p.waitForSelector('.hp-topic h3');
    s += `\n[${id}] ` + (await p.locator('.hp-topic').innerText());
    await p.click('.hp-back');
    await p.waitForSelector('.hp-groups');
  }
  return s;
};
const fits = async (p: Page, what: string) =>
  assert.ok(
    await p.evaluate(() => {
      const b = document.querySelector('.hp-in')!;
      return document.documentElement.scrollWidth <= innerWidth + 1 && b.scrollWidth <= b.clientWidth + 1;
    }),
    what + ' is wider than the screen',
  );
try {
  await until(async () => (await fetch(B + '/api/health')).ok, 'server');
  const boss = await page('boss');
  await sign(boss, B + '/setup#setup-token', 'Ewa Szefowa', 'ewa@example.com');
  const kasia = await page('kasia');
  await sign(kasia, B + (await req(boss, 'POST', '/invites', {})).j.path, 'Kasia', 'kasia@example.com');

  // from the home page: looking around, a topic, the way back
  await kasia.click('.mat [aria-label="Pomoc"]');
  const mine = await topics(kasia);
  assert.ok(mine.length > 40);
  await audit(kasia, 'the help');
  await shot(kasia, '01-pomoc');
  assert.equal(
    await kasia.evaluate(() => (document.activeElement as HTMLElement)?.closest('dialog') !== null),
    true,
    'the keyboard is in the window',
  );
  await kasia.click('[data-topic=connect]');
  await kasia.waitForSelector('.hp-topic h3:has-text("Łączenie elementów")');
  assert.equal(await kasia.evaluate(() => document.activeElement?.tagName), 'H3');
  assert.ok((await kasia.locator('.hp-topic ol li').count()) >= 3);
  assert.ok(!/[[\]`]/.test(await kasia.locator('.hp-topic').innerText()), 'the marks of labels and keys do not show');
  await audit(kasia, 'a topic');
  await shot(kasia, '02-temat');
  await kasia.click('.hp-see button');
  await kasia.waitForSelector('.hp-topic h3:has-text("Rysowanie")');
  await kasia.click('.hp-back');
  await kasia.waitForSelector('.hp-groups');
  assert.equal(
    await kasia.evaluate(() => (document.activeElement as HTMLElement).dataset.topic),
    'connect',
    'back on the topic it was opened from',
  );
  ok('the help opens from the home page, a topic has steps and links, and going back lands in the same place');

  // searching
  assert.equal((await find(kasia, 'karteczkę'))[0], 'note');
  assert.equal((await find(kasia, 'glosowanie'))[0], 'vote', 'without Polish letters');
  assert.equal((await find(kasia, 'zolta'))[0], 'note', 'ł and ó as l and o');
  assert.equal((await find(kasia, 'wyrzucić'))[0], 'door', 'a word that is not in the title');
  assert.equal((await find(kasia, 'minutnik'))[0], 'timer');
  assert.equal((await find(kasia, 'jak zaprosić kogoś'))[0], 'share', 'a whole question');
  assert.ok((await find(kasia, 'pdf')).slice(0, 2).includes('export'));
  await shot(kasia, '03-szukanie');
  await audit(kasia, 'results');
  assert.deepEqual(await find(kasia, 'qqqq'), []);
  await kasia.waitForSelector('.hp-count:has-text("Nic nie pasuje")');
  await find(kasia, 'timer');
  await kasia.keyboard.press('Enter');
  await kasia.waitForSelector('.hp-topic h3:has-text("Włączanie timera")');
  await kasia.click('.hp-back:has-text("Wyniki szukania")');
  assert.equal(await kasia.inputValue('.hp-find input'), 'timer');
  await kasia.focus('.hp-find input');
  await kasia.keyboard.press('Escape');
  assert.deepEqual(await topics(kasia), mine, 'the first Escape clears the field');
  await kasia.keyboard.press('Escape');
  await kasia.waitForSelector('.hp-in', { state: 'detached' });
  ok('search: by title, by other words, without Polish letters, with a whole question; Enter opens the first one');

  // who sees what: an ordinary account, the owner
  for (const id of [
    'invite',
    'help-person',
    'roles',
    'signin',
    'demo-accounts',
    'plugins',
    'guest',
    'demo',
    'share-local',
  ])
    assert.ok(!mine.includes(id), 'an ordinary account does not see: ' + id);
  for (const id of ['space', 'safe', 'members', 'agent']) assert.ok(mine.includes(id), id);
  await boss.click('.mat [aria-label="Pomoc"]');
  const all = await topics(boss);
  for (const id of ['invite', 'help-person', 'roles', 'signin', 'demo-accounts', 'plugins'])
    assert.ok(all.includes(id), 'the owner sees: ' + id);
  await boss.click('[data-topic=roles]');
  await shot(boss, '04-role');
  await boss.keyboard.press('Escape');
  ok('topics about running the server are only for people who run it');

  // the same one in the settings and on a board
  await kasia.click('[aria-label="Ustawienia"]');
  await kasia.waitForSelector('.setnav button');
  assert.deepEqual((await kasia.locator('.setnav button').allTextContents()).slice(-2), ['Pomoc', 'O programie']);
  await kasia.click('.setnav button:has(span:text-is("Pomoc"))');
  assert.deepEqual(await topics(kasia), mine);
  await audit(kasia, 'the help in the settings');
  await shot(kasia, '05-ustawienia');
  await kasia.click('[data-topic=safe]');
  await kasia.waitForSelector('.hp-topic');
  await shot(kasia, '06-ustawienia-temat');
  await kasia.keyboard.press('Escape');
  const id = (await req(kasia, 'POST', '/boards', { title: 'Plany' })).j.id;
  await kasia.goto(`${B}/b/${id}#debug`);
  await kasia.waitForSelector('button.share');
  await fromMenu(kasia);
  assert.deepEqual(await topics(kasia), mine);
  await kasia.click('[data-topic=keys]');
  await kasia.waitForSelector('.hp-topic .keys dt:has-text("+D")');
  await audit(kasia, 'the help over a board');
  await shot(kasia, '07-na-tablicy');
  await kasia.keyboard.press('Escape');
  ok('the same help in the settings and over a board');

  // a new name for a frame takes the place of the old one
  await kasia.evaluate(
    "(() => { const E = window.engine; E.add([{ ...E.make('frame', { text: 'Stara nazwa', w: 600, h: 400 }), x: 0, y: 0 }], false); })()",
  );
  await kasia.evaluate('window.engine.edit(window.engine.frames()[0].id)');
  await kasia.waitForTimeout(300);
  await kasia.keyboard.type('Nowa nazwa');
  await kasia.keyboard.press('Enter');
  await until(
    () => kasia.evaluate("window.engine.frames()[0].text === 'Nowa nazwa'"),
    'the frame has the new name only',
  );
  ok('typing over the name of a frame replaces it');

  // guests: what they may do, and not a word about accounts
  for (const role of ['view', 'comment', 'edit']) await req(kasia, 'POST', `/boards/${id}/links`, { role, on: true });
  const links = (await req(kasia, 'GET', `/boards/${id}/share`)).j.links as { role: string; token: string }[];
  const seen: Record<string, string[]> = {};
  for (const role of ['view', 'comment', 'edit']) {
    const g = await page('guest ' + role, { phone: role === 'comment' });
    await g.goto(`${B}/b/${id}#k=${links.find((l) => l.role === role)!.token}`);
    await g.fill('.gate input', 'Gość');
    await g.click('.gate button.btn');
    await g.waitForSelector('[aria-label="Menu tablicy"]');
    await fromMenu(g);
    seen[role] = await topics(g);
    if (role === 'comment') {
      await fits(g, 'the help');
      await audit(g, 'the help of a guest on a phone');
      await shot(g, '08-gosc-telefon');
    }
    const text = await readAll(g);
    for (const [t, body] of text.split('\n[').map((x) => x.split('] ', 2)))
      if (t !== 'link')
        assert.ok(
          !/\bkont(o|a|em|u)\b|zalog|logowan|hasł|ustawienia]/i.test(body ?? ''),
          `a guest reads about accounts in: ${t}`,
        );
    assert.ok(!text.includes('Ustawienia'));
    if (role !== 'comment') {
      await g.keyboard.press('Escape');
      await g.waitForSelector('dialog[open]', { state: 'detached' });
      await g.goto(`${B}/b/${id}#debug`);
      await g.reload();
      await until(() => g.evaluate('window.engine.slides().length === 1'), 'the board is here');
      await g.evaluate('window.engine.slide(0)');
      await g.waitForSelector('.slides');
      await g.waitForTimeout(300);
      assert.equal(
        await g.locator('.slides button:has-text("Prowadź")').count(),
        0,
        'leading the slides is for the owner and co-hosts, not for: ' + role,
      );
      if (role === 'edit') {
        const me = await g.evaluate('window.engine.me.id'),
          host = async (on: boolean) => {
            assert.equal((await req(kasia, 'POST', `/boards/${id}/host`, { id: me, on })).s, 200);
            await until(() => g.evaluate(`window.engine.role === '${on ? 'owner' : 'edit'}'`), 'the role changes');
          };
        await host(true);
        await g.waitForSelector('.slides button:has-text("Prowadź")');
        await host(false);
        await g.waitForSelector('.slides button:has-text("Prowadź")', { state: 'detached' });
      }
      await g.evaluate('window.engine.slide(null)');
      if (role === 'edit') await fromMenu(g);
    }
    if (role === 'edit') {
      assert.ok(!(await find(g, 'logowanie')).some((x) => x !== 'link'));
      assert.deepEqual(await find(g, 'passkey'), []);
    }
    await g.context().close();
  }
  assert.ok(
    seen.view.includes('guest') &&
      seen.view.includes('move') &&
      !seen.view.includes('note') &&
      !seen.view.includes('comment'),
  );
  assert.ok(seen.comment.includes('comment') && seen.comment.includes('vote') && !seen.comment.includes('note'));
  assert.ok(
    seen.edit.includes('note') &&
      seen.edit.includes('leading') &&
      !seen.edit.includes('timer') &&
      !seen.edit.includes('wheel'),
    'a guest who edits reads who leads, and nothing about what only they start',
  );
  assert.ok(seen.view.includes('leading'));
  for (const l of Object.values(seen))
    for (const x of ['account', 'safe', 'space', 'share', 'trash', 'ai-talk', 'invite', 'look-app'])
      assert.ok(!l.includes(x), 'a guest sees: ' + x);
  ok('a guest sees only what a guest can do, and nothing about accounts');

  // a demo account
  const demo = await page('demo', { phone: true, locale: 'en-GB' });
  await demo.goto(B + '/demo');
  await demo.click('.gate button.btn, .gate .btn');
  await demo.waitForSelector('.mat [aria-label="Help"]');
  await demo.click('.mat [aria-label="Help"]');
  const tried = await topics(demo);
  assert.ok(tried.includes('demo'));
  for (const x of ['space', 'safe', 'members', 'invite', 'demo-accounts'])
    assert.ok(!tried.includes(x), 'a demo account sees: ' + x);
  await fits(demo, 'the help');
  await audit(demo, 'the help on a phone, in English');
  await shot(demo, '09-telefon-en');
  assert.equal((await find(demo, 'sticky'))[0], 'note');
  assert.equal((await find(demo, 'kick out'))[0], 'door');
  assert.equal((await find(demo, 'how do I vote'))[0], 'vote');
  await demo.click('[data-topic=vote]');
  await demo.waitForSelector('.hp-topic h3:has-text("Run a vote")');
  await fits(demo, 'a topic');
  await audit(demo, 'a topic on a phone');
  await shot(demo, '10-telefon-temat-en');
  ok('a demo account, in English, on a phone 390 px wide');

  // in the dark
  await kasia.evaluate(() => localStorage.setItem('kb-look', JSON.stringify({ mode: 'dark' })));
  await kasia.goto(B + '/');
  await kasia.waitForSelector('.mat [aria-label="Pomoc"]');
  await kasia.click('[aria-label="Ustawienia"]');
  await kasia.click('.setnav button:has(span:text-is("Wygląd"))');
  await kasia.click('.setpg :text("Ciemny")');
  await kasia.keyboard.press('Escape');
  await kasia.click('.mat [aria-label="Pomoc"]');
  await topics(kasia);
  await audit(kasia, 'the help in the dark');
  await shot(kasia, '11-ciemny');
  await kasia.click('[data-topic=undo]');
  await audit(kasia, 'a topic in the dark');
  await shot(kasia, '12-ciemny-temat');
  ok('in the dark look');
  assert.deepEqual(out, [], 'the help asks nobody outside');
  assert.deepEqual(errs, [], 'errors in the browser');
  console.log('\nThe help works in the browser.');
} catch (e) {
  if (SHOTS)
    for (const [i, c] of br.contexts().entries())
      for (const q of c.pages()) await q.screenshot({ path: `${SHOTS}/fail-${i}.png` }).catch(() => null);
  console.error(e);
  console.error(errs.join('\n'));
  console.error(log.slice(-1500).replace(/(setup|local|in)#\S+/g, '$1#…'));
  process.exitCode = 1;
} finally {
  await br.close();
  srv.kill();
}
