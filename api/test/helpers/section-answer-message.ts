import type { Page } from "playwright";
import { start } from "./dyn-t53-two";

// T115. The shared two-window driver opens Content and waits for Message look.
// Open its Answer message disclosure as soon as Content appears in each window,
// including a second window created from the first window's browser context.
export async function startSectionWindows() {
  const kit = await start();
  function watch(page: Page) {
    page.on("domcontentloaded", () => {
      if (!new URL(page.url()).pathname.includes("/leadgen/sections/")) return;
      const summary = page.locator('details:not([open]) > summary:visible').filter({ hasText: /^\s*Answer message\b/ }).first();
      void summary.click().catch(() => {}); // openWindow checks that the setting actually opened
    });
  }
  return { ...kit, open: async (...args: Parameters<typeof kit.open>) => {
    const page = await kit.open(...args);
    watch(page);
    page.context().on("page", watch);
    return page;
  } };
}
