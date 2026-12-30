// Release 2, the finds "T40.4 row 4" and "row 5": two sentences of the auction, word for word and in sight. Written from the
// finds alone, before any product code of them was read. The reader may scroll to them. Every case ends with a planted fault.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { split, startT40, type Page } from "./helpers/dyn-t40-kit";
import { exactly, once, sight, spoil, until, WIDTHS } from "./helpers/dyn-r2-sight";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const T = 60_000;
const OWN_SHARE = exactly("To split offers by percentage, give each offer its own share: open the share and add a rule that shows only that offer.");
const SAME_OFFER = exactly("A visitor keeps getting the same offer while the shares stay the same.");

describe.skipIf(!hasSqlite)("release 2: the auction's words", () => {
  let t: Awaited<ReturnType<typeof startT40>>, s: Awaited<ReturnType<typeof split>>;
  beforeAll(async () => { t = await startT40(); s = await split(t, await t.funnel()); }, 120_000);
  afterAll(async () => { await t?.close(); }, 30_000);
  async function open(url: string, width: number): Promise<Page> {
    const p = await t.operator(width); await p.setViewportSize({ width, height: width === 390 ? 844 : 900 }); p.setDefaultTimeout(10_000); await p.goto(url); return p;
  }

  describe.each(WIDTHS)("%s", (_, width) => {
    it("T40.4 row 4: + Add bucket says how to split offers by percentage", async () => {
      const p = await open(s.lead, width);
      try {
        await p.locator('[data-insp-tab-btn="Who goes where"]:visible').click(); await p.locator("[data-bucket-add]:visible").click();
        await p.locator("[data-bk-share-pct]:visible").first().waitFor();
        expect(await until(() => once(p, OWN_SHARE, true), 5000)).toBe("");
        await spoil(p, OWN_SHARE, "one word"); expect(await once(p, OWN_SHARE, true), "planted: one other word").not.toBe("");
      } finally { await p.context().close(); }
    }, T);

    it("T40.4 row 5: two offers at 50 each: a visitor keeps the same offer", async () => {
      const p = await open(s.shares, width), box = p.locator("#l8-product-offer"), members = p.locator("[data-l8-member]:visible");
      try {
        for (const [i, name] of ["A", "B"].entries()) {
          const at = async () => (await box.locator("option").allInnerTexts()).findIndex(x => new RegExp(`^\\s*${name}(\\s|$)`).test(x));
          await expect.poll(at, { message: `offer ${name} in the list` }).toBeGreaterThanOrEqual(0);
          await box.selectOption({ index: await at() }); await p.locator("#l8-add").click();
          await expect.poll(() => members.count(), { message: `offer ${name} added` }).toBe(i + 1);
        }
        for (const id of [s.A, s.B]) await p.locator(`[data-l8-member="${id}"] input[type=number]:visible`).fill("50");
        console.log("R2 | shares at", width, JSON.stringify((await sight(p, exactly("Shares set visitor proportions."), { bring: true })).seen));
        expect(await until(() => once(p, SAME_OFFER, true), 5000)).toBe("");
        await spoil(p, SAME_OFFER, "hidden"); expect(await once(p, SAME_OFFER, true), "planted: the sentence taken away").not.toBe("");
      } finally { await p.context().close(); }
    }, T);
  });
});
