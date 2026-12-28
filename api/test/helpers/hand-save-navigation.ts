import type { Page } from "playwright";

// A write can finish before the editor starts its redirect. The destination
// can even be the current URL, so wait for a fresh main-page load.
export async function afterSave<T>(page: Page, press: (loaded: Promise<Page>) => Promise<T>): Promise<T> {
  const loaded = page.waitForEvent("load", { timeout: 15_000 });
  const [, result] = await Promise.all([loaded, press(loaded)]);
  return result;
}
