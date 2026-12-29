import type { Page } from "playwright";

// T354.1.1–2 and 2.1. Enter the small tab before reaching for a field.
export async function logicTab(page: Page, name: string) {
  await page.locator('[data-insp-tab-btn="' + name + '"]:visible').click();
}
export async function ruleWhere(page: Page) {
  await logicTab(page, "Where");
  const row = page.locator("[data-l7-summary]").first();
  if (await row.getAttribute("aria-expanded") !== "true") await row.click();
}
// T354.3.1 A narrow form offers the same options as a list.
export async function calcKind(page: Page, kind: string) {
  const button = page.locator('[data-l1-kind="' + kind + '"]:visible');
  if (await button.count()) await button.click();
  else await page.locator('select[aria-label="Kind"]:visible').selectOption(kind);
}
