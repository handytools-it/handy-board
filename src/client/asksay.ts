// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** The few words drawn on the card of a question, in the language of the person. Whatever draws elements in the browser loads this. */
import { setAskSay } from '../shared/ask';
import { figure } from '../shared/habits';
import { L, lang, plural } from './i18n';

setAskSay({
  get closed() {
    return L('Jeszcze nieotwarte', 'Not open yet');
  },
  get none() {
    return L('Brak odpowiedzi', 'No answers');
  },
  get hint() {
    return L('Tu pojawią się słowa.', 'The words will appear here.');
  },
  get question() {
    return L('Pytanie', 'Question');
  },
  answers: (n) => plural(n, 'odpowiedź', 'odpowiedzi', 'odpowiedzi', 'answer', 'answers'),
  average: (a) => {
    const v = figure(a, lang);
    return L(`Średnia: ${v}`, `Average: ${v}`);
  },
});
