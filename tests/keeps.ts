// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Work is not lost when the server dies, the disk is full or a program was not there to hear about it; and one agent does not keep the server busy for everybody else. */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Srv, editor, sleep } from './load/lib';
import { portOf } from './ports';

const PORT = portOf(import.meta.url),
  s = new Srv(PORT);
const ok = (t: string) => console.log('  ok  ' + t);
const until = async (f: () => unknown, what: string, ms = 20000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (await f()) return;
  assert.fail('waited for: ' + what);
};
const sql = <T>(f: (d: DatabaseSync) => T) => {
  const d = new DatabaseSync(path.join(s.data, 'board.db'));
  try {
    return f(d);
  } finally {
    d.close();
  }
};
const note = (i: number, x: number, y: number) => ({
  id: 'e' + i,
  t: 'sticky',
  x,
  y,
  w: 180,
  h: 180,
  z: i,
  text: 'note ' + i,
});
await s.start();
try {
  await s.setup();
  const tok = (await s.req('/tokens', { name: 'Robot', level: 'write' })).b.token;
  const v1 = async (m: string, p: string, body?: unknown) => {
    const r = await fetch(`${s.B}/api/v1/boards/${p}`, {
      method: m,
      headers: { authorization: 'Bearer ' + tok, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return (await r.json()) as any;
  };

  // one agent and a big board
  {
    const b = await s.board(Array.from({ length: 3000 }, (_, i) => note(i, (i % 60) * 200, Math.floor(i / 60) * 200)));
    await v1('GET', `${b.id}/elements`);
    const t = performance.now();
    const r = await v1('POST', `${b.id}/elements`, {
      elements: Array.from({ length: 300 }, (_, i) => ({ type: 'sticky', text: 'next ' + i, near: 'e' + i * 7 })),
    });
    const ms = performance.now() - t;
    assert.equal(r.elements?.length ?? r.ids?.length, 300);
    assert.ok(ms < 8000, `300 notes next to others on a board of 3000 took ${Math.round(ms)} ms`);
    ok(`an agent puts 300 notes next to others on a board of 3000 in ${Math.round(ms)} ms (it was a minute)`);
  }

  // a crash before a new board was written down for the first time
  {
    const b = await s.board([]);
    const c = (await v1('POST', `${b.id}/elements`, { elements: [{ type: 'sticky', text: 'x' }] })).cursor;
    await s.kill();
    await s.start();
    const now = (await v1('GET', `${b.id}/elements`)).elements.length,
      r = await v1('GET', `${b.id}/changes?since=${c}`);
    assert.ok(now === 1 || r.reset, 'a program has to hear that the board is not what it was told');
    ok('after a crash a program that follows a new board is told to read it again');
  }

  // what a program had not received when the server stopped
  {
    const got: any[] = [];
    let up = false;
    const ear = createServer((q, a) => {
      let t = '';
      q.on('data', (d) => (t += d));
      q.on('end', () => {
        if (up) got.push(JSON.parse(t));
        a.statusCode = up ? 200 : 500;
        a.end();
      });
    }).listen(portOf(import.meta.url, 1));
    const b = await s.board([]);
    const h = await s.req('/hooks', {
      url: `http://localhost:${portOf(import.meta.url, 1)}/h`,
      kind: 'changes',
      board_id: b.id,
    });
    assert.equal(h.s, 200, JSON.stringify(h.b));
    await v1('POST', `${b.id}/elements`, { elements: [{ type: 'sticky', text: 'before the restart' }] });
    await sleep(1500);
    await s.kill('SIGTERM');
    up = true;
    await s.start();
    await until(() => got.length, 'the message after the restart');
    assert.match(JSON.stringify(got), /before the restart/);
    await sleep(500);
    await s.kill('SIGTERM');
    const n = got.length;
    await s.start();
    await sleep(4500);
    assert.equal(got.length, n, 'what has arrived is not sent again');
    ear.close();
    ok('a change that a program had not received before a restart arrives after it, once');
  }

  // comments and a plan from a copy
  {
    const msgs = Array.from({ length: 501 }, (_, i) => ({ id: 'm' + i, by: 'Ola', uid: '', at: i + 1, text: 't' + i })),
      comments = [{ id: 'th', x: 0, y: 0, msgs }],
      plan = { steps: [{ id: 's', title: 'Talk', min: 5, act: 'talk' }] };
    for (const els of [[note(1, 0, 0)], []]) {
      const r = await s.req('/boards', { title: 'Copy', els, comments, plan });
      const e = await editor(PORT, r.b.id, s.own);
      const th = [...e.doc!.getMap<any>('threads').values()];
      assert.deepEqual(
        th.map((t) => t.msgs.length),
        [501],
      );
      assert.equal(e.doc!.getMap<any>('meta').get('plan')?.steps.length, 1);
      e.ws.close();
    }
    ok('a copy read back keeps a comment of 501 messages, and comments and the plan of a board without elements');
  }

  // the answers of a question while the disk is full. Last, because it waits until the server lets go of the board
  {
    const b = await s.board([
      { id: 'q', t: 'ask', x: 0, y: 0, w: 300, h: 200, z: 1, text: 'Which?', opts: ['a', 'b'] },
    ]);
    const g = await s.guest(b, 'Ola'),
      w = await editor(PORT, b.id, g);
    assert.equal((await s.req(`/boards/${b.id}/ask/q/start`)).s, 200);
    assert.equal((await s.req(`/boards/${b.id}/ask/q/answer`, { value: 0 }, g)).s, 200);
    const answers = () =>
      sql((d) => (d.prepare('SELECT count(*) n FROM ask_answers WHERE board_id=?').get(b.id) as any).n as number);
    await until(() => answers() === 1, 'the answer on the disk');
    sql((d) => d.exec("CREATE TRIGGER full_disk BEFORE UPDATE OF doc ON boards BEGIN SELECT RAISE(ABORT,'disk'); END"));
    await s.req(`/boards/${b.id}/ask/q/show`);
    w.ws.close();
    await sleep(75000);
    assert.equal(answers(), 1, 'the result is not on the disk, so the answers stay');
    await s.kill();
    sql((d) => d.exec('DROP TRIGGER full_disk'));
    await s.start();
    await s.req(`/boards/${b.id}/ask/q/show`);
    const e = (await v1('GET', `${b.id}/elements`)).elements[0];
    assert.equal(e.state, 'done');
    assert.equal(e.answers, 1);
    ok('a full disk, everybody gone and a crash: the answers to a question are still there');
  }
  assert.ok(!/TypeError|ReferenceError/.test(s.log), s.log);
  console.log('\nAll good.');
} finally {
  await s.end();
}
process.exit(0);
