// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** The demo that opens by e-mail: the letter, one visit a day, the queue, the end of a visit, and the limits of people and agents. A made-up mail server takes the letters. */
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { chromium } from 'playwright';
import { portOf } from './ports';

const PORT = portOf(import.meta.url),
  MAIL = portOf(import.meta.url, 1),
  B = `http://localhost:${PORT}`,
  data = mkdtempSync(path.join(tmpdir(), 'kbm-')),
  shots = process.env.SHOTS;
let log = '';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
interface Got {
  to: string;
  raw: string;
  text: string;
  html: string;
  subject: string;
  link: string;
}
const box: Got[] = [];
let sulk = false;
const un = (s: string) => Buffer.from(s.replace(/\s/g, ''), 'base64').toString();
const post = net
  .createServer((s) => {
    s.on('error', () => {});
    let buf = '',
      to = '',
      body = false,
      auth = false;
    s.write('220 test\r\n');
    s.on('data', (d) => {
      buf += d;
      for (;;) {
        if (body) {
          const e = buf.indexOf('\r\n.\r\n');
          if (e < 0) return;
          const raw = buf.slice(0, e);
          buf = buf.slice(e + 5);
          body = false;
          const parts = raw.split(/--b[0-9a-f]{24}(?:--)?\r\n/);
          const part = (t: string) => un(parts.find((p) => p.startsWith('Content-Type: ' + t))!.split('\r\n\r\n')[1]);
          const text = part('text/plain');
          box.push({
            to,
            raw,
            text,
            html: part('text/html'),
            subject: /Subject: ((?:.|\r\n )*)\r\n/
              .exec(raw)![1]
              .replace(/\r\n /g, '')
              .replace(/=\?UTF-8\?B\?([^?]*)\?=/g, (_, x) => un(x)),
            link: /\S+\/demo#(\S+)/.exec(text)?.[1] ?? '',
          });
          s.write('250 ok\r\n');
          continue;
        }
        const e = buf.indexOf('\r\n');
        if (e < 0) return;
        const l = buf.slice(0, e);
        buf = buf.slice(e + 2);
        if (/^EHLO/.test(l)) s.write('250-test\r\n250 AUTH PLAIN\r\n');
        else if (/^AUTH/.test(l)) {
          auth = un(l.split(' ')[2]) === '\0box@example.com\0tajne';
          s.write(auth ? '235 ok\r\n' : '535 no\r\n');
        } else if (/^RCPT/.test(l)) {
          to = /<(.*)>/.exec(l)![1];
          s.write(sulk || !auth ? '550 no\r\n' : '250 ok\r\n');
        } else if (l === 'DATA') {
          body = true;
          s.write('354 go\r\n');
        } else if (l === 'QUIT') {
          s.end('221 bye\r\n');
          return;
        } else s.write('250 ok\r\n');
      }
    });
  })
  .listen(MAIL, '127.0.0.1');
const start = async (): Promise<ChildProcess> => {
  const p = spawn(process.execPath, ['--no-warnings', 'dist/server.mjs'], {
    env: {
      ...process.env,
      DATA_DIR: data,
      PORT: String(PORT),
      SETUP_TOKEN: 't',
      BASE_URL: '',
      TRUST_PROXY: 'true',
      DEMO: 'mail',
      DEMO_SEATS: '2',
      DEMO_PEOPLE: '3',
      DEMO_AGENTS: '2',
      DEMO_TICK_MS: '300',
      LINK_PREVIEWS: 'off',
      SITE_URL: 'https://example.com',
      INSTALL_URL: 'https://example.com/install',
      TRY_URL: 'https://example.com/board',
      OPERATOR_NAME: 'Testowa Pracownia',
      OPERATOR_CONTACT: 'demo@example.com',
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: String(MAIL),
      SMTP_USER: 'box@example.com',
      SMTP_PASS: 'tajne',
      MAIL_FROM: 'box@example.com',
    },
  });
  p.stderr!.on('data', (d) => (log += d));
  p.stdout!.on('data', (d) => (log += d));
  for (let i = 0; i < 80; i++) {
    try {
      if ((await fetch(B + '/api/health')).ok) break;
    } catch {
      await sleep(100);
    }
  }
  return p;
};
let srv = await start();
const bad: string[] = [];
const check = async (name: string, f: () => Promise<void>) => {
  try {
    await f();
    console.log('  ok  ' + name);
  } catch (e) {
    bad.push(name);
    console.log(`  BAD ${name}\n      ${(e as Error).stack!.split('\n').slice(0, 8).join('\n      ')}`);
  }
};
let who = 1;
const call = async (m: string, p: string, b?: any, ck = '', from = '10.0.0.' + (who++ % 250)) => {
  const r = await fetch(B + p, {
    method: m,
    headers: {
      ...(b !== undefined ? { 'content-type': 'application/json' } : {}),
      cookie: ck,
      'x-forwarded-for': from,
    },
    body: b === undefined ? undefined : JSON.stringify(b),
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
const db = <T>(f: (d: DatabaseSync) => T): T => {
  const d = new DatabaseSync(path.join(data, 'board.db'));
  d.exec('PRAGMA busy_timeout=5000');
  try {
    return f(d);
  } finally {
    d.close();
  }
};
const until = async (f: () => Promise<boolean> | boolean, what: string) => {
  for (let i = 0; i < 60; i++) {
    if (await f()) return;
    await sleep(100);
  }
  throw new Error('never: ' + what);
};
const ask = async (email: string, lang = 'en') => {
  const n = box.length;
  const r = await call('POST', '/api/demo/mail', { email, lang });
  assert.equal(r.s, 200, r.t);
  assert.equal(box.length, n + 1, 'one letter');
  return box.at(-1)!.link;
};
const called = (x: string) => box.at(-1)!.to === x + '@example.com' && /is ready|czeka na/.test(box.at(-1)!.subject);
const go = (token: string, ck = '') => call('POST', '/api/demo/start', { token }, ck);
const user = async (ck: string) => (await call('GET', '/api/me', undefined, ck)).j.user;
const visits = () => db((d) => d.prepare('SELECT * FROM demo_visits ORDER BY start').all() as any[]);

const own = (
  await call('POST', '/api/setup', { token: 't', name: 'Szef', email: 'szef@example.com', password: 'dlugie-haslo-1' })
).ck;
let a = '',
  b = '',
  board = '',
  cTok = '',
  dTok = '';
await check(
  'the letter: a link, both kinds of text, the limits, who runs it, nothing loaded from the network',
  async () => {
    const t = await ask('Ala.Ma@Example.com', 'pl');
    const l = box.at(-1)!;
    assert.equal(l.to, 'ala.ma@example.com');
    assert.equal(l.subject, 'Twój link do demo Handy Board');
    assert.match(l.raw, /^From: "Handy Board" <box@example\.com>\r\n/);
    assert.ok(l.raw.split('\r\n').every((x) => x.length < 400 && /^[\x20-\x7e]*$/.test(x)));
    for (const x of ['Potwierd', '60 min', '/about', 'demo@example.com'])
      assert.ok(l.text.toLowerCase().includes(x.toLowerCase()) && l.html.toLowerCase().includes(x.toLowerCase()), x);
    assert.ok(!/<img|src=|@import/.test(l.html));
    assert.ok(l.html.includes('/demo#' + t));
    if (shots) writeFileSync(path.join(shots, 'mail.html'), l.html);
    assert.equal((await call('POST', '/api/demo', {})).s, 404, 'the open way in is closed');
    assert.equal((await call('POST', '/api/demo/mail', { email: 'x y@example.com' })).s, 400);
    for (let i = 0; i < 3; i++)
      assert.equal((await call('POST', '/api/demo/look', { token: t })).j.state, 'link', 'looking uses nothing up');
    const r = await go(t);
    assert.equal(r.j.state, 'in');
    a = r.ck;
    assert.equal((await user(a)).demo, true);
    assert.equal((await call('POST', '/api/demo/look', { token: t })).j.state, 'old');
  },
);
await check('the address is not kept once the link was used', async () => {
  db((d) => {
    for (const t of ['users', 'sessions', 'demo_people', 'demo_links', 'demo_visits', 'demo_queue'])
      assert.ok(
        !JSON.stringify(d.prepare(`SELECT * FROM ${t}`).all())
          .toLowerCase()
          .includes('ala.ma'),
        t,
      );
  });
  assert.ok(!log.includes('ala.ma'));
});
await check('the same day the same person comes back to the same visit, also with other capital letters', async () => {
  const t = await ask('ALA.ma@example.com');
  const r = await go(t);
  assert.equal(r.j.state, 'in');
  assert.equal((await user(r.ck)).id, (await user(a)).id);
  assert.equal(visits().length, 1);
});
await check('one address cannot be flooded with letters, and nobody learns that', async () => {
  const n = box.length;
  for (let i = 0; i < 6; i++)
    assert.deepEqual((await call('POST', '/api/demo/mail', { email: 'zalew@example.com' })).j, { ok: true });
  assert.equal(box.length - n, 4);
  let s = 200;
  for (let i = 0; i < 15 && s === 200; i++)
    s = (await call('POST', '/api/demo/mail', { email: `n${i}@example.com` }, '', '10.9.9.9')).s;
  assert.equal(s, 429);
});
await check('a letter that cannot be sent is said plainly', async () => {
  sulk = true;
  const r = await call('POST', '/api/demo/mail', { email: 'nie@example.com' });
  sulk = false;
  assert.equal(r.s, 502);
  assert.equal(r.j.error, 'mail_failed');
  assert.ok(!log.includes('nie@example.com'));
});
await check('a demo board takes the owner and two more people', async () => {
  board = (await call('POST', '/api/boards', { title: 'Moja' }, a)).j.id;
  await call('POST', `/api/boards/${board}/links`, { role: 'edit', on: true }, a);
  const key = db((d) => d.prepare('SELECT token FROM links WHERE board_id=?').get(board) as any).token;
  const socks: WebSocket[] = [];
  const sit = (ck: string) =>
    new Promise<boolean>((y) => {
      const w = new WebSocket(`ws://localhost:${PORT}/ws/${board}`, { headers: { cookie: ck } });
      w.on('open', () => {
        socks.push(w);
        y(true);
      });
      w.on('error', () => y(false));
    });
  const guests: string[] = [];
  for (let i = 0; i < 3; i++) {
    const g = await call('POST', `/api/boards/${board}/enter`, { key, name: 'Gość ' + i });
    if (g.s === 200) {
      guests.push(g.ck);
    }
    if (i < 2) assert.equal(await sit(g.ck), true);
    else {
      assert.equal(g.s, 403);
      assert.equal(g.j.error, 'demo_people');
    }
  }
  assert.equal(await sit(a), true, 'the owner always gets in');
  assert.equal(await sit(guests[0]), true, 'a second tab of the same person');
  socks.forEach((w) => w.terminate());
});
await check('two agents at most, however they come', async () => {
  assert.equal((await call('POST', '/api/tokens', { name: 'x', level: 'write' }, a)).s, 200);
  assert.equal((await call('POST', `/api/boards/${board}/talk/invite`, { name: 'y' }, a)).s, 200);
  const r = await call('POST', '/api/tokens', { name: 'z' }, a);
  assert.equal(r.s, 403);
  assert.equal(r.j.error, 'demo_agents');
  assert.equal(
    (
      await call(
        'POST',
        `/api/boards/${await call('POST', '/api/boards', { title: 'Druga' }, a).then((x) => x.j.id)}/talk/invite`,
        {},
        a,
      )
    ).j.error,
    'demo_agents',
  );
});
await check('when all places are taken, people wait in order', async () => {
  b = (await go(await ask('b@example.com'))).ck;
  assert.ok(b);
  cTok = await ask('c@example.com', 'pl');
  const c = (await go(cTok)).j;
  assert.equal(c.state, 'queue');
  assert.equal(c.ahead, 0);
  assert.ok(c.minutes > 30 && c.minutes <= 60);
  dTok = await ask('d@example.com');
  assert.equal((await go(dTok)).j.ahead, 1);
  assert.equal((await go(dTok)).j.state, 'queue', 'asking again does not jump the line');
});
await check('anybody may see how busy the demo is, and only that', async () => {
  const r = await fetch(B + '/api/demo/places');
  assert.deepEqual(await r.json(), { seats: 2, free: 0, queue: 2 });
  assert.equal(r.headers.get('set-cookie'), null);
});
await check('fifteen quiet minutes give the place to the next person, with a letter', async () => {
  const n = box.length;
  db((d) => d.exec(`UPDATE demo_visits SET last=${Date.now() - 16 * 60e3}`));
  srv.kill();
  await sleep(400);
  db((d) => d.exec(`UPDATE demo_visits SET last=${Date.now() - 16 * 60e3}`));
  srv = await start();
  assert.ok(await user(a), 'a stop of the server does not end a visit');
  const bId = (await user(b)).id;
  await call('POST', '/api/demo/visit', { active: true }, a);
  db((d) => d.prepare('UPDATE demo_visits SET last=? WHERE user_id=?').run(Date.now() - 16 * 60e3, bId));
  await until(async () => !(await user(b)), 'the quiet visit ends');
  await until(() => box.length > n, 'a letter');
  const l = box.at(-1)!;
  assert.equal(box.length, n + 1, 'only one person is called');
  assert.equal(l.to, 'c@example.com');
  assert.match(l.subject, /czeka na Ciebie/);
  assert.ok(await user(a), 'the busy one stays');
  const me = (await call('GET', '/api/me', undefined, b)).j;
  assert.equal(me.over.why, 'idle');
  assert.ok(me.over.at > Date.now() + 19 * 3600e3);
  assert.equal(
    (await call('POST', '/api/demo/look', { token: cTok })).j.state,
    'ready',
    'the page that waits learns it too',
  );
  assert.equal((await go(dTok)).j.state, 'queue', 'a kept place is not given away');
  cTok = l.link;
});
await check('who misses the turn goes back once, then the queue forgets them', async () => {
  db((d) => d.exec(`UPDATE demo_queue SET held=${Date.now() - 1} WHERE held IS NOT NULL`));
  await until(() => called('d'), 'the next one is called');
  assert.equal((await call('POST', '/api/demo/look', { token: cTok })).j.state, 'queue');
  const r = await go(box.at(-1)!.link);
  assert.equal(r.j.state, 'in');
  assert.equal(db((d) => d.prepare('SELECT count(*) n FROM demo_queue').get() as any).n, 1);
  await call('POST', '/api/demo/end', undefined, r.ck);
  assert.equal(await user(r.ck), null);
  await until(() => called('c'), 'called again');
  cTok = box.at(-1)!.link;
  const e = await ask('e@example.com');
  assert.equal((await go(e)).j.state, 'queue');
  db((d) => d.exec(`UPDATE demo_queue SET held=${Date.now() - 1} WHERE held IS NOT NULL`));
  await until(() => called('e'), 'e is called');
  assert.equal((await call('POST', '/api/demo/look', { token: cTok })).j.state, 'old');
  await call('POST', '/api/demo/leave', { token: e });
  assert.deepEqual(
    db((d) => d.prepare('SELECT mail,held,missed FROM demo_queue').all()),
    [],
    'no address is left',
  );
});
await check('one visit a day, three in seven days', async () => {
  let r = await go(await ask('d@example.com'));
  assert.equal(r.j.state, 'spent');
  assert.equal(r.j.why, 'day');
  const back = (h: number) =>
    db((d) => d.prepare('UPDATE demo_visits SET start=start-? WHERE over IS NOT NULL').run(h * 3600e3));
  for (let i = 0; i < 2; i++) {
    back(21);
    r = await go(await ask('d@example.com'));
    assert.equal(r.j.state, 'in', 'day ' + (i + 2));
    await call('POST', '/api/demo/end', undefined, r.ck);
  }
  back(21);
  db((d) => d.exec('DELETE FROM demo_links'));
  srv.kill();
  await sleep(400);
  srv = await start();
  r = await go(await ask('d@example.com'));
  assert.equal(r.j.state, 'spent');
  assert.equal(r.j.why, 'week');
});
await check(
  'alone, a visit gets longer by itself; with somebody waiting it ends on time and closes the board for all',
  async () => {
    const id = (await user(a)).id;
    const set = (ends: number) =>
      db((d) => d.prepare('UPDATE demo_visits SET ends=? WHERE user_id=? AND over IS NULL').run(ends, id));
    const ends = async () => (await call('POST', '/api/demo/visit', { active: true }, a)).j?.ends;
    const t0 = Date.now() + 4 * 60e3;
    set(t0);
    await until(async () => (await ends()) > t0, 'longer');
    assert.equal(await ends(), t0 + 15 * 60e3);
    const f = (await go(await ask('f@example.com'))).ck;
    const g = await ask('g@example.com');
    assert.equal((await go(g)).j.state, 'queue');
    const t = (await call('GET', '/api/tokens', undefined, a)).j;
    assert.ok(t.length);
    const w = new WebSocket(`ws://localhost:${PORT}/ws/${board}`, { headers: { cookie: a } });
    const code = new Promise<number>((y) => w.on('close', y));
    await new Promise((y) => w.on('open', y));
    set(Date.now() - 1);
    assert.equal(await Promise.race([code, sleep(5000)]), 4403);
    assert.equal(await user(a), null);
    const r = await call('GET', `/api/boards/${board}`, undefined, a);
    assert.equal(r.s, 401);
    await until(() => called('g'), 'the next one is called');
    await call('POST', '/api/demo/end', undefined, f);
    await call('POST', '/api/demo/leave', { token: g });
  },
);
await check('between visits nobody opens the boards, and the next visit finds them again', async () => {
  const k = db((d) => d.prepare('SELECT token FROM links WHERE board_id=?').get(board) as any).token;
  assert.equal((await call('POST', `/api/boards/${board}/enter`, { key: k, name: 'Gość' })).j.error, 'demo_rest');
  db((d) => d.exec('UPDATE demo_visits SET start=start-75600000 WHERE over IS NOT NULL'));
  const r = await go(await ask('ala.ma@example.com'));
  assert.equal(r.j.state, 'in');
  a = r.ck;
  assert.ok((await call('GET', '/api/boards', undefined, a)).j.some((x: any) => x.id === board));
  assert.equal((await call('POST', `/api/boards/${board}/enter`, { key: k, name: 'Gość' })).s, 200);
});
await check('a backup holds nothing of the demo, and everything else', async () => {
  const mine = (await call('POST', '/api/boards', { title: 'Zwykła' }, own)).j.id;
  const files = path.join(data, 'files', board);
  mkdirSync(files, { recursive: true });
  writeFileSync(path.join(files, 'x.png'), 'x');
  // what a demo visitor leaves on boards of other people: a visit with a link, co-hosting, being shown the door, a vote, an answer. And a program that asked to be connected and never was
  db((d) => {
    const u = (d.prepare("SELECT id FROM users WHERE email LIKE '%@demo.invalid' LIMIT 1").get() as any).id;
    d.prepare(
      'INSERT INTO sessions(hash,guest_id,guest_name,board_id,link_id,expires,as_user,wait) VALUES(?,?,?,?,?,?,?,0)',
    ).run('skrot-wizyty', 'g_demo', 'Ala z demo', mine, 'l1', Date.now() + 864e5, u);
    d.prepare('INSERT INTO hosts(board_id,who,name,at) VALUES(?,?,?,?)').run(mine, u, 'Ala z demo', Date.now());
    d.prepare('INSERT INTO banned(board_id,who,name,at) VALUES(?,?,?,?)').run(mine, u, 'Ala z demo', Date.now());
    d.prepare('INSERT INTO votes(board_id,vote_id,voter,el,n) VALUES(?,?,?,?,1)').run(mine, 'v1', u, 'e1');
    d.prepare('INSERT INTO ask_answers(board_id,el,who,val,at) VALUES(?,?,?,?,?)').run(mine, 'e1', u, '1', Date.now());
    d.prepare('INSERT INTO oauth_clients(id,name,redirects,created) VALUES(?,?,?,?)').run(
      'c-nieuzyty',
      'Agent Ali z demo',
      '["http://127.0.0.1:1/cb"]',
      Date.now(),
    );
  });
  await sleep(300);
  execFileSync(process.execPath, ['--no-warnings', '-'], {
    input: readFileSync('deploy/backup-copy.cjs'),
    env: { ...process.env, DATA_DIR: data },
  });
  execFileSync('tar', [
    'czf',
    path.join(data, 'b.tar.gz'),
    '-C',
    data,
    '-X',
    path.join(data, 'backup.skip'),
    'backup.db',
    'files',
  ]);
  const list = execFileSync('tar', ['tzf', path.join(data, 'b.tar.gz')]).toString();
  assert.ok(list.includes('backup.db'));
  assert.ok(!list.includes(board), 'files of a demo board stay out');
  const d = new DatabaseSync(path.join(data, 'backup.db'));
  assert.deepEqual(
    d
      .prepare('SELECT id FROM boards')
      .all()
      .map((x: any) => x.id)
      .filter((x) => x === mine || x === board),
    [mine],
  );
  assert.equal((d.prepare('SELECT count(*) n FROM users').get() as any).n, 1);
  for (const t of ['demo_people', 'demo_visits', 'demo_queue', 'demo_links'])
    assert.equal((d.prepare(`SELECT count(*) n FROM ${t}`).get() as any).n, 0, t);
  assert.deepEqual(d.prepare('PRAGMA foreign_key_check').all(), []);
  for (const t of ['hosts', 'banned', 'votes', 'ask_answers', 'oauth_clients'])
    assert.equal((d.prepare(`SELECT count(*) n FROM ${t}`).get() as any).n, 0, t);
  assert.equal((d.prepare('SELECT count(*) n FROM sessions WHERE as_user IS NOT NULL').get() as any).n, 0);
  d.close();
  assert.ok(!readFileSync(path.join(data, 'backup.db')).includes('demo.invalid'));
  assert.ok(!readFileSync(path.join(data, 'backup.db')).includes('z demo'), 'no name of a demo visitor stays');
  db((d) =>
    d.exec(
      "DELETE FROM sessions WHERE hash='skrot-wizyty'; DELETE FROM hosts; DELETE FROM banned; DELETE FROM votes WHERE vote_id='v1'; DELETE FROM ask_answers WHERE el='e1'; DELETE FROM oauth_clients WHERE id='c-nieuzyty'",
    ),
  );
  assert.ok(await user(a), 'the live demo goes on');
});
await check('many people at once: never more visits than places', async () => {
  srv.kill();
  await sleep(400);
  db((d) => d.exec('DELETE FROM demo_visits; DELETE FROM demo_queue; DELETE FROM demo_links'));
  srv = await start();
  const t = await Promise.all(
    Array.from({ length: 30 }, async (_, i) => {
      await call('POST', '/api/demo/mail', { email: `tlum${i}@example.com` });
      return i;
    }),
  );
  await until(() => t.every((i) => box.some((l) => l.to === `tlum${i}@example.com`)), 'letters');
  const r = await Promise.all(t.map((i) => go(box.findLast((l) => l.to === `tlum${i}@example.com`)!.link)));
  assert.equal(r.filter((x) => x.j.state === 'in').length, 2);
  assert.equal(r.filter((x) => x.j.state === 'queue').length, 28);
  assert.equal(visits().filter((v) => !v.over).length, 2);
});
await check(
  'an account left from the open demo, still signed in: told that the visit is over, the page does not load again and again',
  async () => {
    const t = 'stare-ciasteczko-otwartego-demo',
      now = Date.now();
    db((d) => {
      d.prepare(
        "INSERT INTO users(id,email,name,pass,created) VALUES('staredemo','demo-stare@demo.invalid','Gość demo','x',?)",
      ).run(now);
      d.prepare("INSERT INTO sessions(hash,user_id,expires) VALUES(?,'staredemo',?)").run(
        createHash('sha256').update(t).digest('base64url'),
        now + 864e5,
      );
    });
    const name = own.slice(0, own.indexOf('='));
    const br = await chromium.launch({
      executablePath: process.env.CHROME || '/usr/bin/google-chrome',
      args: ['--no-sandbox'],
    });
    try {
      for (const at of ['/', '/demo']) {
        const c = await br.newContext({ locale: 'pl-PL' });
        await c.addCookies([{ name, value: t, url: B }]);
        const p = await c.newPage();
        let loads = 0;
        p.on('load', () => {
          loads++;
        });
        await p.goto(B + at);
        await sleep(2500);
        assert.equal(loads, 1, at + ' loaded ' + loads + ' times');
        if (at === '/') {
          await p.waitForSelector('text=Koniec wizyty w demo');
          await p.click('.try .btn');
        }
        await p.waitForSelector('input[type=email]');
        await c.close();
      }
    } finally {
      await br.close();
    }
    assert.equal(await user(`${name}=${t}`), null);
  },
);
await check(
  'nobody outside learns that people can sign in here; the secret address lets the administrator in',
  async () => {
    const none = await call('GET', '/api/no-such-thing');
    assert.equal(none.s, 404);
    const same = async (m: string, p: string, b?: any, ck = '') => {
      const r = await call(m, p, b, ck);
      assert.deepEqual([r.s, r.t], [none.s, none.t], m + ' ' + p);
    };
    const good = { email: 'szef@example.com', password: 'dlugie-haslo-1' };
    await same('POST', '/api/login', good);
    await same('GET', '/api/login');
    await same('POST', '/api/login/second', { code: '123456' });
    await same('POST', '/api/login/cancel', {});
    await same('POST', '/api/passkey/options', {});
    await same('POST', '/api/passkey/login', {});
    await same('POST', '/api/setup', { token: 't', name: 'X', ...good });
    await same('POST', '/api/register', { name: 'X', email: 'x@example.com', password: 'dlugie-haslo-2' });
    await same('POST', '/api/in', { key: 'zgaduje' });
    for (const p of ['/api/in', '/api/register', '/api/login']) await same('POST', p, {});
    const seen = (await call('GET', '/api/me')).j;
    for (const x of ['signin', 'passkey', 'google']) assert.equal(seen[x], undefined, x);
    assert.equal(seen.signup, false);
    assert.equal(seen.site, 'https://example.com');
    assert.deepEqual(seen.ways, { install: 'https://example.com/install', browser: 'https://example.com/board' });
    const link = execFileSync(process.execPath, ['--no-warnings', 'dist/server.mjs', 'signin-link'], {
      env: {
        ...process.env,
        DATA_DIR: data,
        PORT: String(PORT),
        BASE_URL: '',
        DEMO: 'mail',
        SMTP_HOST: '127.0.0.1',
        MAIL_FROM: 'box@example.com',
        OPERATOR_NAME: 'T',
        OPERATOR_CONTACT: 'demo@example.com',
      },
      encoding: 'utf8',
    }).trim();
    assert.ok(link.startsWith(B + '/in#') && link.length > B.length + 20, 'the address of the sign-in page');
    const name = own.slice(0, own.indexOf('=')),
      t = 'jeszcze-jedno-stare-ciasteczko';
    const old = () =>
      db((d) =>
        d
          .prepare("INSERT OR IGNORE INTO sessions(hash,user_id,expires) VALUES(?,'staredemo',?)")
          .run(createHash('sha256').update(t).digest('base64url'), Date.now() + 864e5),
      );
    const br = await chromium.launch({
      executablePath: process.env.CHROME || '/usr/bin/google-chrome',
      args: ['--no-sandbox'],
    });
    try {
      for (const at of ['/', '/in', '/in#zgaduje', '/login', '/join', '/connect', '/about', '/b/niematakiej1']) {
        const p = await (await br.newContext({ locale: 'pl-PL' })).newPage();
        await p.goto(B + at);
        await p.waitForSelector('.gate h1');
        await sleep(300);
        const all = await p.innerText('body');
        assert.equal(await p.locator('input[type=password]').count(), 0, at);
        assert.doesNotMatch(
          all,
          /zaloguj|logowani|hasł[oaem]+ (zapisane|administrator)|administrator tego|załóż konto|mam konto/i,
          at,
        );
        assert.equal(
          await p.locator('.ghead a[href="https://example.com"]').count(),
          1,
          'the way back to the website: ' + at,
        );
        if (shots && (at === '/' || at.startsWith('/b/')))
          await p.screenshot({ path: path.join(shots, `hidden${at === '/' ? '' : '-board'}.png`) });
        await p.context().close();
      }
      for (const after of [false, true]) {
        const c = await br.newContext({ locale: 'pl-PL' });
        if (after) {
          old();
          await c.addCookies([{ name, value: t, url: B }]);
        }
        const p = await c.newPage();
        await p.goto(link);
        await p.fill('input[type=email]', 'szef@example.com');
        await p.fill('input[type=password]', 'dlugie-haslo-1');
        if (shots) await p.screenshot({ path: path.join(shots, 'signin.png') });
        await p.click('.form .btn');
        await p.waitForSelector('.home-p');
        assert.equal(new URL(p.url()).pathname + new URL(p.url()).hash, '/');
        assert.equal(await p.locator('.mat a.back').count(), 1);
        if (shots) await p.screenshot({ path: path.join(shots, 'home-admin.png') });
        if (after) {
          await p.click('[aria-label="Ustawienia"]');
          await p.click('.setnav button:has-text("Osoby")');
          await p.click('.setnav button:has-text("Logowanie")');
          await p.waitForSelector(`text=${link}`);
          if (shots) await p.screenshot({ path: path.join(shots, 'signin-settings.png') });
          await p.click('button:has-text("Zmień adres")');
          await p.click('dialog .btn:has-text("Zmień"):not(:has-text("adres"))');
          await p.waitForFunction(
            (l) => !document.body.innerText.includes(l) && document.body.innerText.includes('/in#'),
            link,
          );
          await same('POST', '/api/in', { key: link.split('#')[1] });
        }
        await c.close();
      }
    } finally {
      await br.close();
    }
  },
);
await check('a visitor learns what comes after the demo: the demo in the browser and an own server', async () => {
  const br = await chromium.launch({
    executablePath: process.env.CHROME || '/usr/bin/google-chrome',
    args: ['--no-sandbox'],
  });
  try {
    const c = await br.newContext({ locale: 'pl-PL', viewport: { width: 1200, height: 1000 } });
    const p = await c.newPage();
    await p.goto(B + '/demo');
    await p.waitForSelector('.next .onward');
    const links = (at: string) =>
      p.locator(at + ' .onward a').evaluateAll((l) => l.map((a) => (a as HTMLAnchorElement).href));
    const both = [
      'https://example.com/board?lang=' + (await p.evaluate(() => document.documentElement.lang)),
      'https://example.com/install',
    ];
    assert.deepEqual(await links('.next'), both);
    if (shots) await p.screenshot({ path: path.join(shots, 'demo-ways.png'), fullPage: true });
    await c.close();
  } finally {
    await br.close();
  }
});
await check(
  'invitations: one letter and one link for each person, several links at once, and new people learn where to sign in',
  async () => {
    const inv = (b: any) => call('POST', '/api/invites', b, own);
    const n = box.length;
    const r = (
      await inv({ mail: ['Nowa@example.com', 'drugi@example.com', 'nowa@example.com', 'szef@example.com'], lang: 'pl' })
    ).j;
    assert.deepEqual([r.sent, r.failed, r.had], [['nowa@example.com', 'drugi@example.com'], [], ['szef@example.com']]);
    const got = box.slice(n);
    assert.deepEqual(
      got.map((l) => l.to),
      r.sent,
    );
    const key = (l: Got) => /\/join#([\w-]+)/.exec(l.text)![1];
    assert.notEqual(key(got[0]), key(got[1]));
    assert.equal(got[0].subject, 'Szef zaprasza Cię do Handy Board');
    assert.ok(got[0].text.includes('demo@example.com') && !got[0].text.includes('/in#'));
    assert.ok((await call('GET', '/api/invites', undefined, own)).j.some((i: any) => i.mail === 'nowa@example.com'));
    await inv({ mail: ['nowa@example.com'], lang: 'en' });
    const fresh = key(box.at(-1)!);
    const reg = (token: string, email: string) =>
      call('POST', '/api/register', { token, name: 'Nowa', email, password: 'dlugie-haslo-9' });
    assert.equal((await reg(key(got[0]), 'a1@example.com')).s, 404, 'a new letter replaces the old link');
    const ok = await reg(fresh, 'nowa@example.com');
    assert.equal(ok.s, 200);
    assert.ok(ok.j.door.startsWith(B + '/in#'));
    assert.equal((await call('GET', '/api/security', undefined, ok.ck)).j.door, ok.j.door);
    assert.ok(
      !(await call('GET', '/api/invites', undefined, own)).t.includes('nowa@example.com'),
      'the address is gone once used',
    );
    assert.equal((await call('POST', '/api/invites', { count: 2 }, ok.ck)).s, 403);
    const many = (await inv({ count: 5 })).j.paths;
    assert.equal(new Set(many).size, 5);
    assert.equal((await inv({ count: 21 })).s, 400);
    assert.equal((await inv({})).j.paths.length, 1);
    sulk = true;
    const bad_ = (await inv({ mail: ['zly@example.com'] })).j;
    sulk = false;
    assert.deepEqual(bad_.failed, ['zly@example.com']);
    assert.ok(!(await call('GET', '/api/invites', undefined, own)).t.includes('zly@example.com'));
    const br = await chromium.launch({
      executablePath: process.env.CHROME || '/usr/bin/google-chrome',
      args: ['--no-sandbox'],
    });
    try {
      const c = await br.newContext({ locale: 'pl-PL' });
      const p = await c.newPage();
      await p.goto(B + many[0]);
      await p.fill('label:has-text("Imię") input', 'Trzecia');
      await p.fill('input[type=email]', 'trzecia@example.com');
      await p.fill('input[type=password]', 'dlugie-haslo-9');
      await p.click('.form .btn');
      await p.waitForSelector('text=Konto gotowe');
      if (shots) await p.screenshot({ path: path.join(shots, 'account-ready.png') });
      await p.click('text=Przejdź do tablic');
      await p.waitForSelector('.home-p');
      await p.click('[aria-label="Ustawienia"]');
      await p.waitForSelector('text=Adres logowania');
      if (shots) await p.screenshot({ path: path.join(shots, 'account-door.png') });
      const c2 = await br.newContext({ locale: 'pl-PL' });
      await c2.addCookies([
        { name: own.slice(0, own.indexOf('=')), value: own.slice(own.indexOf('=') + 1).split(';')[0], url: B },
      ]);
      const q = await c2.newPage();
      await q.goto(B);
      await q.click('[aria-label="Ustawienia"]');
      await q.click('.setnav button:has-text("Osoby")');
      await q.click('button:has-text("Zaproś e-mailem")');
      await q.fill('.form.sub textarea', 'zle');
      await q.click('.form.sub .btn:has-text("Wyślij")');
      await q.waitForSelector('text=To nie jest adres e-mail: zle');
      await q.fill('.form.sub textarea', 'ewa@example.com, jan@example.com');
      if (shots) await q.screenshot({ path: path.join(shots, 'invite-mail.png') });
      await q.click('.form.sub .btn:has-text("Wyślij zaproszenia: 2")');
      await q.waitForSelector('b:has-text("jan@example.com")');
      if (shots) await q.screenshot({ path: path.join(shots, 'invite-list.png') });
      // the secret address does not make the sign-in page appear on the home page, also not for whoever knows it
      const c3 = await br.newContext({ locale: 'pl-PL' });
      const w = await c3.newPage();
      await w.goto(ok.j.door);
      await w.waitForSelector('input[type=password]');
      await w.goto(B + '/');
      await w.waitForSelector('.facts');
      assert.equal(await w.locator('input[type=password]').count(), 0);
    } finally {
      await br.close();
    }
    db((d) => d.exec("DELETE FROM users WHERE email IN ('nowa@example.com','trzecia@example.com')"));
  },
);
await check(
  'demo accounts have a panel of their own; deleting one takes its boards with it and never hands them over',
  async () => {
    srv.kill();
    await sleep(400);
    db((d) =>
      d.exec(
        "DELETE FROM demo_visits; DELETE FROM demo_queue; DELETE FROM demo_links; DELETE FROM users WHERE email LIKE '%@demo.invalid'",
      ),
    );
    srv = await start();
    const cks: string[] = [];
    for (const x of ['pan1', 'pan2']) cks.push((await go(await ask(x + '@example.com', 'pl'))).ck);
    db((d) => {
      for (const [id, m] of [
        ['dawny1', 'demo-a'],
        ['dawny2', 'demo-b'],
      ])
        d.prepare("INSERT INTO users(id,email,name,pass,created) VALUES(?,?,'Gość demo','x',?)").run(
          id,
          m + '@demo.invalid',
          Date.now(),
        );
      d.prepare("INSERT INTO boards(id,owner_id,title,created,updated) VALUES('dawnatablica','dawny1','Obca',?,?)").run(
        Date.now(),
        Date.now(),
      );
    });
    assert.equal((await call('GET', '/api/demo-accounts', undefined, cks[0])).s, 403);
    assert.equal((await call('DELETE', '/api/demo-accounts', undefined, cks[0])).s, 403);
    assert.ok(
      !(await call('GET', '/api/users', undefined, own)).t.includes('@demo.invalid'),
      'people and demo accounts are apart',
    );
    const l = (await call('GET', '/api/demo-accounts', undefined, own)).j;
    assert.equal(l.list.length, 4);
    assert.equal(l.list.filter((u: any) => u.here).length, 2);
    const boards = () => db((d) => (d.prepare('SELECT id FROM boards').all() as any[]).map((b) => b.id));
    const mineN = () =>
      db(
        (d) =>
          (
            d
              .prepare(
                "SELECT count(*) n FROM boards b JOIN users u ON u.id=b.owner_id WHERE u.email='szef@example.com'",
              )
              .get() as any
          ).n,
      );
    const before = mineN();
    const br = await chromium.launch({
      executablePath: process.env.CHROME || '/usr/bin/google-chrome',
      args: ['--no-sandbox'],
    });
    try {
      const c = await br.newContext({ locale: 'pl-PL' });
      await c.addCookies([
        { name: own.slice(0, own.indexOf('=')), value: own.slice(own.indexOf('=') + 1).split(';')[0], url: B },
      ]);
      const p = await c.newPage();
      await p.goto(B);
      await p.click('[aria-label="Ustawienia"]');
      await p.click('.setnav button:has-text("Konta demo")');
      await p.waitForSelector('.setpg li:nth-child(4)');
      assert.match(await p.innerText('.setpg'), /Teraz w demo: 2 z 2/);
      if (shots) await p.screenshot({ path: path.join(shots, 'demo-panel.png') });
      const left = (n: number) =>
        p.waitForFunction((k) => document.querySelectorAll('.setpg ul.rows li').length === k, n);
      await p.click('.setpg button:has-text("Usuń wszystkie")');
      await p.click('dialog .btn:has-text("Usuń wszystkie") >> nth=-1');
      await left(2);
      assert.ok(!boards().includes('dawnatablica'), 'the board is gone, not taken over');
      await p.click('.setpg li [aria-label^="Usuń konto"] >> nth=0');
      await p.click('dialog .btn:has-text("Usuń konto") >> nth=-1');
      await left(1);
    } finally {
      await br.close();
    }
    assert.equal(visits().filter((v) => !v.over).length, 1, 'the visit ended and the place is free');
    assert.equal((await Promise.all(cks.map(user))).filter(Boolean).length, 1);
    assert.equal(mineN(), before, 'nothing was handed over');
  },
);
await check('in the browser: address, letter, start, clock, end', async () => {
  srv.kill();
  await sleep(400);
  db((d) => d.exec('DELETE FROM demo_visits; DELETE FROM demo_queue; DELETE FROM demo_links'));
  srv = await start();
  const br = await chromium.launch({
    executablePath: process.env.CHROME || '/usr/bin/google-chrome',
    args: ['--no-sandbox'],
  });
  try {
    for (const [locale, vp] of [
      ['pl-PL', { width: 1280, height: 860 }],
      ['en-US', { width: 375, height: 760 }],
    ] as const) {
      const p = await (await br.newContext({ locale, viewport: vp })).newPage();
      const errs: string[] = [];
      p.on('pageerror', (e) => errs.push(e.message));
      const snap = async (n: string) => {
        if (shots) await p.screenshot({ path: path.join(shots, `${locale}-${n}.png`) });
      };
      const fits = async (n: string) => {
        assert.ok(await p.evaluate('document.documentElement.scrollWidth <= innerWidth'), n + ' fits');
        await snap(n);
      };
      const mail = locale + '@example.com';
      await p.goto(B + '/demo');
      await p.fill('input[type=email]', mail);
      await fits('1-ask');
      const n = box.length;
      await p.click('form .btn');
      await p.waitForSelector('.brk');
      await fits('2-sent');
      assert.equal(box.length, n + 1);
      await p.goto(B + '/demo#' + box.at(-1)!.link);
      await p.waitForSelector('.facts');
      await fits('3-start');
      assert.equal(visits().filter((v) => !v.over).length, locale === 'pl-PL' ? 0 : 0);
      await p.click('main .btn');
      await p.waitForSelector('.home-p .demo-c');
      await p.waitForSelector('.sheets article');
      await fits('4-home');
      assert.equal(
        await p.evaluate(
          `getComputedStyle(document.querySelector('.mat .demo-c')).color === getComputedStyle(document.querySelector('.mat')).color`,
        ),
        true,
        'the clock can be read on the green bar',
      );
      await p.click('button.demo-c');
      await p.waitForSelector('.demo-p');
      const [ink, paper] = await p.evaluate(() => {
        const d = document.querySelector('.demo-p p')!;
        return [getComputedStyle(d).color, getComputedStyle(d.closest('.pop-b')!).backgroundColor];
      });
      assert.notEqual(ink, paper, 'white text on white');
      assert.equal(ink, 'rgb(22, 35, 31)');
      await fits('4-clock');
      await p.click('button.demo-c');
      assert.match(await p.innerText('.demo-c'), /60 min/i);
      await p.click('.sheets article a');
      await p.waitForSelector('.top .demo-c');
      await sleep(500);
      await p.click('.demo-c > button, button.demo-c');
      await p.waitForSelector('.demo-p');
      await fits('5-board');
      await p.click('.demo-p .btn:first-of-type');
      await p.waitForSelector('dialog .onward');
      await fits('5-ways');
      await p.keyboard.press('Escape');
      await p.waitForSelector('dialog .onward', { state: 'detached' });
      await p.click('.demo-c > button, button.demo-c');
      await p.click('.demo-p .btn:last-of-type');
      await p.click('dialog .btn.danger');
      await p.waitForSelector('.try');
      await fits('6-over');
      assert.match(await p.innerText('.try'), locale === 'pl-PL' ? /Możesz wrócić/ : /You can come back/);
      await p.click('.try .btn');
      await p.waitForSelector('input[type=email]');
      assert.equal(await p.locator('input[type=password]').count(), 0);
      assert.deepEqual(errs, []);
    }
    const p = await (await br.newContext({ locale: 'pl-PL', viewport: { width: 1280, height: 860 } })).newPage();
    for (const m of ['z1', 'z2']) await go(await ask(m + '@example.com'));
    await p.goto(B + '/demo#' + (await ask('z3@example.com', 'pl')));
    await p.click('main .btn');
    await p.waitForSelector('text=Jesteś w kolejce');
    if (shots) await p.screenshot({ path: path.join(shots, 'queue.png') });
    if (shots) {
      const m = await (await br.newContext({ viewport: { width: 700, height: 900 } })).newPage();
      await m.setContent(box[0].html);
      await m.screenshot({ path: path.join(shots, 'mail.png'), fullPage: true });
      await m.setViewportSize({ width: 360, height: 800 });
      await m.screenshot({ path: path.join(shots, 'mail-phone.png'), fullPage: true });
    }
  } finally {
    await br.close();
  }
});
const noise = log.split('\n').filter((l) => /uncaught|unhandled|^demo /i.test(l));
await check('no uncaught errors in the server log', async () => assert.deepEqual(noise.slice(0, 3), []));
console.log(bad.length ? `\n${bad.length} problem(s)` : '\nAll good.');
if (bad.length) {
  process.exitCode = 1;
  if (process.env.LOG) console.log(log.slice(-3000));
}
srv.kill();
post.close();
setTimeout(() => process.exit(), 200);
