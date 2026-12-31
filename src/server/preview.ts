// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Fetches the title and a picture of a page for a link card. The address comes from a person, so the server never talks to itself, to its own network or to anything that is not a public web server. */
import { privateAddr, privateName } from '../shared/roles';
import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import net from 'node:net';
import { hostOf, pageMeta, videoOf, webUrl } from '../shared/link';

/** True for addresses that are not on the public internet: this machine, private networks, link-local, carrier NAT, multicast and the like. */
export const privateIp = (ip: string) => !net.isIP(ip) || privateAddr(ip);
// The check sits in the lookup the connection itself uses, so a name cannot answer "public" first and "private" a moment later.
const lookup: net.LookupFunction = (host, o, cb) =>
  dns.lookup(host, { all: true, family: (o as any)?.family ?? 0 }, (err, list) => {
    if (err) return (cb as any)(err);
    const bad = !list.length || list.some((a) => privateIp(a.address));
    if (bad) return (cb as any)(Object.assign(new Error('not a public address'), { code: 'ENOTPUBLIC' }));
    if ((o as any)?.all) (cb as any)(null, list);
    else (cb as any)(null, list[0].address, list[0].family);
  });
const okTarget = (u: URL) =>
  (u.protocol === 'https:' || u.protocol === 'http:') &&
  !u.username &&
  !u.password &&
  (u.port === '' || u.port === '80' || u.port === '443') &&
  !(net.isIP(u.hostname.replace(/^\[|\]$/g, '')) && privateIp(u.hostname.replace(/^\[|\]$/g, ''))) &&
  !privateName(u.hostname);

/** One GET with a size limit, a time limit and at most three redirects, each checked again. */
export function fetchPublic(
  url: string,
  max: number,
  accept: string,
  hops = 3,
): Promise<{ body: Buffer; type: string; url: string } | null> {
  return new Promise((done) => {
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      return done(null);
    }
    if (!okTarget(u)) return done(null);
    let over = false;
    const end = (v: { body: Buffer; type: string; url: string } | null) => {
      if (!over) {
        over = true;
        clearTimeout(timer);
        done(v);
      }
    };
    const req = (u.protocol === 'https:' ? https : http).get(
      u,
      {
        lookup,
        timeout: 6000,
        headers: { 'user-agent': 'Mozilla/5.0 (compatible; link-preview)', accept, 'accept-language': 'en,pl;q=0.8' },
      },
      (res) => {
        const code = res.statusCode ?? 0;
        if (code >= 300 && code < 400 && res.headers.location) {
          res.resume();
          if (hops <= 0) return end(null);
          let next: string;
          try {
            next = new URL(res.headers.location, u).href;
          } catch {
            return end(null);
          }
          fetchPublic(next, max, accept, hops - 1).then(end);
          return;
        }
        if (code !== 200) {
          res.resume();
          return end(null);
        }
        const parts: Buffer[] = [];
        let size = 0;
        res.on('data', (d: Buffer) => {
          size += d.length;
          parts.push(d);
          if (size >= max) {
            req.destroy();
            end({
              body: Buffer.concat(parts).subarray(0, max),
              type: String(res.headers['content-type'] ?? ''),
              url: u.href,
            });
          }
        });
        res.on('end', () =>
          end({ body: Buffer.concat(parts), type: String(res.headers['content-type'] ?? ''), url: u.href }),
        );
        res.on('error', () => end(null));
      },
    );
    const timer = setTimeout(() => {
      req.destroy();
      end(null);
    }, 9000);
    req.on('timeout', () => {
      req.destroy();
      end(null);
    });
    req.on('error', () => end(null));
  });
}

export const previewsOn = () => process.env.LINK_PREVIEWS !== 'off';
/** What a link card shows: a title and the bytes of a picture. Either may be missing. */
export async function linkPreview(url: string): Promise<{ title?: string; desc?: string; image?: Buffer }> {
  const w = webUrl(url);
  if (!w || !previewsOn()) return {};
  const v = videoOf(w);
  if (v) {
    const meta = await fetchPublic(
      'https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + v.id),
      60000,
      'application/json',
    );
    let title: string | undefined, desc: string | undefined;
    try {
      const t = meta && JSON.parse(meta.body.toString('utf8')).title;
      if (typeof t === 'string') title = t.slice(0, 200);
      const a = JSON.parse(meta!.body.toString('utf8')).author_name;
      if (typeof a === 'string') desc = a.slice(0, 120);
    } catch {
      /* no title then */
    }
    for (const n of ['maxresdefault', 'hq720', 'mqdefault']) {
      const p = await fetchPublic(`https://i.ytimg.com/vi/${v.id}/${n}.jpg`, 3e6, 'image/*');
      if (p && p.body.length > 2000 && p.body.length < 3e6) return { title, desc, image: p.body };
    }
    return { title, desc };
  }
  const page = await fetchPublic(w, 400000, 'text/html,application/xhtml+xml');
  if (!page) return {};
  if (/^image\/(png|jpeg|gif|webp)/i.test(page.type)) {
    const pic = await fetchPublic(page.url, 5e6, 'image/*');
    return { title: hostOf(w), image: pic && pic.body.length < 5e6 ? pic.body : undefined };
  }
  if (!/html/i.test(page.type)) return {};
  const m = pageMeta(page.body.toString('utf8'), page.url);
  const pic = m.image ? await fetchPublic(m.image, 5e6, 'image/*') : null;
  return {
    title: m.title,
    desc: m.desc,
    image: pic && pic.body.length > 200 && pic.body.length < 5e6 ? pic.body : undefined,
  };
}
