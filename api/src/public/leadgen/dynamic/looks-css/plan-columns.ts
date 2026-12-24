import { getFunnelDesign } from "../../designs/registry";
import type { LookRoleExtra } from "../../look/extras";

const own = (lists: string[], child: string, decls: string) => `${lists.map(s => s + child).join(",")}{${decls}}`;
const HEADED = ":has(> [data-l9-heading]) > ";

/** The plan cards' own grid (l9/client/style.ts installPlanCardStyle), for the layout chosen as a look: one column when
 *  stacked, equal columns side by side with each heading above its own plan. A flex row would read the cards' 8em width
 *  as a height when stacked, and a heading would push the plans out of their row. */
function columns(lists: string[], layout: unknown): string {
  if (layout !== "stack" && layout !== "row") return "";
  const row = layout === "row";
  return own(lists, "", row ? "display:grid;grid-template-columns:none;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr)"
    : "display:grid;grid-template-columns:minmax(0,1fr);grid-auto-flow:row") +
    own(lists, HEADED + "[data-l9-heading]", `grid-column:auto;grid-row:${row ? 1 : "auto"}`) +
    own(lists, HEADED + "[data-l9-plan]", `grid-row:${row ? 2 : "auto"}`);
}

export const planColumnsExtra: LookRoleExtra = {
  role: "answer_list",
  css(values, selectors) {
    const lists = selectors.filter(s => s.includes(".l9-plans")).map(s => s + ".l9-cards:not([hidden])");
    if (!lists.length) return "";
    const { desktopMin, mobileMax } = getFunnelDesign().breakpoints;
    const at = (key: "place.layout@desktop" | "place.layout@phone", width: string) => {
      const css = columns(lists, values[key]);
      return css && `@container lg-page (${width}){${css}}`;
    };
    const sideBySide = Object.entries(values).some(([key, value]) => key.startsWith("place.layout") && value === "row");
    return columns(lists, values["place.layout"]) +
      (sideBySide ? own(lists, " .l9-row", "grid-template-columns:minmax(0,1fr)") +
        own(lists, " [data-l9-popular]", "max-width:100%;box-sizing:border-box;overflow-wrap:anywhere") : "") +
      at("place.layout@desktop", `min-width:${desktopMin}`) + at("place.layout@phone", `max-width:${mobileMax}`);
  },
};
