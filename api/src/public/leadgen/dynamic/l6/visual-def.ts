import { escapeHtml } from "../../../../editor/sanitize";
import { isFunnelColour, funnelColourCss } from "../../designs/colour";
import type { DynComponentDef } from "../registry";
import { partRule } from "../shared/part-rule";
import { projectVisualProps, validateVisualProps } from "./visual-model";

const fixedHeights = { line: 200, scale: 84, ring: 220, cycle: 300 };

export const visualDef: DynComponentDef = {
  lane: "l6",
  type: "Visual",
  catalog: { category: "affordance", scope: "unit", produces: "", tokenSlots: ["visual"] },
  // When the engine is already running, registering l6 renders immediately.
  packs: ["l1", "l6-text", "l6-bars", "l6-charts", "l6-cycle", "l6"],
  validate(node) {
    return validateVisualProps(node.props ?? {});
  },
  project(node) {
    const stored = node.props;
    const props = projectVisualProps(stored);
    if (stored !== null && typeof stored === "object" && Object.hasOwn(stored, "dyn")) {
      return { props: { ...props, dyn: (stored as Record<string, unknown>).dyn }, ...partRule(node) };
    }
    return { props, ...partRule(node) };
  },
  renderServer(node) {
    const props = projectVisualProps(node.props);
    const height = props.kind === "bars" ? 44 * (props.bars?.items.length ?? 1) : fixedHeights[props.kind];
    // The server has no visitor answers. Name the chart by kind until its
    // client renderer can supply the filled accessible title.
    const label = props.title?.trim() && !props.title.includes("{{v:") ? props.title : props.kind;
    const featureColor = (node.design_overrides as { featureColor?: unknown } | undefined)?.featureColor;
    let line = "";
    if (isFunnelColour(featureColor)) line = funnelColourCss(featureColor);
    else if (typeof featureColor === "string" && /^#[0-9a-fA-F]{3,8}$/.test(featureColor)) line = featureColor;
    const style = (line ? `--lg-dyn-visual-line:${line};` : "") + `min-height:${height}px`;
    return `<div class="lg-dyn-visual lg-dyn-visual--${props.kind}" role="img" aria-label="${escapeHtml(label)}" style="${escapeHtml(style)}"></div>`;
  },
};
