import { escapeHtml } from "../../../../editor/sanitize";
import { funnelColourCss, ownColourInk, type FunnelColour } from "../../designs/colour";
import { tileRevealRow } from "../r6-p05/highlight";
import { HIGHLIGHT_LOOKS, HIGHLIGHT_TILES_PER_ROW, projectHighlightProps, type BigNumberProps, type HighlightTile } from "./model";

// W2-F (conductor ruling C-7): a picked Panel colour fills the Solid panel. Its
// text takes the theme's pairing, as a Solid card does (l3/options.ts
// LIGHT_CARD_ROLES): a light surface keeps the main text, a strong colour takes
// the button text colour.
const LIGHT_PANEL_ROLES: ReadonlySet<FunnelColour> = new Set<FunnelColour>([
  "page_background", "card_background", "surface_wash", "border", "button_secondary_bg", "button_primary_text",
]);
function panelColour(role: FunnelColour): string {
  const text = LIGHT_PANEL_ROLES.has(role) ? "text_primary" : "button_primary_text";
  return `;background-color:${funnelColourCss(role)};color:${ownColourInk(role) ?? funnelColourCss(text)}`;
}

function text(value: unknown): string {
  return typeof value === "string" ? escapeHtml(value) : "";
}

function numberSlot(number: BigNumberProps["number"]): string {
  // Picked values are filled from this visitor's answer scope after hydration.
  const variable = "var" in number ? ` data-lg-var="${escapeHtml(number.var)}"` : "";
  const digits = "num" in number ? escapeHtml(String(number.num)) : "";
  return `<span data-hl-value${variable}>${digits}</span>`;
}

// No answer scope is available in server HTML. Leave the literal text around each pick.
function tileText(value: string): string {
  return escapeHtml(value.replace(/\{\{v:[^{}]*\}\}/g, ""));
}

function renderTile(tile: HighlightTile, layout: BigNumberProps["inside_tile"]): string {
  const label = `<div data-hl-tile-label>${tileText(tile.label)}</div>`;
  const icon = tile.icon ? `<span aria-hidden="true">${tileText(tile.icon)}</span> ` : "";
  const value = `<div>${icon}<b data-hl-tile-value>${tileText(tile.value)}</b></div>`;
  return `<div data-hl-tile${tile.rule ? " hidden" : ""}>` +
    (layout === "label_above_value_icon" ? label + value : value + label) + "</div>";
}

export function renderHighlight(node: Record<string, unknown>): string {
  const props = projectHighlightProps(node);
  const { number, number_to, tiles_under_number } = props;
  if (!number) return "";

  // The section renderer supplies the data-lg-dyn host. The figure carries
  // the saved look and the same visibility hook used by other conditional parts.
  const appearance = node.props as (Pick<BigNumberProps, "look" | "tiles_per_row"> & { dyn?: { highlight_style?: unknown } }) | undefined;
  const look = HIGHLIGHT_LOOKS.find(option => option === appearance?.look);
  const tiles = HIGHLIGHT_TILES_PER_ROW.find(count => count === appearance?.tiles_per_row);
  const lookAttr = look ? ` data-hl-look="${look}"` : "";
  const tilesAttr = tiles ? ` data-hl-tiles="${tiles}"` : "";
  const ruleAttr = node.conditional !== undefined && typeof node.question_id === "string" && node.question_id
    ? ` data-lg-node="${escapeHtml(node.question_id)}"` : "";
  const panel = look !== "solid_panel" ? "" : props.panel_colour ? panelColour(props.panel_colour)
    : ";background-color:var(--lg-dyn-role-brand_primary,var(--lg-primary))";

  const value = numberSlot(number) + (number_to ? "–" + numberSlot(number_to) : "");
  const label = text(props.label);
  const smallLine = text(props.small_line);
  const caption = label || smallLine ? `<figcaption>${label ? `<div>${label}</div>` : ""}` +
    `${smallLine ? `<small>${smallLine}</small>` : ""}</figcaption>` : "";
  let row = "";
  if (tiles_under_number) {
    row = tileRevealRow(tiles_under_number.map(tile => renderTile(tile, props.inside_tile)).join(""), appearance?.dyn?.highlight_style);
    // Other figure looks can also have tiles. Scope the existing tile grid to just their row.
    if (look !== "tiles_row" && look !== "number_and_tiles") {
      row = `<div class="lg-dyn-highlight" data-hl-look="number_and_tiles"${tilesAttr}>${row}</div>`;
    }
  }

  return `<figure class="lg-dyn-highlight"${lookAttr}${tilesAttr}${ruleAttr} style="margin:0;text-align:center;color:var(--lg-dyn-role-text_primary,inherit)${panel}">` +
    `<strong style="font-size:var(--lg-dyn-number-size,var(--lg-space-xxl));font-weight:var(--lg-dyn-number-weight,bold)">` +
    `${text(props.before)}${value}${text(props.after)}</strong>${caption}${row}</figure>`;
}
