# Handy Board

Self-hosted whiteboard for people and AI agents. One Node process, one SQLite file. Read `docs/ARCHITECTURE.md` before changing anything bigger, and `docs/ROADMAP.md` for what is planned.

## Commands

```bash
npm ci
npm run dev          # http://localhost:5173, the setup link is in the log
npm run format       # Prettier; `npm run format:check` only looks
npm run typecheck && npm test
npm run build && npm run test:e2e    # needs Chrome; on a Mac: CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
npm run test:random  # SEED=… repeats a run, PHONE=1 uses a phone screen
npm run build:try    # the demo that runs in the browser alone, into dist/try (docs/TRY.md)
npm run pack         # the app without installing, into release/; `node dist/server.mjs --local` runs it from here
./deploy/check.sh SERVER DOMAIN      # looks at the server over SSH, changes nothing
./deploy/push.sh SERVER DOMAIN --caddy   # installs or updates
```

## Rules

- Everything read from the live document goes through `src/shared/valid.ts`. A new element field has to be added there, or it disappears. Never trust data from the document or from presence messages.
- A tool for agents goes into `src/server/tools.ts` once. MCP and the built-in assistant both use it.
- The HTTP API (`src/server/rest.ts`) and MCP share the same functions, checks and field names. A field that people or agents can set also goes into `src/server/feed.ts`, `docs/API.md` and `tests/api.ts`. Do not rename or remove what `/api/v1` answers: other people's programs depend on it.
- A plugin is data, never code (`src/shared/custom.ts`, `src/server/plugins.ts`).
- How an element looks is described only in `src/shared/draw.ts`, so the browser, SVG and PNG stay the same.
- Every text in the interface has two versions: `L('po polsku', 'in English')`. Plain words, short sentences. Then run `npm run lang` and add the missing lines to `src/lang/*.json` (see `docs/TRANSLATIONS.md`).
- The code is formatted by Prettier (`.prettierrc.json`). Run `npm run format` before you commit; the checks refuse code that is not formatted. Do not format by hand what a program writes: `src/lang/*.json` (`npm run lang`) and `src/shared/widths.ts` (`scripts/build-fonts.py`).
- This is an original product. Do not copy the name, look, pictures or texts of any other whiteboard, and do not read their private formats.
- Follow `docs/OPEN-SOURCE.md`: allowed licences, where code, texts, templates and pictures may come from, made-up data in tests. Do not copy code from other projects without their licence and a note.
- What the server stores about visitors is described in `src/client/pages/About.tsx`. Change the text together with the code.
- A bug fix comes with a check in `tests/`.

## Be careful

- Ask the owner before anything that changes the server, publishes the code or pushes to a remote.
- The setup link (`/setup#…`), password reset links, `.env` and `APP_SECRET` give full access. Do not print them, commit them or paste them into a chat.
