import type { Page } from "playwright";

// T118 folds Add groups to fit the rail. Search works across closed groups.
const names: Record<string, string> = { "part-bars-chart": "Bar chart", "part-rating": "Stars", "part-checkout": "Checkout" };
export async function addFromSearch(page: Page, part: string) {
  const search = page.locator("[data-part-search]:visible").first();
  for (let i = 0; i < 20 && !await search.count(); i++) {
    await page.locator('[data-rail-tab="add"]').click();
    await page.waitForTimeout(250);
  }
  await search.fill(names[part]!);
  await page.locator(`[data-part-results] [data-part-id="${part}"]:visible`).click();
}
