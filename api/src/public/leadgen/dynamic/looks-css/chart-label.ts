import type { LookRoleExtra } from "../../look/extras";

/** The label colour reaches a chart's words through the token on its box (--lg-dyn-visuals-labels). The box itself keeps
 *  the colour it inherits, so nothing else in the drawing takes the label colour. The doubled class outranks the
 *  desktop rule too. Where a fill is stored as well, at whatever level, the words keep the box they were coloured for
 *  (white words on a dark fill would stand on the light page); without a fill there is no box to paint. */
export const chartLabelExtra: LookRoleExtra = {
  role: "chart_label",
  css(values, selectors) {
    if (!Object.keys(values).some(key => key === "text.colour" || key.startsWith("text.colour@"))) return "";
    const boxes = selectors.filter(selector => /div\.lg-dyn-visual--[a-z]+$/.test(selector)).map(selector => selector + ".lg-dyn-visual");
    return boxes.length ? `${boxes.join(",")}{color:inherit!important;background:var(--lg-dyn-chart-box,none)!important}` : "";
  },
};
