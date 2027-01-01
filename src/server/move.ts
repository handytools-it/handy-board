// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Moving guests from one tunnel to another while they work (local mode only, see local.ts).
 *  A browser keeps its session for one address, so at the new one nobody would know the guest. The page asks here for a ticket: used once, within two minutes, at the new address, it makes the same person come in again, with the same rights, name and place on the board. */
import type { Context, Hono } from 'hono';
import { banned } from './door';
import { adopt, guestRow, ip, limited, secretToken, sha } from './auth';
import { sent } from './http';

/** `from` and `to` are names of addresses, `until` is when the old one closes. All empty when nobody is being moved. */
export const move = { from: null as string | null, to: null as string | null, until: null as number | null };
/** What a page is told when it comes to a board, and what everybody is told when the new address is ready. */
export const moveNews = () =>
  move.from && move.to ? { t: 'move', from: move.from, to: move.to, until: move.until } : null;
export function noMove() {
  move.from = move.to = move.until = null;
  tickets.clear();
}

interface Ticket {
  board: string;
  hash: string;
  keep: string;
  until: number;
}
const tickets = new Map<string, Ticket>(),
  LIFE = 120e3;
const issue = (board: string, hash: string, keep = '') => {
  const now = Date.now();
  for (const [k, t] of tickets) if (t.until < now) tickets.delete(k);
  if (tickets.size > 2000) return null;
  const t = secretToken();
  tickets.set(sha(t), { board, hash, keep, until: now + LIFE });
  return `https://${move.to}/b/${board}#m=${t}`;
};
const here = (c: Context) => !!move.from && c.req.header('host') === move.from;

export function mountMove(app: Hono) {
  /** Asked at the old address by a page whose guest has a quiet moment. `keep` is the page's own note to itself: where it was looking and how it is set. */
  app.post('/api/boards/:id/move', async (c) => {
    if (!here(c)) return c.json({ error: 'gone' }, 409);
    const id = c.req.param('id'),
      g = guestRow(c, id);
    if (!g || banned(id, g.guest_id, g.as_user)) return c.json({ error: 'no_access' }, 403);
    if (limited('move:' + g.hash, 20, 60e3)) return c.json({ error: 'slow_down' }, 429);
    const b = await sent(c, false),
      keep = b.keep && typeof b.keep === 'object' ? JSON.stringify(b.keep) : '';
    if (!here(c)) return c.json({ error: 'gone' }, 409);
    const current = guestRow(c, id);
    if (!current || banned(id, current.guest_id, current.as_user)) return c.json({ error: 'no_access' }, 403);
    const url = issue(id, current.hash, keep.length > 20000 ? '' : keep);
    return url ? c.json({ url }) : c.json({ error: 'slow_down' }, 429);
  });
  /** Used at the new address. The old session stays: another tab may still need it. */
  app.post('/api/boards/:id/arrive', async (c) => {
    if (limited('arrive:' + ip(c), 60, 60e3)) return c.json({ error: 'slow_down' }, 429);
    const b = await sent(c, false),
      h = typeof b.ticket === 'string' ? sha(b.ticket) : '',
      t = tickets.get(h),
      id = c.req.param('id');
    if (!t || t.board !== id || t.until < Date.now()) return c.json({ error: 'no_access' }, 403);
    tickets.delete(h);
    if (!adopt(c, id, t.hash)) return c.json({ error: 'no_access' }, 403);
    return c.json({ ok: true, keep: t.keep ? JSON.parse(t.keep) : null });
  });
  /** Somebody opens an old link, or loads the page again, while the old address still works: it leads to the new one. Whoever is known here stays known there. Without a new part after "#" the browser carries the old one over, and with it the key of the link. */
  app.get('/b/:id', async (c, next) => {
    const id = c.req.param('id');
    if (!here(c) || !/^[\w-]{1,64}$/.test(id)) return next();
    const g = guestRow(c, id),
      k = c.req.query('k');
    c.header('Cache-Control', 'no-store');
    c.header('Referrer-Policy', 'no-referrer');
    return c.redirect(
      (g && issue(id, g.hash)) || `https://${move.to}/b/${id}${k && /^[\w-]{1,100}$/.test(k) ? '#k=' + k : ''}`,
      302,
    );
  });
}
