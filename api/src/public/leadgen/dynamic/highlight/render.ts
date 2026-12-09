import { escapeHtml } from "../../../../editor/sanitize";
import { HIGHLIGHT_LOOKS, HIGHLIGHT_TILES_PER_ROW, readValueRef, storedProps } from "./model";

function text(value: unknown): string {
  return typeof value === "string" ? escapeHtml(value) : "";
}

export function renderHighlight(node: Record<string, unknown>): string {
  const props = storedProps(node);
  const number = readValueRef(props.number);
  if (!number) return "";

  // The section renderer supplies the data-lg-dyn host. The figure carries
  // the saved look and the same visibility hook used by other conditional parts.
  const look = HIGHLIGHT_LOOKS.find(option => option === props.look);
  const tiles = HIGHLIGHT_TILES_PER_ROW.find(count => count === props.tiles_per_row);
  const lookAttr = look ? ` data-hl-look="${look}"` : "";
  const tilesAttr = tiles ? ` data-hl-tiles="${tiles}"` : "";
  const ruleAttr = node.conditional !== undefined && typeof node.question_id === "string" && node.question_id
    ? ` data-lg-node="${escapeHtml(node.question_id)}"` : "";
  const panel = look === "solid_panel" ? ";background-color:var(--lg-dyn-role-brand_primary,var(--lg-primary))" : "";

  // Only literals have a value at server render time. The public component
  // carries the picked reference and format for the visitor's answer scope.
  const variable = "var" in number ? ` data-lg-var="${escapeHtml(number.var)}"` : "";
  const digits = "num" in number ? escapeHtml(String(number.num)) : "";
  const value = `<span data-hl-value${variable}>${digits}</span>`;
  const label = text(props.label);
  const smallLine = text(props.small_line);
  const caption = label || smallLine ? `<figcaption>${label ? `<div>${label}</div>` : ""}` +
    `${smallLine ? `<small>${smallLine}</small>` : ""}</figcaption>` : "";

  return `<figure class="lg-dyn-highlight"${lookAttr}${tilesAttr}${ruleAttr} style="margin:0;text-align:center;color:var(--lg-dyn-role-text_primary,inherit)${panel}">` +
    `<strong style="font-size:var(--lg-dyn-number-size,var(--lg-space-xxl));font-weight:var(--lg-dyn-number-weight,bold)">` +
    `${text(props.before)}${value}${text(props.after)}</strong>${caption}</figure>`;
}
