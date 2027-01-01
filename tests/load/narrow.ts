// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** A pretend way in through a tunnel, for measuring what happens when many people come at once: everything they get squeezes through one upload, the way is long, and only so many requests may be under way at the same moment. What is above that is answered with 429 and never reaches the server, as the free tunnels of Cloudflare do (200, says their documentation; whether an open live connection counts is not written there, so it can be counted or not).
 * Nothing is kept on the way: a real tunnel may keep the program files and give them out itself, which would only make it easier. */
import http from 'node:http';
import http2 from 'node:http2';
import net from 'node:net';
import type { AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';

export interface Way {
  /** port of the server behind it */ to: number;
  /** requests under way at once; 0: no limit */ cap?: number;
  /** open live connections count too */ sockets?: boolean;
  /** the upload of the computer with the board, in Mbit/s; 0: no limit */ mbit?: number;
  /** there and back, in ms */ rtt?: number;
  port?: number;
  /** a key and a certificate open one more door, for a real browser, which speaks HTTP/2 only this way */ tls?: {
    key: string;
    cert: string;
  };
}
export type Kind = 'page' | 'program' | 'api' | 'picture' | 'live';
export const kindOf = (p: string): Kind =>
  p.startsWith('/ws/')
    ? 'live'
    : p.startsWith('/api/')
      ? 'api'
      : p.startsWith('/f/')
        ? 'picture'
        : p.startsWith('/b/') || p === '/'
          ? 'page'
          : 'program';
const PIECE = 4096,
  AHEAD = 64 * 1024;
/** One thing that is being sent: its pieces wait here for their turn. */
interface Line {
  q: Buffer[];
  size: number;
  out: (b: Buffer) => void;
  low: () => void;
  end?: () => void;
  gone?: boolean;
}
export async function narrow(w: Way) {
  const cap = w.cap ?? 0,
    half = (w.rtt ?? 0) / 2;
  const seen = {
    asked: {} as Record<string, number>,
    refused: {} as Record<string, number>,
    paths: [] as string[],
    most: 0,
    bytes: {} as Record<string, number>,
  };
  let now = 0,
    live = 0;
  const under = () => now + (w.sockets ? live : 0);
  const add = (o: Record<string, number>, k: string, n = 1) => (o[k] = (o[k] ?? 0) + n);
  const comes = (path: string): boolean => {
    const k = kindOf(path);
    add(seen.asked, k);
    if (cap && under() >= cap) {
      add(seen.refused, k);
      seen.paths.push(path.split('?')[0]);
      return false;
    }
    if (k === 'live') live++;
    else now++;
    seen.most = Math.max(seen.most, under());
    return true;
  };
  // the one upload: everybody's pieces go in turns
  const lines = new Set<Line>();
  let credit = 0,
    at = performance.now();
  const rate = ((w.mbit ?? 0) * 1e6) / 8 / 1000;
  const turn = () => {
    const t = performance.now();
    credit = rate ? Math.min(credit + (t - at) * rate, rate * 40) : Infinity;
    at = t;
    for (let any = true; any && credit > 0;) {
      any = false;
      for (const l of [...lines]) {
        if (credit <= 0) break;
        const b = l.q[0];
        if (!b) {
          lines.delete(l);
          if (l.end) l.end();
          continue;
        }
        any = true;
        // a turn is so many bytes for everybody, as on a real line: many small messages go together, or a live connection would wait much longer than it really does
        let p = b;
        if (b.length > PIECE) {
          p = b.subarray(0, PIECE);
          l.q[0] = b.subarray(PIECE);
        } else {
          let n = 1,
            size = b.length;
          while (n < l.q.length && size + l.q[n].length <= PIECE) size += l.q[n++].length;
          p = n > 1 ? Buffer.concat(l.q.splice(0, n)) : l.q.shift()!;
        }
        l.size -= p.length;
        credit -= p.length;
        if (!l.gone) l.out(p);
        if (l.size < AHEAD) l.low();
        // to the back of the queue
        lines.delete(l);
        lines.add(l);
      }
    }
  };
  const clock = setInterval(turn, 4);
  const line = (out: Line['out'], low: () => void): Line => ({ q: [], size: 0, out, low });
  const put = (l: Line, b: Buffer) => {
    l.q.push(b);
    l.size += b.length;
    lines.add(l);
  };
  const later = (f: () => void) => (half ? setTimeout(f, half) : setImmediate(f));
  const agent = new http.Agent({ keepAlive: true, maxSockets: Infinity });
  const pass = (
    q: http.IncomingMessage | http2.Http2ServerRequest,
    s: http.ServerResponse | http2.Http2ServerResponse,
  ) => {
    const path = q.url ?? '/',
      kind = kindOf(path),
      R = s as http.ServerResponse;
    if (!comes(path)) {
      q.resume();
      later(() => {
        R.writeHead(429, { 'content-type': 'text/plain' });
        R.end('error code: 429');
      });
      return;
    }
    let done = false;
    const over = () => {
      if (done) return;
      done = true;
      now--;
    };
    const head: Record<string, any> = {};
    for (const [k, v] of Object.entries(q.headers)) if (!k.startsWith(':')) head[k] = v;
    head.host = (q.headers[':authority'] as string) ?? q.headers.host;
    later(() => {
      const o = http.request({ host: '127.0.0.1', port: w.to, path, method: q.method, headers: head, agent }, (r) => {
        const h: Record<string, any> = {};
        for (const [k, v] of Object.entries(r.headers))
          if (!['connection', 'keep-alive', 'transfer-encoding'].includes(k)) h[k] = v;
        let first = true;
        const open = () => {
          if (!first) return;
          first = false;
          R.writeHead(r.statusCode!, h);
        };
        const l = line(
          (b) =>
            later(() => {
              open();
              add(seen.bytes, kind, b.length);
              R.write(b);
            }),
          () => r.resume(),
        );
        r.on('data', (b: Buffer) => {
          put(l, b);
          if (l.size > AHEAD * 2) r.pause();
        });
        r.on('end', () => {
          l.end = () => {
            later(() => {
              open();
              R.end();
            });
            over();
          };
          lines.add(l);
        });
        s.on('close', () => {
          l.gone = true;
          if (!r.complete) o.destroy();
          over();
        });
      });
      o.on('error', () => {
        over();
        try {
          R.writeHead(502);
          R.end();
        } catch {
          /* too late to say it */
        }
      });
      q.pipe(o);
    });
  };
  const socks = new Set<{ destroy(): void }>();
  const upgrade = (q: http.IncomingMessage, sock: Duplex, first: Buffer) => {
    const path = q.url ?? '/';
    sock.on('error', () => sock.destroy());
    if (!comes(path)) {
      later(() => sock.end('HTTP/1.1 429 Too Many Requests\r\nContent-Length: 0\r\nConnection: close\r\n\r\n'));
      return;
    }
    socks.add(sock);
    const o = net.connect(w.to, '127.0.0.1');
    const l = line(
      (b) => later(() => sock.writable && (add(seen.bytes, 'live', b.length), sock.write(b))),
      () => o.resume(),
    );
    let done = false;
    const over = () => {
      if (done) return;
      done = true;
      live--;
      l.gone = true;
      socks.delete(sock);
      o.destroy();
      sock.destroy();
    };
    o.on('connect', () =>
      later(() => {
        o.write(
          `${q.method} ${path} HTTP/1.1\r\n` +
            q.rawHeaders.reduce((a, x, i) => a + (i % 2 ? x + '\r\n' : x + ': '), '') +
            '\r\n',
        );
        if (first.length) o.write(first);
        sock.on('data', (b: Buffer) => later(() => o.writable && o.write(b)));
      }),
    );
    o.on('data', (b: Buffer) => {
      put(l, b);
      if (l.size > AHEAD * 2) o.pause();
    });
    o.on('error', over);
    o.on('close', () => {
      // what the server said last (a refusal) still goes out
      l.end = () => later(over);
      lines.add(l);
    });
    sock.on('close', over);
  };
  const listen = (s: net.Server, p = 0) =>
    new Promise<number>((ok) => s.listen(p, '127.0.0.1', () => ok((s.address() as AddressInfo).port)));
  const open = new Set<net.Socket>();
  const track = <T extends net.Server>(s: T) => {
    s.on('connection', (c: net.Socket) => {
      open.add(c);
      c.on('close', () => open.delete(c));
      c.on('error', () => {});
    });
    return s;
  };
  // pages: HTTP/2, many requests side by side as a browser does through a tunnel. Live connections: HTTP/1.1, on a door of their own
  const settings = { settings: { maxConcurrentStreams: 250, initialWindowSize: 4 * 1024 * 1024 } };
  const h2 = track(http2.createServer(settings, pass as any)),
    h1 = track(http.createServer(pass as any)),
    both = w.tls && track(http2.createSecureServer({ ...w.tls, allowHTTP1: true, ...settings }, pass as any));
  for (const x of [h2, both]) x?.on('sessionError', () => {});
  for (const x of [h1, both]) x?.on('upgrade', upgrade as any);
  const port = await listen(h2, w.port),
    wsPort = await listen(h1, w.port ? w.port + 1 : 0),
    tlsPort = both ? await listen(both, w.port ? w.port + 2 : 0) : 0;
  return {
    port,
    wsPort,
    /** one door for a real browser */ tlsPort,
    seen,
    under: () => ({ requests: now, live }),
    /** The way breaks: every live connection ends at once, as when a tunnel program starts again. */
    cut: () => [...socks].forEach((s) => s.destroy()),
    /** Counts from here. */
    fresh: () => {
      seen.asked = {};
      seen.refused = {};
      seen.bytes = {};
      seen.paths = [];
      seen.most = under();
    },
    close: async () => {
      clearInterval(clock);
      agent.destroy();
      for (const x of [h2, h1, both]) x?.close();
      open.forEach((c) => c.destroy());
    },
  };
}
