// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/**
 * Who sees which button, and does it work. Two halves, both driven by the table in tests/who.ts:
 *  1. every kind of person looks through every menu, bar and panel, on a desk and on a phone, and sees exactly the buttons the table gives them;
 *  2. every function is done by the person with the least rights the table allows, another person sees the result, and it is still there after the board is opened again.
 * A button, window, key, tool or gesture that is in the source and not in the table fails as well. Straight writes past the interface are in tests/who-can.ts.
 * ONLY=eyes or ONLY=move,lock runs a part of it.
 */
import { chromium, type Page } from 'playwright';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { allTexts, keysOf, labels, matches } from './who-scan';
import { FNS, GESTURES, KEYS, TOOL_IDS, TWICE, type Fn } from './who';
import { FILES, KINDS, RISK_CT as RISK, sleep, world, type Man } from './who-world';
import { choose, person } from './pick';
import { doc } from './who-doc';
import { portOf } from './ports';

const bad: string[] = [];
const ONLY = process.env.ONLY?.split(',');
const check = async (name: string, f: () => Promise<any> | any) => {
  const t = Date.now();
  try {
    const n = await f();
    console.log(`  ok  ${name}${typeof n === 'number' ? ` (${n})` : ''}`);
  } catch (e) {
    bad.push(name);
    console.log(
      `  BAD ${name} (${Date.now() - t} ms)\n      ${(e as Error).message.split('\n').slice(0, 30).join('\n      ')}`,
    );
  }
};
const words = (f: Fn) => (f.on ?? '').split(' | ').filter(Boolean);
const ids = new Set(FNS.map((f) => f.id));
const src = (f: string) => readFileSync(f, 'utf8');

const W = await world(+(process.env.PORT_WHO ?? portOf(import.meta.url)));
const { B, sql, rows, call, mk, rid, sha, root } = W;
const br = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome',
  args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'],
});
const errs: string[] = [];
const until = async (f: () => Promise<any> | any, what: string, ms = 6000) => {
  const t = Date.now();
  for (;;) {
    const v = await Promise.resolve(f()).catch(() => null);
    if (v) return v;
    if (Date.now() - t > ms) throw new Error('timeout: ' + what);
    await sleep(40);
  }
};
const olga = mk('Olga Owner'),
  ed = mk('Eddie Editor'),
  co = mk('Cora Commenter'),
  vi = mk('Vic Viewer'),
  lena = mk('Lena Lead'),
  mila = mk('Mila Member'),
  dag = mk('Demo guest', 'demo-made-up@demo.invalid'),
  nina = mk('Nina Newcomer');
const space = (await call('POST', '/api/spaces', { name: 'Made-up space' }, lena.ck)).j.id;
sql('INSERT INTO space_members(space_id,user_id,lead,since) VALUES(?,?,0,?)', space, mila.id, Date.now());
const make = async (who: Man, inSpace = false, els: any[] = KINDS()) => {
  const r = await call(
    'POST',
    '/api/boards',
    { title: 'Made-up board', els, files: FILES, ...(inSpace ? { space } : {}) },
    who.ck,
  );
  assert.equal(r.s, 200, r.t);
  return r.j.id as string;
};
const st = (p: Page, s: string) => p.evaluate(`(() => { const E = window.engine; return ${s}; })()`) as Promise<any>;
const link = (id: string, role: string) => {
  const old = rows('SELECT id,token FROM links WHERE board_id=? AND role=?', id, role)[0];
  if (old) return old;
  const l = { id: rid(), token: rid() };
  sql('INSERT INTO links(id,board_id,role,token) VALUES(?,?,?,?)', l.id, id, role, l.token);
  return l;
};
const guest = (id: string, role: string, name = 'Guest ' + role) => {
  const t = rid(),
    g = 'g_' + rid();
  sql(
    'INSERT INTO sessions(hash,guest_id,guest_name,board_id,link_id,expires) VALUES(?,?,?,?,?,?)',
    sha(t),
    g,
    name,
    id,
    link(id, role).id,
    Date.now() + 864e5,
  );
  return { id: g, ck: `kb_guest_${id}=${t}`, name };
};
const page = async (id: string, ck: string, phone = false) => {
  const c = await br.newContext({
    locale: 'en-GB',
    viewport: phone ? { width: 390, height: 780 } : { width: 1500, height: 900 },
    hasTouch: phone,
    isMobile: phone,
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  await c.addCookies(
    ck.split('; ').map((x) => ({ name: x.split('=')[0], value: x.slice(x.indexOf('=') + 1), url: B })),
  );
  const p = await c.newPage();
  p.setDefaultTimeout(5000);
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(`${B}/b/${id}#debug`);
  await p.waitForFunction(() => (window as any).engine?.ready, null, { timeout: 15000 });
  return p;
};
/** Everything a person can press right now, by the name a screen reader says. */
const names = (p: Page, sel = 'body') =>
  p.evaluate((sel) => {
    const out: string[] = [];
    for (const r of document.querySelectorAll(sel))
      for (const e of r.querySelectorAll('button,a[href],input,textarea,[role=separator],summary') as any) {
        const b = e.getBoundingClientRect();
        if (
          !b.width ||
          !b.height ||
          getComputedStyle(e).visibility === 'hidden' ||
          e.disabled ||
          e.getAttribute('aria-hidden') === 'true'
        )
          continue;
        /* the last one: the field that catches the keys is not said to anybody */ const n =
          e.getAttribute('aria-label') ||
          e.innerText?.trim() ||
          e.getAttribute('title') ||
          e.getAttribute('placeholder') ||
          e.closest('label')?.innerText ||
          '';
        out.push(
          n
            .replace(/\s+/g, ' ')
            .replace(/\b(Vic Viewer|Mila Member|Demo guest)/, 'Somebody')
            .replace(/^[A-Z]{2} Somebody/, 'Somebody')
            .trim() || `<${e.tagName.toLowerCase()} without a name>`,
        );
      }
    return out;
  }, sel);
const LOOSE_BOARD = async (id: string, who: Man) => {
  const up = async (f: string) => {
    const r = await call('POST', `/api/boards/${id}/files`, readFileSync(f), who.ck);
    assert.equal(r.s, 200, r.t);
    return r.j.src;
  };
  const p = await page(id, who.ck);
  await st(
    p,
    `(E.add(${JSON.stringify(KINDS(await up('tests/fixtures/zasady.pdf'), await up('tests/fixtures/ruch.gif')).filter((e: any) => e.id === 'pdf00001' || e.id === 'gif00001'))}, false), 1)`,
  );
  await sleep(400);
  await p.context().close();
};

// ---- 1. who sees what
interface Eye {
  rank: 1 | 2 | 3 | 4;
  guest?: boolean;
  agents?: boolean;
  demo?: boolean;
  host?: boolean;
  space?: boolean;
  phone?: boolean;
}
const holds = (f: Fn, w: Eye) =>
  w.rank >= f.need &&
  !(f.only === 'account' && w.guest) &&
  !(f.only === 'agents' && (w.guest || !w.agents)) &&
  !(w.host && f.not?.host) &&
  !(w.demo && f.not?.demo) &&
  !(w.space && f.not?.space);
/** Names of buttons that are values, not words of the interface. */
const VALUES: [RegExp, string][] = [
  [/^(yellow|orange|coral|pink|violet|blue|teal|green|lime|gray|white|ink|red|none)$/, 'colour'],
  [/^(rect|round|ellipse|diamond|pill|triangle|parallelogram|hexagon|cylinder|cloud|bubble|star|arrow)$/, 'size'],
  [/^(1|2|4|8|dot|bar|solid|dashed|dotted|\d px)$/, 'line-look'],
  [/^(16:9|4:3|A4)$/, 'frame-size'],
  [/^(PDF)$/, 'export-pdf'],
  [/^(PNG|SVG|Markdown|JSON)$/, 'export'],
  [/^\d+ min$/, 'timer'],
  [/^[SML]$/, 'add-sticky'],
  [/^(\d+%)$/, 'zoom'],
  [/^Made-up board$/, 'title'],
  [/^Send to the register$/, 'custom-button'],
  [/^Somebody/, 'follow'],
  [/^\p{Extended_Pictographic}/u, 'reaction'],
  [/^OO? ?\w+ \w+$|^\w{2} [A-Z]\w+ \w+$/, 'follow'],
  [/^\d+$/, 'line-look'],
  [/^(Demo|Time).*left.*$/i, 'open'],
];
/** Names given to a tool in the left bar by a small helper, so the scan does not see them; and names that mean something else in one place. */
const HERE: Record<string, string> = {
  'screen Frame': 'add-frame',
  'screen Text': 'add-text',
  'screen Shape': 'add-shape',
  'screen Sticky note': 'add-sticky',
  'screen Raise your hand': 'hand',
  'screen Lower your hand': 'hand',
  'Insert Document D': 'add-doc',
  'Insert Task card K': 'add-card',
  'Workshop Raise your hand': 'hand',
};
const fnsOf = (n: string, at = ''): Fn[] => {
  const here =
    HERE[`${at} ${n}`] ??
    (/^tool (pen|marker|eraser)$/.test(at) && /^(Pen|Highlighter|Eraser)$/.test(n)
      ? 'add-pen'
      : at === 'tool custom'
        ? 'add-custom'
        : undefined);
  const out =
    /^People/.test(at) && /^Remove: /.test(n)
      ? 'out'
      : /^(Make co-host|Take co-hosting away): /.test(n)
        ? 'cohost'
        : here;
  if (out) return FNS.filter((f) => f.id === out);
  const v = VALUES.find(([r]) => r.test(n));
  const hit = FNS.filter((f) => words(f).some((w) => matches(w, n)));
  return hit.length ? hit : v ? FNS.filter((f) => f.id === v[1]) : [];
};
async function tour(p: Page, els: string[]): Promise<Record<string, string[]>> {
  const r: Record<string, string[]> = {};
  await st(p, '(E.select([]), E.fitAll(false), 1)');
  await sleep(250);
  r.screen = (await names(p)).filter((x) => !/Following|is presenting/.test(x));
  const pop = async (name: string) => {
    const b = p.locator(`.top button[aria-label="${name}"]`).first();
    if (!(await b.count()) || !(await b.isVisible())) return;
    await b.click();
    await p.waitForSelector('.pop-b');
    r[name] = await names(p, '.pop-b');
    await p.keyboard.press('Escape');
    await sleep(40);
  };
  for (const n of ['Board menu', 'Workshop', 'Timer', 'Reaction', 'People on the board']) await pop(n);
  const ins = p.locator('.rail button[aria-label="Insert"]');
  if (await ins.count()) {
    await ins.click();
    await p.waitForSelector('.opts.ins');
    r.Insert = await names(p, '.opts.ins');
    await p.keyboard.press('Escape');
  }
  if (await p.locator('.rail button[aria-label="Sticky note"]').count())
    for (const t of ['sticky', 'shape', 'line', 'pen', 'marker', 'eraser', 'stamp', 'frame', 'custom']) {
      await st(p, `(E.setTool('${t}'), 1)`);
      await sleep(40);
      r['tool ' + t] = await names(p, '.opts');
    }
  await st(p, "(E.setTool('select'), 1)");
  for (const e of els) {
    const sel = `(E.select(${JSON.stringify(e.split(','))}), 1)`;
    await st(p, sel);
    await sleep(50);
    r[`bar ${e}`] = await names(p, '.ctx');
    const n = await p.locator('.ctx [aria-haspopup]').count();
    for (let i = 0; i < n; i++) {
      const b = p.locator('.ctx [aria-haspopup]').nth(i);
      const name = await b.getAttribute('aria-label');
      await b.click();
      await sleep(40);
      r[`bar ${e} > ${name}`] = await names(p, '.pop-b');
      await p.keyboard.press('Escape');
      await sleep(20);
      if (!(await st(p, 'E.sel.size'))) await st(p, sel);
    }
  }
  await st(p, '(E.select([]), 1)');
  return r;
}
const main_ = await make(olga);
await LOOSE_BOARD(main_, olga);
for (const [p, r] of [
  [ed, 'edit'],
  [co, 'comment'],
  [vi, 'view'],
] as const)
  sql('INSERT INTO members(board_id,user_id,role) VALUES(?,?,?)', main_, p.id, r);
const inSpace = await make(lena, true);
await LOOSE_BOARD(inSpace, lena);
const demoed = await make(dag);
await LOOSE_BOARD(demoed, dag);
sql('UPDATE boards SET agents=1 WHERE id IN (?,?)', main_, inSpace); // the owner lets others bring their own AI
const EYES: Record<string, [string, () => string, Eye]> = {
  'the owner': [main_, () => olga.ck, { rank: 4, agents: true }],
  'an account that edits': [main_, () => ed.ck, { rank: 3, agents: true }],
  'an account that comments': [main_, () => co.ck, { rank: 2, agents: true }],
  'an account that looks': [main_, () => vi.ck, { rank: 1, agents: true }],
  'a guest who edits': [main_, () => guest(main_, 'edit').ck, { rank: 3, guest: true }],
  'a guest who comments': [main_, () => guest(main_, 'comment').ck, { rank: 2, guest: true }],
  'a guest who looks': [main_, () => guest(main_, 'view').ck, { rank: 1, guest: true }],
  'the lead of the space': [inSpace, () => lena.ck, { rank: 4, agents: true, space: true }],
  'a person of the space': [inSpace, () => mila.ck, { rank: 3, agents: true, space: true }],
  'a demo account': [demoed, () => dag.ck, { rank: 4, agents: true, demo: true }],
  'the owner of the server at the demo': [demoed, () => root.ck, { rank: 1, host: true }],
  'the owner, phone': [main_, () => olga.ck, { rank: 4, agents: true, phone: true }],
  'a guest who edits, phone': [main_, () => guest(main_, 'edit').ck, { rank: 3, guest: true, phone: true }],
  'a guest who comments, phone': [main_, () => guest(main_, 'comment').ck, { rank: 2, guest: true, phone: true }],
  'a guest who looks, phone': [main_, () => guest(main_, 'view').ck, { rank: 1, guest: true, phone: true }],
};
/** Why a button the owner has is rightly not there for somebody who may do the same. */
const MISSING: Record<string, (w: Eye, at: string, name: string) => boolean> = {
  present: (w, at, name) => (w.rank < 3 && at.startsWith('bar')) || (w.rank < 4 && name === 'Present'), // who does not lead has "Slides on my screen"
  open: (w, _at, name) => !!w.guest && name === 'All boards', // a guest has no list to go to
  'copy-out': (w, at) => w.rank < 3 && at.startsWith('bar'),
  'pdf-read': (w, at) => w.rank < 2 && at.startsWith('bar'), // who does not edit has a smaller bar: Present is at the top, the keyboard copies, and the PDF has its own buttons
  lock: (w, at) => w.rank < 4 && at === 'bar locked02', // only whoever manages the board
  'edit-text': (w, at) => w.rank < 4 && at === 'bar quest001', // a question is written by whoever leads the board
};
const seen = new Set<string>(),
  full: Record<string, Record<string, string[]>> = {};
const nameless = new Set<string>();
const helpers: Page[] = [];
for (const [id, m] of [
  [main_, vi],
  [inSpace, mila],
  [demoed, guest(demoed, 'view', 'Vic Viewer')],
] as const)
  helpers.push(await page(id, m.ck)); // somebody else is on every board, so the list of people is there
for (const [who, [id, ck, w]] of Object.entries(EYES))
  if (!ONLY || ONLY.includes('eyes'))
    await check(`${who} sees exactly the buttons the table gives`, async () => {
      const p = await page(id, ck(), w.phone);
      await until(() => st(p, 'E.peers().length === 1'), 'only the companion, and nobody left from the visit before');
      const els = [
        ...((await st(p, 'E.order.map((e) => e.id)')) as string[]),
        'sticky01,sticky02',
        'line0001,line0002',
      ];
      const got = await tour(p, els);
      await p.context().close();
      full[who] = got;
      const wrong: string[] = [];
      let n = 0;
      const ref = full[w.phone ? 'the owner, phone' : 'the owner'];
      for (const [at, l] of Object.entries(got)) {
        for (const x of new Set(l)) {
          n++;
          if (/without a name/.test(x)) {
            nameless.add(at.replace(/ .*/, '') + ' ' + x);
            wrong.push(`${at}: a button without a name`);
            continue;
          }
          const f = fnsOf(x, at);
          if (!f.length) {
            wrong.push(`${at}: "${x}" is not in the table`);
            continue;
          }
          f.forEach((y) => seen.add(y.id));
          if (!f.some((y) => holds(y, w))) wrong.push(`${at}: sees "${x}" and may not use it`);
        }
        // whatever the owner has in the same place and this person may use has to be there too
        if (ref && ref !== got && ref[at])
          for (const x of new Set(ref[at]))
            if (
              !l.includes(x) &&
              fnsOf(x, at).some((y) => holds(y, w)) &&
              !fnsOf(x, at)
                .filter((y) => holds(y, w))
                .every((y) => MISSING[y.id]?.(w, at, x))
            )
              wrong.push(`${at}: "${x}" is missing`);
      }
      assert.deepEqual([...new Set(wrong)], []);
      return n;
    });

// ---- 2. does it work. O manages, A edits as a guest, C comments as a guest, V looks as a guest
const id = await make(olga, false, []);
const gE = guest(id, 'edit', 'Anna Edits'),
  gC = guest(id, 'comment', 'Carl Comments'),
  gV = guest(id, 'view', 'Vera Looks');
const O = await page(id, olga.ck),
  A = await page(id, gE.ck),
  C = await page(id, gC.ck);
sql('INSERT INTO members(board_id,user_id,role) VALUES(?,?,?)', id, ed.id, 'edit');
/** An account that edits, for what guests do not have. */
const K = await page(id, ed.ck);
let V = await page(id, gV.ck);
let place = 0; /** Puts elements on an empty part of the board, waits until everybody has them, and brings that part to the middle of the screen of `p`. */
const put = async (p: Page, l: any[], z = 1): Promise<string[]> => {
  const y = ++place * 1500;
  const out = l.map((e, i) => ({
    w: 180,
    h: 180,
    z: place * 100 + i,
    ...(e.t === 'sticky' ? { color: 'yellow' } : {}),
    ...e,
    id: e.id ?? `t${place}x${i}aaaaa`.slice(0, 8) + i,
    x: e.x ?? i * 260,
    y: y + (e.y ?? 0),
  }));
  await st(O, `(E.add(${JSON.stringify(out)}, false), 1)`);
  const ids = out.map((e) => e.id);
  for (const q of [A, C, V, O])
    await until(() => st(q, `${JSON.stringify(ids)}.every((i) => E.els.has(i))`), 'elements ' + ids);
  await look(p, 200, y + 100, z);
  return ids;
};
const look = async (p: Page, x: number, y: number, z = 1) => {
  await st(p, `(E.select([]), E.setCam(${x} - E.size.w / 2 / ${z}, ${y} - E.size.h / 2 / ${z}, ${z}), 1)`);
  await sleep(60);
};
const scr = (p: Page, x: number, y: number) =>
  st(
    p,
    `(() => { const s = E.toScreen({ x: ${x}, y: ${y} }), r = document.querySelector('canvas').getBoundingClientRect(); return { x: s.x + r.left, y: s.y + r.top }; })()`,
  ) as Promise<{ x: number; y: number }>;
const on = async (p: Page, id: string, dx = 0.5, dy = 0.5) => {
  const e = await st(p, `(({ x, y, w, h }) => ({ x, y, w, h }))(E.els.get('${id}'))`);
  return scr(p, e.x + e.w * dx, e.y + e.h * dy);
};
const drag = async (p: Page, a: { x: number; y: number }, dx: number, dy: number) => {
  await p.mouse.move(a.x, a.y);
  await p.mouse.down();
  await p.mouse.move(a.x + dx / 2, a.y + dy / 2, { steps: 4 });
  await p.mouse.move(a.x + dx, a.y + dy, { steps: 4 });
  await p.mouse.up();
};
const free = async (p: Page, w = 0) => {
  const y = ++place * 1500;
  await look(p, w / 2, y);
  return { ...(await scr(p, 0, y)), wy: y };
};
const pick = (p: Page, ...ids: string[]) => st(p, `(E.select(${JSON.stringify(ids)}), 1)`);
const el = (p: Page, id: string, f: string) => st(p, `(() => { const e = E.els.get('${id}'); return ${f}; })()`);
const bar = async (p: Page, ids: string[], ...path: string[]) => {
  await pick(p, ...ids);
  for (const [i, n] of path.entries())
    await p
      .locator(
        `${i ? '.pop-b' : '.ctx'} :is(button, a)[aria-label^="${n}"], ${i ? '.pop-b' : '.ctx'} button:text-matches("^${n.replace(/[.*+?^${}()|[\]\\]/g, '\\\\$&')}")`,
      )
      .first()
      .click();
};
const menu = async (p: Page, a: string, b: string) => {
  await p.locator(`.top button[aria-label="${a}"]`).first().click();
  await p.locator('.pop-b').getByRole('button', { name: b, exact: true }).first().click();
};
const btn = (p: Page, n: string | RegExp, sel = 'body') =>
  p
    .locator(sel)
    .getByRole('button', { name: n, exact: typeof n === 'string' })
    .first();
const shut = async (p: Page) => {
  const x = p.locator('.panel header [aria-label="Close"]');
  if (await x.count()) await x.first().click();
};
const panel = async (p: Page, f: () => Promise<any>) => {
  if (await p.locator('.panel').count()) await shut(p);
  await f();
  await p.waitForSelector('.panel');
};
/** Another person sees it: `who` is somebody other than the one who did it. */
const sees = (who: Page, expr: string, what = expr) =>
  until(() => st(who, expr), 'the other person does not see: ' + what);
const newest = (p: Page, t: string) => st(p, `E.order.filter((e) => e.t === '${t}').sort((a, b) => b.z - a.z)[0]?.id`);
const count = (p: Page) => st(p, 'E.all.length') as Promise<number>;
const file = async (f: string): Promise<string> => {
  const r = await call('POST', `/api/boards/${id}/files`, readFileSync('tests/fixtures/' + f), olga.ck);
  assert.equal(r.s, 200, r.t);
  return r.j.src;
};
/** Runs something that adds elements and gives back their ids, as another person has them. */
const added = async (who: Page, t: string, f: () => Promise<any>, n = 1): Promise<string[]> => {
  const was = new Set((await st(who, 'E.all.map((e) => e.id)')) as string[]);
  await f();
  return until(async () => {
    const l = (
      (await st(who, `E.all.filter((e) => '${t}' === '*' || e.t === '${t}').map((e) => e.id)`)) as string[]
    ).filter((x) => !was.has(x));
    return l.length >= n && l;
  }, `${n} new: ${t}`);
};
const meta = (p: Page, f: string) => st(p, `(() => { const m = E.meta; return ${f}; })()`);
const talk = async (p: Page, id: string, text: string) => {
  await bar(p, [id], 'Comment');
  await p.fill('.tbox textarea', text);
  await p.keyboard.press('Enter');
  const tid = await until(
    () => st(O, `E.threads.find((t) => t.msgs[0]?.text === ${JSON.stringify(text)})?.id`),
    'the comment',
  );
  await sleep(60);
  return tid as string;
};
const thread = (p: Page, id: string, f: string) =>
  st(p, `(() => { const t = E.threads.find((t) => t.id === '${id}'); return ${f}; })()`);
const close = async (...l: Page[]) => {
  for (const p of l) {
    await p.keyboard.press('Escape');
    await p.keyboard.press('Escape');
    await st(p, "(E.stopEdit?.(), E.thread = null, E.pending = null, E.setTool('select'), E.select([]), 1)");
  }
};
const tool = async (p: Page, n: string) => {
  await p.locator(`.rail button[aria-label="${n}"]`).click();
};
const insert = async (p: Page, n: string) => {
  await tool(p, 'Insert');
  await p.locator('.opts.ins').getByText(n, { exact: true }).click();
};
const cardAt = async (t: string, run: () => Promise<any>, w = 0) => {
  const at = await free(A);
  const [i] = await added(V, t, async () => {
    await run();
    await p0(at, w);
  });
  return i;
};
const p0 = async (at: { x: number; y: number }, w: number) => {
  if (w) await drag(A, at, w, w * 0.7);
  else await A.mouse.click(at.x, at.y);
};
const S = (text = 'Note', o: any = {}) => ({ t: 'sticky', text, ...o });
const token = (level: string) => {
  const t = 'kbb_' + rid() + rid();
  sql(
    "INSERT INTO tokens(id,kind,user_id,name,hash,level,board_id,created) VALUES(?,'token',?,'Made-up agent',?,?,?,?)",
    rid(),
    olga.id,
    sha(t),
    level,
    id,
    Date.now(),
  );
  return t;
};
const agent = async (level: string, text: string) => {
  const r = await fetch(`${B}/api/v1/boards/${id}/elements`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token(level) },
    body: JSON.stringify({ elements: [{ type: 'sticky', text }], note: text }),
  });
  assert.equal(r.status, 201);
};

/** One line for every function the table says is tried here. O manages the board, A edits, C comments and V looks; the last three are guests. The first person named in a test has the least rights that are enough. */
const DO: Record<string, () => Promise<any>> = {
  // looking: only the own screen changes
  pan: async () => {
    await look(V, 0, -5000);
    const x = await st(V, 'E.cam.x');
    await V.mouse.move(700, 500);
    await V.mouse.wheel(120, 0);
    await until(async () => (await st(V, 'E.cam.x')) > x + 50, 'wheel');
    await V.keyboard.press('h');
    const y = await st(V, 'E.cam.x');
    await drag(V, { x: 700, y: 500 }, -100, 0);
    assert.ok((await st(V, 'E.cam.x')) > y + 50);
    await V.keyboard.press('v');
    await V.keyboard.down(' ');
    await drag(V, { x: 700, y: 500 }, -100, 0);
    await V.keyboard.up(' ');
    assert.ok((await st(V, 'E.cam.x')) > y + 150);
  },
  zoom: async () => {
    const z = await st(V, 'E.cam.z');
    await btn(V, 'Zoom in').click();
    assert.ok((await st(V, 'E.cam.z')) > z);
    await btn(V, 'Zoom out').click();
    await V.locator('.pct').click();
    assert.equal(await st(V, 'Math.round(E.cam.z * 100)'), 100);
    await V.keyboard.press('ControlOrMeta+=');
    assert.ok((await st(V, 'E.cam.z')) > 1.1);
    await V.keyboard.press('ControlOrMeta+-');
    await V.keyboard.press('ControlOrMeta+0');
    assert.equal(await st(V, 'Math.round(E.cam.z * 100)'), 100);
  },
  fit: async () => {
    const [a] = await put(V, [S('To fit'), S('Far away', { x: 6000 })]);
    await btn(V, 'Show everything').click();
    await until(() => st(V, `E.vis('${a}')`), 'on the screen');
    await pick(V, a);
    await V.keyboard.press('Shift+Digit2');
    await until(() => st(V, 'E.cam.z > 0.8'), 'close to it');
    await V.keyboard.press('Shift+Digit1');
    await until(() => st(V, 'E.cam.z < 0.8'), 'all of it');
  },
  map: async () => {
    const n = await V.locator('canvas').count();
    await btn(V, 'Map').click();
    await sleep(80);
    assert.notEqual(await V.locator('canvas').count(), n);
    await btn(V, 'Map').click();
  },
  select: async () => {
    const [a] = await put(V, [S('Click me')]);
    const p = await on(V, a);
    await V.mouse.click(p.x, p.y);
    assert.deepEqual(await st(V, '[...E.sel]'), [a]);
    await V.keyboard.press('Escape');
    assert.equal(await st(V, 'E.sel.size'), 0);
  },
  'select-many': async () => {
    const [a, b] = await put(V, [S('One'), S('Two')]);
    for (const [i, x] of [a, b].entries()) {
      const p = await on(V, x);
      if (i) await V.keyboard.down('Shift');
      await V.mouse.click(p.x, p.y);
    }
    await V.keyboard.up('Shift');
    assert.equal(await st(V, 'E.sel.size'), 2);
    await V.keyboard.press('Escape');
    const p = await on(V, a, -0.2, -0.2);
    await drag(V, p, 540, 260);
    assert.equal(await st(V, 'E.sel.size'), 2);
    await V.keyboard.press('ControlOrMeta+a');
    assert.ok((await st(V, 'E.sel.size')) >= 2);
    await close(V);
  },
  search: async () => {
    const [a] = await put(V, [S('Zebra crossing')]);
    await V.keyboard.press('ControlOrMeta+f');
    await V.fill('.find input', 'zebra');
    await V.keyboard.press('Enter');
    await until(() => st(V, `E.sel.has('${a}')`), 'found');
    await V.locator('.find [aria-label="Close"]').click();
    await close(V);
  },
  list: async () => {
    const [a] = await put(V, [S('Read in the list')]);
    await close(V);
    await panel(V, () => V.keyboard.press('o'));
    await V.locator('.panel').getByText('Read in the list').first().click();
    await until(() => st(V, `E.sel.has('${a}')`), 'jumps to it');
    await shut(V);
    await panel(V, () => menu(V, 'Board menu', 'List of elements'));
    await shut(V);
    await close(V);
  },
  follow: async () => {
    await look(A, 7000, 7000);
    await btn(V, /People on the board/, '.top').click();
    await V.locator('.plist .mi:has-text("Anna Edits")').click();
    await V.waitForSelector('.follow:has-text("Anna Edits")');
    await look(A, 9000, 9000);
    await until(() => st(V, 'E.cam.x > 7000'), 'goes along');
    await V.locator('.follow').click();
    await until(async () => !(await V.locator('.follow').count()), 'the end');
    await sleep(500); /* the view still glides to its place */
  },
  cursors: async () => {
    await look(V, 0, 0);
    await look(A, 0, 0);
    const wave = () =>
      until(async () => {
        await A.mouse.move(700 + Math.random() * 60, 450);
        return V.locator('.cur').count();
      }, 'the cursor');
    await wave();
    await btn(V, /People on the board/, '.top').click();
    await V.locator('.mi:has-text("Hide other cursors for me")').click();
    await until(async () => !(await V.locator('.cur').count()), 'hidden');
    await V.keyboard.press('Escape');
    await A.mouse.move(720, 470);
    await btn(V, /People on the board/, '.top').click();
    await V.locator('.mi:has-text("Show other cursors for me")').click();
    await wave();
  },
  panel: async () => {
    await panel(V, () => btn(V, 'Comments', '.top').click());
    const w = async () => (await V.locator('.panel').boundingBox())!.width;
    const a = await w();
    await V.locator('.grip').focus();
    await V.keyboard.press('ArrowLeft');
    await until(async () => (await w()) > a + 30, 'wider');
    await V.keyboard.press('ArrowRight');
    await shut(V);
  },
  names: async () => {
    await btn(V, 'Show names').click();
    await V.waitForSelector('.rail span:has-text("Pan")');
    await btn(V, 'Hide names').click();
  },
  help: async () => {
    for (const n of ['Keyboard shortcuts', 'Help', 'About']) {
      await menu(V, 'Board menu', n);
      await V.waitForSelector('dialog[open]');
      await V.keyboard.press('Escape');
      await V.waitForSelector('dialog[open]', { state: 'detached' });
    }
    await V.keyboard.press('?');
    await V.waitForSelector('dialog[open]');
    await V.keyboard.press('Escape');
  },
  settings: async () => {
    assert.equal(await V.locator('.rail [aria-label="Settings"]').count(), 0);
    await tool(O, 'Settings');
    await O.waitForSelector('dialog[open]');
    await O.keyboard.press('Escape');
    await O.waitForSelector('dialog[open]', { state: 'detached' });
  },
  'link-open': async () => {
    const [a] = await put(C, [S('Linked', { href: 'https://example.com/a' })]);
    await pick(C, a);
    await C.waitForSelector('.ctx a[href="https://example.com/a"]');
    await pick(V, a);
    await V.waitForSelector('.ctx a[href="https://example.com/a"][aria-label="Open link"]');
  },
  'pdf-read': async () => {
    const [a] = await put(
      V,
      [{ t: 'pdf', src: await file('zasady.pdf'), w: 420, h: 560, pages: 3, page: 1, ar: 1.41, text: 'Rules' }],
      0.9,
    );
    assert.ok(await V.locator('.pbar a[download]').count(), 'saving the PDF');
    await V.locator('.pbar button').last().click();
    await V.waitForSelector('.pdfv canvas');
    await until(async () => {
      await V.keyboard.press('Escape');
      await sleep(100);
      return !(await V.locator('.pdfv').count());
    }, 'closed');
    assert.ok(a);
  },
  'export-pdf': async () => {
    await menu(V, 'Board menu', 'PDF');
    const whole = V.locator('dialog[open]').getByText('The whole board');
    if (await whole.count()) await whole.click();
    const d = V.waitForEvent('download', { timeout: 30000 });
    await btn(V, /Download/, 'dialog[open]').click();
    assert.match((await d).suggestedFilename(), /\.pdf$/);
    await V.keyboard.press('Escape').catch(() => {});
    await until(async () => !(await V.locator('dialog[open]').count()), 'closed');
  },
  'copy-out': async () => {
    const [a] = await put(V, [S('Copied words')]);
    await pick(V, a);
    await V.keyboard.press('ControlOrMeta+c');
    assert.match(await V.evaluate(() => navigator.clipboard.readText()), /Copied words/);
    await bar(A, [a], 'Copy');
    await close(V, A);
  },
  peek: async () => {
    const [a] = await put(O, [S('Under a cover', { hid: true })]);
    await menu(O, 'Board menu', `Look under covers (${await st(O, 'E.hiddenCount()')})`);
    assert.equal(await st(O, 'E.showHidden'), true);
    assert.equal(await st(V, 'E.showHidden'), false);
    assert.equal(await st(V, `E.covered(E.els.get('${a}'))`), true);
    assert.equal(await st(A, `E.covered(E.els.get('${a}'))`), true);
    await btn(A, 'Board menu', '.top').click();
    assert.deepEqual(
      (await names(A, '.pop-b')).filter((x) => /covers/.test(x)),
      [],
      'who only edits does not look under covers',
    );
    await A.keyboard.press('Escape');
    await st(A, '(E.showHidden = true, 1)');
    assert.equal(await st(A, `E.covered(E.els.get('${a}'))`), true, 'also not by hand');
    await st(A, '(E.showHidden = false, 1)');
    await menu(O, 'Board menu', 'Stop looking under covers');
  },
  'share-see': async () => {
    assert.equal(await A.locator('.top [aria-label="Share"]').count(), 0, 'nothing for a guest to do there');
    await btn(K, 'Share', '.top').click();
    await K.waitForSelector('dialog[open]:has-text("Olga Owner")');
    assert.equal(await K.locator('dialog[open] input[type=checkbox]').count(), 0, 'no switches');
    await K.keyboard.press('Escape');
  },
  'timer-mute': async () => {
    await meta(
      O,
      "(E.cont(() => E.doc.getMap('meta').set('timer', { end: E.now() + 300000, dur: 300000, by: 'x' })), 1)",
    );
    await V.locator('.tclock').first().click();
    const l = await names(V, '.pop-b');
    assert.deepEqual(l, ['Mute for me']);
    await V.locator('.pop-b .mi').click();
    await V.locator('.tclock').first().click();
    assert.deepEqual(await names(V, '.pop-b'), ['Turn the sound on for me']);
    await V.keyboard.press('Escape');
    await meta(O, "(E.cont(() => E.doc.getMap('meta').delete('timer')), 1)");
  },

  'comment-read': async () => {
    const [a] = await put(O, [S('Read me')]);
    const t = await talk(O, a, 'Words to read');
    await close(O);
    await sees(V, `E.threads.some((t) => t.id === '${t}')`);
    await look(V, 200, (await el(V, a, 'e.y')) + 90);
    await V.locator('.pin').last().click();
    await V.waitForSelector('.tbox:has-text("Words to read")');
    assert.equal(await V.locator('.tbox textarea').count(), 0);
  },

  // talking
  reaction: async () => {
    await btn(V, 'Reaction', '.top').click();
    await V.locator('.rx-pick button').first().click();
    await O.waitForSelector('.rx div:has-text("Vera Looks")');
    await V.keyboard.press('Escape');
  },
  hand: async () => {
    await btn(V, 'Raise your hand', '.top').click();
    await O.waitForSelector('.hands:has-text("Vera Looks")');
    await btn(V, 'Lower your hand', '.top').click();
    await sees(O, '!(E.meta.hands ?? []).length');
  },
  hands: async () => {
    await btn(V, 'Raise your hand', '.top').click();
    await btn(C, 'Raise your hand', '.top').click();
    await sees(A, '(E.meta.hands ?? []).length === 2');
    assert.equal(
      await C.locator('.hands [aria-label="Lower the hand: Vera Looks"]').count(),
      0,
      'not the hands of others',
    );
    assert.equal(
      await A.locator('.hands [aria-label="Lower the hand: Vera Looks"]').count(),
      0,
      'and not somebody who only edits',
    );
    await O.locator('.hands [aria-label="Lower the hand: Vera Looks"]').click();
    await sees(C, '(E.meta.hands ?? []).length === 1');
    await btn(V, 'Raise your hand', '.top').click();
    assert.equal(await A.locator('.hands button:has-text("Lower all")').count(), 0);
    await O.locator('.hands button:has-text("Lower all")').click();
    await sees(C, '!(E.meta.hands ?? []).length');
  },
  comment: async () => {
    const [a] = await put(C, [S('To talk about')]);
    await pick(C, a);
    await C.keyboard.press('c');
    await C.waitForSelector('.tbox textarea');
    await C.keyboard.press('Escape');
    await close(C);
    const t = await talk(C, a, 'Is this right?');
    await sees(V, `E.threads.some((t) => t.id === '${t}' && t.el === '${a}')`);
    await panel(V, () => btn(V, 'Comments', '.top').click());
    await V.waitForSelector('.panel:has-text("Is this right?")');
    assert.equal(await V.locator('.panel textarea').count(), 0, 'whoever looks does not write');
    await shut(V);
    await close(C);
  },
  reply: async () => {
    const [a] = await put(C, [S('To answer')]);
    const t = await talk(O, a, 'A question');
    await close(O);
    await sees(C, `E.threads.some((t) => t.id === '${t}')`);
    await st(C, `(E.openThread('${t}'), 1)`);
    await C.fill('.tbox textarea', 'An answer');
    await C.keyboard.press('Enter');
    await until(() => thread(V, t, "t.msgs.some((m) => m.text === 'An answer')"), 'the answer');
    await close(C);
  },
  resolve: async () => {
    const [a] = await put(C, [S('To close')]);
    const t = await talk(O, a, 'Done?');
    await close(O);
    await sees(C, `E.threads.some((t) => t.id === '${t}')`);
    await st(C, `(E.openThread('${t}'), 1)`);
    await btn(C, /Resolve/, '.tbox').click();
    await until(() => thread(V, t, 't.done'), 'closed');
    await panel(C, () => btn(C, 'Comments', '.top').click());
    await C.locator('.panel button:has-text("Resolved")').first().click();
    await C.locator('.panel .cm:has-text("Done?") [aria-label="Show on the board"]').click();
    await btn(C, /Reopen/).click();
    await until(() => thread(V, t, '!t.done'), 'open again');
    await shut(C);
    await close(C);
  },
  'comment-edit': async () => {
    const [a] = await put(C, [S('To correct')]);
    const t = await talk(C, a, 'With a mistaek');
    assert.equal(await thread(V, t, 't.msgs.length'), 1);
    await C.locator('.tbox [aria-label^="Edit"], .tbox button:text-is("Edit")').first().click();
    await C.locator('.tbox [aria-label="Edit the comment"], .tbox textarea').first().fill('Without a mistake');
    await btn(C, 'Save', '.tbox').click();
    await until(() => thread(V, t, "t.msgs[0].text === 'Without a mistake'"), 'corrected');
    await st(A, `(E.openThread('${t}'), 1)`);
    await sleep(80);
    assert.equal(
      await A.locator('.tbox [aria-label^="Edit"], .tbox button:text-is("Edit")').count(),
      0,
      'nobody corrects others',
    );
    await close(A);
    await C.locator('.tbox [aria-label^="Delete"], .tbox button:text-is("Delete")').first().click();
    await btn(C, 'Delete', 'dialog[open]').click();
    await sees(V, `!E.threads.some((t) => t.id === '${t}')`);
    await close(C);
  },
  'thread-delete': async () => {
    const [a] = await put(C, [S('Two threads')]);
    const t = await talk(C, a, 'From Carl');
    await close(C);
    await sees(A, `E.threads.some((t) => t.id === '${t}')`);
    await st(A, `(E.openThread('${t}'), 1)`);
    await sleep(80);
    assert.equal(
      await A.locator('.tbox [aria-label^="Delete"], .tbox button:has-text("Delete")').count(),
      0,
      'whoever only edits does not delete the threads of others',
    );
    await close(A);
    await st(O, `(E.openThread('${t}', true), 1)`);
    await O.waitForSelector('.tbox');
    assert.equal(
      await O.locator('.tbox [aria-label="Delete"]').count(),
      1,
      'whoever manages the board deletes a single message too',
    );
    assert.equal(await O.locator('.tbox [aria-label="Edit"]').count(), 0, 'and does not change the words of others');
    await O.locator('.tbox button:has-text("Delete")').first().click();
    await btn(O, 'Delete', 'dialog[open]').click();
    await sees(C, `!E.threads.some((t) => t.id === '${t}')`);
    await close(O);
  },
  'comment-move': async () => {
    const [a, b] = await put(C, [S('From here'), S('To here')]);
    const t = await talk(C, a, 'Moving');
    await close(C);
    const g = (await C.locator('.pin').last().boundingBox())!;
    const to = await on(C, b);
    await drag(C, { x: g.x + g.width / 2, y: g.y + g.height / 2 }, to.x - g.x - g.width / 2, to.y - g.y - g.height / 2);
    await until(() => thread(V, t, `t.el === '${b}'`), 'on the other note');
  },
  'note-reaction': async () => {
    const [a] = await put(C, [S('To like')]);
    await pick(C, a);
    await C.locator('.nrx .add').click();
    await C.locator('.nrx-pick button').first().click();
    await sees(V, `E.els.get('${a}').rx?.length === 1`);
    await pick(V, a);
    assert.equal(await V.locator('.nrx .add').count(), 0);
    await close(C, V);
  },

  // adding
  'add-sticky': async () => {
    const i = await cardAt('sticky', () => tool(A, 'Sticky note'));
    await A.keyboard.type('Hello');
    await close(A);
    await until(() => el(V, i, "e.text === 'Hello'"), 'the text');
    const at = await free(A);
    const [j] = await added(V, 'sticky', async () => {
      await A.mouse.dblclick(at.x, at.y);
    });
    await close(A);
    assert.notEqual(i, j);
    await free(A);
    await added(V, 'sticky', async () => {
      await A.keyboard.press('n');
      await A.keyboard.press('Enter');
    });
    await close(A);
    const o = await free(V);
    const n = await count(V);
    await V.mouse.dblclick(o.x, o.y);
    await V.keyboard.press('n');
    await V.mouse.click(o.x, o.y);
    await sleep(150);
    assert.equal(await count(V), n, 'not for whoever looks');
  },
  'add-text': async () => {
    const i = await cardAt('text', () => tool(A, 'Text'));
    await A.keyboard.type('Plain');
    await close(A);
    await until(() => el(V, i, "e.text === 'Plain'"), 'the text');
  },
  'add-shape': async () => {
    const i = await cardAt(
      'shape',
      async () => {
        await tool(A, 'Shape');
        await A.locator('.opts [aria-label="diamond"]').click();
      },
      200,
    );
    assert.equal(await el(V, i, 'e.kind'), 'diamond');
    await close(A);
  },
  'add-line': async () => {
    const [a, b] = await put(A, [S('From'), S('To')]);
    const p = await on(A, a),
      q = await on(A, b);
    const [i] = await added(V, 'line', async () => {
      await A.keyboard.press('l');
      await drag(A, p, q.x - p.x, q.y - p.y);
    });
    assert.deepEqual(await el(V, i, '[e.from.id, e.to.id]'), [a, b]);
    await close(A);
    const j = await cardAt(
      'line',
      async () => {
        await A.keyboard.press('r');
      },
      200,
    );
    assert.equal(await el(V, j, '!!e.loose'), true);
    await close(A);
  },
  'add-pen': async () => {
    const i = await cardAt('draw', () => tool(A, 'Pen and eraser'), 160);
    await A.locator('.opts [aria-label="Highlighter"]').click();
    const p = await on(A, i, 0, 1.6);
    const [j] = await added(V, 'draw', () => drag(A, p, 150, 10));
    assert.equal(await el(V, j, '!!e.hl'), true);
    await A.keyboard.press('e');
    const q = await on(A, j, -0.1, 0.5);
    await drag(A, { x: q.x, y: q.y - 20 }, 60, 45);
    await sees(V, `!E.els.has('${j}') || !E.els.has('${i}')`, 'rubbed out');
    await close(A);
  },
  'add-frame': async () => {
    const i = await cardAt(
      'frame',
      async () => {
        await tool(A, 'Frame');
        await A.locator('.opts button:has-text("Free")').click();
      },
      300,
    );
    assert.ok(await el(V, i, 'e.w > 100'));
    await close(A);
  },
  'add-card': async () => {
    const i = await cardAt('card', () => insert(A, 'Task card'));
    await A.fill('dialog[open] textarea >> nth=0', 'Buy paper');
    await btn(A, 'Doing', 'dialog[open]').click();
    await btn(A, 'Save', 'dialog[open]').click();
    await until(() => el(V, i, "e.text === 'Buy paper' && e.status === 'doing'"), 'the card');
    await close(A);
  },
  'add-table': async () => {
    const i = await cardAt('table', () => insert(A, 'Table'));
    assert.ok(await el(V, i, 'e.cells.length > 1'));
    await close(A);
  },
  'add-doc': async () => {
    const i = await cardAt('doc', () => insert(A, 'Document'));
    await A.waitForSelector('[contenteditable]');
    await A.keyboard.type('First words');
    await close(A);
    await until(() => el(V, i, "e.text.includes('First words')"), 'the text');
  },
  'add-sticker': async () => {
    const i = await cardAt('stamp', async () => {
      await insert(A, 'Sticker');
      await A.locator('.stamps button:has-text("🚀")').click();
    });
    assert.equal(await el(V, i, 'e.text'), '🚀');
    await close(A);
  },
  'add-custom': async () => {
    const i = await cardAt('custom', () => insert(A, 'Element from a plugin'));
    assert.ok(await el(V, i, '!!e.ct'));
    await close(A);
  },
  'add-file': async () => {
    await free(A);
    const [i] = await added(V, 'image', () =>
      A.setInputFiles('.rail input[type=file]', {
        name: 'a.png',
        mimeType: 'image/png',
        buffer: Buffer.from(FILES['a.png'], 'base64'),
      }),
    );
    assert.match(await el(V, i, 'e.src'), /^\/f\//);
    await close(A);
  },
  'add-link': async () => {
    await free(A);
    const [i] = await added(V, 'link', async () => {
      await insert(A, 'Link or film');
      await A.fill('dialog[open] input', 'https://example.com/page');
      await btn(A, 'Add', 'dialog[open]').click();
    });
    assert.equal(await el(V, i, 'e.href'), 'https://example.com/page');
    await V.waitForSelector(`a[href="https://example.com/page"]`, { state: 'attached' }).catch(() => {});
    await close(A);
  },
  'add-template': async () => {
    await free(A);
    await added(
      V,
      '*',
      async () => {
        await insert(A, 'Template');
        await A.locator('dialog[open] .tpl button, dialog[open] .tpls button, dialog[open] li button').first().click();
      },
      3,
    );
    await close(A);
  },
  'add-diagram': async () => {
    await free(A);
    await added(
      V,
      'shape',
      async () => {
        await insert(A, 'Diagram or list from text');
        await A.fill('dialog[open] textarea', 'flowchart LR\n a[Start] --> b[End]');
        await btn(A, /Insert|Add/, 'dialog[open]').click();
      },
      2,
    );
    await close(A);
  },
  paste: async () => {
    await free(A);
    await A.evaluate(() => navigator.clipboard.writeText('- one\n- two\n- three'));
    await added(V, 'sticky', () => A.keyboard.press('ControlOrMeta+v'), 3);
    await close(A);
    await free(A);
    await A.evaluate(() => navigator.clipboard.writeText('- four\n- five'));
    await added(V, 'sticky', () => menu(A, 'Board menu', 'Paste'), 2);
    const n = await count(V);
    await V.evaluate(() => navigator.clipboard.writeText('- no\n- no'));
    await V.keyboard.press('ControlOrMeta+v');
    await sleep(150);
    assert.equal(await count(O), n);
    await close(A);
  },
  branch: async () => {
    const [a] = await put(A, [{ t: 'shape', text: 'Root', kind: 'round' }]);
    await pick(A, a);
    await A.evaluate(() => (document.activeElement as HTMLElement)?.blur());
    await added(V, 'line', () => A.keyboard.press('Tab'));
    await close(A);
  },

  // changing
  'edit-text': async () => {
    const [a, b] = await put(A, [S('Old'), S('Typed into')]);
    const p = await on(A, a);
    await A.mouse.dblclick(p.x, p.y);
    await A.waitForSelector('.te');
    await A.keyboard.press('End');
    await A.keyboard.type(' and new');
    await until(() => st(V, `!!E.busy('${a}')`), 'held');
    await close(A);
    await until(() => el(V, a, "e.text.includes('and new')"), 'the text');
    await bar(A, [b], 'Edit');
    await A.waitForSelector('.te');
    await close(A);
    const q = await on(V, a);
    await V.mouse.dblclick(q.x, q.y);
    await V.keyboard.type('x');
    await sleep(100);
    assert.equal(await V.locator('.te').count(), 0);
    await close(V);
  },
  'edit-card': async () => {
    const [a, b] = await put(A, [
      { t: 'card', text: 'Old task', w: 220, h: 120, status: 'todo' },
      { t: 'custom', ct: RISK, text: 'Old risk', w: 220, h: 140 },
    ]);
    const p = await on(A, a);
    await A.mouse.dblclick(p.x, p.y);
    await A.fill('dialog[open] textarea >> nth=0', 'New task');
    await btn(A, 'Save', 'dialog[open]').click();
    await until(() => el(V, a, "e.text === 'New task'"), 'the task');
    await bar(A, [b], 'Edit');
    await A.fill('dialog[open] textarea >> nth=0', 'New risk');
    await btn(A, 'Save', 'dialog[open]').click();
    await until(() => el(V, b, "e.text === 'New risk'"), 'the risk');
    await close(A);
  },
  'edit-table': async () => {
    const [a] = await put(A, [
      {
        t: 'table',
        cells: [
          ['A', 'B'],
          ['c', 'd'],
        ],
        w: 300,
        h: 160,
      },
    ]);
    await bar(A, [a], 'Rows and columns', 'Add row');
    await until(() => el(V, a, 'e.cells.length === 3'), 'a row');
    await A.keyboard.press('Escape');
    await bar(A, [a], 'Rows and columns', 'Add column');
    await until(() => el(V, a, 'e.cells[0].length === 3'), 'a column');
    await A.keyboard.press('Escape');
    await close(A);
    const p = await on(A, a, 0.15, 0.15);
    await A.mouse.dblclick(p.x, p.y);
    await A.waitForSelector('.te');
    await A.keyboard.type('Cell ');
    await close(A);
    await until(() => el(V, a, "e.cells.flat().some((c) => c.includes('Cell'))"), 'the cell');
    await pick(A, a);
    const w = await el(V, a, 'JSON.stringify(e.cw ?? [])');
    const q = await on(A, a, 1 / 3, 0.5);
    await drag(A, q, 40, 0);
    await until(async () => (await el(V, a, 'JSON.stringify(e.cw ?? [])')) !== w, 'the border');
    await close(A);
  },
  'edit-doc': async () => {
    const [a] = await put(A, [{ t: 'doc', text: 'Words', w: 320, h: 260 }]);
    await bar(A, [a], 'Edit');
    await A.waitForSelector('[contenteditable]');
    await A.keyboard.press('ControlOrMeta+a');
    await btn(A, /^Heading/).click();
    await close(A);
    await until(() => el(V, a, '/^#+ Words/.test(e.text)'), 'a heading');
    await bar(A, [a], 'Write on a big screen');
    await A.waitForSelector('.docbig');
    await A.keyboard.press('End');
    await A.keyboard.type(' more');
    await btn(A, /Done|Back to the board/).click();
    await close(A);
    await until(() => el(V, a, "e.text.includes('more')"), 'from the big screen');
  },
  move: async () => {
    const [a] = await put(A, [S('To move')]);
    const x = await el(V, a, 'e.x');
    await drag(A, await on(A, a), 200, 0);
    await until(async () => (await el(V, a, 'e.x')) > x + 100, 'moved');
    await sleep(150);
    await pick(A, a);
    const y = await el(V, a, 'e.x');
    await A.keyboard.press('Shift+ArrowRight');
    await until(async () => (await el(V, a, 'e.x')) === y + 20, 'by keys');
    for (const p of [V, C]) {
      await look(p, y + 100, (await el(p, a, 'e.y')) + 90);
      await drag(p, await on(p, a), 0, 200);
      await p.keyboard.press('ArrowDown');
    }
    await sleep(150);
    assert.equal(await el(O, a, 'e.x'), y + 20, 'not by others');
    await close(A, V, C);
  },
  resize: async () => {
    const [a, b] = await put(A, [
      { t: 'shape', kind: 'rect', text: 'Bigger' },
      { t: 'shape', kind: 'rect', text: 'Turned', x: 500 },
    ]);
    await pick(A, a);
    await drag(A, await on(A, a, 1, 1), 80, 80);
    await until(() => el(V, a, 'e.w > 200'), 'bigger');
    await pick(A, b);
    const h = await st(A, "E.handles().find((h) => h.h === 'rot')?.p");
    const r = (await A.locator('canvas').first().boundingBox())!;
    await drag(A, { x: h.x + r.x, y: h.y + r.y }, 120, 100);
    await until(() => el(V, b, '!!e.r'), 'turned');
    await close(A);
  },
  bend: async () => {
    const [a] = await put(A, [
      {
        t: 'line',
        loose: true,
        ls: 'curve',
        stroke: 'ink',
        x: 0,
        y: 0,
        w: 0,
        h: 0,
        from: { x: 0, y: (place + 1) * 1500 },
        to: { x: 400, y: (place + 1) * 1500 },
      },
    ]);
    await pick(A, a);
    const h = await st(A, 'E.handles().find((h) => /^[mp]-/.test(h.h))?.p');
    const r = (await A.locator('canvas').first().boundingBox())!;
    await drag(A, { x: h.x + r.x, y: h.y + r.y }, 0, 90);
    await until(() => el(V, a, '(e.way ?? []).length > 1'), 'bent');
    await bar(A, [a], 'Line', 'Remove the bends');
    await until(() => el(V, a, '!(e.way ?? []).length'), 'straight again');
    await close(A);
  },
  colour: async () => {
    const [a] = await put(A, [S('Red')]);
    await bar(A, [a], 'Colour', 'pink');
    await until(() => el(V, a, "e.color === 'pink'"), 'pink');
    await close(A);
  },
  size: async () => {
    const [a, b] = await put(A, [S('Small'), { t: 'shape', kind: 'rect' }]);
    await bar(A, [a], 'Note size', 'Size L');
    await until(() => el(V, a, 'e.w > 200'), 'L');
    await A.keyboard.press('Escape');
    await bar(A, [a], 'Make it wide');
    await until(() => el(V, a, 'e.w > e.h'), 'wide');
    await bar(A, [b], 'Shape', 'star');
    await until(() => el(V, b, "e.kind === 'star'"), 'a star');
    await close(A);
  },
  'line-look': async () => {
    const [a] = await put(A, [{ t: 'shape', kind: 'rect' }]);
    await bar(A, [a], 'Line', 'dashed');
    await until(() => el(V, a, "e.dash === 'dashed'"), 'dashed');
    await close(A);
  },
  'text-look': async () => {
    const [a] = await put(A, [S('Bold')]);
    await bar(A, [a], 'Text style', 'Bold');
    await until(() => el(V, a, 'e.bold === true'), 'bold');
    await btn(A, 'Larger text', '.pop-b').click();
    await until(() => el(V, a, 'e.fs > 0'), 'larger');
    await btn(A, 'Text to the left', '.pop-b').click();
    await until(() => el(V, a, "e.align === 'left'"), 'left');
    await close(A);
  },
  arrange: async () => {
    const [a, b] = await put(A, [S('b'), S('a', { y: 70 })]);
    await bar(A, [a, b], 'Arrange', 'Align top');
    await until(async () => (await el(V, a, 'e.y')) === (await el(V, b, 'e.y')), 'in line');
    await btn(A, /^By name/, '.pop-b').click();
    await until(
      async () =>
        (await el(V, b, 'e.x')) < (await el(V, a, 'e.x')) || (await el(V, b, 'e.y')) < (await el(V, a, 'e.y')),
      'sorted',
    );
    await close(A);
  },
  group: async () => {
    const [a, b] = await put(A, [S('1'), S('2')]);
    await bar(A, [a, b], 'Group');
    await until(() => el(V, a, '!!e.g'), 'a group');
    await bar(A, [a, b], 'Ungroup');
    await until(() => el(V, a, '!e.g'), 'no group');
    await pick(A, a, b);
    await A.keyboard.press('ControlOrMeta+g');
    await until(() => el(V, b, '!!e.g'), 'by keys');
    await close(A);
  },
  order: async () => {
    const [a, b] = await put(A, [S('Below'), S('Above', { x: 40 })]);
    await bar(A, [a], 'More', 'Bring to front');
    await until(async () => (await el(V, a, 'e.z')) > (await el(V, b, 'e.z')), 'in front');
    await A.keyboard.press('Escape');
    const [d, e] = await put(A, [
      { t: 'image', src: await file('ruch.gif') },
      { t: 'image', src: await file('ruch.gif'), x: 40 },
    ]);
    await pick(A, d);
    await A.keyboard.press(']');
    await until(async () => (await el(V, d, 'e.z')) > (await el(V, e, 'e.z')), 'in front by a key');
    await A.keyboard.press('[');
    await until(async () => (await el(V, d, 'e.z')) < (await el(V, e, 'e.z')), 'behind');
    await look(A, 200, (await el(A, a, 'e.y')) + 90);
    await pick(A, a);
    await A.keyboard.press(']');
    await until(
      async () => (await el(V, a, 'e.z')) > (await el(V, e, 'e.z')),
      'a selected note goes to the front by a key too',
    );
    assert.equal(await A.locator('.te').count(), 0);
    assert.equal(await el(V, a, 'e.text'), 'Below');
    await close(A);
  },
  duplicate: async () => {
    const [a] = await put(A, [S('Twice')]);
    await added(V, 'sticky', () => bar(A, [a], 'Duplicate'));
    await pick(A, a);
    await added(V, 'sticky', () => A.keyboard.press('ControlOrMeta+d'));
    await close(A);
  },
  cut: async () => {
    const [a] = await put(A, [S('Cut out')]);
    await pick(A, a);
    await A.keyboard.press('ControlOrMeta+x');
    await sees(V, `!E.els.has('${a}')`);
    await added(V, 'sticky', () => A.keyboard.press('ControlOrMeta+v'));
    await close(A);
  },
  delete: async () => {
    const [a, b, c] = await put(A, [S('1'), S('2'), S('3')]);
    for (const p of [V, C]) {
      await pick(p, c);
      await p.keyboard.press('Delete');
    }
    await bar(A, [a], 'Delete');
    await sees(V, `!E.els.has('${a}')`);
    await pick(A, b);
    await A.keyboard.press('Delete');
    await sees(V, `!E.els.has('${b}')`);
    assert.ok(await st(O, `E.els.has('${c}')`), 'not by others');
    const t = await talk(C, c, 'Do not lose me');
    await close(C);
    await sees(A, `E.threads.some((t) => t.id === '${t}')`);
    await pick(A, c);
    await A.keyboard.press('Delete');
    await btn(A, /Delete|together/, 'dialog[open]').click();
    await sees(V, `!E.els.has('${c}') && !E.threads.some((t) => t.id === '${t}')`);
    await close(A);
  },
  undo: async () => {
    const [a] = await put(A, [S('Before')]);
    await bar(A, [a], 'Colour', 'green');
    await until(() => el(V, a, "e.color === 'green'"), 'green');
    await A.keyboard.press('Escape');
    await btn(A, 'Undo').click();
    await until(() => el(V, a, "e.color === 'yellow'"), 'back');
    await btn(A, 'Redo').click();
    await until(() => el(V, a, "e.color === 'green'"), 'again');
    await close(A);
    await A.keyboard.press('ControlOrMeta+z');
    await until(() => el(V, a, "e.color === 'yellow'"), 'by keys');
  },
  'link-set': async () => {
    const [a] = await put(A, [S('With an address')]);
    await bar(A, [a], 'More', 'Add a link…');
    await A.fill('dialog[open] input', 'https://example.com/x');
    await btn(A, /Save|Add/, 'dialog[open]').click();
    await until(() => el(V, a, "e.href === 'https://example.com/x'"), 'the link');
    await close(A);
  },
  'frame-size': async () => {
    const [a] = await put(A, [{ t: 'frame', text: 'Frame', w: 400, h: 400, color: 'white' }]);
    await bar(A, [a], 'More', '16:9');
    await until(() => el(V, a, 'Math.abs(e.w / e.h - 16 / 9) < 0.02'), '16:9');
    await close(A);
  },
  'frame-contents': async () => {
    const [f, a] = await put(A, [
      { t: 'frame', text: 'Full', w: 500, h: 300, color: 'white', y: -40, z: 1 },
      S('Inside', { x: 40 }),
    ]);
    await bar(A, [f], 'More', 'Select contents');
    assert.ok(await st(A, `E.sel.has('${a}')`));
    await bar(A, [f], 'More', 'Lock with contents');
    await until(() => el(V, a, '!!e.lock'), 'locked');
    await st(O, `(E.patch(['${f}', '${a}'], { lock: undefined }), 1)`);
    await close(A);
  },
  gif: async () => {
    const [a] = await put(A, [{ t: 'image', src: await file('ruch.gif') }]);
    await bar(A, [a], 'Pause');
    await until(() => el(V, a, 'e.still === true'), 'stands');
    await bar(A, [a], 'Play');
    await until(() => el(V, a, '!e.still'), 'plays');
    await close(A);
  },
  'pdf-page': async () => {
    const [a] = await put(
      A,
      [{ t: 'pdf', src: await file('zasady.pdf'), w: 420, h: 560, pages: 3, page: 1, ar: 1.41, text: 'Rules' }],
      0.9,
    );
    await bar(A, [a], 'Next page');
    await until(() => st(V, `E.pageOf(E.els.get('${a}')) === 2`), 'page 2');
    await close(A);
    await look(A, 200, (await el(A, a, 'e.y')) + 350, 0.9);
    await A.locator('.pbar [aria-label="Previous page"]').first().click();
    await until(() => st(V, `E.pageOf(E.els.get('${a}')) === 1`), 'page 1');
    await look(V, 200, (await el(V, a, 'e.y')) + 250, 0.9);
    assert.equal(await V.locator('.pbar [aria-label="Next page"]').count(), 0);
    await close(A);
  },
  'custom-button': async () => {
    const [a] = await put(A, [{ t: 'custom', ct: RISK, text: 'Risk', w: 220, h: 140 }]);
    await bar(A, [a], 'Send to the register');
    await until(() => el(V, a, "e.act?.by === 'Anna Edits'"), 'passed on');
    await close(A);
  },
  title: async () => {
    await O.locator('.top .title').click();
    await O.locator('dialog[open] input').first().fill('O better name');
    await btn(O, 'Save', 'dialog[open]').click();
    await sees(V, "E.meta.title === 'O better name'");
    assert.equal(await V.locator('.top .title').isDisabled(), true);
    assert.equal(await A.locator('.top .title').isDisabled(), true, 'the name belongs to those who lead');
    await close(O);
  },
  background: async () => {
    await menu(O, 'Board menu', 'Grid');
    await sees(V, "E.meta.bg === 'grid'");
    await O.keyboard.press('Escape');
    await menu(O, 'Board menu', 'Plain');
    await sees(V, "E.meta.bg === 'none'");
    await O.keyboard.press('Escape');
    await btn(O, 'Board menu', '.top').click();
    const l = (await names(O, '.pop-b')).filter((x) => /dot/i.test(x));
    await O.keyboard.press('Escape');
    assert.deepEqual(l, ['Dots']);
    await btn(A, 'Board menu', '.top').click();
    assert.deepEqual(
      (await names(A, '.pop-b')).filter((x) => /^(Dots|Grid|Plain)$/.test(x)),
      [],
      'not for somebody who only edits',
    );
    await A.keyboard.press('Escape');
    await menu(O, 'Board menu', 'Dots');
    await sees(V, "E.meta.bg === 'dots'");
    await O.keyboard.press('Escape');
  },

  // locking and covering
  lock: async () => {
    const [a] = await put(A, [S('Stays')]);
    await bar(A, [a], 'Lock');
    await until(() => el(V, a, 'e.lock === true'), 'locked');
    const x = await el(O, a, 'e.x');
    await drag(O, await (await look(O, 200, (await el(O, a, 'e.y')) + 90), on(O, a)), 200, 0);
    await pick(O, a);
    await O.keyboard.press('Delete');
    await sleep(120);
    assert.equal(await el(V, a, 'e?.x'), x, 'nobody moves or deletes it, not even the owner');
    await close(O);
    await bar(A, [a], 'Unlock');
    await until(() => el(V, a, '!e.lock'), 'unlocked');
    await close(A);
  },
  'lock-owner': async () => {
    const [a] = await put(O, [S('Mine')]);
    await bar(O, [a], 'More', 'Lock, only hosts can unlock');
    await until(() => el(A, a, "e.lock === 'owner'"), 'locked');
    await look(A, 200, (await el(A, a, 'e.y')) + 90);
    await pick(A, a);
    await A.waitForSelector('.ctx:has-text("Locked by the owner")');
    assert.equal(await A.locator('.ctx [aria-label="Unlock"]').count(), 0);
    const x = await el(V, a, 'e.x');
    for (const k of ['Delete', 'ArrowRight', 'ControlOrMeta+x']) await A.keyboard.press(k);
    await drag(A, await on(A, a), 150, 0);
    await sleep(120);
    assert.deepEqual(await el(V, a, '[e?.lock, e?.x]'), ['owner', x]);
    await pick(A, a);
    const z = await el(V, a, 'e.z');
    await A.keyboard.press(']');
    await sleep(200);
    assert.equal(await el(V, a, 'e.z'), z, 'the order of a locked element stays');
    await close(A);
    await bar(O, [a], 'Unlock');
    await until(() => el(A, a, '!e.lock'), 'unlocked');
    await close(O);
  },
  cover: async () => {
    const [f, a] = await put(O, [
      { t: 'frame', text: 'Secret', w: 500, h: 300, color: 'white', y: -40, z: 1 },
      S('O riddle', { x: 40 }),
    ]);
    await bar(O, [a], 'Cover the content');
    await until(() => st(V, `E.covered(E.els.get('${a}'))`), 'covered');
    await bar(O, [a], 'Reveal');
    await until(() => st(V, `!E.covered(E.els.get('${a}'))`), 'uncovered');
    // somebody is writing in the note when the frame over it gets covered: the editor closes, what was written stays
    await st(A, `(E.edit('${a}'), 1)`);
    await until(() => st(A, `E.editing?.id === '${a}'`), 'writing');
    await bar(O, [f], 'Cover the frame');
    await A.waitForSelector('.toast:has-text("has just covered this")');
    assert.equal(await st(A, '!E.editing && !E.ed'), true, 'the editor is closed');
    await until(
      () => st(V, `!E.order.some((e) => e.id === '${a}')`),
      'the content of the frame is gone from the screen',
    );
    // who only edits pulls the covered frame with the mouse, presses Delete, and tries by hand: it stays, and says why
    const size = `JSON.stringify([E.els.get('${f}').x, E.els.get('${f}').w, E.els.get('${a}').x])`,
      were = await st(O, size);
    await until(() => st(A, `E.kept(E.els.get('${f}'))`), 'held for who edits');
    await pick(A, f);
    await A.waitForSelector('.ctx:has-text("changed only by who leads")');
    assert.deepEqual(await names(A, '.ctx').then((l) => l.filter((x) => /Delete|Reveal/.test(x))), []);
    assert.equal(await st(A, 'E.handles().length'), 0, 'no handles to make it smaller');
    await A.keyboard.press('Delete');
    await A.waitForSelector('.toast:has-text("Only who leads changes a covered frame or table and what lies on it.")');
    const at = await st(A, `(({ x, y, w, h }) => E.toScreen({ x: x + w / 2, y: y + h / 2 }))(E.els.get('${f}'))`);
    await A.mouse.move(at.x, at.y);
    await A.mouse.down();
    await A.mouse.move(at.x + 90, at.y + 60, { steps: 5 });
    await A.mouse.up();
    await st(A, `(E.patch(['${f}'], { w: 80, h: 80 }), E.remove(['${f}']), 1)`);
    await sleep(300);
    assert.equal(await st(O, size), were);
    // what lies under the cover does not move, change or go away either, and nothing new lands there by accident
    await st(A, `(E.patch(['${a}'], { x: 5000, text: 'taken out' }), E.remove(['${a}']), 1)`);
    await until(
      () => st(A, `!E.add([{ ...E.els.get('${a}'), id: 'lost0001' }]) && !E.els.has('lost0001')`),
      'nothing new goes under a cover',
    );
    await A.waitForSelector('.toast:has-text("There is a cover here")');
    await sleep(300);
    assert.equal(await st(O, size), were);
    assert.equal(await el(O, a, 'e.text'), 'O riddle');
    assert.ok(await st(V, `E.els.has('${a}')`), 'but it is in the browser, as the docs say');
    await bar(O, [f], 'Reveal');
    await until(() => st(V, `E.order.some((e) => e.id === '${a}')`), 'back');
    await pick(A, a);
    assert.deepEqual(
      (await names(A, '.ctx')).filter((x) => /Cover|Reveal/.test(x)),
      [],
      'who only edits does not cover',
    );
    await st(A, `(E.hide(['${a}']), E.patch(['${a}'], { hid: true }), 1)`);
    await sleep(200);
    assert.ok(!(await el(V, a, 'e.hid')), 'also not by hand');
    await close(O, A);
  },

  // presenting
  present: async () => {
    const l = await put(
      V,
      [1, 2].map((n) => ({ t: 'frame', text: 'Slide ' + n, w: 480, h: 270, x: n * 600, color: 'white', ord: n })),
    );
    await btn(V, 'Slides on my screen', '.top').click();
    await V.waitForSelector('.slides');
    assert.equal(await st(V, 'E.present'), 0);
    await V.keyboard.press('ArrowRight');
    assert.equal(await st(V, 'E.present'), 1);
    await V.keyboard.press('PageUp');
    assert.equal(await st(V, 'E.present'), 0);
    await sleep(300);
    assert.equal(
      await O.locator('.follow').count(),
      0,
      'the slides of somebody who does not lead stay on their own screen',
    );
    assert.equal(await V.locator('.slides [aria-label="Pointer"]').count(), 0);
    assert.equal(await V.locator('.slides button:has-text("Lead")').count(), 0);
    await V.keyboard.press('Escape');
    await V.waitForSelector('.top');
    slides = l;
  },
  'join-show': async () => {
    await btn(O, 'Present', '.top').click();
    await V.locator('.follow:has-text("Olga Owner is presenting")').click();
    await V.waitForSelector('.slides:has-text("Olga Owner")');
    await V.locator('.slides button:has-text("Leave")').click();
    await V.waitForSelector('.top');
    await O.keyboard.press('Escape');
    await O.waitForSelector('.top');
  },
  laser: async () => {
    await btn(O, 'Present', '.top').click();
    await O.waitForSelector('.slides');
    await O.keyboard.press('l');
    await O.mouse.move(600, 400);
    await O.mouse.down();
    await O.mouse.move(650, 420, { steps: 3 });
    await until(() => st(V, 'E.peers().some((p) => p.laser)'), 'the point');
    await O.mouse.up();
    await O.keyboard.press('Escape');
    await O.waitForSelector('.top');
    await btn(A, 'Slides on my screen', '.top').click();
    await A.waitForSelector('.slides');
    await A.keyboard.press('l');
    assert.equal(await st(A, 'E.laser'), false, 'no pointer for somebody who does not lead');
    await A.keyboard.press('Escape');
    await A.waitForSelector('.top');
  },
  lead: async () => {
    await btn(O, 'Present', '.top').click();
    await O.locator('.slides button:has-text("Lead")').click();
    for (const p of [V, C, A]) await p.waitForSelector('.slides:has-text("Olga Owner")');
    await O.keyboard.press('Escape');
    for (const p of [V, C, O, A]) await p.waitForSelector('.top');
    await btn(A, 'Slides on my screen', '.top').click();
    await A.waitForSelector('.slides');
    assert.equal(
      await A.locator('.slides button:has-text("Lead")').count(),
      0,
      'who only edits does not take everybody along',
    );
    await st(A, '(E.lead(), E.set({ lead: E.now(), pres: E.slides()[0]?.id }), 1)');
    await sleep(300);
    for (const p of [V, C, O]) assert.equal(await p.locator('.slides').count(), 0, 'also not by hand');
    await A.keyboard.press('Escape');
    await A.waitForSelector('.top');
  },
  'frames-order': async () => {
    await panel(A, () => btn(A, 'Frames and slide order', '.top').click());
    const first = await st(A, 'E.frames()[0].id');
    await A.locator('.fr').first().locator('[aria-label="Later"]').click();
    await sees(V, `E.frames()[1].id === '${first}'`);
    const f = await st(A, 'E.frames()[0].id'),
      r = A.locator('.fr').first();
    await r.locator('[aria-label="Rename"]').click();
    await A.fill('dialog[open] input', 'New name');
    await btn(A, 'Save', 'dialog[open]').click();
    await until(() => el(V, f, "e.text === 'New name'"), 'the name');
    await r.locator('[aria-label="Leave out of the presentation"]').click();
    await until(() => el(V, f, 'e.skip === true'), 'left out');
    await r.locator('[aria-label="Leave out of the presentation"]').click();
    await r.locator('[aria-label="Lock"]').click();
    await until(() => el(V, f, 'e.lock === true'), 'locked');
    assert.equal(await r.locator('[aria-label="Cover"]').count(), 0, 'covering is for those who lead');
    await r.locator('[aria-label="Unlock"]').click();
    await until(() => el(V, f, '!e.lock && !e.hid'), 'as before');
    await panel(O, () => btn(O, 'Frames and slide order', '.top').click());
    const ro = O.locator('.fr').first();
    await ro.locator('[aria-label="Cover"]').click();
    await until(() => el(V, f, 'e.hid === true'), 'covered');
    await ro.locator('[aria-label="Reveal"]').click();
    await until(() => el(V, f, '!e.hid'), 'revealed');
    await shut(O);
    await panel(V, () => btn(V, 'Frames and slide order', '.top').click());
    assert.equal(await V.locator('.fr .row button').count(), 0);
    await shut(V);
    await shut(A);
  },

  // a workshop
  timer: async () => {
    await btn(O, 'Timer', '.top').click();
    await O.locator('.pop-b button:has-text("5 min")').first().click();
    await btn(O, 'Start timer', '.pop-b').click();
    await V.waitForSelector('.chip.timer');
    const o = async (n: string | RegExp) => {
      await O.locator('.tclock').first().click();
      await btn(O, n, '.pop-b').click();
    };
    assert.equal(await A.locator('.top button[aria-label="Timer"]').count(), 0, 'who only edits has no timer to set');
    await A.locator('.tclock').first().click();
    assert.deepEqual(
      (await names(A, '.pop-b')).filter((x) => /Pause|Cancel|minute|again/.test(x)),
      [],
    );
    await A.keyboard.press('Escape');
    await st(A, "(E.cont(() => E.doc.getMap('meta').delete('timer')), 1)");
    await sleep(200);
    assert.ok(await st(V, '!!E.meta.timer'), 'also not by hand');
    await o('Pause');
    await sees(V, 'E.meta.timer.left !== undefined');
    await o('Resume');
    await o('Add a minute');
    await sees(V, 'E.meta.timer.dur > 300000');
    await o(/^Start again/);
    await o('Cancel the timer');
    await sees(V, '!E.meta.timer');
  },
  gather: async () => {
    await look(O, 5000, 0);
    await menu(O, 'Workshop', 'Bring everyone to me');
    for (const p of [V, C, A])
      await until(() => st(p, 'Math.abs(E.cam.x + E.size.w / 2 / E.cam.z - 5000) < 400'), 'comes along');
    assert.equal(
      await A.locator('.top button[aria-label="Workshop"]').count(),
      0,
      'who only edits has no Workshop menu',
    );
    await look(A, -5000, 0);
    await st(A, '(E.gather(), E.set({ call: Date.now() + 5000 }), 1)');
    await sleep(300);
    assert.ok(await st(V, 'E.cam.x > 0'), 'and does not bring anybody along by hand');
  },
  private: async () => {
    await menu(O, 'Workshop', 'Private writing');
    await V.waitForSelector('.top .chip.warm');
    assert.equal(await V.locator('.top .chip.warm').isDisabled(), true);
    const at = await free(A);
    const [i] = await added(V, 'sticky', async () => {
      await A.keyboard.press('n');
      await A.mouse.click(at.x, at.y);
      await A.keyboard.type('Only mine');
    });
    await close(A);
    await until(() => st(V, `E.masked(E.els.get('${i}'))`), 'hidden from others');
    assert.ok(await st(O, `E.masked(E.els.get('${i}'))`), 'also from the owner');
    assert.ok(!(await st(A, `E.masked(E.els.get('${i}'))`)));
    assert.equal(await A.locator('.top .chip.warm').isDisabled(), true, 'who only edits does not reveal');
    await st(A, "(E.cont(() => E.doc.getMap('meta').delete('priv')), 1)");
    await sleep(200);
    assert.ok(await st(V, '!!E.meta.priv'), 'also not by hand');
    await btn(O, 'Reveal notes', '.top').click();
    await until(() => st(V, `!E.masked(E.els.get('${i}'))`), 'revealed');
    await sees(V, '!E.meta.priv');
  },
  'vote-start': async () => {
    await panel(A, () => btn(A, 'Voting and results', '.top').click());
    assert.equal(await A.locator('.vstart').count(), 0, 'who only edits does not start a vote');
    await shut(A);
    [voted] = await put(O, [S('Tea'), S('Coffee')]);
    await panel(O, () => btn(O, 'Voting and results', '.top').click());
    await O.fill('.vstart label input', 'What to drink');
    await btn(O, 'Start the vote', '.panel').click();
    await V.waitForSelector('.vbar:has-text("What to drink")');
    await shut(O);
    await until(() => st(V, 'E.meta.vote.on'), 'on');
  },
  vote: async () => {
    const y = await el(C, voted, 'e.y');
    await look(C, 200, y + 90);
    await until(() => C.locator('.vb.act').count(), 'pluses');
    await C.locator('.vb.act').first().getByRole('button', { name: 'Give a vote' }).click();
    await sees(V, 'E.meta.vote.cast === 1');
    await C.locator('.vb.act.mine').getByRole('button', { name: 'Take a vote back' }).click();
    await sees(V, 'E.meta.vote.cast === 0');
    await C.locator('.vb.act').first().getByRole('button', { name: 'Give a vote' }).click();
    await sees(V, 'E.meta.vote.cast === 1');
    await look(V, 200, y + 90);
    assert.equal(await V.locator('.vb.act').count(), 0, 'whoever looks does not vote');
    assert.equal(await V.locator('.vbar button:has-text("End the vote")').count(), 0);
  },
  'vote-stop': async () => {
    await A.waitForSelector('.vbar');
    assert.equal(await A.locator('.vbar button:has-text("End the vote")').count(), 0, 'not somebody who only edits');
    await O.locator('.vbar button:has-text("End the vote")').click();
    await sees(V, 'E.meta.vote.on === false');
    await until(() => O.locator('.panel').count(), 'the results for whoever ended it');
    await shut(O);
  },
  'vote-results': async () => {
    await panel(V, () => btn(V, 'Voting and results', '.top').click());
    await V.locator('.rounds button:has-text("What to drink")').click();
    await btn(V, 'Show to me', '.panel').click();
    await V.locator('dialog[open] button:has-text("In a window")').click();
    await V.waitForSelector('dialog[open] .vtab');
    assert.equal(await V.locator('dialog[open] button:has-text("everyone")').count(), 0);
    await V.keyboard.press('Escape');
    await sleep(80);
    if (await V.locator('.panel').count()) await shut(V);
  },
  'vote-show': async () => {
    await panel(O, () => btn(O, 'Voting and results', '.top').click());
    await O.locator('.rounds button:has-text("What to drink")').click();
    await btn(O, 'Show to everyone', '.panel').click();
    await O.locator('dialog[open] button:has-text("On the board")').click();
    await sees(V, "E.meta.show?.how === 'board'");
    await look(V, 200, (await el(V, voted, 'e.y')) + 90);
    await V.waitForSelector('.vb');
    await panel(A, () => btn(A, 'Voting and results', '.top').click());
    await A.locator('.rounds button:has-text("What to drink")').click();
    assert.deepEqual(
      (await names(A, '.panel')).filter((x) => /everyone|Delete this vote/.test(x)),
      [],
      'who only edits shows results only to oneself',
    );
    await shut(A);
    await btn(O, 'Hide for everyone', '.panel').click();
    await sees(V, '!E.meta.show');
  },
  'vote-delete': async () => {
    await panel(O, () => btn(O, 'Voting and results', '.top').click());
    await O.locator('.rounds button:has-text("What to drink")').click();
    await btn(O, 'Delete this vote', '.panel').click();
    await btn(O, 'Delete', 'dialog[open]').click();
    await sees(V, '!(E.meta.votes ?? []).length && !E.meta.vote');
    await shut(O);
  },
  wheel: async () => {
    await menu(O, 'Workshop', 'Picker wheel');
    await V.waitForSelector('.wheelbox');
    assert.ok(await st(V, 'E.meta.wheel.names.length >= 4'));
    await O.locator('.wheelbox button:has-text("Spin"), .wheelbox [aria-label="Spin"]').first().click();
    await sees(V, '!!E.meta.wheel.spin?.name');
    const [x, y] = [await st(V, 'E.meta.wheel.spin.name'), await st(C, 'E.meta.wheel.spin.name')];
    assert.equal(x, y);
    assert.equal(
      await V.locator('.wheelbox [aria-label="Spin"]:enabled, .wheelbox button:has-text("Spin"):enabled').count(),
      0,
    );
    assert.equal(
      await A.locator('.wheelbox [aria-label="Spin"]:enabled, .wheelbox button:has-text("Spin"):enabled').count(),
      0,
      'who only edits does not spin',
    );
    await st(O, "(E.cont(() => E.doc.getMap('meta').delete('wheel')), 1)");
    await V.waitForSelector('.wheelbox', { state: 'detached' });
  },
  'plan-write': async () => {
    await panel(O, () => menu(O, 'Workshop', 'Workshop plan'));
    for (const [i, t] of ['Opening', 'Ideas', 'The end'].entries()) {
      await btn(O, 'Add a step', '.panel').click();
      await O.locator('.panel [aria-label="Step name"]').nth(i).fill(t);
    }
    await sees(V, "E.meta.plan?.steps.map((s) => s.title).join() === 'Opening,Ideas,The end'");
    await O.locator('.panel [aria-label="Down"]').nth(1).click();
    await sees(V, "E.meta.plan.steps[1].title === 'The end'");
    await O.locator('.panel [aria-label="Remove step"]').nth(2).click();
    await sees(V, 'E.meta.plan.steps.length === 2');
  },
  'plan-run': async () => {
    await panel(O, () => menu(O, 'Workshop', 'Workshop plan'));
    await btn(O, 'Start the workshop', '.panel').click();
    await V.waitForSelector('.stepbar:has-text("Opening")');
    await A.waitForSelector('.stepbar:has-text("Opening")');
    assert.equal(await A.locator('.stepbar .next').count(), 0, 'who only edits does not lead');
    assert.equal(await A.locator('.top button[aria-label="Workshop"]').count(), 0);
    await st(
      A,
      "(E.planSet({ ...E.meta.plan, steps: [] }), E.planGo(1), E.cont(() => E.doc.getMap('meta').set('plan', { ...E.meta.plan, steps: [] })), 1)",
    );
    await sleep(200);
    assert.ok(
      await st(V, 'E.meta.plan.steps.length > 0 && E.meta.plan.at === 0'),
      'only who leads changes the steps, whatever is sent',
    );
    await O.locator('.stepbar .next').click();
    await V.waitForSelector('.stepbar:has-text("The end")');
    await shut(O);
  },
  'plan-see': async () => {
    await st(
      O,
      "(E.planSet({ steps: ['First', 'Second'].map((title, i) => ({ id: 'step' + i, title, min: 0, act: 'talk' })) }), E.planGo(0), 1)",
    );
    await V.waitForSelector('.stepbar:has-text("First")');
    assert.equal(await V.locator('.stepbar .next').count(), 0);
    await O.locator('.stepbar .next').click();
    await V.waitForSelector('.stepbar:has-text("Second")');
    await O.locator('.stepbar .next').click();
    await V.waitForSelector('.stepbar', { state: 'detached' });
    await sees(V, '!E.meta.plan.on');
    await st(O, "(E.cont(() => E.doc.getMap('meta').delete('plan')), 1)");
    await sees(V, '!E.meta.plan');
  },

  // agents, versions, access
  drafts: async () => {
    await agent('propose', 'Draft one');
    await K.waitForSelector('.dbar, .bars :text("Accept")');
    await sees(V, 'E.drafts().length === 1');
    for (const p of [V, A]) assert.equal(await p.locator('.bars button:has-text("Accept")').count(), 0);
    // a guest who edits does not decide about the work of an agent, also not by hand
    await sees(A, 'E.drafts().length === 1');
    for (const ok of [true, false]) {
      await st(A, `(E.decide(E.drafts()[0], ${ok}), 1)`).catch(() => {});
      await sleep(300);
      await sees(A, 'E.drafts().length === 1');
      assert.equal(await st(O, 'E.drafts().length'), 1);
    }
    assert.ok(!(await st(V, "E.all.some((e) => e.text === 'Draft one')")));
    await K.locator('.bars button:has-text("Accept")').click();
    await sees(V, "E.all.some((e) => e.text === 'Draft one')");
    await agent('propose', 'Draft two');
    await K.locator('.bars button:has-text("Reject")').click();
    await sees(V, "E.drafts().length === 0 && !E.all.some((e) => e.text === 'Draft two')");
  },
  'agent-undo': async () => {
    await agent('write', 'Straight in');
    await sees(V, "E.all.some((e) => e.text === 'Straight in')");
    await sees(A, "E.all.some((e) => e.text === 'Straight in')");
    await st(A, "(E.revert(E.changes.find((c) => c.note === 'Straight in')), 1)");
    await sleep(300);
    await sees(A, "E.changes.find((c) => c.note === 'Straight in').status === 'applied'");
    await panel(K, async () => {
      await K.locator('.top .btn.ai').click();
      await K.locator('.aitabs button:has-text("AI changes")').click();
    });
    await K.locator('.panel .li:has-text("Straight in") button:has-text("Undo all of it")').click();
    await sees(V, "!E.all.some((e) => e.text === 'Straight in')");
    await shut(K);
  },
  history: async () => {
    await put(A, [S('In the version')]);
    await A.locator('.top [aria-label="Board menu"]').click();
    assert.equal(
      await A.locator('.mi:has-text("Version history"), .mi:has-text("AI changes")').count(),
      0,
      'not for a guest',
    );
    await A.keyboard.press('Escape');
    await panel(K, () => menu(K, 'Board menu', 'Version history'));
    await btn(K, 'Save version', '.panel').click();
    await K.fill('dialog[open] input', 'Before the storm');
    await btn(K, 'Save', 'dialog[open]').click();
    await K.waitForSelector('.panel .li:has-text("Before the storm")');
    assert.equal(await K.locator('.panel .li button').count(), 0, 'going back is for those who lead');
    // a version that could not be saved: the button says so instead of doing nothing
    const full = (r: import('playwright').Route) =>
      r.request().method() === 'POST'
        ? r.fulfill({ status: 400, contentType: 'application/json', body: '{"error":"history_full"}' })
        : r.continue();
    await K.route('**/api/boards/*/history', full);
    await btn(K, 'Save version', '.panel').click();
    await K.fill('dialog[open] input', 'No room for this one');
    await btn(K, 'Save', 'dialog[open]').click();
    await K.waitForSelector('.toast:has-text("no room for more saved versions")');
    await K.unroute('**/api/boards/*/history', full);
    assert.equal(await K.locator('.panel .li:has-text("No room for this one")').count(), 0);
    await shut(K);
  },
  'history-back': async () => {
    const [a] = await put(O, [S('Back again')]);
    assert.equal((await call('POST', `/api/boards/${id}/history`, { label: 'Before the fall' }, olga.ck)).s, 200);
    await st(O, `(E.remove(['${a}']), 1)`);
    await sees(V, `!E.els.has('${a}')`);
    await panel(O, () => menu(O, 'Board menu', 'Version history'));
    await O.locator('.panel .li:has-text("Before the fall") button').click();
    await btn(O, 'Restore', 'dialog[open]').click();
    await sees(V, `E.els.has('${a}')`);
    await shut(O);
  },
  links: async () => {
    await btn(O, 'Share', '.top').click();
    await O.waitForSelector('dialog[open] input[type=checkbox]');
    await O.locator('dialog[open] .lrow:has-text("Link: View") input').click();
    await V.waitForSelector('.cover');
    await until(() => !rows("SELECT 1 FROM links WHERE board_id=? AND role='view'", id).length, 'off');
    await O.locator('dialog[open] .lrow:has-text("Link: View") input').click();
    await until(() => rows("SELECT 1 FROM links WHERE board_id=? AND role='view'", id).length, 'on');
    await O.keyboard.press('Escape');
    await V.context().close();
    V = await page(id, guest(id, 'view', 'Vera Looks').ck);
  },
  members: async () => {
    await btn(O, 'Share', '.top').click();
    await person(O, 'dialog[open]', 'nina@example.com', 'nina@example.com');
    await choose(O, 'dialog[open] form .sel', 'comment');
    await btn(O, 'Add', 'dialog[open]').click();
    await O.waitForSelector('dialog[open] .ppl li:has-text("Nina Newcomer")');
    const n = await page(id, nina.ck);
    assert.equal(await st(n, 'E.role'), 'comment');
    await choose(O, 'dialog[open] .ppl li:has-text("Nina Newcomer") .sel', 'edit');
    await until(() => st(n, "E.role === 'edit'"), 'more rights at once');
    await O.locator('dialog[open] [aria-label="Remove: Nina Newcomer"]').click();
    await n.waitForSelector('.cover');
    await n.context().close();
    await O.keyboard.press('Escape');
  },
  pass: async () => {
    await btn(O, 'Share', '.top').click();
    await O.locator('dialog[open] label:has-text("Password for the links") input').click();
    await O.fill('.lpass input', 'made up 1');
    await O.click('.lpass button:has-text("Set")');
    await O.waitForSelector('dialog[open] :text("The password is set")');
    await O.keyboard.press('Escape');
    const l = link(id, 'view'),
      c = await br.newContext({ locale: 'en-GB' }),
      p = await c.newPage();
    p.setDefaultTimeout(8000);
    await p.goto(`${B}/b/${id}#k=${l.token}`);
    await p.locator('.gate form input').first().fill('Pat Password');
    await p.fill('.gate [type="password"]', 'wrong one');
    await p.click('.gate form .btn');
    await p.waitForSelector('.gate .err');
    await p.fill('.gate [type="password"]', 'made up 1');
    await p.click('.gate form .btn');
    await p.waitForSelector('canvas');
    await c.close();
    await btn(O, 'Share', '.top').click();
    await O.locator('dialog[open] label:has-text("Password for the links") input').click();
    await until(() => rows('SELECT pass FROM boards WHERE id=?', id)[0].pass === null, 'off again');
    await O.keyboard.press('Escape');
  },
  door: async () => {
    await btn(O, 'Share', '.top').click();
    await O.locator('dialog[open] label:has-text("Waiting room") input').click();
    await until(() => rows('SELECT door FROM boards WHERE id=?', id)[0].door, 'on');
    await O.keyboard.press('Escape');
    const l = link(id, 'comment');
    const come = async (n: string) => {
      const c = await br.newContext({ locale: 'en-GB' }),
        p = await c.newPage();
      p.setDefaultTimeout(8000);
      await p.goto(`${B}/b/${id}#k=${l.token}`);
      await p.fill('.gate form input', n);
      await p.click('.gate form .btn');
      return p;
    };
    const a = await come('Wanda Waits');
    await O.locator('.door [aria-label="Let in: Wanda Waits"]').click();
    await a.waitForSelector('.board', { timeout: 15000 });
    assert.equal(await A.locator('.door').count(), 0, 'only for whoever manages the board');
    const b = await come('Bob Refused');
    await O.locator('.door [aria-label="Do not let in: Bob Refused"]').click();
    await until(() => rows('SELECT 1 FROM banned WHERE board_id=?', id).length, 'refused');
    await a.context().close();
    await b.context().close();
    sql('UPDATE boards SET door=0 WHERE id=?', id);
    sql('DELETE FROM banned WHERE board_id=?', id);
  },
  out: async () => {
    const g = await page(id, guest(id, 'edit', 'Rudy Rude').ck);
    await until(() => st(O, "E.peers().some((p) => p.name === 'Rudy Rude')"), 'here');
    await btn(O, /People on the board/, '.top').click();
    await O.locator('[aria-label="Remove: Rudy Rude"]').click();
    await btn(O, 'Remove', 'dialog[open]').click();
    await g.waitForSelector('.cover');
    await g.context().close();
    await btn(A, /People on the board/, '.top').click();
    assert.equal(await A.locator('.pop-b [aria-label^="Remove"]').count(), 0);
    await A.keyboard.press('Escape');
    await btn(O, 'Share', '.top').click();
    await btn(O, 'Unblock', 'dialog[open]').click();
    await until(() => !rows('SELECT 1 FROM banned WHERE board_id=?', id).length, 'unblocked');
    await O.keyboard.press('Escape');
    sql('UPDATE boards SET door=0 WHERE id=?', id);
  },
};
let slides: string[] = [],
  voted = '';
await check(
  'every button, window, key, tool and gesture in the source is in the table, and nothing in the table is gone',
  () => {
    assert.equal(ids.size, FNS.length, 'two lines with one name');
    const l = labels(),
      known = new Set(FNS.flatMap(words)),
      all = new Set(allTexts());
    assert.deepEqual(
      [...new Set(l.filter((x) => !known.has(x.en)).map((x) => `${x.file}:${x.line} ${x.en}`))],
      [],
      'words that no function in tests/who.ts has',
    );
    assert.deepEqual(
      [...known].filter((x) => !all.has(x)),
      [],
      'words that are gone from the source',
    );
    const where: Record<string, string> = {};
    for (const x of l) {
      const f = x.file
        .split('/')
        .pop()!
        .replace(/\.tsx?$/, '');
      where[x.en] = where[x.en] ? where[x.en] + ' ' + f : f;
    }
    assert.deepEqual(
      Object.fromEntries(Object.entries(where).filter(([, v]) => v.includes(' '))),
      TWICE,
      'a known word in a new place: is it the same function?',
    );
    assert.deepEqual(keysOf().sort(), Object.keys(KEYS).sort(), 'keys');
    assert.deepEqual(
      [...new Set([...src('src/client/board/engine.ts').matchAll(/\|\s*\{\s*k: '(\w+)'/g)].map((m) => m[1]))].sort(),
      Object.keys(GESTURES).sort(),
      'gestures',
    );
    assert.deepEqual(
      [
        ...src('src/client/board/engine.ts')
          .match(/export type Tool =\s*([^;]+);/)![1]
          .matchAll(/'(\w+)'/g),
      ]
        .map((m) => m[1])
        .sort(),
      Object.keys(TOOL_IDS).sort(),
      'tools',
    );
    for (const id of [...Object.values(KEYS), ...Object.values(GESTURES), ...Object.values(TOOL_IDS)])
      assert.ok(ids.has(id), id);
    for (const f of FNS) if (f.by === 'do' || f.by === 'see') assert.ok(f.id in DO, `${f.id} has no test`);
    for (const id of Object.keys(DO))
      assert.ok(
        FNS.some((f) => f.id === id && (f.by === 'do' || f.by === 'see')),
        `${id} is tested and not in the table`,
      );
    for (const f of FNS) for (const m of f.by.matchAll(/([\w-]+\.ts)/g)) src('tests/' + m[1]);
    return l.length;
  },
);
await check('docs/WHO-CAN-WHAT.md is up to date', () => {
  assert.equal(src('docs/WHO-CAN-WHAT.md'), doc(), 'run: npx tsx tests/who-doc.ts');
});

/** Puts everybody back on the plain board: nothing open, nothing selected, nothing running. */
async function tidy() {
  for (const p of [O, A, C, V]) {
    for (let i = 0; i < 4 && (await p.locator('dialog[open], .pop-b, .slides, .pdfv, .float').count()); i++) {
      await p.keyboard.press('Escape');
      await sleep(30);
    }
    if (await p.locator('.panel').count()) await shut(p).catch(() => {});
    await st(
      p,
      "(E.thread = null, E.pending = null, E.present !== null && E.slide(null), E.setTool('select'), E.select([]), 1)",
    ).catch(() => {});
  }
}
if (!ONLY?.includes('eyes'))
  for (const f of FNS)
    if (f.by === 'do' || f.by === 'see') {
      if (ONLY && !ONLY.includes(f.id)) continue;
      await check(`${f.id}: ${f.what}`, async () => {
        try {
          await DO[f.id]!();
        } finally {
          await tidy();
        }
      });
    }
if (!ONLY)
  await check('everything is still there when the board is opened again, and the same for everybody', async () => {
    const all = (p: Page) =>
      st(
        p,
        'JSON.stringify([E.all.map((e) => ({ ...e })).sort((a, b) => (a.id < b.id ? -1 : 1)), E.threads.map((t) => [t.id, t.el, t.done, t.msgs.map((m) => m.text)]).sort(), E.meta.title, E.meta.bg])',
      );
    const was = await all(A);
    assert.equal(await all(O), was);
    await A.reload();
    await A.waitForFunction(() => (window as any).engine?.ready);
    assert.deepEqual(JSON.parse(await all(A)), JSON.parse(was));
    const n = await page(id, guest(id, 'view', 'Late Guest').ck);
    assert.deepEqual(JSON.parse(await all(n)), JSON.parse(was));
    assert.ok(JSON.parse(was)[0].length > 60);
    return JSON.parse(was)[0].length;
  });
// ---- 3. faults that were repaired. Each function gives true when the fault is back
const FAULTS: Record<string, [string, () => Promise<boolean>]> = {
  B1: [
    'a private note cannot be read through a copy',
    async () => {
      await menu(O, 'Workshop', 'Private writing');
      await sees(A, '!!E.meta.priv');
      const at = await free(O);
      const [i] = await added(A, 'sticky', async () => {
        await O.keyboard.press('n');
        await O.mouse.click(at.x, at.y);
        await O.keyboard.type('Nobody knows yet');
      });
      await close(O);
      await until(() => el(A, i, "e.text === 'Nobody knows yet' && E.masked(e)"), 'hidden from the other person');
      await pick(A, i);
      await A.keyboard.press('ControlOrMeta+d');
      await sleep(200);
      await pick(A, i);
      await A.keyboard.press('ControlOrMeta+c');
      await sleep(100);
      const board = await A.evaluate(() => navigator.clipboard.readText());
      await A.keyboard.press('ControlOrMeta+v');
      await sleep(200);
      if (board.includes('Nobody knows')) return true;
      const open = await st(A, "E.all.some((e) => e.text === 'Nobody knows yet' && !E.masked(e))");
      await btn(O, 'Reveal notes', '.top').click();
      return open;
    },
  ],
  B2: [
    'undoing an agent and going back to a version leave alone what the owner has locked',
    async () => {
      const mine = (i: string) => st(O, `(E.patch(['${i}'], { lock: 'owner' }), 1)`);
      await agent('write', 'Agent, then lock');
      await sees(A, "E.all.some((e) => e.text === 'Agent, then lock')");
      const i = await st(O, "E.all.find((e) => e.text === 'Agent, then lock').id");
      await mine(i);
      await until(() => el(A, i, "e.lock === 'owner'"), 'locked');
      await panel(K, async () => {
        await K.locator('.top .btn.ai').click();
        await K.locator('.aitabs button:has-text("AI changes")').click();
      });
      await K.locator('.panel .li:has-text("Agent, then lock") button:has-text("Undo all of it")').click();
      await sleep(300);
      const undone = !(await st(V, `E.els.has('${i}')`));
      await shut(K);
      const [a] = await put(O, [S('Before')]);
      assert.equal((await call('POST', `/api/boards/${id}/history`, { label: 'Lock' }, olga.ck)).s, 200);
      const v = (await call('GET', `/api/boards/${id}/history`, undefined, olga.ck)).j.find(
        (x: any) => x.label === 'Lock',
      ).id;
      await st(O, `(E.patch(['${a}'], { text: 'After', lock: 'owner' }), 1)`);
      await until(() => el(A, a, "e.lock === 'owner'"), 'locked');
      await sleep(200);
      assert.equal(
        (await call('POST', `/api/boards/${id}/history/${v}`, undefined, gE.ck)).s,
        403,
        'going back is for those who lead',
      );
      await sleep(300);
      const back = (await el(V, a, 'e.text')) === 'Before';
      assert.equal(undone, back, 'only a part of the fault is gone');
      return undone;
    },
  ],
  B4: [
    'no AI on the boards of the demo for the owner of the server',
    async () => {
      const h = await page(demoed, root.ck);
      const n = await h.getByRole('button', { name: 'AI', exact: true }).count();
      await h.keyboard.press('/');
      await sleep(200);
      const p = await h.locator('.panel').count();
      await h.context().close();
      return n + p > 0;
    },
  ],
  B5: [
    'a guest who presses / hears that AI is not for guests',
    async () => {
      await until(async () => !(await A.locator('.toast').count()), 'no old message', 20000);
      await A.keyboard.press('/');
      await sleep(200);
      return (await A.locator('.panel').count()) > 0 || !(await A.locator('.toast').count());
    },
  ],
  B8: [
    'a key that can do nothing says why',
    async () => {
      const [a] = await put(C, [S('Locked', { lock: true })]);
      for (const [p, k] of [
        [C, 'n'],
        [C, 'Delete'],
        [A, 'Delete'],
        [A, 'ArrowRight'],
      ] as const) {
        await until(async () => !(await p.locator('.toast').count()), 'no old message', 20000);
        await pick(p, a);
        await p.keyboard.press(k);
        await sleep(150);
        if (!(await p.locator('.toast').count())) return true;
      }
      return false;
    },
  ],
  B11: [
    'ending the talk ends an invitation nobody has used',
    async () => {
      const r = await call('POST', `/api/boards/${id}/talk/invite`, { level: 'write', name: 'Late' }, olga.ck);
      assert.equal(r.s, 200);
      assert.equal((await call('POST', `/api/boards/${id}/talk/end`, {}, olga.ck)).s, 200);
      const x = await fetch(`${B}/api/v1/boards/${id}`, { headers: { authorization: 'Bearer ' + r.j.token } });
      return x.status === 200;
    },
  ],
};
if (!ONLY || ONLY.includes('faults'))
  for (const [k, [what, f]] of Object.entries(FAULTS))
    await check(`repaired: ${what}`, async () => {
      try {
        assert.equal(await f(), false, `${k} is back`);
      } finally {
        await tidy();
      }
    });
// ---- 4. two conditions that the other tests do not have: no network, and a finger instead of a mouse
if (!ONLY || ONLY.includes('when')) {
  await check(
    'without a network: writing on the board goes on and reaches the others later; comments, votes, hands and versions say that there is no connection',
    async () => {
      const host = async (on: boolean) => {
        assert.equal((await call('POST', `/api/boards/${id}/host`, { id: gE.id, on }, olga.ck)).s, 200);
        await until(() => st(A, `E.role === '${on ? 'owner' : 'edit'}'`), 'the role changes at once');
      };
      await host(true); /* a vote is started by somebody who leads */
      const [a] = await put(A, [S('Before the tunnel')]);
      const c = A.context(),
        said = async (n: string, f: () => Promise<any>) => {
          await until(async () => !(await A.locator('.toast').count()), 'no old message', 20000);
          await f();
          await A.waitForSelector('.toast:has-text("No connection to the server")').catch(() =>
            assert.fail(n + ': nothing is said'),
          );
        };
      await c.setOffline(true);
      await st(A, '(E.net.ws.close(), 1)').catch(() => {});
      await A.waitForSelector('.top:has-text("Offline, reconnecting")', { timeout: 15000 });
      await bar(A, [a], 'Colour', 'green');
      await A.keyboard.press('Escape');
      await close(A);
      assert.equal(await el(O, a, 'e.color'), 'yellow');
      await said('a comment', async () => {
        await pick(A, a);
        await A.keyboard.press('c');
        await A.fill('.tbox textarea', 'Lost?');
        await A.keyboard.press('Enter');
      });
      assert.equal(await A.locator('.tbox textarea').inputValue(), 'Lost?', 'the words stay');
      await close(A);
      await said('a hand', () => btn(A, 'Raise your hand', '.top').click());
      await said('a vote', async () => {
        await panel(A, () => btn(A, 'Voting and results', '.top').click());
        await btn(A, 'Start the vote', '.panel').click();
      });
      await shut(A);
      await said('versions', () => menu(A, 'Board menu', 'Version history'));
      await shut(A);
      await c.setOffline(false);
      await until(() => el(O, a, "e.color === 'green'"), 'the change arrives', 20000);
      await until(async () => !(await A.locator('.top:has-text("Offline")').count()), 'online');
      await host(false);
      await until(
        async () => !(await A.locator('.top button[aria-label="Workshop"]').count()),
        'the Workshop menu goes away with the role',
      );
    },
  );
  await check(
    'with a finger: a note is placed, selected, moved, commented and voted on; whoever looks moves only the view',
    async () => {
      const P = await page(id, guest(id, 'edit', 'Paula Phone').ck, true),
        Q = await page(id, guest(id, 'comment', 'Quinn Phone').ck, true),
        R = await page(id, guest(id, 'view', 'Ray Phone').ck, true);
      const [a] = await put(A, [S('Under a finger')]);
      const y = (await el(A, a, 'e.y')) + 90;
      for (const p of [P, Q, R]) {
        await until(() => st(p, `E.els.has('${a}')`), 'the note');
        await look(p, 90, y);
      }
      const finger = async (p: Page, from: { x: number; y: number }, dx: number, dy: number) => {
        const s = await p.context().newCDPSession(p),
          at = (t: string, l: any[]) => s.send('Input.dispatchTouchEvent', { type: t as any, touchPoints: l });
        await at('touchStart', [from]);
        for (let i = 1; i <= 6; i++) {
          await at('touchMove', [{ x: from.x + (dx * i) / 6, y: from.y + (dy * i) / 6 }]);
          await sleep(20);
        }
        await at('touchEnd', []);
        await s.detach();
      };
      let x = await el(O, a, 'e.x');
      const c = await on(P, a);
      await P.touchscreen.tap(c.x, c.y);
      await until(() => st(P, `E.sel.has('${a}')`), 'selected by a tap');
      await sleep(350);
      await finger(P, c, 0, 120);
      await until(async () => (await el(O, a, 'e.y')) > y - 90 + 60, 'moved by a finger');
      await sleep(300);
      x = await el(O, a, 'e.y');
      await look(R, 90, x + 90);
      const v = await st(R, 'E.cam.y');
      await finger(R, await on(R, a), 0, 100);
      await sleep(200);
      assert.equal(await el(O, a, 'e.y'), x, 'not by whoever looks');
      assert.ok(Math.abs((await st(R, 'E.cam.y')) - v) > 50, 'the view moves');
      await look(P, 90, x + 700);
      await P.locator('.rail button[aria-label="Sticky note"]').tap();
      await added(O, 'sticky', () => P.touchscreen.tap(200, 380));
      await until(
        () => P.evaluate(() => document.activeElement?.getAttribute('role') === 'textbox'),
        'the new note is ready to type in',
      );
      await P.keyboard.press('Escape');
      await until(() => st(P, '!E.editing'), 'closed');
      await P.bringToFront();
      await until(() => P.evaluate(() => !document.querySelector('.te')), 'the old editor is gone');
      /* an iPhone opens its keyboard only while the tap is being handled, so the editor is drawn at once */ const kid =
        await P.evaluate(() => {
          const E = (window as any).engine,
            l = [...E.sel][0];
          E.edit(l);
          return [l, document.activeElement?.getAttribute('role')];
        });
      assert.equal(kid[1], 'textbox', 'the editor has the keyboard at once');
      await P.keyboard.type('Hi');
      await until(async () => String(await el(O, kid[0]!, 'e.text')).endsWith('Hi'), 'typed on a phone');
      await P.keyboard.press('Escape');
      // far away a note is smaller than the reach of a finger around its handles: a drag still moves it and does not resize it
      const w = await el(O, a, 'e.w'),
        z = await st(P, 'E.cam.z');
      await st(P, `(E.select([]), E.setCam(${await el(O, a, 'e.x')} - 1000, ${x} - 1500, 0.17), 1)`);
      await sleep(200);
      const m = await on(P, a);
      await P.touchscreen.tap(m.x, m.y);
      await until(() => st(P, `E.sel.has('${a}')`), 'a small note selected');
      await sleep(350);
      await finger(P, m, 0, -40);
      await until(async () => (await el(O, a, 'e.y')) < x - 100, 'a small note moved by a finger');
      await sleep(300);
      assert.equal(await el(O, a, 'e.w'), w, 'and not resized');
      await st(P, `(E.select([]), E.setCam(E.cam.x, E.cam.y, ${z}), 1)`);
      x = await el(O, a, 'e.y');
      await look(Q, 90, x + 90);
      const q = await on(Q, a);
      await Q.touchscreen.tap(q.x, q.y);
      await Q.locator('.ctx [aria-label^="Comment"]').tap();
      await Q.fill('.tbox textarea', 'From a phone');
      await Q.locator('.tbox [aria-label="Send"], .tbox button:has-text("Send")').first().tap();
      await sees(O, `E.threads.some((t) => t.el === '${a}' && t.msgs[0].text === 'From a phone')`);
      await sees(Q, '!E.pending && !!E.thread');
      await close(Q);
      await st(O, "(E.startVote({ per: 2, title: 'By phone', notes: true }), 1)");
      await sees(Q, 'E.meta.vote?.on');
      await look(Q, 90, x + 90);
      await Q.locator('.vb.act [aria-label="Give a vote"]').first().tap();
      await sees(O, 'E.meta.vote.cast === 1');
      await st(O, '(E.stopVote(), 1)');
      await sees(Q, '!E.meta.vote?.on');
      for (const p of [P, Q, R]) await p.context().close();
    },
  );
}
await check('nothing broke on the way', () => {
  assert.deepEqual([...new Set(errs)], []);
  assert.equal(W.o.log.replace(/.*(ExperimentalWarning|--trace-warnings).*/g, '').trim(), '');
});
await br.close();
W.srv.kill();
console.log(bad.length ? `\n${bad.length} BAD: ${bad.join(' | ')}` : '\nall ok');
process.exit(bad.length ? 1 : 0);
