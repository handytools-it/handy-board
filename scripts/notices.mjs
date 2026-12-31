// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
// Writes THIRD-PARTY-NOTICES.txt: every library and font that goes into a release, with the full text of its licence.
// It runs at the end of the build. A library with a licence that is not on the list below stops the build: see docs/OPEN-SOURCE.md.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { missing } from './crates.mjs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const read = (p) => readFileSync(path.join(root, p), 'utf8');
const ALLOWED = new Set(['MIT', 'ISC', 'BSD-2-Clause', 'BSD-3-Clause', '0BSD', 'Apache-2.0', 'MPL-2.0']);
/** The Mozilla licence asks us to say where the source code is. */
const SOURCE = {
  '@resvg/resvg-js': (v) =>
    `Source code of this version: https://github.com/thx/resvg-js/tree/v${v}\nIt is used unchanged. It contains the resvg renderer and other Rust libraries: they follow below, under "Inside @resvg/resvg-js".`,
};
/** Libraries that travel inside another library, so they are not in package-lock.json. */
const MIT = (who) =>
  `${who}\n\nPermission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;
/** Where the built program lies: dist/web, or dist/try for the demo in the browser (`node scripts/notices.mjs dist/try`). */
const OUT = process.argv[2] ?? 'dist/web';
const INSIDE = [
  [
    'content-type',
    '@modelcontextprotocol/server',
    'https://github.com/jshttp/content-type',
    'Copyright (c) 2015 Douglas Christopher Wilson',
  ],
  [
    'core-js',
    'pdfjs-dist',
    'https://github.com/zloirock/core-js',
    'Copyright (c) 2013-2025 Denis Pushkarev (zloirock.ru), 2025-2026 CoreJS Company (core-js.io)',
  ],
  [
    'Brotli decoder',
    'pdfjs-dist',
    'https://github.com/google/brotli',
    'Copyright (c) 2009, 2010, 2013-2016 by the Brotli Authors.',
  ],
];
const line = '='.repeat(78);
const out = [];
const bad = [];
let n = 0;
for (const [dir, lock] of Object.entries(JSON.parse(read('package-lock.json')).packages)) {
  if (!dir || lock.dev || lock.devOptional || !existsSync(path.join(root, dir)) || /@napi-rs\//.test(dir)) continue; // the last one is a helper of PDF.js for Node only; it is not in a release
  const pkg = JSON.parse(read(path.join(dir, 'package.json')));
  if (!ALLOWED.has(pkg.license)) {
    bad.push(`${pkg.name}: ${pkg.license}`);
    continue;
  }
  const files = readdirSync(path.join(root, dir))
    .filter((f) => /^(licen[sc]e|copying|notice)/i.test(f))
    .sort();
  const parent = Object.keys(SOURCE).find((k) => pkg.name === k || pkg.name.startsWith(k + '-'));
  const text =
    files.map((f) => read(path.join(dir, f)).trim()).join('\n\n') ||
    (parent
      ? `Licence text: see ${parent}.`
      : `Licence: ${pkg.license}. The package carries no licence text of its own.`);
  const repo = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url;
  out.push(
    [
      line,
      `${pkg.name} ${pkg.version}`,
      `Licence: ${pkg.license}`,
      repo
        ? `From: ${repo
            .replace(/^git\+/, '')
            .replace(/^git@github\.com:/, 'https://github.com/')
            .replace(/\.git$/, '')}`
        : '',
      parent ? SOURCE[parent](pkg.version) : '',
      '',
      text,
    ]
      .filter((x, i) => x || i === 5)
      .join('\n'),
  );
  n++;
}
for (const [name, host, from, who] of INSIDE)
  out.push([line, `${name} (inside ${host})`, 'Licence: MIT', `From: ${from}`, '', MIT(who)].join('\n'));
if (bad.length) {
  console.error('A licence that is not allowed in a release:\n  ' + bad.join('\n  '));
  process.exit(1);
}
// Not a library: the source of the methods in src/shared/templates/liberating.ts
out.push(
  [
    line,
    'Liberating Structures (13 workshop templates)',
    'Licence: CC BY-SA 4.0, https://creativecommons.org/licenses/by-sa/4.0/',
    'From: https://www.liberatingstructures.com/',
    '',
    'These templates include content from www.liberatingstructures.com by Keith McCandless, Henri Lipmanowicz and Nancy White, and the Liberating Structures Fieldbook (2026). Licensed under CC BY-SA 4.0.\n\nChanged: the arrangement of the boards, the drawings, the wording and the translations are by Handy Tools and contributors, and some steps are joined or left out. The authors of the methods have not checked or endorsed them. These templates may be used under CC BY-SA 4.0 as well as under the licence of the program.',
  ].join('\n'),
);
// The picture maker is one compiled file with many Rust libraries inside. Their list and texts lie in assets/notices/resvg.
if (OUT === 'dist/web') {
  const dir = 'assets/notices/resvg',
    list = JSON.parse(read(`${dir}/list.json`));
  const lost = missing(root, list);
  if (lost.length) {
    console.error(
      `Rust libraries in the picture maker that assets/notices/resvg does not know. Add their licences first:\n  ${lost.join('\n  ')}`,
    );
    process.exit(1);
  }
  // the same text (the Mozilla licence of five parts of resvg, the common texts of one author) is printed once, with every library it belongs to
  const texts = new Map();
  for (const x of list) {
    if (!/\b(MIT|ISC|BSD|0BSD|Apache-2\.0|MPL-2\.0|Zlib)\b/.test(x.licence)) bad.push(`${x.name}: ${x.licence}`);
    const t = read(`${dir}/${x.file}`).trim();
    texts.set(t, [...(texts.get(t) ?? []), x]);
  }
  out.push(
    `${line}\nInside @resvg/resvg-js: ${list.length} Rust libraries\nThe versions are those of the day when this version of resvg-js was published. Where a library leaves no trace in the compiled file, its version is the most probable one.`,
  );
  for (const [t, l] of texts)
    out.push([line, ...l.map((x) => `${x.name} ${x.version} (${x.licence}), ${x.source}`), '', t].join('\n'));
}
// The tools that build the program leave small helpers of their own in the result
const tool = (name, file, until) => {
  const f = path.join('node_modules', name, file);
  if (!existsSync(path.join(root, f))) return bad.push(`${name}: no licence text at ${f}`);
  const v = JSON.parse(read(path.join('node_modules', name, 'package.json'))).version,
    t = read(f);
  out.push(
    [
      line,
      `${name} ${v} (small helpers in the built files)`,
      'Licence: MIT',
      '',
      t.slice(t.indexOf('MIT License'), until ? t.indexOf(until) : undefined).trim(),
    ].join('\n'),
  );
};
tool('vite', 'LICENSE.md', '# Licenses of bundled dependencies');
tool('rolldown', 'LICENSE');
tool('esbuild', 'LICENSE.md');
if (bad.length) {
  console.error('A licence that is not allowed in a release:\n  ' + bad.join('\n  '));
  process.exit(1);
}
const fonts = 'assets/fonts/licenses';
for (const f of readdirSync(path.join(root, fonts)).sort())
  out.push(
    [
      line,
      `Font: ${f.replace(/-OFL\.txt$/, '')}`,
      'Licence: SIL Open Font License 1.1',
      'Changed here: converted to WOFF2, and the names inside the files were set so that the browser and the server find them.',
      '',
      read(path.join(fonts, f)).trim(),
    ].join('\n'),
  );
const pdf = 'node_modules/pdfjs-dist';
for (const d of ['cmaps', 'iccs', 'standard_fonts', 'wasm'])
  for (const f of existsSync(path.join(root, pdf, d))
    ? readdirSync(path.join(root, pdf, d))
        .filter((x) => /^LICENSE/i.test(x) && x !== 'LICENSE_LIBERATION')
        .sort()
    : [])
    out.push([line, `Part of PDF.js: ${d}/${f}`, '', read(path.join(pdf, d, f)).trim()].join('\n'));
const left = existsSync(path.join(root, OUT, 'pdfjs/standard_fonts'))
  ? readdirSync(path.join(root, OUT, 'pdfjs/standard_fonts')).filter((f) => /liberation/i.test(f))
  : [];
if (left.length) {
  console.error('GPL-2.0 fonts must not go into a release: ' + left.join(', '));
  process.exit(1);
}
writeFileSync(
  path.join(root, OUT, 'THIRD-PARTY-NOTICES.txt'),
  `This program contains the work of other people. Their names and licences are below.\nThe licence of the program itself is in the files LICENSE, LICENSE-EXCEPTION and TRADEMARKS.\n\n${out.join('\n\n')}\n`,
);
writeFileSync(path.join(root, OUT, 'LICENSE.txt'), read('LICENSE'));
writeFileSync(path.join(root, OUT, 'LICENSE-EXCEPTION.txt'), read('LICENSE-EXCEPTION'));
writeFileSync(path.join(root, OUT, 'TRADEMARKS.txt'), read('TRADEMARKS.md'));
console.log(`${OUT}/THIRD-PARTY-NOTICES.txt (${n} libraries)`);
