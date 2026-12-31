// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { normalize } from '../draw';
import { newId } from '../types';
import { layoutGraph, mindGraph } from '../layout';
import { C, colFrame, F, gridS, guide, LN, mk, Q, S, SH, T, TB, type P, type Template } from './kit';

/** Well-known methods of workshops, products and plans, in our own layout and words. */
export const CLASSIC: Template[] = [
  {
    id: 'retro-ssc',
    group: 'retro',
    pl: 'Retro: Start, Stop, Continue',
    en: 'Retro: Start, Stop, Continue',
    dpl: 'Trzy kolumny, wskazówki i miejsce na działania',
    den: 'Three columns, guide and room for actions',
    make: (L) =>
      mk([
        ...guide(0, 0, 340, 820, L('Jak prowadzić', 'How to run'), [
          L(
            '1. 5 min: pisanie w ciszy (włącz pisanie prywatne). Jedna myśl na karteczkę.',
            '1. 5 min: silent writing (turn on private writing). One thought per note.',
          ),
          L('2. 15 min: omówcie i pogrupujcie podobne karteczki.', '2. 15 min: walk through and group similar notes.'),
          L('3. 3 min: głosowanie (3 głosy na osobę).', '3. 3 min: dot voting (3 votes per person).'),
          L(
            '4. 7 min: wybierzcie najwyżej 3 działania z osobą i terminem.',
            '4. 7 min: pick at most 3 actions with an owner and date.',
          ),
        ]),
        Q(0, 860, 340, 'scale', L('Jak oceniasz ten sprint?', 'How was this sprint for you?'), {
          ends: [L('słabo', 'poor'), L('świetnie', 'great')],
        }),
        ...colFrame(
          380,
          0,
          540,
          820,
          L('Zacznijmy', 'Start'),
          L('Czego nam brakuje i warto spróbować?', 'What is missing and worth trying?'),
          'green',
          3,
        ),
        ...colFrame(
          960,
          0,
          540,
          820,
          L('Przestańmy', 'Stop'),
          L('Co nam przeszkadza lub marnuje czas?', 'What slows us down or wastes effort?'),
          'coral',
          3,
        ),
        ...colFrame(
          1540,
          0,
          540,
          820,
          L('Róbmy dalej', 'Continue'),
          L('Co działa dobrze i chcemy to utrzymać?', 'What works well and should stay?'),
          'blue',
          3,
        ),
        F(2120, 0, 420, 820, L('Działania', 'Actions')),
        T(
          2144,
          20,
          L(
            'Najwyżej 3 konkrety. Każda karta ma osobę i termin.',
            'Three concrete steps at most. Every card has an owner and date.',
          ),
          17,
          372,
          { tc: 'gray' },
        ),
        C(2144, 104, 372, L('Pierwsze działanie', 'First action'), {
          desc: L('Co dokładnie zmienimy w następnym tygodniu?', 'What exactly will we change next week?'),
          who: L('Imię', 'Name'),
          due: L('Termin', 'Date'),
        }),
        C(2144, 290, 372, L('Drugie działanie', 'Second action'), {
          desc: L('Skąd poznamy, że się udało?', 'How will we know it worked?'),
          who: L('Imię', 'Name'),
          due: L('Termin', 'Date'),
        }),
      ]),
  },

  {
    id: 'retro-4l',
    group: 'retro',
    pl: 'Retro: 4L',
    en: 'Retro: 4L',
    dpl: 'Co się podobało, nauka, braki i życzenia',
    den: 'Liked, learned, lacked, longed for',
    make: (L) =>
      mk([
        ...guide(0, 0, 340, 1190, L('Jak prowadzić 4L', 'How to run 4L'), [
          L('1. 5 min: każda osoba dopisuje karteczki w ciszy.', '1. 5 min: everyone writes notes in silence.'),
          L(
            '2. 15 min: krótki przegląd i łączenie powtarzających się wątków.',
            '2. 15 min: quick walk-through and clustering themes.',
          ),
          L('3. 3 min: głosowanie na najważniejsze tematy.', '3. 3 min: vote on the most important themes.'),
          L(
            '4. 7 min: zamiana 2–3 tematów na karty działań po prawej.',
            '4. 7 min: turn 2–3 themes into action cards on the right.',
          ),
        ]),
        ...colFrame(
          380,
          0,
          660,
          560,
          L('Podobało się (Liked)', 'Liked'),
          L('Co zadziałało świetnie i dało energię?', 'What went great and gave energy?'),
          'green',
          3,
        ),
        ...colFrame(
          1080,
          0,
          660,
          560,
          L('Nauka (Learned)', 'Learned'),
          L('Czego nowego zespół się dowiedział?', 'What new insight did the team gain?'),
          'blue',
          3,
        ),
        ...colFrame(
          380,
          630,
          660,
          560,
          L('Zabrakło (Lacked)', 'Lacked'),
          L('Jakich informacji, narzędzi lub decyzji brakowało?', 'What info, tools or decisions were missing?'),
          'orange',
          3,
        ),
        ...colFrame(
          1080,
          630,
          660,
          560,
          L('Przydałoby się (Longed for)', 'Longed for'),
          L('Co chcemy mieć w przyszłości?', 'What do we wish we had next time?'),
          'violet',
          3,
        ),
        F(1780, 0, 420, 1190, L('Działania', 'Actions')),
        T(
          1804,
          20,
          L(
            'Wybierzcie 2–3 zmiany do sprawdzenia przed kolejnym retro.',
            'Pick 2–3 changes to try before the next retro.',
          ),
          17,
          372,
          { tc: 'gray' },
        ),
        C(1804, 104, 372, L('Działanie 1', 'Action 1'), {
          desc: L('Konkretny krok i osoba odpowiedzialna.', 'Concrete step and owner.'),
          who: L('Imię', 'Name'),
          due: L('Termin', 'Date'),
        }),
        C(1804, 290, 372, L('Działanie 2', 'Action 2'), {
          desc: L('Konkretny krok i osoba odpowiedzialna.', 'Concrete step and owner.'),
          who: L('Imię', 'Name'),
          due: L('Termin', 'Date'),
        }),
      ]),
  },

  {
    id: 'lean-coffee',
    group: 'retro',
    pl: 'Lean Coffee',
    en: 'Lean Coffee',
    dpl: 'Tematy, głosowanie, rozmowa z timerem i działania',
    den: 'Topics, voting, timed talks and actions',
    make: (L) =>
      mk([
        ...guide(0, 0, 340, 820, L('Zasady Lean Coffee', 'Lean Coffee rules'), [
          L(
            '1. 3 min: każda osoba wpisuje 1–2 tematy do pierwszej kolumny.',
            '1. 3 min: everyone adds 1–2 topics to the first column.',
          ),
          L(
            '2. 2 min: po 2 głosy na osobę. Układamy tematy od najwyższego wyniku.',
            '2. 2 min: 2 votes per person. Sort topics by votes.',
          ),
          L(
            '3. 7 min na timerze: omawiamy jeden temat w środkowej kolumnie.',
            '3. 7 min on the timer: discuss one topic in the middle column.',
          ),
          L(
            '4. Głosowanie kciukiem: +3 min albo przejście do kolejnego tematu.',
            '4. Thumb vote: +3 min or move to the next topic.',
          ),
        ]),
        ...colFrame(
          380,
          0,
          540,
          820,
          L('Do omówienia', 'To discuss'),
          L('Jeden temat na karteczkę. Potem głosujemy i sortujemy.', 'One topic per note. Then vote and rank.'),
          'yellow',
          3,
        ),
        ...colFrame(
          960,
          0,
          420,
          820,
          L('Omawiamy teraz', 'Discussing now'),
          L('Tylko jeden temat naraz. Uruchom timer na 7 min.', 'One topic at a time. Start a 7-minute timer.'),
          'orange',
          1,
          240,
          150,
        ),
        Q(984, 300, 372, 'choice', L('Rozmawiamy dalej o tym temacie?', 'Do we go on with this topic?'), {
          opts: [L('Tak, jeszcze 3 minuty', 'Yes, 3 more minutes'), L('Nie, następny temat', 'No, next topic')],
        }),
        ...colFrame(
          1420,
          0,
          540,
          820,
          L('Omówione', 'Discussed'),
          L(
            'Przenieś temat po rozmowie i dopisz jedno zdanie wniosku.',
            'Move the note here and add a one-line takeaway.',
          ),
          'green',
          3,
        ),
        F(2000, 0, 420, 820, L('Działania i decyzje', 'Actions & decisions')),
        T(
          2024,
          20,
          L('Zapisuj decyzje i zadania w trakcie rozmowy.', 'Capture decisions and next steps as they emerge.'),
          17,
          372,
          { tc: 'gray' },
        ),
        C(2024, 104, 372, L('Ustalenie 1', 'Takeaway 1'), {
          desc: L('Co robimy po spotkaniu?', 'What happens after the meeting?'),
          who: L('Imię', 'Name'),
        }),
        C(2024, 280, 372, L('Ustalenie 2', 'Takeaway 2'), {
          desc: L('Kto sprawdzi temat dalej?', 'Who follows up?'),
          who: L('Imię', 'Name'),
        }),
      ]),
  },

  {
    id: 'world-cafe',
    group: 'start',
    pl: 'World Café',
    en: 'World Café',
    dpl: 'Rozmowy przy stolikach, rotacja i wspólne wnioski',
    den: 'Small-table rounds, rotation and harvest',
    make: (L) =>
      mk([
        ...guide(0, 0, 360, 1010, L('Jak prowadzić World Café', 'How to run World Café'), [
          L('1. Podzielcie grupę na 4 stoliki po 2–4 osoby.', '1. Split the group across 4 tables of 2–4 people.'),
          L(
            '2. 3 rundy po 12–15 min. Jedna osoba zostaje przy stoliku, reszta zmienia stolik.',
            '2. 3 rounds of 12–15 min. One person stays to brief newcomers; others rotate.',
          ),
          L(
            '3. Kolejne grupy dopisują nowe myśli i łączą je z poprzednimi.',
            '3. Next groups build on earlier notes and connect ideas.',
          ),
          L(
            '4. 10 min: każdy stolik przenosi 2–3 kluczowe wnioski do ostatniej ramki.',
            '4. 10 min: each table moves 2–3 key insights to the harvest frame.',
          ),
        ]),
        ...(
          [
            [
              L('Stolik 1', 'Table 1'),
              L('Pytanie 1: co dziś działa najlepiej?', 'Question 1: what works best today?'),
              'yellow',
            ],
            [
              L('Stolik 2', 'Table 2'),
              L('Pytanie 2: gdzie tracimy najwięcej energii?', 'Question 2: where do we lose the most energy?'),
              'blue',
            ],
            [
              L('Stolik 3', 'Table 3'),
              L('Pytanie 3: co warto sprawdzić w małej skali?', 'Question 3: what is worth testing small?'),
              'green',
            ],
            [
              L('Stolik 4', 'Table 4'),
              L('Pytanie 4: czego potrzebujemy od innych?', 'Question 4: what do we need from others?'),
              'violet',
            ],
          ] as [string, string, string][]
        ).flatMap(([t, q, c], i) => {
          const x = 400 + (i % 2) * 680,
            y = Math.floor(i / 2) * 540;
          return [
            F(x, y, 640, 470, t),
            T(x + 24, y + 20, q, 15, 420, { tc: 'gray' }),
            SH(x + 464, y + 20, 152, 42, L('Osoba stała', 'Table host'), 'pill', 'gray', { stroke: 'gray', sw: 1.5 }),
            ...gridS(x + 24, y + 112, 3, c, 150, 150, 20, 3),
          ];
        }),
        F(1760, 0, 440, 1010, L('Wspólne wnioski', 'Collective harvest')),
        T(
          1784,
          20,
          L(
            'Najważniejsze wzorce ze wszystkich stolików i pierwsze kroki.',
            'Strongest patterns across all tables and next steps.',
          ),
          17,
          392,
          { tc: 'gray' },
        ),
        S(1784, 104, L('Wspólny wniosek 1', 'Shared insight 1'), 'yellow', 392, 110),
        S(1784, 232, L('Wspólny wniosek 2', 'Shared insight 2'), 'teal', 392, 110),
        C(1784, 380, 392, L('Pierwszy krok', 'First step'), {
          desc: L('Co zmienimy na podstawie rozmów?', 'What will we act on first?'),
          who: L('Imię', 'Name'),
          due: L('Termin', 'Date'),
        }),
        C(1784, 564, 392, L('Drugi krok', 'Second step'), {
          desc: L('Jak wrócimy do tematu?', 'How will we follow up?'),
          who: L('Imię', 'Name'),
          due: L('Termin', 'Date'),
        }),
      ]),
  },

  {
    id: 'team-charter',
    group: 'start',
    pl: 'Umowa zespołowa',
    en: 'Team working agreement',
    dpl: 'Wartości, komunikacja, decyzje, jakość i zasady',
    den: 'Values, communication, decisions, norms and review',
    make: (L) =>
      mk([
        ...colFrame(
          0,
          0,
          540,
          460,
          L('Cel i wartości', 'Purpose & values'),
          L('Po co istniejemy jako zespół i co jest dla nas ważne?', 'Why does this team exist and what matters most?'),
          'blue',
          3,
        ),
        ...colFrame(
          580,
          0,
          540,
          460,
          L('Komunikacja i spotkania', 'Communication & meetings'),
          L(
            'Jakie kanały, godziny pracy, czas odpowiedzi i zasady spotkań?',
            'Which channels, core hours, response times and meeting habits?',
          ),
          'teal',
          3,
        ),
        ...colFrame(
          1160,
          0,
          540,
          460,
          L('Decyzje i spory', 'Decisions & disagreements'),
          L(
            'Jak podejmujemy decyzje i jak rozwiązujemy różnicę zdań?',
            'How do we decide and handle disagreement constructively?',
          ),
          'violet',
          3,
        ),
        ...colFrame(
          0,
          530,
          540,
          460,
          L('Praca w toku i jakość', 'Working norms & quality'),
          L(
            'Jak dbamy o kod, recenzje, prośby o pomoc i skupienie?',
            'How do we handle reviews, asking for help and focus time?',
          ),
          'green',
          3,
        ),
        ...colFrame(
          580,
          530,
          540,
          460,
          L('Czego unikamy', 'What we avoid'),
          L('Jakich zachowań i nawyków nie chcemy w zespole?', 'Which habits or behaviours do we leave behind?'),
          'coral',
          3,
        ),
        F(1160, 530, 540, 460, L('Przegląd umowy', 'Review cadence')),
        T(
          1184,
          550,
          L(
            'Umowa żyje razem z zespołem. Ustalcie, kiedy ją odświeżacie.',
            'The agreement evolves with the team. Set when to revisit it.',
          ),
          17,
          492,
          { tc: 'gray' },
        ),
        C(1184, 634, 492, L('Kiedy robimy przegląd?', 'When do we review it?'), {
          desc: L('Np. co kwartał i gdy dołącza nowa osoba.', 'E.g. every quarter and when someone new joins.'),
          due: L('Data', 'Date'),
        }),
        C(1184, 804, 492, L('Jak zgłaszamy poprawki?', 'How do we propose edits?'), {
          desc: L('Każda osoba może zaproponować zmianę na retro.', 'Anyone can suggest an update at retro.'),
        }),
      ]),
  },

  {
    id: 'persona',
    group: 'research',
    pl: 'Persona',
    en: 'User persona',
    dpl: 'Profil odbiorcy, cele, przeszkody i kontekst pracy',
    den: 'Profile, goals, pain points and context',
    make: (L) =>
      mk([
        F(0, 0, 440, 890, L('Profil', 'Profile')),
        SH(24, 24, 88, 88, 'AK', 'ellipse', 'teal', { stroke: 'teal', sw: 2 }),
        T(132, 28, L('Anna Kowalska (przykład)\nKierowniczka sklepu', 'Alex Taylor (example)\nStore lead'), 18, 284, {
          bold: true,
        }),
        SH(
          24,
          136,
          392,
          116,
          L(
            '„Potrzebuję szybko sprawdzić stan zapasów bez dzwonienia do magazynu.”',
            '"I need to check stock fast without calling the warehouse."',
          ),
          'bubble',
          'yellow',
          { stroke: 'orange', sw: 1.5 },
        ),
        TB(
          24,
          278,
          392,
          [
            [L('Cecha', 'Attribute'), L('Opis', 'Details')],
            [L('Kontekst', 'Context'), ''],
            [L('Doświadczenie', 'Experience'), ''],
            [L('Narzędzia', 'Tools'), ''],
            [L('Częstotliwość', 'Frequency'), ''],
            [L('Ograniczenia', 'Constraints'), ''],
          ],
          [1.2, 1.8],
        ),
        T(
          24,
          620,
          L(
            'Oprzyj profil na wywiadach i obserwacjach, nie na domysłach.',
            'Base this profile on interviews and evidence, not guesses.',
          ),
          17,
          392,
          { tc: 'gray' },
        ),
        ...colFrame(
          480,
          0,
          560,
          410,
          L('Cele i potrzeby', 'Goals & needs'),
          L(
            'Co ta osoba chce osiągnąć i po czym poznaje sukces?',
            'What are they trying to achieve and what counts as success?',
          ),
          'green',
          3,
        ),
        ...colFrame(
          1080,
          0,
          560,
          410,
          L('Przeszkody i frustracje', 'Pain points'),
          L(
            'Co dziś spowalnia, irytuje albo zmusza do obejść?',
            'What slows them down, frustrates them or causes workarounds?',
          ),
          'coral',
          3,
        ),
        ...colFrame(
          480,
          480,
          560,
          410,
          L('Typowy przebieg pracy', 'Typical workflow'),
          L('Jakie kroki powtarzają się każdego dnia lub tygodnia?', 'Which steps repeat every day or week?'),
          'blue',
          3,
        ),
        ...colFrame(
          1080,
          480,
          560,
          410,
          L('Co decyduje o wyborze', 'Decision drivers'),
          L(
            'Co przekonuje do zmiany narzędzia lub sposobu pracy?',
            'What convinces them to adopt a new way of working?',
          ),
          'yellow',
          3,
        ),
      ]),
  },

  {
    id: 'customer-interviews',
    group: 'research',
    pl: 'Wywiady z odbiorcami',
    en: 'User interviews',
    dpl: 'Scenariusz rozmowy, notatki z wywiadów i wzorce',
    den: 'Interview guide, session notes and patterns',
    make: (L) =>
      mk([
        ...guide(0, 0, 380, 860, L('Plan wywiadu', 'Interview guide'), [
          L(
            'Pytaj o ostatnie prawdziwe zdarzenia, nie o obietnice na przyszłość.',
            'Ask about recent real events, not future promises.',
          ),
          L('1. Kiedy ostatnio pojawiła się ta sytuacja?', '1. When did this last happen?'),
          L('2. Opowiedz krok po kroku, co było dalej.', '2. Walk through what happened step by step.'),
          L('3. Co było w tym najtrudniejsze?', '3. What was the hardest part?'),
          L('4. Jak radzisz sobie z tym dzisiaj?', '4. How do you handle it today?'),
          L(
            'Kolory: żółty = fakt/cytat, koralowy = przeszkoda, zielony = niespodzianka.',
            'Colours: yellow = fact/quote, coral = pain, green = surprise.',
          ),
        ]),
        ...[1, 2, 3].flatMap((n, i) => {
          const x = 420 + i * 500;
          return [
            F(x, 0, 460, 860, `${L('Wywiad', 'Interview')} ${n}`),
            T(
              x + 24,
              20,
              L('Data, kontekst i krótkie cytaty z rozmowy.', 'Date, context and short verbatim notes.'),
              17,
              412,
              { tc: 'gray' },
            ),
            S(x + 24, 104, L('Fakt lub cytat', 'Fact or quote'), 'yellow', 196, 120),
            S(x + 240, 104, L('Przeszkoda', 'Pain point'), 'coral', 196, 120),
            S(x + 24, 244, L('Obejście / pomysł', 'Workaround / surprise'), 'green', 196, 120),
          ];
        }),
        F(1920, 0, 480, 860, L('Wzorce i wnioski', 'Patterns & insights')),
        T(
          1944,
          20,
          L(
            'Szukaj tematów, które powtarzają się w 2–3 rozmowach.',
            'Look for themes that repeat across 2–3 sessions.',
          ),
          17,
          432,
          { tc: 'gray' },
        ),
        S(1944, 104, L('Powtarzający się wzorzec', 'Repeating pattern'), 'blue', 206, 120),
        S(2170, 104, L('Otwarte pytanie', 'Open question'), 'violet', 206, 120),
        C(1944, 260, 432, L('Hipoteza do sprawdzenia', 'Hypothesis to test'), {
          desc: L('Jaki wniosek przekładamy na eksperyment?', 'Which insight turns into an experiment?'),
          who: L('Imię', 'Name'),
        }),
        C(1944, 444, 432, L('Kolejna runda rozmów', 'Next interviews'), {
          desc: L('Z kim jeszcze warto porozmawiać?', 'Who else should we talk to?'),
          due: L('Termin', 'Date'),
        }),
      ]),
  },

  {
    id: 'how-might-we',
    group: 'ideas',
    pl: 'Jak moglibyśmy (HMW)',
    en: 'How Might We',
    dpl: 'Od problemów do otwartych pytań i wybranych kierunków',
    den: 'From pain points to open questions and directions',
    make: (L) =>
      mk([
        ...colFrame(
          0,
          0,
          540,
          820,
          L('1. Obserwacje i problemy', '1. Observations & pains'),
          L('Co zobaczyliśmy w danych, wywiadach lub zgłoszeniach?', 'What did we see in data, interviews or support?'),
          'coral',
          3,
        ),
        F(580, 0, 560, 820, L('2. Pytania „Jak moglibyśmy…?”', '2. "How might we…?" questions')),
        T(
          604,
          20,
          L(
            'Zamień problem na pytanie. Nie za wąskie, nie za szerokie.',
            'Turn each pain into a question. Not too narrow, not too broad.',
          ),
          17,
          512,
          { tc: 'gray' },
        ),
        S(604, 104, L('Jak moglibyśmy…?', 'How might we…?'), 'yellow', 246, 120),
        S(870, 104, '', 'yellow', 246, 120),
        S(604, 242, '', 'yellow', 246, 120),
        S(870, 242, '', 'yellow', 246, 120),
        ...colFrame(
          1180,
          0,
          540,
          820,
          L('3. Tematy i głosowanie', '3. Themes & voting'),
          L(
            'Połącz podobne pytania w grupy i zagłosuj (3 głosy na osobę).',
            'Cluster similar questions and dot vote (3 votes each).',
          ),
          'blue',
          3,
        ),
        F(1760, 0, 440, 820, L('4. Wybrane kierunki', '4. Chosen directions')),
        T(
          1784,
          20,
          L(
            '2–3 pytania z największą liczbą głosów idą do generowania pomysłów.',
            'Top 2–3 voted questions move into ideation.',
          ),
          17,
          392,
          { tc: 'gray' },
        ),
        C(1784, 104, 392, L('Kierunek 1', 'Direction 1'), {
          desc: L('Wpisz wybrane pytanie HMW.', 'Paste the chosen HMW question.'),
        }),
        C(1784, 276, 392, L('Kierunek 2', 'Direction 2'), {
          desc: L('Wpisz wybrane pytanie HMW.', 'Paste the chosen HMW question.'),
        }),
        C(1784, 448, 392, L('Kierunek 3', 'Direction 3'), {
          desc: L('Wpisz wybrane pytanie HMW.', 'Paste the chosen HMW question.'),
        }),
      ]),
  },

  {
    id: 'crazy-8s',
    group: 'ideas',
    pl: 'Crazy 8s',
    en: 'Crazy 8s',
    dpl: '8 szybkich szkiców w 8 minut i wybór najlepszych',
    den: '8 quick sketches in 8 minutes and top picks',
    make: (L) =>
      mk([
        ...guide(0, 0, 360, 860, L('Zasady Crazy 8s', 'Crazy 8s rules'), [
          L('1. Wybierzcie jeden problem lub pytanie HMW.', '1. Pick one clear problem or HMW question.'),
          L('2. 8 minut na timerze: 1 minuta na każdy szkic.', '2. 8 minutes on the timer: 1 minute per box.'),
          L(
            '3. Liczy się różnorodność, nie ładny rysunek. Użyj pisaka (P), kształtów (S) albo karteczek (N).',
            '3. Quantity beats polish. Use pen (P), shapes (S) or notes (N).',
          ),
          L(
            '4. Po 8 minutach: krótkie omówienie (1 min na osobę) i 3 głosy na najlepsze fragmenty.',
            '4. After 8 minutes: 1-min share each, then 3 dot votes on the best bits.',
          ),
        ]),
        ...Array.from({ length: 8 }, (_, i) => {
          const x = 400 + (i % 4) * 400,
            y = Math.floor(i / 4) * 465;
          return [F(x, y, 360, 395, `${L('Szkic', 'Sketch')} ${i + 1}`), S(x + 24, y + 24, '', 'yellow', 120, 100)];
        }).flat(),
        F(2000, 0, 420, 860, L('Wybrane pomysły', 'Top ideas')),
        T(
          2024,
          20,
          L('Zapisz 2–3 elementy, które zebrały najwięcej głosów.', 'Capture the 2–3 strongest elements after voting.'),
          17,
          372,
          { tc: 'gray' },
        ),
        C(2024, 104, 372, L('Pomysł 1', 'Idea 1'), {
          desc: L('Co łączymy do prototypu?', 'What goes into the prototype?'),
        }),
        C(2024, 276, 372, L('Pomysł 2', 'Idea 2'), {
          desc: L('Jaki detal warto sprawdzić?', 'Which detail is worth testing?'),
        }),
        C(2024, 448, 372, L('Pomysł 3', 'Idea 3'), {
          desc: L('Co odrzucamy, ale zapamiętujemy?', 'What do we park for later?'),
        }),
      ]),
  },

  {
    id: 'kano',
    group: 'product',
    pl: 'Model Kano',
    en: 'Kano model',
    dpl: 'Wykres i pięć kategorii funkcji do klasyfikacji',
    den: 'Curve chart and five feature categories',
    make: (L) =>
      mk([
        F(0, 0, 920, 680, L('Zadowolenie a poziom spełnienia', 'Satisfaction against fulfilment')),
        T(
          32,
          24,
          L(
            'Kategorie to hipotezy. Zweryfikuj je ankietą (pytanie wprost i odwrotne).',
            'Categories are hypotheses. Validate with functional and dysfunctional questions.',
          ),
          14,
          400,
          { tc: 'gray' },
        ),
        LN({ x: 40, y: 350 }, { x: 880, y: 350 }, { stroke: 'gray', sw: 2, a1: 'triangle' }),
        LN({ x: 460, y: 640 }, { x: 460, y: 34 }, { stroke: 'gray', sw: 2, a1: 'triangle' }),
        T(660, 322, L('potrzeba spełniona', 'need fulfilled'), 15, 220, { tc: 'gray', align: 'right' }),
        T(44, 360, L('potrzeba niespełniona', 'need not fulfilled'), 17, 220, { tc: 'gray' }),
        T(474, 34, L('zadowolenie', 'satisfied'), 17, 180, { tc: 'gray' }),
        T(474, 616, L('niezadowolenie', 'dissatisfied'), 17, 180, { tc: 'gray' }),
        LN({ x: 100, y: 600 }, { x: 820, y: 100 }, { stroke: 'blue', sw: 4, a1: 'triangle' }),
        {
          t: 'draw',
          x: 110,
          y: 70,
          w: 560,
          h: 255,
          stroke: 'green',
          sw: 4,
          pts: [0, 255, 140, 248, 260, 232, 355, 196, 435, 134, 500, 62, 560, 0],
        },
        {
          t: 'draw',
          x: 240,
          y: 375,
          w: 580,
          h: 240,
          stroke: 'red',
          sw: 4,
          pts: [0, 240, 70, 178, 155, 114, 250, 62, 355, 26, 470, 8, 580, 0],
        },
        T(230, 108, L('zachwycające', 'attractive'), 17, 190, { tc: 'green', bold: true, align: 'right' }),
        T(690, 224, L('liniowe', 'performance'), 17, 180, { tc: 'blue', bold: true }),
        T(570, 480, L('podstawowe', 'must-be'), 17, 180, { tc: 'red', bold: true }),
        ...(
          [
            [
              L('Podstawowe', 'Must-be'),
              L(
                'Bez nich nikt nie zacznie. Same w sobie nie cieszą.',
                'Nobody starts without them. Nobody cheers for them.',
              ),
              'coral',
            ],
            [
              L('Liniowe', 'Performance'),
              L('Im lepiej działają, tym większe zadowolenie.', 'The better they work, the happier people get.'),
              'blue',
            ],
            [
              L('Zachwycające', 'Attractive'),
              L('Nikt o nie nie prosił, a robią dużą różnicę.', 'Nobody asked for them, yet they delight.'),
              'green',
            ],
            [
              L('Obojętne', 'Indifferent'),
              L('Nikt nie zauważy. Świadomie pomijamy.', 'Nobody notices. We leave these out.'),
              'gray',
            ],
            [
              L('Odwrotne', 'Reverse'),
              L('Ich obecność przeszkadza. Nie dodajemy.', 'Having them annoys people. Do not add.'),
              'orange',
            ],
          ] as [string, string, string][]
        ).flatMap(([t, h, c], i) => colFrame(960 + i * 440, 0, 400, 680, t, h, c, 2, 160, 140)),
      ]),
  },

  {
    id: 'story-map',
    group: 'product',
    pl: 'Story map',
    en: 'Story map',
    dpl: 'Aktywności i kroki u góry, wydania poniżej',
    den: 'Activities and tasks on top, releases below',
    make: (L) => {
      const acts = [
        L('Odkrycie', 'Discover'),
        L('Wybór', 'Choose'),
        L('Zakup', 'Buy'),
        L('Odbiór', 'Receive'),
        L('Powrót', 'Return'),
      ];
      const tasks = [
        L('Szuka oferty', 'Searches'),
        L('Porównuje opcje', 'Compares'),
        L('Płaci za koszyk', 'Pays'),
        L('Odbiera paczkę', 'Receives'),
        L('Ocenia i wraca', 'Reviews'),
      ];
      const actIds = acts.map(() => newId());
      return mk([
        F(0, 0, 1360, 380, L('Szkielet: aktywności i kroki użytkownika', 'Backbone: activities & user tasks')),
        T(
          32,
          20,
          L(
            'U góry główne etapy od lewej do prawej, niżej konkretne zadania użytkownika.',
            'Main stages left to right on top, detailed user tasks below.',
          ),
          17,
          1296,
          { tc: 'gray' },
        ),
        ...acts.map((a, i) => S(32 + i * 264, 76, a, 'teal', 240, 90, { id: actIds[i] })),
        ...actIds
          .slice(0, -1)
          .map((id, i) => LN({ id, side: 'right' }, { id: actIds[i + 1], side: 'left' }, { stroke: 'gray', sw: 2 })),
        ...tasks.map((s, i) => S(32 + i * 264, 204, s, 'blue', 240, 120)),
        ...(
          [
            [
              L('Wydanie 1 (MVP)', 'Release 1 (MVP)'),
              L(
                'Najmniejszy zestaw, który zamyka całą ścieżkę od początku do końca.',
                'Smallest end-to-end slice that delivers real value.',
              ),
              'yellow',
              true,
            ],
            [
              L('Wydanie 2', 'Release 2'),
              L('Usprawnienia i ważne warianty dla szerszej grupy.', 'Improvements and key variations for wider use.'),
              'yellow',
              true,
            ],
            [
              L('Wydanie 3 (później)', 'Release 3 (later)'),
              L('Pomysły na później. Nie blokują pierwszych wydań.', 'Later enhancements. Keep out of early releases.'),
              'gray',
              false,
            ],
          ] as [string, string, string, boolean][]
        ).flatMap(([t, h, c, fill], r) => {
          const y = 450 + r * 440;
          return [
            F(0, y, 1360, 370, t),
            T(32, y + 20, h, 15, 1296, { tc: 'gray' }),
            ...(fill ? tasks.map((_, i) => S(32 + i * 264, y + 84, '', c, 240, 110)) : []),
          ];
        }),
      ]);
    },
  },

  {
    id: 'impact-map',
    group: 'product',
    pl: 'Impact mapping',
    en: 'Impact map',
    dpl: 'Cel, aktorzy, zmiana zachowania i rozwiązania',
    den: 'Goal, actors, impacts and deliverables',
    make: (L) => {
      const g = newId(),
        a1 = newId(),
        a2 = newId(),
        i1 = newId(),
        i2 = newId(),
        i3 = newId(),
        i4 = newId(),
        d1 = newId(),
        d2 = newId(),
        d3 = newId(),
        d4 = newId();
      return mk([
        F(0, 0, 360, 820, L('1. Cel (Po co?)', '1. Goal (Why?)')),
        T(24, 20, L('Jaki mierzalny wynik chcemy osiągnąć?', 'What measurable outcome do we want?'), 17, 312, {
          tc: 'gray',
        }),
        SH(
          40,
          340,
          280,
          120,
          L('Cel: np. +20% aktywnych zespołów', 'Goal: e.g. +20% active teams'),
          'round',
          'orange',
          { id: g, stroke: 'orange' },
        ),
        F(410, 0, 360, 820, L('2. Aktorzy (Kto?)', '2. Actors (Who?)')),
        T(
          434,
          20,
          L('Kto może pomóc osiągnąć cel albo go zablokować?', 'Who can help reach the goal or get in the way?'),
          17,
          312,
          { tc: 'gray' },
        ),
        SH(450, 190, 280, 100, L('Aktor 1', 'Actor 1'), 'round', 'yellow', { id: a1, stroke: 'orange' }),
        SH(450, 530, 280, 100, L('Aktor 2', 'Actor 2'), 'round', 'yellow', { id: a2, stroke: 'orange' }),
        F(820, 0, 380, 820, L('3. Wpływ (Jak?)', '3. Impacts (How?)')),
        T(844, 20, L('Jak powinno się zmienić zachowanie aktora?', 'How should the actor behaviour change?'), 17, 332, {
          tc: 'gray',
        }),
        SH(860, 120, 300, 96, L('Zmiana zachowania 1.1', 'Behaviour change 1.1'), 'round', 'blue', {
          id: i1,
          stroke: 'blue',
        }),
        SH(860, 276, 300, 96, L('Zmiana zachowania 1.2', 'Behaviour change 1.2'), 'round', 'blue', {
          id: i2,
          stroke: 'blue',
        }),
        SH(860, 460, 300, 96, L('Zmiana zachowania 2.1', 'Behaviour change 2.1'), 'round', 'blue', {
          id: i3,
          stroke: 'blue',
        }),
        SH(860, 616, 300, 96, L('Zmiana zachowania 2.2', 'Behaviour change 2.2'), 'round', 'blue', {
          id: i4,
          stroke: 'blue',
        }),
        F(1250, 0, 420, 820, L('4. Rozwiązania (Co?)', '4. Deliverables (What?)')),
        T(
          1274,
          20,
          L(
            'Co możemy zbudować lub zmienić, aby wywołać ten wpływ?',
            'What can we build or change to create this impact?',
          ),
          17,
          372,
          { tc: 'gray' },
        ),
        S(1290, 120, L('Pomysł / eksperyment 1', 'Idea / experiment 1'), 'green', 340, 96, { id: d1 }),
        S(1290, 276, L('Pomysł / eksperyment 2', 'Idea / experiment 2'), 'green', 340, 96, { id: d2 }),
        S(1290, 460, L('Pomysł / eksperyment 3', 'Idea / experiment 3'), 'green', 340, 96, { id: d3 }),
        S(1290, 616, L('Pomysł / eksperyment 4', 'Idea / experiment 4'), 'green', 340, 96, { id: d4 }),
        ...(
          [
            [g, a1],
            [g, a2],
            [a1, i1],
            [a1, i2],
            [a2, i3],
            [a2, i4],
            [i1, d1],
            [i2, d2],
            [i3, d3],
            [i4, d4],
          ] as [string, string][]
        ).map(([from, to]) =>
          LN({ id: from, side: 'right' }, { id: to, side: 'left' }, { ls: 'curve', stroke: 'gray', sw: 2 }),
        ),
      ]);
    },
  },

  {
    id: 'moscow',
    group: 'product',
    pl: 'Priorytety MoSCoW',
    en: 'MoSCoW prioritisation',
    dpl: 'Musi być, powinno być, może być i nie tym razem',
    den: 'Must, should, could and won’t have',
    make: (L) =>
      mk([
        ...guide(0, 0, 340, 820, L('Zasady MoSCoW', 'MoSCoW rules'), [
          L('1. Zbierzcie wszystkie wymagania na karteczkach.', '1. Put all candidate items on sticky notes.'),
          L(
            '2. „Musi być” nie powinno przekraczać 60% czasu zespołu.',
            '2. "Must have" should stay below 60% of team capacity.',
          ),
          L(
            '3. „Nie tym razem” to świadoma decyzja, a nie kosz na pomysły.',
            '3. "Won’t have" is a clear choice, not a bin for ideas.',
          ),
        ]),
        ...colFrame(
          380,
          0,
          460,
          820,
          L('Musi być (Must)', 'Must have'),
          L(
            'Bez tego wydanie traci sens. Cel: maks. 60% wysiłku.',
            'Without these the release fails. Aim for max 60% effort.',
          ),
          'coral',
          3,
          194,
          130,
        ),
        ...colFrame(
          880,
          0,
          460,
          820,
          L('Powinno być (Should)', 'Should have'),
          L(
            'Ważne, ale da się dostarczyć bez nich lub z obejściem.',
            'Important, though a temporary workaround exists.',
          ),
          'orange',
          3,
          194,
          130,
        ),
        ...colFrame(
          1380,
          0,
          460,
          820,
          L('Może być (Could)', 'Could have'),
          L('Warto dodać, jeśli zostanie czas i spokój.', 'Nice to include if time and capacity allow.'),
          'blue',
          3,
          194,
          130,
        ),
        ...colFrame(
          1880,
          0,
          460,
          820,
          L('Nie tym razem (Won’t)', 'Won’t have this time'),
          L('Świadomie poza zakresem tego etapu. Wracamy później.', 'Explicitly out of scope for now. Revisit later.'),
          'gray',
          3,
          194,
          130,
        ),
      ]),
  },

  {
    id: 'experiment-card',
    group: 'product',
    pl: 'Karta hipotezy i eksperymentu',
    en: 'Hypothesis & experiment card',
    dpl: 'Założenie, najmniejszy test, miara sukcesu i wynik',
    den: 'Assumption, smallest test, success metric and result',
    make: (L) =>
      mk([
        F(0, 0, 680, 880, L('Karta hipotezy i testu', 'Hypothesis & test card')),
        T(
          24,
          20,
          L(
            'Zapisz próg sukcesu, zanim zaczniesz test, żeby uniknąć naciągania wyników.',
            'Set the success threshold before running the test to avoid hindsight bias.',
          ),
          17,
          632,
          { tc: 'gray' },
        ),
        ...(
          [
            [
              L('1. Założenie', '1. Assumption'),
              L(
                'Wierzymy, że dla [grupy] zmiana [X] przyniesie [efekt].',
                'We believe that for [group], changing [X] will produce [effect].',
              ),
              'blue',
              'yellow',
            ],
            [
              L('2. Eksperyment', '2. Experiment'),
              L(
                'Najmniejszy test możliwy w 1–2 tygodnie. Co dokładnie zrobimy?',
                'Smallest test possible in 1–2 weeks. What will we do?',
              ),
              'teal',
              'yellow',
            ],
            [
              L('3. Miara sukcesu', '3. Success metric'),
              L(
                'Co zmierzymy i jaki wynik uznamy za potwierdzenie?',
                'What will we measure and what threshold confirms it?',
              ),
              'violet',
              'green',
            ],
            [
              L('4. Wynik i decyzja', '4. Result & decision'),
              L('Co wyszło? Wdrażamy, zmieniamy podejście czy zamykamy?', 'What happened? Scale, adjust or stop?'),
              'orange',
              'coral',
            ],
          ] as [string, string, string, string][]
        ).flatMap(([lbl, prompt, sc, nc], i) => {
          const y = 96 + i * 182;
          return [SH(24, y, 220, 156, lbl, 'round', sc, { stroke: 'ink', sw: 1.5 }), S(264, y, prompt, nc, 392, 156)];
        }),
        F(720, 0, 960, 880, L('Rejestr eksperymentów', 'Experiment log')),
        T(
          744,
          20,
          L(
            'Porównaj aktywne testy i przesuwaj karty w miarę postępu.',
            'Track active experiments and update cards as results come in.',
          ),
          17,
          912,
          { tc: 'gray' },
        ),
        TB(
          744,
          96,
          912,
          [
            [
              L('Hipoteza', 'Hypothesis'),
              L('Test', 'Test'),
              L('Miara', 'Metric'),
              L('Termin', 'Due'),
              L('Wynik', 'Result'),
            ],
            ['', '', '', '', ''],
            ['', '', '', '', ''],
            ['', '', '', '', ''],
          ],
          [2.4, 2, 1.4, 1, 1.2],
        ),
        C(744, 340, 290, L('Eksperyment 1', 'Experiment 1'), {
          desc: L('Krótki opis testu i próg sukcesu.', 'Short test summary and threshold.'),
          tags: [L('plan', 'planned')],
          status: 'todo',
        }),
        C(1054, 340, 290, L('Eksperyment 2', 'Experiment 2'), {
          desc: L('Zbieramy dane do piątku.', 'Collecting data until Friday.'),
          tags: [L('w toku', 'running')],
          status: 'doing',
        }),
        C(1364, 340, 290, L('Eksperyment 3', 'Experiment 3'), {
          desc: L('Wynik zapisany, decyzja podjęta.', 'Outcome recorded, decision made.'),
          tags: [L('wniosek', 'learned')],
          status: 'done',
        }),
      ]),
  },

  {
    id: 'five-whys',
    group: 'analysis',
    pl: 'Pięć razy dlaczego',
    en: 'Five Whys',
    dpl: 'Od objawu do przyczyny źródłowej i działań',
    den: 'From symptom to root cause and countermeasures',
    make: (L) => {
      const qIds = [0, 1, 2, 3, 4].map(() => newId());
      const aIds = [0, 1, 2, 3, 4].map(() => newId());
      const cols = ['yellow', 'yellow', 'orange', 'orange', 'coral'];
      return mk([
        F(0, 0, 1460, 230, L('Problem', 'Problem statement')),
        T(
          24,
          20,
          L(
            'Opisz konkretny fakt, nie ocenę ani winę. Zostań przy obserwowalnym objawie.',
            'Describe a concrete fact, not blame. Stay with the observable symptom.',
          ),
          17,
          1412,
          { tc: 'gray' },
        ),
        S(24, 72, L('Co dokładnie się wydarzyło?', 'What exactly happened?'), 'coral', 520, 120),
        S(576, 72, L('Kiedy, gdzie i kogo to dotknęło?', 'When, where and who was affected?'), 'orange', 440, 120),
        F(0, 300, 1460, 450, L('Łańcuch 5 × Dlaczego', '5 Whys chain')),
        T(
          24,
          316,
          L(
            'Każda odpowiedź opiera się na faktach. Jeśli gałęzie się rozchodzą, dopisz dodatkową karteczkę poniżej.',
            'Keep every answer fact-based. If causes branch, add another sticky below.',
          ),
          17,
          1412,
          { tc: 'gray' },
        ),
        ...[0, 1, 2, 3, 4].flatMap((i) => {
          const x = 28 + i * 288;
          return [
            SH(x, 376, 230, 96, `${i + 1}. ${L('Dlaczego?', 'Why?')}`, 'round', i === 4 ? 'coral' : 'blue', {
              id: qIds[i],
              stroke: 'ink',
              sw: 1.5,
            }),
            S(x, 524, i === 4 ? L('Przyczyna źródłowa', 'Root cause') : '', cols[i], 230, 180, { id: aIds[i] }),
            LN({ id: qIds[i], side: 'bottom' }, { id: aIds[i], side: 'top' }, { stroke: 'gray', sw: 2 }),
          ];
        }),
        ...[0, 1, 2, 3].map((i) =>
          LN({ id: qIds[i], side: 'right' }, { id: qIds[i + 1], side: 'left' }, { stroke: 'ink', sw: 2 }),
        ),
        F(0, 820, 1460, 280, L('Działania zapobiegawcze', 'Countermeasures')),
        T(
          24,
          838,
          L(
            'Jak zmienimy proces lub system, żeby problem nie wrócił?',
            'How do we change the system so this does not recur?',
          ),
          17,
          1412,
          { tc: 'gray' },
        ),
        C(28, 892, 448, L('Działanie 1', 'Countermeasure 1'), {
          desc: L('Zmiana w procesie lub narzędziu.', 'Process or system fix.'),
          who: L('Imię', 'Name'),
          due: L('Termin', 'Date'),
        }),
        C(506, 892, 448, L('Działanie 2', 'Countermeasure 2'), {
          desc: L('Sposób wczesnego wykrycia.', 'Early warning check.'),
          who: L('Imię', 'Name'),
          due: L('Termin', 'Date'),
        }),
        C(984, 892, 448, L('Sprawdzenie skuteczności', 'Verification'), {
          desc: L('Kiedy sprawdzimy, czy zmiana działa?', 'When do we verify it worked?'),
          who: L('Imię', 'Name'),
          due: L('Termin', 'Date'),
        }),
      ]);
    },
  },

  {
    id: 'ishikawa',
    group: 'analysis',
    pl: 'Diagram Ishikawy',
    en: 'Fishbone diagram',
    dpl: 'Przyczyny i skutek w sześciu kategoriach',
    den: 'Cause and effect across six categories',
    make: (L) => {
      const topCats: [string, string][] = [
        [L('Ludzie', 'People'), 'blue'],
        [L('Proces', 'Process'), 'green'],
        [L('Narzędzia', 'Tools'), 'violet'],
      ];
      const botCats: [string, string][] = [
        [L('Dane i materiały', 'Data & inputs'), 'orange'],
        [L('Pomiar', 'Measurement'), 'teal'],
        [L('Otoczenie', 'Environment'), 'pink'],
      ];
      return mk([
        F(0, 0, 1540, 880, L('Diagram Ishikawy (przyczyny i skutek)', 'Fishbone diagram (cause & effect)')),
        LN({ x: 60, y: 440 }, { x: 1256, y: 440 }, { stroke: 'ink', sw: 3, a1: 'triangle' }),
        SH(1268, 370, 240, 140, L('Skutek / Problem', 'Effect / Problem'), 'round', 'coral', { stroke: 'red', sw: 2 }),
        ...topCats.flatMap(([name, c], i) => {
          const x = 60 + i * 380;
          return [
            SH(x, 36, 220, 52, name, 'pill', c, { stroke: 'ink', sw: 1.5 }),
            LN({ x: x + 240, y: 62 }, { x: x + 300, y: 440 }, { stroke: 'gray', sw: 2, a1: 'none' }),
            S(x, 124, '', 'yellow', 210, 96),
            S(x, 248, '', 'yellow', 210, 96),
          ];
        }),
        ...botCats.flatMap(([name, c], i) => {
          const x = 60 + i * 380;
          return [
            SH(x, 792, 220, 52, name, 'pill', c, { stroke: 'ink', sw: 1.5 }),
            LN({ x: x + 240, y: 818 }, { x: x + 300, y: 440 }, { stroke: 'gray', sw: 2, a1: 'none' }),
            S(x, 512, '', 'yellow', 210, 96),
            S(x, 636, '', 'yellow', 210, 96),
          ];
        }),
        F(1580, 0, 420, 880, L('Najważniejsze przyczyny', 'Top root causes')),
        T(
          1604,
          20,
          L(
            'Zagłosujcie (3 głosy) na najbardziej prawdopodobne przyczyny i zaplanujcie ich sprawdzenie.',
            'Dot vote (3 votes each) on likely root causes and plan checks.',
          ),
          17,
          372,
          { tc: 'gray' },
        ),
        C(1604, 118, 372, L('Przyczyna 1 do sprawdzenia', 'Cause 1 to verify'), {
          desc: L('Jak potwierdzimy ją danymi?', 'How will we confirm with data?'),
          who: L('Imię', 'Name'),
        }),
        C(1604, 294, 372, L('Przyczyna 2 do sprawdzenia', 'Cause 2 to verify'), {
          desc: L('Jakie działanie ją usuwa?', 'What action removes it?'),
          who: L('Imię', 'Name'),
        }),
        C(1604, 470, 372, L('Przyczyna 3 do sprawdzenia', 'Cause 3 to verify'), {
          desc: L('Kto odpowiada za weryfikację?', 'Who owns verification?'),
          who: L('Imię', 'Name'),
        }),
      ]);
    },
  },

  {
    id: 'postmortem',
    group: 'analysis',
    pl: 'Postmortem bez winnych',
    en: 'Blameless postmortem',
    dpl: 'Sześć kroków analizy incydentu i naprawy systemu',
    den: 'Six steps to review an incident without blame',
    make: (L) =>
      mk([
        F(0, 0, 600, 460, L('1. Podsumowanie incydentu', '1. Incident summary')),
        T(
          24,
          20,
          L(
            'Zakładamy, że każda osoba działała w dobrej wierze na podstawie dostępnych wtedy informacji.',
            'Assume everyone acted in good faith with the information available at the time.',
          ),
          17,
          552,
          { tc: 'gray' },
        ),
        TB(
          24,
          108,
          552,
          [
            [L('Pole', 'Field'), L('Opis', 'Details')],
            [L('Data i czas', 'Date & time'), ''],
            [L('Czas trwania', 'Duration'), ''],
            [L('Wpływ', 'Impact'), ''],
            [L('Osoba prowadząca', 'Facilitator'), ''],
          ],
          [1.4, 2.2],
        ),
        F(640, 0, 600, 460, L('2. Oś czasu zdarzeń', '2. Incident timeline')),
        T(
          664,
          20,
          L(
            'Ułóżcie fakty w kolejności: godzina i co się stało.',
            'Place facts in order: timestamp and what happened.',
          ),
          17,
          552,
          { tc: 'gray' },
        ),
        S(664, 116, L('Wykrycie\nGG:MM', 'Detection\nHH:MM'), 'yellow', 168, 160),
        S(856, 116, L('Reakcja\nGG:MM', 'Mitigation\nHH:MM'), 'orange', 168, 160),
        S(1048, 116, L('Naprawa\nGG:MM', 'Recovery\nHH:MM'), 'green', 168, 160),
        LN({ x: 668, y: 380 }, { x: 1212, y: 380 }, { stroke: 'gray', sw: 3, a1: 'triangle', text: L('czas', 'time') }),
        ...colFrame(
          1280,
          0,
          600,
          460,
          L('3. Czynniki sprzyjające', '3. Contributing factors'),
          L(
            'Jakie luki w procesie, narzędziach lub monitoringu umożliwiły awarię?',
            'Which gaps in tools, process or alerts allowed this?',
          ),
          'orange',
          3,
          168,
          150,
        ),
        ...colFrame(
          0,
          530,
          600,
          460,
          L('4. Co zadziałało dobrze', '4. What went well'),
          L(
            'Co pomogło szybko wykryć, ograniczyć lub naprawić problem?',
            'What helped detect, contain or resolve it quickly?',
          ),
          'green',
          3,
          168,
          150,
        ),
        ...colFrame(
          640,
          530,
          600,
          460,
          L('5. Gdzie dopisało szczęście', '5. Where we got lucky'),
          L(
            'Co mogło pójść gorzej, gdyby warunki były inne?',
            'What could have been much worse under different conditions?',
          ),
          'violet',
          3,
          168,
          150,
        ),
        F(1280, 530, 600, 460, L('6. Działania naprawcze', '6. Follow-up actions')),
        T(
          1304,
          550,
          L(
            'Każde działanie ma osobę odpowiedzialną, priorytet i termin.',
            'Every action has an owner, priority and due date.',
          ),
          17,
          552,
          { tc: 'gray' },
        ),
        C(1304, 634, 552, L('Naprawa natychmiastowa', 'Immediate fix'), {
          desc: L('Usuwa ryzyko powtórki w najbliższych dniach.', 'Removes immediate recurrence risk.'),
          tags: ['P1'],
          who: L('Imię', 'Name'),
          due: L('Termin', 'Date'),
        }),
        C(1304, 804, 552, L('Usprawnienie systemowe', 'Systemic improvement'), {
          desc: L('Lepszy alert, automat lub zabezpieczenie.', 'Better alert, automation or guardrail.'),
          tags: ['P2'],
          who: L('Imię', 'Name'),
          due: L('Termin', 'Date'),
        }),
      ]),
  },

  {
    id: 'eisenhower',
    group: 'analysis',
    pl: 'Macierz Eisenhowera',
    en: 'Eisenhower matrix',
    dpl: 'Pilne i ważne: zrób, zaplanuj, przekaż, odrzuć',
    den: 'Urgent vs important: do, schedule, delegate, drop',
    make: (L) =>
      mk([
        ...colFrame(
          0,
          0,
          660,
          520,
          L('Pilne i ważne: zrób teraz', 'Urgent and important: do now'),
          L(
            'Kryzysy, twarde terminy, blokery. Ogranicz tę ćwiartkę do maks. 3 rzeczy.',
            'Crises, hard deadlines, blockers. Keep this quadrant to 3 items max.',
          ),
          'coral',
          3,
        ),
        ...colFrame(
          700,
          0,
          660,
          520,
          L('Ważne, niepilne: zaplanuj', 'Important, not urgent: schedule'),
          L(
            'Strategia, profilaktyka, rozwój. Zarezerwuj na to czas w kalendarzu.',
            'Strategy, prevention, growth. Block real calendar time here.',
          ),
          'blue',
          3,
        ),
        ...colFrame(
          0,
          590,
          660,
          520,
          L('Pilne, nieważne: przekaż', 'Urgent, not important: delegate'),
          L(
            'Sprawy przerywające pracę, które może zrobić kto inny lub automat.',
            'Interruptions someone else or automation can handle.',
          ),
          'orange',
          3,
        ),
        ...colFrame(
          700,
          590,
          660,
          520,
          L('Niepilne i nieważne: odrzuć', 'Not urgent, not important: drop'),
          L(
            'Zjadacze czasu bez wpływu na cel. Świadomie rezygnujemy.',
            'Time sinks with low impact. Consciously say no.',
          ),
          'gray',
          3,
        ),
        ...guide(1400, 0, 360, 1110, L('Jak sortować', 'How to sort'), [
          L(
            '1. 5 min: wypiszcie wszystkie bieżące zadania na karteczkach.',
            '1. 5 min: list all current tasks on notes.',
          ),
          L(
            '2. Najpierw pytaj: „Czy to naprawdę ważne dla naszego celu?”.',
            '2. Ask first: "Does this truly matter for our goal?"',
          ),
          L(
            '3. Jeśli większość trafia do „Zrób teraz”, zaostrzcie kryterium pilności.',
            '3. If most notes land in "Do now", tighten what counts as urgent.',
          ),
          L(
            '4. Z ćwiartki „Zaplanuj” wpiszcie konkretne terminy w kalendarz.',
            '4. Turn "Schedule" items into real calendar slots.',
          ),
        ]),
      ]),
  },

  {
    id: 'decision-matrix',
    group: 'analysis',
    pl: 'Macierz decyzji z wagami',
    en: 'Weighted decision matrix',
    dpl: 'Porównanie opcji według ważonych kryteriów',
    den: 'Compare options against weighted criteria',
    make: (L) =>
      mk([
        F(0, 0, 460, 780, L('Decyzja i opcje', 'Decision & options')),
        T(
          24,
          20,
          L(
            'Opisz wybór i 2–3 realne opcje przed wpisywaniem ocen.',
            'Define the choice and 2–3 real options before scoring.',
          ),
          17,
          412,
          { tc: 'gray' },
        ),
        S(24, 96, L('Jaką decyzję podejmujemy?', 'What decision are we making?'), 'yellow', 412, 100),
        S(24, 220, L('Opcja A', 'Option A'), 'blue', 412, 86),
        S(24, 326, L('Opcja B', 'Option B'), 'teal', 412, 86),
        S(24, 432, L('Opcja C', 'Option C'), 'violet', 412, 86),
        T(
          24,
          556,
          L(
            'Skala ocen: 1 = słabo · 3 = średnio · 5 = świetnie.\nWaga kryterium: od 1 (mało ważne) do 5 (kluczowe).\nWynik = suma (waga × ocena).',
            'Score scale: 1 = weak · 3 = fair · 5 = strong.\nCriterion weight: 1 (low) to 5 (critical).\nTotal = sum of (weight × score).',
          ),
          17,
          412,
          { tc: 'gray' },
        ),
        F(500, 0, 1140, 780, L('Ocena opcji', 'Option scoring')),
        T(
          524,
          20,
          L(
            'Najpierw uzgodnijcie kryteria i wagi, dopiero potem oceniajcie opcje.',
            'Agree on criteria and weights first, then score each option.',
          ),
          17,
          1092,
          { tc: 'gray' },
        ),
        TB(
          524,
          96,
          1092,
          [
            [
              L('Kryterium', 'Criterion'),
              L('Waga (1–5)', 'Weight (1–5)'),
              L('Opcja A', 'Option A'),
              L('Opcja B', 'Option B'),
              L('Opcja C', 'Option C'),
            ],
            [L('Wpływ na cel', 'Goal impact'), '5', '', '', ''],
            [L('Koszt', 'Cost'), '4', '', '', ''],
            [L('Czas wdrożenia', 'Time to deliver'), '3', '', '', ''],
            [L('Ryzyko', 'Risk'), '3', '', '', ''],
            [L('Łatwość utrzymania', 'Maintainability'), '2', '', '', ''],
            [L('Suma ważona', 'Weighted total'), '', '', '', ''],
          ],
          [2.6, 1.2, 1.2, 1.2, 1.2],
        ),
        C(524, 510, 540, L('Decyzja i uzasadnienie', 'Decision & rationale'), {
          desc: L('Którą opcję wybieramy i co sprawiło, że wygrała?', 'Which option wins and why?'),
          who: L('Osoba decyzyjna', 'Decision owner'),
          due: L('Data', 'Date'),
        }),
      ]),
  },

  {
    id: 'kanban',
    group: 'plan',
    pl: 'Kanban',
    en: 'Kanban',
    dpl: 'Kolumny, limity pracy w toku i zasady przejścia',
    den: 'Columns, WIP limits and clear policies',
    make: (L) =>
      mk([
        F(0, 0, 340, 880, L('Do zrobienia', 'To do')),
        T(24, 20, L('Zasada: zadania opisane i gotowe do podjęcia.', 'Policy: scoped and ready to pull.'), 17, 292, {
          tc: 'gray',
        }),
        C(24, 100, 292, L('Pierwsze zadanie', 'First task'), {
          desc: L('Kliknij dwukrotnie, żeby zmienić opis i osobę.', 'Double-click to edit details and owner.'),
          tags: [L('pilne', 'next')],
          status: 'todo',
        }),
        C(24, 286, 292, L('Drugie zadanie', 'Second task'), {
          desc: L('Mały krok gotowy na jeden dzień.', 'Small slice ready for a day of work.'),
          status: 'todo',
        }),
        F(380, 0, 340, 880, L('W toku (max 3)', 'In progress (max 3)')),
        T(
          404,
          20,
          L('Limit 3: najpierw kończymy, potem bierzemy nowe.', 'WIP limit 3: finish before starting new work.'),
          17,
          292,
          { tc: 'gray' },
        ),
        C(404, 100, 292, L('Zadanie w pracy', 'Task in flight'), {
          desc: L('Przykład karty w trakcie realizacji.', 'Example card currently being worked on.'),
          tags: ['API'],
          who: 'Ola',
          status: 'doing',
        }),
        F(760, 0, 340, 880, L('Do sprawdzenia (max 2)', 'Review (max 2)')),
        T(784, 20, L('Limit 2: gotowe do przeglądu lub testu.', 'WIP limit 2: ready for review or QA.'), 17, 292, {
          tc: 'gray',
        }),
        C(784, 100, 292, L('Przegląd zmian', 'Change review'), {
          desc: L('Czeka na drugą parę oczu.', 'Waiting for a second pair of eyes.'),
          who: 'Marek',
          status: 'doing',
        }),
        F(1140, 0, 340, 880, L('Gotowe', 'Done')),
        T(
          1164,
          20,
          L('Spełnia kryteria ukończenia i działa na produkcji.', 'Meets definition of done and shipped.'),
          17,
          292,
          { tc: 'gray' },
        ),
        C(1164, 100, 292, L('Ukończone zadanie', 'Completed task'), {
          desc: L('Przykładowa zamknięta karta.', 'Sample finished card.'),
          status: 'done',
        }),
      ]),
  },

  {
    id: 'okr',
    group: 'plan',
    pl: 'OKR',
    en: 'OKR',
    dpl: 'Cel, mierzalne kluczowe rezultaty i inicjatywy',
    den: 'Objective, measurable key results and initiatives',
    make: (L) =>
      mk([
        F(0, 0, 1080, 760, L('Cel na kwartał (OKR)', 'Quarterly OKR')),
        SH(
          28,
          24,
          1024,
          80,
          L(
            'Cel (Objective): jaką ważną zmianę chcemy zobaczyć pod koniec kwartału?',
            'Objective: what meaningful change do we want by the end of the quarter?',
          ),
          'round',
          'blue',
          { stroke: 'blue', sw: 1.5, align: 'left' },
        ),
        TB(
          28,
          132,
          1024,
          [
            [
              L('Kluczowy rezultat (KR)', 'Key result (KR)'),
              L('Start', 'From'),
              L('Cel', 'To'),
              L('Teraz', 'Now'),
              L('Pewność', 'Confidence'),
            ],
            ['KR1', '', '', '', '5/10'],
            ['KR2', '', '', '', '5/10'],
            ['KR3', '', '', '', '5/10'],
            ['KR4', '', '', '', '5/10'],
          ],
          [3.2, 1, 1, 1, 1.1],
        ),
        T(
          28,
          390,
          L(
            'Inicjatywy (co zrobimy, żeby ruszyć kluczowe rezultaty)',
            'Initiatives (what we will try to move the key results)',
          ),
          17,
          1024,
          { bold: true },
        ),
        C(28, 434, 324, L('Inicjatywa 1', 'Initiative 1'), {
          desc: L('Pierwszy krok na najbliższe 2 tygodnie.', 'First step for the next 2 weeks.'),
          who: L('Imię', 'Name'),
          due: L('Termin', 'Date'),
        }),
        C(378, 434, 324, L('Inicjatywa 2', 'Initiative 2'), {
          desc: L('Który KR wspiera ta inicjatywa?', 'Which KR does this support?'),
          who: L('Imię', 'Name'),
          due: L('Termin', 'Date'),
        }),
        C(728, 434, 324, L('Inicjatywa 3', 'Initiative 3'), {
          desc: L('Co sprawdzimy na pierwszym check-inie?', 'What will we check at the first check-in?'),
          who: L('Imię', 'Name'),
          due: L('Termin', 'Date'),
        }),
      ]),
  },

  {
    id: 'swot',
    group: 'analysis',
    pl: 'SWOT',
    en: 'SWOT',
    dpl: 'Mocne i słabe strony, szanse, zagrożenia oraz działania',
    den: 'Strengths, weaknesses, opportunities, threats and actions',
    make: (L) =>
      mk([
        ...colFrame(
          0,
          0,
          660,
          520,
          L('Mocne strony (wewnętrzne)', 'Strengths (internal)'),
          L(
            'Co dziś robimy lepiej niż inni? Nasze atuty i zasoby.',
            'What do we do well today? Our advantages and assets.',
          ),
          'green',
          3,
        ),
        ...colFrame(
          700,
          0,
          660,
          520,
          L('Słabe strony (wewnętrzne)', 'Weaknesses (internal)'),
          L('Co nas ogranicza od środka i wymaga poprawy?', 'What limits us internally and needs improvement?'),
          'coral',
          3,
        ),
        ...colFrame(
          0,
          590,
          660,
          520,
          L('Szanse (zewnętrzne)', 'Opportunities (external)'),
          L(
            'Jakie trendy, zmiany rynku lub partnerstwa możemy wykorzystać?',
            'Which market shifts, trends or partners can we use?',
          ),
          'blue',
          3,
        ),
        ...colFrame(
          700,
          590,
          660,
          520,
          L('Zagrożenia (zewnętrzne)', 'Threats (external)'),
          L('Co z zewnątrz może nam zaszkodzić w najbliższym czasie?', 'What external risks could hurt us soon?'),
          'orange',
          3,
        ),
        F(1400, 0, 420, 1110, L('Wnioski i działania', 'Insights & actions')),
        T(
          1424,
          20,
          L(
            'Połącz mocne strony z szansami i zabezpiecz najgroźniejsze słabości.',
            'Pair strengths with opportunities and guard against top threats.',
          ),
          17,
          372,
          { tc: 'gray' },
        ),
        C(1424, 104, 372, L('Wykorzystaj szansę', 'Capture an opportunity'), {
          desc: L('Jak użyjemy naszych atutów?', 'How do we use our strengths?'),
          who: L('Imię', 'Name'),
          due: L('Termin', 'Date'),
        }),
        C(1424, 286, 372, L('Usuń słaby punkt', 'Close a weakness'), {
          desc: L('Co poprawimy w tym kwartale?', 'What do we fix this quarter?'),
          who: L('Imię', 'Name'),
          due: L('Termin', 'Date'),
        }),
        C(1424, 468, 372, L('Zabezpiecz ryzyko', 'Mitigate a threat'), {
          desc: L('Jaki plan B przygotujemy?', 'What fallback do we prepare?'),
          who: L('Imię', 'Name'),
          due: L('Termin', 'Date'),
        }),
      ]),
  },

  {
    id: 'sprint-plan',
    group: 'plan',
    pl: 'Plan sprintu',
    en: 'Sprint planning',
    dpl: 'Cel sprintu, dostępność zespołu, zadania i ryzyka',
    den: 'Sprint goal, team capacity, selected work and risks',
    make: (L) =>
      mk([
        F(0, 0, 1660, 290, L('Cel sprintu i dostępność', 'Sprint goal & capacity')),
        S(
          24,
          24,
          L('Cel sprintu: jaką konkretną wartość dostarczymy?', 'Sprint goal: what concrete value will we deliver?'),
          'blue',
          560,
          120,
        ),
        T(
          24,
          168,
          L(
            'Jeden jasny cel sprintu jest ważniejszy niż zapełnienie każdego dnia.',
            'One clear sprint goal matters more than filling every hour.',
          ),
          17,
          560,
          { tc: 'gray' },
        ),
        TB(
          620,
          24,
          1016,
          [
            [
              L('Osoba', 'Person'),
              L('Dostępne dni', 'Available days'),
              L('Urlop / inne zobowiązania', 'Time off / other work'),
            ],
            ['', '', ''],
            ['', '', ''],
            ['', '', ''],
            ['', '', ''],
          ],
          [1.6, 1.1, 2.2],
        ),
        F(0, 360, 720, 640, L('Wybrane zadania', 'Selected work')),
        T(
          24,
          380,
          L(
            'Zadania wspierające cel sprintu. Podziel większe na kawałki 1–2 dni.',
            'Items supporting the sprint goal. Split big tasks into 1–2 day slices.',
          ),
          17,
          672,
          { tc: 'gray' },
        ),
        C(24, 464, 324, L('Zadanie 1', 'Task 1'), {
          desc: L('Krótki zakres i kryterium odbioru.', 'Short scope and acceptance check.'),
          who: L('Imię', 'Name'),
        }),
        C(372, 464, 324, L('Zadanie 2', 'Task 2'), {
          desc: L('Krótki zakres i kryterium odbioru.', 'Short scope and acceptance check.'),
          who: L('Imię', 'Name'),
        }),
        C(24, 650, 324, L('Zadanie 3', 'Task 3'), {
          desc: L('Krótki zakres i kryterium odbioru.', 'Short scope and acceptance check.'),
          who: L('Imię', 'Name'),
        }),
        C(372, 650, 324, L('Zadanie 4', 'Task 4'), {
          desc: L('Krótki zakres i kryterium odbioru.', 'Short scope and acceptance check.'),
          who: L('Imię', 'Name'),
        }),
        ...colFrame(
          760,
          360,
          440,
          640,
          L('Zależności i ryzyka', 'Dependencies & risks'),
          L('Co może zablokować cel? Kogo trzeba uprzedzić?', 'What could block the goal? Who needs a heads-up?'),
          'coral',
          3,
          186,
          130,
        ),
        F(1240, 360, 420, 640, L('Kryteria ukończenia', 'Definition of done')),
        T(1264, 380, L('Kiedy zadanie uznajemy za naprawdę gotowe?', 'When is an item truly done?'), 17, 372, {
          tc: 'gray',
        }),
        S(1264, 464, L('Przegląd i testy przeszły', 'Review and tests pass'), 'green', 372, 86),
        S(1264, 570, L('Wdrożone i sprawdzone', 'Deployed and verified'), 'green', 372, 86),
        S(1264, 676, L('Dokumentacja zaktualizowana', 'Docs updated'), 'green', 372, 86),
      ]),
  },

  {
    id: 'quarter-plan',
    group: 'plan',
    pl: 'Planowanie kwartału zespołów',
    en: 'Multi-team quarter plan',
    dpl: 'Wspólne priorytety, tory zespołów, zależności i ryzyka',
    den: 'Shared priorities, team lanes, dependencies and risks',
    make: (L) => {
      const depFrom = newId(),
        depTo = newId();
      const teams: [string, string][] = [
        [L('Zespół A', 'Team A'), 'blue'],
        [L('Zespół B', 'Team B'), 'teal'],
        [L('Zespół C', 'Team C'), 'violet'],
      ];
      return mk([
        F(0, 0, 1740, 240, L('Priorytety kwartału', 'Quarterly priorities')),
        T(
          28,
          20,
          L(
            'Uzgodnijcie 2–3 wspólne cele dla wszystkich zespołów, zanim ułożycie szczegółowy plan.',
            'Agree on 2–3 shared goals across teams before planning details.',
          ),
          17,
          1684,
          { tc: 'gray' },
        ),
        S(28, 86, L('Priorytet 1', 'Priority 1'), 'blue', 536, 110),
        S(602, 86, L('Priorytet 2', 'Priority 2'), 'blue', 536, 110),
        S(1176, 86, L('Priorytet 3', 'Priority 3'), 'blue', 536, 110),
        ...teams.flatMap(([name, c], ti) => {
          const y = 310 + ti * 370;
          return [
            F(0, y, 1740, 300, name),
            T(28, y + 18, L('Miesiąc 1', 'Month 1'), 16, 200, { bold: true, tc: 'gray' }),
            T(602, y + 18, L('Miesiąc 2', 'Month 2'), 16, 200, { bold: true, tc: 'gray' }),
            T(1176, y + 18, L('Miesiąc 3', 'Month 3'), 16, 200, { bold: true, tc: 'gray' }),
            LN({ x: 580, y: y + 16 }, { x: 580, y: y + 284 }, { stroke: 'gray', sw: 1.5, dash: 'dashed', a1: 'none' }),
            LN(
              { x: 1154, y: y + 16 },
              { x: 1154, y: y + 284 },
              { stroke: 'gray', sw: 1.5, dash: 'dashed', a1: 'none' },
            ),
            S(
              28,
              y + 66,
              ti === 0 ? L('API v2 gotowe', 'API v2 ready') : '',
              c,
              240,
              120,
              ti === 0 ? { id: depFrom } : {},
            ),
            S(
              602,
              y + 66,
              ti === 1 ? L('Integracja z API v2', 'Integrate API v2') : '',
              c,
              240,
              120,
              ti === 1 ? { id: depTo } : {},
            ),
            S(1176, y + 66, '', c, 240, 120),
          ];
        }),
        LN(
          { id: depFrom, side: 'bottom' },
          { id: depTo, side: 'left' },
          { ls: 'curve', stroke: 'red', sw: 2.5, dash: 'dashed', a1: 'triangle', text: L('zależność', 'dependency') },
        ),
        F(0, 1420, 1740, 280, L('Wspólne ryzyka i kamienie milowe', 'Shared risks & milestones')),
        T(
          28,
          1438,
          L(
            'Zaznaczcie punkty synchronizacji oraz ryzyka, które wymagają decyzji między zespołami.',
            'Track sync milestones and cross-team risks needing a decision.',
          ),
          17,
          1684,
          { tc: 'gray' },
        ),
        C(28, 1492, 536, L('Kamień milowy 1', 'Milestone 1'), {
          desc: L('Wspólny przegląd w połowie kwartału.', 'Mid-quarter cross-team check.'),
          due: L('Data', 'Date'),
        }),
        C(602, 1492, 536, L('Ryzyko międzyzespołowe', 'Cross-team risk'), {
          desc: L('Kto odblokowuje i do kiedy?', 'Who unblocks and by when?'),
          who: L('Imię', 'Name'),
        }),
        C(1176, 1492, 536, L('Otwarta decyzja', 'Open decision'), {
          desc: L('Co trzeba rozstrzygnąć przed miesiącem 2?', 'What must be decided before month 2?'),
          who: L('Imię', 'Name'),
        }),
      ]);
    },
  },

  {
    id: 'roam-risks',
    group: 'plan',
    pl: 'Tablica ryzyk ROAM',
    en: 'ROAM risk board',
    dpl: 'Rozwiązane, przypisane, zaakceptowane, ograniczone',
    den: 'Resolved, owned, accepted and mitigated risks',
    make: (L) =>
      mk([
        ...colFrame(
          0,
          0,
          420,
          1110,
          L('Zebrane ryzyka', 'Identified risks'),
          L(
            'Wypisz ryzyka na karteczkach, potem wspólnie przypisz każde do jednej z czterech ćwiartek.',
            'List risks here first, then move every note into one of the four boxes.',
          ),
          'coral',
          4,
          176,
          140,
        ),
        ...colFrame(
          460,
          0,
          640,
          520,
          L('Rozwiązane (Resolved)', 'Resolved'),
          L('Tego ryzyka już nie ma albo mamy gotowe rozwiązanie.', 'No longer a threat, or already handled.'),
          'green',
          3,
        ),
        F(1140, 0, 640, 520, L('Przypisane (Owned)', 'Owned')),
        T(
          1164,
          20,
          L(
            'Konkretna osoba bierze odpowiedzialność za wyjaśnienie i działanie.',
            'One person takes ownership to investigate and follow through.',
          ),
          17,
          592,
          { tc: 'gray' },
        ),
        C(1164, 104, 286, L('Ryzyko z osobą', 'Owned risk'), {
          desc: L('Następny krok do wyjaśnienia.', 'Next step to resolve.'),
          who: L('Imię', 'Name'),
          due: L('Termin', 'Date'),
        }),
        C(1470, 104, 286, L('Kolejne ryzyko', 'Next risk'), {
          desc: L('Kiedy wracamy ze statusem?', 'When do we check status?'),
          who: L('Imię', 'Name'),
          due: L('Termin', 'Date'),
        }),
        ...colFrame(
          460,
          590,
          640,
          520,
          L('Zaakceptowane (Accepted)', 'Accepted'),
          L('Świadomie nic z nim teraz nie robimy.', 'A clear choice to do nothing about it for now.'),
          'gray',
          3,
        ),
        ...colFrame(
          1140,
          590,
          640,
          520,
          L('Ograniczone (Mitigated)', 'Mitigated'),
          L(
            'Mamy plan, który zmniejsza prawdopodobieństwo lub skutek.',
            'We have a plan that lowers likelihood or impact.',
          ),
          'orange',
          3,
        ),
      ]),
  },

  {
    id: 'context-map',
    group: 'ddd',
    pl: 'Mapa kontekstów (DDD)',
    en: 'Context map (DDD)',
    dpl: 'Konteksty, domeny i wzorce relacji U/D',
    den: 'Bounded contexts, domains and U/D relation patterns',
    make: (L) => {
      const ord = newId(),
        pay = newId(),
        cat = newId(),
        rsk = newId(),
        ntf = newId();
      return mk([
        F(0, 0, 480, 780, L('Legenda wzorców DDD', 'DDD pattern legend')),
        T(
          24,
          20,
          L(
            'U = Upstream (dostawca modelu), D = Downstream (odbiorca).',
            'U = Upstream (model supplier), D = Downstream (consumer).',
          ),
          17,
          432,
          { tc: 'gray' },
        ),
        TB(
          24,
          80,
          432,
          [
            [L('Wzorzec', 'Pattern'), L('Znaczenie', 'Meaning')],
            ['Customer / Supplier', L('Odbiorca wpływa na priorytety dostawcy', 'Downstream negotiates priorities')],
            ['OHS + PL', L('Otwarte API i wspólny język wymiany', 'Open Host Service & Published Language')],
            ['ACL', L('Warstwa tłumacząca chroni własny model', 'Anti-Corruption Layer shields model')],
            ['Conformist', L('Odbiorca przyjmuje model dostawcy', 'Downstream adopts upstream model')],
            ['Shared Kernel', L('Współdzielony fragment kodu i modelu', 'Shared subset of code and model')],
            ['Partnership', L('Dwa zespoły planują i wdrażają razem', 'Two teams plan and deliver jointly')],
          ],
          [1.4, 2.2],
        ),
        F(520, 0, 1340, 780, L('Mapa kontekstów', 'Context map')),
        T(
          544,
          20,
          L(
            'Pomarańczowy = domena główna, niebieski = wspierająca, szary = ogólna.',
            'Orange = core domain, blue = supporting, gray = generic.',
          ),
          17,
          1292,
          { tc: 'gray' },
        ),
        SH(920, 120, 230, 120, L('Zamówienia', 'Orders'), 'ellipse', 'orange', { id: ord, stroke: 'orange' }),
        SH(1380, 120, 230, 120, L('Płatności', 'Payments'), 'ellipse', 'orange', { id: pay, stroke: 'orange' }),
        SH(580, 430, 230, 120, L('Katalog', 'Catalog'), 'ellipse', 'blue', { id: cat, stroke: 'blue' }),
        SH(1020, 500, 230, 120, L('Ryzyko', 'Risk'), 'ellipse', 'blue', { id: rsk, stroke: 'blue' }),
        SH(1520, 500, 240, 120, L('Powiadomienia', 'Notifications'), 'ellipse', 'gray', { id: ntf, stroke: 'gray' }),
        LN(
          { id: cat, side: 'top' },
          { id: ord, side: 'left' },
          { ls: 'curve', stroke: 'ink', sw: 2, text: 'Customer / Supplier (U→D)' },
        ),
        LN(
          { id: ord, side: 'right' },
          { id: pay, side: 'left' },
          { ls: 'straight', stroke: 'ink', sw: 2, text: 'OHS / PL (U→D)' },
        ),
        LN(
          { id: rsk, side: 'top' },
          { id: pay, side: 'bottom' },
          { ls: 'curve', stroke: 'ink', sw: 2, text: 'ACL (D←U)' },
        ),
        LN(
          { id: pay, side: 'bottom' },
          { id: ntf, side: 'top' },
          { ls: 'curve', stroke: 'ink', sw: 2, text: 'Published Language' },
        ),
      ]);
    },
  },

  {
    id: 'journey',
    group: 'map',
    pl: 'Mapa podróży klienta',
    en: 'Customer journey map',
    dpl: 'Etapy, działania, emocje, przeszkody i szanse',
    den: 'Stages, actions, feelings, pains and opportunities',
    make: (L) => {
      const stages = [
        L('Dowiaduje się', 'Becomes aware'),
        L('Porównuje', 'Compares'),
        L('Kupuje', 'Buys'),
        L('Używa', 'Uses'),
        L('Poleca', 'Advocates'),
      ];
      const stIds = stages.map(() => newId());
      const lanes: [string, string][] = [
        [L('Działania i punkty styku', 'Actions & touchpoints'), 'yellow'],
        [L('Emocje i odczucia', 'Feelings & mood'), 'teal'],
        [L('Przeszkody i tarcia', 'Pain points'), 'coral'],
        [L('Nasze szanse i pomysły', 'Opportunities & ideas'), 'green'],
      ];
      return mk([
        F(0, 0, 1740, 140, L('Kontekst podróży', 'Journey context')),
        S(24, 24, L('Odbiorca / Persona', 'User / Persona'), 'teal', 380, 92),
        S(428, 24, L('Scenariusz: od czego się zaczyna?', 'Scenario: how does it start?'), 'blue', 620, 92),
        S(1072, 24, L('Cel osoby: co chce osiągnąć?', 'User goal: what does success look like?'), 'green', 644, 92),
        F(0, 210, 1740, 130, L('Etapy podróży', 'Journey stages')),
        ...stages.map((s, i) =>
          SH(34 + i * 338, 239, 300, 72, s, 'pill', 'blue', { id: stIds[i], stroke: 'blue', sw: 1.5 }),
        ),
        ...stIds
          .slice(0, -1)
          .map((id, i) => LN({ id, side: 'right' }, { id: stIds[i + 1], side: 'left' }, { stroke: 'gray', sw: 2 })),
        ...lanes.flatMap(([title, c], li) => {
          const y = 410 + li * 310;
          return [F(0, y, 1740, 240, title), ...stages.map((_, i) => S(64 + i * 338, y + 48, '', c, 240, 140))];
        }),
      ]);
    },
  },

  {
    id: 'mind-map',
    group: 'map',
    pl: 'Mapa myśli',
    en: 'Mind map',
    dpl: 'Tab dodaje odnogę, Shift+Tab kolejną obok',
    den: 'Tab adds a branch, Shift+Tab adds a sibling',
    make: (L) => {
      const g = layoutGraph(
        mindGraph({
          text: L('Główny temat', 'Central topic'),
          children: [
            {
              text: `${L('Wątek', 'Thread')} 1`,
              children: [{ text: `${L('Szczegół', 'Detail')} 1.1` }, { text: `${L('Szczegół', 'Detail')} 1.2` }],
            },
            { text: `${L('Wątek', 'Thread')} 2`, children: [{ text: `${L('Szczegół', 'Detail')} 2.1` }] },
            { text: `${L('Wątek', 'Thread')} 3`, children: [{ text: `${L('Szczegół', 'Detail')} 3.1` }] },
            { text: `${L('Wątek', 'Thread')} 4`, children: [] },
          ],
        }),
        { x: 0, y: 56 },
      ).els;
      const hint = normalize({
        id: newId(),
        t: 'text',
        x: 0,
        y: 0,
        w: 680,
        h: 30,
        z: 1,
        fs: 16,
        aw: false,
        tc: 'gray',
        text: L(
          'Zaznacz węzeł: Tab dodaje odnogę, Shift+Tab kolejną obok.',
          'Select a node: Tab adds a branch, Shift+Tab adds a sibling.',
        ),
      });
      return [hint, ...g];
    },
  },

  {
    id: 'service-blueprint',
    group: 'map',
    pl: 'Przepływ usługi (Service Blueprint)',
    en: 'Service blueprint',
    dpl: 'Działania użytkownika, front, zaplecze i wsparcie',
    den: 'User actions, frontstage, backstage and support',
    make: (L) => {
      const uIds = [0, 1, 2, 3, 4].map(() => newId());
      const steps = [
        L('Krok 1', 'Step 1'),
        L('Krok 2', 'Step 2'),
        L('Krok 3', 'Step 3'),
        L('Krok 4', 'Step 4'),
        L('Krok 5', 'Step 5'),
      ];
      const laneY = [0, 316, 632, 948, 1264];
      const lanes: [string, string, boolean][] = [
        [L('1. Świadectwa fizyczne (co widzi odbiorca)', '1. Physical evidence (what users see)'), 'gray', false],
        [L('2. Działania użytkownika', '2. User actions'), 'blue', true],
        [L('3. Działania na froncie (widoczne)', '3. Frontstage actions (visible)'), 'teal', false],
        [L('4. Działania na zapleczu (niewidoczne)', '4. Backstage actions (invisible)'), 'orange', false],
        [L('5. Procesy wspierające i systemy', '5. Support processes & systems'), 'violet', false],
      ];
      return mk([
        ...lanes.flatMap(([title, c, isUser], li) => {
          const y = laneY[li];
          return [
            F(0, y, 1740, 220, title),
            ...steps.map((st, i) =>
              S(64 + i * 338, y + 44, isUser ? st : '', c, 240, 130, isUser ? { id: uIds[i] } : {}),
            ),
          ];
        }),
        ...uIds
          .slice(0, -1)
          .map((id, i) => LN({ id, side: 'right' }, { id: uIds[i + 1], side: 'left' }, { stroke: 'blue', sw: 2 })),
        LN(
          { x: 20, y: 564 },
          { x: 1720, y: 564 },
          { stroke: 'blue', sw: 2, dash: 'dashed', a1: 'none', text: L('Linia interakcji', 'Line of interaction') },
        ),
        LN(
          { x: 20, y: 880 },
          { x: 1720, y: 880 },
          { stroke: 'red', sw: 2.5, dash: 'dashed', a1: 'none', text: L('Linia widoczności', 'Line of visibility') },
        ),
        LN(
          { x: 20, y: 1196 },
          { x: 1720, y: 1196 },
          {
            stroke: 'gray',
            sw: 2,
            dash: 'dashed',
            a1: 'none',
            text: L('Linia wewnętrznej interakcji', 'Line of internal interaction'),
          },
        ),
      ]);
    },
  },

  {
    id: 'team-dependencies',
    group: 'map',
    pl: 'Mapa zależności zespołów',
    en: 'Team dependency map',
    dpl: 'Zespoły, powiązania blokujące i plan odblokowania',
    den: 'Teams, blocking links and unblocking plan',
    make: (L) => {
      const prod = newId(),
        plat = newId(),
        des = newId(),
        data = newId(),
        ops = newId();
      return mk([
        ...guide(0, 0, 360, 780, L('Legenda i zasady', 'Legend & rules'), [
          L('Czerwona linia ciągła = zależność blokująca dostarczenie.', 'Solid red line = blocks delivery.'),
          L(
            'Niebieska przerywana = synchronizacja lub wspólny kontrakt.',
            'Dashed blue line = sync or shared contract.',
          ),
          L('Pomarańczowa przerywana = współdzielone dane lub zasób.', 'Dashed orange line = shared data or resource.'),
          L(
            '1. Zaznaczcie zespoły. 2. Połączcie strzałką od zależnego do dostawcy. 3. Każde czerwone połączenie zamieńcie na kartę po prawej.',
            '1. Place teams. 2. Draw arrows from dependent to supplier. 3. Turn every red link into an action card on the right.',
          ),
        ]),
        F(400, 0, 1280, 780, L('Zespoły i zależności', 'Teams & dependencies')),
        T(
          424,
          20,
          L(
            'Strzałka wskazuje, od kogo zespół zależy. Kliknij linię, żeby dodać etykietę.',
            'Arrows point to who a team depends on. Click any line to label it.',
          ),
          17,
          1232,
          { tc: 'gray' },
        ),
        SH(480, 150, 220, 96, L('Produkt', 'Product'), 'round', 'blue', { id: prod, stroke: 'blue' }),
        SH(920, 150, 220, 96, L('Platforma', 'Platform'), 'round', 'violet', { id: plat, stroke: 'violet' }),
        SH(480, 510, 220, 96, L('Projekt', 'Design'), 'round', 'teal', { id: des, stroke: 'teal' }),
        SH(920, 510, 220, 96, L('Dane', 'Data'), 'round', 'orange', { id: data, stroke: 'orange' }),
        SH(1360, 330, 220, 96, L('Operacje', 'Operations'), 'round', 'green', { id: ops, stroke: 'green' }),
        LN(
          { id: prod, side: 'right' },
          { id: plat, side: 'left' },
          { ls: 'straight', stroke: 'red', sw: 3, text: L('API (blokuje)', 'API (blocking)') },
        ),
        LN(
          { id: des, side: 'top' },
          { id: prod, side: 'bottom' },
          { ls: 'straight', stroke: 'blue', sw: 2, dash: 'dashed', text: L('makiety', 'mockups') },
        ),
        LN(
          { id: plat, side: 'right' },
          { id: ops, side: 'top' },
          { ls: 'curve', stroke: 'red', sw: 3, text: L('wdrożenie', 'release') },
        ),
        LN(
          { id: data, side: 'top' },
          { id: plat, side: 'bottom' },
          { ls: 'straight', stroke: 'orange', sw: 2, dash: 'dashed', text: L('zdarzenia', 'events') },
        ),
        F(1720, 0, 440, 780, L('Plan odblokowania', 'Unblocking plan')),
        T(
          1744,
          20,
          L(
            'Dla każdej blokującej zależności ustalcie kontakt i termin.',
            'Set an owner and date for every blocking dependency.',
          ),
          17,
          392,
          { tc: 'gray' },
        ),
        C(1744, 104, 392, L('Odblokowanie 1', 'Unblock 1'), {
          desc: L('Jaki kontrakt lub mock wystarczy na start?', 'What contract or stub unblocks work?'),
          tags: [L('bloker', 'blocker')],
          who: L('Imię', 'Name'),
          due: L('Termin', 'Date'),
        }),
        C(1744, 290, 392, L('Odblokowanie 2', 'Unblock 2'), {
          desc: L('Kiedy zespoły sprawdzą integrację?', 'When will both teams test integration?'),
          tags: [L('bloker', 'blocker')],
          who: L('Imię', 'Name'),
          due: L('Termin', 'Date'),
        }),
        C(1744, 476, 392, L('Zasada na przyszłość', 'Future guardrail'), {
          desc: L('Jak zmniejszymy tę zależność w kolejnym kwartale?', 'How do we reduce this coupling next quarter?'),
          who: L('Imię', 'Name'),
        }),
      ]);
    },
  },
];
