// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** What the browser pays on a planning board: opening, memory, moving the view, other people's cursors and drags. DOC=tests/load/out/x.bin RATES=1,4,6 PHONE=1 PORT=4310 MODE=new|live (how the other people talk: light channel and one write, or as before stage 2) */
import { chromium } from 'playwright';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { Srv, Raw, editor, sleep, stat, load, step1, readFileSync } from './lib';
import { elsMap } from '../../src/shared/ops';
import { liveMessage } from '../../src/shared/live';
const NEW = process.env.MODE !== 'live';

const port = +(process.env.PORT ?? 4310),
  file = process.env.DOC ?? 'tests/load/out/pi-16-fresh.bin',
  rates = (process.env.RATES ?? '1,4').split(',').map(Number),
  phone = !!process.env.PHONE,
  PEERS = +(process.env.PEERS ?? 30);
const s = new Srv(port);
await s.start();
await s.setup();
const b = await s.board([]);
const cks: string[] = [];
for (let i = 0; i < PEERS + 3; i++) cks.push(await s.guest(b, 'Osoba ' + i));
await s.kill('SIGTERM');
{
  const db = new DatabaseSync(path.join(s.data, 'board.db'));
  db.prepare('UPDATE boards SET doc=? WHERE id=?').run(readFileSync(file), b.id);
  db.close();
}
await s.start();
const br = await chromium.launch({
  executablePath: process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
});
let clock = 1;
const frames = `(ms, f) =>
    new Promise((res) => {
      const E = window.engine;
      const t = [];
      let last = performance.now();
      const end = last + ms;
      window.__js = [];
      const step = () => {
        const n = performance.now();
        t.push(n - last);
        last = n;
        if (f) {
          E.cam.x += 4 / E.cam.z;
          E.emit('cam');
        }
        if (n < end) requestAnimationFrame(step);
        else res({ t, js: window.__js });
      };
      requestAnimationFrame(step);
    })`;
for (const rate of rates) {
  const c = await br.newContext(
    phone
      ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }
      : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 },
  );
  await c.addCookies(
    s.own.split('; ').map((x) => ({ name: x.split('=')[0], value: x.split('=').slice(1).join('='), url: s.B })),
  );
  // time spent in animation frame callbacks: what the page itself computes for each picture
  await c.addInitScript(() => {
    const o = window.requestAnimationFrame.bind(window);
    (window as any).__js = [];
    let at = -1,
      sum = 0;
    window.requestAnimationFrame = (cb) =>
      o((t) => {
        if (t !== at) {
          if (at >= 0) (window as any).__js.push(sum);
          at = t;
          sum = 0;
        }
        const a = performance.now();
        cb(t);
        sum += performance.now() - a;
      });
  });
  const p = await c.newPage();
  const errs: string[] = [];
  p.on('pageerror', (e) => errs.push(e.message));
  const cdp = await c.newCDPSession(p);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate });
  const ev = (q: string, ...a: any[]) =>
    p.evaluate(([q, a]) => (0, eval)(q)(...(a as any[])), [q, a] as const) as Promise<any>;
  const t0 = Date.now();
  await p.goto(`${s.B}/b/${b.id}#debug`);
  await p.waitForFunction(() => (window as any).engine?.ready, null, { timeout: 120000, polling: 50 });
  await ev(`() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))`);
  const open = Date.now() - t0;
  await cdp.send('HeapProfiler.collectGarbage');
  const heap = Math.round((await cdp.send('Runtime.getHeapUsage')).usedSize / 1048576);
  const q = (r: { t: number[]; js: number[] }) => {
    const f = stat(r.t.slice(2)),
      j = stat(r.js.slice(2));
    return {
      fps: Math.round(1000 / (r.t.slice(2).reduce((a, x) => a + x, 0) / Math.max(1, r.t.length - 2))),
      frameP50: f.p50,
      frameP95: f.p95,
      jsP50: j.p50,
      jsP95: j.p95,
      jsMax: j.max,
    };
  };
  const busy = async <T>(f: () => Promise<T>) => {
    const m = async () =>
      Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((x: any) => [x.name, x.value]));
    const a = await m(),
      t = Date.now();
    const r = await f();
    const z = await m();
    return {
      ...(r as any),
      busyPct: Math.round(((z.TaskDuration - a.TaskDuration) / ((Date.now() - t) / 1000)) * 100),
      scriptPct: Math.round(((z.ScriptDuration - a.ScriptDuration) / ((Date.now() - t) / 1000)) * 100),
    };
  };
  await cdp.send('Performance.enable');
  const els = await ev(`() => window.engine.order.length`);
  const z0 = await ev(`() => window.engine.cam.z`);
  const panAll = q(await ev(frames, 3000, true));
  // an ordinary working view: one team's area at 60 %
  await ev(
    `() => { const E = window.engine; const f = E.all.filter((e) => e.t === 'frame')[3] ?? E.all[0]; E.cam.z = 0.6; E.cam.x = f.x; E.cam.y = f.y; E.emit('cam'); }`,
  );
  await sleep(300);
  const panNear = q(await ev(frames, 3000, true));
  await ev(`() => { const E = window.engine; E.cam.z = 0.25; E.emit('cam'); }`);
  await sleep(300);
  const panMid = q(await ev(frames, 3000, true));
  await ev(
    `() => { const E = window.engine; const f = E.all.filter((e) => e.t === 'frame')[3] ?? E.all[0]; E.cam.z = 0.6; E.cam.x = f.x; E.cam.y = f.y; E.emit('cam'); }`,
  );
  await sleep(300);
  const at = await ev(
    `() => { const E = window.engine; const r = document.querySelector('canvas').getBoundingClientRect(); const e = E.order.filter((e) => e.t === 'sticky').map((e) => ({ e, s: E.toScreen({ x: e.x + e.w / 2, y: e.y + e.h / 2 }) })).find((o) => o.s.x > 200 && o.s.x < r.width - 300 && o.s.y > 150 && o.s.y < r.height - 250); return e && { x: r.left + e.s.x, y: r.top + e.s.y, n: Object.keys(E.doc.store.clients).length }; }`,
  );
  let own: any = null;
  if (at && !phone) {
    await p.mouse.move(at.x, at.y);
    await p.mouse.down();
    const w = ev(frames, 2600, false);
    own = await busy(async () => {
      for (let k = 1; k <= 150; k++) {
        await p.mouse.move(at.x + (k % 75) * 2, at.y + (k % 50) * 2);
        await sleep(8);
      }
      return {};
    });
    await p.mouse.up();
    own = { ...q(await w), ...own };
    await sleep(200);
  }
  // back to the whole board; other people move their cursors, the person only looks
  await ev(`() => { window.engine.fitAll(false); }`);
  await sleep(300);
  const idle = q(await ev(frames, 1500, false));
  const peers: Raw[] = [];
  for (let i = 0; i < PEERS; i++) {
    const r = new Raw(port, b.id, cks[i]);
    await r.open(step1());
    peers.push(r);
  }
  let on = true;
  if (NEW) peers.forEach((r, i) => r.aware(900000 + i, clock++, {}));
  const wave = (async () => {
    let k = 0;
    while (on) {
      k++;
      if (NEW) {
        if (k % 2 === 0)
          peers.forEach((r, i) =>
            r.ws.send(liveMessage([[900000 + i, { x: 500 + i * 120 + (k % 40) * 9, y: 400 + i * 60 + (k % 25) * 7 }]])),
          );
      } else {
        peers.forEach((r, i) =>
          r.aware(900000 + i, clock, { cursor: { x: 500 + i * 120 + (k % 40) * 9, y: 400 + i * 60 + (k % 25) * 7 } }),
        );
        clock++;
      }
      await sleep(50);
    }
  })();
  await sleep(500);
  const cursors = await busy(async () => q(await ev(frames, 3000, false)));
  on = false;
  await wave;
  peers.forEach((r) => r.ws.terminate());
  await sleep(400);
  // three other people drag a note each, written the way the program writes today: every pointer move
  const eds: any[] = [];
  for (let i = 0; i < 3; i++) eds.push(await editor(port, b.id, cks[PEERS + i]));
  const ids = [...elsMap(eds[0].doc!).keys()]
    .filter((k) => elsMap(eds[0].doc!).get(k)!.get('t') === 'sticky')
    .slice(100, 103);
  if (NEW) eds.forEach((e, i) => e.aware(800000 + i, clock++, { mv: [ids[i]] }));
  on = true;
  const drag = (async () => {
    let k = 0;
    while (on) {
      k++;
      eds.forEach((e, i) => {
        const m = elsMap(e.doc!).get(ids[i])!;
        if (!NEW)
          e.doc!.transact(() => {
            m.set('x', 300 + (k % 200) * 3);
            m.set('y', 5000 + i * 200 + (k % 100));
          });
        else if (k % 3 === 0)
          e.ws.send(
            liveMessage([
              [
                800000 + i,
                {
                  x: 300 + (k % 200) * 3,
                  y: 5000 + i * 200,
                  d: [300 + (k % 200) * 3 - m.get('x'), 5000 + i * 200 + (k % 100) - m.get('y')],
                },
              ],
            ]),
          );
      });
      await sleep(16);
    }
  })();
  await sleep(300);
  const drags = await busy(async () => q(await ev(frames, 3000, false)));
  on = false;
  await drag;
  eds.forEach((e) => e.ws.terminate());
  console.log(
    JSON.stringify({
      doc: path.basename(file),
      mb: +(readFileSync(file).length / 1e6).toFixed(2),
      phone,
      rate,
      els,
      zoomAll: +z0.toFixed(3),
      openMs: open,
      heapMB: heap,
      panAll,
      panMid,
      panNear,
      idle,
      ownDrag: own,
      cursors30: cursors,
      drags3: drags,
      errs: errs.slice(0, 2),
      load: load(),
    }),
  );
  await c.close();
}
await br.close();
await s.end();
process.exit(0);
