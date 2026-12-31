// B5 editor list, in the real editor at 390 and 1280 (S0, REQUESTS lines 2448 and 2488; the drawing: studio-prototype.html, var I, Checkout):
//   1. "Offer from" stands above its list, also where the price list below has a heading of its own;
//   2. the old list "Changes" at the foot of the panel is not shown; it stays in the page, because other code reads it;
//   3. the switches under "Show" have the name on the left, the switch on the right and a thin line below.
//   4. a rule is added with "+ Condition" everywhere in the Studio, as in every part's Show when tab.
// Red on the base: 1 in Add-on offer, 2, 3 and 4. Checkout with only Payment on has its own frozen check, tools/p07/checks/WI-37-labels.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startEditor, type Editor } from "./helpers/dyn-look-p05-editor";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

describe.skipIf(!hasSqlite)("the Checkout panels as drawn", () => {
  let editor: Editor;
  beforeAll(async () => { editor = await startEditor(); }, 120_000);
  afterAll(() => editor?.stop());
  const show = async (entry: string, width: number) => { await editor.open(entry, width); await editor.tab("Content"); };

  describe.each([390, 1280])("at %i", width => {
    it.each(["part-checkout", "part-plan-cards", "part-addon-offer"])("1. the label Offer from can be seen in %s", async entry => {
      await show(entry, width);
      const row = editor.page.locator(`[data-insp-control="${entry}/content/offer-from"]`).first(), label = row.locator(":scope > .form-label");
      await row.locator("select").first().waitFor({ state: "attached" });
      expect(await label.textContent()).toBe("Offer from");
      expect(await label.isVisible()).toBe(true);
    }, 60_000);

    it("2. the list Changes is filled after an edit, and not shown", async () => {
      await show("part-headline", width);
      const list = editor.page.locator('section[aria-labelledby="lg-insp-changes-title"]').first();
      await editor.page.locator('[data-insp-entry="part-headline"]:visible [data-section-reference]').getByRole("button", { name: "Edit Section" }).click();
      await editor.page.locator("#lg-section-headline").fill("Another made-up title");
      await expect.poll(() => list.locator("[data-insp-changes] li").count(), { message: "the page still has the change, beside 'Everything else'" }).toBeGreaterThan(1);
      expect(await list.isVisible()).toBe(false);
    }, 60_000);

    it("4. the words + Condition, also in Create account and in Continue when", async () => {
      await editor.open("part-create-account", width);
      await editor.tab("Show when");
      const add = editor.page.locator("[data-l12-show-add]:visible").first();
      await add.waitFor();
      expect(await add.textContent()).toBe("+ Condition");
      expect(await editor.page.locator("[data-builder-studio]").getByText("+ Add condition", { exact: true }).count()).toBe(0);
    }, 60_000);

    it("3. the switches under Show", async () => {
      await show("part-checkout", width);
      const rows = editor.page.locator("[data-checkout-show] .lg-insp-toggle");
      await rows.first().waitFor();
      const drawn = await rows.evaluateAll(els => els.map(el => {
        const box = (one: unknown) => (one as { getBoundingClientRect(): { left: number; right: number } }).getBoundingClientRect(), row = el as unknown as { querySelector(css: string): unknown };
        const words = box(row.querySelector(".form-label")), control = box(row.querySelector("input")), all = box(el);
        return { nameFirst: words.right <= control.left, atTheEdges: words.left - all.left < 1 && all.right - control.right < 1, line: (globalThis as any).getComputedStyle(el).borderBottomWidth };
      }));
      expect(drawn.length).toBeGreaterThan(1);
      for (const row of drawn) expect(row).toEqual({ nameFirst: true, atTheEdges: true, line: "1px" });
    }, 60_000);
  });
});
