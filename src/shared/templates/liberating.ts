// SPDX-License-Identifier: AGPL-3.0-or-later OR CC-BY-SA-4.0
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Boards for thirteen Liberating Structures.
 *
 *  The methods: Liberating Structures by Henri Lipmanowicz and Keith McCandless, with Nancy White (Liberating Structures Fieldbook, 2026).
 *  Address: https://www.liberatingstructures.com, each method has the address of its own page below.
 *  Licence: Creative Commons Attribution-ShareAlike 4.0 International, https://creativecommons.org/licenses/by-sa/4.0/
 *  (read on 31 December 2026 at https://www.liberatingstructures.com/cc-license).
 *
 *  Ours: the arrangement of every board, the drawings, all the words in every language, and the way the steps are joined into a plan. Changed against the source:
 *  some steps are joined, breaks and parts for a meeting in a room are left out. We took no sentences, pictures or icons, and draw no icons for the structures: the authors ask for that.
 *  The authors have not checked these boards. This file may be used under either licence named in the first line. */
import { bounds } from '../geometry';
import { C, colFrame, F, guide, LN, mk, S, SH, T, TB, type P, type Say, type Template } from './kit';

const HOME = 'https://www.liberatingstructures.com/',
  BY_SA = 'https://creativecommons.org/licenses/by-sa/4.0/',
  /** where the frames start, right of the hints */ X = 440;
/** Everything on the board, and under it the source: the method, its authors, the licence, and links to both. `got` says that the cards already have all they need, so nobody's computer asks the pages for a title or a picture. */
const board = (L: Say, name: string, page: string, ps: P[], authors = 'Henri Lipmanowicz, Keith McCandless') => {
  const els = mk(ps),
    at = new Map(els.map((e) => [e.id, e])),
    y = Math.max(...els.map((e) => bounds(e, (i) => at.get(i))).map((b) => b.y + b.h)) + 60;
  const card = (x: number, href: string, text: string): P => ({ t: 'link', x, y, w: 300, href, text, got: true });
  return mk([
    ...ps,
    card(0, HOME + page, name),
    card(320, BY_SA, 'CC BY-SA 4.0'),
    T(
      650,
      y,
      [
        `${name} (Liberating Structures): ${authors}. ${HOME}${page}`,
        L(
          'Tablica korzysta z treści www.liberatingstructures.com i książki Liberating Structures Fieldbook (2026). Autorzy: Keith McCandless, Henri Lipmanowicz i Nancy White. Licencja: CC BY-SA 4.0.',
          'This board uses content from www.liberatingstructures.com and the Liberating Structures Fieldbook (2026) by Keith McCandless, Henri Lipmanowicz and Nancy White. Licence: CC BY-SA 4.0.',
        ),
        L(
          'Układ i słowa są nasze, autorzy metody ich nie sprawdzali. Tablicę możesz używać i zmieniać na tej samej licencji.',
          'The arrangement and the words are ours; the authors of the method have not checked them. You may use and change this board under the same licence.',
        ),
      ].join('\n'),
      14,
      1240,
      { tc: 'gray' },
    ),
  ]);
};
const how = (L: Say, h: number, lines: string[]) => guide(0, 0, 400, h, L('Jak prowadzić', 'How to run'), lines);
/** A frame with its hint in gray under the name. */
const area = (x: number, w: number, h: number, name: string, hint: string): P[] => [
  F(x, 0, w, h, name),
  T(x + 24, 20, hint, 18, w - 48, { tc: 'gray' }),
];
const label = (x: number, y: number, w: number, text: string): P => T(x, y, text, 18, w, { bold: true });
/** The narrow first frame: one question or topic for everybody. */
const topic = (h: number, name: string, hint: string): P[] => [
  F(X, 0, 340, h, name),
  T(X + 24, 20, hint, 18, 292, { tc: 'gray' }),
  S(X + 24, 130, '', 'yellow', 292, 220),
];
const cards = (x: number, y: number, w: number, n: number, name: string, desc: string): P[] =>
  Array.from({ length: n }, (_, i) => C(x, y + i * 180, w, `${name} ${i + 1}`, { desc }));
/** An empty table under a row of names. */
const table = (x: number, y: number, w: number, names: string[], rows: number, tall: number, cw?: number[]): P =>
  TB(x, y, w, [names, ...Array.from({ length: rows }, () => names.map(() => ''))], cw, {
    rh: [46, ...Array<number>(rows).fill(tall)],
  });

export const LIBERATING: Template[] = [
  {
    id: 'ls-1-2-4-all',
    group: 'ls',
    pl: '1-2-4-All',
    en: '1-2-4-All',
    dpl: 'Każdy ma głos: najpierw sam, potem w parze, w czwórce i razem',
    den: 'Everybody has a say: first alone, then in a pair, in a group of four, and together',
    plan: [
      [0, 1, 'talk'],
      [1, 1, 'write'],
      [2, 2, 'talk'],
      [3, 5, 'talk'],
      [4, 7, 'talk'],
    ],
    make: (L) =>
      board(L, '1-2-4-All', '1-2-4-all', [
        ...how(L, 700, [
          L('Około 15 minut, od 4 osób.', 'About 15 minutes, from 4 people.'),
          '',
          L('1. Pokaż pytanie i przeczytaj je na głos.', '1. Show the question and read it out.'),
          L('2. Minuta ciszy. Każda osoba pisze sama.', '2. A minute of silence. Everyone writes alone.'),
          L('3. Pary łączą i rozwijają pomysły.', '3. Pairs join their ideas and build on them.'),
          L('4. Dwie pary tworzą czwórkę i wybierają to, co ważne.', '4. Two pairs make a four and pick what matters.'),
          L('5. Każda czwórka mówi wszystkim o jednej rzeczy.', '5. Each four tells everybody about one thing.'),
          '',
          L(
            'Pilnuj czasu i nie podpowiadaj. Online zamiast par i czwórek możesz zrobić trójki.',
            'Keep the time and do not help with answers. Online, groups of three can replace pairs and fours.',
          ),
        ]),
        ...topic(
          700,
          L('Pytanie', 'Question'),
          L('Co chcecie rozwiązać? Jedno pytanie dla wszystkich.', 'What do you want to solve? One question for all.'),
        ),
        ...(
          [
            [
              L('1: samodzielnie', '1: alone'),
              L('W ciszy. Jeden pomysł na karteczkę.', 'In silence. One idea per note.'),
              'yellow',
              9,
            ],
            [
              L('2: w parach', '2: in pairs'),
              L('Co nas łączy? Co możemy dodać?', 'What do we share? What can we add?'),
              'orange',
              6,
            ],
            [
              L('4: w czwórkach', '4: in fours'),
              L('Co się powtarza, a co jest inne niż reszta?', 'What comes back, and what stands out?'),
              'blue',
              6,
            ],
            [
              L('Wszyscy razem', 'All together'),
              L('Co powinna usłyszeć cała grupa?', 'What should the whole group hear?'),
              'green',
              6,
            ],
          ] as [string, string, string, number][]
        ).flatMap(([name, hint, color, n], i) => colFrame(X + 380 + i * 580, 0, 540, 700, name, hint, color, n)),
      ]),
  },
  {
    id: 'ls-15-percent',
    group: 'ls',
    pl: '15% Solutions',
    en: '15% Solutions',
    dpl: 'Małe kroki, które każdy może zrobić od razu, bez zgody i dodatkowych środków',
    den: 'Small steps each person can take now, with no permission and no extra means',
    plan: [
      [0, 1, 'talk'],
      [1, 5, 'write'],
      [2, 9, 'talk'],
      [2, 11, 'talk'],
      [3, 2, 'talk'],
    ],
    make: (L) =>
      board(L, '15% Solutions', '15-percent-solutions', [
        ...how(L, 800, [
          L('Około 30 minut, dowolna grupa.', 'About 30 minutes, any group.'),
          '',
          L('1. Nazwijcie wyzwanie.', '1. Name the challenge.'),
          L(
            '2. Każda osoba szuka tego, co może zrobić już teraz, sama.',
            '2. Everyone looks for what they can do now, on their own.',
          ),
          L('3. W trójkach każda osoba czyta swoje pomysły.', '3. In threes, each person reads out their ideas.'),
          L(
            '4. Pozostałe dwie dopytują i radzą. Sprawdzają też, czy to naprawdę zależy od tej osoby.',
            '4. The other two ask and advise. They also check that it is really up to that person.',
          ),
          L('5. Kilka osób mówi, co je zainspirowało.', '5. A few people say what inspired them.'),
          '',
          L(
            'Na początek opowiedz o małej zmianie, która dała duży skutek.',
            'Begin with a story of a small change that had a big effect.',
          ),
        ]),
        ...topic(
          800,
          L('Wyzwanie', 'Challenge'),
          L('Co jest dla nas trudne i ważne?', 'What is hard and important for us?'),
        ),
        ...area(
          X + 380,
          890,
          800,
          L('Moje 15%', 'My 15%'),
          L(
            'Co mogę zrobić od razu, bez pytania o zgodę i bez dodatkowych pieniędzy?',
            'What can I do right away, without asking for permission or more money?',
          ),
        ),
        SH(X + 404, 104, 700, 90, L('Zależy od innych', 'Up to others'), 'rect', 'gray', { sw: 0, fs: 20 }),
        SH(X + 1108, 104, 138, 90, '15%', 'rect', 'green', { sw: 0, fs: 28, bold: true }),
        ...Array.from({ length: 15 }, (_, i) =>
          S(X + 404 + (i % 5) * 170, 230 + Math.floor(i / 5) * 182, '', 'green', 162, 162),
        ),
        ...area(
          X + 1310,
          900,
          800,
          L('Pomoc w trójkach', 'Help in threes'),
          L(
            'Jeden wiersz na osobę. Pytajcie, zanim zaczniecie radzić.',
            'One row per person. Ask before you give advice.',
          ),
        ),
        table(
          X + 1334,
          84,
          852,
          [L('Mój pomysł', 'My idea'), L('Pytania i rady', 'Questions and advice'), L('Co zmieniam', 'What I change')],
          3,
          212,
        ),
        ...area(
          X + 2250,
          420,
          800,
          L('Zaczynam', 'I begin'),
          L('Krok, osoba i termin.', 'A step, a person and a date.'),
        ),
        ...cards(X + 2274, 84, 372, 3, L('Krok', 'Step'), L('Co zrobię w tym tygodniu?', 'What will I do this week?')),
      ]),
  },
  {
    id: 'ls-w3',
    group: 'ls',
    pl: 'What, So What, Now What',
    en: 'What, So What, Now What',
    dpl: 'Wspólne wnioski po wydarzeniu: najpierw fakty, potem znaczenie, na końcu działanie',
    den: 'Look back together: first the facts, then what they mean, then what to do',
    plan: [
      [0, 2, 'talk'],
      [1, 1, 'write'],
      [1, 10, 'talk'],
      [2, 1, 'write'],
      [2, 10, 'talk'],
      [3, 1, 'write'],
      [3, 10, 'talk'],
    ],
    make: (L) =>
      board(L, 'What, So What, Now What', 'what-so-what-now-what', [
        ...how(L, 860, [
          L('Około 35 minut, od 4 osób.', 'About 35 minutes, from 4 people.'),
          '',
          L('Trzy rundy, każda tak samo:', 'Three rounds, each the same way:'),
          L('1. Minuta w ciszy na własne karteczki.', '1. A minute of silence for your own notes.'),
          L('2. Rozmowa w grupach po 5–7 osób.', '2. A talk in groups of 5 to 7.'),
          L('3. Najważniejsze trafia na dolną karteczkę.', '3. The key points go on the note at the bottom.'),
          '',
          L(
            'Gdy ktoś w pierwszej rundzie ocenia albo podaje rozwiązanie, zapytaj: co dokładnie było widać?',
            'When somebody judges or solves in the first round, ask: what exactly did we see?',
          ),
        ]),
        ...topic(
          860,
          L('O czym rozmawiamy', 'What we look at'),
          L('Spotkanie, projekt albo zdarzenie.', 'A meeting, a project or an event.'),
        ),
        ...(
          [
            [
              'What?',
              L('Co się wydarzyło? Fakty i to, co widzieliśmy.', 'What happened? Facts and what we saw.'),
              'blue',
            ],
            [
              'So what?',
              L('Dlaczego to ważne? Jaki wzór tu widać?', 'Why does it matter? What pattern do we see?'),
              'yellow',
            ],
            ['Now what?', L('Co robimy teraz? Kto zaczyna?', 'What do we do now? Who begins?'), 'green'],
          ] as [string, string, string][]
        ).flatMap(([name, hint, color], i): P[] => {
          const x = X + 380 + i * 580;
          return [
            ...colFrame(x, 0, 540, 860, name, hint, color, 9),
            label(x + 24, 624, 492, L('Najważniejsze', 'Key points')),
            S(x + 24, 660, '', 'white', 486, 176),
          ];
        }),
      ]),
  },
  {
    id: 'ls-nine-whys',
    group: 'ls',
    pl: '9 Whys',
    en: '9 Whys',
    dpl: 'Rozmowa w parach, która odkrywa, po co naprawdę to robicie',
    den: 'A talk in pairs that uncovers why you really do this work',
    plan: [
      [0, 2, 'write'],
      [1, 7, 'talk'],
      [1, 7, 'talk'],
      [2, 5, 'talk'],
      [3, 5, 'talk'],
      [3, 5, 'talk'],
    ],
    make: (L) =>
      board(
        L,
        '9 Whys',
        'nine-whys',
        [
          ...how(L, 800, [
            L('Około 30 minut, od 2 osób.', 'About 30 minutes, from 2 people.'),
            '',
            L('1. Każda osoba zapisuje, co robi w tej pracy.', '1. Everyone writes down what they do in this work.'),
            L(
              '2. W parze jedna osoba pyta: dlaczego to jest dla Ciebie ważne? I znów, do dziewięciu razy.',
              '2. In a pair, one asks: why does this matter to you? And again, up to nine times.',
            ),
            L(
              '3. Osoba pytająca nadaje odpowiedziom krótki tytuł. Potem zmiana.',
              '3. The one who asks gives the answers a short title. Then swap.',
            ),
            L('4. Dwie pary opowiadają sobie, co odkryły.', '4. Two pairs tell each other what they found.'),
            L('5. Razem piszecie wspólny cel.', '5. Together you write the shared purpose.'),
            '',
            L(
              'Skopiuj ramkę „Rozmowa w parze” dla każdej pary. Pytaj ciepło i zmieniaj słowa, żeby nie brzmiało to jak przesłuchanie.',
              'Copy the frame "Talk in a pair" for every pair. Ask kindly and vary the words, so it does not feel like an interrogation.',
            ),
          ]),
          ...colFrame(
            X,
            0,
            372,
            800,
            L('Co robię', 'What I do'),
            L('Moje zadania w tej wspólnej pracy.', 'My tasks in the work we share.'),
            'yellow',
            6,
          ),
          ...area(
            X + 412,
            1330,
            800,
            L('Rozmowa w parze', 'Talk in a pair'),
            L(
              'Dlaczego to jest dla Ciebie ważne? Zapisujcie w skrócie. Nie trzeba dojść do dziewięciu.',
              'Why does this matter to you? Keep the notes short. You need not reach nine.',
            ),
          ),
          ...['A', 'B'].flatMap((who, r): P[] => {
            const x = X + 436,
              y = 74 + r * 366;
            return [
              label(x, y, 600, `${L('Osoba', 'Person')} ${who}`),
              ...Array.from({ length: 9 }, (_, i) =>
                S(x + i * 143, y + 36, `${i + 1}`, r ? 'violet' : 'blue', 132, 132, { align: 'left', valign: 'top' }),
              ),
              label(x, y + 190, 600, L('Tytuł od osoby, która pyta', 'A title from the one who asks')),
              S(x, y + 224, '', 'white', 600, 100),
            ];
          }),
          ...colFrame(
            X + 1782,
            0,
            540,
            800,
            L('Nasze tytuły', 'Our titles'),
            L('Tylko za zgodą osoby, o której mówią.', 'Only if the person they are about agrees.'),
            'green',
            9,
          ),
          ...area(
            X + 2362,
            540,
            800,
            L('Wspólny cel', 'Shared purpose'),
            L('Co przebija ze wszystkich tytułów?', 'What shines through all the titles?'),
          ),
          label(X + 2386, 84, 492, L('Robimy to po to, żeby…', 'We do this so that…')),
          S(X + 2386, 120, '', 'yellow', 492, 200),
          label(X + 2386, 350, 492, L('Uda się, gdy zobaczymy…', 'It works when we see…')),
          S(X + 2386, 386, '', 'yellow', 492, 150),
          C(X + 2386, 570, 492, L('Pierwszy krok', 'First step'), {
            desc: L('Co ten cel zmienia w naszej pracy?', 'What does this purpose change in our work?'),
          }),
        ],
        'Henri Lipmanowicz, Keith McCandless, Nancy White',
      ),
  },
  {
    id: 'ls-wicked-questions',
    group: 'ls',
    pl: 'Wicked Questions',
    en: 'Wicked Questions',
    dpl: 'Pytania o dwie prawdy, które się kłócą, a obie są potrzebne',
    den: 'Questions about two truths that clash, though you need both',
    plan: [
      [0, 1, 'talk'],
      [1, 3, 'write'],
      [2, 4, 'talk'],
      [3, 5, 'write'],
      [3, 10, 'talk'],
      [3, 3, 'talk'],
      [3, 2, 'vote', 3],
    ],
    make: (L) =>
      board(L, 'Wicked Questions', 'wicked-questions', [
        ...how(L, 800, [
          L('Około 30 minut, od 2 osób.', 'About 30 minutes, from 2 people.'),
          '',
          L('1. Nazwijcie wspólne wyzwanie.', '1. Name the challenge you share.'),
          L(
            '2. Każda osoba pisze, co jest w nim prawdą: dobre i trudne rzeczy.',
            '2. Everyone writes what is true about it: the good and the hard.',
          ),
          L('3. Połączcie prawdy, które ciągną w dwie strony.', '3. Join truths that pull in two directions.'),
          L('4. Zamieńcie każdą parę w jedno pytanie.', '4. Turn each pair into one question.'),
          L('5. W grupach po 4–6 osób wyostrzcie pytania.', '5. In groups of 4 to 6, sharpen the questions.'),
          L('6. Głosujcie na trzy, które najbardziej poruszają.', '6. Vote for the three that stir you most.'),
          '',
          L(
            'Dobre pytanie nikogo nie obwinia i nie ma łatwej odpowiedzi.',
            'A good question blames nobody and has no easy answer.',
          ),
        ]),
        ...topic(
          800,
          L('Wyzwanie', 'Challenge'),
          L('Nad czym wspólnie pracujemy?', 'What are we working on together?'),
        ),
        ...colFrame(
          X + 380,
          0,
          540,
          800,
          L('Co jest prawdą', 'What is true'),
          L('Trudności i szanse, po jednej na karteczkę.', 'Difficulties and chances, one per note.'),
          'yellow',
          9,
        ),
        ...area(
          X + 960,
          700,
          800,
          L('Napięcia', 'Tensions'),
          L(
            'Dwie prawdy, które się kłócą. Najlepiej po jednym słowie.',
            'Two truths that clash. One word for each works best.',
          ),
        ),
        table(X + 984, 84, 652, [L('Z jednej strony', 'On the one hand'), L('Z drugiej', 'On the other')], 4, 160),
        ...area(
          X + 1700,
          700,
          800,
          L('Pytania', 'Questions'),
          L('Jak to możliwe, że … i jednocześnie …?', 'How can we … and at the same time …?'),
        ),
        SH(
          X + 1724,
          70,
          652,
          84,
          L(
            'Np. Jak to możliwe, że dajemy zespołom wolność i trzymamy wspólny kurs?',
            'E.g. How can we give teams freedom and at the same time keep one course?',
          ),
          'round',
          'white',
          { stroke: 'gray', sw: 1, dash: 'dashed', fs: 17 },
        ),
        ...Array.from({ length: 6 }, (_, i) =>
          S(X + 1724 + (i % 2) * 334, 178 + Math.floor(i / 2) * 202, '', 'coral', 318, 184),
        ),
      ]),
  },
  {
    id: 'ls-min-specs',
    group: 'ls',
    pl: 'Min Specs',
    en: 'Min Specs',
    dpl: 'Z długiej listy zasad zostają tylko te, bez których cel się nie uda',
    den: 'From a long list of rules, keep only those the purpose cannot do without',
    plan: [
      [0, 1, 'talk'],
      [1, 1, 'write'],
      [1, 6, 'group'],
      [2, 15, 'talk'],
      [2, 10, 'talk'],
      [3, 15, 'talk'],
      [3, 2, 'talk'],
    ],
    make: (L) =>
      board(L, 'Min Specs', 'min-specs', [
        ...how(L, 800, [
          L('Około 50 minut, od 4 osób.', 'About 50 minutes, from 4 people.'),
          '',
          L('1. Zapiszcie cel. Zacznijcie od „chcemy”.', '1. Write the purpose. Begin with "we want".'),
          L(
            '2. Wypiszcie wszystkie zasady, jakie przychodzą do głowy. Potem połączcie listy.',
            '2. List every rule that comes to mind. Then join the lists.',
          ),
          L(
            '3. Przy każdej zapytajcie: czy bez niej osiągniemy cel? Jeśli tak, odpada.',
            '3. For each one ask: can we reach the purpose without it? If so, it goes.',
          ),
          L('4. Przejrzyjcie to, co zostało, jeszcze raz.', '4. Go through what is left once more.'),
          L('5. Grupy łączą wyniki w jedną krótką listę.', '5. The groups join their results in one short list.'),
          '',
          L('Chwal za skreślanie. Pracujcie w grupach po 4–7 osób.', 'Praise crossing out. Work in groups of 4 to 7.'),
        ]),
        ...topic(
          800,
          L('Cel', 'Purpose'),
          L('Chcemy… Jedno zdanie, jasne dla wszystkich.', 'We want… One sentence, clear to all.'),
        ),
        ...area(
          X + 380,
          700,
          800,
          L('Wszystkie zasady', 'All the rules'),
          L('Im więcej, tym lepiej. Jedna na karteczkę.', 'The more, the better. One per note.'),
        ),
        table(X + 404, 84, 652, [L('Trzeba', 'We must'), L('Nie wolno', 'We must not')], 1, 640),
        ...area(
          X + 1120,
          700,
          800,
          L('Próba', 'The test'),
          L('Czy bez tej zasady osiągniemy cel?', 'Can we reach the purpose without this rule?'),
        ),
        table(X + 1144, 84, 652, [L('Tak: odpada', 'Yes: it goes'), L('Nie: zostaje', 'No: it stays')], 1, 640),
        ...area(
          X + 1860,
          500,
          800,
          L('Minimum', 'The minimum'),
          L('Tylko to, czego trzymamy się zawsze.', 'Only what we always keep to.'),
        ),
        ...Array.from({ length: 4 }, (_, i) => S(X + 1884, 84 + i * 128, '', 'green', 452, 112)),
        C(X + 1884, 610, 452, L('Pierwszy krok', 'First step'), {
          desc: L('Od czego zaczniemy, mając tylko te zasady?', 'Where do we begin with only these rules?'),
        }),
      ]),
  },
  {
    id: 'ls-creative-destruction',
    group: 'ls',
    pl: 'Creative Destruction',
    en: 'Creative Destruction',
    dpl: 'Dawniej TRIZ. Szukacie tego, co szkodzi celowi, i przestajecie to robić',
    den: 'Formerly TRIZ. Find what harms your purpose, and stop doing it',
    plan: [
      [0, 5, 'talk'],
      [1, 3, 'write'],
      [1, 10, 'group'],
      [2, 10, 'talk'],
      [3, 10, 'talk'],
      [3, 12, 'talk'],
    ],
    make: (L) =>
      board(L, 'Creative Destruction', 'creative-destruction', [
        ...how(L, 800, [
          L('Około 50 minut, dowolna grupa.', 'About 50 minutes, any group.'),
          '',
          L('1. Wymyślcie najgorszy możliwy wynik swojej pracy.', '1. Imagine the worst possible result of your work.'),
          L(
            '2. Wypiszcie, co zrobić, żeby na pewno do niego doszło. Śmiejcie się do woli.',
            '2. List what would surely bring it about. Laugh as much as you like.',
          ),
          L(
            '3. Teraz szczerze: co z tej listy przypomina to, co już robicie?',
            '3. Now honestly: what on this list looks like something you already do?',
          ),
          L(
            '4. Zdecydujcie, co kończycie i jaki jest pierwszy krok.',
            '4. Decide what you stop, and what the first step is.',
          ),
          '',
          L(
            'Pilnuj, żeby na końcu były rzeczy do porzucenia, a nie nowe zadania.',
            'Make sure the end holds things to drop, not new tasks.',
          ),
        ]),
        ...topic(
          800,
          L('Najgorszy wynik', 'The worst result'),
          L('Co byłoby zupełną porażką naszej pracy?', 'What would be a complete failure of our work?'),
        ),
        ...colFrame(
          X + 380,
          0,
          540,
          800,
          L('Jak go osiągnąć?', 'How do we get there?'),
          L('Co robić, żeby na pewno się nie udało?', 'What should we do to be sure it fails?'),
          'coral',
          9,
        ),
        ...colFrame(
          X + 960,
          0,
          540,
          800,
          L('Co już tak robimy?', 'What do we already do?'),
          L('Choćby trochę podobnie. Bez szukania winnych.', 'Even if only a little alike. No blaming.'),
          'orange',
          9,
        ),
        ...area(
          X + 1540,
          500,
          800,
          L('Co kończymy', 'What we stop'),
          L('Najwyżej cztery rzeczy. Każda ma osobę i termin.', 'Four things at most. Each has a person and a date.'),
        ),
        ...cards(
          X + 1564,
          84,
          452,
          4,
          L('Do porzucenia', 'To drop'),
          L('Jaki pierwszy krok to zakończy?', 'Which first step will end it?'),
        ),
      ]),
  },
  {
    id: 'ls-agreement-certainty',
    group: 'ls',
    pl: 'Agreement and Certainty',
    en: 'Agreement and Certainty',
    dpl: 'Sprawdzacie, czy sposób działania pasuje do rodzaju wyzwania',
    den: 'Check whether the way you act fits the kind of challenge',
    plan: [
      [0, 3, 'talk'],
      [0, 2, 'write'],
      [0, 3, 'group'],
      [1, 3, 'talk'],
      [1, 10, 'talk'],
      [2, 3, 'write'],
      [2, 15, 'talk'],
      [2, 10, 'talk'],
    ],
    make: (L) => {
      const x = X + 604,
        bottom = 830;
      // each kind of challenge is a field that starts in the same corner; the further from it, the less agreement and certainty
      const kinds: [string, string, string, number, number][] = [
        [
          L('Chaotyczne', 'Chaotic'),
          L('Nic nie jest pewne. Najpierw opanujcie sytuację.', 'Nothing is certain. First calm the situation.'),
          'coral',
          1040,
          740,
        ],
        [
          L('Złożone', 'Complex'),
          L('Wynik widać dopiero po próbach. Zaczynajcie od małych.', 'You learn by trying. Begin with small trials.'),
          'yellow',
          810,
          570,
        ],
        [
          L('Skomplikowane', 'Complicated'),
          L('Pomogą wiedza, plan i eksperci.', 'Knowledge, a plan and experts help.'),
          'blue',
          580,
          400,
        ],
        [L('Proste', 'Simple'), L('Wystarczy sprawdzony przepis.', 'A proven recipe is enough.'), 'green', 350, 230],
      ];
      return board(L, 'Agreement and Certainty', 'agreement-and-certainty', [
        ...how(L, 900, [
          L('Około 50 minut, dowolna grupa.', 'About 50 minutes, any group.'),
          '',
          L('1. Każda osoba wypisuje wyzwania.', '1. Everyone lists challenges.'),
          L('2. Grupy po 4–6 osób łączą listy.', '2. Groups of 4 to 6 join their lists.'),
          L(
            '3. Połóżcie wyzwania na mapie. Jak bardzo się zgadzacie? Na ile umiecie przewidzieć skutek?',
            '3. Put the challenges on the map. How far do you agree? How well can you predict the result?',
          ),
          L(
            '4. Wybierzcie ważne wyzwanie i zapiszcie, co z nim dziś robicie.',
            '4. Pick an important challenge and write down what you do about it today.',
          ),
          L('5. Sprawdźcie, czy to do siebie pasuje.', '5. Check whether the two fit.'),
          '',
          L(
            'Nie szukajcie idealnego miejsca na mapie. Ważniejsza jest rozmowa o tym, co zmienić.',
            'Do not hunt for the perfect spot on the map. The talk about what to change matters more.',
          ),
        ]),
        ...colFrame(
          X,
          0,
          540,
          900,
          L('Nasze wyzwania', 'Our challenges'),
          L('Z czym się teraz mierzymy? Jedno na karteczkę.', 'What are we facing now? One per note.'),
          'white',
          12,
        ),
        F(X + 580, 0, 1100, 900, L('Mapa wyzwań', 'Map of challenges')),
        T(x + 28, 28, L('mniej zgody', 'less agreement'), 18, 480, { tc: 'gray' }),
        LN({ x: x + 10, y: 76 }, { x: x + 10, y: 24 }),
        ...kinds.flatMap(([name, hint, color, w, h]): P[] => [
          SH(x, bottom - h, w, h, '', 'rect', color, { stroke: 'white', sw: 3 }),
          label(x + 18, bottom - h + 14, w - 36, name),
          T(x + 18, bottom - h + 40, hint, 16, w - 36),
        ]),
        T(x + 480, 848, L('mniej pewności', 'less certainty'), 18, 490, { tc: 'gray', align: 'right' }),
        LN({ x: x + 984, y: 861 }, { x: x + 1038, y: 861 }),
        ...area(
          X + 1720,
          1100,
          900,
          L('Czy to pasuje?', 'Does it fit?'),
          L(
            'Np. gotowy przepis na złożone wyzwanie nie zadziała.',
            'E.g. a ready recipe will not work for a complex challenge.',
          ),
        ),
        table(
          X + 1744,
          84,
          1052,
          [
            L('Wyzwanie', 'Challenge'),
            L('Rodzaj', 'Kind'),
            L('Co robimy dziś', 'What we do today'),
            L('Co zmieniamy', 'What we change'),
          ],
          4,
          185,
          [1, 0.8, 1.2, 1.2],
        ),
      ]);
    },
  },
  {
    id: 'ls-what-i-need',
    group: 'ls',
    pl: 'What I Need From You',
    en: 'What I Need From You',
    dpl: 'Zespoły mówią sobie wprost, czego od siebie potrzebują, i dostają jasną odpowiedź',
    den: 'Teams say plainly what they need from each other, and get a clear answer',
    plan: [
      [0, 5, 'talk'],
      [1, 15, 'talk'],
      [1, 15, 'talk'],
      [2, 10, 'talk'],
      [2, 10, 'talk'],
      [3, 15, 'talk'],
    ],
    make: (L) => {
      const team = (n: number) => `${L('Zespół', 'Team')} ${n}`;
      return board(L, 'What I Need From You', 'what-i-need-from-you', [
        ...how(L, 900, [
          L('Około 70 minut, od 3 do 7 zespołów.', 'About 70 minutes, 3 to 7 teams.'),
          '',
          L('1. Przypomnij wspólny cel.', '1. Remind everybody of the shared goal.'),
          L(
            '2. Każdy zespół wybiera jedną lub dwie najważniejsze prośby do pozostałych.',
            '2. Each team picks its one or two most important requests to the others.',
          ),
          L(
            '3. Jedna osoba z zespołu czyta prośby. Reszta słucha i nie odpowiada.',
            '3. One person per team reads the requests. The rest listen and do not reply.',
          ),
          L(
            '4. Zespoły ustalają odpowiedzi: tylko jedną z czterech.',
            '4. The teams agree on answers: only one of the four.',
          ),
          L('5. Odpowiedzi padają bez tłumaczenia się.', '5. The answers are given with no explaining.'),
          L('6. Na koniec wspólne wnioski.', '6. At the end, look back together.'),
          '',
          L(
            'Prośba jest konkretna i ma termin. Uprzedź, że odpowiedzi mogą zaboleć.',
            'A request is concrete and has a date. Warn people that answers may sting.',
          ),
        ]),
        ...topic(
          900,
          L('Wspólny cel', 'Shared goal'),
          L('Co chcemy razem osiągnąć?', 'What do we want to achieve together?'),
        ),
        ...area(
          X + 380,
          1160,
          900,
          L('Prośby', 'Requests'),
          L(
            'Potrzebuję od Was… do… Zespół z wiersza prosi zespół z kolumny.',
            'I need you to… by… The team in the row asks the team in the column.',
          ),
        ),
        TB(
          X + 404,
          84,
          1112,
          [
            [L('Kto prosi', 'Who asks'), ...[1, 2, 3, 4].map(team)],
            ...[1, 2, 3, 4].map((r) => [team(r), ...[1, 2, 3, 4].map((c) => (r === c ? '×' : ''))]),
          ],
          [0.8, 1.2, 1.2, 1.2, 1.2],
          { rh: [46, 185, 185, 185, 185] },
        ),
        ...area(
          X + 1580,
          900,
          900,
          L('Odpowiedzi', 'Answers'),
          L('Jedna z czterech, bez komentarza.', 'One of the four, with no comment.'),
        ),
        ...(
          [
            [L('Tak', 'Yes'), L('Zrobimy to.', 'We will do it.'), 'green'],
            [L('Nie', 'No'), L('Nie zrobimy tego.', 'We will not do it.'), 'coral'],
            [L('Hę?', 'Huh?'), L('Nie rozumiemy prośby.', 'We do not get the request.'), 'yellow'],
            [L('Cokolwiek', 'Whatever'), L('Prośba jest zbyt ogólna.', 'The request is too vague.'), 'gray'],
          ] as [string, string, string][]
        ).flatMap(([name, hint, color], i): P[] => [
          SH(X + 1604 + i * 216, 70, 204, 54, name, 'pill', color, { sw: 0, fs: 18, bold: true }),
          T(X + 1604 + i * 216, 134, hint, 15, 204, { tc: 'gray', align: 'center' }),
        ]),
        table(
          X + 1604,
          200,
          852,
          [L('Prośba', 'Request'), L('Od kogo', 'From whom'), L('Nasza odpowiedź', 'Our answer')],
          4,
          155,
          [1.6, 0.9, 1],
        ),
        ...area(
          X + 2520,
          540,
          900,
          L('Wnioski', 'Looking back'),
          L('Co mówią nam te odpowiedzi?', 'What do these answers tell us?'),
        ),
        ...(
          [
            [L('Co się wydarzyło?', 'What happened?'), 'blue'],
            [L('Dlaczego to ważne?', 'Why does it matter?'), 'yellow'],
            [L('Co robimy dalej?', 'What do we do next?'), 'green'],
          ] as [string, string][]
        ).flatMap(([name, color], r): P[] => [
          label(X + 2544, 84 + r * 266, 492, name),
          ...[0, 1, 2].map((i) => S(X + 2544 + i * 168, 122 + r * 266, '', color, 156, 156)),
        ]),
      ]);
    },
  },
  {
    id: 'ls-purpose-to-practice',
    group: 'ls',
    pl: 'Purpose-to-Practice',
    en: 'Purpose-to-Practice',
    dpl: 'Start wspólnej inicjatywy: cel, zasady, ludzie, organizacja i działania',
    den: 'Start something together: purpose, principles, people, structure and practices',
    plan: [
      [0, 7, 'talk'],
      [0, 20, 'talk'],
      [1, 20, 'talk'],
      [2, 20, 'talk'],
      [3, 20, 'talk'],
      [4, 20, 'talk'],
      [5, 18, 'talk'],
    ],
    make: (L) =>
      board(L, 'Purpose-to-Practice', 'purpose-to-practice', [
        ...how(L, 860, [
          L('Około 2 godzin, dowolna grupa.', 'About 2 hours, any group.'),
          '',
          L('Pięć części, każda w 20 minut:', 'Five parts, 20 minutes each:'),
          L('1. Każda osoba pisze sama.', '1. Everyone writes alone.'),
          L('2. Rozmawiacie w parach, potem w czwórkach.', '2. You talk in pairs, then in groups of four.'),
          L(
            '3. Razem układacie jedną wersję na dolnej karteczce.',
            '3. Together you agree on one version on the note at the bottom.',
          ),
          '',
          L(
            'Gdy nowa część zmienia poprzednią, wróćcie i poprawcie. Na końcu obejrzyjcie całość.',
            'When a new part changes an earlier one, go back and correct it. At the end look at the whole.',
          ),
          '',
          L(
            'Najwięcej uwagi dajcie celowi: reszta z niego wynika. Zróbcie przerwę w połowie.',
            'Give most care to the purpose: the rest follows from it. Take a break halfway.',
          ),
        ]),
        ...(
          [
            [
              L('1. Cel', '1. Purpose'),
              L('Dlaczego to ważne dla nas i dla innych?', 'Why does it matter to us and to others?'),
              'yellow',
            ],
            [
              L('2. Zasady', '2. Principles'),
              L('Czego trzymamy się zawsze, żeby dojść do celu?', 'What do we always keep to on the way there?'),
              'orange',
            ],
            [
              L('3. Ludzie', '3. Participants'),
              L('Bez kogo się nie uda? Kogo zwykle pomijamy?', 'Who can we not do without? Whom do we tend to miss?'),
              'coral',
            ],
            [
              L('4. Organizacja', '4. Structure'),
              L('Jak się dzielimy pracą i decyzjami?', 'How do we share the work and the decisions?'),
              'violet',
            ],
            [
              L('5. Działania', '5. Practices'),
              L('Co konkretnie robimy i w jaki sposób?', 'What exactly do we do, and how?'),
              'blue',
            ],
          ] as [string, string, string][]
        ).flatMap(([name, hint, color], i): P[] => {
          const x = X + i * 580;
          return [
            ...colFrame(x, 0, 540, 860, name, hint, color, 9),
            label(x + 24, 624, 492, L('Nasza wspólna wersja', 'The version we share')),
            S(x + 24, 660, '', 'white', 486, 176),
          ];
        }),
        ...area(
          X + 2900,
          420,
          860,
          L('Co dalej', 'What next'),
          L('Pierwsze kroki i dzień, w którym tu wrócimy.', 'First steps, and the day we come back here.'),
        ),
        ...cards(
          X + 2924,
          104,
          372,
          3,
          L('Krok', 'Step'),
          L('Kto to zrobi i do kiedy?', 'Who will do it, and by when?'),
        ),
        label(X + 2924, 660, 372, L('Wracamy do tablicy', 'We come back to this board')),
        S(X + 2924, 696, '', 'white', 372, 140),
      ]),
  },
  {
    id: 'ls-critical-uncertainties',
    group: 'ls',
    pl: 'Critical Uncertainties',
    en: 'Critical Uncertainties',
    dpl: 'Cztery możliwe przyszłości i strategie, które się w nich sprawdzą',
    den: 'Four possible futures and the strategies that hold up in them',
    plan: [
      [0, 6, 'write'],
      [0, 10, 'talk'],
      [0, 5, 'vote', 2],
      [1, 5, 'talk'],
      [1, 10, 'talk'],
      [1, 8, 'talk'],
      [1, 10, 'talk'],
      [1, 8, 'talk'],
      [2, 10, 'group'],
      [3, 10, 'talk'],
      [3, 10, 'talk'],
    ],
    make: (L) => {
      const H = 1130,
        x = X + 604,
        w = 640,
        h = 440,
        gap = 100;
      return board(L, 'Critical Uncertainties', 'critical-uncertainties', [
        ...how(L, H, [
          L('Około 90 minut, od 8 osób.', 'About 90 minutes, from 8 people.'),
          '',
          L(
            '1. Wypiszcie to, czego nie da się przewidzieć ani kontrolować.',
            '1. List what you can neither predict nor control.',
          ),
          L(
            '2. W parach wskażcie, co najmocniej uderzy w Waszą pracę w ciągu 5–10 lat.',
            '2. In pairs, point out what could hit your work hardest in the next 5 to 10 years.',
          ),
          L('3. Głosowaniem wybierzcie dwie niewiadome.', '3. Vote to choose two unknowns.'),
          L('4. Niewiadome tworzą osie. Podpiszcie ich końce.', '4. The unknowns become the axes. Name their ends.'),
          L(
            '5. Każda grupa bierze jedną przyszłość: nadaje jej nazwę i opisuje ją w dwóch zdaniach.',
            '5. Each group takes one future, names it and describes it in two sentences.',
          ),
          L(
            '6. Po krótkim pokazie grupy szukają trzech strategii.',
            '6. After a short show, groups look for three strategies.',
          ),
          L(
            '7. Razem sprawdzacie, które strategie działają w wielu przyszłościach.',
            '7. Together you check which strategies work in many futures.',
          ),
          L('8. Porównajcie je z tym, co robicie dziś.', '8. Compare them with what you do today.'),
          '',
          L(
            'Zabawne nazwy pomagają: tytuł piosenki albo filmu. W połowie zróbcie przerwę.',
            'Playful names help: the title of a song or a film. Take a break halfway.',
          ),
        ]),
        ...colFrame(
          X,
          0,
          540,
          H,
          L('Niewiadome', 'Unknowns'),
          L('Co może się potoczyć bardzo różnie?', 'What could turn out in very different ways?'),
          'yellow',
          15,
        ),
        F(X + 580, 0, 2 * w + gap + 48, H, L('Cztery przyszłości', 'Four futures')),
        LN({ x: x + w + gap / 2, y: H - 24 }, { x: x + w + gap / 2, y: 24 }, { a0: 'triangle' }),
        LN({ x, y: H / 2 }, { x: x + 2 * w + gap, y: H / 2 }, { a0: 'triangle' }),
        T(x + w - 290, 24, L('Niewiadoma A: dużo', 'Unknown A: a lot'), 18, 320, { tc: 'gray', align: 'right' }),
        T(x + w - 290, H - 48, L('Niewiadoma A: mało', 'Unknown A: a little'), 18, 320, { tc: 'gray', align: 'right' }),
        T(x, H / 2 - 32, L('Niewiadoma B: mało', 'Unknown B: a little'), 18, 320, { tc: 'gray' }),
        T(x + 2 * w + gap - 320, H / 2 - 32, L('Niewiadoma B: dużo', 'Unknown B: a lot'), 18, 320, {
          tc: 'gray',
          align: 'right',
        }),
        ...['blue', 'green', 'coral', 'violet'].flatMap((color, i): P[] => {
          const qx = x + (i % 2) * (w + gap),
            qy = i < 2 ? 68 : H / 2 + 34;
          return [
            label(qx, qy, 200, L('Nazwa', 'Name')),
            S(qx, qy + 32, '', color, 200, 160),
            label(qx + 220, qy, 420, L('Jak tam jest? Dwa zdania', 'What is it like? Two sentences')),
            S(qx + 220, qy + 32, '', 'white', 420, 160),
            label(qx, qy + 212, w, L('Trzy strategie, które tu działają', 'Three strategies that work here')),
            ...[0, 1, 2].map((k) => S(qx + k * 220, qy + 244, '', color, 200, 180)),
          ];
        }),
        ...area(
          X + 580 + 2 * w + gap + 88,
          700,
          H,
          L('Sprawdzamy strategie', 'Checking the strategies'),
          L('Przenieście tu karteczki ze strategiami.', 'Move the notes with strategies here.'),
        ),
        table(
          X + 604 + 2 * w + gap + 88,
          84,
          652,
          [
            L('Działa w wielu przyszłościach', 'Works in many futures'),
            L('Przydaje się w jednej', 'Useful in just one'),
          ],
          1,
          H - 160,
        ),
        ...area(
          X + 580 + 2 * w + gap + 828,
          420,
          H,
          L('Co z tego wynika', 'What follows'),
          L('Jak to zmienia dzisiejszą strategię?', 'How does it change our strategy today?'),
        ),
        ...[0, 1, 2, 3].map((i) =>
          S(X + 604 + 2 * w + gap + 828 + (i % 2) * 192, 104 + Math.floor(i / 2) * 192, '', 'yellow', 180, 180),
        ),
        ...cards(
          X + 604 + 2 * w + gap + 828,
          510,
          372,
          3,
          L('Krok', 'Step'),
          L('Co robimy już teraz?', 'What do we do now?'),
        ),
      ]);
    },
  },
  {
    id: 'ls-ecocycle',
    group: 'ls',
    pl: 'Ecocycle Planning',
    en: 'Ecocycle Planning',
    dpl: 'Przegląd wszystkich działań: co rośnie, co działa, co zakończyć, co odnowić',
    den: 'All your activities at a glance: what grows, what works, what to end, what to renew',
    plan: [
      [0, 10, 'talk'],
      [0, 10, 'write'],
      [0, 10, 'talk'],
      [1, 15, 'group'],
      [1, 15, 'talk'],
      [1, 15, 'talk'],
      [2, 10, 'talk'],
      [2, 5, 'talk'],
    ],
    make: (L) => {
      const H = 960,
        W = 1600,
        fx = X + 580,
        cx = fx + W / 2,
        cy = 490,
        a = 600,
        b = 210;
      // the loop is one line that crosses itself in the middle, drawn in four parts: one for each phase
      const point = (t: number): [number, number] => [cx + a * Math.cos(t), cy - b * Math.sin(2 * t)];
      const part = (from: number, to: number, stroke: string): P => {
        const p = Array.from({ length: 33 }, (_, i) => point(from + ((to - from) * i) / 32)),
          x0 = Math.min(...p.map((q) => q[0])),
          y0 = Math.min(...p.map((q) => q[1])),
          r = (n: number) => Math.round(n * 10) / 10;
        return {
          t: 'draw',
          x: r(x0),
          y: r(y0),
          w: r(Math.max(...p.map((q) => q[0])) - x0),
          h: r(Math.max(...p.map((q) => q[1])) - y0),
          stroke,
          sw: 6,
          pts: p.flatMap(([px, py]) => [r(px - x0), r(py - y0)]),
        };
      };
      const phases: [string, string, string, string, number, number, number][] = [
        // name, question, fill, line, side, half, the way the line goes
        [
          L('1. Narodziny', '1. Birth'),
          L('Dopiero się rozkręca. Co przyspieszy wzrost?', 'Just taking off. What would speed up growth?'),
          'green',
          'green',
          -1,
          1,
          1,
        ],
        [
          L('2. Dojrzałość', '2. Maturity'),
          L('Działa dobrze. Jak robić to sprawniej?', 'It works well. How can it run better?'),
          'blue',
          'blue',
          1,
          -1,
          1,
        ],
        [
          L('3. Twórcze burzenie', '3. Creative destruction'),
          L('Ma już swoje za sobą. Co zakończyć albo oddać?', 'Its time has passed. What to end or hand on?'),
          'coral',
          'red',
          1,
          1,
          -1,
        ],
        [
          L('4. Odnowa', '4. Renewal'),
          L('Szukamy na nowo. Kogo i co połączyć?', 'We search again. Whom and what to connect?'),
          'yellow',
          'orange',
          -1,
          -1,
          -1,
        ],
      ];
      const Q = Math.PI / 2;
      return board(
        L,
        'Ecocycle Planning',
        'ecocycle-planning',
        [
          ...how(L, H, [
            L('Około 90 minut, dowolna grupa.', 'About 90 minutes, any group.'),
            '',
            L(
              '1. Pokaż cztery fazy i połóż na pętli jeden znany przykład, choćby cotygodniowe spotkanie.',
              '1. Show the four phases and put one familiar example on the loop, such as a weekly meeting.',
            ),
            L(
              '2. Każda osoba wypisuje działania, które zabierają jej czas.',
              '2. Everyone lists the activities that take their time.',
            ),
            L(
              '3. W grupach po 2–3 osoby porównajcie, w jakiej są fazie.',
              '3. In groups of 2 or 3, compare which phase they are in.',
            ),
            L('4. Ułóżcie wszystko na wspólnej pętli.', '4. Put everything on the shared loop.'),
            L(
              '5. Gdzie się zgadzacie, a gdzie nie? Co z tego wynika?',
              '5. Where do you agree, where not? What does it tell you?',
            ),
            L('6. Znajdźcie to, co utknęło w pułapkach.', '6. Find what is stuck in the traps.'),
            L('7. Do każdej takiej rzeczy dopiszcie pierwszy krok.', '7. Write a first step for each of these.'),
            '',
            L(
              'Pokazujcie, jak jest dziś, a nie jak ma być. Różnice zdań są cenne: połóżcie wtedy karteczkę w dwóch miejscach.',
              'Show how things are today, not how they should be. Different views are worth a lot: then put the note in both places.',
            ),
          ]),
          ...colFrame(
            X,
            0,
            540,
            H,
            L('Nasze działania', 'Our activities'),
            L('Projekty, spotkania, usługi. Jedno na karteczkę.', 'Projects, meetings, services. One per note.'),
            'white',
            12,
          ),
          F(fx, 0, W, H, L('Pętla', 'The loop')),
          part(2 * Q, Q, 'green'),
          part(Q, 0, 'blue'),
          part(4 * Q, 3 * Q, 'red'),
          part(3 * Q, 2 * Q, 'orange'),
          ...phases.flatMap(([name, hint, color, line, side, half, way]): P[] => {
            const px = cx + side * a * Math.SQRT1_2,
              py = cy + half * b,
              y = half < 0 ? 40 : cy + b + 60;
            return [
              LN({ x: px - way * 12, y: py }, { x: px + way * 16, y: py }, { stroke: line, sw: 6 }),
              SH(px - 210, y, 420, 60, name, 'pill', color, { sw: 0, fs: 22, bold: true }),
              T(px - 230, y + 74, hint, 17, 460, { tc: 'gray', align: 'center' }),
            ];
          }),
          ...(
            [
              [
                -1,
                L('Pułapka niedoboru', 'Scarcity trap'),
                L('Dobry pomysł bez czasu i ludzi', 'A good idea with no time or people'),
              ],
              [
                1,
                L('Pułapka sztywności', 'Rigidity trap'),
                L('Trwa, choć już nie pomaga', 'It goes on, but no longer helps'),
              ],
            ] as [number, string, string][]
          ).map(([side, name, hint]) =>
            SH(cx + side * a - 115, cy - 65, 230, 130, `${name}\n${hint}`, 'round', 'white', {
              stroke: 'gray',
              dash: 'dashed',
              fs: 17,
            }),
          ),
          ...area(
            fx + W + 40,
            700,
            H,
            L('Wychodzimy z pułapek', 'Out of the traps'),
            L('Co puszczamy, a w co inwestujemy?', 'What do we let go, and what do we invest in?'),
          ),
          table(
            fx + W + 64,
            84,
            652,
            [L('Co utknęło', 'What is stuck'), L('Pierwszy krok i osoba', 'First step and person')],
            4,
            160,
          ),
          label(fx + W + 64, 800, 652, L('Kiedy wracamy do pętli?', 'When do we come back to the loop?')),
          S(fx + W + 64, 836, '', 'white', 652, 100),
        ],
        L(
          'adaptacja: Henri Lipmanowicz, Keith McCandless; zobacz też prace Brendy Zimmerman',
          'adapted by Henri Lipmanowicz, Keith McCandless; see also the work of Brenda Zimmerman',
        ),
      );
    },
  },
  {
    id: 'ls-panarchy',
    group: 'ls',
    pl: 'Panarchy',
    en: 'Panarchy',
    dpl: 'Jak zmiana przechodzi między poziomami: od jednej osoby po całą branżę',
    den: 'How change travels between levels: from one person to a whole industry',
    plan: [
      [0, 5, 'talk'],
      [0, 5, 'write'],
      [1, 10, 'talk'],
      [1, 20, 'group'],
      [2, 15, 'talk'],
      [2, 10, 'talk'],
      [1, 15, 'talk'],
      [1, 10, 'talk'],
      [1, 10, 'vote', 3],
      [3, 15, 'talk'],
      [3, 5, 'talk'],
    ],
    make: (L) => {
      const H = 1040,
        x = X + 604,
        row = 172,
        top = 146;
      const names = [
        L('5. Kraj, branża', '5. Country, industry'),
        L('4. Cała organizacja', '4. The whole organisation'),
        L('3. Dział', '3. Department'),
        L('2. Zespół', '2. Team'),
        L('1. Jedna osoba', '1. One person'),
      ];
      return board(L, 'Panarchy', 'panarchy', [
        ...how(L, H, [
          L(
            'Około 2 godzin, najlepiej od 8 osób z różnych poziomów.',
            'About 2 hours, best with 8 or more people from different levels.',
          ),
          '',
          L(
            '1. Nazwijcie wyzwanie i wypiszcie, co na nie wpływa.',
            '1. Name the challenge and list what influences it.',
          ),
          L(
            '2. W parach, potem w czwórkach, ułóżcie to na poziomach. Zmieńcie ich nazwy na swoje.',
            '2. In pairs, then in fours, sort it into levels. Rename them to fit your world.',
          ),
          L(
            '3. Zapiszcie, co widać: któremu poziomowi poświęcamy uwagę, a któremu nie?',
            '3. Write down what you see: which level gets our attention, and which does not?',
          ),
          L(
            '4. Po przerwie szukajcie szans i przeszkód w przechodzeniu zmian między poziomami.',
            '4. After a break, look for chances and obstacles as change moves between levels.',
          ),
          L('5. Głosujcie na najważniejsze.', '5. Vote for the most important ones.'),
          L(
            '6. Ustalcie pierwsze kroki i dzień powrotu do tablicy.',
            '6. Agree on first steps and a day to come back.',
          ),
          '',
          L(
            'Na dole zmiany są szybkie i małe, na górze wolne i duże.',
            'At the bottom, change is quick and small; at the top, slow and big.',
          ),
        ]),
        ...colFrame(
          X,
          0,
          540,
          H,
          L('Co na to wpływa', 'What influences it'),
          L('Od drobnych spraw po wielkie trendy.', 'From small matters to big trends.'),
          'yellow',
          15,
        ),
        F(X + 580, 0, 1640, H, L('Poziomy', 'Levels')),
        LN({ x: x + 10, y: 50 }, { x: x + 10, y: 20 }),
        T(
          x + 30,
          22,
          L('Małe próby z dołu torują drogę zmianom wyżej.', 'Small trials from below open the way for change above.'),
          18,
          720,
          { tc: 'gray' },
        ),
        LN({ x: x + 810, y: 20 }, { x: x + 810, y: 50 }),
        T(
          x + 830,
          22,
          L('Z góry płyną zasoby, zasady i doświadczenie.', 'Means, rules and experience flow from above.'),
          18,
          740,
          { tc: 'gray' },
        ),
        // the higher the level, the wider its bar
        ...names.map((n, i) =>
          SH(
            x + i * 32,
            top + i * row + 14,
            400 - i * 64,
            row - 28,
            n,
            'round',
            ['violet', 'blue', 'teal', 'green', 'lime'][i],
            { sw: 0, fs: 20, bold: true },
          ),
        ),
        TB(
          x + 424,
          top - 46,
          1168,
          [
            [
              L('Co się tu dzieje', 'What goes on here'),
              L('Szanse na zmianę', 'Chances for change'),
              L('Przeszkody', 'Obstacles'),
            ],
            ...names.map(() => ['', '', '']),
          ],
          undefined,
          { rh: [46, ...names.map(() => row)] },
        ),
        ...colFrame(
          X + 2260,
          0,
          540,
          H,
          L('Co widzimy', 'What we see'),
          L(
            'Który poziom pomijamy? Gdzie coś się właśnie otwiera?',
            'Which level do we neglect? Where is something opening up?',
          ),
          'orange',
          12,
        ),
        ...area(
          X + 2840,
          420,
          H,
          L('Pierwsze kroki', 'First steps'),
          L('Kogo znamy, kto działa na kilku poziomach naraz?', 'Whom do we know who works on several levels at once?'),
        ),
        ...cards(
          X + 2864,
          104,
          372,
          4,
          L('Krok', 'Step'),
          L('Na którym poziomie? Kto i do kiedy?', 'On which level? Who, and by when?'),
        ),
        label(X + 2864, 840, 372, L('Wracamy do tablicy', 'We come back to this board')),
        S(X + 2864, 876, '', 'white', 372, 140),
      ]);
    },
  },
];
