// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/**
 * By hand, never in the suite: a permanent address with a real Cloudflare account, through the window of the program, the way an owner does it. It changes where the address leads.
 *   ADDRESS=board.example.com CERT=/path/to/cert.pem npx tsx tests/live-domain.ts     (CERT: a consent given before; without it the page of Cloudflare opens and waits for you)
 * The tunnel it makes stays in the account; its name is printed at the end.
 */
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
const at = process.env.ADDRESS;
if (!at) {
  console.log('Say ADDRESS=board.example.com');
  process.exit(1);
}
const data = mkdtempSync(path.join(tmpdir(), 'hbd-')),
  PORT = 4497,
  B = `http://127.0.0.1:${PORT}`,
  sleep = (ms: number) => new Promise((r) => setTimeout(r, ms)),
  t0 = Date.now(),
  say = (...x: unknown[]) => console.log(((Date.now() - t0) / 1000).toFixed(1) + ' s', ...x),
  pic = (p: any, n: string) =>
    process.env.SHOTS ? p.screenshot({ path: path.join(process.env.SHOTS, n + '.png') }) : null;
const cert = path.join(data, 'cloudflare/.cloudflared/cert.pem');
const srv = spawn(process.execPath, ['--no-warnings', 'dist/server.mjs', '--local', '--no-open'], {
  env: { ...process.env, DATA_DIR: data, PORT: String(PORT), HOST: '', BASE_URL: '', LANG: 'pl_PL.UTF-8' },
  stdio: 'ignore',
});
for (let i = 0; i < 200 && !existsSync(path.join(data, 'local.json')); i++) await sleep(100);
await sleep(500);
if (process.env.CERT) {
  mkdirSync(path.dirname(cert), { recursive: true, mode: 0o700 });
  copyFileSync(process.env.CERT, cert);
}
const b = await chromium.launch({ executablePath: process.env.CHROME });
let good = false;
try {
  const p = await (await b.newContext({ locale: 'pl-PL', viewport: { width: 1280, height: 900 } })).newPage();
  await p.goto(`${B}/local#${JSON.parse(readFileSync(path.join(data, 'local.json'), 'utf8')).token}`);
  const api = (u: string, x?: object) =>
    p.evaluate(
      ([u, x]: any) =>
        fetch(
          u,
          x ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(x) } : {},
        ).then((r) => r.json()),
      [u, x],
    );
  await p.click('.hpill');
  await p.click('details.mydom > summary');
  await pic(p, 'domain-1');
  await p.fill('[aria-label="Adres w Twojej domenie"]', at);
  await p.click('text=Połącz z Cloudflare');
  await pic(p, 'domain-2');
  await p.click('button:has-text("Włącz tunel")');
  let s: any,
    took = false;
  const end = Date.now() + 15 * 60e3;
  do {
    await sleep(500);
    s = await api('/api/local');
    if (s.joining?.step === 'taken' && !took) {
      took = true;
      say('the address leads elsewhere, taking it over');
      await p.waitForSelector('text=Przejmij adres');
      await pic(p, 'domain-3');
      await p.click('button:has-text("Przejmij adres")');
      await p.click('button:text-is("Przejmij")');
    }
    if (s.joining?.step === 'failed') throw new Error('failed: ' + s.joining.error);
  } while (s.tunnelState !== 'ready' && Date.now() < end);
  say('state', s.tunnelState, s.tunnel, s.tunnelError ?? '');
  await sleep(1800);
  await pic(p, 'domain-4');
  if (s.tunnelState !== 'ready') throw new Error('not ready');
  say('the consent is deleted:', !existsSync(cert));
  const id = (await api('/api/boards'))[0].id;
  await api(`/api/boards/${id}/links`, { role: 'edit', on: true });
  const k = (await api(`/api/boards/${id}/share`)).links[0].token;
  const g = await (await b.newContext({ locale: 'pl-PL' })).newPage(),
    t1 = Date.now();
  g.on('response', (r) => {
    if (r.status() >= 400) say('  ', r.status(), new URL(r.url()).pathname.replace(id, 'ID'));
  });
  const r0 = await g.goto(`https://${at}/b/${id}#k=${k}`);
  say('page', r0?.status(), 'link', typeof k);
  await sleep(2500);
  await pic(g, 'domain-5');
  await g.fill('.gate form input', 'Ola');
  await g.keyboard.press('Enter');
  await g.waitForSelector('[aria-label="Menu tablicy"]', { timeout: 20000 });
  say('a guest is on the board after', ((Date.now() - t1) / 1000).toFixed(1), 's');
  good = true;
} catch (e) {
  say('NOT GOOD', (e as Error).message.split('\n')[0]);
}
try {
  const { DatabaseSync } = await import('node:sqlite');
  const { readdirSync } = await import('node:fs');
  const f = readdirSync(data).find((x) => /\.(db|sqlite)$/.test(x));
  if (f)
    say(
      'tunnel',
      JSON.stringify(
        new DatabaseSync(path.join(data, f), { readOnly: true })
          .prepare("SELECT * FROM settings WHERE key='local-domain' OR key LIKE '%local-domain'")
          .all(),
      ),
    );
} catch (e) {
  say('the name of the tunnel is in the account', (e as Error).message);
}
await b.close();
srv.kill();
await sleep(1000);
rmSync(data, { recursive: true, force: true });
process.exit(good ? 0 : 1);
