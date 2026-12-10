import { decodeHtmlEntities, sanitizeFrameInlineHtml } from "../../../../lib/inline-sanitizer";
import {
  primitiveViewOfNode, rewriteRetiredNodeToPrimitive, type LeadgenComponentNode,
} from "../../../../public/leadgen/components/content-schema";
import { funnelTokenRoleLabel } from "../../../../public/leadgen/designs/theme";
import { KEYS_6A } from "../../../../public/leadgen/dynamic/keys/6a";
import { L3_CONTAINER_TYPES } from "../../../../public/leadgen/dynamic/l3/options";
import { isPendingMediaRef } from "../../../../public/view-models/media-url";
import { allControlsOf, std } from "../engine";
import type { Binding, ControlId, ScalarBinding, SpecFile } from "../types";

const slideChange = "part-slides/animation/slide-change";
const displayEntries = ["part-slides", "part-foldout", "part-sticky"] as const;

const entries = [
  "part-card",
  "part-group",
  "part-columns",
  "part-grid",
  ...displayEntries,
] as const;

const groupBackground = KEYS_6A.find(key => key.id === "K6a-19")!;
const columnsAlign = KEYS_6A.find(key => key.id === "K6a-20")!;
const columnsGap = KEYS_6A.find(key => key.id === "K6a-21")!;
const stickyShadow = KEYS_6A.find(key => key.id === "K6a-29")!;
const stickyPadding = KEYS_6A.find(key => key.id === "K6a-30")!;
const spaces = { Small: "s", Medium: "m", Large: "l" };
const gapChoices = choices({ "Extra small": "xs", ...spaces, "Extra large": "xl" });
const alignChoices = choices({ Start: "start", Centre: "center", End: "end", Stretch: "stretch" });
const cardSizes = { Small: "sm", Medium: "md", Large: "lg", "Extra large": "xl" };

type ContainerEntry = "part-card" | "part-group" | "part-columns" | "part-grid";
type ContainerType = "CardPanel" | "Stack" | "Columns" | "GridContainer";

function choices(values: Readonly<Record<string, unknown>>) {
  return Object.entries(values).map(([option, stored]) => ({ option, stored }));
}

function existing(type: ContainerType, path: string,
  options: Pick<ScalarBinding, "valueMap" | "absentOption" | "number" | "colour">): ScalarBinding {
  return { kind: "scalar", owner: "part", forTypes: [type], key: "existing:" + path, path, ...options };
}

function displayField(path: string, options: Pick<ScalarBinding, "valueMap" | "absentOption" | "number"> = {}): ScalarBinding {
  return { kind: "scalar", owner: "part", path, key: "existing:" + path, ...options };
}

function layoutKey(id: string): ScalarBinding {
  const key = KEYS_6A.find(def => def.id === id);
  if (!key || (key.record !== "part" && key.record !== "part-type:CardPanel")) throw new Error("Missing layout key " + id);
  return {
    kind: "scalar", owner: "part", key: key.id, path: key.path,
    forTypes: key.record === "part" ? L3_CONTAINER_TYPES : [key.record.slice("part-type:".length)],
    ...(key.drawnStart !== undefined && { seed: "drawn" }),
  };
}

const corners = {
  "Top right": { at: "top_right" }, "Top left": { at: "top_left" },
  "Bottom right": { at: "bottom_right" }, "Bottom left": { at: "bottom_left" },
};
// The display groups "Show the parts as" switches between (dynamic/l3/container.ts:777–783 turns the others off).
const rankedFields = ["ranked", "colour_by_position", "tap_order", "tap_rows"].map(field => "props.dyn.limit." + field);
const modeGroups: Record<string, readonly string[]> = {
  List: ["props.dyn.steps", "props.dyn.over_picture", "props.dyn.scratch", ...rankedFields],
  Steps: ["props.dyn.over_picture", "props.dyn.scratch", ...rankedFields],
  "Ranked list": ["props.dyn.steps", "props.dyn.over_picture", "props.dyn.scratch"],
  "Over picture": ["props.dyn.steps", "props.dyn.scratch", ...rankedFields],
  "Scratch to reveal": ["props.dyn.steps", "props.dyn.over_picture", ...rankedFields],
};

function displayModes(entry: "part-card" | "part-group", type: ContainerType): Record<ControlId, Binding> {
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

function containerBindings(entry: ContainerEntry, type: ContainerType): Record<ControlId, Binding> {
  // renderColumns and renderGridContainer both render containerChildren(node) (presets.ts:5425,5447).
  const children: [ControlId, ...ControlId[]] = entry === "part-columns"
    ? [entry + "/content/left-column", entry + "/content/right-column"]
    : [entry + "/content/parts-inside"];
  const limit = { min: 1, max: 50, step: 1 };
  return {
    [children[0]]: { kind: "widget", widget: "list", covers: children, owns: [], config: { mode: "children" } },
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

const bindings: Record<ControlId, Binding> = {
  ...std("part-card"),
  ...std("part-group"),
  ...std("part-columns"),
  ...std("part-grid"),
  ...std("part-slides"),
  ...std("part-foldout"),
  ...std("part-sticky"),
  ...containerBindings("part-card", "CardPanel"),
  ...containerBindings("part-group", "Stack"),
  ...containerBindings("part-columns", "Columns"),
  ...containerBindings("part-grid", "GridContainer"),
  // content-schema.ts:1901–1910,2019. Faint fill (ghost) has no matching catalogue picture.
  "part-card/style/background": {
    ...layoutKey("K6a-51"), absentOption: "Card",
    valueMap: choices({ Card: "card", "Soft wash": "wash", "Outline only": "outline", None: "transparent" }),
  },
  // content-schema.ts:2020 and presets.ts:5330–5338. An absent shadow uses the medium token.
  "part-card/style/shadow": existing("CardPanel", "props.shadow", {
    absentOption: "Medium", valueMap: choices({ None: "none", ...cardSizes }),
  }),
  // content-schema.ts:2021
  "part-card/style/corners": existing("CardPanel", "props.radius", {
    absentOption: "Funnel default", valueMap: choices(cardSizes),
  }),
  // content-schema.ts:2022 and presets.ts:5349–5355
  "part-card/style/inner-space": existing("CardPanel", "props.padding", {
    absentOption: "Medium", valueMap: choices(spaces),
  }),
  // content-schema.ts:2018 and presets.ts:5464
  "part-card/style/width": existing("CardPanel", "props.width", {
    absentOption: "Full", valueMap: choices({ ...spaces, Full: "full" }),
  }),
  // ui-section-studio.ts:12252–12258, 12317–12325. With no alignment, the Studio selects no segment.
  "part-card/style/more-placement/alignment": existing("CardPanel", "layout.align", {
    valueMap: choices({ Left: "start", Centre: "center", Right: "end" }),
  }),
  // dynamic/l3/container.ts:982–1010 (the Studio's Card colour group) and options.ts:91. Theme card removes
  // the whole group; Light tint drops strength and any solid text colour.
  "part-card/style/card-colour": {
    kind: "widget", owner: "part", widget: "dyn-group", config: { groupKey: "card_colour" },
    covers: ["part-card/style/card-colour", "part-card/style/strength", "part-card/style/text-colour-on-the-card"],
    owns: ["props.dyn.card_colour"],
  },
  // screens-theme.ts:16–20 supplies the Card's funnel-default paths.
  "part-card/style/look-for-the-whole-funnel": { kind: "action", action: "look-funnel-default" },
  "part-group/style/direction": {
    kind: "scalar",
    owner: "part",
    path: "props.direction",
    key: "existing:props.direction", // content-schema.ts:1997
    forTypes: ["Stack"],
    absentOption: "Top to bottom", // renderStack defaults to vertical (presets.ts:5388).
    valueMap: [
      { option: "Top to bottom", stored: "vertical" },
      { option: "Side by side", stored: "horizontal" },
    ],
  },
  // content-schema.ts:1998 and presets.ts:5281–5289. Absent and explicit m draw the same gap.
  "part-group/style/space-between-parts": existing("Stack", "props.gap", {
    absentOption: "Medium", valueMap: gapChoices,
  }),
  // content-schema.ts:1999 and presets.ts:5389–5391
  "part-group/style/align-parts": existing("Stack", "props.align", {
    absentOption: "Stretch", valueMap: alignChoices,
  }),
  "part-group/style/background": {
    kind: "scalar", owner: "part", key: groupBackground.id, path: groupBackground.path,
    forTypes: [groupBackground.record.slice("part-type:".length)], absentOption: "None",
    valueMap: choices({ Card: "card", "Soft wash": "wash" }),
  },
  "part-columns/style/split": {
    kind: "scalar",
    owner: "part",
    path: "props.ratio",
    key: "existing:props.ratio", // content-schema.ts:2012 (LEADGEN_COLUMN_RATIOS)
    forTypes: ["Columns"],
    absentOption: "50 / 50", // renderColumns falls back to 50/50 (presets.ts:5442).
    valueMap: [
      { option: "50 / 50", stored: "50/50" },
      { option: "60 / 40", stored: "60/40" },
      { option: "40 / 60", stored: "40/60" },
      { option: "70 / 30", stored: "70/30" },
    ],
  },
  // content-schema.ts:2013 and presets.ts:5444. Explicit stack and an absent mobile prop draw alike.
  "part-columns/style/on-phones": existing("Columns", "props.mobile", {
    absentOption: "Stack", valueMap: choices({ Stack: "stack", "Keep side by side": "keep" }),
  }),
  // content-schema.ts:2014–2015 accepts the Stack vocabulary. The plain grid stretches its children
  // and uses columns.gap (default-funnel/styles.ts:2793–2797), the medium step in tokens.ts:165–167.
  "part-columns/style/align-parts": {
    kind: "scalar", owner: "part", key: columnsAlign.id, path: columnsAlign.path,
    forTypes: [columnsAlign.record.slice("part-type:".length)], seed: "drawn",
    absentOption: "Stretch", valueMap: alignChoices,
  },
  "part-columns/style/space-between-parts": {
    kind: "scalar", owner: "part", key: columnsGap.id, path: columnsGap.path,
    // The drawn Medium is also the reset option. Seed its registered value only on a new part.
    forTypes: [columnsGap.record.slice("part-type:".length)], seed: { value: columnsGap.drawnStart },
    absentOption: "Medium", valueMap: gapChoices,
  },
  "part-grid/style/columns-on-phones": {
    kind: "scalar",
    owner: "part",
    path: "props.columnsMobile",
    key: "existing:props.columnsMobile", // content-schema.ts:2007, renderer default at presets.ts:5421
    forTypes: ["GridContainer"],
    absentOption: "1",
    valueMap: [
      { option: "1", stored: 1 },
      { option: "2", stored: 2 },
      { option: "3", stored: 3 },
    ],
  },
  // content-schema.ts:2005–2007 accepts integer counts. presets.ts:5419–5421 supplies the breakpoints' defaults.
  "part-grid/style/columns-on-tablets": existing("GridContainer", "props.columnsTablet", {
    absentOption: "2", valueMap: choices({ "1": 1, "2": 2, "3": 3, "4": 4 }),
  }),
  "part-grid/style/columns-on-desktop": existing("GridContainer", "props.columnsDesktop", {
    absentOption: "3", valueMap: choices({ "2": 2, "3": 3, "4": 4, "5": 5 }),
  }),
  // content-schema.ts:2008 and presets.ts:5291–5299,5422.
  "part-grid/style/space-between-tiles": existing("GridContainer", "props.gap", {
    absentOption: "Medium", valueMap: gapChoices,
  }),
  // content-schema.ts:2009 and presets.ts:5415.
  "part-grid/style/tile-sizes": existing("GridContainer", "props.sizing", {
    absentOption: "All the same", valueMap: choices({ "All the same": "equal", "Fit their content": "auto" }),
  }),
  "part-slides/content/slides": {
    kind: "widget", widget: "list", covers: ["part-slides/content/slides"], owns: [], config: { mode: "children" },
  },
  // dynamic/l3/options.ts:389–402. Labels keep their slide positions, including empty strings.
  "part-slides/content/tab-labels-when-moving-with-tabs": {
    kind: "widget", widget: "list", covers: ["part-slides/content/tab-labels-when-moving-with-tabs"],
    owns: ["props.dyn.show_as.labels"], config: { mode: "values", path: "props.dyn.show_as.labels", max: 12, row: "text" },
  },
  // dynamic/l3/options.ts:466–469
  "part-slides/content/continue-label-on-the-last-slide": displayField("props.dyn.show_as.last_label", { absentOption: "" }),
  // dynamic/l3/options.ts:461–463 and dynamic/l3/client/slides.ts:81. An explicit dots also opens as Dots.
  "part-slides/style/move-between-slides-with": displayField("props.dyn.show_as.nav", {
    absentOption: "Dots", valueMap: choices({ Dots: "dots", Tabs: "tabs", Arrows: "arrows", "Swipe only": "swipe" }),
  }),
  // dynamic/l3/options.ts:464,470–472,465
  "part-slides/style/next-slide-peeks-in": displayField("props.dyn.show_as.peek"),
  "part-slides/animation/auto-play-every": displayField("props.dyn.show_as.autoplay_s", { absentOption: "0", number: { min: 0, max: 30 } }),
  "part-slides/action/continue-goes-through-the-slides-first": displayField("props.dyn.show_as.continue_through"),
  // dynamic/l3/options.ts:498–507. Funnel default also clears the change time, which needs a picked change;
  // switching or re-picking a change keeps the saved time.
  [slideChange]: {
    ...displayField("props.dyn.show_as.transition", {
      absentOption: "Funnel default", valueMap: choices({ Fade: "fade", "Slide across": "across", "Leave upward": "up" }),
    }),
    clears: { "Funnel default": ["props.dyn.show_as.transition_s"] },
  },
  // dynamic/l3/options.ts:456–460 keeps only SLIDE_START_TIMES (0.2–5 s).
  // dynamic/l3/options.ts:524–527 refuses a start wait while the next slide peeks in.
  "part-slides/animation/wait-before-the-first-slide": displayField("props.dyn.show_as.start_s", { number: { min: 0.2, max: 5 } }),
  // dynamic/l3/container.ts:137,251,316. The existing Items editor operates on the child tree.
  "part-foldout/content/items": {
    kind: "widget", widget: "dyn-group", covers: ["part-foldout/content/items"], owns: ["children"], config: { groupKey: "show_as" },
  },
  // dynamic/l3/options.ts:434–438
  "part-foldout/content/title-while-open": displayField("props.dyn.show_as.open_title", { absentOption: "" }),
  "part-foldout/action/first-item-starts-open": displayField("props.dyn.show_as.first_open"),
  "part-foldout/action/only-one-open-at-a-time": displayField("props.dyn.show_as.single_open"),
  // dynamic/l3/options.ts:471–485. Missing look and sign draw lines and an arrow (client/collapsible.ts:100,154).
  "part-foldout/style/look": {
    ...layoutKey("K6a-28"), absentOption: "Lines between", valueMap: choices({ "Lines between": "lines", Cards: "cards", Plain: "plain" }),
  },
  "part-foldout/style/open-sign": {
    ...layoutKey("K6a-26"), absentOption: "Arrow", valueMap: choices({ Arrow: "arrow", "Plus / minus": "plus_minus" }),
  },
  // An absent opening follows the theme's reduced-motion policy (client/collapsible.ts:165–167).
  "part-foldout/animation/opening": {
    ...layoutKey("K6a-27"), valueMap: choices({ Instant: "instant", Smooth: "smooth" }),
  },
  "part-sticky/content/parts-inside": {
    kind: "widget", widget: "list", covers: ["part-sticky/content/parts-inside"], owns: [], config: { mode: "children" },
  },
  // dynamic/l3/options.ts:558–563 requires the edge whenever a stick group exists.
  "part-sticky/style/stick-to": displayField("props.dyn.stick.to", {
    valueMap: choices({ Top: "top", Bottom: "bottom", "Bottom, after the first part scrolls away": "bottom_after_first" }),
  }),
  // content-schema.ts:1765,2066–2069 accepts fade only on a pinned Stack.
  "part-sticky/style/background": {
    kind: "scalar", owner: "part", key: groupBackground.id, path: groupBackground.path,
    forTypes: [groupBackground.record.slice("part-type:".length)], absentOption: "Page colour",
    valueMap: choices({ "Card colour": "card", "See-through": "transparent", "Fades into the page": "fade" }),
  },
  // dynamic/l3/options.ts:618–638. Changing one detail keeps the edge and the other sticky settings.
  "part-sticky/animation/arrives": {
    ...layoutKey("K6a-32"), absentOption: "Already there", valueMap: choices({ "Already there": "already_there", "Slides in": "slides" }),
  },
  "part-sticky/action/hide-when": {
    ...layoutKey("K6a-33"), absentOption: "Never", valueMap: choices({ Never: "never", "The visitor scrolls to the end": "scrolls_end" }),
  },
  // content-schema.ts:2001–2002. Only Stack has these registered Sticky settings.
  "part-sticky/style/shadow": {
    kind: "scalar", owner: "part", key: stickyShadow.id, path: stickyShadow.path,
    forTypes: [stickyShadow.record.slice("part-type:".length)], seed: "drawn", valueMap: choices({ None: "none", Soft: "sm" }),
  },
  "part-sticky/style/inner-space": {
    kind: "scalar", owner: "part", key: stickyPadding.id, path: stickyPadding.path,
    forTypes: [stickyPadding.record.slice("part-type:".length)], seed: "drawn", valueMap: choices(spaces),
  },
};
const claimed = new Set(Object.entries(bindings).flatMap(([id, binding]) =>
  binding.kind === "widget" ? [id, ...binding.covers] : [id]));

function containerPending(entry: ContainerEntry, appear = "parts-inside-appear"): Record<ControlId, string> {
  const settings = entry + "/content/settings-for-the-chosen-way/";
  const overPicture = "NEEDS: L1-G4-21. Over-picture settings require picture=first.";
  const ranked = "NEEDS: L1-G4-21. Tap order requires Ranked list and a picked multi-choice answer.";
  const scratch = "NEEDS: L1-G4-21. Scratch settings require a saved cover.";
  const together = entry === "part-columns" ? "Together" : "All at once";
  const modes = entry === "part-card" || entry === "part-group";
  return {
    ...(!modes && {
      [entry + "/content/show-the-parts-as"]:
        "NEEDS: L1-G4-21. Changing modes must clear conflicting display groups while retaining unrelated limits.",
      [settings + "over-picture-place"]: overPicture,
      [settings + "over-picture-backing"]: overPicture,
      [settings + "ranked-list-colour-by-position"]: "NEEDS: L1-G4-21. Colour by position requires ranked=true.",
    }),
    // A tap order stores "answer:<id>" plus its tap_rows. Card and Group bind both (displayModes); the others have no modes.
    ...(!modes && {
      [settings + "ranked-list-order"]: ranked,
      [settings + "ranked-list-multi-choice-answer"]: ranked,
    }),
    [settings + "scratch-text-on-the-cover"]: scratch,
    [settings + "scratch-cover"]:
      "NEEDS: L1-G4-21. A picture cover requires an ImageBlock child. A theme-colour cover requires a picked role.",
    [settings + "scratch-hand-hint-until-the-first-touch"]: scratch,
    [settings + "scratch-confetti-on-reveal"]: scratch,
    [settings + "scratch-when-revealed-open"]: scratch,
    [entry + "/content/advanced/saved-looks"]: "NEEDS: Studio actions to apply and save a part look.",
    [entry + "/style/more-placement/height"]: "NEEDS: the height from dragging the edge for the Custom choice.",
    [entry + "/style/more-placement/side-by-side-with-the-next-part"]:
      "NEEDS: a Studio row operation that assigns the same layout.row to the adjacent parts.",
    // dynamic/l3/container.ts:813–829 clears gap_s with reveal and drops an otherwise empty limit group.
    ...(entry !== "part-card" && entry !== "part-group" && {
      [entry + "/animation/" + appear]:
        `NEEDS: L1-G4-21. ${together} must clear any gap_s and remove the limit group if reveal was its only setting.`,
    }),
    ...(entry !== "part-columns" && {
      [entry + "/animation/gap-between-them"]: "NEEDS: L1-G4-21. The gap requires reveal=one_by_one.",
    }),
  };
}

function displayPlacementPending(entry: typeof displayEntries[number]): Record<ControlId, string> {
  return {
    [entry + "/content/advanced/saved-looks"]: "NEEDS: L1-G4-2. Studio actions to apply and save a part look.",
    [entry + "/style/more-placement/height"]: "NEEDS: a pixel height from the Custom (drag the edge) editor.",
    [entry + "/style/more-placement/side-by-side-with-the-next-part"]: "NEEDS: a Studio row action for both neighbouring parts.",
    [entry + "/style/look-for-the-whole-funnel"]: "NEEDS: L1-G4-2 / L8b-07. This entry has no funnel-default target.",
  };
}

export const spec: SpecFile = {
  lane: "4",
  entries,
  bindings,
  pending: allControlsOf(entries).filter(id => !claimed.has(id)),
  pendingReasons: {
    ...displayPlacementPending("part-slides"),
    ...displayPlacementPending("part-foldout"),
    ...displayPlacementPending("part-sticky"),
    "part-slides/style/space-between-slides": "NEEDS: L1-G4-21. K6a-22 applies only to stepped slides (dynamic/l3/options.ts:487–493).",
    "part-slides/style/dot-and-tab-colour": "NEEDS: L1-G4-21. Continuous scroll rejects K6a-23.",
    "part-slides/animation/slides-move": "NEEDS: L1-G4-21. Changing to continuous scroll must clear incompatible stepped settings.",
    "part-slides/animation/time-for-one-full-round-continuous-scroll":
      "NEEDS: a SCROLL_TIMES picker for continuous slides. A free number can invalidate the mode.",
    "part-slides/animation/time-on-each-slide-optional": "NEEDS: L1-G4-22. The list widget edits text. Slide times require picked numbers.",
    "part-slides/animation/slide-change-takes": "NEEDS: a conformance sample with a picked slide change. " +
      "dynamic/l3/options.ts:502–506 refuses transition_s without transition, and no checked record stores one.",
    "part-slides/animation/pause-while-touched": "NEEDS: L1-G4-21. Continuous scroll rejects K6a-24.",
    "part-slides/action/when-the-slides-finish": "NEEDS: a stored completion action for this slide deck.",
    "part-foldout/style/title-size": "NEEDS: a stored fold-out title size.",
    "part-foldout/style/line-colour": "NEEDS: a stored fold-out line colour.",
    "part-sticky/style/leave-room-so-nothing-is-covered-footer-last-part-phone-edge":
      "NEEDS: a default-on toggle for K6a-31. The renderer needs boolean value mappings, while conformance rejects mapped labels on this toggle without options.",
    ...containerPending("part-card"),
    ...containerPending("part-group"),
    ...containerPending("part-columns", "columns-appear"),
    ...containerPending("part-grid", "tiles-appear"),
    "part-columns/style/look-for-the-whole-funnel": "NEEDS: L1-G4-2 / L8b-07. Columns has no funnel-default target.",
    "part-grid/style/look-for-the-whole-funnel": "NEEDS: L1-G4-2 / L8b-07. Grid has no funnel-default target.",
    "part-card/style/border": "NEEDS: a CardPanel border setting that supports all five choices.",
    "part-group/style/look-for-the-whole-funnel": "NEEDS: L1-G4-2 / L8b-07. Group has no funnel-default target.",
  },
};

export const typeMap: Readonly<Record<string, string>> = {
  ...Object.fromEntries(L3_CONTAINER_TYPES.flatMap(type => [
    [type + "?props.dyn.show_as.mode=slides", "part-slides"],
    [type + "?props.dyn.show_as.mode=collapsible", "part-foldout"],
    [type + "?props.dyn.stick", "part-sticky"],
  ])),
  CardPanel: "part-card",
  Stack: "part-group",
  Columns: "part-columns",
  GridContainer: "part-grid",
  HeaderBar: "part-older",
  FooterBar: "part-older",
  StepIndicator: "part-older",
  ProgressBar: "part-older",
  HeaderLogo: "part-older",
  BackButton: "part-older",
  DisclosureLink: "part-older",
  BackgroundPanel: "part-older",
  AutoAdvanceButton: "part-older",
  SuccessState: "part-older",
  ReassuranceBadge: "part-older",
  SecureFormBadge: "part-older",
  ValidationError: "part-older",
};

function plainCopy(html: unknown): string {
  if (typeof html !== "string") return "";
  const spaced = html.replace(/<\/?(?:p|div|li|h[1-6])\b/gi, " $&");
  const text = sanitizeFrameInlineHtml(spaced).replace(/<br>/g, " ").replace(/<[^>]*>/g, "");
  return decodeHtmlEntities(text).replace(/\s+/g, " ").trim();
}

function isRow(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// The same names the Studio uses for BackgroundPanel fills and gradients.
const panelLooks = new Map([
  ["card", "Card background"], ["wash", "Soft fill"], ["ghost", "Faint fill"],
  ["page", "Page background"], ["primary", "Brand primary"], ["accent", "Accent"],
]);

export function olderPartSummary(node: LeadgenComponentNode): string {
  const props = node.props;
  if (!props || Object.keys(props).length === 0) return "Nothing stored";
  const details: string[] = [];

  function add(label: string, value: unknown) {
    if (typeof value === "string" && value.trim()) details.push(`${label} “${value.trim()}”`);
    else if (typeof value === "number" && Number.isFinite(value)) details.push(`${label} ${value}`);
    else if (typeof value === "boolean") details.push(`${label} ${value ? "on" : "off"}`);
  }
  function picture(label: string, value: unknown) {
    if (typeof value === "string" && isPendingMediaRef(value)) details.push(`${label} awaiting selection`);
    else add(label, value);
  }
  function link(label: string, value: unknown) {
    if (!isRow(value)) return;
    add(label, value.label);
    add("Phone number", value.tel);
    add("Link address", value.href);
  }
  function steps(current: unknown, total: unknown) {
    if (typeof current === "number" && typeof total === "number") details.push(`Step ${current} of ${total}`);
    else {
      add("Current step", current);
      add("Total steps", total);
    }
  }

  switch (node.type) {
    case "HeaderBar":
      picture("Logo", props.logoMediaId);
      add("Logo description", props.logoAlt);
      add("Back", props.back);
      add("Back label", props.backLabel);
      add("Secure badge", props.secure);
      add("Secure badge text", props.secureText);
      link("Button", props.cta);
      break;
    case "FooterBar":
      add("Legal text", plainCopy(props.legalHtml));
      if (Array.isArray(props.trustMessages)) props.trustMessages.forEach(line => add("Trust line", line));
      if (Array.isArray(props.links)) props.links.forEach(row => link("Link", row));
      break;
    case "StepIndicator":
      steps(props.current, props.steps);
      break;
    case "ProgressBar":
      add("Show progress as", props.mode === "step" ? "Steps" : props.mode === "percent" ? "Percent" : props.mode);
      steps(props.step, props.totalSteps);
      if (typeof props.percent === "number") details.push(`${props.percent}% complete`);
      else add("Percent complete", props.percent);
      add("Label", props.label);
      break;
    case "HeaderLogo":
      picture("Logo picture", props.logoMediaId);
      add("Logo address", props.logoUrl);
      add("Site name", props.siteName);
      add("Accent text", props.accent);
      break;
    case "BackButton":
      add("Label", props.label);
      break;
    case "DisclosureLink":
      add("Link label", props.label);
      add("Pop-up text", plainCopy(props.panelHtml ?? props.html));
      break;
    case "BackgroundPanel":
      if (typeof props.background === "string") add("Background", panelLooks.get(props.background) ?? props.background);
      if (typeof props.gradient === "string") add("Gradient", panelLooks.get(props.gradient) ?? props.gradient);
      picture("Picture", props.imageMediaId);
      break;
    case "AutoAdvanceButton": {
      add("Label", props.label);
      const { buttonBackground, buttonText } = node.design_overrides ?? {};
      if (typeof buttonBackground === "string") add("Button colour", funnelTokenRoleLabel(buttonBackground));
      if (typeof buttonText === "string") add("Text colour", funnelTokenRoleLabel(buttonText));
      break;
    }
    case "SuccessState":
      add("Heading", props.heading);
      add("Message", props.message);
      add("Icon", props.icon);
      break;
    case "ReassuranceBadge":
    case "SecureFormBadge":
      add("Icon", props.icon);
      add("Text", props.text);
      if (node.type === "SecureFormBadge" && Array.isArray(props.items)) {
        const labels = props.items.map(item => {
          if (typeof item === "string") return item.trim();
          if (!isRow(item)) return "";
          return [item.icon, item.text ?? item.label].filter(value => typeof value === "string").join(" ").trim();
        }).filter(Boolean);
        const count = props.items.length;
        const quantity = `${count} ${count === 1 ? "item" : "items"}`;
        details.push(labels.length ? `${quantity} (${labels.join(", ")})` : quantity);
      }
      break;
    case "ValidationError":
      add("Text", props.text);
      break;
  }
  if (details.length) return details.join(", ");
  const hasStoredValue = Object.values(props).some(value => {
    if (typeof value === "string") return value.trim().length > 0;
    if (value && typeof value === "object") return Object.keys(value).length > 0;
    return value != null;
  });
  return hasStoredValue ? "Other stored settings" : "Nothing stored";
}

export function matchingNewPart(node: LeadgenComponentNode): { type: string; props: Record<string, unknown> } | null {
  if (!primitiveViewOfNode(node)) return null;
  const { type, props } = rewriteRetiredNodeToPrimitive(node);
  // The rewrite preserves question_id. A new sibling must get its identity from Studio insert.
  return { type, props: props ?? {} };
}
