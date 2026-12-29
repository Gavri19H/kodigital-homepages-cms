import type { Context } from "hono";
import { LEGAL_PAGE_TYPES } from "../../../../admin/pages-crud-handlers";
import type { Env } from "../../../../env";
import { resolvePickedLegalPageLinks } from "../../../../leadgen/branding";
import type { PublicSiteVariables } from "../../../middleware";
import { SAFE_HREF_RE } from "../../designs/frames";
import { funnelColourCss } from "../../designs/colour";
import { escapeHtml } from "../../../../editor/sanitize";
import { sanitizeFrameInlineHtml } from "../../../../lib/inline-sanitizer";
import { isSafeLinkUrl, splitLinked } from "../l2/shared/linked-words";
import type { Looks } from "../../look/shape";
import { registerDynOptionGroup, registerDynPublicRoute } from "../registry";
import { hasLegalMarkup, matchLegalWords, readLegal, type LegalLink } from "./model";

type PublicRouteContext = Context<{ Bindings: Env; Variables: PublicSiteVariables }>;

function settings(value: unknown, node: Record<string, unknown>) {
  return readLegal(value, node, LEGAL_PAGE_TYPES, SAFE_HREF_RE);
}

/** Link colour and Link decoration can be stored as the look of the note's links instead (look role "link"). */
const linkLook = (node: Record<string, unknown>) => (node.look as Looks | undefined)?.link ?? {};
/** The settings the note is drawn with: a look without a line brings the old setting's keyboard outline too. */
function drawnSettings(value: unknown, node: Record<string, unknown>) {
  const result = settings(value, node);
  return "code" in result || linkLook(node)["text.decoration"] !== "none" ? result : { ...result, decoration: "none" as const };
}

function legalRaw(node: Record<string, unknown>): unknown {
  const props = (node.props ?? {}) as { text?: unknown; html?: unknown };
  return node.type === "TextBlock" ? props.text : props.html;
}

// The note's inner markup between its own opening tag and closing </div> (renderLegalNote).
function noteInner(html: string): { start: number; end: number } | null {
  const start = html.indexOf(">") + 1, end = html.lastIndexOf("</div>");
  return start > 0 && end >= start ? { start, end } : null;
}

const disclosureMarkup = (words: string, text: string) =>
  `<details class="lg-disclosure-wrap" data-lg-legal-preview><summary class="lg-legal-link lg-disclosure">${words}</summary>` +
  `<div class="lg-disclosure-panel">${escapeHtml(text)}</div></details>`;

// Rich legal copy (already the sanitized inline html): wrap each text pop-up's words in its disclosure, matching
// words only inside text runs and outside the copy's own links, as the visitor pack does on the same markup.
function richPreview(inner: string, links: readonly LegalLink[]): string {
  const tokens = inner.split(/(<[^>]*>)/);
  const segments: { text: string; linked: boolean; token: number }[] = [];
  let depth = 0;
  tokens.forEach((token, index) => {
    if (index % 2 === 1) {
      if (/^<a[\s>]/i.test(token)) depth++;
      else if (/^<\/a\s*>/i.test(token)) depth = Math.max(0, depth - 1);
    } else if (token) segments.push({ text: token, linked: depth > 0, token: index });
  });
  const matches = matchLegalWords(segments, links.map(link => sanitizeFrameInlineHtml(link.label)));
  for (const match of [...matches].reverse()) {
    const link = links[match.link]!;
    if (link.to !== "text_popup") continue;
    const segment = segments[match.segment]!;
    const words = sanitizeFrameInlineHtml(link.label);
    const text = tokens[segment.token]!;
    tokens[segment.token] = text.slice(0, match.start) + disclosureMarkup(words, link.text) + text.slice(match.start + words.length);
  }
  // The HTML parser closes an open <p> at <details>, which would split the paragraph on the canvas. A paragraph that
  // holds a disclosure is drawn as a block with a paragraph's own margins instead (same look, valid markup); the
  // visitor pack inserts its disclosures into the real <p> through the DOM, where nesting is allowed.
  let open = -1, holds = false;
  tokens.forEach((token, index) => {
    if (index % 2 === 0) { if (open >= 0 && token.includes("data-lg-legal-preview")) holds = true; return; }
    if (/^<p>$/i.test(token)) { open = index; holds = false; }
    else if (/^<\/p>$/i.test(token)) {
      if (open >= 0 && holds) { tokens[open] = '<div data-lg-legal-p style="margin:1em 0">'; tokens[index] = "</div>"; }
      open = -1;
    }
  });
  return tokens.join("");
}

export function register(): void {
  registerDynOptionGroup({
    lane: "legal", key: "legal", forTypes: ["LegalNote"], packs: ["legal"], lookRole: "link",
    validate(value, node) {
      const result = settings(value, node);
      return "code" in result ? [result] : [];
    },
    // Rich copy saved by the older editor is drawn as the safe inline html (bold, italic, links, lists, paragraphs),
    // never as literal tags. Plain copy keeps today's escaped text byte for byte.
    markup(value, node, html) {
      const raw = legalRaw(node);
      const result = drawnSettings(value, node);
      if ("code" in result) return html;
      // Legal notes can have inline links, linked words from an older TextBlock,
      // or disclosures. The script-free canvas does not load the links pack.
      if (result.link_colour || result.decoration) {
        const links = " :is(a,.lg-legal-link,[data-l2-link])";
        const plain = ".lg-legal[data-legal-decoration=none]" + links;
        html += "<style>.lg-legal[data-legal-link-colour]" + links + "{color:var(--lg-legal-link-colour)}" +
          plain + "{text-decoration:none}" + plain + ":focus-visible{outline:2px solid currentColor;outline-offset:2px}</style>";
      }
      if (result.lock) {
        const inner = noteInner(html);
        const lock = '<svg aria-hidden="true" width="1em" height="1em" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" style="vertical-align:-.1em;margin-inline-end:.35em"><rect x="3" y="7" width="10" height="8" rx="2"/><path d="M5 7V5a3 3 0 0 1 6 0v2M8 10v2"/></svg>';
        if (inner) {
          const body = node.type === "LegalNote" && hasLegalMarkup(raw) ? sanitizeFrameInlineHtml(raw) : html.slice(inner.start, inner.end);
          return html.slice(0, inner.start) + lock + body + html.slice(inner.end);
        }
      }
      if (node.type !== "LegalNote" || !hasLegalMarkup(raw)) return html;
      const inner = noteInner(html);
      if (!inner || html.slice(inner.start, inner.end) !== escapeHtml(raw)) return html;
      return html.slice(0, inner.start) + sanitizeFrameInlineHtml(raw) + html.slice(inner.end);
    },
    project(value, node) {
      const result = settings(value, node);
      return "code" in result ? undefined : result;
    },
    previewMarkup(value, node, html, preview) {
      const result = settings(value, node);
      if ("code" in result) return html;
      const styled = !preview?.runtime && !!(result.link_colour || result.decoration || Object.keys(linkLook(node)).length);
      const links = result.links ?? [];
      if (!styled && !links.some(link => link.to === "text_popup")) return html;
      const raw = legalRaw(node);
      if (typeof raw !== "string") return html;
      const inner = noteInner(html);
      if (!inner) return html;
      const { start, end } = inner;
      if (node.type === "LegalNote" && hasLegalMarkup(raw) && html.slice(start, end) === sanitizeFrameInlineHtml(raw)) {
        return html.slice(0, start) + richPreview(html.slice(start, end), links) + html.slice(end);
      }
      if (html.slice(start, end) !== escapeHtml(raw)) return html;
      const words = links.map(link => ({ words: link.label }));
      const legacy = (node.props as { dyn?: { linked_words?: { links?: { words: string }[] } } })?.dyn?.linked_words;
      if (styled && Array.isArray(legacy?.links)) {
        for (const row of legacy.links) if (typeof row?.words === "string") words.push({ words: row.words });
      }
      const marked = splitLinked(raw, words).map(part => {
        const text = escapeHtml(part.text);
        if (!part.link) return text;
        const link = links.find(row => row.label === part.text);
        if (link?.to === "text_popup") return disclosureMarkup(text, link.text);
        return styled ? '<span class="lg-legal-link" data-lg-legal-preview>' + text + "</span>" : text;
      }).join("");
      return html.slice(0, start) + marked + html.slice(end);
    },
    serverAttrs(value, node) {
      const result = drawnSettings(value, node);
      const attrs: Record<string, string> = {};
      if ("code" in result) return attrs;
      if (result.link_colour) attrs["data-legal-link-colour"] = result.link_colour;
      if (result.decoration) attrs["data-legal-decoration"] = result.decoration;
      if (result.link_colour) attrs.style = "--lg-legal-link-colour:" + funnelColourCss(result.link_colour, "inherit");
      if (result.links?.some(row => "url" in row)) {
        // frames.ts also imports the Worker registry. Send its canonical expression
        // with URL-bearing notes so the pack can run the same check in the browser.
        attrs["data-legal-href-pattern"] = SAFE_HREF_RE.source;
        attrs["data-legal-href-flags"] = SAFE_HREF_RE.flags;
      }
      return attrs;
    },
  });
  registerDynPublicRoute({
    lane: "legal", method: "GET", path: "legal/page",
    async handler(context) {
      // runtime-routes.ts:125 installs public/middleware.ts:106 on this mount.
      const c = context as typeof context & PublicRouteContext;
      const page = c.req.query("type");
      if (!page || !LEGAL_PAGE_TYPES.has(page)) return c.notFound();
      const siteId = c.get("siteContext").siteId;
      // branding.ts:314–323 resolves the footer's type-only pick on this site.
      const [match] = await resolvePickedLegalPageLinks(c.env.DB, siteId, [{ page_type: page, label: page }]);
      if (!match || !match.href.startsWith("/") || !isSafeLinkUrl(match.href)) return c.notFound();
      return c.redirect(match.href, 302);
    },
  });
}
