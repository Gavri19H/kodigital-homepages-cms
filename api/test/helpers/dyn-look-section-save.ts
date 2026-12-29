import type { Page } from "playwright";
import { onGitHub } from "../github-limits";

export async function waitForSectionSaved(page: Page, timeout?: number, requireReload = false) {
  const saved = page.locator("[data-insp-save-status]").filter({ hasText: /^Saved\.$/ });
  let expected = requireReload ? "a replacement section document" : "a page load or visible Saved.";
  try {
    if (requireReload) {
      // Register before the press. Only the new document can confirm this save.
      // A whole editor loads here: on GitHub it gets the time every other page load has there (45 s; run 52505982998 took more than 18).
      await page.waitForEvent("domcontentloaded", { timeout: onGitHub() && timeout ? Math.max(timeout, 15_000) : timeout });
    } else {
      await Promise.any([page.waitForEvent("load", { timeout }), saved.waitFor({ timeout })]);
    }
    expected = "visible Save on a non-inert page";
    await page.locator("body:not([inert]) #lg-section-save").waitFor({ timeout });
    expected = requireReload ? "visible Saved." : "the page to finish loading";
    if (requireReload) await saved.waitFor({ timeout });
    else await page.waitForLoadState("load", { timeout });
  } catch (cause) {
    const seen = await page.locator("#lg-section-save:visible, [data-insp-save-status]:visible, #lg-section-error:visible, [role=alert]:visible")
      .allInnerTexts().catch(() => ["page unavailable"]);
    const reason = cause instanceof AggregateError ? cause.errors.join("\n") : String(cause);
    throw new Error(`Section save at ${page.url()} expected ${expected}, saw ${JSON.stringify(seen)}. ${reason}`, { cause });
  }
}

/** The section's Save in the top bar, with the question it asks when a live funnel uses the section. */
export async function saveSection(page: Page, reload?: { timeout: number; everyone: boolean }): Promise<void> {
  const path = "/api" + new URL(page.url()).pathname.replace(/\/edit$/, "");
  const sent = page.waitForResponse(res => res.request().method() === "PATCH" &&
    (!reload || new URL(res.url()).pathname === path), { timeout: reload?.timeout }).catch(cause => {
    throw new Error(`Save expected PATCH ${reload ? path : "response"}, saw no response at ${page.url()}. ${cause}`, { cause });
  });
  async function press() {
    await page.locator("#lg-section-save").click();
    if (reload && !reload.everyone) return;
    const all = page.locator("[data-insp-save-all]");
    const asks = all.waitFor({ timeout: reload ? 1500 : undefined }).then(() => true, () => false);
    if (await Promise.race([sent.then(() => false), asks])) await all.click();
  }
  await Promise.all([
    sent.then(async res => {
      if (!res.ok()) throw new Error(`Save expected successful PATCH ${res.url()}, saw ${res.status()} ${(await res.text()).slice(0, 300)}`);
    }),
    waitForSectionSaved(page, reload?.timeout, !!reload),
    press(),
  ]);
}
