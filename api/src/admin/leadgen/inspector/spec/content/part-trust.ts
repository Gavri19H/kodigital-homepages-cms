import { std } from "../../engine";
import type { Binding, ControlId } from "../../types";
import { alignment, trust, partKey } from "./shared";
import { mechanismRows } from "../pending/mechanisms";

export const entry = "part-trust";

export const bindings: Record<ControlId, Binding> = {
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
};

// Reasons of this entry's pending controls. Binding a control deletes its row here in the same commit.
export const pendingReasons: Record<ControlId, string> = mechanismRows(entry, {
  // registry.ts:161–162. TrustBar stores items and LogoStrip stores logos. Each node carries one list.
  [trust + "/content/show"]: "NEEDS: a stored choice for Both across badges and logos.",
  [trust + "/content/logos"]: "NEEDS: wave-C catalogue ruling. E28 retired by conductor ruling 2026-12-09 (no multi-logo strip). " +
    "Classic Studio rewrites LogoStrip to one auto logo (ui-section-studio.ts:20708–20712).",
  [trust + "/style/logo-height"]: "NEEDS: a strip-wide logo height. Each stored logo can have its own size.",
}, "INLINE");
