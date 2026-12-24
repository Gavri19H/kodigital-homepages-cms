// B5: "Hidden on this screen (its text is kept)" stands in the Show when tab of the part it hides, in the real editor at 390 and 1280
// (S0, REQUESTS line 1552). Red on the base: every case, the tab has no such switch.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startEditor, type Editor } from "./helpers/dyn-look-p05-editor";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

describe.skipIf(!hasSqlite)("Hidden on this screen", () => {
  let editor: Editor;
  beforeAll(async () => { editor = await startEditor(); }, 120_000);
  afterAll(() => editor?.stop());
  const tick = () => editor.page.getByRole("switch", { name: "Hidden on this screen", exact: true });
  const show = async (entry: string, width: number) => { await editor.open(entry, width); await editor.tab("Show when"); await tick().waitFor(); };
  const inPage = () => editor.page.evaluate(() => (globalThis as any).__LG_INSPECTOR__.studio.selected());

  describe.each([390, 1280])("at %i", width => {
    it.each(["part-text", "part-choice", "part-group"])("hides %s, keeps everything in it, and shows it again", async entry => {
      const before = editor.part(entry);
      await show(entry, width);
      expect(await tick().isChecked()).toBe(false);
      await tick().check();
      expect(await inPage()).toEqual({ ...before, props: { ...before.props, dyn: { ...before.props?.dyn, hidden: true } } });
      expect(await tick().isVisible(), "the tab stays open").toBe(true);
      await editor.page.evaluate(() => (globalThis as any).__LG_INSPECTOR__.studio.undo());
      await expect.poll(inPage, { message: "one Undo step" }).toEqual(before);
      await editor.tab("Show when");
      await tick().check();
      await editor.save();
      expect(editor.part(entry).props.dyn.hidden).toBe(true);
      await show(entry, width);
      expect(await tick().isChecked()).toBe(true);
      await tick().uncheck();
      await editor.save();
      expect(editor.part(entry)).toEqual(before);
    }, 120_000);

    it("keeps an edit that still stands in the panel", async () => {
      const before = editor.part("part-text");
      await editor.open("part-text", width);
      await editor.tab("Content");
      await editor.page.locator('[data-insp-control="part-text/content/text"]').locator("textarea, input").first().fill("Other made-up words");
      await editor.tab("Show when");
      await tick().check();
      await editor.save();
      expect(editor.part("part-text").props).toMatchObject({ text: "Other made-up words", dyn: { hidden: true } });
      editor.setPart("part-text", before);
    }, 90_000);

    it("refuses to hide the only way on, and says what to do", async () => {
      const before = editor.part("part-button");
      await show("part-button", width);
      await editor.page.evaluate(() => {
        const studio = (globalThis as any).__LG_INSPECTOR__.studio, node = studio.selected(), state = studio.state();
        delete node.props?.dyn?.button_action; // a plain Continue, and the only one of a screen that moves on by its button
        state.content.components = state.content.components.filter((part: any) => part === node || !/Button$/.test(part.type));
        delete state.continue_timing;
        state.continue_mode = "button";
      });
      await tick().click();
      expect(await tick().isChecked()).toBe(false);
      expect(await editor.page.locator("[data-part-hidden-note]:visible").textContent()).toContain("This is the only Continue button");
      expect((await inPage()).props?.dyn ?? {}).not.toHaveProperty("hidden");
      expect(editor.part("part-button")).toEqual(before);
    }, 60_000);

    it("stands in one place: the outline's own panel no longer shows it", async () => {
      await editor.open("part-text", width);
      const old = editor.page.locator('[data-insp-control="fn-outline/part/hidden-on-this-screen-its-text-is-kept"]').first();
      await editor.page.evaluate(() => { const api = (globalThis as any).__LG_INSPECTOR__; api.openView("fn-outline", api.studio.selected(), { owner: "part" }); });
      expect(await old.count()).toBe(1);
      expect(await old.isVisible()).toBe(false);
    }, 60_000);
  });
});
