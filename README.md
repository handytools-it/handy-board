<img src="public/icon.svg" width="72" alt="">

# Handy Board

*[Po polsku](README.pl.md)*

A shared whiteboard you host yourself. People and AI agents work on the same board, at the same time.

**[Try it in your browser](https://handytools-it.github.io/handy-board/)**: no account, nothing is sent anywhere. This demo is built straight from the code you see here. The same one is on [handytools.it](https://handytools.it/board/), next to a demo for a group.

![A board with a retrospective: frames with sticky notes, tools on the left, the workshop bar on top](docs/pictures/board.png)

- **For people:** sticky notes, shapes, connectors, frames, drawing, images, GIFs, PDFs with a reading view, tables, task cards, comments with replies, templates, voting, a timer, a picker wheel, version history. While one person types in a note, others see who it is and cannot change it. Works on phones, and without a mouse: every board is also a list you can walk through with the keyboard or a screen reader. Guests join by link and only enter a name.
- **For the host:** cover a frame and reveal it when its time comes, lock things so that only hosts can unlock them, present frames as slides while people follow on their own screens.
- **For agents:** a built-in MCP server. An agent gets its own cursor and name. When you invite it, you choose whether it changes the board at once or only *in pencil*: then its changes are a draft until somebody accepts them. Its latest changes can be undone in one click.
- **Your own AI:** the built-in assistant runs on your key (Anthropic, OpenAI, Gemini, Mistral, OpenRouter) or on a local model (Ollama, LM Studio, anything OpenAI-compatible). No model, no AI, and everything else still works.
- **Your language:** Polish, English, German, Spanish, French and Brazilian Portuguese, or your own from a file. See [docs/TRANSLATIONS.md](docs/TRANSLATIONS.md).
- **Small:** one container, one SQLite file. No telemetry.

![A workshop plan next to a board: steps with minutes, a kind of work and a frame](docs/pictures/workshop.png)

## Three ways to have it

| | What you need | Good for |
| --- | --- | --- |
| [An app for Mac or Windows](#the-app) | nothing else | your own boards, a workshop hosted from your computer |
| [From the source](#quick-look-on-your-own-computer) | Node 22.13 or newer | a quick look |
| [Your own server](#install-on-a-server) | Docker | a team that uses it every day |

### The app

[Download it here](https://github.com/handytools-it/handy-board/releases/latest): for a Mac with an Apple chip and for Windows (64-bit). It has no paid signature from Apple or Microsoft, so **the system warns you the first time** that it does not know the maker. The [guide](docs/DESKTOP-GUIDE.md#install) says why, what to click and how to check that the file is ours.

Nobody else can reach your boards until you press Share. Then people come in with a link, in their browser: over the same Wi-Fi, or over the internet through a tunnel.

### Quick look on your own computer

```bash
git clone https://github.com/handytools-it/handy-board.git
cd handy-board
npm ci && npm run build
node dist/server.mjs --local
```

The board opens in your browser. No server, no account.

### Install on a server

You need Docker with Compose, and a domain that points to the server. Get the code with `git clone https://github.com/handytools-it/handy-board.git`, then in its folder:

```bash
./deploy/install.sh board.example.com
```

Any web server can stand in front of it: Caddy, nginx, Apache, Traefik or a proxy manager. The script creates secrets, builds and starts the app on `127.0.0.1:3030` (or the next free port), finds the web server you have, prints what to add to it, and shows a one-time link where you create the account that owns the server.

| Your server | Add |
| --- | --- |
| No web server yet | `--https` brings its own, with a certificate |
| Caddy | `--caddy` writes the lines to your Caddyfile, with a backup |
| Traefik | `--traefik` |
| No Docker, no domain, or something else | [docs/INSTALL.md](docs/INSTALL.md) |

Run the same command again to update. If the board is running, it makes a backup first.

From your own computer, over SSH: `./deploy/push.sh user@server board.example.com`, with the same options. Not sure whether the server is ready? `./deploy/check.sh user@server board.example.com` looks at SSH, DNS, Docker, the web server and free space, and changes nothing.

Backups, a forgotten password and limits: [docs/SERVER.md](docs/SERVER.md).

## Guides

| For people who use it | For people who run it | For people who build with it |
| --- | --- | --- |
| [Running a workshop](docs/WORKSHOP.md) | [Installing](docs/INSTALL.md) | [HTTP API](docs/API.md) |
| [AI agents on a board](docs/AGENTS.md) | [Looking after your server](docs/SERVER.md) | [Plugins: your own elements](docs/PLUGINS.md) |
| [The app for Mac and Windows](docs/DESKTOP-GUIDE.md) | [Accounts](docs/ACCOUNTS.md), [roles](docs/ROLES.md), [spaces](docs/SPACES.md) | [An example: Jira](examples/jira-sync) |
| [Who can do what](docs/WHO-CAN-WHAT.md) | [A public demo](docs/DEMO.md) | [How it is put together](docs/ARCHITECTURE.md) |

Help is in the program too, and the guides are also on [handytools.it/docs](https://handytools.it/docs/).

## How finished is it

Version 1.0 is the first public release. It is young and few people have used it so far. The automatic tests run in Chrome; reports from other browsers and phones are welcome. What is in and what is not: [docs/ROADMAP.md](docs/ROADMAP.md). What changed: [CHANGELOG.md](CHANGELOG.md).

Private writing and covered elements hide things on the screen of people who take part, but a person with technical skills can read them in their own browser. Do not use them for real secrets.

## Take part

- **Something does not work, or you have an idea:** [open an issue](https://github.com/handytools-it/handy-board/issues/new/choose).
- **You want to change something:** read [CONTRIBUTING.md](CONTRIBUTING.md) and send a pull request. The maintainer reviews and approves every change before it gets in.
- **You found a security hole:** please [report it privately](SECURITY.md).

```bash
npm ci
npm run dev        # app on http://localhost:5173, server on 3030; the setup link is in the log
npm run typecheck && npm test
npm run build && npm run build:try && npm run test:e2e   # needs Chrome; set CHROME=/path/to/chrome if it is elsewhere
```

## Licence

Copyright (C) 2026 Handy Tools and contributors (see [AUTHORS](AUTHORS))
SPDX-License-Identifier: AGPL-3.0-or-later

This program is free software: you can redistribute it and/or modify it under the terms of the GNU Affero General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version. It comes with no warranty. See [LICENSE](LICENSE).

On top of the AGPL you get an additional permission, the [Own-Use Exception](LICENSE-EXCEPTION), and a rule about the [name](TRADEMARKS.md).

In short: use it, change it, host it.

- **You may keep your changes to yourself** when you use the board for your own work, also together with guests. Example: you add your company's sign-in and run a paid workshop for clients.
- **You share your changes** when you give others a changed board for work of their own. Example: you sell access to it. The same when you hand somebody a changed copy.

More examples and answers: [What you may do](docs/WHAT-YOU-MAY-DO.md).

The templates in the group Liberating Structures use methods by Henri Lipmanowicz, Keith McCandless and Nancy White from [www.liberatingstructures.com](https://www.liberatingstructures.com/), under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The arrangement and the words are ours; those boards may also be used under CC BY-SA 4.0.

Libraries and fonts by other people keep their own licences. Every build writes them, with full texts, to `THIRD-PARTY-NOTICES.txt`.

Much of this code was written with AI coding assistants, directed, reviewed and tested by a person. Contributions follow [docs/OPEN-SOURCE.md](docs/OPEN-SOURCE.md); see [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).

YouTube and all other product and company names used here are trademarks of their owners. They are named only to say what this software works with. Names of workshop methods in the templates may be trademarks too; they are used only to say which method a template is for. This project is not affiliated with, endorsed by or sponsored by any of them.
