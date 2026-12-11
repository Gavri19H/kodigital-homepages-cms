import { layoutScratchBindings } from "../../../../../public/leadgen/dynamic/r6-p08/scratch-editor";
import { std } from "../../engine";
import type { Binding, ControlId } from "../../types";
import { spaces, cardSizes, choices, existing, layoutKey, containerBindings } from "./shared";
import { mechanismRows } from "../pending/mechanisms";

export const entry = "part-card";

export const bindings: Record<ControlId, Binding> = {
  ...std("part-card"),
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
    kind: "widget", owner: "part", widget: "dyn-group",
    covers: ["part-card/style/card-colour", "part-card/style/strength", "part-card/style/text-colour-on-the-card"],
    owns: ["props.dyn.card_colour"],
    // Z1 (review A2 M1, ruling C-15): the Strength and Text colour rows are the one control for the group's own
    // fields (adapter.ts dynGroupWidget config.rows); Strength shows once a colour is picked, the text colour on a
    // Solid card only (as the Studio group shows it).
    config: {
      groupKey: "card_colour",
      rows: {
        "part-card/style/card-colour": "#lg-l3-card_colour",
        "part-card/style/strength": "#lg-l3-card_colour_strength",
        "part-card/style/text-colour-on-the-card": "#lg-l3-card_colour_text",
      },
      rowNeeds: { "part-card/style/strength": "#lg-l3-card_colour" },
    },
  },
  // screens-theme.ts:16–20 supplies the Card's funnel-default paths.
  "part-card/style/look-for-the-whole-funnel": { kind: "action", action: "look-funnel-default" },
};

// Reasons of this entry's pending controls. Binding a control deletes its row here in the same commit.
export const pendingReasons: Record<ControlId, string> = mechanismRows(entry, {}, "INLINE");
