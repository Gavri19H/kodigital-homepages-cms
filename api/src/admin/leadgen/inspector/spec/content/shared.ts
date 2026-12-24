// Helpers shared by the parts-content entries (moved verbatim from spec/parts-content.ts by S0). Integrator-only:
// a slice overrides a helper's output in its own spec/content/<entry>.ts instead of editing this file.
import { ALL_KEYS } from "../../../../../public/leadgen/dynamic/keys";
import { KEYS_6B } from "../../../../../public/leadgen/dynamic/keys/6b";
import { COMPARE_CHIPS } from "../../../../../public/leadgen/dynamic/l3/options";
import { std } from "../../engine";
import type { Binding, ControlId, ScalarBinding, WidgetBinding } from "../../types";

// content-schema.ts:2481–2490. A row slot centres only with explicit layout.align
// (presets.ts:6103 and default-funnel/styles.ts:1060–1062). Absence inherits placement.
export const alignment: ScalarBinding = {
  kind: "scalar", owner: "part", path: "layout.align", key: "existing:layout.align",
  valueMap: [
    { option: "Left", stored: "start" }, { option: "Centre", stored: "center" }, { option: "Right", stored: "end" },
  ],
};

// W2-F (conductor ruling C-7): the text's own alignment, size and weight, stored in
// text_look (dynamic/l3/options.ts textLook) and drawn on the part itself. Absent = the role's own look.
export function textLookField(field: string, options: Partial<ScalarBinding>): ScalarBinding {
  const path = "props.dyn.text_look." + field;
  return { kind: "scalar", owner: "part", path, key: "existing:" + path, ...options };
}

export const textAlign = textLookField("align", {
  forTypes: ["TextBlock"],
  valueMap: [
    { option: "Left", stored: "left" }, { option: "Centre", stored: "center" }, { option: "Right", stored: "right" },
  ],
  // 59 Texts in the local screens keep their alignment here (S0, REQUESTS line 1545).
  older: alignment.valueMap!.map(({ option, stored }) => ({ path: "layout.align", option, stored })),
});

export function headlineBindings(entry: string, inheritedColour: string): Record<ControlId, Binding> {
  return {
    ...std(entry),
    [`${entry}/style/alignment`]: alignment,
    // content-schema.ts:215–217,2390 and presets.ts:1233,1254. Existing hex overrides stay readable.
    [`${entry}/style/text-colour`]: {
      kind: "scalar", owner: "part", path: "design_overrides.featureColor", key: "existing:design_overrides.featureColor",
      colour: "theme-role", absentOption: inheritedColour,
    },
    // dynamic/l3/options.ts:161–175. An authored {} enables count-up.
    [`${entry}/animation/count-up-when-shown`]: {
      kind: "scalar", owner: "part", path: "props.dyn.count_up", key: "existing:props.dyn.count_up",
      presence: { on: {} },
    },
  };
}

export function groupFields(entry: string, groupKey: string, controls: readonly string[]): Record<ControlId, Binding> {
  const covers = controls.map(control => entry + "/" + control);
  return {
    [covers[0]!]: {
      kind: "widget", owner: "part", widget: "dyn-group", covers, owns: ["props.dyn." + groupKey], config: { groupKey },
    },
  };
}

// dynamic/l3/options.ts:161–175 accepts count_up on both of these parts. An authored {} enables it.
export const countUpControls = ["animation/count-up-when-shown", "animation/count-up-from", "animation/count-up-time", "animation/several-numbers"];

export const textValues = "part-text/content/values-from-answers/values-used";

export function statField(id: string): ScalarBinding {
  const key = KEYS_6B.find(def => def.id === id);
  if (!key || key.record !== "part-type:BigNumber") throw new Error("Expected a BigNumber key for " + id);
  return {
    kind: "scalar", owner: "part", forTypes: [key.record.slice("part-type:".length)], path: key.path, key: key.id,
    ...(key.drawnStart !== undefined && { seed: "drawn" }),
  };
}

export const picture = "part-picture";

export function columnSettings(entry: string): Record<ControlId, ScalarBinding> {
  const width = entry + "/style/column-width";
  const inset = imageKey("KR7-PART-07");
  return {
    [width]: {
      ...imageKey("KR7-PART-06"), absentOption: "Use width setting", pruneEmpty: true,
      valueMap: [{ option: "Inside padding", stored: "content" }, { option: "Edge to edge", stored: "edge" }],
      clears: { "Inside padding": [inset.path], "Use width setting": [inset.path] },
    },
    [entry + "/style/column-side-space"]: {
      ...inset, number: { min: 0, max: 320, step: 1 }, absentOption: "", pruneEmpty: true,
      showIf: { control: width, equals: ["Edge to edge"] },
    },
  };
}

export const beforeAfter = "part-beforeafter";

export const table = "part-table";

export const divider = "part-divider";

export const iconList = "part-iconlist";

export const trust = "part-trust";

export const legal = "part-legal";

export const legalValues = legal + "/content/values-from-answers/values-used";

export function partKey(id: string, type: string): ScalarBinding {
  const key = ALL_KEYS.find(def => def.id === id);
  if (!key || (key.record !== "part" && key.record !== "part-type:" + type)) {
    throw new Error("Expected a part key for " + type + " at " + id);
  }
  return {
    kind: "scalar", owner: "part", path: key.path, key: key.id,
    ...(key.record !== "part" && { forTypes: [key.record.slice("part-type:".length)] }),
    ...(key.drawnStart !== undefined && { seed: "drawn" }),
  };
}

export function imageKey(id: string): ScalarBinding {
  return partKey(id, "ImageBlock");
}

export function imageField(path: string, options: Partial<ScalarBinding> = {}): ScalarBinding {
  return { kind: "scalar", owner: "part", key: "existing:" + path, path, ...options };
}

// ui-section-studio.ts:2954–2958,10651–10670. Both ImageBlock panels use the same media and alt fields.
export const imageAlt = imageField("props.alt", { absentOption: "" });

export const imageCorners = imageField("design_overrides.corners", {
  // content-schema.ts:2355–2362 accepts sharp, rounded and pill. Only Picture draws the Round choice.
  absentOption: "Funnel default",
  valueMap: [{ option: "Sharp", stored: "sharp" }, { option: "Rounded", stored: "rounded" }],
});

export function mediaPicker(path: string, covers: string[], mediaGroup = false): WidgetBinding {
  return {
    kind: "widget", owner: "part", widget: "media", covers,
    config: mediaGroup ? { path, mediaGroup } : { path },
    owns: mediaGroup ? [path, "props.dyn.media"] : [path],
  };
}

export const pictureMedia = [
  "picture", "or-a-web-address", "create-with-ai/describe-the-picture", "create-with-ai/ai-style",
  "video-and-moving-picture/video-file", "video-and-moving-picture/play-in-a-loop",
].map(field => picture + "/content/" + field);

export const leftPicture = beforeAfter + "/content/left-picture-before";

export const rightPicture = beforeAfter + "/content/right-picture-after";

export const compareTextFields = ["left_label", "left_caption", "right_label", "right_caption"];

export const compareTextControls = compareTextFields.map(field => beforeAfter + "/content/" + field.replace("_", "-"));

export function compareChips(side: "left" | "right"): WidgetBinding {
  // dynamic/l3/options.ts:216–225,289–319. Removing the last use of a chip variable also removes its span.
  const path = "props.dyn.compare." + side + "_chips";
  return {
    kind: "widget", owner: "part", widget: "list", covers: [beforeAfter + "/content/" + side + "-chips-up-to-3"],
    config: { mode: "values", path, max: COMPARE_CHIPS, row: "text" }, owns: [path, "props.dyn.compare.spans"],
  };
}

export const columnHeadings = table + "/content/column-headings";

export const columnsPath = partKey("K6b-14", "Table").path;

export const tableRows = table + "/content/rows";

export const rowsPath = partKey("K6b-39", "Table").path;

export const dividerKind = divider + "/content/kind";

export const countUpDetails = "NEEDS: L1-G4-21. Editing this field must require an enabled count_up group and preserve its untouched siblings.";

export const dividerLook = "NEEDS: L1-G4-21. Choosing Empty space must also clear the line settings, which dynamic/l3/options.ts:702–712 rejects on a gap.";

export const tileRows = "NEEDS: L4-03b / L1-G4-22. BigNumber tiles have named fields, picked spans and per-row rules.";

export const statStyle = "NEEDS: a BigNumber field for this setting. The part and its renderer have no per-part override.";
