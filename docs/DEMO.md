# A public demo

Two ways, set with `DEMO` in `.env`:

- `DEMO=on`: one click gives a visitor an account for `DEMO_DAYS` days. Good for a few friends.
- `DEMO=mail`: a visitor confirms an e-mail address first. Good for an address that everybody knows, because it keeps a small server safe.

## How DEMO=mail works

1. The visitor enters an address on `/demo` and gets a letter with a link. It works for 30 minutes. Opening the link only shows a page; the visit starts with a click, so programs that check letters use nothing up.
2. A visit lasts `DEMO_MINUTES` (60). One address gets one visit a day and `DEMO_VISITS_A_WEEK` (3) in seven days. A new "day" begins 20 hours after the last start.
3. At most `DEMO_SEATS` (40) visits run at once. The others wait in a queue. When a place is free, the first person gets a letter, and the place is kept for 20 minutes (15 when more than ten people wait). Who misses it goes to the end of the queue once, then out. An address stays in the queue for 24 hours at most.
4. A visit with no activity ends after 15 minutes when somebody waits, after 30 when nobody does. Work of guests and agents counts as activity.
5. When nobody waits, a visit gets longer by itself in steps of 15 minutes, up to twice `DEMO_MINUTES`.
6. When the server is very busy, short of memory or short of disk, nobody new comes in until that passes.
7. A board takes `DEMO_PEOPLE` (20) people with its owner. An account may have `DEMO_AGENTS` (2) AI agents.

Between visits the boards are closed, also for guests and agents. Only the owner of the server, and people whose role includes the demo, can still look at them (Settings → Demo accounts, `docs/ROLES.md`). They change nothing, and a visitor who is on the board sees them on the list of people. The demo says so before a visit starts. **Say it in your own terms and privacy page too.** The account goes with its boards `DEMO_DAYS` days after the first visit.

## Signing in on a demo server

With `DEMO=mail` the sign-in page is hidden. Visitors see only the demo, and the addresses for signing in answer as if they did not exist. People with an account sign in at a secret address:

```bash
./deploy/signin-link.sh
```

Run it on the server, or `ssh SERVER handy-board/deploy/signin-link.sh` from your own computer. Save the address as a bookmark. It only opens the sign-in page: the password and the second step are still needed. An administrator sees it in Settings → Signing in, can change it there, and can show the sign-in page to everybody again. With `DEMO=on` the page is visible unless an administrator hides it. The code of the app is open, so anyone can read that such an address exists, but not what it is.

`SITE_URL` is the website the server belongs to. The pages outside a board then have a way back to it.

`INSTALL_URL` (how to install the program) and `TRY_URL` (a demo that runs in the browser alone) are shown to visitors as ways to go on: on `/demo`, in the queue, after a visit, and under "The full version" on the list of boards and in the clock. Without them nothing is shown.

## The mailbox

`SMTP_HOST`, `SMTP_PORT` (465, or 587 with STARTTLS), `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`. On a server installed with `deploy/push.sh`, run this on your own computer. It asks for the password, checks it and saves it on the server:

```bash
./deploy/set-mail.sh SERVER hello@example.com SMTP_HOST
```

Then set `DEMO=mail` in `.env` and start the board again. The server sends at most 120 link letters an hour, four an hour and ten a day to one address. Letters about a free place in the queue are not counted here.

## What is stored

The address as plain text only while a letter may have to go to it: until the link is used or goes out of date, or until the end of waiting in the queue. For counting visits the server keeps a keyed hash of the address for seven days from each visit. Backups made with `deploy/backup.sh` hold no demo accounts, boards or addresses. What a visitor wrote on somebody else's board belongs to that board and stays in its backup.

You collect addresses, so you have to say who you are. `DEMO=mail` does not start without `OPERATOR_NAME` and `OPERATOR_CONTACT`. In the European Union the name has to be a person or an organisation, not a brand (Article 13 GDPR). `OPERATOR_INFO_URL` and `OPERATOR_TERMS_URL` link to your own pages.

Code: `src/server/demo.ts` (rules), `awake.ts`, `agents.ts`, `mail.ts`, `src/client/pages/Try.tsx`. Test: `tests/demo-mail.ts`.
