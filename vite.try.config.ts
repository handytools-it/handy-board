// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** The demo that runs in the browser alone: the same program, built so that a plain file server (or a folder on a disk) is enough. `npm run build:try` writes it to dist/try.
 *  Addresses of files are relative, so the folder can be put anywhere. Where "the e-mail demo" and "back to the website" lead is set with VITE_TRY_DEMO and VITE_TRY_SITE; an empty value hides the link. */
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { cpSync, mkdirSync } from 'node:fs';
import path from 'node:path';
// @ts-ignore plain JavaScript, shared with the server build
import { vitePlugin } from './scripts/texts.mjs';
import { pdfAssets } from './vite.config';

const out = path.resolve('dist/try'),
  env = (k: string, d: string) => JSON.stringify(process.env[k] ?? d);
/** The languages that come with the program, as files next to it. */
const langs = (): Plugin => ({
  name: 'try-langs',
  closeBundle() {
    mkdirSync(path.join(out, 'lang'), { recursive: true });
    for (const l of ['de', 'es', 'fr', 'pt-BR'])
      cpSync(path.resolve(`src/lang/${l}.json`), path.join(out, 'lang', `${l}.json`));
  },
});
export default defineConfig({
  root: path.resolve('src/client/try'),
  publicDir: path.resolve('public'),
  base: './',
  plugins: [vitePlugin(), react(), pdfAssets(out), langs()],
  define: {
    __TRY__: 'true',
    'import.meta.env.VITE_TRY_DEMO': env('VITE_TRY_DEMO', 'https://board.handytools.it/demo'),
    'import.meta.env.VITE_TRY_INSTALL': env('VITE_TRY_INSTALL', 'https://handytools.it/docs/run-handy-board-yourself/'),
    'import.meta.env.VITE_TRY_INSTALL_PL': env(
      'VITE_TRY_INSTALL_PL',
      'https://handytools.it/pl/dokumentacja/handy-board-u-siebie/',
    ),
    'import.meta.env.VITE_TRY_SITE': env('VITE_TRY_SITE', 'https://handytools.it/'),
  },
  build: { outDir: out, emptyOutDir: true, target: 'es2022', chunkSizeWarningLimit: 1200 },
  server: { port: 5174 },
});
