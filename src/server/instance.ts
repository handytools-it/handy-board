// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { DATA } from './env';

/** A separate database, never the boards database: commands and backups can still use the data while one server owns the live rooms. SQLite releases the OS lock even after SIGKILL, also when every container calls its process 1. Never unlink the file: another process may already be waiting on its inode. */
export function claimData() {
  const lock = new DatabaseSync(path.join(DATA, '.server-lock.db'));
  try {
    lock.exec('PRAGMA busy_timeout=5000; BEGIN EXCLUSIVE');
    return lock;
  } catch (e) {
    lock.close();
    throw e;
  }
}
