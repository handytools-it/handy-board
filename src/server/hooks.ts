// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { can, canBy } from './rbac';
import type { Hono } from 'hono';
import { createHmac } from 'node:crypto';
import { lookup } from 'node:dns';
import { isIP } from 'node:net';
import http from 'node:http';
import https from 'node:https';
import * as z from 'zod';
import { all, one, run } from './db';
import { env } from './env';
import { isDemo } from './auth';
import { agentsOff, limited, seal, secretToken, unseal, userRole, who } from './auth';
import { newId, roleRank, type Msg, type Thread } from '../shared/types';
import { feed } from './feed';
import { journaled } from './journal';
import { room } from './rooms';
import { privateAddr, privateName } from '../shared/roles';

/**
 * A webhook tells somebody's own program that something happened. Every message is signed with a secret.
 * Kind "request": a person called an agent in a comment, and only that one comment leaves the server.
 * Kind "changes": elements of one chosen board changed; the message carries them as the person who added the webhook may see them.
 */
interface Hook {
  kind: 'request' | 'changes';
  id: string;
  user_id: string;
  board_id: string | null;
  url: string;
  secret_enc: string;
  created: number;
  last_at: number | null;
  last_status: number | null;
  /** kind "changes": the change up to which everything has arrived; kept on the disk, so a restart loses nothing */ sent:
    number | null;
  admin?: number;
}
export const CALL = /@(agent|ai)\b/i;
export const sign = (secret: string, at: number, body: string) =>
  'sha256=' + createHmac('sha256', secret).update(`${at}.${body}`).digest('hex');
const parse = (s: unknown): URL | null => {
  try {
    const u = new URL(String(s));
    return ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password && String(s).length <= 500 ? u : null;
  } catch {
    return null;
  }
};
const resolve = (host: string) =>
  new Promise<string[]>((ok) => lookup(host, { all: true }, (e, l) => ok(e ? [] : l.map((a) => a.address))));
/** People who do not run the server may only point a webhook at the public internet, so it cannot be used to reach what sits next to the server. */
async function refused(u: URL, admin: boolean): Promise<string | null> {
  if (admin) return null;
  const h = u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (u.protocol !== 'https:' || privateName(h)) return 'url_admin_only';
  if (isIP(h)) return privateAddr(h) ? 'url_admin_only' : null;
  const l = await resolve(h);
  return !l.length ? 'bad_url' : l.some(privateAddr) ? 'url_admin_only' : null;
}

/** One try. The address is checked again at the moment of connecting, so a name cannot point somewhere else between the check and the call. Gives the HTTP status, 0 when nothing answered, -1 when the address is not allowed. */
function send(u: URL, admin: boolean, headers: Record<string, string>, body: string): Promise<number> {
  return new Promise((done) => {
    const h = u.hostname.replace(/^\[|\]$/g, '');
    if (!admin && (u.protocol !== 'https:' || privateName(h.toLowerCase()) || (isIP(h) && privateAddr(h))))
      return done(-1);
    let no = false;
    const guard = (host: string, o: any, cb: any) =>
      lookup(host, o, (e: any, a: any, f: any) => {
        if (!e && !admin && (Array.isArray(a) ? a.some((x) => privateAddr(x.address)) : privateAddr(a))) {
          no = true;
          return cb(new Error('address not allowed'));
        }
        cb(e, a, f);
      });
    const q = (u.protocol === 'https:' ? https : http).request(
      u,
      {
        method: 'POST',
        headers: { ...headers, 'Content-Length': String(Buffer.byteLength(body)) },
        lookup: guard as any,
        timeout: 5000,
        agent: false,
      },
      (r) => {
        clearTimeout(most);
        done(r.statusCode ?? 0);
        r.destroy();
      },
    );
    const most = setTimeout(() => q.destroy(new Error('timeout')), 10e3); // an answer that drips in byte by byte is not worth waiting for
    q.on('timeout', () => q.destroy(new Error('timeout')));
    q.on('error', () => {
      clearTimeout(most);
      done(no ? -1 : 0);
    });
    q.end(body);
  });
}
async function deliver(h: Hook, event: string, data: Record<string, unknown>) {
  const u = parse(h.url);
  const admin = canBy(h.user_id, 'network');
  let s = -1;
  if (u) {
    const at = Date.now();
    const body = JSON.stringify({ event, ...data, at });
    const head = {
      'Content-Type': 'application/json',
      'User-Agent': 'HandyBoard',
      'X-HandyBoard-Event': event,
      'X-HandyBoard-Timestamp': String(at),
      'X-HandyBoard-Signature': sign(unseal(h.secret_enc), at, body),
    };
    s = await send(u, admin, head, body);
    if (s === 0 || s >= 500) {
      await new Promise((r) => setTimeout(r, 2000));
      s = await send(u, admin, head, body);
    }
  }
  run('UPDATE hooks SET last_at=?, last_status=? WHERE id=?', Date.now(), s, h.id);
  return s;
}
/** Called after a person's comment is saved. Never waits and never throws: a slow or broken address must not get in the way of commenting. */
export function notify(board: string, t: Thread, m: Msg) {
  if (!CALL.test(m.text)) return;
  const b = one('SELECT title FROM boards WHERE id=? AND deleted IS NULL', board);
  if (!b) return;
  let open: boolean | undefined;
  const seen = () =>
    (open ??= room(board)
      .view(false)
      .threads.some((x) => x.id === t.id)); // a comment on something covered leaves the server only for people who may see what is covered
  for (const h of all<Hook>("SELECT * FROM hooks WHERE kind='request' AND (board_id IS NULL OR board_id=?)", board)) {
    const role = userRole(h.user_id, board);
    if (!role || (roleRank[role] < roleRank.edit && !seen()) || limited('hook:' + h.id, 30, 60e3)) continue;
    deliver(h, 'request', {
      board_id: board,
      board_title: b.title,
      thread_id: t.id,
      element_id: t.el ?? null,
      by: m.by,
      text: m.text.slice(0, 4000),
      url: `${env.base}/b/${board}`,
    }).catch((e) => console.error('hook', h.id, e?.message));
  }
}

/** Changes wait a moment, so a drag or a sentence goes out as one message. What did not arrive goes out again with the next one, because the cursor moves only after a delivery. */
const GAP = 3000,
  AGAIN = [10e3, 60e3, 300e3];
const lines = new Map<string, { from: number; timer?: NodeJS.Timeout; busy: boolean; more: boolean; fails: number }>();
function changed(board: string, before: number) {
  for (const h of all<Hook>("SELECT * FROM hooks WHERE kind='changes' AND board_id=?", board)) {
    let l = lines.get(h.id);
    if (!l) lines.set(h.id, (l = { from: h.sent ?? before, busy: false, more: false, fails: 0 }));
    if (l.busy) l.more = true;
    else {
      if (l.timer) continue;
      l.timer = setTimeout(() => push(h.id), GAP);
      l.timer.unref();
    }
  }
}
async function push(id: string) {
  const l = lines.get(id);
  const h = one<Hook>('SELECT * FROM hooks WHERE id=?', id);
  if (!l || !h?.board_id) {
    lines.delete(id);
    return;
  }
  l.timer = undefined;
  l.busy = true;
  l.more = false;
  let next = 0;
  const came = (cursor: number) => {
    l.from = cursor;
    l.fails = 0;
    run('UPDATE hooks SET sent=? WHERE id=?', cursor, id);
  };
  try {
    const role = userRole(h.user_id, h.board_id);
    const b = one('SELECT title FROM boards WHERE id=? AND deleted IS NULL', h.board_id);
    if (!role || !b) {
      lines.delete(id);
      return;
    }
    const f = feed(room(h.board_id), roleRank[role] >= roleRank.edit, l.from, 100);
    if (!f.changes.length && !f.reset) {
      came(f.cursor);
      if (f.more || l.more) next = GAP;
    } else {
      const s = await deliver(h, 'changes', {
        board_id: h.board_id,
        board_title: b.title,
        url: `${env.base}/b/${h.board_id}`,
        since: l.from,
        ...f,
      });
      if (s >= 200 && s < 300) {
        came(f.cursor);
        if (f.more || l.more) next = GAP;
      } else next = AGAIN[l.fails++] ?? 0;
    }
  } catch (e) {
    console.error('hook', id, (e as Error)?.message);
  } finally {
    l.busy = false;
    if (next && lines.get(id) === l) {
      l.timer = setTimeout(() => push(id), next);
      l.timer.unref();
    }
  }
}

export function mountHooks(app: Hono) {
  journaled.fn = changed;
  // what had not arrived when the server stopped goes out now, one webhook after another
  all<Hook & { jseq: number }>(
    "SELECT h.*, b.jseq FROM hooks h JOIN boards b ON b.id=h.board_id WHERE h.kind='changes' AND b.deleted IS NULL AND h.sent<b.jseq",
  ).forEach((h, i) => {
    const l = { from: h.sent!, busy: false, more: false, fails: 0, timer: undefined as NodeJS.Timeout | undefined };
    lines.set(h.id, l);
    l.timer = setTimeout(() => push(h.id), GAP + i * 500);
    l.timer.unref();
  });
  const me = (c: any) => who(c)?.user;
  const pub = (h: Hook) => ({
    id: h.id,
    kind: h.kind,
    url: h.url,
    board_id: h.board_id,
    board:
      h.board_id && userRole(h.user_id, h.board_id)
        ? (one('SELECT title FROM boards WHERE id=?', h.board_id)?.title ?? null)
        : null,
    last_at: h.last_at,
    last_status: h.last_status,
  });
  app.get('/api/hooks', (c) => {
    const u = me(c);
    return u
      ? c.json(all<Hook>('SELECT * FROM hooks WHERE user_id=? ORDER BY created', u.id).map(pub))
      : c.json({ error: 'login' }, 401);
  });
  app.post('/api/hooks', async (c) => {
    let u = me(c);
    if (!u) return c.json({ error: 'login' }, 401);
    if (limited('hooks:' + u.id, 20, 60e3)) return c.json({ error: 'slow_down' }, 429);
    const b = z
      .object({
        url: z.string().max(500),
        board_id: z.string().max(60).nullish(),
        kind: z.enum(['request', 'changes']).default('request'),
      })
      .safeParse(await c.req.json().catch(() => ({})));
    u = me(c);
    if (!u) return c.json({ error: 'login' }, 401);
    if (!b.success) return c.json({ error: 'bad_url' }, 400);
    if (isDemo(u)) return c.json({ error: 'demo' }, 403);
    const url = parse(b.data.url);
    if (!url) return c.json({ error: 'bad_url' }, 400);
    const network = can(u, 'network');
    const err = await refused(url, network);
    u = me(c);
    if (!u) return c.json({ error: 'login' }, 401);
    if (network && !can(u, 'network')) return c.json({ error: 'url_admin_only' }, 400);
    if (err) return c.json({ error: err }, 400);
    if (b.data.kind === 'changes' && !b.data.board_id) return c.json({ error: 'bad_board' }, 400);
    if (b.data.board_id && !userRole(u.id, b.data.board_id))
      return c.json({ error: agentsOff(u.id, b.data.board_id) ? 'agents_off' : 'no_access' }, 403);
    if ((one('SELECT count(*) n FROM hooks WHERE user_id=?', u.id)?.n ?? 0) >= 10)
      return c.json({ error: 'too_many' }, 400);
    const id = newId(),
      secret = secretToken();
    run(
      'INSERT INTO hooks(id,kind,user_id,board_id,url,secret_enc,created,sent) VALUES(?,?,?,?,?,?,?,(SELECT jseq FROM boards WHERE id=?))',
      id,
      b.data.kind,
      u.id,
      b.data.board_id || null,
      url.href,
      seal(secret),
      Date.now(),
      b.data.board_id || null,
    );
    return c.json({ id, secret });
  });
  app.delete('/api/hooks/:id', (c) => {
    const u = me(c);
    if (!u) return c.json({ error: 'login' }, 401);
    run('DELETE FROM hooks WHERE id=? AND user_id=?', c.req.param('id'), u.id);
    return c.json({ ok: true });
  });
  app.post('/api/hooks/:id/test', async (c) => {
    const u = me(c);
    if (!u) return c.json({ error: 'login' }, 401);
    if (limited('hooktest:' + u.id, 10, 60e3)) return c.json({ error: 'slow_down' }, 429);
    const h = one<Hook>('SELECT * FROM hooks WHERE id=? AND user_id=?', c.req.param('id'), u.id);
    if (!h) return c.json({ error: 'not_found' }, 404);
    return c.json({ status: await deliver(h, 'ping', {}) });
  });
}
