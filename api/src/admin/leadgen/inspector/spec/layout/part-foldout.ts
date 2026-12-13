import { contentField, exactSize, localWeight } from "../content/fields";
import { std } from "../../engine";
import type { Binding, ControlId } from "../../types";
import { choices, displayField, layoutKey } from "./shared";
import { mechanismRows } from "../pending/mechanisms";

export const entry = "part-foldout";

export const bindings: Record<ControlId, Binding> = {
  ...std("part-foldout"),
  [entry + "/style/exact-title-size"]: contentField("23", exactSize),
  [entry + "/style/title-weight"]: contentField("24", localWeight),
  [entry + "/style/title-size"]: {
    ...displayField("props.dyn.display_details.title_size", {
      absentOption: "Medium", valueMap: choices({ Small: "small", Medium: "medium", Large: "large" }),
    }), key: "KR6-P07-02",
  },
  [entry + "/style/line-colour"]: {
    ...displayField("props.dyn.display_details.line_colour"), key: "KR6-P07-03", colour: "theme-role", absentOption: "Theme: Border",
  },
  // dynamic/l3/container.ts:137,251,316. The existing Items editor operates on the child tree.
  "part-foldout/content/items": {
    kind: "widget", widget: "dyn-group", covers: ["part-foldout/content/items"], owns: ["children"], config: { groupKey: "show_as" },
  },
  // dynamic/l3/options.ts:434–438
  "part-foldout/content/title-while-open": displayField("props.dyn.show_as.open_title", { absentOption: "" }),
  "part-foldout/action/first-item-starts-open": displayField("props.dyn.show_as.first_open"),
  "part-foldout/action/only-one-open-at-a-time": displayField("props.dyn.show_as.single_open"),
  // dynamic/l3/options.ts:471–485. Missing look and sign draw lines and an arrow (client/collapsible.ts:100,154).
  "part-foldout/style/look": {
    ...layoutKey("K6a-28"), absentOption: "Lines between", valueMap: choices({ "Lines between": "lines", Cards: "cards", Plain: "plain" }),
  },
  "part-foldout/style/open-sign": {
    ...layoutKey("K6a-26"), absentOption: "Arrow", valueMap: choices({ Arrow: "arrow", "Plus / minus": "plus_minus" }),
  },
  // An absent opening follows the theme's reduced-motion policy (client/collapsible.ts:165–167).
  "part-foldout/animation/opening": {
    ...layoutKey("K6a-27"), valueMap: choices({ Instant: "instant", Smooth: "smooth" }),
  },
};

export const pendingReasons: Record<ControlId, string> = mechanismRows(entry, {}, "INLINE");
