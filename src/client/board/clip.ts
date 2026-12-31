// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
import type { Engine } from './engine';
import { L } from '../i18n';
import { toast } from '../ui';

/** Copy and paste for phones and menus, where there is no Ctrl key and no clipboard event. */
export async function copyFromMenu(E: Engine, cut = false) {
  const s = cut ? E.cut() : E.copy();
  try {
    await navigator.clipboard.writeText(s);
  } catch {
    /* still works within this tab */
  }
  if (!cut)
    toast(L('Skopiowano. Wklejasz z menu przy nazwie tablicy.', 'Copied. Paste from the menu next to the board name.'));
}
export async function pasteFromMenu(E: Engine) {
  try {
    const items = (await navigator.clipboard.read?.()) ?? [];
    const pics: File[] = [];
    for (const i of items) {
      const t = i.types.find((x) => x.startsWith('image/'));
      if (t) pics.push(new File([await i.getType(t)], L('wklejony obraz', 'pasted image'), { type: t }));
    }
    if (pics.length) return E.files(pics);
    const x = items.find((i) => i.types.includes('text/plain'));
    const text = x ? await (await x.getType('text/plain')).text() : await navigator.clipboard.readText();
    if (E.paste(text) || E.pasteOwn()) return;
  } catch {
    if (E.pasteOwn()) return;
  }
  toast(
    L(
      'Nie ma nic do wklejenia albo przeglądarka nie dała dostępu do schowka.',
      'There is nothing to paste, or the browser did not allow access to the clipboard.',
    ),
  );
}
