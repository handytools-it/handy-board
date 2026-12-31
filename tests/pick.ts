// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Our own lists (src/client/Pick.tsx) for browser tests: choose like with selectOption, read what is chosen and offered, add people. */
import type { Locator, Page } from 'playwright';
type At = Page | Locator;
const pageOf = (p: At): Page => ('keyboard' in p ? p : p.page());
export async function choose(p: At, sel: string, what: string | { value?: string; label?: string }) {
  const w = typeof what === 'string' ? { value: what } : what;
  const b = p.locator(sel).first(),
    g = pageOf(p);
  await b.click();
  const o =
    w.value !== undefined
      ? g.locator(`.float .fo[data-value="${w.value}"]`)
      : g.locator('.float .fo').getByText(w.label!, { exact: true });
  await o.first().click();
  await g.locator('.float').waitFor({ state: 'detached' });
}
export const chosen = (p: At, sel: string) => p.locator(sel).first().getAttribute('data-value');
export async function offered(p: At, sel: string) {
  const g = pageOf(p);
  await p.locator(sel).first().click();
  const l = await g.locator('.float .fo').allInnerTexts();
  await g.keyboard.press('Escape');
  await g.locator('.float').waitFor({ state: 'detached' });
  return l.map((x) => x.trim());
}
/** Types into the field for people and takes the suggestion with this name. */
export async function person(p: Page, box: string, typed: string, name: string) {
  await p.fill(`${box} .pp input`, typed);
  await p.locator('.float .fo', { hasText: name }).first().click();
  await p.locator(`${box} .pc`, { hasText: name }).waitFor();
}
