// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { env } from './env';
import { claimData } from './instance';

let lock: ReturnType<typeof claimData> | undefined;
/** Imported before the data database is opened. Only a live server owns the rooms: maintenance commands and backups keep using board.db independently. The local app first tries its existing instance, as before. */
export function ownData() {
  if (lock) return;
  try {
    lock = claimData();
  } catch (e) {
    console.error(
      'Cannot lock DATA_DIR. Another server may already be using this folder. / Nie można zablokować DATA_DIR. Inny serwer może już używać tego katalogu.',
    );
    console.error((e as Error).message);
    process.exit(1);
  }
  // Keep the handle until process exit, after the last room and database have closed.
  process.on('exit', () => lock!.close());
}
const commands = ['reset-link', 'set-owner', 'signin-link', 'import-board', 'after-restore'];
if (!env.local && !commands.includes(process.argv[2])) ownData();
