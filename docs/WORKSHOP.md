# Running a workshop

Who may do what during a workshop is in [WHO-CAN-WHAT.md](WHO-CAN-WHAT.md). The same topics, with more detail, are in the app under Help.

## The plan

Open **Workshop** in the middle of the top bar and choose **Workshop plan**. Add steps: a name, minutes, a kind of work (talk, silent writing, grouping, voting) and a frame. **Start the workshop** begins the first step, and **Next** goes on to the following one. Each time everyone is taken to the step's frame, fitted to their own screen, the timer starts, silent writing or the vote begins, and a hidden frame is uncovered. The step before is closed by itself: the vote ends, and private notes are revealed (unless the next step is silent writing too). People can send reactions with the smiley button; nothing stays on the board.

## Tools for the meeting

**Voting** puts a minus, your own votes and a plus on every element you can vote for. Others' votes stay secret until the vote ends. Then the person who ended it sees the results first and can show them to everyone: as numbers on the board or as a table in a window. **Reactions** on sticky notes work all the time, also for people who may only comment.

**Comments**: select an element and pick the speech bubble (or press C). A comment can then be dragged anywhere. While you drag one, the board shows which element it will belong to; dropped on an empty spot it is a thread of its own. The side panel groups comments by element, and every comment can be answered there. Deleting an element also deletes its comments, after a question, and undo brings both back.

**Raise a hand**: anyone can, also people who may only look. A queue appears on the right, first come first, and the facilitator lowers a hand after someone has spoken. The **timer** shows the time left as a strip under the top bar and ticks in the last ten seconds; everyone can mute it for themselves.

**Picker wheel** in the same menu draws who starts or which topic comes next. The list starts with the people on the board, and you can edit it by hand, shuffle it and draw everyone only once. Everybody sees the same spin.

## Help from AI

With an AI key or a local model added, the plan panel offers the assistant in three places: **Draft a plan with AI** before the workshop (you describe the goal; it proposes frames and steps), a sparkle button at a grouping step, and **Summarise the workshop with AI** afterwards. What it changes on the board is a proposal, unless you switched that off; a new plan goes straight into the plan panel. It never starts or moves a step. Agents connected over MCP read the plan with `get_plan` and write one with `set_plan`.

## Bring in what you already have

Drop or paste pictures and PDF files: they land on the board as elements you can write on. Pasted text becomes an element too, and a pasted web address becomes a card. A board saved as a file (JSON) from Handy Board opens in any other Handy Board, with its pictures and PDF files up to 40 MB together. End private writing before you save: its text is left out. To rebuild something larger, describe it to an AI agent or show it a picture of your own work, and it will lay it out with real notes and frames.

**Longer text:** the Document tool (D) holds instructions or an agenda in one element. You write it like in a text editor: a bar with headings, bold, italic and lists. Agents add it as `doc`, written with `# Title`, `- item`, `**bold**`.

**Links and films:** paste an address onto the board. A page becomes a card with its title, description and picture and opens in a new tab; a YouTube film plays on the board after a click, and only then the browser connects to YouTube (Google). The server fetches the preview and keeps its picture, from public addresses only; `LINK_PREVIEWS=off` turns that off.
