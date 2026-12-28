// B5-1, P01's and S0's condition (23 Dec, REQUESTS "YOUR THREE LINES IN OUR FILES"): a Text whose kind was changed, with an exact
// size. The size goes with the text to the new kind, and no step of "Size" shows as picked beside it, for all four kinds of
// this part. Emptying the field gives the kind its own size back, and a second save changes nothing.
// WAITS FOR P01-A3E (the exact size follows the drawn kind) and for `draws` on the map row part-text/style/size (REQUESTS line
// 2730; the rule itself: dyn-look-b5-steps-beside-exact): RED until this branch stands on both. It is not skipped, so it can't be forgotten.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { studioControl } from "./helpers/part-style";
import { makePart } from "./helpers/dyn-look-check7-inputs";
import { startEditor, type Editor } from "./helpers/dyn-look-p05-editor";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const ENTRY = "part-text", KIND = "content/role";
/** Stored kind before → the kind picked in the editor. */
const KINDS: [from: string, to: string, stored: string][] = [["body", "Heading", "heading"], ["heading", "Body", "body"], ["body", "Kicker", "category_label"], ["heading", "Helper", "helper"]];

describe.skipIf(!hasSqlite)("a Text with an exact size changes its kind", () => {
  let editor: Editor;
  beforeAll(async () => { editor = await startEditor(); }, 120_000);
  afterAll(() => editor?.stop());

  // T304.1 puts the steps and px in a single Size list or bar.
  function sizeControl() {
    const row = editor.page.locator('[data-insp-entry="part-text"] [data-one-control][data-look-key="text.size"]');
    const pixels = row.locator('input[type="number"]');
    const choice = studioControl(row.locator('select[aria-label="Size"]'));
    const read = async () => {
      await studioControl(row).reveal();
      const picked = await studioControl(row).selected();
      expect(picked).toHaveLength(1);
      if (picked[0] === "px") await pixels.waitFor();
      return { steps: picked.filter(word => word !== "px"), exact: await pixels.inputValue() };
    };
    const type = async (value: string) => {
      if (!await pixels.isVisible()) await choice.select("unit:px");
      await studioControl(pixels).fill(value);
      await editor.save();
    };
    return { read, type };
  }

  it.each([390, 1280])("at %i: exact size stored, no step marked; field emptied, saved, loaded: the stored step is marked again", async width => {
    const before = editor.part(ENTRY), { read, type } = sizeControl();
    const size = async () => {
      await editor.open(ENTRY, width);
      await editor.tab("Style");
      return (await read()).steps;
    };
    try {
      const plain = makePart("part-text", 1) as Record<string, any>;
      editor.setPart("part-text", { ...plain, props: { ...plain.props, role: "body", dyn: { text_look: { size: "large" } } }, question_id: before.question_id } as never);
      expect(await size(), "as stored").toEqual(["Large"]);
      await type("17");
      expect(await size(), "beside 17 px").toEqual([]);
      await type("");
      expect(await size(), "after emptying the field").toEqual(["Large"]);
    } finally { editor.setPart("part-text", before); }
  }, 120_000);

  describe.each([390, 1280])("at %i", width => {
    it.each(KINDS)("from %s to %s", async (from, to, stored) => {
      const before = editor.part(ENTRY);
      const row = (name: string) => editor.page.locator(`[data-insp-control="${ENTRY}/${name}"]`).first();
      const show = async (tab: string) => { await editor.open(ENTRY, width); await editor.tab(tab); };
      const { read, type } = sizeControl();
      const size = async () => {
        await show("Style");
        return read();
      };
      try {
        const plain = makePart(ENTRY, 1) as Record<string, any>;
        editor.setPart(ENTRY, { ...plain, props: { ...plain.props, role: from }, question_id: before.question_id } as never);
        const own = (await size()).steps;
        await type("17");
        expect(await size(), "17 px on the first kind").toEqual({ steps: [], exact: "17" });

        await show("Content");
        // T115 presents the seven kinds as a list backed by hidden buttons.
        await studioControl(row(KIND)).pick(to);
        await editor.save();
        expect(await size(), "after the change of kind").toEqual({ steps: [], exact: "17" });
        expect(editor.part(ENTRY).props.role).toBe(stored);

        await type("");
        expect(await size(), "after emptying the field").toEqual({ steps: own, exact: "" });
        expect(JSON.stringify(editor.part(ENTRY)), "no 17 is left anywhere in the part").not.toMatch(/size[^,}]*:\s*"?17\b/);

        // One more save with another change, then the size row must not have moved.
        await show("Content");
        await studioControl(row("content/text").locator("textarea")).fill("Another made-up line");
        await editor.save();
        expect(await size(), "after one more save").toEqual({ steps: own, exact: "" });
      } finally { editor.setPart(ENTRY, before); }
    }, 180_000);
  });
});
