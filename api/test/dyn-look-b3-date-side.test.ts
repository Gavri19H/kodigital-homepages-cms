// REQUESTS records 3691 and 3703: on a Date, pressing Width changes only the width. A side somebody chose stays as it was stored, on the
// field, on the part's box or in the older setting. The real editor in Chromium, the real routes and database.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const TIMEOUT = 300_000;
const LEFT = { "place.left": 0, "place.right": "auto" }, RIGHT = { "place.left": "auto", "place.right": 0 };
const CASES: [name: string, look: Obj, align: string | undefined, press: string, px: string][] = [
  ["right, on the part's box", { slot: RIGHT }, undefined, "Small", "300px"],
  ["left, on the part's box", { slot: LEFT }, undefined, "Medium", "384px"],
  ["right, on the field itself", { input: RIGHT }, undefined, "Small", "300px"],
  ["left, on the field itself", { input: LEFT }, undefined, "Medium", "384px"],
  ["right, in its older fields", {}, "end", "Small", "300px"],
  ["no side", {}, undefined, "Small", "300px"],
];

describe.skipIf(!hasSqlite)("Width on a Date leaves its side alone", () => {
  let editor: Editor;
  beforeAll(async () => { editor = await startEditor(); editor.page.on("dialog", d => { d.accept().catch(() => {}); }); }, TIMEOUT);
  afterAll(async () => { await editor?.stop(); });

  it.each(CASES)("%s", { timeout: TIMEOUT }, async (_name, look, align, press, px) => {
    const whole = editor.part("part-date"), part = structuredClone(whole);
    if (part.design_overrides?.size) delete part.design_overrides.size.width;
    part.layout = { ...part.layout };
    if (align) part.layout.align = align; else delete part.layout.align;
    part.look = structuredClone(look);
    if (!align) part.look.input = { ...part.look.input, "size.width": "480px" };
    editor.setPart("part-date", part);
    try {
      await editor.open("part-date", 1280);
      await editor.page.locator('[data-insp-control="part-date/style/width"]').first().locator(`[data-insp-option="${press}"]`).evaluate((el: any) => el.click());
      await editor.save();
      const saved = editor.part("part-date");
      expect(saved.look).toEqual({ ...look, input: { ...look.input, "size.width": px } });
      expect(saved.layout?.align).toBe(align);
    } finally { editor.setPart("part-date", whole); }
  });
});
