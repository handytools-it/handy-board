// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** A made-up board of a large planning event: a programme board, one area per team, risks, dependencies as lines, notes, a few pictures. All names and texts are invented here. */
import * as Y from 'yjs';
import { putEl, patchEl, elsMap } from '../../src/shared/ops';
import { cleanEl } from '../../src/shared/valid';
import type { El } from '../../src/shared/types';

export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const WORDS =
  'płatność raport logowanie konto klient faktura przelew limit karta wniosek zgoda powiadomienie eksport import wyszukiwarka filtr panel widok lista formularz walidacja błąd poprawka migracja baza usługa kolejka test wdrożenie monitoring alert koszt termin ryzyko zależność zespół sprint cel wynik pomiar szkic projekt makieta przegląd decyzja umowa partner dostawca integracja interfejs wersja dokument opis instrukcja szkolenie wsparcie zgłoszenie priorytet zakres budżet plan etap krok wydanie kanał mobilny aplikacja strona koszyk zamówienie dostawa zwrot rabat cennik oferta kampania segment profil uprawnienie rola hasło sesja token szyfr kopia archiwum dziennik historia zmiana wynik analiza wykres tabela kolumna wiersz pole przycisk okno menu skrót motyw język tłumaczenie strefa waluta kurs podatek stawka saldo wyciąg rata kredyt lokata prowizja opłata blokada reklamacja ankieta ocena opinia'.split(
    ' ',
  );
const TEAMS = [
  'Bobry',
  'Czaple',
  'Dziki',
  'Foki',
  'Gile',
  'Jeże',
  'Kruki',
  'Lisy',
  'Morsy',
  'Orły',
  'Pumy',
  'Rysie',
  'Sowy',
  'Tury',
  'Wydry',
  'Żbiki',
  'Bociany',
  'Jelenie',
  'Kuny',
  'Sarny',
];
const NAMES = [
  'Ada',
  'Bartek',
  'Celina',
  'Darek',
  'Ewa',
  'Filip',
  'Gosia',
  'Hubert',
  'Iga',
  'Jacek',
  'Kasia',
  'Leon',
  'Marta',
  'Norbert',
  'Ola',
  'Paweł',
  'Renata',
  'Szymon',
  'Teresa',
  'Wojtek',
];
const COLORS = ['yellow', 'orange', 'coral', 'pink', 'violet', 'blue', 'teal', 'green', 'lime'];

export interface Pi {
  els: El[];
  threads: any[];
  /** ids of notes people move around */ notes: string[];
  lines: string[];
  next(): El;
}
/** `teams` 16 is an event of about 200 people. `fill` 0..1: how much of the content is already there (0 = the prepared template only). */
export function piBoard(teams = 16, fill = 1, seed = 7): Pi {
  const r = rng(seed);
  const pick = <T>(a: T[]) => a[Math.floor(r() * a.length)];
  const int = (a: number, b: number) => a + Math.floor(r() * (b - a + 1));
  const words = (n: number) => {
    let s = '';
    for (let i = 0; i < n; i++) s += (i ? ' ' : '') + pick(WORDS);
    return s[0].toUpperCase() + s.slice(1);
  };
  const els: El[] = [];
  const notes: string[] = [];
  const lines: string[] = [];
  let z = 1,
    n = 0;
  const id = () => 'pi' + (n++).toString(36).padStart(7, 'x');
  const add = (e: Partial<El> & { t: El['t'] }) => {
    const c = cleanEl({ id: id(), z: z++, x: 0, y: 0, w: 100, h: 100, ...e });
    if (!c) throw new Error('bad element ' + JSON.stringify(e));
    els.push(c);
    return c;
  };
  const person = () => {
    const i = int(0, 199);
    return {
      by: pick(NAMES) + ' ' + String.fromCharCode(65 + (i % 26)) + '.',
      uid: 'u' + i.toString(36).padStart(8, '0') + 'abcdefghij',
    };
  };
  const ITER = 5,
    W = 2600,
    H = 1900;
  // the programme board: teams down, iterations across, features as cards, dependencies as lines
  const prog = add({ t: 'frame', x: 0, y: 0, w: 4200, h: 300 + teams * 230, text: 'Tablica programu' });
  add({
    t: 'table',
    x: 40,
    y: 80,
    w: 4100,
    h: 200 + teams * 230,
    head: true,
    cells: [
      ['Zespół', ...Array.from({ length: ITER }, (_, i) => 'Iteracja ' + (i + 1)), 'Później'],
      ['Kamienie milowe', '', '', '', '', '', ''],
      ...TEAMS.slice(0, teams).map((t) => [t, '', '', '', '', '', '']),
    ],
    cw: [300, 630, 630, 630, 630, 630, 630],
    rh: [60, 140, ...Array(teams).fill(230)],
  });
  const feats: El[] = [];
  const nFeat = Math.round(teams * 4.5 * fill);
  for (let i = 0; i < nFeat; i++) {
    const t = i % teams,
      it = int(0, ITER - 1);
    feats.push(
      add({
        t: 'card',
        x: 360 + it * 630 + int(0, 340),
        y: 290 + t * 230 + int(0, 90),
        w: 260,
        h: 120,
        text: 'F-' + (100 + i) + ' ' + words(int(3, 6)),
        desc: words(int(12, 30)) + '.',
        tags: [pick(['klient', 'platforma', 'zgodność', 'dług']), 'PI-7'],
        who: pick(NAMES),
        status: pick(['todo', 'doing', 'done']),
        color: 'white',
        ...person(),
      }),
    );
    notes.push(feats[i].id);
  }
  for (let i = 0; i < Math.round(teams * 1.2); i++)
    add({
      t: 'sticky',
      x: 360 + int(0, 3000),
      y: 150,
      w: 150,
      h: 100,
      color: 'orange',
      text: words(int(2, 5)),
      ...person(),
    });
  for (let i = 0; i < Math.round(nFeat * 1.6); i++) {
    const a = pick(feats),
      b = pick(feats);
    if (a === b) continue;
    const l = add({
      t: 'line',
      w: 0,
      h: 0,
      from: { id: a.id, side: 'right' },
      to: { id: b.id, side: 'left' },
      stroke: 'red',
      sw: 2,
      ls: 'curve',
      a0: 'none',
      a1: 'triangle',
    });
    lines.push(l.id);
  }
  void prog;
  // one area per team: iterations as columns, stories as notes, goals as a document, risks
  const story = (t: number, it: number, k: number): Partial<El> & { t: El['t'] } => {
    const cols = 4;
    const bx = (t % 4) * (W + 200),
      by = 4400 + Math.floor(t / 4) * (H + 200);
    return {
      t: 'sticky',
      x: bx + 60 + it * 500 + (k % cols) * 115 + int(0, 8),
      y: by + 260 + Math.floor(k / cols) * 115 + int(0, 8),
      w: 108,
      h: 108,
      color: pick(COLORS),
      text: words(int(4, 11)) + (r() < 0.5 ? ' (' + int(1, 13) + ')' : ''),
      ...person(),
    };
  };
  const perIter = () => int(9, 18);
  for (let t = 0; t < teams; t++) {
    const bx = (t % 4) * (W + 200),
      by = 4400 + Math.floor(t / 4) * (H + 200);
    add({ t: 'frame', x: bx, y: by, w: W, h: H, text: 'Zespół ' + TEAMS[t] });
    add({
      t: 'table',
      x: bx + 40,
      y: by + 80,
      w: 2520,
      h: 1100,
      head: true,
      cells: [
        Array.from({ length: ITER }, (_, i) => `Iteracja ${i + 1}`),
        Array.from({ length: ITER }, () => `Pojemność ${int(28, 55)} · Plan ${int(20, 60)}`),
        Array(ITER).fill(''),
      ],
      cw: Array(ITER).fill(504),
      rh: [50, 50, 1000],
    });
    for (let it = 0; it < ITER; it++) {
      const k = Math.round(perIter() * fill);
      for (let j = 0; j < k; j++) notes.push(add(story(t, it, j)).id);
    }
    add({
      t: 'doc',
      x: bx + 40,
      y: by + 1230,
      w: 900,
      h: 560,
      text:
        '# Cele zespołu ' +
        TEAMS[t] +
        '\n\n' +
        Array.from(
          { length: Math.max(2, Math.round(int(6, 9) * fill)) },
          (_, i) => `${i + 1}. ${words(int(8, 16))} (wartość ${int(1, 10)})`,
        ).join('\n') +
        '\n\n## Cele dodatkowe\n\n- ' +
        words(9) +
        '\n- ' +
        words(11),
    });
    add({ t: 'text', x: bx + 1000, y: by + 1230, w: 300, h: 34, fs: 24, text: 'Ryzyka zespołu' });
    for (let j = 0; j < Math.round(int(4, 8) * fill); j++)
      notes.push(
        add({
          t: 'sticky',
          x: bx + 1000 + (j % 4) * 190,
          y: by + 1290 + Math.floor(j / 4) * 190,
          w: 180,
          h: 180,
          color: 'coral',
          text: words(int(6, 14)),
          ...person(),
        }).id,
      );
    add({
      t: 'shape',
      kind: 'round',
      x: bx + 1900,
      y: by + 1230,
      w: 620,
      h: 120,
      color: 'lime',
      stroke: 'ink',
      sw: 2,
      text: 'Pewność zespołu: ' + int(2, 5) + ' / 5',
    });
    for (let j = 0; j < Math.round(int(6, 11) * fill); j++)
      add({ t: 'stamp', x: bx + 1920 + j * 60, y: by + 1380, w: 56, h: 56, text: pick(['👍', '✋', '⭐']) });
  }
  // risks of the whole programme in four fields
  const ry = 4400 + Math.ceil(teams / 4) * (H + 200);
  add({ t: 'frame', x: 0, y: ry, w: 3000, h: 1700, text: 'Ryzyka programu' });
  add({
    t: 'table',
    x: 40,
    y: ry + 80,
    w: 2900,
    h: 1560,
    head: true,
    cells: [
      ['Rozwiązane', 'Ktoś się nim zajmuje'],
      ['', ''],
      ['Przyjęte', 'Ograniczone'],
      ['', ''],
    ],
    cw: [1450, 1450],
    rh: [50, 730, 50, 730],
  });
  for (let j = 0; j < Math.round(teams * 4 * fill); j++)
    notes.push(
      add({
        t: 'sticky',
        x: 80 + (j % 2) * 1450 + int(0, 1150),
        y: ry + 160 + (j % 4 > 1 ? 780 : 0) + int(0, 520),
        w: 180,
        h: 180,
        color: pick(['coral', 'orange', 'yellow', 'green']),
        text: words(int(7, 16)),
        ...person(),
      }).id,
    );
  // agenda and instructions, pictures (their bytes are files, not part of the document), a few pen strokes
  for (let j = 0; j < 3; j++)
    add({
      t: 'doc',
      x: 4400,
      y: j * 1000,
      w: 800,
      h: 900,
      text: '# ' + words(4) + '\n\n' + Array.from({ length: 22 }, () => '- ' + words(int(9, 18))).join('\n'),
    });
  for (let j = 0; j < 6; j++)
    add({
      t: 'image',
      x: 5300 + (j % 3) * 660,
      y: Math.floor(j / 3) * 500,
      w: 640,
      h: 440,
      src: `/f/pi-board/${'abcdefghijkmnpqrstuvwxyz'.slice(j, j + 18)}.png`,
    });
  for (let j = 0; j < Math.round(30 * fill); j++) {
    const pts: number[] = [];
    let x = int(0, 4000),
      y = int(0, 3000);
    for (let k = 0; k < int(40, 160); k++) {
      x += int(-9, 12);
      y += int(-10, 10);
      pts.push(x, y);
    }
    const xs = pts.filter((_, i) => i % 2 === 0),
      ys = pts.filter((_, i) => i % 2 === 1);
    add({
      t: 'draw',
      x: Math.min(...xs),
      y: Math.min(...ys),
      w: Math.max(1, Math.max(...xs) - Math.min(...xs)),
      h: Math.max(1, Math.max(...ys) - Math.min(...ys)),
      pts,
      stroke: 'red',
      sw: 4,
    });
  }
  const threads = Array.from({ length: Math.round(teams * 5 * fill) }, (_, i) => ({
    id: 'th' + i.toString(36).padStart(7, 'x'),
    x: int(0, 9000),
    y: int(0, 9000),
    el: pick(notes.length ? notes : [els[0].id]),
    dx: 1,
    dy: 0,
    msgs: Array.from({ length: int(1, 4) }, (_, k) => ({
      id: 'm' + i + '_' + k,
      by: pick(NAMES),
      uid: person().uid,
      at: 1800000000000 + i * 1000 + k,
      text: words(int(5, 20)),
    })),
  }));
  let extra = 0;
  const next = () => {
    const t = extra % teams,
      it = Math.floor(r() * ITER);
    extra++;
    const c = cleanEl({ id: id(), z: z++, ...story(t, it, int(0, 31)) })!;
    return c;
  };
  return { els, threads, notes, lines, next };
}
export function docOf(p: Pi) {
  const d = new Y.Doc();
  d.transact(() => {
    d.getMap('meta').set('title', 'Planowanie PI 7');
    p.els.forEach((e) => putEl(d, e));
    p.threads.forEach((t) => d.getMap('threads').set(t.id, t));
  });
  return d;
}

export interface Day {
  people: number;
  drags: number;
  dragSteps: number;
  groupDrags: number;
  groupSize: number;
  resizes: number;
  newNotes: number;
  chars: number;
  edits: number;
  editKeys: number;
  lineDrags: number;
}
/** What one person does on an ordinary day of the event, on average. Stated here so anybody can argue with it. */
export const DAY: Day = {
  people: 200,
  drags: 40,
  dragSteps: 45,
  groupDrags: 3,
  groupSize: 8,
  resizes: 4,
  newNotes: 5,
  chars: 45,
  edits: 10,
  editKeys: 15,
  lineDrags: 2,
};
/** One day of work written the way the program writes it: `true` = every pointer move and every key goes into the document (before stage 2); `false` = one write when the hand lets go, and text once a second; `'new'` = one write when the hand lets go and every key (what the program does now, text as differences). */
export function day(d: Y.Doc, p: Pi, o: Day, how: boolean | 'new', seed: number) {
  const live = how === true;
  const r = rng(seed);
  const int = (a: number, b: number) => a + Math.floor(r() * (b - a + 1));
  const pick = <T>(a: T[]) => a[Math.floor(r() * a.length)];
  const m = elsMap(d);
  let writes = 0;
  const as = (who: number, f: () => void) => {
    d.clientID = 1000 + who;
    d.transact(f, 'sim');
    writes++;
  };
  const xy = (id: string) => {
    const e = m.get(id)!;
    return { x: e.get('x') as number, y: e.get('y') as number, w: e.get('w') as number, h: e.get('h') as number };
  };
  const drag = (who: number, ids: string[], steps: number) => {
    const at = ids.map(xy);
    const dx = int(-400, 400),
      dy = int(-300, 300);
    for (let s = live ? 1 : steps; s <= steps; s++)
      as(who, () =>
        ids.forEach((id, i) =>
          patchEl(d, id, { x: Math.round(at[i].x + (dx * s) / steps), y: Math.round(at[i].y + (dy * s) / steps) }),
        ),
      );
  };
  const type = (who: number, id: string, text: string, from = 0) => {
    const per = how ? 1 : 5;
    for (let k = from + per; k < text.length + per; k += per)
      as(who, () => patchEl(d, id, { text: text.slice(0, Math.min(k, text.length)) }));
  };
  const session = seed * 1000; // a new page load is a new writer for the document
  for (let who = 0; who < o.people; who++) {
    const me = session + who;
    for (let i = 0; i < o.newNotes; i++) {
      const e = p.next();
      const text = e.text!.slice(0, o.chars);
      as(me, () => putEl(d, { ...e, text: '' }));
      type(me, e.id, text);
      p.notes.push(e.id);
    }
    for (let i = 0; i < o.drags; i++)
      drag(me, [pick(p.notes)], int(Math.round(o.dragSteps * 0.5), Math.round(o.dragSteps * 1.5)));
    for (let i = 0; i < o.groupDrags; i++)
      drag(
        me,
        Array.from({ length: o.groupSize }, () => pick(p.notes)),
        int(30, 70),
      );
    for (let i = 0; i < o.resizes; i++) {
      const id = pick(p.notes);
      const a = xy(id);
      const dw = int(-40, 120),
        n = live ? 30 : 1;
      for (let s = 1; s <= n; s++)
        as(me, () => patchEl(d, id, { w: Math.round(a.w + (dw * s) / n), h: Math.round(a.h + (dw * s) / n) }));
    }
    for (let i = 0; i < o.edits; i++) {
      const id = pick(p.notes);
      const t = String(m.get(id)!.get('text') ?? '');
      type(me, id, t + ' ' + 'poprawka terminu i zakresu'.slice(0, o.editKeys), t.length);
    }
    for (let i = 0; i < o.lineDrags; i++) {
      if (!p.lines.length) break;
      const id = pick(p.lines);
      const n = live ? 25 : 1;
      const x = int(0, 4000),
        y = int(0, 3000);
      for (let s = 1; s <= n; s++) as(me, () => patchEl(d, id, { to: { x: x + s * 7, y: y + s * 3 } }));
      as(me, () => patchEl(d, id, { to: { id: pick(p.notes), side: 'left' } }));
    }
  }
  return writes;
}
