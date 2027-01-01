// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Every test file has ports of its own, six of them, so two files never meet on one port: not when they run one after another and the first is still closing, and not when somebody runs two at once. A new file goes at the END of the list, so the others keep theirs. The `live-*` files talk to the real world, are run by hand and keep the ports written in them. */
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const FILES = [
  'e2e.ts',
  'e2e-together.ts',
  'e2e-live.ts',
  'e2e-pictures.ts',
  'e2e-tools.ts',
  'e2e-look.ts',
  'e2e-lang.ts',
  'api.ts',
  'e2e-access.ts',
  'security.ts',
  'roles.ts',
  'spaces.ts',
  'e2e-spaces.ts',
  'e2e-roles.ts',
  'e2e-help.ts',
  'e2e-pass.ts',
  'who-can.ts',
  'e2e-who-can.ts',
  'e2e-try.ts',
  'accounts.ts',
  'demo.ts',
  'demo-mail.ts',
  'crowd.ts',
  'talk.ts',
  'ask.ts',
  'e2e-ask.ts',
  'long-life.ts',
  'local.ts',
  'host.ts',
  'e2e-desk.ts',
  'e2e-move.ts',
  'stress.ts',
  'proxy.ts',
  'e2e-cohost.ts',
  'monkey.ts',
  'perf.ts',
  'webkit.ts',
  'guard.ts',
  'limits.ts',
  'keeps.ts',
  'e2e-apart.ts',
  'entry.ts',
];
/** Files that were written while several people worked side by side got their ports by hand, below the others: ten for each. A file named here may also write its number itself. */
export const GIVEN: Record<string, number> = {
  'e2e-memory.ts': 4520,
  'e2e-reach.ts': 4530,
  'e2e-caught.ts': 4550,
};
const FIRST = 4600,
  EACH = 6;
/** The port number `n` (0 to 5) of the test file that asks: `portOf(import.meta.url)`. */
export function portOf(url: string, n = 0): number {
  const f = path.basename(fileURLToPath(url)),
    i = FILES.indexOf(f);
  if (i < 0 && !(f in GIVEN)) throw new Error(`tests/ports.ts does not know ${f}: add it at the end of the list`);
  if (!Number.isInteger(n) || n < 0 || n >= EACH)
    throw new Error(`a test file has ${EACH} ports, ${f} asks for number ${n}`);
  return (i < 0 ? GIVEN[f] : FIRST + i * EACH) + n;
}
