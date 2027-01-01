// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { can } from './rbac';
import type { Hono } from 'hono';
import * as z from 'zod';
import { all, one, run } from './db';
import { who } from './auth';
import { type Custom, type Plugin, SIZE, parsePath, setCustom } from '../shared/custom';

/** Plugins add new kinds of elements. A plugin is one JSON file with a description, checked here before it is stored; it holds no code. Only an administrator installs or removes one. */
const slug = z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/, 'small letters, digits and dashes'),
  fieldId = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/, 'small letters, digits and _');
const Txt = (max: number) =>
  z.union([
    z.string().min(1).max(max),
    z.strictObject({ pl: z.string().min(1).max(max), en: z.string().min(1).max(max) }),
  ]);
const Num = z.number().min(-5000).max(5000),
  Size = z.union([Num, z.string().max(30).regex(SIZE, 'a number, "50%" or "100%-12"')]);
const Tone = z
    .string()
    .max(20)
    .regex(/^(\$color|none|[a-z]+|#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?)$/, 'a palette name, #hex, none or $color'),
  Color = z.union([
    Tone,
    z.strictObject({ by: fieldId, map: z.record(z.string().max(80), Tone).optional(), else: Tone.optional() }),
  ]);
const Val = z.union([z.string().max(5000), z.number(), z.boolean(), z.array(z.string().max(200)).max(50)]);
const When = z.union([
  fieldId,
  z.strictObject({
    field: fieldId,
    is: z.union([Val, z.array(Val).max(20)]).optional(),
    not: z.union([Val, z.array(Val).max(20)]).optional(),
    over: z.number().optional(),
    under: z.number().optional(),
  }),
]);
const Block = z.strictObject({
  draw: z.enum(['rect', 'ellipse', 'line', 'path', 'text', 'bar', 'tags']),
  when: When.optional(),
  x: Size.optional(),
  y: Size.optional(),
  w: Size.optional(),
  h: Size.optional(),
  x2: Size.optional(),
  y2: Size.optional(),
  radius: z.number().min(0).max(500).optional(),
  fill: Color.optional(),
  stroke: Color.optional(),
  width: z.number().min(0).max(40).optional(),
  dash: z.boolean().optional(),
  d: z
    .string()
    .max(4000)
    .refine((s) => !!parsePath(s), 'only absolute M L H V C Q Z on a 100 by 100 grid')
    .optional(),
  text: z.string().max(500).optional(),
  size: z.number().min(6).max(200).optional(),
  font: z.enum(['sans', 'hand', 'mono']).optional(),
  bold: z.boolean().optional(),
  italic: z.boolean().optional(),
  color: Color.optional(),
  align: z.enum(['left', 'center', 'right']).optional(),
  lines: z.number().int().min(1).max(50).optional(),
  strike: When.optional(),
  field: fieldId.optional(),
  max: z.number().optional(),
  back: Color.optional(),
});
const Field = z
  .strictObject({
    id: fieldId.refine((s) => s !== 'text' && s !== 'key', 'text and key are taken'),
    label: Txt(80),
    type: z.enum(['text', 'long', 'number', 'date', 'link', 'check', 'select', 'tags']),
    options: z
      .array(z.strictObject({ id: z.string().min(1).max(80), label: Txt(80), color: Tone.optional() }))
      .min(1)
      .max(50)
      .optional(),
    unit: z.string().max(20).optional(),
    min: z.number().optional(),
    max: z.number().optional(),
    default: Val.optional(),
  })
  .refine((f) => f.type !== 'select' || !!f.options, 'a select needs options');
const Element = z
  .strictObject({
    id: slug,
    name: Txt(60),
    about: Txt(300).optional(),
    icon: z.string().max(8).optional(),
    w: z.number().min(40).max(2000),
    h: z.number().min(24).max(2000),
    title: Txt(80).optional(),
    color: Tone.optional(),
    fields: z.array(Field).max(40).default([]),
    look: z.array(Block).min(1).max(80),
    buttons: z
      .array(z.strictObject({ id: slug, label: Txt(40) }))
      .max(6)
      .optional(),
  })
  .superRefine((e, c) => {
    const ids = new Set(e.fields.map((f) => f.id));
    if (ids.size !== e.fields.length)
      c.addIssue({ code: 'custom', message: 'two fields have the same id', path: ['fields'] });
    const ok = (f?: string) => !f || f === 'text' || f === 'key' || ids.has(f);
    e.look.forEach((b, i) => {
      const used = [
        b.field,
        ...[b.when, b.strike].map((w) => (typeof w === 'string' ? w : w?.field)),
        ...[b.fill, b.stroke, b.color, b.back].map((x) => (typeof x === 'string' ? undefined : x?.by)),
        ...[...(b.text ?? '').matchAll(/\{\{\s*([^}\s]*)\s*\}\}/g)].map((m) => m[1] || '?'),
      ];
      const bad = used.find((f) => !ok(f));
      if (bad) c.addIssue({ code: 'custom', message: `there is no field "${bad}"`, path: ['look', i] });
      if ((b.draw === 'bar' || b.draw === 'tags') && !b.field)
        c.addIssue({ code: 'custom', message: `${b.draw} needs "field"`, path: ['look', i] });
      if (b.draw === 'path' && !b.d) c.addIssue({ code: 'custom', message: 'path needs "d"', path: ['look', i] });
    });
  });
export const PluginFile = z
  .strictObject({
    $schema: z.string().max(300).optional(),
    handyboard_plugin: z.literal(1),
    id: slug,
    name: Txt(80),
    version: z.string().min(1).max(30),
    about: Txt(500).optional(),
    author: z.string().max(120).optional(),
    license: z.string().max(60).optional(),
    homepage: z
      .string()
      .max(300)
      .regex(/^https?:\/\//)
      .optional(),
    elements: z.array(Element).min(1).max(40),
  })
  .refine((p) => new Set(p.elements.map((e) => e.id)).size === p.elements.length, 'two elements have the same id');

export function checkPlugin(x: unknown): { plugin: Plugin } | { err: string } {
  const r = PluginFile.safeParse(x);
  if (r.success) return { plugin: r.data as Plugin };
  const i = r.error.issues[0];
  return { err: `${i.path.join('.') || 'file'}: ${i.message}`.slice(0, 300) };
}
/** Full names of elements are "plugin.element", so two plugins never mix up. */
const named = (p: Plugin): Custom[] => p.elements.map((e) => ({ ...e, id: `${p.id}.${e.id}`, plugin: p.id }));
let now: Custom[] = [];
export const installed = () => now;
export function loadPlugins() {
  now = all('SELECT json FROM plugins ORDER BY created').flatMap((r) => {
    const c = checkPlugin(JSON.parse(r.json));
    if ('err' in c) {
      console.error('plugin skipped:', c.err);
      return [];
    }
    return named(c.plugin);
  });
  setCustom(now);
}

export function mountPlugins(app: Hono) {
  loadPlugins();
  app.get('/api/plugins', (c) => {
    const u = who(c)?.user;
    if (!u) return c.json({ error: 'login' }, 401);
    return c.json(
      all('SELECT json FROM plugins ORDER BY created').map((r) => {
        const p: Plugin = JSON.parse(r.json);
        return {
          id: p.id,
          name: p.name,
          version: p.version,
          about: p.about,
          author: p.author,
          license: p.license,
          homepage: p.homepage,
          elements: p.elements.map((e) => ({ id: `${p.id}.${e.id}`, name: e.name, icon: e.icon })),
        };
      }),
    );
  });
  app.post('/api/plugins', async (c) => {
    const u = who(c)?.user;
    if (!u) return c.json({ error: 'login' }, 401);
    if (!can(u, 'extend')) return c.json({ error: 'role' }, 403);
    const r = checkPlugin(await c.req.json().catch(() => null));
    const current = who(c)?.user;
    if (!current) return c.json({ error: 'login' }, 401);
    if (!can(current, 'extend')) return c.json({ error: 'role' }, 403);
    if ('err' in r) return c.json({ error: 'bad_plugin', detail: r.err }, 400);
    const p = r.plugin;
    const had = one('SELECT 1 FROM plugins WHERE id=?', p.id);
    if (!had && one('SELECT count(*) n FROM plugins')!.n >= 100) return c.json({ error: 'too_many' }, 400);
    run(
      'INSERT INTO plugins(id,json,created) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET json=excluded.json',
      p.id,
      JSON.stringify(p),
      Date.now(),
    );
    loadPlugins();
    return c.json({ id: p.id, version: p.version, updated: !!had });
  });
  app.delete('/api/plugins/:id', (c) => {
    const u = who(c)?.user;
    if (!u) return c.json({ error: 'login' }, 401);
    if (!can(u, 'extend')) return c.json({ error: 'role' }, 403);
    run('DELETE FROM plugins WHERE id=?', c.req.param('id'));
    loadPlugins();
    return c.json({ ok: true });
  });
}
