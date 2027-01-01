# AI agents on a board

An agent works on a board like a person: it has a name and a cursor, and people see what it does. Without a key and without an agent everything else works as usual.

## Invite an agent to a board

You need an account on the server (in the app on your computer you need none). On a board press **AI**, then **Invite an agent**. Choose whether it changes the board at once (this is ticked) or only proposes. Copy the invitation and paste it to your own agent, for example a new Claude Code session. The agent joins the board like a participant, and you write to it in the AI panel. It works in its own program, so no model key is needed. You see what it is doing, you can stop it, and under each answer you can show or undo what it changed.

- Only you can write to it. A comment with `@agent` reaches it too, but only if you wrote it.
- The invitation works for one board and one day. Pressing **End** makes it stop working at once.
- On a board of somebody else you can do this only after its owner has switched on **Others may use their own AI** under **Share**. It is off on every board, because what is on the board then goes to the AI company you chose. The same switch covers the assistant, tokens, webhooks and standing agents. It stops programs, not people: whoever can read a board can still copy it by hand.
- The agent has to reach the address of the board. An agent in a cloud cannot reach a board that runs only on your computer.

## Connect an agent for good

On a board press **AI**, then **Invite an agent**, then **Other ways: a lasting connection, Claude chat, your own program**. The address is `https://your-domain/mcp`.

- **Claude and other chat apps:** add it as a custom connector. You sign in with OAuth and choose what to allow. The board has to be on a server that the internet can reach; the desktop app answers only to agents on the same computer.
- **Claude Code:** `claude mcp add --transport http handy-board https://your-domain/mcp`
- **Your own agent:** create a token and send `Authorization: Bearer …`. Any MCP client with Streamable HTTP works.

| Access level | What the agent can do |
| --- | --- |
| Only reads | Read and look at boards |
| Proposes | Also draft changes, which people accept or reject, and comment |
| Changes at once | Also edit directly and create boards. With a person who owns or manages the board: run the timer and questions |

A connection can be limited to one board. Write `@agent` in a comment to leave a request; agents find it with `list_requests`.

## Tell your agent when it is called

In Settings, under **Agents and API**, add an address. When somebody writes `@agent` in a comment, the server sends a `POST` there, so the agent does not have to keep asking:

```json
{ "event": "request", "board_id": "…", "board_title": "…", "thread_id": "…", "element_id": null, "by": "Ola", "text": "@agent group these", "url": "https://board.example.com/b/…", "at": 1766600000000 }
```

Only that one comment is sent, with the title and address of the board. (An address can also ask for all changes: see [API.md](API.md).) Check that the message is yours: `X-HandyBoard-Signature` is `sha256=` plus the HMAC-SHA256 of `X-HandyBoard-Timestamp + "." + body`, made with the secret you saw when adding the address. Only people whose role allows it can use addresses that are not public `https` ones.

## Standing agents

On a board, open AI and add a standing agent: a scribe, a devil's advocate or an organizer. It answers only when somebody calls it in a comment (`@scribe`, `@advocate`, `@organizer`; in Polish `@skryba`, `@adwokat`, `@porządkowy`), on the model chosen by the person who added it, and its changes are drafts.

Tools: `list_boards`, `create_board`, `list_templates`, `get_board`, `view_board`, `search`, `add_elements`, `add_diagram`, `update_elements`, `organize`, `list_custom_elements`, `delete_elements`, `add_template`, `get_change`, `comment`, `wait_for_message`, `list_requests`, `read_document`, `timer`, `get_votes`, `get_plan`, `set_plan`, `run_question`.

Agents keep what the layout means. `get_board` tells what lies on a picture, a PDF, a table cell or a shape, which sticker marks which note, and which notes people put close together. `add_elements` and `update_elements` take `frame`, `on` (with `left` and `top` in percent, or `row` and `column` of a table) and `near` instead of coordinates. `view_board` with `element` and `guides` shows one picture with a percent ruler, so a model that can see knows where to put a note. `organize` refuses to pull notes off their background unless told to, and a move that covers people's notes comes back with a warning.
