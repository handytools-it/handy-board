// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
// Draws public/share.png, the picture that chats and social networks show next to a link to a board. Run it only after a change of the look:
//   CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" node scripts/share.mjs picture-of-a-board.png
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..'),
  b64 = (p) => readFileSync(p).toString('base64');
const br = await chromium.launch({ executablePath: process.env.CHROME });
const p = await br.newPage({ viewport: { width: 1200, height: 630 } });
await p.setContent(`<!doctype html><style>@font-face{font-family:S;src:url(data:font/woff2;base64,${b64(path.join(root, 'public/fonts/sans-700.woff2'))});font-weight:700}
body{margin:0;width:1200px;height:630px;overflow:hidden;position:relative;color:#fff;font:700 30px S;background:#17463a linear-gradient(#2a6453 1px,transparent 1px);background-image:linear-gradient(#2a6453 1px,transparent 1px),linear-gradient(90deg,#2a6453 1px,transparent 1px);background-size:60px 60px}
.b{position:absolute;left:70px;top:70px;display:flex;align-items:center;gap:24px;font-size:58px;letter-spacing:-1px}.b svg{width:92px;height:92px}h1{position:absolute;left:70px;top:226px;width:530px;margin:0;font-size:54px;line-height:1.1;letter-spacing:-1px}
.shot{position:absolute;left:640px;top:120px;width:920px;border-radius:8px;box-shadow:0 30px 60px -20px rgba(0,0,0,.7)}.r{position:absolute;left:0;right:0;bottom:0;height:24px;background-color:#ffdc2e;border-top:4px solid #0e2b20;background-image:linear-gradient(90deg,#0e2b20 3px,transparent 3px),linear-gradient(90deg,#0e2b20 2px,transparent 2px);background-size:60px 17px,12px 9px;background-repeat:repeat-x}</style>
<div class="b">${readFileSync(path.join(root, 'public/icon.svg'), 'utf8')}<span>Handy Board</span></div><h1>A shared whiteboard for people and AI agents.</h1><img class="shot" src="data:image/png;base64,${b64(process.argv[2])}"><div class="r"></div>`);
await p.evaluate(() => document.fonts.ready);
await p.waitForTimeout(200);
await p.screenshot({ path: path.join(root, 'public/share.png') });
await br.close();
