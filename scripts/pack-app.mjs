// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
// Makes the app that runs without installing: one folder with Node, the server and a start file.
//   npm run pack                      for this computer
//   npm run pack -- win-x64 linux-x64 darwin-arm64 darwin-x64 linux-arm64     for others (downloads Node from nodejs.org and checks its checksum)
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
  copyFileSync,
} from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
const V = process.version;
const here = `${process.platform === 'win32' ? 'win' : process.platform}-${process.arch}`;
const RESVG = {
  'darwin-arm64': 'darwin-arm64',
  'darwin-x64': 'darwin-x64',
  'linux-x64': 'linux-x64-gnu',
  'linux-arm64': 'linux-arm64-gnu',
  'win-x64': 'win32-x64-msvc',
  'win-arm64': 'win32-arm64-msvc',
};
const targets = process.argv.slice(2).length ? process.argv.slice(2) : [here];
const out = path.join(root, 'release');
const tmp = path.join(out, '.tmp');
if (!existsSync(path.join(root, 'dist/server.mjs'))) {
  console.error('Build first: npm run build');
  process.exit(1);
}
const get = async (url) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
};
let sums;
const node = async (t) => {
  if (t === here) return readFileSync(process.execPath);
  sums ??= (await get(`https://nodejs.org/dist/${V}/SHASUMS256.txt`)).toString();
  const file = t.startsWith('win') ? `${t}/node.exe` : `node-${V}-${t}.tar.gz`;
  const want = sums
    .split('\n')
    .find((l) => l.endsWith('  ' + file))
    ?.split(' ')[0];
  if (!want) throw new Error(`Node ${V} has no build for ${t}`);
  const b = await get(`https://nodejs.org/dist/${V}/${file}`);
  if (createHash('sha256').update(b).digest('hex') !== want) throw new Error(`Checksum of ${file} is wrong`);
  if (t.startsWith('win')) return b;
  mkdirSync(tmp, { recursive: true });
  const f = path.join(tmp, 'node.tar.gz');
  writeFileSync(f, b);
  execFileSync('tar', ['-xzf', f, '-C', tmp, '--strip-components=2', `node-${V}-${t}/bin/node`]);
  return readFileSync(path.join(tmp, 'node'));
};
/** Node goes into the package, so its licence goes too. */
let nodeText;
const nodeLicence = async () => {
  const near = path.join(path.dirname(process.execPath), '..', 'LICENSE');
  return (nodeText ??= existsSync(near)
    ? readFileSync(near)
    : await get(`https://raw.githubusercontent.com/nodejs/node/${V}/LICENSE`));
};
const resvg = (t, to) => {
  const name = '@resvg/resvg-js-' + RESVG[t];
  const local = path.join(root, 'node_modules', name);
  if (existsSync(local)) return cpSync(local, path.join(to, name), { recursive: true });
  const ver = JSON.parse(readFileSync(path.join(root, 'node_modules/@resvg/resvg-js/package.json'), 'utf8')).version;
  mkdirSync(tmp, { recursive: true });
  const tgz = execFileSync('npm', ['pack', `${name}@${ver}`, '--silent', '--pack-destination', tmp], {
    encoding: 'utf8',
    shell: process.platform === 'win32',
  })
    .trim()
    .split('\n')
    .pop();
  mkdirSync(path.join(to, name), { recursive: true });
  execFileSync('tar', ['-xzf', path.join(tmp, tgz), '-C', path.join(to, name), '--strip-components=1']);
};
const SH = `#!/bin/sh\n# Starts Handy Board on this computer and opens it in the browser. Boards are kept in the "data" folder next to this file.\ncd "$(dirname "$0")" || exit 1\nDATA_DIR="\${DATA_DIR:-$PWD/data}" exec ./runtime/node --no-warnings app/server.mjs --local "$@"\n`;
const CMD = `@echo off\r\nrem Starts Handy Board on this computer and opens it in the browser. Boards are kept in the "data" folder next to this file.\r\ncd /d "%~dp0"\r\nif not defined DATA_DIR set "DATA_DIR=%~dp0data"\r\n"runtime\\node.exe" --no-warnings "app\\server.mjs" --local %*\r\n`;
const READ = `Handy Board ${pkg.version}\n\nPL\nUruchom plik startowy z tego folderu. Tablica otworzy sie w przegladarce. Niczego nie trzeba instalowac.\nTablice sa w folderze "data" obok. Skopiuj go, zeby miec kopie zapasowa.\nInni moga wejsc dopiero, gdy w oknie "Udostepnij" wlaczysz siec lokalna albo tunel i wyslesz im link.\nZeby zakonczyc, zamknij okno, w ktorym dziala program.\n\nEN\nRun the start file in this folder. The board opens in your browser. Nothing to install.\nBoards are kept in the "data" folder next to it. Copy it to have a backup.\nOthers can come in only after you switch on the local network or the tunnel in "Share" and send them a link.\nTo stop, close the window the program runs in.\n`;
for (const t of targets) {
  if (!RESVG[t]) {
    console.error(`Unknown target ${t}. Known: ${Object.keys(RESVG).join(', ')}`);
    process.exit(1);
  }
  const name = `HandyBoard-${pkg.version}-${t}`;
  const dir = path.join(out, name);
  rmSync(dir, { recursive: true, force: true });
  const app = path.join(dir, 'app');
  mkdirSync(path.join(dir, 'runtime'), { recursive: true });
  mkdirSync(app, { recursive: true });
  copyFileSync(path.join(root, 'dist/server.mjs'), path.join(app, 'server.mjs'));
  copyFileSync(path.join(root, 'AUTHORS'), path.join(app, 'AUTHORS.txt'));
  cpSync(path.join(root, 'dist/web'), path.join(app, 'web'), { recursive: true });
  cpSync(path.join(root, 'assets'), path.join(app, 'assets'), { recursive: true });
  copyFileSync(path.join(root, 'LICENSE'), path.join(dir, 'LICENSE.txt'));
  for (const f of ['THIRD-PARTY-NOTICES.txt', 'LICENSE-EXCEPTION.txt', 'TRADEMARKS.txt'])
    copyFileSync(path.join(root, 'dist/web', f), path.join(dir, f));
  const nm = path.join(app, 'node_modules');
  cpSync(path.join(root, 'node_modules/@resvg/resvg-js'), path.join(nm, '@resvg/resvg-js'), { recursive: true });
  resvg(t, nm);
  const win = t.startsWith('win');
  const bin = path.join(dir, 'runtime', win ? 'node.exe' : 'node');
  writeFileSync(bin, await node(t));
  writeFileSync(path.join(dir, 'runtime', 'LICENSE-node.txt'), await nodeLicence());
  writeFileSync(path.join(dir, 'README.txt'), READ);
  const start = win ? 'Handy Board.cmd' : t.startsWith('darwin') ? 'Handy Board.command' : 'handy-board.sh';
  writeFileSync(path.join(dir, start), win ? CMD : SH);
  // Everything readable, programs runnable: the source folder may have stricter rights than the people who get the package
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) {
        chmodSync(p, 0o755);
        walk(p);
      } else chmodSync(p, 0o644);
    }
  };
  walk(dir);
  chmodSync(dir, 0o755);
  if (!win) {
    chmodSync(bin, 0o755);
    chmodSync(path.join(dir, start), 0o755);
  }
  const arc = path.join(out, name + (win ? '.zip' : '.tar.gz'));
  rmSync(arc, { force: true });
  try {
    if (win) execFileSync('zip', ['-qr', arc, name], { cwd: out });
    else execFileSync('tar', ['-czf', arc, name], { cwd: out });
    console.log(path.relative(root, arc));
  } catch {
    console.log(path.relative(root, dir) + ' (folder only: no zip program here)');
  }
}
rmSync(tmp, { recursive: true, force: true });
