import type { Page } from "playwright";
import { openPlace } from "./quote-tabs";

// T125/T127 put these elements beside the canvas. Progress still uses inspector tabs.
export async function layoutElement(page: Page, name: "background" | "logo" | "footer" | "progress") {
  await openPlace(page, "templates");
  await page.locator('[data-template-view="layout"]:visible').click();
  await page.locator(`[data-tplbox-pick="${name}"]:visible`).click();
  const panel = page.locator(`[data-tplbox-panel="${name}"]:visible`);
  await panel.waitFor();
  return panel;
}
