import { escapeHtml } from "../../../../editor/sanitize";
import { mediaHtml, type PublicMediaItem } from "../l2/shared/media-markup";
import { iconListOption, type IconListOptions } from "../l3/options";
import { registerDynOptionGroup, type DynIssue } from "../registry";
import { iconListCss } from "../iconlist/client/css";
import { iconlistStyleCss, type IconListStyle } from "./iconlist-styles";

const markers = ["each", "tick", "dot", "number"] as const;
const looks = ["tick_list", "tiles", "cards", "lines"] as const;
export type { IconListStyle };
type Fields = Record<string, unknown>;

function object(value: unknown): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readStyle(value: unknown, node: Fields, issues?: DynIssue[]): IconListStyle | undefined {
  function report(path: string, message: string) { issues?.push({ path, code: "invalid_icon_list_style", message }); }
  if (!object(node.props) || node.props.role !== "body" || !object(node.props.dyn) || !object(node.props.dyn.icon_list)) {
    report("", "Choose an icon list to set its appearance.");
    return;
  }
  if (!object(value)) {
    report("", "Choose the icon and look for this list.");
    return;
  }
  const result: IconListStyle = {};
  for (const [field, selected] of Object.entries(value)) {
    if (field === "marker") {
      const marker = markers.find(item => item === selected);
      if (marker) result.marker = marker;
      else report(field, "Choose Each its own, Tick, Dot or Number.");
    } else if (field === "look") {
      const look = looks.find(item => item === selected);
      if (look) result.look = look;
      else report(field, "Choose Tick list, Tiles, Cards or Rows with lines.");
    } else if (field === "max") {
      if (typeof selected === "number" && Number.isInteger(selected) && selected >= 1 && selected <= 50) result.max = selected;
      else report(field, "Show at most must be a whole number from 1 to 50.");
    } else if (field === "items_appear") {
      if (selected === "one_by_one") result.items_appear = selected;
      else report(field, "Choose One by one, or remove the setting for All at once.");
    } else if (field === "gap_s") {
      if (typeof selected !== "number" || !(selected >= 0.1 && selected <= 5)) {
        report(field, "The gap between items must be between 0.1 and 5 seconds.");
      } else if (value.items_appear !== "one_by_one") report(field, "Choose One by one before the gap between items.");
      else result.gap_s = selected;
    } else if (field === "align") {
      if (selected === "center") result.align = selected;
      else report(field, "Choose Centre, or remove the setting for Left.");
    } else report(field, "Choose a setting shown in the Icon list editor.");
  }
  return Object.keys(result).length ? result : undefined;
}

export function previewIconList(node: Fields, html: string): string {
  if (!object(node.props) || !object(node.props.dyn) || html.includes("data-p05-list-preview")) return html;
  const dyn = node.props.dyn;
  const options = iconListOption.project(dyn.icon_list, node) as IconListOptions<PublicMediaItem> | undefined;
  const style = readStyle(dyn.icon_list_style, node);
  if (!options?.items && !style) return html;

  // Keep the renderer's theme-coloured fallback tick and the legacy highlighted text intact.
  const cap = style?.max ?? 50;
  const rows = html.match(/<span class="lg-text-li"[^>]*>[\s\S]*?(?=<span class="lg-text-li"|<\/p>)/g);
  if (!rows?.length) return html;
  const first = rows[0]!.match(/^(<span class="lg-text-li"[^>]*>)(<svg\b[^>]*>[\s\S]*?<\/svg>)/);
  if (!first) return html;
  const rowHtml = options?.items
    ? options.items.slice(0, cap).map(row => {
      const media = row.icon && mediaHtml(row.icon, "s");
      const line = row.line ? `<br><span>${escapeHtml(row.line)}</span>` : "";
      return `${first[1]}${media || first[2]}<span><strong>${escapeHtml(row.title)}</strong>${line}</span></span>`;
    })
    : rows.slice(0, cap);
  const reveal = style?.items_appear === "one_by_one";
  const gap = style?.gap_s ?? 0.3;
  const contents = rowHtml.map((row, i) => reveal ? row.replace('style="', `style="--lg-p05-item:${i};--lg-p05-gap:${gap}s;`) : row).join("");
  const attrs = reveal ? "data-p05-list-preview data-p05-item-reveal data-p05-reveal-active" : "data-p05-list-preview";
  const list = html.replace(rows.join(""), contents).replace('<p class="lg-text-body lg-text-list"', `<p ${attrs} class="lg-text-body lg-text-list"`);
  return '<style>' + iconListCss() + iconlistStyleCss + '</style>' + list;
}

export function registerIconlist(): void {
  registerDynOptionGroup({
    key: "icon_list_style", lane: "r6-p05", forTypes: ["TextBlock"], packs: [],
    // An emptied group (every setting set back to its default) requests nothing.
    valuePacks: value => object(value) && Object.keys(value).length ? ["r6-p05-iconlist"] : [],
    validate(value, node) {
      const issues: DynIssue[] = [];
      readStyle(value, node, issues);
      return issues;
    },
    project: readStyle,
    serverAttrs(value, node) {
      const style = readStyle(value, node);
      const attrs: Record<string, string> = {};
      if (style?.marker) attrs["data-p05-marker"] = style.marker;
      if (style?.look) attrs["data-p05-list-look"] = style.look;
      // Server-drawn so the cap and centring need no script; the pack's sheet supplies the row rules.
      if (style?.max !== undefined) attrs["data-p05-limit"] = String(style.max);
      if (style?.align) {
        attrs["data-p05-align"] = style.align;
        attrs.style = "text-align:center";
      }
      if (style?.items_appear) {
        attrs["data-p05-item-reveal"] = "";
        attrs.style = (attrs.style ? attrs.style + ";" : "") + "--lg-p05-gap:" + (style.gap_s ?? 0.3) + "s";
      }
      return attrs;
    },
    previewMarkup(_value, node, html) { return previewIconList(node, html); },
  });
}
