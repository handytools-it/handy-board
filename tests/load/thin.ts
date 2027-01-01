// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** One person on a thin line among many who work: how late do the changes of the others reach them, and does anybody else notice?
 *   npx tsx tests/load/thin.ts             PEOPLE=20 KBIT=64,128,256,1000 SECS=20 PHOTOS=6 ; DIST=… measures another build */
import http2 from 'node:http2';
import * as dec from 'lib0/decoding';
import * as enc from 'lib0/encoding';
import WebSocket from 'ws';
import { LIVE, liveMessage, readLive } from '../../src/shared/live';
import { PROTO } from '../../src/shared/proto';
import { fullBoard } from './entry';
import { narrow } from './narrow';
import { Srv, Y, editor, load, sleep, stat } from './lib';

/** A page that only listens and talks the way the real one does on the live connection. */
class Person {
  ws!: WebSocket;
  doc = new Y.Doc();
  clock = 0;
  lag: number[] = [];
  /** when each word about the cursor of somebody came, by person, and how old it was */ live: number[] = [];
  last = new Map<number, number>();
  bytes = 0;
  closed = 0;
  constructor(
    public port: number,
    public id: string,
    public ck: string,
  ) {}
  open() {
    return new Promise<void>((ok, no) => {
      const w = (this.ws = new WebSocket(`ws://127.0.0.1:${this.port}/ws/${this.id}?w=1&v=${PROTO}`, {
        headers: { cookie: this.ck },
        perMessageDeflate: false,
      }));
      w.on('error', no);
      w.on('close', (c) => (this.closed = c || 1));
      w.on('open', () => ok());
      w.on('message', (m: Buffer) => {
        this.bytes += m.length;
        this.read(new Uint8Array(m));
      });
    });
  }
  private read(m: Uint8Array) {
    const d = dec.createDecoder(m),
      k = dec.readVarUint(d);
    if (k === 4) for (let n = dec.readVarUint(d); n > 0; n--) this.read(dec.readVarUint8Array(d));
    else if (k === 0) {
      const b = Buffer.from(m),
        now = Date.now();
      for (let i = 0; (i = b.indexOf('T#', i)) >= 0; i += 15) {
        const t = +b.subarray(i + 2, i + 15).toString();
        if (t > 1e12) this.lag.push(now - t);
      }
    } else if (k === LIVE) for (let n = dec.readVarUint(d); n > 0; n--) this.tell(readLive(d));
  }
  private tell([id, l]: ReturnType<typeof readLive>) {
    if (l.x === undefined) return;
    this.last.set(id, l.x);
    // the cursor carries the time it was sent at, in ms within a minute
    this.live.push((Date.now() % 60000) - l.x);
  }
  hello(i: number, sel: string[] = []) {
    const s = enc.createEncoder();
    enc.writeVarUint(s, 1);
    enc.writeVarUint(s, this.doc.clientID);
    enc.writeVarUint(s, ++this.clock);
    enc.writeVarString(s, JSON.stringify({ name: 'Osoba ' + i, uid: 'x', color: '#157A6E', sel }));
    const e = enc.createEncoder();
    enc.writeVarUint(e, 1);
    enc.writeVarUint8Array(e, enc.toUint8Array(s));
    this.ws.send(enc.toUint8Array(e));
  }
  point() {
    this.ws.send(liveMessage([[this.doc.clientID, { x: Date.now() % 60000, y: 100 }]]).slice(0));
  }
  write(key: string) {
    const was = Y.encodeStateVector(this.doc);
    this.doc.getMap('load').set(key, 'T#' + Date.now());
    const e = enc.createEncoder();
    enc.writeVarUint(e, 0);
    enc.writeVarUint(e, 2);
    enc.writeVarUint8Array(e, Y.encodeStateAsUpdate(this.doc, was));
    this.ws.send(enc.toUint8Array(e));
  }
}

/** Large photos of the board, so many at once, one after another for as long as the measurement lasts. */
async function photos(port: number, ck: string, srcs: string[], atOnce: number) {
  const h = http2.connect('http://127.0.0.1:' + port);
  h.on('error', () => {});
  let on = true,
    i = 0;
  const one = async () => {
    while (on && !h.destroyed)
      await new Promise<void>((ok) => {
        const q = h.request({ ':path': srcs[i++ % srcs.length], cookie: ck });
        q.on('data', () => {});
        q.on('close', ok);
        q.on('error', () => {});
      });
  };
  for (let n = 0; n < atOnce; n++) void one();
  return () => {
    on = false;
    h.destroy();
  };
}

export async function thin(
  s: Srv,
  o: {
    people: number;
    kbit: number;
    secs: number;
    rtt?: number;
    /** large photos fetched side by side */ photos?: number;
  },
) {
  const b = o.photos
    ? await fullBoard(s, { teams: 1, photos: 12, mb: 3 })
    : await s.board([{ id: 'a', t: 'sticky', x: 0, y: 0, w: 180, h: 180, z: 1, text: 'A' }]);
  const way = await narrow({ to: s.port, mbit: o.kbit / 1000, rtt: o.rtt ?? 80 });
  const all: Person[] = [];
  for (let i = 0; i < o.people; i++)
    all.push(new Person(i ? s.port : way.wsPort, b.id, await s.guest(b, 'Osoba ' + i)));
  await Promise.all(all.map((p) => p.open()));
  all.forEach((p, i) => p.hello(i));
  await sleep(1500);
  const [weak, ...rest] = all;
  const srcs: string[] = [];
  if (o.photos) {
    const ed = await editor(s.port, b.id, s.own);
    for (const e of ed.doc!.getMap('els').values() as Iterable<Y.Map<any>>)
      if (e.get('t') === 'image') srcs.push(e.get('src'));
    ed.ws.close();
  }
  const stop = o.photos ? await photos(way.port, weak.ck, srcs, o.photos) : () => {};
  for (const p of all) {
    p.lag = [];
    p.live = [];
    p.bytes = 0;
  }
  // everybody moves the mouse, twenty times a second as the page does; a third of them writes, a word a second, and selects things
  const turns = rest.map((p, i) => {
    let n = 0;
    return setInterval(() => {
      p.point();
      if (i % 3 === 0 && n % 20 === i % 20) p.write('k' + i);
      if (n % 40 === i % 40) p.hello(i + 1, ['a', 'e' + n]);
      n++;
    }, 50);
  });
  await sleep(o.secs * 1000);
  const out = {
    people: o.people,
    kbit: o.kbit,
    changes: stat(weak.lag),
    cursors: { perSec: Math.round(weak.live.length / o.secs), ...stat(weak.live) },
    othersChanges: stat(rest[1].lag),
    KBs: +(weak.bytes / o.secs / 1000).toFixed(1),
    othersKBs: +(rest[1].bytes / o.secs / 1000).toFixed(1),
    closed: all.filter((p) => p.closed).length,
  };
  turns.forEach(clearInterval);
  const MB = +((way.seen.bytes.picture ?? 0) / 1e6).toFixed(1);
  stop();
  const end = Date.now();
  // the line empties: after that the thin one knows the last place of everybody
  await sleep(Math.min(15000, 2500 + out.changes.max));
  const lastOf = new Map<number, number>();
  for (const p of rest) for (const [id, x] of p.last) lastOf.set(id, x);
  const wrong = [...lastOf].filter(([id, x]) => weak.last.get(id) !== x).length;
  all.forEach((p) => p.ws.close());
  await way.close();
  return { ...out, MB, wrong, calm: Date.now() - end };
}

if (process.argv[1] === import.meta.filename) {
  const s = new Srv(+(process.env.PORT ?? 4890));
  await s.start();
  await s.setup();
  const list = (v: string | undefined, d: string) => (v ?? d).split(',').map(Number);
  for (const people of list(process.env.PEOPLE, '20'))
    for (const kbit of list(process.env.KBIT, '64,128,256,1000')) {
      const r = await thin(s, { people, kbit, secs: +(process.env.SECS ?? 20), photos: +(process.env.PHOTOS ?? 0) });
      console.log(
        `${people} people, ${kbit} kbit/s | changes p50 ${r.changes.p50} p95 ${r.changes.p95} max ${r.changes.max} (n ${r.changes.n}) | cursors ${r.cursors.perSec}/s p95 ${r.cursors.p95} | others p95 ${r.othersChanges.p95} (n ${r.othersChanges.n}) | ${r.KBs} of ${r.othersKBs} KB/s | photos ${r.MB} MB | closed ${r.closed} wrong ${r.wrong} | load ${load()}`,
      );
    }
  await s.end();
  process.exit(0);
}
