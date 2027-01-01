// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { all, one, run } from './db';

/** The door of a board: one link for everybody, and still a way to keep one person out.
 *  Somebody shown out is remembered in `banned`, by the id their browser got when it came in and by their account. A person could come back from another browser under another name, so with the waiting room on (`boards.door`) every browser the board has not seen waits until the host lets it in. Whoever was let in once comes back with the same link without asking. */
const isBanned = (board: string, id?: string | null) =>
  !!id && !!one('SELECT 1 FROM banned WHERE board_id=? AND who=?', board, id);
export const banned = (board: string, ...ids: (string | null | undefined)[]) => ids.some((x) => isBanned(board, x));
export const doorOn = (board: string) => !!one('SELECT door FROM boards WHERE id=?', board)?.door;

/** A password that everybody who comes with a link of the board has to know, only its hash. It is asked once for each browser: whoever was on the board before comes back without it, like at the waiting room. People who have the board on their own list are never asked. */
export const passOf = (board: string): string | null => one('SELECT pass FROM boards WHERE id=?', board)?.pass ?? null;
export const setPass = (board: string, hash: string | null) => {
  run('UPDATE boards SET pass=? WHERE id=?', hash, board);
};

/** Who stands at the door right now. Their page asks every few seconds; whoever stops asking has gone. */
export interface Waiting {
  id: string;
  name: string;
  at: number;
  /** somebody with this name was shown out */ again?: boolean;
}
const at = new Map<string, Map<string, Waiting & { seen: number }>>();
let tell: (board: string) => void = () => {};
export const onDoor = (f: (board: string) => void) => {
  tell = f;
};
export const waitingOf = (board: string): Waiting[] =>
  [...(at.get(board)?.values() ?? [])].map(({ seen: _s, ...w }) => w);
const same = (s: string) => s.normalize('NFKC').trim().toLowerCase();
export function knock(board: string, id: string, name: string) {
  let m = at.get(board);
  if (!m) at.set(board, (m = new Map()));
  const w = m.get(id),
    now = Date.now();
  if (w && w.name === name) {
    w.seen = now;
    return;
  }
  if (!w && m.size >= 300) return;
  const again = all('SELECT name FROM banned WHERE board_id=?', board).some((b) => same(b.name) === same(name));
  m.set(id, { id, name, at: w?.at ?? now, seen: now, ...(again ? { again } : {}) });
  tell(board);
}
function forget(board: string, id: string) {
  const m = at.get(board);
  if (m?.delete(id)) {
    if (!m.size) at.delete(board);
    tell(board);
  }
}
setInterval(() => {
  const old = Date.now() - 15e3;
  for (const [b, m] of at) {
    let n = 0;
    for (const [k, w] of m)
      if (w.seen < old) {
        m.delete(k);
        n++;
      }
    if (!m.size) at.delete(b);
    if (n) tell(b);
  }
}, 5000).unref();

/** Co-hosts: they run the board together with its owner. Being one gives no way in by itself; it only raises what somebody who is let in anyway may do. */
export const hostsOf = (board: string) =>
  all<{ id: string; name: string }>('SELECT who id,name FROM hosts WHERE board_id=? ORDER BY at', board);
export const isHost = (board: string, ...ids: (string | null | undefined)[]) =>
  ids.some((x) => !!x && !!one('SELECT 1 FROM hosts WHERE board_id=? AND who=?', board, x));
/** One person can be known here twice: as a guest from before they signed in, and by their account. */
const alsoAs = (board: string, id: string) =>
  all<{ g: string; u: string | null }>(
    'SELECT guest_id g,as_user u FROM sessions WHERE board_id=? AND (guest_id=? OR as_user=?)',
    board,
    id,
    id,
  )
    .flatMap((s) => [s.g, s.u])
    .filter((x): x is string => !!x && x !== id);
/** Takes the role away from co-hosts who have no way onto the board any more: the link they came with is gone and `alone` says they are not on it by themselves. Otherwise a link given later, only for looking, would make them co-hosts again. */
export const dropHosts = (board: string, alone: (who: string) => boolean) => {
  for (const { id } of hostsOf(board))
    if (
      alone(id) &&
      !one(
        'SELECT 1 FROM sessions s JOIN links l ON l.id=s.link_id AND l.board_id=s.board_id WHERE s.board_id=? AND (s.guest_id=? OR s.as_user=?)',
        board,
        id,
        id,
      )
    )
      run('DELETE FROM hosts WHERE board_id=? AND who=?', board, id);
};
export const setHost = (board: string, id: string, name: string | null) => {
  if (name === null)
    for (const x of [id, ...alsoAs(board, id)]) run('DELETE FROM hosts WHERE board_id=? AND who=?', board, x);
  else run('INSERT OR IGNORE INTO hosts(board_id,who,name,at) VALUES(?,?,?,?)', board, id, name, Date.now());
};
/** The name of somebody who has been let onto this board, by a link or with an account. */
export const nameHere = (board: string, id: string): string | null =>
  one(
    'SELECT guest_name n FROM sessions WHERE board_id=? AND guest_id=? AND wait=0 AND expires>?',
    board,
    id,
    Date.now(),
  )?.n ??
  one(
    'SELECT u.name n FROM users u WHERE u.id=? AND (EXISTS(SELECT 1 FROM members WHERE board_id=? AND user_id=u.id) OR EXISTS(SELECT 1 FROM sessions WHERE board_id=? AND as_user=u.id AND wait=0 AND expires>?) OR EXISTS(SELECT 1 FROM boards b JOIN space_members sm ON sm.space_id=b.owner_id WHERE b.id=? AND sm.user_id=u.id AND sm.support=0))',
    id,
    board,
    board,
    Date.now(),
    board,
  )?.n ??
  null;

const MONTH = 30 * 864e5;
export function admit(board: string, id: string) {
  for (const x of id === '*'
    ? waitingOf(board)
        .filter((w) => !w.again)
        .map((w) => w.id)
    : [id]) {
    run('UPDATE sessions SET wait=0,expires=? WHERE board_id=? AND guest_id=?', Date.now() + MONTH, board, x);
    forget(board, x);
  }
}
export function setDoor(board: string, on: boolean) {
  run('UPDATE boards SET door=? WHERE id=?', on ? 1 : 0, board);
}
/** Whether people who do not manage the board may bring their own AI to it. */
export const agentsOn = (board: string) => !!one('SELECT agents FROM boards WHERE id=?', board)?.agents;
export function setAgents(board: string, on: boolean) {
  run('UPDATE boards SET agents=? WHERE id=?', on ? 1 : 0, board);
}
/** Shows somebody out, or refuses somebody who waits. From then on new people wait, because the same person may knock again from another browser. False: nobody like that here. */
export function showOut(board: string, id: string) {
  const name =
    one('SELECT guest_name n FROM sessions WHERE board_id=? AND guest_id=?', board, id)?.n ??
    one(
      'SELECT u.name n FROM users u WHERE u.id=? AND (EXISTS(SELECT 1 FROM members WHERE board_id=? AND user_id=u.id) OR EXISTS(SELECT 1 FROM sessions WHERE board_id=? AND as_user=u.id) OR EXISTS(SELECT 1 FROM boards b JOIN space_members sm ON sm.space_id=b.owner_id WHERE b.id=? AND sm.user_id=u.id))',
      id,
      board,
      board,
      board,
    )?.n;
  if (!name) return false;
  run('INSERT OR IGNORE INTO banned(board_id,who,name,at) VALUES(?,?,?,?)', board, id, name, Date.now());
  setDoor(board, true);
  forget(board, id);
  return true;
}
/** Takes the block back: the person comes in again with the link they have. */
export function letBack(board: string, id: string) {
  run('DELETE FROM banned WHERE board_id=? AND who=?', board, id);
  run('UPDATE sessions SET wait=0 WHERE board_id=? AND (guest_id=? OR as_user=?)', board, id, id);
}
export const bannedOf = (board: string) =>
  all<{ id: string; name: string; at: number }>(
    'SELECT who id,name,at FROM banned WHERE board_id=? ORDER BY at DESC',
    board,
  );
/** Everybody who came in with a link and still may: the newest first. */
export const guestsOf = (board: string) =>
  all<{ id: string; name: string }>(
    'SELECT coalesce(s.as_user,s.guest_id) id,coalesce(u.name,s.guest_name) name,max(s.rowid) r FROM sessions s JOIN links l ON l.id=s.link_id AND l.board_id=s.board_id LEFT JOIN users u ON u.id=s.as_user WHERE s.board_id=? AND s.expires>? AND s.wait=0 AND NOT EXISTS(SELECT 1 FROM banned b WHERE b.board_id=s.board_id AND b.who IN (s.guest_id,s.as_user)) GROUP BY 1 ORDER BY r DESC LIMIT 300',
    board,
    Date.now(),
  ).map(({ id, name }) => ({ id, name }));
