// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
// Loaded before the server in a test (node --import): throws inside a timer when a file appears in the data folder,
// the way a mistake in the program would. `line`: an error of one connection. `boom`: anything else.
import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';
const at = (n) => path.join(process.env.DATA_DIR, n);
setInterval(() => {
  if (existsSync(at('line'))) {
    rmSync(at('line'));
    throw Object.assign(new Error('read ECONNRESET (made up)'), { code: 'ECONNRESET' });
  }
  if (existsSync(at('boom'))) {
    rmSync(at('boom'));
    throw new Error('made up mistake in the program');
  }
}, 50).unref();
