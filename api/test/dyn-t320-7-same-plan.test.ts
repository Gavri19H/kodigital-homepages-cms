import { expect, it, vi } from "vitest";
import { inspectorBootstrapJson } from "../src/admin/leadgen/inspector/engine";
import { MAP_ROWS, type MapRow } from "../src/public/leadgen/look/map/index";
import { planLookSave } from "../src/public/leadgen/look/save";

const counts = vi.hoisted(() => ({ comparisons: 0 }));
vi.mock("../src/public/leadgen/look/project", async importOriginal => {
  const project = await importOriginal<typeof import("../src/public/leadgen/look/project")>();
  return { ...project, sameSize(name: MapRow, exact: MapRow) {
    counts.comparisons++;
    return project.sameSize(name, exact);
  } };
});

const setupComparisons = counts.comparisons;
const node = { type: "ButtonAnswerGroup", question_id: "q", props: { choice_text: { size: "s", size_px: 24 } },
  look: { answer_text: { "text.size": 27 }, answer_card: { "text.size": 19, "text.size@phone": 17, "text.size@desktop": 39 } } };
const current = { section: { public_id: "s", content_json: { components: [node] } }, node, nodePath: [0], entry: "part-choice" };
const plan = (rows: readonly MapRow[] = MAP_ROWS) => planLookSave({ scope: "part", targetId: "s", rows, current, role: "answer_card", changes: { "text.size": 31 } });

it("keeps the ordered Choice plan when the card and its words both have sizes", () => {
  expect(JSON.stringify(plan())).toBe(JSON.stringify({
    scope: "part", targetId: "s", role: "answer_card",
    looks: { answer_card: { "text.size": null, "text.size@phone": null, "text.size@desktop": null },
      answer_text: { "text.size": 31, "text.scale": null } },
    clear: [
      { owner: "part", path: "props.choice_text.size", control: "part-choice/style/answer-text-size" },
      { owner: "part", path: "props.choice_text.size_px", control: "part-choice/style/exact-answer-text-size" },
    ], nodePath: [0], current,
  }));
});

it("reuses the map's size pairs for both a plan and inspector bootstrap", () => {
  // Moving an all-pairs scan to module load would still make the first request pay for it.
  expect(setupComparisons).toBeLessThan(2 * MAP_ROWS.length);
  counts.comparisons = 0;
  plan();
  const save = counts.comparisons;
  const { namedSizes } = JSON.parse(inspectorBootstrapJson());
  expect(namedSizes).toContainEqual({ name: "part-choice/style/answer-height", entry: "part-choice",
    path: "design_overrides.size.height", role: "answer_card", keys: ["size.height", "size.min_height"],
    fields: ["props.dyn.choice_look.card_height", "props.dyn.choice_look.min_height"],
    typed: ["part-choice/style/exact-card-height", "part-choice/style/minimum-answer-height"] });
  expect({ save, opening: counts.comparisons - save }).toEqual({ save: 0, opening: 0 });
});

it("uses only the supplied rows, even when a caller changes its map between plans", () => {
  const rows = structuredClone(MAP_ROWS.filter(row => row.entry === "part-choice"));
  const name = rows.find(row => row.control === "part-choice/style/answer-text-size")!;
  expect(plan(rows)).toEqual(plan());
  rows.splice(rows.indexOf(name), 1);
  expect(plan(rows).looks).toEqual({ answer_card: { "text.size": 31 } });
});
