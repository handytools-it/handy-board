// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** A link on the board: a card with a picture and the title of the page. A click opens the page in a new tab; a film from YouTube plays in place. */
import { decode } from './html';
import { wrap } from './text';
export interface Video {
  id: string;
  start: number;
}

/** A plain web address and nothing else, or null. */
export function webUrl(s?: string): string | null {
  const t = (s ?? '').trim();
  if (!t || t.length > 2000 || /\s/.test(t)) return null;
  let u: URL;
  try {
    u = new URL(t);
  } catch {
    return null;
  }
  return (u.protocol === 'https:' || u.protocol === 'http:') && u.hostname.includes('.') ? u.href : null;
}
export const hostOf = (url?: string) => {
  try {
    return new URL(url ?? '').hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};
/** Reads the film out of a YouTube address. Anything else gives null. */
export function videoOf(url?: string): Video | null {
  const w = webUrl(url);
  if (!w) return null;
  const u = new URL(w);
  const h = u.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
  let id = '';
  if (h === 'youtu.be') id = u.pathname.split('/')[1] ?? '';
  else if (h === 'youtube.com' || h === 'youtube-nocookie.com') {
    const p = u.pathname.split('/');
    id =
      p[1] === 'watch'
        ? (u.searchParams.get('v') ?? '')
        : ['embed', 'shorts', 'live', 'v'].includes(p[1])
          ? (p[2] ?? '')
          : '';
  }
  if (!/^[\w-]{11}$/.test(id)) return null;
  const m = (u.searchParams.get('t') ?? u.searchParams.get('start') ?? '').match(
    /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/,
  );
  const start = m ? +(m[1] ?? 0) * 3600 + +(m[2] ?? 0) * 60 + +(m[3] ?? 0) : 0;
  return { id, start: Math.min(start, 86400) };
}
/** The address of the player. It uses YouTube's privacy-enhanced mode. */
export const videoEmbed = (v: Video, own = false) =>
  `https://www.${own ? 'youtube' : 'youtube-nocookie'}.com/embed/${v.id}?autoplay=1&rel=0${v.start ? '&start=' + v.start : ''}`;
/** Sizes of a link card. With a picture (or a film) the picture is on top; without one the card is only a title, a few words about the page and its address. */
export function linkLayout(e: { w: number; src?: string; href?: string; desc?: string; ar?: number }): {
  w: number;
  pic: number;
  lines: string[];
  h: number;
} {
  const w = Math.max(160, e.w),
    film = !!videoOf(e.href),
    pic = film
      ? Math.round(w * (e.src && e.ar && e.ar >= 0.5 && e.ar <= 0.8 ? e.ar : 9 / 16))
      : e.src
        ? Math.round(w * Math.max(0.25, Math.min(1.6, e.ar || 9 / 16)))
        : 0,
    most = pic ? 2 : 3;
  const all = e.desc ? wrap(e.desc.replace(/\s+/g, ' ').trim(), w - 28, 13) : [];
  const lines = all.slice(0, most);
  if (all.length > most) lines[most - 1] = lines[most - 1].replace(/.{0,2}$/, '…');
  return { w, pic, lines, h: pic + 38 + (lines.length ? lines.length * 17 + 4 : 0) + 26 };
}

/** Title and picture of a page, read from its head. The picture address is made absolute; only http and https pass. */
export function pageMeta(html: string, base: string): { title?: string; desc?: string; image?: string } {
  const head = html.slice(0, 300000);
  const metas = new Map<string, string>();
  for (const m of head.matchAll(/<meta\b[^>]*>/gi)) {
    const a = (n: string) => m[0].match(new RegExp(`\\b${n}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
    const k = a('property') ?? a('name'),
      v = a('content');
    if (k && v) {
      const key = (k[1] ?? k[2] ?? k[3]).toLowerCase();
      if (!metas.has(key)) metas.set(key, decode(v[1] ?? v[2] ?? v[3] ?? '').trim());
    }
  }
  const t =
    metas.get('og:title') ||
    metas.get('twitter:title') ||
    decode(head.match(/<title[^>]*>([^<]{1,600})<\/title>/i)?.[1] ?? '').trim();
  const img =
    metas.get('og:image:secure_url') ||
    metas.get('og:image') ||
    metas.get('twitter:image') ||
    metas.get('twitter:image:src');
  let image: string | undefined;
  if (img) {
    try {
      const u = new URL(img, base);
      if (u.protocol === 'https:' || u.protocol === 'http:') image = u.href;
    } catch {
      /* a broken address is no picture */
    }
  }
  const d = metas.get('og:description') || metas.get('twitter:description') || metas.get('description');
  return {
    title: t ? t.replace(/\s+/g, ' ').slice(0, 200) : undefined,
    desc: d ? d.replace(/\s+/g, ' ').slice(0, 300) : undefined,
    image,
  };
}
