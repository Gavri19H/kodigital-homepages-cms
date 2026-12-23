// S0 1962 · A custom value that no chip means leaves the preset unpicked.
import { expect, it } from "vitest";
import { rowsFor } from "../src/public/leadgen/look/map/index";
import { partReadBack, writePartEdits } from "../src/public/leadgen/look/write-through";
import { makePart } from "./helpers/dyn-look-check7-inputs";

function readPick(part: string, name: string, value: string | number) {
  const rows = rowsFor(part);
  const row = rows.find(r => r.control === `${part}/style/${name}`)!;
  const saved = writePartEdits({ components: [makePart(part, 1)] }, [{ row, nodePath: [0], value }], rows);
  const view = partReadBack(saved, rows) as { components: [{ unmatched_presets?: string[] }] };
  return view.components[0];
}

it("B1e · exact box height leaves the height chips unpicked even without padding keys", () => {
  const view = readPick("part-free-text", "exact-box-height", 80);
  expect(view).toHaveProperty("look.input", { "size.height": "80px", "size.min_height": 0 });
  expect(view.unmatched_presets).toEqual(expect.arrayContaining(["part-free-text/style/box-height"]));
});

it("B1e · a custom border colour alone leaves the border chips unpicked", () => {
  const view = readPick("part-card", "border-colour", "own_123456");
  expect(view).toHaveProperty("look.info_card", { "box.border.colour": "#123456" });
  expect(view.unmatched_presets).toEqual(expect.arrayContaining(["part-card/style/border"]));
});

it("B1e · a custom border width alone leaves the border chips unpicked", () => {
  const view = readPick("part-card", "border-width", 17);
  expect(view).toHaveProperty("look.info_card", { "box.border.width": 17 });
  expect(view.unmatched_presets).toEqual(expect.arrayContaining(["part-card/style/border"]));
});

it("B1e · the None border chip needs no colour and no unmatched list", () => {
  const view = readPick("part-card", "border", "none");
  expect(view).toHaveProperty("props.dyn.card_border", "none");
  expect(view).not.toHaveProperty("unmatched_presets");
});

// P05's other five custom values. The Headline case lives in dyn-look-p01-readback-unmatched.
it.each(["part-choice", "part-picture-answers", "part-multi-select"])(
  "B1e · %s still flags custom corners", part => {
    const view = readPick(part, "corner-radius", 17);
    expect(view.unmatched_presets).toEqual(expect.arrayContaining([`${part}/style/corners`]));
  });

it.each(["part-subheadline", "part-trust"])("B1e · %s still flags custom size", part => {
  const view = readPick(part, "exact-size", 17);
  expect(view.unmatched_presets).toEqual(expect.arrayContaining([`${part}/style/size`]));
});
