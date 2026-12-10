import { std } from "../../engine";
import type { Binding, ControlId } from "../../types";
import { groupBackground, stickyShadow, stickyPadding, spaces, choices, displayField, layoutKey } from "./shared";
import { mechanismRows } from "../pending/mechanisms";

export const entry = "part-sticky";

export const bindings: Record<ControlId, Binding> = {
  ...std("part-sticky"),
  "part-sticky/content/parts-inside": {
    kind: "widget", widget: "list", covers: ["part-sticky/content/parts-inside"], owns: [], config: { mode: "children" },
  },
  // dynamic/l3/options.ts:558–563 requires the edge whenever a stick group exists.
  "part-sticky/style/stick-to": displayField("props.dyn.stick.to", {
    valueMap: choices({ Top: "top", Bottom: "bottom", "Bottom, after the first part scrolls away": "bottom_after_first" }),
  }),
  // content-schema.ts:1765,2066–2069 accepts fade only on a pinned Stack.
  "part-sticky/style/background": {
    kind: "scalar", owner: "part", key: groupBackground.id, path: groupBackground.path,
    forTypes: [groupBackground.record.slice("part-type:".length)], absentOption: "Page colour",
    valueMap: choices({ "Card colour": "card", "See-through": "transparent", "Fades into the page": "fade" }),
  },
  // dynamic/l3/options.ts:618–638. Changing one detail keeps the edge and the other sticky settings.
  "part-sticky/animation/arrives": {
    ...layoutKey("K6a-32"), absentOption: "Already there", valueMap: choices({ "Already there": "already_there", "Slides in": "slides" }),
  },
  "part-sticky/action/hide-when": {
    ...layoutKey("K6a-33"), absentOption: "Never", valueMap: choices({ Never: "never", "The visitor scrolls to the end": "scrolls_end" }),
  },
  // content-schema.ts:2001–2002. Only Stack has these registered Sticky settings.
  "part-sticky/style/shadow": {
    kind: "scalar", owner: "part", key: stickyShadow.id, path: stickyShadow.path,
    forTypes: [stickyShadow.record.slice("part-type:".length)], seed: "drawn", valueMap: choices({ None: "none", Soft: "sm" }),
  },
  "part-sticky/style/inner-space": {
    kind: "scalar", owner: "part", key: stickyPadding.id, path: stickyPadding.path,
    forTypes: [stickyPadding.record.slice("part-type:".length)], seed: "drawn", valueMap: choices(spaces),
  },
};

// Reasons of this entry's pending controls. Binding a control deletes its row here in the same commit.
export const pendingReasons: Record<ControlId, string> = mechanismRows(entry, {
  "part-sticky/style/leave-room-so-nothing-is-covered-footer-last-part-phone-edge":
    "NEEDS: a default-on toggle for K6a-31. The renderer needs boolean value mappings, while conformance rejects mapped labels on this toggle without options.",
}, "INLINE");
