# Open source rules

These rules apply to everybody who changes this project: the owner, people from outside and AI agents. Their aim is that anyone can safely use the code, change it and pass it on.

The licence of the project is three files: `LICENSE` (GNU AGPL, version 3 or later), `LICENSE-EXCEPTION` (what we allow on top of it) and `TRADEMARKS.md` (the name). `docs/WHAT-YOU-MAY-DO.md` explains them. By contributing a change you agree to release it under the same terms.

These are working rules, not legal advice. When in doubt, ask in an issue before you add code.

## 1. Licences of dependencies

**Fine without asking:** MIT, ISC, BSD-2-Clause, BSD-3-Clause, 0BSD, Apache-2.0.

**Fine after agreeing in an issue:**

- MPL-2.0, only as a separate, unchanged library. A release names the address of its source code.
- Fonts under SIL OFL 1.1 or Apache-2.0.
- Any other licence on the OSI list, except the GPL family below.

**Not allowed:**

- code without a licence, or "for viewing only",
- licences that forbid commercial use (for example CC BY-NC),
- SSPL, BUSL, Elastic License, Commons Clause,
- GPL-2.0-only. This includes fonts and files inside libraries. That is why we leave the Liberation fonts out of PDF.js; the build makes sure they do not come back,
- GPL, LGPL and AGPL code of other projects linked into our program. This is a rule of the project: such code has conditions of its own, and our exception cannot loosen them,
- code copied from forums and blogs without a clear licence.

Dependencies used only for building and testing do not go into a release. They have to be open too.

**The desktop app** carries a runtime that is not ours: Electron, with Chromium, Node and FFmpeg. FFmpeg is under the GNU LGPL, version 2.1 or later. It is a separate library file that Electron brings and that a person can replace, so it is not part of our program. The installers carry its licences (`LICENSE.electron.txt`, `LICENSES.chromium.html`) and say where the sources are (`SOURCE.txt`). The build stops when these files are missing.

**The picture maker** (`@resvg/resvg-js`) is one compiled file with about 120 Rust libraries inside. Their names, versions and licence texts are in `assets/notices/resvg`. After an update of resvg-js the build says which ones are missing there.

Describe a new dependency in the issue: what it is for, its licence, and whether it goes into a release.

## 2. Notices in releases

Every release carries information about the work of others. This covers the browser files, the Docker image and the packages.

- `THIRD-PARTY-NOTICES.txt` is made during the build. It has the name, version and full licence text of every included library.
- The build does not strip licence notices from included code.
- A package with Node inside carries Node's licence.
- Fonts have their licences in `assets/fonts/licenses`. A changed font is described as changed. We do not use a name reserved by its author for a changed version.
- Pictures of boards also use fonts that are installed on the machine, for alphabets that our own fonts lack. These fonts are not part of the project. The Docker image installs them as Debian packages (`fonts-noto-core`, `fonts-noto-cjk`, `fonts-noto-color-emoji`: SIL OFL 1.1), and each package carries its licence in `/usr/share/doc`.
- The interface links to the source code of the version that is running (the `/about` page, the `SOURCE_URL` setting). Whoever changes the program and offers it to others for their own work points this link to their own code (when that is not needed: [What you may do](WHAT-YOU-MAY-DO.md)). The link to the original stays in every case.
- A file that contains a piece of somebody else's work says so in its header: where from, which licence, what was changed.

## 3. Where content may come from

**Code.** Your own, or from a project under a licence from point 1, with the source named. We do not copy code of other whiteboards and tools, not even "for inspiration". An idea and a way of working may be repeated. The code may not.

**Interface texts and documentation.** Your own words. We do not rewrite texts, messages or help pages of other products.

**Templates.** Nobody owns a method of working. Its description in a book, a printed canvas and its artwork are another matter. Write a template in your own words and call the method by its usual name. Do not rebuild canvases or templates from other products. A canvas released under an open licence may be added only with the notice that licence asks for.

Methods taken from a source with an open licence:

- **Liberating Structures** (`src/shared/templates/liberating.ts`, 13 boards). Authors: Henri Lipmanowicz, Keith McCandless and Nancy White. Source: <https://www.liberatingstructures.com/> and the Liberating Structures Fieldbook (2026). Licence: [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), as stated on [their licence page](https://www.liberatingstructures.com/cc-license) on 31 December 2026. The arrangement of the boards and the words are ours. Our file and its translations in `src/lang` may be used under AGPL-3.0-or-later or CC BY-SA 4.0. The names of the methods stay in English. We copy no sentences, pictures or icons, and draw no icons for the structures: the authors ask for that. Every board carries the names, the licence and a link to the page of its method; keep them when you change a template.

**Pictures and icons.** Your own, from the icon set used in the project, or under CC0 or CC BY with the author and source written down. No logos of others, no screenshots of other products, no graphics from a search engine.

**Fonts.** Only with a licence that allows including them in a program. The licence file sits next to the font.

## 4. Formats of other products

Reading and writing formats of other programs is fine, so that people can move their own work. The conditions:

- The program works only on data the user already has: the clipboard, an export file, a file on the disk. It does so when the user clearly asks for it.
- Knowledge of a format comes from public documentation or a public description. Name the source in the header of the file and in the README.
- We do not copy code of that product, and do not include its graphics, fonts or templates.
- We do not use non-public interfaces, other people's credentials or automatic downloading of pages. We do not get around sign-in, limits or copy protection. When the data says its content is protected, we do not import it.
- Do not use an account in another product for work on this project in a way its terms forbid. Read the terms before you start.
- Tests use made-up data. Real clipboard contents and real exports are not added: they carry other people's content and identifiers.
- We describe the feature as unofficial. The format may change without notice.
- All code for one format is in one file in `src/shared/`. The result goes through `src/shared/valid.ts` like any other data.

## 5. Trademarks

- Names of other companies and products are written in plain text, and only to point to their product. Example: "paste a selection copied in …".
- No logos, brand colours or look of others.
- Somebody else's name does not go into the name of the project, a domain, a package or an image.
- We do not write "official", "certified", "partner" or "clone".
- The README says that names belong to their owners and that the project is not connected with them.

## 6. Data in tests and examples

- No real people, e-mail addresses, phone numbers or content of real meetings.
- E-mail addresses in `example.com` or `.invalid`. IP addresses from the ranges meant for documentation, or widely known public ones. Never the address of your own server.
- No keys, passwords, tokens, setup links or `.env` files. Not even "old" or "test" ones.
- We make test files ourselves. The pull request says how they were made.
- Screenshots in issues: only with made-up data.

## 7. Contributions made with AI

Code written with an AI assistant is welcome. The rules:

- The person who contributes the change is responsible for it. They have read it, understood it and checked it.
- Say in the pull request that AI was used, and which tool.
- Do not ask an AI to "rewrite" code or text that we may not use. That is still a copy.
- When the result looks like a piece of an existing project, look for it. If it comes from a project under a licence from point 1, name the source. If not, write it differently.
- An AI agent working in the repository follows this file just as a person does. It does not fetch other people's code to paste in, and it writes down in the pull request which public sources it used.
- Generated pictures may be added if they contain no marks of others and no recognisable people. Say in the pull request that they are generated.
- We do not claim that all the code was written by a person.

## 8. Signing a contribution

Every commit has the line `Signed-off-by: Name or steady pseudonym <address>` (`git commit -s`). It means you agree to the [Developer Certificate of Origin 1.1](https://developercertificate.org/): you have the right to contribute this change under the licence of the project. The signature is public and stays in the history.

A pseudonym is fine if it is steady and has a working address (a "noreply" address from GitHub will do). We do not accept "anonymous" or single-use signatures. An AI agent does not sign: the person who contributes the change does. Authors are listed in `AUTHORS`.

If the code was made at work or for a client, first make sure you may release it.

## 9. Checklist before a release

1. `git status` is clean. The release has no `.env`, `data/`, `release/`, local files or backups.
2. A search for secrets and private addresses in the whole tree and its history finds nothing.
3. Licences of all dependencies are on the list in point 1.
4. `THIRD-PARTY-NOTICES.txt` is fresh, and it is in the browser files, in the Docker image and in every package.
5. Packages have the three licence files of the project, the licence of Node, the licences of fonts, and the source address of libraries that ask for it.
6. The link to the source code in the interface works and leads to this version.
7. New files with pieces by others have a note in the header.
8. New texts, templates and pictures have a known origin.
9. README: the licence, the copyright notice, the sentence about trademarks, the sentence about AI.
10. Tests contain no real data.
11. Every commit since the last release has `Signed-off-by`.
12. The release notes say where the source code is and how to report a security hole (`SECURITY.md`).

## If you run your own server

These rules are about the code. Whoever runs the program for other people answers for those people's data, for the content on their server, and for the terms of the services the program connects to at their request (films, link previews, tunnels). The README describes these features and their settings. A demo for strangers works only when the person running it says who they are and how to reach them (`OPERATOR_NAME`, `OPERATOR_CONTACT`).
