// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { actions, areas, C, F, guide, legend, levels, mk, Q, quad, S, SH, T, TB, type P, type Template } from './kit';

/** Meetings, retros and the rest of product and planning work. */
export const MEETINGS: Template[] = [
  {
    id: 'kickoff',
    group: 'start',
    pl: 'Start warsztatu',
    en: 'Workshop kick-off',
    dpl: 'Cel, zasady, oczekiwania i parking tematów',
    den: 'Goal, rules, expectations and a parking lot',
    plan: [
      [0, 5, 'talk'],
      [2, 5, 'write'],
      [1, 5, 'talk'],
    ],
    make: (L) =>
      mk(
        areas([
          [
            L('Cel spotkania', 'Goal of the session'),
            L(
              'Po co tu jesteśmy? Jedno zdanie, które wszyscy rozumieją tak samo.',
              'Why are we here? One sentence everybody understands the same way.',
            ),
            'yellow',
            1,
          ],
          [
            L('Zasady', 'Rules'),
            L('Jak pracujemy przez najbliższe godziny?', 'How do we work for the next few hours?'),
            'blue',
          ],
          [
            L('Oczekiwania', 'Expectations'),
            L(
              'Z czym chcę stąd wyjść? Jedna karteczka od osoby.',
              'What do I want to leave with? One note per person.',
            ),
            'green',
            6,
          ],
          [
            L('Parking', 'Parking lot'),
            L(
              'Ważne, ale nie na dziś. Wrócimy do tego na końcu.',
              'Important, but not for today. We come back to it at the end.',
            ),
            'gray',
          ],
        ]),
      ),
  },
  {
    id: 'check-in',
    group: 'start',
    pl: 'Rozgrzewka',
    en: 'Check-in',
    dpl: 'Jedno pytanie na początek i skala nastroju',
    den: 'One opening question and a mood scale',
    plan: [
      [0, 4, 'write'],
      [1, 2, 'talk'],
    ],
    make: (L) =>
      mk([
        ...areas(
          [
            [
              L('Jedno słowo: z czym dziś przychodzę?', 'One word: what do I bring today?'),
              L(
                'Każda osoba pisze jedną karteczkę. Potem krótko ją czyta.',
                'Everyone writes one note, then reads it out briefly.',
              ),
              'yellow',
              6,
            ],
          ],
          { w: 1100, h: 470 },
        ),
        F(0, 540, 1100, 330, L('Ile mam dziś energii?', 'How much energy do I have today?')),
        T(
          24,
          560,
          L('Postaw naklejkę pod swoją liczbą. 1: mało, 5: dużo.', 'Put a sticker under your number. 1: low, 5: high.'),
          16,
          1040,
          { tc: 'gray' },
        ),
        ...[1, 2, 3, 4, 5].map((n) =>
          SH(
            40 + (n - 1) * 210,
            610,
            180,
            70,
            String(n),
            'round',
            ['coral', 'orange', 'yellow', 'lime', 'green'][n - 1],
          ),
        ),
      ]),
  },
  {
    id: 'hopes-fears',
    group: 'start',
    pl: 'Nadzieje i obawy',
    en: 'Hopes and fears',
    dpl: 'Dobre na początek zmiany albo projektu',
    den: 'Good at the start of a change or a project',
    plan: [
      [0, 5, 'write'],
      [1, 5, 'write'],
      [2, 10, 'talk'],
    ],
    make: (L) =>
      mk(
        areas([
          [
            L('Nadzieje', 'Hopes'),
            L('Co dobrego może z tego wyniknąć?', 'What good can come out of this?'),
            'green',
            6,
          ],
          [
            L('Obawy', 'Fears'),
            L('Co mnie niepokoi? Bez oceniania cudzych karteczek.', 'What worries me? Nobody judges notes of others.'),
            'coral',
            6,
          ],
          [
            L('Co z tym zrobimy', 'What we do about it'),
            L('Jak pomóc nadziejom i zmniejszyć obawy?', 'How do we help the hopes and ease the fears?'),
            'blue',
          ],
        ]),
      ),
  },
  {
    id: 'johari',
    group: 'start',
    pl: 'Okno Johari',
    en: 'Johari window',
    dpl: 'Co wiemy o sobie nawzajem, a czego nie. Dla zespołu, który sobie ufa',
    den: 'What we know about each other and what we do not. For a team that trusts itself',
    make: (L) =>
      mk([
        ...guide(0, 0, 380, 1010, L('Jak prowadzić', 'How to run'), [
          L('1. Pracuje jedna osoba naraz, tylko z jej zgodą.', '1. One person at a time, only if they agree.'),
          L('2. Ta osoba zapisuje swoje cechy.', '2. That person writes down their own traits.'),
          L('3. Reszta w ciszy zapisuje, co w niej widzi.', '3. The others silently write what they see in them.'),
          L(
            '4. Porównajcie karteczki i ułóżcie je w czterech polach.',
            '4. Compare the notes and place them in the four fields.',
          ),
          L('5. Na koniec ta osoba mówi, co ją zaskoczyło.', '5. At the end the person says what surprised them.'),
        ]),
        ...areas(
          [
            [L('Otwarte', 'Open'), L('Wiem ja i wiedzą inni.', 'I know it and others know it.'), 'green'],
            [L('Ślepe', 'Blind'), L('Inni to widzą, a ja nie.', 'Others see it, I do not.'), 'orange'],
            [
              L('Ukryte', 'Hidden'),
              L('Wiem tylko ja. Pokazuję tyle, ile chcę.', 'Only I know it. I show as much as I like.'),
              'blue',
            ],
            [
              L('Nieznane', 'Unknown'),
              L('Nikt jeszcze nie wie. Co warto sprawdzić?', 'Nobody knows yet. What is worth trying?'),
              'gray',
            ],
          ],
          { x: 420, w: 620, h: 470, per: 2 },
        ),
      ]),
  },
  {
    id: 'retro-msg',
    group: 'retro',
    pl: 'Retro: złości, smuci, cieszy',
    en: 'Retro: Mad, Sad, Glad',
    dpl: 'Trzy kolumny emocji i działania',
    den: 'Three columns of feelings, then actions',
    plan: [
      [0, 4, 'write'],
      [1, 4, 'write'],
      [2, 4, 'write'],
      [3, 15, 'talk'],
    ],
    make: (L) =>
      mk([
        ...areas([
          [L('Złości mnie', 'Mad'), L('Co mnie blokuje albo denerwuje?', 'What blocks or annoys me?'), 'coral'],
          [L('Smuci mnie', 'Sad'), L('Co mnie rozczarowało?', 'What let me down?'), 'blue'],
          [L('Cieszy mnie', 'Glad'), L('Co mi sprawiło radość?', 'What am I happy about?'), 'green'],
        ]),
        ...actions(1740, 700, L),
        Q(0, 740, 540, 'words', L('Jedno słowo o tym sprincie', 'One word about this sprint')),
      ]),
  },
  {
    id: 'retro-sail',
    group: 'retro',
    pl: 'Retro: żaglówka',
    en: 'Retro: sailboat',
    dpl: 'Wiatr, kotwice, skały i wyspa',
    den: 'Wind, anchors, rocks and the island',
    plan: [
      [0, 5, 'talk'],
      [1, 5, 'write'],
      [2, 5, 'write'],
      [3, 5, 'write'],
      [4, 10, 'talk'],
    ],
    make: (L) =>
      mk([
        ...areas([
          [
            L('Wyspa', 'Island'),
            L('Dokąd płyniemy? Po czym poznamy, że dotarliśmy?', 'Where are we going? How will we know we arrived?'),
            'blue',
            1,
          ],
          [L('Wiatr', 'Wind'), L('Co nas pcha do przodu?', 'What pushes us forward?'), 'green'],
          [L('Kotwice', 'Anchors'), L('Co nas hamuje?', 'What holds us back?'), 'coral'],
          [L('Skały', 'Rocks'), L('Jakie ryzyka są przed nami?', 'Which risks lie ahead?'), 'orange'],
        ]),
        ...actions(2320, 700, L),
      ]),
  },
  {
    id: 'premortem',
    group: 'retro',
    pl: 'Pre-mortem',
    en: 'Pre-mortem',
    dpl: 'Projekt się nie udał. Dlaczego i jak temu zapobiec?',
    den: 'The project failed. Why, and how do we prevent it?',
    plan: [
      [0, 7, 'write'],
      [1, 10, 'group'],
      [1, 3, 'vote'],
      [2, 15, 'talk'],
    ],
    make: (L) =>
      mk([
        ...areas([
          [
            L('Co poszło źle?', 'What went wrong?'),
            L(
              'Jest za rok. Projekt się nie udał. Co się stało?',
              'It is a year from now. The project failed. What happened?',
            ),
            'coral',
            6,
          ],
          [
            L('Dlaczego?', 'Why?'),
            L('Jaka była przyczyna? Połączcie podobne karteczki.', 'What caused it? Put similar notes together.'),
            'orange',
          ],
          [
            L('Jak temu zapobiec?', 'How do we prevent it?'),
            L('Co zrobimy już teraz?', 'What do we do right now?'),
            'green',
          ],
        ]),
        ...actions(1740, 700, L),
      ]),
  },
  {
    id: 'empathy',
    group: 'research',
    pl: 'Mapa empatii',
    en: 'Empathy map',
    dpl: 'Co jedna osoba mówi, myśli, robi i czuje',
    den: 'What one person says, thinks, does and feels',
    make: (L) =>
      mk([
        SH(
          0,
          0,
          1280,
          90,
          L('Kto to jest? Opisz jedną osobę w jednym zdaniu.', 'Who is it? Describe one person in one sentence.'),
          'round',
          'yellow',
          { fs: 22 },
        ),
        ...areas(
          [
            [
              L('Mówi', 'Says'),
              L('Co słyszymy od tej osoby? Cytaty.', 'What do we hear from this person? Quotes.'),
              'blue',
            ],
            [L('Myśli', 'Thinks'), L('Czego nie mówi głośno?', 'What goes unsaid?'), 'violet'],
            [L('Robi', 'Does'), L('Co widzimy, że robi?', 'What do we see them do?'), 'green'],
            [
              L('Czuje', 'Feels'),
              L('Czego się boi? Co ją cieszy?', 'What worries them? What makes them glad?'),
              'coral',
            ],
          ],
          { y: 160, w: 620, h: 470, per: 2 },
        ),
      ]),
  },
  {
    id: 'ost',
    group: 'product',
    pl: 'Drzewo możliwości',
    en: 'Opportunity tree',
    dpl: 'Wynik, potrzeby klientów, rozwiązania, eksperymenty',
    den: 'Outcome, customer needs, solutions, experiments',
    make: (L) =>
      levels(
        {
          text: L('Wynik, który chcemy poprawić', 'The outcome we want to improve'),
          children: [1, 2].map((a) => ({
            text: `${L('Potrzeba albo kłopot klienta', 'A customer need or pain')} ${a}`,
            children: [1, 2].map((b) => ({
              text: `${L('Rozwiązanie', 'Solution')} ${a}.${b}`,
              children: [{ text: L('Eksperyment: jak to sprawdzimy?', 'Experiment: how do we test it?') }],
            })),
          })),
        },
        ['orange', 'blue', 'green', 'violet'],
      ),
  },
  {
    id: 'impact-effort',
    group: 'product',
    pl: 'Efekt i wysiłek',
    en: 'Impact and effort',
    dpl: 'Macierz 2 na 2 do wyboru, co robić najpierw',
    den: 'A 2 by 2 matrix for choosing what to do first',
    make: (L) =>
      mk(
        quad(
          [
            [
              L('Szybkie wygrane', 'Quick wins'),
              L('Duży efekt, mały wysiłek. Zacznijcie tutaj.', 'Big impact, small effort. Start here.'),
              'green',
            ],
            [
              L('Duże projekty', 'Big projects'),
              L('Duży efekt, duży wysiłek. Zaplanujcie.', 'Big impact, big effort. Plan them.'),
              'blue',
            ],
            [
              L('Drobiazgi', 'Fill-ins'),
              L('Mały efekt, mały wysiłek. Gdy jest czas.', 'Small impact, small effort. When there is time.'),
              'gray',
            ],
            [L('Do odpuszczenia', 'Drop'), L('Mały efekt, duży wysiłek.', 'Small impact, big effort.'), 'coral'],
          ],
          L('wysiłek rośnie w prawo →', 'effort grows to the right →'),
          L('↑ efekt', '↑ impact'),
        ),
      ),
  },
  {
    id: 'assumptions',
    group: 'product',
    pl: 'Mapa założeń',
    en: 'Assumption map',
    dpl: 'Co tylko zakładamy, a co wiemy. Od czego zacząć sprawdzanie',
    den: 'What we only assume and what we know. What to test first',
    plan: [
      [0, 7, 'write'],
      [0, 10, 'group'],
      [4, 10, 'talk'],
    ],
    make: (L) =>
      mk([
        ...quad(
          [
            [
              L('Sprawdzić najpierw', 'Test first'),
              L(
                'Ważne i nieznane. Jeśli się mylimy, plan upada.',
                'Important and unknown. If we are wrong, the plan falls.',
              ),
              'coral',
            ],
            [
              L('Pilnować', 'Keep an eye on'),
              L('Ważne i potwierdzone. Skąd to wiemy?', 'Important and confirmed. How do we know?'),
              'green',
            ],
            [
              L('Sprawdzić przy okazji', 'Test along the way'),
              L('Mniej ważne i nieznane.', 'Less important and unknown.'),
              'yellow',
            ],
            [L('Zostawić', 'Leave'), L('Mniej ważne i potwierdzone.', 'Less important and confirmed.'), 'gray'],
          ],
          L('mamy coraz mocniejsze dowody →', 'our evidence grows stronger →'),
          L('↑ ważne dla planu', '↑ matters to the plan'),
        ),
        F(1380, 0, 420, 1010, L('Pierwsze sprawdzenia', 'First tests')),
        T(1404, 20, L('Najtańszy sposób, żeby się dowiedzieć.', 'The cheapest way to find out.'), 18, 372, {
          tc: 'gray',
        }),
        ...[1, 2, 3].map((n) =>
          C(1404, 104 + (n - 1) * 190, 372, `${L('Założenie', 'Assumption')} ${n}`, {
            desc: L(
              'Jak to sprawdzimy i jaki wynik zmieni nasz plan?',
              'How do we test it, and which result changes our plan?',
            ),
          }),
        ),
      ]),
  },
  {
    id: 'event-storming-big',
    group: 'ddd',
    pl: 'Event Storming: Big Picture',
    en: 'Event Storming: Big Picture',
    dpl: 'Cały proces na jednej osi: zdarzenia, punkty zapalne, etapy',
    den: 'The whole process on one line: events, hot spots, phases',
    make: (L) =>
      mk([
        ...legend(
          [
            [
              L('Zdarzenie: co się stało, w czasie przeszłym', 'Event: what happened, in the past tense'),
              'orange',
              150,
              150,
            ],
            [
              L('Punkt zapalny: spór, kłopot, pytanie', 'Hot spot: a conflict, a problem, a question'),
              'coral',
              150,
              150,
            ],
            [L('Osoba', 'Person'), 'yellow', 90, 90],
            [L('System zewnętrzny', 'External system'), 'pink', 220, 120],
            [L('Szansa', 'Opportunity'), 'green', 150, 150],
          ],
          1000,
          L('Legenda', 'Legend'),
        ),
        F(320, 0, 2600, 1000, L('Oś czasu', 'Timeline')),
        T(
          350,
          24,
          L(
            '1. Każdy sam pisze zdarzenia. 2. Układamy je w czasie, od lewej. 3. Zaznaczamy punkty zapalne. 4. Zdarzenia przełomowe dzielą oś na etapy.',
            '1. Everyone writes events alone. 2. We put them in time order, from the left. 3. We mark the hot spots. 4. Pivotal events split the line into phases.',
          ),
          17,
          2500,
          { tc: 'gray' },
        ),
        {
          t: 'line',
          from: { x: 350, y: 940 },
          to: { x: 2890, y: 940 },
          ls: 'straight',
          stroke: 'gray',
          sw: 3,
          a1: 'triangle',
          text: L('czas', 'time'),
        },
        S(380, 330, L('Zamówienie złożone', 'Order placed'), 'orange'),
        S(550, 330, L('Płatność przyjęta', 'Payment received'), 'orange'),
        S(
          550,
          500,
          L('Kto odpowiada, gdy płatność nie przejdzie?', 'Who is responsible when a payment fails?'),
          'coral',
        ),
        {
          t: 'line',
          from: { x: 760, y: 120 },
          to: { x: 760, y: 900 },
          ls: 'straight',
          stroke: 'violet',
          sw: 4,
          dash: 'dashed',
          a1: 'none',
          text: L('zdarzenie przełomowe', 'pivotal event'),
        },
        S(820, 330, L('Paczka wysłana', 'Parcel shipped'), 'orange'),
        S(820, 170, L('Kurier', 'Courier'), 'yellow', 90, 90),
        S(990, 330, L('Paczka odebrana', 'Parcel collected'), 'orange'),
        S(990, 500, L('Powiadomienie SMS zamiast telefonu', 'A text message instead of a phone call'), 'green'),
      ]),
  },
  {
    id: 'event-storming',
    group: 'ddd',
    pl: 'Event Storming: poziom procesu',
    en: 'Event Storming: process level',
    dpl: 'Legenda, oś czasu i przykładowy przepływ',
    den: 'Legend, timeline and a sample flow',
    make: (L) =>
      mk([
        ...legend(
          [
            [L('Zdarzenie', 'Event'), 'orange', 110, 110],
            [L('Polecenie', 'Command'), 'blue', 110, 110],
            [L('Aktor', 'Actor'), 'yellow', 70, 70],
            [L('Reguła: gdy… to…', 'Policy: whenever… then…'), 'violet', 200, 110],
            [L('System zewnętrzny', 'External system'), 'pink', 200, 110],
            [L('Model odczytu', 'Read model'), 'green', 110, 110],
            [L('Punkt zapalny', 'Hot spot'), 'coral', 110, 110],
          ],
          960,
          L('Legenda', 'Legend'),
        ),
        F(320, 0, 1700, 960, L('Oś czasu', 'Timeline')),
        {
          t: 'line',
          from: { x: 350, y: 900 },
          to: { x: 1990, y: 900 },
          ls: 'straight',
          stroke: 'gray',
          sw: 3,
          a1: 'triangle',
          text: L('czas', 'time'),
        },
        S(370, 330, L('Klient', 'Customer'), 'yellow', 80, 80),
        S(460, 300, L('Zleć przelew', 'Order transfer'), 'blue'),
        S(630, 300, L('System płatności', 'Payment system'), 'pink', 200, 150),
        S(850, 300, L('Przelew zlecony', 'Transfer ordered'), 'orange'),
        S(
          1020,
          300,
          L('Gdy przelew zlecony, to sprawdź limit', 'Whenever a transfer is ordered, check the limit'),
          'violet',
          200,
          150,
        ),
        S(1240, 300, L('Sprawdź limit', 'Check limit'), 'blue'),
        S(1410, 300, L('Limit przekroczony', 'Limit exceeded'), 'orange'),
        S(1410, 480, L('Kto decyduje o wyjątku?', 'Who decides on exceptions?'), 'coral'),
      ]),
  },
  {
    id: 'event-storming-design',
    group: 'ddd',
    pl: 'Event Storming: poziom projektu',
    en: 'Event Storming: design level',
    dpl: 'Polecenie, agregat, zdarzenie, reguła, model odczytu',
    den: 'Command, aggregate, event, policy, read model',
    make: (L) =>
      mk([
        ...legend(
          [
            [L('Zdarzenie', 'Event'), 'orange', 110, 110],
            [L('Polecenie', 'Command'), 'blue', 110, 110],
            [L('Agregat: pilnuje reguł', 'Aggregate: guards the rules'), 'yellow', 220, 120],
            [L('Aktor', 'Actor'), 'yellow', 70, 70],
            [L('Reguła: gdy… to…', 'Policy: whenever… then…'), 'violet', 200, 110],
            [L('Model odczytu', 'Read model'), 'green', 110, 110],
            [L('System zewnętrzny', 'External system'), 'pink', 200, 110],
            [L('Punkt zapalny', 'Hot spot'), 'coral', 110, 110],
          ],
          1090,
          L('Legenda', 'Legend'),
        ),
        F(
          320,
          0,
          1900,
          1090,
          L(
            'Przepływ: aktor czyta model, wydaje polecenie, agregat ogłasza zdarzenie',
            'Flow: an actor reads a model, gives a command, the aggregate announces an event',
          ),
        ),
        S(360, 220, L('Klient', 'Customer'), 'yellow', 80, 80),
        S(360, 320, L('Saldo i limity', 'Balance and limits'), 'green'),
        S(540, 320, L('Zleć przelew', 'Order transfer'), 'blue'),
        S(720, 320, L('Rachunek', 'Account'), 'yellow', 270, 150),
        S(1020, 320, L('Przelew zlecony', 'Transfer ordered'), 'orange'),
        S(
          1200,
          320,
          L('Gdy przelew zlecony, to zablokuj środki', 'Whenever a transfer is ordered, hold the funds'),
          'violet',
          270,
          150,
        ),
        S(1500, 320, L('Zablokuj środki', 'Hold funds'), 'blue'),
        S(1680, 320, L('Rachunek', 'Account'), 'yellow', 270, 150),
        S(1980, 320, L('Środki zablokowane', 'Funds held'), 'orange'),
        S(720, 500, L('Co, gdy saldo zmieni się w trakcie?', 'What if the balance changes meanwhile?'), 'coral'),
      ]),
  },
  {
    id: 'example-mapping',
    group: 'ddd',
    pl: 'Example mapping',
    en: 'Example mapping',
    dpl: 'Historia, reguły, przykłady i pytania',
    den: 'A story, its rules, examples and questions',
    make: (L) =>
      mk([
        F(0, 0, 1480, 760, L('Jedna historia', 'One story')),
        S(40, 40, L('Historia: jako klient chcę…', 'Story: as a customer I want…'), 'yellow', 420, 110),
        ...[0, 1, 2].flatMap((i) => [
          S(40 + i * 340, 200, `${L('Reguła', 'Rule')} ${i + 1}`, 'blue', 300, 110),
          S(40 + i * 340, 330, L('Przykład: gdy… wtedy…', 'Example: when… then…'), 'green', 300, 110),
          S(40 + i * 340, 460, '', 'green', 300, 110),
        ]),
        S(
          1120,
          200,
          L('Pytanie, na które nikt tu nie zna odpowiedzi', 'A question nobody here can answer'),
          'coral',
          300,
          110,
        ),
        T(
          40,
          700,
          L(
            'Żółta: historia. Niebieskie: reguły. Zielone: przykłady. Czerwone: pytania. Dużo czerwonych oznacza, że historia nie jest gotowa.',
            'Yellow: the story. Blue: rules. Green: examples. Red: questions. Many red notes mean the story is not ready.',
          ),
          16,
          1400,
          { tc: 'gray' },
        ),
      ]),
  },
  {
    id: 'roadmap',
    group: 'plan',
    pl: 'Teraz, potem, później',
    en: 'Now, next, later',
    dpl: 'Mapa drogowa bez dat',
    den: 'A roadmap without dates',
    make: (L) =>
      mk(
        areas([
          [
            L('Teraz', 'Now'),
            L('Nad tym pracujemy. Mało i konkretnie.', 'We work on this. Few and specific.'),
            'green',
          ],
          [
            L('Potem', 'Next'),
            L('To jest następne. Wiemy już dość dużo.', 'This comes next. We know quite a lot.'),
            'blue',
          ],
          [L('Później', 'Later'), L('Kierunek, nie obietnica.', 'A direction, not a promise.'), 'gray'],
        ]),
      ),
  },
  {
    id: 'backcasting',
    group: 'plan',
    pl: 'Od przyszłości do dziś',
    en: 'Backcasting',
    dpl: 'Opisujecie dobry finał i idziecie wstecz, krok po kroku',
    den: 'Describe a good ending and walk back from it, step by step',
    plan: [
      [3, 10, 'write'],
      [2, 10, 'talk'],
      [1, 10, 'talk'],
      [0, 15, 'talk'],
    ],
    make: (L) =>
      mk([
        ...areas([
          [
            L('Najbliższy miesiąc', 'The next month'),
            L('Od czego zaczynamy? Tu kończy się droga wstecz.', 'Where do we start? The walk back ends here.'),
            'green',
          ],
          [
            L('Za pół roku', 'In half a year'),
            L('Co musi być gotowe, żeby rok się udał?', 'What has to be ready for the year to work out?'),
            'blue',
          ],
          [
            L('Za rok', 'In a year'),
            L(
              'Co musi się stać wcześniej, żeby finał był możliwy?',
              'What has to happen first to make the ending possible?',
            ),
            'violet',
          ],
          [
            L('Za trzy lata: udało się', 'In three years: it worked'),
            L('Zacznijcie tutaj. Co widać, co mówią ludzie?', 'Start here. What can be seen, what do people say?'),
            'yellow',
          ],
        ]),
        {
          t: 'line',
          from: { x: 2260, y: 760 },
          to: { x: 20, y: 760 },
          ls: 'straight',
          stroke: 'teal',
          sw: 4,
          a1: 'triangle',
          text: L('kierunek pracy', 'direction of work'),
        },
      ]),
  },
  {
    id: 'stakeholders',
    group: 'plan',
    pl: 'Mapa interesariuszy',
    en: 'Stakeholder map',
    dpl: 'Wpływ i zainteresowanie: z kim pracować, kogo informować',
    den: 'Power and interest: whom to work with, whom to inform',
    make: (L) =>
      mk(
        quad(
          [
            [
              L('Dbać o zadowolenie', 'Keep satisfied'),
              L('Duży wpływ, małe zainteresowanie.', 'High power, low interest.'),
              'orange',
            ],
            [
              L('Współpracować blisko', 'Work closely'),
              L('Duży wpływ, duże zainteresowanie.', 'High power, high interest.'),
              'green',
            ],
            [L('Obserwować', 'Watch'), L('Mały wpływ, małe zainteresowanie.', 'Low power, low interest.'), 'gray'],
            [
              L('Informować', 'Keep informed'),
              L('Mały wpływ, duże zainteresowanie.', 'Low power, high interest.'),
              'blue',
            ],
          ],
          L('zainteresowanie rośnie w prawo →', 'interest grows to the right →'),
          L('↑ wpływ', '↑ power'),
        ),
      ),
  },
  {
    id: 'raci',
    group: 'plan',
    pl: 'RACI',
    en: 'RACI',
    dpl: 'Kto wykonuje, kto odpowiada, kogo pytamy, kogo informujemy',
    den: 'Who does it, who answers for it, whom we ask, whom we tell',
    make: (L) =>
      mk([
        ...(
          [
            ['R', L('wykonuje', 'does the work'), 'blue'],
            ['A', L('odpowiada za wynik, jedna osoba', 'answers for the result, one person'), 'orange'],
            ['C', L('pytamy o zdanie', 'we ask for their view'), 'green'],
            ['I', L('informujemy', 'we keep them informed'), 'gray'],
          ] as const
        ).map(([k, t, c], i): P => SH(i * 280, 0, 260, 80, `${k}: ${t}`, 'round', c, { fs: 17 })),
        TB(
          0,
          120,
          1100,
          [
            [L('Zadanie', 'Task'), ...[1, 2, 3, 4].map((n) => `${L('Osoba', 'Person')} ${n}`)],
            [L('Pierwsze zadanie', 'First task'), 'R', 'A', 'C', 'I'],
            ...Array.from({ length: 6 }, () => ['', '', '', '', '']),
          ],
          [2, 1, 1, 1, 1],
          { rh: Array(8).fill(48) },
        ),
      ]),
  },
  {
    id: 'influence',
    group: 'analysis',
    pl: 'Kręgi wpływu',
    en: 'Circles of influence',
    dpl: 'Co zależy od nas, na co mamy wpływ, a co tylko obserwujemy',
    den: 'What we control, what we can influence, what we only watch',
    plan: [
      [0, 7, 'write'],
      [0, 10, 'group'],
      [1, 10, 'talk'],
    ],
    make: (L) =>
      mk([
        F(0, 0, 1240, 1000, L('Co nas teraz zajmuje?', 'What is on our minds?')),
        SH(40, 40, 1160, 920, '', 'ellipse', 'gray'),
        SH(230, 260, 780, 680, '', 'ellipse', 'yellow'),
        SH(400, 500, 440, 420, '', 'ellipse', 'green'),
        T(470, 90, L('Tylko obserwujemy', 'We only watch'), 20, 300, { align: 'center', bold: true }),
        T(470, 320, L('Mamy wpływ', 'We have influence'), 20, 300, { align: 'center', bold: true }),
        T(520, 560, L('Zależy od nas', 'We control it'), 20, 200, { align: 'center', bold: true }),
        ...areas(
          [
            [
              L('Następny krok', 'Next step'),
              L(
                'Co zrobimy z tym, co zależy od nas? O co kogo poprosimy?',
                'What do we do about what we control? Whom do we ask for what?',
              ),
              'blue',
              6,
            ],
          ],
          { x: 1280, h: 1000 },
        ),
      ]),
  },
  {
    id: 'force-field',
    group: 'analysis',
    pl: 'Analiza pola sił',
    en: 'Force field analysis',
    dpl: 'Co wspiera zmianę, a co ją hamuje (Kurt Lewin)',
    den: 'What drives a change and what holds it back (Kurt Lewin)',
    plan: [
      [0, 5, 'write'],
      [2, 5, 'write'],
      [1, 15, 'talk'],
    ],
    make: (L) =>
      mk([
        ...areas([
          [
            L('Siły za zmianą', 'Forces for the change'),
            L(
              'Co nas do niej pcha? Większa karteczka to większa siła.',
              'What pushes us towards it? A bigger note is a stronger force.',
            ),
            'green',
            6,
          ],
        ]),
        F(580, 0, 340, 700, L('Zmiana', 'The change')),
        S(
          620,
          150,
          L('Jaką zmianę rozważamy? Jedno zdanie.', 'Which change do we consider? One sentence.'),
          'yellow',
          260,
          200,
        ),
        SH(620, 420, 260, 70, '', 'arrow', 'green'),
        T(
          620,
          510,
          L(
            'Zwykle łatwiej osłabić hamulec, niż mocniej naciskać.',
            'Weakening a brake is usually easier than pushing harder.',
          ),
          16,
          260,
          { tc: 'gray', align: 'center' },
        ),
        ...areas(
          [
            [
              L('Siły przeciw zmianie', 'Forces against it'),
              L('Co ją zatrzymuje? Które hamulce da się osłabić?', 'What stops it? Which brakes can we weaken?'),
              'coral',
              6,
            ],
          ],
          { x: 960 },
        ),
      ]),
  },
  {
    id: 'pestel',
    group: 'analysis',
    pl: 'PESTEL',
    en: 'PESTEL',
    dpl: 'Otoczenie: polityka, gospodarka, ludzie, technika, przyroda, prawo',
    den: 'The world around us: politics, economy, people, technology, nature, law',
    make: (L) =>
      mk(
        areas(
          [
            [
              L('Polityka', 'Political'),
              L('Decyzje władz, dotacje, stabilność.', 'Government decisions, grants, stability.'),
              'violet',
            ],
            [
              L('Gospodarka', 'Economic'),
              L('Ceny, stopy procentowe, siła nabywcza.', 'Prices, interest rates, buying power.'),
              'blue',
            ],
            [
              L('Społeczeństwo', 'Social'),
              L('Zwyczaje, demografia, oczekiwania.', 'Habits, demography, expectations.'),
              'yellow',
            ],
            [
              L('Technika', 'Technological'),
              L('Co nowego jest możliwe? Co się starzeje?', 'What is newly possible? What is ageing?'),
              'teal',
            ],
            [
              L('Środowisko', 'Environmental'),
              L('Klimat, surowce, odpady, energia.', 'Climate, materials, waste, energy.'),
              'green',
            ],
            [
              L('Prawo', 'Legal'),
              L('Przepisy, umowy, obowiązki, terminy.', 'Regulations, contracts, duties, deadlines.'),
              'orange',
            ],
          ],
          { h: 480, per: 3 },
        ),
      ),
  },
];
