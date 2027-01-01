# Changes

What is new for people who run or use the board. The newest version is on top. Before an update make a backup: `./deploy/backup.sh`.

## 1.0.4 (1 January 2027)

- **Your board and the AI of other people:** nobody but the person who owns or manages a board can bring an agent, the assistant, a token or a webhook to it, until you switch on **Others may use their own AI** under **Share**. It is off on every board, **also on the ones you have now**: if a colleague's agent or program works on your board, switch it on.
- **Guests with a link** no longer accept, reject or undo what an agent did. Their menu is shorter: no window about access, no version history, and the slides button says that only they see the slides.
- **Everybody coming in at once:** forty people can open a large board full of photos at the same moment, also through a free tunnel. Small copies of the pictures come first, and a large group shares the line instead of blocking it. The sharing window says how many people each way is good for; more in [the guide](docs/DESKTOP-GUIDE.md#how-many-people).
- **Smaller ones:** the slide counter stays in one line on a phone, and keyboard shortcuts are not offered there. While the app waits for Cloudflare, it says that the **Authorize** button appears only after you click your domain.

## 1.0.3 (1 January 2027)

Fixes after a third review and long tests. **If you run your own server, update it.**

- **Nobody's work goes away after a break in the network:** two people who changed different cells of a table, different places of a document or the same new note without seeing each other now both keep their changes. The next key in an open document no longer removes what somebody else wrote meanwhile. Very long texts are put together just as carefully.
- **Undoing an agent** leaves what people changed after it.
- **Speed:** an agent or a program that places many things next to others on a big board no longer holds up the server.
- **Workshops:** deleting an earlier step of a running plan leaves the running step alone. A PDF never shows what lies under a covered frame, also while the host looks under the covers. Cutting a frame or a table takes along what lies on it.
- **After a crash or with a full disk:** answers to a question stay until the result is saved, a tab that comes back keeps its work until the server has written it down, and programs that follow a new board are told to read it again.
- **Copies and webhooks:** a copy read back keeps long comment threads, and comments and the plan of a board without elements. A webhook sends after a restart what had not arrived before it.
- **For administrators:** the Docker image is scanned for known holes every week, and it no longer contains npm, corepack and yarn, which the program does not use.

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
