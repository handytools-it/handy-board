// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Who may do what on a board, as the server decides it. A table, checked in tests/who-can.ts against the running server and against the source: a new address, tool, setting or message that is missing here fails that test. */

/** What a person needs: 1 look, 2 comment, 3 edit, 4 lead and manage (the owner, who manages the board in a space, a co-host). Leading a meeting is not editing: an address, a setting or a tool that starts or ends something for everybody asks for 4. */
export type Need = 1 | 2 | 3 | 4;
/** `account`: guests are refused whatever their link gives. `agents`: only somebody whose agents may work here, which leaves out people who came with a link, whoever looks at the demo and the owner of the server who stepped into a space. */
export type Extra = 'account' | 'agents';
export interface Ctx {
  id: string;
  /** the person who asks */ me: string;
  note: string;
  note2: string;
  frame: string;
  file: string;
  pdf: string;
  theirs: string;
  theirMsg: string;
  mine: string;
  myMsg: string;
  snap: string;
  agent: string;
  vote: string;
  member: string;
  guest: string;
  waiting: string;
  banned: string;
  space: string;
  link: string;
  from: string;
}
export interface Op {
  op: string;
  what: string;
  need: Need;
  extra?: Extra;
  /** everybody, also without access */ open?: true;
  url?: (x: Ctx) => string;
  body?: (x: Ctx) => any;
  raw?: 'png' | 'jpg' | 'pdf';
  /** nothing on the board changes */ reads?: true;
  /** what the case needs besides the usual board */ prep?: (
    'mine' | 'vote' | 'trash' | 'space' | 'provider' | 'late' | 'hand' | 'snap' | 'ask' | 'marks'
  )[];
  /** roles or kinds of people for whom the table above does not hold, with the reason */ but?: {
    [who: string]: [allowed: boolean, why: string];
  };
}
const A = '/api/boards/:id';
export const OPS: Op[] = [
  { op: `GET ${A}`, what: 'Open the board', need: 1, reads: true },
  { op: `GET ${A}/thumb`, what: 'Picture of the board in the list', need: 1, reads: true },
  {
    op: `GET ${A}/export/:fmt`,
    what: 'Download as Markdown, JSON, SVG or PNG',
    need: 1,
    reads: true,
    url: () => '/export/md',
  },
  {
    op: 'GET /f/:id/:file',
    what: 'See a picture or a PDF that lies on the board',
    need: 1,
    reads: true,
    url: (x) => x.file,
  },
  {
    op: `PATCH ${A}`,
    what: 'Change the name and the picture of the board',
    need: 4,
    body: () => ({ title: 'Nowa nazwa' }),
  },
  { op: `GET ${A}/face`, what: 'See the picture for the list before it is saved', need: 4, reads: true },
  {
    op: `DELETE ${A}`,
    what: 'Put the board in the trash',
    need: 4,
    but: { cohost: [false, 'only the owner'], gHost: [false, 'only the owner'] },
  },
  {
    op: `POST ${A}/untrash`,
    what: 'Bring the board back from the trash',
    need: 4,
    prep: ['trash'],
    but: { cohost: [false, 'only the owner'], gHost: [false, 'only the owner'] },
  },
  {
    op: `POST ${A}/copy`,
    what: 'Make an own copy of the board',
    need: 1,
    extra: 'account',
    reads: true,
    body: () => ({ title: 'Moja kopia' }),
    but: { host: [false, 'boards of the demo are only looked at'] },
  },
  {
    op: `POST ${A}/leave`,
    what: 'Leave a board that was shared with you',
    need: 1,
    extra: 'account',
    open: true,
    body: () => ({}),
  },
  { op: `GET ${A}/share`, what: 'See who has access', need: 3, reads: true },
  {
    op: `POST ${A}/links`,
    what: 'Switch a link for guests on or off',
    need: 4,
    body: () => ({ role: 'view', on: false }),
  },
  {
    op: `POST ${A}/members`,
    what: 'Give a person with an account access',
    need: 4,
    body: () => ({ email: 'sam@example.com', role: 'view' }),
    but: { demo: [false, 'a demo account shares only with a link'], gHost: [false, 'needs an account'] },
  },
  {
    op: `DELETE ${A}/members/:uid`,
    what: 'Take access from a person with an account',
    need: 4,
    url: (x) => `/members/${x.member}`,
  },
  {
    op: `POST ${A}/owner`,
    what: 'Hand the board over to another person',
    need: 4,
    body: (x) => ({ id: x.member }),
    but: {
      cohost: [false, 'only the owner'],
      gHost: [false, 'only the owner'],
      demo: [false, 'a demo account shares only with a link'],
      lead: [false, 'a board of a space has no person as its owner'],
      manager: [false, 'a board of a space has no person as its owner'],
    },
  },
  {
    op: `POST ${A}/space`,
    what: 'Say what people of the space may do on the board',
    need: 4,
    prep: ['space'],
    body: () => ({ role: 'comment' }),
    but: {
      cohost: [false, 'only the owner'],
      gHost: [false, 'only the owner'],
      owner: [false, 'only for a board that lies in a space'],
      demo: [false, 'only for a board that lies in a space'],
    },
  },
  {
    op: `POST ${A}/own-ai`,
    what: 'Let others use their own AI on the board',
    need: 4,
    body: () => ({ on: false }),
    but: { cohost: [false, 'only the owner'], gHost: [false, 'only the owner'] },
  },
  { op: `POST ${A}/out`, what: 'Show a person out', need: 4, body: (x) => ({ id: x.guest }) },
  {
    op: `POST ${A}/host`,
    what: 'Make a person a co-host, or take that away',
    need: 4,
    body: (x) => ({ id: x.guest, on: true }),
  },
  { op: `POST ${A}/back`, what: 'Take the block off', need: 4, body: (x) => ({ id: x.banned }) },
  { op: `POST ${A}/admit`, what: 'Let somebody in from the waiting room', need: 4, body: (x) => ({ id: x.waiting }) },
  { op: `POST ${A}/door`, what: 'Switch the waiting room on or off', need: 4, body: () => ({ on: true }) },
  {
    op: `POST ${A}/pass`,
    what: 'Set or take off the password for the links',
    need: 4,
    body: () => ({ password: 'made up 1' }),
  },
  { op: `GET ${A}/door`, what: 'Ask whether one may come in', need: 1, open: true, reads: true },
  {
    op: `POST ${A}/peek`,
    what: 'Read the name of the board before coming in with a link',
    need: 1,
    open: true,
    reads: true,
    body: (x) => ({ key: x.link }),
  },
  {
    op: `POST ${A}/enter`,
    what: 'Come in with a link',
    need: 1,
    open: true,
    reads: true,
    body: (x) => ({ key: x.link, name: 'Nowa osoba' }),
    but: { out: [false, 'shown out'] },
  },
  { op: `POST ${A}/files`, what: 'Add a picture, a GIF or a PDF', need: 3, raw: 'png' },
  {
    op: `POST ${A}/link`,
    what: 'Ask for the title and the picture of a page',
    need: 3,
    reads: true,
    body: () => ({ url: 'http://127.0.0.1/' }),
  },
  {
    op: `POST ${A}/files/:file/page/:n`,
    what: 'Leave a picture of a page of a PDF (also who added the file, for an hour)',
    need: 4,
    raw: 'jpg',
    url: (x) => `/files/${x.pdf.split('/').pop()}/page/1`,
  },
  {
    op: `POST ${A}/files/:file/small`,
    what: 'Leave a small copy of a picture (also who added the file, for an hour)',
    need: 4,
    raw: 'png',
    url: (x) => `/files/${x.file.split('/').pop()}/small`,
  },
  {
    op: `POST ${A}/files/:file/text`,
    what: 'Leave the text of a PDF for agents (also who added the file, for an hour)',
    need: 4,
    url: (x) => `/files/${x.pdf.split('/').pop()}/text`,
    body: () => ({ pages: ['Zmyślony tekst'] }),
  },
  {
    op: `POST ${A}/files/copy`,
    what: 'Bring a picture along from another board',
    need: 3,
    reads: true,
    body: (x) => ({ src: x.file }),
  },
  {
    op: `POST ${A}/comments`,
    what: 'Write a comment, answer, close and open a thread',
    need: 2,
    body: (x) => ({ text: 'Zmyślony komentarz', el: x.note, x: 10, y: 10 }),
  },
  {
    op: `PATCH ${A}/comments/:tid`,
    what: 'Move a comment of somebody else',
    need: 3,
    url: (x) => `/comments/${x.theirs}`,
    body: () => ({ x: 900, y: 900 }),
  },
  {
    op: `PATCH ${A}/comments/:tid (own)`,
    what: 'Move an own comment',
    need: 2,
    prep: ['mine'],
    url: (x) => `/comments/${x.mine}`,
    body: () => ({ x: 900, y: 900 }),
  },
  {
    op: `DELETE ${A}/comments/:tid`,
    what: 'Delete a thread that somebody else began',
    need: 4,
    url: (x) => `/comments/${x.theirs}`,
  },
  {
    op: `DELETE ${A}/comments/:tid (own)`,
    what: 'Delete an own thread',
    need: 2,
    prep: ['mine'],
    url: (x) => `/comments/${x.mine}`,
  },
  {
    op: `PATCH ${A}/comments/:tid/:mid`,
    what: 'Change what somebody else wrote',
    need: 4,
    url: (x) => `/comments/${x.theirs}/${x.theirMsg}`,
    body: () => ({ text: 'Podmiana' }),
    but: {
      cohost: [false, 'nobody changes the words of others'],
      gHost: [false, 'nobody changes the words of others'],
      owner: [false, 'nobody changes the words of others'],
      demo: [false, 'nobody changes the words of others'],
      lead: [false, 'nobody changes the words of others'],
      manager: [false, 'nobody changes the words of others'],
    },
  },
  {
    op: `PATCH ${A}/comments/:tid/:mid (own)`,
    what: 'Change an own comment',
    need: 2,
    prep: ['mine'],
    url: (x) => `/comments/${x.mine}/${x.myMsg}`,
    body: () => ({ text: 'Poprawka' }),
  },
  {
    op: `DELETE ${A}/comments/:tid/:mid`,
    what: 'Delete one comment of somebody else',
    need: 4,
    url: (x) => `/comments/${x.theirs}/${x.theirMsg}`,
  },
  {
    op: `DELETE ${A}/comments/:tid/:mid (own)`,
    what: 'Delete one own comment',
    need: 2,
    prep: ['mine'],
    url: (x) => `/comments/${x.mine}/${x.myMsg}`,
  },
  { op: `POST ${A}/vote/start`, what: 'Start a vote', need: 4, body: () => ({ per: 3 }) },
  { op: `GET ${A}/vote`, what: 'See the own votes', need: 1, reads: true },
  { op: `POST ${A}/vote`, what: 'Vote', need: 2, prep: ['vote'], body: (x) => ({ el: x.note, n: 1 }) },
  { op: `POST ${A}/vote/stop`, what: 'End a vote', need: 4, prep: ['vote'], body: () => ({}) },
  {
    op: `POST ${A}/vote/stop (its host has gone)`,
    what: 'End a vote when whoever began it has gone: still only who leads',
    need: 4,
    prep: ['vote', 'late'],
    body: () => ({}),
  },
  { op: `GET ${A}/ask`, what: 'See the own answers to open questions', need: 1, reads: true },
  {
    op: `GET ${A}/ask/:el/right`,
    what: 'See the right options one marked in a question',
    need: 4,
    reads: true,
    url: () => '/ask/quest001/right',
  },
  {
    op: `POST ${A}/ask/:el/right`,
    what: 'Mark the right options of a question',
    need: 4,
    url: () => '/ask/quest001/right',
    body: () => ({ right: ['a'] }),
  },
  {
    op: `POST ${A}/ask/marks`,
    what: 'Carry the right options over to a copy of a question',
    need: 4,
    reads: true /* only the marks this person may see go along, see tests/ask.ts */,
    prep: ['marks'],
    body: () => ({ pairs: [['quest001', 'quest002']] }),
  },
  {
    op: `POST ${A}/ask/:el/start`,
    what: 'Start a question',
    need: 4,
    url: () => '/ask/quest001/start',
    body: () => ({}),
  },
  {
    op: `POST ${A}/ask/:el/answer`,
    what: 'Answer a question',
    need: 2,
    prep: ['ask'],
    url: () => '/ask/quest001/answer',
    body: () => ({ value: 1 }),
  },
  {
    op: `POST ${A}/ask/:el/show`,
    what: 'Show the result of a question',
    need: 4,
    prep: ['ask'],
    url: () => '/ask/quest001/show',
    body: () => ({}),
  },
  {
    op: `POST ${A}/ask/:el/show (its host has gone)`,
    what: 'Show the result of a question when whoever began it has gone: still only who leads',
    need: 4,
    prep: ['ask', 'late'],
    url: () => '/ask/quest001/show',
    body: () => ({}),
  },
  {
    op: `POST ${A}/ask/:el/again`,
    what: 'Start a question again',
    need: 4,
    prep: ['ask'],
    url: () => '/ask/quest001/again',
    body: () => ({}),
  },
  {
    op: `POST ${A}/ask/:el/again (its host has gone)`,
    what: 'Start a question again when whoever began it has gone: still only who leads',
    need: 4,
    prep: ['ask', 'late'],
    url: () => '/ask/quest001/again',
    body: () => ({}),
  },
  {
    op: `POST ${A}/react`,
    what: 'React to a note with an emoji',
    need: 2,
    body: (x) => ({ el: x.note, r: '👍', on: true }),
  },
  { op: `POST ${A}/hand`, what: 'Raise the own hand', need: 1, body: () => ({ up: true }) },
  {
    op: `POST ${A}/hand (of others)`,
    what: 'Lower the hands of others',
    need: 4,
    prep: ['hand'],
    body: () => ({ up: false, who: '*' }),
  },
  { op: `GET ${A}/history`, what: 'See the saved versions', need: 3, reads: true },
  { op: `POST ${A}/history`, what: 'Save a version with a name', need: 3, body: () => ({ label: 'Moja wersja' }) },
  {
    op: `POST ${A}/history/:sid`,
    what: 'Go back to a saved version',
    need: 4,
    prep: ['snap'],
    url: (x) => `/history/${x.snap}`,
    body: () => ({}),
  },
  {
    op: `POST ${A}/ai`,
    what: 'Write to the built-in assistant',
    need: 1,
    extra: 'account',
    prep: ['provider'],
    reads: true,
    body: (x) => ({ provider: 'zmyslony', messages: [{ role: 'user', text: 'x' }] }),
    but: {
      host: [false, 'what visitors of the demo wrote goes to no AI model'],
      demo: [false, 'needs a key of their own'],
    },
  },
  { op: `GET ${A}/agents`, what: 'See the standing agents of the board', need: 1, reads: true },
  {
    op: `POST ${A}/agents`,
    what: 'Add a standing agent',
    need: 3,
    extra: 'agents',
    prep: ['provider'],
    body: () => ({ role: 'advocate', provider: 'zmyslony' }),
    but: { demo: [false, 'needs a key of their own'] },
  },
  {
    op: `DELETE ${A}/agents/:agent`,
    what: 'Remove a standing agent of somebody else',
    need: 4,
    url: (x) => `/agents/${x.agent}`,
    but: { gHost: [false, 'needs an account'] },
  },
  { op: `GET ${A}/talk`, what: 'Read the own talk with an agent', need: 1, extra: 'agents', reads: true },
  {
    op: `POST ${A}/talk`,
    what: 'Write to the own agent',
    need: 1,
    extra: 'agents',
    body: () => ({ text: 'Zmyślona prośba' }),
  },
  { op: `DELETE ${A}/talk`, what: 'Clear the own talk', need: 1, extra: 'agents', reads: true },
  { op: `POST ${A}/talk/stop`, what: 'Stop the own agent', need: 1, extra: 'agents', reads: true, body: () => ({}) },
  {
    op: `POST ${A}/talk/end`,
    what: 'End the session with the own agent',
    need: 1,
    extra: 'agents',
    reads: true,
    body: () => ({}),
  },
  {
    op: `POST ${A}/talk/invite`,
    what: 'Invite an own agent',
    need: 1,
    extra: 'agents',
    reads: true,
    body: () => ({ level: 'write', name: 'Zmyślony agent' }),
  },
];
/** Addresses about boards that do not belong to one open board. They are checked one by one in tests/who-can.ts. The last two are only in the program for one computer: tests/host.ts checks who gets a ticket to the new address and who does not. */
export const LOOSE = [
  'GET /api/boards',
  'GET /api/trash',
  'POST /api/boards',
  'POST /api/boards/:id/move',
  'POST /api/boards/:id/arrive',
];

/** Everything written to the board itself goes over the socket. The server drops it for people who may not edit. Among people who edit it lets the content through without looking inside, and keeps for those who lead: every setting of the board below, a new question and what a question asks, covering and revealing, and the lock of the owner. `ui`: who has the button. */
export const META: Record<string, { what: string; ui: string }> = {
  title: { what: 'name of the board', ui: 'who leads' },
  bg: { what: 'background', ui: 'who leads' },
  face: { what: 'picture in the list', ui: 'who leads' },
  vote: { what: 'the vote that runs', ui: 'through the server' },
  votes: { what: 'finished votes', ui: 'who leads' },
  show: { what: 'results shown to everybody', ui: 'who leads' },
  hands: { what: 'raised hands', ui: 'through the server' },
  timer: { what: 'timer', ui: 'who leads' },
  priv: { what: 'private writing', ui: 'who leads' },
  plan: { what: 'workshop plan', ui: 'who leads' },
  wheel: { what: 'picker wheel', ui: 'who leads' },
};
export const MAPS = ['els', 'meta', 'threads', 'changes'];
/** What a browser tells about its person. `edit`: thrown away when it comes from somebody who may not edit. `lead`: thrown away unless the person leads the board. `server`: filled in by the server, whatever the browser says. */
export const PEER: Record<string, { rule: 'all' | 'edit' | 'lead' | 'server'; what: string; value: any }> = {
  name: { rule: 'server', what: 'name', value: 'Podszywacz' },
  uid: { rule: 'server', what: 'who it is', value: 'kto-inny' },
  agent: { rule: 'server', what: 'being an agent', value: true },
  color: { rule: 'all', what: 'colour', value: '#123456' },
  cursor: { rule: 'all', what: 'cursor', value: { x: 5, y: 6 } },
  laser: { rule: 'lead', what: 'laser pointer while showing slides to others', value: { x: 7, y: 8 } },
  view: { rule: 'all', what: 'part of the board on the screen, for following', value: { x: 1, y: 2, w: 300, h: 200 } },
  sel: { rule: 'all', what: 'frames around what is selected', value: ['note0001'] },
  rx: { rule: 'all', what: 'reaction that floats up', value: { e: '🎉', at: 1 } },
  pres: { rule: 'lead', what: 'showing slides that others can join', value: 'frame001' },
  doing: { rule: 'all', what: 'what somebody is doing', value: 'pisze' },
  ed: { rule: 'edit', what: 'typing in an element', value: { id: 'note0001', since: 1, at: 1 } },
  mv: { rule: 'edit', what: 'moving elements', value: ['note0001'] },
  lead: { rule: 'lead', what: 'taking everybody along in a presentation', value: 5 },
  call: { rule: 'lead', what: 'bringing everybody to oneself', value: 6 },
};
/** Kinds of messages on the socket, from src/server/rooms.ts. */
export const MESSAGES: Record<string, string> = {
  sync: 'the board itself',
  aware: 'who is here and what they do',
  live: 'movement on its way',
  whole: 'the packed board, only from the server',
  many: 'several at once, only from the server',
  json: 'role, crowd, door, only from the server',
};

/** Tools for agents. `role`: what the person behind the agent needs on the board. An agent never leads for a co-host: being a co-host is for the person on the board, not for their programs. */
export interface ToolRule {
  level: 'read' | 'propose' | 'write';
  role: 0 | Need;
  args?: (x: Ctx) => any;
  reads?: true;
  what: string;
}
export const TOOLS: Record<string, ToolRule> = {
  list_boards: { level: 'read', role: 0, reads: true, what: 'List the boards of the person' },
  create_board: { level: 'write', role: 0, reads: true, args: () => ({ title: 'Od agenta' }), what: 'Create a board' },
  list_templates: { level: 'read', role: 0, reads: true, what: 'List templates' },
  list_custom_elements: { level: 'read', role: 0, reads: true, what: 'List elements of plugins' },
  search: {
    level: 'read',
    role: 0,
    reads: true,
    args: () => ({ query: 'Pierwsza' }),
    what: 'Search all boards of the person',
  },
  get_board: { level: 'read', role: 1, reads: true, what: 'Read the board' },
  view_board: { level: 'read', role: 1, reads: true, what: 'Look at a picture of the board' },
  get_change: { level: 'read', role: 1, reads: true, what: 'Ask what became of a change' },
  list_requests: { level: 'read', role: 1, reads: true, what: 'List comments with @agent' },
  read_document: { level: 'read', role: 1, reads: true, args: () => ({ element_id: 'pdf00001' }), what: 'Read a PDF' },
  get_plan: { level: 'read', role: 1, reads: true, what: 'Read the workshop plan' },
  get_votes: { level: 'read', role: 1, reads: true, what: 'Read the results of a vote' },
  wait_for_message: { level: 'read', role: 1, reads: true, what: 'Sit on the board and talk with the person' },
  add_elements: {
    level: 'propose',
    role: 3,
    args: () => ({ elements: [{ type: 'sticky', text: 'Od agenta' }] }),
    what: 'Add elements',
  },
  add_diagram: { level: 'propose', role: 3, args: () => ({ outline: 'Plan\n  Krok' }), what: 'Draw a diagram' },
  add_template: { level: 'propose', role: 3, args: () => ({ template: 'kickoff' }), what: 'Add a template' },
  update_elements: {
    level: 'propose',
    role: 3,
    args: (x) => ({ updates: [{ id: x.note, text: 'Zmiana agenta' }] }),
    what: 'Change elements',
  },
  organize: {
    level: 'propose',
    role: 3,
    args: (x) => ({ groups: [{ title: 'Grupa', ids: [x.note, x.note2] }] }),
    what: 'Group and arrange elements',
  },
  delete_elements: { level: 'propose', role: 3, args: (x) => ({ ids: [x.note] }), what: 'Delete elements' },
  set_plan: {
    level: 'propose',
    role: 4,
    args: () => ({ steps: [{ title: 'Krok', minutes: 5, kind: 'talk' }] }),
    what: 'Write the workshop plan',
  },
  comment: {
    level: 'propose',
    role: 2,
    args: (x) => ({ element_id: x.note, text: 'Komentarz agenta' }),
    what: 'Write a comment',
  },
  timer: { level: 'write', role: 4, args: () => ({ minutes: 5 }), what: 'Start and stop the timer' },
  run_question: {
    level: 'write',
    role: 4,
    args: () => ({ element_id: 'quest001', action: 'start' }),
    what: 'Start a question, show its result, start it again',
  },
};
/** The HTTP API for programs. The path is under /api/v1. */
export const V1: Record<
  string,
  {
    need: 0 | Need;
    level: 'none' | 'read' | 'propose' | 'write';
    url?: (x: Ctx) => string;
    body?: (x: Ctx) => any;
    reads?: true;
    what: string;
  }
> = {
  'get ': { need: 0, level: 'none', reads: true, what: 'About the API' },
  'get /openapi.json': { need: 0, level: 'none', reads: true, what: 'Description for machines' },
  'get /me': { need: 0, level: 'read', reads: true, what: 'Whose token it is' },
  'get /boards': { need: 0, level: 'read', reads: true, what: 'List of boards' },
  'get /spaces': { need: 0, level: 'read', reads: true, what: 'List of spaces' },
  'post /boards': {
    need: 0,
    level: 'write',
    reads: true,
    body: () => ({ title: 'Z programu' }),
    what: 'Create a board',
  },
  'get /custom-elements': { need: 0, level: 'read', reads: true, what: 'Elements of plugins' },
  'get /tools': { need: 0, level: 'read', reads: true, what: 'List of tools' },
  'post /tools/:name': {
    need: 1,
    level: 'read',
    reads: true,
    url: () => '/tools/get_board',
    body: (x) => ({ board_id: x.id }),
    what: 'Use a tool',
  },
  'get /agent': { need: 0, level: 'read', reads: true, what: 'The invitation, read by the agent' },
  'get /boards/:id': { need: 1, level: 'read', reads: true, what: 'Read a board' },
  'get /boards/:id/elements': { need: 1, level: 'read', reads: true, what: 'Read the elements' },
  'get /boards/:id/elements/:el': {
    need: 1,
    level: 'read',
    reads: true,
    url: (x) => `/boards/${x.id}/elements/${x.note}`,
    what: 'Read one element',
  },
  'get /boards/:id/changes': { need: 1, level: 'read', reads: true, what: 'What changed' },
  'post /boards/:id/elements': {
    need: 3,
    level: 'propose',
    body: () => ({ elements: [{ type: 'sticky', text: 'Z programu' }] }),
    what: 'Add elements',
  },
  'patch /boards/:id/elements': {
    need: 3,
    level: 'propose',
    body: (x) => ({ elements: [{ id: x.note, text: 'Z programu' }] }),
    what: 'Change elements',
  },
  'patch /boards/:id/elements/:el': {
    need: 3,
    level: 'propose',
    url: (x) => `/boards/${x.id}/elements/${x.note}`,
    body: () => ({ text: 'Z programu' }),
    what: 'Change one element',
  },
  'delete /boards/:id/elements/:el': {
    need: 3,
    level: 'propose',
    url: (x) => `/boards/${x.id}/elements/${x.note}`,
    what: 'Delete one element',
  },
  'delete /boards/:id/elements': {
    need: 3,
    level: 'propose',
    url: (x) => `/boards/${x.id}/elements?ids=${x.note}`,
    what: 'Delete elements',
  },
  'put /boards/:id/sync': {
    need: 3,
    level: 'write',
    body: () => ({ source: 'zmyslone', elements: [{ key: 'A-1', type: 'card', text: 'Z programu' }] }),
    what: 'Keep in step with another tool',
  },
};
