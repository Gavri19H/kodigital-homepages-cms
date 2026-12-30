// B5: "Mode" of a Checkout, Buy or One-tap add-on, in the real editor at 390 and 1280 (S0, REQUESTS line 2488: "switching asks before
// it changes which products are sold, and No changes nothing"; the drawing: studio-prototype.html, var I, Checkout).
// Red on the base: every case, the control isn't there.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { validateCheckout } from "../src/public/leadgen/dynamic/l9/model";
import { startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const PICKS = ["products", "picked_first", "most_popular", "picked_first_by_variant"];

describe.skipIf(!hasSqlite)("Mode of a Checkout", () => {
  let editor: Editor;
  const asked: string[] = [], left: string[] = []; // asked: windows of the browser; the switch asks in the CMS dialog instead
  beforeAll(async () => {
    editor = await startEditor();
    editor.page.on("dialog", dialog => {
      if (dialog.type() === "beforeunload") { left.push(dialog.type()); return void dialog.accept(); }
      asked.push(dialog.message());
      return void dialog.dismiss();
    });
  }, 120_000);
  afterAll(() => editor?.stop());
  const show = async (entry: string, width: number) => { asked.length = 0; await editor.open(entry, width); await editor.tab("Content"); };
  const chip = (name: string) => editor.page.locator("[data-checkout-mode]:visible").getByRole("button", { name, exact: true });
  const pressed = async () => [await chip("Buy").getAttribute("aria-pressed"), await chip("One-tap add-on").getAttribute("aria-pressed")];
  const box = () => editor.page.locator("dialog.studio-confirm[open]");
  const question = async () => { await box().waitFor(); return [await box().locator("b").textContent(), await box().locator("p").textContent()]; };
  const answer = async (name: "Cancel" | "Switch") => { await box().getByRole("button", { name, exact: true }).click(); await box().waitFor({ state: "hidden" }); };
  const panel = () => editor.page.locator("[data-insp-entry]:visible").first().getAttribute("data-insp-entry");

  describe.each([390, 1280])("at %i", width => {
    it.each([["part-checkout", "Buy"], ["part-plan-cards", "Buy"], ["part-addon-offer", "One-tap add-on"]])(
      "stands between Offer from and Show in %s and shows what is stored", async (entry, now) => {
        await show(entry, width);
        expect(await pressed()).toEqual([String(now === "Buy"), String(now !== "Buy")]);
        const top = async (css: string) => (await editor.page.locator(css).first().boundingBox())!.y;
        const at = [await top(`[data-insp-control="${entry}/content/offer-from"]`), await top("[data-checkout-mode]:visible"), await top("[data-checkout-show]:visible")];
        expect([...at].sort((a, b) => a - b)).toEqual(at);
        await chip(now).click();
        expect([asked, await box().count()], "the mode it already has asks nothing").toEqual([[], 0]);
      }, 60_000);

    it("No changes nothing", async () => {
      const before = editor.part("part-checkout");
      await show("part-checkout", width);
      await chip("One-tap add-on").click();
      const [title, body] = await question();
      expect(title).toBe("Switch to One-tap?");
      expect(body).toContain("sells the add-ons of the offer, not its plans");
      expect(body).toContain("The picked plans are cleared");
      await answer("Cancel");
      expect(asked).toEqual([]);
      expect([await panel(), await pressed()]).toEqual(["part-checkout", ["true", "false"]]);
      const writes = editor.writes.length;
      left.length = 0;
      await editor.page.reload();
      expect(left, "nothing is unsaved, so leaving asks nothing").toEqual([]);
      // A preview and the editor's own check before Save of this section are POSTs too, but they store nothing.
      const check = `/api/admin/leadgen/sections/${editor.ids.sections["part-checkout"]}/check-save`;
      expect(editor.writes.slice(writes).filter(write => write.path !== "/api/admin/leadgen/sections/preview" && !(write.method === "POST" && write.path === check))).toEqual([]);
      expect(editor.part("part-checkout")).toEqual(before);
    }, 60_000);

    it("Yes sells the add-ons, keeps the words of the plans, and one Undo brings all of it back", async () => {
      const before = editor.part("part-checkout");
      await show("part-checkout", width);
      await chip("One-tap add-on").click();
      await answer("Switch");
      await expect.poll(panel).toBe("part-addon-offer");
      expect(await pressed()).toEqual(["false", "true"]);
      await editor.page.evaluate(() => (globalThis as any).__LG_INSPECTOR__.studio.undo());
      await expect.poll(panel).toBe("part-checkout");
      await editor.tab("Content");
      expect(await pressed()).toEqual(["true", "false"]);

      await chip("One-tap add-on").click();
      await answer("Switch");
      await expect.poll(panel).toBe("part-addon-offer");
      await editor.save();
      const stored = editor.part("part-checkout"), { mode: _, ...rest } = before.props as Obj;
      for (const key of PICKS) delete rest[key];
      expect(stored.props).toEqual({ ...rest, mode: "one_tap" });
      expect(validateCheckout(stored)).toEqual([]);
      // Loaded again: the helper presses the same part and says which panel it got.
      await expect(editor.open("part-checkout", width)).rejects.toThrow("the editor shows part-addon-offer");
      await editor.tab("Content");
      expect([await panel(), await pressed()], "after loading again").toEqual(["part-addon-offer", ["false", "true"]]);
      editor.setPart("part-checkout", before);
    }, 90_000);

    it("back to Buy lets go of what only an add-on may store, and says so", async () => {
      const before = editor.part("part-addon-offer");
      editor.setPart("part-addon-offer", { ...before, props: { ...before.props, source: { follow_payment: true }, value_multiplier: 2, final_value_base: { num: 10 } } });
      const stored = editor.part("part-addon-offer").props, selected = () => editor.page.evaluate(() => (globalThis as any).__LG_INSPECTOR__.studio.selected().props) as Promise<Obj>;
      await show("part-addon-offer", width);
      await chip("Buy").click();
      const [title, body] = await question();
      expect(title).toBe("Switch to Buy?");
      expect(body).toContain("sells the plans of the offer, not its add-ons");
      expect(body).toContain("The picked add-ons are cleared");
      expect(body).toContain("purchase value");
      expect(body).toContain("Choose an offer afterwards");
      await answer("Cancel");
      expect([asked, await panel(), await selected()], "No changes nothing").toEqual([[], "part-addon-offer", stored]);
      await chip("Buy").click();
      await answer("Switch");
      await expect.poll(panel).toBe("part-checkout");
      const props = await selected();
      for (const key of [...PICKS, "mode", "source", "value_multiplier", "final_value_base"]) expect(props, key).not.toHaveProperty(key);
      expect(props.addon_look).toEqual(before.props.addon_look);
      expect(validateCheckout({ type: "Checkout", props }).map(issue => issue.path), "only the offer is still to choose").toEqual(["props.source"]);
      await editor.page.evaluate(() => (globalThis as any).__LG_INSPECTOR__.studio.undo());
      await expect.poll(panel).toBe("part-addon-offer");
      expect(await selected(), "one Undo brings all of it back").toEqual(stored);
      editor.setPart("part-addon-offer", before);
    }, 60_000);

    it("an edit still in the panel is kept by the switch", async () => {
      const before = editor.part("part-addon-offer");
      await show("part-addon-offer", width);
      await editor.page.locator('details[data-insp-group="part-addon-offer/content/after"] > summary').first().click(); // closed at first since the folds
      await editor.page.locator('[data-insp-control="part-addon-offer/content/button-text"]').locator("input, textarea").first().fill("Add this too");
      await chip("Buy").click();
      await answer("Switch");
      await expect.poll(panel).toBe("part-checkout");
      await editor.save();
      expect(editor.part("part-addon-offer").props.texts.button).toBe("Add this too");
      expect(editor.part("part-addon-offer").props).not.toHaveProperty("mode");
      editor.setPart("part-addon-offer", before);
    }, 90_000);
  });
});
