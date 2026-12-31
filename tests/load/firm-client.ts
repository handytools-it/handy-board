// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** One process with many made-up people. They enter, look, move their cursors, drag notes and type the way the program did before stage 2 (`live`), the lean way without showing anything on the way (`rare`), or the way it does now (`new`: packed board on entering, cursor and drag on the light channel, the result written once, text as differences). Talks to firm.ts over IPC. */
import WebSocket from 'ws';
import * as Y from 'yjs';
import * as enc from 'lib0/encoding';
import * as dec from 'lib0/decoding';
import { liveMessage } from '../../src/shared/live';
import { patchEl } from '../../src/shared/ops';
const say = (p: P, l: any) => {
  if (!p.crowd && p.ws?.readyState === 1) p.ws.send(liveMessage([[700000 + p.n, p.still ? { x: l.x, y: l.y } : l]]));
};
interface P {
  /** a full address instead of a port on this computer (far.ts) */ base?: string;
  crowd?: boolean;
  still?: boolean;
  typist?: boolean;
  port: number;
  id: string;
  ck: string;
  n: number;
  active: boolean;
  busy: number;
  own?: string[];
  ws?: WebSocket;
  doc?: Y.Doc;
  clock: number;
  out: Uint8Array[];
  syncMs?: number;
  closed?: number;
  lag: number[];
  msgs: number;
  bytes: number;
  x: number;
  y: number;
  t0?: number;
}
const people: P[] = [];
let mode = 'live',
  on = false;
const sleep = (n: number) => new Promise((r) => setTimeout(r, n));
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const step1 = () => {
  const e = enc.createEncoder();
  enc.writeVarUint(e, 0);
  enc.writeVarUint(e, 0);
  enc.writeVarUint8Array(e, new Uint8Array([0]));
  return enc.toUint8Array(e);
};
const aware = (p: P, o: any) => {
  if (p.crowd) return;
  const s = enc.createEncoder();
  enc.writeVarUint(s, 1);
  enc.writeVarUint(s, 700000 + p.n);
  enc.writeVarUint(s, ++p.clock);
  enc.writeVarString(s, JSON.stringify({ name: 'x', color: '#157A6E', ...o }));
  const e = enc.createEncoder();
  enc.writeVarUint(e, 1);
  enc.writeVarUint8Array(e, enc.toUint8Array(s));
  if (p.ws?.readyState === 1) p.ws.send(enc.toUint8Array(e));
};
/** like Net.push in the browser: what was written in 40 ms goes out as one message */
const flush = (p: P) => {
  if (!p.out.length || p.ws?.readyState !== 1) {
    p.out = [];
    return;
  }
  const u = p.out.length > 1 ? Y.mergeUpdates(p.out) : p.out[0];
  p.out = [];
  const e = enc.createEncoder();
  enc.writeVarUint(e, 0);
  enc.writeVarUint(e, 2);
  enc.writeVarUint8Array(e, u);
  p.ws.send(enc.toUint8Array(e));
};
function open(p: P) {
  return new Promise<void>((done) => {
    p.t0 = Date.now();
    const w = (p.ws = new WebSocket(
      `${p.base ? p.base.replace(/^http/, 'ws') : 'ws://127.0.0.1:' + p.port}/ws/${p.id}${mode === 'new' ? '?v=2&w=1' : ''}`,
      {
        headers: { cookie: p.ck, ...(p.base ? { origin: p.base, 'X-Pinggy-No-Screen': '1' } : {}) },
        perMessageDeflate: false,
        maxPayload: 1e9,
      },
    ));
    w.on('open', () => {
      if (mode === 'new') aware(p, {});
      else w.send(step1());
    });
    w.on('error', () => done());
    w.on('close', (c) => {
      p.closed = c || 1;
      done();
    });
    w.on('message', (m: Buffer) => {
      p.msgs++;
      p.bytes += m.length;
      if (m[0] === 9) {
        try {
          const j = JSON.parse(dec.readVarString(dec.createDecoder(new Uint8Array(m).subarray(1))));
          if (j.t === 'hello' || j.t === 'crowd') {
            p.crowd = !!j.crowd;
            p.still = !!j.still;
          }
        } catch {
          /* not for us */
        }
        return;
      }
      if (m[0] !== 0 && m[0] !== 4) return;
      if (m[0] === 0 && m[1] === 1 && p.syncMs === undefined) {
        p.syncMs = Date.now() - p.t0!;
        if (p.own) {
          /* a writer keeps only its own notes: what it writes does not depend on the rest of the board, so the generator stays small even on a board with a long history */ p.doc =
            new Y.Doc();
          p.doc.on('update', (u: Uint8Array) => {
            p.out.push(u);
          });
          const els = p.doc.getMap<Y.Map<any>>('els');
          p.own = Array.from({ length: 5 }, (_, i) => 'gen' + p.n + 'x' + i);
          p.doc.transact(() =>
            p.own!.forEach((k, i) => {
              const e = new Y.Map<any>();
              for (const [f, v] of Object.entries({
                t: 'sticky',
                x: 3000 + (p.n % 40) * 200,
                y: 12000 + i * 200 + Math.floor(p.n / 40) * 1100,
                w: 180,
                h: 180,
                z: 100000 + p.n * 5 + i,
                color: 'yellow',
                text: 'Notatka ' + p.n,
              }))
                e.set(f, v);
              els.set(k, e);
            }),
          );
          flush(p);
        }
        done();
        return;
      }
      if (m[1] === 2 || m[0] === 4) {
        let i = 0;
        const now = Date.now();
        while ((i = m.indexOf('T#', i)) >= 0) {
          const t = +m.subarray(i + 2, i + 15).toString();
          if (t > 1e12 && now - t < 60000) p.lag.push(now - t);
          i += 15;
        }
      }
    });
  });
}
// in `new` mode one key in five carries a time mark and the others are one letter each, as real typing is
async function live(p: P) {
  const els = p.doc?.getMap<Y.Map<any>>('els');
  if (p.typist && els) {
    /* one person writes in a long document, five keys a second */ const kb = +(process.env.TYPEKB ?? 20);
    let body = '';
    while (body.length < kb * 1024) body += 'zdanie o planie i zakresie prac zespołu ';
    const m = els.get(p.own![0])!;
    let k = 0;
    while (on && !p.closed) {
      k++;
      if (mode === 'new') {
        p.doc!.transact(() => patchEl(p.doc!, p.own![0], { text: body + k + (k % 5 === 0 ? ' T#' + Date.now() : '') }));
        flush(p);
      } else if (mode === 'live' || k % 5 === 0) {
        m.set('text', 'T#' + Date.now() + ' ' + body + k);
        flush(p);
      }
      await sleep(200);
    }
    return;
  }
  await sleep(rnd(0, 8000));
  while (on && !p.closed) {
    const what = Math.random();
    if (p.active && els && p.own?.length && what < 0.55) {
      // drags a note for about a second
      const id = p.own[Math.floor(Math.random() * p.own.length)],
        m = els.get(id);
      if (m && mode === 'new') {
        const x0 = m.get('x'),
          y0 = m.get('y'),
          dx = rnd(-300, 300),
          dy = rnd(-200, 200);
        const steps = 60;
        aware(p, { mv: [id] });
        for (let k = 1; k <= steps && on; k++) {
          if (k % 3 === 0)
            say(p, {
              x: Math.round(x0 + (dx * k) / steps),
              y: Math.round(y0 + (dy * k) / steps),
              d: [(dx * k) / steps, (dy * k) / steps],
            });
          await sleep(16);
        }
        p.doc!.transact(() => {
          m.set('x', Math.round(x0 + dx));
          m.set('y', Math.round(y0 + dy));
        });
        flush(p);
        aware(p, {});
        say(p, { x: Math.round(x0 + dx), y: Math.round(y0 + dy) });
      } else if (m) {
        const x0 = m.get('x'),
          y0 = m.get('y'),
          dx = rnd(-300, 300),
          dy = rnd(-200, 200);
        const steps = 60;
        for (let k = 1; k <= steps && on; k++) {
          if (mode === 'live')
            p.doc!.transact(() => {
              m.set('x', Math.round(x0 + (dx * k) / steps));
              m.set('y', Math.round(y0 + (dy * k) / steps));
            });
          if (k % 3 === 0) {
            if (mode === 'live') flush(p);
            aware(p, { cursor: { x: Math.round(x0 + (dx * k) / steps), y: Math.round(y0 + (dy * k) / steps) } });
          }
          await sleep(16);
        }
        if (mode !== 'live')
          p.doc!.transact(() => {
            m.set('x', Math.round(x0 + dx));
            m.set('y', Math.round(y0 + dy));
          });
        flush(p);
      }
    } else if (p.active && els && p.own?.length && what < 0.8) {
      // types ten letters, five a second
      const m = els.get(p.own[0]);
      if (m)
        for (let k = 1; k <= 10 && on; k++) {
          if (mode === 'new') {
            p.doc!.transact(() =>
              patchEl(p.doc!, p.own![0], {
                text: 'zmiana zakresu'.slice(0, k) + (k % 5 === 0 ? ' T#' + Date.now() : ''),
              }),
            );
            flush(p);
          } else if (mode === 'live' || k % 5 === 0) {
            m.set('text', 'T#' + Date.now() + ' ' + 'zmiana zakresu'.slice(0, k));
            flush(p);
          }
          await sleep(200);
        }
    } else if (mode === 'new') {
      for (let k = 0; k < 20 && on; k++) {
        p.x += rnd(-60, 60);
        p.y += rnd(-40, 40);
        say(p, { x: Math.round(p.x), y: Math.round(p.y) });
        await sleep(100);
      }
    } else {
      for (let k = 0; k < 40 && on; k++) {
        p.x += rnd(-30, 30);
        p.y += rnd(-20, 20);
        aware(p, { cursor: { x: Math.round(p.x), y: Math.round(p.y) } });
        await sleep(50);
      }
    } // looks around: the cursor moves for two seconds
    await sleep((rnd(0.5, 1.5) * (p.active ? 6000 : 18000)) / p.busy);
  }
}
process.on('message', async (q: any) => {
  if (q.people) {
    mode = q.mode;
    for (const x of q.people) people.push({ ...x, clock: 0, out: [], lag: [], msgs: 0, bytes: 0, x: 2000, y: 2000 });
    process.send!('ready');
  }
  if (q.enter) {
    const l = people.filter((p) => !!p.own === !!q.writers || q.all);
    await Promise.race([Promise.all(l.map(open)), sleep(100000)]);
    process.send!({ sync: l.map((p) => p.syncMs ?? -1) });
  }
  if (q.go) {
    on = true;
    people.forEach((p) => {
      p.lag = [];
      p.msgs = p.bytes = 0;
      void live(p);
    });
    process.send!('going');
  }
  if (q.stop) {
    on = false;
    await sleep(300);
    process.send!({
      lag: people.flatMap((p) => p.lag),
      msgs: people.reduce((a, p) => a + p.msgs, 0),
      bytes: people.reduce((a, p) => a + p.bytes, 0),
      closed: people.filter((p) => p.closed).length,
      cpu: process.cpuUsage(),
    });
  }
});
