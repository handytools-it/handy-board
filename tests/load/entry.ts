// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** What happens when everybody opens the link at the same moment: a large board with many photos and a PDF, behind a pretend tunnel (narrow.ts), and guests that pull like browsers (guest.ts). Five people work on the board already. In the end the way breaks for everybody at once and they come back.
 * PEOPLE=20,40,60 MBIT=20 RTT=60 CAP=200 SOCKETS=1 (live connections count to the cap) SPREAD=2 (seconds in which everybody clicks) PHOTOS=40 LARGE=6 (photos shown large in the first view) MB=3 SECS=90 (how long to watch) npx tsx tests/load/entry.ts
 * BROWSER=1 (with CHROME set): a real browser comes in together with the others, and the row tells when its page, its board and its pictures were there, and how many requests it saw refused. It checks the made-up guests.
 * Needs `npm run build`. The numbers are of a pretend way, not of a real tunnel; for that there is far.ts. */
import { execFileSync, fork } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { putEl } from '../../src/shared/ops';
import type { Order, Told } from './guest';
import { Probe, Srv, editor, load, sleep, stat } from './lib';
import { narrow } from './narrow';
import { piBoard } from './pi';

export const ROOT = path.join(import.meta.dirname, '..', '..');
/** A real photo file of the wanted size in pixels and bytes, all of it grey: every square is two bits, the rest lies behind the end of the picture, where browsers do not look. */
export function photo(w: number, h: number, bytes: number): Buffer {
  const seg = (m: number, d: number[] | Buffer) => {
    const b = Buffer.from(d as any);
    return Buffer.concat([Buffer.from([0xff, m, (b.length + 2) >> 8, (b.length + 2) & 255]), b]);
  };
  const one = [1, ...Array(15).fill(0), 0],
    bits = 2 * Math.ceil(w / 8) * Math.ceil(h / 8),
    data = Buffer.alloc(Math.ceil(bits / 8));
  if (bits % 8) data[data.length - 1] = 0xff >> (bits % 8);
  const b = Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    seg(0xdb, [0, ...Array(64).fill(1)]),
    seg(0xc0, [8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 0x11, 0]),
    seg(0xc4, [0x00, ...one]),
    seg(0xc4, [0x10, ...one]),
    seg(0xda, [1, 1, 0, 0, 63, 0]),
    data,
    Buffer.from([0xff, 0xd9]),
  ]);
  return Buffer.concat([b, randomBytes(Math.max(16, bytes - b.length))]);
}
/** The client code that guests run, packed once. */
export async function clientCode(dir: string) {
  const out = path.join(dir, 'client.cjs');
  await build({
    stdin: {
      contents: `export { Net } from './src/client/board/net'; export { api } from './src/client/api'; export * as pics from './src/client/board/pics';`,
      resolveDir: ROOT,
      loader: 'ts',
    },
    outfile: out,
    bundle: true,
    format: 'cjs',
    platform: 'node',
    target: 'node22',
    external: ['yjs', 'y-protocols/*', 'lib0/*', 'gifuct-js', 'pdfjs-dist', 'pdfjs-dist/*'],
    define: { 'import.meta.env.DEV': 'false', __TRY__: 'false' },
    plugins: [
      {
        name: 'words',
        setup(b) {
          // texts need a real page; here nobody reads them
          b.onResolve({ filter: /\/i18n$/ }, () => ({ path: 'words', namespace: 'stub' }));
          b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
            contents: `export const L = (_, en) => en, two = (s) => s, lang = 'en', plural = (...a) => a.join(' ');`,
          }));
          b.onResolve({ filter: /\/pdfdoc$/ }, () => ({ path: 'pdf', namespace: 'nopdf' }));
          b.onLoad({ filter: /.*/, namespace: 'nopdf' }, () => ({
            contents: `export const missingPage = async () => { throw new Error('no page'); };`,
          }));
        },
      },
    ],
  });
  return out;
}
/** A planning board with photos and a PDF. */
export async function fullBoard(s: Srv, o: { teams: number; photos: number; mb: number }) {
  const els = piBoard(o.teams, 1, 3).els.filter((e) => e.t !== 'image');
  const b = await s.board(els);
  const up = async (p: string, body: Buffer) => {
    const r = await fetch(`${s.B}/api/boards/${b.id}/files${p}`, {
      method: 'POST',
      headers: { cookie: s.own },
      body: new Uint8Array(body),
    });
    if (!r.ok) throw new Error(`file ${p} ${r.status}`);
    return (await r.json()) as { src: string };
  };
  const ed = await editor(s.port, b.id, s.own);
  const put: any[] = [];
  for (let i = 0; i < o.photos; i++) {
    const { src } = await up('', photo(2400, 1800, Math.round(o.mb * 1e6 * (0.7 + (0.6 * i) / o.photos))));
    await up(`/${src.split('/').pop()}/small`, photo(512, 384, 45e3));
    put.push({
      id: 'photo' + i,
      t: 'image',
      x: (i % 8) * 700,
      y: -3000 + Math.floor(i / 8) * 560,
      w: 640,
      h: 480,
      z: 9000 + i,
      src,
    });
  }
  const pdf = await up('', Buffer.from(`%PDF-1.4\n% ${randomBytes(9).toString('hex')}\n%%EOF\n`));
  await up(`/${pdf.src.split('/').pop()}/page/1`, photo(1240, 1754, 400e3));
  put.push({
    id: 'pdf1',
    t: 'pdf',
    x: -700,
    y: -3000,
    w: 460,
    h: 690,
    z: 9999,
    src: pdf.src,
    page: 1,
    pages: 12,
    ar: 1.414,
  });
  ed.doc!.transact(() => put.forEach((e) => putEl(ed.doc!, e)));
  await sleep(1500);
  ed.ws.close();
  return { ...b, els: els.length + put.length };
}
export interface Plan {
  port: number;
  people: number;
  mbit: number;
  rtt: number;
  cap: number;
  sockets: boolean;
  spread: number;
  large: number;
  secs: number;
  working?: number;
  /** ends as soon as everybody has the board and something of every picture */ short?: boolean;
  cut?: boolean;
  /** a real browser among them */ browser?: boolean;
}
/** A certificate nobody trusts, made for this run. */
function ownCert() {
  const d = mkdtempSync(path.join(tmpdir(), 'kb-cert-')),
    [k, c] = [path.join(d, 'k'), path.join(d, 'c')];
  execFileSync(
    'openssl',
    ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', k, '-out', c, '-days', '2', '-subj', '/CN=localhost'],
    { stdio: 'ignore' },
  );
  const r = { key: readFileSync(k, 'utf8'), cert: readFileSync(c, 'utf8') };
  rmSync(d, { recursive: true, force: true });
  return r;
}
/** One real browser. Seconds from the click. */
async function realOne(at: string, b: { id: string; key: string }) {
  const { chromium } = await import('playwright');
  const br = await chromium.launch({
    executablePath: process.env.CHROME,
    args: ['--no-sandbox', '--ignore-certificate-errors'],
  });
  const p = await (await br.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } })).newPage(),
    t0 = Date.now(),
    secs = () => +((Date.now() - t0) / 1000).toFixed(1),
    r = { program: 0, board: 0, smallPics: 0, bigPics: 0, lastPic: 0, refused: 0, errors: 0 };
  p.on('response', (q) => {
    if (q.status() === 429) r.refused++;
    if (q.status() === 200 && q.url().includes('/f/')) {
      if (q.url().includes('.s.')) r.smallPics++;
      else r.bigPics++;
      r.lastPic = secs();
    }
  });
  const go = async () => {
    await p.goto(`${at}/b/${b.id}#k=${b.key}`, { timeout: 90000 });
    await p.fill('.form input', 'Ola', { timeout: 90000 });
    r.program = secs();
    await p.click('.form .btn');
    await p.waitForSelector('.rail', { timeout: 90000 });
    r.board = secs();
  };
  const all = go().catch(() => r.errors++);
  return {
    tell: () => ({ ...r }),
    close: async () => {
      await br.close();
      await all;
    },
  };
}
/** Lets everybody in and tells how it went. */
export async function everybody(s: Srv, b: { id: string; key: string }, code: string, p: Plan) {
  const w = await narrow({
    to: s.port,
    cap: p.cap,
    sockets: p.sockets,
    mbit: p.mbit,
    rtt: p.rtt,
    port: p.port,
    ...(p.browser ? { tls: ownCert() } : {}),
  });
  const K = Math.max(2, Math.ceil(p.people / 10)),
    kids = Array.from({ length: K + 1 }, () =>
      fork(path.join(ROOT, 'tests/load/guest.ts'), [], { cwd: ROOT, execArgv: ['--no-warnings', '--import', 'tsx'] }),
    );
  const tell = (k: (typeof kids)[0]) =>
    new Promise<Told[]>((ok) => {
      k.once('message', (m: any) => ok(m));
      k.send({ tell: 1 });
    });
  const order = (n: number, after: number, own: string[]): Omit<Order, 'code' | 'look'> => ({
    port: w.port,
    wsPort: w.wsPort,
    board: b.id,
    key: b.key,
    n,
    after,
    large: p.large,
    own,
  });
  const files = { code, look: path.join(ROOT, 'dist/web/look.js') };
  const working = p.working ?? 5;
  const first = kids[K];
  first.send({
    ...files,
    enter: Array.from({ length: working }, (_, i) => ({
      ...order(900 + i, i * 100, ['w' + i + 'a', 'w' + i + 'b']),
      large: 0,
    })),
  });
  const until = async (f: () => Promise<boolean>, secs: number) => {
    for (const t = Date.now(); Date.now() - t < secs * 1000;) {
      if (await f()) return true;
      await sleep(250);
    }
    return false;
  };
  if (!(await until(async () => (await tell(first)).every((x) => x.seen !== null), 120)))
    throw new Error('those who work did not come in');
  await sleep(1000);
  first.send({ lag: 1 });
  await sleep(6000);
  const calm = stat((await tell(first)).flatMap((x) => x.lag));
  first.send({ lag: 1 });
  w.fresh();
  const rss0 = s.rss();
  let peak = 0;
  const mem = setInterval(() => {
    try {
      peak = Math.max(peak, s.rss());
    } catch {
      /* gone */
    }
  }, 250);
  const probe = new Probe(s, 50),
    c0 = s.cpu(),
    t0 = Date.now();
  kids.slice(0, K).forEach((k, i) =>
    k.send({
      ...files,
      enter: Array.from({ length: p.people }, (_, n) => n)
        .filter((n) => n % K === i)
        .map((n) => order(n, (p.spread * 1000 * n) / p.people, n % 5 ? [] : ['g' + n])),
    }),
  );
  const real = p.browser ? await realOne('https://localhost:' + w.tlsPort, b) : null;
  await sleep(500);
  const now = async () => (await Promise.all(kids.slice(0, K).map(tell))).flat();
  await until(async () => (await now()).every((x) => (p.short ? x.seen : x.sharp) !== null), p.secs);
  const secs = (Date.now() - t0) / 1000,
    cpu = s.cpu() - c0,
    told = await now(),
    busy = stat((await tell(first)).flatMap((x) => x.lag)),
    http = await probe.stop(),
    seen = structuredClone(w.seen);
  clearInterval(mem);
  const browser = real?.tell();
  await real?.close();
  let back: (number | null)[] = [],
    again: Record<string, number> = {};
  if (p.cut !== false) {
    w.fresh();
    for (const k of kids) k.send({ cut: 1 });
    await sleep(50);
    w.cut();
    await until(async () => (await now()).every((x) => x.back !== null || x.board === null), 40);
    back = (await now()).map((x) => x.back);
    again = { ...w.seen.refused };
  }
  kids.forEach((k) => k.send({ stop: 1 }));
  await sleep(600);
  await w.close();
  const q = (f: (t: Told) => number | null) => {
    const l = told.map(f),
      got = l.filter((x): x is number => x !== null).sort((a, b) => a - b),
      at = (k: number) =>
        got.length ? +(got[Math.min(got.length - 1, Math.floor(got.length * k))] / 1000).toFixed(1) : null;
    return { n: got.length, half: at(0.5), last: at(1) };
  };
  const sum = (f: (t: Told) => number) => told.reduce((a, x) => a + f(x), 0);
  return {
    people: p.people,
    mbit: p.mbit,
    cap: p.cap + (p.sockets ? '+ws' : ''),
    program: q((t) => t.program),
    board: q((t) => t.board),
    seenPics: q((t) => t.seen),
    sharpPics: q((t) => t.sharp),
    most: seen.most,
    refused: seen.refused,
    asked: seen.asked,
    MB: Math.round(Object.values(seen.bytes).reduce((a, x) => a + x, 0) / 1e6),
    emptyPage: told.filter((t) => t.blank).length,
    errorPage: sum((t) => t.noPage),
    reloads: sum((t) => t.reloads),
    clicks: sum((t) => t.clicks),
    deadEnd: sum((t) => t.deadEnd),
    badPics: sum((t) => t.missing),
    dropped: sum((t) => t.drops),
    lagCalm: calm.p50 + '/' + calm.p95,
    lagEntry: busy.p50 + '/' + busy.p95 + '/' + busy.max,
    healthP99: http.p99,
    cpuPct: Math.round((cpu / secs) * 100),
    rss: rss0 + '>' + peak,
    secs: Math.round(secs),
    ...(browser ? { browser } : {}),
    back: {
      n: back.filter((x) => x !== null).length,
      last: back.length ? Math.max(...back.map((x) => x ?? 99999)) : null,
      refused: again,
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const E = process.env,
    port = +(E.PORT ?? 4800),
    dir = mkdtempSync(path.join(tmpdir(), 'kb-entry-'));
  const s = new Srv(port);
  await s.start();
  await s.setup();
  const code = await clientCode(dir),
    b = await fullBoard(s, { teams: +(E.TEAMS ?? 32), photos: +(E.PHOTOS ?? 40), mb: +(E.MB ?? 3) });
  console.log(`elements ${b.els}, database MB ${s.dbSize()}, load ${load()}`);
  const rows: any[] = [];
  for (const mbit of (E.MBIT ?? '20').split(',').map(Number))
    for (const people of (E.PEOPLE ?? '40').split(',').map(Number)) {
      const r = await everybody(s, b, code, {
        port: 0,
        people,
        mbit,
        rtt: +(E.RTT ?? 60),
        cap: +(E.CAP ?? 200),
        sockets: E.SOCKETS !== '0',
        spread: +(E.SPREAD ?? 2),
        large: +(E.LARGE ?? 6),
        secs: +(E.SECS ?? 90),
        browser: !!E.BROWSER,
      });
      rows.push({ ...r, load: load() });
      console.log(JSON.stringify(rows.at(-1)));
      await sleep(2000);
    }
  if (E.OUT) writeFileSync(E.OUT, JSON.stringify(rows, null, 1));
  await s.end();
  rmSync(dir, { recursive: true, force: true });
  process.exit(0);
}
