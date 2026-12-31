import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chooseElement, studioControl } from "./helpers/part-style";
import { makePart } from "./helpers/dyn-look-check7-inputs";
import { startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

describe.skipIf(!hasSqlite)("Medium clears an older exact answer size", () => {
  let editor: Editor;
  beforeAll(async () => { editor = await startEditor(); }, 120_000);
  afterAll(() => editor?.stop());

  it.each([390, 1280])("at %i the following headline save keeps the reset", async width => {
    const entry = "part-multi-select", before = editor.part(entry);
    const { page, writes } = editor;
    // T115 puts the two answer size writers together on Answer text.
    const panel = page.locator(`[data-insp-entry="${entry}"] [data-insp-tab="Style"]`);
    const exact = panel.locator('[data-look-key="text.size"] input[type=number]');
    const medium = panel.locator(`[data-look-preset="${entry}/style/answer-text-size"]`).getByRole("button", { name: "Medium", exact: true });
    const style = async () => {
      await editor.tab("Style");
      await chooseElement(panel, "answer_text");
      await studioControl(exact).reveal();
      await medium.waitFor();
    };
    function reset(part: Obj) {
      expect(part.props?.choice_text?.size_px).toBeUndefined();
      expect(part.look?.answer_text?.["text.size"]).toBeUndefined();
    }
    const saved = page.locator("[data-insp-save-status]").filter({ hasText: /^Saved\.$/ });
    try {
      editor.setPart(entry, { ...makePart(entry, 1), question_id: before.question_id, internal_field: before.internal_field });
      await editor.open(entry, width);
      await style();
      await exact.fill("17");
      await exact.blur();
      await editor.save();
      await style();
      expect(await exact.inputValue()).toBe("17");
      await medium.click();

      // Capture the open draft before the editor's own success navigation.
      // A fresh document would hide a stale size in the in-memory record.
      await page.evaluate(() => {
        const win = globalThis as any, studio = win.__LG_INSPECTOR__.studio;
        win.sessionStorage.removeItem("mediumDraft");
        studio.on("saved", () => {
          win.sessionStorage.mediumDraft = JSON.stringify(studio.draftSection().content.components[1]);
        });
      });
      await editor.save();
      await saved.waitFor();
      reset(await page.evaluate(() => JSON.parse((globalThis as any).sessionStorage.mediumDraft)));
      reset(editor.part(entry));

      await page.locator('[data-outline-path="components[0]"] [data-outline-row="part"]').first().click();
      await editor.tab("Content");
      await page.locator('[data-insp-entry="part-headline"]:visible [data-section-reference]').getByRole("button", { name: "Edit Section" }).click();
      const title = page.locator("#lg-section-headline");
      const words = "New title " + width;
      await title.fill(words);
      await title.blur();
      writes.length = 0;
      await editor.save();
      await saved.waitFor();
      const patches = writes.filter(w => w.method === "PATCH" && w.path.endsWith("/sections/" + editor.ids.sections[entry]));
      expect(patches).toHaveLength(1);
      const patch = JSON.parse(patches[0]!.body);
      expect(patch.headline_text).toBe(words);
      if (patch.content_json) reset(JSON.parse(patch.content_json).components[1]);
      reset(editor.part(entry));
      await editor.open(entry, width);
      await style();
      expect(await medium.getAttribute("aria-pressed")).toBe("true");
      expect(await exact.inputValue()).toBe("");
    } finally { editor.setPart(entry, before); }
  }, 120_000);
});
