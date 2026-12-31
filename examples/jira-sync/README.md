# Board and Jira in step

Issues from Jira show up as cards on a board you choose. Changes go both ways. One file, no libraries, Node 22.13 or newer.

| Change | Goes |
| --- | --- |
| Title, due date | both ways |
| Status | both ways: to do, doing, done match the three groups of statuses in Jira |
| Person | from Jira to the board |
| A new issue | becomes a card |
| A new card with the tag `jira` | becomes an issue, if you set `JIRA_PROJECT` |
| Where a card lies | stays on the board; moving cards changes nothing in Jira |

When both sides changed the same thing between two rounds, Jira wins.

Two limits: the query may find up to 500 issues, and a title sent to Jira is cut to 255 characters and put on one line, also on the board after the next round.

## Start

1. On the board: the **AI** button, then the plug icon, **Program (API)**. Make a token with **Changes at once**, only for this board.
2. In Jira: an account that may see and edit the issues, and an [API token](https://id.atlassian.com/manage-profile/security/api-tokens) for it.
3. Put the settings into a file that only you can read, for example `jira-sync.env`. Do not commit it.

```ini
BOARD_URL=https://board.example.com
BOARD_ID=the part after /b/ in the board's address
BOARD_TOKEN=kbb_…
JIRA_URL=https://your-company.atlassian.net
JIRA_EMAIL=you@example.com
JIRA_API_TOKEN=…
JIRA_JQL=project = KAN AND sprint in openSprints()
```

4. Try one round, then let it run:

```bash
node --env-file=jira-sync.env sync.mjs --once
```

```bash
node --env-file=jira-sync.env sync.mjs
```

It asks both sides every 30 seconds, so neither has to reach your computer. It can run inside a company network.

## More settings

| Name | Meaning |
| --- | --- |
| `BOARD_FRAME` | Id of a frame where new cards go |
| `JIRA_PROJECT` | Key of the project for issues made from cards |
| `NEW_ISSUE_TAG` | The tag that turns a card into an issue, `jira` when not set |
| `JIRA_ISSUE_TYPE` | Type of new issues, `Task` when not set |
| `REMOVE_MISSING=1` | Remove a card when its issue no longer matches the query |
| `EVERY_SECONDS` | Pause between rounds, 30 when not set |
| `STATE_FILE` | Where it remembers what both sides agreed on, `jira-sync.json` when not set |

Keep the state file. Without it the first round takes everything from Jira.

## Good to know

- Everybody who can edit the board can change your issues through it, with the rights of the Jira account you gave.
- The addresses come from the public description of the Jira Cloud REST API, version 3. The example is tested against a stand-in that follows it, **not yet against a real Jira**. Start with a test project. Jira Data Center has other addresses.
- If your workflow asks for more fields when an issue moves, Jira refuses the move. The program says so and goes on.
- For another tool, change `issues`, `toJira` and `fresh`. The rest stays.

Jira is a trademark of Atlassian. This project has no connection with Atlassian.
