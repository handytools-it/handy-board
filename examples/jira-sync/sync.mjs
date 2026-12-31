#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/**
 * Keeps a Handy Board and a Jira project in step, both ways. An example to copy and change: one file, no libraries, Node 22.13 or newer.
 * What it does and how to start it: README.md next to this file. What each address of the board does: docs/API.md.
 */
import { readFile, rename, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const e = process.env;
const conf = {
  board: (e.BOARD_URL ?? '').replace(/\/+$/, ''),
  boardId: e.BOARD_ID,
  token: e.BOARD_TOKEN,
  frame: e.BOARD_FRAME || undefined,
  jira: (e.JIRA_URL ?? '').replace(/\/+$/, ''),
  user: e.JIRA_EMAIL,
  key: e.JIRA_API_TOKEN,
  jql: e.JIRA_JQL,
  project: e.JIRA_PROJECT || undefined,
  type: e.JIRA_ISSUE_TYPE || 'Task',
  tag: e.NEW_ISSUE_TAG || 'jira',
  remove: e.REMOVE_MISSING === '1',
  file: e.STATE_FILE || 'jira-sync.json',
  every: Number(e.EVERY_SECONDS || 30) * 1000,
};

async function call(url, headers, method = 'GET', body) {
  const r = await fetch(url, {
    method,
    headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  const text = await r.text();
  if (!r.ok)
    throw Object.assign(new Error(`${method} ${new URL(url).pathname} answered ${r.status}: ${text.slice(0, 300)}`), {
      status: r.status,
    });
  return text ? JSON.parse(text) : null;
}
const board = (path, method, body) =>
  call(`${conf.board}/api/v1/boards/${conf.boardId}${path}`, { Authorization: `Bearer ${conf.token}` }, method, body);
const jira = (path, method, body) =>
  call(
    `${conf.jira}/rest/api/3${path}`,
    { Authorization: 'Basic ' + Buffer.from(`${conf.user}:${conf.key}`).toString('base64') },
    method,
    body,
  );

/** Three states on a card, three groups of statuses in Jira. Anything unknown counts as work in progress. */
const statusOf = (s) => ({ new: 'todo', done: 'done' })[s?.statusCategory?.key] ?? 'doing';
const card = (i) => ({
  text: i.fields.summary ?? '',
  status: statusOf(i.fields.status),
  due: i.fields.duedate ?? '',
  assignee: i.fields.assignee?.displayName ?? '',
});
/** What people may change on the board. The assignee only comes from Jira. */
const BOTH = ['text', 'status', 'due'];

async function issues(recent) {
  const all = [];
  let next;
  do {
    const q = new URLSearchParams({
      jql: conf.jql,
      fields: 'summary,status,duedate,assignee',
      maxResults: '100',
      ...(next ? { nextPageToken: next } : {}),
    });
    for (const id of recent) q.append('reconcileIssues', id); // Jira's search lags a little; this asks it to be fresh for what was just written
    const r = await jira(`/search/jql?${q}`);
    all.push(...r.issues);
    next = r.isLast ? undefined : r.nextPageToken;
  } while (next);
  return new Map(all.map((i) => [i.key, { issue: i.id, ...card(i) }]));
}
async function move(key, want) {
  const { transitions } = await jira(`/issue/${key}/transitions`);
  const t = transitions.find((x) => statusOf(x.to) === want);
  if (!t) throw new Error(`${key}: Jira has no step from here to "${want}"`);
  await jira(`/issue/${key}/transitions`, 'POST', { transition: { id: t.id } });
}
async function toJira(key, change) {
  const fields = {};
  if ('text' in change) fields.summary = change.text.replace(/\s+/g, ' ').trim().slice(0, 255);
  if ('due' in change) fields.duedate = change.due || null;
  if (Object.keys(fields).length) await jira(`/issue/${key}`, 'PUT', { fields });
  if ('status' in change) await move(key, change.status);
}

/**
 * One round. `state.last` remembers what both sides agreed on last time. Comparing with it tells who changed what, and it also stops echoes:
 * a change this program made itself looks the same on both sides, so it is not a change any more.
 */
export async function round(state, log = console.log) {
  state.last ??= {};
  state.made ??= {};
  const last = state.last;
  const there = await issues(state.recent ?? []);
  state.recent = [];
  if (conf.project) await tie(state); // cards whose issue was created, but the key did not get onto the card
  const here = await board('/elements?source=jira');
  const cards = new Map(here.elements.map((c) => [c.key, c]));
  const list = [],
    agreed = {};
  for (const [key, { issue, ...j }] of there) {
    const was = last[key],
      c = cards.get(key);
    // only cards this program has tied to an issue count: anybody who edits the board could write a foreign key on a card
    const ours = was && c && c.id === was.id;
    if (ours && (c.typing || c.private)) {
      list.push({ key, type: 'card' });
      continue;
    }
    const out = { ...j };
    agreed[key] = { ...was };
    if (ours) {
      const change = {};
      for (const k of BOTH) {
        const mine = c[k] ?? '',
          then = was[k] ?? '';
        if (mine !== then && j[k] === then && (k !== 'text' || mine.trim())) change[k] = mine;
      } // when both sides changed the same thing, Jira wins
      for (const k of Object.keys(change))
        try {
          await toJira(key, { [k]: change[k] });
          out[k] = agreed[key][k] = change[k];
          state.recent.push(issue);
          log(`board -> jira  ${key}: ${k}`);
        } catch (x) {
          log(`${key}: ${k} not changed in Jira. ${x.message}`);
        }
    }
    list.push({ key, type: 'card', ...out, link: `${conf.jira}/browse/${key}`, ...(c ? { rev: c.rev } : {}) });
  }
  const r = await board('/sync', 'PUT', {
    source: 'jira',
    frame: conf.frame,
    missing: conf.remove ? 'delete' : 'keep',
    elements: list,
  });
  if (r.created.length || r.updated.length || r.deleted.length)
    log(`jira -> board  ${r.created.length} new, ${r.updated.length} changed, ${r.deleted.length} removed`);
  const made = new Map(r.created.map((c) => [c.key, c.id]));
  const skipped = new Set(r.skipped.map((c) => c.key));
  for (const q of list)
    if (q.link)
      last[q.key] = skipped.has(q.key)
        ? { ...agreed[q.key], id: agreed[q.key].id ?? cards.get(q.key).id }
        : { id: made.get(q.key) ?? cards.get(q.key).id, text: q.text, status: q.status, due: q.due };
  for (const { key } of r.deleted) delete last[key];
  if (conf.project) await fresh(state, log);
  state.recent = [...new Set(state.recent)].slice(0, 50);
  return state;
}
/** Cards people made on the board and tagged become issues. */
async function fresh(state, log) {
  const { elements } = await board('/elements?type=card');
  for (const c of elements) {
    if (c.key || state.made[c.id] || c.typing || c.private || !c.text?.trim() || !c.tags?.includes(conf.tag)) continue;
    const { key, id } = await jira('/issue', 'POST', {
      fields: {
        project: { key: conf.project },
        issuetype: { name: conf.type },
        summary: c.text.replace(/\s+/g, ' ').trim().slice(0, 255),
        ...(c.due ? { duedate: c.due } : {}),
      },
    });
    state.made[c.id] = { key, text: c.text, due: c.due ?? '' };
    state.recent.push(id);
    log(`board -> jira  ${key} created`);
  }
  await tie(state);
}
/** Writes the key of a new issue on its card. If somebody is typing in it, the next round tries again, so no issue is created twice. */
async function tie(state) {
  for (const [id, m] of Object.entries(state.made))
    try {
      await board(`/elements/${id}`, 'PATCH', { source: 'jira', key: m.key, link: `${conf.jira}/browse/${m.key}` });
      state.last[m.key] = { id, text: m.text, status: 'todo', due: m.due };
      delete state.made[id];
    } catch (x) {
      if (x.status === 404) delete state.made[id];
      else if (x.status !== 409) throw x;
    }
}

const load = async () => {
  try {
    return JSON.parse(await readFile(conf.file, 'utf8'));
  } catch (x) {
    if (x.code === 'ENOENT') return {};
    throw x;
  }
};
const save = async (s) => {
  await writeFile(conf.file + '.new', JSON.stringify(s, null, 1));
  await rename(conf.file + '.new', conf.file);
};
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const miss = Object.entries({
    BOARD_URL: conf.board,
    BOARD_ID: conf.boardId,
    BOARD_TOKEN: conf.token,
    JIRA_URL: conf.jira,
    JIRA_EMAIL: conf.user,
    JIRA_API_TOKEN: conf.key,
    JIRA_JQL: conf.jql,
  })
    .filter(([, v]) => !v)
    .map(([k]) => k);
  if (miss.length) {
    console.error('Set these first: ' + miss.join(', '));
    process.exit(2);
  }
  const state = await load();
  const once = process.argv.includes('--once');
  for (;;) {
    let bad = false;
    try {
      await round(state);
    } catch (x) {
      bad = true;
      console.error(new Date().toISOString(), x.message);
    }
    await save(state);
    if (bad && once) process.exit(1);
    if (once) break;
    await new Promise((r) => setTimeout(r, conf.every));
  }
}
