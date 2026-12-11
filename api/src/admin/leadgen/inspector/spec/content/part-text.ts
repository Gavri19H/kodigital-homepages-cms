import { std } from "../../engine";
import type { Binding, ControlId } from "../../types";
import { textLookField, textAlign, groupFields, countUpControls, partKey } from "./shared";
import { answerValueBindings } from "./part-beforeafter";
import { mechanismRows } from "../pending/mechanisms";

export const entry = "part-text";

const badgeFields = ["props.icon", "props.dyn.trust_look"];
const legalFields = ["props.dyn.legal"];
const roleFields = [...badgeFields, ...legalFields];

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
  // C-11: catalogue soft box model (20-content.js:139-141). Background and Box shape are two rows. None removes the
  // shape too, since dynamic/l3/options.ts accepts box_shape only beside the soft box. Absent = None / Box (today).
  "part-text/style/background": {
    ...partKey("K6a-05", "TextBlock"), forTypes: ["TextBlock"], seed: undefined, absentOption: "None",
    valueMap: [{ option: "Soft box in a theme colour", stored: "soft_box_theme_colour" }],
    clears: { None: ["props.dyn.text_look.box_shape"] },
  },
  "part-text/style/box-shape": {
    ...partKey("K6a-06", "TextBlock"), forTypes: ["TextBlock"], seed: undefined, absentOption: "Box",
    valueMap: [{ option: "Pill", stored: "pill" }],
    showIf: { control: "part-text/style/background", equals: ["Soft box in a theme colour"] },
  },
};

export const pendingReasons: Record<ControlId, string> = mechanismRows(entry, {}, "INLINE");
