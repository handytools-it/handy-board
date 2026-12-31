// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
// Runs inside the container (deploy/backup.sh). Makes a consistent copy of the database while people keep working, then takes the demo out of the copy:
// visitors of a demo are told that their data goes away on a set day, so it must not live on in backups. The names of their folders go to backup.skip.
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const dir = process.env.DATA_DIR || '/data';
// Tidying a database needs room for a second copy of it. /tmp inside the container is memory, and small: use the disk the data is on.
process.env.SQLITE_TMPDIR ||= dir;
const gone = () => {
  for (const f of ['backup.db', 'backup.db-journal', 'backup.skip']) fs.rmSync(`${dir}/${f}`, { force: true });
};
gone();
try {
  const live = new DatabaseSync(`${dir}/board.db`);
  live.exec('PRAGMA busy_timeout=10000');
  live.exec(`VACUUM INTO '${dir.replace(/'/g, "''")}/backup.db'`);
  live.close();
  const d = new DatabaseSync(`${dir}/backup.db`);
  const has = (t) => !!d.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t);
  const col = (t, c) =>
    has(t) &&
    d
      .prepare(`PRAGMA table_info(${t})`)
      .all()
      .some((x) => x.name === c);
  const demo = "SELECT id FROM users WHERE email LIKE '%@demo.invalid'",
    boards = `SELECT id FROM boards WHERE owner_id IN (${demo})`;
  const skip = d
    .prepare(boards)
    .all()
    .map((b) => b.id);
  d.exec('PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON; BEGIN');
  d.exec(`DELETE FROM votes WHERE board_id IN (${boards}); DELETE FROM sessions WHERE board_id IN (${boards})`);
  // what a demo visitor left on boards of other people is not tied to the account by the database itself: visits made with a link, co-hosting, being shown the door, votes and answers
  if (col('sessions', 'as_user')) d.exec(`DELETE FROM sessions WHERE as_user IN (${demo})`);
  for (const t of ['hosts', 'banned', 'ask_answers']) if (has(t)) d.exec(`DELETE FROM ${t} WHERE who IN (${demo})`);
  d.exec(`DELETE FROM votes WHERE voter IN (${demo})`);
  d.exec(`DELETE FROM users WHERE id IN (${demo})`);
  for (const t of ['demo_people', 'demo_links', 'demo_visits', 'demo_queue']) if (has(t)) d.exec(`DELETE FROM ${t}`);
  // programs that asked to be connected and were never let in: names and addresses nobody needs back
  if (has('oauth_clients'))
    d.exec('DELETE FROM oauth_clients WHERE id NOT IN (SELECT client_id FROM tokens WHERE client_id IS NOT NULL)');
  d.exec('COMMIT; VACUUM');
  d.close();
  fs.writeFileSync(`${dir}/backup.skip`, skip.map((id) => `files/${id}\n`).join(''));
} catch (e) {
  // nothing half-made stays in the data folder
  gone();
  throw e;
}
