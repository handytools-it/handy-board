// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import * as z from 'zod';

/**
 * What /api/v1 answers, for the OpenAPI description. tests/api.ts compares every answer it gets with these shapes,
 * so a field added to an answer and not described here stops the tests.
 */
const S = (d: string) => z.string().describe(d),
  N = (d: string) => z.number().describe(d),
  B = (d: string) => z.boolean().describe(d);
const at = z.object({ x: z.number(), y: z.number() });
const cursor = N('The place in the list of changes. Give it to /changes as "since"');
const place = z
  .object({ id: z.string(), name: z.string() })
  .nullable()
  .describe('The space the board belongs to, or null');
const role = z
  .enum(['view', 'comment', 'edit', 'owner'])
  .describe('What the person behind the token may do on the board');

const Element = z
  .object({
    id: S('Id of the element'),
    type: S(
      'sticky, card, text, shape, frame, table, doc, link, stamp, connector, line, custom, question, and also image, pdf or drawing, which this API does not create',
    ),
    x: N('Left edge, in board units'),
    y: N('Top edge'),
    width: z.number(),
    height: z.number(),
    text: S('The text, or the title of a frame or card').optional(),
    color: S('Name from the palette or #hex').optional(),
    stroke: z.string().optional(),
    text_color: z.string().optional(),
    font_size: z.number().optional(),
    bold: z.boolean().optional(),
    align: z.string().optional(),
    shape: S('Kind of shape').optional(),
    dashed: z.boolean().optional(),
    description: z.string().optional(),
    assignee: z.string().optional(),
    due: S('A date like 2027-01-31').optional(),
    status: S('todo, doing or done').optional(),
    tags: z.array(z.string()).optional(),
    link: S('Address opened from the element').optional(),
    cells: z.array(z.array(z.string())).describe('Rows of a table, the first one is the header').optional(),
    row_heights: z.array(z.number()).optional(),
    column_widths: z.array(z.number()).optional(),
    from: z.union([z.string(), at]).describe('Where a line begins: the id of an element, or a point').optional(),
    to: z.union([z.string(), at]).optional(),
    line: z.string().optional(),
    arrow: z.enum(['none', 'end', 'both']).optional(),
    points: z.array(z.array(z.number())).describe('Bends of a line, each as [x, y]').optional(),
    element: S('Which plugin element it is').optional(),
    data: z.record(z.string(), z.unknown()).describe('Fields of a plugin element').optional(),
    button: z.looseObject({}).describe('The last button pressed on a plugin element').optional(),
    kind: z.enum(['choice', 'words', 'scale']).describe('Kind of a question: choice, words or scale').optional(),
    options: z.array(z.string()).describe('Options of a choice question').optional(),
    labels: z.tuple([z.string(), z.string()]).describe('Labels under 1 and 5 of a scale question').optional(),
    state: z.enum(['draft', 'open', 'done']).describe('State of a question: draft, open or done').optional(),
    answers: N('How many people answered the question').optional(),
    result: z
      .union([z.array(z.number()), z.array(z.tuple([z.string(), z.number()]))])
      .describe('Published result of a question, present only when state is done')
      .optional(),
    right: z
      .array(z.number())
      .describe('Right option indexes of a choice question, present only when state is done')
      .optional(),
    source: S('The other system this element comes from').optional(),
    key: S('Its key there').optional(),
    frame: S('Id of the frame it lies in').optional(),
    created_by: z.string().optional(),
    locked: B('People locked it, so it cannot be changed').optional(),
    covered: B('Hidden under a cover').optional(),
    private: B('Written in private writing; the content is masked').optional(),
    typing: S('Name of the person editing it now').optional(),
    reactions: z.record(z.string(), z.number()).describe('How many people picked each reaction').optional(),
    rev: N('Number of its last change. Send it back to avoid overwriting people'),
  })
  .meta({ id: 'Element' });
const Skipped = z.object({
  id: z.string(),
  reason: z.enum(['not_found', 'locked', 'changed', 'typing']),
  element: Element.optional(),
});
const Keyed = z.array(z.object({ key: z.string(), id: z.string() }));
const Outcome = {
  change: S('Id of the change, or null when there was nothing to change').nullable(),
  status: z.enum(['applied', 'proposed', 'nothing']).describe('proposed: people on the board see a draft and decide'),
};
const Feed = z
  .object({
    cursor,
    more: B('There is a next page: ask again with the new cursor'),
    reset: B('The cursor is too old. Read all elements again'),
    changes: z.array(
      z.object({
        id: z.string(),
        change: z.enum(['created', 'updated', 'deleted']),
        fields: z.array(z.string()).describe('What changed, for "updated"').optional(),
        by: S('Who did it last; null while the element is private').nullable(),
        via: S('person, api (a program or an agent) or server'),
        at: S('Date and time, ISO 8601'),
        element: Element.optional(),
      }),
    ),
  })
  .meta({ id: 'Changes' });
export const Fault = z
  .object({ error: S('A code for the program'), message: S('A sentence for you'), element: Element.optional() })
  .meta({ id: 'Error' });

export const ANSWERS = {
  root: z.object({
    name: z.string(),
    api: z.number(),
    docs: z.string(),
    source: z.string().optional(),
    openapi: z.string(),
  }),
  me: z.object({
    name: S('Name of the token'),
    level: z.enum(['read', 'propose', 'write']),
    board: S('The only board of this token, or null').nullable(),
  }),
  boards: z.object({
    boards: z.array(
      z.object({
        id: z.string(),
        title: z.string(),
        role,
        updated: S('Date and time, ISO 8601'),
        url: z.string(),
        space: place,
      }),
    ),
  }),
  made: z.object({ id: z.string(), title: z.string(), url: z.string(), space: place }),
  spaces: z.object({
    spaces: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        role: z.enum(['lead', 'member']),
        boards: N('How many boards it has'),
      }),
    ),
  }),
  board: z.object({
    id: z.string(),
    title: z.string(),
    role,
    url: z.string(),
    elements: N('How many elements it has'),
    private_writing: B('People are writing privately now'),
    cursor,
    space: place,
  }),
  elements: z.object({ cursor, elements: z.array(Element) }),
  element: Element,
  added: z.object({
    ...Outcome,
    cursor,
    refs: z.record(z.string(), z.string()).describe('Your refs and the ids they got'),
    ids: z.array(z.string()).describe('Ids in the order of the request'),
    elements: z.array(Element).describe('Empty for a proposal'),
    notes: z.array(z.string()).describe('Remarks, for example that a chosen spot was taken').optional(),
  }),
  changed: z.object({
    ...Outcome,
    cursor,
    skipped: z.array(Skipped).describe('What was not changed, and why'),
    elements: z.array(Element),
  }),
  changedOne: z.object({ ...Outcome, cursor, element: Element }),
  deletedOne: z.object({ ...Outcome, cursor }),
  deleted: z.object({ ...Outcome, cursor, ids: z.array(z.string()), skipped: z.array(Skipped) }),
  synced: z.object({
    cursor,
    created: Keyed,
    updated: Keyed,
    deleted: Keyed,
    unchanged: z.number(),
    skipped: z.array(
      z.object({ key: z.string(), id: z.string(), reason: z.enum(['locked', 'typing', 'private', 'changed']) }),
    ),
  }),
  changes: Feed,
  custom: z.object({ elements: z.array(z.looseObject({ id: S('Send it as "element"'), name: z.unknown() })) }),
  tools: z.object({
    tools: z.array(
      z.object({
        name: z.string(),
        title: z.string(),
        description: z.string(),
        input: z.looseObject({}).describe('JSON Schema of the arguments'),
      }),
    ),
  }),
  tool: z.object({
    text: S('The answer, written for people and models'),
    png: S('Picture in base64, from view_board').optional(),
  }),
};
