import { isFunnelTokenRole, type FunnelTokenRole } from "../../designs/theme";
import { registerDynOptionGroup, type DynIssue } from "../registry";
import { multiCss } from "./multi-css";
import { markerRowId } from "./multi-markers";

interface MultiStyle {
  buttons?: true;
  picked_look?: "outline";
  picked_colour?: FunnelTokenRole;
  icon_colour?: FunnelTokenRole;
  subtitles?: boolean;
}
function bag(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function validStyle(raw: unknown, issues: DynIssue[]): MultiStyle | undefined {
  function invalid(path: string, message: string) { issues.push({ path, code: "invalid_multi_style", message }); }
  if (!bag(raw)) {
    invalid("", "Choose Multi-select answer settings.");
    return;
  }
  const style: MultiStyle = {};
  for (const [key, value] of Object.entries(raw)) {
    switch (key) {
      case "buttons":
        if (value === true) style.buttons = true;
        else invalid(key, "Choose Buttons or clear this look.");
        break;
      case "picked_look":
        if (value === "outline") style.picked_look = value;
        else invalid(key, "Choose Outline or clear this picked look.");
        break;
      case "picked_colour":
      case "icon_colour":
        if (isFunnelTokenRole(value)) style[key] = value;
        else invalid(key, "Choose a theme colour.");
        break;
      case "subtitles":
        if (typeof value === "boolean") style.subtitles = value;
        else invalid(key, "Choose whether to show answer subtitles.");
        break;
      default:
        invalid(key, "Unknown Multi-select setting.");
    }
  }
  return !issues.length && Object.keys(style).length ? style : undefined;
}
function roleVar(role: FunnelTokenRole) {
  return `var(--lg-dyn-role-${role},var(--lg-role-${role},currentColor))`;
}
function markerChoices(node: Record<string, unknown>) {
  const seen = new Map<string, number>();
  return (Array.isArray(node.choices) ? node.choices : []).filter(bag).map(choice => ({
    id: markerRowId(seen, String(choice.value), String(choice.analytics_id ?? "")),
    own: bag(choice.style) && (choice.style.selected_marker === "mark" || choice.style.selected_marker === "wash"),
  }));
}
export function registerMulti(): void {
  registerDynOptionGroup({
    lane: "r6-p02", key: "multi_style", forTypes: ["MultiChoiceCardGroup"], packs: ["r6-p02-multi"],
    validate(value) {
      const issues: DynIssue[] = [];
      validStyle(value, issues);
      return issues;
    },
    project(value, node) {
      const style = validStyle(value, []);
      const overrides = style?.picked_look ? markerChoices(node).filter(row => row.own).map(row => row.id) : [];
      return overrides.length ? { ...style, own_markers: overrides } : style;
    },
    serverAttrs(value, node): Record<string, string> {
      const style = validStyle(value, []);
      if (!style) return {};
      const vars: string[] = [];
      if (style.picked_colour) vars.push("--multi-picked:" + roleVar(style.picked_colour));
      if (style.icon_colour) vars.push("--multi-icon:" + roleVar(style.icon_colour));
      return {
        ...(style.buttons && { "data-multi-buttons": (bag(node.design_overrides) && node.design_overrides.columns) || (bag(node.props) && node.props.columns) ? "grid" : "stack" }),
        ...(style.picked_look && { "data-multi-outline": "" }),
        ...(style.picked_colour && { "data-multi-picked-colour": "" }),
        ...(style.icon_colour && { "data-multi-icon-colour": "" }),
        ...(style.subtitles !== undefined && { "data-multi-subtitles": style.subtitles ? "show" : "hide" }),
        ...(vars.length && { style: vars.join(";") }),
      };
    },
    previewMarkup(value, node, html) {
      const style = validStyle(value, []);
      if (!style) return html;
      if (style.picked_look) {
        const rows = markerChoices(node);
        let index = 0;
        html = html.replace(/<button\b[^<>]*?\sdata-lg-choice="[^"]*"/g, open =>
          rows[index++]?.own ? open + " data-multi-own-marker" : open);
      }
      return html + "<style>" + multiCss + "</style>";
    },
  });
}
