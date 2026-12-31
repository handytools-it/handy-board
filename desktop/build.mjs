// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
// Makes the installer of the desktop app. Run "npm run build" in the main folder and "npm ci" here first.
//   npm run dist                 for this computer (a .dmg on a Mac)
//   npm run dist -- win-x64      for Windows, also from a Mac
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, copyFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build, Platform, Arch } from 'electron-builder';
import { missing } from '../scripts/crates.mjs';

const here = import.meta.dirname,
  root = path.join(here, '..'),
  stage = path.join(here, 'stage');
const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
const NATIVE = {
  'mac-arm64': 'darwin-arm64',
  'mac-x64': 'darwin-x64',
  'win-x64': 'win32-x64-msvc',
  'win-arm64': 'win32-arm64-msvc',
};
const only = process.argv.includes('--dir-only');
const want = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const mine = `${process.platform === 'darwin' ? 'mac' : 'win'}-${process.arch}`;
/** The Electron for the chosen system, when it is already on this computer and is the very file its makers published: then the build fetches nothing. The sums to compare with come inside the electron package. */
function kept(sys, arch) {
  let sum, zip;
  try {
    const v = JSON.parse(readFileSync(path.join(here, 'node_modules/electron/package.json'), 'utf8')).version;
    zip = `electron-v${v}-${sys === 'mac' ? 'darwin' : 'win32'}-${arch}.zip`;
    sum = JSON.parse(readFileSync(path.join(here, 'node_modules/electron/checksums.json'), 'utf8'))[zip];
  } catch {
    return undefined;
  }
  if (!sum) return undefined;
  const home = os.homedir();
  for (const c of [
    process.env.electron_config_cache,
    path.join(home, 'Library/Caches/electron'),
    path.join(process.env.XDG_CACHE_HOME || path.join(home, '.cache'), 'electron'),
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'electron/Cache'),
  ]) {
    if (!c || !existsSync(c)) continue;
    for (const d of ['', ...readdirSync(c)]) {
      const f = path.join(c, d, zip);
      if (existsSync(f) && createHash('sha256').update(readFileSync(f)).digest('hex') === sum) return f;
    }
  }
  return undefined;
}
if (!existsSync(path.join(root, 'dist/server.mjs'))) {
  console.error('Build first: npm run build in the main folder.');
  process.exit(1);
}
const electron = existsSync(path.join(here, 'node_modules/electron/package.json'))
  ? JSON.parse(readFileSync(path.join(here, 'node_modules/electron/package.json'), 'utf8')).version
  : JSON.parse(readFileSync(path.join(here, 'package.json'), 'utf8')).devDependencies.electron.replace(/^[^\d]*/, '');
/** Every file with this name under a folder. */
const find = (d, name) =>
  readdirSync(d, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? find(path.join(d, e.name), name) : e.name === name ? [path.join(d, e.name)] : [],
  );
for (const t of want.length ? want : [mine]) {
  if (!NATIVE[t]) {
    console.error(`Unknown target ${t}. Known: ${Object.keys(NATIVE).join(', ')}`);
    process.exit(1);
  }
  // the same files as in the Docker image, with the picture maker for the chosen system
  rmSync(stage, { recursive: true, force: true });
  const nm = path.join(stage, 'node_modules/@resvg');
  mkdirSync(nm, { recursive: true });
  copyFileSync(path.join(root, 'dist/server.mjs'), path.join(stage, 'server.mjs'));
  cpSync(path.join(root, 'dist/web'), path.join(stage, 'web'), { recursive: true });
  cpSync(path.join(root, 'assets'), path.join(stage, 'assets'), { recursive: true });
  cpSync(path.join(root, 'node_modules/@resvg/resvg-js'), path.join(nm, 'resvg-js'), { recursive: true });
  const name = 'resvg-js-' + NATIVE[t],
    had = path.join(root, 'node_modules/@resvg', name);
  if (existsSync(had)) cpSync(had, path.join(nm, name), { recursive: true });
  else {
    const v = JSON.parse(readFileSync(path.join(root, 'node_modules/@resvg/resvg-js/package.json'), 'utf8')).version;
    const tgz = execFileSync('npm', ['pack', `@resvg/${name}@${v}`, '--silent', '--pack-destination', stage], {
      encoding: 'utf8',
      shell: process.platform === 'win32',
    })
      .trim()
      .split('\n')
      .pop();
    // the very file its makers published: the sum is in package-lock.json
    const want = JSON.parse(readFileSync(path.join(root, 'package-lock.json'), 'utf8')).packages[
        `node_modules/@resvg/${name}`
      ]?.integrity,
      got =
        'sha512-' +
        createHash('sha512')
          .update(readFileSync(path.join(stage, tgz)))
          .digest('base64');
    if (got !== want) {
      console.error(`${name}: the downloaded file is not the one named in package-lock.json. Nothing was built.`);
      process.exit(1);
    }
    mkdirSync(path.join(nm, name));
    execFileSync('tar', ['-xzf', path.join(stage, tgz), '-C', path.join(nm, name), '--strip-components=1']);
    rmSync(path.join(stage, tgz));
  }
  const lost = missing(stage, JSON.parse(readFileSync(path.join(root, 'assets/notices/resvg/list.json'), 'utf8')));
  if (lost.length) {
    console.error(`Libraries without a notice in assets/notices/resvg:\n  ${lost.join('\n  ')}`);
    process.exit(1);
  }
  const lic = path.join(stage, 'licences');
  mkdirSync(lic);
  copyFileSync(path.join(root, 'LICENSE'), path.join(lic, 'LICENSE.txt'));
  copyFileSync(path.join(root, 'AUTHORS'), path.join(lic, 'AUTHORS.txt'));
  for (const f of ['THIRD-PARTY-NOTICES.txt', 'LICENSE-EXCEPTION.txt', 'TRADEMARKS.txt'])
    copyFileSync(path.join(root, 'dist/web', f), path.join(lic, f));
  writeFileSync(
    path.join(lic, 'SOURCE.txt'),
    `Handy Board ${pkg.version}
Source code of this version: https://github.com/handytools-it/handy-board/tree/v${pkg.version}

The window of the app is Electron ${electron}, unchanged: https://github.com/electron/electron/releases/tag/v${electron}
Its licences and those of Chromium are in LICENSE.electron.txt and LICENSES.chromium.html, next to this folder or one above it.
Electron brings FFmpeg as a separate library file (libffmpeg.dylib on a Mac, ffmpeg.dll on Windows), under the GNU LGPL, version 2.1 or later. The source of the FFmpeg in it is reachable from the address above.
`,
  ); // the licences of Electron and Chromium are added by the packer, and checked below
  if (only) continue;
  const [sys, arch] = t.split('-');
  const have = kept(sys, arch);
  if (have) console.log('Electron is already here and matches its published sum: ' + path.basename(have));
  await build({
    projectDir: here,
    publish: 'never',
    targets: (sys === 'mac' ? Platform.MAC : Platform.WINDOWS).createTarget(
      sys === 'mac' ? ['dmg'] : ['nsis'],
      Arch[arch],
    ),
    config: {
      ...(have ? { electronDist: have } : {}),
      appId: 'it.handytools.board',
      productName: 'Handy Board',
      copyright: 'Copyright (C) 2026 Handy Tools and contributors. AGPL-3.0-or-later',
      extraMetadata: { version: pkg.version },
      asar: true,
      npmRebuild: false,
      files: ['main.mjs', 'emoji.mjs', 'place.mjs', 'package.json', 'build/icon.png'],
      extraResources: [
        { from: 'stage', to: 'server', filter: ['**/*'] },
        { from: 'stage/node_modules', to: 'server/node_modules', filter: ['**/*'] },
      ],
      directories: { output: path.join(root, 'release/desktop'), buildResources: 'build' },
      electronLanguages: ['pl', 'en', 'en-US', 'de', 'es', 'fr', 'pt-BR', 'pt_BR'],
      // Nobody can turn the app into a bare Node or attach a debugger to it from outside
      electronFuses: {
        runAsNode: false,
        enableNodeOptionsEnvironmentVariable: false,
        enableNodeCliInspectArguments: false,
        enableEmbeddedAsarIntegrityValidation: true,
        onlyLoadAppFromAsar: true,
      },
      // "-" signs the app only for its own integrity. It is not signed by a known developer, so the system asks the person once: see docs/DESKTOP.md
      mac: {
        category: 'public.app-category.productivity',
        identity: '-',
        hardenedRuntime: false,
        gatekeeperAssess: false,
        artifactName: 'HandyBoard-${version}-mac-${arch}.${ext}',
        darkModeSupport: true,
        minimumSystemVersion: '13.0',
      },
      dmg: {
        title: 'Handy Board ${version}',
        window: { width: 560, height: 380 },
        iconSize: 110,
        contents: [
          { x: 150, y: 170 },
          { x: 410, y: 170, type: 'link', path: '/Applications' },
        ],
      },
      win: { artifactName: 'HandyBoard-${version}-windows-${arch}.${ext}' },
      nsis: {
        oneClick: false,
        perMachine: false,
        allowToChangeInstallationDirectory: true,
        deleteAppDataOnUninstall: false,
        license: path.join(root, 'LICENSE'),
      },
    },
  });
  // an app without the licences of what it is made of must not leave this folder
  const app = path.join(
    root,
    'release/desktop',
    sys === 'mac' ? (arch === 'arm64' ? 'mac-arm64' : 'mac') : arch === 'arm64' ? 'win-arm64-unpacked' : 'win-unpacked',
  );
  for (const f of ['LICENSE.electron.txt', 'LICENSES.chromium.html', 'THIRD-PARTY-NOTICES.txt', 'SOURCE.txt'])
    if (!find(app, f).length) {
      console.error(`${f} is missing in ${app}. Do not give this installer to anybody.`);
      process.exit(1);
    }
}
// The lines people compare before they open an installer: docs/DESKTOP-GUIDE.md
if (!only) {
  const out = path.join(root, 'release/desktop');
  const sums = readdirSync(out)
    .filter((f) => /\.(dmg|exe)$/.test(f))
    .sort()
    .map(
      (f) =>
        `${createHash('sha256')
          .update(readFileSync(path.join(out, f)))
          .digest('hex')}  ${f}`,
    );
  writeFileSync(path.join(out, 'SHA256SUMS.txt'), sums.join('\n') + '\n');
  console.log(sums.join('\n'));
}
