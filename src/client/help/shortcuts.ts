// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import type { Say } from './topics';

/** Keyboard shortcuts, for the window on the board, the help and the documentation. On a Mac the screen shows ⌘ instead of Ctrl. */
export const shortcuts = (L: Say): [string, string][] => [
  ['V / H', L('Zaznacz / przesuwaj', 'Select / pan')],
  [
    L('litery', 'letters'),
    L(
      'Zaznaczona karteczka, kształt lub tekst: piszesz od razu',
      'With a note, shape or text selected: you type right into it',
    ),
  ],
  [
    'N  T  S  L',
    L(
      'Karteczka, tekst, kształt, łącznik. Najpierw odznacz element (Esc)',
      'Note, text, shape, connector. Unselect first (Esc)',
    ),
  ],
  ['R', L('Swobodna linia lub krzywa', 'Free line or curve')],
  [
    'F  D  K  C',
    L('Ramka, dokument, karta, komentarz do zaznaczonego', 'Frame, document, card, comment on what is selected'),
  ],
  ['P  M  E', L('Pisak, zakreślacz, gumka', 'Pen, highlighter, eraser')],
  [L('Spacja + ruch', 'Space + drag'), L('Przesuwanie tablicy', 'Pan the board')],
  ['Ctrl + ' + L('kółko', 'wheel'), L('Powiększenie', 'Zoom')],
  [
    'Enter',
    L(
      'Edytuj zaznaczony element, a z wybranym narzędziem: postaw go na środku',
      'Edit the selected element; with a tool chosen, place it in the middle',
    ),
  ],
  ['O', L('Lista elementów', 'List of elements')],
  ['?', L('Ta lista', 'This list')],
  ['Tab / Shift+Tab', L('Nowa odnoga / kolejna obok', 'New branch / next sibling')],
  ['Alt + ' + L('ruch', 'drag'), L('Kopia przy przesuwaniu', 'Copy while dragging')],
  ['Ctrl+Z / Ctrl+Shift+Z', L('Cofnij / ponów', 'Undo / redo')],
  ['Ctrl+F', L('Szukaj na tablicy', 'Search the board')],
  [L('strzałki', 'arrows'), L('Przesuń zaznaczone, z Shift szybciej', 'Move what is selected, faster with Shift')],
  ['Delete', L('Usuń zaznaczone', 'Delete what is selected')],
  ['Ctrl+D / Ctrl+G', L('Powiel / zgrupuj', 'Duplicate / group')],
  ['[  ]', L('Pod spód / na wierzch', 'To back / to front')],
  ['Shift+1 / Shift+2', L('Cała tablica / zaznaczenie', 'Whole board / selection')],
  ['/', L('Asystent AI', 'AI assistant')],
  [L('L w prezentacji', 'L while presenting'), L('Wskaźnik', 'Laser pointer')],
  [
    'Ctrl+V',
    L(
      'Lista staje się karteczkami, Mermaid diagramem, arkusz tabelą',
      'A list becomes notes, Mermaid a diagram, spreadsheet rows a table',
    ),
  ],
];
