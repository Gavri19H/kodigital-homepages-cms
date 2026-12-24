import type { Binding, CatalogueControl, ScalarBinding, WidgetBinding } from "../../types";
import { CATALOGUE } from "../../catalogue.generated";
import { IDS } from "../../widgets/r6/m05-ids";
import { KEYS_R6_M05 } from "../../../../../public/leadgen/dynamic/keys/r6-m05";
import { CHECKOUT_NARROW, CHECKOUT_WIDTH_KEY } from "../../../../../public/leadgen/dynamic/r6-m05";

// S0 std() hook for mechanism slice M05 (engine.ts std() merges it): Custom width by dragging the edge, pull-up over the
// part above, width in its row. engine.ts consults this hook only for controls its standard forms leave unbound.
// Leaf for engine.ts: imports only key/lane constants and the widget id list (widgets/r6/m05.ts imports from here).

export const WIDTH_WIDGET_ID = IDS[0]!;
// A part's Style › Width (catalogue 10-questions.js:133,163,531 and 20-content.js:48,85,138,261):
// Small / Medium / Large / Full / [Edge to edge] / Custom (drag the edge).
export const WIDTH_PRESETS: Readonly<Record<string, string>> = { Small: "s", Medium: "m", Large: "l", Full: "full" };
export const CUSTOM_OPTION = "Custom (drag the edge)";
export const EDGE_OPTION = "Edge to edge";
// content-schema.ts §7.1 (the canvas drag handles use the same rule, ui-section-studio.ts:9116-9120).
export const WIDTH_PX = { min: 200, max: 600, grid: 4 } as const;
// The parts whose Width presets.ts draws through withOwnWidth (OWN_WIDTH_TYPES: Headline, Subheadline, Text, Picture,
// Slider, Name). The classic Studio canvas gives them no live edge handle (SIZE_CONSUMING_TYPES, ui-section-studio.ts),
// so the full editor's width widget adds the side-edge handles for them (widgets/r6/m05.ts).
export const CANVAS_DRAG_TYPES: readonly string[] = [
  "QuestionHeadline", "Subheadline", "TextBlock", "ImageBlock", "NumberRangeQuestion", "NameFieldsGroup",
];
// presets.ts WIDTH_PRESET_CSS: the start of a Custom width when the canvas cannot be measured.
export const PRESET_PX: Readonly<Record<string, number>> = { s: 300, m: 384, l: 480, full: 600 };
export interface WidthConfig {
  use: "width";
  path: string;
  options: readonly string[];
  edge?: string;
}

// Style › Width with Small / Medium / Large / Full / Custom (drag the edge) (+ Edge to edge on Picture).
// design_overrides.size.width, content-schema.ts:586-599; the widget (widgets/r6/m05.ts) supplies Custom's measured px.
export const WIDTH_ENTRIES: readonly string[] = [
  "part-address", "part-amount", "part-car", "part-choice", "part-date", "part-dropdown", "part-email", "part-free-text",
  "part-headline", "part-multi-select", "part-name", "part-number", "part-phone", "part-picture", "part-picture-answers",
  "part-slider", "part-subheadline", "part-text", "part-zip",
];
const WIDTH_PATH = "design_overrides.size.width";
// K6b-13 (keys/6b.ts:112-118), drawn by l3/client/picture.ts.
const EDGE_PATH = "props.dyn.picture.edge_to_edge";
export const COLUMN_PATHS = ["props.dyn.picture.column_width", "props.dyn.picture.column_inset"];

// "Pull up over the part above" on the non-container parts: l3's props.dyn.pull_up.step (l3/options.ts:643-656),
// accepted on these types by the r6-m05 lane (dynamic/r6-m05/index.ts extendDynOptionGroupTypes).
export const PULL_UP_TYPE_OF: Readonly<Record<string, string>> = {
  "part-get-app": "GetApp", "part-in-page-progress": "InPageProgress", "part-plan-stages": "PlanStages",
  "part-rating": "Rating", "part-story": "Story", "part-timer": "Timer",
};
const PULL_UP_OPTIONS = ["None", "Small", "Medium", "Large"];

const checkoutKey = KEYS_R6_M05.find(key => key.id === "KR6-M05-01");
if (!checkoutKey || checkoutKey.path !== `props.dyn.${CHECKOUT_WIDTH_KEY}`) throw new Error("KR6-M05-01 moved");

function labels(control: CatalogueControl): string[] {
  return (control.options ?? []).map(option => option.label);
}
function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value, i) => value === b[i]);
}

function widthBinding(entryId: string, control: CatalogueControl): WidgetBinding | undefined {
  const options = labels(control);
  const edge = entryId === "part-picture";
  const expected = [...Object.keys(WIDTH_PRESETS), ...(edge ? [EDGE_OPTION] : []), CUSTOM_OPTION];
  if (!sameList(options, expected)) return undefined;
  const config: WidthConfig = { use: "width", path: WIDTH_PATH, options, ...(edge && { edge: EDGE_PATH }) };
  return {
    kind: "widget", widget: WIDTH_WIDGET_ID, covers: [control.id],
    owns: edge ? [WIDTH_PATH, EDGE_PATH, ...COLUMN_PATHS] : [WIDTH_PATH], config: { ...config },
  };
}

// Picture › Style › Width for spec/content/part-picture.ts (integrator hunk H3): presets, Edge to edge, Custom.
export function pictureWidthBinding(): WidgetBinding {
  const walk = (controls: readonly CatalogueControl[]): CatalogueControl[] =>
    controls.flatMap(control => [control, ...walk(control.items ?? [])]);
  const control = walk(CATALOGUE.find(entry => entry.id === "part-picture")?.controls ?? [])
    .find(item => item.id === "part-picture/style/width");
  const binding = control && widthBinding("part-picture", control);
  if (!binding) throw new Error("Catalogue part-picture/style/width no longer draws the M05 width options");
  return binding;
}

export function bind(entryId: string, control: CatalogueControl): Binding | undefined {
  if (control.t !== "chips") return undefined;
  // Picture binds its own Width in spec/content/part-picture.ts (P05), after std(); it takes pictureWidthBinding() there
  // (integrator hunk H3), so std() leaves it alone.
  if (control.id === `${entryId}/style/width` && WIDTH_ENTRIES.includes(entryId) && entryId !== "part-picture") {
    return widthBinding(entryId, control);
  }
  if (control.id === "part-checkout/style/width" && entryId === "part-checkout" &&
      sameList(labels(control), ["Fits the screen", "Narrow card on desktop"])) {
    return {
      kind: "scalar", owner: "part", forTypes: ["Checkout"], key: checkoutKey!.id, path: checkoutKey!.path,
      absentOption: "Fits the screen", valueMap: [{ option: "Narrow card on desktop", stored: CHECKOUT_NARROW }],
    } satisfies ScalarBinding;
  }
  const pullUpType = PULL_UP_TYPE_OF[entryId];
  if (pullUpType && control.id === `${entryId}/style/more-placement/pull-up-over-the-part-above` &&
      sameList(labels(control), PULL_UP_OPTIONS)) {
    return {
      kind: "scalar", owner: "part", forTypes: [pullUpType], key: "existing:props.dyn.pull_up.step",
      path: "props.dyn.pull_up.step", absentOption: "None",
      valueMap: [{ option: "Small", stored: "sm" }, { option: "Medium", stored: "md" }, { option: "Large", stored: "lg" }],
      // None removes the whole group: the l3 validator refuses an empty pull_up ("Choose a spacing step"), so clearing
      // only .step would leave a section that cannot be saved (seen in the Chromium drive with the standard form).
      clears: { None: ["props.dyn.pull_up"] },
    } satisfies ScalarBinding;
  }
  return undefined;
}
