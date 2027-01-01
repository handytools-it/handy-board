// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { DATA } from './env';

export const db = new DatabaseSync(path.join(DATA, 'board.db'));
/** The shape of the database this program reads and writes, kept in the file itself (`PRAGMA user_version`). The number grows only with a change that a program from before could not live with: a column that changes its meaning, a table that goes. New columns and tables do not count, since an older program does not look at them. A file with a higher number is left alone. */
export const SHAPE = 1;
/** With this code the program ends when the data comes from a newer version. The app with a window knows it (desktop/main.mjs). */
export const NEWER = 78;
{
  const has = (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
  if (has > SHAPE) {
    db.close();
    console.error(
      `The data in ${path.join(DATA, 'board.db')} was written by a newer version of Handy Board (shape ${has}; this program knows ${SHAPE}).\nNothing was changed. Install the newer version again, or put back a copy made with this version.`,
    );
    process.exit(NEWER);
  }
}
db.exec(`
PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, pass TEXT NOT NULL, admin INT NOT NULL DEFAULT 0, created INT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id) ON DELETE CASCADE, guest_id TEXT, guest_name TEXT, board_id TEXT, link_id TEXT, expires INT NOT NULL);
CREATE TABLE IF NOT EXISTS invites(hash TEXT PRIMARY KEY, created_by TEXT, expires INT NOT NULL);
CREATE TABLE IF NOT EXISTS resets(hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INT NOT NULL);
CREATE TABLE IF NOT EXISTS boards(id TEXT PRIMARY KEY, title TEXT NOT NULL, owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, created INT NOT NULL, updated INT NOT NULL, deleted INT, doc BLOB);
CREATE TABLE IF NOT EXISTS members(board_id TEXT REFERENCES boards(id) ON DELETE CASCADE, user_id TEXT REFERENCES users(id) ON DELETE CASCADE, role TEXT NOT NULL, PRIMARY KEY(board_id,user_id));
CREATE TABLE IF NOT EXISTS links(id TEXT PRIMARY KEY, board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE, role TEXT NOT NULL, token TEXT UNIQUE NOT NULL, UNIQUE(board_id, role));
CREATE TABLE IF NOT EXISTS snapshots(id TEXT PRIMARY KEY, board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE, at INT NOT NULL, label TEXT, by_name TEXT, auto INT NOT NULL, count INT NOT NULL, data BLOB NOT NULL);
CREATE INDEX IF NOT EXISTS snap_board ON snapshots(board_id, at);
CREATE TABLE IF NOT EXISTS votes(board_id TEXT NOT NULL, vote_id TEXT NOT NULL, voter TEXT NOT NULL, el TEXT NOT NULL, n INT NOT NULL, PRIMARY KEY(vote_id,voter,el));
CREATE TABLE IF NOT EXISTS ask_right(board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE, el TEXT NOT NULL, opts TEXT NOT NULL, who TEXT NOT NULL, PRIMARY KEY(board_id,el));
CREATE TABLE IF NOT EXISTS ask_answers(board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE, el TEXT NOT NULL, who TEXT NOT NULL, val TEXT NOT NULL, at INT NOT NULL, PRIMARY KEY(board_id,el,who));
CREATE INDEX IF NOT EXISTS ask_answers_who ON ask_answers(who);
CREATE TABLE IF NOT EXISTS tokens(id TEXT PRIMARY KEY, kind TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL, hash TEXT UNIQUE NOT NULL, refresh TEXT, prev_refresh TEXT, rotated INT, level TEXT NOT NULL, board_id TEXT, client_id TEXT, created INT NOT NULL, used INT, expires INT, refresh_expires INT);
CREATE TABLE IF NOT EXISTS oauth_clients(id TEXT PRIMARY KEY, name TEXT NOT NULL, redirects TEXT NOT NULL, created INT NOT NULL, used INT);
CREATE TABLE IF NOT EXISTS providers(id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, shared INT NOT NULL DEFAULT 0, kind TEXT NOT NULL, label TEXT NOT NULL, base_url TEXT NOT NULL, model TEXT NOT NULL, key_enc TEXT, created INT NOT NULL);
CREATE TABLE IF NOT EXISTS journal(board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE, el TEXT NOT NULL, seq INT NOT NULL, made INT NOT NULL, gone INT NOT NULL, fields TEXT NOT NULL, by_name TEXT, via TEXT NOT NULL, at INT NOT NULL, PRIMARY KEY(board_id,el));
CREATE INDEX IF NOT EXISTS journal_seq ON journal(board_id,seq);
CREATE TABLE IF NOT EXISTS langs(code TEXT PRIMARY KEY, json TEXT NOT NULL, created INT NOT NULL);
CREATE TABLE IF NOT EXISTS plugins(id TEXT PRIMARY KEY, json TEXT NOT NULL, created INT NOT NULL);
CREATE TABLE IF NOT EXISTS hooks(id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, board_id TEXT, url TEXT NOT NULL, secret_enc TEXT NOT NULL, created INT NOT NULL, last_at INT, last_status INT);
CREATE TABLE IF NOT EXISTS board_agents(id TEXT PRIMARY KEY, board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, provider_id TEXT NOT NULL, role TEXT NOT NULL, extra TEXT, created INT NOT NULL, UNIQUE(board_id, role));
`);
// Columns added after 0.1. All or nothing: an update cut in the middle starts again from the old shape
db.exec('BEGIN IMMEDIATE');
if (
  !db
    .prepare('PRAGMA table_info(boards)')
    .all()
    .some((c: any) => c.name === 'epoch')
)
  db.exec('ALTER TABLE boards ADD COLUMN epoch INT NOT NULL DEFAULT 0');
// the document as it was before its traces were dropped, for tabs that were away then (Room.carry)
if (
  !db
    .prepare('PRAGMA table_info(boards)')
    .all()
    .some((c: any) => c.name === 'was')
)
  db.exec(
    'ALTER TABLE boards ADD COLUMN was BLOB; ALTER TABLE boards ADD COLUMN was_e INT; ALTER TABLE boards ADD COLUMN was_at INT',
  );
// the models a person switched on for a key, as a JSON list; empty means only the default one
if (
  !db
    .prepare('PRAGMA table_info(boards)')
    .all()
    .some((c: any) => c.name === 'jseq')
)
  db.exec(
    'ALTER TABLE boards ADD COLUMN jseq INT NOT NULL DEFAULT 0; ALTER TABLE boards ADD COLUMN jfloor INT NOT NULL DEFAULT 0',
  );
if (
  !db
    .prepare('PRAGMA table_info(hooks)')
    .all()
    .some((c: any) => c.name === 'kind')
)
  db.exec("ALTER TABLE hooks ADD COLUMN kind TEXT NOT NULL DEFAULT 'request'");
if (
  !db
    .prepare('PRAGMA table_info(providers)')
    .all()
    .some((c: any) => c.name === 'models')
)
  db.exec('ALTER TABLE providers ADD COLUMN models TEXT');
// Accounts (0.8): second step, passkeys, sign-in with Google, switches of the whole server. Only new tables and new columns, so a database of an older version opens as it is
db.exec(`
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS passkeys(id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, jwk TEXT NOT NULL, counter INT NOT NULL DEFAULT 0, name TEXT NOT NULL, rp TEXT NOT NULL, created INT NOT NULL, used INT);
CREATE TABLE IF NOT EXISTS identities(provider TEXT NOT NULL, sub TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, email TEXT, created INT NOT NULL, PRIMARY KEY(provider, sub), UNIQUE(provider, user_id));
CREATE TABLE IF NOT EXISTS talk(id TEXT PRIMARY KEY, board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, by TEXT NOT NULL, name TEXT NOT NULL, text TEXT NOT NULL, how TEXT, sel TEXT, at INT NOT NULL, taken INT);
CREATE INDEX IF NOT EXISTS talk_of ON talk(board_id, user_id);
CREATE TABLE IF NOT EXISTS demo_people(key TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS demo_links(hash TEXT PRIMARY KEY, key TEXT NOT NULL, mail TEXT NOT NULL, lang TEXT NOT NULL, expires INT NOT NULL);
CREATE TABLE IF NOT EXISTS demo_visits(id TEXT PRIMARY KEY, key TEXT NOT NULL, user_id TEXT, start INT NOT NULL, ends INT NOT NULL, last INT NOT NULL, over INT, why TEXT);
CREATE TABLE IF NOT EXISTS demo_queue(key TEXT PRIMARY KEY, mail TEXT NOT NULL, lang TEXT NOT NULL, since INT NOT NULL, place REAL NOT NULL, hash TEXT NOT NULL, hash2 TEXT, held INT, asked INT, missed INT NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS recovery(user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, hash TEXT NOT NULL, PRIMARY KEY(user_id, hash));
`);
const lacks = (t: string, col: string) =>
  !db
    .prepare(`PRAGMA table_info(${t})`)
    .all()
    .some((c: any) => c.name === col);
if (lacks('boards', 'jdoc')) db.exec('ALTER TABLE boards ADD COLUMN jdoc INT');
// up to which change of its board a webhook has got everything
if (lacks('hooks', 'sent')) {
  db.exec('ALTER TABLE hooks ADD COLUMN sent INT');
  db.exec("UPDATE hooks SET sent=(SELECT jseq FROM boards b WHERE b.id=hooks.board_id) WHERE kind='changes'");
}
if (lacks('invites', 'mail'))
  db.exec('ALTER TABLE invites ADD COLUMN mail TEXT; ALTER TABLE invites ADD COLUMN tail TEXT');
if (lacks('users', 'totp'))
  db.exec('ALTER TABLE users ADD COLUMN totp TEXT; ALTER TABLE users ADD COLUMN totp_last INT NOT NULL DEFAULT 0');
if (lacks('sessions', 'as_user')) db.exec('ALTER TABLE sessions ADD COLUMN as_user TEXT'); // a person with an account who came in with a board link
if (lacks('sessions', 'wait')) db.exec('ALTER TABLE sessions ADD COLUMN wait INT NOT NULL DEFAULT 0'); // a guest at the door, see door.ts
if (lacks('boards', 'pass')) db.exec('ALTER TABLE boards ADD COLUMN pass TEXT'); // the password for links of the board, only its hash, see door.ts
if (lacks('boards', 'agents')) db.exec('ALTER TABLE boards ADD COLUMN agents INT NOT NULL DEFAULT 0'); // 1: people who do not manage the board may bring their own AI, see access.ts
if (lacks('boards', 'door')) db.exec('ALTER TABLE boards ADD COLUMN door INT NOT NULL DEFAULT 0');
// co-hosts of a board, by the same id as in `banned`: of an account, or of a browser that came with a link
db.exec(
  'CREATE TABLE IF NOT EXISTS hosts(board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE, who TEXT NOT NULL, name TEXT NOT NULL, at INT NOT NULL, PRIMARY KEY(board_id,who))',
);
db.exec(
  'CREATE TABLE IF NOT EXISTS banned(board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE, who TEXT NOT NULL, name TEXT NOT NULL, at INT NOT NULL, PRIMARY KEY(board_id,who))',
);
if (lacks('sessions', 'fresh')) db.exec('ALTER TABLE sessions ADD COLUMN fresh INT');
if (lacks('invites', 'created')) db.exec('ALTER TABLE invites ADD COLUMN created INT');
// Spaces: a board belongs to a person or to a space. A space has a row of its own in `users`, with an address nobody can own and no way to sign in, so `boards.owner_id` names the space and every older check still holds. Only new tables and columns: an older version opens this database and simply does not know the spaces (docs/SPACES.md)
db.exec(`
CREATE TABLE IF NOT EXISTS spaces(id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, created INT NOT NULL);
CREATE TABLE IF NOT EXISTS space_members(space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, lead INT NOT NULL DEFAULT 0, since INT NOT NULL, added_by TEXT REFERENCES users(id) ON DELETE SET NULL, seen INT NOT NULL DEFAULT 1, PRIMARY KEY(space_id,user_id));
CREATE INDEX IF NOT EXISTS space_of ON space_members(user_id);
DROP INDEX IF EXISTS board_owner;
CREATE INDEX IF NOT EXISTS board_of ON boards(owner_id,deleted);
CREATE INDEX IF NOT EXISTS member_of ON members(user_id);
CREATE INDEX IF NOT EXISTS visit_to ON sessions(board_id);
`);
if (lacks('boards', 'space_role'))
  db.exec(
    "ALTER TABLE boards ADD COLUMN space_role TEXT NOT NULL DEFAULT 'edit'; ALTER TABLE boards ADD COLUMN author TEXT",
  ); // what people of the space may do on this board; who made it (only told, gives no rights)
if (lacks('invites', 'spaces')) db.exec('ALTER TABLE invites ADD COLUMN spaces TEXT'); // spaces the new account joins at once, a JSON list of ids
if (lacks('invites', 'label')) db.exec('ALTER TABLE invites ADD COLUMN label TEXT'); // who the link is for, in the words of the person who made it
// Everything the rule in access.ts and the list of boards read. Without it SQLite walks through the whole stored document of a board to reach the columns behind it, on every change somebody sends
db.exec('CREATE INDEX IF NOT EXISTS board_rule ON boards(id,owner_id,deleted,space_role,author,title,updated,created)');
// the owner of the server who stepped in to help, not one of the space's own people
if (lacks('space_members', 'support')) db.exec('ALTER TABLE space_members ADD COLUMN support INT NOT NULL DEFAULT 0');
// Roles on the server (rbac.ts). One account owns it, and the index makes a second one impossible
db.exec(
  'CREATE TABLE IF NOT EXISTS roles(id TEXT PRIMARY KEY, name TEXT NOT NULL, perms TEXT NOT NULL, created INT NOT NULL)',
);
if (lacks('users', 'role'))
  db.exec('ALTER TABLE users ADD COLUMN role TEXT; ALTER TABLE users ADD COLUMN owner INT NOT NULL DEFAULT 0');
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS one_owner ON users(owner) WHERE owner=1');
// What is asked on every sign-in, on every change of a password and by the daily tidying. Without these SQLite reads the whole table each time, and `sessions` and `votes` grow with every guest and every dot. A database from before gets them here, once
db.exec(`
CREATE INDEX IF NOT EXISTS session_user ON sessions(user_id) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS session_as ON sessions(as_user) WHERE as_user IS NOT NULL;
CREATE INDEX IF NOT EXISTS session_end ON sessions(expires);
CREATE INDEX IF NOT EXISTS token_user ON tokens(user_id);
CREATE INDEX IF NOT EXISTS vote_board ON votes(board_id);
CREATE INDEX IF NOT EXISTS board_was ON boards(was_at) WHERE was_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS board_bin ON boards(deleted) WHERE deleted IS NOT NULL;
`);
db.exec(`PRAGMA user_version=${SHAPE}`);
db.exec('COMMIT');
// The oldest administrator of a version without roles becomes the owner. The others keep what they could do as a role; `admin` stays with the owner alone, so an older version gives nobody more than they have here
if (db.prepare('SELECT 1 FROM users WHERE admin<>owner').get()) {
  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec(
      "UPDATE users SET owner=1 WHERE NOT EXISTS(SELECT 1 FROM users WHERE owner=1) AND id=(SELECT id FROM users WHERE admin=1 AND email NOT LIKE '%@space.invalid' AND email NOT LIKE '%@demo.invalid' ORDER BY created, rowid LIMIT 1)",
    );
    db.exec(
      "UPDATE users SET role=coalesce(role,'admin') WHERE admin=1 AND owner=0 AND email NOT LIKE '%.invalid'; UPDATE users SET admin=owner, role=CASE WHEN owner=1 THEN NULL ELSE role END",
    );
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
// The row of a space is never a person. Should an older version have given it a password or a session in the meantime, that ends here
if (db.prepare('SELECT 1 FROM spaces').get()) {
  db.exec("UPDATE users SET pass='', totp=NULL, admin=0, owner=0, role=NULL WHERE id IN (SELECT id FROM spaces)");
  for (const t of [
    'sessions',
    'resets',
    'passkeys',
    'identities',
    'recovery',
    'tokens',
    'hooks',
    'providers',
    'members',
    'space_members',
  ])
    db.exec(`DELETE FROM ${t} WHERE user_id IN (SELECT id FROM spaces)`);
}
type V = string | number | null | Uint8Array;
const cache = new Map<string, ReturnType<typeof db.prepare>>();
const st = (sql: string) => {
  let s = cache.get(sql);
  if (!s) {
    s = db.prepare(sql);
    cache.set(sql, s);
  }
  return s;
};
export const one = <T = any>(sql: string, ...a: V[]) => st(sql).get(...a) as T | undefined;
export const all = <T = any>(sql: string, ...a: V[]) => st(sql).all(...a) as T[];
export const run = (sql: string, ...a: V[]) => st(sql).run(...a);
/** Several writes that count only together. Nothing inside may wait. */
export function tx<T>(f: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const r = f();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
