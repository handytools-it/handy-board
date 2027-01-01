// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** The help for people who use the board. Data only: how it looks is in pages/Help.tsx, how to add a topic is in docs/HELP.md.
 *  In a text, [Nowa tablica] is a label exactly as it stands on the screen and `Ctrl+D` is a key. tests/unit.test.ts checks that every label exists, in every language. */
export type Say = (pl: string, en: string) => string;
/** Who is reading. `role` is what the person may do on the board the help was opened from. */
/** `demo` is a demo account, `trial` a server that has the demo switched on. */
export type Who = {
  user: boolean;
  role?: 'view' | 'comment' | 'edit' | 'owner';
  local?: boolean;
  demo?: boolean;
  trial?: boolean;
  owner?: boolean;
  can?: string[];
  /** the demo that runs in the browser alone, without a server */ try?: boolean;
};
export type Topic = {
  id: string;
  title: string;
  lead: string;
  steps?: string[];
  points?: string[];
  tip?: string;
  words: string;
  see?: string[];
  keys?: boolean;
  /** with the table of who can do what */ rights?: boolean;
  for: (w: Who) => boolean;
};
export type Group = { id: string; title: string; topics: Topic[] };

const all = () => true,
  account = (w: Who) => w.user,
  guest = (w: Who) => !w.user;
const comments = (w: Who) => w.user || (!!w.role && w.role !== 'view'),
  edits = (w: Who) => w.user || w.role === 'edit' || w.role === 'owner';
/** People who lead a meeting on the board: the owner and co-hosts. A guest sees these topics once somebody made them a co-host. */
const leads = (w: Who) => w.user || w.role === 'owner';
/** Accounts with a password: not the demo and not the app on one's own computer. */
/** The program on one's own computer. */
const desk = (w: Who) => w.user && !!w.local,
  hosted = (w: Who) => w.user && !w.local;
const full = (w: Who) => w.user && !w.demo && !w.local,
  runs =
    (...p: string[]) =>
    (w: Who) =>
      full(w) && p.some((x) => !!w.can?.includes(x));

export const groups = (L: Say): Group[] => [
  {
    id: 'start',
    title: L('Pierwsze kroki', 'First steps'),
    topics: [
      {
        id: 'first',
        for: account,
        title: L('Pierwsza tablica', 'Start your first board'),
        lead: L(
          'Tablica to kartka bez granic. Możesz pracować na niej samodzielnie albo jednocześnie z innymi.',
          'A board is an endless sheet where you can work alone or with others at the same time.',
        ),
        steps: [
          L('Na liście tablic kliknij [Nowa tablica].', 'On the boards list, click [New board].'),
          L(
            'Kliknij dwukrotnie puste miejsce i zacznij pisać, żeby dodać pierwszą karteczkę.',
            'Double-click an empty spot and start typing to create your first sticky note.',
          ),
          L('Kliknij nazwę tablicy u góry, żeby ją zmienić.', 'Click the board name at the top to rename it.'),
          L('Żeby zaprosić inne osoby, kliknij [Udostępnij].', 'To invite others, click [Share].'),
        ],
        tip: L(
          'Nie ma tu przycisku zapisywania. Każda zmiana zapisuje się automatycznie.',
          'There is no save button. Every change is saved automatically.',
        ),
        words: L(
          'start początek nowa tablica założyć utworzyć zapisać zapis pierwsze kroki',
          'start begin new board create make save',
        ),
        see: ['screen', 'note', 'template'],
      },
      {
        id: 'guest',
        for: guest,
        title: L('Korzystanie z tablicy jako gość', 'Use a board as a guest'),
        lead: L(
          'Korzystasz z tablicy przez link. To, co możesz na niej robić, zależy od osoby, która go udostępniła.',
          'You joined using a link. What you can do depends on the person who shared it with you.',
        ),
        points: [
          L(
            'Zawsze możesz przeglądać tablicę, wyszukiwać na niej treści, dołączać do prezentacji i podnosić rękę.',
            'You can always browse the board, search it, join a presentation, and raise your hand.',
          ),
          L(
            'Napis [Tylko podgląd] u góry oznacza, że nie możesz nic zmienić.',
            'If [View only] appears at the top, you cannot make changes.',
          ),
          L(
            'Napis [Możesz komentować] oznacza, że oprócz komentowania możesz też głosować i dodawać reakcje do karteczek.',
            'If [You can comment] appears, you can also vote and add reactions to sticky notes.',
          ),
          L(
            'Jeśli po lewej stronie widzisz pasek narzędzi (m.in. z karteczką i tekstem), możesz edytować tablicę.',
            'If you see the left toolbar with tools like sticky notes and text, you can edit the board.',
          ),
        ],
        tip: L(
          'Zapisz sobie ten link. W tej samej przeglądarce wrócisz nim na tablicę.',
          'Save the link. Opening it in the same browser brings you back to this board.',
        ),
        words: L(
          'gość link uprawnienia prawa nie mogę edytować tylko podgląd dostęp',
          'guest link rights permission cannot edit view only read only',
        ),
        see: ['screen', 'move', 'hand'],
      },
      {
        id: 'screen',
        for: all,
        title: L('Układ ekranu tablicy', 'Find your way around the screen'),
        lead: L(
          'Każda funkcja ma swoje stałe miejsce. Najedź kursorem na ikonę, żeby zobaczyć jej nazwę.',
          'Every feature has a fixed place. Hover over any icon to see its name.',
        ),
        points: [
          L(
            'Lewy górny róg: nazwa tablicy oraz strzałka otwierająca [Menu tablicy].',
            'Top left: the board name and the [Board menu] arrow next to it.',
          ),
          L(
            'Po lewej stronie: narzędzia do dodawania elementów. [Pokaż nazwy] na dole paska wyświetla podpisy ikon.',
            'Left side: tools for adding elements. [Show names] at the bottom of the toolbar displays labels next to the icons.',
          ),
          L(
            'Środek górnego paska: narzędzia do pracy w grupie, na przykład głosowanie i podnoszenie ręki.',
            'Middle of the top bar: collaboration tools, such as voting and raising your hand.',
          ),
          L(
            'Prawy górny róg: osoby na tablicy, wyszukiwanie, komentarze i prezentacja.',
            'Top right: people on the board, search, comments, and presentations.',
          ),
          L('Prawy dolny róg: powiększenie i mapa.', 'Bottom right: zoom and the map.'),
        ],
        tip: L(
          'Na telefonie część przycisków znajdziesz w menu przy nazwie tablicy.',
          'On a phone, some buttons are located in the menu next to the board name.',
        ),
        words: L(
          'gdzie jest pasek ikony przyciski menu ekran interfejs układ nawigacja',
          'where is toolbar icons buttons menu screen interface layout navigation',
        ),
        see: ['move', 'keys'],
      },
      {
        id: 'move',
        for: all,
        title: L('Przesuwanie i powiększanie widoku', 'Move around and zoom'),
        lead: L(
          'Tablica nie ma granic, więc często będziesz przesuwać i powiększać widok.',
          'The board has no limits, so you will often move and zoom your view.',
        ),
        points: [
          L(
            'Mysz: kółko przewija tablicę, a `Ctrl` z kółkiem zmienia powiększenie.',
            'Mouse: scroll with the wheel, and hold `Ctrl` while scrolling to zoom.',
          ),
          L(
            'Przesuwanie: przytrzymaj `Spację` i przeciągnij tablicę albo wybierz narzędzie [Przesuwaj].',
            'Panning: hold `Space` and drag, or select [Pan].',
          ),
          L(
            'Ekran dotykowy: jednym palcem przesuwasz widok, a dwoma go powiększasz.',
            'Touchscreen: use one finger to pan and two fingers to zoom.',
          ),
          L(
            'Przycisk [Pokaż całość] w prawym dolnym rogu mieści na ekranie całą zawartość tablicy, a kliknięcie wartości procentowej obok przywraca powiększenie 100%.',
            '[Show everything] in the bottom-right corner fits the whole board on screen. Click the percentage next to it to return to 100%.',
          ),
          L(
            '[Mapa] pokazuje, w którym miejscu tablicy jesteś. Kliknij na niej dowolny obszar, żeby tam przejść. Na telefonie mapy nie ma.',
            '[Map] shows where you are on the board. Click any spot on it to jump there. There is no map on a phone.',
          ),
        ],
        words: L(
          'zoom przybliżyć oddalić skala przewijać scroll minimapa pusto zgubić się nic nie widać',
          'zoom in out scale scroll pan minimap lost empty see nothing',
        ),
        see: ['find', 'keys'],
      },
      {
        id: 'try',
        for: (w) => !!w.try,
        title: L('Demo w przeglądarce', 'Use the demo in your browser'),
        lead: L(
          'To demo działa w całości w Twojej przeglądarce. Nie potrzebuje konta ani serwera.',
          'This demo runs entirely in your browser. It needs no account and no server.',
        ),
        points: [
          L(
            'Tablice, obrazy i pliki PDF są zapisane tylko na tym urządzeniu. Znikną, gdy wyczyścisz dane przeglądarki, a w oknie prywatnym często już po zamknięciu karty.',
            'Boards, images and PDF files are kept only on this device. They go away when you clear the browser data, and in a private window often as soon as you close the tab.',
          ),
          L(
            'Żeby zachować tablicę, otwórz na liście tablic jej [Opcje] i wybierz [Pobierz jako plik]. Taki plik wczytasz w pełnej wersji programu.',
            'To keep a board, open its [Options] on the boards list and choose [Download as a file]. You can import that file into the full version of the app.',
          ),
          L(
            'Kliknij [Udostępnij] i wybierz [Otwórz drugą kartę], żeby zobaczyć, jak dwie osoby pracują na jednej tablicy.',
            'Click [Share] and choose [Open a second tab] to see two people working on one board.',
          ),
          L(
            '[Usuń wszystko] na liście tablic kasuje z tej przeglądarki wszystkie tablice i ustawienia demo.',
            '[Remove everything] on the boards list deletes all boards and settings of the demo from this browser.',
          ),
          L(
            'Zapraszanie osób linkiem, AI i agenci, podgląd wklejonych stron i odtwarzanie filmów wymagają serwera, więc tutaj ich nie ma.',
            'Inviting people with a link, AI and agents, previews of pasted pages and playing videos need a server, so they are not here.',
          ),
        ],
        words: L(
          'demo przeglądarka lokalnie zapis gdzie są dane usunąć prywatność bez internetu druga karta',
          'demo browser local storage where is my data delete privacy offline second tab',
        ),
        see: ['export', 'import', 'trash'],
      },
      {
        id: 'demo',
        for: (w) => w.user && !!w.demo,
        title: L('Wersja demo', 'Learn how the demo works'),
        lead: L(
          'Tablice w wersji demo działają jak zwykłe, ale nie są przechowywane na stałe.',
          'Demo boards work just like regular ones, but they are not kept permanently.',
        ),
        points: [
          L(
            'Wersja demo znika po kilku dniach od pierwszego wejścia, razem ze wszystkimi tablicami, także najnowszymi. Dokładną liczbę dni widać nad listą tablic.',
            'The demo is deleted a few days after your first visit, together with all its boards, the newest ones too. You can see the exact number of days above the boards list.',
          ),
          L(
            'Jeśli u góry ekranu widać zegar, pokazuje on, ile czasu zostało z tej wizyty.',
            'If you see a clock at the top, it shows how much time is left in this visit.',
          ),
          L(
            'Inne osoby możesz zaprosić linkiem z okna [Udostępnij].',
            'Invite others using a link from the [Share] window.',
          ),
          L(
            'Jeśli zależy Ci na tablicy, pobierz ją jako plik JSON, żeby wczytać ją później na innym serwerze.',
            'If you want to keep a board, download it as a JSON file so you can import it on another server later.',
          ),
        ],
        words: L(
          'demo próba konto próbne ile czasu zniknie wizyta testowe',
          'demo trial test account how long disappear visit',
        ),
        see: ['export', 'share'],
      },
    ],
  },
  {
    id: 'add',
    title: L('Dodawanie elementów', 'Adding elements'),
    topics: [
      {
        id: 'note',
        for: edits,
        title: L('Dodawanie karteczki', 'Add a sticky note'),
        lead: L(
          'Karteczka służy do zapisania jednej myśli. Wielkość tekstu dopasowuje się do niej automatycznie.',
          'A sticky note holds a single thought, and the text resizes automatically to fit.',
        ),
        steps: [
          L(
            'Kliknij dwukrotnie puste miejsce na tablicy albo wybierz [Karteczka] z lewego paska i kliknij w wybrane miejsce.',
            'Double-click an empty spot on the board, or select [Sticky note] from the left toolbar and click where you want it.',
          ),
          L(
            'Możesz pisać od razu. Żeby zakończyć, naciśnij `Esc`.',
            'Start typing right away, and press `Esc` when you finish.',
          ),
          L(
            'Naciśnij `Tab`, żeby utworzyć obok kolejną, połączoną karteczkę.',
            'Press `Tab` to create another connected sticky note beside it.',
          ),
        ],
        tip: L(
          'Przeciągnij bok karteczki, żeby ją poszerzyć. Kolor i rozmiar zmienisz na pasku przy zaznaczonej karteczce.',
          'Drag the side of a note to make it wider. You can change its colour and size from the toolbar next to the selected note.',
        ),
        words: L(
          'karteczka kartka klejka żółta notatka fiszka samoprzylepna dodać',
          'sticky note card yellow memo add write',
        ),
        see: ['paste', 'look', 'connect'],
      },
      {
        id: 'shape',
        for: edits,
        title: L('Dodawanie tekstu, kształtów i naklejek', 'Add text, shapes, or stickers'),
        lead: L(
          'Wewnątrz kształtu możesz wpisać tekst, ale możesz też dodać sam napis bez ramki.',
          'Shapes can contain text, or you can add standalone text without a frame.',
        ),
        steps: [
          L(
            'Wybierz [Tekst] albo [Kształt] z lewego paska. Naklejki znajdziesz pod przyciskiem [Wstaw].',
            'Select [Text] or [Shape] from the left toolbar. Stickers are under [Insert].',
          ),
          L('Wybierz, jak element ma wyglądać.', 'Choose how you want the element to look.'),
          L(
            'Kliknij wybrane miejsce na tablicy albo przeciągnij kursorem, żeby od razu ustalić rozmiar elementu.',
            'Click a spot on the board, or drag to set its size right away.',
          ),
        ],
        tip: L(
          'Żeby później zmienić tekst, zaznacz element i zacznij pisać.',
          'To edit the text later, select the element and start typing.',
        ),
        words: L(
          'napis tytuł nagłówek prostokąt kółko koło strzałka naklejka emoji ikona figura kształt tekst',
          'label title heading rectangle circle arrow sticker emoji icon figure shape stamp text',
        ),
        see: ['look', 'connect'],
      },
      {
        id: 'look',
        for: edits,
        title: L('Zmiana koloru, rozmiaru i tekstu', 'Change colour, size, and text style'),
        lead: L(
          'Gdy zaznaczysz element, pojawi się przy nim pasek z opcjami.',
          'Select an element to display a toolbar of options next to it.',
        ),
        points: [
          L(
            '[Kolor] zmienia tło, a [Linia] pozwala ustawić obrys, grubość i zakończenia strzałek.',
            '[Colour] changes the background, while [Line] sets the outline, thickness, and arrow ends.',
          ),
          L(
            'W [Wygląd tekstu] zmienisz rozmiar, pogrubienie, wyrównanie i kolor tekstu. Opcja [Dopasuj] automatycznie dobiera wielkość liter.',
            '[Text style] controls text size, bold, alignment, and colour. [Fit] chooses the text size automatically.',
          ),
          L(
            '[Rozmiar karteczki] ustawia ten sam rozmiar dla wszystkich zaznaczonych karteczek.',
            '[Note size] sets all selected sticky notes to the same size.',
          ),
          L(
            'Żeby zmienić rozmiar, przeciągnij róg elementu. Żeby obrócić element, przeciągnij kółko obok jego lewego dolnego rogu.',
            'Resize: drag a corner. Rotate: drag the round handle outside the bottom-left corner.',
          ),
        ],
        tip: L(
          'Zaznacz kilka elementów, żeby zmienić je wszystkie naraz.',
          'Select several elements to change them all at once.',
        ),
        words: L(
          'kolor czcionka font pogrubić kursywa większy mniejszy obrócić grubość rozmiar obrót wygląd tekstu',
          'color font bold italic bigger smaller rotate turn thickness colour resize style',
        ),
        see: ['select', 'note'],
      },
      {
        id: 'doc',
        for: edits,
        title: L('Pisanie dłuższego dokumentu', 'Write a longer document'),
        lead: L(
          'Dokument to strona z nagłówkami i listami umieszczona bezpośrednio na tablicy.',
          'A document is a page with headings and lists placed directly on the board.',
        ),
        steps: [
          L(
            'Kliknij [Wstaw], wybierz [Dokument], a następnie kliknij miejsce na tablicy.',
            'Click [Insert], select [Document], and click a spot on the board.',
          ),
          L(
            'Zacznij pisać. Nagłówki, listy i pogrubienie znajdziesz na pasku nad tekstem.',
            'Start writing. Headings, lists, and bold formatting are on the toolbar above the text.',
          ),
          L(
            'Przycisk [Duży ekran] powiększa widok, dając więcej miejsca do pisania.',
            'Click [Big screen] for more room to write.',
          ),
          L('Gdy skończysz, kliknij [Gotowe] albo naciśnij `Esc`.', 'When you finish, click [Done] or press `Esc`.'),
        ],
        words: L(
          'dokument artykuł notatka długi tekst nagłówek lista punktory edytor word',
          'document article long text heading list bullets editor word page',
        ),
        see: ['shape', 'pdf'],
      },
      {
        id: 'table',
        for: edits,
        title: L('Tworzenie tabeli', 'Create a table'),
        lead: L(
          'W komórkach możesz wpisywać tekst i układać karteczki, które będą się przesuwać razem z tabelą.',
          'You can type in cells and place sticky notes on them. The notes move along with the table.',
        ),
        steps: [
          L(
            'Kliknij [Wstaw], wybierz [Tabela], a następnie kliknij miejsce na tablicy.',
            'Click [Insert], select [Table], and click a spot on the board.',
          ),
          L(
            'Kliknij dwukrotnie komórkę i zacznij pisać. Klawisz `Tab` przesuwa kursor w prawo, a `Enter` w dół.',
            'Double-click a cell and start typing. Press `Tab` to move right and `Enter` to move down.',
          ),
          L(
            'Zaznacz tabelę i otwórz [Wiersze i kolumny], żeby dodać lub usunąć wiersze albo kolumny.',
            'Select the table and open [Rows and columns] to add or remove rows and columns.',
          ),
          L(
            'Przeciągnij linię między wierszami albo kolumnami, żeby zmienić ich rozmiar.',
            'Drag the divider between rows or columns to resize them.',
          ),
        ],
        tip: L(
          'Możesz też skopiować komórki z arkusza kalkulacyjnego i wkleić je na tablicę. Powstanie z nich gotowa tabela.',
          'Copy cells from a spreadsheet and paste them onto the board to create a table automatically.',
        ),
        words: L(
          'tabela tabelka arkusz excel wiersz kolumna komórka siatka',
          'table grid spreadsheet excel row column cell',
        ),
        see: ['paste', 'select'],
      },
      {
        id: 'card',
        for: edits,
        title: L('Tworzenie karty zadania', 'Create a task card'),
        lead: L(
          'Karta zadania pozwala zapisać osobę odpowiedzialną, termin i stan zadania.',
          'A task card keeps track of who is responsible, the due date, and the status.',
        ),
        steps: [
          L(
            'Kliknij [Wstaw], wybierz [Karta zadania], a następnie kliknij miejsce na tablicy.',
            'Click [Insert], select [Task card], and click a spot on the board.',
          ),
          L(
            'Wpisz treść zadania. Poniżej możesz uzupełnić pola [Kto], [Termin] oraz dodać etykiety.',
            'Enter what needs to be done. Below that, you can fill in [Who], [Due], and tags.',
          ),
          L('Wybierz stan: [Do zrobienia], [W toku] albo [Gotowe].', 'Select a status: [To do], [Doing], or [Done].'),
          L('Kliknij [Zapisz].', 'Click [Save].'),
        ],
        tip: L('Żeby edytować kartę później, kliknij ją dwukrotnie.', 'Double-click a task card to edit it later.'),
        words: L(
          'zadanie karta todo task termin osoba odpowiedzialna kanban lista zadań',
          'task card todo due date assignee person responsible kanban status',
        ),
        see: ['table', 'comment'],
      },
      {
        id: 'connect',
        for: edits,
        title: L('Łączenie elementów i tworzenie schematów', 'Connect elements and build diagrams'),
        lead: L(
          'Łącznik pozostaje przypięty do elementów i przesuwa się razem z nimi.',
          'Connectors stay attached to elements and move with them.',
        ),
        steps: [
          L(
            'Zaznacz element. Przy jego krawędziach pojawią się kropki.',
            'Select an element to reveal dots along its edges.',
          ),
          L('Przeciągnij od wybranej kropki do drugiego elementu.', 'Drag from a dot to another element.'),
          L(
            'Możesz też puścić przycisk myszy nad pustym miejscem, żeby od razu utworzyć nowy, połączony element.',
            'You can also release over an empty spot to create a new, already connected element.',
          ),
        ],
        points: [
          L(
            'Mapa myśli: przy zaznaczonym elemencie `Tab` dodaje odnogę, a `Shift+Tab` kolejną obok niej.',
            'Mind map: with an element selected, press `Tab` to add a branch and `Shift+Tab` to add another beside it.',
          ),
          L(
            'Schemat z tekstu: kliknij [Wstaw], a potem [Diagram lub lista z tekstu]. Lista z wcięciami zamieni się w mapę myśli.',
            'Diagram from text: click [Insert], then select [Diagram or list from text]. An indented list turns into a mind map.',
          ),
        ],
        words: L(
          'strzałka łącznik linia połączenie schemat diagram przepływ mapa myśli mermaid proces',
          'arrow connector line link join flow chart diagram mind map mermaid process',
        ),
        see: ['draw', 'shape'],
      },
      {
        id: 'draw',
        for: edits,
        title: L('Rysowanie i tworzenie linii', 'Draw and add lines'),
        lead: L(
          'Pisak, zakreślacz i gumkę znajdziesz pod jednym przyciskiem na lewym pasku.',
          'The pen, highlighter, and eraser share one button on the left toolbar.',
        ),
        points: [
          L(
            'Wybierz [Pisak i gumka], ustaw kolor oraz grubość i zacznij rysować.',
            'Select [Pen and eraser], pick a colour and thickness, and start drawing.',
          ),
          L(
            '[Gumka] usuwa wyłącznie rysunki. Pozostałe elementy tablicy zostają nietknięte.',
            '[Eraser] removes drawings only and leaves other board elements untouched.',
          ),
          L(
            'Prosta lub wygięta linia: otwórz [Łącznik i linia] i wybierz [Linia lub krzywa], a potem przeciągnij kropkę na linii, żeby ją wygiąć.',
            'Straight or curved line: open [Connector and line] and select [Line or curve], then drag a dot on the line to bend it.',
          ),
        ],
        tip: L(
          'Naciśnij `Esc` albo wybierz [Zaznacz], żeby wyłączyć pisak.',
          'Press `Esc` or click [Select] to stop drawing.',
        ),
        words: L(
          'rysować pisak długopis ołówek mazak marker gumka wymazać krzywa szkic zakreślacz linia',
          'draw pen pencil marker highlighter eraser erase curve sketch freehand',
        ),
        see: ['connect'],
      },
    ],
  },
  {
    id: 'files',
    title: L('Obrazy, pliki i odnośniki', 'Images, files, and links'),
    topics: [
      {
        id: 'picture',
        for: edits,
        title: L('Wstawianie obrazów', 'Add an image'),
        lead: L(
          'Tablica obsługuje obrazy w formatach PNG, JPG, GIF i WebP.',
          'The board supports PNG, JPG, GIF, and WebP images.',
        ),
        steps: [
          L(
            'Przeciągnij plik na tablicę albo wklej obraz ze schowka.',
            'Drag an image file onto the board, or paste one from your clipboard.',
          ),
          L(
            'Na telefonie wybierz [Wstaw], a potem [Obraz, GIF lub PDF].',
            'On a phone, tap [Insert] and select [Image, GIF or PDF].',
          ),
          L('Przeciągnij za róg obrazu, żeby zmienić jego rozmiar.', 'Drag a corner to resize the image.'),
        ],
        tip: L(
          'Animację GIF zatrzymasz przyciskiem [Zatrzymaj] na pasku przy obrazie.',
          'To stop an animated GIF, click [Pause] on the toolbar next to the image.',
        ),
        words: L(
          'zdjęcie obrazek grafika foto png jpg gif zrzut ekranu wgrać plik webp obraz',
          'photo image graphic png jpg gif screenshot upload file webp picture',
        ),
        see: ['pdf', 'lock'],
      },
      {
        id: 'pdf',
        for: edits,
        title: L('Praca z plikami PDF', 'Work with a PDF'),
        lead: L(
          'Plik PDF wyświetla się na tablicy jak strona, a w każdej chwili możesz go otworzyć i wygodnie przeczytać.',
          'A PDF sits on the board like a page, and you can also open it to read comfortably.',
        ),
        steps: [
          L('Przeciągnij plik na tablicę.', 'Drag a PDF file onto the board.'),
          L(
            'Strzałki na pasku pod dokumentem przełączają strony u wszystkich osób na tablicy.',
            'The arrows on the toolbar below the document turn the page for everyone.',
          ),
          L(
            'Przycisk [Otwórz dokument] otwiera plik do czytania tylko u Ciebie.',
            'Click [Open the document] to open it for reading just for you.',
          ),
        ],
        points: [
          L(
            'Podczas czytania możesz zaznaczyć fragment tekstu, do 600 znaków, i wybrać [Zrób karteczkę z zaznaczenia].',
            'While reading, select a passage of up to 600 characters and choose [Make a note from the selection].',
          ),
          L(
            'Opcja [Rozłóż strony na tablicy] układa strony w rzędach. W dokumencie dłuższym niż 20 stron wybierasz, które rozłożyć, najwyżej 60 naraz.',
            '[Lay pages out on the board] arranges the pages in rows. In a document longer than 20 pages you choose which ones, up to 60 at once.',
          ),
        ],
        words: L('pdf dokument strony czytać prezentacja slajdy plik', 'pdf document pages read slides file'),
        see: ['picture', 'export'],
      },
      {
        id: 'link',
        for: edits,
        title: L('Dodawanie odnośników i filmów', 'Add a link or video'),
        lead: L(
          'Wklejony adres strony zamienia się w kartę. Jeśli strona i serwer na to pozwalają, karta pokazuje też podgląd.',
          'A pasted web address turns into a card. If the page and the server allow it, the card also shows a preview.',
        ),
        steps: [
          L('Skopiuj adres strony i wklej go na tablicę.', 'Copy a web address and paste it onto the board.'),
          L(
            'Film z YouTube uruchomisz na karcie przyciskiem [Odtwórz film]. Odtwarza się tylko u Ciebie.',
            'To watch a YouTube video right on the card, click [Play the film]. It plays only for you.',
          ),
          L(
            'Odnośnik możesz też dodać do zwykłego elementu: zaznacz go, otwórz [Więcej] i wybierz [Dodaj odnośnik…].',
            'You can also attach a link to any regular element: select it, open [More], and choose [Add a link…].',
          ),
        ],
        tip: L(
          'Jeśli film prosi o zalogowanie się, kliknij [Prosi o logowanie?]. W programie na komputer nie ma tego przycisku: otwórz film na YouTube.',
          'If a video asks you to sign in, click [Asks to sign in?]. The program for a computer does not have this button: open the film on YouTube.',
        ),
        words: L(
          'link url adres strona www youtube wideo video film odnośnik',
          'url address website web page youtube video movie link film',
        ),
        see: ['paste'],
      },
      {
        id: 'paste',
        for: edits,
        title: L('Wklejanie list, arkuszy i tekstu', 'Paste lists, spreadsheets, or text'),
        lead: L(
          'Tablica rozpoznaje wklejane treści i automatycznie zamienia je w gotowe elementy.',
          'The board recognises what you paste and automatically turns it into ready-to-use elements.',
        ),
        points: [
          L(
            'Kilka krótkich linii tekstu: każda z nich trafia na osobną karteczkę. Długi tekst zostaje w całości jako jeden element.',
            'Several short lines of text: each line becomes a separate sticky note. A long text stays whole, as one element.',
          ),
          L(
            'Komórki z arkusza: zamieniają się w tabelę, najwyżej 500 wierszy i 60 kolumn.',
            'Spreadsheet cells: they turn into a table, up to 500 rows and 60 columns.',
          ),
          L('Adres strony: powstaje karta z odnośnikiem.', 'Web address: it turns into a link card.'),
          L(
            'Elementy z innej tablicy: na tym samym serwerze wklejają się razem z obrazami. Na inny serwer przenieś tablicę plikiem.',
            'Elements from another board: on the same server they paste along with their images. To move to another server, use a board file.',
          ),
        ],
        tip: L(
          'Jeśli nie korzystasz z klawiatury, otwórz [Menu tablicy] i wybierz [Wklej].',
          'Without a keyboard, open [Board menu] and select [Paste].',
        ),
        words: L(
          'wkleić kopiuj schowek ctrl v excel lista wiele karteczek naraz import',
          'paste copy clipboard ctrl v excel list many notes at once import',
        ),
        see: ['note', 'table', 'import'],
      },
    ],
  },
  {
    id: 'order',
    title: L('Porządek na tablicy', 'Keeping a board tidy'),
    topics: [
      {
        id: 'select',
        for: edits,
        title: L('Zaznaczanie, wyrównywanie i grupowanie', 'Select, align, and group elements'),
        lead: L(
          'Kilka zaznaczonych elementów możesz przesuwać i edytować jednocześnie.',
          'When you select multiple elements, you can move and edit them together.',
        ),
        points: [
          L(
            'Zaznaczanie wielu elementów: przeciągnij myszą od pustego miejsca albo klikaj elementy z przytrzymanym klawiszem `Shift`.',
            'Select multiple elements: drag across an empty area, or hold `Shift` while clicking.',
          ),
          L(
            'Opcja [Ułóż] wyrównuje elementy, ustawia między nimi równe odstępy oraz układa je [W siatkę] albo [Alfabetycznie i 1, 2, 3…].',
            '[Arrange] aligns elements, spaces them evenly, and sorts them [As a grid] or [By name and 1, 2, 3…].',
          ),
          L(
            'Przycisk [Zgrupuj] łączy elementy w jedną całość, a [Rozgrupuj] cofa grupowanie.',
            '[Group] keeps elements together as one unit, and [Ungroup] separates them again.',
          ),
          L('Przycisk [Powiel] tworzy kopię obok zaznaczenia.', '[Duplicate] creates a copy beside the selection.'),
        ],
        tip: L(
          'Podczas przesuwania elementy automatycznie się do siebie przyciągają. Przytrzymanie klawisza `Ctrl` chwilowo to wyłącza.',
          'Elements snap to each other as you move them. Hold `Ctrl` to temporarily turn snapping off.',
        ),
        words: L(
          'zaznaczyć wiele wyrównać równo odstępy sortować posortować alfabetycznie grupa kopiować powielić',
          'select many align even gaps sort alphabetical group copy duplicate',
        ),
        see: ['lock', 'frame'],
      },
      {
        id: 'lock',
        for: edits,
        title: L('Blokowanie elementów', 'Lock an element in place'),
        lead: L(
          'Blokada chroni przed przypadkowym przesunięciem, na przykład tła lub obrazów pod karteczkami.',
          'Locking prevents accidental movement. It is useful for backgrounds and images with sticky notes on top.',
        ),
        steps: [
          L('Zaznacz element i kliknij [Zablokuj].', 'Select the element and click [Lock].'),
          L(
            'Żeby móc go znowu przesuwać, zaznacz go i kliknij [Odblokuj].',
            'To move it again, select it and click [Unlock].',
          ),
        ],
        points: [
          L(
            'Właściciel tablicy i osoby współprowadzące mają w menu [Więcej] również opcję [Zablokuj, odblokują tylko prowadzący]. Taką blokadę zdejmie każda z tych osób.',
            'The board owner and co-hosts also have [Lock, only hosts can unlock] under [More]. Any of them can take such a lock off.',
          ),
          L(
            'Ramkę możesz zablokować razem ze wszystkimi elementami w środku, wybierając [Zablokuj z zawartością].',
            'To lock a frame together with everything inside it, select [Lock with contents].',
          ),
        ],
        words: L(
          'blokada zablokować kłódka przypiąć nie ruszać przesuwa się tło odblokuj',
          'lock padlock pin fixed do not move background unlock',
        ),
        see: ['cover', 'frame'],
      },
      {
        id: 'cover',
        for: leads,
        title: L('Zakrywanie i odsłanianie treści', 'Cover and reveal content'),
        lead: L(
          'Zasłona pozwala ukryć wybrane treści, na przykład odpowiedzi albo następny krok.',
          'A cover hides content until you are ready to show it, such as answers or the next step.',
        ),
        steps: [
          L(
            'Zaznacz element i kliknij [Zakryj treść] (w przypadku ramki: [Zakryj ramkę]).',
            'Select an element and click [Cover the content] (for a frame, click [Cover the frame]).',
          ),
          L(
            'Wszyscy uczestnicy widzą w tym miejscu tylko zasłonę z ikoną oka.',
            'Everyone sees only a cover with an eye icon in its place.',
          ),
          L(
            'Kiedy chcesz pokazać treść, zaznacz zasłonę i kliknij [Odsłoń].',
            'When you are ready to show it, select the cover and click [Reveal].',
          ),
        ],
        tip: L(
          'Zakrywa i odsłania właściciel tablicy albo osoba współprowadząca. Zakrytej ramki i tabeli, razem z tym, co na nich leży, nikt inny nie przesunie ani nie usunie. Zakryta treść jest jednak zapisana w przeglądarce każdej osoby, więc nie ukrywaj w ten sposób poufnych informacji.',
          "The board owner and co-hosts cover and reveal. Nobody else can move or delete a covered frame or table, or anything that lies on it. The covered content is still stored in everyone's browser, so do not use a cover for confidential information.",
        ),
        words: L(
          'ukryć schować zasłona oko tajne niespodzianka quiz odpowiedzi zakryć odsłonić',
          'hide cover secret eye surprise quiz answers reveal',
        ),
        see: ['private', 'lock', 'leading'],
      },
      {
        id: 'find',
        for: all,
        title: L('Wyszukiwanie na tablicy', 'Find content on a board'),
        lead: L(
          'Możesz wyszukiwać po słowach albo przejrzeć listę wszystkich elementów.',
          'Search by keyword or browse a list of everything on the board.',
        ),
        points: [
          L(
            'Kliknij ikonę lupy [Szukaj] albo naciśnij `Ctrl+F` i wpisz szukane słowo. Klawisz `Enter` przechodzi do następnego wyniku.',
            'Click the magnifying glass [Search] or press `Ctrl+F` and type a word. Press `Enter` to jump to the next result.',
          ),
          L(
            'W [Menu tablicy] znajdziesz opcję [Lista elementów]. Kliknij dowolną pozycję, żeby przenieść się w to miejsce na tablicy.',
            'Open [Board menu] and select [List of elements]. Click any item to jump directly to it on the board.',
          ),
        ],
        words: L(
          'szukaj wyszukać lupa spis lista ctrl f gdzie jest',
          'search magnifier list index ctrl f where is find',
        ),
        see: ['move'],
      },
      {
        id: 'undo',
        for: edits,
        title: L('Cofanie zmian i historia wersji', 'Undo changes or restore an older version'),
        lead: L('Prawie każdą zmianę możesz łatwo cofnąć.', 'Almost every change can be undone.'),
        points: [
          L(
            'Przyciski [Cofnij] i [Ponów] znajdują się obok nazwy tablicy, a na telefonie na dole ekranu. Cofasz nimi tylko własne zmiany.',
            '[Undo] and [Redo] are next to the board name (or at the bottom on a phone). They undo only your own changes.',
          ),
          L(
            'W [Menu tablicy] znajdziesz opcję [Historia wersji] (goście z linku jej nie mają). Nowa wersja zapisuje się automatycznie co 15 minut pracy.',
            'Open [Board menu] and select [Version history] (guests with a link do not have it). A version is saved automatically every 15 minutes of work.',
          ),
          L(
            'Przed wprowadzeniem większych zmian możesz kliknąć tam [Zapisz wersję] i nadać jej własną nazwę.',
            'Before making major changes, click [Save version] there and give it a name.',
          ),
          L(
            'Przycisk [Przywróć] cofa wszystkie elementy tablicy do wybranej wersji, a ich bieżący stan zostaje w historii. Komentarze i plan warsztatu się nie zmieniają. Przywraca właściciel tablicy albo osoba współprowadząca.',
            '[Restore] takes all elements of the board back to the chosen version and keeps their current state in the history. Comments and the workshop plan do not change. The board owner and co-hosts can restore.',
          ),
        ],
        words: L(
          'cofnij ctrl z historia wersja przywrócić odzyskać usunęło się pomyłka skasowane kopia ponów',
          'undo ctrl z history version restore recover deleted mistake backup redo',
        ),
        see: ['trash', 'ai-talk'],
      },
      {
        id: 'frame',
        for: edits,
        title: L('Dzielenie tablicy ramkami', 'Divide a board with frames'),
        lead: L(
          'Ramka grupuje elementy w jednym obszarze, a podczas prezentacji działa jak pojedynczy slajd.',
          'A frame groups elements into one section and doubles as a slide during presentations.',
        ),
        steps: [
          L(
            'Wybierz [Ramka] z lewego paska i narysuj ją na tablicy.',
            'Select [Frame] from the left toolbar and draw it on the board.',
          ),
          L('Kliknij dwukrotnie nazwę ramki, żeby ją zmienić.', 'Double-click the frame name to rename it.'),
          L(
            'Umieść elementy w środku. Będą się przesuwać razem z ramką.',
            'Place elements inside. They move along with the frame.',
          ),
          L(
            'Otwórz [Ramki i kolejność slajdów], żeby zmienić kolejność ramek, zakryć wybraną ramkę albo ją zablokować.',
            'Open [Frames and slide order] to reorder, cover, or lock frames.',
          ),
        ],
        words: L('ramka sekcja obszar slajd strona kolejność a4', 'frame section area slide page order a4'),
        see: ['present', 'export'],
      },
    ],
  },
  {
    id: 'workshop',
    title: L('Warsztat i prezentacja', 'Workshops and presentations'),
    topics: [
      {
        id: 'present',
        for: all,
        title: L('Prezentowanie tablicy jako slajdów', 'Present the board as slides'),
        lead: L(
          'Każda ramka to jeden slajd, poza zakrytymi i oznaczonymi do pominięcia.',
          'Every frame is one slide, except covered frames and those marked to be skipped.',
        ),
        steps: [
          L(
            'Kliknij [Prezentuj]. Jeśli nie prowadzisz tablicy, przycisk nazywa się [Pokaz slajdów u mnie].',
            'Click [Present]. If you do not lead the board, the button is called [Slides on my screen].',
          ),
          L(
            'Slajdy przełączasz strzałkami albo `Spacją`, a klawisz `Esc` kończy prezentację.',
            'Move between slides with the arrow keys or `Space`, and press `Esc` to exit.',
          ),
          L(
            'Gdy prowadzisz tablicę, pozostali widzą zaproszenie i mogą dołączyć, a przycisk [Prowadź] od razu wyświetli Twoje slajdy wszystkim naraz. W innym przypadku slajdy widzisz tylko Ty.',
            'If you lead the board, others see an invitation and can join, and [Lead] shows your slides to everyone at once. Otherwise only you see the slides.',
          ),
          L(
            '[Wskaźnik] pozwala wskazać wszystkim miejsce, o którym akurat mówisz.',
            'Use [Pointer] to highlight what you are talking about for everyone.',
          ),
        ],
        words: L(
          'prezentacja slajdy pokaz pełny ekran laser wskaźnik prowadzić',
          'presentation slides show full screen laser pointer lead',
        ),
        see: ['frame', 'follow', 'leading'],
      },
      {
        id: 'leading',
        for: all,
        title: L('Prowadzenie spotkania na tablicy', 'Who leads a meeting on the board'),
        lead: L(
          'Edytowanie tablicy i prowadzenie spotkania to dwie różne rzeczy. Spotkanie prowadzi właściciel tablicy i osoby, które współprowadzą.',
          'Editing a board and leading a meeting are two different things. The board owner and co-hosts lead the meeting.',
        ),
        points: [
          L(
            'Osoby prowadzące włączają timer, głosowanie, pytanie, koło losowania, plan warsztatu i pisanie prywatne. Pokazują też slajdy i wyniki wszystkim naraz.',
            'People who lead start the timer, a vote, a question, the picker wheel, the workshop plan and private writing. They also show slides and results to everyone at once.',
          ),
          L(
            'Tylko one zakrywają i odsłaniają treści, zmieniają nazwę tablicy i wracają do starszej wersji.',
            'Only they cover and reveal content, rename the board and go back to an older version.',
          ),
          L(
            'Pozostałe osoby biorą udział. Kto ma prawo do edycji, pisze. Kto może komentować, głosuje i odpowiada na pytania. Rękę i reakcję na ekranie wyśle każdy.',
            'Everyone else takes part. Those who can edit write. Those who can comment vote and answer questions. Anyone can raise a hand and send a reaction on the screen.',
          ),
          L(
            'Brakuje Ci którejś funkcji? Poproś właściciela tablicy o współprowadzenie.',
            'Is a feature missing for you? Ask the board owner to make you a co-host.',
          ),
        ],
        words: L(
          'prowadzący prowadzenie facylitator moderator uprawnienia brak przycisku nie mogę timer koło kto może',
          'facilitator leading host moderator rights missing button cannot timer wheel who can',
        ),
        see: ['present', 'hand'],
      },
      {
        id: 'plan',
        for: leads,
        title: L('Prowadzenie warsztatu według planu', 'Run a workshop with a plan'),
        lead: L(
          'Plan to lista kolejnych kroków. Tablica sama przenosi wszystkich we właściwe miejsce i uruchamia timer.',
          'A plan is a list of steps. The board moves everyone to the right place and starts the timer automatically.',
        ),
        steps: [
          L('Otwórz [Warsztat] i wybierz [Plan warsztatu].', 'Open [Workshop] and select [Workshop plan].'),
          L('Kliknij [Dodaj krok] albo [Zrób kroki z ramek].', 'Click [Add a step] or [Make steps from frames].'),
          L(
            'Dla każdego kroku ustaw czas w minutach, jego rodzaj oraz ramkę.',
            'For each step, set the duration in minutes, type, and frame.',
          ),
          L(
            'Kliknij [Rozpocznij warsztat], a po zakończeniu każdego kroku wybieraj [Dalej].',
            'Click [Start the workshop], then click [Next] as each step finishes.',
          ),
        ],
        tip: L(
          'W kroku [Pisanie w ciszy] karteczki pozostają ukryte przed innymi, aż przejdziesz do kroku innego rodzaju. Sam koniec czasu ich nie odsłania.',
          'During a [Silent writing] step, sticky notes stay hidden from others until you move on to a step of another kind. Running out of time does not reveal them.',
        ),
        words: L(
          'warsztat agenda plan kroki facylitacja prowadzący spotkanie scenariusz',
          'workshop agenda plan steps facilitation facilitator meeting script',
        ),
        see: ['timer', 'vote', 'private'],
      },
      {
        id: 'timer',
        for: leads,
        title: L('Włączanie timera', 'Start a timer'),
        lead: L('Wszyscy na tablicy widzą to samo odliczanie.', 'Everyone sees the same countdown.'),
        steps: [
          L('Otwórz [Warsztat] i wybierz [Ustaw timer…].', 'Open [Workshop] and select [Set a timer…].'),
          L(
            'Wpisz minuty i sekundy albo wybierz gotowy czas, a potem kliknij [Start].',
            'Enter minutes and seconds or pick a preset duration, then click [Start timer].',
          ),
          L(
            'Kliknij licznik u góry ekranu, żeby skorzystać z opcji [Pauza], [Dodaj minutę] lub [Anuluj timer].',
            'Click the timer at the top to access [Pause], [Add a minute], or [Cancel the timer].',
          ),
        ],
        tip: L(
          'Przez ostatnie 10 sekund słychać tykanie. Opcja [Wycisz u mnie] wyłącza dźwięk tylko u Ciebie.',
          'The timer ticks during the last 10 seconds. [Mute for me] turns off the sound just for you.',
        ),
        words: L(
          'timer minutnik stoper zegar czas odliczanie dźwięk tykanie',
          'timer countdown stopwatch clock time sound ticking',
        ),
        see: ['plan'],
      },
      {
        id: 'vote',
        for: comments,
        title: L('Głosowanie', 'Run a vote'),
        lead: L(
          'Dopóki głosowanie trwa, głosy innych osób pozostają ukryte.',
          "Other people's votes stay hidden while voting is in progress.",
        ),
        steps: [
          L(
            'Otwórz [Głosowanie i wyniki]. Właściciel tablicy albo osoba współprowadząca wybiera [Nowe głosowanie].',
            'Open [Voting and results]. The board owner or a co-host selects [New vote].',
          ),
          L(
            'Ustaw [Głosów na osobę], wybierz, na co głosujecie, a potem kliknij [Rozpocznij głosowanie].',
            'Set [Votes per person] and choose what to vote on, then click [Start the vote].',
          ),
          L(
            'Głosy oddaje się znakiem plusa w rogu elementu, a minus pozwala cofnąć głos.',
            'Everyone votes using the plus button in the corner of an element, and the minus button removes a vote.',
          ),
          L(
            'Na koniec kliknij [Zakończ głosowanie]. Wyniki wyświetlisz wszystkim przyciskiem [Pokaż u wszystkich].',
            'When finished, click [End the vote], then click [Show to everyone] to display the results.',
          ),
        ],
        tip: L(
          'Głosowanie zaczyna i kończy właściciel tablicy albo osoba współprowadząca. One też pokazują wyniki wszystkim. Poprzednie wyniki znajdziesz poniżej w sekcji [Zakończone głosowania].',
          'The board owner and co-hosts start and end a vote, and show its results to everyone. Previous results appear below under [Past votes].',
        ),
        words: L(
          'głosować głosowanie kropki punkty wybór ankieta decyzja wyniki ranking',
          'vote voting dots points choice poll decision results ranking',
        ),
        see: ['plan', 'hand', 'leading'],
      },
      {
        id: 'ask',
        for: comments,
        title: L('Zadawanie pytania', 'Ask a question'),
        lead: L(
          'Pytanie leży na tablicy jak karteczka. Wszyscy odpowiadają w tym samym czasie, a odpowiedzi nie mają podpisów.',
          'A question sits on the board like a sticky note. Everyone answers at the same time, and answers carry no names.',
        ),
        steps: [
          L(
            'Otwórz [Wstaw], wybierz [Pytanie] i jego rodzaj: [Wybór], [Słowa] albo [Skala]. Potem kliknij miejsce na tablicy.',
            'Open [Insert], choose [Question] and its kind: [Choice], [Words] or [Scale]. Then click a place on the board.',
          ),
          L(
            'Wpisz pytanie i kliknij [Zapisz]. W pytaniu z wyborem możesz zaznaczyć poprawne odpowiedzi. Uczestnicy zobaczą je dopiero z wynikiem, a prowadzący od razu.',
            'Type the question and click [Save]. In a choice question you can mark the right options. Participants see them only with the result, hosts at once.',
          ),
          L(
            'Kliknij [Zacznij]. Każda osoba odpowiada na karcie pytania albo po kliknięciu [Odpowiedz].',
            'Click [Begin]. Everyone answers on the card of the question, or after clicking [Answer].',
          ),
          L(
            'Kliknij [Pokaż wynik]. Wynik pojawia się u wszystkich w tej samej chwili.',
            'Click [Show the result]. Everyone sees the result at the same moment.',
          ),
        ],
        tip: L(
          'Dopóki nie ma wyniku, tablica pokazuje tylko liczbę odpowiedzi, a swoją odpowiedź można zmienić. [Od nowa] usuwa odpowiedzi i otwiera pytanie jeszcze raz. Pytanie dodaje, zaczyna i pokazuje jego wynik właściciel tablicy albo osoba współprowadząca. Większa karta mieści więcej słów.',
          'Until the result is shown, the board shows only how many people answered, and you can change your answer. [Start again] removes the answers and opens the question once more. The board owner and co-hosts add a question, start it and show its result. A bigger card has room for more words.',
        ),
        words: L(
          'pytanie ankieta quiz sondaż chmura słów skala ocena odpowiedź wybór anonimowo test',
          'question poll quiz survey word cloud scale rating answer choice anonymous test',
        ),
        see: ['vote', 'cover', 'leading'],
      },
      {
        id: 'private',
        for: leads,
        title: L('Pisanie prywatne', 'Write privately'),
        lead: L(
          'Każdy tworzy własne karteczki, a pozostali uczestnicy zobaczą je dopiero po odsłonięciu.',
          'Everyone writes their own sticky notes, and others see them only once they are revealed.',
        ),
        steps: [
          L('Otwórz [Warsztat] i wybierz [Pisanie prywatne].', 'Open [Workshop] and select [Private writing].'),
          L(
            'Każdy może teraz pisać. Nowe karteczki, karty zadań i teksty widzi na ekranie tylko ich autor.',
            "Start writing. New sticky notes, cards and texts show up only on their author's screen.",
          ),
          L(
            'Kliknij [Odsłoń] u góry ekranu, żeby pokazać wszystkie karteczki pozostałym.',
            'Click [Reveal] at the top to show all hidden notes to everyone.',
          ),
        ],
        tip: L(
          'Pisanie prywatne włącza i odsłania właściciel tablicy albo osoba współprowadząca. Pomaga pisać bez podglądania, ale nie jest sejfem: treść jest tylko zasłonięta na ekranach innych, więc nie wpisuj tu tajemnic.',
          'The board owner and co-hosts switch private writing on and reveal the notes. It lets people write without being watched, but it is not a safe: the text is only masked on other screens, so do not put secrets here.',
        ),
        words: L(
          'prywatne ukryte cicho burza mózgów brainstorm anonimowo podglądać',
          'private hidden silent brainstorm anonymous secret',
        ),
        see: ['cover', 'plan'],
      },
      {
        id: 'hand',
        for: all,
        title: L('Podnoszenie ręki i reakcje', 'Raise your hand or react'),
        lead: L('Możesz dać znać innym bez przerywania rozmowy.', 'Get attention or react without interrupting.'),
        points: [
          L(
            'Przycisk [Podnieś rękę] ustawia Cię w kolejce. Wszyscy widzą, kto czeka i w jakiej kolejności.',
            '[Raise your hand] places you in a queue so everyone can see who is waiting and in what order.',
          ),
          L(
            'Przycisk [Reakcja] wysyła emotikon, który na chwilę pojawia się na ekranie u wszystkich.',
            "[Reaction] sends an emoji that briefly appears on everyone's screen.",
          ),
          L(
            'Stała reakcja: zaznacz karteczkę i wybierz [Dodaj reakcję]. Wymaga to możliwości komentowania tablicy.',
            'Permanent reaction: select a sticky note and choose [Add a reaction]. You need permission to comment on the board.',
          ),
        ],
        tip: L(
          'Na małym ekranie osoby prowadzące tablicę znajdą te opcje w menu [Warsztat].',
          'On small screens, people who lead the board will find these options under [Workshop].',
        ),
        words: L(
          'ręka zgłosić się kolejka głos emoji emotka serce kciuk brawo lubię reakcja',
          'hand queue speak emoji heart thumb clap like react',
        ),
        see: ['vote', 'comment'],
      },
      {
        id: 'wheel',
        for: leads,
        title: L('Losowanie osoby albo słowa', 'Pick a person or word at random'),
        lead: L(
          'Koło losowania kręci się jednocześnie i tak samo na ekranach wszystkich uczestników.',
          "The wheel spins the same way on everyone's screen.",
        ),
        steps: [
          L('Otwórz [Warsztat] i wybierz [Koło losowania].', 'Open [Workshop] and select [Picker wheel].'),
          L(
            'Na liście od razu znajdują się osoby obecne na tablicy. Możesz dopisać kolejne pozycje, usunąć niepotrzebne albo wkleić kilka linii naraz.',
            'People currently on the board are already listed. Add or remove entries as you like, or paste multiple lines at once.',
          ),
          L('Kliknij [Zakręć].', 'Click [Spin].'),
        ],
        tip: L(
          'Opcja [Każdego losuj tylko raz] wyklucza z kolejnych losowań osoby, które zostały już wylosowane.',
          '[Draw everyone only once] excludes people who have already been picked.',
        ),
        words: L(
          'koło losowanie losować przypadkowo wybrać osobę ruletka kto pierwszy',
          'wheel random draw pick a person spin roulette who goes first',
        ),
        see: ['follow'],
      },
    ],
  },
  {
    id: 'people',
    title: L('Osoby i współpraca', 'People and collaboration'),
    topics: [
      {
        id: 'follow',
        for: all,
        title: L('Osoby na tablicy i podążanie za kimś', 'See who is here and follow someone'),
        lead: L(
          'Listę osób obecnych na tablicy znajdziesz w prawym górnym rogu.',
          'You can see everyone on the board in the top-right corner.',
        ),
        points: [
          L(
            'Otwórz [Osoby na tablicy] i kliknij wybraną osobę, żeby widzieć to samo co ona.',
            'Open [People on the board] and click someone to follow their view.',
          ),
          L(
            'Żeby przestać za kimś podążać, po prostu przesuń widok tablicy.',
            'To stop following, simply move the board yourself.',
          ),
          L(
            'Właściciel tablicy i osoby współprowadzące mogą wybrać [Przywołaj wszystkich do mnie].',
            'The board owner and co-hosts can select [Bring everyone to me].',
          ),
          L(
            'Opcja [Ukryj kursory innych u mnie] oczyszcza ekran, gdy na tablicy jest dużo osób.',
            '[Hide other cursors for me] reduces clutter on screen when many people are active.',
          ),
        ],
        words: L(
          'kto jest osoby uczestnicy śledzić podążać kursor przywołać wszyscy tu',
          'who is here people participants follow cursor bring gather everyone',
        ),
        see: ['present', 'hand'],
      },
      {
        id: 'comment',
        for: comments,
        title: L('Komentowanie i odpowiadanie', 'Comment and reply'),
        lead: L(
          'Komentarz przypina się do wybranego elementu i nie zmienia samej zawartości tablicy.',
          'Comments attach to elements without changing the board content.',
        ),
        steps: [
          L(
            'Zaznacz element i kliknij ikonę dymka [Skomentuj] albo naciśnij klawisz `C`.',
            'Select an element and click the [Comment] speech bubble, or press `C`.',
          ),
          L(
            'Wpisz treść i wyślij ją. Inni zobaczą znacznik przy tym elemencie.',
            'Type your message and send it. Others will see a marker next to the element.',
          ),
          L(
            'Wszystkie wątki znajdziesz w panelu [Komentarze]. Zakończoną dyskusję oznacz przyciskiem [Załatwione].',
            'All threads appear in the [Comments] panel. Click [Resolve] to mark a finished discussion.',
          ),
        ],
        tip: L(
          'Wpisz `@` i imię wybranej osoby, żeby zobaczyła, że o niej wspominasz.',
          "Type `@` followed by someone's name so they see you mentioned them.",
        ),
        words: L(
          'komentarz uwaga dymek odpowiedź wątek dyskusja wspomnieć oznaczyć',
          'comment remark bubble reply thread discussion mention',
        ),
        see: ['hand', 'ai-standing'],
      },
      {
        id: 'share',
        for: (w) => w.user && !w.local,
        title: L('Zapraszanie osób bez konta', 'Invite someone without an account'),
        lead: L(
          'Wystarczy wysłać link. Zaproszona osoba podaje tylko swoje imię.',
          'All you need is a link. The guest only has to enter a name.',
        ),
        steps: [
          L('Na tablicy kliknij [Udostępnij].', 'On the board, click [Share].'),
          L(
            'Włącz jeden z linków: [Podgląd], [Komentowanie] albo [Edycja].',
            'Turn on one of the links: [View], [Comment], or [Edit].',
          ),
          L('Kliknij [Kopiuj] i wyślij link w dowolny sposób.', 'Click [Copy] and send the link however you prefer.'),
        ],
        tip: L(
          'Każdy, kto ma link, może wejść na tablicę. Wyłącz link, gdy nie będzie już potrzebny, albo zabezpiecz tablicę hasłem lub poczekalnią.',
          'Anyone with the link can join. Turn it off when you no longer need it, or protect the board with a password or the waiting room.',
        ),
        words: L(
          'zaprosić udostępnić link gość bez konta podzielić się wysłać klient',
          'invite share link guest without account send client',
        ),
        see: ['door', 'members', 'space'],
      },
      {
        id: 'share-local',
        for: desk,
        title: L('Prowadzenie warsztatu z tego komputera', 'Host a workshop from this computer'),
        lead: L(
          'Tablice są na Twoim komputerze. Ty wybierasz, kto może na nie wejść, a goście korzystają z nich tylko wtedy, gdy program jest włączony.',
          'The boards live on your computer. You choose who can come in, and guests can use them only while the program is running.',
        ),
        steps: [
          L('Na tablicy kliknij [Udostępnij].', 'On the board, click [Share].'),
          L(
            'Wybierz [Osoby w tej samej sieci], gdy wszyscy korzystają z tego samego Wi-Fi, albo [Każda osoba z linkiem], gdy goście są gdzie indziej.',
            'Choose [People on the same network] when everyone is on the same Wi-Fi, or [Anyone with the link] when your guests are somewhere else.',
          ),
          L(
            'Gdy pojawi się zielona informacja, że tablice są otwarte, kliknij [Kopiuj link] i wyślij link gościom. Osobom w sali wygodniej będzie zeskanować kod: kliknij [Pokaż kod QR].',
            'When the green note says the boards are open, click [Copy the link] and send it to your guests. People in the room may prefer to scan a code: click [Show a QR code].',
          ),
          L('Po warsztacie wybierz [Tylko ja].', 'After the workshop, choose [Only me].'),
        ],
        points: [
          L(
            '[Poczekalnia] zatrzymuje nowe osoby, dopóki ich nie wpuścisz, a [Hasło do linków] chroni tablicę, gdy link trafi w niepowołane ręce.',
            '[Waiting room] holds new people until you let them in, and [Password for the links] protects the board if the link gets into the wrong hands.',
          ),
          L(
            'Zielona kropka na przycisku [Udostępnij] oznacza, że goście mogą wchodzić. Przycisk u góry listy tablic pokazuje to samo i zmienia, kto może wejść, dla wszystkich tablic naraz.',
            'A green dot on the [Share] button means guests can come in. The button at the top of the boards list shows the same and changes who can come in, for all boards at once.',
          ),
        ],
        tip: L(
          'Nie zamykaj programu ani klapy laptopa. Gdy komputer zaśnie albo program się zamknie, goście stracą połączenie. Zanim skończysz, sprawdź, czy nikt nie widzi ostrzeżenia o braku połączenia: jego ostatnie zmiany są jeszcze tylko w jego karcie.',
          'Do not close the program or the laptop lid. When the computer sleeps or the program closes, guests lose their connection. Before you finish, check that nobody sees a warning about the connection: their latest changes are still only in their own tab.',
        ),
        words: L(
          'zaprosić udostępnić link gość wifi sieć internet tunel warsztat prowadzić hostować kod qr telefon uśpienie',
          'invite share link guest wifi network internet tunnel local workshop host hosting qr code phone sleep',
        ),
        see: ['host-tunnel', 'host-trouble', 'door'],
      },
      {
        id: 'host-tunnel',
        for: desk,
        title: L('Wpuszczanie gości z internetu przez tunel', 'Let guests in from the internet through a tunnel'),
        lead: L(
          'Tunel daje Twojemu komputerowi tymczasowy adres w internecie. Nie potrzebujesz własnego serwera ani konta.',
          'A tunnel gives your computer a temporary address on the internet. You need no server of your own and no account.',
        ),
        points: [
          L(
            'Potrzebny jest mały, darmowy program cloudflared firmy Cloudflare. Handy Board nie pobiera go sam: gdy go brakuje, okno [Udostępnij] pokazuje, jak go zainstalować, i samo zauważa, że już jest.',
            'It needs a small free program called cloudflared, made by Cloudflare. Handy Board does not download it by itself: when it is missing, the [Share] window shows how to install it and notices by itself once it is there.',
          ),
          L(
            'Na Macu wklej w Terminalu `brew install cloudflared`. W systemie Windows pobierz plik ze strony Cloudflare, zmień jego nazwę na cloudflared.exe i przenieś go do folderu, który otwiera [Pokaż folder z tablicami].',
            'On a Mac, paste `brew install cloudflared` into Terminal. On Windows, download the file from the Cloudflare page, rename it to cloudflared.exe and move it into the folder that [Show the folder with boards] opens.',
          ),
          L(
            'Adres jest nowy przy każdym otwarciu tunelu, więc stary link przestaje działać. Zanim program pokaże link, sam sprawdza, czy nowy adres naprawdę odpowiada.',
            'The address is new each time the tunnel is opened, so the old link stops working. Before it shows the link, the program checks by itself that the new address really answers.',
          ),
          L(
            'Wszystko, co robią goście, przechodzi przez serwery firmy Cloudflare. Według jej opisu taki szybki tunel służy do prób, obsługuje do 200 zapytań naraz i nie ma gwarancji działania. Gdy prowadzisz warsztaty regularnie, użyj własnego adresu.',
            'Everything your guests do passes through the servers of Cloudflare. By its own description such a quick tunnel is meant for trying things out, handles up to 200 requests at a time and comes with no promise that it will work. If you run workshops regularly, use your own address.',
          ),
          L(
            'Masz własną domenę? Możesz mieć stały adres, bez czekania i bez limitu czasu. Opisuje to osobny temat.',
            'Do you have your own domain? You can have a permanent address, with no waiting and no time limit. A separate topic describes it.',
          ),
        ],
        words: L(
          'tunel cloudflare cloudflared internet zdalnie online adres publiczny domena instalacja brew',
          'tunnel cloudflare cloudflared internet remote online public address domain install brew',
        ),
        see: ['share-local', 'host-own', 'host-trouble'],
      },
      {
        id: 'host-ready',
        for: desk,
        title: L('Tunel gotowy przed warsztatem', 'Have the tunnel ready before a workshop'),
        lead: L(
          'Tunel jest jeden dla wszystkich tablic. Gdy połączysz go wcześniej, link do każdej tablicy masz od razu.',
          'There is one tunnel for all boards. Connect it early and the link to any board is there at once.',
        ),
        steps: [
          L(
            'Kliknij przycisk u góry listy tablic. Pokazuje, kto może teraz wejść.',
            'Click the button at the top of the boards list. It shows who can come in now.',
          ),
          L('Wybierz [Każda osoba z linkiem].', 'Choose [Anyone with the link].'),
          L(
            'Włącz [Łącz od razu po starcie programu], jeśli tunel ma być gotowy zawsze.',
            'Turn on [Connect as soon as the program starts] if you want the tunnel ready every time.',
          ),
        ],
        points: [
          L(
            'W polu [Tunel] wybierzesz inną firmę. Pinggy nie wymaga instalowania i jest gotowy po kilku sekundach, ale zamyka się po 60 minutach. Jeśli masz też cloudflared, goście przejdą wtedy sami na tunel Cloudflare, przygotowany w tle.',
            'Under [Tunnel] you can choose another company. Pinggy needs nothing to install and is ready in seconds, but it closes after 60 minutes. If you have cloudflared too, your guests move by themselves to a Cloudflare tunnel made ready in the background.',
          ),
          L(
            'Gotowy tunel nie pokazuje nikomu Twoich tablic. Goście wejdą tylko tam, dokąd dasz im link.',
            'A ready tunnel shows your boards to nobody. Guests only get where you give them a link to.',
          ),
        ],
        words: L(
          'tunel gotowy start automatycznie pinggy ngrok cloudflare szybko link dostawca',
          'tunnel ready start automatic pinggy ngrok cloudflare quick link provider',
        ),
        see: ['host-tunnel', 'share-local'],
      },
      {
        id: 'host-own',
        for: desk,
        title: L('Stały adres pod własną domeną', 'A permanent address on your own domain'),
        lead: L(
          'Warto, gdy często prowadzisz warsztaty: link jest zawsze ten sam, gotowy od razu i bez limitu czasu.',
          'Worth it if you host often: the link is always the same, ready at once and has no time limit.',
        ),
        steps: [
          L(
            'Potrzebna jest domena na Twoim koncie Cloudflare. Najszybciej kupić ją od razu tam: najtańsze kosztują kilka dolarów rocznie.',
            'You need a domain in your own Cloudflare account. The quickest way is to buy one there: the cheapest cost a few dollars a year.',
          ),
          L(
            'Kliknij przycisk u góry listy tablic i rozwiń [Stały adres we własnej domenie].',
            'Click the button at the top of the boards list and open [A permanent address in your own domain].',
          ),
          L(
            'Wpisz adres, na przykład board.example.com, i kliknij [Połącz z Cloudflare].',
            'Type the address, for example board.example.com, and click [Connect with Cloudflare].',
          ),
          L(
            'W przeglądarce wybierz swoją domenę i kliknij Authorize. Resztę zrobi program. Za pierwszym razem adres może być gotowy dopiero po kilku minutach.',
            'In the browser, pick your domain and press Authorize. The program does the rest. The first time, the address may take a few minutes to be ready.',
          ),
        ],
        points: [
          L(
            'Potem wystarczy [Każda osoba z linkiem]. Tunel włącza się sam.',
            'From then on [Anyone with the link] is enough. The tunnel starts by itself.',
          ),
          L(
            'Domenę kupioną gdzie indziej trzeba najpierw przenieść do Cloudflare: zmienia się jej serwery nazw. Sprawdź przedtem, czy przeniosły się wpisy strony i poczty, i dzień wcześniej wyłącz DNSSEC.',
            'A domain bought elsewhere has to be moved to Cloudflare first by changing its name servers. Check that the records for your website and e-mail were copied, and turn DNSSEC off a day earlier.',
          ),
        ],
        words: L(
          'własny adres domena stały link cloudflare tunel nazwa dns',
          'own address domain permanent link cloudflare tunnel name dns',
        ),
        see: ['host-tunnel', 'host-ready'],
      },
      {
        id: 'host-trouble',
        for: desk,
        title: L('Gdy goście nie mogą wejść na tablicę', 'When guests cannot get to the board'),
        lead: L(
          'Okno [Udostępnij] zawsze pokazuje, czy wejście dla gości działa, a jeśli nie, to dlaczego.',
          'The [Share] window always shows whether the way in for guests works and, if not, why.',
        ),
        points: [
          L(
            'Informacja o ponownym łączeniu oznacza, że tunel na chwilę stracił połączenie, na przykład po zmianie sieci albo wybudzeniu komputera. Goście wrócą na tablicę sami.',
            'A note about reconnecting means the tunnel lost its connection for a moment, for example after a change of network or after the computer woke up. Guests come back to the board by themselves.',
          ),
          L(
            'Informacja, że adres się zmienił, oznacza, że stary link już nie działa. Kliknij [Kopiuj link] i wyślij gościom nowy.',
            'A note that the address has changed means the old link no longer works. Click [Copy the link] and send your guests the new one.',
          ),
          L(
            'Gdy tunel nie działa, sprawdź połączenie z internetem i kliknij [Spróbuj ponownie]. Niektóre sieci firmowe i hotelowe blokują tunele: wtedy pomaga internet z telefonu.',
            'When the tunnel is not working, check the internet connection and click [Try again]. Some office and hotel networks block tunnels: sharing the internet from a phone helps then.',
          ),
          L(
            'W tej samej sieci goście muszą być połączeni z tym samym Wi-Fi co Ty. Gdy system zapyta, czy zezwolić programowi na połączenia przychodzące, zezwól.',
            'On the same network, guests have to be on the same Wi-Fi as you. When the system asks whether to allow incoming connections for the program, allow them.',
          ),
          L(
            'Informacja, że adres dla gości nie odpowiada, oznacza, że program do tunelu działa, ale goście by nie weszli. Kliknij [Spróbuj ponownie]. Jeśli to się powtarza, zaktualizuj program do tunelu albo zaproś gości w tej samej sieci.',
            'A note that the address for guests does not answer means that the tunnel program is running but guests would not get in. Click [Try again]. If it keeps happening, update the tunnel program or invite guests on the same network.',
          ),
        ],
        words: L(
          'nie działa błąd problem brak połączenia rozłączyło zerwało adres zmienił zapora firewall uśpienie łączenie',
          'not working error problem no connection disconnected dropped address changed firewall sleep reconnecting',
        ),
        see: ['share-local', 'host-tunnel'],
      },
      {
        id: 'members',
        for: full,
        title: L('Dodawanie osób z kontem do tablicy', 'Add someone with an account to a board'),
        lead: L(
          'Dodana osoba zobaczy tablicę na swojej liście.',
          'The board will appear directly on their boards list.',
        ),
        steps: [
          L('Na tablicy kliknij [Udostępnij].', 'On the board, click [Share].'),
          L(
            'W sekcji [Osoby z kontem] wpisz imię albo adres e-mail i określ, co ta osoba może robić.',
            'Under [People with an account], enter a name or email address and choose what they can do.',
          ),
          L('Kliknij [Dodaj].', 'Click [Add].'),
        ],
        points: [
          L(
            'Możesz też przekazać komuś własność tablicy. Wybierz przy tej osobie [Przekaż własność…].',
            'You can also transfer ownership of the board by selecting [Make owner…] next to a person.',
          ),
          L(
            'Jeśli pracujecie wspólnie nad wieloma tablicami, wygodniej będzie założyć przestrzeń.',
            'If you work together on many boards, creating a space is simpler.',
          ),
        ],
        words: L(
          'dodać osobę współpracownik uprawnienia rola właściciel przekazać oddać',
          'add person colleague rights role owner transfer hand over',
        ),
        see: ['space', 'share'],
      },
      {
        id: 'cohost',
        for: account,
        title: L('Współprowadzenie tablicy', 'Co-hosting a board'),
        lead: L(
          'Spotkanie na tablicy prowadzi właściciel i osoby, które współprowadzą. Osoba, która współprowadzi, ma te same funkcje tablicy co właściciel.',
          'The owner and co-hosts lead a meeting on the board. A co-host has the same board features as the owner.',
        ),
        steps: [
          L(
            'Poczekaj, aż ta osoba wejdzie na tablicę, albo dodaj ją w oknie [Udostępnij].',
            'Wait until the person joins the board, or add them in the [Share] window.',
          ),
          L(
            'Otwórz listę osób na górze tablicy i kliknij koronę przy imieniu.',
            'Open the list of people at the top of the board and click the crown next to the name.',
          ),
          L('Potwierdź przyciskiem [Nadaj].', 'Confirm with [Make co-host].'),
        ],
        points: [
          L(
            'Taka osoba może prowadzić warsztat, głosowanie i pytania, włączać timer i koło losowania, zakrywać treści, zdejmować blokady, zarządzać linkami, hasłem i poczekalnią, wypraszać osoby i wyznaczać kolejne do współprowadzenia.',
            'They can run the workshop, votes and questions, start the timer and the picker wheel, cover content, lift locks, manage links, the password and the waiting room, remove people and choose more co-hosts.',
          ),
          L(
            'Osoba, która tylko edytuje tablicę, tych funkcji nie ma, także gdy ma konto i została dodana w oknie [Udostępnij].',
            'Somebody who only edits the board does not have these features, also with an account and when added in the [Share] window.',
          ),
          L(
            'Konto nie jest potrzebne: współprowadzić może też gość z linku.',
            'No account is needed: a guest with a link can be a co-host too.',
          ),
          L(
            'Usunąć tablicę, oddać ją albo przenieść do przestrzeni może tylko właściciel.',
            'Only the owner can delete the board, hand it over or move it to a space.',
          ),
          L('Drugie kliknięcie korony odbiera współprowadzenie.', 'Clicking the crown again takes co-hosting away.'),
        ],
        words: L(
          'współprowadzący prowadzący pomocnik moderator korona uprawnienia',
          'co-host cohost host helper moderator crown rights',
        ),
        see: ['door', 'members', 'leading'],
      },
      {
        id: 'rights',
        for: all,
        rights: true,
        title: L('Kto co może na tablicy', 'Who can do what on a board'),
        lead: L(
          'Edycja to praca nad treścią. Spotkanie prowadzi właściciel tablicy i osoby, które ją współprowadzą.',
          'Editing is work on the content. A meeting is led by the owner of the board and its co-hosts.',
        ),
        points: [
          L(
            'Kto wchodzi z linku, ma prawo zapisane w tym linku: podgląd, komentowanie albo edycję.',
            'Somebody who comes with a link has the right of that link: view, comment or edit.',
          ),
          L(
            'Na tablicy w przestrzeni nie ma właściciela. Zastępują go osoby, które zarządzają tablicą.',
            'A board in a space has no owner. The people who manage the board take that place.',
          ),
        ],
        words: L(
          'uprawnienia prawa role tabela dostęp podgląd komentowanie edycja współprowadzący prowadzący właściciel gość co mogę nie mogę',
          'permissions rights roles table access view comment edit co-host host owner guest what can I do cannot',
        ),
        see: ['leading', 'hand'],
      },
      {
        id: 'door',
        for: account,
        title: L('Wpuszczanie i wypraszanie gości', 'Let guests in or remove them'),
        lead: L(
          'Gośćmi zarządza w oknie [Udostępnij] właściciel tablicy albo osoba, która ją współprowadzi.',
          'The board owner or a co-host manages guests in the [Share] window.',
        ),
        points: [
          L(
            '[Poczekalnia]: nowy gość czeka na wejście, dopóki nie klikniesz [Wpuść]. Osoby, które były tu wcześniej, wchodzą bez potwierdzenia.',
            '[Waiting room]: new guests wait until you click [Let in]. Returning guests enter automatically.',
          ),
          L(
            '[Hasło do linków]: nowe osoby wpisują je po otwarciu linku. Podaj je osobno, najlepiej innym sposobem niż link. Osoby, które były tu wcześniej, wchodzą bez hasła.',
            '[Password for the links]: new people enter it after opening a link. Send it separately, ideally not in the same message as the link. Returning guests are not asked for it.',
          ),
          L(
            'Żeby kogoś usunąć, znajdź tę osobę w sekcji [Goście z linku] i kliknij [Wyproś]. Możesz to zrobić również na liście osób. Osobie współprowadzącej najpierw odbierz tę rolę.',
            'To remove someone, find them under [Guests with a link] and click [Remove]. You can also do this from the people list. If they are a co-host, take that role away first.',
          ),
          L(
            'Wyproszona osoba natychmiast traci dostęp. Link nadal działa dla pozostałych, a poczekalnia włącza się automatycznie.',
            'Removed guests lose access immediately. The link keeps working for everyone else, and the waiting room turns on automatically.',
          ),
          L(
            'Zaszła pomyłka? Kliknij [Odblokuj] na liście [Wyproszeni].',
            'Removed someone by mistake? Click [Unblock] in the [Removed] list.',
          ),
        ],
        words: L(
          'wyprosić wyrzucić usunąć zablokować ban poczekalnia wpuścić gość hasło zabezpieczyć',
          'kick out remove block ban waiting room lobby let in guest password protect',
        ),
        see: ['share', 'share-local', 'follow'],
      },
    ],
  },
  {
    id: 'boards',
    title: L('Tablice i przestrzenie', 'Boards and spaces'),
    topics: [
      {
        id: 'name',
        for: leads,
        title: L('Zmiana nazwy i miniatury tablicy', "Change a board's name and thumbnail"),
        lead: L('Obie opcje znajdziesz w jednym oknie.', 'You can change both in the same window.'),
        steps: [
          L('Kliknij nazwę tablicy u góry.', 'Click the board name at the top.'),
          L('Wpisz nową nazwę.', 'Enter a new name.'),
          L(
            'Wybierz miniaturę: [Początek], [Całość] albo [Własny fragment].',
            'Choose a thumbnail view: [Beginning], [All of it], or [My own part].',
          ),
          L('Kliknij [Zapisz].', 'Click [Save].'),
        ],
        words: L(
          'nazwa zmienić nazwę przemianować tytuł miniatura podgląd okładka',
          'rename name title thumbnail preview cover',
        ),
        see: ['trash'],
      },
      {
        id: 'trash',
        for: account,
        title: L('Kopiowanie, usuwanie i odzyskiwanie tablic', 'Copy, delete, or restore a board'),
        lead: L(
          'Wszystkie te opcje znajdziesz w menu trzech kropek przy tablicy na liście.',
          'All of these options are in the three-dot menu next to a board on the list.',
        ),
        points: [
          L(
            'Opcja [Zrób kopię] tworzy osobną tablicę z tymi samymi elementami i plikami. Komentarze, plan warsztatu, głosy i odpowiedzi na pytania się nie kopiują.',
            '[Make a copy] creates a separate board with the same elements and files. Comments, the workshop plan, votes and answers to questions are not copied.',
          ),
          L(
            'Opcja [Przenieś do kosza] usuwa Twoją tablicę z listy. Po 30 dniach zostaje ona trwale usunięta.',
            '[Move to trash] removes your board from the list. After 30 days, it is permanently deleted.',
          ),
          L(
            'Żeby ją odzyskać, otwórz [Kosz] i kliknij [Przywróć]. Wróci z tymi samymi osobami i linkami co przedtem.',
            'To recover it, open [Trash] and click [Restore]. It comes back with the same people and links as before.',
          ),
          L(
            'Cudzej tablicy nie usuniesz, ale możesz ją opuścić: wybierz [Opuść tablicę].',
            'If a board belongs to someone else, you can only leave it using [Leave board].',
          ),
        ],
        words: L(
          'usunąć skasować kosz odzyskać przywrócić kopia duplikat opuścić',
          'delete remove trash bin recover restore copy duplicate leave',
        ),
        see: ['undo', 'export'],
      },
      {
        id: 'template',
        for: edits,
        title: L('Korzystanie z szablonów', 'Use a template'),
        lead: L(
          'Szablon to gotowy układ tablicy, na przykład retrospektywa albo mapa podróży klienta.',
          'A template is a ready-made layout, such as a retrospective or a customer journey map.',
        ),
        points: [
          L(
            'Nowa tablica: na liście tablic kliknij [Z szablonu].',
            'New board: on the boards list, click [From a template].',
          ),
          L(
            'Istniejąca tablica: kliknij [Wstaw] i wybierz [Szablon].',
            'Existing board: click [Insert] and select [Template].',
          ),
          L(
            'Język tekstów wybierz u góry okna, w polu [Język szablonu]. Język programu się nie zmieni.',
            'Choose the language of the texts at the top of the window, under [Language of the template]. The language of the app stays the same.',
          ),
          L(
            'Szablony do warsztatów mają też gotowy plan z czasami. Znajdziesz go pod przyciskiem [Warsztat]. Tablica, która ma już swój plan, zachowuje go. Na istniejącej tablicy plan doda właściciel albo osoba współprowadząca.',
            'Templates for workshops also bring a ready plan with times. You will find it under the [Workshop] button. A board that already has a plan keeps it. On an existing board, the plan comes along only for the owner and co-hosts.',
          ),
        ],
        tip: L(
          'Szablon składa się ze zwykłych elementów, więc możesz dowolnie zmieniać każdy jego fragment.',
          'A template is built from regular elements, so you can edit anything in it.',
        ),
        words: L(
          'szablon wzór gotowy retro retrospektywa swot kanban układ okr kapelusze disney metoda',
          'template pattern ready retro retrospective swot kanban layout okr hats disney method',
        ),
        see: ['first', 'plan'],
      },
      {
        id: 'export',
        for: all,
        title: L('Pobieranie tablicy jako PDF, obraz lub plik', 'Download a board as a PDF, image, or file'),
        lead: L('Otwórz [Menu tablicy] i znajdź w nim [Pobierz].', 'Open [Board menu] and find [Download].'),
        points: [
          L(
            'PDF: dobry do wydruku i wysłania. Możesz wybrać [Tylko ramki] albo [Cała tablica].',
            'PDF: ideal for printing and sharing. Choose [Only frames] or [The whole board].',
          ),
          L('PNG i SVG: jeden obraz całej tablicy.', 'PNG and SVG: a single image of the entire board.'),
          L('Markdown: sam tekst, dobry do notatek.', 'Markdown: plain text, useful for notes.'),
          L(
            'JSON: elementy tablicy z obrazami i plikami PDF (razem do 40 MB), do wczytania i dalszej edycji. Bez komentarzy, planu warsztatu, starszych wersji i głosów.',
            'JSON: the elements of the board with images and PDF files (up to 40 MB together), to import later and continue editing. Without comments, the workshop plan, older versions and votes.',
          ),
        ],
        words: L(
          'eksport zapisać wydrukować druk pdf png svg markdown json pobrać kopia zapasowa',
          'export save print pdf png svg markdown json download backup image',
        ),
        see: ['import', 'frame'],
      },
      {
        id: 'import',
        for: account,
        title: L('Wczytywanie tablicy z pliku', 'Import a board from a file'),
        lead: L(
          'W ten sposób przeniesiesz tablicę z innego serwera albo przywrócisz ją z własnej kopii.',
          'Use this to bring in a board from another server or restore your own backup.',
        ),
        steps: [
          L('Na liście tablic kliknij [Wczytaj plik].', 'On the boards list, click [Import file].'),
          L(
            'Wybierz plik JSON pobrany wcześniej z tablicy. Możesz wskazać kilka plików naraz albo plik .zip z kopią wszystkich tablic.',
            'Select a JSON file previously downloaded from a board. You can pick several files at once, or a .zip file with a copy of all boards.',
          ),
          L(
            'Tablica otworzy się jako nowa, razem z obrazami i plikami PDF, które były w pliku.',
            'It opens as a new board, with the images and PDF files that were in the file.',
          ),
        ],
        words: L(
          'import wczytać plik json przenieść otworzyć kopia zapasowa',
          'import load file json move open backup',
        ),
        see: ['export', 'paste', 'backup'],
      },
      {
        id: 'backup',
        for: desk,
        title: L('Kopia wszystkich tablic', 'Save a copy of all boards'),
        lead: L(
          'Jeden plik .zip z tablicami i ich obrazami. Przyda się przed zmianą komputera albo na wszelki wypadek.',
          'One .zip file with your boards and their images. Useful before you change computers, or just in case.',
        ),
        steps: [
          L('Otwórz [Ustawienia] i wybierz [Ten komputer].', 'Open [Settings] and select [This computer].'),
          L(
            'Kliknij [Zapisz kopię wszystkich tablic] i wskaż, gdzie zapisać plik.',
            'Click [Save a copy of all boards] and choose where to save the file.',
          ),
          L(
            'Żeby odzyskać tablice, na liście tablic kliknij [Wczytaj plik] i wskaż ten plik .zip.',
            'To get the boards back, click [Import file] on the boards list and pick that .zip file.',
          ),
        ],
        points: [
          L(
            'W kopii są też komentarze i plan warsztatu. Nie ma w niej tablic z kosza, starszych wersji, głosów ani ustawień. Jeśli coś było za duże i się nie zmieściło, wymienia to plik READ ME.txt w środku.',
            'The copy also holds comments and workshop plans. It does not hold boards from the trash, older versions, votes or settings. If something was too large to fit, the READ ME.txt file inside names it.',
          ),
          L(
            'Pełna kopia to cały folder z tablicami. Zamknij program, kliknij wcześniej [Pokaż folder z tablicami], żeby wiedzieć, gdzie jest, i skopiuj go w całości.',
            'A complete copy is the whole folder with the boards. Click [Show the folder with boards] first to learn where it is, close the program, and copy the whole folder.',
          ),
        ],
        words: L(
          'kopia zapasowa backup archiwum zip wszystkie tablice przenieść nowy komputer folder dane gdzie są',
          'backup copy archive zip all boards move new computer folder data where',
        ),
        see: ['import', 'export'],
      },
      {
        id: 'space',
        for: full,
        title: L('Tworzenie przestrzeni dla zespołu', 'Create a space for your team'),
        lead: L(
          'Przestrzeń to wspólne miejsce na tablice. Widzi je każda osoba, która do niej należy.',
          'A space is a shared place for boards. Everyone in it can see all of them.',
        ),
        steps: [
          L('Na liście tablic kliknij [Nowa przestrzeń].', 'On the boards list, click [New space].'),
          L(
            'Wpisz nazwę i dodaj wybrane osoby (muszą mieć konto na tym serwerze).',
            'Enter a name and add people (they need an account on this server).',
          ),
          L('Kliknij [Utwórz przestrzeń].', 'Click [Create the space].'),
          L(
            'Otwórz zakładkę nowej przestrzeni i utwórz tablicę. Od razu będzie wspólna.',
            "Open the space's tab and create a board. It is shared with everyone right away.",
          ),
        ],
        words: L(
          'przestrzeń zespół dział folder projekt wspólne grupa katalog',
          'space team department folder project shared group workspace',
        ),
        see: ['space-move', 'space-people'],
      },
      {
        id: 'space-people',
        for: full,
        title: L('Dodawanie osób do przestrzeni', 'Add people to a space'),
        lead: L(
          'Osoby dodaje opiekun przestrzeni. Na początku jest nim osoba, która ją utworzyła. Może to zrobić także ktoś, kto zarządza przestrzeniami na całym serwerze.',
          'A space lead adds people. At first, that is the person who created the space. Somebody who looks after spaces on the whole server can do it too.',
        ),
        steps: [
          L(
            'Na liście tablic otwórz zakładkę przestrzeni i kliknij przycisk z liczbą osób.',
            "On the boards list, open the space's tab and click the button showing the number of people.",
          ),
          L(
            'W polu [Dodaj osoby] wpisz imię albo adres e-mail, wybierz osobę z listy i kliknij [Dodaj].',
            'In the [Add people] field, enter a name or email address, select the person, and click [Add].',
          ),
          L(
            'Na liście poniżej wybierz rolę: [Uczestnik] albo [Opiekun].',
            'In the list below, choose a role: [Member] or [Space lead].',
          ),
        ],
        points: [
          L(
            'W tym samym oknie możesz też zmienić nazwę przestrzeni, opuścić ją albo usunąć.',
            'In the same window, you can also rename, leave, or delete the space.',
          ),
          L(
            'Przy usuwaniu wybierasz, gdzie mają trafić tablice z tej przestrzeni. Żadna nie zginie.',
            'When deleting a space, you choose where its boards move. None are lost.',
          ),
        ],
        words: L(
          'przestrzeń osoby członkowie opiekun uczestnik usunąć przestrzeń opuścić rola',
          'space people members lead member delete space leave role',
        ),
        see: ['space', 'space-move'],
      },
      {
        id: 'space-move',
        for: full,
        title: L('Przenoszenie tablicy do przestrzeni', 'Move a board to a space'),
        lead: L(
          'Po przeniesieniu tablica należy do przestrzeni, a nie wyłącznie do Ciebie.',
          'Once moved, the board belongs to the space rather than to you personally.',
        ),
        steps: [
          L(
            'Na liście tablic otwórz menu trzech kropek przy swojej tablicy i wybierz [Przenieś do…].',
            'On the boards list, open the three-dot menu next to your board and select [Move to…].',
          ),
          L(
            'Wybierz przestrzeń i określ, co mogą robić należące do niej osoby.',
            'Choose the space and set what its members can do.',
          ),
          L('Kliknij [Przenieś].', 'Click [Move].'),
        ],
        tip: L(
          'Przenieść tablicę poza przestrzeń może tylko jej opiekun.',
          'Only a space lead can move a board out of it.',
        ),
        words: L('przenieść przestrzeń folder zespół tablica oddać', 'move space folder team board give'),
        see: ['space', 'members'],
      },
    ],
  },
  {
    id: 'ai',
    title: L('AI i agenci', 'AI and agents'),
    topics: [
      {
        id: 'ai-talk',
        for: account,
        title: L('Korzystanie z asystenta AI', 'Ask the AI assistant for help'),
        lead: L(
          'Asystent widzi zawartość tablicy i może na niej pracować. Wymaga podłączonego modelu AI.',
          'The assistant can read the board and work on it, once you have an AI model connected.',
        ),
        steps: [
          L('Na tablicy kliknij [AI] albo naciśnij klawisz `/`.', 'On the board, click [AI] or press `/`.'),
          L(
            'Opisz, w czym ma pomóc. Zaznaczone elementy zostaną wysłane razem z wiadomością.',
            'Describe what you need. Any selected elements are sent along with your message.',
          ),
          L(
            'Gdy włączona jest opcja [Najpierw propozycja], zmiany czekają, aż klikniesz [Przyjmij] albo [Odrzuć].',
            'With [Drafts first] enabled, changes wait until you click [Accept] or [Reject].',
          ),
        ],
        tip: L(
          'W zakładce [Zmiany AI] znajdziesz 30 ostatnich zmian zrobionych przez AI. Przycisk [Cofnij całość] cofa wybraną zmianę w całości, także to, co ktoś potem poprawił w tych samych miejscach.',
          'The [AI changes] tab lists the last 30 changes made by the AI. [Undo all of it] reverts the whole of a chosen change, including what somebody corrected in the same places afterwards.',
        ),
        words: L(
          'ai sztuczna inteligencja asystent chat czat podsumuj grupuj pomoc bot',
          'ai artificial intelligence assistant chat summarise summarize group help bot',
        ),
        see: ['ai-key', 'agent', 'agent-desk'],
      },
      {
        id: 'ai-key',
        for: account,
        title: L('Podłączanie modelu AI', 'Connect an AI model'),
        lead: L(
          'Asystent korzysta z Twojego klucza od dostawcy AI albo z modelu, który ktoś udostępnił na tym serwerze. Klucze są przechowywane na serwerze w postaci zaszyfrowanej.',
          'The assistant uses your own key from an AI provider, or a model that somebody shared on this server. Keys are stored encrypted on the server.',
        ),
        steps: [
          L('Otwórz [Ustawienia] i wybierz [Modele AI].', 'Open [Settings] and select [AI models].'),
          L(
            'Najprościej wybrać [Połącz z OpenRouter]. Jeśli masz własny klucz, kliknij [Dodaj klucz lub model].',
            'The easiest option is [Connect OpenRouter]. If you already have your own key, select [Add a key or model].',
          ),
          L(
            'Kliknij [Sprawdź klucz i pokaż modele], wybierz model z listy i kliknij [Dodaj].',
            'Click [Check the key and show models], select a model, and click [Add].',
          ),
        ],
        tip: L(
          'Pamiętaj, że treść tablicy jest wtedy wysyłana do wybranego dostawcy, a darmowe modele mogą wykorzystywać ją do treningu.',
          'Keep in mind that board content is sent to that provider, and free models may use it for training.',
        ),
        words: L(
          'klucz api model openrouter openai claude gemini darmowy koszt',
          'key api model openrouter openai claude gemini free cost',
        ),
        see: ['ai-talk', 'agent', 'agent-desk'],
      },
      {
        id: 'agent',
        for: hosted,
        title: L('Zapraszanie własnego agenta na tablicę', 'Invite your own agent to a board'),
        lead: L(
          'Jeśli korzystasz z własnego agenta, na przykład Claude Code, może on pracować na tablicy bez klucza AI.',
          'If you use an agent such as Claude Code, it can work on the board without an AI key.',
        ),
        steps: [
          L(
            'Na tablicy kliknij [AI], a potem [Zaproś agenta] albo ikonę wtyczki u góry panelu.',
            'On the board, click [AI], then click [Invite an agent] or the plug icon at the top of the panel.',
          ),
          L(
            'Określ, co agent może robić, i kliknij [Przygotuj zaproszenie].',
            'Choose what the agent can do, then click [Prepare the invitation].',
          ),
          L(
            'Kliknij [Kopiuj zaproszenie] i wklej je swojemu agentowi.',
            'Click [Copy the invitation] and paste it into your agent.',
          ),
          L(
            'Wiadomości pisz do niego w panelu AI, a okno agenta pozostaw otwarte.',
            "Message it in the AI panel, and keep the agent's window open.",
          ),
        ],
        tip: L(
          'Zaproszenie dotyczy wyłącznie tej tablicy i jest ważne przez jeden dzień.',
          'The invitation applies only to this board and expires after one day.',
        ),
        points: [
          L(
            'Na cudzą tablicę zaprosisz agenta tylko za zgodą jej właściciela, bo treść tablicy trafia wtedy do wybranej przez Ciebie firmy AI.',
            'On somebody else’s board you can invite an agent only if its owner agrees, because what is on the board then goes to the AI company you chose.',
          ),
          L(
            'Właściciel włącza to w oknie [Udostępnij] opcją [Inni mogą używać własnego AI]. Na początku jest wyłączona. Dotyczy też asystenta, tokenów i webhooków.',
            'The owner turns on [Others may use their own AI] in the [Share] window. It starts switched off. It also covers the assistant, tokens and webhooks.',
          ),
        ],
        words: L(
          'agent claude code codex zaproszenie mcp robot bot',
          'agent claude code codex invitation mcp robot bot',
        ),
        see: ['agent-stay', 'ai-talk'],
      },
      {
        id: 'agent-desk',
        for: desk,
        title: L('Praca z agentem AI na tym komputerze', 'Work with an AI agent on this computer'),
        lead: L(
          'Agent zainstalowany na tym komputerze, na przykład Claude Code, może czytać Twoje tablice i na nich pracować. Nie potrzebuje klucza AI.',
          'An agent installed on this computer, such as Claude Code, can read your boards and work on them. It needs no AI key.',
        ),
        steps: [
          L(
            'Na tablicy kliknij [AI], a potem [Zaproś agenta]. Otworzy się okno [Praca z agentem].',
            'On the board, click [AI], then [Invite an agent]. The [Work with an agent] window opens.',
          ),
          L(
            'Wybierz program swojego agenta i skopiuj pokazane polecenia do Terminala albo do pliku ustawień tego programu.',
            "Pick your agent's program and copy the commands shown into a terminal or into that program's settings file.",
          ),
          L(
            'Gdy program poprosi o dostęp, w oknie Handy Board pojawi się pytanie. Wybierz, co agent może robić.',
            'When the program asks for access, a question appears in the Handy Board window. Choose what the agent may do.',
          ),
          L(
            'Skopiuj tekst spod nagłówka [2. Powiedz agentowi] i wklej go agentowi. Potem pisz do niego w panelu AI.',
            'Copy the text under [2. Tell the agent] and paste it to your agent. After that, write to it in the AI panel.',
          ),
        ],
        points: [
          L(
            'Lista [Podłączone programy] pokazuje, kto ma dostęp i kiedy ostatnio z niego korzystał. Kosz obok nazwy odbiera dostęp od razu.',
            'The [Connected programs] list shows who has access and when it was last used. The bin next to a name takes the access away at once.',
          ),
          L(
            'Agent łączy się tylko z tego komputera. Goście, także ci z tunelu, nie mają dostępu ani do agenta, ani do tej listy.',
            'An agent connects only from this computer. Guests, also those who come through a tunnel, can reach neither the agent nor this list.',
          ),
          L(
            'Programu nie ma na liście? Wybierz [Inny program]. Jeśli nie umie sam poprosić o dostęp, kliknij [utwórz token].',
            'Your program is not on the list? Choose [Another program]. If it cannot ask for access by itself, click [create a token].',
          ),
        ],
        tip: L(
          'Handy Board nie zmienia ustawień innych programów. Pokazuje tylko polecenia do skopiowania.',
          'Handy Board never changes the settings of other programs. It only shows commands to copy.',
        ),
        words: L(
          'agent claude code codex cursor vs code antigravity mcp robot bot podłączyć połączyć odłączyć token',
          'agent claude code codex cursor vs code antigravity mcp robot bot connect disconnect token',
        ),
        see: ['ai-talk', 'share-local'],
      },
      {
        id: 'agent-stay',
        for: hosted,
        title: L('Stałe podłączanie agenta lub programu', 'Connect an agent or app permanently'),
        lead: L(
          'Agenci łączą się przez MCP, a inne programy przez API.',
          'Agents connect over MCP, while other apps connect via the API.',
        ),
        steps: [
          L('Otwórz [Ustawienia] i wybierz [Agenci i API].', 'Open [Settings] and select [Agents and API].'),
          L(
            'Kliknij [Podłącz agenta] i wybierz zakładkę swojego programu.',
            'Click [Connect an agent] and select the tab for your app.',
          ),
          L(
            'Wykonaj instrukcje wyświetlone w oknie. Token pojawia się tylko raz, więc od razu go skopiuj.',
            'Follow the instructions in the window. The token is displayed only once, so copy it right away.',
          ),
        ],
        points: [
          L('Przycisk [Odłącz] natychmiast odbiera dostęp.', '[Disconnect] revokes access immediately.'),
          L('Agent nigdy nie może zrobić więcej niż Ty.', 'An agent can never do more than you can.'),
        ],
        words: L(
          'mcp api token webhook integracja claude program podłączyć jira',
          'mcp api token webhook integration claude program connect jira app',
        ),
        see: ['agent', 'agent-desk', 'ai-standing'],
      },
      {
        id: 'ai-standing',
        for: account,
        title: L('Wywoływanie agenta z komentarza', 'Call an agent from a comment'),
        lead: L(
          'Stały agent ma określoną rolę, na przykład spisywanie ustaleń, i odpowiada tylko wtedy, gdy go wywołasz.',
          'A standing agent has a set role, such as recording decisions, and responds only when you call it.',
        ),
        steps: [
          L(
            'Na tablicy kliknij [AI] i otwórz [Stali agenci]. Opcja jest widoczna po podłączeniu modelu AI.',
            'On the board, click [AI] and open [Standing agents]. This option appears once an AI model is connected.',
          ),
          L(
            'Wybierz rolę i kliknij [Dodaj agenta]. Agent korzysta z modelu wybranego w tym panelu.',
            'Select a role and click [Add agent]. It uses the model currently selected in this panel.',
          ),
          L(
            'Dodaj na tablicy komentarz, wpisując `@` i nazwę agenta.',
            "Post a comment on the board with `@` followed by the agent's name.",
          ),
        ],
        tip: L(
          'Stały agent tylko proponuje zmiany. To Ty decydujesz, czy je przyjąć.',
          'A standing agent only suggests changes. You decide whether to accept them.',
        ),
        words: L(
          'stały agent skryba komentarz wołać wzmianka rola wywołać',
          'standing agent scribe comment call mention role',
        ),
        see: ['comment', 'ai-key'],
      },
    ],
  },
  {
    id: 'me',
    title: L('Konto i ustawienia', 'Account and settings'),
    topics: [
      {
        id: 'account',
        for: account,
        title: L('Zmiana imienia', 'Change your name'),
        lead: L(
          'To imię widzą inni przy Twoim kursorze i komentarzach.',
          'This is the name others see next to your cursor and comments.',
        ),
        steps: [
          L('Otwórz [Ustawienia] i wybierz [Konto].', 'Open [Settings] and select [Account].'),
          L(
            'Zmień pole [Imię, które widzą inni] i kliknij [Zapisz].',
            'Update [The name others see] and click [Save].',
          ),
        ],
        words: L('imię nazwa użytkownik profil konto podpis', 'name user profile account signature nickname'),
        see: ['look-app', 'safe'],
      },
      {
        id: 'safe',
        for: full,
        title: L('Zmiana hasła i ochrona konta', 'Change your password and protect your account'),
        lead: L(
          'Wszystkie te opcje znajdują się w Ustawieniach, na stronie [Konto].',
          'You will find all of these options in Settings, on the [Account] page.',
        ),
        points: [
          L(
            '[Zmień hasło]: nowe hasło musi mieć co najmniej 10 znaków.',
            '[Change password]: your new password must be at least 10 characters long.',
          ),
          L(
            '[Dodaj klucz dostępu]: pozwala logować się odciskiem palca, rozpoznawaniem twarzy albo kodem urządzenia.',
            '[Add a passkey]: lets you sign in with a fingerprint, face recognition, or your device passcode.',
          ),
          L(
            '[Włącz drugi krok]: oprócz hasła podczas logowania podajesz kod z aplikacji w telefonie. Zapisz kody zapasowe w bezpiecznym miejscu.',
            '[Switch on the second step]: requires a code from an app on your phone in addition to your password. Store the recovery codes in a safe place.',
          ),
        ],
        tip: L(
          'Nie pamiętasz hasła? Poproś osobę prowadzącą serwer o link do ustawienia nowego.',
          'Lost your password? Ask the person who runs the server for a link to set a new one.',
        ),
        words: L(
          'hasło zapomniane bezpieczeństwo passkey 2fa kod logowanie odcisk palca',
          'password forgotten security passkey 2fa code sign in login fingerprint',
        ),
        see: ['account'],
      },
      {
        id: 'look-app',
        for: account,
        title: L('Zmiana wyglądu lub języka', 'Change the look or language'),
        lead: L(
          'Te ustawienia działają tylko w bieżącej przeglądarce i nie wpływają na widok innych osób.',
          'These settings apply only in this browser and do not affect anyone else.',
        ),
        points: [
          L(
            'Wygląd: otwórz [Ustawienia], wybierz [Wygląd], a następnie [Klasyczny], [Ciemny] albo [Własne kolory].',
            'Appearance: open [Settings], select [Look], and choose [Classic], [Dark], or [Your colours].',
          ),
          L(
            'Język: otwórz [Ustawienia], wybierz [Język] i wskaż odpowiednią pozycję z listy.',
            'Language: open [Settings], select [Language], and pick one from the list.',
          ),
        ],
        tip: L(
          'W ciemnym motywie sama tablica również jest ciemna, ale pobierane pliki pozostają jasne.',
          'In dark mode, the board turns dark as well, but downloaded files stay light.',
        ),
        words: L(
          'ciemny tryb dark mode motyw kolory język polski angielski niemiecki tłumaczenie',
          'dark mode theme colors language polish english german translation night colours appearance',
        ),
        see: ['account'],
      },
      {
        id: 'keys',
        for: all,
        keys: true,
        title: L('Skróty klawiszowe', 'Use keyboard shortcuts'),
        lead: L('Na tablicy tę samą listę otworzysz klawiszem `?`.', 'Press `?` on any board to open this same list.'),
        tip: L('Na Macu zamiast `Ctrl` możesz używać `⌘`.', 'On a Mac, you can use `⌘` instead of `Ctrl`.'),
        words: L('skróty klawisze klawiatura ctrl hotkey', 'shortcuts keys keyboard ctrl hotkeys'),
        see: ['move', 'select'],
      },
    ],
  },
  {
    id: 'server',
    title: L('Zarządzanie serwerem', 'Managing the server'),
    topics: [
      {
        id: 'invite',
        for: runs('invite'),
        title: L('Zapraszanie osób na serwer', 'Invite someone to the server'),
        lead: L(
          'Zaproszona osoba zakłada własne konto i sama ustala hasło.',
          'The invited person creates their own account and sets their own password.',
        ),
        steps: [
          L('Otwórz [Ustawienia] i wybierz [Osoby].', 'Open [Settings] and select [People].'),
          L('Kliknij [Zrób link] i wpisz, dla kogo jest przeznaczony.', 'Click [Make a link] and enter who it is for.'),
          L(
            'Skopiuj link od razu, bo później nie da się go zobaczyć.',
            'Copy the link right away. You will not be able to view it again.',
          ),
        ],
        points: [
          L(
            'Link jest ważny przez 7 dni i działa tylko raz.',
            'The link is valid for 7 days and can be used only once.',
          ),
          L(
            'Nieużyty link wyłączysz przyciskiem [Cofnij zaproszenie].',
            'To disable an unused link, click [Take the invitation back].',
          ),
          L(
            'Jeśli serwer ma podłączoną pocztę, dostępna jest także opcja [Zaproś e-mailem].',
            'If email is set up on the server, [Invite by e-mail] is also available.',
          ),
        ],
        words: L(
          'zaprosić konto nowy użytkownik link rejestracja e-mail',
          'invite account new user link registration e-mail email',
        ),
        see: ['help-person', 'signin', 'share'],
      },
      {
        id: 'help-person',
        for: runs('help', 'remove'),
        title: L('Pomoc osobie bez dostępu do konta', 'Help someone who cannot sign in'),
        lead: L(
          'Otwórz [Ustawienia], wybierz [Osoby] i znajdź odpowiednią osobę.',
          'Open [Settings], select [People], and find the person.',
        ),
        points: [
          L(
            'Zapomniane hasło: ikona klucza kopiuje jednorazowy link do ustawienia nowego hasła, ważny przez 24 godziny.',
            'Forgotten password: click the key icon to copy a one-time link for setting a new password, valid for 24 hours.',
          ),
          L('Zgubiony telefon: wybierz [Wyłącz drugi krok].', 'Lost phone: select [Switch off the second step].'),
          L('Zgubiony komputer: wybierz [Wyloguj wszędzie].', 'Lost computer: select [Sign out everywhere].'),
          L(
            'Opcja [Usuń konto] trwale usuwa konto tej osoby. Jej tablice przechodzą na właściciela serwera, a inne osoby dalej na nich pracują. Tę opcję widać tylko wtedy, gdy masz odpowiednie uprawnienia.',
            "[Delete account] permanently deletes the account. The person's boards pass to the owner of the server, and other people keep working on them. This option appears only if you have permission to use it.",
          ),
        ],
        tip: L(
          'Zanim cokolwiek zmienisz, upewnij się, że prośba naprawdę pochodzi od tej osoby.',
          'Before making changes, verify that the request really comes from that person.',
        ),
        words: L(
          'reset hasła zapomniane hasło konto usunąć osobę zablokowane drugi krok',
          'reset password forgotten account delete person locked out second step',
        ),
        see: ['invite', 'roles'],
      },
      {
        id: 'roles',
        for: (w) => full(w) && !!w.owner,
        title: L('Nadawanie ról na serwerze', 'Assign a server role'),
        lead: L(
          'Rola określa, w czym dana osoba może pomagać na serwerze. Nie daje dostępu do cudzych tablic. Wyjątek: kto zarządza kontami demo, może oglądać ich tablice.',
          "A role defines what someone can help manage on the server. It does not grant access to other people's boards. One exception: whoever looks after the demo accounts can view their boards.",
        ),
        steps: [
          L(
            'Otwórz [Ustawienia] i wybierz [Role]. Do dyspozycji są gotowe role: [Administrator] i [Pomocnik].',
            'Open [Settings] and select [Roles]. [Administrator] and [Helper] are available by default.',
          ),
          L('Własną rolę utworzysz przyciskiem [Nowa rola].', 'Create a custom role by clicking [New role].'),
          L(
            'Przejdź do sekcji [Osoby] i przy wybranej osobie kliknij [Rola na serwerze…].',
            'Go to [People] and select [Role on the server…] next to the person.',
          ),
        ],
        tip: L(
          'Serwer ma tylko jednego właściciela. Cały serwer przekażesz przyciskiem [Przekaż serwer…].',
          'A server can have only one owner. To transfer ownership of the whole server, click [Hand the server over…].',
        ),
        words: L(
          'rola uprawnienia administrator admin pomocnik właściciel serwera',
          'role rights permissions administrator admin helper server owner',
        ),
        see: ['help-person', 'invite'],
      },
      {
        id: 'signin',
        for: runs('signin'),
        title: L('Zasady zakładania kont', 'Control who can create an account'),
        lead: L(
          'Domyślnie konta można zakładać tylko na zaproszenie.',
          'By default, new accounts are by invitation only.',
        ),
        points: [
          L('Otwórz [Ustawienia] i wybierz [Logowanie].', 'Open [Settings] and select [Signing in].'),
          L(
            'W tym miejscu możesz włączyć swobodne zakładanie kont dla każdego.',
            'From there, you can allow anyone to create an account.',
          ),
          L(
            'Jeśli na serwerze działa demo, możesz tam też ukryć stronę logowania przed osobami, które z niego korzystają.',
            'If the server has a demo enabled, you can also hide the sign-in page from demo visitors.',
          ),
        ],
        words: L(
          'rejestracja logowanie otwarta zakładanie kont google ukryć',
          'registration sign up signing in open accounts google hide',
        ),
        see: ['invite'],
      },
      {
        id: 'demo-accounts',
        for: (w) => !!w.trial && runs('demo')(w),
        title: L('Podgląd i usuwanie kont demo', 'View and delete demo accounts'),
        lead: L(
          'Ta opcja jest dostępna tylko na serwerze z włączoną wersją demo.',
          'This page is available only when the demo is enabled.',
        ),
        points: [
          L('Otwórz [Ustawienia] i wybierz [Konta demo].', 'Open [Settings] and select [Demo accounts].'),
          L(
            'Opcja [Zobacz tablice] otwiera je tylko do podglądu. Osoba korzystająca z demo widzi, że ktoś z prowadzących jest na jej tablicy.',
            '[See the boards] opens their boards in view-only mode. The demo visitor can see that you are present.',
          ),
          L(
            'Konto demo usuwa się automatycznie po ustalonym czasie, ale możesz usunąć je wcześniej razem z jego tablicami.',
            'Demo accounts are deleted automatically after a set period, or you can delete them earlier along with their boards.',
          ),
        ],
        words: L('demo konta próbne usunąć sprzątanie podgląd', 'demo trial accounts delete clean up look view'),
        see: ['signin'],
      },
      {
        id: 'plugins',
        for: (w) => (w.user && !!w.local) || runs('extend')(w),
        title: L('Dodawanie wtyczek i języków', 'Add a plugin or language'),
        lead: L(
          'Wtyczka dodaje nowy rodzaj elementu, na przykład kartę ryzyka. Jest to zwykły plik z opisem, bez żadnego kodu.',
          'A plugin adds a new kind of element, such as a risk card. It is a plain description file with no code.',
        ),
        steps: [
          L('Otwórz [Ustawienia] i wybierz [Wtyczki].', 'Open [Settings] and select [Plugins].'),
          L('Kliknij [Dodaj wtyczkę z pliku].', 'Click [Add a plugin from a file].'),
          L(
            'Na tablicy kliknij [Wstaw] i wybierz [Element z wtyczki].',
            'On a board, click [Insert] and select [Element from a plugin].',
          ),
        ],
        points: [
          L(
            'Nowy język: otwórz [Ustawienia], wybierz [Język] i kliknij [Dodaj język]. Pobierzesz stamtąd plik wzorcowy do przetłumaczenia.',
            'Language: open [Settings], select [Language], and click [Add a language] to download a template file to translate.',
          ),
        ],
        words: L(
          'wtyczka rozszerzenie plugin własny element język tłumaczenie',
          'plugin extension add-on own element language translation',
        ),
        see: ['look-app'],
      },
    ],
  },
];

/** The help one person sees: topics that are for them, and no links to the others. */
/** What needs a server and so is not in the demo that runs in the browser alone. */
const SERVER = new Set([
  'guest',
  'demo',
  'link',
  'share',
  'share-local',
  'host-tunnel',
  'host-own',
  'host-trouble',
  'agent-desk',
  'backup',
  'members',
  'cohost',
  'door',
  'space',
  'space-people',
  'space-move',
  'ai-talk',
  'ai-key',
  'agent',
  'agent-stay',
  'ai-standing',
  'safe',
  'plugins',
]);
export const helpFor = (L: Say, w: Who): Group[] => {
  const g = groups(L)
    .map((x) => ({ ...x, topics: x.topics.filter((t) => t.for(w) && !(w.try && SERVER.has(t.id))) }))
    .filter((x) => x.topics.length);
  const ids = new Set(g.flatMap((x) => x.topics.map((t) => t.id)));
  return g.map((x) => ({ ...x, topics: x.topics.map((t) => ({ ...t, see: t.see?.filter((i) => ids.has(i)) })) }));
};
