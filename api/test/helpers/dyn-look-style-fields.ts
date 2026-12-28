import type { Locator, Page } from "playwright";

// T115 moves rows out of Different here after the part's plan arrives.
export const headlineStyle = (page: Page) =>
  page.locator('[data-insp-entry="part-headline"]:visible [data-insp-tab="Style"]');

export async function revealSetting(setting: Locator) {
  await setting.waitFor({ state: "attached" });
  await setting.evaluate((field: any) => {
    const folds = [];
    for (let box = field.parentElement; box; box = box.parentElement) {
      if (box.matches("details:not([open])")) folds.unshift(box);
    }
    for (const box of folds) box.querySelector(":scope > summary").click();
  });
  await setting.waitFor({ state: "visible" });
}

// T115: the refusal names the setting as its row does, here Size.
export const sizeRefusal = "Size needs a valid value.";
export const colourRefusal = "Six digits, like #005CAB";

// A previous refusal may already be visible. Wait until this Save's
// before-save retry has finished before reading its inline alert.
export async function stoppedAt(page: Page, message: string, timeout = 10_000) {
  await page.locator("[data-insp-save-status]").filter({ hasText: /^Waiting for Different here:/ }).waitFor({ state: "hidden", timeout });
  await headlineStyle(page).locator('[data-look-status][role="alert"]').filter({ hasText: message }).waitFor({ timeout });
}
