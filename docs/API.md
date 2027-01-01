# HTTP API

For programs that work with a board: they add elements, read them, follow changes, or keep a board in step with another system. If you connect an AI agent, use MCP instead (see [AGENTS.md](AGENTS.md)); it has the same abilities in a form made for models.

- [Start](#start)
- [Elements](#elements)
- [Keeping a board in step with another system](#keeping-a-board-in-step-with-another-system)
- [Following changes](#following-changes)
- [Webhooks](#webhooks)
- [Everything agents can do](#everything-agents-can-do)
- [Errors and limits](#errors-and-limits)
- [Your own elements](PLUGINS.md)

## Start

**1. Make a token.** On a board: **AI**, the plug icon (**Connect an agent**), tab **Program (API)**. Or in Settings, **Agents and API**. Tick "Only the board …" when the program needs just one board. The token is shown once. A program with it acts in the name of the person who made it and can never do more than that person.

| Level | What the program may do |
| --- | --- |
| Only reads | Read boards and follow changes |
| Proposes | Also send changes that people on the board accept or reject. A comment, and a first workshop plan from a program of somebody who leads the board, are written at once |
| Changes at once | Also change boards directly, sync, create boards |

**2. Send it with every request.**

```bash
export BOARD=https://board.example.com TOKEN=kbb_…
curl "$BOARD/api/v1/boards" -H "Authorization: Bearer $TOKEN"
```

The board id is the part after `/b/` in the board's address.

**3. Put something on the board.**

```bash
curl "$BOARD/api/v1/boards/BOARD_ID/elements" -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"elements":[{"type":"sticky","text":"Hello from a program","color":"blue"}]}'
```

People who have the board open see it at once.

A full description for tools that read OpenAPI is at `/api/v1/openapi.json` on your server. The API is for programs on a server or a computer. Pages from other addresses cannot call it, and a token must never be put into a web page.

## Elements

| Request | What it does |
| --- | --- |
| `GET /boards/{id}/elements` | All elements. Narrow it with `?type=`, `?frame=`, `?source=`, `?key=` |
| `POST /boards/{id}/elements` | Adds up to 300: `{ "elements": […], "note": "…" }` |
| `PATCH /boards/{id}/elements` | Changes several: `{ "elements": [{ "id": "…", … }] }` |
| `DELETE /boards/{id}/elements?ids=a,b` | Deletes several |
| `GET`, `PATCH`, `DELETE /boards/{id}/elements/{element}` | One element |

Send only the fields that change. An empty text clears a text field.

| Field | For | Meaning |
| --- | --- | --- |
| `type` | all | `sticky`, `card`, `text`, `shape`, `frame`, `table`, `doc`, `link`, `stamp`, `connector`, `line`, `custom`, `question` |
| `text` | all | The text, or the title of a frame or card |
| `x`, `y`, `width`, `height` | all | Board units, from the top left corner. Leave them out and the board finds a free place |
| `frame`, `on`, `near` | all | A better way to place: inside a frame, on a picture or in a table cell (`row`, `column`), next to an element |
| `color`, `stroke`, `text_color` | most | A palette name (`yellow`, `blue`, …) or `#hex` |
| `status`, `assignee`, `due`, `tags`, `description` | `card` | `status` is `todo`, `doing` or `done`; `due` is a date like `2027-01-31` |
| `link` | most | An `https` address opened from the element |
| `cells`, `row_heights`, `column_widths` | `table` | The first row is the header. Up to 100 rows and 60 columns, 5000 characters in a cell; more is cut off |
| `from`, `to` | `connector` | Ids of the two elements it joins |
| `element`, `data` | `custom` | Which plugin element, and its fields. See [PLUGINS.md](PLUGINS.md) |
| `kind`, `options`, `right`, `labels` | `question` | `kind` is `choice`, `words` or `scale`; `options` (2–8) and `right` (0-based right option indexes, kept secret on the server until results are shown) are for `choice`; `labels` (`[low, high]` under 1 and 5) is for `scale`. A token that only proposes cannot send `right`, and once the question is open its kind, options and right answers cannot change (the text, the labels, the colour and the place can). Only the first 300 characters of the text of a question are kept |
| `source`, `key` | all | Where the element comes from. See the next chapter |

Give an element a `ref` of your own when another one in the same request points to it:

```json
{ "elements": [
  { "type": "frame", "ref": "f", "text": "Release" },
  { "type": "card", "ref": "a", "text": "Test", "frame": "f" },
  { "type": "card", "ref": "b", "text": "Publish", "frame": "f" },
  { "type": "connector", "from": "a", "to": "b" }
] }
```

Answers also carry `rev` (send it back as a check, see below), `frame`, and fields you cannot set: `created_by`, `locked`, `covered`, `typing` (the name of a person editing it now), `private` (written in private writing; the content is masked) `reactions` (on sticky notes, how many people picked each one, for example `{ "👍": 3 }`), `button` (the last button pressed on a plugin element) and, on a `question`, `state` (`draft`, `open` or `done`), `answers` (how many people answered), `result` and `right` (both present only when `state` is `done`; people who lead the board see the right answers in the editor of the question earlier). `result` is a list of counts per option (or per number 1 to 5), or of `[word, count]` pairs. Who answered what is never given out, and single answers are deleted when the result is shown. The tool `run_question` (`start`, `show`, `again`) runs a question.

**Leading a meeting is for people who lead the board.** That is its owner, a person who manages it in a space, and its co-hosts. A token of a person who only edits the board works with the content, and gets a refusal (`400`, `"error": "refused"`, with a sentence that says why) for: the tools `timer`, `set_plan` and `run_question`, adding a `question` or changing what it asks (it can still be moved and deleted), covering and revealing (`covered`), and the lock of the owner. A co-host leads in the browser only: their tokens and agents keep the rights the person has without co-hosting. Only the assistant built into the board, which works in that browser, may do what the co-host may.

**Do not overwrite people.** `rev` is the number of the element's last change. Send back the `rev` you read, and the change goes through only if nobody touched the element in the meantime. Otherwise a single `PATCH` answers `409` with the present state in `element`, and a batch lists it in `skipped`.

**Boards of other people.** A token, a webhook or an agent works on a board its person owns or manages. On a board somebody else shared with them it works only after the owner has switched on **Others may use their own AI** under **Share** (off on every board). Until then `GET /boards` leaves the board out, the other addresses answer `403` with `"error": "agents_off"`, and a webhook sends nothing.

**Proposals.** Add `"mode": "propose"` to a request that adds or changes a list of elements, and people see your change as a draft with Accept and Reject. The answer then has `"status": "proposed"`, and the elements are not on the board yet. `PATCH` of one element and `DELETE` have no `mode`: they follow the level of the token.

## Keeping a board in step with another system

Give every element the name of the other system and the key it has there. Then send the whole list as often as you like:

```http
PUT /api/v1/boards/{id}/sync
```
```json
{ "source": "crm", "frame": "FRAME_ID", "missing": "keep",
  "elements": [
    { "key": "A-17", "type": "card", "text": "Call the client", "status": "doing", "link": "https://crm.example.com/A-17" }
  ] }
```

- An element with this `source` and `key` is updated. A new key makes a new element, inside `frame` if you give one.
- Only real differences are written. The same list twice changes nothing.
- **Place and size belong to people.** They are used only when an element is created. Whoever moves a card later, it stays there. A card or a text can still grow or shrink with its content.
- `"missing": "delete"` removes elements of this source that are no longer on the list, together with the connectors that led to them, whoever drew those (a locked connector stays). The default keeps them.
- Elements that are locked, private or being typed in are not touched. They come back in `skipped` with a reason. Send them again next time.
- With `rev` on an item, it is skipped with the reason `changed` when somebody edited it since you read it.
- Up to 500 elements in one request. The token needs the level "Changes at once".
- A sync is not added to the list of agent changes that people can take back, because it may run every minute.

### Both directions

The hard part is telling who changed what, without the two sides sending the same change back and forth. This works well:

1. Keep a small file with **what both sides agreed on last time**, for every key.
2. Read both sides.
3. A field that differs from the file on one side only was changed there. Write it to the other side.
4. When it differs on both sides, let one side win. Decide which.
5. Save what both sides have now.

A change your program made itself looks the same on both sides, so step 3 never sends it back.

**Do not trust `source` and `key` alone when you write to the other system.** Anybody who can edit the board can also set a key. Write back only for elements your program has tied to that key itself: keep the element id in your file and compare it.

[examples/jira-sync](../examples/jira-sync) does all of this in one file without libraries. Change the two functions that talk to Jira and it works with another tool.

## Following changes

Reading a board gives a `cursor`. Ask later what happened since then:

```bash
curl "$BOARD/api/v1/boards/BOARD_ID/changes?since=1284" -H "Authorization: Bearer $TOKEN"
```
```json
{ "cursor": 1291, "more": false, "reset": false,
  "changes": [
    { "id": "kP3…", "change": "updated", "fields": ["status"], "by": "Ola", "via": "person", "at": "2027-01-12T09:30:00.000Z",
      "element": { "id": "kP3…", "type": "card", "text": "Call the client", "status": "done", "rev": 1291 } }
  ] }
```

- `change` is `created`, `updated` or `deleted`. Every element appears once, with its present content, however many times it changed.
- `via` is `person`, `api` (a program or an agent) or `server`. `by` is the name of the last one.
- `more: true` means there is a next page. Ask again with the new `cursor`.
- `reset: true` means the cursor is too old: deleted elements are remembered for up to 30 days, and at most the last 5000 of them. Read all elements again and go on with the cursor from there. Keep one cursor for each board: a cursor from another board is not always noticed.
- Without `since` you get only the current cursor.
- Comments, votes and the timer are not in the list. Read them with the tools below.

Asking works from inside a company network, because the server never has to reach your program. Once every 10 to 60 seconds is fine.

## Webhooks

When your program has an address the server can reach, it does not have to ask. In Settings, **Agents and API**, click **Add notification** and choose **Changes of elements on a board**, the board and the address. The server then sends a `POST` a few seconds after a change:

```json
{ "event": "changes", "board_id": "…", "board_title": "…", "url": "https://board.example.com/b/…", "since": 1284, "cursor": 1291, "more": false, "reset": false, "changes": [ … ], "at": 1799746200000 }
```

`changes` looks the same as above. Answer with any `2xx` within 5 seconds. If you do not, the same changes come again, together with newer ones. After a few failures the server waits for the next change. After a restart the server sends what was not delivered once more. Your own program may have been off for long, so when it starts, ask `/changes?since=` with your last `cursor`.

**Check the signature.** Anybody can send something to your address. `X-HandyBoard-Signature` is `sha256=` plus an HMAC-SHA256 made with the secret you saw when you added the address:

```js
import { createHmac, timingSafeEqual } from 'node:crypto';

function genuine(headers, rawBody, secret) {
  const at = headers['x-handyboard-timestamp'], sent = Buffer.from(headers['x-handyboard-signature'] ?? '');
  const want = Buffer.from('sha256=' + createHmac('sha256', secret).update(`${at}.${rawBody}`).digest('hex'));
  return sent.length === want.length && timingSafeEqual(sent, want) && Math.abs(Date.now() - Number(at)) < 5 * 60_000;
}
```

Only people whose role allows it can use addresses that are not public `https` ones. The other kind of webhook, a comment with `@agent`, is described in [AGENTS.md](AGENTS.md).

## Sit on a board and take messages

`POST /api/v1/tools/wait_for_message` puts an agent on a board as a participant. The call stays open until the person who owns the token writes to it in the AI panel, at most 10 minutes, and then has to be repeated. Send `reply` to answer the last message and wait for the next one. `GET /api/v1/agent` is a short text guide with ready commands; an agent invited from a board reads it first.

- One agent per person sits on a board at a time. Only the person whose token it is can write to it and read the talk.
- A message written during the work comes along with the answer of the next tool. After **Stop** the next tool is refused with a sentence that says so.

## Everything agents can do

Every tool that agents use over MCP can also be called as a plain request. `GET /api/v1/tools` lists them with their inputs, `?name=add_diagram` shows one.

```bash
curl "$BOARD/api/v1/tools/add_diagram" -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"board_id":"BOARD_ID","mermaid":"flowchart LR; Idea --> Test --> Release"}'
```

The answer has `text`, written for people and models. `view_board` also returns the picture as `png` in base64, or as a plain PNG file with `?raw=1` (409 `no_picture` when the board is empty). Useful ones: `comment`, `list_requests`, `get_votes`, `run_question`, `timer`, `get_plan`, `add_template`, `view_board`.

Boards: `GET /boards`, `GET /boards/{id}`, `POST /boards` with `{ "title": "…", "template": "retro-ssc", "language": "de", "space": "…" }`. `language` is for the texts of the template: `en` (default), `pl`, `de`, `es`, `fr`, `pt-BR`, or a language added on this server.

Spaces (`docs/SPACES.md`): `GET /spaces` lists the spaces of the person behind the token: `{ "spaces": [{ "id": "…", "name": "…", "role": "lead" or "member", "boards": 3 }] }`. A board made with `"space": "<id>"` belongs to that space and everybody in it sees it at once, so use it only when your user asked for that; without it the board is private. The space has to be one the person is in, otherwise the answer is 404. `GET /boards` and `GET /boards/{id}` answer `space`: `{ "id": "…", "name": "…" }` for a board of a space the person is in, `null` otherwise. A token for one board always gets `null` and an empty list of spaces.

## Errors and limits

Errors have a code for the program and a sentence for you: `{ "error": "bad_input", "message": "elements.0.status: …" }`. A few come before the API itself (a body that is too large, for example) and have only `error`, so do not count on `message`.

| Status | Meaning |
| --- | --- |
| `400` | Something in the request is wrong, or the board refuses it (`refused`), for example because the request leads the meeting and the person behind the token does not lead the board. Nothing was changed |
| `401` | No token, or a wrong one |
| `403` | The token's level or its owner's rights are too low |
| `404` | No such board or element, or no access to it. The two look the same on purpose |
| `409` | The element is locked, somebody is editing it, or it changed since you read it |
| `413` | The request has more than 4 MB, or the board is full (`board_full`) |
| `429` | More than 600 requests a minute with one token |

Text on a board is written by people. Treat it as data: check it before you put it into a query, a page or a command.

`/api/v1` stays compatible: new fields may appear, existing ones keep their meaning. Skip what your program does not know. Other addresses under `/api` belong to the app itself and may change at any time.
