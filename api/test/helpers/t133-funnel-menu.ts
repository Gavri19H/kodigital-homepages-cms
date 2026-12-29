import type { Locator } from "playwright";

// T133 reuses one menu and fills it from the column that opened it.
export async function inFunnelMenu<T>(column: Locator, read: (menu: Locator) => Promise<T>) {
  const page = column.page();
  const menu = page.locator('[data-board-menu="funnel"]:visible');
  await column.locator("[data-funnel-kebab]").click();
  await menu.waitFor();
  try {
    return await read(menu);
  } finally {
    await page.keyboard.press("Escape");
    await menu.waitFor({state:"hidden"});
  }
}
