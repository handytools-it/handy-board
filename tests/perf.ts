// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/**
 * The budgets from docs/ARCHITECTURE.md, measured: what one move and one key cost, how a planning board looks after two days,
 * what 50 and 200 busy people and a company morning cost the server, and what a slow browser pays.
 * `npm run build && npm run test:perf` (needs Chrome). ONLY=bytes|server|browser runs a part, RUNS=3 repeats the server part
 * and shows the spread, PERF_SOFT=1 reports without failing. The numbers of the server and the browser depend on the machine:
 * look at the load line before believing a miss.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir, loadavg } from 'node:os';
import path from 'node:path';
import * as Y from 'yjs';
import { piBoard, docOf, day, DAY } from './load/pi';
import { elsMap, patchEl, putEl, readAll } from '../src/shared/ops';
import type { El } from '../src/shared/types';
import { portOf } from './ports';

const PORT = portOf(import.meta.url),
  only = process.env.ONLY,
  runs = +(process.env.RUNS ?? 1),
  dir = mkdtempSync(path.join(tmpdir(), 'kbp-'));
const rows: { what: string; got: string; limit: string; ok: boolean }[] = [];
/** `limit` is the most allowed, or the least when `least` is set. Several measurements: the middle one counts, the spread is shown. */
const budget = (what: string, got: number | number[], limit: number, unit: string, least = false) => {
  const l = [got].flat().sort((a, b) => a - b),
    mid = l[Math.floor((l.length - 1) / 2)];
  rows.push({
    what,
    got: (l.length > 1 && l[0] !== l[l.length - 1] ? `${l[0]}–${l[l.length - 1]}` : String(mid)) + ' ' + unit,
    limit: (least ? '≥ ' : '≤ ') + limit + ' ' + unit,
    ok: least ? mid >= limit : mid <= limit,
  });
};
const gc = () => {
  (globalThis as any).gc?.();
  (globalThis as any).gc?.();
  return process.memoryUsage().heapUsed;
};
const load = () =>
  loadavg()
    .map((x) => x.toFixed(1))
    .join(' ');
const bench = (file: string, env: Record<string, string>) => {
  const r = spawnSync(process.execPath, ['--no-warnings', '--import', 'tsx', file], {
    env: { ...process.env, ...env },
    encoding: 'utf8',
    maxBuffer: 1e8,
  });
  const line = r.stdout
    .trim()
    .split('\n')
    .filter((l) => l.startsWith('{'))
    .pop();
  if (!line) throw new Error(`${file}: ${(r.stderr || r.stdout).slice(-600)}`);
  return JSON.parse(line);
};

// ---- a planning board for 200 people, two days of work written the way the program writes
const p = piBoard(16, 0.35),
  d = docOf(p),
  size = (x = d) => Y.encodeStateAsUpdate(x).length,
  pi = path.join(dir, 'pi.bin');
const o = { ...DAY, people: 200 };
for (let n = 1; n <= 2; n++) day(d, p, o, 'new', n);
const stored = Y.encodeStateAsUpdate(d);
writeFileSync(pi, stored);
if (!only || only === 'bytes') {
  const one = new Y.Doc();
  Y.applyUpdate(one, Y.encodeStateAsUpdate(docOf(piBoard(16, 1))));
  const id = [...readAll(one).values()].find((e) => e.t === 'sticky')!.id;
  let n = size(one);
  one.transact(() => patchEl(one, id, { x: 12345, y: 6789 }));
  budget('1. a note moved once: the document grows by', size(one) - n, 60, 'B');
  one.transact(() => putEl(one, { id: 'typed', t: 'sticky', x: 0, y: 0, w: 180, h: 180, z: 1, text: '' } as El));
  n = size(one);
  const text = 'Plan na drugi kwartał: zakres, terminy i ryzyka.xx'.slice(0, 50);
  for (let k = 1; k <= 50; k++) one.transact(() => patchEl(one, 'typed', { text: text.slice(0, k) }));
  budget('2. fifty typed characters: the document grows by', size(one) - n, 200, 'B');
  let long = '';
  while (long.length < 20000) long += 'zdanie o planie i zakresie prac zespołu ';
  one.transact(() => patchEl(one, 'typed', { text: long }));
  let sent = 0;
  const f = (u: Uint8Array) => (sent = u.length);
  one.on('update', f);
  one.transact(() => patchEl(one, 'typed', { text: long.slice(0, 9000) + 'x' + long.slice(9000) }));
  one.off('update', f);
  budget('2. one key in a text of 20 KB: sent', sent, 64, 'B');
  budget(
    `3. planning board (${elsMap(d).size} elements) after two days: stored`,
    Math.round(stored.length / 1024),
    1536,
    'KB',
  );
  const h0 = gc();
  const room = new Y.Doc();
  Y.applyUpdate(room, stored);
  const heap = gc() - h0;
  budget('3. the same board in memory (JS heap of the document)', Math.round(heap / 1048576), 40, 'MB');
  room.destroy();
}
// ---- the server under people. The limits are the targets; where the target was missed at the end of stage 2, the limit here is what was reached, so that a step back shows (docs/ARCHITECTURE.md)
if (!only || only === 'server') {
  const many = (env: Record<string, string>) =>
    Array.from({ length: runs }, () =>
      bench('tests/load/firm.ts', { MODE: 'new', SECS: '20', PORT: String(PORT), PIDOC: pi, ...env }),
    );
  // `empty` is the server right after a start, with nothing open
  let r = many({ MODEL: '0', PI: '200', BUSY: '3' });
  const all = r.every((x) => x.enter.got === x.enter.of && !x.steady.closed);
  const empty = Math.min(...r.map((x) => x.rssIdle));
  budget(
    '5. 200 people come in at once: the last one has the board after',
    r.map((x) => x.enter.ms.max),
    1500,
    'ms',
  );
  budget(
    '5. … memory at the peak, above the empty server',
    r.map((x) => Math.max(0, x.enter.peakRssMB - x.rssIdle)),
    150,
    'MB',
  );
  budget(
    '5. … processor time of the server',
    r.map((x) => x.enter.cpuS),
    0.8,
    's (target 0.5)',
  );
  budget('5. … people who got in and stayed', all ? 200 : 0, 200, 'people', true);
  budget(
    '6. 200 people working (3× busy): one core',
    r.map((x) => x.steady.cpuPctOfCore),
    8,
    '%',
  );
  budget(
    '6. … sent',
    r.map((x) => x.steady.mbitOut),
    2,
    'Mbit/s',
  );
  budget(
    '6. … 99 of 100 changes arrive within',
    r.map((x) => x.steady.lagMs.p99),
    250,
    'ms',
  );
  r = many({ MODEL: '0', PI: '50', BUSY: '3' });
  budget(
    '7. 50 people working (3× busy): one core',
    r.map((x) => x.steady.cpuPctOfCore),
    10,
    '% (target 5)',
  );
  budget(
    '7. … sent',
    r.map((x) => x.steady.mbitOut),
    2,
    'Mbit/s',
  );
  budget(
    '7. … 99 of 100 changes arrive within',
    r.map((x) => x.steady.lagMs.p99),
    60,
    'ms',
  );
  r = many({ MODEL: '2000' });
  budget(
    '8. a company of 2000 accounts in the morning: one core',
    r.map((x) => x.steady.cpuPctOfCore),
    15,
    '%',
  );
  budget(
    '8. … memory above the empty server',
    r.map((x) => Math.max(0, x.steady.peakRssMB - empty)),
    100,
    'MB',
  );
}
// ---- a browser four times slower than this machine
if (!only || only === 'browser') {
  const b = bench('tests/load/browser.ts', { DOC: pi, RATES: '4', PORT: String(PORT), MODE: 'new' });
  budget('4. slow browser: the board opens in', b.openMs, 1500, 'ms');
  budget('4. … JS heap', b.heapMB, 40, 'MB');
  budget('4. … moving the view over the whole board', b.panAll.fps, 45, 'frames/s', true);
  budget('4. … three people dragging in view', b.drags3.fps, 50, 'frames/s', true);
  budget('4. … thirty cursors: main thread busy', b.cursors30.busyPct, 15, '%');
}
rmSync(dir, { recursive: true, force: true });
const w = Math.max(...rows.map((r) => r.what.length)),
  g = Math.max(...rows.map((r) => r.got.length));
for (const r of rows)
  console.log(`  ${r.ok ? 'ok  ' : 'MISS'}  ${r.what.padEnd(w)}  ${r.got.padStart(g)}   (${r.limit})`);
const bad = rows.filter((r) => !r.ok).length;
console.log(`\n${bad ? bad + ' over budget' : 'All within budget'}. Load of this machine: ${load()}`);
process.exit(bad && !process.env.PERF_SOFT ? 1 : 0);
