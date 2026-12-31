// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Writes docs/WHO-CAN-WHAT.md from the tables the tests run on: `npx tsx tests/who-doc.ts`. tests/e2e-who-can.ts fails when the file is not up to date. */
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { FNS, KNOWN, type Fn } from './who';
import { META, OPS, TOOLS, V1 } from './who-server';

/** What an agent uses for the same thing. A function that is not here has nothing for agents. */
const AGENT: Record<string, string> = {
  open: 'get_board',
  search: 'search',
  list: 'get_board',
  'pdf-read': 'read_document',
  'comment-read': 'get_board',
  comment: 'comment',
  reply: 'comment',
  resolve: 'comment',
  timer: 'timer',
  'vote-results': 'get_votes',
  'plan-see': 'get_plan',
  'plan-write': 'set_plan',
  arrange: 'organize',
  delete: 'delete_elements',
  'add-template': 'add_template',
  'add-diagram': 'add_diagram',
  ...Object.fromEntries(
    ['sticky', 'text', 'shape', 'line', 'frame', 'card', 'table', 'doc', 'sticker', 'custom', 'link'].map((x) => [
      'add-' + x,
      'add_elements',
    ]),
  ),
  ...Object.fromEntries(
    [
      'edit-text',
      'edit-card',
      'edit-table',
      'edit-doc',
      'move',
      'resize',
      'bend',
      'colour',
      'size',
      'text-look',
      'line-look',
      'link-set',
      'frame-size',
    ].map((x) => [x, 'update_elements']),
  ),
};
/** Tools the built-in assistant and the standing agents do not get, from src/server/assistant.ts. */
export const SKIPPED = ['list_boards', 'create_board', 'search', 'list_requests', 'get_change', 'wait_for_message'];

const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();
const row = (l: string[]) => `| ${l.map(cell).join(' | ')} |`;
const table = (head: string[], rows: string[][]) =>
  [row(head), `|${head.map(() => '---').join('|')}|`, ...rows.map(row)].join('\n');
type Who = { rank: number; guest?: true; demo?: true; space?: true };
export const may = (f: Fn, w: Who): string => {
  if (w.rank < f.need || ((f.only === 'account' || f.only === 'agents') && w.guest) || (w.space && f.not?.space))
    return '–';
  if (w.demo && f.not?.demo) return /key/.test(f.not.demo) ? 'with an own key' : '–';
  if (f.only === 'own') return 'own';
  if (f.only === 'starter' && w.rank < 4) return 'began';
  return 'yes';
};
/** A person whose task on the server lets them look at the demo sees a demo board like somebody who only looks. */
const staff = (f: Fn) => (f.need > 1 || f.not?.host || f.only === 'agents' || f.id === 'board-leave' ? '–' : 'demo');
const agent = (f: Fn) => {
  const t = AGENT[f.id];
  return t
    ? `${TOOLS[t]!.level === 'read' ? 'reads' : TOOLS[t]!.level === 'write' ? 'yes, not as a draft' : 'yes'}`
    : '–';
};
const why = (f: Fn) =>
  [
    f.when,
    ...Object.entries(f.not ?? {}).map(
      ([k, v]) =>
        `${{ demo: 'demo account', space: 'board of a space', host: 'server staff looking at the demo' }[k]}: ${v}`,
    ),
  ]
    .filter(Boolean)
    .join('. ');
const how = (f: Fn) =>
  [f.how, f.keys && `keys: \`${f.keys}\``, f.phone === false ? '**phone: not there**' : f.phone && `phone: ${f.phone}`]
    .filter(Boolean)
    .join('; ');
const tested = (f: Fn) =>
  ({
    do: 'done in the browser, seen by another person',
    see: 'done in the browser',
    server: 'on the server',
    code: 'only read in the code',
  })[f.by] ?? f.by;
const groups = [...new Set(FNS.map((f) => f.group))];
const need = ['anybody with an account', 'look', 'comment', 'edit', 'lead'];

export function doc(): string {
  return `# Who can do what on a board

Every function of a board: who may use it, when, and where to find it. The tables are written from the lists the tests run on (\`tests/who.ts\`, \`tests/who-server.ts\`), so do not change them here: change the list and run \`npx tsx tests/who-doc.ts\`. A new button, key, tool, address or setting without a line in the list fails the tests.

There are ${FNS.length} functions here.

## The rule

Editing the content and leading the meeting are two rights. **Who leads**: the owner of the board and its co-hosts; on a board of a space the people who manage it. They start and end what everybody sees at once: a timer, a vote, a question, the wheel, the plan, private writing, covers, slides for everybody, bringing everybody to one place. They also change what belongs to the board as a whole: its name, picture and background, and going back to an old version. **Who edits** writes, draws, moves and deletes, and takes part: votes, answers, raises a hand, reacts, joins the slides. The server keeps this rule, also for a message made by hand, for agents and for the HTTP API. There is no switch that lets everybody who edits lead: the owner makes a person a co-host with one click in the list of people.

## The people

| Column | Who it is |
|---|---|
| Leads | The owner of the board. On a board of a space: a lead of the space, or a person who was given "Manages" on it. Such a board has no owner of its own |
| Co-host | Somebody the owner or another co-host gave this to, with an account or with a link. They do everything in the column Leads. Only the owner puts the board in the trash, hands it over and moves it to a space, and agents of a co-host keep the rights the person had before, so they do not lead. Adding people by e-mail and AI need an account, as for everybody |
| Edits | A person with an account who was given "Edit", and people of the space, unless the board says otherwise |
| Comments | A person with an account who was given "Comment" |
| Looks | A person with an account who was given "View" |
| Guest edits, comments, looks | Somebody who came with a link and gave only a name |
| Demo | A demo account on a board of its own. It manages the board, with a few exceptions |
| Staff | The owner of the server or a person with a role on it, without access to the board. **They cannot open it.** \`demo\` means: only on a board of the demo, where they may look and are shown as "Demo host" |
| Agent | An agent of a person who edits. See [Agents](#agents) |

A person of a space gets what the board says about people of the space: View, Comment or Edit (the usual). They then have the rights in that column. The owner of the server can step into a space; that is written down, everybody sees it, and until they step out they manage its boards, only without their agents.

A person with an account who opens a link of a board has the rights of the link and the column with an account, but cannot bring an agent.

| Sign | What it means |
|---|---|
| yes | may do it |
| own | only with what this person wrote |
| began | only whoever began it, and whoever leads the board |
| – | may not, and has no button for it |

${groups
  .map(
    (g) =>
      `## ${g}\n\n### Who\n\n${table(
        [
          'Function',
          'Leads',
          'Edits',
          'Comments',
          'Looks',
          'Guest edits',
          'Guest comments',
          'Guest looks',
          'Demo',
          'Staff',
          'Agent',
        ],
        FNS.filter((f) => f.group === g).map((f) => [
          f.what,
          may(f, { rank: 4 }),
          may(f, { rank: 3 }),
          may(f, { rank: 2 }),
          may(f, { rank: 1 }),
          may(f, { rank: 3, guest: true }),
          may(f, { rank: 2, guest: true }),
          may(f, { rank: 1, guest: true }),
          may(f, { rank: 4, demo: true }),
          staff(f),
          agent(f),
        ]),
      )}\n\n### When and how\n\n${table(
        ['Function', 'How', 'When, and what to know', 'Checked'],
        FNS.filter((f) => f.group === g).map((f) => [f.what, how(f), why(f), tested(f)]),
      )}`,
  )
  .join('\n\n')}

## What changes the rules

| When | What happens |
|---|---|
| A vote is on | Everybody who may comment has the plus and the minus. How others vote is secret until the end. Whoever leads the board ends it |
| Private writing is on | A new note is seen only by its author, also not by the owner of the board. It is hidden on the screen, in downloads and from agents of others. It cannot be copied either. The text is still in the browser of everybody |
| Somebody who leads presents | Others get an invitation to join. "Lead" shows the slides to everybody at once. The slides of anybody else stay on their own screen |
| A workshop runs by a plan | Whoever leads the board goes to the next step |
| The person who began it has left | Nothing changes: the owner and the other co-hosts end a vote, a question, private writing and the plan. A timer ends by itself |
| Co-hosting is taken away | The buttons for leading go away at once, without a reload. Slides shown to others end. A timer, a vote or a question the person began stays, and whoever leads ends it |
| An element is locked | Nobody moves, changes or deletes it before it is unlocked. Everybody who edits may unlock it. Comments, votes and reactions still work. Agents leave it alone |
| An element is locked by the owner | Only whoever leads the board unlocks it. The server keeps the lock on |
| A frame is locked | The frame stays. What lies on it still moves. It can be covered, and its place in the order can change |
| An element is covered | Others see a cover with an eye. Whoever leads the board can look under it, and reveals it |
| Somebody writes in an element or moves it | Others see the name of that person on it and cannot change it, agents too. It is free a minute after the last key |
| No network | Writing on the board goes on and is sent when the network is back. Comments, votes, hands, versions and sharing say "No connection to the server." |
| More than 20 people | Others see who changes what, and the result, but not the movement on its way |
| More than 50 people | Cursors are not shown, only the one of the person who presents or leads. Two people can then take the same element at once |
| The board is full | The last change is not saved, the board opens again and says why |
| The waiting room is on | A new guest waits until somebody who manages the board lets them in. Whoever was here before comes back without asking |
| Somebody was removed | They lose access at once, and in the same browser no link lets them back until the block is taken off. From another browser they could give another name, so the waiting room is switched on |
| A link is switched off | Everybody who came with it leaves at once. Switched on again, it is a new link |

## Agents

An agent never has more rights than its person. If the person only looks, the agent only reads. An agent has a level too: it reads, it proposes (people accept or reject) or it writes at once.

| Agent | Whose rights | Level | Where |
|---|---|---|---|
| Own agent with a token | the person who made the token | chosen with the token: reads, proposes or writes | all boards of the person, or the one board chosen with the token |
| Own agent invited in the AI panel | the person who invited it | chosen with the invitation | this board only, for one day |
| Standing agent | the person who added it | reads and proposes, never writes at once | this board, when somebody calls it in a comment. Everybody who comments can call it, so it is not shown covered things, does not lead the meeting (no plan, timer, question or cover), and writes only its answer in the thread it was called in |
| Built-in assistant | the person who writes to it | "Drafts first" proposes, "Changes at once" writes; for people who look or comment it only reads | this board, while the person writes to it |

Agents never get the switches for access: links, people, waiting room, deleting the board. They do not start votes, vote, react, lock or present. The timer, the plan and questions are for agents of people who lead the board; the agent of a co-host is not one of them.

${table(
  ['Tool', 'What it does', 'The person has to', 'Level', 'Own agent', 'Standing agent and assistant'],
  Object.entries(TOOLS).map(([k, t]) => [
    `\`${k}\``,
    t.what,
    need[t.role]!,
    t.level === 'read' ? 'reads' : t.level === 'propose' ? 'proposes or writes' : 'writes',
    'yes',
    SKIPPED.includes(k)
      ? '–'
      : t.level === 'write'
        ? 'the assistant, with "Changes at once"'
        : ['set_plan', 'comment'].includes(k)
          ? 'the assistant'
          : 'yes',
  ]),
)}

## Programs: the HTTP API

The same tokens and the same rules as for agents. The address starts with \`/api/v1\`. See [API.md](API.md).

${table(
  ['Address', 'What it does', 'The person has to', 'Level of the token'],
  Object.entries(V1).map(([k, t]) => {
    const [m, p] = k.split(' ');
    return [
      `\`${m!.toUpperCase()} ${p || '/'}\``,
      t.what,
      t.level === 'none' ? 'nothing, it is public' : need[t.need]!,
      t.level === 'none' ? 'no token' : t.level === 'propose' ? 'proposes or writes' : t.level + 's',
    ];
  }),
)}

## The server behind the buttons

What the server checks by itself, whatever the browser says. "began" and "own" are checked here too.

${table(
  ['Address', 'What it does', 'Least right', 'Account', 'Exceptions'],
  OPS.map((o) => [
    `\`${o.op.replace('/api/boards/:id', '…')}\``,
    o.what,
    need[o.need]!,
    o.extra === 'account' ? 'needed' : o.extra === 'agents' ? 'needed, came without a link' : '',
    Object.entries(o.but ?? {})
      .map(
        ([k, v]) =>
          `${{ demo: 'demo account', lead: 'lead of a space', host: 'server staff at the demo', cohost: 'co-host', gHost: 'co-host without an account', owner: 'owner', out: 'person who was removed' }[k] ?? k}: ${(v as [boolean, string])[1]}`,
      )
      .filter((x, i, l) => l.indexOf(x) === i)
      .join('; '),
  ]),
)}

Everything else on the board goes straight between the browsers, through one connection. The server lets changes of the content through for people who edit and drops them for others. It does not look inside the content. What leads the meeting it lets through only from whoever leads the board, and undoes it otherwise, before anybody else sees it: the settings below, a new question and what a question asks, covering and revealing, a new covered frame or table, any change to one that is there (besides its place in the order of slides) or to what lies on it, the lock of the owner and what is under it, and in what a browser says about its person: showing slides to others, taking everybody along, calling everybody and the pointer.

Three things no browser writes straight into the board, whoever sits at it: comments, reactions, and changes of agents. Comments and reactions carry a name, so they go through the server, which knows who is signed in. A change of an agent is made by the server; a browser can accept or reject one that waits, take back one that was applied, and clear old ones away, and what it leaves for "Undo" has to be the reverse of the change and nothing else. A change that covers, reveals, locks for the owner or touches a question is accepted and taken back by whoever leads. What was deleted comes back, on "Undo", with the cover, the lock and the reactions it had.

${table(
  ['Setting of the board', 'Who changes it, kept by the server'],
  Object.entries(META).map(([, m]) => [m.what, m.ui === 'edit' ? 'whoever edits' : m.ui]),
)}

## What to be honest about

- The browser of everybody on the board, also of a guest who only looks, gets the whole board. Somebody who knows how can read covered elements and private writing there. Do not put secrets under a cover.
- Somebody who knows how and may edit cannot change, move or delete what the owner locked, nor start or end a timer, a vote, a question, private writing or the plan.
- The same person cannot cover, reveal, move, resize or delete a covered frame or table. What lies on it is as if locked for them until it is revealed.
- A person who edits a private board sees the e-mail addresses of the people it is shared with. Guests who came with a link see only names.

## Known faults

${Object.keys(KNOWN).length ? table(['No.', 'What is wrong'], Object.entries(KNOWN)) : 'None. What the tests have found is repaired, and `tests/e2e-who-can.ts` checks that it stays so.'}
`;
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  writeFileSync('docs/WHO-CAN-WHAT.md', doc());
  console.log('docs/WHO-CAN-WHAT.md');
}
