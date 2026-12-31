// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { build } from 'esbuild';
import { esbuildPlugin } from './texts.mjs';
// One file for the server. Only the native SVG renderer stays outside the bundle.
await build({
  entryPoints: ['src/server/index.ts'],
  outfile: 'dist/server.mjs',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  external: ['@resvg/resvg-js'],
  splitting: false,
  plugins: [esbuildPlugin],
  legalComments: 'eof',
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
});
console.log('dist/server.mjs');
