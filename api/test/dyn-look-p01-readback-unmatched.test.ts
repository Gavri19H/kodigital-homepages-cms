// B1e · S0 REQUESTS 1962. A custom size must leave every chip unpicked, including Theme.
import { expect, it } from "vitest";
import { rowsFor } from "../src/public/leadgen/look/map/index";
import { partReadBack, writePartEdits } from "../src/public/leadgen/look/write-through";

it("flags the Headline size preset for 17 px but not for 24 px (Medium)", () => {
  const rows = rowsFor("part-headline");
  const exact = rows.find(row => row.control === "part-headline/style/exact-size")!;
  const preset = "part-headline/style/size";
  const components = ["a", "b"].map(question_id => ({ type: "QuestionHeadline", question_id }));
  const saved = writePartEdits({ components }, [
    { row: exact, nodePath: [0], value: 17 },
    { row: exact, nodePath: [1], value: 24 },
  ], rows);

  type PartView = { unmatched_presets?: string[] };
  const view = partReadBack(saved, rows) as { components: [PartView, PartView] };
  const [custom, medium] = view.components;
  expect(custom).toHaveProperty("props.dyn.title_appearance.size_px", 17);
  expect(medium).toHaveProperty("props.dyn.title_appearance.size", "medium");
  expect(medium.unmatched_presets ?? []).not.toContain(preset);
  expect(custom.unmatched_presets ?? []).toContain(preset);
});
