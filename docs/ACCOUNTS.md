# Accounts and signing in

How people get an account on a Handy Board server, how they prove who they are, and how they get back in. The code is in `src/server/accounts.ts`, with three small helpers beside it: `totp.ts` (codes from an authenticator app), `webauthn.ts` (passkeys) and `oidc.ts` (Google). They use only `node:crypto`.

## In short

- **One owner, and roles.** Whoever installs the server opens the one-time setup link from the server log and owns the server. The owner can give others a role, such as Administrator or Helper. Everybody else has an ordinary account. All of it is in `docs/ROLES.md`. "An administrator" below means anybody whose role allows the thing in question.
- **By invitation.** An administrator copies an invitation link in Settings → People. It works once, for seven days, and can be taken back. A switch in Settings → Signing in opens a registration page for everyone, and closes it again, without a restart.
- **A password is enough.** Somebody who only wants an e-mail address and a password sees the same two fields as before.
- **Optional, per person** (Settings → Account): passkeys, a second step with an authenticator app, and a connection to Google when the server has it set up.
- **E-mail is optional.** Without a mailbox the server sends no mail; with one it sends only invitations and the letters of the demo. A lost password is solved by an administrator (a one-time link) or by a command on the server.

## Levels

| | Ordinary account | Helper | Administrator | Owner |
|---|---|---|---|---|
| Own boards, sharing, own AI keys and agents, own spaces | yes | yes | yes | yes |
| Invite people | | yes | yes | yes |
| Link for a new password, switch off a second step, sign somebody out | | yes | yes | yes |
| Look after the people of all spaces (`docs/SPACES.md`) | | yes | yes | yes |
| Delete an account, look after the demo | | | yes | yes |
| Registration, Google, plugins, languages, shared AI keys | | | yes | yes |
| Act on an account that has a role | | | | yes |
| Give and take roles, hand the server over, step into a space | | | | yes |
| Open private boards of other people | no | no | no | **no** |

- An invited person always gets an ordinary account. Only the owner gives a role, in Settings → People.
- There is always exactly one owner. The database itself refuses a second one, and the owner cannot be deleted.
- Demo accounts and the single account of the local app (`--local`) cannot hold a role, and have none of the extras below.

- The local app has no accounts at all. Its owner is the host; everybody else is a guest with a link to one board and a name. The addresses for registering, signing in, invitations and managing people answer 403 there.

## Registration

- `ALLOW_SIGNUP` in `.env` is only the **starting value**. Once an administrator has used the switch in Settings → Signing in, the switch decides and `ALLOW_SIGNUP` is ignored. (The switch is stored in the table `settings`.)
- With registration closed, `/join` needs a valid invitation. This holds for a password and for Google alike.
- Pending invitations are listed in Settings → People, with the day they end. The trash icon takes one back. The link itself is shown only once, when it is made: the server keeps a hash of it. The list shows its last four characters, so it is clear which one to take back. Whoever makes a link says who it is for; that name stands on the list, can be changed there with the pencil, and is never shown to the invited person. It goes together with the invitation.
- Up to 20 links can be made at once: one name in a line, one link for each. With a mailbox set up (`SMTP_HOST`, `MAIL_FROM`) the server also sends invitations by e-mail: each address gets a letter with a link of its own, and a new letter to the same address replaces the old link. The address is kept only until the invitation is used or its seven days are over.
- When the sign-in page is hidden (see `docs/DEMO.md`), a new person sees its address right after making the account, and later in Settings → Account.
- Accounts of the demo are listed apart, in Settings → Demo accounts. Deleting one deletes its boards. They never pass to anybody else.
- An invitation is used up by deleting it; the account is written in the same step. Two people with one link: the first gets the account, the second is told to ask for a new one.

## Ways to sign in

| Way | Who sets it up | Second step asked? |
|---|---|---|
| E-mail and password | everyone has it, unless the account was made with Google | yes, when it is on |
| Passkey | the person, in Settings → Account | no: the passkey checks the fingerprint, face or PIN itself |
| Google | the administrator sets the server up once; the person connects it in Settings → Account, or arrives with it through an invitation | yes, when it is on |

Nobody can remove their last way in: the last passkey or the last outside account can be removed only when a password or another way is left.

### Second step (authenticator app)

- Any authenticator app works (TOTP, RFC 6238: SHA-1, six digits, thirty seconds). The app reads a QR code, drawn in the browser by `src/client/qr.ts`; the key can also be copied.
- The key is stored encrypted with `APP_SECRET` (`seal` in `auth.ts`). If `APP_SECRET` is lost, second steps stop working: use the command under "Getting back in".
- A code works once. The server remembers the last time step it accepted and refuses that step and older ones.
- Ten recovery codes are shown once when the second step is switched on. Each works once, in place of the code from the app. New codes can be made at any time; the old ones stop working.
- Guessing: five wrong tries end the attempt and the person starts again with the password; ten wrong tries on one account within ten minutes stop the second step until those ten minutes are over.
- A link for a new password does not go around the second step: after the new password the code is still asked.

### Passkeys

- A passkey is made for the **address of the server**. The browser will not offer it on any other address.
- `BASE_URL` must be the address people really use. Without `BASE_URL` the server takes the address from the request, which is right only on `http://localhost`.
- **When the address changes** (a new domain), passkeys made for the old address stop working. People sign in with their password, or with a link from an administrator, and add a passkey again. Settings → Signing in tells the administrator how many passkeys belong to another address. Before moving, make sure every administrator has a password.
- The server asks for user verification (fingerprint, face or PIN) every time, and accepts ES256, Ed25519 and RS256 keys. Attestation is not asked for ("none").

### Google

It is off until the keys are in `.env`. The button then appears on the sign-in page, and an administrator can switch it off in Settings → Signing in.

Rules that do not bend:

- An outside account opens **only** the Handy Board account it was connected to. The e-mail address is never used to find an account. Somebody who already has an account and wants to use Google signs in the usual way and connects Google in Settings → Account.
- Without a connected account, Google can make a **new** account only with a valid invitation, or when registration is open.
- If the e-mail address from Google already belongs to an account here, no account is made and nothing is connected. The person is told to sign in the usual way first.
- For a new account Google must say that the e-mail address is verified. An account that is already connected is known by its Google number, not by the address.

#### Set up Google

1. Open the Google Cloud console, make a project, and open "Google Auth Platform" (formerly "OAuth consent screen"). Choose "External", give the app a name and your contact address.
2. Under "Clients" create an "OAuth client ID" of the type "Web application".
3. "Authorized redirect URIs": the address shown in Settings → Signing in, `https://YOUR-ADDRESS/api/oidc/google/callback`.
4. Put the two values into `.env` and restart:
   ```
   GOOGLE_CLIENT_ID=….apps.googleusercontent.com
   GOOGLE_CLIENT_SECRET=…
   ```
5. While the Google project is in "Testing", only the test users you list there can sign in. "In production" opens it to everyone; Google may ask you to verify the app, and for that you have to own the domain.

**When the server's address changes**, enter the new return address at Google, and change `BASE_URL`. Connections to accounts stay.

## Sensitive changes

These ask for a fresh proof of identity, not older than ten minutes: setting a first password, switching the second step on or off, new recovery codes, adding or removing a passkey, connecting or removing Google, and everything done to other accounts, to roles or to the way of signing in (except making and revoking an invitation).

The proof is the password (plus the code, when the second step is on), a passkey, or, for an account that has neither a password nor a second step, signing in at Google again. Changing a password asks for the old one, as before, and ends all other sessions. Switching the second step on ends all other sessions too.

## Getting back in

| What is lost | What helps |
|---|---|
| Password | An administrator: Settings → People → "Link for a new password". The link works once, for 24 hours. |
| Phone with the authenticator app | A recovery code, typed in place of the code. |
| Phone and recovery codes | An administrator: Settings → People → "Switch off the second step". |
| Passkey | The password, or a link from an administrator. Then remove the lost passkey in Settings. |
| The owner lost everything | On the server: `./deploy/reset-password.sh you@example.com --no-second-step`. It prints a link for a new password and switches the second step off. Without Docker: `node dist/server.mjs reset-link you@example.com --no-second-step`. |

Whoever can run commands on the server owns it anyway, so that command needs no further proof.

"Sign out everywhere" (Settings → People) ends a person's browser sessions. Agents and API tokens of that person stay; they are removed in Settings → Agents and API, or with the account.

## What is stored

| Table | What |
|---|---|
| `users` | adds `totp` (the encrypted key of the authenticator app) and `totp_last` (the last accepted time step). `pass` is empty for an account made with Google that has no password yet. |
| `sessions` | adds `fresh`: when the person last proved who they are. |
| `invites` | adds `created`, `mail` (only for invitations sent by e-mail), `tail`, the last four characters of the link, `spaces`, the spaces the new account joins at once, and `label`, the name given to the link. |
| `passkeys` | public key, counter, a name, the address it was made for, when it was made and last used. |
| `identities` | provider, the provider's own number for the person (`sub`), the e-mail address the provider gave. |
| `recovery` | hashes of unused recovery codes. |
| `spaces`, `space_members` | spaces and who is in them (`docs/SPACES.md`). A space also has a row in `users`, with an address ending in `@space.invalid` and no password: it is not an account, is not listed under People and cannot sign in. |
| `roles` | roles the owner made: a name and a list of permissions. `users` adds `owner` and `role` (`docs/ROLES.md`). |
| `settings` | switches of the whole server: `signup`, `google`, `signin` (hidden or open on a demo server) and `door`, the secret part of the sign-in address (see `docs/DEMO.md`). |

All of this is added to an existing database when the new version starts; nothing is changed or removed. Steps that are half done (a second step that waits for its code, a passkey challenge, the way back from Google) live in memory for a few minutes and are forgotten on restart.

## Threats and decisions

| Threat | What stops it |
|---|---|
| Taking over an account by connecting an outside account with the same e-mail | An outside account is matched only by provider and `sub`. Connecting happens only from inside a signed-in session with a fresh proof. |
| Open redirect | After Google the browser goes to `/` with a short code from a fixed list. No address is taken from a parameter. |
| Login CSRF, mixing up two sign-ins | `state` is random, single-use, and tied to a cookie of the browser that started. PKCE, and `nonce` in the ID token. |
| Forged or replayed ID token | The token comes straight from the provider's server over HTTPS, and its signature (RS256 or ES256 only), `iss`, `aud`, `azp`, `exp`, `iat` and `nonce` are checked. `state` and the code work once. |
| Session fixation | Every sign-in makes a new session with a new random name. |
| Replay of a code or a passkey signature | A TOTP step is accepted once. A passkey challenge is single-use and lives five minutes; a signature counter that does not grow is refused (many authenticators always send zero, which is allowed). |
| Finding out who has an account | Sign-in with a passkey uses no e-mail address. A wrong e-mail and a wrong password give the same answer, in the same time. (Registration says when an address is taken, but only to somebody with a valid invitation, or when registration is open.) |
| Two people racing for one invitation, one reset link, one recovery code | Each is used up by one `DELETE`; only the request that deleted it goes on. |
| Guessing | Limits per address and per account on passwords, codes, passkey tries and starts of outside sign-ins. |
| Going around the second step | A reset link and Google both lead to the second step. Agents (OAuth, API tokens) are created only from a signed-in session. A passkey is itself two factors. Demo and local accounts cannot switch the second step on, so there is nothing to go around. |
| Proxy headers | `X-Forwarded-For` counts only with `TRUST_PROXY=true`. The address for passkeys and return addresses is `BASE_URL`, never a forwarded header. |
| An invited person getting a role | An invitation carries none. Registration always makes an ordinary account. |
| A helper climbing, or taking over somebody above them | Only the owner gives roles. Nobody with a role can act on the owner or on another person with a role. Every address is on a list in `tests/roles.ts`. |
| A server without an owner, or with two | The owner cannot be deleted. Handing over is one transaction, and a unique index allows one owner. |
| Stolen session changing the locks | Sensitive changes need a proof from the last ten minutes. |
| The secret of Google | Only in the environment of the server. It is not stored in the database, not sent to the browser and not logged. |

How it is checked: `tests/accounts.test.ts` (the small pieces, with the published examples of RFC 4226, 6238, 4648, 7636, 8949 and of the QR standard) and `tests/accounts.ts` (a real server, Chrome with its virtual authenticator, and a pretend Google on localhost from `tests/fixtures/oidc.ts`). `OIDC_TEST_ISSUER` points the server at that pretend provider; it is read only when it is an `http://localhost` or `http://127.0.0.1` address, and has no use outside the tests.

Remaining risks, known and accepted:

- The server does not check that an e-mail address typed at registration belongs to the person, also when it can send mail. It matters when a board is shared by e-mail address.
- Whoever holds a valid session can read and change that person's boards until it ends (60 days) or until an administrator signs them out.
- Whoever may help with signing in can take over any ordinary account by making a reset link and switching off the second step. Give that permission with care.
- Without `BASE_URL` the server trusts the `Host` header for the address of passkeys. Always set `BASE_URL` on a public server (`deploy/install.sh` does).

## Guests, and showing one of them out

A board has one link for everybody. The first time a browser comes in with it, the server gives it a cookie with a random id and remembers it for 30 days. The owner of the board can remove a person: the id, and the account if there is one, goes on the block list of that board, and the connection closes at once. The link does not change, so whoever lost the connection or restarted the computer comes back without asking.

Somebody blocked could try again from another browser under another name. So removing a person also switches on the waiting room: browsers the board has not seen wait until the owner lets them in. The owner sees when somebody waits with the name of a removed person. Both the block and the waiting room can be switched off in **Share**. We do not block by internet address, because a whole office often shares one.

The owner can also set a **password for the links** (`boards.pass`, `POST /api/boards/:id/pass`). It is one password for all links of the board. The server keeps only its scrypt hash, so it can be changed but not shown. A browser the board has not seen has to give it, and until then it does not learn even the name of the board. People who were on the board before, and people with the board on their own list, are not asked, also after the password is changed; to keep somebody like that out, remove them. Tries are limited for each address and for each board. With the waiting room on, the password comes first.
