// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/**
 * Spaces: a home for the boards of a department or a project. The rules and the reasons are in docs/SPACES.md.
 *
 * A board belongs to a person or to a space. A space owns its boards through a row of its own in `users` (address …@space.invalid, no password),
 * so `boards.owner_id` names it. No person owns a board of a space: who may edit and who manages it is decided in access.ts.
 * Anybody with an account makes a space and leads it. A helper with the permission 'spaces' (rbac.ts) also makes spaces for others and looks after the people of every space, without a way to its boards. The owner of the server may step into any space: then they are in it as a lead that everybody there sees, until they leave (`support`). Leads add and remove people. Whoever is in a space sees all its boards.
 * Somebody outside a space learns nothing about it: its addresses answer exactly as for a space that does not exist.
 */
import type { Context, Hono } from 'hono';
import * as z from 'zod';
import { all, one, run, tx } from './db';
import { rankOn } from './access';
import { env } from './env';
import { SPACE_MAIL, isDemo, isSpace, limited, ownRole, type User } from './auth';
import { Fail, body, boss, fresh, may, user, Email, Name } from './http';
import { can } from './rbac';
import { addressOf } from './people';
import { recheckBoard, recheckOwned } from './rooms';
import { purge } from './boards';
import { newId } from '../shared/types';

export interface Space {
  id: string;
  name: string;
}
/** The space a board lies in, or null for a board of a person. */
export const spaceOf = (board: string): Space | null =>
  one<Space>(
    'SELECT s.id,u.name FROM boards b JOIN spaces s ON s.id=b.owner_id JOIN users u ON u.id=s.id WHERE b.id=?',
    board,
  ) ?? null;
export const inSpace = (uid: string, space: string) =>
  one<{ lead: number; support: number }>(
    'SELECT lead,support FROM space_members WHERE space_id=? AND user_id=?',
    space,
    uid,
  );
const byId = (id: string): Space | null =>
  one<Space>('SELECT s.id,u.name FROM spaces s JOIN users u ON u.id=s.id WHERE s.id=?', id) ?? null;
/** How many spaces one person may lead before they stop making new ones (somebody who looks after all spaces has no such limit), how many a server holds, and how many people fit into one. */
const LED = 20,
  SPACES = 3000,
  PEOPLE = 1000;
const COUNTS =
  '(SELECT count(*) FROM space_members x WHERE x.space_id=s.id AND x.support=0) people,(SELECT count(*) FROM boards b WHERE b.owner_id=s.id AND b.deleted IS NULL) boards';
/** The spaces a person is in. `by` is there until the person has seen that somebody put them into this space. */
export const spacesOf = (uid: string) =>
  all<{
    id: string;
    name: string;
    lead: number;
    support: number;
    people: number;
    boards: number;
    seen: number;
    by: string | null;
  }>(
    `SELECT s.id,u.name,sm.lead,sm.support,sm.seen,(SELECT name FROM users WHERE id=sm.added_by) "by",${COUNTS} FROM space_members sm JOIN spaces s ON s.id=sm.space_id JOIN users u ON u.id=s.id WHERE sm.user_id=? ORDER BY u.name COLLATE NOCASE`,
    uid,
  );
/** Is there a place for one more? */
export const spaceRoom = (id: string) =>
  one<{ n: number }>('SELECT count(*) n FROM space_members WHERE space_id=?', id)!.n < PEOPLE;
/** Somebody with a real account: not a demo visitor, not a space, not the one account of the local app. */
const person = (email: string) => {
  const x = one<{ id: string; email: string; name: string }>('SELECT id,email,name FROM users WHERE email=?', email);
  return x && !isDemo(x) && !isSpace(x) && x.email !== 'local@localhost' ? x : null;
};
const Ids = z.array(z.string().max(80)).max(50).default([]);
/** People picked by name instead of by address. Only those this person could have found (people.ts), so an id seen somewhere is no way to an address. */
const picked = (u: User, ids: string[]) =>
  ids.map((id) => {
    const m = addressOf(u, id);
    if (!m) throw new Fail('no_user', 404);
    return m;
  });
/** The space's own leads. The owner of the server who stepped in is not one of them. */
const leads = (space: string) =>
  one<{ n: number }>('SELECT count(*) n FROM space_members WHERE space_id=? AND lead=1 AND support=0', space)!.n;
/** Is the name in use, as far as this person may know? Only spaces they are in count: "taken" for a space of other people would give its name away, and two teams may both have a "Marketing". `every`: somebody who looks after all spaces sets one up and sees all the names anyway. */
const taken = (u: User, name: string, but = '', every = false) =>
  (every ? all<Space>('SELECT s.id,u.name FROM spaces s JOIN users u ON u.id=s.id') : spacesOf(u.id)).some(
    (s) => s.id !== but && s.name.trim().toLocaleLowerCase() === name.trim().toLocaleLowerCase(),
  );

/** A person leaves a space. Its boards stay as they are, and the person keeps nothing on them: no right given one by one, no visit made with a guest link, no standing agent on their key. Runs inside a transaction of the caller. */
export function takeOut(space: string, uid: string) {
  const here = 'board_id IN (SELECT id FROM boards WHERE owner_id=?)';
  {
    run(`DELETE FROM members WHERE user_id=? AND ${here}`, uid, space);
    run(`DELETE FROM sessions WHERE as_user=? AND ${here}`, uid, space);
    run(`DELETE FROM board_agents WHERE user_id=? AND ${here}`, uid, space);
    run(`DELETE FROM hosts WHERE who=? AND ${here}`, uid, space);
    run('DELETE FROM space_members WHERE space_id=? AND user_id=?', space, uid);
  }
}
const make = (id: string, name: string, now: number) => {
  run(
    "INSERT INTO users(id,email,name,pass,admin,created) VALUES(?,?,?,'',0,?)",
    id,
    `space-${id.toLowerCase()}${SPACE_MAIL}`,
    name,
    now,
  );
  run('INSERT INTO spaces(id,created) VALUES(?,?)', id, now);
};
/** Puts people into a space by the addresses of their accounts. Whoever is put in by somebody else is told so once (`seen`). Runs inside a transaction of the caller: all of them get in or, when something is wrong, nobody. */
function putIn(space: string, emails: string[], lead: boolean, u: User) {
  const missing: string[] = [];
  let added = 0;
  const now = Date.now();
  const here = () => one<{ n: number }>('SELECT count(*) n FROM space_members WHERE space_id=?', space)!.n;
  for (const m of new Set(emails)) {
    if (limited('space-add:' + u.id, can(u, 'spaces') ? 300 : 100, 600e3)) throw new Fail('slow_down', 429);
    const x = person(m);
    if (!x) {
      missing.push(m);
      continue;
    }
    const had = inSpace(x.id, space);
    if (!had && here() >= PEOPLE) throw new Fail('space_full');
    if (!had || had.support || (lead && !had.lead)) added++;
    run(
      'INSERT INTO space_members(space_id,user_id,lead,since,added_by,seen) VALUES(?,?,?,?,?,?) ON CONFLICT DO UPDATE SET lead=CASE WHEN support=1 THEN excluded.lead ELSE max(lead,excluded.lead) END,support=0',
      space,
      x.id,
      lead ? 1 : 0,
      now,
      u.id,
      x.id === u.id ? 1 : 0,
    );
  }
  return { added, missing };
}
/** After a board changed hands: what people left on it who can no longer open it goes too. */
function sweep(board: string) {
  for (const a of all<{ id: string; user_id: string }>('SELECT id,user_id FROM board_agents WHERE board_id=?', board))
    if (rankOn(a.user_id, board) === 0) run('DELETE FROM board_agents WHERE id=?', a.id);
}

type To = { space: string } | { person: string };
/** Hands one board to a space or to a person. `by` is who does it: in a space they are in, they start with the right to manage the board. Runs inside a transaction of the caller, so many boards move together or not at all. `keep` leaves the standing agents of people who still lead the board where it goes. */
function hand(id: string, to: To, by: User, role?: string, keep = false) {
  run('UPDATE boards SET agents=0 WHERE id=?', id); // and says anew whether others may bring their own AI
  run('DELETE FROM hosts WHERE board_id=?', id); // the new owner chooses their own co-hosts
  if ('space' in to) {
    run(
      'UPDATE boards SET owner_id=?,space_role=coalesce(?,space_role),author=coalesce(author,?) WHERE id=?',
      to.space,
      role ?? null,
      by.id,
      id,
    );
    if (inSpace(by.id, to.space)?.support === 0)
      run(
        "INSERT INTO members(board_id,user_id,role) VALUES(?,?,'owner') ON CONFLICT DO UPDATE SET role='owner'",
        id,
        by.id,
      );
    run(
      "UPDATE members SET role='edit' WHERE board_id=? AND role='owner' AND user_id NOT IN (SELECT user_id FROM space_members WHERE space_id=?)",
      id,
      to.space,
    );
    run(
      `DELETE FROM board_agents WHERE board_id=? AND user_id<>?${keep ? ' AND user_id NOT IN (SELECT user_id FROM space_members WHERE lead=1 AND space_id=(SELECT owner_id FROM boards WHERE id=board_agents.board_id))' : ''}`,
      id,
      by.id,
    ); // nobody's key starts to pay for a whole space without them knowing
  } else {
    run('UPDATE boards SET owner_id=? WHERE id=?', to.person, id);
    run('DELETE FROM members WHERE board_id=? AND user_id=?', id, to.person);
    run('DELETE FROM banned WHERE board_id=? AND who=?', id, to.person);
    run("UPDATE members SET role='edit' WHERE board_id=? AND role='owner'", id);
  }
}
/** People who were in the space a board left, and cannot open it any more, lose their visits made with a guest link too. */
function forget(board: string, was: Set<string>) {
  for (const { u } of all<{ u: string }>(
    'SELECT DISTINCT as_user u FROM sessions WHERE board_id=? AND as_user IS NOT NULL',
    board,
  ))
    if (was.has(u) && rankOn(u, board) === 0) run('DELETE FROM sessions WHERE board_id=? AND as_user=?', board, u);
  sweep(board);
}
const peopleOf = (space: string) =>
  all<{ user_id: string }>('SELECT user_id FROM space_members WHERE space_id=?', space).map((x) => x.user_id);

export function mountSpaces(app: Hono) {
  const PATHS = ['/api/spaces', '/api/spaces/*', '/api/boards/:id/space'];
  // The local app has one account and a demo account is alone with its boards: no spaces there
  if (env.local)
    for (const p of PATHS)
      app.all(p, () => {
        throw new Fail('local', 403);
      });
  // Whoever lost a board loses it at once, also when it is open. Only the boards of that space are looked at: anybody may change their own space, and that must not make the server check everybody
  app.use('/api/spaces/:id/people/*', async (c, next) => {
    await next();
    if (c.req.method !== 'GET' && c.res.ok) recheckOwned(c.req.param('id')!);
  });
  const me = (c: Context) => {
    const u = user(c);
    if (isDemo(u)) throw new Fail('demo', 403);
    return u;
  };
  /** The space of this address, for somebody who is in it or looks after all spaces. For everybody else it does not exist. */
  const see = (c: Context) => {
    const u = me(c);
    const sp = byId(c.req.param('id')!);
    const mine = sp ? inSpace(u.id, sp.id) : undefined;
    if (!sp || (!mine && !can(u, 'spaces'))) throw new Fail('gone', 404);
    return { u, sp, mine };
  };
  /** The same, for what only a lead of the space, or somebody who looks after all spaces, may do. Ask after the body was read. */
  const lead = (c: Context) => {
    const x = see(c);
    if (!x.mine?.lead && !can(x.u, 'spaces')) throw new Fail('role', 403);
    return x;
  };

  app.get('/api/spaces', (c) => {
    const u = me(c);
    if (c.req.query('all') === undefined)
      return c.json(
        spacesOf(u.id).map(({ seen, by, support, ...s }) => ({
          ...s,
          lead: !!s.lead,
          ...(support ? { support: true } : {}),
          ...(seen ? {} : { by: by ?? '' }),
        })),
      );
    may(c, 'spaces');
    return c.json(
      all<any>(
        `SELECT s.id,u.name,${COUNTS},(SELECT group_concat(p.name, ', ') FROM space_members x JOIN users p ON p.id=x.user_id WHERE x.space_id=s.id AND x.lead=1 AND x.support=0) leads,EXISTS(SELECT 1 FROM space_members x WHERE x.space_id=s.id AND x.user_id=?) member FROM spaces s JOIN users u ON u.id=s.id ORDER BY u.name COLLATE NOCASE`,
        u.id,
      ).map((s) => ({ ...s, member: !!s.member })),
    );
  });
  // Without `leads` the space is the maker's own and they lead it. Naming other leads, or none, is for somebody who looks after all spaces and sets up a space for others
  app.post('/api/spaces', async (c) => {
    const b = await body(
      c,
      z.object({
        name: Name,
        leads: z.array(Email).max(20).optional(),
        people: z.array(Email).max(50).default([]),
        ids: Ids,
      }),
    );
    const u = me(c);
    if (b.leads) may(c, 'spaces');
    if (limited('space-new:' + u.id, 30, 600e3)) throw new Fail('slow_down', 429);
    if (
      !can(u, 'spaces') &&
      one<{ n: number }>('SELECT count(*) n FROM space_members WHERE user_id=? AND lead=1', u.id)!.n >= LED
    )
      throw new Fail('too_many_spaces');
    if (one<{ n: number }>('SELECT count(*) n FROM spaces')!.n >= SPACES) throw new Fail('too_many_spaces');
    if (taken(u, b.name, '', !!b.leads)) throw new Fail('space_name', 409);
    const first = b.leads ?? [u.email];
    if (first.some((m) => !person(m))) throw new Fail('no_user', 404);
    const id = newId() + newId();
    const { missing } = tx(() => {
      make(id, b.name, Date.now());
      putIn(id, first, true, u);
      return putIn(id, [...b.people, ...picked(u, b.ids)], false, u);
    });
    return c.json({ id, missing });
  });
  app.post('/api/spaces/:id/seen', (c) => {
    const u = me(c);
    run('UPDATE space_members SET seen=1 WHERE space_id=? AND user_id=?', c.req.param('id'), u.id);
    return c.json({ ok: true });
  });
  app.get('/api/spaces/:id', (c) => {
    const { u, sp, mine } = see(c);
    const full = !!mine?.lead || can(u, 'spaces');
    return c.json({
      id: sp.id,
      name: sp.name,
      member: !!mine,
      lead: !!mine?.lead,
      canManage: full,
      support: !!mine?.support,
      boards: one<{ n: number }>('SELECT count(*) n FROM boards WHERE owner_id=? AND deleted IS NULL', sp.id)!.n,
      people: all<any>(
        'SELECT p.id,p.name,p.email,x.lead,x.support,x.since FROM space_members x JOIN users p ON p.id=x.user_id WHERE x.space_id=? ORDER BY x.lead DESC, p.name COLLATE NOCASE',
        sp.id,
      ).map((p) => ({
        id: p.id,
        name: p.name,
        lead: !!p.lead,
        ...(p.support ? { support: true } : {}),
        since: p.since,
        ...(full ? { email: p.email } : {}),
      })),
    });
  });
  app.patch('/api/spaces/:id', async (c) => {
    const b = await body(c, z.object({ name: Name }));
    const { u, sp } = lead(c);
    if (taken(u, b.name, sp.id)) throw new Fail('space_name', 409);
    run('UPDATE users SET name=? WHERE id=?', b.name, sp.id);
    return c.json({ ok: true });
  });
  // A space goes only when no board lies in it. Boards are the work of its people, and no person owns them, so there is nobody they could pass to behind the people's backs
  // A lead deletes their own empty space. Somebody who looks after all spaces may too, after proving once more who they are
  app.delete('/api/spaces/:id', (c) => {
    const { u, sp, mine } = lead(c);
    if (!mine?.lead) fresh(c, u);
    if (one('SELECT 1 FROM boards WHERE owner_id=? AND deleted IS NULL', sp.id)) throw new Fail('has_boards', 409);
    tx(() => {
      for (const b of all<{ id: string }>('SELECT id FROM boards WHERE owner_id=?', sp.id)) purge(b.id);
      run('DELETE FROM users WHERE id=?', sp.id);
    });
    return c.json({ ok: true });
  });
  // A space that still has boards ends together with a decision about them: another space, a new one made on the spot, or a person. Boards from its trash go the same way and stay in the trash. All of it happens or none.
  //   a lead chooses among the spaces they are in and the people of this space
  //   a helper who looks after all spaces chooses any space and any person, but from outside never one that would show them the boards: that would be a way in past its people
  //   the owner of the server chooses anything
  app.post('/api/spaces/:id/close', async (c) => {
    const b = await body(
      c,
      z.object({ to: z.enum(['space', 'new', 'person']), id: z.string().max(80).optional(), name: Name.optional() }),
    );
    const { u, sp, mine } = lead(c);
    if (!mine?.lead) fresh(c, u);
    const people = peopleOf(sp.id),
      /* being in the space is not enough: only its lead decides what a member could not take on their own */ shut =
        !mine?.lead && !u.owner,
      any = can(u, 'spaces');
    let to: To;
    if (b.to === 'person') {
      const x = b.id ? one<{ id: string; email: string }>('SELECT id,email FROM users WHERE id=?', b.id) : undefined;
      if (!x || !person(x.email) || (!any && !people.includes(x.id))) throw new Fail('no_user', 404);
      if (shut && x.id === u.id) throw new Fail('peek', 403);
      to = { person: x.id };
    } else if (b.to === 'space') {
      const at = b.id && b.id !== sp.id && byId(b.id) ? inSpace(u.id, b.id) : undefined;
      if (!b.id || b.id === sp.id || !byId(b.id) || (!at && !any)) throw new Fail('no_space', 404);
      if (shut && at) throw new Fail('peek', 403);
      to = { space: b.id };
    } else {
      if (!b.name) throw new Fail('bad_space');
      if (taken(u, b.name, sp.id)) throw new Fail('space_name', 409);
      to = { space: newId() + newId() };
    }
    const now = Date.now();
    const n = tx(() => {
      if (b.to === 'new' && 'space' in to) {
        make(to.space, b.name!, now);
        /* whoever makes it is alone in it and leads it; only a helper from outside leaves the leads as they were, because leading it would show them the boards */ if (
          shut
        )
          run(
            'INSERT INTO space_members(space_id,user_id,lead,since,added_by,seen) SELECT ?,user_id,1,?,?,0 FROM space_members WHERE space_id=? AND lead=1 AND support=0',
            to.space,
            now,
            u.id,
            sp.id,
          );
        else run('INSERT INTO space_members(space_id,user_id,lead,since) VALUES(?,?,1,?)', to.space, u.id, now);
      }
      const l = all<{ id: string }>('SELECT id FROM boards WHERE owner_id=?', sp.id),
        was = new Set(people);
      for (const x of l) hand(x.id, to, u, undefined, shut && b.to === 'new');
      for (const x of l) forget(x.id, was);
      run('DELETE FROM users WHERE id=?', sp.id);
      return l.length;
    });
    recheckOwned('space' in to ? to.space : to.person);
    return c.json({ boards: n, space: 'space' in to ? to.space : null });
  });
  // People are added by the address of their account. A helper outside the space cannot put themselves into it: its lead does that, or the owner of the server
  app.post('/api/spaces/:id/people', async (c) => {
    const b = await body(
      c,
      z
        .object({ emails: z.array(Email).max(50).default([]), ids: Ids, lead: z.boolean().default(false) })
        .refine((x) => x.emails.length + x.ids.length > 0),
    );
    const { u, sp, mine } = lead(c);
    const to = [...b.emails, ...picked(u, b.ids)];
    if (!mine?.lead && !u.owner && to.includes(u.email)) throw new Fail('ask_lead', 403);
    return c.json(tx(() => putIn(sp.id, to, b.lead, u)));
  });
  // The last lead stays a lead until there is another one. Only the end of that account leaves a space without a lead, and then somebody who looks after all spaces names a new one
  app.patch('/api/spaces/:id/people/:uid', async (c) => {
    const b = await body(c, z.object({ lead: z.boolean() }));
    const { u, sp, mine } = lead(c);
    const uid = c.req.param('uid')!;
    const x = inSpace(uid, sp.id);
    if (!x) throw new Fail('gone', 404);
    if (x.support) throw new Fail('owner_safe', 403);
    if (uid === u.id && !mine?.lead && !u.owner) throw new Fail('ask_lead', 403);
    if (!b.lead && x.lead && leads(sp.id) < 2) throw new Fail('last_lead', 409);
    run('UPDATE space_members SET lead=? WHERE space_id=? AND user_id=?', b.lead ? 1 : 0, sp.id, uid);
    return c.json({ ok: true });
  });
  app.delete('/api/spaces/:id/people/:uid', (c) => {
    const { u, sp, mine } = see(c);
    const uid = c.req.param('uid')!;
    if (uid !== u.id && !mine?.lead && !can(u, 'spaces')) throw new Fail('role', 403);
    const x = inSpace(uid, sp.id);
    if (!x) throw new Fail('gone', 404);
    if (x.support && uid !== u.id) throw new Fail('owner_safe', 403);
    if (x.lead && !x.support && leads(sp.id) < 2) throw new Fail('last_lead', 409);
    tx(() => takeOut(sp.id, uid));
    return c.json({ ok: true });
  });

  // The owner of the server steps into a space to help. They lead it, everybody there sees them on the list of people, and their agents, tokens and webhooks still get nothing from it. Leaving is the same as for anybody else
  app.post('/api/spaces/:id/enter', (c) => {
    const u = boss(c);
    fresh(c, u);
    const sp = byId(c.req.param('id'));
    if (!sp) throw new Fail('gone', 404);
    if (!inSpace(u.id, sp.id))
      run('INSERT INTO space_members(space_id,user_id,lead,since,support) VALUES(?,?,1,?,1)', sp.id, u.id, Date.now());
    return c.json({ ok: true });
  });

  // Where a board lies, and what people of its space may do on it.
  //   in: the person who owns a private board puts it into a space they are in, and from then on manages it there like anybody who is given that right
  //   out, or on to another space: only a lead, because that takes the board away from the people of the space
  //   role alone: whoever manages the board
  const R = z.enum(['view', 'comment', 'edit']);
  app.post('/api/boards/:id/space', async (c) => {
    const b = await body(c, z.object({ space: z.string().max(80).nullable().optional(), role: R.optional() }));
    const u = me(c),
      id = c.req.param('id')!;
    const role = ownRole(u, id);
    if (role !== 'owner') throw new Fail(role ? 'role' : 'no_access', 403);
    const from = spaceOf(id)?.id ?? null;
    if (b.space === undefined || b.space === from) {
      if (!from || !b.role) throw new Fail('bad_space');
      run('UPDATE boards SET space_role=? WHERE id=?', b.role, id);
      recheckBoard(id);
      return c.json({ ok: true });
    }
    const to = b.space;
    if (from && !inSpace(u.id, from)?.lead) throw new Fail('lead', 403);
    if (to && !inSpace(u.id, to)) throw new Fail('gone', 404);
    const was = new Set(from ? peopleOf(from) : []);
    tx(() => {
      hand(id, to ? { space: to } : { person: u.id }, u, to ? (b.role ?? (from ? undefined : 'edit')) : undefined);
      forget(id, was);
    });
    recheckBoard(id);
    return c.json({ ok: true });
  });
}
