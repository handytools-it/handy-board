// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { type El, newId } from './types';
import { normalize } from './draw';

/** The first board of a new account, and of the demo in the browser (`alone`): a little of everything, ready to be moved, changed and thrown away. The demo says only what works without a server. */
export function welcome(L: (pl: string, en: string) => string, alone = false): El[] {
  const out: El[] = [];
  let z = 1;
  const put = (e: Partial<El> & { t: El['t'] }) => {
    const x = normalize({ id: newId(), x: 0, y: 0, w: 100, h: 100, z: e.t === 'frame' ? 0 : z++, ...e } as El);
    out.push(x);
    return x;
  };
  put({
    t: 'text',
    x: 0,
    y: -206,
    text: L('Witaj w Handy Board', 'Welcome to Handy Board'),
    fs: 56,
    bold: true,
    aw: true,
  });
  put({
    t: 'text',
    x: 0,
    y: -122,
    w: 1240,
    aw: false,
    fs: 22,
    tc: 'gray',
    text: alone
      ? L(
          'To demo działa w Twojej przeglądarce, bez konta i bez serwera. Wszystko, co tu zrobisz, zostaje na tym urządzeniu. Przesuwaj, zmieniaj i usuwaj do woli: to Twoja tablica.',
          'This demo runs in your browser, with no account and no server. Everything you do here stays on this device. Move, change and delete whatever you like: this board is yours.',
        )
      : L(
          'To Twoja pierwsza tablica. Jest tu po trochu wszystkiego: przesuwaj, zmieniaj i usuwaj do woli. Pięć minut wystarczy, żeby poznać najważniejsze.',
          'This is your first board, with a little of everything. Move, change and delete whatever you like. Five minutes are enough to learn the essentials.',
        ),
  });

  put({ t: 'frame', x: 0, y: 0, w: 700, h: 470, text: L('Zacznij tutaj', 'Start here') });
  (
    [
      [
        L('Przeciągnij tę kartę', 'Drag this card'),
        L(
          'Kliknij dwukrotnie puste miejsce, żeby dodać karteczkę. Na telefonie najpierw dotknij karty, potem ją przeciągnij.',
          'Double-click an empty spot to add a note. On a phone, tap the card first, then drag it.',
        ),
      ],
      alone
        ? [
            L('Otwórz drugą kartę', 'Open a second tab'),
            L(
              'Kliknij „Udostępnij” u góry. Druga karta to druga osoba: zobaczysz jej kursor i zmiany na żywo.',
              'Click "Share" at the top. The second tab is a second person: you will see their cursor and changes live.',
            ),
          ]
        : [
            L('Zaproś kogoś', 'Invite someone'),
            L(
              'Kliknij „Udostępnij” u góry i włącz link. Gość podaje tylko imię, konta nie potrzebuje.',
              'Click "Share" at the top and turn a link on. A guest gives only a name and needs no account.',
            ),
          ],
      [
        L('Poprowadź warsztat', 'Run a workshop'),
        L(
          'W menu „Warsztat” są głosowanie, timer, plan warsztatu i koło do losowania.',
          'The "Workshop" menu has voting, a timer, a workshop plan and a wheel for drawing lots.',
        ),
      ],
      [
        L('Zabierz tablicę ze sobą', 'Take the board with you'),
        L(
          'Menu przy nazwie tablicy, część „Pobierz”: PDF, PNG, SVG, Markdown albo plik JSON.',
          'The menu next to the board name, under "Download": PDF, PNG, SVG, Markdown or a JSON file.',
        ),
      ],
    ] as const
  ).forEach(([a, b], i) =>
    put({
      t: 'card',
      x: 24 + (i % 2) * 336,
      y: 60 + Math.floor(i / 2) * 200,
      w: 312,
      text: a,
      desc: b,
      status: i ? 'todo' : 'doing',
    }),
  );

  put({ t: 'frame', x: 740, y: 0, w: 640, h: 470, text: L('Pomysły na dzień zespołu', 'Ideas for a team day') });
  put({
    t: 'text',
    x: 764,
    y: 18,
    w: 592,
    aw: false,
    fs: 17,
    tc: 'gray',
    text: L(
      'Zaznacz kilka karteczek i wybierz „Głosuj na zaznaczone…”. Każda osoba dostaje swoje głosy.',
      'Select a few notes and choose "Vote on the selected…". Every person gets their own votes.',
    ),
  });
  const ideas: [string, string][] = [
    [L('Spływ kajakowy', 'A canoe trip'), 'yellow'],
    [L('Wspólne gotowanie', 'Cooking together'), 'coral'],
    [L('Gra miejska', 'A city game'), 'blue'],
    [L('Wieczór planszówek', 'A board game night'), 'green'],
    [L('Wycieczka w góry', 'A hike in the hills'), 'orange'],
    [L('Warsztat z ceramiki', 'A pottery class'), 'yellow'],
  ];
  const notes = ideas.map(([text, color], k) =>
    put({
      t: 'sticky',
      x: 764 + (k % 3) * 200,
      y: 92 + Math.floor(k / 3) * 184,
      w: 180,
      h: 168,
      color,
      text,
      align: 'center',
    }),
  );
  put({ t: 'stamp', x: notes[0].x + 132, y: notes[0].y - 18, w: 52, h: 52, text: '👍' });

  put({ t: 'frame', x: 0, y: 530, w: 700, h: 380, text: L('Kształty i łączniki', 'Shapes and connectors') });
  const step = (i: number, kind: El['kind'], color: string, text: string) =>
    put({ t: 'shape', kind, x: 40 + i * 220, y: 650, w: 170, h: 96, color, text });
  const a = step(0, 'pill', 'green', L('Pomysł', 'Idea')),
    b = step(1, 'diamond', 'yellow', L('Warto?', 'Worth it?')),
    c = step(2, 'round', 'blue', L('Plan', 'Plan'));
  put({ t: 'line', from: { id: a.id }, to: { id: b.id }, a1: 'arrow' });
  put({ t: 'line', from: { id: b.id }, to: { id: c.id }, a1: 'arrow', text: L('tak', 'yes') });
  put({
    t: 'text',
    x: 40,
    y: 800,
    w: 620,
    aw: false,
    fs: 17,
    tc: 'gray',
    text: L(
      'Przesuń kształt: łącznik pójdzie za nim. Nowy łącznik zaczniesz od kropki przy zaznaczonym elemencie.',
      'Move a shape and its connector follows. Start a new connector from the dot next to a selected element.',
    ),
  });

  put({
    t: 'table',
    x: 740,
    y: 590,
    w: 640,
    cells: [
      [L('Zadanie', 'Task'), L('Kto', 'Who'), L('Kiedy', 'When')],
      [L('Zebrać pomysły', 'Collect ideas'), L('wszyscy', 'everyone'), L('dziś', 'today')],
      [L('Wybrać trzy najlepsze', 'Pick the best three'), L('głosowanie', 'a vote'), L('jutro', 'tomorrow')],
      [L('Zarezerwować termin', 'Book a date'), '', ''],
    ],
  });
  put({ t: 'text', x: 740, y: 548, fs: 20, bold: true, aw: true, text: L('Tabela', 'A table') });

  put({
    t: 'doc',
    x: 1420,
    y: 0,
    w: 520,
    text: L(
      '# Co jeszcze tu jest\n\n- **Wstaw** po lewej: obrazy, GIF-y, pliki PDF, tabele, dokumenty, karty zadań i naklejki.\n- **Pisak** i zakreślacz do rysowania odręcznego.\n- **Ramki** jako slajdy: przycisk „Prezentuj” u góry.\n- **Komentarze**: zaznacz element i naciśnij C.\n- **Szablony**: na liście tablic wybierz „Z szablonu”.\n- Historia wersji, wyszukiwanie, ciemny wygląd i sześć języków.\n\nTen tekst to dokument. Kliknij go dwukrotnie, żeby pisać dalej.',
      '# What else is here\n\n- **Insert** on the left: images, GIFs, PDF files, tables, documents, task cards and stickers.\n- A **pen** and a highlighter for drawing by hand.\n- **Frames** as slides: the "Present" button at the top.\n- **Comments**: select an element and press C.\n- **Templates**: choose "From a template" on the list of boards.\n- Version history, search, a dark look and six languages.\n\nThis text is a document. Double-click it to keep writing.',
    ),
  });
  put({
    t: 'sticky',
    x: 1420,
    y: 590,
    w: 240,
    h: 200,
    color: 'white',
    text: alone
      ? L(
          'Czego tu nie ma: zapraszania osób linkiem, AI i agentów. Do tego potrzebny jest serwer. Zobaczysz je w demo z e-mailem albo na własnym serwerze.',
          'What is missing here: inviting people with a link, AI and agents. Those need a server. You can see them in the e-mail demo or on your own server.',
        )
      : L(
          'Pracujesz z agentem AI? Otwórz „AI” u góry i zaproś go na tablicę. Pisze pod własnym imieniem, a jego zmiany cofniesz jednym kliknięciem.',
          'Working with an AI agent? Open "AI" at the top and invite it to the board. It writes under its own name, and one click undoes its changes.',
        ),
  });
  return out;
}
