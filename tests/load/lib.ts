// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, statSync, existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir, loadavg } from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import * as Y from 'yjs';
import * as sync from 'y-protocols/sync';
import * as enc from 'lib0/encoding';
import * as dec from 'lib0/decoding';
export const sleep = (n: number) => new Promise((r) => setTimeout(r, n));
const ROOT = path.join(import.meta.dirname, '..', '..');
export class Srv {
  p!: ChildProcess;
  log = '';
  data = mkdtempSync(path.join(tmpdir(), 'kba-'));
  B: string;
  own = '';
  constructor(public port: number) {
    this.B = `http://127.0.0.1:${port}`;
  }
  async start(extra: string[] = []) {
    this.p = spawn(
      process.execPath,
      ['--no-warnings', ...extra, path.join(ROOT, process.env.DIST ?? 'dist', 'server.mjs')],
      {
        cwd: ROOT,
        env: { ...process.env, DATA_DIR: this.data, PORT: String(this.port), SETUP_TOKEN: 't', BASE_URL: '' },
      },
    );
    const say = (d: any) => (this.log += d);
    this.p.stderr!.on('data', say);
    this.p.stdout!.on('data', () => {});
    const t = performance.now();
    for (;;) {
      try {
        if ((await fetch(this.B + '/api/health')).ok) break;
      } catch {
        await sleep(20);
      }
      if (performance.now() - t > 20000) throw new Error('no start ' + this.log);
    }
    return performance.now() - t;
  }
  kill(s: NodeJS.Signals = 'SIGKILL') {
    return new Promise<void>((r) => {
      if (this.p.exitCode !== null || this.p.signalCode) return r();
      this.p.once('exit', () => r());
      this.p.kill(s);
    });
  }
  async end() {
    await this.kill((process.env.ENDSIG as NodeJS.Signals) ?? 'SIGKILL');
    rmSync(this.data, { recursive: true, force: true });
  }
  async req(p: string, b?: any, ck = this.own, m = 'POST') {
    const r = await fetch(this.B + '/api' + p, {
      method: m,
      headers: { 'content-type': 'application/json', cookie: ck },
      body: m === 'GET' ? undefined : JSON.stringify(b ?? {}),
    });
    return {
      s: r.status,
      ck: r.headers
        .getSetCookie()
        .map((c) => c.split(';')[0])
        .join('; '),
      b: (await r.json().catch(() => null)) as any,
    };
  }
  async setup() {
    this.own = (
      await this.req('/setup', { token: 't', name: 'Szef', email: 'a@example.com', password: 'dlugie-haslo-1' }, '')
    ).ck;
  }
  async board(els?: any[]) {
    const r = await this.req('/boards', { title: 'B', els });
    if (!r.b?.id) throw new Error('board ' + JSON.stringify(r));
    const id = r.b.id;
    await this.req(`/boards/${id}/links`, { role: 'edit', on: true });
    const key = (await this.req(`/boards/${id}/share`, null, this.own, 'GET')).b.links[0].token;
    return { id, key };
  }
  async guest(b: { id: string; key: string }, name: string) {
    const r = await this.req(`/boards/${b.id}/enter`, { key: b.key, name }, '');
    if (r.s !== 200) throw new Error('enter ' + r.s + JSON.stringify(r.b));
    return r.ck;
  }
  cpu() {
    const t = execFileSync('ps', ['-o', 'time=', '-p', String(this.p.pid)], { encoding: 'utf8' }).trim();
    return t.split(':').reduce((a, x) => a * 60 + +x, 0);
  }
  rss() {
    return Math.round(
      +execFileSync('ps', ['-o', 'rss=', '-p', String(this.p.pid)], { encoding: 'utf8' }).trim() / 1024,
    );
  }
  dbSize() {
    return ['board.db', 'board.db-wal'].map((f) => {
      const p = path.join(this.data, f);
      return existsSync(p) ? +(statSync(p).size / 1e6).toFixed(1) : 0;
    });
  }
}
export const step1 = (d?: Y.Doc) => {
  const e = enc.createEncoder();
  enc.writeVarUint(e, 0);
  sync.writeSyncStep1(e, d ?? new Y.Doc());
  return enc.toUint8Array(e);
};
/** a raw connection that only counts, and looks for time marks in text */
export class Raw {
  ws!: WebSocket;
  got = 0;
  first = 0;
  closed = 0;
  lag: number[] = [];
  big = 0;
  crowd = false;
  constructor(
    public port: number,
    public id: string,
    public ck: string,
  ) {}
  open(hello?: Uint8Array, onSync?: () => void) {
    return new Promise<void>((ok, no) => {
      const w = (this.ws = new WebSocket(`ws://127.0.0.1:${this.port}/ws/${this.id}`, {
        headers: { cookie: this.ck },
        perMessageDeflate: false,
      }));
      w.on('error', no);
      w.on('close', (c) => {
        this.closed = c || 1;
      });
      w.on('open', () => {
        if (hello) w.send(hello);
        ok();
      });
      w.on('message', (m: Buffer) => {
        this.got += m.length;
        if (m[0] === 0 && m[1] === 1) {
          this.big = m.length;
          onSync?.();
        }
        if (m[0] === 0 && m[1] === 2) {
          let i = 0;
          const now = Date.now();
          while ((i = m.indexOf('T#', i)) >= 0) {
            const t = +m.subarray(i + 2, i + 15).toString();
            if (t > 1e12) this.lag.push(now - t);
            i += 15;
          }
        }
      });
    });
  }
  aware(clientID: number, clock: number, o: any) {
    const s = enc.createEncoder();
    enc.writeVarUint(s, 1);
    enc.writeVarUint(s, clientID);
    enc.writeVarUint(s, clock);
    enc.writeVarString(s, JSON.stringify({ name: 'x', color: '#157A6E', ...o }));
    const e = enc.createEncoder();
    enc.writeVarUint(e, 1);
    enc.writeVarUint8Array(e, enc.toUint8Array(s));
    if (this.ws.readyState === 1) this.ws.send(enc.toUint8Array(e));
  }
  /** make this connection an editor with a real document */
  doc?: Y.Doc;
  edit(d: Y.Doc) {
    this.doc = d;
    d.on('update', (u: Uint8Array, o: any) => {
      if (o === 'net') return;
      const e = enc.createEncoder();
      enc.writeVarUint(e, 0);
      sync.writeUpdate(e, u);
      if (this.ws.readyState === 1) this.ws.send(enc.toUint8Array(e));
    });
  }
}
/** an editor joins and gets the board */
export async function editor(port: number, id: string, ck: string) {
  const r = new Raw(port, id, ck);
  const d = new Y.Doc();
  r.edit(d);
  let done!: () => void;
  const p = new Promise<void>((o) => (done = o));
  await r.open();
  r.ws.on('message', (m: Buffer) => {
    if (m[0] !== 0) return;
    const x = dec.createDecoder(new Uint8Array(m));
    dec.readVarUint(x);
    const out = enc.createEncoder();
    enc.writeVarUint(out, 0);
    const t = sync.readSyncMessage(x, out, d, 'net');
    if (enc.length(out) > 1 && r.ws.readyState === 1) r.ws.send(enc.toUint8Array(out));
    if (t === 1) done();
  });
  r.ws.send(step1(d));
  await p;
  return r;
}
export class Probe {
  l: number[] = [];
  on = true;
  run: Promise<void>;
  constructor(s: Srv, every = 10) {
    this.run = (async () => {
      while (this.on) {
        const t = performance.now();
        try {
          await (await fetch(s.B + '/api/health')).text();
          this.l.push(performance.now() - t);
        } catch {
          /* down */
        }
        await sleep(every);
      }
    })();
  }
  async stop() {
    this.on = false;
    await this.run;
    return stat(this.l);
  }
}
export const stat = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  const q = (p: number) => Math.round((s[Math.min(s.length - 1, Math.floor(s.length * p))] ?? NaN) * 10) / 10;
  return { n: s.length, p50: q(0.5), p95: q(0.95), p99: q(0.99), max: q(1) };
};
export const load = () =>
  loadavg()
    .map((x) => x.toFixed(1))
    .join(' ');
export const lorem = (n: number) => {
  let s = '';
  while (s.length < n) s += Math.random().toString(36).slice(2) + ' ';
  return s.slice(0, n);
};
export const stickies = (n: number, len: number) =>
  Array.from({ length: n }, (_, i) => ({
    id: 'e' + i,
    t: 'sticky',
    x: (i % 100) * 200,
    y: Math.floor(i / 100) * 200,
    w: 180,
    h: 180,
    z: i,
    text: lorem(len),
    color: 'yellow',
  }));
export { Y, readFileSync, writeFileSync };
