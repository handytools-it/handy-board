# Changes

What is new for people who run or use the board. The newest version is on top. Before an update make a backup: `./deploy/backup.sh`.

## 1.0.2 (1 January 2027)

Fixes after a second review. **If you run your own server, update it.**

- **Memory and speed:** adding and deleting very many elements, or asking an agent to place things in a huge crowded frame, can no longer fill the memory of the server or hold it up.
- **After a crash or with a full disk:** the answers to a question stay until the result is saved; a board with unsaved changes does not go to the bin; a private note keeps its author; programs that use the API are told to read the board again when its last changes were lost.
- **Private writing:** a guest who signs in during it keeps their notes. An agent's proposal that touches somebody else's private note is accepted only by its author or the host, as a whole.
- **Large backups:** a `.zip` with all boards can now be read back up to about 4 GB, one board at a time. When some boards cannot be read, the others still come in, and you see which did not.
- **Smaller ones:** a short answer fits in a long comment thread on a nearly full board; an agent whose owner may now only look stops writing comments; when one of many invitations cannot be made, you still see what happened with the rest.

## 1.0.1 (1 January 2027)

Fixes after a security review of the public version. **If you run your own server, update it.** Nothing changes in how you use the board.

- **Rights:** a person who may edit could, with a specially made program, get a change accepted with the rights of the person who leads. That is closed. A right taken away while a request is under way now counts at once.
- **Private writing:** only the author and the person who leads can change or delete a private note; others are told why they cannot.
- **Limits:** comments count towards the size of a board, and the limits of the demo hold when many requests come at the same moment. Reading a `.zip` with boards has limits too, so a damaged file cannot fill the memory.
- **One server for one data folder:** a second one started by mistake on the same folder stops with a clear message instead of writing over the first.

## 1.0.0 (31 December 2026)

The first public version; the ones before it were private. It holds:

- a live board for people and AI agents: notes, shapes, lines, frames, tables, documents, task cards, pictures, PDFs, link cards, comments and reactions;
- tools for running a workshop: a plan, a timer, voting, questions (a choice or quiz, a cloud of words, a scale), private writing, covered elements, a wheel, raised hands and co-hosts;
- two separate rights: whoever edits works on the content, and only the owner and co-hosts lead the meeting (`docs/WHO-CAN-WHAT.md`; in the app: Help → Who can do what on a board);
- more than 70 templates in six languages, many with a ready workshop plan, among them 13 boards for [Liberating Structures](https://www.liberatingstructures.com/) with links to the authors' own pages;
- accounts by invitation, passkeys, a second step, spaces and roles;
- an MCP server, an HTTP API, webhooks and plugins;
- installation with one command behind Caddy, nginx, Apache or Traefik, or without a domain in a local network;
- an app for Mac and Windows that hosts a workshop from your own computer, in the local network or through a tunnel, and works with an AI agent installed on the same computer (`docs/DESKTOP-GUIDE.md`).
