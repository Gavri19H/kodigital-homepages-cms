import { std } from "../../engine";
import type { Binding, ControlId } from "../../types";
import { textLookField, legal, legalValues, partKey } from "./shared";
import { mechanismRows } from "../pending/mechanisms";

export const entry = "part-legal";

export const bindings: Record<ControlId, Binding> = {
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
};

// Reasons of this entry's pending controls. Binding a control deletes its row here in the same commit.
export const pendingReasons: Record<ControlId, string> = mechanismRows(entry, {
  // legal/model.ts:36–73,87–96 checks each destination against its linked words in props.html.
  [legal + "/content/pop-up-text-for-partners"]: "NEEDS: L1-G4-22. The text belongs to the selected text_popup link in K6b-27.",
  [legal + "/content/values-from-answers/btns-1"]: "NEEDS: L3-09 handlers for + Value and Format of a value at the selected text.",
}, "INLINE");
