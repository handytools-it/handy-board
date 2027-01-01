// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { within } from './within';
import { type Args, type LangFile, lookUp, pluralIn } from '../shared/lang';
import { memo } from './memo';
import { patient } from './patient';

/** Languages that come with the app, for choosing one on the first visit. Languages added on a server are picked by hand. */
const OURS = ['pl', 'en', 'de', 'es', 'fr', 'pt-BR'];
/** A page that leads here may say which language it was in: ?lang=en. Only our own languages count, and the address is tidied up at once. */
const asked = (() => {
  const u = new URL(location.href),
    a = u.searchParams.get('lang');
  if (a === null) return null;
  u.searchParams.delete('lang');
  history.replaceState(history.state, '', u);
  if (!OURS.includes(a)) return null;
  try {
    memo.set('kb-lang', a);
  } catch {
    /* private mode */
  }
  return a;
})();
const saved =
  asked ??
  (() => {
    try {
      return memo.get('kb-lang');
    } catch {
      return null;
    }
  })();
const guess = () => {
  for (const l of navigator.languages ?? [navigator.language]) {
    const c = l.toLowerCase().split('-')[0];
    const m = OURS.find((x) => x.toLowerCase().split('-')[0] === c);
    if (m) return m;
  }
  return 'en';
};
const want = saved && /^[a-zA-Z0-9-]{2,20}$/.test(saved) ? saved : guess();
let file: LangFile | undefined;
/* The texts have to be here before anything is drawn. When they do not come, the app speaks English. */
if (want !== 'pl' && want !== 'en') {
  try {
    const r = await patient('/api/lang/' + want, { signal: within(8000) });
    if (r.ok) file = await r.json();
  } catch {
    /* English then */
  }
}
export const lang: string = want === 'pl' || file ? want : 'en';
/** Polish and English sit next to each other in the code: L('Zapisz', 'Save'). Other languages come from files, by the English text. `key` and `args` are added while building, see scripts/texts.mjs. */
export const L = (pl: string, en: string, key?: string, args?: Args) =>
  lang === 'pl' ? pl : ((file && lookUp(file, key ?? en, args)) ?? en);
export type Say = typeof L;
/** The same texts in another language, for example for a template. Null when that language cannot be fetched. */
export async function sayIn(code: string): Promise<Say | null> {
  if (code === lang) return L;
  if (code === 'pl') return (pl) => pl;
  if (code === 'en') return (_pl, en) => en;
  try {
    const r = await fetch('/api/lang/' + encodeURIComponent(code), { signal: within(8000) });
    if (!r.ok) return null;
    const f = (await r.json()) as LangFile;
    return (_pl, en, key, args) => lookUp(f, key ?? en, args) ?? en;
  } catch {
    return null;
  }
}
export const setLang = (l: string) => {
  try {
    memo.set('kb-lang', l);
  } catch {
    /* private mode */
  }
  location.reload();
};
document.documentElement.lang = lang;
export const plural = (n: number, one: string, few: string, many: string, enOne: string, enMany: string) =>
  lang === 'pl'
    ? `${n} ${n === 1 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? few : many}`
    : `${n} ${file ? pluralIn(file, n, enOne, enMany) : n === 1 ? enOne : enMany}`;
export const ago = (t: number) => {
  const s = (Date.now() - t) / 1000;
  const f = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' });
  return s < 60
    ? L('przed chwilą', 'just now')
    : s < 3600
      ? f.format(-Math.round(s / 60), 'minute')
      : s < 86400
        ? f.format(-Math.round(s / 3600), 'hour')
        : s < 86400 * 14
          ? f.format(-Math.round(s / 86400), 'day')
          : new Date(t).toLocaleDateString(lang);
};
/** Some messages come from the server in both languages: 'Po polsku. / In English.' */
export const two = (s: string) => {
  const i = s.split(' / ');
  return i.length === 2 ? L(i[0], i[1]) : s;
};
/** Names in the order of the language of the interface: "Łódź" after "Lublin" for a Polish reader, "Board 2" before "Board 10" for everybody. */
export const byName = (() => {
  const how = { numeric: true, sensitivity: 'base' } as const;
  try {
    return new Intl.Collator(lang, how);
  } catch {
    return new Intl.Collator(undefined, how);
  }
})();
