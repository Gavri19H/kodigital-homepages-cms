import { LG_DYN_PACKS } from "../dynamic/packs.generated";
import { exactThemeCss } from "../dynamic/exact-style/css";
import { targets } from "../dynamic/exact-style/targets/screen-theme";

// The frame composer receives finished section HTML, not the private editor
// records. Only inspect the compiler's known rules. Never copy selectors or
// arbitrary declarations out of that HTML. Studio units carry these rules into Play
// even before a complete frame is available.
const roles = ["page", "column", "content", "card", "pinned", "background", "header", "progress", "footer", "trustLogo"];
function selectors(theme: boolean) {
  const all = theme ? { ...targets["theme-frame"], ...targets["theme-header"], ...targets["theme-progress"] } : targets["screen-settings"]!;
  return Object.fromEntries(roles.map(role => [role, all[role]!.selector]));
}
export const screenSelectors = selectors(false);
export const themeSelectors = selectors(true);

export function frameLayout(sheet: string, selectors: Record<string, string>, marker?: string): string {
  const owner = marker ? "lg-section" : "lg-theme";
  const offset = sheet.indexOf("@layer " + owner + "{");
  if (offset < 0 || (marker && !/^[a-z0-9]+-[a-z0-9]+$/.test(marker))) return "";
  const scope = marker ? '[data-lg-exact-screen="' + marker + '"]' : ":is(#lg-funnel-root,.lg-preview)";
  const select = (role: string) => selectors[role]!.replaceAll("&", scope);
  const root = select("page");
  const main = select("content");
  const card = select("card");
  const column = select("column");
  const pin = ":is(" + select("pinned") + ")";
  const section = main + ">[data-lg-section]:not([hidden])";
  const slot = root + ">.lg-frame-slot";
  let css = "", sizes = "";
  function rule(selector: string, values: string) {
    css += selector + "{" + values.replaceAll(";", "!important;") + "}";
  }
  const [base = "", wide = ""] = sheet.slice(offset).split("@media(min-width:640px){");
  function properties(role: string, source = base) {
    return source.split(select(role) + "{")[1]?.split("}")[0] ?? "";
  }

  // A percentage of an auto-height slot otherwise computes to zero.
  // These are page-level boxes. Use the visible viewport as the reference,
  // leaving minimum heights free to grow when a screen is long.
  function relativeSize(role: string, props: string[], unit: "dvh" | "cqi") {
    const normal = properties(role), desktop = properties(role, wide);
    for (const prop of props) {
      const dimension = new RegExp("(?:^|;)" + prop + ":([0-9.]+)(%|px)!important;");
      const a = dimension.exec(normal), b = dimension.exec(desktop);
      if (a?.[2] !== "%" && b?.[2] !== "%") continue;
      const size = (match: RegExpExecArray) => select(role) + "{" + prop + ":" +
        Number(match[1]) + (match[2] === "%" ? unit : "px") + "!important;box-sizing:border-box!important}";
      if (a?.[2] === "%") sizes += size(a);
      if (b) sizes += "@media(min-width:640px){" + size(b) + "}";
    }
  }
  for (const role of ["page", "column", "content"]) relativeSize(role, ["height", "min-height", "max-height"], "dvh");
  const col = properties("column"), content = properties("content"), pageCard = properties("card");
  if (/width:/.test(col)) rule(slot + ">.lg-content", "max-width:none;");
  else if (/width:/.test(properties("column", wide))) {
    css += "@media(min-width:640px){";
    rule(slot + ">.lg-content", "max-width:none;");
    css += "}";
  }

  // A single authored inset replaces the default stack of frame offset,
  // main padding and card padding. Other explicit insets always win.
  const spacing = col + content;
  if (/padding(?:-top)?:|margin-top:/.test(spacing + pageCard) || /height:/.test(col)) {
    rule(column, "margin-top:0;");
    rule(main, "padding-top:0;");
    rule(card, "margin-top:0;padding-top:0;");
    const empty = ":is(.lg-headline,.lg-subheadline):empty";
    rule(card + ">" + empty, "display:none;");
    rule(card + ">:nth-child(1 of :not(" + empty + ",[hidden],style,script)):not([data-lg-part-space])", "margin-top:0;");
  }
  for (const side of ["left", "right"]) {
    if (new RegExp("padding(?:-" + side + ")?:").test(spacing)) {
      rule(main, "padding-" + side + ":0;");
      rule(card, "margin-" + side + ":0;padding-" + side + ":0;");
    }
  }
  if (/gap:/.test(spacing + pageCard)) {
    rule(main + "," + section + "," + card, "gap:inherit;");
    rule(card, "display:flex;flex-direction:column;");
    rule(card + ">:not([data-lg-part-space])", "margin-block:0;");
  }
  if (properties("page").includes("background-color:")) {
    rule(root + ">.lg-frame-background", "background:transparent;");
  }
  if ((properties("page") + properties("background")).includes("background-color:")) {
    rule(root + ">.lg-frame-background::after," + root + " .lg-frame-bg-img", "display:none;");
  }
  const header = select("header");
  if (properties("header").includes("background-color:")) {
    rule(header + " :is(.lg-header,.lg-frame-header-extras)", "background:transparent;");
  }
  if (/height:/.test(properties("header"))) {
    rule(header, "align-content:center;box-sizing:border-box;");
    rule(header + ">.lg-header", "padding-block:0;min-height:0;box-sizing:border-box;");
  }
  if (/height:/.test(properties("progress"))) {
    rule(select("progress"), "margin-top:0;padding-block:0;align-content:center;flex-shrink:0;box-sizing:border-box;");
  }
  // Let the requested aspect ratio determine height beyond the strip's
  // preset cap. An explicit max-height still wins over the layout layer.
  if (properties("trustLogo").includes("aspect-ratio:")) {
    rule(select("trustLogo"), "max-height:none;");
  }
  if (properties("footer").includes("background-color:")) {
    rule(select("footer") + " .lg-footerbar", "background:transparent;");
  }
  const pinned = properties("pinned");
  if (pinned || properties("pinned", wide)) {
    rule(pin, "box-sizing:border-box;margin-inline:auto;");
    rule(pin + ">.lg-continue", "margin-block:0;");
    // Changing just the area colour or size must leave an already
    // pinned Continue at the bottom, even without a new position choice.
    const placed = pinned.includes("position:");
    const area = placed ? pin : pin + ":has(>[data-lg-pin=bottom])";
    if (!placed) rule(area, "position:fixed;inset:auto 0 0;z-index:10;");
    rule(area, "--lg-area-position:1;");
    rule(area + ">[data-lg-pin]", "position:static;inset:auto;max-width:100%;width:100%;");
    if (placed) rule(card + "[data-lg-vertical=center]::after", "height:0;");
    if (pinned.includes("position:sticky") && pinned.includes("bottom:")) {
      // Let the footer take its natural place after long content and
      // reach the viewport edge even when the screen has just one part.
      rule(slot + "," + main + "," + section, "display:flex;flex-direction:column;");
      rule(main + "," + section, "flex-grow:1;width:100%;box-sizing:border-box;");
      rule(column, "min-height:100dvh;margin-top:0;");
      rule(main, "padding-bottom:0;");
      rule(card + ":has(>.lg-pinned-area,>[data-lg-stick],>[data-lg-stick-active=bottom],>.lg-stack>.lg-continue,>.lg-el>[data-lg-pin])", "display:flex;flex-direction:column;flex-grow:1;");
      // A sticky footer spans the column, even when the text above it
      // is inset. Centre it on that column instead of the padded content.
      rule(column, "container-type:inline-size;");
      rule(pin, "margin-top:auto;flex-shrink:0;width:100cqi;align-self:center;margin-inline:0;");
      relativeSize("pinned", ["width", "min-width", "max-width"], "cqi");
    }
  }
  // Important layer precedence keeps every authored part, section and
  // theme value above the frame's layout defaults, including individual edges.
  return (css || sizes) ? "@layer lg-part,lg-section,lg-theme,lg-layout;" +
    (css ? "@layer lg-layout{" + css + "}" : "") +
    (sizes ? "@layer " + owner + ".viewport{" + sizes + "}" : "") : "";
}

// Classic pages and unframed Studio previews need only the authored
// overrides and their layout rules, without any dynamic theme defaults.
export function exactFrameCss(value: unknown): string {
  const sheet = exactThemeCss(value);
  return sheet + frameLayout(sheet, themeSelectors);
}

export function screenLayoutCss(html: string): string {
  if (!html.includes("@layer lg-")) return "";
  const rules = new Set<string>();
  // A typed CSS property can contain angle brackets in its syntax string.
  // Stop at this sheet's own closing tag and verify the adjacent card.
  for (const match of html.matchAll(/<style>(@layer [\s\S]*?)<\/style>/g)) {
    const card = html.slice(match.index + match[0].length).match(/^<div class="lg-question-card" data-lg-exact-screen="([a-z0-9-]+)"/);
    if (!card) continue;
    const css = frameLayout(match[1]!, screenSelectors, card[1]);
    if (css) rules.add(css);
  }
  return [...rules].join("");
}

export function screenLayoutStyle(html: string, themePinned = false, dynamicPage = true): string {
  if (!themePinned && !html.includes("@layer lg-")) return "";
  const css = screenLayoutCss(html);
  const prepare = themePinned || css.includes("--lg-area-position:") || /<[a-z]+ [^<>]* data-lg-exact="[a-z0-9]+-[a-z0-9]+"[^<>]* data-lg-exact-cover="(?:paint|box)"[ >]/.test(html);
  // The helper only coordinates the dynamic stick and scratch packs.
  // Classic pages draw their pinned area with the layout sheet alone.
  const pack = dynamicPage && prepare && LG_DYN_PACKS["l3-exact-frame"];
  return (css ? "<style>" + css + "</style>" : "") +
    (pack ? '<script defer src="/lg/runtime/dyn/' + pack.file + '"></script>' : "");
}

// A Continue can be pinned on its own, with no group or below-unit slot.
// Give only that case an independent area. The wrapper has no component
// identity, so it cannot claim an action or add a second Continue.
export function pinnedAreas(html: string, selector: string, theme = false): string {
  if (!html.includes(' data-lg-pin="bottom"') || (!theme && !html.includes(' data-lg-exact-screen="'))) return html;
  return html.replace(/<button [^<>]* data-lg-pin="bottom"[^<>]*>[\s\S]*?<\/button>/g, (button, offset: number) => {
    const start = html.lastIndexOf('<div class="lg-question-card"', offset);
    if (start < 0) return button;
    const before = html.slice(start, offset);
    const marker = /^<div class="lg-question-card" data-lg-exact-screen="([a-z0-9]+-[a-z0-9]+)"/.exec(before);
    if (before.includes("</section>")) return button;
    if (!theme) {
      if (!marker) return button;
      const scope = '[data-lg-exact-screen="' + marker[1] + '"]';
      if (!html.includes(selector.replaceAll("&", scope) + "{")) return button;
    }
    // Existing placement wrappers, nested groups and below-unit slots
    // already provide the area. Leave those structures intact.
    let depth = 0;
    for (const tag of before.matchAll(/<\/?div\b/g)) depth += tag[0] === "<div" ? 1 : -1;
    return depth === 1 ? '<div class="lg-pinned-area">' + button + "</div>" : button;
  });
}
