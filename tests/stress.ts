// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Many people at once: random edits, dropped connections, then everybody must end up with the same board. Also measures the server. */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import * as Y from 'yjs';
import * as sync from 'y-protocols/sync';
import * as aw from 'y-protocols/awareness';
import * as enc from 'lib0/encoding';
import * as dec from 'lib0/decoding';
import { putEl, patchEl, readAll, elsMap } from '../src/shared/ops';
import { newId, type El } from '../src/shared/types';
import { portOf } from './ports';

const PEOPLE = +(process.env.PEOPLE || 30),
  SECONDS = +(process.env.SECONDS || 15),
  PORT = portOf(import.meta.url),
  B = `http://localhost:${PORT}`;
const data = mkdtempSync(path.join(tmpdir(), 'kbs-'));
let log = '';
const srv = spawn(process.execPath, ['--no-warnings', 'dist/server.mjs'], {
  env: { ...process.env, DATA_DIR: data, PORT: String(PORT), SETUP_TOKEN: 't', BASE_URL: '' },
});
srv.stderr.on('data', (d) => (log += d));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 60; i++) {
  try {
    if ((await fetch(B + '/api/health')).ok) break;
  } catch {
    await sleep(100);
  }
}
// Linux has /proc; elsewhere (a Mac) `ps` gives the same numbers
const ps = (f: string) => execFileSync('ps', ['-o', f + '=', '-p', String(srv.pid)], { encoding: 'utf8' }).trim(),
  linux = existsSync('/proc/self/stat');
const cpu = () => {
    if (!linux) {
      const [d, t] = ps('time').includes('-') ? ps('time').split('-') : ['0', ps('time')];
      return t.split(':').reduce((a, x) => a * 60 + +x, 0) + +d * 86400;
    }
    const f = readFileSync(`/proc/${srv.pid}/stat`, 'utf8').split(' ');
    return (+f[13] + +f[14]) / 100;
  },
  mem = () =>
    linux ? +readFileSync(`/proc/${srv.pid}/status`, 'utf8').match(/VmRSS:\s+(\d+)/)![1] / 1024 : +ps('rss') / 1024;
const req = async (p: string, b: any, ck = '', m = 'POST') => {
  const r = await fetch(B + '/api' + p, {
    method: m,
    headers: { 'content-type': 'application/json', cookie: ck },
    body: m === 'GET' ? undefined : JSON.stringify(b),
  });
  return {
    s: r.status,
    ck: r.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; '),
    b: (await r.json().catch(() => null)) as any,
  };
};
const own = (await req('/setup', { token: 't', name: 'Szef', email: 'a@example.com', password: 'dlugie-haslo-1' })).ck;
const id = (await req('/boards', { title: 'Tłok' }, own)).b.id;
await req(`/boards/${id}/links`, { role: 'edit', on: true }, own);
const key = (await req(`/boards/${id}/share`, null, own, 'GET')).b.links[0].token;

class Person {
  doc = new Y.Doc();
  aware = new aw.Awareness(this.doc);
  ws?: WebSocket;
  got = 0;
  lag: number[] = [];
  stop = false;
  up = false;
  constructor(
    public name: string,
    public ck: string,
  ) {
    this.doc.on('update', (u: Uint8Array, o: any) => {
      if (o === this) return;
      const e = enc.createEncoder();
      enc.writeVarUint(e, 0);
      sync.writeUpdate(e, u);
      this.send(e);
    });
    this.aware.on('update', (c: any, o: any) => {
      if (o === this) return;
      const e = enc.createEncoder();
      enc.writeVarUint(e, 1);
      enc.writeVarUint8Array(e, aw.encodeAwarenessUpdate(this.aware, [this.doc.clientID]));
      this.send(e);
      void c;
    });
  }
  send(e: enc.Encoder) {
    if (this.ws?.readyState === 1) this.ws.send(enc.toUint8Array(e));
  }
  open() {
    return new Promise<void>((ok, no) => {
      const w = (this.ws = new WebSocket(`ws://localhost:${PORT}/ws/${id}`, { headers: { cookie: this.ck } }));
      w.binaryType = 'arraybuffer';
      w.on('error', no);
      w.on('open', () => {
        const e = enc.createEncoder();
        enc.writeVarUint(e, 0);
        sync.writeSyncStep1(e, this.doc);
        this.send(e);
        this.up = true;
        ok();
      });
      w.on('message', (m: ArrayBuffer) => {
        this.got += m.byteLength;
        const d = dec.createDecoder(new Uint8Array(m));
        const k = dec.readVarUint(d);
        if (k === 0) {
          const e = enc.createEncoder();
          enc.writeVarUint(e, 0);
          sync.readSyncMessage(d, e, this.doc, this);
          if (enc.length(e) > 1) this.send(e);
        } else if (k === 1) aw.applyAwarenessUpdate(this.aware, dec.readVarUint8Array(d), this);
      });
      w.on('close', () => {
        this.up = false;
        if (!this.stop) setTimeout(() => this.open().catch(() => {}), 200 + Math.random() * 500);
      });
    });
  }
  act() {
    const ids = [...elsMap(this.doc).keys()];
    const r = Math.random();
    const pick = () => ids[Math.floor(Math.random() * ids.length)];
    this.doc.transact(() => {
      if (r < 0.25 || ids.length < 5)
        putEl(this.doc, {
          id: newId(),
          t: 'sticky',
          x: Math.random() * 5000,
          y: Math.random() * 3000,
          w: 180,
          h: 180,
          z: ids.length,
          text: this.name,
          color: 'yellow',
        } as El);
      else if (r < 0.75)
        patchEl(this.doc, pick(), { x: Math.round(Math.random() * 5000), y: Math.round(Math.random() * 3000) });
      else if (r < 0.95) patchEl(this.doc, pick(), { text: this.name + ' ' + Math.random().toString(36).slice(2) });
      else elsMap(this.doc).delete(pick());
    });
  }
}
try {
  const t0 = Date.now();
  const all: Person[] = [];
  for (let i = 0; i < PEOPLE; i++) {
    const e = await req(`/boards/${id}/enter`, { key, name: 'Osoba ' + i });
    if (e.s !== 200) throw new Error(`person ${i + 1} could not enter: ${e.s} ${e.b?.error}`);
    all.push(new Person('Osoba ' + i, e.ck));
  }
  await Promise.all(all.map((p) => p.open()));
  console.log(`  ${PEOPLE} people in, ${Date.now() - t0} ms`);
  const c0 = cpu();
  const mine = process.cpuUsage();
  let ops = 0;
  const end = Date.now() + SECONDS * 1000;
  const probe = async () => {
    const a = all[0],
      b = all[PEOPLE - 1];
    while (Date.now() < end) {
      const k = 'probe' + Math.random();
      const t = performance.now();
      a.doc.getMap('meta').set('probe', k);
      while (b.doc.getMap('meta').get('probe') !== k && performance.now() - t < 3000) await sleep(2);
      if (b.up && a.up) a.lag.push(performance.now() - t);
      await sleep(250);
    }
  };
  await Promise.all([
    probe(),
    ...all.map(async (p, i) => {
      let n = 0;
      while (Date.now() < end) {
        if (i < PEOPLE * 0.6) {
          p.act();
          ops++;
        }
        p.aware.setLocalState({ name: p.name, cursor: { x: Math.random() * 4000, y: n++ } });
        if (i > 1 && i < PEOPLE - 1 && Math.random() < 0.012) p.ws?.terminate();
        await sleep(60 + Math.random() * 80);
      }
    }),
  ]);
  const c1 = cpu();
  const me = process.cpuUsage(mine);
  const own = (me.user + me.system) / 1e6 / SECONDS;
  const L = all[0].lag.sort((a, b) => a - b);
  console.log(
    `  ${ops} edits in ${SECONDS} s, server CPU ${(((c1 - c0) / SECONDS) * 100).toFixed(0)}%, memory ${mem().toFixed(0)} MB, delay median ${L[L.length >> 1]?.toFixed(0)} ms, 95% under ${L[Math.floor(L.length * 0.95)]?.toFixed(0)} ms, received per person ${(all[1].got / SECONDS / 1024).toFixed(0)} KB/s` +
      (own > 0.85
        ? `\n  (the ${PEOPLE} simulated browsers used ${(own * 100).toFixed(0)}% of a core themselves, so the delay above is mostly theirs)`
        : ''),
  );
  for (let i = 0; i < 60 && !all.every((p) => p.up); i++) await sleep(100);
  await sleep(1500);
  const S = (d: Y.Doc) =>
    JSON.stringify(
      [...readAll(d)].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, v]) => [k, Object.entries(v).sort()]),
    );
  const ref = S(all[0].doc);
  all.forEach((p, i) => assert.equal(S(p.doc), ref, `person ${i} sees a different board`));
  console.log(`  ok  everybody sees the same ${readAll(all[0].doc).size} elements after dropped connections`);
  await sleep(3500);
  const fresh = new Person('Późny', (await req(`/boards/${id}/enter`, { key, name: 'Późny' })).ck);
  const t1 = performance.now();
  await fresh.open();
  while (readAll(fresh.doc).size === 0) await sleep(5);
  assert.equal(S(fresh.doc), ref);
  console.log(
    `  ok  a latecomer gets the board in ${(performance.now() - t1).toFixed(0)} ms, document ${(Y.encodeStateAsUpdate(fresh.doc).length / 1024).toFixed(0)} KB for ${readAll(fresh.doc).size} elements, database ${(statSync(path.join(data, 'board.db')).size / 1024 / 1024).toFixed(1)} MB`,
  );
  assert.equal(log.replace(/ws message.*\n/g, ''), '');
  all.concat(fresh).forEach((p) => {
    p.stop = true;
    p.ws?.close();
  });
  console.log('\nAll good.');
} catch (e) {
  console.error('\nFAILED', (e as Error).message.slice(0, 600), log.slice(-800));
  process.exitCode = 1;
} finally {
  srv.kill();
  setTimeout(() => process.exit(), 200);
}
