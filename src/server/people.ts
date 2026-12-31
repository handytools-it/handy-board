// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/**
 * Names suggested when somebody is added to a space or a board.
 *
 * Nobody gets a list of the accounts on this server this way. A person finds only those they already have to do with: people of their spaces, people on their boards, and owners of boards they were added to.
 * Whoever sees all accounts in Settings (rbac.ts) finds everybody. For somebody else's full e-mail address the answer is only whether it has an account, which adding it would tell as well.
 * An address is shown only to those who see it elsewhere: a lead sees those of their space, the owner of a board those of the people added to it.
 */
import type { Hono } from 'hono';
import { all, one } from './db';
import { env } from './env';
import { isDemo, limited, type User } from './auth';
import { user } from './http';
import { can } from './rbac';

export interface Known {
  id: string;
  name: string;
  email?: string;
  /** a space both are in */ via?: string;
}
const REAL = "u.email NOT LIKE '%@space.invalid' AND u.email NOT LIKE '%@demo.invalid' AND u.email<>'local@localhost'";
const everyone = (u: User) => can(u, 'help') || can(u, 'remove') || can(u, 'spaces');
/** Somebody this person may pick by name. */
export function known(u: User): Known[] {
  if (env.local || isDemo(u)) return [];
  if (everyone(u)) return all<Known>(`SELECT id,name,email FROM users u WHERE ${REAL}`);
  return all<{ id: string; name: string; email: string; sees: number; via: string | null }>(
    `WITH sp AS (SELECT space_id id,lead FROM space_members WHERE user_id=?1 AND support=0),
    mine AS (SELECT id FROM boards WHERE owner_id=?1 OR owner_id IN (SELECT id FROM sp WHERE lead=1)),
    k AS (SELECT m.user_id id,sp.lead sees,sp.id via FROM sp JOIN space_members m ON m.space_id=sp.id AND m.support=0
      UNION ALL SELECT m.user_id,1,NULL FROM mine JOIN members m ON m.board_id=mine.id
      UNION ALL SELECT b.owner_id,0,NULL FROM members m JOIN boards b ON b.id=m.board_id WHERE m.user_id=?1)
    SELECT u.id,u.name,u.email,g.sees,(SELECT name FROM users WHERE id=g.via) via FROM (SELECT id,max(sees) sees,min(via) via FROM k GROUP BY id) g JOIN users u ON u.id=g.id WHERE u.id<>?1 AND ${REAL}`,
    u.id,
  ).map((x) => ({ id: x.id, name: x.name, ...(x.sees ? { email: x.email } : {}), ...(x.via ? { via: x.via } : {}) }));
}
/** The address of somebody picked by name, or nothing when this person could not have picked them. */
export const addressOf = (u: User, id: string) =>
  known(u).some((x) => x.id === id)
    ? one<{ email: string }>('SELECT email FROM users WHERE id=?', id)?.email
    : undefined;

const plain = (s: string) =>
  s.normalize('NFD').replace(/\p{M}/gu, '').replace(/ł/g, 'l').replace(/Ł/g, 'L').toLowerCase();
export function mountPeople(app: Hono) {
  /** `q` is what was typed so far; `not` the space whose people are left out. `mail` is there when `q` is a whole address: does it have an account here? */
  app.get('/api/people', (c) => {
    const u = user(c);
    if (env.local || isDemo(u)) return c.json({ people: [] });
    const q = plain((c.req.query('q') ?? '').trim().slice(0, 200)),
      sp = c.req.query('not') ?? '';
    const at =
      sp && (can(u, 'spaces') || one('SELECT 1 FROM space_members WHERE space_id=? AND user_id=?', sp, u.id))
        ? new Set(
            all<{ user_id: string }>('SELECT user_id FROM space_members WHERE space_id=? AND support=0', sp).map(
              (x) => x.user_id,
            ),
          )
        : null;
    const l = known(u),
      rank = (x: Known) => {
        const n = plain(x.name);
        return n.startsWith(q)
          ? 0
          : n.split(/[\s-]+/).some((w) => w.startsWith(q))
            ? 1
            : x.email?.startsWith(q)
              ? 2
              : n.includes(q) || x.email?.includes(q)
                ? 3
                : 9;
      };
    const people = l
      .filter((x) => !at?.has(x.id))
      .map((x) => ({ x, r: rank(x) }))
      .filter((y) => y.r < 9)
      .sort((a, b) => a.r - b.r || a.x.name.localeCompare(b.x.name))
      .slice(0, 20)
      .map((y) => y.x);
    const typed = (c.req.query('q') ?? '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(typed) || people.some((x) => x.email === typed))
      return c.json({ people });
    if (limited('people-mail:' + u.id, 100, 600e3)) return c.json({ people });
    const hit = one<{ id: string }>(`SELECT id FROM users u WHERE email=? AND ${REAL}`, typed);
    return c.json({ people, mail: !!hit, ...(hit && at?.has(hit.id) ? { in: true } : {}) });
  });
}
