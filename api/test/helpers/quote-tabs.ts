// The funnel editor's five tabs over its places. The way to a place, in one spot for every browser test; the older editor
// (?inspector=1) has no such tabs and doesn't come here.
import type { Page } from "playwright";

const OVER = {
  builder: "Screens", themes: "Look", templates: "Look", "dyn-variables": "Logic", "dyn-flow": "Logic", "dyn-popups": "Logic",
  "dyn-connectors": "Data", ab: "Launch", activation: "Launch", analytics: "Launch",
} as const;
export type QuotePlace = keyof typeof OVER;
/** The tab over a place. */
export const tabOver = (place: QuotePlace) => `.lg-qgroup[data-qgroup="${OVER[place]}"]`;
/** What a person presses for a place, in order. Screens and Data open their one place themselves. */
export const pressesTo = (place: QuotePlace): string[] =>
  place === "builder" || place === "dyn-connectors" ? [tabOver(place)] : [tabOver(place), `.lg-qrow .lg-qtab[data-tab="${place}"]`];
export async function openPlace(p: Page, place: QuotePlace, options?: { timeout?: number }) {
  for (const selector of pressesTo(place)) await p.locator(selector).click(options);
}
/** The menu ⋯ of the bar on top; `there` is something in it. A press can come before the page listens. */
export async function openMore(p: Page, there = "[data-quote-settings-title]") {
  const inside = p.locator(`.lg-editor-head .builder-context ${there}`);
  for (let i = 0; i < 25 && !await inside.isVisible(); i++) {
    await p.locator('.lg-editor-head summary[title="Settings"]').click({ timeout: 2000 }).catch(() => {});
    await p.waitForTimeout(200);
  }
  await inside.waitFor();
}
/** ⋯, Activity: it leads to the one field, under Screens, Name. Gives its choice, with the names loaded. */
export async function activityOfMore(p: Page) {
  await openMore(p, '[data-name-field="activity"]');
  await p.locator('.lg-editor-head [data-name-field="activity"]').click();
  const choice = p.locator('[data-insp-control="fn-board/name/activity"] select');
  await choice.waitFor();
  for (let i = 0; i < 20 && await choice.locator("option").count() < 2; i++) await p.waitForTimeout(150);
  return choice;
}

/** T133: Theme, Template, A/B and Preview of a funnel stand in its ⋯ on the board. */
export async function fromMenu(page: Page, funnel: string, action: string) {
  await page.locator(`[data-funnel-col][data-funnel-public-id="${funnel}"] [data-funnel-kebab]`).click();
  await page.locator(`[data-board-menu="funnel"] [data-menu-action="${action}"]:visible`).click();
}
