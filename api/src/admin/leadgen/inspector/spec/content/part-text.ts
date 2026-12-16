import { TEXT_LINE_HEIGHT_PCT } from "../../../../../public/leadgen/components/typography";
import { exactTextSize, bodyWeights } from "../typography";
import { styleCatalogue } from "../exact-style";
import { std } from "../../engine";
import type { Binding, ControlId } from "../../types";
import { textLookField, textAlign, groupFields, countUpControls, partKey } from "./shared";
import { answerValueBindings } from "./part-beforeafter";
import { mechanismRows } from "../pending/mechanisms";

export const entry = "part-text";

// Text and the single-badge Trust view share the same percentage input.
// Only the derived V2 rows have the shorter suffix. The approved source
// also supplies the classic editor, which keeps its original wording.
for (const panel of styleCatalogue) {
  if (panel.id !== entry && panel.id !== "part-trust") continue;
  const height = panel.controls.find(c => c.id === panel.id + "/style/line-height");
  if (height) height.unit = "%";
}

const badgeFields = ["props.icon", "props.dyn.trust_look"];
const legalFields = ["props.dyn.legal"];
const roleFields = [...badgeFields, ...legalFields];
const boxFields = ["box_shape", "box_colour", "box_strength", "box_width"].map(field => "props.dyn.text_look." + field);
const boxOnly = {
  forTypes: ["TextBlock"], showIf: { control: "part-text/style/background", equals: ["Soft box in a theme colour"] },
  parent: { path: "props.dyn.text_look", value: { background: "soft_box_theme_colour" } },
};

export const bindings: Record<ControlId, Binding> = {
  ...std("part-text"),
  // Each role keeps its supported settings. A legal disclosure or badge glyph cannot validate on body text.
  "part-text/content/role": {
    kind: "scalar", owner: "part", path: "props.role", key: "existing:props.role",
    clears: { Heading: roleFields, Body: roleFields, Kicker: roleFields, Helper: roleFields,
      Legal: badgeFields, Reassurance: legalFields, "Secure badge": legalFields },
    valueMap: [
      { option: "Heading", stored: "heading" }, { option: "Body", stored: "body" },
      { option: "Kicker", stored: "category_label" }, { option: "Helper", stored: "helper" },
      { option: "Legal", stored: "legal" }, { option: "Reassurance", stored: "reassurance" },
      { option: "Secure badge", stored: "secure_badge" },
    ],
  },
  // ui-section-studio.ts:542,10651–10670. An empty generic text input clears the property.
  "part-text/content/text": { kind: "scalar", owner: "part", path: "props.text", key: "existing:props.text", absentOption: "" },
  ...answerValueBindings(entry, "part", "props.dyn.vars"),
  "part-text/content/icon-before-the-text-reassurance-secure-badge": {
    kind: "widget", owner: "part", widget: "r6-p06-3",
    covers: ["part-text/content/icon-before-the-text-reassurance-secure-badge"], owns: ["props.icon"], config: { mode: "glyph" },
  },
  "part-text/content/highlight-words/btns-1": {
    kind: "widget", owner: "part", widget: "r6-p06", config: { mode: "highlight" }, owns: ["props.dyn.highlight"],
    covers: ["part-text/content/highlight-words/btns-1", "part-text/content/highlight-words/highlighted"],
  },
  // public/leadgen/dynamic/l2/tick-box.ts:32–69 and admin/leadgen/dynamic/l2/tick-box.ts:237–254:
  // each TextBlock phrase has either a URL or a pop-up. Clearing the list removes linked_words.
  ...groupFields("part-text", "linked_words", ["content/linked-words/links"]),
  // dynamic/l3/options.ts:812–832. The group must acquire max when enabled and disappear when disabled.
  ...groupFields("part-text", "clamp", [
    "content/shorten-long-text/shorten-with-more-less", "content/shorten-long-text/shorten-after",
    "content/shorten-long-text/count-by", "content/shorten-long-text/more-label", "content/shorten-long-text/less-label",
  ]),
  "part-text/style/alignment": { ...textAlign, absentOption: "Inherit", pruneEmpty: true },
  "part-text/style/size": textLookField("size", {
    forTypes: ["TextBlock"], absentOption: "Role",
    valueMap: [{ option: "Small", stored: "small" }, { option: "Medium", stored: "medium" }, { option: "Large", stored: "large" }],
  }),
  "part-text/style/exact-size": exactTextSize("props.dyn.text_look.size_px", ["TextBlock"]),
  "part-text/style/line-height": {
    ...partKey("KR7-K2-06", "TextBlock"), number: { ...TEXT_LINE_HEIGHT_PCT, step: 1 }, absentOption: "",
  },
  "part-text/style/font": {
    ...partKey("KR7-K2-07", "TextBlock"), absentOption: "Theme",
    valueMap: [{ option: "System sans", stored: "system_sans" }],
  },
  "part-text/style/weight": textLookField("weight", {
    forTypes: ["TextBlock"], absentOption: "Role",
    valueMap: bodyWeights, pruneEmpty: true,
  }),
  // content-schema.ts:215–217,2390 and presets.ts:5062. Keep a legacy hex until the operator picks a theme role.
  "part-text/style/text-colour": {
    kind: "scalar", owner: "part", path: "design_overrides.featureColor", key: "existing:design_overrides.featureColor",
    colour: "theme-role", absentOption: "Role colour (theme)",
  },
  ...groupFields("part-text", "count_up", countUpControls),
  "part-text/animation/speed": {
    kind: "widget", owner: "part", widget: "r6-p05", forTypes: ["TextBlock"],
    covers: ["part-text/animation/speed"], owns: ["props.dyn.count_up.speed"],
    config: { path: "props.dyn.count_up.speed", choices: { Steady: "steady", "Slows at the end": "slows_end" }, fallback: "Slows at the end" },
  },
  // dynamic/l3/options.ts:905–910. An absent setting draws all the words at once.
  "part-text/animation/words-appear": {
    ...partKey("K6a-07", "TextBlock"), absentOption: "All at once",
    valueMap: [{ option: "All at once", stored: "all_once" }, { option: "Typed out", stored: "typed_out" }],
  },
  // Only badge roles draw a box when the setting is absent. The engine maps absence to None on all other roles.
  "part-text/style/background": {
    ...partKey("K6a-05", "TextBlock"), forTypes: ["TextBlock"], seed: undefined, absentOption: "Role",
    valueMap: [{ option: "None", stored: "none" }, { option: "Soft box in a theme colour", stored: "soft_box_theme_colour" }],
    clears: { None: boxFields, Role: boxFields },
  },
  "part-text/style/box-colour": textLookField("box_colour", {
    ...boxOnly, colour: "theme-role", absentOption: "Automatic",
  }),
  "part-text/style/box-strength": textLookField("box_strength", {
    ...boxOnly, absentOption: "Light tint", valueMap: [{ option: "Solid", stored: "solid" }],
  }),
  "part-text/style/box-width": textLookField("box_width", {
    ...boxOnly, absentOption: "Part width", valueMap: [{ option: "Hug the words", stored: "fit_content" }],
  }),
  "part-text/style/box-shape": {
    ...partKey("K6a-06", "TextBlock"), ...boxOnly, seed: undefined, absentOption: "Box",
    valueMap: [{ option: "Pill", stored: "pill" }],
  },
};

export const pendingReasons: Record<ControlId, string> = mechanismRows(entry, {}, "INLINE");
