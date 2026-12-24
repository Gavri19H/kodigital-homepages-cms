import type { Page } from "playwright";

/** The section's Save in the top bar, with the question it asks when a live funnel uses the section. The editor loads itself again afterwards. */
export async function saveSection(page: Page): Promise<void> {
  const sent = page.waitForResponse(res => res.request().method() === "PATCH"), loaded = page.waitForEvent("load");
  sent.catch(() => {});
  loaded.catch(() => {});
  await page.locator("#lg-section-save").click();
  const all = page.locator("[data-insp-save-all]");
  const first = await Promise.race([sent.then(() => "sent"), all.waitFor().then(() => "asks", () => "sent")]);
  if (first === "asks") await all.click();
  const res = await sent;
  if (!res.ok()) throw new Error(`the save was refused (${res.status()}): ${(await res.text()).slice(0, 300)}`);
  await loaded;
}
