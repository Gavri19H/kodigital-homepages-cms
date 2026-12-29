// R8-132: in an offer's keys, a key from the payment provider carries the provider's name; our own key says "Made by us".
// Read in the real offer editor at 390 and 1280, for every provider and both key sets. Red on the base: nothing says whose key it is.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_OFFER_SETTINGS, PRODUCT_OFFER_KEY_SLOTS } from "../src/public/leadgen/dynamic/l8/model";
import { startMedia, type Media } from "./helpers/media-browser";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const NOTE = "Made by us", WIDE = 120_000;

describe.skipIf(!hasSqlite)("whose key it is", () => {
  let media: Media;
  beforeAll(async () => { media = await startMedia(); }, WIDE);
  afterAll(async () => { await media?.stop(); });

  describe.each(Object.keys(PRODUCT_OFFER_KEY_SLOTS))("offer %#", provider => {
    it.each([390, 1280])("each key says it, for Test and for Live, at %i", async width => {
      const page = media.page;
      const made = await media.request("/api/admin/leadgen/dyn/l8/offers", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: `Local ${width} ${provider}`, provider, mode: "test", status: "active", price_lists: [], codes: { from_link: false, items: [] }, settings: DEFAULT_OFFER_SETTINGS,
          products: [{ name: "Four weeks", kind: "subscription", addon: false, interval: { count: 4, unit: "week" }, regular_cents: 1200, provider_ref: "price_local", labels: [] }] }) });
      const body = await made.text();
      expect(made.status, body).toBeLessThan(300);
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${media.origin}/admin/leadgen/dyn/l8/offers/${JSON.parse(body).id}`);
      const rows = page.locator("[data-l8-key]");
      await expect.poll(() => rows.count(), { timeout: 15_000 }).toBe(3);
      for (const tab of await page.locator("[data-insp-tab-btn]").all()) {
        if (await rows.first().isVisible()) break;
        await tab.evaluate((el: any) => el.click());
      }
      for (const set of ["Test", "Live"]) {
        await page.locator(`[data-insp-control="scr-product-offer/keys-and-test/keys-for"] [data-p17-option="${set}"]`).click();
        await expect.poll(() => page.locator(`[data-insp-control="scr-product-offer/keys-and-test/keys-for"] [data-p17-option="${set}"]`).getAttribute("aria-pressed"), { timeout: 15_000 }).toBe("true");
        await expect.poll(() => rows.count()).toBe(3);
        const seen = await rows.evaluateAll((all: any[]) => all.map(row => {
          const input = row.querySelector("input"), note = row.ownerDocument.getElementById(input.getAttribute("aria-describedby") ?? "");
          return { key: row.getAttribute("data-l8-key"), label: row.querySelector(".form-label").innerText, text: row.innerText, note: note?.getClientRects().length ? note.innerText : "" };
        }));
        for (const row of seen) {
          const own = row.key.endsWith("app_internal_key");
          expect.soft(row.note, row.key).toBe(own ? NOTE : "");
          expect.soft(row.text.includes(NOTE), row.key).toBe(own);
          expect.soft(row.label.toLowerCase().startsWith(provider), row.key).toBe(!own);
        }
      }
      expect(await page.evaluate(() => (globalThis as any).document.documentElement.scrollWidth <= (globalThis as any).innerWidth), "nothing sticks out").toBe(true);
    }, WIDE);
  });
});
