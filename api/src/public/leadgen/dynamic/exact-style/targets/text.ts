import { parseNumberTokens } from "../../l3/client/count-up-core";
import { SPAN_TOKEN_RE } from "../../shared/variables";
import { target, type Registration, type Target } from "./define";

// Only decorate escaped copy, never attributes, CSS, or the contents of
// graphics. The renderer can return a preview sheet beside the marked node.
function runs(html: string, transform: (text: string) => string) {
  return html.replace(/<(style|script|svg)\b[^>]*>[\s\S]*?<\/\1>|<[^>]*>|[^<]+/gi,
    part => part.startsWith("<") ? part : transform(part));
}

// Use the same signed and grouped quantities as Count up. Keep character
// references and saved answer codes intact for the browser and Values pack.
function numbers(text: string) {
  return text.replace(/&#(?:\d+|x[\da-f]+);|\{\{[^{}]*\}\}|[^&{]+|[&{]/gi, run => {
    if (run.startsWith("&") || run.startsWith("{")) return run;
    let result = "", start = 0;
    for (const token of parseNumberTokens(run)) {
      result += run.slice(start, token.start) + '<span data-lg-number>' + run.slice(token.start, token.end) + '</span>';
      start = token.end;
    }
    return result + run.slice(start);
  });
}

const filled = "[data-lg-var],[data-l1-chip],[data-l1-sample-chip]";
const variable = `:is(${filled},[data-lg-value]:not(:has(${filled})))`;
const emphasis = ":is(strong,b,mark,em,u,s,.lg-text-hl,.lg-text-strike):not(strong > u)";
const links = ":is(a,[data-l2-link],.lg-legal-link,[data-lg-clamp] button)";
const wrapValue = (text: string) => text.replace(SPAN_TOKEN_RE, '<span data-lg-value>$&</span>');

// Inline boxes need a formatting context for exact dimensions and vertical
// margins. Scope this to the selected run, including links added at hydration.
function inline(label: string, selector: string, wrap?: (text: string) => string): Target {
  return {
    ...target(label, selector, "text"),
    partMarkup: wrap && (html => runs(html, wrap)),
    rules: (_, selector) => selector + "{display:inline-block;max-width:100%;box-sizing:border-box}",
  };
}

function rich(label: string) {
  return {
    root: target(label, "&", "text"),
    emphasis: inline("Highlighted words", emphasis),
    link: inline("Links", links),
    value: inline("Numbers and values", `:is([data-lg-number],${variable})`, text => wrapValue(numbers(text))),
  };
}

function listMarkup(html: string) {
  // The plain Text editor stores one line per item. The structured list
  // already has a list and listitem elements, including its fallback tick.
  return html.replace(/(<p class="lg-text-body"[^>]*>)([\s\S]*?)(<\/p>)/,
    (_, open: string, text: string, close: string) => {
      const items = text.split(/\r?\n/);
      if (items.some(item => (item.match(/<[^/][^>]*>/g)?.length ?? 0) !== (item.match(/<\//g)?.length ?? 0))) return open + text + close;
      return open + '<span data-lg-list role="list" style="display:grid">' +
        items.map(item => '<span role="listitem">' + item + '</span>').join("") + '</span>' + close;
    });
}

const badgeLabels = ".lg-trustbar-text,.lg-badge-text,.lg-secure-badge-text";
const listCopy = ".lg-text-li > span:last-child";
const listLetters = ":where(.lg-text-li > span:last-child > strong)";
export const targets: Registration = {
  "part-headline": rich("Headline"),
  "part-subheadline": rich("Subheadline"),
  "part-text": {
    ...rich("Text"),
    eyebrow: target("Kicker", "&.lg-category", "text"),
    body: target("Body", "&.lg-text-body", "text"),
    list: { ...target("List", "&.lg-text-list,& :is([data-lg-list],ol,ul)"), partMarkup: listMarkup },
    item: { ...target("List item", ":is([role=listitem],li)", "text"), partMarkup: listMarkup },
    quote: inline("Quote", ":is(q,blockquote,[data-lg-quote])", text =>
      text.replace(/“[^”]+”|«[^»]+»|&quot;.+?&quot;/gu, '<span data-lg-quote>$&</span>')),
    number: inline("Numbers", "[data-lg-number]", numbers),
    value: inline("Answer values", variable, wrapValue),
  },
  "part-legal": rich("Legal line"),
  "part-highlight": {
    root: target("Whole part", "&", "group", ":where(figure,strong,small,[data-hl-tile-value],[data-hl-tile-label])"),
    panel: target("Panel", "figure", "group", ":where(strong,small)"),
    number: inline("Number", "figure > strong"),
    label: target("Label", "figcaption > div", "text"),
    small: inline("Small line", "figcaption > small"),
    tiles: target("Tiles", "[data-hl-tile-row]", "group", ":where([data-hl-tile-value],[data-hl-tile-label])"),
    tile: target("Tile", "[data-hl-tile]", "group", ":where([data-hl-tile-value],[data-hl-tile-label])"),
    tileLabel: target("Tile label", "[data-hl-tile-label]", "text"),
    tileNumber: inline("Tile value", "[data-hl-tile-value]"),
  },
  "part-iconlist": {
    root: target("List", "&", "group", listLetters),
    item: target("Item", ".lg-text-li", "group", ":where(span:last-child > strong)"),
    icon: {
      ...target("Icon", "& .lg-text-li > :first-child,& .lg-text-li::before", "illustration"),
      // A native icon has its own stroke and dimensions. Only replace
      // the channel actually edited, including when returning to a preset.
      rules: (scope, _, values) => {
        const ink = values.colour ? "stroke:currentColor!important;" : "";
        const size = values.size !== undefined ? "width:1em;height:1em" : "";
        return ink || size ? scope + " .lg-text-li > svg:first-child{" + ink + size + "}" : "";
      },
    },
    label: inline("Title", `:is(${listCopy} > strong,${listCopy}:not(:has(> strong)))`),
    line: inline("Small line", listCopy + " > br + span"),
  },
  "part-trust": {
    root: target("Whole part", "&", "group", `:where(${badgeLabels},.lg-trust-logo-title)`),
    icon: target("Badge icon", ":is(.lg-trustbar-icon,.lg-badge-icon,.lg-secure-badge-icon)", "text"),
    label: inline("Badge text", `:is(${badgeLabels})`),
    title: target("Logo title", ".lg-trust-logo-title", "text"),
    logo: target("Logo", ".lg-logo-strip-img", "picture"),
  },
  "part-divider": {
    root: target("Divider"),
    rule: target("Line", "& > span:not(.lg-divider-row),& .lg-divider-stroke", "box"),
    word: target("Word", "& .lg-divider-word,&[data-lg-divider-word]:not(:has(.lg-divider-word))::before", "text"),
  },
};
