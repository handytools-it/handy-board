// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/**
 * Who may do what on a board. This is the one place that decides it: the list of a person's boards and the check of a single board are the same SQL, so they cannot drift apart.
 *
 * A board belongs to a person or to a space (`boards.owner_id` names either; a space has a row of its own in `users`). The highest of these counts:
 *   4 manage   the person who owns a private board; a lead of the space that owns the board; somebody of that space who was given "manage" on this board (`members.role = 'owner'`)
 *   3 edit, 2 comment, 1 view   a person added to the board one by one (`members`), or what the board lets people of its space do (`boards.space_role`)
 * Somebody shown out of a board (`banned`) has nothing, unless they own it or lead its space. "Manage" in `members` counts only for people of the owning space; anywhere else it is plain "edit".
 * What acts in a person's name (agents, tokens, webhooks, the built-in assistant) hands the content of the board to a program or a company that the owner has not chosen. So it works only for whoever manages the board, until they allow it to the others (`boards.agents`, off on every board).
 * Outside this file the number 4 is the role 'owner', as it always was: whoever has it manages the board.
 * A co-host (`hosts`, chosen by somebody who manages the board) also gets the role 'owner' while they are on the board, see roleOf in auth.ts. rankOn never says 4 for them, so what belongs to the owner alone asks rankOn: the trash, handing over, moving to a space, and what agents do.
 */
import { all, one } from './db';
import type { Role } from '../shared/types';

const N = `CASE WHEN b.owner_id=?1 THEN 4 WHEN sm.lead=1 THEN 4 WHEN EXISTS(SELECT 1 FROM banned x WHERE x.board_id=b.id AND x.who=?1) THEN 0 ELSE max(CASE m.role WHEN 'owner' THEN CASE WHEN sm.user_id IS NULL THEN 3 ELSE 4 END WHEN 'edit' THEN 3 WHEN 'comment' THEN 2 WHEN 'view' THEN 1 ELSE 0 END, CASE WHEN sm.user_id IS NULL THEN 0 ELSE CASE b.space_role WHEN 'edit' THEN 3 WHEN 'comment' THEN 2 WHEN 'view' THEN 1 ELSE 0 END END) END`;
/** What agents, tokens and webhooks act on leaves out spaces the owner of the server only stepped into. */
const from = (tools: boolean) =>
  `FROM boards b INDEXED BY board_rule LEFT JOIN members m ON m.board_id=b.id AND m.user_id=?1 LEFT JOIN space_members sm ON sm.space_id=b.owner_id AND sm.user_id=?1${tools ? ' AND sm.support=0' : ''}`;
/** The boards that can concern a person at all, each part found through an index. */
const NEAR =
  'b.id IN (SELECT id FROM boards WHERE owner_id=?1 UNION SELECT board_id FROM members WHERE user_id=?1 UNION SELECT x.id FROM space_members y JOIN boards x ON x.owner_id=y.space_id WHERE y.user_id=?1)';
/** The same number for what acts in a person's name. */
const T = `CASE WHEN ${N}=4 OR b.agents=1 THEN ${N} ELSE 0 END`;
export const ROLES: (Role | null)[] = [null, 'view', 'comment', 'edit', 'owner'];

/** 0 to 4 for one person on one board. `trashed` asks about a board that lies in the trash, `tools` about what acts in the person's name. */
export const rankOn = (uid: string, board: string, o: { trashed?: boolean; tools?: boolean } = {}): number =>
  one<{ n: number }>(
    `SELECT ${o.tools ? T : N} n ${from(!!o.tools)} WHERE b.id=?2 AND b.deleted IS ${o.trashed ? 'NOT NULL' : 'NULL'}`,
    uid,
    board,
  )?.n ?? 0;

/** Whether this person may bring their own AI to a board they can open: an agent, a token, a webhook or the built-in assistant. */
export const mayAgents = (uid: string, board: string) =>
  !!one('SELECT agents FROM boards WHERE id=?', board)?.agents || rankOn(uid, board) === 4;

export interface Listed {
  id: string;
  title: string;
  updated: number;
  created: number;
  /** the name of the owner: a person, or the space when the reader is in it */ owner: string;
  /** the reader owns it as a person */ mine: number;
  role: Role;
  /** the space it lies in, told only to people of that space */ space: string | null;
  /** who made it, for boards of a space */ by: string | null;
  /** the reader was also added one by one */ direct: number;
  /** the reader leads its space */ lead: number;
}
/** Every board a person can open, the newest first. For their agents, unless `self` says it is for the person. */
export const boardsOf = (uid: string, self = false): Listed[] =>
  all<any>(
    `SELECT * FROM (SELECT b.id,b.title,b.updated,b.created,CASE WHEN s.id IS NULL OR sm.user_id IS NOT NULL THEN u.name ELSE '' END owner,(b.owner_id=?1) mine,CASE WHEN sm.user_id IS NOT NULL THEN s.id END space,CASE WHEN sm.user_id IS NOT NULL THEN (SELECT name FROM users WHERE id=b.author) END "by",(m.user_id IS NOT NULL) direct,coalesce(sm.lead,0) lead,${self ? N : T} n ${from(!self)} JOIN users u ON u.id=b.owner_id LEFT JOIN spaces s ON s.id=b.owner_id WHERE b.deleted IS NULL AND ${NEAR}) WHERE n>0 ORDER BY updated DESC`,
    uid,
  ).map(({ n, ...b }) => ({ ...b, role: ROLES[n]! }));
/** Boards in the trash that this person may bring back: their own, and those of a space they manage. */
export const trashOf = (uid: string) =>
  all<{ id: string; title: string; deleted: number }>(
    `SELECT * FROM (SELECT b.id,b.title,b.deleted,${N} n ${from(false)} WHERE b.deleted IS NOT NULL AND ${NEAR}) WHERE n=4 ORDER BY deleted DESC`,
    uid,
  ).map(({ id, title, deleted }) => ({ id, title, deleted }));
