# Contributing

Thank you for helping. A mistake, a question or an idea: [open an issue](https://github.com/handytools-it/handy-board/issues/new/choose). A security hole: [report it privately](SECURITY.md).

## How a change gets in

1. Before a bigger change, open an issue and describe it. That way nobody works for nothing.
2. Fork the repository, make a branch, and send a pull request to `main`. Small ones are easier to say yes to.
3. The checks run on GitHub. For a first contribution the maintainer has to start them.
4. The maintainer reads the change and approves it, asks for something, or says no and why. Nothing gets into `main` without that approval. This is one person after hours, so it can take a while.

Translations, documentation and reports from browsers and phones we could not try are as welcome as code.

## Before you send it

1. Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and the rules in [CLAUDE.md](CLAUDE.md). They apply to people as well as to AI agents.
2. Read [docs/OPEN-SOURCE.md](docs/OPEN-SOURCE.md): which licences we can use, where code, texts and pictures may come from, and how to work with AI.
3. Run the checks:

   ```bash
   npm ci
   npm run format
   npm run typecheck && npm test
   npm run build && npm run build:try && npm run test:e2e
   ```

   `npm run test:e2e` runs every server and browser test one after another and sums up at the end; `npx tsx tests/run.ts security ask` runs only the ones named. A new test file goes into the lists in `tests/run.ts` and `tests/ports.ts`.

   `npm run format` writes the code the way [Prettier](https://prettier.io) lays it out (settings in `.prettierrc.json`), so that a change shows only what was changed. The checks on GitHub run `npm run format:check` and refuse code that is laid out differently.

4. A bug fix comes with a check in `tests/`. After changing a text of the interface run `npm run lang`, see [docs/TRANSLATIONS.md](docs/TRANSLATIONS.md). When a feature changes, change its topic in the help too, see [docs/HELP.md](docs/HELP.md).
5. Sign every commit: `git commit -s`. The line `Signed-off-by: Name <address>` means you agree to the [Developer Certificate of Origin 1.1](https://developercertificate.org/): you have the right to give this change under the licence of the project. A steady pseudonym with a working address is fine, also the no-reply address from GitHub. A person signs, never an AI agent.
6. Say in the pull request whether you used AI, and which tool.
7. Every new source file starts with these two lines, in the comment style of the file:

   ```
   SPDX-License-Identifier: AGPL-3.0-or-later
   Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
   ```

You keep the rights to your work. You give it under the licence of the project: AGPL-3.0-or-later together with the Handy Board Own-Use Exception, version 1.0 (see [LICENSE-EXCEPTION](LICENSE-EXCEPTION)), and with the name terms in [TRADEMARKS.md](TRADEMARKS.md). Your `Signed-off-by` line confirms this, together with the Developer Certificate of Origin. There is no other agreement to sign.

Contributions incorporated into the Program must permit this exception. Third-party copyleft code requires review of its licence and how it is combined with the Program; ask before you add it. Separately licensed components retain their own terms. A contribution under the AGPL without this exception cannot be accepted as part of the Program.
