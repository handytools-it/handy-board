# Looking after your server

How to install: [INSTALL.md](INSTALL.md). The settings are described in `.env.example`.

## Everyday tasks

| Task | Command |
| --- | --- |
| Backup | `./deploy/backup.sh` |
| Restore | `./deploy/restore.sh backups/board-DATE.tar.gz` |
| Forgotten password | `./deploy/reset-password.sh person@example.com` prints a one-time link. For other people an administrator can copy it in Settings, People |
| Accounts | By invitation. Roles, passkeys, a second step, sign-in with Google: [ACCOUNTS.md](ACCOUNTS.md) and [ROLES.md](ROLES.md) |
| A board from a file | The JSON export of a board carries its pictures and PDF files, up to 40 MB together, without comments and votes. Bring it back with Import file on the home page, or on the server: `./deploy/import-board.sh board.handyboard.json [person@example.com]` |
| Demo | For a public address use `DEMO=mail`: visitors confirm an e-mail, visits are short and there is a queue ([DEMO.md](DEMO.md)). `DEMO=on` adds a "Try it without an account" button and the address `/demo`. Each visitor gets an account of their own for `DEMO_DAYS` days (7), then it goes with its boards. It sees no other boards, uses no shared AI key, sets no webhooks, holds 12 boards and files up to 5 MB. It can connect its own agent over MCP. Visitors first see what happens to their data. Set `OPERATOR_NAME` and `OPERATOR_CONTACT`, so that they also see who runs the server and where to write; in the EU the law asks for it. If you run a public demo, you answer for that data and for what people upload: read the text on `/about` and check that it is true for your server |
| About page | `/about` shows the version, the licence and the source code. If you change the program and offer it to others for their own work, put the address of your version in `SOURCE_URL` (see [What you may do](WHAT-YOU-MAY-DO.md)). The link to the original program stays |
| Logs | `docker compose logs -f` |
| Show the setup link again | `docker compose logs \| grep setup` |

## Good to know

- **Private writing** hides notes on screen and from agents. The text still reaches other browsers as part of live sync, so do not use it for real secrets. Votes are different: they stay on the server until the vote ends.
- **Hidden elements and covered frames** work the same way: people see a plate with a closed eye instead of the content, and it is left out of search, pictures and agents of people without edit rights, but a determined person could find them in the browser's data.
- **Typing hold:** a note is held while somebody types in it and for up to a minute after they last typed, clicked or scrolled there, or until they close the tab. A table is held as a whole.
- **PDF:** the browser that adds the file draws the pages and reads the text; the server only stores them. Scanned documents without a text layer can be viewed, but agents cannot read their text. Files up to 50 MB (`MAX_UPLOAD_MB`).
- **Size limits:** one board holds up to 10 MB of content (`MAX_BOARD_MB`, tens of thousands of notes; a board that was already bigger still opens and can be worked on) and 500 MB of files (`MAX_BOARD_FILES_MB`). Demo accounts get 4 MB for each board and 20 MB for all their files.
- **Who can do what:** people with an edit link are trusted with the content of the board, including comments. They cannot reach other boards, accounts or sharing.
- **How many people:** made for up to 40 people on one board, and it still works with 200. In a test on a small server, 200 people editing one board used 9% of one processor core and 141 MB of memory. Up to 20 people see every movement live; above that, what somebody moves jumps to its new place when they let go; above 50, the cursors of ordinary participants are not shown. From 14 people on, each page fetches fewer pictures at once, so that a large group does not block the line; small copies always come first.
- One server process holds all boards. That suits teams, not a public service for thousands.
- **Backups** made by `./deploy/backup.sh` hold the boards and files, not `.env`. Keep a copy of `.env` somewhere safe: without `APP_SECRET` the stored AI keys, second steps and webhook secrets cannot be read.
