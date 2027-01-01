// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Two people change one thing without seeing each other, or one after the other: nobody's work goes away. Also cutting a frame, a PDF while the host looks under the covers, and the plan of a running workshop. */
import { chromium, type Page } from 'playwright';
import assert from 'node:assert/strict';
import { Srv, sleep } from './load/lib';
import { portOf } from './ports';

const s = new Srv(portOf(import.meta.url));
const ok = (t: string) => console.log('  ok  ' + t);
const note = (id: string, x: number, y: number, text: string, more: object = {}) => ({
  id,
  t: 'sticky',
  x,
  y,
  w: 180,
  h: 180,
  z: 5,
  text,
  ...more,
});
await s.start();
const br = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome',
  args: ['--no-sandbox'],
});
const errs: string[] = [];
/** Runs an expression with the engine of the page as E. */
const on = (p: Page, f: string) => p.evaluate(`(()=>{const E=window.engine;return ${f}})()`) as Promise<any>;
const until = async (f: () => Promise<unknown>, what: string) => {
  for (let i = 0; i < 150; i++) {
    if (await f().catch(() => false)) return;
    await sleep(100);
  }
  assert.fail('waited for: ' + what);
};
const open = async (id: string) => {
  const c = await br.newContext({ locale: 'en-US', viewport: { width: 1300, height: 900 } });
  const [name, value] = s.own.split('; ')[0].split(/=(.*)/);
  await c.addCookies([{ name, value, url: s.B }]);
  const p = await c.newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(`${s.B}/b/${id}#debug`);
  await until(() => on(p, 'E.net.synced'), 'the board');
  await sleep(300);
  return p;
};
const set = (p: Page, id: string, patch: object) =>
  on(p, `(E.patch([${JSON.stringify(id)}],${JSON.stringify(patch)}),1)`);
const el = (p: Page, id: string) => on(p, `E.els.get(${JSON.stringify(id)})`);
const away = async (p: Page) => {
  await p.context().setOffline(true);
  await on(p, '(E.net.ws.close(),1)');
  await until(() => on(p, 'E.net.status === "wait"'), 'offline');
};
const back = async (p: Page, ...all: Page[]) => {
  await p.context().setOffline(false);
  await until(() => on(p, 'E.net.status === "on" && !E.net.owes'), 'online again');
  await sleep(700);
  const look = '(JSON.stringify([...E.els.values()].sort((a,b)=>a.id<b.id?-1:1)))';
  for (const o of all) assert.equal(await on(o, look), await on(p, look), 'both see the same');
};
try {
  await s.setup();
  const b = await s.board([
    { id: 'doc', t: 'doc', x: 0, y: 0, w: 500, h: 400, z: 1, text: 'Start\n\nEnd' },
    {
      id: 'tab',
      t: 'table',
      x: 600,
      y: 0,
      w: 500,
      h: 300,
      z: 1,
      cells: [
        ['a', 'b'],
        ['c', 'd'],
      ],
    },
    {
      id: 'grow',
      t: 'table',
      x: 600,
      y: 400,
      w: 500,
      h: 300,
      z: 1,
      cells: [
        ['a', 'b'],
        ['c', 'd'],
      ],
    },
    note('new', 0, 500, 'Buy milk'),
    note('same', 300, 500, 'Same'),
  ] as any);
  const A = await open(b.id),
    B = await open(b.id);

  await set(A, 'doc', { text: 'Start\n\nEnd of it' });
  await until(async () => (await el(B, 'doc')).text.endsWith('of it'), 'the first change');
  await on(A, "(E.edit('doc'),1)");
  await sleep(400);
  await away(A);
  await A.keyboard.type(' from A');
  await set(B, 'doc', { text: 'FROM B\n\n' + (await el(B, 'doc')).text });
  await sleep(500);
  await back(A, B);
  assert.equal((await el(B, 'doc')).text, 'FROM B\n\nStart\n\nEnd of it from A');
  await A.keyboard.type('!');
  await A.keyboard.type('?');
  await until(async () => (await el(B, 'doc')).text === 'FROM B\n\nStart\n\nEnd of it from A!?', 'both changes');
  await A.keyboard.press('Escape');
  ok('a document: the next key after a break in the network leaves what somebody else wrote');

  await on(A, "(E.edit('tab',[0,0]),1)");
  await sleep(400);
  await away(A);
  await A.keyboard.type('A');
  await A.keyboard.press('Escape');
  await set(A, 'new', { text: 'Buy milk and bread' });
  await set(A, 'grow', {
    cells: [
      ['a', 'b A'],
      ['c', 'd'],
    ],
  });
  await set(A, 'same', { text: 'Same, done by A' });
  const mine = (await el(A, 'tab')).cells[0][0];
  await set(B, 'tab', {
    cells: [
      ['a', 'b'],
      ['c', 'd from B'],
    ],
  });
  await set(B, 'new', { text: 'Please: Buy milk' });
  await set(B, 'grow', {
    cells: [
      ['a', 'b'],
      ['c', 'd'],
      ['row', 'of B'],
    ],
  });
  await sleep(500);
  await back(A, B);
  assert.deepEqual((await el(B, 'tab')).cells, [
    [mine, 'b'],
    ['c', 'd from B'],
  ]);
  assert.match(mine, /A/);
  assert.deepEqual((await el(B, 'grow')).cells, [
    ['a', 'b A'],
    ['c', 'd'],
    ['row', 'of B'],
  ]);
  assert.equal((await el(B, 'new')).text, 'Please: Buy milk and bread');
  assert.equal((await el(B, 'same')).text, 'Same, done by A');
  ok('a table and a note changed by two people without seeing each other: both changes stay');

  // cut off while typing: nothing comes twice
  await on(A, "(E.edit('tab',[1,0]),1)");
  await sleep(400);
  await A.keyboard.type('one two three ', { delay: 15 });
  await away(A);
  await A.keyboard.type('four five', { delay: 15 });
  await back(A, B);
  await A.keyboard.press('Escape');
  await sleep(500);
  assert.match((await el(B, 'tab')).cells[1][0], /^c? ?one two three four fivec?$/);
  ok('a break in the middle of typing into a table: no word is lost and none comes twice');

  // an agent changes, a person goes on from there, then the change of the agent is undone
  {
    const c = await s.board([note('n', 0, 0, 'Plan'), note('m', 300, 0, 'Two')]);
    const tok = (await s.req('/tokens', { name: 'Robot', level: 'write' })).b.token;
    const api = async (m: string, p: string, body: object) =>
      (await (
        await fetch(`${s.B}/api/v1/boards/${c.id}/elements${p}`, {
          method: m,
          headers: { authorization: 'Bearer ' + tok, 'content-type': 'application/json' },
          body: JSON.stringify(body),
        })
      ).json()) as any;
    await api('PATCH', '', {
      elements: [
        { id: 'n', text: 'Plan of the meeting' },
        { id: 'm', color: 'blue' },
      ],
    });
    await api('POST', '', {
      elements: [
        { type: 'sticky', text: 'kept' },
        { type: 'sticky', text: 'goes' },
      ],
    });
    const p = await open(c.id);
    const made = (t: string) => on(p, `[...E.els.values()].find(e=>e.text.startsWith(${JSON.stringify(t)}))?.id`);
    await set(p, 'n', { text: 'Plan of the meeting, agreed with the client' });
    await set(p, await made('kept'), { text: 'kept, with my words' });
    await set(p, await made('goes'), { x: 900 });
    await sleep(600);
    await on(p, "([...E.doc.getMap('changes').values()].sort((a,b)=>b.at-a.at).forEach((c)=>E.revert(c)),1)");
    await sleep(600);
    assert.equal((await el(p, 'n')).text, 'Plan, agreed with the client');
    assert.notEqual((await el(p, 'm')).color, '#A6CCF5');
    assert.ok(await made('kept'), 'somebody wrote in it, so it stays');
    assert.ok(!(await made('goes')), 'nobody wrote in it, so it goes');
    await p.context().close();
    ok('undoing the change of an agent leaves what people did after it');
  }

  {
    const c = await s.board([
      { id: 'f', t: 'frame', x: 0, y: 0, w: 800, h: 500, z: 0, text: 'Frame' },
      note('k', 100, 100, 'a'),
      note('l', 400, 100, 'b'),
      note('out', 1000, 100, 'c'),
    ] as any);
    const p = await open(c.id);
    assert.equal(await on(p, "(E.sel.clear(),E.sel.add('f'),JSON.parse(E.cut()).els.length)"), 3);
    await sleep(300);
    assert.deepEqual(await on(p, '[...E.els.keys()]'), ['out']);
    await on(p, '(E.undo.undo(),1)');
    await sleep(300);
    assert.equal(await on(p, 'E.els.size'), 4);
    ok('cutting a frame takes what lies on it along, and one undo brings all of it back');

    await on(p, "(E.hide(['f']),1)");
    await sleep(300);
    await on(p, '(E.toggleHidden(),1)');
    assert.ok(await on(p, "E.order.some(e=>e.id==='k')"), 'the host sees what is under the cover');
    assert.deepEqual(await on(p, 'E.outside().map(e=>e.id).sort()'), ['f', 'out']);
    ok('a PDF has no content of a covered frame, also while the host looks under the covers');

    const step = (id: string, act: string) => ({ id, title: id, min: 5, act });
    await on(
      p,
      `(E.planSet(${JSON.stringify({ steps: [step('Talk', 'talk'), step('Write', 'write'), step('Vote', 'vote')] })}),1)`,
    );
    await p.evaluate('window.engine.planGo(1)');
    await sleep(500);
    await p.click('button:has-text("Workshop")');
    await p.click('.mi:has-text("Workshop plan")');
    await p.waitForSelector('button[aria-label="Remove step"]');
    assert.equal(await on(p, 'E.planStep()?.id'), 'Write');
    await p.click('button[aria-label="Remove step"]');
    await until(() => on(p, 'E.meta.plan.steps.length === 2'), 'the step gone');
    assert.equal(await on(p, 'E.planStep()?.id'), 'Write');
    ok('deleting an earlier step of a running workshop leaves the running one running');
    await p.context().close();
  }
  assert.deepEqual(errs, []);
  console.log('\nAll good.');
} finally {
  await br.close();
  await s.end();
}
process.exit(0);
