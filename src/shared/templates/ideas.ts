// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { actions, areas, F, guide, mk, S, SH, T, TB, type P, type Template } from './kit';

/** Ways to have ideas, also the less obvious ones. The texts are ours; the names of authors say where a method comes from. */
export const IDEAS: Template[] = [
  {
    id: 'brainstorm',
    group: 'ideas',
    pl: 'Burza mózgów',
    en: 'Brainstorm',
    dpl: 'Pomysły w ciszy, grupowanie i wybór, z gotowym planem',
    den: 'Silent ideas, grouping and choosing, with a ready plan',
    plan: [
      [0, 8, 'write'],
      [1, 10, 'group'],
      [1, 3, 'vote'],
      [2, 9, 'talk'],
    ],
    make: (L) =>
      mk(
        areas(
          [
            [
              L('1. Pomysły', '1. Ideas'),
              L('Każda osoba pisze sama. Jeden pomysł na karteczkę.', 'Everyone writes alone. One idea per note.'),
              'yellow',
              6,
            ],
            [
              L('2. Grupy', '2. Groups'),
              L(
                'Podobne karteczki obok siebie. Nazwijcie każdą grupę.',
                'Similar notes side by side. Name each group.',
              ),
              'blue',
            ],
            [
              L('3. Wybór', '3. Choice'),
              L(
                'Trzy najlepsze idą dalej. Kto zrobi pierwszy krok?',
                'The best three go on. Who takes the first step?',
              ),
              'green',
            ],
          ],
          { w: 620, h: 780 },
        ),
      ),
  },
  {
    id: 'dreamer-realist-critic',
    group: 'ideas',
    pl: 'Marzyciel, realista, krytyk',
    en: 'Dreamer, realist, critic',
    dpl: 'Trzy spojrzenia po kolei, znane jako strategia Disneya (Robert Dilts)',
    den: 'Three points of view in turn, known as the Disney strategy (Robert Dilts)',
    plan: [
      [0, 10, 'write'],
      [1, 15, 'talk'],
      [2, 10, 'write'],
      [3, 10, 'talk'],
    ],
    make: (L) =>
      mk([
        ...guide(0, 0, 400, 800, L('Jak prowadzić', 'How to run'), [
          L(
            '1. Wszyscy są naraz w tej samej roli. Nikt nie miesza ról.',
            '1. Everybody takes the same role at the same time. Nobody mixes roles.',
          ),
          L('2. Marzyciel nie słyszy słowa „ale”.', '2. The dreamer never hears the word "but".'),
          L(
            '3. Realista układa plan tak, jakby decyzja już zapadła.',
            '3. The realist makes a plan as if the decision had been made.',
          ),
          L('4. Krytyk pyta o plan, nie o ludzi.', '4. The critic questions the plan, not the people.'),
          L(
            '5. Pytania krytyka wracają do marzyciela. Zróbcie drugą rundę, gdy trzeba.',
            '5. The questions of the critic go back to the dreamer. Do a second round if needed.',
          ),
        ]),
        ...areas(
          [
            [
              L('Marzyciel', 'Dreamer'),
              L(
                'Co byłoby wspaniałe, gdyby wszystko było możliwe?',
                'What would be wonderful if everything were possible?',
              ),
              'yellow',
              6,
            ],
            [
              L('Realista', 'Realist'),
              L(
                'Jak to zrobić? Kto, z czym i w jakiej kolejności?',
                'How do we do it? Who, with what, in which order?',
              ),
              'blue',
              6,
            ],
            [
              L('Krytyk', 'Critic'),
              L(
                'Czego brakuje? Co może pójść źle? O czym nie wiemy?',
                'What is missing? What can go wrong? What do we not know?',
              ),
              'coral',
              6,
            ],
          ],
          { x: 440, h: 800 },
        ),
        ...areas(
          [
            [
              L('Co zostaje', 'What stays'),
              L(
                'Pomysł po poprawkach, w jednym zdaniu. I pierwszy krok.',
                'The improved idea in one sentence. And the first step.',
              ),
              'green',
              2,
            ],
          ],
          { x: 2180, w: 420, h: 800 },
        ),
      ]),
  },
  {
    id: 'six-colours',
    group: 'ideas',
    pl: 'Sześć kolorów myślenia',
    en: 'Six colours of thinking',
    dpl: 'Fakty, emocje, ryzyka, korzyści, pomysły, przebieg. Za kapeluszami Edwarda de Bono',
    den: 'Facts, feelings, risks, benefits, ideas, process. After the hats of Edward de Bono',
    plan: [
      [0, 3, 'talk'],
      [1, 5, 'write'],
      [2, 3, 'write'],
      [3, 5, 'write'],
      [4, 5, 'write'],
      [5, 7, 'write'],
      [0, 7, 'talk'],
    ],
    make: (L) =>
      mk([
        ...guide(0, 0, 400, 1350, L('Jak prowadzić', 'How to run'), [
          L('1. Zapiszcie pytanie, nad którym pracujecie.', '1. Write down the question you work on.'),
          L(
            '2. Wszyscy myślą naraz w jednym kolorze. Spór zamienia się w kolejne spojrzenia.',
            '2. Everybody thinks in one colour at a time. An argument turns into a series of views.',
          ),
          L(
            '3. Kolejność możecie zmienić. Niebieski zaczyna i kończy.',
            '3. You may change the order. Blue begins and ends.',
          ),
          L('4. Czerwony trwa krótko: emocji nie trzeba uzasadniać.', '4. Red is short: feelings need no reasons.'),
          L(
            '5. Kto wejdzie w inny kolor, zapisuje myśl na później.',
            '5. Whoever slips into another colour saves the thought for later.',
          ),
        ]),
        ...areas(
          [
            [
              L('Niebieski: przebieg', 'Blue: process'),
              L('Nad czym pracujemy? Co ustaliliśmy?', 'What are we working on? What have we agreed?'),
              'blue',
            ],
            [
              L('Biały: fakty', 'White: facts'),
              L('Co wiemy na pewno? Czego nie wiemy?', 'What do we know for sure? What do we not know?'),
              'white',
            ],
            [
              L('Czerwony: emocje', 'Red: feelings'),
              L('Co czuję, gdy o tym myślę? Bez uzasadniania.', 'What do I feel about it? No reasons needed.'),
              'coral',
            ],
            [
              L('Czarny: ryzyka', 'Black: risks'),
              L('Co może się nie udać i dlaczego?', 'What can fail, and why?'),
              'gray',
            ],
            [
              L('Żółty: korzyści', 'Yellow: benefits'),
              L('Co na tym zyskamy? Kto jeszcze?', 'What do we gain? Who else does?'),
              'yellow',
            ],
            [
              L('Zielony: pomysły', 'Green: ideas'),
              L(
                'Co jeszcze można zrobić? Jak ominąć ryzyka?',
                'What else could we do? How do we get around the risks?',
              ),
              'green',
            ],
          ],
          { x: 440, h: 640, per: 3 },
        ),
      ]),
  },
  {
    id: 'scamper',
    group: 'ideas',
    pl: 'SCAMPER',
    en: 'SCAMPER',
    dpl: 'Siedem pytań, które zmieniają to, co już jest (Bob Eberle)',
    den: 'Seven questions that change what already exists (Bob Eberle)',
    plan: [
      [0, 3, 'talk'],
      [1, 15, 'write'],
      [1, 3, 'vote'],
    ],
    make: (L) =>
      mk(
        areas(
          [
            [
              L('Co zmieniamy?', 'What are we changing?'),
              L(
                'Produkt, usługa albo sposób pracy. Jedno zdanie.',
                'A product, a service or a way of working. One sentence.',
              ),
              'white',
              1,
            ],
            [
              L('Zastąp', 'Substitute'),
              L('Jaki materiał, krok albo osobę można wymienić?', 'Which material, step or person can be replaced?'),
              'coral',
            ],
            [L('Połącz', 'Combine'), L('Co da się złączyć w jedno?', 'What can be merged into one?'), 'orange'],
            [
              L('Dostosuj', 'Adapt'),
              L('Kto rozwiązał podobny problem gdzie indziej?', 'Who solved a similar problem elsewhere?'),
              'yellow',
            ],
            [
              L('Zmień skalę', 'Modify'),
              L('Co, gdy będzie większe, mniejsze, częstsze?', 'What if it were bigger, smaller, more frequent?'),
              'green',
            ],
            [
              L('Użyj inaczej', 'Put to other use'),
              L('Kto jeszcze mógłby z tego korzystać i do czego?', 'Who else could use it, and for what?'),
              'teal',
            ],
            [
              L('Usuń', 'Eliminate'),
              L('Czego nikt by nie zauważył, gdyby zniknęło?', 'What would nobody miss?'),
              'blue',
            ],
            [
              L('Odwróć', 'Reverse'),
              L('Co, gdy zmienimy kolejność albo role?', 'What if we changed the order or the roles?'),
              'violet',
            ],
          ],
          { h: 480, per: 4 },
        ),
      ),
  },
  {
    id: 'reverse-brainstorm',
    group: 'ideas',
    pl: 'Burza mózgów na opak',
    en: 'Reverse brainstorm',
    dpl: 'Najpierw: jak to zepsuć? Potem odwracacie odpowiedzi',
    den: 'First: how do we ruin it? Then turn the answers around',
    plan: [
      [0, 2, 'talk'],
      [1, 7, 'write'],
      [2, 15, 'group'],
      [2, 3, 'vote'],
      [3, 8, 'talk'],
    ],
    make: (L) =>
      mk([
        ...areas(
          [
            [
              L('Prawdziwe pytanie', 'The real question'),
              L('Co chcemy poprawić?', 'What do we want to improve?'),
              'yellow',
              1,
            ],
          ],
          { w: 340 },
        ),
        ...areas(
          [
            [
              L('Jak to zepsuć?', 'How do we ruin it?'),
              L(
                'Co zrobić, żeby było jak najgorzej? Im śmielej, tym lepiej.',
                'What would make it as bad as possible? The bolder, the better.',
              ),
              'coral',
              6,
            ],
            [
              L('Odwracamy', 'Turn it around'),
              L('Każdy zły pomysł zmieńcie w jego przeciwieństwo.', 'Change every bad idea into its opposite.'),
              'green',
              6,
            ],
          ],
          { x: 380 },
        ),
        ...actions(1540, 700, L),
      ]),
  },
  {
    id: 'brainwriting',
    group: 'ideas',
    pl: 'Pisanie pomysłów 6-3-5',
    en: 'Brainwriting 6-3-5',
    dpl: 'Sześć osób, trzy pomysły, pięć minut na rundę (Bernd Rohrbach)',
    den: 'Six people, three ideas, five minutes a round (Bernd Rohrbach)',
    plan: [
      [0, 5, 'talk'],
      [0, 5, 'talk'],
      [0, 5, 'talk'],
      [0, 5, 'talk'],
      [0, 5, 'talk'],
      [0, 5, 'talk'],
      [0, 3, 'vote'],
    ],
    make: (L) =>
      mk([
        ...guide(0, 0, 400, 1160, L('Jak prowadzić', 'How to run'), [
          L(
            '1. Każda osoba zaczyna w swoim wierszu i w 5 minut wpisuje trzy pomysły.',
            '1. Everyone starts in their own row and writes three ideas in 5 minutes.',
          ),
          L(
            '2. Po każdej rundzie schodzicie o wiersz niżej, z ostatniego do pierwszego.',
            '2. After each round move one row down, from the last to the first.',
          ),
          L(
            '3. Czytacie, co tam jest, i dopisujecie rozwinięcie albo nowy pomysł.',
            '3. Read what is there and add to it, or write a new idea.',
          ),
          L(
            '4. Po sześciu rundach w każdym wierszu są pomysły wszystkich.',
            '4. After six rounds every row holds ideas of everybody.',
          ),
          L('5. Nikt nie rozmawia. Głosujecie dopiero na końcu.', '5. Nobody talks. You vote only at the end.'),
        ]),
        F(440, 0, 1240, 1160, L('Pomysły', 'Ideas')),
        TB(
          464,
          24,
          1192,
          [
            ['', ...[1, 2, 3].map((n) => `${L('Pomysł', 'Idea')} ${n}`)],
            ...[1, 2, 3, 4, 5, 6].map((n) => [`${L('Osoba', 'Person')} ${n}`, '', '', '']),
          ],
          [1, 3, 3, 3],
          { rh: [44, 170, 170, 170, 170, 170, 170] },
        ),
      ]),
  },
  {
    id: 'lotus',
    group: 'ideas',
    pl: 'Kwiat lotosu',
    en: 'Lotus blossom',
    dpl: 'Temat, osiem wątków, a każdy z nich otwiera kolejne osiem',
    den: 'A topic, eight themes, and each opens eight more',
    plan: [
      [4, 10, 'talk'],
      [0, 20, 'talk'],
      [4, 3, 'vote'],
    ],
    make: (L) => {
      const c = ['coral', 'orange', 'yellow', 'violet', 'white', 'green', 'pink', 'blue', 'teal'],
        at = [0, 1, 2, 3, 5, 6, 7, 8];
      const G = 560,
        s = 160;
      return mk(
        c.flatMap((k, i): P[] => {
          const x = (i % 3) * (G + 40),
            y = Math.floor(i / 3) * (G + 70),
            mid = i === 4;
          return [
            F(
              x,
              y,
              G,
              G,
              mid ? L('Temat w środku', 'The topic in the middle') : `${L('Wątek', 'Theme')} ${at.indexOf(i) + 1}`,
            ),
            ...Array.from({ length: 9 }, (_, j) =>
              S(
                x + 24 + (j % 3) * (s + 16),
                y + 24 + Math.floor(j / 3) * (s + 16),
                j === 4
                  ? mid
                    ? L('Temat', 'Topic')
                    : `${L('Wątek', 'Theme')} ${at.indexOf(i) + 1}`
                  : mid
                    ? `${L('Wątek', 'Theme')} ${at.indexOf(j) + 1}`
                    : '',
                mid ? (j === 4 ? 'white' : c[j]) : j === 4 ? k : 'white',
                s,
                s,
              ),
            ),
          ];
        }),
      );
    },
  },
  {
    id: 'starbursting',
    group: 'ideas',
    pl: 'Gwiazda pytań',
    en: 'Starbursting',
    dpl: 'Zamiast odpowiedzi szukacie pytań: kto, co, gdzie, kiedy, dlaczego, jak',
    den: 'You look for questions, not answers: who, what, where, when, why, how',
    plan: [
      [0, 10, 'write'],
      [0, 3, 'vote'],
      [1, 12, 'talk'],
    ],
    make: (L) => {
      const q: [string, string, number, number][] = [
        [L('Kto?', 'Who?'), 'coral', 60, 90],
        [L('Co?', 'What?'), 'orange', 520, 60],
        [L('Gdzie?', 'Where?'), 'yellow', 980, 90],
        [L('Kiedy?', 'When?'), 'green', 60, 750],
        [L('Dlaczego?', 'Why?'), 'blue', 520, 780],
        [L('Jak?', 'How?'), 'violet', 980, 750],
      ];
      return mk([
        F(0, 0, 1400, 900, L('Pytania', 'Questions')),
        SH(530, 330, 340, 240, L('Nasz pomysł', 'Our idea'), 'star', 'yellow'),
        ...q.flatMap(([t, c, x, y]): P[] => [
          SH(x, y, 360, 60, t, 'pill', c),
          S(x, y < 400 ? y + 76 : y - 166, '', c),
          S(x + 168, y < 400 ? y + 76 : y - 166, '', c),
        ]),
        ...areas(
          [
            [
              L('Pytania, od których zależy reszta', 'Questions that decide the rest'),
              L('Kto znajdzie odpowiedź i do kiedy?', 'Who finds the answer, and by when?'),
              'white',
              6,
            ],
          ],
          { x: 1440, h: 900 },
        ),
      ]);
    },
  },
  {
    id: 'morph-box',
    group: 'ideas',
    pl: 'Skrzynka morfologiczna',
    en: 'Morphological box',
    dpl: 'Dzielicie problem na cechy i łączycie ich warianty (Fritz Zwicky)',
    den: 'Split a problem into features and combine their variants (Fritz Zwicky)',
    plan: [
      [0, 15, 'talk'],
      [0, 5, 'talk'],
      [1, 10, 'talk'],
    ],
    make: (L) =>
      mk([
        F(0, 0, 1360, 900, L('Cechy i warianty', 'Features and variants')),
        T(
          24,
          20,
          L(
            'W wierszu jest jedna cecha i jej możliwe warianty. Potem poprowadź linię przez po jednym polu z każdego wiersza.',
            'A row holds one feature and its possible variants. Then draw a line through one field of every row.',
          ),
          16,
          1310,
          { tc: 'gray' },
        ),
        TB(
          24,
          90,
          1312,
          [
            [L('Cecha', 'Feature'), ...[1, 2, 3, 4].map((n) => `${L('Wariant', 'Variant')} ${n}`)],
            [
              L('Np. sposób zamówienia', 'E.g. how people order'),
              L('w sklepie', 'in a shop'),
              L('przez telefon', 'by phone'),
              L('w aplikacji', 'in an app'),
              L('automatycznie', 'automatically'),
            ],
            ...[2, 3, 4].map((n) => [`${L('Cecha', 'Feature')} ${n}`, '', '', '', '']),
          ],
          [1.2, 1, 1, 1, 1],
          { rh: [44, 180, 180, 180, 180] },
        ),
        ...areas(
          [
            [
              L('Ciekawe połączenia', 'Combinations worth a look'),
              L(
                'Nazwijcie każde. Które jest nowe, a które da się zrobić?',
                'Name each one. Which is new, and which can be done?',
              ),
              'yellow',
              6,
            ],
          ],
          { x: 1400, h: 900 },
        ),
      ]),
  },
];
