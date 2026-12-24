// C1 · Height has steps and an edge to drag, on one stored field. A step is saved as a look; a dragged height stays in the old field, and the
// look of the step before must go with it, or the page keeps the step.
import { expect, it } from "vitest";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { partLookEdits, partReadBack, partWithoutEchoes, writePartEdits } from "../src/public/leadgen/look/write-through";

type Obj = Record<string, any>;
const KINDS: [string, Obj][] = [["part-email", { type: "EmailInputQuestion", internal_field: "email" }], ["part-zip", { type: "ZIPInputQuestion", internal_field: "zip" }],
  ["part-button", { type: "ContinueButton" }], ["part-picture-answers", { type: "ImageCardAnswerGrid", internal_field: "pick" }]];
/** The Studio's own save: opened with the stored looks shown, the height changed, sent back. */
function saved(node: Obj, height?: unknown): Obj {
  const stored = { components: [node] }, view = structuredClone(partReadBack(stored)) as { components: Obj[] }, part = view.components[0]!;
  delete part.design_overrides?.size?.height;
  if (height !== undefined) ((part.design_overrides ??= {}).size ??= {}).height = height;
  const out = writePartEdits(partWithoutEchoes(stored, view), partLookEdits(stored, view, undefined, true)) as { components: Obj[] };
  return out.components[0]!;
}
const step = (entry: string) => MAP_ROWS.find(r => r.entry === entry && r.kind === "look" && r.binding.path === "design_overrides.size.height")!;

it.each(KINDS)("%s: a step, then the dragged edge, then a step, then Auto", (entry, part) => {
  const row = step(entry), role = row.role;
  let node: Obj = { ...part, question_id: "q", look: { [role]: { "text.colour": "primary" } } };
  node = saved(node, "medium");
  expect(node.look[role]).toEqual({ "text.colour": "primary", ...row.options.medium });
  node = saved(node, { custom_px: 120 });
  expect(node.look, "only the height leaves the look").toEqual({ [role]: { "text.colour": "primary" } });
  expect(node.design_overrides.size.height).toEqual({ custom_px: 120 });
  expect(saved(node, { custom_px: 120 }), "saved again without a change").toEqual(node);
  node = saved(node, "small");
  expect(node.look[role]).toEqual({ "text.colour": "primary", ...row.options.small });
  expect(node.design_overrides?.size?.height).toBeUndefined();
  node = saved(node);
  expect(node.look).toEqual({ [role]: { "text.colour": "primary" } });
});
