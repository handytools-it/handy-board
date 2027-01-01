// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { cpSync, createReadStream, existsSync } from 'node:fs';
import path from 'node:path';
// @ts-ignore plain JavaScript, shared with the server build
import { vitePlugin } from './scripts/texts.mjs';

/** Character maps, standard fonts and decoders that the PDF engine loads on demand.
 *  The Liberation fonts stay out: this version of them is under GPL-2.0 only, see docs/OPEN-SOURCE.md. A browser uses its own font instead. */
export const pdfAssets = (out = 'dist/web'): Plugin => {
  const from = path.resolve('node_modules/pdfjs-dist');
  return {
    name: 'pdf-assets',
    configureServer(s) {
      s.middlewares.use('/pdfjs', (q, r, next) => {
        const f = path.join(from, decodeURIComponent((q.url ?? '').split('?')[0]));
        if (f.startsWith(from) && existsSync(f)) {
          if (f.endsWith('.wasm')) r.setHeader('Content-Type', 'application/wasm');
          createReadStream(f).pipe(r);
        } else next();
      });
    },
    closeBundle() {
      for (const d of ['cmaps', 'standard_fonts', 'wasm', 'iccs'])
        cpSync(path.join(from, d), path.join(out, 'pdfjs', d), {
          recursive: true,
          filter: (f) => !/liberation/i.test(path.basename(f)),
        });
      cpSync(path.join(from, 'LICENSE'), path.join(out, 'pdfjs/LICENSE'));
    },
  };
};
const to = 'http://localhost:3030';
export default defineConfig({
  plugins: [vitePlugin(), react(), pdfAssets()],
  /* the build without a server sets this to true, see vite.try.config.ts */ define: { __TRY__: 'false' },
  build: {
    outDir: 'dist/web',
    emptyOutDir: true,
    target: 'es2022',
    chunkSizeWarningLimit: 1400,
    // what every page needs is one file, not seven: a tunnel to somebody's computer lets only so many requests through at once, and a page without one of its files stays empty (tests/entry.ts). What is needed later stays apart
    rollupOptions: { output: { codeSplitting: { groups: [{ name: 'index', tags: ['$initial'] }] } } },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': to,
      '/f/': to,
      '/mcp': to,
      '/oauth': to,
      '/.well-known': to,
      '/ws': { target: 'ws://localhost:3030', ws: true },
    },
  },
});
