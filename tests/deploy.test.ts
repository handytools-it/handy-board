// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Two updates or backups started at once must not touch the same temporary copy. Docker is made up here; the lock is real. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const place = () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'kbd-')),
    bin = path.join(dir, 'bin'),
    log = path.join(dir, 'log');
  mkdirSync(bin);
  cpSync('deploy', path.join(dir, 'deploy'), { recursive: true });
  writeFileSync(log, '');
  const tool = (n: string, s: string) => {
    writeFileSync(path.join(bin, n), s);
    chmodSync(path.join(bin, n), 0o755);
  };
  // the first step of a backup makes the copy, the last one removes it
  tool(
    'docker',
    `#!/bin/bash\ncase "$*" in *"exec -i"*) cat >/dev/null; echo "start $RUN" >> "${log}"; sleep 0.4;; *"tar czf"*) echo data;; *"rm -f"*) echo "end $RUN" >> "${log}";; esac\n`,
  );
  // a Mac has no flock command; this one asks the system for the same lock
  if (spawnSync('sh', ['-c', 'command -v flock']).status !== 0)
    tool(
      'flock',
      `#!/usr/bin/perl\nuse Fcntl ':flock'; my $now = $ARGV[0] eq '-n'; open(my $f, '<&=', $ARGV[-1]) or die; exit(flock($f, LOCK_EX | ($now ? LOCK_NB : 0)) ? 0 : 1);\n`,
    );
  const run = (cmd: string, name: string) =>
    new Promise<{ code: number | null; out: string }>((done) => {
      const env: NodeJS.ProcessEnv = { ...process.env, PATH: bin + ':' + process.env.PATH, RUN: name };
      delete env.BOARD_LOCK;
      const p = spawn('bash', ['-c', cmd], { cwd: dir, env });
      let out = '';
      p.stdout.on('data', (d) => (out += d));
      p.stderr.on('data', (d) => (out += d));
      p.on('close', (code) => done({ code, out }));
    });
  return { dir, run, steps: () => readFileSync(log, 'utf8').trim().split('\n') };
};

test('backups started at once go one after another', async () => {
  const { dir, run, steps } = place();
  const r = await Promise.all(['a', 'b', 'c'].map((n) => run('./deploy/backup.sh', n)));
  for (const x of r) assert.equal(x.code, 0, x.out);
  const s = steps();
  assert.equal(s.length, 6);
  for (let i = 0; i < 6; i += 2) assert.equal(s[i].replace('start', 'end'), s[i + 1], s.join(', '));
  assert.equal(r.filter((x) => x.out.includes('Waiting for it to finish')).length, 2);
  assert.equal(readdirSync(path.join(dir, 'backups')).length, 3);
  assert.equal(
    statSync(path.join(dir, 'backups')).mode & 0o777,
    0o700,
    'only the account that makes backups looks inside',
  );
});
test('a backup that fails half-way leaves nothing behind: no half file, no working copy in the container', async () => {
  const { dir, run, steps } = place();
  // the copy is made, then packing it fails
  writeFileSync(
    path.join(dir, 'bin', 'docker'),
    `#!/bin/bash\ncase "$*" in *"exec -i"*) cat >/dev/null; echo "start $RUN" >> "${path.join(dir, 'log')}";; *"tar czf"*) echo half; exit 1;; *"rm -f"*) echo "end $RUN" >> "${path.join(dir, 'log')}";; esac\n`,
  );
  const r = await run('./deploy/backup.sh', 'x');
  assert.notEqual(r.code, 0);
  assert.deepEqual(steps(), ['start x', 'end x'], 'the working copy is removed all the same');
  assert.deepEqual(readdirSync(path.join(dir, 'backups')), []);
  assert.match(readFileSync('deploy/backup.sh', 'utf8'), /-e SQLITE_TMPDIR=\/data/, 'room for tidying is on the disk');
});
test('the newest backup and its keys come home whole, a damaged one is not kept', async () => {
  const { dir, run } = place(),
    far = path.join(dir, 'far', 'handy-board', 'backups'),
    home = path.join(dir, 'home');
  mkdirSync(far, { recursive: true });
  writeFileSync(path.join(far, '..', '.env'), 'APP_SECRET=zmyslony\n');
  writeFileSync(
    path.join(dir, 'bin', 'ssh'),
    `#!/bin/bash\n[ "$1" = made-up ] || exit 9; cd "${dir}/far" && exec bash -c "$2"\n`,
  );
  chmodSync(path.join(dir, 'bin', 'ssh'), 0o755);
  writeFileSync(path.join(dir, 'backup.db'), 'baza');
  mkdirSync(path.join(dir, 'files'));
  const pack = (n: string) =>
    assert.equal(spawnSync('tar', ['czf', path.join(far, n), '-C', dir, 'backup.db', 'files']).status, 0);
  pack('board-20260101-010101.tar.gz');
  await new Promise((r) => setTimeout(r, 1100));
  pack('board-20260102-010101.tar.gz');
  const a = await run(`./deploy/fetch-backup.sh made-up "${home}"`, 'a');
  assert.equal(a.code, 0, a.out);
  assert.deepEqual(readdirSync(home).sort(), ['board-20260102-010101.tar.gz', 'env-board-20260102-010101']);
  assert.ok(!a.out.includes('zmyslony'));
  assert.equal(statSync(path.join(home, 'env-board-20260102-010101')).mode & 0o77, 0);
  await new Promise((r) => setTimeout(r, 1100));
  writeFileSync(path.join(far, 'board-20260103-010101.tar.gz'), 'nie archiwum');
  const b = await run(`./deploy/fetch-backup.sh made-up "${home}"`, 'b');
  assert.notEqual(b.code, 0);
  assert.equal(readdirSync(home).length, 2, b.out);
});
test('an update that makes a backup does not wait for itself, and a stopped one leaves no lock', async () => {
  const { run, steps } = place();
  const r = await run('. deploy/lock.sh; ./deploy/backup.sh; kill -9 $$', 'a');
  assert.ok(!r.out.includes('Waiting'), r.out);
  assert.deepEqual(steps(), ['start a', 'end a']);
  const n = await run('./deploy/backup.sh', 'b');
  assert.equal(n.code, 0, n.out);
  assert.ok(!n.out.includes('Waiting'));
});
test('a restore changes nothing until the copy and the archive are both good', async () => {
  const { dir, run } = place(),
    data = path.join(dir, 'data'),
    app = path.join(dir, 'app');
  mkdirSync(path.join(data, 'files'), { recursive: true });
  mkdirSync(app);
  writeFileSync(path.join(data, 'board.db'), 'old');
  writeFileSync(path.join(data, 'files', 'old.png'), 'x');
  // a made-up Docker whose container is a folder; FAIL=backup: no copy can be made, FAIL=after: the new data does not start, DOWN=1: nothing runs
  writeFileSync(
    path.join(dir, 'bin', 'docker'),
    `#!/bin/bash\ncase "$*" in "ps -q"*) [ -n "$DOWN" ] || echo id;; "exec -i"*) cat >/dev/null; [ "$FAIL" != backup ];; *"tar czf"*) echo copy;; *"compose run"*) s="\${@: -1}"; s="\${s//\\/data/${data}}"; s="\${s//\\/app/${app}}"; bash -c "$s";; *"stop board"*) echo stopped >> "${dir}/log2";; esac\n`,
  );
  writeFileSync(path.join(dir, 'bin', 'node'), '#!/bin/bash\n[ "$FAIL" != after ]\n');
  chmodSync(path.join(dir, 'bin', 'node'), 0o755);
  const src = path.join(dir, 'src');
  mkdirSync(path.join(src, 'files'), { recursive: true });
  writeFileSync(path.join(src, 'backup.db'), 'new');
  writeFileSync(path.join(src, 'files', 'new.png'), 'y');
  const good = path.join(dir, 'good.tar.gz');
  assert.equal(spawnSync('tar', ['czf', good, '-C', src, 'backup.db', 'files']).status, 0);
  writeFileSync(path.join(dir, 'cut.tar.gz'), readFileSync(good).subarray(0, 60));
  const now = () =>
      [
        readFileSync(path.join(data, 'board.db'), 'utf8'),
        ...readdirSync(data).sort(),
        ...readdirSync(path.join(data, 'files')),
      ].join(' '),
    OLD = 'old board.db files old.png',
    go = (f: string, env = '', say = 'yes') => run(`printf '${say}\\n' | ${env} ./deploy/restore.sh ${f}`, 'r');
  let r = await go('cut.tar.gz');
  assert.notEqual(r.code, 0);
  assert.equal(now(), OLD);
  r = await go('good.tar.gz', 'FAIL=backup');
  assert.notEqual(r.code, 0, r.out);
  assert.equal(now(), OLD);
  assert.ok(!existsSync(path.join(dir, 'log2')), 'not even stopped');
  assert.equal(
    existsSync(path.join(dir, 'backups')) && readdirSync(path.join(dir, 'backups')).length,
    0,
    'no half of a copy is left',
  );
  r = await go('good.tar.gz', 'DOWN=1', 'yes\\nno');
  assert.notEqual(r.code, 0);
  assert.equal(now(), OLD);
  r = await go('good.tar.gz', 'FAIL=after');
  assert.notEqual(r.code, 0);
  assert.equal(now(), OLD, r.out); // the old data moves only in part: what moved comes back, what did not stays
  writeFileSync(
    path.join(dir, 'bin', 'mv'),
    `#!/bin/bash\n[ -n "$STUCK" ] && [ "$1 $2" = "files restore.old/" ] && exit 1; exec /bin/mv "$@"\n`,
  );
  chmodSync(path.join(dir, 'bin', 'mv'), 0o755);
  r = await go('good.tar.gz', 'STUCK=1');
  assert.notEqual(r.code, 0, r.out);
  assert.equal(now(), OLD, r.out);
  r = await go('good.tar.gz');
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /Restored/);
  assert.equal(now(), 'new board.db files new.png');
});
test('every script that changes the data takes the lock before it starts', () => {
  const at = (f: string, x: string) => {
    const i = readFileSync('deploy/' + f, 'utf8').indexOf(x);
    assert.ok(i > 0, f + ': ' + x);
    return i;
  };
  const lock = '. deploy/lock.sh\n';
  assert.ok(at('install.sh', lock) < at('install.sh', 'if [ ! -f .env ]'));
  assert.ok(at('backup.sh', lock) < at('backup.sh', 'docker exec -i'));
  assert.ok(at('restore.sh', lock) < at('restore.sh', 'KEEP_ALL=1 ./deploy'));
});

/** install.sh with a made-up Docker: `ps` is what runs on the server, `net` the network of the web server's container. Answers with the output, the .env it wrote, and what it asked Docker to start. */
const install = (args: string, o: { ps?: string; net?: string; env?: string } = {}) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'kbi-')),
    bin = path.join(dir, 'bin');
  mkdirSync(bin);
  cpSync('deploy', path.join(dir, 'deploy'), { recursive: true });
  for (const f of readdirSync('.').filter((x) => /^docker-compose.*yml$/.test(x) || x === '.env.example'))
    cpSync(f, path.join(dir, f));
  if (o.env) writeFileSync(path.join(dir, '.env'), o.env);
  writeFileSync(path.join(dir, 'ps'), o.ps ?? '');
  const tool = (n: string, s: string) => {
    writeFileSync(path.join(bin, n), '#!/bin/bash\n' + s);
    chmodSync(path.join(bin, n), 0o755);
  };
  tool(
    'docker',
    `case "$*" in "ps --format"*) cat "${dir}/ps";; *inspect*Networks*) echo bridge; echo "${o.net ?? ''}";; *) echo "$*" >> "${dir}/log";; esac\n`,
  );
  tool('curl', 'case "$*" in */api/me) echo \'{"setup":true}\';; esac\n');
  tool('flock', 'exit 0\n');
  // only the plain tools of a system, so that a web server of this computer is not found
  const env: NodeJS.ProcessEnv = { PATH: `${bin}:/usr/bin:/bin`, HOME: dir };
  const r = spawnSync('bash', ['-c', './deploy/install.sh ' + args], { cwd: dir, env, encoding: 'utf8' });
  const file = existsSync(path.join(dir, '.env')) ? readFileSync(path.join(dir, '.env'), 'utf8') : '';
  return {
    code: r.status,
    out: r.stdout + r.stderr,
    get: (k: string) => file.match(new RegExp(`^${k}=(.*)$`, 'm'))?.[1] ?? '',
    log: existsSync(path.join(dir, 'log')) ? readFileSync(path.join(dir, 'log'), 'utf8') : '',
  };
};
const PLAIN = 'docker-compose.yml',
  JOIN = PLAIN + ':docker-compose.proxy.yml';
test('installing works with any web server, not only Caddy', () => {
  let r = install('board.firma.example');
  assert.equal(r.code, 0, r.out);
  assert.equal(r.get('BASE_URL'), 'https://board.firma.example');
  assert.equal(r.get('COMPOSE_FILE'), PLAIN);
  assert.equal(r.get('HOST_BIND'), '127.0.0.1');
  assert.match(r.out, /--https/);
  assert.match(r.log, /compose up -d --build/);
  assert.ok(r.get('APP_SECRET').length > 30);
  assert.match(r.out, /https:\/\/board\.firma\.example\/setup#/);
  r = install('board.firma.example', { ps: 'web nginx:1.27 0.0.0.0:80->80/tcp, 0.0.0.0:443->443/tcp\n', net: 'front' });
  assert.equal(r.code, 0, r.out);
  assert.equal(r.get('COMPOSE_FILE'), JOIN);
  assert.equal(r.get('PROXY_NETWORK'), 'front');
  assert.match(r.out, /proxy_pass http:\/\/handy-board:3030;/);
  assert.match(r.out, /server_name board\.firma\.example;/);
  assert.ok(!r.out.includes('board.example.com'));
  r = install('board.firma.example', { ps: 'npm jc21/nginx-proxy-manager:latest 0.0.0.0:443->443/tcp\n', net: 'npm' });
  assert.match(r.out, /forward to handy-board, port 3030, WebSockets support on/);
  r = install('board.firma.example', { ps: 'edge caddy:2 0.0.0.0:443->443/tcp\n', net: 'web' });
  assert.equal(r.get('COMPOSE_FILE'), JOIN);
  assert.match(r.out, /reverse_proxy handy-board:3030/);
  r = install('board.firma.example', { ps: 'traefik traefik:v3 0.0.0.0:443->443/tcp\n', net: 'edge' });
  assert.match(r.out, /--traefik/);
  r = install('board.firma.example --traefik', { ps: 'traefik traefik:v3 0.0.0.0:443->443/tcp\n', net: 'edge' });
  assert.equal(r.code, 0, r.out);
  assert.equal(r.get('COMPOSE_FILE'), JOIN + ':docker-compose.traefik.yml');
  assert.equal(r.get('BOARD_DOMAIN'), 'board.firma.example');
  r = install('board.firma.example --network mine', { ps: 'thing haproxy:3 \n' });
  assert.equal(r.get('PROXY_NETWORK'), 'mine');
  assert.match(r.out, /http:\/\/handy-board:3030/);
});
test('installing without a web server or a domain', () => {
  let r = install('http://192.168.1.20:3111');
  assert.equal(r.code, 0, r.out);
  assert.equal(r.get('BASE_URL'), 'http://192.168.1.20:3111');
  assert.equal(r.get('HOST_PORT'), '3111');
  assert.equal(r.get('HOST_BIND'), '0.0.0.0');
  assert.match(r.out, /without HTTPS/);
  r = install('board.firma.example --https', { ps: 'handy-board-https caddy:2 0.0.0.0:443->443/tcp\n' });
  if (r.code === 0) {
    assert.equal(r.get('COMPOSE_FILE'), PLAIN + ':docker-compose.https.yml');
    assert.equal(r.get('PROXY_NETWORK'), '');
  } else assert.match(r.out, /ports 80 and 443 are taken/);
  for (const bad of [
    '',
    'board',
    '"a b.example"',
    'http://a.example --caddy',
    'a.example --nonsense',
    "'a.example;id'",
  ])
    assert.notEqual(install(bad).code, 0, bad);
});
test('an update keeps the choice, the secrets and other settings', () => {
  const env =
    'BASE_URL=https://board.firma.example\nHOST_PORT=3055\nAPP_SECRET=keepme\nSETUP_TOKEN=keeptoo\nDEMO=mail\n';
  let r = install('', {
    env: env + 'PROXY_NETWORK=web\nCOMPOSE_FILE=docker-compose.yml:docker-compose.proxy.yml\n',
    ps: 'handy-board handy-board:latest 127.0.0.1:3055->3030/tcp\nedge caddy:2 0.0.0.0:443->443/tcp\n',
    net: 'web',
  });
  assert.equal(r.code, 0, r.out);
  assert.equal(r.get('APP_SECRET'), 'keepme');
  assert.equal(r.get('DEMO'), 'mail');
  assert.equal(r.get('HOST_PORT'), '3055');
  assert.equal(r.get('COMPOSE_FILE'), JOIN);
  assert.equal(r.get('PROXY_NETWORK'), 'web');
  r = install('', {
    env:
      env + 'PROXY_NETWORK=edge\nCOMPOSE_FILE=docker-compose.yml:docker-compose.proxy.yml:docker-compose.traefik.yml\n',
    ps: 'traefik traefik:v3 0.0.0.0:443->443/tcp\n',
    net: 'edge',
  });
  assert.equal(r.get('COMPOSE_FILE'), JOIN + ':docker-compose.traefik.yml');
});
