import { layoutScratchBindings } from "../../../../../public/leadgen/dynamic/r6-p08/scratch-editor";
import { contentField, localColour, pixels } from "../content/fields";
import { std } from "../../engine";
import type { Binding, ControlId } from "../../types";
import { spaces, cardSizes, choices, existing, layoutKey, containerBindings } from "./shared";
import { mechanismRows } from "../pending/mechanisms";

export const entry = "part-card";

// Both containers use the Card picker. Its Strength and text fields live in the
// same option group, so changing back to Theme card removes them together.
export function cardColourBinding(part: "part-card" | "part-group"): Binding {
  const colour = part + "/style/card-colour";
  const strength = part + "/style/strength";
  const text = part + "/style/text-colour-on-the-card";
  return {
    kind: "widget", owner: "part", widget: "dyn-group",
    covers: [colour, strength, text], owns: ["props.dyn.card_colour"],
    config: {
      groupKey: "card_colour",
      rows: {
        [colour]: "#lg-l3-card_colour",
        [strength]: "#lg-l3-card_colour_strength",
        [text]: "#lg-l3-card_colour_text",
      },
      rowNeeds: { [strength]: "#lg-l3-card_colour" },
    },
  };
}

export const bindings: Record<ControlId, Binding> = {
  ...std("part-card"),
  [entry + "/style/gradient-end-colour"]: contentField("02", localColour),
  [entry + "/style/exact-width"]: contentField("03", pixels(1, 2000)),
  [entry + "/style/exact-height"]: contentField("04", pixels(1, 2000)),
  [entry + "/style/border-colour"]: contentField("05", localColour),
  [entry + "/style/border-edge"]: contentField("06", {
    absentOption: "All", valueMap: choices({ Left: "left", Right: "right", Top: "top", Bottom: "bottom" }),
  }),
  [entry + "/style/border-width"]: contentField("07", pixels(1, 24)),
  ...layoutScratchBindings(entry, "CardPanel", containerBindings(entry, "CardPanel")),
  // content-schema.ts:1901–1910,2019. Faint fill (ghost) has no matching catalogue picture.
  "part-card/style/background": {
    ...layoutKey("K6a-51"), absentOption: "Card",
    valueMap: choices({ Card: "card", "Soft wash": "wash", "Outline only": "outline", None: "transparent" }),
  },
  "part-card/style/border": {
    kind: "scalar", owner: "part", key: "KR6-P08-01", path: "props.dyn.card_border", forTypes: ["CardPanel"],
    absentOption: "Card colour", valueMap: choices({ None: "none", Neutral: "neutral", Brand: "brand", Accent: "accent" }),
  },
  // content-schema.ts:2020 and presets.ts:5330–5338. An absent shadow uses the medium token.
  "part-card/style/shadow": existing("CardPanel", "props.shadow", {
    absentOption: "Medium", valueMap: choices({ None: "none", ...cardSizes }),
  }),
  // content-schema.ts:2021
  "part-card/style/corners": existing("CardPanel", "props.radius", {
    absentOption: "Funnel default", valueMap: choices(cardSizes),
  }),
  "part-card/style/round-corners": existing("CardPanel", "props.round_corners", {
    absentOption: "All", valueMap: choices({ "Top only": "top" }),
  }),
  // content-schema.ts:2022 and presets.ts:5349–5355
  "part-card/style/inner-space": existing("CardPanel", "props.padding", {
    absentOption: "Medium", valueMap: choices({ None: "none", ...spaces }),
  }),
  // content-schema.ts:2018 and presets.ts:5464
  "part-card/style/width": existing("CardPanel", "props.width", {
    absentOption: "Full", valueMap: choices({ ...spaces, Full: "full" }),
  }),
  // ui-section-studio.ts:12252–12258, 12317–12325. With no alignment, the Studio selects no segment.
  "part-card/style/more-placement/alignment": existing("CardPanel", "layout.align", {
    valueMap: choices({ Left: "start", Centre: "center", Right: "end" }),
  }),
  "part-card/style/card-colour": cardColourBinding(entry),
  // screens-theme.ts:16–20 supplies the Card's funnel-default paths.
  "part-card/style/look-for-the-whole-funnel": { kind: "action", action: "look-funnel-default" },
};

// Reasons of this entry's pending controls. Binding a control deletes its row here in the same commit.
export const pendingReasons: Record<ControlId, string> = mechanismRows(entry, {}, "INLINE");
