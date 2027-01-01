// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Forty people open the link at the same moment, on a large board full of photos, through a way in that refuses what is above 200 requests (tests/load/narrow.ts). Everybody gets in, nobody who works is thrown out, and when the way breaks the whole room comes back. Then, in a real browser: a refused request is asked again, and nobody sees an error for it.
 * The measurements for more people and slower lines: tests/load/entry.ts. */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { clientCode, everybody, fullBoard } from './load/entry';
import { Srv, sleep } from './load/lib';
import { portOf } from './ports';

const ok = (s: string) => console.log('  ok  ' + s),
  dir = mkdtempSync(path.join(tmpdir(), 'kb-in-')),
  s = new Srv(portOf(import.meta.url));
try {
  await s.start();
  await s.setup();
  const b = await fullBoard(s, { teams: 16, photos: 30, mb: 2 });
  const r = await everybody(s, b, await clientCode(dir), {
    port: 0,
    people: 40,
    mbit: 50,
    rtt: 60,
    cap: 200,
    sockets: true,
    spread: 1,
    large: 6,
    secs: 90,
    short: true,
  });
  console.log('      ' + JSON.stringify(r));
  assert.equal(r.board.n, 40, 'everybody has the board');
  assert.equal(r.emptyPage + r.errorPage + r.deadEnd, 0, 'nobody meets an empty page or an error');
  ok(`forty people at once are in after ${r.board.last} s`);
  assert.equal(r.seenPics.n, 40, 'everybody sees something of every picture');
  assert.equal(r.badPics, 0, 'no picture says that it could not be loaded');
  ok(`and see all pictures after ${r.seenPics.last} s, at least as small copies`);
  assert.ok(r.most <= 190, `there is always room for the next one: at most ${r.most} requests at once`);
  assert.equal(r.refused.live ?? 0, 0, 'no live connection is refused');
  assert.equal(r.dropped, 0, 'nobody is thrown out');
  ok(`at most ${r.most} requests at once, and nobody loses the connection`);
  assert.equal(r.back.n, 40, 'everybody comes back after the way broke');
  ok(`when the way breaks for all of them, the last one is back after ${(r.back.last! / 1000).toFixed(1)} s`);

  // ---- a real browser, and a way in that refuses the first requests of every kind
  const br = await chromium.launch({
    executablePath: process.env.CHROME || '/usr/bin/google-chrome',
    args: ['--no-sandbox'],
  });
  try {
    const p = await (await br.newContext({ locale: 'en-US' })).newPage();
    const left: Record<string, number> = { program: 2, api: 3, picture: 6 };
    await p.route('**/*', async (q) => {
      const u = new URL(q.request().url()).pathname,
        k = /^\/assets\/index-.*\.js$/.test(u)
          ? 'program'
          : u.startsWith('/api/')
            ? 'api'
            : u.startsWith('/f/')
              ? 'picture'
              : '';
      if (!k || !left[k]) return q.continue();
      left[k]--;
      await q.fulfill({ status: 429, contentType: 'text/plain', body: 'error code: 429' });
    });
    let pictures = 0;
    p.on('response', (q) => {
      if (/\/f\/.*\.s\.jpg$/.test(q.url()) && q.status() === 200) pictures++;
    });
    await p.goto(`${s.B}/b/${b.id}#k=${b.key}`);
    await p.fill('.form input', 'Ola', { timeout: 30000 });
    await p.click('.form .btn');
    await p.waitForSelector('.rail', { timeout: 30000 });
    assert.equal(await p.locator('.err').count(), 0);
    for (let i = 0; i < 300 && pictures < 31; i++) await sleep(100);
    assert.equal(pictures, 31, 'every picture came in the end');
    assert.deepEqual(left, { program: 0, api: 0, picture: 0 }, 'the first requests of every kind were refused');
    ok('a browser that is refused at every step gets in by itself, without an error on the screen');
  } finally {
    await br.close();
  }
} finally {
  await s.end();
  rmSync(dir, { recursive: true, force: true });
}
console.log('\nentry: all good');
process.exit(0);
