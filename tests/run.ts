// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/**
 * Runs the server and browser tests one after another. It does not stop at the first one that fails: at the end it says which passed and which did not, and ends with 1 when anything failed.
 *   npx tsx tests/run.ts                 all of them (this is `npm run test:e2e`)
 *   npx tsx tests/run.ts security ask    only these
 * One file alone runs as before: `npx tsx tests/security.ts`. Every file has ports of its own (tests/ports.ts).
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { loadavg } from 'node:os';

/** In this order. A new test file goes here and into tests/ports.ts. */
export const SUITES = [
  'e2e',
  'e2e-together',
  'e2e-live',
  'e2e-pictures',
  'e2e-tools',
  'e2e-look',
  'e2e-lang',
  'api',
  'e2e-access',
  'security',
  'roles',
  'spaces',
  'e2e-spaces',
  'e2e-roles',
  'e2e-help',
  'e2e-pass',
  'who-can',
  'e2e-who-can',
  'e2e-try',
  'accounts',
  'demo',
  'demo-mail',
  'crowd',
  'talk',
  'ask',
  'e2e-ask',
  'long-life',
  'local',
  'host',
  'e2e-desk',
  'e2e-move',
  'stress',
  'proxy',
  'e2e-cohost',
  'e2e-caught',
  'e2e-memory',
  'e2e-reach',
  'guard',
  'limits',
  'keeps',
  'e2e-apart',
  'entry',
];

/** What to run: everything, or the names given. A name that is not a test is an error, so a typing mistake does not look like a pass. */
export function chosen(args: string[]): string[] {
  const want = args.map((a) => a.replace(/^tests\//, '').replace(/\.ts$/, ''));
  const odd = want.filter((w) => !SUITES.includes(w));
  if (odd.length) throw new Error(`not a test of this list: ${odd.join(', ')}`);
  return want.length ? SUITES.filter((s) => want.includes(s)) : SUITES;
}

/** Runs them all and returns what happened. `one` runs a single file and gives its exit code. */
export function runAll(names: string[], one: (name: string) => number, say: (line: string) => void = console.log) {
  const done: { name: string; ok: boolean; secs: number }[] = [];
  for (const name of names) {
    say(`\n=== ${name} (${done.length + 1} of ${names.length}) ===`);
    const t = Date.now();
    let code = 1;
    try {
      code = one(name);
    } catch (e) {
      say(String(e));
    }
    done.push({ name, ok: code === 0, secs: Math.round((Date.now() - t) / 1000) });
  }
  const bad = done.filter((d) => !d.ok);
  say('\n=== Summary ===');
  for (const d of done) say(`${d.ok ? '  ok    ' : '  FAILED'} ${d.name} (${d.secs} s)`);
  say(
    bad.length
      ? `\n${bad.length} of ${done.length} failed: ${bad.map((d) => d.name).join(', ')}`
      : `\nAll ${done.length} passed.`,
  );
  return { done, failed: bad.length };
}

if (process.argv[1] && /tests[\\/]run\.ts$/.test(process.argv[1])) {
  if (!existsSync('dist/server.mjs') || !existsSync('dist/web/index.html')) {
    console.error('Build first: npm run build && npm run build:try');
    process.exit(1);
  }
  let names: string[];
  try {
    names = chosen(process.argv.slice(2));
  } catch (e) {
    console.error((e as Error).message);
    process.exit(1);
  }
  const busy = loadavg()[0];
  if (busy > 12)
    console.log(`This computer is busy (load ${busy.toFixed(0)}). Browser tests may time out for that reason alone.`);
  const r = runAll(names, (name) => {
    const p = spawnSync(process.execPath, ['--no-warnings', '--import', 'tsx', `tests/${name}.ts`], {
      stdio: 'inherit',
      env: process.env,
    });
    return p.status ?? 1;
  });
  process.exit(r.failed ? 1 : 0);
}
