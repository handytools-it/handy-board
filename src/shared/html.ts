// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Plain text out of small pieces of HTML. Read character by character, so a very long or broken piece cannot slow anything down. */
const NAMED = new Map([
  ['nbsp', ' '],
  ['quot', '"'],
  ['apos', "'"],
  ['lt', '<'],
  ['gt', '>'],
  ['amp', '&'],
]);

/** The character with this number, nothing for a number that is no character, and undefined when it is not a number at all. */
function numbered(s: string): string | undefined {
  const code = /^x[0-9a-f]+$/.test(s) ? Number('0' + s) : /^[0-9]+$/.test(s) ? Number(s) : NaN;
  if (Number.isNaN(code)) return undefined;
  const surrogate = code >= 0xd800 && code <= 0xdfff;
  return code === 0 || code > 0x10ffff || surrogate ? '' : String.fromCodePoint(code);
}

/** Turns `&amp;`, `&#261;` and the like into characters. What it does not know stays as it was. */
export function decode(text: string): string {
  let out = '',
    pos = 0;
  for (;;) {
    const amp = text.indexOf('&', pos);
    if (amp < 0) return out + text.slice(pos);
    const name = text.slice(amp + 1, amp + 12).split(';', 2);
    const key = name[0].toLowerCase();
    const char = name.length < 2 ? undefined : key.startsWith('#') ? numbered(key.slice(1)) : NAMED.get(key);
    out += text.slice(pos, amp) + (char ?? '&');
    pos = char === undefined ? amp + 1 : amp + name[0].length + 2;
  }
}

const BLOCKS = new Set(['p', 'div', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
/** Paragraphs, headings and list items become lines, a list item gets a dot, and every other tag goes away. */
export function textOf(html: unknown): string {
  if (typeof html !== 'string') return '';
  let raw = '',
    pos = 0;
  while (pos < html.length) {
    const open = html.indexOf('<', pos),
      close = open < 0 ? -1 : html.indexOf('>', open);
    if (close < 0) {
      raw += html.slice(pos);
      break;
    }
    raw += html.slice(pos, open);
    const tag = html.slice(open + 1, close).toLowerCase(),
      closing = tag.startsWith('/');
    const name = (closing ? tag.slice(1) : tag).split(/[\s/]/, 1)[0];
    if (name === 'br' || (closing && BLOCKS.has(name))) raw += '\n';
    else if (name === 'li') raw += '• ';
    pos = close + 1;
  }
  const lines = decode(raw)
    .split('\n')
    .map((l) => l.trimEnd());
  return lines
    .filter((l, i) => l || lines[i - 1])
    .join('\n')
    .trim();
}
