// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** The demo in the browser has no server. What the program would ask a server for is answered in this tab instead: requests to /api and /f, the live connection of a board, and pictures.
 *  This is the only place where the two builds differ in how they reach their data; the rest of the program is the same code. It imports nothing from the program, because it has to stand before the first module asks for anything. */
export type Answer = { status: number; json?: unknown; body?: Blob; headers?: Record<string, string> };
export interface Pipe {
  url: string;
  readyState: number;
  /** set by whoever answers: what the tab sends */ hear: (b: Uint8Array) => void;
  /** set by whoever answers: the tab has closed the connection */ left: () => void;
  open(): void;
  give(b: Uint8Array): void;
  close(code?: number): void;
}
export interface Serve {
  handle(method: string, path: string, query: URLSearchParams, body: unknown): Promise<Answer>;
  socket(p: Pipe): void;
}

let serve!: (s: Serve) => void;
const ready = new Promise<Serve>((ok) => (serve = ok));
/** Called once, when the part that answers is loaded. Requests made before that wait. */
export const serveWith = (s: Serve) => serve(s);
/** The folder this page was opened from: the files of the program lie next to it, whatever the address is. */
export const BASE = new URL('.', location.href.split(/[?#]/)[0]).href;

const real = window.fetch.bind(window);
const ours = (u: string) => {
  try {
    const x = new URL(u, location.href);
    return x.origin === location.origin && /^\/(api|f)\//.test(x.pathname) ? x : null;
  } catch {
    return null;
  }
};
const ask = async (method: string, x: URL, body?: unknown): Promise<Answer> => {
  try {
    return await (await ready).handle(method, x.pathname.replace(/^\/api(?=\/)/, ''), x.searchParams, body);
  } catch (e) {
    console.error(e);
    return { status: 500, json: { error: 'server' } };
  }
};
window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const x = ours(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  if (!x) return real(input, init);
  // languages are plain files next to the program
  const lang = x.pathname.match(/^\/api\/lang\/([\w-]+)$/);
  if (lang && !init?.method) return real(BASE + 'lang/' + lang[1] + '.json');
  let body: unknown = init?.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      body = undefined;
    }
  }
  const a = await ask((init?.method ?? 'GET').toUpperCase(), x, body);
  const empty = a.status === 204 || a.status === 304;
  return new Response(empty ? null : (a.body ?? JSON.stringify(a.json ?? {})), {
    status: a.status,
    headers: { 'Content-Type': a.body ? a.body.type : 'application/json', ...a.headers },
  });
};

/** Stands where a WebSocket would: the same few fields and calls that board/net.ts uses. */
class Tube implements Pipe {
  readyState = 0;
  binaryType = 'arraybuffer';
  onopen: ((e: unknown) => void) | null = null;
  onmessage: ((e: { data: ArrayBuffer }) => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  onerror: null = null;
  hear: (b: Uint8Array) => void = () => {};
  left: () => void = () => {};
  constructor(public url: string) {
    void ready.then((s) => {
      if (this.readyState === 0) s.socket(this);
    });
  }
  send(d: ArrayBuffer | Uint8Array) {
    if (this.readyState === 1) this.hear(d instanceof Uint8Array ? d : new Uint8Array(d));
  }
  open() {
    if (this.readyState !== 0) return;
    this.readyState = 1;
    this.onopen?.({});
  }
  give(b: Uint8Array) {
    if (this.readyState === 1) this.onmessage?.({ data: b.slice().buffer });
  }
  close(code = 1000) {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.left();
    queueMicrotask(() => this.onclose?.({ code }));
  }
}
(window as unknown as { WebSocket: unknown }).WebSocket = Tube;

// A picture with an address of the server gets its bytes from this browser. One element may be given a new address before the old one is here: only the last one counts.
const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src')!,
  attr = HTMLImageElement.prototype.setAttribute,
  turn = new WeakMap<HTMLImageElement, number>();
const show = (img: HTMLImageElement, v: unknown) => {
  const x = typeof v === 'string' && v.startsWith('/') ? ours(v) : null;
  if (!x) {
    turn.delete(img);
    return false;
  }
  const n = (turn.get(img) ?? 0) + 1;
  turn.set(img, n);
  void ask('GET', x).then((a) => {
    if (turn.get(img) !== n) return;
    if (!a.body || a.status !== 200) {
      img.dispatchEvent(new Event('error'));
      return;
    }
    const u = URL.createObjectURL(a.body),
      done = () => {
        URL.revokeObjectURL(u);
        img.removeEventListener('load', done);
        img.removeEventListener('error', done);
      };
    img.addEventListener('load', done);
    img.addEventListener('error', done);
    src.set!.call(img, u);
  });
  return true;
};
Object.defineProperty(HTMLImageElement.prototype, 'src', {
  ...src,
  set(this: HTMLImageElement, v: string) {
    if (!show(this, v)) src.set!.call(this, v);
  },
});
HTMLImageElement.prototype.setAttribute = function (k: string, v: string) {
  if (k.toLowerCase() === 'src' && show(this, v)) return;
  attr.call(this, k, v);
};
