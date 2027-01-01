// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** A made-up guest that comes in the way a browser does, without a browser, so that sixty of them fit on one computer. What decides how hard they pull is not copied here but taken from the program itself: public/look.js (a piece of the program that did not come), src/client/api.ts, board/net.ts (the live connection) and board/pics.ts (pictures). Only the browser around them is pretended, and the screens in between (main.tsx, pages/Auth.tsx) are told in a few lines in `enter`.
 * entry.ts starts this file as a separate process and talks to it. */
import { readFileSync } from 'node:fs';
import http2 from 'node:http2';
import WebSocket from 'ws';
import * as Y from 'yjs';
import * as sync from 'y-protocols/sync';
import * as aw from 'y-protocols/awareness';
import * as enc from 'lib0/encoding';
import * as dec from 'lib0/decoding';
import * as gif from 'gifuct-js';
import { elsMap, putEl } from '../../src/shared/ops';

const sleep = (n: number) => new Promise((r) => setTimeout(r, n));
/** The packed client shares these with this file. Loaded twice, Yjs would not know its own documents. */
const SHARED: Record<string, unknown> = {
  yjs: Y,
  'y-protocols/sync': sync,
  'y-protocols/awareness': aw,
  'lib0/encoding': enc,
  'lib0/decoding': dec,
  'gifuct-js': gif,
};
const need = (n: string) => {
  if (!SHARED[n]) throw new Error('the guest does not have ' + n);
  return SHARED[n];
};
export interface Order {
  /** the pretend tunnel: one door for pages, one for live connections */ port: number;
  wsPort: number;
  board: string;
  key: string;
  /** the client code, packed by entry.ts, and look.js */ code: string;
  look: string;
  n: number;
  /** ms to wait before the click */ after: number;
  /** how many pictures the first view shows large */ large: number;
  /** ids of notes this person moves; nothing: only looks */ own: string[];
}
export interface Told {
  n: number;
  /** ms from the click. null: never */ program: number | null;
  board: number | null;
  seen: number | null;
  sharp: number | null;
  /** the page of an error instead of the program, and a page that stayed empty for good */ noPage: number;
  blank: boolean;
  reloads: number;
  /** times the person had to click again, and "No access" with no way on but to load the page again */ clicks: number;
  deadEnd: number;
  refused: Record<string, number>;
  missing: number;
  pictures: number;
  drops: number;
  back: number | null;
  lag: number[];
  bytes: number;
}
type Answer = { status: number; headers: Record<string, any>; body: Buffer };

export class Guest {
  told: Told;
  t0 = 0;
  on = true;
  cookies = new Map<string, string>();
  cache = new Map<string, Buffer>();
  store = new Map<string, string>();
  s!: http2.ClientHttp2Session;
  doc = new Y.Doc();
  net: any;
  m: any;
  cutAt = 0;
  view: { src: string; px: number }[] = [];
  constructor(public o: Order) {
    this.told = {
      n: o.n,
      program: null,
      board: null,
      seen: null,
      sharp: null,
      noPage: 0,
      blank: false,
      reloads: 0,
      clicks: 0,
      deadEnd: 0,
      refused: {},
      missing: 0,
      pictures: 0,
      drops: 0,
      back: null,
      lag: [],
      bytes: 0,
    };
  }
  ms = () => Math.round(performance.now() - this.t0);
  get host() {
    return '127.0.0.1:' + this.o.port;
  }
  ck = () => [...this.cookies].map(([k, v]) => k + '=' + v).join('; ');
  private session() {
    if (!this.s || this.s.closed || this.s.destroyed) {
      this.s = http2.connect('http://' + this.host, { settings: { initialWindowSize: 4 * 1024 * 1024 } });
      this.s.on('error', () => {});
      this.s.setMaxListeners(500);
    }
    return this.s;
  }
  ask(path: string, o: { method?: string; headers?: Record<string, string>; body?: any } = {}): Promise<Answer> {
    const kept = this.cache.get(path);
    if (kept) return Promise.resolve({ status: 200, headers: {}, body: kept });
    return new Promise((ok, no) => {
      const r = this.session().request({
        ':path': path,
        ':method': o.method ?? 'GET',
        'accept-encoding': 'br',
        ...(o.method && o.method !== 'GET' ? { origin: 'http://' + this.host } : {}),
        ...(this.cookies.size ? { cookie: this.ck() } : {}),
        ...o.headers,
      });
      let h: any = {};
      const l: Buffer[] = [];
      r.on('response', (x) => (h = x));
      r.on('data', (b: Buffer) => {
        l.push(b);
        this.told.bytes += b.length;
      });
      r.on('error', no);
      r.on('end', () => {
        for (const c of [h['set-cookie'] ?? []].flat()) {
          const [k, ...v] = c.split(';')[0].split('=');
          this.cookies.set(k, v.join('='));
        }
        const status = h[':status'] ?? 0,
          body = Buffer.concat(l);
        if (status === 429) {
          const k = path.startsWith('/f/')
            ? 'picture'
            : path.startsWith('/api/')
              ? 'api'
              : path.startsWith('/b/')
                ? 'page'
                : 'program';
          this.told.refused[k] = (this.told.refused[k] ?? 0) + 1;
        }
        // what the browser keeps: only what the server allows to keep
        if (status === 200 && /max-age=31536000/.test(h['cache-control'] ?? ''))
          this.cache.set(path, path.startsWith('/f/') ? Buffer.alloc(0) : body);
        ok({ status, headers: h, body });
      });
      r.end(o.body);
    });
  }
  /** One loading of the page, with look.js doing what it does when a piece is refused. True: the program runs. */
  private async page(): Promise<boolean> {
    for (let go = 0; go < 40 && this.on; go++) {
      const h = await this.ask('/b/' + this.o.board).catch(() => null);
      if (!h || h.status !== 200) {
        // an error page of the tunnel: nothing of ours is there, so only the person can try again
        this.told.noPage++;
        await sleep(4000);
        continue;
      }
      const html = h.body.toString();
      const files = [...new Set([...html.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map((m) => m[1]))];
      // the parts without which the page stays empty
      const must = files.filter((f) => /\.(js|css)$/.test(f) && f !== '/look.js');
      let again: (() => void) | null = null;
      const reload = new Promise<'reload'>((r) => (again = () => r('reload')));
      const heard: Record<string, ((e: any) => void)[]> = {};
      let rooted = 0;
      const win = {
        addEventListener: (k: string, f: any) => (heard[k] ??= []).push(f),
        document: {
          getElementById: () => ({ childElementCount: rooted }),
          documentElement: { style: { setProperty() {} } },
          querySelector: () => null,
        },
      };
      const store = {
        getItem: (k: string) => this.store.get(k) ?? null,
        setItem: (k: string, v: string) => void this.store.set(k, v),
        removeItem: (k: string) => void this.store.delete(k),
      };
      let bad = 0,
        looks = true;
      const errors: any[] = [];
      const say = (e: any) => (heard.error ? heard.error.forEach((f) => f(e)) : errors.push(e));
      const got = files.map(async (f) => {
        const r = await this.ask(f).catch(() => ({ status: 0 }) as Answer);
        if (f === '/look.js') {
          if (r.status !== 200) looks = false;
          else
            new Function(
              'localStorage',
              'sessionStorage',
              'location',
              'document',
              'addEventListener',
              'setTimeout',
              this.o.look,
            )(
              { getItem: () => null },
              store,
              { reload: () => again!() },
              win.document,
              win.addEventListener,
              setTimeout,
            );
          errors.splice(0).forEach(say);
          return;
        }
        if (r.status === 200 || !must.includes(f)) return;
        bad++;
        // a part that is brought in by another part says so at the script that stands in the page
        say({
          target: f.endsWith('.css')
            ? { tagName: 'LINK', rel: 'stylesheet', src: f, href: f }
            : { tagName: 'SCRIPT', src: f },
        });
      });
      const all = Promise.all(got).then(() => 'all' as const);
      let w: string = await Promise.race([all, reload]);
      if (w === 'all' && !bad) {
        rooted = 1;
        return true;
      }
      // whatever look.js decides, it decides within a few seconds
      if (w === 'all') w = await Promise.race([reload, sleep(9000).then(() => 'never')]);
      if (w === 'reload') {
        this.told.reloads++;
        continue;
      }
      this.told.blank = true;
      if (!looks) this.told.noPage++;
      this.store.clear();
      await sleep(5000); // the person looks at an empty page and loads it again
    }
    return false;
  }
  /** The browser around the real code of the client. */
  private around() {
    const me = this;
    const fetch = async (u: string, o: any = {}) => {
      const r = await me.ask(u, { method: o.method, headers: o.headers, body: o.body });
      return new Response([204, 304].includes(r.status) ? null : new Uint8Array(r.body), {
        status: r.status || 599,
        headers: Object.fromEntries(
          Object.entries(r.headers).filter(
            ([k, v]) => !k.startsWith(':') && typeof v === 'string' && k !== 'content-length',
          ),
        ) as any,
      });
    };
    class Img {
      naturalWidth = 0;
      naturalHeight = 0;
      width = 0;
      height = 0;
      onload?: () => void;
      onerror?: (e: any) => void;
      removeAttribute() {}
      set src(u: string) {
        me.ask(u).then(
          (r) => {
            if (r.status !== 200) return this.onerror?.(new Error('picture ' + r.status));
            const k = /\.s\.\w+$/.test(u) ? 512 : 2400;
            this.width = this.naturalWidth = k;
            this.height = this.naturalHeight = k * 0.75;
            this.onload?.();
          },
          (e) => this.onerror?.(e),
        );
      }
    }
    class Sock extends WebSocket {
      constructor(u: string) {
        super(u.replace(/^ws:\/\/[^/]+/, 'ws://127.0.0.1:' + me.o.wsPort), {
          headers: { cookie: me.ck(), host: me.host },
          perMessageDeflate: false,
        });
        this.on('error', () => {});
        this.on('unexpected-response', () => {
          me.told.refused.live = (me.told.refused.live ?? 0) + 1;
          this.terminate();
        });
        this.on('message', (b: any) => (me.told.bytes += b.byteLength ?? 0));
      }
    }
    const win: any = {
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
      addEventListener() {},
      removeEventListener() {},
    };
    const store = { getItem: () => null, setItem() {}, removeItem() {} };
    const names: Record<string, any> = {
      window: win,
      document: {
        hidden: false,
        addEventListener() {},
        removeEventListener() {},
        createElement: () => ({
          width: 0,
          height: 0,
          getContext: () => ({ drawImage() {} }),
          toBlob: (f: any) => f(null),
        }),
      },
      location: {
        protocol: 'http:',
        host: me.host,
        hash: '',
        href: 'http://' + me.host + '/',
        reload() {
          me.told.reloads++;
        },
      },
      sessionStorage: store,
      localStorage: store,
      navigator: { userAgent: '', deviceMemory: 8 },
      matchMedia: () => ({ matches: false }),
      addEventListener() {},
      dispatchEvent() {},
      WebSocket: Sock,
      Image: Img,
      HTMLImageElement: Img,
      HTMLCanvasElement: class {},
      fetch,
    };
    const mod = { exports: {} as any };
    new Function('module', 'exports', 'require', ...Object.keys(names), this.o.code)(
      mod,
      mod.exports,
      need,
      ...Object.values(names),
    );
    return (this.m = mod.exports);
  }
  async enter() {
    await sleep(this.o.after);
    this.t0 = performance.now();
    if (!(await this.page())) return;
    this.told.program = this.ms();
    const { api, Net, pics } = this.around();
    const id = this.o.board;
    for (;;) {
      if (
        await api('/me').then(
          () => true,
          () => false,
        )
      )
        break;
      await sleep(3000); // main.tsx
    }
    await api(`/boards/${id}`).catch(() => {});
    api(`/boards/${id}/peek`, { body: { key: this.o.key } }).catch(() => {});
    for (;;) {
      if (
        await api(`/boards/${id}/enter`, { body: { key: this.o.key, name: 'Gość ' + this.o.n } }).then(
          () => true,
          () => false,
        )
      )
        break;
      this.told.clicks++;
      await sleep(3000); // the form says that it did not work, and the person clicks again
    }
    for (;;) {
      if (
        await api(`/boards/${id}`).then(
          () => true,
          () => false,
        )
      )
        break;
      this.told.deadEnd++; // "No access": the way on is to load the page again
      await sleep(5000);
      if (!(await this.page())) return;
      await api('/me').catch(() => {});
    }
    let was = true;
    this.net = new Net(id, this.doc, {
      status: () => {
        const on = this.net?.status === 'on';
        if (was && !on && this.told.board !== null) this.told.drops++;
        if (on && !was && this.cutAt) {
          this.told.back = Math.round(performance.now() - this.cutAt);
          this.cutAt = 0;
        }
        was = on;
      },
      role() {},
      live() {},
      synced: () => {
        this.told.board = this.ms();
        for (const p of ['vote', 'ask']) api(`/boards/${id}/${p}`).catch(() => {});
        void this.look(pics);
      },
    });
    this.doc.on('update', (u: Uint8Array, o: any) => {
      if (o !== this.net || this.told.board === null) return;
      const b = Buffer.from(u.buffer, u.byteOffset, u.byteLength);
      for (let i = b.indexOf('T#'); i >= 0; i = b.indexOf('T#', i + 15)) {
        const t = +b.subarray(i + 2, i + 15).toString();
        if (t > 1e12 && Date.now() - t < 120e3) this.told.lag.push(Date.now() - t);
      }
    });
  }
  /** What Board.tsx does when it paints: says which pictures the screen shows and how large they are. */
  private async look(pics: any) {
    const l: string[] = [];
    elsMap(this.doc).forEach((e) => {
      const src = e.get('src');
      if (typeof src === 'string') l.push(e.get('t') === 'pdf' ? src.replace(/\.pdf$/, '.p1.jpg') : src);
    });
    this.view = l.map((src, i) => ({ src, px: i < this.o.large ? 1400 : 300 }));
    this.told.pictures = l.length;
    let due = true;
    pics.onImage(
      () => (due = true),
      () => false,
    );
    while (this.on) {
      if (due) {
        due = false;
        let here = 0,
          sharp = 0,
          bad = 0;
        pics.startWishes();
        for (const v of this.view) {
          const p = pics.picture(v.src, v.px);
          if (p.img) here++;
          if (p.img && (v.px <= pics.SMALL || p.img.naturalWidth > pics.SMALL)) sharp++;
          if (p.state === 'bad') bad++;
        }
        pics.fetchWishes();
        this.told.missing = bad;
        if (here === this.view.length) this.told.seen ??= this.ms();
        if (sharp === this.view.length) {
          this.told.sharp ??= this.ms();
        }
      }
      await sleep(16);
    }
  }
  /** Writes something now and then, marked with the time, so that the others can say how late it came. */
  async work() {
    if (this.o.own.length)
      this.doc.transact(() =>
        this.o.own.forEach((k, i) =>
          putEl(this.doc, {
            id: k,
            t: 'sticky',
            x: -900 - 200 * (this.o.n % 50),
            y: i * 200,
            w: 180,
            h: 180,
            z: 1e5 + i,
            color: 'yellow',
            text: '',
          } as any),
        ),
      );
    while (this.on && this.o.own.length) {
      await sleep(600 + Math.random() * 800);
      const e = elsMap(this.doc).get(this.o.own[Math.floor(Math.random() * this.o.own.length)]);
      if (e && this.net?.status === 'on') e.set('text', 'T#' + Date.now());
    }
  }
  stop() {
    this.on = false;
    this.net?.destroy();
    this.s?.destroy();
  }
}

if (process.send) {
  const all: Guest[] = [];
  process.on('disconnect', () => process.exit(0));
  process.on('message', (q: any) => {
    if (q.enter) {
      const code = readFileSync(q.code, 'utf8'),
        look = readFileSync(q.look, 'utf8');
      for (const o of q.enter) {
        const g = new Guest({ ...o, code, look });
        all.push(g);
        void g.enter().then(() => g.work());
      }
    }
    if (q.cut) for (const g of all) g.cutAt = performance.now();
    if (q.tell) process.send!(all.map((g) => g.told));
    if (q.lag) for (const g of all) g.told.lag = [];
    if (q.stop) {
      all.forEach((g) => g.stop());
      setTimeout(() => process.exit(0), 200);
    }
  });
}
