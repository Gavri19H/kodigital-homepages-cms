// Beside a chart's area colour: why the box around the chart stays painted in it. The rule is chartBox in look/css.ts (S0-0167): a colour
// chosen for the words over the chart, or a gradient, on any level and at any width. dyn-look-p01-chart-box-says holds the two together.
import type { Looks } from "../../../public/leadgen/look/index";
import type { LookSays } from "./shell";

type Obj = Record<string, unknown>;
export interface ChartLevel { name: "theme" | "funnel" | "part"; looks?: Looks; dyn?: unknown }
const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);

export const chartLabelsSay = (level: ChartLevel["name"]) => `The box stays because the ${level} sets a colour for chart labels.`;
export const CHART_TEXT_SAYS = "The box stays because a text colour is set for the chart.";
export const CHART_GRADIENT_SAYS = "The box stays because the area is a gradient.";

/** `levels`: the nearest first. What the open row's own element can change is said by its values as they stand in the panel. */
export function chartBoxSays(levels: readonly ChartLevel[], edited: ChartLevel["name"]): LookSays {
  const says: LookSays[string] = [
    { text: CHART_TEXT_SAYS, key: "text.colour" },
    { text: CHART_GRADIENT_SAYS, key: "box.fill.type", is: "gradient" },
  ];
  for (const { name, looks, dyn } of levels) {
    const has = (role: string, base: string, value?: string) => Object.entries((looks as Obj | undefined)?.[role] ?? {})
      .some(([key, v]) => v != null && (value === undefined || v === value) && key.split("@")[0] === base);
    const visuals = isObj(dyn) ? dyn["visuals"] : undefined;
    if (has("chart_label", "text.colour") || (isObj(visuals) && visuals["labels"] != null)) says.push({ text: chartLabelsSay(name) });
    if (name === edited) continue;
    if (has("chart_drawing", "text.colour")) says.push({ text: CHART_TEXT_SAYS });
    if (has("chart_drawing", "box.fill.type", "gradient")) says.push({ text: CHART_GRADIENT_SAYS });
  }
  return { "box.fill.colour": says };
}
