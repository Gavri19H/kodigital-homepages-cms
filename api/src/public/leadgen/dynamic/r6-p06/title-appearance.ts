import { isTextSizePx } from "../../components/typography";
import { escapeHtml } from "../../../../editor/sanitize";
import type { DynIssue, DynOptionGroupDef } from "../registry";
import type { PublicTitleAppearance, TitleAppearance, WordStyle } from "./title-types";

const headlineSizes = { medium: "1.5rem", large: "2rem", extra_large: "2.5rem" };
const subheadlineSizes = { small: ".875rem", medium: "1rem", large: "1.25rem" };

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function readAppearance(value: unknown, node: Record<string, unknown>, issues: DynIssue[] = []): PublicTitleAppearance | undefined {
  function reject(path: string, message: string) { issues.push({ path, code: "invalid_title_appearance", message }); }
  if (!record(value)) {
    reject("", "Choose title settings or clear them.");
    return;
  }
  const projected: PublicTitleAppearance = {};
  const dyn = record(node.props) && record(node.props.dyn) ? node.props.dyn : {};
  const highlight = record(dyn.highlight) ? dyn.highlight : {};
  const words = Array.isArray(highlight.words) ? highlight.words.filter((word): word is string => typeof word === "string") : [];
  for (const [key, field] of Object.entries(value)) {
    if (key === "size") {
      const sizes = node.type === "QuestionHeadline" ? headlineSizes : subheadlineSizes;
      if (typeof field === "string" && Object.hasOwn(sizes, field)) projected.size = field as TitleAppearance["size"];
      else reject(key, "Choose a size available on this title.");
    } else if (key === "size_px") {
      if (isTextSizePx(field)) projected.size_px = field;
      else reject(key, "Choose an exact title size from 8 to 144 px.");
    } else if (key === "css_size") {
      if (field !== true) reject(key, "Check the title size.");
    } else if (key === "line") {
      if (node.type === "QuestionHeadline" && field === true && !(record(dyn.text_look) && dyn.text_look.look === "band")) projected.line = true;
      else reject(key, "Choose either With a line under or In a band on the headline.");
    } else if (key === "word_styles") {
      const seen = new Set<string>();
      if (!Array.isArray(field) || field.length > 20 || !field.every(item => {
        if (!record(item) || Object.keys(item).some(name => name !== "words" && name !== "how") ||
          typeof item.words !== "string" || !words.includes(item.words) || seen.has(item.words) ||
          (item.how !== "bold" && item.how !== "underlined")) return false;
        seen.add(item.words);
        return true;
      })) reject(key, "Choose Bold or Underlined for a highlighted phrase.");
      else if (field.length) {
        projected.word_styles = field as WordStyle[];
        projected.words = words;
        if (Array.isArray(highlight.struck)) projected.struck = highlight.struck.filter((word): word is string => typeof word === "string");
      }
    } else reject(key, "This setting is unavailable for titles.");
  }
  return !issues.length && Object.keys(projected).length ? projected : undefined;
}

export const titleAppearance: DynOptionGroupDef = {
  lane: "r6-p06", key: "title_appearance", forTypes: ["QuestionHeadline", "Subheadline"], packs: [],
  validate(value, node) {
    const issues: DynIssue[] = [];
    readAppearance(value, node, issues);
    return issues;
  },
  project(value, node) {
    const look = readAppearance(value, node);
    return record(value) && value.css_size === true && look && Object.keys(look).every(k => k === "size_px") ? undefined : look;
  },
  valuePacks(projected) {
    return record(projected) && Array.isArray(projected.word_styles) && projected.word_styles.length ? ["r6-p06"] : [];
  },
  serverAttrs(value, node): Record<string, string> {
    const look = readAppearance(value, node);
    const sizes: Record<string, string> = node.type === "QuestionHeadline" ? headlineSizes : subheadlineSizes;
    const style: string[] = [];
    if (look?.size_px !== undefined) style.push("font-size:" + look.size_px + "px");
    else if (look?.size) style.push("font-size:" + sizes[look.size]);
    if (look?.line) style.push("border-bottom:2px solid var(--lg-dyn-role-accent,var(--lg-role-accent,currentColor))");
    return style.length ? { style: style.join(";") } : {};
  },
  previewMarkup(value, node, html) {
    const styles = readAppearance(value, node)?.word_styles;
    if (!styles?.length) return html;
    const byText = new Map(styles.map(item => [escapeHtml(item.words), item.how]));
    // The headline preset already escapes and longest-matches the phrases. Keep that boundary and its live value nodes.
    return html.replace(/(<strong class="lg-text-hl" style=")[^"]*(">)([^<]*)(<\/strong>)/g,
      (whole, opening: string, end: string, phrase: string, close: string) => {
        const how = byText.get(phrase);
        if (!how) return whole;
        const style = how === "bold" ? "color:inherit" : "color:inherit;font-weight:inherit;text-decoration:underline";
        return opening + style + end + phrase + close;
      });
  },
};
