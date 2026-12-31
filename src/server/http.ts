// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** What every group of /api addresses shares: the error that becomes an answer, who is asking, and reading a checked body. */
import { createReadStream, statSync } from 'node:fs';
import { Readable } from 'node:stream';
import type { Context } from 'hono';
import * as z from 'zod';
import { FRESH, isLocal, sessionOf, who, type User } from './auth';
import { can, type Perm } from './rbac';

export class Fail extends Error {
  constructor(
    public code: string,
    public status = 400,
  ) {
    super(code);
  }
}
export const user = (c: Context): User => {
  const u = who(c)?.user;
  if (!u) throw new Fail('login', 401);
  return u;
};
/** Somebody who has at least one of these permissions on the server. Ask after the body was read: reading waits, and the permission may be gone by then. */
export const may = (c: Context, ...p: Perm[]) => {
  const u = user(c);
  if (!p.some((x) => can(u, x))) throw new Fail('admin', 403);
  return u;
};
/** The owner of the server, for what nobody else may ever do. */
export const boss = (c: Context) => {
  const u = user(c);
  if (!u.owner) throw new Fail('owner_only', 403);
  return u;
};
export const body = async <S extends z.ZodType>(c: Context, s: S): Promise<z.infer<S>> => {
  const r = s.safeParse(await c.req.json().catch(() => ({})));
  if (!r.success) throw new Fail('bad_' + (r.error.issues[0]?.path.join('_') || 'input'));
  return r.data;
};
/** What a request brought, as an object. Broken JSON, a list, a number or nothing at all is a bad request and is answered as one, not as an error of the server. With `need` off such a body counts as an empty one. */
export const sent = async (c: Context, need = true): Promise<Record<string, any>> => {
  const b: unknown = await c.req.json().catch(() => undefined);
  if (b && typeof b === 'object' && !Array.isArray(b)) return b as Record<string, any>;
  if (need) throw new Fail('bad_input');
  return {};
};
export const Name = z.string().trim().min(1).max(60),
  Email = z.string().trim().toLowerCase().pipe(z.email().max(200)),
  Pass = z.string().min(10).max(200);

/** A file from the disk, sent piece by piece instead of being read whole into memory, and in parts when the browser asks for a part (a film, a long PDF, a download that was cut). One range at a time; a request for several is answered with the whole file, which the rules allow. */
export function fileAnswer(c: Context, file: string, headers: Record<string, string>): Response {
  const size = statSync(file).size,
    asked = c.req.header('range')?.trim();
  const base = { ...headers, 'Accept-Ranges': 'bytes' };
  let from = 0,
    to = size - 1,
    part = false;
  const m = asked ? /^bytes=(\d{0,15})-(\d{0,15})$/.exec(asked) : null;
  if (m && (m[1] || m[2])) {
    if (m[1]) {
      from = +m[1];
      to = m[2] ? Math.min(+m[2], size - 1) : size - 1;
    } else {
      from = Math.max(0, size - +m[2]);
      if (+m[2] === 0) from = size;
    }
    if (from >= size || from > to)
      return new Response(null, { status: 416, headers: { ...base, 'Content-Range': `bytes */${size}` } });
    part = true;
  }
  const length = size ? to - from + 1 : 0;
  return new Response(
    length && c.req.method !== 'HEAD'
      ? (Readable.toWeb(createReadStream(file, { start: from, end: to })) as any)
      : null,
    {
      status: part ? 206 : 200,
      headers: {
        ...base,
        'Content-Length': String(length),
        ...(part ? { 'Content-Range': `bytes ${from}-${to}/${size}` } : {}),
      },
    },
  );
}
/** Changing what guards an account needs a proof of identity from the last ten minutes. */
export const fresh = (c: Context, u: User) => {
  if (isLocal(u)) return;
  const s = sessionOf(c);
  if (!s?.fresh || Date.now() - s.fresh > FRESH) throw new Fail('fresh', 403);
};
