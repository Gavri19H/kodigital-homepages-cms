import { isFunnelColour, type FunnelColour } from "../../designs/colour";
import { isSafeLinkUrl } from "../l2/shared/linked-words";

export type LegalLink = { label: string } & (
  | { to: "site_page"; page: string }
  | { to: "site_page"; url: string }
  | { to: "popup"; popup: string }
  | { to: "text_popup"; text: string }
);

export interface LegalSettings {
  lock?: boolean;
  links?: LegalLink[];
  link_colour?: FunnelColour;
  decoration?: "none";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasText(value: unknown, limit: number): value is string {
  return typeof value === "string" && value.trim() !== "" && [...value].length <= limit;
}

export function isLegalWebUrl(value: unknown, safeHref: RegExp): value is string {
  // K6b-31 also allows HTTP. Apply linked-words.ts:3's host and control-character
  // checks to either scheme, keeping the author's original address for navigation.
  return hasText(value, 500) && /^https?:\/\//i.test(value) && safeHref.test(value)
    && isSafeLinkUrl(value.replace(/^http:/i, "https:"));
}

// A legal note whose copy holds tags (rich text saved by the older editor) is drawn as the safe inline html
// lib/inline-sanitizer.ts allows; plain copy keeps today's text drawing.
export function hasLegalMarkup(raw: unknown): raw is string {
  return typeof raw === "string" && /<\/?[a-z][^<>]*>/i.test(raw);
}

export interface LegalTextMatch { segment: number; start: number; link: number }

// The first place each linked phrase appears inside one text run, in reading order (l2/shared/linked-words.ts
// splitLinked rules: first occurrences sorted, a tie keeps the authored order, overlaps lose). Runs inside an
// existing link are skipped, so linked words never nest.
export function matchLegalWords(segments: readonly { text: string; linked: boolean }[], labels: readonly string[]): LegalTextMatch[] {
  const offsets: number[] = [];
  let total = 0;
  for (const segment of segments) { offsets.push(total); total += segment.text.length; }
  const found = labels.map((label, link) => {
    for (const [segment, run] of segments.entries()) {
      const start = !label || run.linked ? -1 : run.text.indexOf(label);
      if (start >= 0) return { segment, start, link, at: offsets[segment]! + start, end: offsets[segment]! + start + label.length };
    }
    return null;
  }).filter(match => match !== null).sort((a, b) => a.at - b.at);
  const kept: LegalTextMatch[] = [];
  let cursor = 0;
  for (const match of found) {
    if (match.at < cursor) continue;
    kept.push({ segment: match.segment, start: match.start, link: match.link });
    cursor = match.end;
  }
  return kept;
}

function invalid(path: string, message: string) {
  return { path, code: "invalid_legal", message };
}

// Follow l2/tick-box.ts:25–63 for word matching, row limits, one destination and pop-up IDs.
function readLink(
  row: unknown, path: string, html: unknown, pageTypes: ReadonlySet<string>, safeHref: RegExp,
): LegalLink | ReturnType<typeof invalid> {
  if (!isRecord(row)) return invalid(path, "Choose words and a destination.");
  const { label, to } = row;
  if (!hasText(label, 80)) return invalid(path + ".label", "Enter 1 to 80 characters for the linked words.");
  if (typeof html !== "string" || !html.includes(label)) {
    return invalid(path + ".label", `The words "${label}" are not in the legal text.`);
  }
  const destinations = Object.keys(row).filter(key => key !== "label" && key !== "to");
  if (destinations.length !== 1) return invalid(path, "Choose exactly one destination for these words.");
  const field = destinations[0];
  switch (to) {
    case "site_page":
      if (field === "url") {
        if (!isLegalWebUrl(row.url, safeHref)) {
          return invalid(path + ".url", "Enter an HTTP or HTTPS web address of up to 500 characters.");
        }
        return { label, to, url: row.url };
      }
      if (field !== "page" || typeof row.page !== "string" || !pageTypes.has(row.page)) {
        return invalid(path + ".page", "Choose a site legal page.");
      }
      return { label, to, page: row.page };
    case "popup":
      if (field !== "popup" || typeof row.popup !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(row.popup)) {
        return invalid(path + ".popup", "Choose a pop-up section.");
      }
      return { label, to, popup: row.popup };
    case "text_popup":
      if (field !== "text" || !hasText(row.text, 2000)) {
        return invalid(path + ".text", "Enter 1 to 2,000 characters for the pop-up text.");
      }
      return { label, to, text: row.text };
    default:
      return invalid(path + ".to", "Choose where these words should open.");
  }
}

export function readLegal(
  value: unknown, node: Record<string, unknown>, pageTypes: ReadonlySet<string>, safeHref: RegExp,
): LegalSettings | ReturnType<typeof invalid> {
  if (!isRecord(value)) return invalid("", "Choose settings for the legal links.");
  const unknownKey = Object.keys(value).find(key => key !== "lock" && key !== "links" && key !== "link_colour" && key !== "decoration");
  if (unknownKey !== undefined) return invalid(unknownKey, "Unknown legal link setting.");

  if (node.type === "TextBlock" && (!isRecord(node.props) || node.props.role !== "legal")) {
    return invalid("", "Legal links belong to text with the Legal role.");
  }
  const settings: LegalSettings = {};
  if ("lock" in value) {
    if (typeof value.lock !== "boolean") return invalid("lock", "Choose whether to show the lock.");
    settings.lock = value.lock;
  }
  if ("decoration" in value) {
    if (value.decoration !== "none") return invalid("decoration", "Choose Underlined or None for link decoration.");
    settings.decoration = "none";
  }
  if ("link_colour" in value) {
    if (!isFunnelColour(value.link_colour)) return invalid("link_colour", "Choose a theme colour for the links.");
    settings.link_colour = value.link_colour;
  }
  if ("links" in value) {
    if (!Array.isArray(value.links) || value.links.length < 1 || value.links.length > 10) {
      return invalid("links", "Choose 1 to 10 links.");
    }
    const html = isRecord(node.props) ? (node.type === "TextBlock" ? node.props.text : node.props.html) : undefined;
    settings.links = [];
    for (const [index, row] of value.links.entries()) {
      const link = readLink(row, `links[${index}]`, html, pageTypes, safeHref);
      if ("code" in link) return link;
      settings.links.push(link);
    }
  }
  return settings;
}
