import type { DynOptionGroupDef } from "../registry";

// K2-01 (L2-41): "Hidden on this screen (its text is kept)" — screens editor Outline › Part.
// Stored as props.dyn.hidden on any part node. Absent = shown (today's behaviour); the part's
// own text and settings stay stored. The page renderer leaves a hidden part off the page and the
// dynamic engine treats it as not shown, so it never blocks Continue.
export const HIDDEN_PART_KEY = "hidden";

export const hiddenOption: DynOptionGroupDef = {
  lane: "f",
  key: HIDDEN_PART_KEY,
  forTypes: "*",
  validate(value) {
    return typeof value === "boolean"
      ? []
      : [{ path: "", code: "invalid_hidden", message: "Hidden on this screen must be on or off." }];
  },
  project(value) {
    return value === true ? true : undefined;
  },
  packs: [],
};

export function isHiddenPart(node: { props?: unknown }): boolean {
  const props = node.props;
  if (props === null || typeof props !== "object") return false;
  const options = (props as Record<string, unknown>).dyn;
  return options !== null && typeof options === "object" && !Array.isArray(options) &&
    (options as Record<string, unknown>)[HIDDEN_PART_KEY] === true;
}
