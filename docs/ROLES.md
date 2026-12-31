# Roles on the server

Who may look after a server, and what each person can do there. This is about the server as a whole. What somebody may do in a space or on a board is a separate matter: `docs/SPACES.md`.

## In short

- **One owner.** Whoever installs the server owns it. The owner can do everything. Nobody can delete the owner's account, sign them out, reset their password or change their role.
- **A role for each helper.** One person has one role or none. Two roles are ready: **Administrator** (everything except giving roles) and **Helper** (invites, looks after spaces, helps with signing in). The owner makes others from the list of permissions below, in Settings → Roles.
- **Only the owner gives and takes roles**, in Settings → People. An invitation never carries one.
- **Nobody with a role can touch somebody else with a role.** Helpers act only on ordinary accounts, so they cannot take over each other or climb.
- A change counts at once, also in tabs that are open.

## Permissions

| Permission | In the code | What it opens |
|---|---|---|
| Inviting people | `invite` | Making, sending and taking back invitations. An invitation can name only spaces this person leads, unless they also look after spaces. Together with `spaces` it is enough to get into any space: an invitation can go to a second account of the same person. Give both only to somebody you would let read those boards |
| Looking after spaces | `spaces` | Names of all spaces, their people and how many boards they have; adding and removing people, naming leads, deleting a space. **Not** the boards |
| Plugins and languages | `extend` | Adding and removing them for the whole server |
| Way of signing in | `signin` | Registration for everybody, Google, the hidden sign-in address |
| Demo accounts | `demo` | The list of demo visitors, looking at their boards, deleting them |
| Help with signing in | `help` | A link for a new password, switching off the second step, signing somebody out |
| Deleting accounts | `remove` | Deleting an ordinary account. Its private boards pass to the owner of the server, never to the helper |
| Shared AI models and the network | `network` | Sharing an AI key with everybody; addresses of AI models and webhooks that are not public `https` ones |

The last three are for people you trust. Whoever can reset a password can get into that account. Whoever may add addresses inside the network can make the server send requests there.

An AI key shared with everybody works only as long as the person who added it still has `network`.

## What the owner can do that no role can

- Give, change and take roles, and make new ones.
- **Step into any space** (Settings → Spaces → Step in). The owner then sees and manages its boards. It is never silent: they stand on the list of people of the space as "Server owner, here to help", and everybody who makes a space reads that this can happen. The owner's own agents, tokens and webhooks do not get these boards. The owner leaves with one click and does not count as a lead.
- **Hand the server over** (Settings → People → Hand the server over). They type the address of the new owner to confirm. The new owner has to have a way to sign in that does not depend on Google. Whoever hands it over leaves the spaces they had stepped into, and becomes an administrator or an ordinary account.

Private boards of other people stay closed, for the owner too. They pass to the owner only when an account is deleted. This is a rule of the program, not a wall: whoever runs the computer can read its database.

When the owner is gone and could not hand the server over:

```bash
./deploy/set-owner.sh person@example.com
```

Without Docker, with the server stopped: `node dist/server.mjs set-owner person@example.com`.

## Looking at boards of the demo

The owner, and people with the permission `demo`, open boards of demo visitors from Settings → Demo accounts, also between visits. They only look: no changes, no copies, no AI. While they are on a board the visitor sees "Demo host" on the list of people. The boards are not on their own list, and their agents and tokens cannot reach them.

Visitors read about it before they start and on the page "About". If you run a demo with your own terms and privacy page, say it there as well.

## In the code

- `src/server/rbac.ts` holds the permissions, the two ready roles, and `can(user, permission)`.
- In an address, `may(c, 'invite')` lets through somebody with that permission, `boss(c)` only the owner (`src/server/http.ts`). Hiding a button is never the check.
- `users.owner` marks the owner, and an index lets the database hold only one. `users.role` is `admin`, `helper` or the id of a row in `roles`.
- `other(c, permission)` in `accounts.ts` is the one place that protects the owner and people with a role.
- Changing roles, handing the server over and what touches the sign-in or the existence of somebody else's account ask for a proof of identity from the last ten minutes. Looking, invitations and the people of a space do not.
- `tests/roles.ts` reads every address of the server from the source and fails when a new one is on no list. Then it tries every address with each permission alone. `tests/e2e-roles.ts` does the same work on the screen.

## Updating and going back

An older server knew only "administrator". On the first start the administrator whose account is the oldest becomes the owner, and the others get the role Administrator. Check in Settings → People that it is the right person; if not, hand the server over.

`users.admin` is 1 only for the owner. So when an older version is started on the same file, people with a role are ordinary users there and nobody gains anything. If somebody is made an administrator in that older version, they have the role Administrator after the next update.
