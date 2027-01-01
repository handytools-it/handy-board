// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Who can do what on a board, in short, for the people who use it. The full list, which the tests run on, is tests/who.ts:
 *  `is` names its lines, and tests/unit.test.ts checks that `need` says the same here and there. */
import type { Say } from './topics';

/** 1 looks, 2 comments, 3 edits, 4 co-host, 5 the owner alone. Everybody can also do what the ones before can. */
export type Level = 1 | 2 | 3 | 4 | 5;
export type Right = { need: Level; what: string; is: string[] };
export const levels = (L: Say): string[] => [
  L('Podgląd', 'View'),
  L('Komentowanie', 'Comment'),
  L('Edycja', 'Edit'),
  L('Współprowadzenie', 'Co-hosting'),
  L('Właściciel', 'Owner'),
];
export const rights = (L: Say): { title: string; rows: Right[] }[] => [
  {
    title: L('Oglądanie', 'Looking'),
    rows: [
      {
        need: 1,
        what: L('Oglądanie tablicy i szukanie na niej', 'Look at the board and search it'),
        is: ['open', 'zoom', 'search', 'comment-read', 'pdf-read'],
      },
      {
        need: 1,
        what: L('Pobieranie tablicy do pliku', 'Download the board as a file'),
        is: ['export', 'export-pdf', 'copy-out'],
      },
      {
        need: 1,
        what: L('Dołączanie do prezentacji, podążanie za kimś', 'Join a presentation, follow a person'),
        is: ['join-show', 'follow'],
      },
      {
        need: 1,
        what: L('Podnoszenie ręki, reakcje na ekranie', 'Raise a hand, send a reaction'),
        is: ['hand', 'reaction'],
      },
    ],
  },
  {
    title: L('Udział w spotkaniu', 'Taking part'),
    rows: [
      { need: 2, what: L('Komentowanie', 'Comment'), is: ['comment', 'reply', 'resolve'] },
      {
        need: 2,
        what: L('Głosowanie i odpowiadanie na pytania', 'Vote and answer questions'),
        is: ['vote', 'ask-answer'],
      },
      { need: 2, what: L('Reakcje na karteczkach', 'React to notes'), is: ['note-reaction'] },
    ],
  },
  {
    title: L('Treść tablicy', 'Content of the board'),
    rows: [
      {
        need: 3,
        what: L('Dodawanie, zmienianie i usuwanie elementów', 'Add, change and delete elements'),
        is: ['add-sticky', 'add-text', 'add-table', 'add-doc', 'edit-text', 'move', 'colour', 'delete'],
      },
      {
        need: 3,
        what: L('Pliki, szablony i ramki', 'Files, templates and frames'),
        is: ['add-file', 'add-template', 'add-frame', 'frames-order'],
      },
      { need: 3, what: L('Zwykła blokada elementu', 'The ordinary lock of an element'), is: ['lock'] },
      {
        need: 3,
        what: L(
          'Zapisywanie wersji tablicy (nie goście z linku)',
          'Save a version of the board (not guests with a link)',
        ),
        is: ['history'],
      },
    ],
  },
  {
    title: L('Prowadzenie spotkania', 'Leading a meeting'),
    rows: [
      {
        need: 4,
        what: L('Timer, głosowanie i koło losujące', 'Timer, votes and the wheel'),
        is: ['timer', 'vote-start', 'vote-stop', 'vote-show', 'wheel'],
      },
      {
        need: 4,
        what: L('Pytania: dodawanie, rozpoczynanie, pokazywanie wyniku', 'Questions: add, start, show the result'),
        is: ['add-ask', 'ask-edit', 'ask-start', 'ask-show'],
      },
      {
        need: 4,
        what: L('Plan warsztatu i prywatne pisanie', 'Workshop plan and private writing'),
        is: ['plan-write', 'plan-run', 'private'],
      },
      {
        need: 4,
        what: L(
          'Prezentacja dla wszystkich, przywoływanie osób, opuszczanie rąk',
          'Present to everyone, bring people together, lower hands',
        ),
        is: ['lead', 'laser', 'gather', 'hands'],
      },
      { need: 4, what: L('Zakrywanie i odsłanianie', 'Cover and reveal'), is: ['cover', 'peek'] },
      {
        need: 4,
        what: L('Blokada, którą zdejmą tylko prowadzący', 'A lock that only hosts can take off'),
        is: ['lock-owner'],
      },
      {
        need: 4,
        what: L('Nazwa i tło tablicy, powrót do wcześniejszej wersji', 'Name and background, going back to a version'),
        is: ['title', 'face', 'background', 'history-back'],
      },
    ],
  },
  {
    title: L('Dostęp', 'Access'),
    rows: [
      {
        need: 4,
        what: L('Zapraszanie gości: linki i poczekalnia', 'Inviting guests: links and the waiting room'),
        is: ['links', 'pass', 'door'],
      },
      {
        need: 4,
        what: L(
          'Zmienianie uprawnień (nie dla gościa z linku), wypraszanie osób',
          'Changing rights (not possible for a guest with a link), removing people',
        ),
        is: ['members', 'cohost', 'out'],
      },
      {
        need: 5,
        what: L('Zezwalanie innym na używanie własnego AI', 'Letting others use their own AI'),
        is: ['own-ai'],
      },
      {
        need: 5,
        what: L('Usunięcie tablicy albo przekazanie jej komuś', 'Delete the board or hand it over'),
        is: ['board-delete', 'handover'],
      },
    ],
  },
];
