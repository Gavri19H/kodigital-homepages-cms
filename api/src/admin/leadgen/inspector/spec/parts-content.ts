import { KEYS_6B } from "../../../../public/leadgen/dynamic/keys/6b";
import { allControlsOf, std } from "../engine";
import type { Binding, ControlId, ScalarBinding, SpecFile } from "../types";

const entries = [
  "part-headline",
  "part-subheadline",
  "part-text",
  "part-highlight",
  "part-picture",
  "part-beforeafter",
  "part-table",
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

const bindings: Record<ControlId, Binding> = {
  ...headlineBindings("part-headline", "Theme: Text"),
  ...headlineBindings("part-subheadline", "Theme: Muted text"),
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
  "part-text/style/alignment": alignment,
  // content-schema.ts:215–217,2390 and presets.ts:5062. Keep a legacy hex until the operator picks a theme role.
  "part-text/style/text-colour": {
    kind: "scalar", owner: "part", path: "design_overrides.featureColor", key: "existing:design_overrides.featureColor",
    colour: "theme-role", absentOption: "Role colour (theme)",
  },
  ...groupFields("part-text", "count_up", countUpControls),
  ...std("part-highlight"),
  // highlight/model.ts:38–69 accepts plain text in these four optional fields.
  "part-highlight/content/before-the-number": { ...statField("K6b-34"), absentOption: "" },
  "part-highlight/content/after-the-number": { ...statField("K6b-35"), absentOption: "" },
  "part-highlight/content/label": { ...statField("K6b-36"), absentOption: "" },
  "part-highlight/content/small-line": { ...statField("K6b-37"), absentOption: "" },
  "part-highlight/style/look": {
    ...statField("K6b-07"), valueMap: [
      { option: "Plain", stored: "plain" }, { option: "In a card", stored: "card" },
      { option: "Soft tint", stored: "soft_tint" }, { option: "Circle", stored: "circle" },
      { option: "Solid panel", stored: "solid_panel" }, { option: "Tiles row", stored: "tiles_row" },
      { option: "Number and tiles", stored: "number_and_tiles" },
    ],
  },
  "part-highlight/style/alignment": alignment,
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
  "part-older/content/older-types-and-what-each-holds": {
    kind: "readonly", source: "computed", describe: "older-summary",
  },
  "part-older/content/btns-4": { kind: "action", action: "older-add-matching" },
};
const claimed = new Set(Object.entries(bindings).flatMap(([id, binding]) =>
  binding.kind === "widget" ? [id, ...binding.covers] : [id]));

const sectionValues = "NEEDS: L1-G4-8 / section-aware values widget. Bound titles use section dyn.vars_section. The values widget collects part props.dyn.vars.";
const highlights = "NEEDS: L6a-20 / L1-G4-21. The highlight validator and selected-text editor support TextBlock only.";
const countUpDetails = "NEEDS: L1-G4-21. Editing this field must require an enabled count_up group and preserve its untouched siblings.";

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
    [`${entry}/style/more-placement/height`]: "NEEDS: a pixel measurement from the Custom (drag the edge) height editor.",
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
    ...headlinePending("part-headline"),
    ...headlinePending("part-subheadline"),
    // ui-section-studio.ts:4577–4578,20743–20752. Bound nodes must keep their single section text store.
    "part-headline/content/headline": "NEEDS: L1-G4-8. The Studio section provider must read and write headline_text through the headline strip.",
    "part-subheadline/content/subheadline": "NEEDS: L1-G4-8. The Studio section provider must read and write subheadline_text through the subheadline strip.",
    "part-headline/style/weight": "NEEDS: L6a-21. K6a-03 exists, but the text_look.weight validator has yet to land.",
    "part-headline/style/look": "NEEDS: a stored value for With a line under. K6a-04 declares plain and band.",
    "part-subheadline/style/look": "NEEDS: a stored value for Small capitals. K6a-04 declares plain and strong.",
    "part-headline/animation/count-up-from": countUpDetails,
    "part-headline/animation/several-numbers": countUpDetails,
    ...placementAndLooksPending("part-text"),
    ...placementAndLooksPending("part-highlight"),
    "part-text/content/values-from-answers/btns-1": "NEEDS: L3-09. The values widget opens the picker beside the text field and edits formats in Values used. It has no handlers for these two catalogue buttons.",
    // content-schema.ts:2961–2983 and ui-section-studio.ts:10380–10390. Both badge roles store the actual glyph.
    "part-text/content/icon-before-the-text-reassurance-secure-badge": "NEEDS: a glyph picker for props.icon. Emoji and Icon identify kinds, not the character to store.",
    "part-text/style/size": "NEEDS: a stored TextBlock size for the role-relative choices.",
    "part-text/style/weight": "NEEDS: a stored TextBlock weight for the role-relative choices.",
    "part-text/style/width": "NEEDS: a pixel measurement from the Custom (drag the edge) width editor.",
    "part-text/style/background": "NEEDS: L6a-30 / K6a-05. The text_look validator must accept background.",
    "part-text/style/box-shape": "NEEDS: L6a-30 / K6a-06. The text_look validator must accept box_shape.",
    "part-text/animation/words-appear": "NEEDS: L6a-30 / K6a-07. The text_motion validator must accept words_appear.",
    // highlight/model.ts:177–185 rejects a stored number_to when switching a populated range to one.
    "part-highlight/content/number": "NEEDS: a range editor for K6b-02 and K6b-30. Switching to One number must also clear the far endpoint.",
    "part-highlight/content/the-number": "NEEDS: L1-G4-32. The value-ref widget edits one path. A range edits both K6b-06 and K6b-30.",
    "part-highlight/content/or-a-value": "NEEDS: L1-G4-32. The value-ref picker needs a format action and the selected range endpoint.",
    "part-highlight/content/written-as": "NEEDS: L1-G4-32. A format belongs only to the variable branch of the selected ValueRef.",
    "part-highlight/content/tiles-under-the-number": tileRows,
    "part-highlight/action/show-a-tile-only-when": tileRows,
    "part-highlight/style/number-size": statStyle,
    "part-highlight/style/number-weight": statStyle,
    "part-highlight/style/label-position": statStyle,
    "part-highlight/style/tile-labels": statStyle,
    "part-highlight/style/number-colour": statStyle,
    "part-highlight/style/panel-colour": statStyle,
    "part-highlight/animation/speed": "NEEDS: L6a-21 / K6a-08. BigNumber accepts count_up, but its validator does not accept speed.",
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
  BigNumber: "part-highlight",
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
