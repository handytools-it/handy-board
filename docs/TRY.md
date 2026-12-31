# The demo in the browser

`npm run build:try` makes `dist/try`: the same program, with the server replaced by a small module that runs in the page. No account, no e-mail, no queue. The web server only hands out files; nothing of a board leaves the computer.

It is a second build of the same `src/client`, not a copy. `__TRY__` is `true` only in this build (`vite.try.config.ts`); in the normal build it is `false` and the bundler drops everything behind it.

## How it works

| Part | File | What it does |
| --- | --- | --- |
| Start | `src/client/try/main.tsx` | Loads `patch.ts` before anything else, then the program (`app.tsx`). |
| Stand-in | `patch.ts` | Replaces `fetch` for `/api/…` and `/f/…`, `WebSocket`, and the `src` of pictures. `api.ts` and `net.ts` are untouched. |
| "Server" | `server.ts` | The same addresses as `src/server/api.ts`, answered from the browser. |
| Rooms | `room.ts` | One Yjs document per board and tab. Changes are rows in IndexedDB; tabs talk over `BroadcastChannel`. |
| Storage | `store.ts` | IndexedDB `handy-board-try`. Falls back to memory when the browser keeps nothing. |
| Pictures | `picture.ts` | PNG and the pictures on the list, drawn with the painter of the board. |
| First boards | `../../shared/welcome.ts` | The first visit opens the list. The same welcome board waits there in every language of the program. |
| Words | `ui.tsx` | The note about where boards are kept, "Share" and "AI" with one way to the e-mail demo, "Remove everything". |

Everything read from a document still goes through `src/shared/valid.ts`. There is no `eval` and no address outside the folder; `index.html` carries a strict `Content-Security-Policy`.

Each tab is a person (`Person 1`, `Person 2`): "Share" → "Open a second tab" shows cursors, live changes, votes and hands of two people.

## What is not here

Real people by link, accounts, roles, people in spaces (a space here only keeps boards in order), AI and agents, previews of pasted links, playing YouTube films (a film is a plain link), the HTTP API, plugins, webhooks. The interface hides them; "Share" and the AI panel say so in one sentence and lead to the e-mail demo. The help leaves out their topics (`SERVER` in `help/topics.ts`).

## Limits

A board 10 MB, a file 20 MB, files of one board 150 MB. A board in the trash goes after 30 days. A version is saved every 15 minutes of work, and the newest 24 of these are kept.

## Where the links lead

`VITE_TRY_DEMO` (the e-mail demo, default `https://board.handytools.it/demo`) , `VITE_TRY_INSTALL` and `VITE_TRY_INSTALL_PL` (how to install it on a server, in English and Polish) and `VITE_TRY_SITE` (back to the website). An empty value hides the link. All file addresses are relative, so the folder works under any path.

## Test

`npm run build && npm run build:try && npx tsx tests/e2e-try.ts`. The test serves `dist/try` as plain files and fails when anything else is asked for.

## On GitHub Pages

`.github/workflows/demo.yml` builds this demo from the main branch and puts it on GitHub Pages. It runs only in a public repository with Pages switched on (Settings, Pages, Source: GitHub Actions), so a private copy does nothing. A fork gets its own demo the same way.
