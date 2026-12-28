// T336: THE ROWS. What each colour's name means, by words, place and shape; and what must be stored for it to stand on the page.
import type { Hit, Obj, Row, Tab } from "./dyn-t336-colours";

/** clears the colours the fixture stores, so that every row starts from the theme's own */
const clear = (o: any, ...paths: string[]) => { for (const path of paths) { const keys = path.split("."), last = keys.pop()!; const at = keys.reduce((v, k) => v?.[k], o); if (at) delete at[last]; } };
const said = (h: Hit) => h.words || h.near;
const ground = (h: Hit) => h.prop === "background-color" || h.prop === "gradient";
const ink = (h: Hit) => h.prop === "color";
const drawn = (h: Hit) => h.prop.startsWith("stroke"), filled = (h: Hit) => h.prop.startsWith("fill");
const words = (re: RegExp) => (h: Hit) => re.test(said(h));
const pickFirst = (p: Tab) => p.getByText("Option 1", { exact: true }).filter({ visible: true }).first().click();

/* ---------- 1: plans and checkout ---------- */

const extra = (part: Obj) => clear(part, "props.plan_cards_look.badge_colour", "props.plan_cards_look.badge_text_colour", "props.addon_look.skip_colour");
const cards = (part: Obj) => { clear(part, "props.plan_cards_look.crossed_colour", "props.plan_cards_look.badge_colour", "props.plan_cards_look.ribbon_colour", "props.plan_cards_look.unpicked_badge_colour"); part.props.plan_cards_look.crossed = "strike_colour"; part.props.items.plan_b.ribbon = "Best deal"; };
export const offers: Row[] = [
  { entry: "part-addon-offer", control: "part-addon-offer/style/badge-colour", name: "Badge colour", before: extra, what: h => ground(h) && /^featured$/i.test(h.near) },
  { entry: "part-addon-offer", control: "part-addon-offer/style/badge-text-colour", name: "Badge text colour", before: extra, what: h => ink(h) && /^featured$/i.test(h.words) },
  { entry: "part-addon-offer", control: "part-addon-offer/style/skip-colour", name: "Skip colour", before: extra, what: h => ink(h) && /skip|no,? thank/i.test(h.words) },
  { entry: "part-checkout", control: "part-checkout/style/discount-and-save-colour", name: "Savings colour", before: part => { clear(part, "props.summary_look.discount_save_colour"); part.props.show.summary = true; }, what: h => ink(h) && /^(save|[-−–] ?\$)/i.test(h.words) },
  { entry: "part-plan-cards", control: "part-plan-cards/style/old-price-colour", name: "Old price colour", before: cards, what: h => ink(h) && h.struck },
  { entry: "part-plan-cards", control: "part-plan-cards/style/ribbon-colour", name: "Ribbon colour", before: cards, what: h => ground(h) && /^best deal$/i.test(h.near) },
  { entry: "part-timer", control: "part-timer/style/background", name: "Background", runs: true, before: part => clear(part, "props.dyn.timer_face.background"), what: h => ground(h) && h.w > 100 && h.h > 20 && h.h < 200 },
];

/* ---------- 2: number and dropdown ---------- */

/** a number with a unit under it, a switch with two units, and the live line */
const number = (look?: string) => (part: Obj) => { part.props = { ...part.props, dyn: { units: { pair: "custom", start: "a", custom: { a: "m", b: "cm", factor: 100 } }, live_value: true, field_appearance: { unit_position: "below" }, ...(look && { field_appearance: { unit_position: "below", look } }) } }; };
export const questionsA: Row[] = [
  { entry: "part-dropdown", control: "part-dropdown/style/box-fill", name: "Box fill", before: part => clear(part, "props.dyn.field_appearance.box_fill"), what: h => ground(h) && (h.tag === "select" || h.tag === "button") },
  { entry: "part-number", control: "part-number/style/unit-label-colour", name: "Unit label colour", before: number(), what: h => ink(h) && h.words === "m" && !h.button },
  { entry: "part-number", control: "part-number/style/live-value-colour", name: "Live value colour", before: number(), what: h => ink(h) && !h.button && /\d.*cm|= ?\d/.test(h.words) },
  { entry: "part-number", control: "part-number/style/switch-background", name: "Switch background", before: number(), what: h => ground(h) && /^m ?cm$/.test(h.near) && !h.button },
  { entry: "part-number", control: "part-number/style/selected-unit-background", name: "Selected unit background", before: number(), what: h => ground(h) && h.button === "m" },
  { entry: "part-number", control: "part-number/style/underline-colour", name: "Underline colour", before: number("underline"), what: h => h.prop === "border-bottom" && !h.button || ground(h) && h.h <= 8 && h.w > 40 },
  { entry: "part-tick-box", control: "part-tick-box/style/linked-words-colour", name: "Linked words colour", before: part => { clear(part, "props.dyn.binary_look.link_role"); part.props.label = "I accept the terms here"; part.props.dyn = { ...part.props.dyn, linked_words: { links: [{ words: "terms", url: "/terms" }] } }; }, what: h => ink(h) && h.link },
];

/* ---------- 3: answers and the slider ---------- */

const answers = (part: Obj) => { clear(part, "props.dyn.answer_style.picked_colour", "props.dyn.answer_style.band_colour", "props.dyn.multi_style.picked_colour", "props.dyn.multi_style.icon_colour"); };
const yesNo = (part: Obj) => clear(part, "props.yesStyle.color_role", "props.yesStyle.text_color_role", "props.noStyle.color_role");
const slider = (part: Obj) => clear(part, "props.dyn.field_appearance.number_colour", "props.dyn.field_appearance.icon_colour");
export const questionsB: Row[] = [
  { entry: "part-multi-select", canvas: "no answer is picked there", also: h => h.picked && /Option 1/.test(h.near), control: "part-multi-select/style/picked-answer-colour", name: "Picked answer colour", before: answers, at: pickFirst, what: h => h.picked && /Option 1/.test(h.near) && (h.prop.startsWith("border-") || h.prop === "outline") },
  { entry: "part-picture-answers", canvas: "no answer is picked there", also: h => h.picked && /Option 1/.test(h.near), control: "part-picture-answers/style/picked-answer-colour", name: "Picked answer colour", before: answers, at: pickFirst, what: h => h.picked && /Option 1/.test(h.near) && (h.prop.startsWith("border-") || h.prop === "outline" || h.prop === "shadow") },
  { entry: "part-picture-answers", control: "part-picture-answers/style/label-band-colour", name: "Label band colour", before: answers, what: h => ground(h) && /^Option \d$/.test(h.words) },
  { entry: "part-picture-answers", canvas: "no answer is picked there", control: "part-picture-answers/style/band-colour-when-picked", name: "Selected band colour", before: answers, at: pickFirst, what: h => ground(h) && h.picked && /^Option 1$/.test(h.words) },
  { entry: "part-slider", control: "part-slider/style/number-colour", name: "Number colour", before: slider, what: h => ink(h) && /^\D?50\D?$/.test(h.words) },
  { entry: "part-slider", control: "part-slider/style/handle-and-icon-colour", name: "Handle colour", before: slider, what: h => (ground(h) || h.prop.startsWith("border-")) && h.pseudo === "thumb" || ground(h) && h.round && h.w >= 12 && h.w <= 48 && Math.abs(h.w - h.h) < 2 },
  { entry: "part-rating", control: "part-rating/style/star-colour", name: "Star colour", press: "Pick a theme colour", before: part => clear(part, "props.colour"), what: h => ground(h) && h.w > 24 && h.w < 36 && Math.abs(h.w - h.h) < 2 },
];

/* ---------- 4: charts ---------- */

const CHART = ["fill_start_colour", "fill_end_colour", "line_start_colour", "line_end_colour", "line_middle_colour", "line_end_marker_colour", "point_tag_colour"].map(k => "props.dyn.chart." + k);
/** a line with three colours, its ground filled, a marker at the end and a tag on a point */
const line = (part: Obj) => { clear(part, ...CHART); Object.assign(part.props.line, { point_labels: "tags", labels: "every", travelling_dot: false, running_value: false }); };
/** the line itself is the widest stroke with a gradient */
const isLine = (h: Hit) => drawn(h) && /path|polyline/.test(h.tag) && h.w > 100;
export const chart: Row[] = [
  { entry: "part-line-chart", control: "part-line-chart/style/end-colour", name: "End colour", before: line, what: h => isLine(h) && h.prop === "stroke stop last" },
  { entry: "part-line-chart", control: "part-line-chart/style/middle-colour", name: "Middle colour", before: line, what: h => isLine(h) && h.prop === "stroke stop middle" },
  { entry: "part-line-chart", control: "part-line-chart/style/end-marker-colour", name: "End marker colour", before: line, what: (h, all) => h.tag === "circle" && (drawn(h) || filled(h)) && h.x === Math.max(...all.filter(o => o.mine && o.tag === "circle").map(o => o.x)) },
  { entry: "part-line-chart", control: "part-line-chart/style/point-tag-colour", name: "Point tag colour", before: line, what: h => (h.tag === "rect" && filled(h) || ground(h)) && h.w < 120 && h.h < 40 && h.h > 10 },
  { entry: "part-line-chart", control: "part-line-chart/style/fill-start-colour", name: "Fill start colour", before: line, what: h => h.prop === "fill stop first" },
  { entry: "part-line-chart", control: "part-line-chart/style/fill-end-colour", name: "Fill end colour", before: line, what: h => h.prop === "fill stop last" },
  { entry: "part-cycle", control: "part-cycle/style/line-colour", name: "Line colour", before: part => { clear(part, "props.dyn.chart.cycle_line_colour", "props.dyn.chart.pill_border", "props.dyn.chart.lit_colour"); }, what: h => drawn(h) && !/rect|text/.test(h.tag) },
];

/* ---------- 5: the others ---------- */

const bar = (h: Hit) => h.mine && ground(h) && h.h <= 24 && h.w > 40;
export const others: Row[] = [
  { entry: "part-cycle", control: "part-cycle/style/pill-fill", name: "Pill fill", before: part => { clear(part, "props.dyn.chart.pill_fill", "props.dyn.chart.pill_border", "props.dyn.chart.lit_colour"); part.props.cycle.words_sit = "pills"; }, what: h => h.tag === "rect" && filled(h) || ground(h) && /^(Start|Continue|Finish)$/.test(h.near) },
  { entry: "part-loading-steps", control: "part-loading-steps/style/bar-colour", name: "Bar colour", before: part => clear(part, "props.bar_end_colour", "design_overrides.featureColor"), also: h => ink(h) && h.words === "✓", what: (h, all) => bar(h) && all.some(o => bar(o) && o.x === h.x && o.y === h.y && o.order < h.order) },
  { entry: "part-loading-steps", late: true, control: "part-loading-steps/style/bar-end-colour", name: "Bar end colour", before: part => clear(part, "props.bar_end_colour", "design_overrides.featureColor"), what: (h, all) => bar(h) && h.prop === "gradient" && !all.some(o => bar(o) && o.prop === "gradient" && o.x === h.x && o.y === h.y && o.order > h.order) },
  { entry: "part-ring-loader", control: "part-ring-loader/style/track-colour", name: "Track colour", runs: true, before: part => { clear(part, "props.dyn.chart.ring_track_colour", "props.dyn.chart.ring_repeat"); part.props.ring.look = "ring"; }, what: (h, all) => h.tag === "circle" && drawn(h) && h.order === Math.min(...all.filter(o => o.mine && o.tag === "circle" && drawn(o)).map(o => o.order)) },
  { entry: "part-yes-no", control: "part-yes-no/style/yes-button/colour", name: "Yes button: Colour", before: yesNo, what: h => ground(h) && h.button === "Yes" },
  { entry: "part-yes-no", control: "part-yes-no/style/yes-button/text-colour", name: "Yes button: Text colour", before: yesNo, what: h => ink(h) && h.button === "Yes" && h.words === "Yes" },
  { entry: "part-yes-no", control: "part-yes-no/style/no-button/colour", name: "No button: Colour", before: yesNo, what: h => ground(h) && h.button === "No" },
];
