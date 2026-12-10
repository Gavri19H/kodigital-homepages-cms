import { std } from "../../engine";
import type { Binding, ControlId } from "../../types";
import { alignment, trust, partKey } from "./shared";
import { mechanismRows } from "../pending/mechanisms";

export const entry = "part-trust";

export const bindings: Record<ControlId, Binding> = {
  ...std(trust),
  [trust + "/content/show"]: {
    kind: "widget", widget: "r6-p06-3", config: { mode: "show" },
    covers: [trust + "/content/show"], owns: ["props.dyn.trust_look.show"],
  },
  [trust + "/content/logos"]: {
    kind: "widget", widget: "r6-p06-3", config: { mode: "logos" },
    covers: [trust + "/content/logos"], owns: ["props.logos", "props.dyn.trust_look.logos"],
  },
  [trust + "/style/logo-height"]: {
    kind: "widget", widget: "r6-p06-3", config: { mode: "height" },
    covers: [trust + "/style/logo-height"], owns: ["props.dyn.trust_look.logo_height"],
  },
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
  // The same pair editor reads native TrustBar items or a LogoStrip’s opt-in companion list.
  [trust + "/content/badges"]: {
    kind: "widget", owner: "part", widget: "r6-p06-3", covers: [trust + "/content/badges"],
    owns: ["props.items", "props.dyn.trust_look.badges"], config: { mode: "badges" }, forTypes: ["TrustBar", "LogoStrip"],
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
export const pendingReasons: Record<ControlId, string> = mechanismRows(entry, {}, "INLINE");
