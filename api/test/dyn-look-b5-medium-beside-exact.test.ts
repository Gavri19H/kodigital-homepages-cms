import { chooseElement, openParents } from "./helpers/part-style";
// B5-1 (S0, REQUESTS line 2592 (B)): with an exact answer text size the chip "Medium" still showed as picked. The two are
// stored under two keys of which only one can be there (shape.v2.json exclusive_pairs), and the read-back looked at the chip's own.
// One rule for every such pair, tried on every part control of every pair (P01's and S0's condition, 23 Dec). Red on the base:
// the cases of text.size + text.scale, of size.height + size.min_height, 1 and 4. The pairs of dyn-look-p05-one-value drive it too (P05_RUN_HELD=1).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ADD_PART_TYPES } from "../src/admin/leadgen/studio/add-part";
import { inspectorBootstrapJson } from "../src/admin/leadgen/inspector/engine";
import { rowDestinations } from "../src/public/leadgen/look/binding-fields";
import { MAP_ROWS, rowsFor } from "../src/public/leadgen/look/map/index";
import { lookKeyOffered } from "../src/public/leadgen/look/shape";
import shape from "../src/public/leadgen/look/shape.v2.json";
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

/** A legal value of each key that stands in a pair. A new pair without one fails here, so it can't slip by. */
const SAMPLE: Record<string, unknown> = { "text.size": 17, "text.scale": 1.1, "size.height": "80px", "size.min_height": 80,
  "box.shadow.step": "sm", "box.shadow.x": 3 };
const leaf = (node: unknown, path: string) => { const segs = path.split("."), last = segs.pop()!; return { home: segs.reduce<any>((v, k) => v?.[k], node), last }; };

// A pair that only the page's frame can hold (the progress row's Content / Full) has no part to try it on.
const PAIRS = (shape.exclusive_pairs as [string, string][]).filter(([a]) => MAP_ROWS.some(row => row.binding?.owner === "part" && row.role !== "" && lookKeyOffered(row.role, a)));
describe.each(PAIRS)("the pair %s and %s", (a, b) => {
  /** Every part control with steps that writes one of the two, with the key that would win over it. */
  const cases = MAP_ROWS.filter(row => row.kind === "look" && row.look_kind === "preset" && row.binding.owner === "part" && row.binding.kind !== "widget")
    .flatMap(row => rowDestinations(row).filter(d => d.key === a || d.key === b).map(d => ({ row, role: d.role as string, rival: d.key === a ? b : a })))
    .filter((c, i, all) => all.findIndex(o => o.row === c.row && o.role === c.role && o.rival === c.rival) === i);

  it("has a value here and a control with steps", () => {
    expect([SAMPLE[a], SAMPLE[b]]).not.toContain(undefined);
    expect(cases.length).toBeGreaterThan(0);
  });

  it("the rival stored: no step is the value; nothing stored: the default stays the value; picking the default takes the rival out", () => {
    const wrong: string[] = [], drops = JSON.parse(inspectorBootstrapJson()).presetLooks as Record<string, Record<string, string[]>>;
    for (const { row, role, rival } of cases) {
      if (!Object.hasOwn(ADD_PART_TYPES, row.entry)) { wrong.push(`${row.control}: no plain part to try it on`); continue; }
      const plain = makePart(row.entry, 1), old = leaf(plain, row.binding.path);
      if (old.home) delete old.home[old.last]; // the plain part may come with a step already chosen
      const flagged = (look?: unknown) => ((partReadBack({ components: [{ ...plain, ...(look !== undefined && { look }) }] }, rowsFor(row.entry)) as
        { components: [View] }).components[0].unmatched_presets ?? []).includes(row.control);
      if (!flagged({ [role]: { [rival]: SAMPLE[rival] } })) wrong.push(`${row.control}: a step shows beside ${rival}`);
      if (flagged()) wrong.push(`${row.control}: the default is not the value on a plain part`);
      if (!drops[row.control]?.[role]?.includes(rival)) wrong.push(`${row.control}: the default leaves ${rival} stored`);
    }
    expect(wrong).toEqual([]);
  });
});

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
    const style = editor.page.locator(`[data-insp-entry="${entry}"] [data-insp-tab="Style"]`);
    const choices = style.locator(`[data-look-preset="${entry}/${SIZE}"] [data-look-control="chips"]`);
    const show = async () => {
      await editor.open(entry, width);
      await editor.tab("Style");
      await chooseElement(style, "answer_text");
      await choices.waitFor({ state: "attached" });
      await openParents(choices);
      await choices.waitFor();
    };
    const picked = () => choices.locator('button[aria-pressed="true"]').allInnerTexts();
    const exact = () => style.locator('[data-look-key="text.size"] input[type=number]:visible');
    try {
      editor.setPart(entry, { ...makePart(entry, 1), question_id: before.question_id, ...(before.internal_field && { internal_field: before.internal_field }) } as never);
      await show();
      expect(await picked(), "as delivered").toEqual(["Medium"]);
      await exact().fill("17");
      await exact().blur();
      await editor.save();
      await show();
      expect([await picked(), await exact().inputValue()], "after 17 px and a reload").toEqual([[], "17"]);
      await choices.getByRole("button", { name: "Medium", exact: true }).click();
      await editor.save();
      await show();
      expect([await picked(), await exact().inputValue()], "after Medium and a reload").toEqual([["Medium"], ""]);
      expect(editor.part(entry).look?.answer_text?.["text.size"], "the exact size is not stored any more").toBeUndefined();
    } finally { editor.setPart(entry, before); }
  }, 120_000);
});
