# Spaces

A space is a shared home for the boards of a department or a project. Whoever is in a space sees all its boards at once. A new person added to the space needs nothing else.

Spaces are optional. On a server without spaces nothing looks or works differently, and a person who is in no space sees only a quiet "New space" button. The demo and the local app (`--local`) have no spaces: their addresses answer 403.

## In short

- A board belongs **either to a person or to a space**. A board of a space has no person as its owner. The person who made it is only named as its author.
- **Anybody with an account** makes a space and becomes its **lead**. A lead adds and removes people who already have an account. Somebody whose role lets them look after spaces (an **administrator** or a helper, see `docs/ROLES.md`) also makes spaces for others, names their leads, and looks after the people of every space. The **owner of the server** can step into any space, in plain sight. There is one kind of space: a department and a book club follow the same rules.
- Everybody in a space **edits** its boards, unless a board says "comment" or "only look" for people of the space.
- Who **manages** a board of a space (name, sharing, guest links, waiting room, showing somebody out, trash) is a right given on that board, to people of the space only. Leads always have it. The person who makes a board, or moves their own board in, starts with it.
- A new board made outside the tab of a space is private, as before. A board lies in one space or in none. There are no folders inside a space.

## Who may do what

On a board of a space:

| | Person of the space | Person with "Manages" on this board | Lead | Somebody outside, added to this board | Administrator outside the space |
|---|---|---|---|---|---|
| See the board on their list, open it | yes | yes | yes | yes | **no** |
| Change it | what the board allows: edit (default), comment or only look | yes | yes | what they were given | no |
| Name, sharing, links, waiting room, show somebody out | | yes | yes | | no |
| Trash, and bringing it back | | yes | yes | | no |
| Say what people of the space may do on it | | yes | yes | | no |
| Give or take "Manages" | | yes | yes | | no |
| Take the board out of the space, or pass it to another space | | | yes | | no |
| See the e-mail addresses of people on the board | | yes | yes | | no |
| Learn the name of the space | yes | yes | yes | **no** | yes |

A co-host of a board, also one from outside the space, may in the browser do what "Manages" allows in the third row (name, sharing, links, the waiting room, showing somebody out), as long as they co-host. They cannot do the rest.

In a space:

| | Person of the space | Lead | Administrator |
|---|---|---|---|
| Make a board in it, move their own board into it | yes | yes | only when in it |
| See who is in it (names) | yes | yes | yes |
| See e-mail addresses of its people | | yes | yes |
| Add and remove people, rename the space | | yes | yes |
| Name and unname leads | | yes | yes |
| Leave it | yes | yes, unless the only lead | |
| Make a space | anybody with an account, up to 20 they lead | | no limit |
| Delete it, and say where its boards go | | yes | yes |
| See the names of all spaces, their people and how many boards they have | | | yes |
| Step into a space | | | **no**: a lead adds them. The owner of the server can, and is then on the list of people |

## The rule behind it

`src/server/access.ts` is the one place that decides. The list of somebody's boards and the check of a single board are the same piece of SQL. For one person and one board the highest of these counts:

1. **Manage** (inside the code this is the role `owner`, as it always was): the person owns the private board, or leads the space that owns it, or is in that space and has `members.role = 'owner'` on this board.
2. **Edit, comment, view**: a row in `members`, or what the board gives to people of its space (`boards.space_role`).

Somebody shown out of a board (`banned`) has nothing on it, unless they own it or lead its space. A `members.role = 'owner'` held by somebody who is not in the owning space is plain editing.

Why "manage" is a right on a board and not a role in the space: the owner of the project asked for ownership and administration to be separate things. A space with one extra role ("everybody manages") would let any newcomer open guest links or trash a colleague's board. A space where only leads manage would make the lead a bottleneck for every link. So the person who brings a board is trusted with it, a lead can take that trust back or give it to somebody else, and nobody has it by default.

## How a space is stored

A space is a row in `users` with an address that ends in `@space.invalid`, no password and no rights, plus a row in `spaces` with the same id. `boards.owner_id` names either a person or a space. Nobody can sign in as a space: there is no password, `startSession` refuses the id, a session of such a row is never accepted, the address cannot be registered or invited, and the server strips such a row of password, sessions, tokens and rights every time it starts.

| Table | What |
|---|---|
| `spaces` | `id` (the same as the row in `users`, which holds the name), `created` |
| `space_members` | `space_id`, `user_id`, `lead` (0 or 1), `since`, `added_by`, `seen` (0 until the person has opened the space somebody else put them into) |
| `boards` | adds `space_role` (`edit`, `comment` or `view`: what people of the space may do; means nothing on a private board) and `author` (who made a board of a space) |
| `invites` | adds `spaces`: a JSON list of space ids for the new account |

Why this shape. `boards.owner_id` is `NOT NULL` with a foreign key, and SQLite cannot drop that without rebuilding the table, which is not something to do to a database that is in use. Keeping some person as a technical owner would fail open: every place that reads `owner_id` would give that person rights. A space that is its own "owner" keeps every existing query valid, adds only tables and columns, and fails closed when somebody starts the previous version on the same file (see below).

## What happens when

- **A person is added to a space.** They see all its boards at once, also on a board list that is open. Only people with an account can be added: found by name, or by their whole address. Demo visitors cannot. The field suggests only people the person already has to do with: people of their spaces, people on their boards, and owners of boards they were added to. Whoever sees all accounts in Settings finds everybody. An address is shown only where the person sees it anyway, and a name picked without one is sent as an id that the server checks against the same list (`src/server/people.ts`). For anybody else only a whole address works, and it tells no more than whether there is an account. The next time they open the list of boards they are told once who invited them, with a button to leave.
- **An invitation names spaces.** The account and its places in the spaces are made in one transaction. A space that was deleted in the meantime is skipped. Open registration never puts anybody into a space.
- **A person leaves or is removed.** The boards stay. The person loses, in one step: their place in the space, every right given to them on boards of that space, visits they made to those boards with a guest link while signed in, and standing agents that ran on their AI key there. Boards they have open close at once (4403), an agent waiting for their message is let go, an assistant answer in progress stops. Their tokens and webhooks stay theirs, and from then on simply cannot open those boards.
- **An account is deleted.** Private boards pass to the owner of the server. Boards of spaces are not touched.
- **The last lead.** The only lead cannot leave, be removed or lose the role. Deleting that account leaves a space without a lead, and an administrator can also make one that has none yet. Its people work on; an administrator sees "No lead" and names a new one, but not themself.
- **A private board is moved into a space** by its owner, who has to be in that space. The space becomes the owner, the mover gets "Manages", people who were added one by one keep what they had, links keep working. Standing agents of other people are removed from the board, so nobody's AI key starts to answer a whole department without them knowing.
- **A board is taken out of a space**, or passed to another one, by a lead only. Taken out, it becomes the private board of that lead. Everybody else who had "Manages" keeps editing as a person added one by one. People who had the board only through the old space lose it at once, with their guest visits and agents. Whoever was added to the board one by one keeps it.
- **A space is deleted** by a lead or an administrator. When boards lie in it, the person says where they go (`POST /api/spaces/:id/close`): to another space, to a new one made in the same step (whoever does it is alone in it at the start and leads it; when an administrator from outside does it, the leads stay as they were), or to one person. Nobody comes along: this is a quick way to keep the boards, not to copy a team. Boards in the trash go the same way and stay in the trash. All of it happens or none. An empty space is simply deleted, and boards in its trash are then removed for good.
  - A lead chooses among the spaces they are in and the people of this space. An administrator chooses any space and any account, except that from outside a space they cannot choose themself or a space they are in (`peek`): that would be a way to its boards. The owner of the server may choose anything.
- **A board of a space in the trash** is seen and brought back only by those who manage it.
- **Ownership cannot be handed over** on a board of a space (`space_board`). There is "Manages" instead.
- **Showing somebody out** of a board of a space works for people of the space too, and takes only that board from them. Somebody who manages the board cannot be shown out.

## Agents, tokens, webhooks

- A token is its person. A token "for all boards" reaches the boards of the spaces its person is in, and stops reaching them when the person leaves. The same holds for a webhook for all boards. This follows what tokens already did when a person was added to one more board. A token for one board never learns that the board lies in a space.
- On a board the person does not manage, their tokens, agents, webhooks and the assistant work only after whoever manages it has switched on **Others may use their own AI** under **Share**. Putting a board into a space, or taking it out, switches this off again.
- `GET /api/v1/spaces` lists the spaces of the person. `POST /api/v1/boards` and the tool `create_board` take `space`. `GET /api/v1/boards` and `GET /api/v1/boards/{id}` answer `space` (`{ id, name }` or `null`).
- A comment on a covered element is sent to a webhook only when its person may see covered things on that board (edits it).
- The list of a person's tokens and webhooks shows the name of a board only while the person can open it.

## The owner of the server in a space

`POST /api/spaces/{id}/enter` puts the owner of the server into the space with `space_members.support = 1`. They manage its boards like a lead. The people of the space see them on the list as "Server owner, here to help". They do not count as a lead, so the last real lead still cannot leave. Their agents, tokens and webhooks do not get the boards: `access.ts` leaves out rows with `support` for everything that is not the person in a browser. They leave with one click, and leave every such space when the server is handed over.

## What an administrator can still do

An administrator outside a space does not see its boards: not in the list, not by address, not through the API, not in the trash. This is a rule of the program, not a wall. Whoever runs the server can read its database, and an administrator can still make a link for a new password for any ordinary account (for people with a role only the owner can). Spaces do not change that; `docs/ACCOUNTS.md` says the same about private boards.

## Updating and going back

The update only adds: two tables, three columns, four indexes. No row of an existing database is changed, so everybody has exactly the boards and rights they had. `tests/spaces.ts` checks this on a made-up database of version 0.8.0 with 39 boards.

Going back to 0.8.0 on the same database works and fails closed:

- 0.8.0 ignores the new tables and columns. A board of a space looks to it like a board of an account nobody can sign in to.
- People of a space who were not also added to a board one by one lose that board. People with "Manages" keep the board as its manager. Nobody gains a board, and an administrator still sees none of them.
- Under **Settings → People** 0.8.0 lists each space as an account without a password. **Leave it alone there.** Deleting it passes every board of the space to whoever deletes it, and a link for a new password would let somebody sign in as the space. Both are things an administrator has to do on purpose, and both are within what an administrator of 0.8.0 could already do to any account.
- When the newer version starts again, it takes every password, session, token and right away from rows of spaces, and works on. Boards that 0.8.0 passed to a person stay with that person as private boards. A space whose only lead was deleted meanwhile is shown as "No lead".

## Names, limits, speed

- "This name is taken" is answered for every space when an administrator sets one up for others, and otherwise only for spaces the person is in. Otherwise the answer would give away names of spaces of other people. So two spaces of different people may have the same name; the administrator tells them apart by their leads.
- One person makes at most 20 spaces they lead, a space holds up to 1000 people, a server up to 3000 spaces. Adding people is slowed down (100 addresses in 10 minutes, 300 for an administrator).
- After a change in a space only its own open boards are checked again (`recheckOwned` in `rooms.ts`), and only when the change was made. Anybody may change their own space, so this must not cost everybody else.
- Measured on a Mac with 10 000 boards, 1500 spaces and 1000 people: the query behind the list of a person's boards under 1 ms, from indexes alone (it was up to 174 ms when the pages were not in memory), the administrator's list of spaces 18 ms, deleting a space with 1000 boards and moving them to a new one about 170 ms.

## Not built yet

- Folders inside a space, and a board in several spaces.
- A lead inviting people who have no account yet. Today an administrator invites, and may name spaces in the invitation.
- Guests see the whole document of a board, as before (see `docs/ACCOUNTS.md`, "Guests"). "Only look" for people of a space hides covered elements in exports and the API, not from somebody who reads the network traffic of their own browser.
- A list of who did what in a space.
- Texts such as "Locked by the owner" still say "owner" on a board of a space. They mean whoever manages it.
