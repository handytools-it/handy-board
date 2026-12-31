// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Finds every text of the interface: L('po polsku', 'in English') and plural(…). Used in three places:
 *  - at build time, so that texts with values inside reach the language files by their key,
 *  - `npm run lang`, which writes src/lang/en.json (the pattern for translators) and says what the other languages lack,
 *  - tests. */
import { existsSync, globSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseAst } from 'vite';

const walk = (n, f) => {
  if (!n || typeof n !== 'object') return;
  if (Array.isArray(n)) {
    for (const x of n) walk(x, f);
    return;
  }
  if (typeof n.type === 'string') f(n);
  for (const k in n) if (k !== 'parent') walk(n[k], f);
};
const parse = (code, file) => parseAst(code, { lang: file.endsWith('x') ? 'tsx' : 'ts' });
const isL = (n) =>
  n.type === 'CallExpression' &&
  ((n.callee.type === 'Identifier' && n.callee.name === 'L') ||
    (n.callee.type === 'CallExpression' && n.callee.callee.name === 'langL'));
const text = (n) =>
  n?.type === 'Literal' && typeof n.value === 'string'
    ? n.value
    : n?.type === 'TemplateLiteral'
      ? n.quasis.map((q, i) => q.value.cooked + (i < n.expressions.length ? `{${i + 1}}` : '')).join('')
      : undefined;

/** L(`Zostało ${n}`, `${n} left`) becomes L(`Zostało ${n}`, `${n} left`, "{1} left", [n]). */
export function transform(code, file) {
  if (!/\bL\(|langL\(/.test(code)) return null;
  const at = [];
  walk(parse(code, file), (n) => {
    const en = isL(n) && n.arguments[1];
    if (en && en.type === 'TemplateLiteral' && en.expressions.length) at.push({ pos: en.end, en });
  });
  if (!at.length) return null;
  at.sort((a, b) => a.pos - b.pos);
  const part = (from, to) => {
    let out = '',
      p = from;
    for (const { pos, en } of at)
      if (pos > from && pos <= to && en.start >= from) {
        out +=
          code.slice(p, pos) +
          `, ${JSON.stringify(text(en))}, [${en.expressions.map((x) => part(x.start, x.end)).join(', ')}]`;
        p = pos;
      }
    return out + code.slice(p, to);
  };
  return part(0, code.length);
}
export const vitePlugin = () => ({
  name: 'board-texts',
  enforce: 'pre',
  transform(code, id) {
    const f = id.split('?')[0];
    if (!/\/src\/.*\.tsx?$/.test(f)) return null;
    const c = transform(code, f);
    return c ? { code: c, map: null } : null;
  },
});
export const esbuildPlugin = {
  name: 'board-texts',
  setup(b) {
    b.onLoad({ filter: /\/src\/.*\.tsx?$/ }, (a) => {
      const code = readFileSync(a.path, 'utf8');
      return { contents: transform(code, a.path) ?? code, loader: a.path.endsWith('x') ? 'tsx' : 'ts' };
    });
  },
};

const PAIRS = [
    ['pl', 'en'],
    ['aboutPl', 'aboutEn'],
    ['dpl', 'den'],
  ],
  LISTS = new Set(['STEP', 'ST', 'NAMES', 'GROUPS']);
/** Every English text the interface uses, in the order of the files. `odd` are calls this script cannot read. */
export function collect() {
  const keys = new Set(),
    odd = [];
  const strings = (a) => a.elements.filter((e) => e?.type === 'Literal' && typeof e.value === 'string');
  for (const f of globSync('src/**/*.{ts,tsx}').sort()) {
    const code = readFileSync(f, 'utf8');
    if (f.endsWith('i18n.ts') || f.endsWith('shared/lang.ts')) {
      if (f.endsWith('i18n.ts')) keys.add('just now');
      continue;
    }
    walk(parse(code, f), (n) => {
      if (isL(n)) {
        const t = text(n.arguments[1]);
        if (t !== undefined) keys.add(t);
        else if (!/^L\((pl, en|\.\.\.|[rt]\.)|^langL\(b\.lang\)\(t\.pl/.test(code.slice(n.start, n.end)))
          odd.push(`${f}: ${code.slice(n.start, n.end).slice(0, 120)}`);
      }
      if (n.type === 'CallExpression' && n.callee.name === 'plural') {
        const [a, b] = n.arguments.slice(4).map(text);
        if (a && b) keys.add(`${a}|${b}`);
        else odd.push(`${f}: ${code.slice(n.start, n.end).slice(0, 120)}`);
      }
      if (n.type === 'Literal' && typeof n.value === 'string' && /server\/(assistant|rooms)\.ts$/.test(f)) {
        const two = n.value.split(' / ');
        if ((two.length === 2 && /^[A-Z].*\.$/.test(two[1].trim())) || two[1] === 'before restore') keys.add(two[1]);
      }
      if (n.type === 'ObjectExpression')
        for (const [p, e] of PAIRS) {
          if (p === 'pl' && f.endsWith('roles.ts')) continue;
          /* names of agents are called with @, so the server has to know them */ const of = (k) =>
            n.properties.find((x) => x.type === 'Property' && (x.key.name ?? x.key.value) === k)?.value;
          if (text(of(p)) !== undefined && text(of(e)) !== undefined) keys.add(text(of(e)));
        }
      if (n.type === 'VariableDeclarator' && LISTS.has(n.id.name))
        walk(n.init, (a) => {
          if (a.type === 'ArrayExpression') {
            const s = strings(a);
            if (s.length > 1) keys.add(s.at(-1).value);
          }
        });
    });
  }
  keys.delete('');
  return { keys: [...keys], odd };
}
export const NOTE =
  'Translate the values, never the keys. Keep {1}, {2} and so on: the app puts names and numbers there. A value like "vote|votes" holds the forms of a word: write as many forms as your language has, split with |, in the order one, two, few, many, other. Change "code" to the code of your language (for example "it" or "uk") and "name" to its own name (for example "Italiano"). What you leave out stays in English.';
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { keys, odd } = collect();
  odd.forEach((o) => console.log('cannot read:', o));
  const write = (c, o) => writeFileSync(`src/lang/${c}.json`, JSON.stringify(o, null, 1) + '\n');
  write('en', {
    handyboard_lang: 1,
    code: 'en',
    name: 'English',
    note: NOTE,
    texts: Object.fromEntries(keys.map((k) => [k, k])),
  });
  console.log(`en: ${keys.length} texts`);
  for (const c of ['de', 'es', 'fr', 'pt-BR']) {
    if (!existsSync(`src/lang/${c}.json`)) {
      console.log(`${c}: no file`);
      continue;
    }
    const f = JSON.parse(readFileSync(`src/lang/${c}.json`, 'utf8'));
    const miss = keys.filter((k) => !f.texts[k]);
    f.texts = Object.fromEntries(keys.filter((k) => f.texts[k]).map((k) => [k, f.texts[k]]));
    write(c, f);
    console.log(`${c}: ${miss.length} missing`);
    miss.slice(0, 60).forEach((k) => console.log('   ' + JSON.stringify(k)));
  }
}
