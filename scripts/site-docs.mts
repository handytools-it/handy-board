// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Everything a website needs to show the documentation: the help, the templates, the guides and the OpenAPI description, in one JSON file.
 *    npm run build && npx tsx scripts/site-docs.mts docs.json [https://board.example.com] */
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { shortcuts } from '../src/client/help/shortcuts';
import { groups } from '../src/client/help/topics';
import { levels, rights } from '../src/client/help/rights';
import { groupsOf, stepsOf, TEMPLATES } from '../src/shared/templates';

const [out, base = 'https://board.example.com'] = process.argv.slice(2);
if (!out) {
  console.error('Usage: npx tsx scripts/site-docs.mts docs.json [address in examples]');
  process.exit(1);
}
const data = mkdtempSync(path.join(tmpdir(), 'hb-docs-')),
  PORT = '3971';
const srv = spawn(process.execPath, ['--no-warnings', 'dist/server.mjs'], {
  env: { ...process.env, DATA_DIR: data, PORT, SETUP_TOKEN: 'docs', BASE_URL: base },
  stdio: 'ignore',
});
let openapi: any;
try {
  for (let i = 0; i < 100 && !openapi; i++) {
    openapi = await fetch(`http://localhost:${PORT}/api/v1/openapi.json`).then(
      (r) => r.json(),
      () => null,
    );
    if (!openapi) await new Promise((r) => setTimeout(r, 100));
  }
} finally {
  srv.kill();
  await new Promise((r) => setTimeout(r, 300));
  rmSync(data, { recursive: true, force: true });
}
if (!openapi) {
  console.error('The server did not start.');
  process.exit(1);
}
const help = (l: 'pl' | 'en') =>
  groups((pl, en) => (l === 'pl' ? pl : en)).map((g) => ({
    id: g.id,
    title: g.title,
    topics: g.topics.map(({ for: who, words, keys, rights: table, ...t }) => ({
      ...t,
      ...(table
        ? {
            rights: {
              levels: levels((pl, en) => (l === 'pl' ? pl : en)),
              groups: rights((pl, en) => (l === 'pl' ? pl : en)).map((x) => ({
                title: x.title,
                rows: x.rows.map((r) => ({ need: r.need, what: r.what })),
              })),
            },
          }
        : {}),
      ...(keys ? { keys: shortcuts((pl, en) => (l === 'pl' ? pl : en)) } : {}),
    })),
  }));
const templates = (l: 'pl' | 'en') => {
  const L = (pl: string, en: string) => (l === 'pl' ? pl : en);
  return groupsOf(L).map(([id, title]) => ({
    id,
    title,
    list: TEMPLATES.filter((t) => t.group === id).map((t) => ({
      id: t.id,
      name: L(t.pl, t.en),
      about: L(t.dpl, t.den),
      min: stepsOf(t, t.make(L)).reduce((a, s) => a + s.min, 0),
    })),
  }));
};
const guides = Object.fromEntries(['API', 'PLUGINS'].map((n) => [n, readFileSync(`docs/${n}.md`, 'utf8')]));
writeFileSync(
  out,
  JSON.stringify(
    {
      version: JSON.parse(readFileSync('package.json', 'utf8')).version,
      help: { pl: help('pl'), en: help('en') },
      templates: { pl: templates('pl'), en: templates('en') },
      guides,
      openapi,
    },
    null,
    1,
  ) + '\n',
);
console.log(
  `${out}: ${help('en').flatMap((g) => g.topics).length} help topics, ${Object.keys(guides).length} guides, ${Object.keys(openapi.paths).length} addresses`,
);
