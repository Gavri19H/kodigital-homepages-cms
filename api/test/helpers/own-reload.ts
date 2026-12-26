import type { Page, Response } from "playwright";

/** After a Save without a problem the section editor loads its page again by itself. On a slow machine that comes only when the
 *  test is already at its next step, and the two loads break each other (26 Dec). Call before the press; the function that comes
 *  back waits until the editor's own load has begun. A refused save, or one with a problem, loads nothing. */
export async function beforeSave(page: Page) {
  await page.evaluate(() => { (globalThis as any).beforeSave = true; });
  return async (res: Response) => {
    if (!res.ok() || /"problems":\s*\[\s*\{/.test(await res.text().catch(() => ""))) return;
    // Settings of a second area that wait for an answer hold the load back, so a missing one isn't an error here.
    await page.waitForFunction(() => !(globalThis as any).beforeSave, undefined, { timeout: 10_000 }).catch(() => {});
  };
}
/** Presses Save, answers "Save for all" when the editor asks, and gives the answer to the write. */
export async function pressSave(page: Page, path = /\/sections\/lgs_\w+$/): Promise<Response> {
  const loadedAgain = await beforeSave(page);
  const sent = page.waitForResponse(res => res.request().method() !== "GET" && path.test(new URL(res.url()).pathname));
  sent.catch(() => {});
  await page.locator("#lg-section-save").click();
  const all = page.locator("[data-insp-save-all]:visible");
  if (await Promise.race([sent.then(() => false), all.waitFor().then(() => true, () => false)])) await all.click();
  const res = await sent;
  await loadedAgain(res);
  return res;
}
