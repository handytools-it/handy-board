// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import { CLASSIC } from './templates/classic';
import { IDEAS } from './templates/ideas';
import type { Group, Say, Template } from './templates/kit';
import { LIBERATING } from './templates/liberating';
import { MEETINGS } from './templates/meetings';
import { OKR } from './templates/okr';

export type { Template } from './templates/kit';
export { stepsOf } from './templates/kit';
/** Groups in the order of the window with templates. */
export const groupsOf = (L: Say): [Group, string][] => [
  ['start', L('Na początek', 'To begin with')],
  ['retro', L('Retro i rozmowy', 'Retros and talks')],
  ['ideas', L('Pomysły', 'Ideas')],
  ['research', L('Poznawanie ludzi', 'Getting to know people')],
  ['product', L('Produkt', 'Product')],
  ['analysis', L('Analiza i decyzje', 'Analysis and decisions')],
  ['plan', L('Plan i cele', 'Plans and goals')],
  ['ddd', L('Domena', 'Domain')],
  ['map', L('Mapy', 'Maps')],
  ['ls', L('Liberating Structures', 'Liberating Structures')],
];
/** Ready workshop plans for the well-known methods. */
const PLANS: Record<string, Template['plan']> = {
  'retro-ssc': [
    [0, 3, 'write'],
    [1, 3, 'write'],
    [2, 3, 'write'],
    [1, 10, 'group'],
    [1, 3, 'vote'],
    [3, 8, 'talk'],
  ],
  'retro-4l': [
    [0, 3, 'write'],
    [1, 3, 'write'],
    [2, 3, 'write'],
    [3, 3, 'write'],
    [0, 10, 'group'],
    [0, 3, 'vote'],
    [4, 8, 'talk'],
  ],
  'lean-coffee': [
    [0, 3, 'talk'],
    [0, 2, 'vote', 2],
    [1, 7, 'talk'],
    [1, 7, 'talk'],
    [1, 7, 'talk'],
    [3, 4, 'talk'],
  ],
};
export const TEMPLATES: Template[] = [...MEETINGS, ...IDEAS, ...CLASSIC, ...OKR, ...LIBERATING].map((t) =>
  PLANS[t.id] ? { ...t, plan: PLANS[t.id] } : t,
);
