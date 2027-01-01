// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Regression checks for writes after waiting, shared budgets, bounded imports and one live server per data folder. Everything stays on localhost or in a temporary directory. */
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs, { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Hono } from 'hono';
import { putEl } from '../src/shared/ops';
import { ZipFile } from '../src/server/zip';
import { eachBoard, inflate, unzip, ZIP_LIMITS } from '../src/client/zip';
import { deflateRawSync } from 'node:zlib';
import { portOf } from './ports';

// A child used by the lock test only: no HTTP listener or board database is needed.
if (process.argv[2] === '--claim') {
  const { claimData } = await import('../src/server/instance');
  try {
    const lock = claimData();
    process.on('exit', () => lock.close());
    process.on('SIGTERM', () => process.exit(0));
    process.stdin.resume();
    console.log('locked');
  } catch {
    process.exit(1);
  }
} else {
  const data = mkdtempSync(path.join(tmpdir(), 'hb-limits-'));
  Object.assign(process.env, {
    DATA_DIR: data,
    SETUP_TOKEN: 'test-setup',
    BASE_URL: '',
    DEMO: 'on',
    MAX_BOARD_MB: '0.05',
  });
  const { mountApi } = await import('../src/server/api');
  const { mountRest } = await import('../src/server/rest');
  const { mountMcp } = await import('../src/server/mcp');
  const { mountTalk } = await import('../src/server/talk');
  const { one, run, db } = await import('../src/server/db');
  const { sha, secretToken, hashPass } = await import('../src/server/auth');
  const { createBoard, purge } = await import('../src/server/boards');
  const { setHost, passOf } = await import('../src/server/door');
  const { room, shut } = await import('../src/server/rooms');
  const { FULL, postComment, TOOLS } = await import('../src/server/tools');
  const { metaMap } = await import('../src/shared/ops');
  const patchMeta = (d: Parameters<typeof metaMap>[0]) => metaMap(d).set('title', 'Written later');
  const app = new Hono();
  mountApi(app);
  mountMcp(app);
  mountRest(app);
  mountTalk(app);
  const failed: string[] = [];
  const check = async (name: string, f: () => void | Promise<void>) => {
    try {
      await f();
      console.log('  ok  ' + name);
    } catch (e) {
      failed.push(name);
      console.error('  BAD ' + name + '\n' + (e as Error).stack);
    }
  };
  const ask = async (method: string, url: string, b?: unknown, cookie = '', token = '') => {
    const r = await app.request(url, {
      method,
      headers: { cookie, ...(token ? { authorization: 'Bearer ' + token } : {}), 'content-type': 'application/json' },
      body: b === undefined ? undefined : JSON.stringify(b),
    });
    return { s: r.status, j: (await r.json()) as any, cookie: r.headers.get('set-cookie')?.split(';')[0] ?? '' };
  };
  const own = (
    await ask('POST', '/api/setup', {
      token: 'test-setup',
      name: 'Owner',
      email: 'owner@example.com',
      password: 'made-up-password-1',
    })
  ).cookie;
  assert.ok(own);
  const owner = one('SELECT id FROM users WHERE owner=1').id as string;
  const password = await hashPass('made-up-password-2');
  function account(id: string, email = id + '@example.com') {
    run('INSERT INTO users(id,email,name,pass,created) VALUES(?,?,?,?,?)', id, email, id, password, Date.now());
    const cookie = secretToken();
    run(
      'INSERT INTO sessions(hash,user_id,expires,fresh) VALUES(?,?,?,?)',
      sha(cookie),
      id,
      Date.now() + 600e3,
      Date.now(),
    );
    return 'kb_session=' + cookie;
  }
  const member = account('member01');
  const board = createBoard(owner, 'Test board');
  run("INSERT INTO members(board_id,user_id,role) VALUES(?,?,'edit')", board, 'member01');
  const auth = (uid = owner) => {
    const token = secretToken(),
      id = secretToken(8);
    run(
      "INSERT INTO tokens(id,kind,user_id,name,hash,level,created) VALUES(?,'pat',?,'Test',?,'write',?)",
      id,
      uid,
      sha(token),
      Date.now(),
    );
    return { id, token };
  };
  const toolsToken = auth();
  /** The reader itself signals that the handler has reached its asynchronous body read. No timer decides whether a permission check ran. */
  function pending(method: string, url: string, value: unknown, cookie = '', token = '') {
    const bytes = new TextEncoder().encode(JSON.stringify(value));
    let finish!: () => void, reading!: () => void;
    const gate = new Promise<void>((r) => {
      finish = r;
    });
    const read = new Promise<void>((r) => {
      reading = r;
    });
    const stream = new ReadableStream(
      {
        async pull(c) {
          reading();
          await gate;
          c.enqueue(bytes);
          c.close();
        },
      },
      { highWaterMark: 0 },
    );
    const response = app.request(url, {
      method,
      headers: {
        cookie,
        'content-type': 'application/json',
        'content-length': String(bytes.length),
        ...(token ? { authorization: 'Bearer ' + token } : {}),
      },
      body: stream,
      duplex: 'half',
    } as RequestInit);
    return { read, finish, response };
  }
  await check('a removed co-host cannot finish any pending meeting or sharing write', async () => {
    for (const [method, suffix, b] of [
      ['PATCH', '', { title: 'After removal' }],
      ['POST', '/host', { id: 'member01', on: true }],
      ['POST', '/door', { on: true }],
      ['POST', '/links', { role: 'view', on: true }],
      ['POST', '/vote/start', { per: 3 }],
    ] as const) {
      setHost(board, 'member01', 'Member');
      const p = pending(method, '/api/boards/' + board + suffix, b, member);
      await p.read;
      setHost(board, 'member01', null);
      p.finish();
      const r = await p.response;
      assert.equal(r.status, 403, suffix);
      assert.equal(one('SELECT count(*) n FROM hosts WHERE board_id=?', board).n, 0);
    }
    assert.equal(room(board).meta().title, 'Test board');
    assert.equal(room(board).meta().vote, undefined);
  });
  await check('a co-host is checked again after hashing a new link password', async () => {
    setHost(board, 'member01', 'Member');
    const p = ask('POST', `/api/boards/${board}/pass`, { password: 'made-up-link-password' }, member);
    await new Promise<void>((r) => setImmediate(r));
    setHost(board, 'member01', null);
    const r = await p;
    assert.equal(r.s, 403);
    assert.equal(passOf(board), null);
  });
  await check('a pending write sees session expiry and current comment access', async () => {
    const p = pending('POST', `/api/boards/${board}/comments`, { text: 'Not saved' }, member);
    await p.read;
    run('DELETE FROM members WHERE board_id=? AND user_id=?', board, 'member01');
    p.finish();
    assert.equal((await p.response).status, 403);
    const ck = account('expires1');
    const q = pending('POST', '/api/account', { name: 'Not saved' }, ck);
    await q.read;
    run('UPDATE sessions SET expires=? WHERE user_id=?', Date.now() - 1, 'expires1');
    q.finish();
    assert.equal((await q.response).status, 401);
    assert.equal(one('SELECT name FROM users WHERE id=?', 'expires1').name, 'expires1');
  });
  await check('a board that cannot be written down does not go to the bin with its changes', async () => {
    const id = createBoard(owner, 'Not saved');
    const r = room(id);
    r.doc.transact(() => patchMeta(r.doc), 'server');
    db.exec("CREATE TRIGGER full_disk BEFORE UPDATE OF doc ON boards BEGIN SELECT RAISE(ABORT,'disk'); END");
    const err = console.error;
    console.error = () => {};
    const no = await ask('DELETE', '/api/boards/' + id, undefined, own);
    console.error = err;
    db.exec('DROP TRIGGER full_disk');
    assert.equal(no.s, 503);
    assert.equal(no.j.error, 'not_saved');
    assert.equal(one('SELECT deleted FROM boards WHERE id=?', id).deleted, null);
    assert.equal(room(id), r);
    assert.equal((await ask('DELETE', '/api/boards/' + id, undefined, own)).s, 200);
    assert.equal((await ask('POST', '/api/boards/' + id + '/untrash', {}, own)).s, 200);
    assert.equal(room(id).meta().title, 'Written later');
  });
  await check('REST reopens the token after reading, preserving token and not_found errors', async () => {
    for (const expire of [false, true]) {
      const t = auth();
      const p = pending(
        'POST',
        `/api/v1/boards/${board}/elements`,
        { elements: [{ type: 'sticky', text: 'Not saved' }] },
        '',
        t.token,
      );
      await p.read;
      if (expire) run('UPDATE tokens SET expires=? WHERE id=?', Date.now() - 1, t.id);
      else run('DELETE FROM tokens WHERE id=?', t.id);
      p.finish();
      const r = await p.response;
      assert.equal(r.status, 401);
      assert.equal(((await r.json()) as any).error, 'token');
    }
    const t = auth('member01');
    run("INSERT INTO members(board_id,user_id,role) VALUES(?,?,'edit')", board, 'member01');
    run('UPDATE boards SET agents=1 WHERE id=?', board); // the token of a member works only with the owner's yes (who-can.ts)
    const p = pending('PUT', `/api/v1/boards/${board}/sync`, { source: 'test', elements: [] }, '', t.token);
    await p.read;
    run('DELETE FROM members WHERE board_id=? AND user_id=?', board, 'member01');
    p.finish();
    assert.equal((await p.response).status, 404);
    assert.equal(room(board).els().size, 0);
  });
  await check('agent callbacks refuse revoked tokens even after transport authentication', async () => {
    const t = auth();
    const { actorOf } = await import('../src/server/mcp');
    const { perform } = await import('../src/server/tools');
    const a = actorOf(t.token)!;
    run('DELETE FROM tokens WHERE id=?', t.id);
    await assert.rejects(
      perform(
        a,
        TOOLS.find((t) => t.name === 'create_board')!,
        { title: 'Not saved' },
      ),
      /user ended this session/,
    );
  });
  await check('outsiders keep their original first error, even with a malformed body', async () => {
    const r = await app.request(`/api/boards/${board}/host`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{broken',
    });
    assert.equal(r.status, 401);
    assert.equal(((await r.json()) as any).error, 'login');
  });
  await check(
    'comments share the board budget through the web, tools and direct agent replies; deletion still works',
    async () => {
      const id = createBoard(owner, 'Full');
      const r = room(id),
        thread = postComment(r, { id: owner, name: 'Owner' }, { text: 'Before filling' });
      // Valid content, comfortably over this test server's 50 KB board budget.
      r.doc.transact(() => {
        for (let i = 0; i < 80; i++)
          putEl(r.doc, {
            id: 'note' + i,
            t: 'sticky',
            x: i * 20,
            y: 0,
            w: 200,
            h: 200,
            z: i + 1,
            text: 'test content '.repeat(200),
          });
      }, 'server');
      r.save();
      assert.ok(r.full());
      assert.throws(
        () => postComment(r, { id: owner, name: 'Agent', agent: true }, { thread: thread.id, text: 'No room' }),
        { message: FULL },
      );
      const web = await ask('POST', `/api/boards/${id}/comments`, { text: 'No room' }, own);
      assert.deepEqual([web.s, web.j.error], [400, FULL]);
      const tool = await ask('POST', '/api/v1/tools/comment', { board_id: id, text: 'No room' }, '', toolsToken.token);
      assert.deepEqual([tool.s, tool.j.message], [400, FULL]);
      const edit = await ask(
        'PATCH',
        `/api/boards/${id}/comments/${thread.id}/${thread.msgs[0].id}`,
        { text: 'longer '.repeat(200) },
        own,
      );
      assert.deepEqual([edit.s, edit.j.error], [400, FULL]);
      assert.equal((await ask('DELETE', `/api/boards/${id}/comments/${thread.id}`, undefined, own)).s, 200);
      purge(id);
    },
  );
  await check('synchronous comments cannot grow past the budget between scheduled saves', () => {
    const id = createBoard(owner, 'Comment budget'),
      r = room(id);
    let accepted = 0;
    for (; accepted < 100; accepted++) {
      try {
        postComment(r, { id: owner, name: 'Owner' }, { text: 'a'.repeat(4000) });
      } catch (e) {
        assert.equal((e as Error).message, FULL);
        break;
      }
    }
    assert.ok(accepted > 0 && accepted < 20, String(accepted));
    purge(id);
  });
  await check('comments also respect disk space without changing the document', () => {
    const r = room(board),
      before = r.doc.getMap('threads').size;
    const actual = fs.statfsSync;
    fs.statfsSync = ((...args: Parameters<typeof actual>) => ({ ...actual(...args), bavail: 0 })) as typeof actual;
    syncBuiltinESMExports();
    try {
      assert.throws(() => postComment(r, { id: owner, name: 'Owner' }, { text: 'No disk' }), { message: FULL });
    } finally {
      fs.statfsSync = actual;
      syncBuiltinESMExports();
    }
    assert.equal(r.doc.getMap('threads').size, before);
  });
  await check('the last demo place is shared by new boards, templates, imports, copies and agent tools', async () => {
    const ck = account('demo0001', 'demo-test@demo.invalid');
    for (let i = 0; i < 11; i++) createBoard('demo0001', 'Demo ' + i);
    run("INSERT INTO members(board_id,user_id,role) VALUES(?,?,'edit')", board, 'demo0001');
    const t = auth('demo0001');
    const el = { id: 'note0001', t: 'sticky', x: 0, y: 0, w: 200, h: 200, z: 1, text: 'Import' };
    const pendingWrites = [
      pending('POST', '/api/boards', { title: 'Empty' }, ck),
      pending('POST', '/api/boards', { title: 'Template', template: 'kano' }, ck),
      pending('POST', '/api/boards', { title: 'Import', els: [el] }, ck),
      pending('POST', `/api/boards/${board}/copy`, { title: 'Copy' }, ck),
      pending('POST', '/api/v1/tools/create_board', { title: 'Agent', language: 'en' }, '', t.token),
    ];
    await Promise.all(pendingWrites.map((p) => p.read));
    for (const p of pendingWrites) p.finish();
    const replies = await Promise.all(pendingWrites.map((p) => p.response));
    assert.equal(replies.filter((r) => r.ok).length, 1);
    assert.equal(one('SELECT count(*) n FROM boards WHERE owner_id=?', 'demo0001').n, 12);
    assert.throws(() => createBoard('demo0001', 'Direct'), /demo_limit/);
  });
  const boardsIn = async (f: File) => {
    const l = [];
    for await (const b of eachBoard(f)) l.push(b);
    return l;
  };
  function zipFile(entries: [string, Buffer][]) {
    const file = path.join(data, 'test.zip'),
      z = new ZipFile(file);
    for (const [name, bytes] of entries) assert.ok(z.add(name, bytes));
    z.end();
    const b = readFileSync(file);
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
  }
  await check(
    'ZIP imports real server archives, including a 70 MB board and a local backup entry above 70 MB',
    async () => {
      const small = Buffer.from('{"title":"Small","els":[]}');
      const board = Buffer.alloc(70e6 + 100, ' ');
      small.copy(board);
      const buf = zipFile([
        ['boards/one.handyboard.json', board],
        ['boards/two.json', small],
        ['other.txt', small],
      ]);
      const result = await boardsIn(new File([buf], 'backup.zip'));
      assert.equal(result.length, 2);
      assert.equal(result[0].title, 'Small');
      assert.equal((await unzip(buf)).length, 3);
    },
  );
  await check(
    'ZIP rejects entry counts, single and total sizes, damaged checksums and false sizes in both decoders',
    async () => {
      const content = Buffer.from('{"els":[],"title":"Test"}');
      const make = () =>
        zipFile([
          ['one.json', content],
          ['two.json', content],
        ]);
      const count = make(),
        cv = new DataView(count);
      cv.setUint16(count.byteLength - 12, 65001, true);
      cv.setUint16(count.byteLength - 14, 65001, true);
      await assert.rejects(unzip(count));
      const big = make(),
        bv = new DataView(big),
        at = bv.getUint32(big.byteLength - 6, true);
      bv.setUint32(at + 24, ZIP_LIMITS.entry + 1, true);
      await assert.rejects(unzip(big));
      const total = ZIP_LIMITS.total;
      try {
        ZIP_LIMITS.total = content.length + 1;
        await assert.rejects(unzip(make()));
      } finally {
        ZIP_LIMITS.total = total;
      }
      const native = globalThis.DecompressionStream;
      try {
        for (const fallback of [false, true]) {
          if (fallback)
            globalThis.DecompressionStream = function () {
              throw new Error('unsupported');
            } as any;
          for (const field of [16, 24]) {
            const bad = make(),
              v = new DataView(bad),
              p = v.getUint32(bad.byteLength - 6, true);
            v.setUint32(p + field, v.getUint32(p + field, true) - 1, true);
            await assert.rejects(unzip(bad));
            await assert.rejects(boardsIn(new File([bad], 'bad.zip')));
          }
        }
      } finally {
        globalThis.DecompressionStream = native;
      }
      assert.throws(() => inflate(deflateRawSync(content), ZIP_LIMITS.entry + 1));
    },
  );
  await check('a copy of all boards is read one board at a time, and only the part that is needed', async () => {
    const f = new File(
      [
        zipFile([
          ['a.json', Buffer.from('{"title":"A","els":[]}')],
          ['b.json', Buffer.from('{"title":"B","els":[]}')],
        ]),
      ],
      'all.zip',
    );
    f.arrayBuffer = () => Promise.reject(new Error('the whole file was read'));
    const it = eachBoard(f);
    assert.equal((await it.next()).value?.title, 'A');
    assert.equal((await it.next()).value?.title, 'B');
    assert.ok((await it.next()).done);
    // what the program can write (up to 0xf0000000 bytes) may also be read
    assert.ok(ZIP_LIMITS.input > 0xf0000000);
  });
  await check('non-JSON entries are skipped before decompression, and oversized streams are cancelled', async () => {
    const buf = zipFile([['ignored.bin', Buffer.from('not JSON')]]);
    const native = globalThis.DecompressionStream;
    let calls = 0,
      cancelled = false;
    globalThis.DecompressionStream = function () {
      calls++;
      return {
        readable: new ReadableStream({
          start(c) {
            c.enqueue(new Uint8Array(100));
          },
          cancel() {
            cancelled = true;
          },
        }),
        writable: new WritableStream(),
      };
    } as any;
    try {
      assert.deepEqual(await boardsIn(new File([buf], 'boards.zip')), []);
      assert.equal(calls, 0);
      await assert.rejects(unzip(zipFile([['one.json', Buffer.from('{}')]])));
      assert.ok(cancelled);
    } finally {
      globalThis.DecompressionStream = native;
    }
  });
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const processes = new Set<ChildProcess>();
  function start(dir: string, n: number, command: string[] = []) {
    const p = spawn(process.execPath, ['--no-warnings', 'dist/server.mjs', ...command], {
      env: {
        ...process.env,
        DATA_DIR: dir,
        PORT: String(portOf(import.meta.url, n)),
        HOST: '127.0.0.1',
        BASE_URL: '',
        DEMO: 'off',
      },
    });
    processes.add(p);
    let output = '';
    p.stdout.on('data', (b) => {
      output += b;
    });
    p.stderr.on('data', (b) => {
      output += b;
    });
    const ended = new Promise<number | null>((r, reject) => {
      p.once('exit', (code) => {
        processes.delete(p);
        r(code);
      });
      p.once('error', reject);
    });
    return { p, output: () => output, ended };
  }
  const alive = async (p: ReturnType<typeof start>, n: number) => {
    for (let i = 0; i < 100; i++) {
      if (p.p.exitCode !== null) throw new Error(p.output());
      try {
        if ((await fetch(`http://127.0.0.1:${portOf(import.meta.url, n)}/api/health`)).ok) return;
      } catch {
        /* not listening yet */
      }
      await sleep(100);
    }
    throw new Error('Server did not start: ' + p.output());
  };
  await check(
    'the SQLite lock waits for its holder, releases after SIGKILL, and permits independent folders',
    async () => {
      const secondData = mkdtempSync(path.join(tmpdir(), 'hb-other-'));
      const claim = (dir = data) => {
        const p = spawn(process.execPath, ['--no-warnings', '--import', 'tsx', 'tests/limits.ts', '--claim'], {
          env: { ...process.env, DATA_DIR: dir },
        });
        processes.add(p);
        let output = '';
        p.stdout.on('data', (b) => {
          output += b;
        });
        p.stderr.on('data', (b) => {
          output += b;
        });
        const ended = new Promise<number | null>((r) =>
          p.once('exit', (code) => {
            processes.delete(p);
            r(code);
          }),
        );
        const ready = async () => {
          for (let i = 0; i < 100; i++) {
            if (output.includes('locked')) return;
            if (p.exitCode !== null) throw new Error('Lock child exited: ' + output);
            await sleep(50);
          }
          throw new Error('Lock child did not answer: ' + output);
        };
        return { p, ready, ended };
      };
      const first = claim();
      try {
        await first.ready();
        const since = Date.now(),
          busy = claim();
        assert.equal(await busy.ended, 1);
        assert.ok(Date.now() - since >= 4500, 'a restarting server waits a few seconds');
        const independent = claim(secondData);
        await independent.ready();
        independent.p.kill();
        await independent.ended;
        first.p.kill('SIGKILL');
        await first.ended;
        const after = claim();
        await after.ready();
        const waiting = claim();
        await sleep(300);
        after.p.kill();
        await after.ended;
        await waiting.ready();
        waiting.p.kill();
        await waiting.ended;
      } finally {
        for (const p of processes) p.kill();
        rmSync(secondData, { recursive: true, force: true });
      }
    },
  );
  await check(
    'one live server owns DATA_DIR; commands still work; SIGKILL and a graceful restart release the lock',
    async () => {
      const first = start(data, 0);
      try {
        await alive(first, 0);
        const second = start(data, 1);
        const code = await second.ended;
        assert.equal(code, 1, second.output());
        assert.match(second.output(), /Cannot lock DATA_DIR/);
        assert.doesNotMatch(second.output(), /listens on/);
        const command = start(data, 2, ['reset-link', 'owner@example.com']);
        assert.equal(await command.ended, 0);
        // The running server's data database is still available to maintenance commands.
        first.p.kill('SIGKILL');
        await first.ended;
        const next = start(data, 0);
        await alive(next, 0);
        next.p.kill('SIGTERM');
        const after = start(data, 1);
        await alive(after, 1);
        assert.equal(await next.ended, 0);
        after.p.kill();
        assert.equal(await after.ended, 0);
        assert.ok(fs.existsSync(path.join(data, '.server-lock.db')));
      } finally {
        for (const p of processes) p.kill();
      }
    },
  );
  for (const p of processes) p.kill();
  shut();
  db.close();
  rmSync(data, { recursive: true, force: true });
  console.log(failed.length ? `${failed.length} failed: ${failed.join(', ')}` : 'All limits checks passed.');
  // rooms keep a timer that looks into the closed database
  process.exit(failed.length ? 1 : 0);
}
