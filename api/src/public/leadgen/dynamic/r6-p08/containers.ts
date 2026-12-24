import { L3_CONTAINER_TYPES } from "../l3/options";
import { funnelColourCss, isFunnelColour, ownColourWithOpacity } from "../../designs/colour";
import { registerDynOptionGroup, type DynIssue, type DynOptionGroupDef } from "../registry";

const borderColours = {
  neutral: "var(--lg-dyn-role-border,var(--lg-border,#e8ecf2))",
  brand: "var(--lg-dyn-role-brand_primary,var(--lg-brand,#1b3a5c))",
  accent: "var(--lg-dyn-role-accent,var(--lg-accent,#e85d26))",
};

export function cardBorderStyle(value: unknown): string | undefined {
  if (value === "none") return "0";
  if (value === "neutral" || value === "brand" || value === "accent") return "1px solid " + borderColours[value];
}

const EDGES = ["left", "right", "top", "bottom"];
function cardDetails(value: unknown, node: Record<string, unknown>, issues?: DynIssue[]): string {
  function reject(path: string, message: string) { issues?.push({ path, code: "invalid_card_detail", message }); }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    reject("", "Choose card settings.");
    return "";
  }
  const fields = value as Record<string, unknown>;
  for (const key of Object.keys(fields)) {
    if (!["width_px", "height_px", "border_px", "edge", "border_colour", "gradient_to"].includes(key)) reject(key, "Unknown card setting.");
  }
  function pixels(key: string, max: number) {
    const n = fields[key];
    if (typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= max) return n;
    if (n !== undefined) reject(key, "Choose a whole number from 1 to " + max + " pixels.");
  }
  const width = pixels("width_px", 2000), height = pixels("height_px", 2000), stroke = pixels("border_px", 24);
  const css: string[] = [];
  if (width || height) css.push("box-sizing:border-box");
  if (width) css.push("width:" + width + "px", "max-width:100%");
  if (height) css.push("height:" + height + "px");
  const dyn = (node.props as { dyn?: { card_colour?: { colour?: unknown }; card_border?: unknown } } | undefined)?.dyn;
  const base = dyn?.card_colour?.colour;
  if (isFunnelColour(fields.gradient_to)) {
    const start = isFunnelColour(base) ? funnelColourCss(base) : "var(--lg-dyn-role-card_background,var(--lg-card))";
    css.push("background-image:linear-gradient(180deg," + start + "," + funnelColourCss(fields.gradient_to) + ")");
  } else if (fields.gradient_to !== undefined) reject("gradient_to", "Choose an end colour for the gradient.");

  const edge = typeof fields.edge === "string" && EDGES.includes(fields.edge) ? fields.edge : undefined;
  if (fields.edge !== undefined && !edge) reject("edge", "Choose All or one card edge.");
  const colour = fields.border_colour;
  const own = isFunnelColour(colour) ? funnelColourCss(colour) : ownColourWithOpacity(colour);
  if (colour !== undefined && !own) reject("border_colour", "Choose a border colour, or enter six hex digits, or eight with opacity.");
  if (dyn?.card_border !== "none" && (stroke || edge || own)) {
    const preset = dyn?.card_border;
    const ink = own ? own
      : preset === "brand" || preset === "accent" || preset === "neutral" ? borderColours[preset]
      : isFunnelColour(base) ? funnelColourCss(base) : borderColours.neutral;
    const line = (stroke ?? 1) + "px solid " + ink;
    css.push(edge ? "border:0;border-" + edge + ":" + line : "border:" + line);
  }
  return css.join(";");
}

// Applied after the fill and preset border so the chosen edge has its own colour.
const cardDetailOption: DynOptionGroupDef = {
  lane: "r6-p08", key: "card_detail", forTypes: ["CardPanel"], packs: [],
  validate(value, node) {
    const issues: DynIssue[] = [];
    cardDetails(value, node, issues);
    return issues;
  },
  project: () => undefined,
  serverAttrs(value, node): Record<string, string> {
    const style = cardDetails(value, node);
    return style ? { style } : {};
  },
};

export function registerContainerOptions(): void {
  registerDynOptionGroup({
    lane: "r6-p08", key: "card_border", forTypes: ["CardPanel"], packs: ["r6-p08"],
    validate(value) {
      return cardBorderStyle(value) ? [] : [{ path: "", code: "invalid_card_border", message: "Choose a card border from the list." }];
    },
    project(value) { return cardBorderStyle(value) ? value : undefined; },
    serverAttrs(value): Record<string, string> {
      const css = cardBorderStyle(value);
      return css ? { style: "border:" + css } : {};
    },
  });
  registerDynOptionGroup(cardDetailOption);
  registerDynOptionGroup({
    lane: "r6-p08", key: "scratch_stars", forTypes: L3_CONTAINER_TYPES, packs: ["r6-p08"],
    validate(value) {
      return value === true ? [] : [{ path: "", code: "invalid_scratch_stars", message: "Choose Stars to show stars on reveal." }];
    },
    project(value, node) {
      const dyn = (node.props as { dyn?: { scratch?: unknown } } | undefined)?.dyn;
      return value === true && dyn?.scratch ? true : undefined;
    },
  });
}
