import { inPlainMediaScope } from "../../../../templates/responsive-img";
import { LG_DYN_PACKS } from "../../packs.generated";
import { target, type Registration, type Target } from "./define";

const text = (label: string, selector: string) => target(label, selector, "text");
const box = (label: string, selector: string) => target(label, selector, "box");
const picture = (label: string, selector: string) => target(label, selector, "picture");
const line = (label: string, selector: string) => target(label, selector, "line");
const area = (label: string, selector: string) => target(label, selector, "area");
const point = (label: string, selector: string) => target(label, selector, "point");
const glyph = (label: string, selector: string) => target(label, selector, "glyph");

// Exact styles live only in the server markup. Request the optional drawer
// hooks only for roles that need them. A single part can use several roles.
function chartRole(role: Target, attribute?: string): Target {
  return { ...role, partMarkup(html, marker) {
    const scope = 'data-lg-exact="' + marker + '"';
    if (!html.includes(scope) || !html.includes('data-lg-dyn="Visual"')) return html;
    if (attribute) html = html.replace(scope, scope + " " + attribute);
    if (html.includes(" data-lg-exact-chart")) return html;
    const pack = LG_DYN_PACKS["l6-exact"]!;
    const script = inPlainMediaScope()
      ? '<script data-lg-dyn-pack="l6-exact">' + pack.js.replace(/<\/script/gi, "<\\/script") + "</script>"
      : '<script defer src="/lg/runtime/dyn/' + pack.file + '"></script>';
    return html.replace(scope, scope + " data-lg-exact-chart").replace(/<div class="lg-dyn-visual [^>]+>/, tag => tag + script);
  } };
}

const visual = {
  root: target("Chart"),
  count: text("Counter", "[data-lg-dyn-count]"),
  message: text("Message", "[data-lg-dyn-message]"),
};
const plot = "[data-lg-dyn-plot] > ";
const scale = (part: string) => "[data-lg-dyn-scale-" + part + "]";
const loadingStep = "[data-lg-loading-steps] [role=progressbar]";
const current = "[data-lg-inpage-progress] li[aria-current=step]";
const done = "[data-lg-inpage-progress] li:has(~ [aria-current=step])";
const connector = " > span[aria-hidden]:not([data-lg-inpage-marker])";
const marker = " > [data-lg-inpage-marker]";
const stageTab = ".lg-plan-tabs > [role=tab]";
const stageDot = ".lg-plan-tabs[data-lg-plan-tabs-look=dots] > [role=tab]";

// The Studio layout painter draws navigation directly in the editable frame.
// Scope each deck to its own controls, including the optional loop wrapper.
const nav = ":is([data-lg-slide-nav],[data-studio-layout-slide-nav])";
const deck = (selector: string) => "& > " + selector + ",& > [data-lg-story-loop-deck] > " + selector;
const tab = ":is([data-lg-slide-nav=tabs],[data-studio-layout-slide-nav=tabs]) > button";
const dot = "[data-lg-slide-dot]";
const studioDot = ":is([data-studio-layout-slide-nav=dots],[data-studio-layout-slide-nav=dashes]) > button";
const slides = {
  strip: target("Navigation", deck(nav)),
  tab: text("Tab", deck(tab)),
  selectedTab: text("Active tab", deck(tab + ":is([aria-selected=true],[aria-current=true])")),
  arrow: text("Arrow button", deck(":is([data-lg-slide-nav=arrows],[data-studio-layout-slide-nav=arrows]) > button")),
  dots: box("Dot", deck(nav + " > " + dot + "::after") + "," + deck(studioDot)),
  activeDot: box("Active dot", deck(nav + " > " + dot + ":is([aria-current=true],[data-lg-slide-filled])::after") + "," +
    deck(studioDot + ":is([aria-current=true],[data-studio-filled=true])")),
  track: target("Slide track", deck(":is([data-lg-slide-track],[data-lg-marquee])")),
  slide: target("Slide", deck(":is([data-lg-slide-track],[data-lg-marquee]) > *") + ",& > [data-studio-layout-slide]"),
};
const rankedRowSelector = ":is([data-lg-rank],[data-lg-rank-bar],[data-studio-rank])";
const copy = ":is([data-component-type=TextBlock],[data-lg-vtext])";
const ranked = {
  ...slides,
  rankRow: target("Ranked row", rankedRowSelector),
  rankLabel: text("Row label", "& " + rankedRowSelector + copy + ",& " + rankedRowSelector + " " + copy),
  rankValue: text("Row value", rankedRowSelector + " :is([data-lg-var],[data-l1-chip],[data-l1-sample-chip])"),
  rankFill: box("Row fill", "[data-lg-rank-bar]::before"),
};
const stars = {
  stars: target("Star row", ":is([data-lg-rating-stars],[data-lg-rating-badge-stars])"),
  star: text("Star", "[data-lg-rating-star]"),
  starIcon: target("Star icon", ":is([data-lg-rating-star] > svg,svg[data-lg-rating-star])", "icon"),
  starFill: box("Star fill", "span[data-lg-rating-star] > span"),
  avatar: target("Avatar", "[data-lg-rating-avatar]", "illustration"),
  portrait: picture("Photo", "[data-lg-rating-avatar] img"),
};

const card = ":is([data-l9-plan],[data-l9-preview-plan])";
const picked = card + ":is([aria-checked=true],[aria-selected=true],[data-picked])";
const plans = {
  root: target("Plans"),
  list: target("Plan list", ":is(.l9-plans,[data-l9-preview-part=plans])"),
  card: target("Plan", card),
  chosen: target("Selected plan", picked),
  panel: target("Plan details", ".l9-panel"),
  heading: text("Heading", "[data-l9-heading]"),
  name: text("Plan name", ":is([data-l9-name],[data-l9-preview-plan] > span > b,[data-l9-plan][role=tab])"),
  price: text("Price", "[data-l9-price]"),
  daily: text("Unit price", "[data-l9-unit] > b"),
  oldPrice: text("Old price", ":is([data-l9-crossed],[data-l9-preview-plan] s)"),
  unit: text("Price unit", "[data-l9-unit] > small"),
  cents: text("Cents", ".l9-cents"),
  badge: text("Badge", "[data-l9-badge]"),
  ribbon: text("Ribbon", "[data-l9-popular]"),
  note: text("Plan note", "[data-l9-note]"),
  renewal: text("Renewal", ":is([data-l9-renewal],[data-l9-preview-renewal])"),
  radio: box("Choice circle", ".l9-dot"),
  selectedRadio: box("Selected circle", picked + " .l9-dot"),
  image: picture("Plan picture", ":is(.l9-row,[data-l9-preview-plan]) img"),
};
const payment = {
  ...plans,
  root: target("Checkout"),
  summary: target("Summary", ":is([data-l9-summary],[data-l9-preview-part=summary])"),
  item: target("Price line", ":is([data-l9-line],[data-l9-daily],.l9-preview-pair)"),
  itemLabel: text("Item label", ":is([data-l9-label],.l9-preview-pair > :first-child)"),
  amount: text("Amount", ":is([data-l9-amount],.l9-preview-pair > :last-child)"),
  discount: text("Discount", ":is([data-l9-discount] [data-l9-amount],[data-l9-save])"),
  total: target("Total", ":is([data-l9-total],.lg-dyn-pay-total,[data-l9-preview-part=summary] .l9-preview-pair:last-child)"),
  payment: target("Payment area", ":is([data-l9-pay],[data-l9-preview-part=payment])"),
  method: target("Payment method", ".lg-dyn-pay-method"),
  selectedMethod: target("Selected method", ".lg-dyn-pay-method:has(input:checked)"),
  pay: target("Pay button", ".lg-dyn-pay-submit"),
  secure: text("Security line", "[data-l9-secure]"),
  guarantee: text("Guarantee", ":is([data-l9-guarantee],[data-l9-preview-part=guarantee])"),
  terms: text("Terms", ".lg-dyn-pay-legal"),
  status: text("Payment status", ".lg-dyn-pay-status"),
  error: text("Error message", ".lg-dyn-pay-error"),
  retry: target("Retry button", ".lg-dyn-pay-retry"),
};
const pair = ":is([data-lg-compare],[data-p06-compare-preview])";
const labels = "[data-lg-compare-label]";
const rows = "[data-lg-compare-rows] > li";
const table = ".lg-dyn-table ";
const step = "[data-l9-steps] > li";

export const targets: Registration = {
  "part-loading-steps": {
    root: target("Loader"),
    list: target("Step list", "[data-lg-loading-steps]"),
    step: target("Step", loadingStep),
    label: text("Step label", "[data-lg-step-label]"),
    icon: text("Step icon", "[data-lg-step-icon]"),
    status: text("Progress value", "[data-lg-step-status]"),
    complete: text("Completed value", loadingStep + '[aria-valuenow="100"] [data-lg-step-status]'),
    message: text("Message", "[data-lg-step-message]"),
    track: box("Track", "[data-lg-step-track]"),
    fill: box("Fill", "[data-lg-step-track] > span"),
  },
  "part-ring-loader": {
    ...visual,
    root: target("Loader"),
    circle: { ...box("Ring", ".lg-dyn-visual > svg"), partMarkup: html => html.replace("min-height:220px", "min-height:0") },
    track: line("Track", ".lg-dyn-visual > svg > :first-child"),
    arc: chartRole(target("Ring fill", ".lg-dyn-visual > svg > :nth-child(2)", "progress")),
    dot: point("Dot", "[data-lg-ring-dot]"),
    word: text("Centre label", "[data-lg-ring-word]"),
    caption: text("Caption", "[data-lg-ring-caption]"),
    icon: text("Centre icon", "span[data-lg-ring-icon]"),
    picture: picture("Centre picture", "img[data-lg-ring-icon]"),
    tick: target("Tick", "[data-lg-ring-tick]"),
  },
  "part-line-chart": {
    ...visual,
    plot: chartRole(box("Plot", "[data-lg-line-frame]"), "data-lg-exact-plot"),
    line: chartRole(target("Line", plot + "path[fill=none]", "progress")),
    grid: line("Grid lines", plot + "line[vector-effect]"),
    goal: line("Goal line", plot + "line:not([vector-effect])"),
    area: area("Area fill", plot + "path[clip-path]"),
    dot: point("Point", plot + "circle"),
    firstDot: point("First point", plot + "circle:first-of-type"),
    lastDot: point("Last point", plot + "circle:last-of-type"),
    moving: point("Moving dot", "[data-lg-dyn-line-dot]"),
    halo: point("Dot glow", "circle:has(+ [data-lg-dyn-line-dot])"),
    axis: chartRole(glyph("Bottom labels", "[data-lg-line-axis]")),
    points: chartRole(glyph("Point labels", "[data-lg-line-value]")),
    side: glyph("Side label", "[data-lg-dyn-line-side-label]"),
    bubble: target("Point bubble", "[data-lg-dyn-line-point-bubble] > :is(rect,path)", "rect"),
    band: target("Zone fill", "[data-lg-dyn-line-zone] > rect", "rect"),
    edge: line("Zone line", "[data-lg-dyn-line-zone] > line"),
    zone: glyph("Zone label", "[data-lg-dyn-line-zone] text"),
    callout: text("Callout", "[data-lg-dyn-line-callout]"),
    running: text("Running value", "[data-lg-dyn-line-running]"),
    note: text("Chart note", "[data-lg-dyn-line-note]"),
  },
  "part-bars-chart": {
    ...visual,
    chart: target("Plot", "[data-lg-dyn-bars]"),
    item: target("Bar row", "[data-lg-dyn-bars] > div"),
    name: chartRole(text("Bar label", "[data-lg-bar-label]")),
    value: chartRole(text("Bar value", "[data-lg-bar-tip]")),
    tick: text("Tick", "[data-lg-dyn-bar-tick]"),
    icon: target("Bar icon", "[data-lg-dyn-bar-icon]"),
    symbol: target("Icon shape", "[data-lg-dyn-bar-icon] > svg", "icon"),
    track: chartRole(box("Track", "[data-lg-bar-track]")),
    fill: chartRole(box("Bar fill", "[data-lg-bar-track] > :first-child")),
  },
  "part-cycle": {
    ...visual,
    chart: chartRole(box("Diagram", "[data-lg-cycle]"), "data-lg-exact-cycle"),
    middle: chartRole(text("Middle word", "[data-lg-cycle-middle]")),
    word: chartRole(text("Word", "[data-lg-cycle-word]")),
    lit: chartRole(text("Lit word", "[data-lg-cycle-word][data-lg-lit]")),
    arrow: chartRole(line("Line", "[data-lg-cycle] > svg > path")),
    head: chartRole(area("Arrowhead", "[data-lg-cycle] marker polygon")),
  },
  "part-scale": {
    ...visual,
    chart: target("Scale", scale("chart")),
    title: text("Title", scale("title")),
    mark: text("Reference mark", scale("reference-mark")),
    pill: text("Marker label", scale("pill")),
    track: box("Track", scale("bar")),
    block: box("Zone block", scale("block")),
    activeBlock: chartRole(box("Active block", scale("block") + "[data-lg-active]")),
    remainder: box("Remaining track", scale("remainder")),
    grid: box("Grid lines", scale("grid") + " > span"),
    marker: box("Marker", scale("marker")),
    tick: text("Boundary labels", scale("ticks") + " > span"),
    zone: chartRole(text("Zone names", scale("zone")), "data-lg-exact-zones"),
    selected: chartRole(text("Active zone", scale("zone") + "[data-lg-active]")),
    zoneMessage: text("Zone message", scale("zone-message")),
    zoneHeading: text("Message heading", scale("zone-message") + " strong"),
  },
  "part-rating": {
    root: target("Rating", ".lg-dyn-rating"),
    ...stars,
    score: text("Score", "[data-lg-rating-score]"),
    caption: text("Caption", "[data-lg-rating-line]"),
    badge: target("Store badge", "[data-lg-rating-store]"),
    badgeName: text("Store name", "[data-lg-rating-store] strong:not([data-lg-rating-badge-score])"),
    badgeScore: text("Store score", "[data-lg-rating-badge-score]"),
    badgeIcon: target("Store icon", "[data-lg-rating-store] > span:first-child svg", "icon"),
    laurel: text("Badge text", "[data-lg-rating-laurel-text]"),
    leaves: area("Laurel leaves", "[data-lg-rating-laurel] > svg > path:last-child"),
    branch: line("Laurel stem", "[data-lg-rating-laurel] > svg > path:first-child"),
  },
  "part-reviews": {
    root: target("Reviews"),
    review: target("Review card", "[data-lg-review-card]"),
    copy: text("Review text", "[data-lg-review-text]"),
    name: text("Name", "[data-lg-review-name]"),
    country: text("Country", "[data-lg-review-country]"),
    date: text("Date", "[data-lg-review-date]"),
    verified: text("Verified mark", "[data-lg-review-verified]"),
    more: text("More button", "[data-lg-review-more]"),
    ...stars, ...slides,
  },
  "part-timer": {
    root: target("Timer"),
    face: target("Clock", "[data-lg-timer]"),
    digits: target("Digits", "[data-lg-timer-digits]"),
    slot: target("Digit slot", "[data-lg-timer-slot]"),
    digit: text("Digit", ":is([data-lg-timer-digit],[data-lg-timer-from])"),
    separator: text("Separator", "[data-lg-timer-digits] > span:not([data-lg-timer-digit],[data-lg-timer-slot])"),
    before: text("First line", "[data-lg-timer-before]"),
    under: text("Bottom line", "[data-lg-timer-under]"),
    track: box("Track", "[data-lg-timer-face] > div:has(> [data-lg-timer-fill])"),
    fill: box("Fill", "[data-lg-timer-fill]"),
  },
  "part-in-page-progress": {
    root: target("Progress", "[data-lg-inpage-progress]"),
    steps: target("Step list", "[data-lg-inpage-progress] > ol"),
    item: target("Step", "[data-lg-inpage-progress] li"),
    marker: target("Marker", "[data-lg-inpage-marker]"),
    doneMarker: target("Completed marker", done + marker),
    currentMarker: target("Current marker", current + marker),
    label: text("Step label", "[data-lg-inpage-label]"),
    doneLabel: text("Completed label", done + " [data-lg-inpage-label]"),
    currentLabel: text("Current label", current + " [data-lg-inpage-label]"),
    word: text("Step text", "[data-lg-inpage-text]"),
    connector: box("Step line", "[data-lg-inpage-progress] li" + connector),
    doneConnector: box("Completed line", done + connector),
    track: box("Track", "[data-lg-inpage-progress] > div:has(> [data-lg-inpage-fill])"),
    fill: box("Fill", "[data-lg-inpage-fill]"),
  },
  "part-plan-stages": {
    root: target("Stages"),
    strip: target("Tab strip", ".lg-plan-tabs"),
    tab: text("Tab", stageTab),
    selectedTab: text("Active tab", stageTab + "[aria-selected=true]"),
    duration: text("Stage number", ".lg-plan-number"),
    selectedNumber: text("Active number", "[aria-selected=true] > .lg-plan-number"),
    dot: box("Dot", stageDot + "::before"),
    activeDot: box("Active dot", stageDot + "[aria-selected=true]::before"),
    track: box("Track", ".lg-plan-bar"),
    fill: box("Fill", ".lg-plan-bar > [role=progressbar]"),
    panel: target("Panel", ".lg-plan-panel"),
    stage: target("Stage", "[data-lg-plan-stage]"),
    picture: picture("Picture", "[data-lg-plan-stage] img"),
    title: text("Title", "[data-lg-plan-stage] h3"),
    detail: text("Description", "[data-lg-plan-stage] p"),
    next: target("Next button", ":is([data-lg-section],.lg-preview):has(&) [data-lg-continue]", "group", ".lg-btn-label"),
  },
  "part-story": {
    root: target("Story"),
    scene: target("Scene", "[data-lg-story-slide]"),
    copy: text("Caption", "[data-lg-story-text]"),
    logo: picture("Logo", "[data-lg-story-logo]"),
    photo: picture("Photo", "[data-lg-story-slide] > img:not([data-lg-story-logo])"),
    bars: target("Progress bars", ":is([data-lg-story-bars],[data-lg-story-preview-bars])"),
    bar: box("Track", ":is([data-lg-story-bar],[data-lg-story-preview-bars] > span)"),
    fill: box("Fill", ":is([data-lg-story-bar] > span,[data-lg-story-preview-bars] > [aria-current])"),
    ...slides,
  },
  "part-slides": { root: target("Slides"), ...slides },
  "part-card": ranked, "part-group": ranked, "part-grid": ranked, "part-columns": ranked, "part-sticky": ranked,
  "part-beforeafter": {
    root: target("Comparison"),
    pair: target("Pictures", pair),
    before: picture("Before picture", "& " + pair + " > img:first-of-type,& [data-lg-compare-pane=left] > img"),
    after: picture("After picture", "& " + pair + " > img:nth-of-type(2),& [data-lg-compare-pane=right] > img"),
    label: text("Label", labels + " > small"),
    caption: text("Caption", labels + " > strong"),
    chip: text("Tag", "[data-lg-compare-chips] > span"),
    divider: box("Divider", ":is([data-lg-compare-handle],[data-p06-compare-handle])"),
    handle: target("Handle", "& [data-lg-compare-handle] > span,& [data-p06-compare-handle]::before"),
    row: target("Comparison row", rows),
    hint: text("Row label", rows + " > strong"),
    value: text("Row value", "[data-lg-compare-value]"),
    meter: box("Level bar", "[data-lg-compare-value] > i"),
    filled: box("Filled bar", "[data-lg-compare-value] > i[data-filled=true]"),
  },
  "part-table": {
    root: target("Table area"),
    table: target("Table", ".lg-dyn-table"),
    row: target("Row", table + "tbody tr"),
    alternate: target("Alternate row", table + "tbody tr:nth-child(even)"),
    heading: text("Column heading", table + "thead th"),
    label: text("Row label", table + "tbody th"),
    cell: text("Value", table + "td"),
    last: text("Last column", table + "tr > :last-child"),
    picture: picture("Cell picture", table + "img"),
  },
  "part-plan-cards": plans, "part-checkout": payment,
  "part-addon-offer": {
    ...payment, root: target("Offer"),
    add: target("Add button", "[data-l9-add]"),
    skip: target("Skip button", "[data-l9-skip]"),
    line: text("Button caption", "[data-l9-under-button]"),
    steps: target("Steps", "[data-l9-steps]"),
    step: text("Step label", step + " > span:first-child"),
    stepMarker: text("Step marker", step + " > b"),
    currentMarker: text("Current marker", step + "[aria-current=step] > b"),
    connector: box("Step line", step + " > span[aria-hidden]"),
  },
};
