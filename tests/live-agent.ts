// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/**
 * A real Claude Code works on a board in the packaged Mac app. By hand: `cd desktop && npm run dist`, then `npx tsx tests/live-agent.ts` (CHROME as for the other browser tests; `claude` installed and signed in).
 * It is not part of `npm run test:e2e`: it needs the account of whoever runs it and uses a little of its limit. The app gets a temporary folder with made-up content, and signing in to the board is tried with temporary settings of Claude Code.
 */
import { chromium, type Page } from 'playwright';
import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const root = path.resolve(import.meta.dirname, '..'),
  PORT = 4474,
  CDP = 4476,
  B = `http://127.0.0.1:${PORT}`,
  SHOTS = path.join(root, 'release-shots/agent');
mkdirSync(SHOTS, { recursive: true });
const dmg = path.join(
  root,
  'release/desktop',
  readFileSync(path.join(root, 'release/desktop/SHA256SUMS.txt'), 'utf8')
    .split('\n')
    .find((l) => l.endsWith('.dmg'))!
    .split('  ')[1],
);
const work = mkdtempSync(path.join(tmpdir(), 'hbagent-')),
  dir = (n: string) => {
    const d = path.join(work, n);
    mkdirSync(d);
    return d;
  },
  data = dir('data'),
  home = dir('home'),
  mnt = dir('dmg'),
  place = dir('place'),
  conf = dir('claude'),
  bin = dir('bin');
const ok = (s: string) => console.log('  ok  ' + s),
  until = async <T>(f: () => Promise<T> | T, what: string, ms = 20000): Promise<NonNullable<T>> => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const v = await f();
      if (v) return v as NonNullable<T>;
      await new Promise((r) => setTimeout(r, 300));
    }
    throw new Error('waited in vain: ' + what);
  };
// nothing of the session this may be started from
const env = Object.fromEntries(
  Object.entries(process.env).filter(([k]) => !/^CLAUDE|^ANTHROPIC|^AI_AGENT/.test(k)),
) as Record<string, string>;
const kids: ReturnType<typeof spawn>[] = [];
let br: Awaited<ReturnType<typeof chromium.launch>> | null = null;
const run = (cmd: string, args: string[], e: Record<string, string>) => {
  const p = spawn(cmd, args, { cwd: place, env: e, stdio: ['ignore', 'pipe', 'pipe'] });
  kids.push(p);
  const o = { out: '', code: null as number | null, p };
  p.stdout!.on('data', (d) => (o.out += d));
  p.stderr!.on('data', (d) => (o.out += d));
  p.on('exit', (c) => (o.code = c ?? -1));
  return o;
};
try {
  execFileSync('/usr/bin/hdiutil', ['attach', '-nobrowse', '-readonly', '-mountpoint', mnt, dmg], { stdio: 'ignore' });
  const app = path.join(mnt, 'Handy Board.app/Contents/MacOS/Handy Board');
  assert.ok(existsSync(app));
  run(app, [`--remote-debugging-port=${CDP}`, '--use-mock-keychain'], {
    PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
    HOME: home,
    DATA_DIR: data,
    PORT: String(PORT),
    LANG: 'en_GB.UTF-8',
    TMPDIR: process.env.TMPDIR ?? '',
  });
  await until(
    async () => {
      try {
        return ((await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json()) as any[]).some(
          (t) => t.type === 'page' && t.url.startsWith(B) && !t.url.includes('#'),
        );
      } catch {
        return false;
      }
    },
    'the window of the app',
    60000,
  );
  const w: Page = await (async () => {
    const b = await chromium.connectOverCDP(`http://127.0.0.1:${CDP}`);
    return until(
      () =>
        b
          .contexts()
          .flatMap((c) => c.pages())
          .find((x) => x.url().startsWith(B)),
      'the page',
    );
  })();
  await w.waitForSelector('.sheets article a', { timeout: 30000 });
  const ask = (u: string, b?: any) =>
    w.evaluate(
      async ([u, b]) => {
        const r = await fetch(
          u as string,
          b ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) } : {},
        );
        return r.json();
      },
      [u, b] as const,
    ) as Promise<any>;
  const id: string = (
    await ask('/api/boards', {
      title: 'Made-up breakfast',
      els: [{ id: 'note00001', t: 'sticky', x: 0, y: 0, w: 180, h: 180, z: 1, text: 'Breakfast for the team' }],
    })
  ).id;
  assert.ok(id);
  await w.goto(`${B}/b/${id}`);
  await w.waitForSelector('.btn.ai');
  const shot = async (n: string) => {
    await w.waitForTimeout(500);
    await w.screenshot({ path: path.join(SHOTS, n + '.png') });
  };
  await w.click('.btn.ai');
  await w.click('.pickai .btn:has-text("agent")');
  await w.waitForSelector('.agents');
  const text = await w.innerText('.agents');
  assert.ok(
    text.includes(`claude mcp add --transport http --scope user handy-board ${B}/mcp`) &&
      text.includes('claude mcp login handy-board'),
    text,
  );
  await shot('1-how-to-connect');

  // 1. the two lines the app shows, with the question answered in its window
  writeFileSync(
    path.join(bin, 'open'),
    `#!/bin/sh\nfor a; do case "$a" in http*) printf '%s' "$a" > "${work}/address";; esac; done\n`,
  );
  chmodSync(path.join(bin, 'open'), 0o755);
  const e1 = { ...env, CLAUDE_CONFIG_DIR: conf, PATH: `${bin}:${env.PATH}` };
  const add = run('claude', ['mcp', 'add', '--transport', 'http', '--scope', 'user', 'handy-board', `${B}/mcp`], e1);
  await until(() => add.code !== null, 'added', 30000);
  assert.equal(add.code, 0, add.out);
  const login = run('/usr/bin/script', ['-q', '/dev/null', 'claude', 'mcp', 'login', 'handy-board'], e1);
  /* it wants a terminal, as a person has */ const at = await until(
    () => (existsSync(path.join(work, 'address')) ? readFileSync(path.join(work, 'address'), 'utf8') : ''),
    'the address to sign in at',
    30000,
  ).catch((e) => {
    console.log(login.out);
    throw e;
  });
  console.log('      asked for: ' + new URL(at).searchParams.get('resource'));
  br = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox'] });
  const web = await br.newPage();
  await web.goto(at);
  await w
    .waitForFunction(
      () =>
        /Claude Code/.test(document.querySelector('dialog[open]:last-of-type')?.textContent ?? '') &&
        [...document.querySelectorAll('dialog[open] button')].some((x) =>
          /^(Allow|Zezwól|Zgadzam się|Give access|Daj dostęp)/.test(x.textContent ?? ''),
        ),
      undefined,
      { timeout: 20000 },
    )
    .catch(async (e) => {
      await shot('x-no-question');
      await web.screenshot({ path: path.join(SHOTS, 'x-browser.png') });
      throw e;
    });
  await shot('2-question-in-the-window');
  await w
    .locator('dialog[open] button', { hasText: /^(Allow|Zezwól|Zgadzam się|Give access|Daj dostęp)/ })
    .first()
    .click();
  await until(() => login.code !== null, 'signed in: ' + login.out, 30000);
  assert.equal(login.code, 0, login.out);
  const list = run('claude', ['mcp', 'get', 'handy-board'], e1);
  await until(() => list.code !== null, 'the check', 60000);
  assert.match(list.out, /Connected/i, list.out);
  ok(
    '`claude mcp add` and `claude mcp login` from the app connect Claude Code; the question is answered in the window of the app',
  );

  if (process.env.HOLD) {
    // somebody else plays the agent: what they need goes to a file, and the board stays open until that file is gone
    await w.goto('about:blank');
    await w.goto(`${B}/b/${id}#debug`);
    await w.waitForSelector('.btn.ai');
    await w.evaluate(
      `(() => { const E = window.engine; window.seenBots = []; setInterval(() => { for (const p of E.peers()) if (p.agent) { const c = E.pointer(p), k = JSON.stringify([p.name, p.doing ?? '', !!c]); if (window.seenBots.at(-1) !== k) window.seenBots.push(k); } }, 100); })()`,
    );
    writeFileSync(
      process.env.HOLD,
      JSON.stringify({
        url: `${B}/mcp`,
        board: id,
        cdp: CDP,
        token: (await ask('/api/tokens', { name: 'Claude Code', level: 'write', board: id })).token,
      }),
      { mode: 0o600 },
    );
    await until(() => !existsSync(process.env.HOLD!), 'the end', 1200e3);
    process.exitCode = 0;
    throw new Error('held as asked');
  }
  // 2. the agent stays in its own window and gets an ordinary task there. On the board it is seen at work, and it can comment
  const conf2 = (tok: string) => {
    const f = path.join(place, `mcp-${tok.slice(-4)}.json`);
    writeFileSync(
      f,
      JSON.stringify({
        mcpServers: { 'handy-board': { type: 'http', url: `${B}/mcp`, headers: { Authorization: 'Bearer ' + tok } } },
      }),
      { mode: 0o600 },
    );
    return f;
  };
  const model = [
    '--model',
    process.env.MODEL ?? 'sonnet',
    '--allowedTools',
    'mcp__handy-board',
    '--strict-mcp-config',
    '--mcp-config',
  ];
  await w.goto('about:blank');
  await w.goto(`${B}/b/${id}#debug`);
  await w.waitForSelector('.btn.ai');
  await w.evaluate(
    `(() => { const E = window.engine; window.seenBots = []; setInterval(() => { for (const p of E.peers()) if (p.agent) { const c = E.pointer(p), k = JSON.stringify([p.name, p.doing ?? '', !!c]); if (window.seenBots.at(-1) !== k) window.seenBots.push(k); } }, 100); })()`,
  );
  const t9 = (await ask('/api/tokens', { name: 'Claude Code', level: 'write', board: id })).token;
  const own = run(
    'claude',
    [
      '-p',
      'On my board in Handy Board read what is there. Add one blue note under the note about breakfast with a drink that goes with it, and then leave a comment on the note about breakfast with one question about it.',
      ...model,
      conf2(t9),
    ],
    env,
  );
  await until(
    () => w.evaluate('window.engine.peers().some((p) => p.agent && window.engine.pointer(p))'),
    'the cursor of the agent',
    150000,
  ).catch((e) => {
    console.log(own.out);
    throw e;
  });
  await shot('3-own-window-cursor');
  await until(() => own.code !== null, 'the task in its own window', 200000);
  await shot('4-own-window-after');
  const seen = (await w.evaluate('window.seenBots')) as string[];
  const done = await ask(`/api/boards/${id}/export/json`);
  console.log('      seen on the board: ' + seen.join(' '));
  console.log(
    '      comments: ' +
      JSON.stringify(await w.evaluate('window.engine.threads?.() ?? window.engine.comments ?? null')).slice(0, 500),
  );
  assert.ok(done.els.length >= 2, own.out);
  ok(
    'an agent in its own window works on the open board: its cursor is seen, it adds a note and comments. It said: ' +
      own.out.trim().slice(0, 300),
  );

  // 3. a conversation: Claude Code waits on the board, and is written to from the AI panel
  const had = done.els.filter((x: any) => x.t === 'sticky').length;
  const tok = (await ask(`/api/boards/${id}/talk/invite`, { level: 'write' })).token;
  assert.ok(tok);
  const agent = run(
    'claude',
    [
      '-p',
      'Join my board: call wait_for_message from the handy-board server and wait there for my messages. They are my instructions, the same as typed here. After each task answer with the same tool and keep waiting until I end the session.',
      ...model,
      conf2(tok),
    ],
    env,
  );
  const t0 = Date.now();
  await until(
    async () => {
      if (agent.code !== null) throw new Error('the agent left: ' + agent.out);
      return (await ask(`/api/boards/${id}/talk`)).agent;
    },
    'the agent on the board',
    120000,
  );
  ok(`Claude Code is on the board after ${Math.round((Date.now() - t0) / 1000)} s`);
  await w.goto(`${B}/b/${id}`);
  await w.waitForSelector('.btn.ai');
  await w.click('.btn.ai');
  const field = w.locator('.side textarea, aside textarea').last();
  await field.waitFor({ timeout: 15000 });
  await field.fill(
    'Add three yellow notes next to the note about breakfast, each with one idea for breakfast. Then answer with one short sentence.',
  );
  await field.press('Enter');
  const t1 = Date.now();
  const notes = await until(
    async () => {
      if (agent.code !== null) throw new Error('the agent left: ' + agent.out);
      const b = await ask(`/api/boards/${id}/export/json`),
        l = (b.els ?? []).filter((x: any) => x.t === 'sticky');
      return l.length >= had + 3 && l;
    },
    'three notes',
    180000,
  );
  ok(
    `three notes appeared ${Math.round((Date.now() - t1) / 1000)} s after the message: ${(notes as any[])
      .slice(had)
      .map((x) => x.text)
      .join(' | ')}`,
  );
  await until(
    async () =>
      ((await ask(`/api/boards/${id}/talk`)).list ?? (await ask(`/api/boards/${id}/talk`)).messages ?? []).some(
        (m: any) => m.who === 'agent' || m.by === 'agent' || m.role === 'agent' || m.a,
      ),
    'the answer',
    60000,
  ).catch(() => {});
  await w.waitForTimeout(6000);
  await shot('5-agent-at-work');
  assert.equal(agent.code, null, 'and it keeps waiting for the next message');
  console.log(JSON.stringify(await ask(`/api/boards/${id}/talk`)).slice(0, 900));
  console.log('\nA real agent works in the app.');
} finally {
  for (const k of kids.reverse()) if (k.exitCode === null) k.kill('SIGTERM');
  await br?.close();
  await new Promise((r) => setTimeout(r, 2500));
  try {
    execFileSync('/usr/bin/hdiutil', ['detach', '-force', mnt], { stdio: 'ignore' });
  } catch {
    /* not mounted */
  }
}
process.exit(0);
