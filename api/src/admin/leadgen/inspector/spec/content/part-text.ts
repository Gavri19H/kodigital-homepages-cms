import { std } from "../../engine";
import type { Binding, ControlId } from "../../types";
import { textLookField, textAlign, groupFields, countUpControls, textValues, partKey } from "./shared";
import { mechanismRows } from "../pending/mechanisms";

export const entry = "part-text";

export const bindings: Record<ControlId, Binding> = {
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
};

// Reasons of this entry's pending controls. Binding a control deletes its row here in the same commit.
export const pendingReasons: Record<ControlId, string> = mechanismRows(entry, {
  "part-text/content/values-from-answers/btns-1": "NEEDS: L3-09. The values widget opens the picker beside the text field and edits formats in Values used. It has no handlers for these two catalogue buttons.",
  // content-schema.ts:2961–2983 and ui-section-studio.ts:10380–10390. Both badge roles store the actual glyph.
  "part-text/content/icon-before-the-text-reassurance-secure-badge": "NEEDS: a glyph picker for props.icon. Emoji and Icon identify kinds, not the character to store.",
  "part-text/style/box-shape": "NEEDS: L1-G4-21. K6a-06 requires a soft-box background.",
}, "INLINE");
