# The desktop app

The same board in its own window, for a Mac and for Windows. Nothing else has to be installed: no Node, no Docker, no browser tab. This page is for people who build or change it. The guide for people who use it is [DESKTOP-GUIDE.md](DESKTOP-GUIDE.md).

## What it is

- `desktop/main.mjs` (Electron) starts `dist/server.mjs --local` as a second process of its own and shows it in a window. The page has the same rights as in a browser: no Node, no bridge to the system, and it cannot leave the board's own address. Links open in the person's own browser.
- The server part is the ordinary server in local mode: `src/server/local.ts`. One owner, no accounts, no passwords. The Docker image and the main `package.json` know nothing about Electron.
- Boards are kept in `~/Library/Application Support/Handy Board` on a Mac and in `%APPDATA%\Handy Board` on Windows (`DATA_DIR` overrides it). What the window itself remembers (size, place) is in `window/` inside that folder. `app.log` is the server's output, without the owner's entry link.
- The port is 34730 when it is free, the next free one otherwise (`PORT` overrides it). A second start brings the first window back.
- Without a window the same thing runs as `node dist/server.mjs --local` and opens the browser.

## Who is who

| | How the server knows | What they can do |
| --- | --- | --- |
| The owner | The session from the entry link `/local#token` (`DATA_DIR/local.json`), and only in a request made on this computer | Everything |
| An agent | A token or OAuth, and only in a request made on this computer | What the owner allowed |
| A guest | A board link, a name, and the way in is open (network or tunnel) | One board, as the link says |

"Made on this computer" (`near` and `nearBy` in `src/server/auth.ts`) means: the connection comes from a loopback address, the `Host` header is a loopback address, and there is none of the headers a tunnel or proxy adds (`Forwarded`, `X-Forwarded-For`, `X-Forwarded-Host`, `X-Real-IP`, `CF-Connecting-IP`). A tunnel program runs on this computer too, so the address of the connection alone says nothing: the headers do. The tunnels the app starts itself lead to **a door of their own**: a second port on 127.0.0.1, picked anew at every start (`gate` in `local.ts`, `gates` in `auth.ts`). Whoever comes through it is a guest, whatever the request says about itself, so not even the service that runs the tunnel can pass for the owner. Only a tunnel the owner runs by hand leads to the main port, and there the headers decide.

Rules in local mode (`guardLocal` in `src/server/local.ts`, the socket check in `src/server/index.ts`):

1. **The owner's session counts only on this computer.** The same cookie sent through a tunnel or from the network is nobody.
2. **Agents only on this computer.** `/mcp`, `/oauth/*`, `/.well-known/oauth-*`, `/api/v1/*`, `/api/oauth/*`, `/api/tokens*` and `/connect` answer `403 this_computer_only` to everything else, also with a valid token. A tunnel is for people on a board, not for programs.
3. **Closed means closed.** While neither the network nor a tunnel is open, every request that is not made on this computer gets `403 closed`. Closing a way disconnects the guests who came that way.
4. **Rate limits keep guests apart.** A request through a tunnel is counted by the address the tunnel reports, as `far:…`, never as the owner. That address is the last one in `X-Forwarded-For`, which the tunnel writes itself; `CF-Connecting-IP` and `X-Real-IP` count only when there is no such list, because through a tunnel that is not Cloudflare's a guest can send them. A tunnel of your own has to pass the visitor's address on in `X-Forwarded-For`. If it does not, all guests are counted together, one of them can use up the tries of all, and the program says so once in its log.
5. **The question about an agent's access** appears only for requests started on this computer, and only in the owner's window.

Tests: `tests/host.ts` (with a pretend tunnel program, `tests/tunnel-fake.ts`), `tests/local.ts`, `tests/e2e-desk.ts`, `tests/e2e-move.ts`. On a real Windows: `tests/live-win.ts` installs the program from the `.exe`, uses it and removes it; it runs on GitHub, by hand (Actions, windows app). By hand: `tests/live-move.ts` moves a guest between two real tunnels; with the packaged Mac app and a real tunnel: `tests/live-desk.ts`.

## Hosting

State and endpoints are in `src/server/local.ts`, the window is `src/client/board/Host.tsx` (inside "Share"), the hook is `src/client/local.ts`.

- `GET /api/local` gives the state: `lanOn`, `lan`, `tunnelOn`, `tunnelState` (`off`, `starting`, `ready`, `reconnecting`, `broken`), `tunnelError` (`no_tool`, `offline`, `busy`, `timeout`, `failed`, `late`, `unseen`, `own`, `hidden`), `tunnelSeen` (the address has answered from the internet; only then is there a link), `tunnelNew` (the address changed and the owner has not copied it yet), `tools`, `guests`, `awake`.
- `POST /api/local/lan`, `/tunnel`, `/told`, `/own`, `/folder`, `/quit`, `GET /api/local/backup`: owner only.
- **Tunnel programs** are looked for in the data folder and in `PATH` (the app adds `/opt/homebrew/bin`, `/usr/local/bin` and `~/.local/bin`), again every two seconds while the window asks, so a program installed a moment ago is found without a restart. `TUNNEL_PATH` replaces the list of folders (tests). Nothing is ever downloaded.
- **cloudflared** is started as `cloudflared tunnel --config <DATA_DIR>/tunnel.yml --no-autoupdate --metrics 127.0.0.1:0 --url http://127.0.0.1:DOOR` (the port for guests, see above). The empty `tunnel.yml` is there on purpose: without it the program reads the person's own `~/.cloudflared/config.yml`, and a quick tunnel then fails or leads somewhere else. The address is read from the output, the connection from the program's `/ready` page (`readyConnections`).
- **Ready means the address answered.** A connected tunnel program is not yet a way in. On 30 December 2026 `cloudflared` 2025.2.1 reported a registered connection for several tunnels in a row while their addresses did not exist in DNS and answered 530 at Cloudflare's edge. So the server asks `<address>/api/local/ping` itself (`see` in `local.ts`), first after four seconds, because a name asked for too early is remembered as missing for a minute. The state stays `starting` and no link is shown until its own answer comes back. After 90 seconds without one `tunnelError` is `late` (the state stays `starting`): Cloudflare publishes the names of quick tunnels with a delay, sometimes of many minutes ([cloudflared issue 1835](https://github.com/cloudflare/cloudflared/issues/1835)), and starting again would only begin a new wait. After 40 minutes the state is `broken`, `unseen`; the program is left running and asked every 15 seconds, and the first answer makes it `ready`. On a network that opens encrypted traffic this check can fail although guests would get through.
- **A tunnel never outlives the app.** Closing the app ends it. If the app is ended by force or crashes, the system ends it: on macOS and Linux a tiny shell holds the other end of a pipe and stops the tunnel program when the pipe breaks (`leash` in `local.ts`), on Windows the programs a Node program started end together with it. A second start of the app asks the program on the old port for a word that follows from `local.json`, so a stranger on that port is not taken for the board.
- **When it breaks:** the program is started again after 2, 5, 15, 30, 60 and 60 seconds. A new start means a new address: `tunnelNew` is set and the window says so. A program that is alive but has had no connection for two minutes is restarted. After sleep the first look happens at once.
- **Awake:** while guests can come in, the window process holds `powerSaveBlocker('prevent-app-suspension')`; without a window, a small program of the system does it and ends together with ours (`src/server/wake.ts`): `caffeinate -i` on a Mac, PowerShell holding `SetThreadExecutionState` on Windows, `systemd-inhibit` on Linux where there is one. A closed lid still wins, and the window says so. A tunnel that ended for good (no program for it, given up after several tries) keeps nobody awake. The program looks after what it shares every five seconds only while something is shared, and the window asks whether an agent wants access only while it is visible; when an agent asks, the app brings the window to the front and the question is there at once.
- **ngrok** is used when `cloudflared` is missing and `ngrok` is installed; the question before the tunnel names the company. ngrok was not checked live.
- **Pinggy** goes over `ssh`, which macOS and Windows have, so there is nothing to install. It is offered in the list, never picked by the program itself. It closes after 60 minutes (`until` in the state), shows visitors a warning page first, and puts the IP number of the owner's network into the address. The owner's ssh keys and settings are not used. It hands out two addresses; `run.pinggy-free.link` was blocked by a Polish network on 30 December 2026, so only `free.pinggy.net` is taken. localhost.run was removed: the same network blocks it.
- **Moving guests to a better tunnel** (`follow`, `handOver` in `local.ts`, `src/server/move.ts`, `src/client/moving.ts`). Behind a tunnel with a time limit (`mins`, today Pinggy) cloudflared is started in the background (`heir`; `follow` in the state). Once its address answers, it becomes the tunnel of the program, the first one is left to run out (`former`, `moved.until`), and every page at the old address gets `{t:'move', from, to, until}`. A page waits for a quiet moment (no open editor, drag or window, a hand at rest for two seconds; random delay up to six seconds), checks that its browser reaches the new address, sends what is left and asks `POST /api/boards/:id/move` for a ticket. The ticket works once, for two minutes, for one board, at `POST /api/boards/:id/arrive`, and gives the same guest a session at the new address; the settings of the page and the view travel with it. Old links lead to the new address while the old tunnel lives. From one Pinggy tunnel to another this cannot work: the warning page of the second stops the WebSocket. In local mode the content policy allows pages to ask `*.trycloudflare.com`. Test: `tests/e2e-move.ts`.
- **One way in for all boards.** The button at the top of the list of boards shows its state and changes it. The last service chosen is kept (`local-tool`), and with "Connect as soon as the program starts" (`local-auto`, off at first, `POST /api/local/auto`) the tunnel opens together with the program.
- **An own address** (`POST /api/local/own`, https only): the owner runs a tunnel of their own. The server asks `<address>/api/local/ping` and gives out links only when the answer is its own. If the answer shows that the request looked as if it was made on this computer, the tunnel hides where guests come from; the state is `broken`, `hidden`, and no link is given. `TUNNEL_CHECK` says where to ask instead (tests).
- **An address in the owner's domain at Cloudflare** (`src/server/domain.ts`, `POST /api/local/domain` with `start`, `replace`, `cancel`, `forget`; `joining` and `domain` in the state). The app runs `cloudflared tunnel login` with a home folder of its own (`cloudflare` in the data folder), the owner agrees on Cloudflare's page, then the app makes a tunnel and its DNS record. The consent (`cert.pem`) can change the whole zone, so it is deleted at once; only the key of that tunnel stays. It is also deleted when the owner presses Cancel (the app waits until `cloudflared` has really ended, so nothing is written afterwards), when a step fails, when the question about a record waits longer than 15 minutes, when the app closes, and at the next start. A record that exists is changed only after a question. What was made is taken back when a later step fails. An address that works stays until the new one works: the key of the new tunnel waits in `tunnel.new.json` and takes the place of `tunnel.json` only after the DNS record was made. The steps run with the same guard as a tunnel, so they do not outlive the app. Test: `tests/host.ts`; `tests/live-domain.ts` tries it with a real account, by hand.
- The QR code is drawn by `src/client/qr.ts`.

What Cloudflare says about quick tunnels (read on 30 December 2026, <https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/trycloudflare/>): for testing and development, 200 requests in flight at most, no Server-Sent Events, no promise of availability. The board talks over one WebSocket per person, and a large group fetches fewer pictures at once (`PICTURES` in `rooms.ts`), so a workshop fits, also when everybody comes in at the same moment (`tests/entry.ts`). Cloudflare does not say whether open WebSockets count; the test assumes they do. The setup of a named tunnel in the guide follows "Create a locally-managed tunnel" on the same site.

## Agents

The window is `src/client/board/Agents.tsx`. It shows lines to copy and the list of connected programs (`/api/tokens`: active in the last 100 seconds, last seen). The app never writes into the settings of another program and offers no one-click install.

Each form was read in the documentation of its maker on 30 December 2026. A program whose form could not be confirmed there goes under "Another program".

| Program | Form | Source |
| --- | --- | --- |
| Claude Code | `claude mcp add --transport http --scope user <name> <url>`, `claude mcp login <name>`, `claude mcp remove <name>` | <https://code.claude.com/docs/en/mcp> |
| Codex | `~/.codex/config.toml`: `[mcp_servers.<name>]`, `url = "…"`; `codex mcp login <name>` | <https://developers.openai.com/codex/mcp> |
| Cursor | `~/.cursor/mcp.json`: `{"mcpServers": {"<name>": {"url": "…"}}}` | <https://cursor.com/docs/context/mcp> |
| VS Code | `{"servers": {"<name>": {"type": "http", "url": "…"}}}` through "MCP: Open User Configuration", or `code --add-mcp '{…}'` | <https://code.visualstudio.com/docs/agents/reference/mcp-configuration> |
| Antigravity CLI | `agy mcp add --type http <name> <url>`, `/mcp` then "Authenticate", `agy mcp remove <name>` | <https://antigravity.google/docs/cli/mcp> |
| Claude Desktop | Not possible: custom connectors are reached from Anthropic's servers, which cannot see `127.0.0.1` | <https://support.claude.com/en/articles/11175166> |

Notes: on that day the Cursor address forwarded to a page of another product name; the file name and form above are as documented there, the name on the list stays "Cursor" until the change is clear. Gemini CLI is documented as replaced by Antigravity CLI. The `code --add-mcp` line is not shown on Windows because of its quoting.

## Desktop manners

- **A copy of all boards** (File → Save a copy of all boards) is a `.zip` with one board file for each board. Next to the elements and pictures a board file from this copy carries its comments and the plan of its workshop (`comments`, `plan`); an older program reads such a file too and simply leaves these out. "Import file" brings them back through the usual checks (`boardFromFile` in `src/server/boards.ts`). Nobody can know who wrote a comment in a file, so an imported comment is tied to no account of the server (no person here can edit it as their own) and its name says "(import)". Saved versions, votes, the trash, settings and connected agents are not in the copy: for those, copy the folder.
- Menu: File (all boards, save a copy of all boards, show the folder, quit), Edit, Window, Help. The menu follows the language chosen in the page, in all six languages. Undo and page zoom are left to the board.
- The window remembers its size and place. A second start, or a click on the icon, brings the one window back. Closing the window ends the program; if guests can come in, or something on the open board has not reached the program yet, the page asks first (`window.handyLeave`). A page that hangs is not waited for when nothing is shared (`mayClose` in `desktop/place.mjs`).
- The frame of the window is light or dark like the look chosen in the settings, also right after it is changed there.
- The log is `app.log` in the folder of the boards. When it passes 2 MB it becomes `app.log.1` and a new one starts.
- Copy of all boards: `GET /api/local/backup`, one `.zip` written by `src/server/zip.ts` (compressed with Deflate), read back by "Import file" (`src/client/zip.ts`).
- No update check and no statistics. `src/client/pages/About.tsx` says so; change both together.
- Without internet everything works except tunnels, link previews, YouTube films, webhooks to outside addresses and outside AI.

## Installing without a paid signature

The installers are not signed by a developer known to Apple or Microsoft, so the system asks once. The Mac app is signed for its own integrity only (`identity: '-'`).

**Mac.** Open the `.dmg`, drag the app to Applications, open it. The system says it could not verify the app. Close that window, open System Settings → Privacy & Security, scroll down and choose **Open Anyway**.

**Windows.** SmartScreen may show "Windows protected your PC". Choose **More info**, then **Run anyway**.

`release/desktop/SHA256SUMS.txt` is written with every build. Publish the lines next to the downloads; the guide tells people how to compare them.

## Building

```bash
npm ci && npm run build
cd desktop && npm ci
npm run dist                # for this computer
npm run dist -- win-x64     # for Windows, also from a Mac
```

The installers go to `release/desktop`. `npm start` runs the app without packing it. A build for another system needs the picture maker for that system (`@resvg/resvg-js-…`): it is taken from `node_modules` or fetched with `npm pack`.

## Checked with real tunnels

On 31 December 2026, with a clean data folder and nothing set up:

- **Mac:** Pinggy ready after 5 seconds, a quick Cloudflare tunnel after 87 seconds (12 minutes the day before). 40 guests at once, nobody dropped.
- **Windows (a machine of GitHub in the USA, `tests/live-host.ts`):** Pinggy ready after 2 seconds, Cloudflare after 34. 30 guests from Poland at once, nobody dropped. A person came in from a browser on a Mac and from an iPhone in the simulator.
- **An own domain in Cloudflare:** the same speed as the free address; the address stays.
- **Ended by force (Mac, the packaged app, Pinggy and Cloudflare):** the tunnel program is gone after at most four seconds, the port is closed and the old address leads nowhere.
- **An agent (Mac, the packaged app):** Claude Code connects with the two lines from the window (`claude mcp add`, `claude mcp login`; `tests/live-agent.ts`). Working from its own window it has a named cursor, adds notes and comments; written to from the AI panel it answers there.

The numbers for people who run a workshop are in `docs/DESKTOP-GUIDE.md`.

## Not checked

- **Windows on a person's own computer.** On 31 December 2026 `tests/live-win.ts` passed on a Windows machine of GitHub: installing, the first start, a note, a picture, a guest over the address of the network, closing, a restart, a folder with Polish letters, removing. The installer was built there; the one built on a Mac from the same files was not run. Not seen by anyone: the warnings of SmartScreen, the question of the firewall, `cloudflared.exe` in the data folder. Those steps in the guide follow the documentation of Microsoft and Cloudflare.
- A Mac with an Intel chip, and a Mac without Homebrew (the downloaded `cloudflared` file in the data folder).
- ngrok (also whether its warning page gets in the way of the address check).
- The other agent programs from the table (Claude Code was checked): the forms are from their documentation, the connection itself is tested with the MCP SDK.

## A folder that starts without installing

The same code can also be packed as a folder with a start file, for Windows, macOS and Linux. It opens the board in the browser and keeps the boards in the `data` folder next to it. Only the package for a Mac with an Apple chip has been tried so far.

```bash
npm ci
npm run pack                                  # for this computer
npm run pack -- win-x64 linux-x64 darwin-x64  # for others; downloads Node from nodejs.org and checks its checksum
```

The packages land in `release/`.
