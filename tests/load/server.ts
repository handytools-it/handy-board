// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** How many people a server holds. The server is somewhere else, EMPTY and only for this check: a temporary container with SETUP_TOKEN=t, reached at a port of this computer (ssh -L). Every guest says another address, so the container has to run with TRUST_PROXY=true.
 * PORT=3055 STEPS=1x200,1x400,20x20,40x20 (boards x people) SECS=40 ACTIVE=0.35 (share of people who write and move) npx tsx tests/load/server.ts */
import { fork } from 'node:child_process';
import { piBoard } from './pi';
import { load, sleep, Srv, stat } from './lib';
const port = +(process.env.PORT ?? 3055),
  secs = +(process.env.SECS ?? 40),
  share = +(process.env.ACTIVE ?? 0.35),
  busy = +(process.env.BUSY ?? 1),
  steps = (process.env.STEPS ?? '1x200,1x400,20x20,40x20').split(',').map((x) => x.split('x').map(Number));
const s = new Srv(port);
await s.setup();
let n = 0;
for (const [boards, people] of steps) {
  const all: any[] = [];
  for (let b = 0; b < boards; b++) {
    const els = piBoard(2, 1, b + 1).els.slice(0, 200),
      B = await (async () => {
        for (;;)
          try {
            return await s.board(els);
          } catch (e) {
            if (!String(e).includes('slow_down')) throw e;
            await sleep(5000);
          }
      })(),
      notes = els.filter((e) => e.t === 'sticky').map((e) => e.id);
    for (let i = 0; i < people; i++) {
      const active = i < people * share;
      const r = await fetch(`${s.B}/api/boards/${B.id}/enter`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': `10.${(n >> 16) & 255}.${(n >> 8) & 255}.${n & 255}`,
        },
        body: JSON.stringify({ key: B.key, name: 'Osoba ' + n }),
      });
      if (!r.ok) throw new Error('enter ' + r.status);
      await r.arrayBuffer();
      all.push({
        port,
        id: B.id,
        ck: r.headers
          .getSetCookie()
          .map((c) => c.split(';')[0])
          .join('; '),
        n: n++,
        active,
        busy,
        own: active ? notes.slice(i * 5, i * 5 + 5) : undefined,
      });
    }
  }
  const K = 6,
    kids = Array.from({ length: K }, () => fork('tests/load/firm-client.ts', [], { execArgv: process.execArgv })),
    say = (k: any, m: any) =>
      new Promise<any>((ok) => {
        k.once('message', ok);
        k.send(m);
      });
  await Promise.all(kids.map((k, i) => say(k, { mode: 'new', people: all.filter((_, j) => j % K === i) })));
  console.log(`#go ${boards}x${people} ${Math.round(Date.now() / 1000)}`);
  const sync = (await Promise.all(kids.map((k) => say(k, { enter: 1, all: 1 })))).flatMap((x) => x.sync as number[]);
  await sleep(2000);
  await Promise.all(kids.map((k) => say(k, { go: 1 })));
  await sleep(6000);
  const http: number[] = [];
  const end = Date.now() + secs * 1000;
  console.log(`#work ${Math.round(Date.now() / 1000)}`);
  while (Date.now() < end) {
    const t = performance.now();
    await (await fetch(s.B + '/api/health')).text();
    http.push(performance.now() - t);
    await sleep(100);
  }
  console.log(`#end ${Math.round(Date.now() / 1000)}`);
  const res = await Promise.all(kids.map((k) => say(k, { stop: 1 })));
  kids.forEach((k) => k.kill());
  console.log(
    JSON.stringify({
      boards,
      people: all.length,
      onOne: people,
      inside: sync.filter((x) => x >= 0).length,
      dropped: res.reduce((a, x) => a + x.closed, 0),
      enterMs: stat(sync),
      changeMs: stat(res.flatMap((x) => x.lag)),
      healthMs: stat(http),
      mbitDown: +((res.reduce((a, x) => a + x.bytes, 0) * 8) / 1e6 / (secs + 6)).toFixed(1),
      load: load(),
    }),
  );
  await sleep(5000);
}
process.exit(0);
