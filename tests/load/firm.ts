// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** A made-up company on one server at its morning peak, with or without a planning event of 200 people on one board.
 * EVEN=20x10 instead of a company: that many boards with that many people each (the demo with every place taken).
 * MODEL=100|500|2000 accounts, PI=people on the planning board (0 = none), PIDOC=tests/load/out/x.bin, MODE=live|rare, BUSY=1|3, SECS=40, PORT=4320, NODEARGS="--max-old-space-size=…" */
import { fork } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { Srv, Probe, stat, sleep, load, readFileSync, Y } from './lib';
import { piBoard, rng } from './pi';

const model = +(process.env.MODEL ?? 500),
  PI = +(process.env.PI ?? 0),
  mode = process.env.MODE ?? 'live',
  busy = +(process.env.BUSY ?? 1),
  secs = +(process.env.SECS ?? 40),
  port = +(process.env.PORT ?? 4320),
  kidsN = +(process.env.KIDS ?? 5);
/** Share of accounts on boards at the same moment of the busiest morning hour. Small companies meet all at once more easily. */
const together = ({ 100: 0.3, 500: 0.22, 2000: 0.15 } as Record<number, number>)[model] ?? 0.2;
const r = rng(model + PI);
const normal = () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
const logn = (median: number, sigma: number) => median * Math.exp(sigma * normal());
// boards open at the peak: people per board log-normal (median 4, at most 60), size log-normal (median 150 elements, at most 5000)
const want = Math.round(model * together);
const boards: { people: number; els: number }[] = [];
const even = process.env.EVEN?.split('x').map(Number);
if (even) for (let i = 0; i < even[0]; i++) boards.push({ people: even[1], els: 200 });
else
  for (let sum = 0; sum < want;) {
    const n = Math.min(60, want - sum, Math.max(1, Math.round(logn(4, 0.9))));
    boards.push({ people: n, els: Math.min(5000, Math.max(10, Math.round(logn(150, 1.1)))) });
    sum += n;
  }
const s = new Srv(port);
await s.start((process.env.NODEARGS ?? '').split(' ').filter(Boolean));
await s.setup();
interface Who {
  typist?: boolean;
  port: number;
  id: string;
  ck: string;
  n: number;
  active: boolean;
  busy: number;
  own?: string[];
}
const all: Who[] = [];
let n = 0;
let docKB = 0;
for (const b of boards) {
  const p = piBoard(Math.max(1, Math.min(32, Math.round(b.els / 160))), 1, n + 1);
  const els = p.els.slice(0, b.els);
  docKB += JSON.stringify(els).length / 1024;
  const B = await s.board(els);
  const notes = els.filter((e) => e.t === 'sticky').map((e) => e.id);
  for (let i = 0; i < b.people; i++) {
    const active = r() < 0.35;
    all.push({
      port,
      id: B.id,
      ck: await s.guest(B, 'Osoba ' + n),
      n: n++,
      active,
      busy,
      own: active ? notes.slice(i * 5, i * 5 + 5) : undefined,
    });
  }
}
let pi: Who[] = [];
if (PI) {
  const B = await s.board([]);
  const file = readFileSync(process.env.PIDOC ?? 'tests/load/out/pi-16-rare-day2.bin');
  const d = new Y.Doc();
  Y.applyUpdate(d, file);
  const notes: string[] = [];
  d.getMap<Y.Map<any>>('els').forEach((m, k) => {
    if (m.get('t') === 'sticky') notes.push(k);
  });
  d.destroy();
  for (let i = 0; i < PI; i++) {
    const active = r() < 0.35;
    pi.push({
      port,
      id: B.id,
      ck: await s.guest(B, 'PI ' + n),
      n: n++,
      active,
      busy,
      own: active ? notes.slice(i * 5, i * 5 + 5) : undefined,
    });
  }
  if (process.env.TYPEKB) pi.find((x) => x.own)!.typist = true;
  await s.kill('SIGTERM');
  {
    const db = new DatabaseSync(path.join(s.data, 'board.db'));
    db.prepare('UPDATE boards SET doc=? WHERE id=?').run(file, B.id);
    db.close();
  }
  await s.start((process.env.NODEARGS ?? '').split(' ').filter(Boolean));
}
const rss0 = s.rss();
const kids = Array.from({ length: kidsN }, () => fork('tests/load/firm-client.ts', [], { execArgv: process.execArgv }));
const say = (k: any, m: any) =>
  new Promise<any>((ok) => {
    k.once('message', ok);
    k.send(m);
  });
await Promise.all(kids.map((k, i) => say(k, { mode, people: [...all, ...pi].filter((_, j) => j % kidsN === i) })));
let peak = 0;
const mem = setInterval(() => {
  try {
    peak = Math.max(peak, s.rss());
  } catch {
    /* gone */
  }
}, 100);
// everybody comes in at the same moment: the worst morning there is
const pr = new Probe(s);
const c0 = s.cpu(),
  t0 = Date.now();
const sync = (await Promise.all(kids.map((k) => say(k, { enter: 1, all: 1 })))).flatMap((x) => x.sync as number[]);
const enterS = (Date.now() - t0) / 1000;
const enterHttp = await pr.stop();
const enterPeak = peak;
const enterCpu = s.cpu() - c0;
await sleep(2000);
await Promise.all(kids.map((k) => say(k, { go: 1 })));
await sleep(9000); // let the work settle before counting
const kc = () => kids.length;
void kc;
peak = 0;
const c1 = s.cpu();
const p2 = new Probe(s);
await sleep(secs * 1000);
const cpu = (s.cpu() - c1) / secs;
const http = await p2.stop();
const rss = s.rss();
const res = await Promise.all(kids.map((k) => say(k, { stop: 1 })));
clearInterval(mem);
const gen = res.reduce((a, x) => a + (x.cpu.user + x.cpu.system) / 1e6, 0);
console.log(
  JSON.stringify({
    model,
    mode,
    busy,
    people: all.length,
    boards: boards.length,
    biggestGroup: Math.max(0, ...boards.map((b) => b.people)),
    contentMB: +(docKB / 1024).toFixed(1),
    pi: PI,
    piDoc: PI ? path.basename(process.env.PIDOC ?? 'pi-16-rare-day2.bin') : undefined,
    enter: {
      got: sync.filter((x) => x >= 0).length,
      of: sync.length,
      ms: stat(sync.filter((x) => x >= 0)),
      wallS: +enterS.toFixed(1),
      peakRssMB: enterPeak,
      cpuS: +enterCpu.toFixed(1),
      http: enterHttp.max,
    },
    steady: {
      cpuPctOfCore: Math.round(cpu * 100),
      rssMB: rss,
      peakRssMB: peak,
      http,
      lagMs: stat(res.flatMap((x) => x.lag)),
      msgsPerS: Math.round(res.reduce((a, x) => a + x.msgs, 0) / (secs + 9)),
      mbitOut: +((res.reduce((a, x) => a + x.bytes, 0) * 8) / 1e6 / (secs + 9)).toFixed(2),
      closed: res.reduce((a, x) => a + x.closed, 0),
    },
    rssIdle: rss0,
    generatorCpuS: +gen.toFixed(1),
    load: load(),
    log: s.log.slice(0, 200),
  }),
);
kids.forEach((k) => k.kill());
await s.end();
process.exit(0);
