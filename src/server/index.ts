// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { ownData } from './startup';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import { env } from './env';
import { db, one, run } from './db';
import {
  DEMO_HOST,
  cookiesOf,
  doorKey,
  endSessions,
  hosting,
  isDemo,
  isSpace,
  ourPage,
  signInHidden,
  resetPath,
  roleOf,
  whoFrom,
  becomes,
} from './auth';
import { passOn } from './accounts';
import { askWindow } from './emoji';
import { ownerId } from './rbac';
import { mountApi } from './api';
import { mountMcp } from './mcp';
import { mountAssistant, standing } from './assistant';
import { mountPlugins } from './plugins';
import { mountLangs } from './langs';
import { mountRest } from './rest';
import { mountHooks, notify } from './hooks';
import { mentioned, mountTalk } from './talk';
import { called } from './tools';
import { crowded, shut, packed, room } from './rooms';
import { boardFromFile, cleanup } from './boards';
import { mountMove } from './move';
import { LIGHT } from '../shared/proto';
import {
  guardLocal,
  mountLocal,
  openBrowser,
  prepare,
  running,
  stopSharing,
  closedTo,
  gate,
  guestSocket,
} from './local';

// node dist/server.mjs reset-link person@example.com [--no-second-step]   prints a link for setting a new password (deploy/reset-password.sh uses it). With --no-second-step it also switches off the code from the authenticator app, for somebody who lost the phone and the recovery codes
if (process.argv[2] === 'reset-link') {
  const u = one(
    "SELECT id FROM users WHERE email=? AND email NOT LIKE '%@space.invalid'",
    (process.argv[3] ?? '').trim().toLowerCase(),
  );
  if (!u) {
    console.error('No account with this e-mail address.');
    process.exit(1);
  }
  if (process.argv.includes('--no-second-step')) {
    run('UPDATE users SET totp=NULL,totp_last=0 WHERE id=?', u.id);
    run('DELETE FROM recovery WHERE user_id=?', u.id);
    console.error('The second step is off for this account.');
  }
  console.log(`${env.base || `http://localhost:${env.port}`}${resetPath(u.id)}`);
  process.exit(0);
}

// node dist/server.mjs set-owner person@example.com   makes this account the owner of the server, when the one who owned it is gone (deploy/set-owner.sh uses it). The old owner stays as an ordinary account and is signed out
if (process.argv[2] === 'set-owner') {
  const u = one<{ id: string; email: string }>(
    'SELECT id,email FROM users WHERE email=?',
    (process.argv[3] ?? '').trim().toLowerCase(),
  );
  if (!u || isSpace(u) || isDemo(u)) {
    console.error('No account with this e-mail address.');
    process.exit(1);
  }
  const was = ownerId();
  if (was !== u.id) {
    passOn(u.id, null);
    if (was) endSessions(was);
  }
  console.log(`${u.email} owns this server now.`);
  process.exit(0);
}

// node dist/server.mjs signin-link   prints the address of the sign-in page (deploy/signin-link.sh uses it). On a public demo that page is hidden, and this is the way to it
if (process.argv[2] === 'signin-link') {
  console.log(`${env.base || `http://localhost:${env.port}`}/${signInHidden() ? 'in#' + doorKey() : ''}`);
  process.exit(0);
}

// node dist/server.mjs import-board file.handyboard.json [person@example.com]   (a file name of - reads the file from the input) adds a board from a file, with its pictures, to this person's boards; without an address, to those of the owner of the server
if (process.argv[2] === 'import-board') {
  const u = process.argv[4]
    ? one(
        "SELECT id FROM users WHERE email=? AND email NOT LIKE '%@space.invalid'",
        process.argv[4].trim().toLowerCase(),
      )
    : one('SELECT id FROM users WHERE owner=1');
  if (!u) {
    console.error('No such account.');
    process.exit(1);
  }
  let j: any;
  try {
    j = JSON.parse(readFileSync(process.argv[3] === '-' ? 0 : (process.argv[3] ?? ''), 'utf8'));
  } catch {
    j = null;
  }
  const id = Array.isArray(j?.els) ? boardFromFile(u.id, j, String(j.title ?? '').slice(0, 200) || 'Board') : null;
  if (!id) {
    console.error('This is not a board file (.handyboard.json).');
    process.exit(1);
  }
  console.log(`${env.base || `http://localhost:${env.port}`}/b/${id}`);
  process.exit(0);
}

// node dist/server.mjs after-restore   tells tabs that are still open to load the restored boards instead of merging newer content back in
if (process.argv[2] === 'after-restore') {
  run('UPDATE boards SET epoch=?, was=NULL, was_e=NULL', Math.floor(Date.now() / 1000));
  process.exit(0);
}

// A second start of the local app only opens the browser on the one that already runs
if (env.local) {
  const u = await running();
  if (u) {
    console.log('Handy Board is already running.');
    if (!process.argv.includes('--no-open')) openBrowser(u);
    process.exit(0);
  }
}

ownData();

const app = new Hono();
app.use('*', async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Referrer-Policy', 'same-origin');
  c.header('X-Frame-Options', 'DENY');
  if (env.base.startsWith('https:')) c.header('Strict-Transport-Security', 'max-age=31536000');
  if (!c.res.headers.has('Content-Security-Policy'))
    c.header(
      'Content-Security-Policy',
      `default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; font-src 'self' data:; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; connect-src 'self' ws: wss:${env.local ? ' https://*.trycloudflare.com' : ''}; frame-src https://www.youtube-nocookie.com https://www.youtube.com; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`,
    );
});
let port = env.port;
if (env.local) guardLocal(app);
// mountApi comes first: it brings the checks that every /api address needs (same site only, size limits)
mountApi(app);
mountMcp(app);
mountAssistant(app);
mountHooks(app);
mountTalk(app);
mountPlugins(app);
mountLangs(app);
mountRest(app);
if (env.local) mountMove(app);
if (env.local)
  mountLocal(
    app,
    () => port,
    (host) => listen(host, port),
    () => stop(),
  );
becomes.fn = (board, guest, uid) => room(board).becomes(guest, uid);
called.fn = (r, t, m) => {
  if (!standing(r, t, m) && !mentioned(r.id, t, m)) notify(r.id, t, m);
};
app.all('/api/*', (c) => c.json({ error: 'not_found' }, 404));

const dir = [path.join(import.meta.dirname, 'web'), path.join(import.meta.dirname, '../../dist/web')].find(existsSync);
if (dir) {
  /* what a chat shows next to a link: the same for every address, so a link to a board says nothing about the board */
  const safe = (s: string) => s.replace(/[<>&"]/g, ''),
    preview = env.base
      ? [
          ['og:type', 'website'],
          ['og:title', env.name],
          ['og:description', 'A shared whiteboard with sticky notes, voting and a timer, for people and AI agents.'],
          ['og:image', env.base + '/share.png'],
          ['og:image:width', '1200'],
          ['og:image:height', '630'],
        ]
          .map(([k, v]) => `\n<meta property="${k}" content="${safe(v)}">`)
          .join('') + '\n<meta name="twitter:card" content="summary_large_image">'
      : '';
  const rel = path.relative(process.cwd(), dir) || '.';
  const html = () =>
    readFileSync(path.join(dir, 'index.html'), 'utf8').replace(
      '<title>Handy Board</title>',
      `<title>${env.name.replace(/[<&]/g, '')}</title>${preview}`,
    );
  app.use(
    '/assets/*',
    async (c, next) => {
      await next();
      if (c.res.ok) c.header('Cache-Control', 'public, max-age=31536000, immutable');
    },
    serveStatic({ root: rel, precompressed: true }),
  );
  app.use('/fonts/*', serveStatic({ root: rel, precompressed: true }));
  app.use('/pdfjs/*', serveStatic({ root: rel, precompressed: true }));
  for (const f of ['THIRD-PARTY-NOTICES.txt', 'LICENSE.txt', 'LICENSE-EXCEPTION.txt', 'TRADEMARKS.txt'])
    app.get('/' + f, serveStatic({ root: rel, path: f }));
  app.get('/look.js', serveStatic({ root: rel, path: 'look.js' }));
  app.get('/icon.svg', serveStatic({ root: rel, path: 'icon.svg' }));
  app.get('/manifest.webmanifest', serveStatic({ root: rel, path: 'manifest.webmanifest' }));
  app.get('/share.png', serveStatic({ root: rel, path: 'share.png' }));
  app.get('/icon-512.png', serveStatic({ root: rel, path: 'icon-512.png' }));
  app.get('*', (c) => c.html(html(), 200, { 'Cache-Control': 'no-cache' }));
}

const wss = new WebSocketServer({ noServer: true, maxPayload: 24 * 1024 * 1024 });
const upgrade = (req: any, sock: any, head: any) => {
  try {
    enter(req, sock, head);
  } catch (e) {
    console.error('upgrade', e);
    sock.destroy();
  }
};
const enter = (req: any, sock: any, head: any) => {
  sock.on('error', () => sock.destroy());
  const no = (s: string) => {
    sock.write(`HTTP/1.1 ${s}\r\nConnection: close\r\n\r\n`);
    sock.destroy();
  };
  const m = (req.url as string).match(/^\/ws\/([\w-]{6,40})(?:\?|$)/);
  if (!m) return no('404 Not Found');
  const o = req.headers.origin;
  if (o && !ourPage(o, req.headers.host)) return no('403 Forbidden');
  if (env.local && closedTo(req.socket.remoteAddress, (n) => req.headers[n], req.socket.localPort))
    return no('403 Forbidden');
  if (env.local) guestSocket(sock, (n) => req.headers[n]);
  const id = m[1];
  const ck = cookiesOf(req);
  const w = whoFrom(ck, id);
  if (!w || !roleOf(w, id)) return no('401 Unauthorized');
  const host = hosting(w.user, id);
  if (crowded(id, w.id) || (!host && packed(id, w.id))) return no('429 Too Many Requests');
  wss.handleUpgrade(req, sock, head, (ws) => {
    try {
      const e = /[?&]e=(\d{1,12})\b/.exec(req.url),
        v = /[?&]v=(\d{1,4})\b/.exec(req.url);
      room(id).join(
        ws,
        w.id,
        host ? DEMO_HOST : w.name,
        () => roleOf(whoFrom(ck, id), id),
        e ? +e[1] : undefined,
        /[?&]w=1\b/.test(req.url),
        !v || +v[1] < LIGHT,
      );
    } catch (e) {
      console.error(e);
      ws.close(1011);
    }
  });
};
/** Starts listening on one address. In local mode a busy port is not an error: the next one is tried. */
function listen(host: string, p: number, tries = 0): Promise<ReturnType<typeof serve>> {
  return new Promise((ok, no) => {
    const s = serve({ fetch: app.fetch, port: p, hostname: host });
    s.on('upgrade', upgrade);
    s.once('listening', () => ok(s));
    s.once('error', (e: any) =>
      tries > 0 && e.code === 'EADDRINUSE' ? listen(host, p + 1, tries - 1).then(ok, no) : no(e),
    );
  });
}
const server = await listen(env.host, env.port, env.local ? 20 : 0);
port = (server.address() as any).port;
console.log(`${env.name} listens on ${env.host}:${port}${env.base ? `, public address ${env.base}` : ''}`);
if (process.env.DEMO === 'mail' && !env.demoMail && !env.local)
  console.log(
    'DEMO=mail needs SMTP_HOST, MAIL_FROM, OPERATOR_NAME and OPERATOR_CONTACT: whoever collects addresses has to say who they are. The demo is off.',
  );
if (env.demo && !env.operator)
  console.log('The demo is on, but visitors do not see who runs it: set OPERATOR_NAME and OPERATOR_CONTACT.');
if (env.local) {
  gate(((await listen('127.0.0.1', 0)).address() as any).port);
  const u = await prepare(port);
  console.log(`\nOpen the board on this computer:\n  ${u}\n`);
  if (!process.argv.includes('--no-open')) openBrowser(u);
} else if (!one('SELECT 1 FROM users'))
  console.log(
    `\nFirst run. Create the account that owns the server here:\n  ${env.base || `http://localhost:${port}`}/setup#${env.setupToken}\n`,
  );
cleanup();
setInterval(cleanup, 6 * 3600e3).unref();
let bye = false;
const stop = (code = 0) => {
  if (bye) return;
  bye = true;
  for (const f of [shut, stopSharing, () => server.close()])
    try {
      f();
    } catch (e) {
      console.error('closing', e);
    }
  setTimeout(() => {
    // the database is closed in order, so what was written last is in the file itself and not only in the note beside it
    try {
      db.close();
    } catch (e) {
      console.error('closing', e);
    }
    process.exit(code);
  }, 300);
};
process.on('SIGTERM', () => stop());
process.on('SIGINT', () => stop());
const beside = (process as any).parentPort;
beside?.on('message', (e: any) => {
  if (e.data === 'stop') stop();
}); // the desktop app asks this way, also on Windows, where a signal would cut the last save short
if (beside) askWindow(beside);
/** An error of one connection: the other side went away or stopped answering while something was being sent or read. */
const brokenLine = (e: unknown) =>
  [
    'ECONNRESET',
    'EPIPE',
    'ECONNABORTED',
    'ETIMEDOUT',
    'ERR_STREAM_PREMATURE_CLOSE',
    'ERR_STREAM_DESTROYED',
    'ERR_STREAM_WRITE_AFTER_END',
  ].includes((e as { code?: unknown } | null)?.code as string);
// An error that nothing caught. A connection that broke at a bad moment is the trouble of that connection alone and is only written down.
// Anything else may have left the program half-way through a change: what is waiting is saved, and the program ends with an error.
// Whatever runs it starts it again clean: Docker (restart: unless-stopped), systemd (Restart=always), the desktop app (three times a minute, then it says so).
process.on('uncaughtException', (e) => {
  if (brokenLine(e)) return console.error('connection', (e as Error).message);
  console.error('uncaught', e);
  stop(1);
});
// A promise that failed with nobody waiting for it is one task that did not finish (a call to an outside address, an answer to a browser that left). It is written down and the program goes on
process.on('unhandledRejection', (e) => {
  console.error('unhandled', e);
});
