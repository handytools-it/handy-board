// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Made-up guests on a board somewhere else, through its real address: a tunnel to somebody's computer, or a server. Everybody opens the page within SPREAD seconds, comes in, and then writes and moves notes at once, as in a workshop.
 * LINK='https://…/b/ID#k=KEY' STEPS=5,10,20 SECS=40 ACTIVE=1 (share of people who write) BUSY=2 SPREAD=10 (seconds in which everybody clicks the link) PHOTO=3 (MB, 0: none) OUT=file.json npx tsx tests/load/far.ts
 * Only on boards of one's own: it fills the board with made-up notes. */
import { fork } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';
import { load, sleep, stat } from './lib';
const link = process.env.LINK;
if (!link) {
  console.error("LINK='https://…/b/ID#k=KEY'");
  process.exit(1);
}
const u = new URL(link),
  base = u.origin,
  id = u.pathname.split('/b/')[1],
  key = (u.hash || u.search).slice(1).split('k=')[1];
const steps = (process.env.STEPS ?? '5,10,20').split(',').map(Number),
  secs = +(process.env.SECS ?? 40),
  share = +(process.env.ACTIVE ?? 1),
  busy = +(process.env.BUSY ?? 2),
  photo = +(process.env.PHOTO ?? 3),
  spread = +(process.env.SPREAD ?? 10);
const H = { 'X-Pinggy-No-Screen': '1', 'accept-encoding': 'br' };
const get = async (p: string, h: Record<string, string> = {}) => {
  const r = await fetch(base + p, { headers: { ...H, ...h } });
  const b = await r.arrayBuffer();
  if (!r.ok) throw new Error(p.slice(0, 40) + ' ' + r.status);
  return b;
};
const html = new TextDecoder().decode(await get('/b/' + id));
const parts = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
const out: any[] = [];
let no = 0;
/** a picture that nothing can make smaller */
const noise = (mb: number) => {
  const w = 1000,
    h = Math.round((mb * 1e6) / 3001),
    raw = randomBytes(h * (w * 3 + 1));
  for (let y = 0; y < h; y++) raw[y * (w * 3 + 1)] = 0;
  const part = (t: string, d: Buffer) => {
      const b = Buffer.concat([Buffer.from(t), d]),
        l = Buffer.alloc(4),
        c = Buffer.alloc(4);
      l.writeUInt32BE(d.length);
      c.writeUInt32BE(crc32(b) >>> 0);
      return Buffer.concat([l, b, c]);
    },
    head = Buffer.alloc(13);
  head.writeUInt32BE(w);
  head.writeUInt32BE(h, 4);
  head[8] = 8;
  head[9] = 2;
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    part('IHDR', head),
    part('IDAT', deflateSync(raw, { level: 0 })),
    part('IEND', Buffer.alloc(0)),
  ]);
};
const rtt = async () => {
  const l: number[] = [];
  for (let i = 0; i < 15; i++) {
    const t = performance.now();
    await get('/api/health');
    l.push(performance.now() - t);
    await sleep(60);
  }
  return stat(l);
};
for (const n of steps) {
  const idle = await rtt();
  const bad: string[] = [],
    page: number[] = [];
  // people click a link within some seconds of each other; a browser asks for six files at a time, and a page that did not load whole is asked for again, as public/look.js does
  let again = 0;
  const six = async (l: string[]) => {
    const q = [...l];
    await Promise.all(
      Array.from({ length: 6 }, async () => {
        for (let p = q.shift(); p; p = q.shift()) await get(p);
      }),
    );
  };
  const cks = (
    await Promise.all(
      Array.from({ length: n }, async (_x, i) => {
        const me = no++;
        await sleep((spread * 1000 * i) / n);
        const t = performance.now();
        for (let go = 0; ; go++)
          try {
            await get('/b/' + id);
            await six(parts);
            const r = await fetch(`${base}/api/boards/${id}/enter`, {
              method: 'POST',
              headers: { ...H, 'content-type': 'application/json' },
              body: JSON.stringify({ key, name: 'Osoba ' + (me % 200) }),
            });
            if (!r.ok) throw new Error('enter ' + r.status);
            await r.arrayBuffer();
            page.push(performance.now() - t);
            return {
              me,
              ck: r.headers
                .getSetCookie()
                .map((c) => c.split(';')[0])
                .join('; '),
            };
          } catch (e) {
            again++;
            if (go >= 3) {
              bad.push(String((e as any).cause?.code ?? (e as Error).message));
              return null;
            }
            await sleep(1500 * (go + 1));
          }
      }),
    )
  ).filter((x) => !!x);
  const K = Math.min(4, Math.ceil(n / 25));
  const kids = Array.from({ length: K }, () => fork('tests/load/firm-client.ts', [], { execArgv: process.execArgv }));
  const say = (k: any, m: any) =>
    new Promise<any>((ok) => {
      k.once('message', ok);
      k.send(m);
    });
  const people = cks.map((c, i) => ({
    base,
    port: 0,
    id,
    ck: c.ck,
    n: c.me + 1000,
    active: i < n * share,
    busy,
    own: i < n * share ? ['x'] : undefined,
  }));
  await Promise.all(kids.map((k, i) => say(k, { mode: 'new', people: people.filter((_, j) => j % K === i) })));
  const sync = (await Promise.all(kids.map((k) => say(k, { enter: 1, all: 1 })))).flatMap((x) => x.sync as number[]);
  await sleep(1500);
  await Promise.all(kids.map((k) => say(k, { go: 1 })));
  await sleep(secs * 500);
  // in the middle of the work somebody puts a photo on the board and everybody's browser fetches it
  let photoS: number | null = null;
  if (photo && cks.length)
    try {
      const f = noise(photo);
      const t = performance.now();
      const r = await fetch(`${base}/api/boards/${id}/files`, {
        method: 'POST',
        headers: { ...H, cookie: cks[0].ck, 'content-type': 'image/png' },
        body: f,
      });
      const j: any = await r.json();
      if (!r.ok) throw new Error('photo ' + r.status + JSON.stringify(j));
      const src = j.src ?? j.url;
      await Promise.all(cks.map((c) => get(src, { cookie: c.ck })));
      photoS = +((performance.now() - t) / 1000).toFixed(1);
    } catch (e) {
      bad.push((e as Error).message);
    }
  await sleep(secs * 500);
  const res = await Promise.all(kids.map((k) => say(k, { stop: 1 })));
  kids.forEach((k) => k.kill());
  const all = secs + (photoS ?? 0);
  const row = {
    people: n,
    inside: sync.filter((x) => x >= 0).length,
    dropped: res.reduce((a, x) => a + x.closed, 0),
    pageMs: stat(page),
    boardMs: stat(sync).p95,
    idleRttMs: idle.p50,
    changeMs: stat(res.flatMap((x) => x.lag)),
    photoS,
    pageAgain: again,
    mbitDown: +((res.reduce((a, x) => a + x.bytes, 0) * 8) / 1e6 / all).toFixed(2),
    msgs: Math.round(res.reduce((a, x) => a + x.msgs, 0) / all),
    errors: bad.slice(0, 3),
  };
  out.push(row);
  console.log(JSON.stringify(row));
  await sleep(2500);
}
if (process.env.OUT)
  writeFileSync(
    process.env.OUT,
    JSON.stringify(
      {
        at: new Date().toISOString(),
        host: base.replace(/\d+-\d+-\d+-\d+/, 'IP'),
        busy,
        share,
        photo,
        load: load(),
        rows: out,
      },
      null,
      1,
    ),
  );
process.exit(0);
