import { escapeHtml } from "../../../../editor/sanitize";
import { leadgenIconSvg } from "../../components/icons.generated";

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

// Paint the authored icon on the first script-free preview. The inspector handles the
// remaining legacy controls in its canvas iframe and Play runs the visitor's pack.
export function questionPreview(node: Record<string, unknown>, html: string, studio = false): string {
  const dyn = object(object(node.props).dyn);
  const icon = object(dyn.field_appearance).live_line_icon;
  if (node.type !== "NumberInputQuestion" || typeof icon !== "string" || icon === "none") return html;
  const line = object(object(dyn.live_line).live_line_under);
  const spans = object(line.spans);
  const copy = [line.title, line.line].filter((v): v is string => typeof v === "string" && !!v).map(text =>
    "<div>" + escapeHtml(text.replace(/\{\{v:([a-z0-9_]+)\}\}/g, (token, key: string) => {
      const span = object(spans[key]);
      const ref = span.var || (key === "value" ? line.shows : key === "band" ? line.band : undefined);
      if (typeof span.fallback === "string") return span.fallback;
      return typeof ref === "string" ? "{" + ref + "}" : token;
    })) + "</div>");
  if (!copy.length) return html;
  const mark = icon === "☝️" ? icon : leadgenIconSvg(icon, 20);
  const look = object(dyn.live_line).live_line_look;
  const feedback = '<div data-l1-live-line role="status"' + (studio && typeof look === "string" ? ' data-l1-live-look="' + escapeHtml(look) + '"' : "") + '><span aria-hidden="true">' + mark + "</span>" + copy.join("") + "</div>";
  return html.replace(/<input\b[^<>]*\bdata-lg-input\b[^<>]*>/, input => input + feedback);
}
