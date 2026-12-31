// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** By hand only: guests are moved from a real Pinggy tunnel to a real Cloudflare one. Opens this computer to the internet for a while, on an empty folder of its own. Needs cloudflared, ssh and up to 45 minutes. Run after `npm run build`: npx tsx tests/live-move.ts */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const PORT = 4491,
  B = `http://127.0.0.1:${PORT}`,
  data = mkdtempSync(path.join(tmpdir(), 'hblm-')),
  sleep = (ms: number) => new Promise((r) => setTimeout(r, ms)),
  t0 = Date.now(),
  say = (s: string) => console.log(`${((Date.now() - t0) / 1000).toFixed(0).padStart(5)} s  ${s}`);
const srv = spawn(process.execPath, ['--no-warnings', 'dist/server.mjs', '--local', '--no-open'], {
  env: { ...process.env, DATA_DIR: data, PORT: String(PORT), HOST: '', BASE_URL: '', LANG: 'pl_PL.UTF-8' },
  stdio: 'ignore',
});
for (let i = 0; i < 200 && !existsSync(path.join(data, 'local.json')); i++) await sleep(100);
const br = await chromium.launch({ executablePath: process.env.CHROME });
let good = false;
try {
  const p = await (await br.newContext({ locale: 'pl-PL' })).newPage();
  await p.goto(`${B}/local#${JSON.parse(readFileSync(path.join(data, 'local.json'), 'utf8')).token}`);
  await p.waitForSelector('.hpill');
  const api = (u: string, b?: any) =>
    p.evaluate(
      ([u, b]) =>
        fetch(
          u,
          b ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) } : {},
        ).then((r) => r.json()),
      [u, b] as const,
    ) as Promise<any>;
  await api('/api/local/tunnel', { on: true, tool: 'Pinggy' });
  let s: any;
  do {
    await sleep(500);
    s = await api('/api/local');
  } while (s.tunnelState !== 'ready' && Date.now() - t0 < 90e3);
  say(`first tunnel: ${s.tunnelBy} ${s.tunnelState}, on its way: ${s.follow}`);
  const id = (
    await api('/api/boards', {
      title: 'Próba',
      els: [{ id: 'note0001', t: 'sticky', x: 0, y: 0, w: 200, h: 200, z: 1, text: 'Pierwsza' }],
    })
  ).id;
  await api(`/api/boards/${id}/links`, { role: 'edit', on: true });
  const key = (await api(`/api/boards/${id}/share`)).links[0].token;
  // the warning page of Pinggy is answered the way a person answers it
  const g = await (await br.newContext({ locale: 'pl-PL', extraHTTPHeaders: { 'X-Pinggy-No-Screen': '1' } })).newPage();
  await g.goto(`${s.tunnel}/b/${id}?k=${key}`);
  await g.fill('.gate form input', 'Ola');
  await g.keyboard.press('Enter');
  await g.waitForSelector('[aria-label="Menu tablicy"]', { timeout: 30000 });
  const who = () =>
    g.evaluate(
      (b) =>
        fetch(`/api/boards/${b}`)
          .then((r) => r.json())
          .then((r) => `${r.me.id} ${r.me.name} ${r.me.role}`),
      id,
    );
  const w0 = await who();
  say('a guest is on the board through the first tunnel');
  let left = 0;
  g.on('request', (r) => {
    if (r.url().endsWith('/move')) left = Date.now();
  });
  do {
    await sleep(1000);
    s = await api('/api/local');
  } while (s.tunnelBy !== 'Cloudflare' && Date.now() - t0 < 50 * 60e3);
  say(
    `now: ${s.tunnelBy} ${s.tunnelState}, old one works until ${s.moved?.until ? new Date(s.moved.until).toLocaleTimeString() : 'it is gone'}`,
  );
  const host = new URL(s.tunnel).host;
  for (let i = 0; i < 300 && new URL(g.url()).host !== host; i++) await sleep(100);
  await g.waitForSelector('[aria-label="Menu tablicy"]', { timeout: 30000 });
  say(`the guest is at the new address, ${((Date.now() - left) / 1000).toFixed(1)} s after leaving the old one`);
  const w1 = await who();
  say(w0 === w1 ? 'the same person with the same rights' : `NOT the same person: ${w0} / ${w1}`);
  await g.keyboard.press('n');
  await g.mouse.click(700, 500);
  await sleep(500);
  await g.keyboard.type('Po przejściu', { delay: 40 });
  await g.keyboard.press('Escape');
  await sleep(2500);
  const kept = JSON.stringify(await api(`/api/boards/${id}/export/json`)).includes('Po przejściu');
  say(kept ? 'what the guest writes there is on the board' : 'the text of the guest did NOT arrive');
  await g.reload();
  await g.waitForSelector('[aria-label="Menu tablicy"]', { timeout: 30000 });
  say('loading the page again works');
  good = w0 === w1 && kept;
  await api('/api/local/tunnel', { on: false });
  await sleep(1500);
} catch (e) {
  say('FAILED ' + (e as Error).message.split('\n').slice(0, 3).join(' '));
}
await br.close();
srv.kill();
say(good ? 'All good.' : 'Not good.');
process.exit(good ? 0 : 1);
