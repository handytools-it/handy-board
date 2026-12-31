// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { C, F, fields, mk, S, SH, T, TB, type P, type Template } from './kit';

/** The OKR workshop: its steps, questions and hints for the facilitator. Books and films are named and linked, never copied: a link card fetches its picture from the page itself. */
const H = 1240,
  GAP = 60,
  HINT = 580;
export const OKR: Template[] = [
  {
    id: 'okr-workshop',
    group: 'plan',
    pl: 'Warsztat OKR i strategii',
    en: 'OKR and strategy workshop',
    dpl: 'Pełny warsztat: retrospektywa, strategia, OKR, tablica na co dzień i opowieść, z podpowiedziami dla prowadzącego',
    den: 'The full workshop: retrospective, strategy, OKRs, an everyday board and the story, with hints for the facilitator',
    plan: [
      [0, 45, 'talk'],
      [1, 45, 'talk'],
      [2, 45, 'talk'],
      [3, 30, 'talk'],
      [4, 30, 'talk'],
      [5, 45, 'talk'],
      [6, 20, 'write'],
      [6, 30, 'group'],
      [6, 5, 'vote', 5],
      [7, 20, 'talk'],
      [7, 15, 'talk'],
      [7, 15, 'talk'],
      [7, 20, 'talk'],
      [7, 5, 'vote', 3],
      [8, 30, 'talk'],
      [9, 30, 'talk'],
      [10, 45, 'talk'],
    ],
    make: (L) => {
      const ps: P[] = [];
      let x = 0,
        n = 0;
      const hints = (parts: [string, string[]][], links: [string, string, number][] = []) => {
        // a column with hints, links to sources under it
        ps.push({
          t: 'doc',
          x,
          y: 0,
          w: HINT,
          h: 200,
          text: [
            `# ${L('Podpowiedzi dla prowadzącego', 'Facilitator hints')}`,
            ...parts.flatMap(([t, l]) => ['', `## ${t}`, '', ...l]),
          ].join('\n'),
        });
        links.forEach(([href, text, at], i) => ps.push({ t: 'link', x: x + i * 300, y: at, w: 280, href, text }));
        x += HINT + 30;
      };
      const step = (w: number, name: string, hint: string, body: (x: number) => P[]) => {
        ps.push(F(x, 0, w, H, `${++n}. ${name}`), T(x + 28, 22, hint, 18, w - 56, { tc: 'gray' }), ...body(x + 28));
        x += w + GAP;
      };
      const phase = (name: string, color: string, f: () => void) => {
        const from = x;
        f();
        ps.push(SH(from, -170, x - GAP - from, 90, name, 'round', color, { fs: 34, bold: true }));
      };
      const notes = (at: number, y: number, list: string[], color: string, w = 200, h = 150, per = list.length) =>
        list.map((t, i) => S(at + (i % per) * (w + 18), y + Math.floor(i / per) * (h + 18), t, color, w, h));
      const empty = (k: number) => Array<string>(k).fill('');
      const months = (at: number, y: number, w: number, tall: number): P[] => [
        TB(at, y, w, [[1, 2, 3, 4].map((k) => `${L('Kwartał', 'Quarter')} ${k}`), empty(4)], undefined, {
          rh: [46, tall],
        }),
      ];
      const ask = (at: number, w: number, list: string[]): P => ({
        t: 'doc',
        x: at,
        y: 90,
        w,
        h: 200,
        text: [`## ${L('Pytania na ten krok', 'Questions for this step')}`, '', ...list.map((q) => `- ${q}`)].join(
          '\n',
        ),
      });

      ps.push({
        t: 'doc',
        x: 0,
        y: 0,
        w: 720,
        h: 400,
        text: [
          `# ${L('Warsztat OKR i strategii', 'OKR Alignment & Strategy Workshop')}`,
          '',
          L(
            'Ten warsztat pomaga organizacji uzgodnić strategię, przygotować konkretne OKR i zbudować opowieść, dzięki której cała firma rozumie te cele i na nich się skupia.',
            'This workshop helps organisations align on their overarching strategy, craft focused OKRs, and build a compelling narrative to communicate those goals and focus on them throughout the company.',
          ),
          '',
          L(
            'To żywy system pracy ze strategią. Żeby pusta tablica i nadmiar tematów nikogo nie przytłoczyły, za pierwszym razem zaplanujcie trzy pełne dni, a potem krótszy, dwudniowy cykl co kwartał.',
            'It is a living strategic operating system. To prevent "blank canvas syndrome" and cognitive overload, run it as an immersive 3-day event for the first setup, and then as a lighter 2-day cycle every quarter.',
          ),
          '',
          `## ${L('Pierwszy raz: trzy dni', 'The initial setup: three days')}`,
          '',
          `- ${L('**Dzień 1: fundament (kroki 1–6).** Zawsze zacznijcie od retrospektywy, żeby budować nawyk wyciągania wniosków. Potem skupcie się wyłącznie na rynku i na sobie. Celem dnia jest wspólny obraz sytuacji, więc nie przechodźcie za szybko do pisania OKR.', '**Day 1: the foundation (steps 1–6).** Always start with the retrospective to build the habit of reflection. Then focus entirely on the market and on yourselves. The goal of the day is top-level alignment, so avoid jumping to OKR drafting too quickly.')}`,
          `- ${L('**Dzień 2: szukanie celów (krok 7).** Strategia już jest, więc poświęćcie dzień na propozycje celów i wybór najważniejszych.', '**Day 2: exploration and drafting (step 7).** With the strategy in place, dedicate the day to finding and prioritising potential objectives.')}`,
          `- ${L('**Dzień 3: dopracowanie i wdrożenie (kroki 8–11).** Dodajcie kluczowe rezultaty, przypiszcie trwające projekty i ułóżcie opowieść.', '**Day 3: refinement and rollout (steps 8–11).** Attach key results, map existing projects, and build the story.')}`,
          '',
          `## ${L('Co kwartał: dwa dni', 'The quarterly refresh: two days')}`,
          '',
          `- ${L('**Dzień 1: wnioski i odświeżenie.** Zacznijcie od retrospektywy (krok 1). Potem krótko przejrzyjcie fundament (kroki 2–6) i zaktualizujcie go o to, co zmieniło się na rynku.', '**Day 1: reflection and refresh.** Start with the retrospective (step 1). Then briefly review the foundation (steps 2–6) and update it with any new market realities.')}`,
          `- ${L('**Dzień 2: wykonanie.** Propozycje, dopracowanie, projekty i nowa opowieść (kroki 7–11).', '**Day 2: execute.** Draft, refine, map projects, and build the new story (steps 7–11).')}`,
          '',
          `## ${L('Dobre praktyki', 'Best practices')}`,
          '',
          `- ${L('**Dane.** Poproście, żeby każdy przyniósł prawdziwe dane o rynku, opinie klientów i wyniki finansowe. Wtedy strategia opiera się na faktach.', '**Data.** Require participants to bring actual market data, customer feedback and financial metrics, so the strategy is grounded in reality.')}`,
          `- ${L('**OKR na co dzień.** Zadbajcie, żeby Product Ownerzy i menedżerowie wplatali OKR w stałe spotkania, na przykład w planowanie i przegląd sprintu.', '**Communicating OKRs.** Ensure Product Owners and managers bring the OKRs into regular rituals, such as Sprint Planning and Sprint Review.')}`,
          `- ${L('**Plan z czasami** jest pod przyciskiem Warsztat. To krótka wersja, zmieńcie ją pod siebie.', '**A plan with times** is under the Workshop button. It is a short version; change it to suit you.')}`,
        ].join('\n'),
      });
      x = 720 + GAP;

      phase(L('Retrospektywa OKR', 'OKR retrospective'), 'gray', () => {
        hints([
          [
            L('Zawsze zaczynajcie od tego kroku', 'Always start from this step'),
            [
              L(
                'Także wtedy, gdy zespół nie używał jeszcze OKR. Zmieńcie wtedy trochę ćwiczenie i porozmawiajcie, co działało, a co nie działało w dotychczasowych celach. Najważniejszy jest nawyk wyciągania wniosków.',
                'Even if the team has not used OKRs in any form. You might slightly modify the exercise to help people reflect on what did or did not work in their past goals. Building this habit of reflection first is key.',
              ),
            ],
          ],
          [
            L('1. Przed warsztatem', '1. Before the workshop'),
            [
              L(
                'Wypełnijcie tę część na tyle wcześnie, żeby każda osoba miała chwilę na przejrzenie jej przed spotkaniem.',
                'Fill in this section early enough for everybody to have a few moments before the meeting to go through it and prepare for the discussion.',
              ),
            ],
          ],
          [
            L('2. Poprzednie działania', '2. Past action points'),
            [
              L(
                'Wklejcie ustalenia z ostatniego retro i oznaczcie zieloną albo czerwoną kropką, czy udało się Wam o nich pamiętać.',
                'Paste your last retro action notes here, then use a green or a red dot to show whether you, as a group, managed to follow them.',
              ),
            ],
          ],
          [
            L('3. Szybka ocena', '3. Quick rating'),
            [
              L(
                'Oceńcie OKR z roku i z kwartału. Każda osoba wybiera liczbę od 1 do 10 i stawia karteczkę z imieniem na skali.',
                'Rate the OKRs of the year and of the quarter. Everybody picks a number from 1 to 10 and places a note with their name on the scale.',
              ),
            ],
          ],
          [
            L('4. Jedna rzecz', '4. One thing only'),
            [
              L(
                'Bądźcie wybredni. W każdej kolumnie zaznaczcie tylko jedną rzecz, która jest Waszym zdaniem najważniejsza. Każda osoba zostawia jedną zieloną, jedną czerwoną i jedną niebieską karteczkę.',
                'Be picky: in each category highlight only the one thing that matters most to you. In the end everybody places one green, one red and one blue note.',
              ),
            ],
          ],
          [
            L('5. Usprawnienia', '5. Improvements'),
            [
              L(
                'Wspólnie wybierzcie najwyżej trzy usprawnienia, które wprowadzicie.',
                'Decide together which improvements, three at most, you will strive to implement.',
              ),
            ],
          ],
        ]);
        step(
          1500,
          L('Retrospektywa OKR', 'OKR retrospective'),
          L(
            'Spojrzenie na miniony cykl, zanim powstaną nowe cele.',
            'Reflect on the past cycle before drafting new goals.',
          ),
          (a) => [
            TB(
              a,
              90,
              460,
              [
                [L('Poprzednie działania', 'Past action points'), ''],
                ...[1, 2, 3, 4].map((k) => [`${L('Działanie', 'Action')} ${k}`, '']),
              ],
              [3, 1],
              { rh: [44, 66, 66, 66, 66] },
            ),
            { t: 'stamp', x: a + 392, y: 150, w: 36, h: 36, text: '🟢' },
            { t: 'stamp', x: a + 392, y: 216, w: 36, h: 36, text: '🔴' },
            TB(
              a + 490,
              90,
              954,
              [
                [
                  L('OKR z ostatniego cyklu', 'OKRs of the past cycle'),
                  L('Wynik (0–100)', 'Rating (0–100)'),
                  L(
                    'Zadowolenie z tego OKR w minionym cyklu (1–10)',
                    'Satisfaction from having this OKR in the past cycle (1–10)',
                  ),
                ],
                [L('Roczny', 'Yearly'), '', ''],
                [L('Kwartalny', 'Quarterly'), '', ''],
              ],
              [2.4, 1, 3],
              { rh: [44, 132, 132] },
            ),
            S(a + 1330, 160, L('Imię: 8', 'Name: 8'), 'yellow', 90, 90),
            ...fields(
              a,
              440,
              1444,
              [
                L(
                  'Czego inni mogą się od nas nauczyć w pracy z OKR?',
                  'What is one thing that others could learn from us in our approach to OKRs?',
                ),
                L(
                  'Co jedno najbardziej ogranicza naszą skuteczność?',
                  'What is one thing that limits our effectiveness?',
                ),
                L(
                  'Gdyby w nowym cyklu można było zmienić jedną rzecz, co by to było?',
                  'If we could change only one thing in the upcoming cycle, what should it be?',
                ),
              ],
              3,
              440,
            ),
            ...['green', 'coral', 'blue'].flatMap((c, i) =>
              notes(a + 16 + i * 481, 520, [L('Przykład (imię)', 'Example (name)'), ...empty(3)], c, 200, 150, 2),
            ),
            T(
              a,
              965,
              L('Usprawnienia, które wprowadzamy (najwyżej 3)', 'Improvements we decided to implement (max 3)'),
              22,
              900,
              { bold: true },
            ),
            ...[1, 2, 3].map((k) =>
              C(a + (k - 1) * 487, 1015, 470, `${L('Usprawnienie', 'Improvement')} ${k}`, {
                desc: L(
                  'Co zmienimy i po czym poznamy, że to działa?',
                  'What do we change, and how will we know it works?',
                ),
              }),
            ),
          ],
        );
      });

      phase(L('Fundament: strategia', 'The foundation: strategy'), 'blue', () => {
        hints(
          [
            [
              L('Po co ta część', 'What this part is for'),
              [
                L(
                  'Buduje wspólne rozumienie otoczenia, organizacji i długoterminowych celów. Bez tego obrazu i bez zasad podejmowania decyzji trudno dobrze ustalić OKR.',
                  'It creates a shared understanding of the environment, the organisation and the long-term goals. Any OKR effort needs the big picture and a prism for decision making: the strategy.',
                ),
              ],
            ],
            [
              L('Jeśli to kolejny raz', 'If you have done it before'),
              [
                L(
                  'Skopiujcie wyniki poprzedniego warsztatu. Dobrze jest do nich wracać i je poprawiać. Wystarczy krótkie sprawdzenie, nie analizujcie wszystkiego od zera.',
                  'Copy the results of your past workshop here. It is good to revisit and refine them over time. A brief check is enough; do not spend too much time on overanalysing.',
                ),
              ],
            ],
            [
              L('Czegoś brakuje?', 'Something is missing?'),
              [
                L(
                  'Jeśli coś trzeba dodać, usunąć albo zmienić, zapiszcie to na nowych karteczkach.',
                  'If something should be added, removed or changed, use new notes to capture your thoughts.',
                ),
              ],
            ],
            [
              L('Kategorie', 'Categories'),
              [
                L(
                  'Zmieniajcie, dodawajcie i usuwajcie kategorie tak, żeby pasowały do Was, na przykład gdy pracuje jeden dział albo chodzi o jeden produkt.',
                  'Change, add or remove the categories as you see fit, for example if you focus on one department or on one product only.',
                ),
              ],
            ],
            [
              L('Daty, których nie przesuniecie', 'Dates that cannot be moved'),
              [
                L(
                  'Dodajcie wydarzenia, których nie da się przesunąć, a które oznaczają dla Was pracę. W handlu internetowym to zwykle Black Friday.',
                  'Add events that cannot be moved and that mean some work or effort for you. For e-commerce it is usually Black Friday.',
                ),
              ],
            ],
            [
              L('Skąd to się wzięło', 'Where it comes from'),
              [
                L(
                  'Tę część zainspirowała książka „Playing to Win” (A.G. Lafley, Roger L. Martin). Film pod spodem w kilka minut wyjaśnia, czym strategia różni się od planu.',
                  'This part is inspired by the book "Playing to Win" by A.G. Lafley and Roger L. Martin. The film below explains in a few minutes how a strategy differs from a plan.',
                ),
              ],
            ],
          ],
          [
            ['https://www.goodreads.com/book/show/13586928', 'Playing to Win: How Strategy Really Works', 960],
            ['https://youtu.be/iuYlGRnC7J8', 'A Plan Is Not a Strategy', 960],
          ],
        );
        step(
          1980,
          L('Nasze boisko', 'Understanding our playground'),
          L('Wspólny obraz rynku: gdzie i z kim gramy.', 'Align on the market reality: where we play, and with whom.'),
          (a) => [
            ask(a, 460, [
              L('Jaki jest nasz rynek?', 'What is our market?'),
              L('O jakie grupy klientów nam chodzi? Kim są?', 'What customer segments are we after? Who are they?'),
              L('Z kim konkurujemy?', 'With whom do we compete?'),
              L('Jakie są mocne strony konkurentów?', 'What are the strong points of our competitors?'),
              L('Na jakie ryzyka trzeba uważać?', 'What risks should we be aware of?'),
              L(
                'Jakie szanse ten rynek jeszcze daje? Jaką wartość można tu zdobyć?',
                'What opportunities does this market still have? What unrealised value could be achieved?',
              ),
              L('Jakie daty są dla nas ważne na tym rynku?', 'What dates are important for us in this market?'),
            ]),
            TB(
              a + 490,
              90,
              1434,
              [
                [
                  '',
                  L('Rynek', 'Market'),
                  L('Klienci', 'Customers'),
                  L('Konkurenci', 'Competitors'),
                  L('Dostawcy', 'Suppliers'),
                  L('Pracownicy', 'Employees'),
                  L('Trendy', 'Trends'),
                ],
                [L('Jak to wygląda?', 'What does it look like?'), ...empty(6)],
                [L('Ryzyka', 'Risks'), ...empty(6)],
                [L('Szanse', 'Opportunities'), ...empty(6)],
              ],
              [0.8, 1, 1, 1, 1, 1, 1],
              { rh: [44, 210, 210, 210] },
            ),
            ...[1, 2, 3].map((r): P =>
              S(a + 490 + 184, 90 + 44 + (r - 1) * 210 + 28, '', ['yellow', 'coral', 'green'][r - 1]),
            ),
            T(a, 810, L('Kalendarz: daty, których nie przesuniemy', 'Calendar: dates we cannot move'), 22, 900, {
              bold: true,
            }),
            ...months(a, 860, 1924, 280),
            S(a + 1620, 940, 'Black Friday', 'orange', 170, 150),
          ],
        );
        step(
          1700,
          L('My dzisiaj', 'Understanding ourselves'),
          L('Kim jesteśmy i co już mamy?', 'Who are we, and what do we already have?'),
          (a) => [
            ask(a, 460, [
              L('Jaka jest nasza misja i wizja?', 'What is our mission and vision?'),
              L('Co decyduje o naszym sukcesie?', 'What is important for our success?'),
              L('Jaką wartość dajemy dzisiaj?', 'What value do we bring right now? (Current Value)'),
              L('Jakie mamy zasoby i umiejętności?', 'What resources and capabilities do we have?'),
              L('Co nas dziś ogranicza?', 'What are our current limitations?'),
              L(
                'Ile zasobów zużywa samo utrzymanie tego, co jest?',
                'How much of our resources and capabilities goes into sustaining the current value?',
              ),
              L('Jak skutecznie zwiększamy wartość?', 'How effective are we in improving value? (Ability to Innovate)'),
              L(
                'Ile czasu mija, zanim dostarczymy coś nowego?',
                'How long does it take to deliver new value? (Time to Market)',
              ),
            ]),
            ...fields(
              a + 490,
              90,
              1154,
              [
                L('Nasza wizja i misja', 'Our vision and mission'),
                L('Mocne strony', 'Our strengths'),
                L('Słabe strony', 'Our weaknesses'),
                L('Zasoby i umiejętności', 'Our resources and capabilities'),
                L('Ograniczenia', 'Our limitations'),
                L('Wartość, którą dajemy dziś', 'The value we bring today'),
              ],
              3,
              480,
            ),
            ...['blue', 'green', 'coral', 'yellow', 'orange', 'violet'].map((c, i) =>
              S(a + 506 + (i % 3) * 385, 160 + Math.floor(i / 3) * 526, '', c),
            ),
          ],
        );
        step(
          1700,
          L('Nasze cele', 'Understanding our goals'),
          L('Dokąd chcemy dojść w ciągu 2–5 lat?', 'What do our goals for the next 2–5 years look like?'),
          (a) => [
            ask(a, 460, [
              L(
                'Osiągnięcie jakich celów da nam lepszą albo wygrywającą pozycję na tym boisku?',
                'Achieving what goals will put us in a better or winning position on this playground?',
              ),
              L('Jak wygląda nasza przyszłość?', 'What does our future look like?'),
              L('Co chcemy osiągnąć w ciągu najbliższych 2–5 lat?', 'What should we achieve in the next 2–5 years?'),
            ]),
            ...fields(
              a + 490,
              90,
              1154,
              [
                L('Za dwa lata', 'In two years'),
                L('Za trzy lata', 'In three years'),
                L('Za pięć lat', 'In five years'),
              ],
              3,
              980,
            ),
            ...[0, 1, 2].flatMap((i) => notes(a + 506 + i * 385, 160, empty(2), 'yellow', 168, 150)),
          ],
        );
        step(
          1700,
          L('Czego potrzebujemy', 'Understanding what we will need'),
          L(
            'Czego brakuje, żeby zbliżyć się do misji, wizji i celów?',
            'What will we need to advance our mission, vision and goals?',
          ),
          (a) => [
            ask(a, 460, [
              L('Jakiego sposobu zarządzania potrzebujemy?', 'What management system is required?'),
              L('Jakie umiejętności musimy zdobyć?', 'What capabilities do we have to acquire or learn?'),
              L('Jakie zasoby musimy zdobyć?', 'What resources do we have to acquire?'),
            ]),
            ...fields(
              a + 490,
              90,
              1154,
              [
                L('Sposób zarządzania', 'Management system'),
                L('Umiejętności', 'Capabilities'),
                L('Zasoby', 'Resources'),
              ],
              3,
              980,
            ),
            ...[0, 1, 2].flatMap((i) => notes(a + 506 + i * 385, 160, empty(2), 'teal', 168, 150)),
          ],
        );
        step(
          1700,
          L('Jak gramy, żeby wygrać', 'How we will play and structure to win'),
          L('Zasady gry na co dzień.', 'The rules of engagement.'),
          (a) => [
            ask(a, 460, [
              L(
                'Jak zorganizujemy zespoły i według jakiego procesu będziemy pracować?',
                'How will we structure ourselves, and what process will we follow?',
              ),
              L('Co zrobimy, żeby wygrać?', 'What will we do to win?'),
              L('Co robimy chętniej niż inne rzeczy?', 'What will we favour doing?'),
              L('Jakich wartości się trzymamy?', 'What values will we follow?'),
              L('Jakich zachowań unikamy?', 'What behaviours will we avoid?'),
              L('Jak utrzymamy to, co mamy?', 'What will we do to sustain what we have?'),
              L('Jak rozwiniemy to, co mamy?', 'What will we do to develop or improve what we have?'),
              L('Jak będziemy sprawdzać i poprawiać strategię?', 'How will we inspect and adapt our strategy?'),
              L('Co będziemy mierzyć, żeby ocenić skuteczność?', 'What will we measure to assess our effectiveness?'),
            ]),
            ...fields(
              a + 490,
              90,
              1154,
              [
                L('Stawiamy na', 'We will favour'),
                L('Unikamy', 'We will avoid'),
                L('Zachowania', 'Behaviours'),
                L('Wartości', 'Values'),
                L('Struktury', 'Structures'),
                L('Co mierzymy', 'What we measure'),
              ],
              3,
              480,
            ),
            ...['green', 'coral', 'blue', 'yellow', 'violet', 'orange'].map((c, i) =>
              S(a + 506 + (i % 3) * 385, 160 + Math.floor(i / 3) * 526, '', c),
            ),
          ],
        );
      });

      phase(L('Szukanie celów', 'Objectives exploration'), 'yellow', () => {
        hints([
          [
            L('1. Propozycje', '1. Ideas'),
            [
              L(
                'Przez 15–20 minut zbierajcie propozycje celów na rok i na kwartał. Różowe karteczki mają pytania, które pomagają zacząć.',
                'Brainstorm ideas for objectives, for the year and for the quarter, for 15–20 minutes. The pink notes hold questions you may ask during this part.',
              ),
            ],
          ],
          [
            L('2. Rozmowa i wybór', '2. Debate and choice'),
            [
              L(
                'Porozmawiajcie o propozycjach i zdecydujcie, nad którymi pracować dalej. Wszystko jest możliwe: podobne można połączyć, słabe odrzucić, a w trakcie rozmowy dodać nowe i lepsze.',
                'Debate the proposed drafts together and decide which ones should be worked on further. Everything is possible: you can merge similar propositions, discard them, or add better ones as a result of your debate.',
              ),
            ],
          ],
          [
            L('Mniej znaczy lepiej', 'The fewer the better'),
            [
              L(
                'Na koniec bądźcie wybredni. Zostawcie od 1 do 5 celów, zwykle najlepiej sprawdzają się około 3. Na razie wybieracie obiecujące szkice, więc to jeszcze nie jest sztywna zasada.',
                'In the end aim to be picky. Limit yourselves to 1–5 objectives; usually about 3 is the sweet spot. For now you are only selecting promising drafts, so it is not a strict rule yet.',
              ),
            ],
          ],
          [
            L('Ważność i pilność', 'Importance and urgency'),
            [
              L(
                'Macierz w stylu Eisenhowera pomaga odsiać szkice, którymi nie warto się zajmować.',
                'A matrix similar to the one named after Eisenhower helps to sort out drafts that will not be considered at all.',
              ),
            ],
          ],
        ]);
        step(
          1700,
          L('Szukanie celów', 'Objectives exploration'),
          L('Najpierw dużo propozycji, potem ostry wybór.', 'First many ideas, then a strict choice.'),
          (a) => [
            ...notes(
              a,
              90,
              [
                L(
                  'Gdzie w najbliższych miesiącach nasz wysiłek da największą różnicę, którą da się zmierzyć?',
                  'Where will our effort make the biggest difference in the coming months, one that we can measure?',
                ),
                L('Co stracimy, jeśli odłożymy to o pół roku?', 'What do we lose if we put this off for half a year?'),
                L(
                  'Zostaje nam czas tylko na jedną rzecz. Którą wybieramy?',
                  'We have time left for one thing only. Which one do we pick?',
                ),
              ],
              'pink',
              330,
              140,
            ),
            ...fields(
              a,
              260,
              1070,
              [
                L('Szkice celów na rok', 'Draft objectives for the year'),
                L('Szkice celów na kwartał', 'Draft objectives for the quarter'),
              ],
              2,
              300,
            ),
            ...notes(a + 14, 330, empty(3), 'green', 160, 150),
            ...notes(a + 549, 330, empty(3), 'yellow', 160, 150),
            ...fields(
              a,
              640,
              1070,
              [
                L('Ważne i pilne: skupiamy się na tym w tym kwartale', 'Important and urgent: focus for this quarter'),
                L('Ważne, niepilne: zostaje na przyszłość', 'Important, not urgent: strategic backlog'),
                L('Pilne, mniej ważne: zlecić albo kupić', 'Urgent, less important: outsource or partner'),
                L('Ani ważne, ani pilne: odrzucić', 'Neither: discard, a distraction'),
              ],
              2,
              230,
            ),
            ...fields(
              a + 1100,
              90,
              544,
              [L('Szkice wybrane do dopracowania', 'Selected drafts for refining')],
              1,
              1000,
            ),
            ...notes(a + 1116, 160, empty(3), 'orange', 500, 150, 1),
          ],
        );
      });

      phase(L('Dopracowanie OKR', 'OKR refinement and definition'), 'orange', () => {
        hints([
          [
            L('1. Dopracujcie szkice', '1. Refine the drafts'),
            [
              L(
                'Spokojnie rozwińcie pierwsze pomysły. Omówcie je w grupie albo podgrupie i skonfrontujcie z innymi, na przykład z zespołami biznesu i danych, liderami i Product Ownerami.',
                'Take your time to refine the initial ideas. Talk them through within your group and challenge them with others, for example business and data teams, leaders and Product Owners.',
              ),
              '',
              L(
                'Efektem ma być cel z kluczowymi rezultatami, a najlepiej także ze wskaźnikami zdrowia.',
                'The goal is a refined proposition of an objective with key results, and ideally some health metrics.',
              ),
            ],
          ],
          [
            L('2. Pytania i techniki', '2. Questions and techniques'),
            [
              L(
                'Obok zadań w grupach leżą pytania pomocnicze, napisane na potrzeby tego warsztatu. Więcej o prowadzeniu takich rozmów jest w książce „The OKRs Field Book” (Ben Lamorte), a dobre przykłady w „Speed & Scale” (John Doerr).',
                'Next to the group work you will find helpful questions, written for this workshop. To read more about leading such talks, see "The OKRs Field Book" by Ben Lamorte; for good examples, "Speed & Scale" by John Doerr.',
              ),
              '',
              L(
                'Możecie też użyć szablonu „Sześć kolorów myślenia”, żeby obejrzeć szkic z kilku stron.',
                'You can also use the template "Six colours of thinking" to look at a draft from several sides.',
              ),
            ],
          ],
          [
            L('3. Wskaźniki zdrowia', '3. Health metrics'),
            [
              L(
                'Na wskaźniki zdrowia zwracacie uwagę, ale nie są celem. Działają jak temperatura oleju na desce rozdzielczej: prowadząc auto, nie dążycie do konkretnej wartości, ale gdy wyjdzie poza normę, reagujecie.',
                'Health metrics are things you pay attention to, but do not target. It is like the oil temperature on a car dashboard: when you drive you do not strive to keep it on target, but if you spot it outside the acceptable limits, you act.',
              ),
            ],
          ],
          [
            L('4. Prezentacja i wybór', '4. Pitch and choice'),
            [
              L(
                'Gdy skończycie albo minie czas, przedstawcie sobie OKR i zdecydujcie, na których się skupiacie i które ogłosicie. To też moment na ostatnie zmiany, łączenie i odrzucanie.',
                'When you think you are done, or the time runs out, pitch the refined OKRs to each other and decide which ones will be your focus and will be communicated. It is also an opportunity for last changes, merging and discarding.',
              ),
              '',
              L(
                'Zostawcie od 1 do 5 OKR na rok albo kwartał, zwykle około 3.',
                'Limit yourselves to 1–5 OKRs for a year or a quarter, usually about 3.',
              ),
            ],
          ],
        ]);
        step(
          2240,
          L('Dopracowanie OKR', 'OKR refinement'),
          L(
            'Możecie iść tymi krokami albo poprowadzić tę część tak, jak najlepiej działa u Was.',
            'You can follow this simple agenda, or facilitate this part in the way that is most effective for you.',
          ),
          (a) => [
            ...notes(
              a,
              90,
              [
                L(
                  'Nasz cel: jak najlepsza wersja OKR na bazie szkiców',
                  'Our focus: refine the drafts into the best possible version of OKRs',
                ),
                L(
                  'Praca w grupach po 2–5 osób, najlepiej 3. Do 20 min',
                  'Group refinement: 2–5 people, the sweet spot is 3. Up to 20 min',
                ),
                L(
                  'Przegląd: krótko pokażcie wyniki i zbierzcie pierwsze uwagi. Do 5 min na grupę',
                  'Group review: briefly share results, gather initial feedback. Up to 5 min per group',
                ),
                L(
                  'Poprawki po uwagach i wskaźniki zdrowia. Do 15 min',
                  'Changes based on feedback, and health metrics. Up to 15 min',
                ),
                L(
                  'Prezentacja i głosowanie, na przykład po 3 głosy. Do 5 min na grupę',
                  'Pitch and vote, for example with 3 dots each. Up to 5 min per group',
                ),
              ],
              'violet',
              320,
              150,
            ),
            ...[0, 1, 2].flatMap((i): P[] => {
              const y = 280 + i * 316;
              return [
                SH(a, y, 1080, 300, '', 'rect', 'none', { stroke: 'gray', sw: 1 }),
                S(a + 14, y + 14, `${L('Cel', 'Objective')} ${i + 1}`, 'orange', 300, 272),
                ...[0, 1, 2, 3].map((k) =>
                  S(
                    a + 330 + (k % 2) * 248,
                    y + 14 + Math.floor(k / 2) * 140,
                    `${L('Kluczowy rezultat', 'Key result')} ${k + 1}`,
                    'yellow',
                    232,
                    132,
                  ),
                ),
                ...[0, 1].map((k) =>
                  S(a + 832, y + 14 + k * 140, L('Wskaźnik zdrowia', 'Health metric'), 'teal', 232, 132),
                ),
              ];
            }),
            {
              t: 'doc',
              x: a + 1110,
              y: 280,
              w: 520,
              h: 900,
              text: [
                `## ${L('Szukanie kluczowych rezultatów', 'Finding key results')}`,
                '',
                `- ${L('Okres się skończył i się udało. Co wtedy widzimy, czego nie widać dziś?', 'The period is over and it worked. What do we see then that we cannot see today?')}`,
                `- ${L('Jakie liczby pokażą nam po drodze, że idziemy w dobrą stronę?', 'Which numbers will show us on the way that we are heading in the right direction?')}`,
                '',
                `## ${L('Zamiana zadania na rezultat', 'Turning a task into a key result')}`,
                '',
                `- ${L('Po co to robimy? Co ma się dzięki temu zmienić i dla kogo?', 'What are we doing this for? What should change because of it, and for whom?')}`,
                `- ${L('Zadanie odhaczone. Czego nadal brakuje do celu?', 'The task is ticked off. What is still missing to reach the objective?')}`,
                `- ${L('Gdyby poszło znacznie lepiej, niż zakładamy, co by się wydarzyło?', 'Suppose it goes far better than we expect: what happens then?')}`,
                '',
                `## ${L('Dopracowanie', 'Refining')}`,
                '',
                `- ${L('Przeczytajcie to na głos komuś spoza zespołu. Które słowa trzeba tłumaczyć?', 'Read it aloud to somebody outside the team. Which words need explaining?')}`,
                `- ${L('Czy widać, skąd startujemy i dokąd chcemy dojść? Wpiszcie obie liczby.', 'Can you see both the starting point and the finish? Write down the two numbers.')}`,
                `- ${L('Czy zrobilibyśmy to i tak, bez tego celu?', 'Would we do it anyway, without this objective?')}`,
                `- ${L('Czy pilnujemy też jakości, a nie tylko ilości? Czy coś ostrzeże nas wcześnie, zanim będzie po wszystkim?', 'Do we watch quality too, not only quantity? Will anything warn us early, before it is all over?')}`,
                `- ${L('Wyobraźcie sobie, że wszystkie liczby się zgadzają, a Wy nie jesteście zadowoleni. Czego zabrakło na liście?', 'Imagine that every number is met and you are still not happy. What was missing from the list?')}`,
                '',
                `## ${L('Ocena szans', 'Scoring')}`,
                '',
                `- ${L('**Prawie pewne:** uda się 9 razy na 10', '**Nearly certain:** works out 9 times in 10')}`,
                `- ${L('**Pół na pół:** może się udać, może nie', '**Half and half:** it may work out or not')}`,
                `- ${L('**Odważne:** uda się raz na 10, ale warto próbować', '**Bold:** works out once in 10, but worth trying')}`,
              ].join('\n'),
            },
            ...fields(a + 1660, 280, 524, [L('Wybrane OKR', 'Selected OKRs')], 1, 860),
            ...notes(a + 1676, 350, empty(3), 'orange', 490, 150, 1),
          ],
        );
      });

      phase(L('Łączenie kropek', 'Connecting the dots'), 'teal', () => {
        hints([
          [
            L('1. Co już trwa', '1. What is already going on'),
            [
              L(
                'Zbierzcie projekty i inicjatywy, które trwają albo są planowane. Jeśli o czymś powinny wiedzieć inne osoby, dodajcie to na karteczce.',
                'This is a place for initiatives and projects that are already in progress or planned. If something should be highlighted for other participants, add a note.',
              ),
            ],
          ],
          [
            L('2. Co pasuje do OKR', '2. What fits the OKRs'),
            [
              L(
                'Bądźcie wybredni. Jeśli związku z OKR nie da się łatwo wyjaśnić, zostawcie projekt na dole. Jeśli pasuje bez trudu, przenieście go do właściwego OKR.',
                'Be picky. If the relation to an OKR is not easy to explain, leave the project below. If it fits easily, move it to the corresponding OKR.',
              ),
              '',
              L(
                'O tym, co zostało, zdecydujcie razem, teraz albo później: czy ma zajmować Wasz czas i uwagę, poczekać, czy zostać odrzucone?',
                'For the things that are left, decide together, now or later: should they occupy your time and focus, be postponed, or be discarded?',
              ),
            ],
          ],
        ]);
        step(
          1500,
          L('Znane projekty i inicjatywy', 'Known projects and initiatives'),
          L(
            'Nowa strategia spotyka się z tym, co już jest w planach.',
            'Reconcile the new strategy with the current backlog.',
          ),
          (a) => [
            ...fields(
              a,
              90,
              1444,
              [1, 2, 3].map((k) => `${L('Wspiera OKR', 'Supports OKR')} ${k}`),
              3,
              420,
            ),
            ...[0, 1, 2].flatMap((i) =>
              notes(a + 16 + i * 481, 160, [i ? '' : L('Przykład', 'Example'), ''], 'blue', 200, 150),
            ),
            T(a, 600, L('Bez łatwego związku z OKR: co dalej?', 'No easy relation to the OKRs: what next?'), 22, 900, {
              bold: true,
            }),
            ...fields(
              a,
              650,
              1444,
              [
                L('Odrzucamy', 'We discard it'),
                L('Odkładamy', 'We postpone it'),
                L('Robimy mimo to, bo…', 'We do it anyway, because…'),
              ],
              3,
              460,
            ),
            ...['coral', 'gray', 'yellow'].map((c, i) => S(a + 16 + i * 481, 720, '', c, 200, 150)),
          ],
        );
      });

      phase(L('Podsumowanie i rytm pracy', 'Summary and rhythm of work'), 'green', () => {
        hints(
          [
            [
              L('1. Wasza tablica na cały cykl', '1. Your final dashboard'),
              [
                L(
                  'Do tego miejsca będziecie regularnie wracać w trakcie cyklu. Skopiujcie OKR i uzupełnijcie je o projekty i inne ustalenia z poprzednich kroków. To ma być żywe miejsce, więc zmieniajcie je, gdy trzeba.',
                  'This might be the one place that you revisit regularly during the OKR cycle. Copy over the OKRs and complement them with projects and other information from previous steps. It should be a living thing, so do not hesitate to make changes.',
                ),
              ],
            ],
            [
              L('2. OKR roczne', '2. Yearly OKRs'),
              [
                L(
                  'Gdy zmienia się coś w OKR rocznych, zaktualizujcie je i zadbajcie, żeby wszyscy się o tym dowiedzieli.',
                  'If something changes in the yearly OKRs, update them and ensure proper communication.',
                ),
              ],
            ],
            [
              L('3. Cztery pola na każdy OKR', '3. Four fields for each OKR'),
              [
                L(
                  '**Ten tydzień:** konkretna praca ważna dla tego OKR. Może być w backlogu zespołu, ale też „uzgodnić z zespołami X i Y” albo „sprawdzić, czy da się zmierzyć rezultat”. Tu trafiają też działania z retrospektywy.',
                  '**This week:** actual work that is important for this OKR. It can be in the backlog of a team, but also "ensure communication with teams X and Y" or "validate that the key results can be measured". Action points from the retrospective belong here too.',
                ),
                '',
                L(
                  '**Co nas czeka:** ważne rzeczy na najbliższe dni i tygodnie, na przykład projekty z poprzedniego kroku.',
                  '**Upcoming work:** things to pay attention to in the next days and weeks, for example the linked projects from the previous step.',
                ),
                '',
                L(
                  'Ten układ pochodzi z „Radical Focus” (Christina Wodtke), jednej z najlepszych książek o OKR.',
                  'This layout comes from "Radical Focus" by Christina Wodtke, one of the best OKR books you can read.',
                ),
              ],
            ],
            [
              L('4. Kalendarz', '4. The calendar'),
              [
                L(
                  'Na koniec wróćcie do kalendarza. Zaznaczcie zmiany w sposobie pracy z OKR, także te z retrospektywy. Wpiszcie stałe spotkania cyklu, na przykład wydarzenia Scruma, i dopasujcie do nich OKR.',
                  'Finalise the whole effort by revisiting the calendar. Update it with important changes to your way of working with OKRs, including retro actions. Map the meetings of your cycle, for example Scrum events, and align the OKRs with them.',
                ),
              ],
            ],
          ],
          [['https://www.goodreads.com/book/show/28951428', 'Radical Focus', 960]],
        );
        step(
          2300,
          L('Tablica OKR i rytm spotkań', 'OKR dashboard and the rhythm of meetings'),
          L('Skopiujcie tu końcowe OKR.', 'Copy your final OKRs here.'),
          (a) => [
            ...[0, 1, 2].flatMap((i): P[] => {
              const px = a + i * 756;
              return [
                T(px, 84, `OKR ${i + 1}`, 22, 300, { bold: true }),
                ...fields(
                  px,
                  130,
                  732,
                  [
                    L('Cel i kluczowe rezultaty', 'Objective and key results'),
                    L('Wskaźniki zdrowia', 'Health metrics'),
                    L('Najważniejsze w tym tygodniu', 'This week priorities'),
                    L('Co nas czeka', 'Upcoming work'),
                  ],
                  2,
                  220,
                ),
                S(px + 12, 196, L('Cel', 'Objective'), 'orange', 110, 130),
                S(px + 130, 196, L('Rezultat', 'KR'), 'yellow', 104, 130),
                S(px + 242, 196, L('Rezultat', 'KR'), 'yellow', 104, 130),
                S(px + 378, 196, L('Wskaźnik zdrowia', 'Health metric'), 'teal', 160, 130),
              ];
            }),
            T(a, 690, L('Kiedy wracamy do OKR?', 'When do we come back to the OKRs?'), 22, 900, { bold: true }),
            ...notes(
              a,
              740,
              [
                L('Krótki przegląd OKR (co 1–2 tygodnie)', 'OKR check-in (weekly or bi-weekly)'),
                L(
                  'Podsumowanie OKR (co 1–2 tygodnie i na koniec cyklu)',
                  'OKR review (weekly, bi-weekly or end of cycle)',
                ),
                L('Docenienie i podziękowania (co tydzień)', 'OKR recognition, cheers (weekly)'),
                L(
                  'Retrospektywa OKR (co 1–2 tygodnie i na koniec cyklu)',
                  'OKR retrospective (weekly, bi-weekly or end of cycle)',
                ),
                L('Ustalanie OKR (początek cyklu)', 'OKR definition (start of cycle)'),
                L('Komunikacja OKR', 'OKR communication'),
              ],
              'violet',
              190,
              150,
            ),
            ...notes(
              a + 1270,
              740,
              [
                L(
                  'Jak wykorzystamy mądrość grupy, żeby w trakcie pracy wzmacniać i poprawiać OKR?',
                  'How will we use the wisdom of the crowd to reinforce and refine our OKRs as we work?',
                ),
                L(
                  'Gdzie i jak często zatrzymamy się, żeby sprawdzić OKR?',
                  'Where and how often will we stop and check with the OKRs?',
                ),
                L(
                  'Jak zrozumiemy wpływ na codzienną pracę i cele wewnętrzne?',
                  'What will we do to understand the impact on daily operations and internal goals?',
                ),
              ],
              'pink',
              310,
              150,
            ),
            ...months(a, 930, 2244, 230),
            S(a + 1880, 1000, 'Black Friday', 'orange', 170, 140),
          ],
        );
      });

      phase(L('Najtrudniejsza część', 'The hardest part'), 'violet', () => {
        hints(
          [
            [
              L('Dlaczego opowieść', 'Why a story'),
              [
                L(
                  'Najtrudniej jest przekonująco opowiedzieć to reszcie organizacji. Sama wiadomość z nowymi OKR nie wystarczy. Wy macie po warsztacie żywy obraz wyników, ale nie da się poświęcić tyle samo czasu całej firmie.',
                  'The hardest part of all this effort is to deliver compelling storytelling to the rest of your organisation. Just sending a memo with a new set of OKRs is not enough. You have a vivid image of your results, but it is not possible to devote the same amount of time to the whole organisation.',
                ),
                '',
                L(
                  'Ułóżcie więc opowieść, która nie tylko podaje kierunek, ale też pozwala wyczuć intencje, które trudno zapisać jako cel albo rezultat.',
                  'So craft a story that not only informs others about the direction, but also lets them catch the intentions between the lines that are hard to write down as an objective or a key result.',
                ),
              ],
            ],
            [
              L('Jak ją zbudować', 'How to build it'),
              [
                `- ${L('Sięgnijcie po metafory, porównania i obrazy.', 'Use metaphors, analogies and visualisation.')}`,
                `- ${L('Nie uczcie się jej na pamięć. Gdy powstaje wspólnie, każda osoba opowie ją po swojemu, a wersje będą zgodne.', 'You do not need to memorise it. If you create it together, its versions will be aligned whenever anyone tells it in their own words.')}`,
                `- ${L('Łączcie ją z misją, wizją i celami. Im częściej wracacie do nich na innych spotkaniach, tym skuteczniej będziecie do nich dążyć.', 'Connect it to the mission, vision and goals. The more you refer to them in other meetings, the more effectively you will pursue them.')}`,
              ],
            ],
            [
              L('Przykład ze Scruma', 'An example from Scrum'),
              [
                L(
                  'Product Owner może budować tę opowieść na planowaniu i przeglądzie sprintu: „Jak pamiętacie, nasz OKR to… Na podstawie tego, co dziś wiemy, najlepszy cel sprintu to…, bo zbliża nas do…”.',
                  'A Product Owner has a natural opportunity to build the narrative during Sprint Planning and Sprint Review: "As you remember, our OKR is… Based on what we know today, the best Sprint Goal is…, as it moves us towards…".',
                ),
              ],
            ],
            [
              L('Źródła', 'Sources'),
              [
                L(
                  'Film Davida JP Phillipsa i książka „Made to Stick” (Chip Heath, Dan Heath) pokazują, dlaczego jedne opowieści zostają w pamięci, a inne nie.',
                  'The talk by David JP Phillips and the book "Made to Stick" by Chip Heath and Dan Heath show why some stories stay in memory and others do not.',
                ),
              ],
            ],
          ],
          [
            [
              'https://www.youtube.com/watch?v=Nj-hdQMa3uA',
              'The magical science of storytelling | David JP Phillips',
              960,
            ],
            [
              'https://www.goodreads.com/book/show/69242.Made_to_Stick',
              'Made to Stick: Why Some Ideas Survive and Others Die',
              960,
            ],
          ],
        );
        step(
          1700,
          L('Opowieść', 'Building the story to tell'),
          L(
            'Zacznijcie od tego szkicu. Każda część korzysta z tego, co powstało w poprzednich krokach.',
            'You can start with the draft below. It uses the knowledge gathered in each previous step.',
          ),
          (a) => [
            ...[
              L('Tu gramy…', 'Here is where we play…'),
              L('Takim graczem jesteśmy…', 'Here is what kind of player we are…'),
              L(
                'To są nasze cele. Gdy je osiągniemy, zajmiemy lepszą pozycję…',
                'Here are our goals that, if achieved, will position us better…',
              ),
              L('Tego będziemy potrzebować…', 'Here is what we will need…'),
              L(
                'Tak będziemy grać, żeby zabezpieczyć to, co mamy, i zbliżyć się do celów…',
                'Here is how we will play to secure what we have and to advance our goals…',
              ),
              L(
                'A na tym skupimy się w najbliższym czasie (OKR)…',
                'And here is what we will focus on in the near term (the OKRs)…',
              ),
            ].flatMap((t, i): P[] => {
              const px = a + (i % 3) * 554,
                y = 90 + Math.floor(i / 3) * 540;
              return [SH(px, y, 534, 96, t, 'round', 'violet', { fs: 19 }), S(px, y + 112, '', 'white', 534, 390)];
            }),
          ],
        );
      });
      return mk(ps);
    },
  },
];
