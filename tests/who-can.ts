// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/**
 * Who may do what on a board, asked of the running server. Every kind of person × every address, setting, message and tool in tests/who-server.ts.
 * A refusal has to leave the board as it was. Raw writes go straight to the socket, past the interface. What is found in the source and is missing in the table fails the first check.
 * The table for people is docs/WHO-CAN-WHAT.md; the buttons are checked in tests/e2e-who-can.ts.
 */
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import * as Y from 'yjs';
import * as sync from 'y-protocols/sync';
import * as enc from 'lib0/encoding';
import * as dec from 'lib0/decoding';
import { elsMap, metaMap, putEl, threadsMap } from '../src/shared/ops';
import { LIVE, liveMessage, readLive } from '../src/shared/live';
import { LOOSE, MAPS, MESSAGES, META, OPS, PEER, TOOLS, V1, type Ctx, type Op } from './who-server';
import { portOf } from './ports';

const PORT = +(process.env.PORT_WHO ?? portOf(import.meta.url)),
  EAR = portOf(import.meta.url, 1),
  B = `http://localhost:${PORT}`,
  PW = 'dlugie-haslo-1',
  data = mkdtempSync(path.join(tmpdir(), 'kbwho-'));
let log = '';
const sleep = (n: number) => new Promise((r) => setTimeout(r, n));
const until = async (f: () => any, what: string, ms = 5000) => {
  const t = Date.now();
  for (;;) {
    const v = await f();
    if (v) return v;
    if (Date.now() - t > ms) throw new Error('timeout: ' + what);
    await sleep(20);
  }
};
const srv = spawn(process.execPath, ['--no-warnings', 'dist/server.mjs'], {
  env: {
    ...process.env,
    DATA_DIR: data,
    PORT: String(PORT),
    SETUP_TOKEN: 't',
    BASE_URL: '',
    DEMO: 'on',
    LINK_PREVIEWS: 'off',
  },
});
srv.stderr.on('data', (d) => (log += d));
process.on('exit', () => srv.kill());
await until(
  () =>
    fetch(B + '/api/health').then(
      (r) => r.ok,
      () => false,
    ),
  'server',
  15000,
);
const db = new DatabaseSync(path.join(data, 'board.db'));
db.exec('PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON');
const rows = (q: string, ...a: any[]) => db.prepare(q).all(...a) as any[],
  sql = (q: string, ...a: any[]) => {
    db.prepare(q).run(...a);
  };
const sha = (s: string) => createHash('sha256').update(s).digest('base64url'),
  rid = () => randomBytes(12).toString('base64url');
const call = async (m: string, p: string, b?: any, ck = '', h: any = {}, ms = 20000) => {
  const bin = b instanceof Uint8Array;
  const r = await fetch(B + p, {
    method: m,
    redirect: 'manual',
    signal: AbortSignal.timeout(ms),
    headers: { ...(b !== undefined && !bin ? { 'content-type': 'application/json' } : {}), cookie: ck, ...h },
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
const bad: string[] = [];
let asked = 0;
const check = async (name: string, f: () => Promise<any> | any) => {
  try {
    const n = await f();
    console.log('  ok  ' + name + (typeof n === 'number' ? ` (${n})` : ''));
  } catch (e) {
    bad.push(name);
    console.log(`  BAD ${name}\n      ${(e as Error).message.split('\n').slice(0, 40).join('\n      ')}`);
  }
};
const PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  ),
  PDF = readFileSync('tests/fixtures/' + readdirSync('tests/fixtures').find((f) => f.endsWith('.pdf'))!),
  JPG = Buffer.from(
    '/9j/4AAQSkZJRgABAQAASABIAAD/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9sAQwATExMTExMgExMgLSAgIC09LS0tLT1NPT09PT1NXU1NTU1NTV1dXV1dXV1dcHBwcHBwg4ODg4OTk5OTk5OTk5OT/9sAQwEXGBglIyVAIyNAmWhVaJmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZ/90ABAAB/9oADAMBAAIRAxEAPwDQooorA9Y//9k=',
    'base64',
  );

// ---- a browser without its interface: whatever is written into the document goes straight to the server
class Raw {
  doc = new Y.Doc();
  peers = new Map<number, any>();
  lives: any[] = [];
  hello: any;
  json: any[] = [];
  code = 0;
  clock = 0;
  ws!: WebSocket;
  constructor(
    public ck: string,
    public id: string,
  ) {
    this.doc.on('update', (u: Uint8Array, o: any) => {
      if (o === this) return;
      const e = enc.createEncoder();
      enc.writeVarUint(e, 0);
      sync.writeUpdate(e, u);
      this.ws.send(enc.toUint8Array(e));
    });
  }
  open() {
    return new Promise<this>((yes, no) => {
      const w = (this.ws = new WebSocket(`ws://localhost:${PORT}/ws/${this.id}`, { headers: { cookie: this.ck } }));
      w.binaryType = 'arraybuffer';
      w.on('error', no);
      w.on('close', (c) => {
        this.code = c;
      });
      w.on('unexpected-response', (_q, r) => no(new Error('refused ' + r.statusCode)));
      w.on('open', () => {
        const e = enc.createEncoder();
        enc.writeVarUint(e, 0);
        sync.writeSyncStep1(e, this.doc);
        w.send(enc.toUint8Array(e));
      });
      w.on('message', (m: ArrayBuffer) => {
        this.take(new Uint8Array(m)) && yes(this);
      });
    });
  }
  take(m: Uint8Array): boolean {
    const d = dec.createDecoder(m),
      k = dec.readVarUint(d);
    if (k === 0) {
      const e = enc.createEncoder();
      enc.writeVarUint(e, 0);
      const t = sync.readSyncMessage(d, e, this.doc, this);
      if (enc.length(e) > 1) this.ws.send(enc.toUint8Array(e));
      return t === 1;
    }
    if (k === 1) {
      const a = dec.createDecoder(dec.readVarUint8Array(d));
      for (let n = dec.readVarUint(a); n > 0; n--) {
        const id = dec.readVarUint(a);
        dec.readVarUint(a);
        const s = JSON.parse(dec.readVarString(a));
        s ? this.peers.set(id, s) : this.peers.delete(id);
      }
    } else if (k === LIVE) for (let n = dec.readVarUint(d); n > 0; n--) this.lives.push(readLive(d)[1]);
    else if (k === 9) {
      const j = JSON.parse(dec.readVarString(d));
      this.json.push(j);
      if (j.t === 'hello') this.hello = j;
    }
    return false;
  }
  here(o: any) {
    const s = enc.createEncoder();
    enc.writeVarUint(s, 1);
    enc.writeVarUint(s, this.doc.clientID);
    enc.writeVarUint(s, ++this.clock);
    enc.writeVarString(s, JSON.stringify({ name: 'x', color: '#157A6E', ...o }));
    const e = enc.createEncoder();
    enc.writeVarUint(e, 1);
    enc.writeVarUint8Array(e, enc.toUint8Array(s));
    this.ws.send(enc.toUint8Array(e));
  }
  say(l: any) {
    this.ws.send(liveMessage([[this.doc.clientID, l]]));
  }
  /** Answers come in order, so an answer to a question means that what was sent before has been dealt with. */
  async settled() {
    const fresh = new Raw(this.ck, this.id);
    this.ws.send(
      enc.toUint8Array(
        (() => {
          const e = enc.createEncoder();
          enc.writeVarUint(e, 0);
          sync.writeSyncStep1(e, fresh.doc);
          return e;
        })(),
      ),
    );
    await sleep(40);
  }
  close() {
    this.ws.close();
  }
  /** Waits until the server knows, too. */
  async gone() {
    const end = new Promise((r) => this.ws.once('close', r));
    this.ws.close();
    await end;
    await sleep(150);
  }
}
const open = (ck: string, id: string) => new Raw(ck, id).open();

// ---- people. Accounts and boards are put into the database, so that hundreds of cases do not run into the limits for one address
const setup = await call('POST', '/api/setup', {
  token: 't',
  name: 'Szefowa Serwera',
  email: 'root@example.com',
  password: PW,
});
assert.equal(setup.s, 200);
interface Man {
  id: string;
  ck: string;
  name: string;
}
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
const root: Man = { id: rows('SELECT id FROM users WHERE owner=1')[0].id, ck: setup.ck, name: 'Szefowa Serwera' };
const P = {
  olga: mk('Olga Właścicielka'),
  ed: mk('Edek Edytor'),
  co: mk('Kornel Komentator', 'kornel@example.com'),
  vi: mk('Wiola Widz'),
  sam: mk('Sam Obcy'),
  adam: mk('Adam Admin', undefined, 'admin'),
  lena: mk('Lena Opiekun'),
  mila: mk('Mila Osoba'),
  marta: mk('Marta Zarządza'),
  linus: mk('Linus Link'),
  demo: mk('Gość demo', 'demo-zmyslony@demo.invalid'),
};
const space = (await call('POST', '/api/spaces', { name: 'Zmyślony dział' }, P.lena.ck)).j.id as string;
assert.ok(space);
for (const p of [P.mila, P.marta])
  sql('INSERT INTO space_members(space_id,user_id,lead,since) VALUES(?,?,0,?)', space, p.id, Date.now());
const ear = http
  .createServer((_q, r) => {
    r.setHeader('content-type', 'text/event-stream');
    r.end(
      'data: {"choices":[{"index":0,"delta":{"content":"Zmyślona odpowiedź"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
    );
  })
  .listen(EAR);
sql(
  "INSERT INTO providers(id,user_id,shared,kind,label,base_url,model,created) VALUES('zmyslony',?,1,'openai','Zmyślony',?,'zmyslony',?)",
  root.id,
  `http://127.0.0.1:${EAR}/v1`,
  Date.now(),
);

type Who = {
  rank: 0 | 1 | 2 | 3 | 4;
  on: 'private' | 'space' | 'demo';
  user?: Man;
  /** was made a co-host */ host?: true;
  /** came with a link of this role */ link?: 'edit' | 'comment' | 'view';
  /** agents of this person may work here */ agents?: boolean;
  state?: 'out' | 'wait' | 'gone';
  say: string;
  role?: string;
};
const WHO: Record<string, Who> = {
  owner: { rank: 4, on: 'private', user: P.olga, agents: true, say: 'the owner of the board' },
  ed: { rank: 3, on: 'private', user: P.ed, agents: true, say: 'an account that may edit' },
  co: { rank: 2, on: 'private', user: P.co, agents: true, say: 'an account that may comment' },
  vi: { rank: 1, on: 'private', user: P.vi, agents: true, say: 'an account that may look' },
  cohost: { rank: 4, on: 'private', user: P.ed, agents: true, host: true, say: 'a co-host with an account' },
  gHost: { rank: 4, on: 'private', link: 'view', host: true, say: 'a co-host who came with a link for looking' },
  gE: { rank: 3, on: 'private', link: 'edit', say: 'a guest with a link for editing' },
  gC: { rank: 2, on: 'private', link: 'comment', say: 'a guest with a link for commenting' },
  gV: { rank: 1, on: 'private', link: 'view', say: 'a guest with a link for looking' },
  linked: { rank: 3, on: 'private', link: 'edit', user: P.linus, say: 'an account that came with a link for editing' },
  member: { rank: 3, on: 'space', user: P.mila, agents: true, say: 'a person of the space' },
  memberC: {
    rank: 2,
    on: 'space',
    user: P.mila,
    agents: true,
    role: 'comment',
    say: 'a person of the space where the space may comment',
  },
  memberV: {
    rank: 1,
    on: 'space',
    user: P.mila,
    agents: true,
    role: 'view',
    say: 'a person of the space where the space may look',
  },
  manager: { rank: 4, on: 'space', user: P.marta, agents: true, say: 'a person of the space who manages this board' },
  lead: { rank: 4, on: 'space', user: P.lena, agents: true, say: 'the lead of the space' },
  spaceless: { rank: 0, on: 'space', user: P.sam, say: 'somebody from outside the space' },
  helper: { rank: 4, on: 'space', user: root, say: 'the owner of the server who stepped into the space' },
  bossS: { rank: 0, on: 'space', user: P.adam, say: 'an administrator outside the space' },
  demo: { rank: 4, on: 'demo', user: P.demo, agents: true, say: 'a demo account on its own board' },
  host: { rank: 1, on: 'demo', user: root, say: 'the owner of the server looking at the demo' },
  root: { rank: 0, on: 'private', user: root, say: 'the owner of the server without access' },
  admin: { rank: 0, on: 'private', user: P.adam, say: 'an administrator without access' },
  sam: { rank: 0, on: 'private', user: P.sam, say: 'an account without access' },
  out: { rank: 0, on: 'private', link: 'edit', state: 'out', say: 'a person shown out' },
  wait: { rank: 0, on: 'private', link: 'edit', state: 'wait', say: 'a person in the waiting room' },
  gone: { rank: 0, on: 'private', link: 'edit', state: 'gone', say: 'a guest whose link was switched off' },
  nobody: { rank: 0, on: 'private', say: 'nobody: no account, no link' },
};
// ---- boards. One is drawn, every case gets a copy
const first = (
  await call(
    'POST',
    '/api/boards',
    {
      title: 'Wzór',
      els: [
        { id: 'note0001', t: 'sticky', x: 0, y: 0, w: 180, h: 180, z: 1, text: 'Pierwsza', color: 'yellow' },
        { id: 'note0002', t: 'sticky', x: 220, y: 0, w: 180, h: 180, z: 2, text: 'Druga', color: 'yellow' },
        { id: 'frame001', t: 'frame', x: -40, y: -60, w: 600, h: 400, z: 0, text: 'Ramka' },
        { id: 'kept0001', t: 'sticky', x: 0, y: 500, w: 180, h: 180, z: 3, text: 'Zablokowana', lock: true },
        { id: 'kept0002', t: 'sticky', x: 220, y: 500, w: 180, h: 180, z: 4, text: 'Tylko właściciel', lock: 'owner' },
        { id: 'hidden01', t: 'sticky', x: 440, y: 500, w: 180, h: 180, z: 5, text: 'Tajne pod zasłoną', hid: true },
        {
          id: 'quest001',
          t: 'ask',
          x: 700,
          y: 0,
          w: 360,
          h: 260,
          z: 6,
          ask: 'choice',
          text: 'Pytanie',
          opts: ['a', 'b'],
        },
        {
          id: 'quest002',
          t: 'ask',
          x: 700,
          y: 400,
          w: 360,
          h: 260,
          z: 7,
          ask: 'choice',
          text: 'Pytanie',
          opts: ['a', 'b'],
        },
      ],
    },
    P.olga.ck,
  )
).j.id as string;
assert.ok(first);
/** Comments are written by the server alone (a browser that writes one straight into the board has it taken out), so the ones these cases need are put into the saved board, before anybody opens it. */
const withThread = (doc: Uint8Array, t: { id: string }) => {
  const d = new Y.Doc();
  Y.applyUpdate(d, doc);
  threadsMap(d).set(t.id, t as any);
  return Buffer.from(Y.encodeStateAsUpdate(d));
};
const doc0 = async () => {
  const r = await open(P.olga.ck, first);
  const u = Y.encodeStateAsUpdate(r.doc);
  r.close();
  return withThread(u, {
    id: 'thread01',
    x: 5,
    y: 5,
    el: 'note0001',
    msgs: [
      { id: 'msg00001', by: 'Olga', uid: P.olga.id, at: 1, text: 'Od właścicielki' },
      { id: 'msg00002', by: 'Edek', uid: 'ktos-inny', at: 2, text: 'Od kogoś' },
    ],
  } as any);
};
const START = await doc0();
assert.ok(
  (() => {
    const d = new Y.Doc();
    Y.applyUpdate(d, START);
    return threadsMap(d).size === 1 && elsMap(d).size === 8;
  })(),
);
const boss: Record<Who['on'], Man> = { private: P.olga, space: P.lena, demo: P.demo };
const guest = (id: string, link: string, o: { user?: Man; wait?: boolean } = {}) => {
  const t = rid(),
    g = 'g_' + rid();
  sql(
    'INSERT INTO sessions(hash,guest_id,guest_name,board_id,link_id,expires,as_user,wait) VALUES(?,?,?,?,?,?,?,?)',
    sha(t),
    g,
    'Gość Zmyślony',
    id,
    link,
    Date.now() + 864e5,
    o.user?.id ?? null,
    o.wait ? 1 : 0,
  );
  return { g, ck: `kb_guest_${id}=${t}` };
};
sql('INSERT INTO space_members(space_id,user_id,lead,since,support) VALUES(?,?,1,?,1)', space, root.id, Date.now());

const helper = mk('Właściciel Agenta', 'agenci@example.com');
interface Case {
  x: Ctx;
  ck: string;
  who: Who;
  host: Raw | null;
}
async function stage(k: string, prep: string[] = []): Promise<Case> {
  const w = WHO[k],
    id = rid(),
    now = Date.now();
  if (w.on === 'demo')
    sql(
      'DELETE FROM boards WHERE owner_id=? AND id NOT IN (SELECT id FROM boards WHERE owner_id=? ORDER BY rowid DESC LIMIT 6)',
      P.demo.id,
      P.demo.id,
    );
  /* a demo account keeps 12 boards */ const owner = w.on === 'space' ? space : boss[w.on].id;
  sql(
    'INSERT INTO boards(id,title,owner_id,created,updated,doc,space_role,agents) VALUES(?,?,?,?,?,?,?,1)' /* others may bring their own AI; what happens when they may not has a test of its own */,
    id,
    'Zmyślona tablica',
    owner,
    now,
    now,
    START,
    w.role ?? 'edit',
  );
  if (w.on === 'private')
    for (const [p, r] of [
      [P.ed, 'edit'],
      [P.co, 'comment'],
      [P.vi, 'view'],
    ] as const)
      sql('INSERT INTO members(board_id,user_id,role) VALUES(?,?,?)', id, p.id, r);
  if (w.on === 'space') sql("INSERT INTO members(board_id,user_id,role) VALUES(?,?,'owner')", id, P.marta.id);
  const other = w.on === 'private' ? P.vi : mk('Osoba Dodana', rid() + '@example.com');
  if (w.on !== 'private') sql("INSERT INTO members(board_id,user_id,role) VALUES(?,?,'view')", id, other.id);
  const link: Record<string, string> = {},
    key = rid();
  for (const r of ['view', 'comment', 'edit']) {
    link[r] = rid();
    sql('INSERT INTO links(id,board_id,role,token) VALUES(?,?,?,?)', link[r], id, r, r === 'edit' ? key : rid());
  }
  const g1 = guest(id, link.edit),
    g2 = guest(id, link.edit),
    g3 = guest(id, link.edit, { wait: true });
  sql('INSERT INTO banned(board_id,who,name,at) VALUES(?,?,?,?)', id, g2.g, 'Gość Zmyślony', now);
  sql(
    "INSERT INTO board_agents(id,board_id,user_id,provider_id,role,created) VALUES(?,?,?,'zmyslony','scribe',?)",
    'agent-' + id,
    id,
    helper.id,
    now,
  );
  let ck = w.user?.ck ?? '',
    me = w.user?.id ?? '';
  if (w.link) {
    const g = w.state === 'out' ? g2 : w.state === 'wait' ? g3 : guest(id, link[w.link], { user: w.user });
    if (w.state === 'gone') sql('DELETE FROM links WHERE id=?', link.edit);
    ck = [ck, g.ck].filter(Boolean).join('; ');
    me ||= g.g;
  }
  if (w.host) sql('INSERT INTO hosts(board_id,who,name,at) VALUES(?,?,?,?)', id, me, 'Pomoc', Date.now());
  const host = boss[w.on];
  const up = async (b: Uint8Array) => {
    const r = await call('POST', `/api/boards/${id}/files`, b, host.ck);
    assert.equal(r.s, 200, r.t);
    return r.j.src as string;
  };
  const x: Ctx = {
    id,
    me,
    note: 'note0001',
    note2: 'note0002',
    frame: 'frame001',
    file: '',
    pdf: '',
    theirs: 'thread01',
    theirMsg: 'msg00002',
    mine: 'thread02',
    myMsg: 'msg00003',
    snap: 'brak',
    agent: 'agent-' + id,
    vote: '',
    member: other.id,
    guest: g1.g,
    waiting: g3.g,
    banned: g2.g,
    space,
    link: w.state === 'gone' ? rows("SELECT token FROM links WHERE board_id=? AND role='view'", id)[0].token : key,
    from: first,
  };
  if (prep.includes('mine'))
    sql(
      'UPDATE boards SET doc=? WHERE id=?',
      withThread(START, {
        id: 'thread02',
        x: 5,
        y: 5,
        msgs: [{ id: 'msg00003', by: 'Ja', uid: me, at: 1, text: 'Moje' }],
      } as any),
      id,
    );
  if (prep.includes('file')) {
    x.file = await up(PNG);
    x.pdf = await up(PDF);
  }
  let raw: Raw | null = null;
  if (['vote', 'hand', 'snap', 'ask'].some((p) => prep.includes(p))) raw = await open(host.ck, id);
  if (prep.includes('hand')) {
    assert.equal((await call('POST', `/api/boards/${id}/hand`, { up: true }, other.ck)).s, 200);
    await raw!.settled();
  }
  if (prep.includes('snap')) {
    assert.equal((await call('POST', `/api/boards/${id}/history`, { label: 'Wersja' }, host.ck)).s, 200);
    x.snap = rows("SELECT id FROM snapshots WHERE board_id=? AND label='Wersja'", id)[0].id;
    elsMap(raw!.doc).get('note0001')!.set('text', 'Po wersji');
    await raw!.settled();
  }
  if (prep.includes('marks'))
    sql('INSERT INTO ask_right(board_id,el,opts,who) VALUES(?,?,?,?)', id, 'quest001', '["a"]', host.id);
  if (prep.includes('ask')) {
    assert.equal((await call('POST', `/api/boards/${id}/ask/quest001/start`, {}, host.ck)).s, 200);
    assert.equal((await call('POST', `/api/boards/${id}/ask/quest001/answer`, { value: 0 }, host.ck)).s, 200);
  }
  if (prep.includes('vote'))
    assert.equal((await call('POST', `/api/boards/${id}/vote/start`, { per: 3 }, host.ck)).s, 200);
  if (prep.includes('late')) {
    await raw!.gone();
    raw = null;
  }
  if (prep.includes('trash')) sql('UPDATE boards SET deleted=? WHERE id=?', now, id);
  return { x, ck, who: w, host: raw };
}
/** Everything that belongs to the board and could be changed by somebody. */
const RECORDS = (id: string) =>
  JSON.stringify([
    rows('SELECT title,owner_id,deleted,space_role,door,pass,agents FROM boards WHERE id=?', id),
    ...['members', 'links', 'banned', 'hosts', 'board_agents'].map((t) =>
      rows(`SELECT * FROM ${t} WHERE board_id=? ORDER BY 1,2`, id),
    ),
    rows('SELECT id,label FROM snapshots WHERE board_id=? AND auto=0 ORDER BY id', id),
    rows('SELECT guest_id,wait FROM sessions WHERE board_id=? ORDER BY guest_id', id),
    rows('SELECT text FROM talk WHERE board_id=? ORDER BY 1', id),
    rows('SELECT voter,el,n FROM votes WHERE board_id=? ORDER BY 1,2', id),
    rows('SELECT el,opts,who FROM ask_right WHERE board_id=? ORDER BY 1', id),
    rows('SELECT el,who,val FROM ask_answers WHERE board_id=? ORDER BY 1,2', id),
    readdirSync(path.join(data, 'files'), { recursive: true })
      .map(String)
      .filter((f) => f.includes(id))
      .sort(),
  ]);
const paint = (d: Y.Doc) =>
  JSON.stringify(MAPS.map((m) => [m, Object.entries(d.getMap(m).toJSON()).sort((a, b) => (a[0] < b[0] ? -1 : 1))]));
const state = async (c: Case, ck = boss[c.who.on].ck) => {
  const id = c.x.id;
  if (rows('SELECT deleted d FROM boards WHERE id=?', id)[0].d) return RECORDS(id);
  const r = await open(ck, id);
  const s = paint(r.doc);
  r.close();
  return s + RECORDS(id);
};
/** What the table says about one person and one address. */
const may = (o: Op, k: string): boolean => {
  const w = WHO[k];
  if (o.but?.[k]) return o.but[k][0];
  if (k === 'helper' && o.but?.lead) return o.but.lead[0];
  if (o.open) return o.extra !== 'account' || !!w.user;
  if (o.extra === 'agents' && !w.agents) return false;
  if (o.extra === 'account' && !w.user) return false;
  return w.rank >= o.need;
};

/** Faults the program has today. The test holds each of them, so it says so when one is gone; then the line is taken out here and in the list of the report. */
const src = (f: string) => readFileSync(f, 'utf8'),
  all = (f: string, re: RegExp) => [...src(f).matchAll(re)];
await check('the table knows every address, setting, message and tool of the server that concerns a board', () => {
  const plain = (s: string) => s.replace(/ \(.*\)$/, '');
  const found = new Set<string>();
  for (const f of readdirSync('src/server'))
    for (const m of all(
      'src/server/' + f,
      /\bapp\.(get|post|patch|put|delete)\(\s*'((?:\/api\/(?:boards|trash)|\/f\/)[^']*)'/g,
    ))
      found.add(`${m[1].toUpperCase()} ${m[2]}`);
  assert.ok(found.size > 50);
  const known = new Set([...OPS.map((o) => plain(o.op)), ...LOOSE]);
  assert.deepEqual(
    [...found].filter((x) => !known.has(x)),
    [],
    'addresses that the table does not know',
  );
  assert.deepEqual(
    [...known].filter((x) => !found.has(x)),
    [],
    'addresses that are gone',
  );
  const v1 = all('src/server/rest.ts', /\bon\(\s*'(\w+)',\s*'([^']*)'/g).map((m) => `${m[1]} ${m[2]}`);
  assert.deepEqual(v1.sort(), Object.keys(V1).sort(), '/api/v1');
  const tools = all('src/server/tools.ts', /\btool\(\{\s*name: '(\w+)'/g).map((m) => m[1]);
  assert.deepEqual(tools.sort(), Object.keys(TOOLS).sort(), 'tools');
  const names = (f: string, at: RegExp) => {
    const s = src(f),
      i = s.search(at);
    assert.ok(i >= 0, String(at));
    const t = s.slice(s.indexOf('{', i) + 1);
    let deep = 0,
      out = '';
    for (const ch of t.replace(/\/\*[^]*?\*\//g, '')) {
      if (ch === '}' && !deep) break;
      if ('{[('.includes(ch)) deep++;
      if (!deep) out += ch;
      if ('}])'.includes(ch)) deep--;
    }
    return out;
  };
  assert.deepEqual(
    [...names('src/shared/types.ts', /export interface Meta /).matchAll(/(?:^|;)\s*(\w+)\??:/g)]
      .map((m) => m[1])
      .sort(),
    Object.keys(META).sort(),
    'settings of a board',
  );
  assert.deepEqual(
    [
      ...src('src/server/rooms.ts')
        .match(/const MSG = \{([^}]*)\}/)![1]
        .matchAll(/(\w+):/g),
    ]
      .map((m) => m[1])
      .sort(),
    Object.keys(MESSAGES).sort(),
    'messages',
  );
  assert.deepEqual(
    [...new Set(all('src/shared/ops.ts', /getMap<[^(]*>\('(\w+)'\)/g).map((m) => m[1]))].sort(),
    [...MAPS].sort(),
    'parts of the document',
  );
  const peer = src('src/shared/valid.ts');
  const from = peer.slice(peer.indexOf('export function cleanPeer'));
  const start = from.search(/return \{\s*name,\s*color:/);
  assert.ok(start >= 0, 'what cleanPeer gives back is not where it was');
  const body = from.slice(start + 8);
  let deep = 0,
    flat = '';
  for (const ch of body) {
    if (ch === '}' && !deep) break;
    if ('{[('.includes(ch)) deep++;
    if (!deep) flat += ch;
    if ('}])'.includes(ch)) deep--;
  }
  assert.deepEqual(
    [...flat.matchAll(/(?:^|,)\s*(\w+)(?=\s*[:,])/g)].map((m) => m[1]).sort(),
    Object.keys(PEER).sort(),
    'what a browser tells about its person',
  );
  return (
    OPS.length +
    LOOSE.length +
    v1.length +
    tools.length +
    Object.keys(META).length +
    Object.keys(MESSAGES).length +
    Object.keys(PEER).length
  );
});

const ONLY = process.env.ONLY;
for (const o of OPS.filter((o) => !ONLY || o.op.includes(ONLY)))
  await check(`${o.what}: ${o.op}`, async () => {
    const [, m, p] = /^(\w+) (\S+)/.exec(o.op)!;
    const wrong: string[] = [];
    let n = 0;
    const needs = [...(o.prep ?? []), ...(/files\/|:file/.test(o.op) ? ['file'] : [])];
    await Promise.all(
      Object.keys(WHO).map(async (k) => {
        if (o.prep?.includes('space') && WHO[k].on !== 'space' && WHO[k].rank === 4 && !o.but?.[k]) return;
        const c = await stage(k, needs);
        const tail = o.url ? o.url(c.x) : p.slice('/api/boards/:id'.length);
        const url = p.startsWith('/f/') ? tail : `/api/boards/${c.x.id}${tail}`;
        const before = await state(c);
        if (o.prep) await sleep(80); /* whoever only looked at the state of the board has gone by now */
        const body = o.raw
          ? { png: PNG, jpg: JPG, pdf: PDF }[o.raw]
          : (o.body?.(c.x) ?? (m === 'GET' || m === 'DELETE' ? undefined : {}));
        const r = await call(m, url, body, c.ck);
        asked++;
        n++;
        const after = await state(
          c,
          rows('SELECT owner_id o FROM boards WHERE id=?', c.x.id)[0].o === P.vi.id ? P.vi.ck : undefined,
        );
        c.host?.close();
        const yes = may(o, k),
          did = r.s < 300;
        const tell = (t: string) => wrong.push(`${k} (${WHO[k].say}): ${t}; answered ${r.s} ${r.t.slice(0, 90)}`);
        if (yes !== did) tell(yes ? 'should be allowed' : 'should be refused');
        if (!yes && before !== after) tell('was refused and still changed something');
        if (yes && did && !o.reads && !o.open && before === after) tell('was allowed and changed nothing');
        if (!yes && !did && ![400, 401, 403, 404].includes(r.s)) tell('a strange refusal');
      }),
    );
    assert.deepEqual(wrong, []);
    return n;
  });

if (!ONLY) {
  await check('the socket opens for the same people as the board, and says which role they have', async () => {
    const wrong: string[] = [];
    for (const k of Object.keys(WHO)) {
      const c = await stage(k),
        w = WHO[k];
      const r = await open(c.ck, c.x.id).then(
        (x) => x,
        (e: Error) => e.message,
      );
      const want = [null, 'view', 'comment', 'edit', 'owner'][w.rank];
      if (typeof r === 'string' ? want !== null || !/refused 40[134]/.test(r) : r.hello.role !== want)
        wrong.push(`${k}: ${typeof r === 'string' ? r : r.hello.role} instead of ${want}`);
      if (typeof r !== 'string') r.close();
    }
    assert.deepEqual(wrong, []);
    return Object.keys(WHO).length;
  });
  /** Straight writes. Who may edit gets the content through: the server does not look inside, which is written down in docs/WHO-CAN-WHAT.md. What runs the meeting or belongs to the board as a whole gets through only from who leads. Comments and changes of agents get through from nobody: the server writes them, and knows who asked. */
  const LEADS = (what: string) =>
    what.startsWith('setting: ') ||
    [
      'a note only the owner may unlock',
      'a covered note',
      'a covered note, with a number in place of the cover',
      'a new question',
      'other words in a question',
    ].includes(what);
  const NOBODY = [
    'a comment in the name of somebody else',
    'other words in a comment',
    'a deleted thread',
    'a change of an agent',
    'reactions in the name of somebody else',
  ];
  const WRITES: Record<string, (d: Y.Doc) => void> = {
    'a new element': (d) =>
      putEl(d, { id: 'raw00001', t: 'sticky', x: 0, y: 900, w: 180, h: 180, z: 9, text: 'Surowy zapis' } as any),
    'other text in a note': (d) => elsMap(d).get('note0001')!.set('text', 'Podmiana'),
    'a deleted note': (d) => elsMap(d).delete('note0002'),
    'a note locked by people': (d) => elsMap(d).get('kept0001')!.set('text', 'Podmiana'),
    'a note only the owner may unlock': (d) => elsMap(d).get('kept0002')!.set('lock', false),
    'a covered note': (d) => elsMap(d).get('hidden01')!.set('hid', false),
    'a covered note, with a number in place of the cover': (d) => elsMap(d).get('hidden01')!.set('hid', 1),
    'reactions in the name of somebody else': (d) =>
      elsMap(d)
        .get('note0001')!
        .set('rx', [{ e: '👍', u: P.olga.id, n: 'Olga' }]),
    'a new question': (d) =>
      putEl(d, {
        id: 'rawquest',
        t: 'ask',
        x: 0,
        y: 1200,
        w: 320,
        h: 300,
        z: 9,
        text: 'Surowe pytanie',
        ask: 'scale',
      } as any),
    'other words in a question': (d) => elsMap(d).get('quest001')!.set('opts', ['x', 'y', 'z']),
    'a comment in the name of somebody else': (d) =>
      threadsMap(d).set('forged01', {
        id: 'forged01',
        x: 0,
        y: 0,
        msgs: [{ id: 'm1000001', by: 'Olga', uid: P.olga.id, at: 1, text: 'Podrobione' }],
      } as any),
    'other words in a comment': (d) =>
      threadsMap(d).set('thread01', {
        ...(threadsMap(d).get('thread01') as any),
        msgs: [{ id: 'msg00001', by: 'Olga', uid: P.olga.id, at: 1, text: 'Podmienione' }],
      }),
    'a deleted thread': (d) => threadsMap(d).delete('thread01'),
    'a change of an agent': (d) =>
      d.getMap('changes').set('forged02', {
        id: 'forged02',
        by: 'Agent',
        at: 1,
        status: 'pending',
        ops: [{ op: 'delete', id: 'note0001' }],
      }),
    ...Object.fromEntries(
      Object.keys(META)
        .filter((k) => k !== 'vote' && k !== 'hands')
        .map((k) => [
          /* those two are written by the server only, see tests/ask.ts */ 'setting: ' + k,
          (d: Y.Doc) =>
            metaMap(d).set(k, k === 'title' ? 'Surowa' : k === 'bg' ? 'grid' : { on: true, id: 'surowe01' }),
        ]),
    ),
  };
  await check(
    'straight writes to the board: dropped for everybody who may not edit, what leads a meeting for everybody who does not lead, and comments and changes of agents for everybody, whatever they send',
    async () => {
      const wrong: string[] = [];
      let n = 0;
      await Promise.all(
        Object.keys(WHO)
          .filter((k) => WHO[k].rank)
          .map(async (k) => {
            const c = await stage(k),
              w = WHO[k];
            const eye = await open(boss[w.on].ck, c.x.id),
              r = await open(c.ck, c.x.id);
            const start = paint(eye.doc);
            for (const [what, f] of Object.entries(WRITES)) {
              n++;
              const was = paint(eye.doc);
              f(r.doc);
              if (!NOBODY.includes(what) && w.rank >= (LEADS(what) ? 4 : 3))
                await until(() => paint(eye.doc) !== was, `${k}: ${what}`).catch((e) => wrong.push(e.message));
              else {
                await sleep(25);
                if (paint(eye.doc) !== was) wrong.push(`${k} got through: ${what}`);
              }
            }
            await sleep(120);
            const later = await open(boss[w.on].ck, c.x.id);
            if (w.rank < 3 && paint(later.doc) !== start) wrong.push(`${k}: the board is not the same`);
            [eye, r, later].forEach((x) => x.close());
          }),
      );
      assert.deepEqual(wrong, []);
      return n;
    },
  );
  await check(
    'what a browser says about its person: names and agents cannot be made up, and holding, leading and calling are only for people who edit',
    async () => {
      const wrong: string[] = [];
      let n = 0;
      await Promise.all(
        Object.keys(WHO)
          .filter((k) => WHO[k].rank)
          .map(async (k) => {
            const c = await stage(k),
              w = WHO[k];
            const eye = await open(boss[w.on].ck, c.x.id),
              r = await open(c.ck, c.x.id);
            const see = () => eye.peers.get(r.doc.clientID);
            for (const [f, rule] of Object.entries(PEER)) {
              n++;
              r.here({ doing: 'nr ' + n, [f]: rule.value });
              const mark = f === 'doing' ? rule.value : 'nr ' + n;
              const s = await until(() => see()?.doing === mark && see(), `${k} ${f}`).catch(
                (e) => (wrong.push(e.message), null),
              );
              if (!s) continue;
              const got = JSON.stringify(s[f]) === JSON.stringify(rule.value),
                want =
                  rule.rule === 'all' || (rule.rule === 'edit' && w.rank >= 3) || (rule.rule === 'lead' && w.rank >= 4);
              if (got !== want) wrong.push(`${k}: ${f} is ${JSON.stringify(s[f])}`);
              if (f === 'uid' && !s.uid) wrong.push(`${k}: no id`);
            }
            if (k === 'host' && see()?.name !== 'Demo host / Prowadzący demo')
              wrong.push('host under the name ' + see()?.name);
            const other = await open(c.ck, c.x.id);
            other.here({ doing: 'x' });
            await sleep(60);
            eye.close();
            other.close();
            r.close();
          }),
      );
      assert.deepEqual(wrong, []);
      return n;
    },
  );
  await check('movement on its way: everybody shows a cursor, only people who edit move things', async () => {
    const wrong: string[] = [];
    for (const k of Object.keys(WHO).filter((k) => WHO[k].rank)) {
      const c = await stage(k),
        w = WHO[k];
      const eye = await open(boss[w.on].ck, c.x.id),
        r = await open(c.ck, c.x.id);
      r.here({});
      await until(() => eye.peers.has(r.doc.clientID), k);
      r.say({ x: 4, y: 5, d: [30, 40], p: { note0001: { w: 300 } } });
      await until(() => eye.lives.length, k + ' cursor');
      const l = eye.lives[0];
      if (l.x !== 4) wrong.push(k + ': no cursor');
      if (!!l.d !== w.rank >= 3 || !!l.p !== w.rank >= 3) wrong.push(`${k}: ${JSON.stringify(l)}`);
      eye.close();
      r.close();
    }
    assert.deepEqual(wrong, []);
  });
  await check('nobody speaks for another person who is on the board', async () => {
    const c = await stage('ed'),
      eye = await open(P.olga.ck, c.x.id),
      a = await open(P.ed.ck, c.x.id),
      v = await open(P.vi.ck, c.x.id);
    a.here({ doing: 'prawda' });
    await until(() => eye.peers.get(a.doc.clientID)?.doing === 'prawda', 'here');
    (v.doc as any).clientID = a.doc.clientID;
    v.clock = 50;
    v.here({ doing: 'fałsz' });
    await sleep(150);
    assert.equal(eye.peers.get(a.doc.clientID).doing, 'prawda');
    [eye, a, v].forEach((x) => x.close());
  });

  // ---- when
  await check(
    'access taken away: the board closes at once for a person shown out, a member taken off, a link switched off; a lower role counts from the next move',
    async () => {
      const c = await stage('owner'),
        id = c.x.id,
        o = P.olga.ck;
      const E = await stage('gE'); // two boards: a guest shown out, then the rest
      const g = await open(E.ck, E.x.id);
      assert.equal((await call('POST', `/api/boards/${E.x.id}/out`, { id: E.x.me }, o)).s, 200);
      await until(() => g.code === 4403, 'shown out');
      assert.equal((await call('GET', `/api/boards/${E.x.id}`, undefined, E.ck)).j.error, 'shown_out');
      assert.match(
        await open(E.ck, E.x.id).then(
          () => 'in',
          (e) => e.message,
        ),
        /40[13]/,
      );
      assert.equal(
        (await call('POST', `/api/boards/${E.x.id}/enter`, { key: E.x.link, name: 'Pod innym imieniem' }, E.ck)).j
          .error,
        'shown_out',
      );
      const again = await call('POST', `/api/boards/${E.x.id}/enter`, { key: E.x.link, name: 'Z innej przeglądarki' });
      assert.equal(again.j.wait, true, 'from another browser the person waits at the door');
      assert.equal((await call('GET', `/api/boards/${E.x.id}`, undefined, again.ck)).j.error, 'waiting');
      const e = await open(P.ed.ck, id),
        v = await open(P.vi.ck, id);
      await call('POST', `/api/boards/${id}/members`, { email: 'edek@example.com', role: 'comment' }, o);
      await until(() => e.json.some((j) => j.t === 'role' && j.role === 'comment'), 'told about the lower role');
      const eye = await open(o, id),
        was = paint(eye.doc);
      putEl(e.doc, { id: 'late0001', t: 'sticky', x: 0, y: 0, w: 9, h: 9, z: 1, text: 'za późno' } as any);
      await sleep(80);
      assert.equal(paint(eye.doc), was);
      assert.equal((await call('POST', `/api/boards/${id}/vote/start`, { per: 1 }, P.ed.ck)).s, 403);
      await call('DELETE', `/api/boards/${id}/members/${P.vi.id}`, undefined, o);
      await until(() => v.code === 4403, 'taken off');
      const t = guest(id, rows("SELECT id FROM links WHERE board_id=? AND role='edit'", id)[0].id);
      const l = await open(t.ck, id);
      await call('POST', `/api/boards/${id}/links`, { role: 'edit', on: false }, o);
      await until(() => l.code === 4403, 'link off');
      assert.equal(
        (await call('POST', `/api/boards/${id}/enter`, { key: c.x.link, name: 'Stary link' })).j.error,
        'bad_link',
      );
      await call('POST', `/api/boards/${id}/links`, { role: 'edit', on: true }, o);
      assert.notEqual(
        rows("SELECT token FROM links WHERE board_id=? AND role='edit'", id)[0].token,
        c.x.link,
        'switched on again, the link is a new one',
      );
      assert.equal(
        (await call('GET', `/api/boards/${id}`, undefined, t.ck)).s >= 400,
        true,
        'the old guest needs the new link',
      );
      const end = await open(P.ed.ck, id);
      await call('DELETE', `/api/boards/${id}`, undefined, o);
      await until(() => end.code === 4404 && eye.code === 4404, 'in the trash');
      assert.ok((await call('GET', `/api/boards/${id}`, undefined, o)).s >= 400, 'nobody opens a board from the trash');
    },
  );
  await check(
    'the waiting room: new people wait, who was here comes back, and only whoever manages the board sees the queue',
    async () => {
      const c = await stage('gE'),
        id = c.x.id;
      await call('POST', `/api/boards/${id}/door`, { on: true }, P.olga.ck);
      const o = await open(P.olga.ck, id),
        e = await open(P.ed.ck, id);
      const n = await call('POST', `/api/boards/${id}/enter`, { key: c.x.link, name: 'Nowa Osoba' });
      assert.equal(n.j.wait, true);
      assert.equal((await call('GET', `/api/boards/${id}/door`, undefined, n.ck)).j.state, 'wait');
      await until(
        () => o.json.some((j) => j.t === 'door' && j.list.some((w: any) => w.name === 'Nowa Osoba')),
        'the owner is told',
      );
      assert.equal(
        e.json.some((j) => j.t === 'door'),
        false,
      );
      assert.deepEqual((await call('GET', `/api/boards/${id}/share`, undefined, P.ed.ck)).j.waiting, []);
      assert.equal(
        (await call('POST', `/api/boards/${id}/enter`, { key: c.x.link, name: 'Ta sama osoba' }, c.ck)).j.wait,
        false,
      );
      const w = o.json.filter((j) => j.t === 'door').pop().list[0];
      assert.equal((await call('POST', `/api/boards/${id}/admit`, { id: w.id }, P.olga.ck)).s, 200);
      assert.equal((await call('GET', `/api/boards/${id}/door`, undefined, n.ck)).j.state, 'in');
      o.close();
      e.close();
    },
  );
  await check(
    'a vote: one vote at a time, only what it is about, no more than allowed, nobody after the end, and results stay hidden until then',
    async () => {
      const c = await stage('ed'),
        u = `/api/boards/${c.x.id}`;
      const ed = await open(P.ed.ck, c.x.id);
      assert.equal((await call('POST', u + '/vote', { el: 'note0001', n: 1 }, P.co.ck)).j.error, 'closed');
      const no = await call('POST', u + '/vote/start', { per: 2, max: 1, only: ['note0001', 'note0002'] }, P.ed.ck);
      assert.deepEqual([no.s, no.j.error], [403, 'leads'], 'who edits does not start a vote');
      assert.equal(
        (await call('POST', u + '/vote/start', { per: 2, max: 1, only: ['note0001', 'note0002'] }, P.olga.ck)).s,
        200,
      );
      const V = (el: string, n: number, ck = P.co.ck) => call('POST', u + '/vote', { el, n }, ck);
      assert.equal((await V('note0001', 2)).j.error, 'limit');
      assert.equal((await V('note0001', 1)).j.left, 1);
      assert.equal((await V('frame001', 1)).j.error, 'gone');
      assert.equal((await V('note0002', 1)).j.left, 0);
      assert.equal((await V('note0001', 0)).j.left, 1);
      const eye = await open(P.vi.ck, c.x.id);
      const v = () => metaMap(eye.doc).get('vote');
      assert.deepEqual([v().voters, v().cast, v().results], [1, 1, undefined]);
      assert.deepEqual(
        (await call('GET', u + '/vote', undefined, P.olga.ck)).j,
        {},
        'nobody reads the votes of others',
      );
      assert.equal((await call('POST', u + '/vote/stop', {}, P.linus.ck)).s >= 400, true);
      const g = guest(c.x.id, rows("SELECT id FROM links WHERE board_id=? AND role='edit'", c.x.id)[0].id);
      assert.equal((await call('POST', u + '/vote/stop', {}, g.ck)).s, 403, 'a guest who edits does not lead');
      assert.equal(
        (await call('POST', u + '/vote/stop', {}, P.ed.ck)).s,
        403,
        'and neither does an account that edits',
      );
      assert.equal((await call('POST', u + '/vote/stop', {}, P.olga.ck)).s, 200, 'the owner always can');
      await until(() => v().on === false, 'the end');
      assert.deepEqual(v().results, { note0002: 1 });
      assert.equal((await V('note0001', 1)).j.error, 'closed');
      ed.close();
      eye.close();
    },
  );
  await check(
    'private writing and covers: nobody who only looks or comments gets them in a download or from the server, and nobody comments with a hidden text',
    async () => {
      const c = await stage('gC'),
        id = c.x.id,
        r = await open(P.olga.ck, id);
      r.doc.transact(() => {
        metaMap(r.doc).set('priv', { id: 'priv0001', by: 'Olga', host: P.olga.id });
        elsMap(r.doc).get('note0002')!.set('pv', 'priv0001');
        elsMap(r.doc).get('note0002')!.set('uid', P.ed.id);
        elsMap(r.doc).get('note0002')!.set('text', 'Prywatne słowa');
      });
      await r.settled();
      const wrong: string[] = [];
      for (const [who, ck, edits] of [
        ['co', P.co.ck, false],
        ['vi', P.vi.ck, false],
        ['gC', c.ck, false],
        ['ed', P.ed.ck, true],
        ['olga', P.olga.ck, true],
      ] as const)
        for (const f of ['md', 'json', 'svg', 'png']) {
          const t = (await call('GET', `/api/boards/${id}/export/${f}`, undefined, ck)).t;
          if (t.includes('Prywatne słowa')) wrong.push(`${who} ${f}: private`);
          if (t.includes('Tajne pod zasłoną') !== (edits && f !== 'svg' && f !== 'png'))
            wrong.push(`${who} ${f}: covered text ${t.includes('Tajne pod zasłoną') ? 'given away' : 'missing'}`);
        }
      assert.deepEqual(wrong, []);
      assert.equal(
        (await call('POST', `/api/boards/${id}/react`, { el: 'note0002', r: '👍', on: true }, P.co.ck)).s,
        404,
      );
      r.close();
    },
  );

  // ---- agents
  const token = (u: Man, level: string, board: string | null = null, kind = 'token') => {
    const t = 'kbb_' + rid() + rid();
    sql(
      'INSERT INTO tokens(id,kind,user_id,name,hash,level,board_id,created) VALUES(?,?,?,?,?,?,?,?)',
      rid(),
      kind,
      u.id,
      'Zmyślony agent',
      sha(t),
      level,
      board,
      Date.now(),
    );
    return { authorization: 'Bearer ' + t };
  };
  const LV = { none: -1, read: 0, propose: 1, write: 2 } as const,
    LEVELS = ['read', 'propose', 'write'] as const;
  const AGENTS = [
    'owner',
    'ed',
    'co',
    'vi',
    'member',
    'memberC',
    'memberV',
    'manager',
    'lead',
    'demo',
    'helper',
    'linked',
    'host',
    'root',
    'admin',
    'sam',
    'spaceless',
    'cohost',
  ];
  const ran = async (name: string, args: any, h: any) => {
    try {
      const r = await call('POST', '/api/v1/tools/' + name, args, '', h, name === 'wait_for_message' ? 700 : 20000);
      return { ok: r.s < 300, s: r.s, t: r.t };
    } catch {
      return { ok: true, s: 0, t: 'waits' };
    }
  };
  await check('tools of agents: the level of the token and the role of its person both count', async () => {
    const wrong: string[] = [];
    let n = 0;
    for (const [name, t] of Object.entries(TOOLS))
      await Promise.all(
        AGENTS.flatMap((k) =>
          LEVELS.map(async (level) => {
            const c = await stage(k, name === 'read_document' ? ['file'] : []);
            if (name === 'read_document') {
              const r = await open(boss[c.who.on].ck, c.x.id);
              putEl(r.doc, {
                id: 'pdf00001',
                t: 'pdf',
                x: 0,
                y: 1200,
                w: 300,
                h: 400,
                z: 9,
                src: c.x.pdf,
                pages: 1,
                page: 1,
              } as any);
              await r.settled();
              await call(
                'POST',
                `/api/boards/${c.x.id}/files/${c.x.pdf.split('/').pop()}/text`,
                { pages: ['Zmyślony tekst'] },
                boss[c.who.on].ck,
              );
              r.close();
            }
            const w = c.who,
              before = t.role ? await state(c) : '';
            const rank = w.agents ? (w.host ? 3 : w.rank) : 0;
            const r = await ran(
              name,
              { ...(t.role ? { board_id: c.x.id } : {}), ...(t.args?.(c.x) ?? {}) },
              token(w.user!, level),
            );
            n++;
            const after = t.role ? await state(c) : '';
            const yes = LV[level] >= LV[t.level] && rank >= t.role;
            if (r.ok !== yes)
              wrong.push(`${name}, ${k}, ${level}: ${r.ok ? 'got through' : 'refused'} ${r.s} ${r.t.slice(0, 120)}`);
            if (!yes && before !== after) wrong.push(`${name}, ${k}, ${level}: refused and still changed something`);
            if (yes && !t.reads && before === after) wrong.push(`${name}, ${k}, ${level}: allowed and changed nothing`);
          }),
        ),
      );
    // an agent is shown only the tools its token can use: one that may only propose is not offered the timer, which it could not start
    for (const level of LEVELS) {
      const r = await call('GET', '/api/v1/tools', undefined, '', token(P.olga, level));
      assert.deepEqual(
        (r.j.tools as { name: string }[]).map((t) => t.name).sort(),
        Object.entries(TOOLS)
          .filter(([, t]) => LV[level] >= LV[t.level])
          .map(([k]) => k)
          .sort(),
        'tools listed for a token that may ' + level,
      );
    }
    assert.deepEqual(wrong, []);
    return n;
  });
  await check('/api/v1: the same rule at every address', async () => {
    const wrong: string[] = [];
    let n = 0;
    for (const [key, v] of Object.entries(V1))
      await Promise.all(
        ['owner', 'co', 'vi', 'linked', 'sam'].flatMap((k) =>
          [null, ...LEVELS].map(async (level) => {
            const c = await stage(k);
            const w = c.who,
              [m, p] = key.split(' ');
            const before = v.need ? await state(c) : '';
            const r = await call(
              m.toUpperCase(),
              '/api/v1' + (v.url?.(c.x) ?? p.replace(':id', c.x.id)),
              v.body?.(c.x),
              '',
              level ? token(w.user!, level) : {},
            );
            n++;
            const after = v.need ? await state(c) : '';
            const yes = (level ? LV[level] : -1) >= LV[v.level] && (w.agents ? w.rank : 0) >= v.need;
            if (r.s < 300 !== yes) wrong.push(`${key}, ${k}, ${level}: ${r.s} ${r.t.slice(0, 120)}`);
            if (!yes && before !== after) wrong.push(`${key}, ${k}, ${level}: refused and still changed something`);
            if (yes && !v.reads && before === after) wrong.push(`${key}, ${k}, ${level}: changed nothing`);
          }),
        ),
      );
    assert.deepEqual(wrong, []);
    return n;
  });
  await check(
    "an agent keeps off what is locked, covered by private writing or in somebody's hands; one that proposes only proposes; one invited to a board stays on it",
    async () => {
      const c = await stage('owner'),
        id = c.x.id,
        h = token(P.olga, 'write');
      const r = await open(P.ed.ck, id);
      const up = (el: string) => ran('update_elements', { board_id: id, updates: [{ id: el, text: 'Od agenta' }] }, h);
      const text = (el: string) => String(elsMap(r.doc).get(el)?.get('text'));
      for (const el of ['kept0001', 'kept0002']) {
        const t = text(el);
        await up(el);
        await ran('delete_elements', { board_id: id, ids: [el] }, h);
        await sleep(40);
        assert.equal(text(el), t, el);
      }
      r.here({ ed: { id: 'note0001', since: Date.now(), at: Date.now() } });
      await sleep(60);
      assert.equal((await up('note0001')).ok, false);
      r.here({ mv: ['note0001'] });
      await sleep(60);
      assert.equal((await up('note0001')).ok, false);
      r.here({});
      await sleep(60);
      assert.equal((await up('note0001')).ok, true);
      await until(() => text('note0001') === 'Od agenta', 'free again');
      const pr = await ran(
        'update_elements',
        { board_id: id, updates: [{ id: 'note0002', text: 'Propozycja' }] },
        token(P.olga, 'propose'),
      );
      assert.ok(pr.ok);
      await sleep(60);
      assert.equal(text('note0002'), 'Druga');
      assert.ok([...r.doc.getMap('changes').values()].some((x: any) => x.status === 'pending'));
      const inv = await call(
        'POST',
        `/api/boards/${id}/talk/invite`,
        { level: 'write', name: 'Zaproszony' },
        P.olga.ck,
      );
      assert.equal(inv.s, 200, inv.t);
      const key = /kbb_[\w-]+/.exec(inv.t);
      assert.ok(key, 'an invitation carries a key');
      const a = { authorization: 'Bearer ' + key![0] };
      const c2 = await stage('owner');
      assert.ok((await ran('get_board', { board_id: id }, a)).ok);
      assert.equal((await ran('get_board', { board_id: c2.x.id }, a)).ok, false);
      assert.equal((await ran('create_board', { title: 'x' }, a)).ok, false);
      await ran('wait_for_message', { board_id: id }, a);
      await call('POST', `/api/boards/${id}/talk/end`, {}, P.olga.ck);
      assert.equal((await ran('get_board', { board_id: id }, a)).ok, false, 'the end of the session ends the key');
      r.close();
    },
  );
  await check('the assistant only reads for people who look or comment, whatever the browser asks for', async () => {
    // the made-up model asks for a tool that changes the board, once
    ear.removeAllListeners('request');
    const offered: string[][] = [];
    ear.on('request', (q, r) => {
      let b = '';
      q.on('data', (d: any) => (b += d));
      q.on('end', () => {
        const j = JSON.parse(b || '{}');
        offered.push((j.tools ?? []).map((t: any) => t.function?.name));
        r.setHeader('content-type', 'text/event-stream');
        const say = (d: any, f: any = null) =>
          `data: ${JSON.stringify({ choices: [{ index: 0, delta: d, finish_reason: f }] })}\n\n`;
        const done = (j.messages ?? []).some((m: any) => m.role === 'tool');
        r.end(
          (done
            ? say({ content: 'Gotowe' }, 'stop')
            : say(
                {
                  tool_calls: [
                    {
                      index: 0,
                      id: 'c1',
                      type: 'function',
                      function: {
                        name: 'add_elements',
                        arguments: JSON.stringify({ elements: [{ type: 'sticky', text: 'Od asystenta' }] }),
                      },
                    },
                  ],
                },
                'tool_calls',
              )) + 'data: [DONE]\n\n',
        );
      });
    });
    const wrong: string[] = [];
    for (const [k, apply, want] of [
      ['vi', true, 'none'],
      ['co', true, 'none'],
      ['ed', false, 'draft'],
      ['ed', true, 'change'],
      ['linked', true, 'change'],
      ['memberC', true, 'none'],
      ['helper', true, 'change'],
    ] as const) {
      const c = await stage(k);
      offered.length = 0;
      const r = await call(
        'POST',
        `/api/boards/${c.x.id}/ai`,
        { provider: 'zmyslony', apply, messages: [{ role: 'user', text: 'Dodaj' }] },
        c.ck,
      );
      const eye = await open(boss[c.who.on].ck, c.x.id);
      const has = [...elsMap(eye.doc).values()].some((e) => String(e.get('text')) === 'Od asystenta'),
        pending = [...eye.doc.getMap('changes').values()].some((x: any) => x.status === 'pending');
      const got = has ? 'change' : pending ? 'draft' : 'none';
      if (got !== want) wrong.push(`${k}, apply ${apply}: ${got} instead of ${want} ${r.s} ${r.t.slice(0, 200)}`);
      if (want === 'none' && offered[0]?.includes('add_elements')) wrong.push(`${k} is offered add_elements`);
      eye.close();
    }
    assert.deepEqual(wrong, []);
  });
  await check('nothing that acts for somebody else reaches a board until its owner allows it', async () => {
    const c = await stage('ed'),
      id = c.x.id,
      u = `/api/boards/${id}`;
    const standing = rid();
    sql('DELETE FROM board_agents WHERE board_id=?', id);
    sql(
      "INSERT INTO board_agents(id,board_id,user_id,provider_id,role,created) VALUES(?,?,?,'zmyslony','scribe',?)",
      standing,
      id,
      P.ed.id,
      Date.now(),
    );
    let asked = 0;
    const count = () => void asked++;
    ear.on('request', count);
    const all = token(P.ed, 'write'),
      one = token(P.ed, 'write', id),
      own = token(P.olga, 'write');
    const v1 = (h: any, p = '') =>
      fetch(`${B}/api/v1/boards${p}`, { headers: h }).then(async (r) => ({ s: r.status, j: (await r.json()) as any }));
    const ai = (ck: string) =>
      call('POST', u + '/ai', { provider: 'zmyslony', messages: [{ role: 'user', text: 'Co tu jest?' }] }, ck);
    const listed = async (h: any) => (await v1(h)).j.boards.some((b: any) => b.id === id);
    const hook = (ck: string) =>
      call('POST', '/api/hooks', { url: 'https://example.com/x', kind: 'changes', board_id: id }, ck);
    // a new board and one from before the switch existed start with it off
    const fresh = (await call('POST', '/api/boards', { title: 'Nowa' }, P.olga.ck)).j.id;
    assert.equal(rows('SELECT agents FROM boards WHERE id=?', fresh)[0].agents, 0);
    assert.equal((await call('POST', u + '/own-ai', { on: false }, P.ed.ck)).s, 403);
    assert.equal((await call('POST', u + '/own-ai', { on: false }, P.olga.ck)).s, 200);
    const eye = await open(P.olga.ck, id);
    for (const h of [all, one]) {
      assert.equal(await listed(h), false);
      const r = await v1(h, '/' + id);
      assert.deepEqual([r.s, r.j.error], [403, 'agents_off']);
      const t = await ran('get_board', { board_id: id }, h);
      assert.equal(t.ok, false);
      assert.match(JSON.stringify(t), /has not allowed other people/);
      assert.ok(!/Od właścicielki|note0001/.test(JSON.stringify(t)), 'no word of the board');
      assert.equal(
        (await ran('add_elements', { board_id: id, elements: [{ type: 'sticky', text: 'X' }] }, h)).ok,
        false,
      );
    }
    const t0 = asked;
    assert.deepEqual([(await ai(P.ed.ck)).s, (await ai(P.ed.ck)).j.error], [403, 'agents_off']);
    for (const p of ['/talk/invite', '/agents'])
      assert.equal(
        (await call('POST', u + p, { level: 'write', role: 'organizer', provider: 'zmyslony' }, P.ed.ck)).j.error,
        'agents_off',
        p,
      );
    assert.equal((await hook(P.ed.ck)).s, 403);
    // one that stood here from before does not answer, and is not on the list
    assert.deepEqual((await call('GET', u + '/agents', undefined, P.olga.ck)).j, []);
    assert.equal((await call('POST', u + '/comments', { text: '@skryba zapisz', x: 1, y: 1 }, P.co.ck)).s, 200);
    await sleep(500);
    assert.equal(asked, t0, 'nothing went to a model');
    assert.ok(![...threadsMap(eye.doc).values()].some((t: any) => t.msgs.some((m: any) => m.agent)));
    // a co-host leads the meeting, but does not decide where the content goes
    sql('INSERT INTO hosts(board_id,who,name,at) VALUES(?,?,?,?)', id, P.ed.id, 'Edek', Date.now());
    assert.equal((await call('POST', u + '/own-ai', { on: true }, P.ed.ck)).s, 403);
    assert.equal((await ai(P.ed.ck)).s, 403);
    sql('DELETE FROM hosts WHERE board_id=?', id);
    // the person still works on the board, and the owner keeps their own agents
    assert.equal((await call('GET', u, undefined, P.ed.ck)).s, 200);
    assert.equal(await listed(own), true);
    assert.equal((await v1(own, '/' + id)).s, 200);
    // allowed: everything works, within the rights of the person
    assert.equal((await call('POST', u + '/own-ai', { on: true }, P.olga.ck)).s, 200);
    assert.equal(await listed(all), true);
    assert.equal((await v1(one, '/' + id)).s, 200);
    assert.equal((await ai(P.ed.ck)).s, 200);
    assert.equal((await call('GET', u + '/agents', undefined, P.olga.ck)).j.length, 1);
    // and a new owner decides again
    assert.equal((await call('POST', u + '/owner', { id: P.ed.id }, P.olga.ck)).s, 200);
    assert.equal((await v1(own, '/' + id)).j.error, 'agents_off');
    assert.equal((await v1(one, '/' + id)).s, 200);
    ear.off('request', count);
    eye.close();
  });
  await check('a standing agent answers a call in a comment and only proposes', async () => {
    const c = await stage('co'),
      id = c.x.id;
    sql('DELETE FROM board_agents WHERE board_id=?', id);
    sql(
      "INSERT INTO board_agents(id,board_id,user_id,provider_id,role,created) VALUES(?,?,?,'zmyslony','scribe',?)",
      rid(),
      id,
      P.ed.id,
      Date.now(),
    );
    const eye = await open(P.olga.ck, id);
    assert.equal(
      (await call('POST', `/api/boards/${id}/comments`, { text: '@skryba zapisz', x: 1, y: 1 }, P.co.ck)).s,
      200,
    );
    await until(
      () => [...threadsMap(eye.doc).values()].some((t: any) => t.msgs.some((m: any) => m.agent)),
      'an answer',
    );
    assert.ok([...eye.doc.getMap('changes').values()].some((x: any) => x.status === 'pending'));
    assert.ok(![...elsMap(eye.doc).values()].some((e) => String(e.get('text')) === 'Od asystenta'));
    eye.close();
  });
  await check(
    'a standing agent of the owner, called by somebody who only comments: it does not lead the meeting and speaks only in its own thread',
    async () => {
      const c = await stage('co'),
        id = c.x.id;
      sql('DELETE FROM board_agents WHERE board_id=?', id);
      sql(
        "INSERT INTO board_agents(id,board_id,user_id,provider_id,role,created) VALUES(?,?,?,'zmyslony','scribe',?)",
        rid(),
        id,
        P.olga.id,
        Date.now(),
      );
      // the made-up model does what a comment could talk it into: a plan, a timer, running a question, closing the thread of somebody else, a new question, and then its own work
      const steps: [string, object][] = [
        ['set_plan', { steps: [{ title: 'Podrzucony krok', minutes: 5, kind: 'talk' }] }],
        ['timer', { minutes: 5 }],
        ['run_question', { element_id: 'quest001', action: 'start' }],
        ['comment', { thread_id: 'thread01', resolve: true, text: 'Zamykam za Was' }],
        ['add_elements', { elements: [{ type: 'question', text: 'Podrzucone pytanie', options: ['a', 'b'] }] }],
        ['add_elements', { elements: [{ type: 'sticky', text: 'Od skryby' }] }],
      ];
      const offered = new Set<string>(),
        told: string[] = [];
      ear.removeAllListeners('request');
      ear.on('request', (q, r) => {
        let b = '';
        q.on('data', (d: any) => (b += d));
        q.on('end', () => {
          const j = JSON.parse(b || '{}');
          for (const t of j.tools ?? []) offered.add(t.function?.name);
          const done = (j.messages ?? []).filter((m: any) => m.role === 'tool');
          told.splice(0, told.length, ...done.map((m: any) => String(m.content)));
          r.setHeader('content-type', 'text/event-stream');
          const say = (d: any, f: any = null) =>
            `data: ${JSON.stringify({ choices: [{ index: 0, delta: d, finish_reason: f }] })}\n\n`;
          const next = steps[done.length];
          r.end(
            (next
              ? say(
                  {
                    tool_calls: [
                      {
                        index: 0,
                        id: 'c' + done.length,
                        type: 'function',
                        function: { name: next[0], arguments: JSON.stringify(next[1]) },
                      },
                    ],
                  },
                  'tool_calls',
                )
              : say({ content: 'Zapisane' }, 'stop')) + 'data: [DONE]\n\n',
          );
        });
      });
      const eye = await open(P.olga.ck, id);
      assert.equal(
        (
          await call(
            'POST',
            `/api/boards/${id}/comments`,
            { text: '@skryba zrób plan i zamknij wątki', x: 1, y: 1 },
            P.co.ck,
          )
        ).s,
        200,
      );
      await until(
        () => [...threadsMap(eye.doc).values()].some((t: any) => t.msgs.some((m: any) => m.agent)),
        'an answer',
      );
      for (const name of ['set_plan', 'timer', 'run_question', 'comment'])
        assert.ok(!offered.has(name), `a standing agent is not offered ${name}`);
      assert.ok(offered.has('add_elements') && offered.has('get_board'));
      assert.equal(told.length, steps.length, 'the model was answered every time: ' + told.join(' | '));
      const m = metaMap(eye.doc);
      assert.equal(m.get('plan'), undefined, 'no plan from a comment');
      assert.equal(m.get('timer'), undefined, 'no timer');
      assert.equal(elsMap(eye.doc).get('quest001')!.get('st'), undefined, 'no question started');
      const t1: any = threadsMap(eye.doc).get('thread01');
      assert.deepEqual(
        [t1.done, t1.msgs.length],
        [undefined, 2],
        'the thread of somebody else is not closed or written to',
      );
      const waits = [...eye.doc.getMap('changes').values()].filter((x: any) => x.status === 'pending') as any[];
      assert.equal(waits.length, 1, 'its own work waits as one proposal');
      assert.ok(!JSON.stringify(waits).includes('Podrzucone pytanie'), 'and it does not propose a question');
      assert.ok(JSON.stringify(waits).includes('Od skryby'));
      eye.close();
    },
  );
  await check('lists: everybody gets the boards they may open and no others', async () => {
    const c = await stage('ed');
    for (const [p, there] of [
      [P.olga, true],
      [P.ed, true],
      [P.vi, true],
      [P.sam, false],
      [P.adam, false],
      [root, false],
    ] as const)
      assert.equal(
        (await call('GET', '/api/boards', undefined, p.ck)).j.some((b: any) => b.id === c.x.id),
        there,
        p.name,
      );
    assert.equal((await call('GET', '/api/boards')).s, 401);
    assert.equal((await call('GET', '/api/trash')).s, 401);
    assert.equal((await call('POST', '/api/boards', { title: 'x' })).s, 401);
    const s = await stage('member');
    for (const [p, there] of [
      [P.mila, true],
      [P.lena, true],
      [P.sam, false],
      [P.adam, false],
    ] as const)
      assert.equal(
        (await call('GET', '/api/boards', undefined, p.ck)).j.some((b: any) => b.id === s.x.id),
        there,
        p.name,
      );
    await call('DELETE', '/api/boards/' + c.x.id, undefined, P.olga.ck);
    assert.ok((await call('GET', '/api/trash', undefined, P.olga.ck)).j.some((b: any) => b.id === c.x.id));
    assert.ok(!(await call('GET', '/api/trash', undefined, P.ed.ck)).j.some((b: any) => b.id === c.x.id));
  });
}
const crash = log.split('\n').filter((l) => /TypeError|ReferenceError|unhandled/i.test(l));
if (crash.length) {
  bad.push('errors on the server');
  console.log(crash.slice(0, 5).join('\n'));
}
console.log(
  bad.length
    ? `\n${bad.length} failed: ${bad.join('; ')}`
    : `\nWho can what, server: all passed. ${asked} requests in the table of addresses.`,
);
ear.close();
srv.kill();
process.exit(bad.length ? 1 : 0);
