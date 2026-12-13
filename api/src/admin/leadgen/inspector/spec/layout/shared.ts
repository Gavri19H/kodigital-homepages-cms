// Helpers shared by the parts-layout entries (moved verbatim from spec/parts-layout.ts by S0). Integrator-only:
// a slice overrides a helper's output in its own spec/layout/<entry>.ts instead of editing this file.
import { contentField, localColour } from "../content/fields";
import { KEYS_6A } from "../../../../../public/leadgen/dynamic/keys/6a";
import { L3_CONTAINER_TYPES } from "../../../../../public/leadgen/dynamic/l3/options";
import type { Binding, ControlId, ScalarBinding } from "../../types";

export const slideChange = "part-slides/animation/slide-change";

export const displayEntries = ["part-slides", "part-foldout", "part-sticky"] as const;

export const groupBackground = KEYS_6A.find(key => key.id === "K6a-19")!;

export const columnsAlign = KEYS_6A.find(key => key.id === "K6a-20")!;

export const columnsGap = KEYS_6A.find(key => key.id === "K6a-21")!;

export const stickyShadow = KEYS_6A.find(key => key.id === "K6a-29")!;

export const stickyPadding = KEYS_6A.find(key => key.id === "K6a-30")!;

export const spaces = { Small: "s", Medium: "m", Large: "l" };

export const gapChoices = choices({ "Extra small": "xs", ...spaces, "Extra large": "xl" });

export const alignChoices = choices({ Start: "start", Centre: "center", End: "end", Stretch: "stretch" });

export const cardSizes = { Small: "sm", Medium: "md", Large: "lg", "Extra large": "xl" };

export type ContainerEntry = "part-card" | "part-group" | "part-columns" | "part-grid";

export type ContainerType = "CardPanel" | "Stack" | "Columns" | "GridContainer";

export function choices(values: Readonly<Record<string, unknown>>) {
  return Object.entries(values).map(([option, stored]) => ({ option, stored }));
}

export function existing(type: ContainerType, path: string,
  options: Pick<ScalarBinding, "valueMap" | "absentOption" | "number" | "colour">): ScalarBinding {
  return { kind: "scalar", owner: "part", forTypes: [type], key: "existing:" + path, path, ...options };
}

export function displayField(path: string, options: Pick<ScalarBinding, "valueMap" | "absentOption" | "number"> = {}): ScalarBinding {
  return { kind: "scalar", owner: "part", path, key: "existing:" + path, ...options };
}

export function layoutKey(id: string): ScalarBinding {
  const key = KEYS_6A.find(def => def.id === id);
  if (!key || (key.record !== "part" && key.record !== "part-type:CardPanel")) throw new Error("Missing layout key " + id);
  return {
    kind: "scalar", owner: "part", key: key.id, path: key.path,
    forTypes: key.record === "part" ? L3_CONTAINER_TYPES : [key.record.slice("part-type:".length)],
    ...(key.drawnStart !== undefined && { seed: "drawn" }),
  };
}

export const corners = {
  "Top right": { at: "top_right" }, "Top left": { at: "top_left" },
  "Bottom right": { at: "bottom_right" }, "Bottom left": { at: "bottom_left" },
};

// The display groups "Show the parts as" switches between (dynamic/l3/container.ts:777–783 turns the others off).
export const rankedFields = ["ranked", "colour_by_position", "rank_colours", "bar_behind_label", "tap_order", "tap_rows"].map(field => "props.dyn.limit." + field);

export const modeGroups: Record<string, readonly string[]> = {
  List: ["props.dyn.steps", "props.dyn.over_picture", "props.dyn.scratch", ...rankedFields],
  Steps: ["props.dyn.over_picture", "props.dyn.scratch", ...rankedFields],
  "Ranked list": ["props.dyn.steps", "props.dyn.over_picture", "props.dyn.scratch"],
  "Over picture": ["props.dyn.steps", "props.dyn.scratch", ...rankedFields],
  "Scratch to reveal": ["props.dyn.steps", "props.dyn.over_picture", ...rankedFields],
};

export function displayModes(entry: "part-card" | "part-group", type: ContainerType): Record<ControlId, Binding> {
  const mode = entry + "/content/show-the-parts-as";
  const settings = entry + "/content/settings-for-the-chosen-way/";
  return {
    // dynamic/l3/options.ts:557–609 (ranked), 744–760 (over_picture), 1058–1068 (steps), 1072–1095 (scratch).
    // Each pick writes only its own marker and turns the other display groups off; re-picking writes nothing.
    // Scratch starts on the Studio's Brand colour cover (dynamic/l3/container.ts:61).
    [mode]: {
      kind: "scalar", owner: "part", forTypes: [type], key: "existing:props.dyn.over_picture.picture",
      path: "props.dyn.over_picture.picture", absentOption: "List",
      valueMap: [
        { option: "Steps", stored: {}, path: "props.dyn.steps" },
        { option: "Ranked list", stored: true, path: "props.dyn.limit.ranked" },
        { option: "Over picture", stored: "first" },
        { option: "Scratch to reveal", stored: "brand_primary", path: "props.dyn.scratch.cover" },
      ],
      clears: modeGroups,
    },
    // dynamic/l3/options.ts:749–758. A first place or backing also stores the required picture=first.
    [settings + "over-picture-place"]: {
      ...existing(type, "props.dyn.over_picture.place", {
        absentOption: "Top", valueMap: choices({ Middle: "middle", Bottom: "bottom" }),
      }),
      showIf: { control: mode, equals: ["Over picture"] }, parent: { path: "props.dyn.over_picture", value: { picture: "first" } },
    },
    [settings + "over-picture-backing"]: {
      ...existing(type, "props.dyn.over_picture.backing", { absentOption: "None", valueMap: choices({ "Theme card": "card" }) }),
      showIf: { control: mode, equals: ["Over picture"] }, parent: { path: "props.dyn.over_picture", value: { picture: "first" } },
    },
    // R5-E: dynamic/l3/options.ts:585–598. The order chips and the earlier-answer picker write tap_order and its tap_rows
    // together; opening, or re-picking the saved answer and links, writes nothing.
    [settings + "ranked-list-order"]: {
      kind: "widget", owner: "part", widget: "list", forTypes: [type],
      covers: [settings + "ranked-list-order", settings + "ranked-list-multi-choice-answer"],
      owns: ["props.dyn.limit.tap_order", "props.dyn.limit.tap_rows"], config: { mode: "tap-order" },
    },
    // dynamic/l3/options.ts:579–582 accepts colour by position only on a ranked list.
    [settings + "ranked-list-colour-by-position"]: {
      ...existing(type, "props.dyn.limit.colour_by_position", {}),
      showIf: { control: mode, equals: ["Ranked list"] }, parent: { path: "props.dyn.limit", value: { ranked: true } },
    },
  };
}

export function containerBindings(entry: ContainerEntry, type: ContainerType): Record<ControlId, Binding> {
  // renderColumns and renderGridContainer both render containerChildren(node) (presets.ts:5425,5447).
  const children: [ControlId, ...ControlId[]] = entry === "part-columns"
    ? [entry + "/content/left-column", entry + "/content/right-column"]
    : [entry + "/content/parts-inside"];
  const limit = { min: 1, max: 50, step: 1 };
  return {
    ...Object.fromEntries([1, 2, 3, 4, 5].map(n => [
      entry + "/content/settings-for-the-chosen-way/rank-" + n + "-colour",
      contentField("1" + n, {
        ...localColour, forTypes: [type],
      }),
    ])),
    [children[0]]: { kind: "widget", widget: "list", covers: children, owns: [], config: { mode: "children" } },
    [entry + "/content/settings-for-the-chosen-way/ranked-list-bar-behind-each-label"]: {
      kind: "scalar", owner: "part", forTypes: [type], key: "KR7-K7-29",
      path: "props.dyn.limit.bar_behind_label", presence: { on: true },
      showIf: { control: entry + "/content/show-the-parts-as", equals: ["Ranked list"] },
    },
    // dynamic/l3/options.ts:851–859 accepts an empty steps group and defaults its line to Border.
    [entry + "/content/settings-for-the-chosen-way/steps-line-between-the-steps"]:
      existing(type, "props.dyn.steps.colour", { colour: "theme-role", absentOption: "Theme: Border" }),
    // dynamic/l3/container.ts:852–862 removes the whole one-field group for No.
    [entry + "/style/more-placement/stick-to-the-screen"]: existing(type, "props.dyn.stick", {
      absentOption: "No",
      valueMap: choices({
        Top: { to: "top" }, Bottom: { to: "bottom" },
        "Bottom, after the first part scrolls away": { to: "bottom_after_first" },
      }),
    }),
    // dynamic/l3/options.ts:514–517 also checks that the minimum does not exceed the maximum.
    [entry + "/action/limits-and-reveal/show-at-most"]: existing(type, "props.dyn.limit.max", { number: limit }),
    [entry + "/action/limits-and-reveal/show-at-least"]: existing(type, "props.dyn.limit.min", { number: limit }),
    // dynamic/l3/options.ts:557–609. One by one adds reveal to the limit group and keeps its other settings. All at once
    // removes only reveal; a saved gap or a limit left empty is refused at save, never silently cleared.
    ...(entry === "part-card" || entry === "part-group" ? {
      [entry + "/animation/parts-inside-appear"]: existing(type, "props.dyn.limit.reveal", {
        absentOption: "All at once", valueMap: choices({ "One by one": "one_by_one" }),
      }),
    } : {}),
    // dynamic/l3/options.ts:1046–1055 refuses a corner next to pull_up. Picking a corner also clears pull_up, as the
    // Studio's show_as group does (dynamic/l3/container.ts:771–774); No leaves pull_up alone.
    [entry + "/style/more-placement/sit-on-a-corner-of-the-part-above"]: {
      ...existing(type, "props.dyn.corner", { absentOption: "No", valueMap: choices(corners) }),
      clears: Object.fromEntries(Object.keys(corners).map(option => [option, ["props.dyn.pull_up"]])),
    },
    ...(entry === "part-card" || entry === "part-group" ? displayModes(entry, type) : {}),
  };
}
