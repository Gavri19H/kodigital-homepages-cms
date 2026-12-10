import { ALL_KEYS } from "../../../../public/leadgen/dynamic/keys";
import { KEYS_6B } from "../../../../public/leadgen/dynamic/keys/6b";
import { COMPARE_CHIPS } from "../../../../public/leadgen/dynamic/l3/options";
import { allControlsOf, std } from "../engine";
import type { Binding, ControlId, ScalarBinding, SpecFile, WidgetBinding } from "../types";

const entries = [
  "part-headline",
  "part-subheadline",
  "part-text",
  "part-highlight",
  "part-picture",
  "part-beforeafter",
  "part-table",
  "part-divider",
  "part-iconlist",
  "part-trust",
  "part-legal",
  "part-older",
] as const;

// content-schema.ts:2481–2490. A row slot centres only with explicit layout.align
// (presets.ts:6103 and default-funnel/styles.ts:1060–1062). Absence inherits placement.
const alignment: ScalarBinding = {
  kind: "scalar", owner: "part", path: "layout.align", key: "existing:layout.align",
  valueMap: [
    { option: "Left", stored: "start" }, { option: "Centre", stored: "center" }, { option: "Right", stored: "end" },
  ],
};

// W2-F (conductor ruling C-7): the text's own alignment, size and weight, stored in
// text_look (dynamic/l3/options.ts textLook) and drawn on the part itself. Absent = the role's own look.
function textLookField(field: string, options: Partial<ScalarBinding>): ScalarBinding {
  const path = "props.dyn.text_look." + field;
  return { kind: "scalar", owner: "part", path, key: "existing:" + path, ...options };
}
const textAlign = textLookField("align", {
  forTypes: ["TextBlock"],
  valueMap: [
    { option: "Left", stored: "left" }, { option: "Centre", stored: "center" }, { option: "Right", stored: "right" },
  ],
});

function headlineBindings(entry: string, inheritedColour: string): Record<ControlId, Binding> {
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

function groupFields(entry: string, groupKey: string, controls: readonly string[]): Record<ControlId, Binding> {
  const covers = controls.map(control => entry + "/" + control);
  return {
    [covers[0]!]: {
      kind: "widget", owner: "part", widget: "dyn-group", covers, owns: ["props.dyn." + groupKey], config: { groupKey },
    },
  };
}

// dynamic/l3/options.ts:161–175 accepts count_up on both of these parts. An authored {} enables it.
const countUpControls = ["animation/count-up-when-shown", "animation/count-up-from", "animation/count-up-time", "animation/several-numbers"];
const textValues = "part-text/content/values-from-answers/values-used";

function statField(id: string): ScalarBinding {
  const key = KEYS_6B.find(def => def.id === id);
  if (!key || key.record !== "part-type:BigNumber") throw new Error("Expected a BigNumber key for " + id);
  return {
    kind: "scalar", owner: "part", forTypes: [key.record.slice("part-type:".length)], path: key.path, key: key.id,
    ...(key.drawnStart !== undefined && { seed: "drawn" }),
  };
}

const picture = "part-picture";
const beforeAfter = "part-beforeafter";
const table = "part-table";
const divider = "part-divider";
const iconList = "part-iconlist";
const trust = "part-trust";
const legal = "part-legal";
const legalValues = legal + "/content/values-from-answers/values-used";

function partKey(id: string, type: string): ScalarBinding {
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

function imageKey(id: string): ScalarBinding {
  return partKey(id, "ImageBlock");
}

function imageField(path: string, options: Partial<ScalarBinding> = {}): ScalarBinding {
  return { kind: "scalar", owner: "part", key: "existing:" + path, path, ...options };
}

// ui-section-studio.ts:2954–2958,10651–10670. Both ImageBlock panels use the same media and alt fields.
const imageAlt = imageField("props.alt", { absentOption: "" });
const imageCorners = imageField("design_overrides.corners", {
  // content-schema.ts:2355–2362 accepts sharp, rounded and pill. Only Picture draws the Round choice.
  absentOption: "Funnel default",
  valueMap: [{ option: "Sharp", stored: "sharp" }, { option: "Rounded", stored: "rounded" }],
});

function mediaPicker(path: string, covers: string[], mediaGroup = false): WidgetBinding {
  return {
    kind: "widget", owner: "part", widget: "media", covers,
    config: mediaGroup ? { path, mediaGroup } : { path },
    owns: mediaGroup ? [path, "props.dyn.media"] : [path],
  };
}

const pictureMedia = [
  "picture", "or-a-web-address", "create-with-ai/describe-the-picture", "create-with-ai/ai-style",
  "video-and-moving-picture/video-file", "video-and-moving-picture/play-in-a-loop",
].map(field => picture + "/content/" + field);
const leftPicture = beforeAfter + "/content/left-picture-before";
const rightPicture = beforeAfter + "/content/right-picture-after";
const compareTextFields = ["left_label", "left_caption", "right_label", "right_caption"];
const compareTextControls = compareTextFields.map(field => beforeAfter + "/content/" + field.replace("_", "-"));

function compareChips(side: "left" | "right"): WidgetBinding {
  // dynamic/l3/options.ts:216–225,289–319. Removing the last use of a chip variable also removes its span.
  const path = "props.dyn.compare." + side + "_chips";
  return {
    kind: "widget", owner: "part", widget: "list", covers: [beforeAfter + "/content/" + side + "-chips-up-to-3"],
    config: { mode: "values", path, max: COMPARE_CHIPS, row: "text" }, owns: [path, "props.dyn.compare.spans"],
  };
}

const columnHeadings = table + "/content/column-headings";
const columnsPath = partKey("K6b-14", "Table").path;
const tableRows = table + "/content/rows";
const rowsPath = partKey("K6b-39", "Table").path;
const dividerKind = divider + "/content/kind";

const bindings: Record<ControlId, Binding> = {
  ...headlineBindings("part-headline", "Theme: Text"),
  ...headlineBindings("part-subheadline", "Theme: Muted text"),
  // ui-section-studio.ts SAVE_FIELD_CONTROL_IDS: a bound headline node renders the section's own text column, edited
  // through the strip input that the section save reads. The required headline has no absent value; an empty
  // subheadline is saved as null (sections.ts validateSection).
  "part-headline/content/headline": { kind: "scalar", owner: "section", path: "headline_text", key: "existing:headline_text" },
  "part-subheadline/content/subheadline": {
    kind: "scalar", owner: "section", path: "subheadline_text", key: "existing:subheadline_text", absentOption: "",
  },
  // dynamic/l3/options.ts:873–876 accepts weight on QuestionHeadline.
  "part-headline/style/weight": {
    ...partKey("K6a-03", "QuestionHeadline"), absentOption: "Theme",
    valueMap: [
      { option: "Theme", stored: "theme" }, { option: "Regular", stored: "regular" },
      { option: "Bold", stored: "bold" }, { option: "Extra bold", stored: "extra_bold" },
    ],
  },
  // dynamic/l3/options.ts:854–860,896–898. An unstyled Subheadline uses the muted line.
  "part-subheadline/style/look": {
    ...partKey("K6a-04", "Subheadline"), forTypes: ["Subheadline"], absentOption: "Muted line",
    valueMap: [
      { option: "Muted line", stored: "plain" }, { option: "Small capitals", stored: "small_caps" },
      { option: "Strong", stored: "strong" },
    ],
  },
  ...std("part-text"),
  // content-schema.ts:537–546,3150–3166 and ui-section-studio.ts:11594–11601. A role edit writes only props.role.
  "part-text/content/role": {
    kind: "scalar", owner: "part", path: "props.role", key: "existing:props.role",
    valueMap: [
      { option: "Heading", stored: "heading" }, { option: "Body", stored: "body" },
      { option: "Kicker", stored: "category_label" }, { option: "Helper", stored: "helper" },
      { option: "Legal", stored: "legal" }, { option: "Reassurance", stored: "reassurance" },
      { option: "Secure badge", stored: "secure_badge" },
    ],
  },
  // ui-section-studio.ts:542,10651–10670. An empty generic text input clears the property.
  "part-text/content/text": { kind: "scalar", owner: "part", path: "props.text", key: "existing:props.text", absentOption: "" },
  [textValues]: {
    kind: "widget", owner: "part", widget: "values", covers: [textValues], owns: ["props.dyn.vars"],
  },
  // public/leadgen/dynamic/l3/options.ts:682–707 accepts the two phrase lists and their theme colours.
  ...groupFields("part-text", "highlight", ["content/highlight-words/btns-1", "content/highlight-words/highlighted"]),
  // public/leadgen/dynamic/l2/tick-box.ts:32–69 and admin/leadgen/dynamic/l2/tick-box.ts:237–254:
  // each TextBlock phrase has either a URL or a pop-up. Clearing the list removes linked_words.
  ...groupFields("part-text", "linked_words", ["content/linked-words/links"]),
  // dynamic/l3/options.ts:812–832. The group must acquire max when enabled and disappear when disabled.
  ...groupFields("part-text", "clamp", [
    "content/shorten-long-text/shorten-with-more-less", "content/shorten-long-text/shorten-after",
    "content/shorten-long-text/count-by", "content/shorten-long-text/more-label", "content/shorten-long-text/less-label",
  ]),
  "part-text/style/alignment": textAlign,
  "part-text/style/size": textLookField("size", {
    forTypes: ["TextBlock"], absentOption: "Role",
    valueMap: [{ option: "Small", stored: "small" }, { option: "Medium", stored: "medium" }, { option: "Large", stored: "large" }],
  }),
  "part-text/style/weight": textLookField("weight", {
    forTypes: ["TextBlock"], absentOption: "Role",
    valueMap: [{ option: "Regular", stored: "regular" }, { option: "Bold", stored: "bold" }],
  }),
  // content-schema.ts:215–217,2390 and presets.ts:5062. Keep a legacy hex until the operator picks a theme role.
  "part-text/style/text-colour": {
    kind: "scalar", owner: "part", path: "design_overrides.featureColor", key: "existing:design_overrides.featureColor",
    colour: "theme-role", absentOption: "Role colour (theme)",
  },
  ...groupFields("part-text", "count_up", countUpControls),
  // dynamic/l3/options.ts:905–910. An absent setting draws all the words at once.
  "part-text/animation/words-appear": {
    ...partKey("K6a-07", "TextBlock"), absentOption: "All at once",
    valueMap: [{ option: "All at once", stored: "all_once" }, { option: "Typed out", stored: "typed_out" }],
  },
  // R5-D2 (ruling C-5): admin/leadgen/dynamic/l3/text-image.ts textBox offers None / Soft box / Soft pill and writes
  // K6a-05 with K6a-06 in one change. The Box shape row stays pending: a shape alone fails (options.ts:868–871).
  // R5-REV-B: the Background group hides that pending row in the editor, since Soft pill already picks the shape.
  ...groupFields("part-text", "text_look", ["style/background"]),
  ...std("part-highlight"),
  // highlight/model.ts:38–69 accepts plain text in these four optional fields.
  "part-highlight/content/before-the-number": { ...statField("K6b-34"), absentOption: "" },
  "part-highlight/content/after-the-number": { ...statField("K6b-35"), absentOption: "" },
  "part-highlight/content/label": { ...statField("K6b-36"), absentOption: "" },
  "part-highlight/content/small-line": { ...statField("K6b-37"), absentOption: "" },
  // W2-B: highlight/model.ts readValueRef. props.number (K6b-06) holds one typed number or one picked value; the
  // value-ref widget writes only that path, so a stored range keeps its far end (K6b-30 props.number_to) and its mode.
  "part-highlight/content/the-number": {
    kind: "widget", owner: "part", widget: "value-ref", covers: ["part-highlight/content/the-number"],
    owns: [statField("K6b-06").path], config: { path: statField("K6b-06").path }, forTypes: ["BigNumber"],
  },
  "part-highlight/style/look": {
    ...statField("K6b-07"), valueMap: [
      { option: "Plain", stored: "plain" }, { option: "In a card", stored: "card" },
      { option: "Soft tint", stored: "soft_tint" }, { option: "Circle", stored: "circle" },
      { option: "Solid panel", stored: "solid_panel" }, { option: "Tiles row", stored: "tiles_row" },
      { option: "Number and tiles", stored: "number_and_tiles" },
    ],
  },
  "part-highlight/style/alignment": alignment,
  // highlight/model.ts panel_colour and render.ts panelColour. Absent = the Brand panel drawn today.
  "part-highlight/style/panel-colour": {
    kind: "scalar", owner: "part", path: "props.panel_colour", key: "existing:props.panel_colour", forTypes: ["BigNumber"],
    colour: "theme-role", absentOption: "Theme: Brand",
  },
  // content-schema.ts:2491–2503 and ui-section-studio.ts:12329–12341. All four are explicit width presets.
  "part-highlight/style/width": {
    kind: "scalar", owner: "part", path: "layout.width", key: "existing:layout.width",
    valueMap: [
      { option: "Small", stored: "s" }, { option: "Medium", stored: "m" },
      { option: "Large", stored: "l" }, { option: "Full", stored: "full" },
    ],
  },
  "part-highlight/style/tiles-per-row": {
    ...statField("K6b-38"), valueMap: [
      { option: "1 (stacked rows)", stored: 1 }, { option: "2", stored: 2 },
      { option: "3", stored: 3 }, { option: "4", stored: 4 },
    ],
  },
  "part-highlight/style/inside-a-tile": {
    ...statField("K6b-04"), valueMap: [
      { option: "Value over label", stored: "value_over_label" },
      { option: "Label above, value with icon", stored: "label_above_value_icon" },
    ],
  },
  ...groupFields("part-highlight", "count_up", countUpControls),
  ...std(picture),
  // ui-section-studio.ts:3758–3767,16776–16790 provides one picker. dynamic/l3/options.ts:185–208 accepts its video settings.
  [picture + "/content/picture"]: mediaPicker("props.logoMediaId", pictureMedia, true),
  [picture + "/content/description-for-screen-readers"]: imageAlt,
  [picture + "/style/fit"]: {
    ...imageKey("K6b-12"),
    valueMap: [{ option: "Fill the box", stored: "cover" }, { option: "Whole picture", stored: "contain" }],
  },
  [picture + "/style/corners"]: {
    ...imageCorners, valueMap: [...imageCorners.valueMap!, { option: "Round", stored: "pill" }],
  },
  // content-schema.ts:565,2363–2370. These are the three border roles accepted on a node.
  [picture + "/style/border"]: imageField("design_overrides.border_color", {
    absentOption: "None", valueMap: [
      { option: "Neutral", stored: "neutral" }, { option: "Brand", stored: "brand" }, { option: "Accent", stored: "accent" },
    ],
  }),
  [picture + "/style/alignment"]: alignment,
  // W2-B: the width preset is design_overrides.size.width (content-schema.ts:589 s/m/l/full), as Before / after stores
  // it; Edge to edge is K6b-13 props.dyn.picture.edge_to_edge (l2/media.ts:234, drawn by l3/client/picture.ts:117).
  // Picking one clears the other. A custom pixel width reads as Custom (kept) until a preset is picked.
  [picture + "/style/width"]: imageField("design_overrides.size.width", {
    valueMap: [
      { option: "Small", stored: "s" }, { option: "Medium", stored: "m" }, { option: "Large", stored: "l" },
      { option: "Full", stored: "full" }, { option: "Edge to edge", stored: true, path: imageKey("K6b-13").path },
    ],
    unavailable: ["Custom (drag the edge)"],
  }),
  [picture + "/animation/picture-motion"]: {
    ...imageKey("K7b-03"), absentOption: "None",
    valueMap: [{ option: "None", stored: "none" }, { option: "Slow zoom", stored: "slow_zoom" }],
  },
  ...std(beforeAfter),
  [leftPicture]: mediaPicker("props.logoMediaId", [leftPicture]),
  // dynamic/l3/options.ts:338–342 requires the right picture's storage key.
  [rightPicture]: mediaPicker("props.dyn.compare.right", [rightPicture]),
  // text-image.ts:378–440 reconciles the four text fields with the shared spans checked by dynamic/l3/options.ts:343–364.
  [compareTextControls[0]!]: {
    kind: "widget", owner: "part", widget: "dyn-group", config: { groupKey: "compare" }, covers: compareTextControls,
    owns: [...compareTextFields.map(field => "props.dyn.compare." + field), "props.dyn.compare.spans"],
  },
  [beforeAfter + "/content/left-chips-up-to-3"]: compareChips("left"),
  [beforeAfter + "/content/right-chips-up-to-3"]: compareChips("right"),
  [beforeAfter + "/content/descriptions-for-screen-readers"]: imageAlt,
  [beforeAfter + "/style/look"]: {
    ...imageKey("K6a-13"), absentOption: "Drag handle",
    valueMap: [{ option: "Drag handle", stored: "slider" }, { option: "Side by side", stored: "side_by_side" }],
  },
  // dynamic/l3/options.ts:359,364–366 checks the switch and the integer percentage.
  [beforeAfter + "/style/handle-starts-at"]: imageField("props.dyn.compare.start", {
    absentOption: "50", number: { min: 5, max: 95, step: 1 },
  }),
  [beforeAfter + "/style/dark-shade-behind-the-text"]: imageField("props.dyn.compare.gradient"),
  [beforeAfter + "/style/shape"]: {
    ...imageKey("K6a-10"), valueMap: [
      { option: "Square", stored: "square" }, { option: "4:3", stored: "4_3" }, { option: "Tall 3:4", stored: "tall_3_4" },
    ],
  },
  [beforeAfter + "/style/corners"]: imageCorners,
  // ui-section-studio.ts:11227–11237 stores the part's width preset separately from its width within a row.
  [beforeAfter + "/style/width"]: imageField("design_overrides.size.width", {
    valueMap: [{ option: "Medium", stored: "m" }, { option: "Large", stored: "l" }, { option: "Full", stored: "full" }],
  }),
  [beforeAfter + "/style/handle-colour"]: { ...imageKey("K6a-11"), colour: "theme-role" },
  [beforeAfter + "/animation/handle-hint"]: {
    ...imageKey("K6a-12"), absentOption: "None", valueMap: [
      { option: "None", stored: "none" }, { option: "Slides once to show it moves", stored: "slides_once_show_moves" },
      { option: "Wiggles until first touch", stored: "wiggles_until_first_touch" },
    ],
  },
  ...std(table),
  // table/model.ts:29–39,68–87. The label column counts toward the stored width.
  [columnHeadings]: {
    kind: "widget", owner: "part", widget: "list", covers: [columnHeadings], owns: [columnsPath],
    config: { mode: "values", path: columnsPath, max: 5, row: "text" },
  },
  // table/model.ts:42–87. The list uses the saved headings and edits each cell's text in place, preserving its spans.
  [tableRows]: {
    kind: "widget", widget: "list", covers: [tableRows], owns: [rowsPath],
    config: { mode: "values", path: rowsPath, max: 30, row: { fields: [] } },
  },
  // table/model.ts:119–137 accepts these explicit styles. Their KeyDefs seed newly added Tables.
  [table + "/style/look"]: {
    ...partKey("K6b-16", "Table"), valueMap: [
      { option: "Lines", stored: "lines" }, { option: "Striped", stored: "striped" }, { option: "Card", stored: "card" },
    ],
  },
  [table + "/style/text-size"]: {
    ...partKey("K6b-32", "Table"), valueMap: [{ option: "Small", stored: "small" }, { option: "Medium", stored: "medium" }],
  },
  [table + "/style/alignment"]: {
    ...partKey("K6b-33", "Table"), valueMap: [{ option: "Left", stored: "left" }, { option: "Centre", stored: "centre" }],
  },
  [table + "/animation/rows-appear"]: {
    ...partKey("K6b-17", "Table"), absentOption: "All at once", valueMap: [{ option: "One by one", stored: "one_by_one" }],
  },
  ...std(divider),
  // content-schema.ts:1783,2029–2032 and presets.ts:5622–5635. An explicit gap and a missing variant draw empty space.
  [dividerKind]: {
    kind: "scalar", owner: "part", path: "props.variant", key: "existing:props.variant", absentOption: "Empty space",
    valueMap: [{ option: "Divider line", stored: "line" }, { option: "Empty space", stored: "gap" }],
  },
  // content-schema.ts:1755,2030 and presets.ts:5301–5310. Missing size draws medium. Keep an explicit legacy "m" untouched.
  [divider + "/style/height"]: {
    kind: "scalar", owner: "part", path: "props.size", key: "existing:props.size", absentOption: "Medium",
    valueMap: [
      { option: "Extra small", stored: "xs" }, { option: "Small", stored: "s" },
      { option: "Large", stored: "l" }, { option: "Extra large", stored: "xl" },
    ],
  },
  // l5/motion-option.ts:13,34–44 projects this setting only for the line variant.
  [divider + "/animation/line-draws-in"]: {
    ...partKey("K7b-04", "Spacer"), showIf: { control: dividerKind, equals: ["Divider line"] }, absentOption: "No",
    valueMap: [
      { option: "No", stored: "no" }, { option: "From the left", stored: "left" }, { option: "From the centre", stored: "centre" },
    ],
  },
  ...std(iconList),
  // l3/options.ts:769–792 reads these fields from a body TextBlock's existing icon_list group.
  [iconList + "/style/columns-on-phones"]: {
    ...partKey("K6b-18", "TextBlock"), valueMap: [{ option: "1", stored: 1 }, { option: "2", stored: 2 }],
  },
  [iconList + "/style/icon-size"]: {
    ...partKey("K6b-19", "TextBlock"), absentOption: "Medium", valueMap: [
      { option: "Small", stored: "small" }, { option: "Medium", stored: "medium" }, { option: "Large", stored: "large" },
    ],
  },
  [iconList + "/style/icon-colour"]: {
    ...partKey("K6b-23", "TextBlock"), colour: "theme-role", absentOption: "Theme: Success",
  },
  [iconList + "/animation/ticks"]: {
    ...partKey("K6b-20", "TextBlock"), absentOption: "Shown",
    valueMap: [{ option: "Shown", stored: "shown" }, { option: "Tick in one by one", stored: "tick_one_one" }],
  },
  ...std(trust),
  // trust/model.ts:25–41 accepts logo colour on both trust types, and title and motion on LogoStrip.
  [trust + "/content/title-above-the-logos"]: {
    ...partKey("K6b-26", "LogoStrip"), forTypes: ["LogoStrip"], absentOption: "",
  },
  [trust + "/style/logos"]: {
    ...partKey("K6b-24", "LogoStrip"), forTypes: ["TrustBar", "LogoStrip"], absentOption: "Original colours",
    valueMap: [{ option: "Original colours", stored: "original" }, { option: "Greyed out", stored: "greyed_out" }],
  },
  // content-schema.ts:136,200,2390–2402 accepts a theme role or an existing hex override.
  [trust + "/style/icon-colour"]: {
    kind: "scalar", owner: "part", path: "design_overrides.iconColor", key: "existing:design_overrides.iconColor",
    colour: "theme-role", absentOption: "Theme: Success",
  },
  // registry.ts:161 and content-schema.ts TrustBar items: each badge is { icon?, text }. Only TrustBar stores the list.
  [trust + "/content/badges"]: {
    kind: "widget", owner: "part", widget: "list", covers: [trust + "/content/badges"], owns: ["props.items"],
    config: { mode: "values", path: "props.items", row: "pair" }, forTypes: ["TrustBar"],
  },
  // One Badges look across two stored places on a TrustBar. presets.ts renderTrustBar stacks only layout="stacked"
  // (ui-section-studio.ts:2236 stores horizontal or stacked). Pills is K6b-25 (trust/model.ts readTrustLook).
  // Pills is read first, so a part that also stores a layout still shows its pill look.
  [trust + "/style/badges-look"]: {
    kind: "scalar", owner: "part", forTypes: ["TrustBar"], path: "props.layout", key: "existing:props.layout",
    absentOption: "Side by side",
    valueMap: [
      { option: "Pills", stored: "pills", path: partKey("K6b-25", "TrustBar").path },
      { option: "Side by side", stored: "horizontal" },
      { option: "One per line", stored: "stacked" },
    ],
  },
  // Walk 39/41/42 store layout.align on their reassurance and secure-badge TextBlocks (content-schema.ts:2481–2490).
  [trust + "/style/alignment"]: {
    ...alignment, forTypes: ["TextBlock"], valueMap: alignment.valueMap!.filter(item => item.option !== "Right"),
  },
  [trust + "/animation/logos"]: {
    ...partKey("K6b-29", "LogoStrip"), forTypes: ["LogoStrip"], absentOption: "Still",
    valueMap: [{ option: "Still", stored: "still" }, { option: "Scroll slowly in a loop", stored: "scroll_loop" }],
  },
  ...std(legal),
  // content-schema.ts:1709,4492–4503 and ui-section-studio.ts:528,10663–10668 bind LegalNote.html.
  // A legal TextBlock (the walk and walk-fit legal lines) reads props.text (presets.ts:5104).
  [legal + "/content/text"]: {
    kind: "scalar", owner: "part", path: "props.html", key: "existing:props.html", forTypes: ["LegalNote"], absentOption: "",
    typePaths: { TextBlock: "props.text" },
  },
  [legalValues]: {
    kind: "widget", owner: "part", widget: "values", covers: [legalValues], owns: ["props.dyn.vars"],
  },
  // A legal TextBlock links its phrases through linked_words (l2/tick-box.ts:259 accepts TextBlock, not LegalNote,
  // whose K6b-27 links stay pending), as part-text/content/linked-words/links does.
  [legal + "/content/links-in-the-text"]: {
    kind: "widget", owner: "part", widget: "dyn-group", covers: [legal + "/content/links-in-the-text"],
    owns: ["props.dyn.linked_words"], config: { groupKey: "linked_words" }, forTypes: ["TextBlock"],
  },
  // legal/index.ts:19 and legal/model.ts:82–86. The inspector's Brand role is brand_primary (render.ts:131).
  [legal + "/style/links"]: {
    ...partKey("K6b-28", "LegalNote"), forTypes: ["LegalNote"], absentOption: "Underlined",
    valueMap: [{ option: "Underlined, in brand colour", stored: "brand_primary" }],
  },
  // Both legal renderers read featureColor (presets.ts:4931,5101). content-schema.ts:2390–2402 validates the override.
  [legal + "/style/text-colour"]: {
    kind: "scalar", owner: "part", path: "design_overrides.featureColor", key: "existing:design_overrides.featureColor",
    colour: "theme-role", absentOption: "Theme: Muted text",
  },
  // W2-B: l3/options.ts:618,633–639 accepts stick on LegalNote with to=bottom only (a legal TextBlock has no stick).
  // Bottom writes only props.dyn.stick.to, so its room/arrival/hide details stay; After the parts removes the group.
  [legal + "/style/position"]: {
    kind: "scalar", owner: "part", forTypes: ["LegalNote"], path: "props.dyn.stick", key: "existing:props.dyn.stick",
    absentOption: "After the parts",
    valueMap: [{ option: "At the bottom of the screen", stored: "bottom", path: "props.dyn.stick.to" }],
    clears: { "After the parts": ["props.dyn.stick"] },
  },
  // Both legal renderers draw .lg-legal at 0.75rem (default-funnel/styles.ts .lg-legal), the catalogue's Extra small.
  [legal + "/style/size"]: textLookField("size", {
    forTypes: ["TextBlock", "LegalNote"], absentOption: "Extra small", valueMap: [{ option: "Small", stored: "small" }],
  }),
  [legal + "/style/alignment"]: textLookField("align", {
    forTypes: ["TextBlock", "LegalNote"], valueMap: [{ option: "Left", stored: "left" }, { option: "Centre", stored: "center" }],
  }),
  "part-older/content/older-types-and-what-each-holds": {
    kind: "readonly", source: "computed", describe: "older-summary",
  },
  // content-schema.ts:2959–2983 and ui-section-studio.ts:522–527. Only these three older types store a glyph.
  "part-older/content/still-editable-on-four-older-types/icon-emoji-or-symbol": {
    kind: "scalar", owner: "part", key: "existing:props.icon", path: "props.icon",
    forTypes: ["ReassuranceBadge", "SecureFormBadge", "SuccessState"], absentOption: "",
  },
  "part-older/content/btns-4": { kind: "action", action: "older-add-matching" },
};
const claimed = new Set(Object.entries(bindings).flatMap(([id, binding]) =>
  binding.kind === "widget" ? [id, ...binding.covers] : [id]));

const sectionValues = "NEEDS: L1-G4-8 / section-aware values widget. Bound titles use section dyn.vars_section. The values widget collects part props.dyn.vars.";
const highlights = "NEEDS: L1-G4-21. The highlight validator accepts headlines, but the selected-text editor targets TextBlock (dynamic/l3/text-image.ts:498).";
const countUpDetails = "NEEDS: L1-G4-21. Editing this field must require an enabled count_up group and preserve its untouched siblings.";
const dividerLook = "NEEDS: L1-G4-21. Choosing Empty space must also clear the line settings, which dynamic/l3/options.ts:702–712 rejects on a gap.";

function headlinePending(entry: string): Record<ControlId, string> {
  return {
    [`${entry}/content/values-from-answers/btns-1`]: sectionValues,
    [`${entry}/content/values-from-answers/values-used`]: sectionValues,
    [`${entry}/content/highlight-words/btns-1`]: highlights,
    [`${entry}/content/highlight-words/highlighted`]: highlights,
    [`${entry}/content/hide-on-this-screen-the-text-is-kept`]: "NEEDS: a Studio action to remove the bound node and keep the section text.",
    [`${entry}/content/advanced/saved-looks`]: "NEEDS: L1-G4-2. Studio handlers must apply and save the selected part's look.",
    [`${entry}/style/size`]: "NEEDS: a stored per-part text size for the catalogue choices.",
    [`${entry}/style/width`]: "NEEDS: a width editor that supplies the pixel measurement for Custom (drag the edge).",
    [`${entry}/style/more-placement/height`]: "NEEDS: a height editor that supplies the pixel measurement for Custom (drag the edge).",
    [`${entry}/style/more-placement/side-by-side-with-the-next-part`]: "NEEDS: a placement action that updates both neighbouring parts' row membership.",
    [`${entry}/style/look-for-the-whole-funnel`]: "NEEDS: L1-G4-2 / L8b-07. FUNNEL_DEFAULT_TARGETS has no entry for this part.",
    [`${entry}/animation/count-up-time`]: countUpDetails,
  };
}

function placementAndLooksPending(entry: string): Record<ControlId, string> {
  return {
    [`${entry}/content/advanced/saved-looks`]: "NEEDS: L1-G4-2. Studio handlers for applying and saving a part look.",
    ...(entry !== divider && {
      [`${entry}/style/more-placement/height`]: "NEEDS: a pixel measurement from the Custom (drag the edge) height editor.",
    }),
    [`${entry}/style/more-placement/side-by-side-with-the-next-part`]: "NEEDS: a placement action that updates both neighbours' row membership.",
    [`${entry}/style/look-for-the-whole-funnel`]: "NEEDS: L1-G4-2 / L8b-07. FUNNEL_DEFAULT_TARGETS has no target for this entry.",
  };
}

const tileRows = "NEEDS: L4-03b / L1-G4-22. BigNumber tiles have named fields, picked spans and per-row rules.";
const statStyle = "NEEDS: a BigNumber field for this setting. The part and its renderer have no per-part override.";

export const spec: SpecFile = {
  lane: "4",
  entries,
  bindings,
  pending: allControlsOf(entries).filter(id => !claimed.has(id)),
  pendingReasons: {
    ...placementAndLooksPending(trust),
    ...placementAndLooksPending(legal),
    // registry.ts:161–162. TrustBar stores items and LogoStrip stores logos. Each node carries one list.
    [trust + "/content/show"]: "NEEDS: a stored choice for Both across badges and logos.",
    [trust + "/content/logos"]: "NEEDS: wave-C catalogue ruling. E28 retired by conductor ruling 2026-12-09 (no multi-logo strip). " +
      "Classic Studio rewrites LogoStrip to one auto logo (ui-section-studio.ts:20708–20712).",
    [trust + "/style/logo-height"]: "NEEDS: a strip-wide logo height. Each stored logo can have its own size.",
    // legal/model.ts:36–73,87–96 checks each destination against its linked words in props.html.
    [legal + "/content/pop-up-text-for-partners"]: "NEEDS: L1-G4-22. The text belongs to the selected text_popup link in K6b-27.",
    [legal + "/content/values-from-answers/btns-1"]: "NEEDS: L3-09 handlers for + Value and Format of a value at the selected text.",
    ...placementAndLooksPending(table),
    ...placementAndLooksPending(divider),
    ...placementAndLooksPending(iconList),
    [table + "/content/values-from-answers"]: "NEEDS: L1-G4-22 / K6b-15. The values picker must edit the selected cell's spans. The part values widget owns props.dyn.vars.",
    [table + "/style/last-column"]: "NEEDS: a theme-role picker for the K6b-41 choice Bold, in a theme colour.",
    [divider + "/content/word-in-the-middle-of-the-line"]: dividerLook,
    [divider + "/style/line"]: dividerLook,
    [divider + "/style/line-width"]: dividerLook,
    [divider + "/style/line-colour"]: dividerLook,
    "part-older/content/still-editable-on-four-older-types/text":
      "NEEDS: a type-aware text editor. SuccessState reads heading and message, while the other three read text (ui-section-studio.ts:522–527).",
    "part-older/action/in-the-outline":
      "NEEDS: the outline move and confirmed-delete actions for the selected older part (L1-G4-2).",
    // presets.ts:5012–5021 draws one item per props.text line until explicit K6b-21 rows are supplied.
    [iconList + "/content/items"]: "NEEDS: L4-03b / L1-G4-22. Edit K6b-21 title and line with the K6b-22 icon object, and preserve legacy text lines.",
    [iconList + "/content/icon-for-every-item"]: "NEEDS: an icon_list setting for a shared tick, dot or numbered marker.",
    [iconList + "/style/look"]: "NEEDS: an icon_list setting for the four list and card looks.",
    [iconList + "/style/text-size"]: "NEEDS: an icon_list text size setting. K6b-19 sizes the icon.",
    [iconList + "/style/alignment"]: "NEEDS: an icon_list text alignment setting.",
    // l3/options.ts:502–503 restricts limit to containers and choices. iconlist/client/pack.ts:89–94 times only the ticks.
    [iconList + "/animation/items-appear"]: "NEEDS: a TextBlock item reveal setting.",
    [iconList + "/animation/gap-between-items"]: "NEEDS: a TextBlock item reveal interval.",
    [iconList + "/action/show-at-most"]: "NEEDS: a TextBlock item count limit.",
    ...placementAndLooksPending(picture),
    ...placementAndLooksPending(beforeAfter),
    [picture + "/content/show"]: "NEEDS: one source editor for Site logo (props.source) and Video / Moving picture (props.dyn.media), including the video file.",
    [picture + "/content/create-with-ai/make"]: "NEEDS: L6b-18 picture sets in the shared AI picker. Sets currently require answer rows.",
    [picture + "/content/create-with-ai/pictures-in-the-set"]: "NEEDS: L6b-18 set count in the shared AI picker. Its count comes from answer choices.",
    [picture + "/content/create-with-ai/shape"]: "NEEDS: L6b-18 shape selection in the shared AI picker. Its square size is read-only.",
    [picture + "/content/crop"]: "NEEDS: L1-G4-2 / K6b-08 crop and focus editor in the shared picker.",
    [picture + "/content/picture-changes-with-an-answer"]: "NEEDS: L6b-20 / K6b-09 in the ImageBlock picture validator.",
    [picture + "/content/picture-for-each-answer"]: "NEEDS: L6b-20 / K6b-10 and L4-03b for picked answer and media rows.",
    [picture + "/content/video-and-moving-picture/sound-off-plays-by-itself"]: "NEEDS: a stored sound and autoplay choice. Videos always play muted.",
    [picture + "/style/height"]: "NEEDS: the pixel measurement for Custom (drag the edge).",
    [picture + "/style/shadow"]: "NEEDS: L6b-20 / K6b-11 in the ImageBlock picture validator.",
    [picture + "/action/on-tap"]: "NEEDS: a button_action target editor for ImageBlock. Open a link requires links.other and Open a pop-up requires popup.",
    [beforeAfter + "/content/values-from-answers/btns-1"]: "NEEDS: L3-09 actions for the active comparison text and its variable format.",
    [beforeAfter + "/content/values-from-answers/values-used"]: "NEEDS: a values widget for props.dyn.compare.spans. The part values widget edits props.dyn.vars.",
    [beforeAfter + "/content/rows-under-the-pictures"]: "NEEDS: L1-G4-22 / K6a-09. Rows need a Shown as picker and cells for either text, a 0–5 level, or a picked variable (dynamic/l3/options.ts:283–322).",
    ...headlinePending("part-headline"),
    ...headlinePending("part-subheadline"),
    "part-headline/style/look": "NEEDS: a stored value for With a line under. K6a-04 declares plain and band.",
    "part-headline/animation/count-up-from": countUpDetails,
    "part-headline/animation/several-numbers": countUpDetails,
    ...placementAndLooksPending("part-text"),
    ...placementAndLooksPending("part-highlight"),
    "part-text/content/values-from-answers/btns-1": "NEEDS: L3-09. The values widget opens the picker beside the text field and edits formats in Values used. It has no handlers for these two catalogue buttons.",
    // content-schema.ts:2961–2983 and ui-section-studio.ts:10380–10390. Both badge roles store the actual glyph.
    "part-text/content/icon-before-the-text-reassurance-secure-badge": "NEEDS: a glyph picker for props.icon. Emoji and Icon identify kinds, not the character to store.",
    "part-text/style/width": "NEEDS: a pixel measurement from the Custom (drag the edge) width editor.",
    "part-text/style/box-shape": "NEEDS: L1-G4-21. K6a-06 requires a soft-box background.",
    // highlight/model.ts:177–185 rejects a stored number_to when switching a populated range to one.
    "part-highlight/content/number": "NEEDS: a range editor for K6b-02 and K6b-30. Switching to One number must also clear the far endpoint.",
    "part-highlight/content/or-a-value": "NEEDS: L1-G4-32. The value-ref picker needs a format action and the selected range endpoint.",
    "part-highlight/content/written-as": "NEEDS: L1-G4-32. A format belongs only to the variable branch of the selected ValueRef.",
    "part-highlight/content/tiles-under-the-number": tileRows,
    "part-highlight/action/show-a-tile-only-when": tileRows,
    "part-highlight/style/number-size": statStyle,
    "part-highlight/style/number-weight": statStyle,
    "part-highlight/style/label-position": statStyle,
    "part-highlight/style/tile-labels": statStyle,
    "part-highlight/style/number-colour": statStyle,
    "part-highlight/animation/speed": "NEEDS: L1-G4-21. K6a-08 must follow the count_up widget's enabled state. Creating the group to store speed also turns count-up on.",
    "part-highlight/animation/tiles-appear": "NEEDS: a BigNumber tile reveal setting.",
    "part-highlight/animation/gap-between-tiles": "NEEDS: a BigNumber tile reveal interval.",
    "part-highlight/action/when-it-finishes": "NEEDS: a completion action and its destination on BigNumber.",
    "part-highlight/content/several-stats":
      "NEEDS: a grouped-stat insertion action. Chips emit data-insp-option (render.ts:233). X04 dispatches actions from data-insp-action buttons (engine.ts:1329). " +
      "Studio insert applies defaultProps only to the Stack (ui-section-studio.ts:7046–7054). " +
      "BigNumber children need a number seed (highlight/model.ts:170, conductor register row).",
  },
};

// content-schema.ts:114–122 maps these stored types to the two canonical section binds.
export const typeMap: Readonly<Record<string, string>> = {
  QuestionHeadline: "part-headline",
  Subheadline: "part-subheadline",
  TextBlock: "part-text",
  "TextBlock?props.dyn.icon_list": iconList,
  "TextBlock?props.role=reassurance": trust,
  "TextBlock?props.role=secure_badge": trust,
  "TextBlock?props.role=legal": legal,
  TrustBar: trust,
  LogoStrip: trust,
  LegalNote: legal,
  BigNumber: "part-highlight",
  ImageBlock: picture,
  "ImageBlock?props.dyn.compare": beforeAfter,
  Table: table,
  Spacer: divider,
};

export function severalStatsInsertArgs(selected: { type: string; question_id?: string } | null, option: string) {
  if (selected?.type !== "BigNumber" || !selected.question_id) return null;
  if (option !== "Two side by side" && option !== "Three side by side") return null;
  const count = option === "Two side by side" ? 2 : 3;
  return [
    "Stack", { where: "after", ref: selected.question_id },
    Array<string>(count).fill(selected.type), { direction: "horizontal" },
  ] as const;
}
