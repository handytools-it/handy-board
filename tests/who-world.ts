// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** A server with one board on which there is one of everything, and all kinds of people. Used by tests/e2e-who-can.ts. */
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';

export const sleep = (n: number) => new Promise((r) => setTimeout(r, n));
const sha = (s: string) => createHash('sha256').update(s).digest('base64url'),
  rid = () => randomBytes(12).toString('base64url');
export interface Man {
  id: string;
  ck: string;
  name: string;
}
export async function world(PORT: number, env: Record<string, string> = {}) {
  const B = `http://localhost:${PORT}`,
    data = mkdtempSync(path.join(tmpdir(), 'kbwo-'));
  const o = { log: '' };
  const srv = spawn(process.execPath, ['--no-warnings', 'dist/server.mjs'], {
    env: {
      ...process.env,
      DATA_DIR: data,
      PORT: String(PORT),
      SETUP_TOKEN: 't',
      BASE_URL: '',
      DEMO: 'on',
      LINK_PREVIEWS: 'off',
      ...env,
    },
  });
  srv.stderr.on('data', (d) => (o.log += d));
  process.on('exit', () => srv.kill());
  for (let i = 0; ; i++) {
    if (
      await fetch(B + '/api/health').then(
        (r) => r.ok,
        () => false,
      )
    )
      break;
    if (i > 200) throw new Error('no server\n' + o.log);
    await sleep(60);
  }
  const db = new DatabaseSync(path.join(data, 'board.db'));
  db.exec('PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON');
  const rows = (q: string, ...a: any[]) => db.prepare(q).all(...a) as any[],
    sql = (q: string, ...a: any[]) => {
      db.prepare(q).run(...a);
    };
  const call = async (m: string, p: string, b?: any, ck = '') => {
    const bin = b instanceof Uint8Array;
    const r = await fetch(B + p, {
      method: m,
      redirect: 'manual',
      headers: { ...(b !== undefined && !bin ? { 'content-type': 'application/json' } : {}), cookie: ck },
      body: b === undefined ? undefined : bin ? (b as any) : JSON.stringify(b),
    });
    const t = await r.text();
    let j: any = null;
    try {
      j = JSON.parse(t);
    } catch {
      /* text */
    }
    return {
      s: r.status,
      j,
      t,
      ck: r.headers
        .getSetCookie()
        .map((c) => c.split(';')[0])
        .join('; '),
    };
  };
  const setup = await call('POST', '/api/setup', {
    token: 't',
    name: 'Rita Root',
    email: 'root@example.com',
    password: 'dlugie-haslo-1',
  });
  assert.equal(setup.s, 200);
  const session = (id: string) => {
    const t = rid();
    sql('INSERT INTO sessions(hash,user_id,expires,fresh) VALUES(?,?,?,?)', sha(t), id, Date.now() + 864e5, Date.now());
    return 'kb_session=' + t;
  };
  const mk = (
    name: string,
    email = name.split(' ')[0].toLowerCase() + '@example.com',
    role: string | null = null,
  ): Man => {
    const id = rid();
    sql(
      'INSERT INTO users(id,email,name,pass,admin,created,role) VALUES(?,?,?,?,0,?,?)',
      id,
      email,
      name,
      'x',
      Date.now(),
      role,
    );
    return { id, ck: session(id), name };
  };
  const root: Man = { id: rows('SELECT id FROM users WHERE owner=1')[0].id, ck: setup.ck, name: 'Rita Root' };
  for (const f of ['metric', 'risk']) {
    const r = await call(
      'POST',
      '/api/plugins',
      JSON.parse(readFileSync(`examples/plugins/${f}.json`, 'utf8')),
      root.ck,
    );
    assert.equal(r.s, 200, r.t);
  }
  return { B, o, srv, rows, sql, call, mk, session, root, rid, sha };
}
const RISK = JSON.parse(readFileSync('examples/plugins/risk.json', 'utf8')).elements[0].id as string;
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
/** One of every kind, each in its place. The names say what an element is for. */
export const KINDS = (pdf = '', gif = '') => {
  const at = (c: number, r: number) => ({ x: c * 260, y: r * 260 });
  const s = { w: 180, h: 180 };
  return [
    { id: 'sticky01', t: 'sticky', ...at(0, 0), ...s, z: 10, text: 'Note one', color: 'yellow' },
    { id: 'sticky02', t: 'sticky', ...at(1, 0), ...s, z: 11, text: 'Note two', color: 'blue' },
    { id: 'text0001', t: 'text', ...at(2, 0), w: 180, h: 40, z: 12, text: 'Plain text' },
    {
      id: 'shape001',
      t: 'shape',
      ...at(3, 0),
      ...s,
      z: 13,
      text: 'Shape',
      kind: 'round',
      color: 'white',
      stroke: 'ink',
    },
    { id: 'card0001', t: 'card', ...at(4, 0), w: 220, h: 120, z: 14, text: 'Task', status: 'todo' },
    {
      id: 'line0001',
      t: 'line',
      x: 0,
      y: 0,
      w: 0,
      h: 0,
      z: 15,
      from: { id: 'sticky01' },
      to: { id: 'sticky02' },
      a1: 'arrow',
      stroke: 'ink',
    },
    {
      id: 'line0002',
      t: 'line',
      x: 0,
      y: 0,
      w: 0,
      h: 0,
      z: 16,
      from: { x: 520, y: 180 },
      to: { x: 700, y: 230 },
      ls: 'curve',
      stroke: 'ink',
    },
    {
      id: 'table001',
      t: 'table',
      ...at(0, 1),
      w: 240,
      h: 120,
      z: 17,
      cells: [
        ['One', 'Two'],
        ['a', 'b'],
      ],
    },
    { id: 'doc00001', t: 'doc', ...at(1, 1), ...s, z: 18, text: '# Document\n\nWords' },
    { id: 'link0001', t: 'link', ...at(2, 1), ...s, z: 19, href: 'https://example.com/', text: 'Page' },
    {
      id: 'film0001',
      t: 'link',
      ...at(3, 1),
      ...s,
      z: 20,
      href: 'https://www.youtube.com/watch?v=abcdefghijk',
      text: 'Film',
    },
    { id: 'stamp001', t: 'stamp', ...at(4, 1), w: 60, h: 60, z: 21, text: '👍' },
    { id: 'image001', t: 'image', ...at(0, 2), ...s, z: 22, src: 'file:a.png' },
    ...(gif ? [{ id: 'gif00001', t: 'image', ...at(1, 2), ...s, z: 23, src: gif }] : []),
    ...(pdf
      ? [
          {
            id: 'pdf00001',
            t: 'pdf',
            ...at(2, 2),
            w: 180,
            h: 240,
            z: 24,
            src: pdf,
            pages: 3,
            page: 1,
            ar: 1.41,
            text: 'Rules.pdf',
          },
        ]
      : []),
    { id: 'draw0001', t: 'draw', ...at(3, 2), w: 100, h: 60, z: 25, pts: [0, 0, 50, 60, 100, 0], stroke: 'red', sw: 4 },
    { id: 'custom01', t: 'custom', ...at(4, 2), w: 220, h: 140, z: 26, ct: 'risk.' + RISK, text: 'Risk' },
    {
      id: 'quest001',
      t: 'ask',
      ...at(0, 3),
      w: 240,
      h: 196,
      z: 34,
      ask: 'choice',
      text: 'Which one?',
      opts: ['This', 'That'],
    },
    { id: 'frame001', t: 'frame', ...at(0, 4), w: 460, h: 300, z: 1, text: 'First frame', color: 'white', ord: 1 },
    { id: 'inside01', t: 'sticky', x: 40, y: 1100, ...s, z: 27, text: 'Inside', color: 'green', frame: 'frame001' },
    { id: 'frame002', t: 'frame', ...at(2, 4), w: 460, h: 300, z: 2, text: 'Second frame', color: 'white', ord: 2 },
    {
      id: 'ask00001',
      t: 'sticky',
      x: 560,
      y: 1100,
      ...s,
      z: 28,
      text: 'With a link',
      color: 'pink',
      href: 'https://example.com/a',
      frame: 'frame002',
    },
    { id: 'locked01', t: 'sticky', ...at(0, 6), ...s, z: 29, text: 'Locked', lock: true },
    { id: 'locked02', t: 'sticky', ...at(1, 6), ...s, z: 30, text: 'Owner only', lock: 'owner' },
    { id: 'covered1', t: 'sticky', ...at(2, 6), ...s, z: 31, text: 'Covered words', hid: true },
    { id: 'group001', t: 'sticky', ...at(3, 6), ...s, z: 32, text: 'In a group', g: 'group' },
    { id: 'group002', t: 'sticky', ...at(4, 6), ...s, z: 33, text: 'Also', g: 'group' },
  ];
};
export const RISK_CT = 'risk.' + RISK;
export const FILES = { 'a.png': PNG };
