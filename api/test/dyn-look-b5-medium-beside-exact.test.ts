// B5-1 (S0, REQUESTS line 2592 (B)): with an exact answer text size the chip "Medium" still showed as picked. The two are
// stored under two keys of which only one can be there (shape.v2.json exclusive_pairs), and the read-back looked at the chip's own.
// One rule for every such pair. Red on the base: cases 1 and 4. The pairs of dyn-look-p05-one-value drive it too (P05_RUN_HELD=1).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rowsFor } from "../src/public/leadgen/look/map/index";
import { partReadBack, writePartEdits } from "../src/public/leadgen/look/write-through";
import { makePart } from "./helpers/dyn-look-check7-inputs";
import { startEditor, type Editor } from "./helpers/dyn-look-p05-editor";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const SIZE = "style/answer-text-size", EXACT = "style/exact-answer-text-size";
type View = { look?: Record<string, Record<string, unknown>>; unmatched_presets?: string[] };
function readBack(part: string, edits: [name: string, value: string | number][]): View {
  const rows = rowsFor(part);
  let saved: unknown = { components: [makePart(part, 1)] };
  for (const [name, value] of edits) saved = writePartEdits(saved as never, [{ row: rows.find(r => r.control === `${part}/${name}`)!, nodePath: [0], value }], rows);
  return (partReadBack(saved as never, rows) as { components: [View] }).components[0];
}

describe.each(["part-picture-answers", "part-multi-select"])("read-back, %s", part => {
  it("1. an exact size: no chip is the value", () => {
    const view = readBack(part, [[EXACT, 17]]);
    expect(view.look!.answer_text).toEqual({ "text.size": 17 });
    expect(view.unmatched_presets).toContain(`${part}/${SIZE}`);
  });
  it("2. nothing chosen: Medium stays the value", () => expect(readBack(part, []).unmatched_presets ?? []).not.toContain(`${part}/${SIZE}`));
  it("3. Large after an exact size: Large is the value and the exact size is gone", () => {
    const view = readBack(part, [[EXACT, 17], [SIZE, "l"]]);
    expect(view.look!.answer_text).toEqual({ "text.scale": 1.1 });
    expect(view.unmatched_presets ?? []).not.toContain(`${part}/${SIZE}`);
  });
});

describe.skipIf(!hasSqlite)("in the editor", () => {
  let editor: Editor;
  beforeAll(async () => { editor = await startEditor(); }, 120_000);
  afterAll(() => editor?.stop());

  it.each([390, 1280])("4. at %i: an exact size releases Medium; Medium picked again takes the exact size away", async width => {
    const entry = "part-multi-select", before = editor.part(entry);
    const row = (name: string) => editor.page.locator(`[data-insp-control="${entry}/${name}"]`).first();
    const show = async () => {
      await editor.open(entry, width);
      await editor.tab("Style");
      await editor.page.evaluate(() => (globalThis as any).document.querySelectorAll("[data-insp-entry] details").forEach((d: any) => { d.open = true; }));
    };
    const picked = () => row(SIZE).locator('[data-insp-option][aria-pressed="true"]').evaluateAll(els => els.map(el => el.getAttribute("data-insp-option")));
    const exact = () => row(EXACT).locator("input").first();
    try {
      editor.setPart(entry, { ...makePart(entry, 1), question_id: before.question_id, ...(before.internal_field && { internal_field: before.internal_field }) } as never);
      await show();
      expect(await picked(), "as delivered").toEqual(["Medium"]);
      await exact().fill("17");
      await exact().blur();
      await editor.save();
      await show();
      expect([await picked(), await exact().inputValue()], "after 17 px and a reload").toEqual([[], "17"]);
      await row(SIZE).locator('[data-insp-option="Medium"]').click();
      await editor.save();
      await show();
      expect([await picked(), await exact().inputValue()], "after Medium and a reload").toEqual([["Medium"], ""]);
      expect(editor.part(entry).look?.answer_text?.["text.size"], "the exact size is not stored any more").toBeUndefined();
    } finally { editor.setPart(entry, before); }
  }, 120_000);
});
