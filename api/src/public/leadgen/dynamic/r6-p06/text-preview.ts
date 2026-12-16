import { escapeHtml } from "../../../../editor/sanitize";
import { validStyles } from "../exact-style/css";
import { record } from "../exact-style/fields";
import { splitLinked } from "../l2/shared/linked-words";
import type { LinkedWords } from "../l2/shared/types";
import { previewIconList } from "../r6-p05/iconlist";
import { dynOptionGroups } from "../registry";

export function exactTextRole(node: Record<string, unknown>, entry: string, role?: string) {
  const dyn = record(node.props) && node.props.dyn;
  const exact = record(dyn) && dyn.exact_style;
  if (!validStyles(exact, "part")) return false;
  return !!exact[entry] && (!role || !!exact[entry][role]);
}

// Use the original offsets so a phrase crossing a highlight stays linked.
// Work on unescaped text to avoid matching part of an HTML entity. Never
// copy a destination into the script-free canvas.
function previewLinks(html: string, raw: string, links: LinkedWords["links"]) {
  const parts = html.split(/(<[^>]+>)/);
  if (parts.filter((_, i) => !(i % 2)).join("") !== escapeHtml(raw)) return html;
  let offset = 0;
  const ranges = splitLinked(raw, links).flatMap(segment => {
    const start = offset;
    offset += escapeHtml(segment.text).length;
    return segment.link ? [{ start, end: offset }] : [];
  });
  offset = 0;
  return parts.map((run, i) => {
    if (i % 2 || !run) return run;
    const from = offset;
    offset += run.length;
    let cursor = 0, marked = "";
    for (const { start, end } of ranges) {
      if (start >= offset || end <= from) continue;
      const left = Math.max(start - from, 0), right = Math.min(end - from, run.length);
      marked += run.slice(cursor, left) + '<span data-l2-link>' + run.slice(left, right) + '</span>';
      cursor = right;
    }
    return marked + run.slice(cursor);
  }).join("");
}

// Kicker and Helper are plain-text presets. Their inspector has the same
// phrase selection as Body but the preset does not generate emphasis tags.
function highlightedCopy(text: string, value: Record<string, unknown>) {
  const phrases = ["words", "struck"].flatMap(key => {
    const words = value[key];
    return Array.isArray(words) ? words.flatMap(word => typeof word === "string" && word.length
      ? [{ word, tag: key === "struck" ? "s" : "strong" }] : []) : [];
  }).sort((a, b) => b.word.length - a.word.length);
  let start = 0, html = "";
  for (let i = 0; i < text.length;) {
    const match = phrases.find(({ word }) => text.startsWith(word, i));
    if (!match) { i++; continue; }
    html += escapeHtml(text.slice(start, i)) + `<${match.tag}>${escapeHtml(match.word)}</${match.tag}>`;
    i += match.word.length;
    start = i;
  }
  return html + escapeHtml(text.slice(start));
}

// The exact-style markup hook only receives HTML. These text-specific
// callbacks need the saved phrases and list rows before that hook runs.
export function registerTextPreviews() {
  const groups = dynOptionGroups();
  const highlight = groups.find(group => group.key === "highlight");
  if (highlight) highlight.markup ??= (value, node, html, classic) => {
    if (classic || node.type !== "TextBlock" || !record(node.props) || !record(value) ||
        !["category_label", "helper"].includes(String(node.props.role)) ||
        !exactTextRole(node, "part-text", "emphasis") || highlight.validate(value, node).length) return html;
    const text = node.props.text;
    if (typeof text !== "string" || !text) return html;
    return html.replace(/>[^<]*(?=<\/)/, () => ">" + highlightedCopy(text, value));
  };
  const linked = groups.find(group => group.key === "linked_words");
  if (linked) linked.previewMarkup ??= (value, node, html, preview) => {
    if (!preview?.studio || preview.runtime || node.type !== "TextBlock" ||
        !(exactTextRole(node, "part-text", "link") || exactTextRole(node, "part-legal", "link"))) return html;
    // The legal preview owns both kinds of link when disclosures are present.
    if (!record(node.props) || typeof node.props.text !== "string" ||
        (record(node.props.dyn) && node.props.dyn.legal)) return html;
    const settings = linked.project(value, node) as LinkedWords | undefined;
    return settings ? previewLinks(html, node.props.text, settings.links) : html;
  };
  const list = groups.find(group => group.key === "icon_list");
  if (list) list.previewMarkup ??= (_value, node, html, preview) =>
    preview?.studio && !preview.runtime && exactTextRole(node, "part-iconlist") ? previewIconList(node, html) : html;
}
