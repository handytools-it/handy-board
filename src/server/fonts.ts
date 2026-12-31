// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
// Fonts for pictures of boards. Our own five fonts draw Latin letters. Other alphabets come from fonts of the machine: a short list of known files, looked for only when a text needs them.
import {
  closeSync,
  existsSync,
  mkdtempSync,
  openSync,
  readSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import type { Run } from '../shared/svg';
import { rtl } from '../shared/text';
import { slimFont } from './slim';

const here = import.meta.dirname;
const root = [here, path.join(here, '..'), path.join(here, '../..')].find((p) =>
  existsSync(path.join(p, 'assets/fonts')),
)!;
/** The fonts that come with the program. */
export const OWN = ['sans-400', 'sans-400i', 'sans-700', 'hand-400', 'mono-400'].map((f) =>
  path.join(root, 'assets/fonts', f + '.ttf'),
);

/** What a font file says about itself: its family, how heavy and slanted it is, and which characters it draws (cmap, formats 4 and 12). A collection gives one entry for each font inside. Only the small tables are read, never the shapes. */
export type Face = {
  family: string;
  weight: number;
  slant: boolean;
  chars: Set<number>;
  /** where its list of tables starts in the file */ at: number;
};
export function facesOf(file: string): Face[] {
  let fd: number;
  try {
    fd = openSync(file, 'r');
  } catch {
    return [];
  }
  const read = (at: number, n: number) => {
    const b = Buffer.alloc(n);
    return b.subarray(0, readSync(fd, b, 0, n, at));
  };
  try {
    const head = read(0, 16);
    const tops =
      head.toString('latin1', 0, 4) === 'ttcf'
        ? Array.from({ length: Math.min(head.readUInt32BE(8), 64) }, (_, i) => read(12 + i * 4, 4).readUInt32BE(0))
        : [0];
    return tops.map((top) => {
      const n = read(top + 4, 2).readUInt16BE(0),
        dir = read(top + 12, n * 16);
      const table = (tag: string, most = 4e6) => {
        for (let i = 0; i < n; i++)
          if (dir.toString('latin1', i * 16, i * 16 + 4) === tag)
            return read(dir.readUInt32BE(i * 16 + 8), Math.min(dir.readUInt32BE(i * 16 + 12), most));
        return null;
      };
      const os2 = table('OS/2', 64);
      return {
        family: familyIn(table('name')),
        weight: os2 && os2.length > 5 ? os2.readUInt16BE(4) : 400,
        slant: !!os2 && os2.length > 63 && (os2.readUInt16BE(62) & 1) === 1,
        chars: charsIn(table('cmap')),
        at: top,
      };
    });
  } catch {
    return [];
  } finally {
    closeSync(fd);
  }
}
/** The family name the picture maker knows a font by: the English one if there is one. */
function familyIn(b: Buffer | null): string {
  if (!b || b.length < 6) return '';
  const strings = b.readUInt16BE(4);
  let best = '',
    rank = 0;
  for (let i = 0, n = b.readUInt16BE(2); i < n && 6 + i * 12 + 12 <= b.length; i++) {
    const r = 6 + i * 12,
      platform = b.readUInt16BE(r),
      kind = b.readUInt16BE(r + 2),
      lang = b.readUInt16BE(r + 4);
    if (b.readUInt16BE(r + 6) !== 1) continue;
    const wide = platform === 0 || (platform === 3 && (kind === 1 || kind === 10));
    const k = wide
      ? platform === 3 && lang === 0x409
        ? 4
        : platform === 0
          ? 3
          : 2
      : platform === 1 && !kind && !lang
        ? 1
        : 0;
    if (k <= rank) continue;
    const raw = b.subarray(strings + b.readUInt16BE(r + 10), strings + b.readUInt16BE(r + 10) + b.readUInt16BE(r + 8));
    best = wide ? Buffer.from(raw).swap16().toString('utf16le') : raw.toString('latin1');
    rank = k;
  }
  return best;
}
function charsIn(b: Buffer | null): Set<number> {
  const out = new Set<number>();
  if (!b || b.length < 4) return out;
  for (let i = 0, n = b.readUInt16BE(2); i < n; i++) {
    const r = 4 + i * 8,
      platform = b.readUInt16BE(r),
      kind = b.readUInt16BE(r + 2),
      at = b.readUInt32BE(r + 4);
    if (!(platform === 0 || (platform === 3 && (kind === 1 || kind === 10)))) continue;
    const format = b.readUInt16BE(at);
    if (format === 12) {
      for (let g = 0, groups = b.readUInt32BE(at + 12); g < groups; g++) {
        const from = b.readUInt32BE(at + 16 + g * 12),
          to = Math.min(b.readUInt32BE(at + 20 + g * 12), 0x10ffff);
        for (let c = from; c <= to; c++) out.add(c);
      }
    } else if (format === 4) {
      const segs = b.readUInt16BE(at + 6) / 2,
        ends = at + 14,
        starts = ends + segs * 2 + 2,
        deltas = starts + segs * 2,
        offsets = deltas + segs * 2;
      for (let s = 0; s < segs; s++) {
        const from = b.readUInt16BE(starts + s * 2),
          to = b.readUInt16BE(ends + s * 2),
          delta = b.readUInt16BE(deltas + s * 2),
          off = b.readUInt16BE(offsets + s * 2);
        for (let c = from; c <= to && c < 0xffff; c++) {
          const g = off ? b.readUInt16BE(offsets + s * 2 + off + (c - from) * 2) : (c + delta) & 0xffff;
          if (g) out.add(c);
        }
      }
    }
  }
  return out;
}

let have: { low: Uint8Array; high: Set<number> } | null = null;
/** What our own fonts draw, read once. Marks that are never seen (joiners, direction marks, picture or text variant) count as drawn: on their own they are no reason to look for a font. */
function own() {
  if (have) return have;
  const low = new Uint8Array(0x10000),
    high = new Set<number>();
  for (const f of OWN) for (const c of facesOf(f)[0]?.chars ?? []) c < 0x10000 ? (low[c] = 1) : high.add(c);
  low.fill(1, 0, 0x21);
  low.fill(1, 0x7f, 0xa1);
  low[0xad] = 1;
  low.fill(1, 0x200b, 0x2010);
  low.fill(1, 0x202a, 0x202f);
  low.fill(1, 0x2060, 0x206a);
  low.fill(1, 0xfe00, 0xfe10);
  low[0xfeff] = 1;
  return (have = { low, high });
}
/** Adds to `into` the characters of a text that our own fonts cannot draw. For Latin letters this is one look into a table for a character, nothing more. */
export function lacking(s: string, into: Set<number>) {
  const { low, high } = own();
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xd800 && c < 0xdc00) {
      const p = s.codePointAt(i)!;
      if (p > 0xffff) {
        i++;
        if (!high.has(p)) into.add(p);
        continue;
      }
    }
    if (!low[c]) into.add(c);
  }
}

/** One writing system: where its characters are, and which files draw it on a Mac, on Windows and elsewhere (Debian and other Linux: the Noto fonts first). The files of a list that are on the machine are tried in this order, and the first one that has the character draws it. Only regular weights. */
type Script = [name: string, at: [number, number][], mac: string, win: string, nix: string];
const noto = (name: string, more = '') => `NotoSans${name}-Regular.ttf${more ? '|' + more : ''}`;
const CJK =
  'NotoSansCJK-Regular.ttc|NotoSansCJK-VF.otf.ttc|NotoSansCJKsc-Regular.otf|NotoSansSC-Regular.otf|SourceHanSansSC-Regular.otf|DroidSansFallbackFull.ttf|DroidSansFallback.ttf|wqy-microhei.ttc|wqy-zenhei.ttc';
const FREE = 'FreeSans.ttf';
export const SCRIPTS: Script[] = [
  // Pictures first, as before: a heart is red when the machine has coloured pictures
  [
    'emoji',
    [
      [0x1f000, 0x1faff],
      [0x2600, 0x27bf],
      [0x2b00, 0x2bff],
      [0x2190, 0x21ff],
      [0x2300, 0x23ff],
      [0x20e3, 0x20e3],
      [0x203c, 0x2049],
      [0x2122, 0x2139],
      [0x24c2, 0x24c2],
      [0x25aa, 0x25fe],
      [0x2934, 0x2935],
      [0x3030, 0x303d],
      [0x3297, 0x3299],
      [0xe0020, 0xe007f],
    ],
    '',
    '',
    'NotoColorEmoji.ttf',
  ],
  [
    'signs',
    [
      [0x2000, 0x2bff],
      [0x1d400, 0x1d7ff],
    ],
    'Apple Symbols.ttf;Menlo.ttc;STIXTwoMath.otf',
    'seguisym.ttf;cambria.ttc',
    'NotoSansSymbols2-Regular.ttf|DejaVuSans.ttf;NotoSansSymbols-Regular.ttf|FreeSans.ttf;NotoSansMath-Regular.ttf',
  ],
  // Greek, Cyrillic and Latin letters that our fonts lack
  [
    'letters',
    [
      [0x180, 0x52f],
      [0x1c80, 0x1c8f],
      [0x1d00, 0x1fff],
      [0x2c60, 0x2c7f],
      [0x2de0, 0x2dff],
      [0xa640, 0xa69f],
      [0xa720, 0xa7ff],
      [0xab30, 0xab6f],
    ],
    'Arial.ttf|Helvetica.ttc',
    'segoeui.ttf|arial.ttf',
    noto('', 'DejaVuSans.ttf|LiberationSans-Regular.ttf|' + FREE),
  ],
  // Japanese before Chinese: where a text has kana, its signs are drawn the Japanese way
  [
    'kana',
    [
      [0x3040, 0x30ff],
      [0x31f0, 0x31ff],
      [0xff61, 0xff9f],
      [0x1b000, 0x1b16f],
    ],
    'ヒラギノ角ゴシック W3.ttc|Hiragino Sans GB.ttc|Arial Unicode.ttf',
    'YuGothR.ttc|meiryo.ttc|msgothic.ttc',
    'NotoSansCJK-Regular.ttc|NotoSansCJKjp-Regular.otf|NotoSansJP-Regular.otf|' + CJK,
  ],
  [
    'hangul',
    [
      [0x1100, 0x11ff],
      [0x3130, 0x318f],
      [0xa960, 0xa97f],
      [0xac00, 0xd7ff],
      [0xffa0, 0xffdc],
    ],
    'AppleGothic.ttf|AppleSDGothicNeo.ttc|Arial Unicode.ttf',
    'malgun.ttf|gulim.ttc',
    'NotoSansCJK-Regular.ttc|NotoSansCJKkr-Regular.otf|NotoSansKR-Regular.otf|' + CJK,
  ],
  [
    'han',
    [
      [0x2e80, 0x303f],
      [0x3100, 0x312f],
      [0x3190, 0x31ef],
      [0x3200, 0x9fff],
      [0xf900, 0xfaff],
      [0xfe30, 0xfe4f],
      [0xff00, 0xff60],
      [0xffe0, 0xffef],
      [0x20000, 0x323af],
    ],
    'Hiragino Sans GB.ttc|STHeiti Light.ttc|Arial Unicode.ttf',
    'msyh.ttc|simsun.ttc|msjh.ttc',
    CJK,
  ],
  [
    'arabic',
    [
      [0x600, 0x6ff],
      [0x750, 0x77f],
      [0x870, 0x8ff],
      [0xfb50, 0xfdff],
      [0xfe70, 0xfefe],
    ],
    'GeezaPro.ttc|Arial.ttf|Arial Unicode.ttf',
    'segoeui.ttf|tahoma.ttf|arial.ttf',
    noto('Arabic', 'NotoNaskhArabic-Regular.ttf|DejaVuSans.ttf|' + FREE),
  ],
  [
    'hebrew',
    [
      [0x590, 0x5ff],
      [0xfb1d, 0xfb4f],
    ],
    'SFHebrew.ttf|Arial.ttf|Arial Unicode.ttf',
    'segoeui.ttf|arial.ttf',
    noto('Hebrew', 'DejaVuSans.ttf|' + FREE),
  ],
  [
    'devanagari',
    [
      [0x900, 0x97f],
      [0xa8e0, 0xa8ff],
      [0x1cd0, 0x1cff],
    ],
    'Kohinoor.ttc|ITFDevanagari.ttc|DevanagariMT.ttc',
    'Nirmala.ttc|Nirmala.ttf|mangal.ttf',
    noto('Devanagari', 'Lohit-Devanagari.ttf|' + FREE),
  ],
  [
    'thai',
    [[0xe00, 0xe7f]],
    'Thonburi.ttc|Ayuthaya.ttf',
    'LeelawUI.ttf|tahoma.ttf',
    noto('Thai', 'Loma.ttf|Garuda.ttf|' + FREE),
  ],
  [
    'bengali',
    [[0x980, 0x9ff]],
    'KohinoorBangla.ttc|Bangla Sangam MN.ttc',
    'Nirmala.ttc|Nirmala.ttf|vrinda.ttf',
    noto('Bengali', FREE),
  ],
  [
    'gurmukhi',
    [[0xa00, 0xa7f]],
    'Gurmukhi Sangam MN.ttc|Gurmukhi MN.ttc',
    'Nirmala.ttc|Nirmala.ttf|raavi.ttf',
    noto('Gurmukhi', FREE),
  ],
  [
    'gujarati',
    [[0xa80, 0xaff]],
    'KohinoorGujarati.ttc|Gujarati Sangam MN.ttc',
    'Nirmala.ttc|Nirmala.ttf|shruti.ttf',
    noto('Gujarati', FREE),
  ],
  ['oriya', [[0xb00, 0xb7f]], 'NotoSansOriya.ttc|Oriya Sangam MN.ttc', 'Nirmala.ttc|Nirmala.ttf', noto('Oriya', FREE)],
  [
    'tamil',
    [[0xb80, 0xbff]],
    'Tamil Sangam MN.ttc|Tamil MN.ttc',
    'Nirmala.ttc|Nirmala.ttf|latha.ttf',
    noto('Tamil', FREE),
  ],
  [
    'telugu',
    [[0xc00, 0xc7f]],
    'KohinoorTelugu.ttc|Telugu Sangam MN.ttc',
    'Nirmala.ttc|Nirmala.ttf|gautami.ttf',
    noto('Telugu'),
  ],
  [
    'kannada',
    [[0xc80, 0xcff]],
    'NotoSansKannada.ttc|Kannada Sangam MN.ttc',
    'Nirmala.ttc|Nirmala.ttf|tunga.ttf',
    noto('Kannada'),
  ],
  [
    'malayalam',
    [[0xd00, 0xd7f]],
    'Malayalam Sangam MN.ttc|Malayalam MN.ttc',
    'Nirmala.ttc|Nirmala.ttf|kartika.ttf',
    noto('Malayalam', FREE),
  ],
  [
    'sinhala',
    [[0xd80, 0xdff]],
    'Sinhala Sangam MN.ttc|Sinhala MN.ttc',
    'Nirmala.ttc|Nirmala.ttf|iskpota.ttf',
    noto('Sinhala', FREE),
  ],
  ['lao', [[0xe80, 0xeff]], 'Lao Sangam MN.ttf|Lao MN.ttc', 'LeelawUI.ttf|DokChampa.ttf', noto('Lao')],
  [
    'tibetan',
    [[0xf00, 0xfff]],
    'Kailasa.ttc',
    'himalaya.ttf',
    'NotoSerifTibetan-Regular.ttf|NotoSansTibetan-Regular.ttf',
  ],
  [
    'myanmar',
    [
      [0x1000, 0x109f],
      [0xa9e0, 0xa9ff],
      [0xaa60, 0xaa7f],
    ],
    'NotoSansMyanmar.ttc|Myanmar Sangam MN.ttc',
    'mmrtext.ttf',
    noto('Myanmar'),
  ],
  [
    'georgian',
    [
      [0x10a0, 0x10ff],
      [0x1c90, 0x1cbf],
      [0x2d00, 0x2d2f],
    ],
    'Arial Unicode.ttf|Helvetica.ttc',
    'segoeui.ttf|sylfaen.ttf',
    noto('Georgian', 'DejaVuSans.ttf|' + FREE),
  ],
  [
    'armenian',
    [
      [0x530, 0x58f],
      [0xfb13, 0xfb17],
    ],
    'NotoSansArmenian.ttc|Mshtakan.ttc',
    'segoeui.ttf|sylfaen.ttf',
    noto('Armenian', 'DejaVuSans.ttf|' + FREE),
  ],
  [
    'ethiopic',
    [
      [0x1200, 0x139f],
      [0x2d80, 0x2ddf],
      [0xab00, 0xab2f],
    ],
    'KefaIII.ttf',
    'ebrima.ttf|nyala.ttf',
    noto('Ethiopic', FREE),
  ],
  [
    'khmer',
    [
      [0x1780, 0x17ff],
      [0x19e0, 0x19ff],
    ],
    'Khmer Sangam MN.ttf|Khmer MN.ttc',
    'LeelawUI.ttf|daunpenh.ttf',
    noto('Khmer'),
  ],
];
/** Private use and the like: no font is looked for. */
const scriptOf = (c: number) => SCRIPTS.filter((s) => s[1].some(([a, b]) => c >= a && c <= b));

/** Where fonts live on this machine. */
export function fontDirs(): string[] {
  const home = homedir();
  if (process.platform === 'darwin')
    return ['/System/Library/Fonts', '/Library/Fonts', path.join(home, 'Library/Fonts')];
  if (process.platform === 'win32')
    return [
      path.join(process.env.WINDIR || process.env.SystemRoot || 'C:\\Windows', 'Fonts'),
      path.join(process.env.LOCALAPPDATA || path.join(home, 'AppData/Local'), 'Microsoft/Windows/Fonts'),
    ];
  return [
    '/usr/share/fonts',
    '/usr/local/share/fonts',
    path.join(home, '.local/share/fonts'),
    path.join(home, '.fonts'),
  ];
}
/** The names of the font files in these folders: only names are read, no file is opened. */
function shelf(dirs: string[]): Map<string, string> {
  const out = new Map<string, string>();
  let seen = 0;
  const walk = (dir: string, deep: number) => {
    let list;
    try {
      list = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const x of list) {
      if (++seen > 20000) return;
      const p = path.join(dir, x.name);
      if (x.isDirectory()) {
        if (deep < 4) walk(p, deep + 1);
      } else if (/\.(ttf|ttc|otf)$/i.test(x.name)) {
        const k = x.name.normalize('NFC').toLowerCase();
        if (!out.has(k)) out.set(k, p);
      }
    }
  };
  for (const d of dirs) walk(d, 0);
  return out;
}

const FROM_RIGHT = new Set(['arabic', 'hebrew']);
/** Drawn word by word, without the spaces, digits and marks between the words, each word at its own size in the middle of the room the board gives it: single signs, and the writing systems of India, Burmese and Khmer. There the picture maker (resvg 2.6.2) loses its place where a vowel sign is written before its letter: within such a word it may misplace that sign, and it would swallow the space or mark that follows, or stretch the word over it, if they were one piece or fitted to their room. Words of the other alphabets are fitted to their room, together with the digits and marks between them. */
const ALONE = new Set(
  'signs devanagari bengali gurmukhi gujarati oriya tamil telugu kannada malayalam sinhala myanmar khmer'.split(' '),
);
/** A font for a writing system should also draw these, so that a sentence with a number and a full stop stays one piece. */
const BASIC = ' 0123456789!.,:;?()-';
const LETTER = /\p{L}/u,
  SPACE = /\s/u;
/** Japanese writing: where a board has it, the signs it shares with Chinese are drawn the Japanese way. */
export const KANA = /[\u3040-\u30ff]/;

type Named = {
  file: string;
  /** the name the picture maker finds it by; for a small copy: the name of the copy, then of the font itself */ family: string;
  chars: Set<number>;
  at: number;
  /** megabytes */ size: number;
  /** for a font that is drawn from a small copy: the font itself */ whole?: Named;
};
const regulars = new Map<string, Named | null>();
/** One file may hold the same signs drawn the Chinese, the Japanese and the Korean way (Noto Sans CJK): each writing takes its own. */
const WAY: Record<string, RegExp> = { han: / SC\b/, kana: / JP\b/, hangul: / KR\b/ };
/** The upright font of ordinary weight in a file, with the name the picture maker finds it by. Among several, one whose name is `like` this. */
function regular(file: string, like?: RegExp) {
  const key = file + (like ? '|' + like.source : '');
  let r = regulars.get(key);
  if (r !== undefined) return r;
  const faces = facesOf(file).filter((f) => f.family && !/['",&<>|]/.test(f.family) && f.chars.size);
  const upright = faces.filter((f) => !f.slant).sort((a, b) => Math.abs(a.weight - 400) - Math.abs(b.weight - 400));
  const best =
    (like && upright.find((f) => f.weight === upright[0].weight && like.test(f.family))) ?? upright[0] ?? faces[0];
  let size = 0;
  try {
    size = statSync(file).size / 1e6;
  } catch {}
  r = best ? { file, family: best.family, chars: best.chars, at: best.at, size } : null;
  regulars.set(key, r);
  return r;
}

/** Writing where one character is one shape, and where the fonts are big: Chinese, Japanese, Korean, single signs. A font file above `BIG` megabytes is not given to the picture maker whole: the picture gets a small copy with its own characters (slim.ts says why). */
const SLIM = new Set(['han', 'kana', 'hangul', 'signs']);
const BIG = 1.5;
/** Korean letters that are put together from parts need the rules of the whole font. */
const PARTS = (c: number) => (c >= 0x1100 && c < 0x1200) || (c >= 0xa960 && c < 0xa980) || (c >= 0xd7b0 && c < 0xd800);
const twins = new Map<Named, Named>();
const slimOf = (f: Named): Named => {
  let t = twins.get(f);
  if (!t) twins.set(f, (t = { ...f, family: `HB ${f.family}|${f.family}`, whole: f }));
  return t;
};
/** What a character costs the picture maker: it reads the font file once more for every one. Milliseconds for a megabyte, measured on a busy machine. */
const COST = 0.1;
/** The most that the fonts of the machine may cost one picture, in milliseconds as counted above. A font above it is left out, the most costly first, and its text shows as boxes: better than a server that draws one picture for minutes. */
const MOST = 8000;
/** Letters of a writing system without a file here: up to so many, every font of the machine is asked. */
const RARE = 500;

let folder = '',
  made = 0;
/** Small copies live in a folder of their own in the place for passing files, until their picture is drawn. */
function keep(b: Buffer): string | null {
  try {
    if (!folder) {
      folder = mkdtempSync(path.join(tmpdir(), 'handy-board-fonts-'));
      const dir = folder;
      process.once('exit', () => {
        try {
          rmSync(dir, { recursive: true, force: true });
        } catch {}
      });
    }
    const file = path.join(folder, `${++made}.otf`);
    writeFileSync(file, b);
    return file;
  } catch {
    return null;
  }
}

export type Fonts = {
  /** our fonts, then the files that this picture needs: fonts of the machine, or small copies of them */ files: string[];
  /** the last resort: every font of the machine, slow and heavy. Only for letters of a writing system that is not on our list, or whose files are not here */ all: boolean;
  /** writing systems that were needed and have no file on this machine */ none: string[];
  /** fonts left out because the picture has too much text for them */ slow: string[];
  /** files made for this picture alone: remove them when it is drawn */ temp: string[];
};
/** Finds fonts of the machine for writing systems, and remembers what it found. Call it once, then ask it for a helper for every picture. `dirs` is for tests: a machine without fonts.
 *
 *  Why every other alphabet is drawn as a piece of text of its own, in a font named for it, and not left to the picture maker's search for a font: that search works character by character and gives up as soon as letters join into one shape (Arabic, Hindi), so a whole line turns into boxes; it reads a Hindi word after a Latin one as Latin and does not join it; and when the font it finds also has Latin letters, it redraws the whole line in that font. Only coloured pictures (emoji) are left to it, as before. */
export function fontFinder(dirs = fontDirs(), platform: string = process.platform) {
  let names: Map<string, string> | null = null;
  const lists = new Map<string, Named[]>();
  const col = platform === 'darwin' ? 2 : platform === 'win32' ? 3 : 4;
  const at = (n: string) => (n ? (names ??= shelf(dirs)).get(n.normalize('NFC').toLowerCase()) : undefined);
  /** The files for a writing system that are on this machine, in the order of the list; among fonts for words, those that also draw digits and common marks come first. */
  const fontsOf = (s: Script): Named[] => {
    let r = lists.get(s[0]);
    if (r) return r;
    const all: Named[] = [];
    for (const n of s[col].split(/[|;]/)) {
      const f = at(n),
        x = f ? regular(f, WAY[s[0]]) : null;
      if (x && !all.includes(x)) all.push(x);
    }
    const whole = (f: Named) => [...BASIC].every((c) => f.chars.has(c.charCodeAt(0)));
    r = s[0] === 'emoji' || ALONE.has(s[0]) ? all : [...all.filter(whole), ...all.filter((f) => !whole(f))];
    if (SLIM.has(s[0])) r = r.map((f) => (f.size > BIG ? slimOf(f) : f));
    lists.set(s[0], r);
    return r;
  };
  const kana = SCRIPTS.find((s) => s[0] === 'kana')!;
  type Pick = { font: Named | null; script: string; none: string[]; all: boolean };
  const picks = new Map<number, Pick>();
  /** Which font of the machine draws a character that ours lack. */
  const pick = (c: number, japanese: boolean): Pick => {
    const key = c * 2 + (japanese ? 1 : 0);
    let r = picks.get(key);
    if (r) return r;
    const ss = scriptOf(c);
    r = { font: null, script: '', none: [], all: false };
    for (const s of ss) {
      const list = s[0] === 'han' && japanese ? [...fontsOf(kana), ...fontsOf(s)] : fontsOf(s);
      const font = list.find((f) => f.chars.has(c));
      if (font) {
        r = { font, script: s[0], none: [], all: false };
        break;
      }
    }
    if (!r.font) {
      r.none = ss.filter((s) => s[0] !== 'emoji' && !fontsOf(s).length).map((s) => s[0]);
      // A letter of a writing system without any file here: the whole collection is asked. Signs, pictures and private characters are not worth it.
      r.all = ss.every((s) => !fontsOf(s).length) && LETTER.test(String.fromCodePoint(c));
    }
    if (picks.size > 50000) picks.clear();
    picks.set(key, r);
    return r;
  };
  /** A helper for one picture. `has` says whether a text like this is anywhere on the board; it is asked at most once, and only by a board with Chinese signs. */
  return (has?: (like: RegExp) => boolean) => {
    const odd = new Set<number>(),
      /** how many characters each font draws */ used = new Map<Named, number>(),
      /** which characters a small copy needs */ wanted = new Map<Named, Set<number>>(),
      none = new Set<string>();
    let all = false,
      rare = 0,
      japanese: boolean | undefined;
    const use = (f: Named, n: number) => void used.set(f, (used.get(f) ?? 0) + n);
    const want = (f: Named, s: string) => {
      if (!f.whole) return;
      let set = wanted.get(f);
      if (!set) wanted.set(f, (set = new Set()));
      for (const ch of s) set.add(ch.codePointAt(0)!);
      // a letter and its mark may be drawn as one character
      const joined = s.normalize('NFC');
      if (joined !== s) for (const ch of joined) set.add(ch.codePointAt(0)!);
    };
    const fontFor = (c: number) => {
      const r = pick(c, c >= 0x2e80 && (japanese ??= !!has?.(KANA)));
      for (const n of r.none) none.add(n);
      all ||= r.all;
      if (r.all) rare++;
      // coloured pictures stay with the picture maker's own search
      if (r.font && r.script === 'emoji') use(r.font, 1);
      return r.font && r.script !== 'emoji' ? r : null;
    };
    return {
      /** Hears a text that is in the picture but not a line of an element. */
      text: (s: string) => lacking(s, odd),
      /** Hears every line of text in the picture. A line of Latin letters costs one look into a table for a character and gives `null`: draw it as it is. A line with another alphabet comes back in pieces, from left to right as they are seen; `width` says how wide the board takes a piece of the line to be. */
      line(s: string, width: (part: string) => number): Run[] | null {
        const { low, high } = own();
        let i = 0;
        while (i < s.length && low[s.charCodeAt(i)]) i++;
        if (i === s.length) return null;
        // which font draws each character: one of the machine, or ours
        type Bit = {
          ch: string;
          c: number;
          font: Named | null;
          script: string;
          rtl: boolean;
          alone: boolean;
          /** our fonts draw it */ ours: boolean;
          /** and it is not a letter */ plain: boolean;
        };
        const bits: Bit[] = [];
        let any = false;
        for (const ch of s) {
          const c = ch.codePointAt(0)!,
            ours = c < 0x10000 ? !!low[c] : high.has(c),
            r = ours ? null : fontFor(c);
          if (r) any = true;
          else if (!ours) odd.add(c);
          bits.push({
            ch,
            c,
            font: r?.font ?? null,
            script: r?.script ?? '',
            ours,
            rtl: !!r && FROM_RIGHT.has(r.script),
            alone: !!r && ALONE.has(r.script),
            plain: ours && !LETTER.test(ch),
          });
        }
        if (!any) return null;
        const base = rtl(s);
        // spaces, digits and marks between two words of a writing system stay with them, if their font draws them
        for (let a = 0; a < bits.length; a++) {
          const b = bits[a],
            f = b.font;
          if (!f || b.alone) continue;
          // Greek with breathings, Latin with rare marks: the whole word goes to the font that has the rare letter, not letter by letter
          const word = b.script === 'letters';
          const same = (k: number) => bits[k].font === f && bits[k].rtl === b.rtl && !bits[k].alone,
            takes = (k: number) => !bits[k].font && f.chars.has(bits[k].c) && (bits[k].plain || (word && bits[k].ours)),
            take = (k: number) => Object.assign(bits[k], { font: f, rtl: b.rtl });
          let e = a;
          for (let k = a + 1; k < bits.length && (same(k) || takes(k)); k++) if (same(k)) e = k;
          for (let k = a; k <= e; k++) take(k);
          // and a bracket before or a full stop after, where the line reads the same way as they do
          if (b.rtl === base || word) {
            while (e + 1 < bits.length && takes(e + 1) && !SPACE.test(bits[e + 1].ch)) take(++e);
            for (let k = a - 1; k >= 0 && takes(k) && !SPACE.test(bits[k].ch); k--) take(k);
          }
          a = e;
        }
        type Piece = { s: string; font: Named | null; alone: boolean; side: 'L' | 'R' | '' };
        const pieces: Piece[] = [];
        for (let a = 0; a < bits.length;) {
          const b = bits[a];
          let e = a;
          // of what our own fonts draw, words and the spaces and marks around them are pieces of their own: which way spaces go is decided below
          while (
            e + 1 < bits.length &&
            bits[e + 1].font === b.font &&
            bits[e + 1].rtl === b.rtl &&
            (b.font || bits[e + 1].plain === b.plain)
          )
            e++;
          const part = bits.slice(a, e + 1);
          const text = part.map((x) => x.ch).join('');
          if (b.font) {
            use(b.font, part.length);
            want(b.font, text);
          }
          pieces.push({
            s: text,
            font: b.font,
            alone: b.alone,
            side: b.font ? (b.rtl ? 'R' : 'L') : part.every((x) => x.plain) ? '' : 'L',
          });
          a = e + 1;
        }
        // Which way the pieces go, as a browser decides it: spaces and marks between two pieces of one direction follow them, others follow the line
        const line = base ? 'R' : 'L';
        const strong = (from: number, step: number) => {
          for (let k = from; k >= 0 && k < pieces.length; k += step) if (pieces[k].side) return pieces[k].side;
          return line;
        };
        const sides = pieces.map((p, k) =>
          p.side ? p.side : strong(k - 1, -1) === strong(k + 1, 1) ? strong(k - 1, -1) : line,
        );
        const order = pieces.map((_, k) => k);
        const turn = (side: string) => {
          for (let a = 0; a < order.length; a++) {
            let e = a;
            while (sides[order[a]] === side && e + 1 < order.length && sides[order[e + 1]] === side) e++;
            if (e > a) order.splice(a, e - a + 1, ...order.slice(a, e + 1).reverse());
            a = e;
          }
        };
        if (base) {
          order.reverse();
          turn('L');
        } else turn('R');
        const out: Run[] = [];
        let was = -2;
        for (const k of order) {
          const p = pieces[k],
            last = out[out.length - 1];
          // neighbours in our own fonts that follow each other as they are written are one piece again
          if (!p.font && sides[k] === 'L' && was === k - 1 && last && !last.family && !last.rtl) {
            last.s += p.s;
            last.w = width(last.s);
          } else
            out.push({
              s: p.s,
              w: width(p.s),
              ...(p.font ? { family: p.font.family, ...(p.alone ? {} : { fit: true }) } : {}),
              ...(sides[k] === 'R' ? { rtl: true } : {}),
            });
          was = k;
        }
        return out;
      },
      /** The fonts this picture needs. Nothing lacking: nothing is looked for, and the answer is our five fonts. */
      fonts(): Fonts {
        for (const c of odd) {
          const r = fontFor(c);
          if (r?.font) {
            use(r.font, 1);
            want(r.font, String.fromCodePoint(c));
          }
        }
        if (!used.size && !all) return { files: OWN, all: false, none: [...none], slow: [], temp: [] };
        const slow: string[] = [];
        if (rare > RARE) {
          all = false;
          slow.push('writing that is not on the list of fonts');
        }
        // the files, each with what it costs; the same file asked for twice counts once
        const files = new Map<string, { cost: number; temp: boolean; name: string }>();
        const add = (file: string, size: number, n: number, name: string, temp = false) => {
          const was = files.get(file);
          files.set(file, { cost: (was?.cost ?? 0) + n * size * COST, temp, name });
        };
        for (const [f, n] of used) {
          const w = f.whole,
            chars = w && wanted.get(f);
          const small = w && chars && ![...chars].some(PARTS) ? slimFont(w.file, w.at, chars, `HB ${w.family}`) : null,
            file = small && keep(small);
          if (small && file) add(file, small.length / 1e6, n, w!.family, true);
          else add((w ?? f).file, f.size, n, (w ?? f).family);
        }
        const temp: string[] = [];
        let sum = 0;
        for (const x of files.values()) sum += x.cost;
        for (const [file, x] of [...files].sort((a, b) => b[1].cost - a[1].cost)) {
          if (sum > MOST) {
            sum -= x.cost;
            slow.push(x.name);
            files.delete(file);
            if (x.temp) drop([file]);
          } else if (x.temp) temp.push(file);
        }
        return { files: [...OWN, ...files.keys()], all, none: [...none], slow, temp };
      },
    };
  };
}
/** Removes the small copies of a picture that is drawn. */
export function drop(files: string[]) {
  for (const f of files)
    try {
      rmSync(f, { force: true });
    } catch {}
}
