// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/**
 * Who may do what on the whole server. What somebody may do on a board or in a space is decided elsewhere (access.ts, spaces.ts); this is about looking after the server itself. The rules are described in docs/ROLES.md.
 *
 *   One person owns the server (`users.owner`): whoever installed it, until they hand it over themselves. They may do everything, and nobody else can delete, change or sign out their account.
 *   Everybody else has at most one role on the server (`users.role`): a ready one, or one the owner made up from the list below.
 *   Only the owner gives roles. A person with a role acts only on accounts without one, so helpers cannot touch each other or the owner.
 * `users.admin` is 1 for the owner alone. Only versions before the roles read it: going back to one of them leaves the owner in charge and gives nobody else anything.
 */
import { all, one } from './db';

export const PERMS = [
  'invite', // invites people, sees and takes back invitations
  'help', // resets a password, switches off the second step, signs somebody out. Whoever may do this can get into those accounts
  'remove', // deletes accounts
  'spaces', // looks after every space and its people, without seeing the boards
  'signin', // how people register and sign in
  'extend', // plugins and languages
  'network', // AI keys shared with everybody, AI and webhook addresses inside the network
  'demo', // sees demo accounts and their boards, deletes them
] as const;
export type Perm = (typeof PERMS)[number];
/** Ready roles. They are not in the database, so a permission that comes with a newer version is in them at once. */
export const READY: Record<string, Perm[]> = { admin: [...PERMS], helper: ['invite', 'help', 'spaces'] };

export interface Ranked {
  owner: number;
  role: string | null;
}
const list = (json: string): Perm[] => {
  try {
    const l = JSON.parse(json);
    return Array.isArray(l) ? PERMS.filter((p) => l.includes(p)) : [];
  } catch {
    return [];
  }
};
export interface Role {
  id: string;
  name: string;
  perms: Perm[];
}
export const rolesMade = (): Role[] =>
  all<{ id: string; name: string; perms: string }>('SELECT id,name,perms FROM roles ORDER BY created').map((r) => ({
    ...r,
    perms: list(r.perms),
  }));
export const roleExists = (id: string) => Object.hasOwn(READY, id) || !!one('SELECT 1 FROM roles WHERE id=?', id);
/** Everything this person may do on the server. A role that is gone gives nothing. */
export function permsOf(u: Ranked): Perm[] {
  if (u.owner) return [...PERMS];
  if (!u.role) return [];
  if (Object.hasOwn(READY, u.role)) return READY[u.role]!;
  const r = one<{ perms: string }>('SELECT perms FROM roles WHERE id=?', u.role);
  return r ? list(r.perms) : [];
}
export const can = (u: Ranked | null | undefined, p: Perm) => !!u && permsOf(u).includes(p);
/** The same for an account that is not here right now, for example the one that owns a webhook. */
export const canBy = (uid: string, p: Perm) => can(one<Ranked>('SELECT owner,role FROM users WHERE id=?', uid), p);
/** The account that owns the server. There is none only before the first account is made. */
export const ownerId = () => one<{ id: string }>('SELECT id FROM users WHERE owner=1')?.id;
