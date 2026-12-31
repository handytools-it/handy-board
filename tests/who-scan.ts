// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Reads from the source what a board can do at all, so that tests/who.ts cannot forget anything: every control and window with its label, every key, gesture, tool, address, message and setting of a board. */
import { readdirSync, readFileSync } from 'node:fs';
import { parseAst } from 'vite';

type N = any;
const src = (f: string) => readFileSync(f, 'utf8');
const text = (n: N): string | undefined =>
  n?.type === 'Literal' && typeof n.value === 'string'
    ? n.value
    : n?.type === 'TemplateLiteral'
      ? n.quasis.map((q: N, i: number) => q.value.cooked + (i < n.expressions.length ? `{${i + 1}}` : '')).join('')
      : undefined;
const isL = (n: N) => n.type === 'CallExpression' && n.callee.type === 'Identifier' && n.callee.name === 'L';
const tag = (n: N): string => (n?.openingElement?.name?.name ?? '') as string;
/** What a person can press, fill in or drag, and what opens as a window or a part of the screen with a name of its own. */
const PRESS = new Set([
    'button',
    'a',
    'input',
    'textarea',
    'select',
    'Select',
    'option',
    'summary',
    'label',
    'Pop',
    'PeoplePick',
    'Say',
    'Step',
  ]),
  WINDOW = new Set(['Dialog', 'Head']),
  INLINE = new Set(['span', 'b', 'small', 'i', 'kbd', 'sup', 'svg']);
/** Functions that open a small question: the title and the button are given as arguments. */
const ASKS = new Set(['ask', 'askRaw', 'sure', 'askAi']);

export interface Label {
  en: string;
  file: string;
  line: number;
  kind: 'control' | 'window';
}
/** Files that draw the screen of a board. Settings, the list of boards and the page "About" are the same everywhere and are not a part of the board. */
export const SCREENS = [
  ...readdirSync('src/client/board')
    .filter((f) => f.endsWith('.tsx'))
    .map((f) => 'src/client/board/' + f),
  'src/client/board/engine.ts',
  'src/client/board/clip.ts',
  'src/client/NameCard.tsx',
  'src/client/help/shortcuts.ts',
];
export function labels(files = SCREENS): Label[] {
  const out = new Map<string, Label>();
  for (const file of files) {
    const code = src(file),
      ast: N = parseAst(code, { lang: file.endsWith('x') ? 'tsx' : 'ts' });
    const helpers = new Set<string>();
    // a helper is a local function that gives back a button: its arguments are labels
    const jsx = (n: N): boolean => {
      if (!n || typeof n !== 'object') return false;
      if (Array.isArray(n)) return n.some(jsx);
      if (n.type === 'JSXElement') return PRESS.has(tag(n));
      if (n.type === 'ArrowFunctionExpression') return jsx(n.body);
      if (n.type === 'ConditionalExpression') return jsx(n.consequent) || jsx(n.alternate);
      if (n.type === 'LogicalExpression') return jsx(n.right);
      if (n.type === 'ParenthesizedExpression') return jsx(n.expression);
      return false;
    };
    const scan = (n: N) => {
      if (!n || typeof n !== 'object') return;
      if (Array.isArray(n)) {
        n.forEach(scan);
        return;
      }
      if (
        n.type === 'VariableDeclarator' &&
        n.init?.type === 'ArrowFunctionExpression' &&
        n.id.type === 'Identifier' &&
        jsx(n.init.body)
      )
        helpers.add(n.id.name);
      if (
        n.type === 'VariableDeclarator' &&
        n.init?.type === 'CallExpression' &&
        helpers.has(n.init.callee?.name) &&
        n.id.type === 'Identifier'
      )
        helpers.add(n.id.name);
      for (const k in n) if (k !== 'parent') scan(n[k]);
    };
    scan(ast);
    const put = (n: N, kind: Label['kind']) => {
      const en = text(n.arguments[1]);
      if (en === undefined) return;
      const line = code.slice(0, n.start).split('\n').length;
      const key = file + '|' + en,
        old = out.get(key);
      if (!old || (old.kind === 'window' && kind === 'control')) out.set(key, { en, file, line, kind });
    };
    const kindOf = (up: N[]): Label['kind'] | null => {
      for (let i = up.length - 1; i >= 0; i--) {
        const n = up[i],
          below = up[i + 1];
        if (n.type === 'JSXAttribute') {
          const el = up
              .slice(0, i)
              .reverse()
              .find((x) => x.type === 'JSXElement'),
            t = tag(el),
            on = el?.openingElement.attributes.some((a: N) => /^on(Click|Pointer|Key|Change)/.test(a.name?.name ?? ''));
          const name = n.name?.name;
          if (WINDOW.has(t) && name === 'title') return 'window';
          if (['label', 'title', 'aria-label', 'placeholder', 'ph'].includes(name) && (PRESS.has(t) || on))
            return 'control';
          if (name === 'aria-label' && ['nav', 'section', 'aside'].includes(t)) return 'window';
          if (name === 'button' || name === 'extra') continue;
          return null;
        }
        if (n.type === 'JSXElement') {
          const t = tag(n);
          if (PRESS.has(t) && t !== 'Pop') return 'control';
          if (!INLINE.has(t)) return /^h2$/.test(t) ? 'window' : null;
          continue;
        }
        if (n.type === 'CallExpression' && n.arguments.includes(below)) {
          const f = n.callee.name;
          if (helpers.has(f)) return 'control';
          if (ASKS.has(f))
            return n.arguments[0] === below
              ? 'window'
              : up[i + 2]?.type === 'Property' && ['title', 'ok'].includes(up[i + 2].key.name)
                ? 'window'
                : null;
          if (/toast$/.test(n.callee.name ?? n.callee.property?.name ?? ''))
            return up[i + 2]?.type === 'Property' && up[i + 2].key.name === 'label' ? 'control' : null;
        }
        if (n.type === 'ArrayExpression' && n.elements.includes(below) && n.elements.length > 1) return 'control';
        if (n.type === 'ArrowFunctionExpression' && n.body.type === 'BlockStatement') return null;
      }
      return null;
    };
    const walk = (n: N, up: N[]) => {
      if (!n || typeof n !== 'object') return;
      if (Array.isArray(n)) {
        n.forEach((x) => walk(x, up));
        return;
      }
      if (typeof n.type !== 'string') return;
      if (isL(n)) {
        const k = kindOf(up.concat(n));
        if (k) put(n, k);
      }
      for (const k in n) if (k !== 'parent') walk(n[k], up.concat(n));
    };
    walk(ast, []);
  }
  return [...out.values()];
}

/** All texts of the interface in these files, also those that are not on a button. */
export const allTexts = (files = SCREENS): string[] => {
  const out = new Set<string>();
  const walk = (n: N) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) {
      n.forEach(walk);
      return;
    }
    if (n.type && isL(n)) {
      const t = text(n.arguments[1]);
      if (t !== undefined) out.add(t);
    }
    for (const k in n) if (k !== 'parent') walk(n[k]);
  };
  for (const f of files) walk(parseAst(src(f), { lang: f.endsWith('x') ? 'tsx' : 'ts' }));
  return [...out];
};
/** Whether a name on the screen is this label: a value may stand in it, and a key may stand after it, like "Duplicate (Ctrl+D)". */
export const matches = (label: string, name: string): boolean => {
  const tail = /[ :]$/.test(label) ? '[\\s\\S]*' : '(?: \\([^)]*\\))?';
  return new RegExp(
    '^' +
      label
        .split(/\{\d+\}/)
        .map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
        .join('[\\s\\S]*?') +
      tail +
      '$',
  ).test(name);
};
/** Every key the board listens to: the handler in Board.tsx, and `tool x` for the letters that choose a tool. */
export function keysOf(): string[] {
  const b = src('src/client/board/Board.tsx'),
    from = b.indexOf('const key = (e: KeyboardEvent)'),
    to = b.indexOf('const ku = ');
  if (from < 0 || to < 0) throw new Error('the handler of keys is not where it was');
  const h = b.slice(from, to),
    out = new Set<string>();
  for (const m of h.matchAll(/\b(?:e\.key|e\.code|k)\s*===\s*'([^']+)'/g)) out.add(m[1]!);
  for (const m of h.matchAll(/\[([^\]]+)\]\.includes\((?:e\.key|k)\)/g))
    for (const x of m[1]!.matchAll(/'([^']+)'/g)) out.add(x[1]!);
  if (/addEventListener\('cut'/.test(b)) out.add('cut');
  const map = /const KEYS[^=]*= \{([^}]+)\}/.exec(b);
  if (!map) throw new Error('the letters of the tools are not where they were');
  for (const m of map[1]!.matchAll(/(\w): '/g)) out.add('tool ' + m[1]);
  return [...out];
}
