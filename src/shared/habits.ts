// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Small things that differ by language and by system. No browser needed, so the tests can read them. */

/** A number the way the language of the person writes it: 3,5 in Polish, 3.5 in English and in Japanese. It keeps as many decimals as it came with. */
export function figure(a: string, lang: string): string {
  const n = Number(a);
  if (!a.trim() || !Number.isFinite(n)) return a;
  const d = (a.split('.')[1] ?? '').length;
  try {
    return new Intl.NumberFormat(lang, {
      minimumFractionDigits: d,
      maximumFractionDigits: d,
      useGrouping: false,
    }).format(n);
  } catch {
    return a;
  }
}
/** A file in the home folder of the person, written the way their system writes it. */
export const inHome = (win: boolean, ...parts: string[]) =>
  win ? '%USERPROFILE%\\' + parts.join('\\') : '~/' + parts.join('/');
