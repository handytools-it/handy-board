// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Languages of the interface. Polish and English sit in the code, side by side: L('Zapisz', 'Save'). Every other language is a file: data, never code.
 *  A key is the English text. {1}, {2} stand for what the app fills in. "note|notes" is a word with its plural forms. */
export interface LangFile {
  handyboard_lang: 1;
  code: string;
  name: string;
  note?: string;
  texts: Record<string, string>;
}
export type Args = (string | number)[];
export const fill = (s: string, args: Args = []) =>
  s.replace(/\{(\d+)\}/g, (m, i) => (args[+i - 1] === undefined ? m : String(args[+i - 1])));
/** The translated text, or nothing when this language does not have it. */
export const lookUp = (f: LangFile | undefined, key: string, args?: Args): string | undefined => {
  const t = f && Object.hasOwn(f.texts, key) ? f.texts[key] : undefined;
  return t === undefined ? undefined : args ? fill(t, args) : t;
};
const ORDER = ['zero', 'one', 'two', 'few', 'many', 'other'];
/** The plural forms a language has, in the order they are written in its file. */
export const formsOf = (code: string): string[] => {
  try {
    const has = new Set<string>(new Intl.PluralRules(code).resolvedOptions().pluralCategories);
    return ORDER.filter((x) => has.has(x));
  } catch {
    return ['one', 'other'];
  }
};
export function pluralIn(f: LangFile, n: number, one: string, many: string): string {
  const t = lookUp(f, `${one}|${many}`);
  if (!t) return n === 1 ? one : many;
  const l = t.split('|'),
    all = formsOf(f.code);
  const i =
    l.length === 2 && all.length !== 2 ? (n === 1 ? 0 : 1) : all.indexOf(new Intl.PluralRules(f.code).select(n));
  return l[Math.max(0, Math.min(l.length - 1, i))];
}
const marks = (s: string) => [...new Set(s.match(/\{\d+\}/g) ?? [])].sort().join();
/** Checks a file somebody uploads. `known` are the English texts this version uses. Lines that would break a sentence are left out and stay in English. */
export function checkLang(
  x: any,
  known: string[],
): { file: LangFile; done: number; all: number; skipped: string[] } | { err: string } {
  if (!x || typeof x !== 'object' || x.handyboard_lang !== 1) return { err: 'handyboard_lang: 1 is missing' };
  if (!x.texts || typeof x.texts !== 'object' || Array.isArray(x.texts)) return { err: 'texts is missing' };
  let code = '';
  try {
    code = typeof x.code === 'string' && x.code.length <= 20 ? Intl.getCanonicalLocales(x.code)[0] : '';
  } catch {
    /* not a language code */
  }
  if (!code) return { err: 'code: a language code like "it" or "pt-BR" is needed' };
  if (/^(en|pl)$/.test(code)) return { err: `code: "${code}" is built into the app, use the code of your language` };
  const name = typeof x.name === 'string' ? x.name.trim().slice(0, 60) : '';
  if (!name) return { err: 'name is missing' };
  const texts: Record<string, string> = {},
    skipped: string[] = [];
  for (const k of known) {
    const v = Object.hasOwn(x.texts, k) ? x.texts[k] : undefined;
    if (typeof v !== 'string' || !v.trim()) continue;
    if (v.length > 4000 || marks(v) !== marks(k)) {
      skipped.push(k);
      continue;
    }
    texts[k] = v;
  }
  const done = Object.keys(texts).length;
  return done
    ? { file: { handyboard_lang: 1, code, name, texts }, done, all: known.length, skipped }
    : { err: 'texts: nothing in it matches this version of the app' };
}
