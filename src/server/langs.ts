// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Languages: the ones that come with the app and the ones an administrator uploads. An uploaded file with the code of a built-in language takes its place. */
import { can } from './rbac';
import type { Hono } from 'hono';
import { type Args, type LangFile, checkLang, lookUp } from '../shared/lang';
import en from '../lang/en.json';
import de from '../lang/de.json';
import es from '../lang/es.json';
import fr from '../lang/fr.json';
import pt from '../lang/pt-BR.json';
import { all, one, run } from './db';
import { who } from './auth';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';

const ours = [de, es, fr, pt] as unknown as LangFile[];
const known = Object.keys(en.texts);
let own: LangFile[] = [];
const load = () => {
  own = all('SELECT json FROM langs ORDER BY code').flatMap((r) => {
    const c = checkLang(JSON.parse(r.json), known);
    if ('err' in c) {
      console.error('language skipped:', c.err);
      return [];
    }
    return [c.file];
  });
};
/** A dictionary as it is sent: once as text and once packed, for servers with nothing in front that would pack it. The tag changes when the content does. */
const sent = new WeakMap<object, { json: Buffer; gz: Buffer; tag: string; tagGz: string }>();
const packed = (f: object) => {
  let p = sent.get(f);
  if (!p) {
    const json = Buffer.from(JSON.stringify(f)),
      h = createHash('sha256').update(json).digest('base64url').slice(0, 22);
    p = { json, gz: gzipSync(json), tag: `"${h}"`, tagGz: `"${h}-gz"` };
    sent.set(f, p);
  }
  return p;
};
const find = (code: string) => own.find((f) => f.code === code) ?? ours.find((f) => f.code === code);
export const hasLang = (code: string) => code === 'pl' || code === 'en' || !!find(code);
/** L for one language. The last two arguments are added while building, see scripts/texts.mjs. */
export const langL = (lang?: string) => (pl: string, eng: string, key?: string, args?: Args) =>
  !lang || lang === 'pl' ? pl : lang === 'en' ? eng : (lookUp(find(lang), key ?? eng, args) ?? eng);
export const langName = (code: string) => {
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? 'English';
  } catch {
    return 'English';
  }
};

export function mountLangs(app: Hono) {
  load();
  app.get('/api/lang', (c) =>
    c.json(
      [
        { code: 'pl', name: 'Polski' },
        { code: 'en', name: 'English' },
        ...ours.filter((f) => !own.some((o) => o.code === f.code)),
        ...own,
      ].map((f) => ({
        code: f.code,
        name: f.name,
        own: own.includes(f as LangFile) || undefined,
        done: 'texts' in f ? Object.keys(f.texts).length : known.length,
        all: known.length,
      })),
    ),
  );
  app.get('/api/lang/:code', (c) => {
    const code = c.req.param('code');
    const f = code === 'en' ? en : find(code);
    if (!f) return c.json({ error: 'gone' }, 404);
    // a dictionary is the same for everybody: a browser may keep it and asks each time whether it is still the same
    c.header('Cache-Control', 'no-cache');
    if (c.req.query('file') === undefined) {
      const p = packed(f);
      const gz = /\bgzip\b/.test(c.req.header('accept-encoding') ?? '');
      const tag = gz ? p.tagGz : p.tag;
      c.header('ETag', tag);
      c.header('Vary', 'Accept-Encoding');
      if (c.req.header('if-none-match') === tag) return c.body(null, 304);
      return c.body((gz ? p.gz : p.json) as any, 200, {
        'Content-Type': 'application/json; charset=utf-8',
        ...(gz ? { 'Content-Encoding': 'gzip' } : {}),
      });
    }
    if (c.req.query('file') !== undefined) {
      c.header('Content-Disposition', `attachment; filename="handyboard-${code}.json"`);
      return c.body(
        JSON.stringify(
          { handyboard_lang: 1, code: f.code, name: f.name, note: en.note, texts: { ...en.texts, ...f.texts } },
          null,
          1,
        ),
        200,
        { 'Content-Type': 'application/json; charset=utf-8' },
      );
    }
    return c.json(f);
  });
  app.post('/api/lang', async (c) => {
    const u = who(c)?.user;
    if (!u) return c.json({ error: 'login' }, 401);
    if (!can(u, 'extend')) return c.json({ error: 'role' }, 403);
    const r = checkLang(await c.req.json().catch(() => null), known);
    const current = who(c)?.user;
    if (!current) return c.json({ error: 'login' }, 401);
    if (!can(current, 'extend')) return c.json({ error: 'role' }, 403);
    if ('err' in r) return c.json({ error: 'bad_lang', detail: r.err }, 400);
    const { code, name } = r.file;
    if (!one('SELECT 1 FROM langs WHERE code=?', code) && one('SELECT count(*) n FROM langs')!.n >= 60)
      return c.json({ error: 'too_many' }, 400);
    run(
      'INSERT INTO langs(code,json,created) VALUES(?,?,?) ON CONFLICT(code) DO UPDATE SET json=excluded.json',
      code,
      JSON.stringify(r.file),
      Date.now(),
    );
    load();
    return c.json({
      code,
      name,
      done: r.done,
      all: r.all,
      skipped: r.skipped.slice(0, 20),
      left_out: r.skipped.length,
    });
  });
  app.delete('/api/lang/:code', (c) => {
    const u = who(c)?.user;
    if (!u) return c.json({ error: 'login' }, 401);
    if (!can(u, 'extend')) return c.json({ error: 'role' }, 403);
    run('DELETE FROM langs WHERE code=?', c.req.param('code'));
    load();
    return c.json({ ok: true });
  });
}
