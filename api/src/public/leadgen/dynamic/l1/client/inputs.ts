import { isAnswered } from "../../../runtime/dependencies";
import { parseMapsConfig } from "../../../runtime/maps";
import { SECTION_SEL, setFieldError } from "../../../runtime/render";
import type { LgComponentConfig } from "../../../runtime/state";
import { groupSubfields, REQUIRED_MSG, validateValue, type LgValidationCode } from "../../../runtime/validation";
import type { LgDynEngineApi, LgDynHooks, LgDynRuntime, LgDynSection } from "../../client/hooks";
import type { Units } from "../../l2/shared/types";
import { fromStored, UNIT_EXACT_PREFIX } from "../../l2/shared/units-math";
import { countUpInTurn, countUpText, parseNumberTokens, type CountText } from "../../l3/client/count-up-core";
import { DYN_READY_GLOBAL, EVENT_DYN_VARS, EVENT_UNIT_CHOSEN, GLOBAL_TEXT } from "../../shared/actions";
import { finiteNumber, isoDateMillis } from "../calc";
import { formatValue } from "../formats";
import { formatForRef, type Spans } from "./fill";

declare const window: Window & {
  __LG_DYN__: LgDynRuntime;
  [DYN_READY_GLOBAL]?: Record<string, unknown>;
  [GLOBAL_TEXT]?: { fill(text: string, spans: Spans): string; format(value: unknown, format: string, ref?: string): string };
};

type LookupMotion = "none" | "one_by_one" | "fade";
type LiveLineUnder = { title?: string; line?: string; spans: Spans; shows?: string; shows_when?: string };
type PhoneCountry = {
  picker: "flag_and_code";
  starts_in?: "united_states" | "visitors_country";
  countries_offered: {
    iso: string;
    pattern: string;
    contract: { regex: string; normalize: string; message: string; scaffold?: string; digit_count?: number };
  }[];
};
type InputPart = LgComponentConfig & {
  dyn?: {
    number_look?: { look: "big" | "stepper" };
    units?: Units;
    live_line?: {
      live_line_under?: LiveLineUnder;
      live_line_look?: "banner" | "card" | "plain_text";
      live_line_appears?: "none" | "fade_up" | "slide_down" | "count_up";
    };
    input_look?: {
      name_full?: boolean;
      name_layout?: "side_by_side" | "stacked";
      layout_boxes?: string;
      clear_button_box?: boolean;
      format?: "thousands";
      text_box?: "centre";
      box_size?: "several_lines";
    };
    email_check?: { blocked_domains?: string[]; suggest_fix_common?: boolean };
    phone_country?: { country: PhoneCountry };
    zip_town?: { show_town_under?: boolean };
    date_look?: {
      look?: "day_month_year_boxes" | "scroll_wheels" | "calendar_on_page" | "year_only";
      date_order?: "day_month_year" | "month_day_year" | "by_country";
      add_no_specific?: boolean;
      no_date_label?: string;
    };
    group_look?: { look?: "label_left_right" | "label_above" | "two_per_row" | "labels_inside" | "underline"; line_between_questions?: boolean };
    slider_look?: {
      number_format?: string;
      look?: "ruler";
      while_dragging?: "none" | "number_counts" | "handle_grows";
      value_shown?: "big_above" | "bubble_over_handle" | "hidden";
      track_thickness?: "thin" | "medium" | "thick";
    };
    answer_motion?: { lookup_fills_boxes?: LookupMotion };
    messages?: { if_not_answered?: string };
  };
};

const row = '[data-l1-layout-boxes="street_then_city_state"] > .lg-address-fields';
const box = row + " > .lg-address-field-wrap";
const centred = '[data-l1-align="centre"]';
const nameLayoutCss = `
.lg-name-group[data-l1-name-layout]:not([hidden]){display:grid;min-width:0;column-gap:var(--lg-space-sm);overflow-wrap:anywhere}
.lg-name-group[data-l1-name-layout="side_by_side"]{grid-template-columns:repeat(2,minmax(0,1fr))}
.lg-name-group[data-l1-name-layout="stacked"]{grid-template-columns:minmax(0,1fr)}
.lg-name-group[data-l1-name-layout]>.lg-field,.lg-name-group[data-l1-name-layout] .lg-input{min-width:0;max-width:100%}
.lg-name-group[data-l1-name-layout]>[data-lg-error-for]{grid-column:1/-1}
`;
// A typed box can be the marked input, a child of a composite, or one of the
// Number unit inputs mounted beside the marked input (l2/client/units.ts:164).
const centreCss = `
.lg-input${centred},${centred} .lg-input,${centred} + .l2-number .lg-input{text-align:center}
select${centred},${centred} select{text-align-last:center}
input[type=date]${centred}::-webkit-date-and-time-value{text-align:center}
`;
export const css = `
${row}{flex-direction:row!important;flex-wrap:wrap}
${box}{min-width:0;max-width:100%;flex-grow:1;flex-shrink:1;flex-basis:4rem;overflow-wrap:anywhere}
${box}[data-l1-box="street"],${box}:first-child:not([data-l1-box]){order:0;flex-basis:100%}
${box}[data-l1-box="city"]{order:1;flex-grow:2;flex-basis:8rem}
${box}[data-l1-box="state"]{order:2}
${box}[data-l1-box="zip"]{order:3}
.l1-date-box{position:relative;display:block}
.l1-date-box:has(>input[hidden]){display:none}
.l1-date-box>input.lg-input{padding-inline-end:2.75rem}
.l1-date-box>button{position:absolute;inset-block:1px;inset-inline-end:1px;width:2.5rem;padding:0;border:0;background:transparent;color:inherit;font:inherit;font-size:1.25em;line-height:1;cursor:pointer}
.l1-date-box>button[hidden],.l1-date-box>input[hidden]+button{display:none}
.l1-date-look{box-sizing:border-box;display:grid;grid-auto-flow:column;grid-auto-columns:minmax(44px,1fr);gap:.25rem;min-width:0;max-width:100%;overflow-x:auto}
[hidden]+.l1-date-look{display:none!important}
.l1-date-look input.lg-input,.l1-date-look button,.l1-wheel{box-sizing:border-box;min-width:44px;min-height:44px;font:inherit;font-size:max(16px,1em);text-align:center}
.l1-date-look input.lg-input{width:100%;padding-inline:.25em}
.l1-date-look button,.l1-wheel{color:var(--lg-dyn-role-text_primary,var(--lg-role-text_primary,inherit));background:var(--lg-dyn-role-card_background,var(--lg-role-card_background,transparent));border:1px solid var(--lg-dyn-role-border,var(--lg-role-border,currentColor));border-radius:var(--lg-radius-md,.4em)}
.l1-date-look [aria-pressed=true],.l1-wheel [aria-current]{color:var(--lg-dyn-role-button_primary_text,var(--lg-role-button_primary_text,var(--lg-card)));background:var(--lg-dyn-role-button_primary_bg,var(--lg-role-button_primary_bg,var(--lg-primary)));font-weight:bold}
.l1-wheel{height:134px;overflow-y:auto;overscroll-behavior-y:contain;scroll-snap-type:y mandatory;scroll-behavior:auto;overflow-anchor:none}
.l1-wheel::before,.l1-wheel::after{content:"";height:44px;display:block}
.l1-wheel>span{height:44px;display:grid;place-items:center;scroll-snap-align:center;cursor:pointer}
.l1-date-look[data-look=calendar_on_page]{display:block}
.l1-date-nav{display:grid;grid-template-columns:44px 1fr 44px;align-items:center;text-align:center}
.l1-date-days{display:grid;grid-template-columns:repeat(7,minmax(44px,1fr));text-align:center}
.l1-date-days button:disabled{opacity:.45}
.lg-field-box .l1-date-look:not([data-look=calendar_on_page]),.lg-field-box .l1-date-nav{padding-inline-start:42px}
.lg-field-box:has(.l1-date-nav)>.lg-field-icon{height:44px;bottom:auto!important}
.l1-date-look:has(+button:not([hidden])):not([data-look=calendar_on_page]),.l1-date-look:has(+button:not([hidden])) .l1-date-nav{padding-inline-end:44px}
.l1-date-box>.l1-date-look+button{width:44px;height:44px}
`;

const pairedGrid = '.lg-qgrid[data-l1-group-look="two_per_row"]';
const groupBorder = "1px solid var(--lg-dyn-role-border,var(--lg-role-border,var(--lg-border)))";
const columnLine = `border-block-start:0;padding-block-start:0;border-inline-start:${groupBorder};padding-inline-start:var(--lg-space-sm)`;
const groupCss = `
.lg-qgrid[data-l1-group-look] .lg-qgrid-q{overflow-wrap:anywhere}
.lg-qgrid[data-l1-group-look] .lg-qgrid-q :is(.lg-label,.lg-field-box,.lg-field-boxed,.lg-input,.lg-btn,[data-lg-question]){box-sizing:border-box;min-width:0;max-width:100%}
@media (min-width:390px){
  .l1-question-fields:not([hidden]){display:grid!important;grid-template-columns:minmax(0,2fr) minmax(0,3fr);column-gap:var(--lg-space-sm);align-items:start}
  .l1-question-fields>.lg-label{grid-column:1;align-self:center;margin-block:0}
  .l1-question-fields>:not(.lg-label){grid-column:2;min-width:0;max-width:100%}
}
${pairedGrid}{container:l1-questions / inline-size;grid-template-columns:repeat(2,minmax(0,1fr))}
${pairedGrid}>.lg-el-row:not([hidden]),${pairedGrid}>.lg-el:not([hidden]),${pairedGrid}>.lg-el-row>.lg-el:not([hidden]){display:contents}
${pairedGrid} .lg-qgrid-q{grid-column:1/-1}
.lg-qgrid-q[data-l1-line-before]{border-block-start:${groupBorder};padding-block-start:var(--lg-space-sm)}
@container l1-questions (min-width:28rem){
  ${pairedGrid} .lg-qgrid-q{grid-column:auto}
  .lg-qgrid-q[data-l1-line-before="column"]{${columnLine}}
}
@media (min-width:481px){
  .lg-qgrid-q[data-l1-line-before="placed"]{${columnLine}}
}
.lg-qgrid:is([data-l1-group-look],[data-l1-question-lines]) .lg-el:has(>.lg-qgrid-q[hidden]),
.lg-qgrid:is([data-l1-group-look],[data-l1-question-lines])>.lg-el-row:not(:has(.lg-qgrid-q:not([hidden]))){display:none}
.lg-input.l1-contact-underline{border-width:0 0 1px;border-bottom-style:solid;border-radius:0!important;background:none;box-shadow:none}
.l1-contact-inside:not([hidden]){display:grid!important;grid-template-columns:minmax(0,1fr)}
.l1-contact-inside>.lg-label,.l1-contact-inside>input,.l1-contact-inside>:has(input[data-lg-input]){grid-area:1/1}
.l1-contact-inside>.lg-label{align-self:start;font-size:.75em;line-height:1.2;z-index:1;pointer-events:none;margin:.25em 0 0;padding-inline:var(--lg-space-md);box-sizing:border-box;max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.l1-contact-inside:has(input:placeholder-shown:not(:focus))>.lg-label{align-self:center;margin-block:0;font-size:inherit}
.l1-contact-inside:has(.lg-field-icon)>.lg-label{padding-left:42px}
.l1-contact-inside input.lg-input{padding-block:1.1em .25em;min-width:0;max-width:100%}
.l1-contact-inside input:not(:focus)::placeholder{opacity:0}
`;

function decorateQuestionLines(grid: HTMLElement, paired: boolean): void {
  if (grid.hasAttribute("data-l1-question-lines")) return;
  grid.setAttribute("data-l1-question-lines", "");
  const blocks = Array.from(grid.querySelectorAll<HTMLElement>(".lg-qgrid-q"));
  // A placed question has its own .lg-el slot inside a possible .lg-el-row.
  // Count the renderer's hide targets, independent of those layout wrappers.
  function sync() {
    let visible = 0;
    let previousRow: Element | null = null;
    for (const block of blocks) {
      if (block.hidden) {
        block.removeAttribute("data-l1-line-before");
        continue;
      }
      const row = block.closest(".lg-el-row");
      if (visible === 0) block.removeAttribute("data-l1-line-before");
      else {
        let edge = "row";
        if (paired && visible % 2 === 1) edge = "column";
        if (!paired && row?.parentElement === grid && row === previousRow) edge = "placed";
        block.setAttribute("data-l1-line-before", edge);
      }
      previousRow = row;
      visible++;
    }
  }
  sync();
  if (typeof MutationObserver !== "undefined") {
    const observer = new MutationObserver(sync);
    for (const block of blocks) observer.observe(block, { attributes: true, attributeFilter: ["hidden"] });
  }
}

function decorateContact(stack: HTMLElement, look: string): void {
  for (const input of Array.from(stack.querySelectorAll<HTMLInputElement>("input[data-lg-input]"))) {
    const part = input.closest("[data-component-type]");
    if (part?.parentElement?.closest("[data-component-type]") !== stack) continue;
    const type = part.getAttribute("data-component-type");
    if (type !== "NameFieldsGroup" && type !== "EmailInputQuestion" && type !== "PhoneInputQuestion") continue;
    if (look === "underline") {
      input.classList.add("l1-contact-underline");
      continue;
    }
    // presets.ts renders one .lg-field per name, and a .lg-field-boxed or a
    // bare input for email/phone. Keep the input, its helpers and its error slot.
    const control = input.closest<HTMLElement>(".lg-field-box") ?? input;
    let field = input.closest<HTMLElement>(".lg-field,.lg-field-boxed");
    if (!field) {
      field = document.createElement("span");
      field.className = "lg-field-boxed";
      control.parentNode!.insertBefore(field, control);
      field.appendChild(control);
    }
    let label = field.querySelector<HTMLElement>(".lg-label");
    if (!label) {
      label = document.createElement("label");
      label.className = "lg-label";
      // Use the same bare contact captions as contactInputLabel in presets.ts.
      label.textContent = input.getAttribute("aria-label") || (type === "PhoneInputQuestion" ? "Phone" : "Email");
      if (!input.id) input.setAttribute("id", "lg-contact-" + crypto.randomUUID());
      label.setAttribute("for", input.id);
      field.insertBefore(label, field.firstChild);
    } else if (field.tagName !== "LABEL" && label.tagName !== "LABEL" && !input.hasAttribute("aria-labelledby") && !input.hasAttribute("aria-label")) {
      input.setAttribute("aria-label", label.textContent ?? "");
    }
    if (look !== "labels_inside") continue;
    field.classList.add("l1-contact-inside");
    // :placeholder-shown follows typing, browser autofill and restored values
    // without a second control or an input listener. Keep any authored hint.
    if (!input.getAttribute("placeholder")) input.setAttribute("placeholder", " ");
    for (const prop of ["width", "marginLeft", "marginRight"] as const) {
      if (control.style[prop]) label.style[prop] = control.style[prop];
    }
  }
}

function decorateGroup(part: InputPart, el: HTMLElement): void {
  const group = part.dyn?.group_look;
  if (!group || (!group.look && !group.line_between_questions)) return;
  const style = document.getElementById("lg-dyn-l1-inputs");
  if (style && !style.hasAttribute("data-l1-group-styles")) {
    style.appendChild(document.createTextNode(groupCss));
    style.setAttribute("data-l1-group-styles", "");
  }
  if (group.look) el.setAttribute("data-l1-group-look", group.look);
  if (part.type === "Stack") {
    if (group.look) decorateContact(el, group.look);
  } else {
    if (group.look === "label_left_right") {
      el.querySelectorAll(".lg-label").forEach(label => label.parentElement?.classList.add("l1-question-fields"));
    }
    if (group.line_between_questions) decorateQuestionLines(el, group.look === "two_per_row");
  }
}

const growingHandle = "l1-slider-handle-growing";
// Add scale AFTER the handle's existing transform. Its centring translation,
// and the radial handle's rotation and orbit, keep tracking the real value.
const sliderCss = `
@media (prefers-reduced-motion:no-preference){
  @keyframes l1-slider-grow{from{transform:scale(1)}to{transform:scale(1.22)}}
  .${growingHandle}{animation:l1-slider-grow min(240ms,calc(var(--lg-dyn-motion-ms,320ms) / 2)) ease-out both;animation-composition:add}
}`;
const wiredSliders = new WeakSet<HTMLElement>();
const numericAnswers = new Set<(key: string) => void>();

const rulerCss = `
.l1-slider-ruler{position:absolute;top:calc(100% + var(--lg-space-xs,.25rem));left:0;right:0;height:.5rem;pointer-events:none;color:var(--lg-dyn-role-text_muted,var(--lg-role-text_muted,currentColor))}
.l1-slider-ruler>span{position:absolute;top:0;height:65%;border-left:1px solid currentColor}
.l1-slider-ruler>span:nth-child(5n+1),.l1-slider-ruler>span:last-child{height:100%}
`;

// styles.ts:1353 supplies the native pill. Mirror its close-pair offset
// (styles.ts:1425) above the handles when the operator chooses the bubble.
const bubbleCss = `
.l1-slider-bubble-row{display:flex;direction:ltr;pointer-events:none}
.l1-slider-bubble-row::before,.l1-slider-bubble-row::after{content:"";flex-basis:0}
.l1-slider-bubble-row::before{flex-grow:var(--l1-slider-position)}
.l1-slider-bubble-row::after{flex-grow:calc(100 - var(--l1-slider-position))}
.l1-slider-bubble-row>.lg-range-value.lg-range-handle-value{
  position:static;transform:none;flex:none;box-sizing:border-box;max-width:100%;white-space:normal;overflow-wrap:anywhere;
  margin:0 0 calc(var(--l1-thumb-height) / 2 + var(--lg-space-sm));font-family:inherit;
  background:var(--lg-dyn-role-button_primary_bg,var(--lg-role-button_primary_bg,var(--lg-primary)));
  color:var(--lg-dyn-role-button_primary_text,var(--lg-role-button_primary_text,var(--lg-card)))
}
.lg-range.l1-slider-bubbles .lg-range-handle .lg-range-handle-value{top:auto;bottom:calc(100% + var(--lg-space-sm))}
@container lg-range-fill (max-width:96px){
  .lg-range.l1-slider-bubbles .lg-range-handle-min .lg-range-handle-value{bottom:calc(100% + var(--lg-space-sm) + var(--lg-space-xl))}
}
`;

function addInputStyles(marker: string, rules: string): void {
  const style = document.getElementById("lg-dyn-l1-inputs");
  if (style && !style.hasAttribute(marker)) {
    style.appendChild(document.createTextNode(rules));
    style.setAttribute(marker, "");
  }
}

function decorateRuler(track: HTMLElement, rail: HTMLInputElement): void {
  const min = Number(rail.getAttribute("min")), max = Number(rail.getAttribute("max"));
  const steps = (max - min) / Number(rail.getAttribute("step"));
  if (!(steps > 0) || !Number.isFinite(steps)) return;
  addInputStyles("data-l1-ruler-styles", rulerCss);
  const ruler = document.createElement("div");
  ruler.className = "l1-slider-ruler";
  ruler.setAttribute("aria-hidden", "true");
  // Pick native step indices, including the last reachable one when max is
  // off-grid. Bound the loop itself even for a very fine step.
  const last = Math.floor(steps + Number.EPSILON * steps);
  const intervals = Math.min(19, last);
  for (let i = 0; i <= intervals; i++) {
    const index = intervals ? Math.round(i / intervals * last) : 0;
    const tick = ruler.appendChild(document.createElement("span"));
    tick.style.left = Math.min(100, index / steps * 100) + "%";
  }
  track.appendChild(ruler);
}

function sliderFormatter(part: InputPart, el: HTMLElement, rails: HTMLInputElement[], id: string) {
  const field = part.question_key || part.internal_field;
  const ref = field ? "answer:" + field : undefined;
  // A slider alone selects l1-inputs. In that case use the same Values
  // formatter with the same ready store as l1/client/resolve.ts.
  const resolve = (name: string) => window.__LG_DYN__.vars(name) ?? window[DYN_READY_GLOBAL]?.[name];
  const values = (value: number, format: string) => window[GLOBAL_TEXT]?.format(value, format, ref)
    ?? formatForRef(value, format, ref, resolve, inputEngine?.config);
  const money = id === "money" || id === "money_whole";
  const affix = el.getAttribute("data-format") === "currency";
  let sign = "";
  const format = (value: number) => (money ? "" : sign) + values(value, id);
  function refreshCaptions() {
    // The whole-money zero contains just the local zero and its currency
    // affix. Keep codes such as CHF as well as symbols such as €.
    if (affix) sign = values(0, "money_whole").replace(values(0, "thousands"), "").trim();
    const ends = el.querySelector(".lg-range-minmax")?.children;
    for (const [i, bound] of (["min", "max"] as const).entries()) {
      const end = ends?.[i];
      if (end && typeof part.props[bound + "Label"] !== "string") {
        end.textContent = format(Number(rails[0]!.getAttribute(bound)));
      }
    }
    if (affix) el.querySelectorAll(".lg-range-ft-field").forEach((box, i) => {
      const caption = rails[i]?.getAttribute("aria-label");
      const label = box.querySelector("label");
      if (label && caption) {
        const text = sign ? caption + " (" + sign + ")" : caption;
        label.textContent = text;
        box.querySelector("input")?.setAttribute("aria-label", text);
      }
    });
  }
  refreshCaptions();
  return { format, refreshCaptions };
}

function sliderCountText(original: string, previous: string): CountText {
  const tokens = parseNumberTokens(original);
  const token = tokens[0];
  if (token) {
    // The engine formats all rails as en-US. Here 0.125 is a fraction,
    // and a count crossing 1,000 still needs grouping in either direction.
    const places = Math.max(original.split(".")[1]?.length ?? 0, previous.split(".")[1]?.length ?? 0);
    if (places) {
      token.value = Number(original.replace(/,/g, ""));
      token.decimal = ".";
      token.places = places;
    }
    token.groups = [{ mark: ",", width: 3 }];
  }
  return { original, tokens };
}

function sliderReadout(rail: HTMLInputElement, label: HTMLElement, keys: string[], prefix: string,
  reduced?: MediaQueryList, format?: (value: number) => string) {
  // syncDualRange publishes the exact typed/clamped value here even when the
  // browser snaps the native rail to a coarser step (engine.ts:693–696).
  const railValue = () => rail.getAttribute("aria-valuenow") ?? rail.value;
  const readout = () => format ? railValue() : (label.textContent ?? "").slice(prefix.length);
  let frame: number | undefined, lastFrame: number | undefined;
  let goal: CountText | undefined, goalValue: string | null, releasedAt: string | null | undefined;
  let shown = "", from = 0, start = 0, duration = 0;
  let counting = false;

  function schedule() {
    if (frame === undefined) frame = requestAnimationFrame(draw);
  }
  function draw(now: number) {
    frame = undefined;
    const actual = railValue();
    // A keyboard/typed edit after release owns both its value and its text.
    if (releasedAt !== undefined && releasedAt !== actual) counting = false;
    if (counting && actual !== goalValue) {
      // Single, stepper and radial labels are written AFTER the answer hook.
      // The dual pills already contain syncDualRange's clamped numbers.
      goal = sliderCountText(readout(), shown);
      goalValue = actual;
      from = Number(shown.replace(/,/g, ""));
      start = lastFrame ?? now;
    }
    if (!counting || !goal) {
      if (format) label.textContent = format(Number(actual));
      return;
    }
    const progress = duration && !reduced?.matches ? Math.min(1, (now - start) / duration) : 1;
    // The CMS sequential counter also counts backwards for a single number.
    shown = countUpInTurn([goal], from, progress)[0]!;
    const text = format ? format(Number(shown.replace(/,/g, ""))) : prefix + shown;
    if (label.textContent !== text) label.textContent = text;
    if (progress < 1) {
      lastFrame = now;
      schedule();
    } else {
      lastFrame = undefined;
    }
  }
  const answer = (changed: string) => { if (keys.includes(changed)) schedule(); };
  if (format) {
    label.textContent = format(Number(railValue()));
    numericAnswers.add(answer);
  }
  function startCount() {
    const actual = railValue();
    // Re-grabbing before the pending frame must keep an intervening keyboard
    // or typed edit, just as draw() would have done after release.
    if (frame !== undefined && releasedAt !== undefined && releasedAt !== actual) {
      cancelAnimationFrame(frame);
      frame = undefined;
    }
    if (!counting || frame === undefined) {
      shown = readout();
      goalValue = actual;
      goal = undefined;
      lastFrame = undefined;
    }
    const themeMs = parseFloat(getComputedStyle(rail).getPropertyValue("--lg-dyn-motion-ms"));
    duration = themeMs >= 0 ? Math.min(240, themeMs / 2) : 160;
    counting = true;
    releasedAt = undefined;
    if (!format) numericAnswers.add(answer);
    return () => {
      releasedAt = railValue();
      if (!format) numericAnswers.delete(answer);
    };
  }
  return { startCount, schedule };
}

function bindSliderDrag(surface: HTMLElement, start: () => () => void, reduced?: MediaQueryList) {
  let held = false;
  surface.addEventListener("pointerdown", down => {
    if (held || down.button !== 0 || reduced?.matches) return;
    held = true;
    const finish = start();
    function release(event: PointerEvent) {
      // engine.ts:1264 also ends a dial drag when the pointer returns to
      // the document with no buttons after a release outside the window.
      if (event.pointerId === down.pointerId && (event.type !== "pointermove" || event.buttons === 0)) end();
    }
    function end() {
      held = false;
      finish();
      document.removeEventListener("pointermove", release);
      document.removeEventListener("pointerup", release);
      document.removeEventListener("pointercancel", release);
      surface.removeEventListener("lostpointercapture", release);
      window.removeEventListener("blur", end);
    }
    document.addEventListener("pointermove", release);
    document.addEventListener("pointerup", release);
    document.addEventListener("pointercancel", release);
    surface.addEventListener("lostpointercapture", release);
    window.addEventListener("blur", end);
  });
}

function decorateSliderValues(el: HTMLElement, track: HTMLElement, display: "bubble_over_handle" | "hidden",
  rails: HTMLInputElement[], labels: NodeListOf<HTMLElement>, format?: (value: number) => string) {
  const big = el.querySelector<HTMLElement>(".lg-range-value");
  const fill = track.querySelector<HTMLElement>(".lg-range-fill");
  if (display === "hidden") {
    labels.forEach(label => { label.hidden = true; });
  } else {
    addInputStyles("data-l1-slider-bubble-styles", bubbleCss);
    el.classList.add("l1-slider-bubbles");
    if (big) {
      // Keep render.ts:158's actual write target. In flow above the track its
      // full height clears the label (or the stepper buttons), even if it wraps.
      const row = document.createElement("div");
      row.className = "l1-slider-bubble-row";
      track.before(row);
      row.appendChild(big);
      track.style.marginTop = ""; // The row now provides the stepper's clearance (presets.ts:1440).
      big.classList.add("lg-range-handle-value");
      big.style.color = "";
      big.style.fontFamily = "";
      big.style.setProperty("--l1-thumb-height", getComputedStyle(track.querySelector(".lg-range-handle")!).height);
      big.setAttribute("aria-hidden", "true");
      big.dir = "auto";
    }
  }
  return () => {
    // Split only the space left over after the pill. At 0 or 100 all that
    // space goes to one side, so even a long formatted value stays on-card.
    if (display === "bubble_over_handle" && big && fill) {
      el.style.setProperty("--l1-slider-position", String(parseFloat(fill.style.width)));
    }
    rails.forEach((rail, i) => {
      const text = format ? format(Number(rail.getAttribute("aria-valuenow"))) : labels[i]!.textContent;
      rail.setAttribute("aria-valuetext", text ?? "");
    });
  };
}

function decorateSlider(part: InputPart, el: HTMLElement) {
  const look = part.dyn?.slider_look;
  if (!look || wiredSliders.has(el)) return;
  const motion = look.while_dragging;
  const track = el.querySelector<HTMLElement>(".lg-range-track");
  const display = track && (look.value_shown === "bubble_over_handle" || look.value_shown === "hidden") ? look.value_shown : undefined;
  const scale = look.track_thickness === "thin" ? 0.5 : look.track_thickness === "thick" ? 2 : 1;
  if (!display && !(track && scale !== 1) && !look.number_format && look.look !== "ruler" &&
      motion !== "number_counts" && motion !== "handle_grows") return;
  const rails = Array.from(el.querySelectorAll<HTMLInputElement>(".lg-range-input"));
  if (!rails.length) return;
  wiredSliders.add(el);
  if (track && scale !== 1) {
    // styles.ts:1306–1333 gives the fill 100% height and centres the handle
    // at 50%. Scaling just the theme's track height preserves that geometry.
    track.style.setProperty("--l1-track-height", getComputedStyle(track).height);
    track.style.height = "calc(var(--l1-track-height) * " + scale + ")";
  }
  const reduced = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : undefined;
  const dial = el.querySelector<HTMLElement>(".lg-range-radial-outer");
  if (look.look === "ruler") {
    const surface = dial ?? track;
    if (surface) decorateRuler(surface, rails[0]!);
  }
  if (motion === "handle_grows") {
    addInputStyles("data-l1-slider-styles", sliderCss);
    const handles = el.querySelectorAll(".lg-range-handle,.lg-range-radial-handle");
    rails.forEach((rail, index) => {
      const handle = handles[index];
      if (handle) bindSliderDrag(dial ?? rail, () => {
        handle.classList.add(growingHandle);
        return () => handle.classList.remove(growingHandle);
      }, reduced);
    });
  }
  if (!display && !look.number_format && motion !== "number_counts") return;
  const formatter = look.number_format ? sliderFormatter(part, el, rails, look.number_format) : undefined;
  const labels = el.querySelectorAll<HTMLElement>(".lg-range-value,.lg-range-handle-value");
  const prefix = el.getAttribute("data-currency") ?? "";
  const keys = rails.map(rail => part.question_key || rail.closest("[data-lg-field]")?.getAttribute("data-lg-field") || "");
  const repaints: Array<() => void> = [];
  if (track && display) {
    const sync = decorateSliderValues(el, track, display, rails, labels, formatter?.format);
    sync();
    // engine.ts:1857–1870 dispatches answer before its single-rail paint.
    // Read after that write, before number_counts can draw an intermediate value.
    numericAnswers.add(key => { if (keys.includes(key)) queueMicrotask(sync); });
    if (formatter) repaints.push(sync);
    if (!formatter && motion !== "number_counts") return;
  }
  rails.forEach((rail, i) => {
    const label = labels[i];
    if (!label) return;
    // The engine rewrites BOTH pills when either field of a range changes.
    const readout = sliderReadout(rail, label, formatter ? keys : [keys[i]!], prefix, reduced, formatter?.format);
    if (motion === "number_counts" && keys[i]) bindSliderDrag(dial ?? rail, readout.startCount, reduced);
    if (formatter) repaints.push(readout.schedule);
  });
  if (formatter) {
    window.addEventListener(EVENT_DYN_VARS, event => {
      const ids = (event as CustomEvent<{ ids?: string[] }>).detail?.ids;
      if (ids?.length && !ids.some(id => id === "ready:currency" || id.startsWith("ready:unit_"))) return;
      formatter.refreshCaptions();
      repaints.forEach(paint => paint());
    });
  }
}

// The renderer keeps authored order and uses these four fields for an absent or
// malformed list (presets.ts:3978,4034). Answer keys and labels can be renamed.
const defaultFields = ["street", "city", "state", "zip"];
function decorateLayout(part: InputPart, el: HTMLElement): void {
  const layout = part.dyn?.input_look?.layout_boxes;
  if (!layout) return;
  el.setAttribute("data-l1-layout-boxes", layout);
  if (layout !== "street_then_city_state") return;
  const boxes = el.querySelectorAll(".lg-address-field-wrap");
  const fields = part.props.fields;
  const kinds = Array.isArray(fields) && fields.length === boxes.length && fields.every(spec => defaultFields.includes(spec?.field))
    ? fields.map(spec => spec.field as string) : defaultFields;
  boxes.forEach((box, index) => {
    const kind = kinds[index];
    if (kind) box.setAttribute("data-l1-box", kind);
  });
}

const wired = new WeakMap<HTMLElement, LookupMotion | undefined>();
function decorateLookup(el: HTMLElement, motion: LookupMotion | undefined): void {
  if (wired.has(el)) {
    wired.set(el, motion);
    return;
  }
  if (motion !== "one_by_one" && motion !== "fade") return;
  const anchor = el.querySelector<HTMLInputElement>("[data-address-autocomplete]");
  if (!anchor) return;
  const maps = parseMapsConfig(anchor.closest("[data-lg-maps]")?.getAttribute("data-lg-maps") ?? null);
  if (!maps?.autocomplete) return;
  const targets = new Set(Object.values(maps.fills));
  wired.set(el, motion);
  const animations = new WeakMap<HTMLInputElement, Animation>();
  let nextBox: number | undefined;
  let edited: EventTarget | null = null;
  el.addEventListener("input", event => {
    if (event.target instanceof HTMLInputElement) animations.get(event.target)?.cancel();
    // Skip/restore (l4/client/nav.ts:36–41) sends input then change. Places
    // sends only change. A visitor's next edit should always show immediately.
    if (!event.isTrusted) {
      edited = event.target;
      queueMicrotask(() => { edited = null; });
    }
  });
  el.addEventListener("change", event => {
    const mode = wired.get(el);
    const input = event.target;
    if ((mode !== "one_by_one" && mode !== "fade") || event.isTrusted ||
        !(input instanceof HTMLInputElement) || input === edited) return;

    // maps.ts:253–268 dispatches the anchor followed by its mapped boxes in
    // one synchronous callback. Keep each original value and event intact.
    if (input === anchor) {
      nextBox = 0;
      queueMicrotask(() => { nextBox = undefined; });
    } else if (nextBox === undefined || !targets.has(input.closest("[data-lg-field]")?.getAttribute("data-lg-field") ?? "")) {
      return;
    }
    animations.get(input)?.cancel();
    if (!input.value || typeof input.animate !== "function" ||
        (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches)) return;
    const stagger = mode === "one_by_one";
    const animation = input.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: stagger ? 120 : 200, delay: stagger ? nextBox * 120 : 0, easing: "ease-out", fill: "backwards",
    });
    animations.set(input, animation);
    nextBox++;
  });
}

const gridMessages = new WeakMap<LgComponentConfig, string>();

function requiredMessage(part: InputPart): string | undefined {
  return part.dyn?.messages?.if_not_answered ?? gridMessages.get(part);
}

function bindRangeError(part: InputPart, sectionEl: HTMLElement): void {
  if (part.type !== "NumberRangeQuestion" || !requiredMessage(part)) return;
  const base = part.internal_field;
  const type = part.props?.slider_type;
  if (!base || (type !== "from_to" && type !== "dual_range")) return;
  // validateSection reports a missing handle on _min. The renderer gives
  // the pair one slot on the base field unless the author placed their own.
  const slot = (field: string) => sectionEl.querySelector(`[data-lg-error-for="${CSS.escape(field)}"]`);
  const minField = base + "_min";
  if (!slot(minField)) slot(base)?.setAttribute("data-lg-error-for", minField);
}

const noDateCss = `
.l1-date-with-option{display:block}
.l1-date-with-option:has(input[type=date][hidden]){display:none}
.l1-date-with-option[data-l1-no-date]>:not(label){opacity:.55}
.l1-date-with-option>label.lg-btn-answer{display:flex;width:100%;justify-content:flex-start;margin-block-start:var(--lg-space-sm);overflow-wrap:anywhere}
.l1-date-with-option>label>input{flex:none;accent-color:var(--lg-dyn-role-button_primary_bg,var(--lg-role-button_primary_bg,var(--lg-primary)))}
`;

function mountNoSpecificDate(input: HTMLInputElement, label: string): void {
  const control = input.closest(".lg-field-box") ?? input;
  if (!control.parentNode || input.closest(".l1-date-with-option")) return;
  const style = document.getElementById("lg-dyn-l1-inputs");
  if (style && !style.hasAttribute("data-l1-no-date-styles")) {
    style.appendChild(document.createTextNode(noDateCss));
    style.setAttribute("data-l1-no-date-styles", "");
  }
  // Keep the row below the whole date control, including its icon, picker and Clear button.
  const wrap = document.createElement("span");
  wrap.className = "l1-date-with-option";
  control.parentNode.replaceChild(wrap, control);
  wrap.appendChild(control);
  const row = wrap.appendChild(document.createElement("label"));
  row.className = "lg-btn lg-btn-answer";
  const checkbox = row.appendChild(document.createElement("input"));
  checkbox.setAttribute("type", "checkbox");
  checkbox.setAttribute("autocomplete", "off");
  row.appendChild(document.createElement("span")).textContent = label;

  function sync(checked: boolean) {
    checkbox.checked = checked;
    row.setAttribute("data-selected", String(checked));
    if (checked) wrap.setAttribute("data-l1-no-date", "");
    else wrap.removeAttribute("data-l1-no-date");
  }
  let clearing = false;
  checkbox.addEventListener("change", () => {
    sync(checkbox.checked);
    if (!checkbox.checked) return;
    clearing = true;
    input.value = "";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    clearing = false;
  });
  const editDate = () => { if (checkbox.checked && !clearing) sync(false); };
  input.addEventListener("input", editDate);
  input.addEventListener("change", editDate);
}

function decorateDate(input: HTMLInputElement): void {
  if (!input.parentNode || input.closest(".l1-date-box")) return;
  const wrap = document.createElement("span");
  wrap.className = "l1-date-box";
  // The box carries the authored width and alignment. The native input fills
  // it, with its leading icon, date segments and picker kept in place.
  for (const prop of ["width", "marginLeft", "marginRight"] as const) {
    if (input.style[prop]) {
      wrap.style[prop] = input.style[prop];
      input.style[prop] = "";
    }
  }
  const button = document.createElement("button");
  button.setAttribute("type", "button");
  button.setAttribute("aria-label", "Clear");
  button.textContent = "×";
  const sync = () => { button.hidden = !input.value; };
  sync();
  input.addEventListener("input", sync);
  input.addEventListener("change", sync);
  button.addEventListener("click", () => {
    if (!input.value || input.hidden) return;
    input.value = "";
    (wrap.querySelector<HTMLElement>('.l1-date-look input,.l1-wheel,.l1-date-look button:not(:disabled)') ?? input).focus();
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  input.parentNode.replaceChild(wrap, input);
  wrap.appendChild(input);
  wrap.appendChild(button);
}

const inputRefresh = new WeakMap<InputPart, () => void>();
let inputEngine: LgDynEngineApi;
const liveLines = new WeakMap<InputPart, { refresh(): void; stopCount?(): void }>();

const liveLineLookCss = `
[data-l1-live-look]{margin-block-start:var(--lg-space-sm);overflow-wrap:anywhere}
[data-l1-live-look="banner"]{background:var(--lg-dyn-role-surface_wash);color:var(--lg-dyn-ink-on-surface_wash,var(--lg-dyn-role-text_primary));border-inline-start:var(--lg-space-xs) solid var(--lg-dyn-role-accent);border-radius:var(--lg-radius-sm);padding:var(--lg-space-sm) var(--lg-space-md)}
[data-l1-live-look="card"]{background:var(--lg-dyn-role-card_background);color:var(--lg-dyn-ink-on-card_background,var(--lg-dyn-role-text_primary));border:thin solid var(--lg-dyn-role-border);border-radius:var(--lg-radius-lg);padding:var(--lg-space-md)}
[data-l1-live-look="plain_text"]{background:none;color:inherit}
`;
const liveLineMotionCss = `
@keyframes l1-live-fade-up{from{opacity:0;transform:translateY(var(--lg-space-sm))}}
@keyframes l1-live-slide-down{from{transform:translateY(calc(-1 * var(--lg-space-md)))}}
@media (prefers-reduced-motion: no-preference){
  [data-l1-live-appears="fade_up"]:not([hidden]){animation:l1-live-fade-up var(--lg-dyn-motion-ms,400ms) var(--lg-dyn-motion-ease,ease-out)}
  [data-l1-live-appears="slide_down"]:not([hidden]){animation:l1-live-slide-down var(--lg-dyn-motion-ms,400ms) var(--lg-dyn-motion-ease,ease-out)}
}
`;

function countLiveLine(host: HTMLElement, write: (lines: string[]) => void) {
  const reduced = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : undefined;
  let target: string[] = [];
  let frame: number | undefined;
  return (lines: string[]) => {
    if (lines.every((text, i) => text === target[i])) return;
    target = lines;
    if (frame !== undefined) cancelAnimationFrame(frame);
    function finish() {
      frame = undefined;
      write(lines);
      host.removeAttribute("aria-busy");
    }
    const tokens = lines.map(parseNumberTokens);
    if (reduced?.matches || typeof requestAnimationFrame !== "function" || !tokens.some(row => row.some(t => t.value !== 0))) {
      finish();
      return;
    }
    // Count the magnitude of negative values, keeping the authored minus sign in the text.
    for (const row of tokens) for (const token of row) {
      if (token.value < 0) {
        token.start += token.sign.length;
        token.value = -token.value;
      }
    }
    const themeMs = parseFloat(getComputedStyle(host).getPropertyValue("--lg-dyn-motion-ms"));
    const duration = Number.isFinite(themeMs) ? themeMs : 400;
    const start = performance.now();
    function draw(now: number) {
      if (reduced?.matches || now - start >= duration) {
        finish();
        return;
      }
      write(lines.map((text, i) => countUpText(text, tokens[i]!, 0, (now - start) / duration)));
      frame = requestAnimationFrame(draw);
    }
    host.setAttribute("aria-busy", "true");
    draw(start);
  };
}

function mountLiveLine(part: InputPart, input: HTMLInputElement, under: LiveLineUnder): void {
  const field = part.internal_field;
  if (!field || under.shows_when === "after_continue" || liveLines.has(part) || !input.parentNode) return;
  // render.toggleHidden owns this box. A bare input (e.g. with its own error
  // slot elsewhere) needs the same owner for the answer and its feedback.
  let box = input.closest<HTMLElement>(".lg-field-boxed");
  if (!box) {
    const units = input.nextElementSibling;
    box = document.createElement("span");
    box.className = "lg-field-boxed";
    box.hidden = input.hidden;
    if (!box.hidden) box.style.display = "block";
    input.parentNode.insertBefore(box, input);
    box.appendChild(input);
    if (units?.classList.contains("l2-number")) box.appendChild(units);
  }

  const host = document.createElement("div");
  host.setAttribute("data-l1-live-line", "");
  host.setAttribute("role", "status");
  host.hidden = true;
  const look = part.dyn?.live_line?.live_line_look;
  if (look) {
    addInputStyles("data-l1-live-look-styles", liveLineLookCss);
    host.setAttribute("data-l1-live-look", look);
  }
  const appears = part.dyn?.live_line?.live_line_appears;
  if (appears === "fade_up" || appears === "slide_down") {
    addInputStyles("data-l1-live-appears-styles", liveLineMotionCss);
    host.setAttribute("data-l1-live-appears", appears);
  }
  box.insertBefore(host, box.querySelector(".lg-field-help,[data-lg-error-for]"));
  const rows = [under.title, under.line].flatMap(text =>
    text ? [{ text, el: host.appendChild(document.createElement("div")) }] : []);
  const needed = new Set<string>();
  if (under.shows) needed.add(under.shows);
  for (const [chip, span] of Object.entries(under.spans)) {
    if (span.var.startsWith("calc:") && !span.fallback && rows.some(row => row.text.includes("{{v:" + chip + "}}"))) {
      needed.add(span.var);
    }
  }
  const requiredCalcs = [...needed];
  const write = (lines: string[]) => rows.forEach(({ el }, i) => {
    const text = lines[i]!;
    if (el.textContent !== text) el.textContent = text;
  });
  const paint = appears === "count_up" ? countLiveLine(host, write) : write;
  // Read the stored answer after the engine records it. The Values event also
  // covers other inputs, a unit switch and a calculation pack arriving late.
  const refresh = () => {
    const value = inputEngine.answers()[field];
    const typed = part.type === "DateQuestion" ? isoDateMillis(value) : finiteNumber(value);
    const formatter = window[GLOBAL_TEXT];
    const hidden = !formatter || typed === undefined || validateValue(part, value, true).length > 0 ||
      requiredCalcs.some(ref => !isAnswered(window.__LG_DYN__.vars(ref)));
    if (host.hidden !== hidden) host.hidden = hidden;
    paint(rows.map(row => hidden ? "" : formatter.fill(row.text, under.spans)));
  };
  const stopCount = appears === "count_up" ? () => {
    host.hidden = true;
    paint(rows.map(() => ""));
  } : undefined;
  liveLines.set(part, { refresh, stopCount });
}

const emailChecks = new Map<HTMLElement, { part: InputPart; field: string; domains: string[] }>();

function checkEmailEndings(): false | void {
  if (!emailChecks.size) return;
  const answers = inputEngine.answers();
  let blocked = false;
  for (const [input, { part, field, domains }] of emailChecks) {
    const value = answers[field];
    if (typeof value !== "string" || input.closest("[hidden]")) continue;
    const at = value.lastIndexOf("@");
    if (at === -1) continue;
    const ending = value.slice(at + 1).trim().toLowerCase();
    if (!domains.some(domain => domain === ending)) continue;
    const section = input.closest(SECTION_SEL);
    if (section) {
      // config-dto.ts:463–465 projects props.error_text. The fallback is validation.ts:174.
      const text = part.client_validation?.error_text;
      const message = typeof text === "string" && text !== "" ? text : "Enter a valid email address.";
      // engine.ts:1961–1968 formats authored copy with the failure code, including variable references.
      const format: (name: "formatText", text: string, part: LgComponentConfig, code: LgValidationCode) =>
        string | undefined = window.__LG_DYN__.c;
      // The engine clears this same field error on the next edit (engine.ts:1908).
      setFieldError(section, field, format("formatText", message, part, "email_format") ?? message);
      blocked = true;
    }
  }
  if (blocked) return false;
}

const commonEmailDomains = [
  "gmail.com", "yahoo.com", "hotmail.com", "outlook.com", "icloud.com",
  "aol.com", "live.com", "msn.com", "comcast.net", "me.com",
];

function domainEditDistance(domain: string, candidate: string): number {
  let previous = Array.from({ length: candidate.length + 1 }, (_, index) => index);
  for (let row = 1; row <= domain.length; row++) {
    const current = [row];
    for (let col = 1; col <= candidate.length; col++) {
      const substitution = domain[row - 1] === candidate[col - 1] ? 0 : 1;
      current[col] = Math.min(previous[col]! + 1, current[col - 1]! + 1, previous[col - 1]! + substitution);
    }
    previous = current;
  }
  return previous[candidate.length]!;
}

function suggestedEmail(value: string, blocked: string[]): string | undefined {
  const address = /^([^\s@]+)@([^\s@]+)$/.exec(value.trim());
  if (!address) return;
  const domain = address[2]!.toLowerCase();
  if (commonEmailDomains.includes(domain)) return;

  let closest: string | undefined;
  let bestDistance = 3; // Accept up to two edits. Equal distances keep the list order.
  for (const candidate of commonEmailDomains) {
    if (blocked.includes(candidate) || Math.abs(domain.length - candidate.length) >= bestDistance) continue;
    const distance = domainEditDistance(domain, candidate);
    if (distance < bestDistance) {
      closest = candidate;
      bestDistance = distance;
    }
  }
  if (closest) return address[1] + "@" + closest;
}

const emailFixCss = `
.l1-email-fix:empty{position:absolute}
.l1-email-fix:not(:empty):not([hidden]){display:block;margin-block-start:var(--lg-space-xs);color:var(--lg-dyn-role-text_muted,var(--lg-role-text_muted,inherit))}
.l1-email-fix button{max-width:100%;overflow-wrap:anywhere;font:inherit;color:var(--lg-dyn-role-brand_primary,var(--lg-role-brand_primary,var(--lg-primary)));background:transparent;border:0;padding:0;text-decoration:underline;cursor:pointer}
`;

function mountEmailSuggestion(part: InputPart, input: HTMLInputElement, blocked: string[]): void {
  addInputStyles("data-l1-email-fix-styles", emailFixCss);
  const line = document.createElement("span");
  line.className = "lg-field-help l1-email-fix";
  line.setAttribute("aria-live", "polite");
  line.setAttribute("aria-atomic", "true");
  (input.closest(".lg-field-box") ?? input).after(line);

  let offeredFor: string | undefined;
  function clear() {
    if (offeredFor === undefined) return;
    line.textContent = "";
    offeredFor = undefined;
  }
  function offer() {
    const value = input.value;
    if (value === offeredFor) return; // A change followed by blur must keep the same tappable button.
    clear();
    const correction = suggestedEmail(value, blocked);
    if (!correction) return;
    offeredFor = value;
    line.textContent = "Did you mean ";
    const button = line.appendChild(document.createElement("button"));
    button.type = "button";
    button.textContent = correction;
    line.appendChild(document.createTextNode("?"));
    button.addEventListener("click", () => {
      if (input.value !== value) { clear(); return; }
      input.value = correction;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
  }
  input.addEventListener("input", clear);
  input.addEventListener("change", offer);
  input.addEventListener("blur", offer);
  inputRefresh.set(part, clear);
}

const phoneCountryCss = `
.l1-phone-country{display:flex;align-items:stretch;min-width:0;max-width:100%}
.l1-phone-country:has(input[hidden]){display:none}
.l1-phone-country>select.lg-input{width:auto;max-width:48%;padding-inline:var(--lg-space-sm);border-start-end-radius:0;border-end-end-radius:0;cursor:pointer}
.l1-phone-country>input,.l1-phone-country>.lg-field-box{flex:1;min-width:0}
.l1-phone-country input.lg-input{border-start-start-radius:0;border-end-start-radius:0}
`;

function mountPhoneCountry(part: InputPart, input: HTMLInputElement, country: PhoneCountry): void {
  const offers = country.countries_offered;
  if (!offers.length || input.closest(".l1-phone-country")) return;
  addInputStyles("data-l1-phone-country-styles", phoneCountryCss);
  const box = input.closest<HTMLElement>(".lg-field-box") ?? input;
  const wrap = document.createElement("span");
  wrap.className = "l1-phone-country";
  for (const prop of ["width", "marginLeft", "marginRight"] as const) {
    if (box.style[prop]) { wrap.style[prop] = box.style[prop]; box.style[prop] = ""; }
  }
  const focused = document.activeElement === input;
  box.before(wrap);
  const select = wrap.appendChild(document.createElement("select"));
  select.className = "lg-input";
  select.setAttribute("aria-label", "Country");
  wrap.appendChild(box);
  if (focused) input.focus({ preventScroll: true });

  // The resolver can arrive after the visitor starts typing. Until then the
  // prompt leaves the original phone contract and scaffold in place.
  const prompt = select.appendChild(document.createElement("option"));
  prompt.value = "";
  prompt.textContent = "Country";
  prompt.hidden = prompt.disabled = true;
  for (const { iso, pattern } of offers) {
    const flag = Array.from(iso, ch => String.fromCodePoint(0x1f1e6 + ch.charCodeAt(0) - 65)).join("");
    const dial = pattern === "nanp" ? "+1" : pattern === "il" ? "+972" : "";
    const option = select.appendChild(document.createElement("option"));
    option.value = iso;
    option.textContent = flag + " " + (dial || iso);
    option.setAttribute("aria-label", dial ? iso + " " + dial : iso);
  }
  select.value = "";
  // Keep the visitor's original text across picker-only mask changes. A
  // subsequent edit belongs to the new pattern and supersedes that text.
  let lastFill: { source: string; display: string } | undefined;
  const forgetFill = () => { lastFill = undefined; };
  input.addEventListener("input", forgetFill);
  input.addEventListener("change", forgetFill);
  function choose(offer: PhoneCountry["countries_offered"][number]) {
    select.value = offer.iso;
    const cv = part.client_validation ??= {};
    cv.phone = offer.contract;
    const { scaffold, digit_count } = offer.contract;
    const remembered = lastFill && lastFill.display === input.value ? lastFill.source : undefined;
    let source = remembered ?? input.value;
    const digits = source.replace(/\D/g, "");
    // Remove only a mask that actually fit. An overlong international number
    // kept its original text and still needs its visitor-typed plus sign.
    const oldCount = input.getAttribute("data-lg-mask-digits");
    if (remembered === undefined && oldCount !== null && digits.length <= Number(oldCount)) source = digits;
    input.value = source;
    if (scaffold && digit_count !== undefined) {
      input.setAttribute("data-lg-mask-scaffold", scaffold);
      input.setAttribute("data-lg-mask-digits", String(digit_count));
    } else {
      input.removeAttribute("data-lg-mask-scaffold");
      input.removeAttribute("data-lg-mask-digits");
    }
    if (typeof part.props.placeholder !== "string") {
      if (scaffold) input.setAttribute("placeholder", scaffold);
      else input.removeAttribute("placeholder");
    }
    // X09 can already have recorded national digits that fit the new mask.
    // Otherwise leave an overlong answer intact for validation. Sending it
    // through applyPhoneMask on selection would truncate it (engine.ts:1603).
    if (digit_count !== undefined && digits.length > digit_count) {
      const stored = part.internal_field && inputEngine.answers()[part.internal_field];
      if (typeof stored !== "string" || !stored || stored.length > digit_count || !digits.endsWith(stored)) {
        lastFill = undefined;
        return;
      }
      input.value = stored;
    }
    // engine.ts:1872–1892 owns capture and normalization for this edit.
    if (input.value) input.dispatchEvent(new Event("input", { bubbles: true }));
    lastFill = input.value === source ? undefined : { source, display: input.value };
  }
  const ref = "ready:visitor_country";
  function startInVisitorCountry(event?: Event) {
    const ids = (event as CustomEvent<{ ids: string[] }> | undefined)?.detail?.ids;
    if (ids?.length && !ids.includes(ref)) return;
    const value = window.__LG_DYN__.vars(ref);
    if (value === undefined) return;
    window.removeEventListener(EVENT_DYN_VARS, startInVisitorCountry);
    const iso = typeof value === "string" ? value.toUpperCase() : undefined;
    choose(offers.find(offer => offer.iso === iso) ?? offers[0]!);
  }
  select.addEventListener("change", () => {
    const offer = offers.find(item => item.iso === select.value);
    if (!offer) return;
    window.removeEventListener(EVENT_DYN_VARS, startInVisitorCountry);
    choose(offer);
  });
  if (country.starts_in === "united_states") choose(offers.find(offer => offer.iso === "US") ?? offers[0]!);
  else {
    window.addEventListener(EVENT_DYN_VARS, startInVisitorCountry);
    startInVisitorCountry();
  }
}

function mountZipTown(part: InputPart, input: HTMLInputElement): void {
  const box = input.closest(".lg-field-box") ?? input;
  const line = document.createElement("div");
  line.className = "lg-helper lg-field-help";
  line.setAttribute("role", "status");
  let lastZip = "";
  let revision = 0;
  let timer: ReturnType<typeof setTimeout>;

  function sync() {
    // engine.ts:1818 trims ZIP answers at capture. Read the same value here.
    const zip = input.value.trim();
    if (zip === lastZip) return;
    lastZip = zip;
    const edit = ++revision;
    clearTimeout(timer);
    line.textContent = "";
    line.parentNode?.removeChild(line);
    if (!/^\d{5}$/.test(zip)) return;

    timer = setTimeout(async () => {
      try {
        const response = await fetch("/lg/dyn/l1/zip-town?zip=" + zip, { cache: "no-store" });
        if (!response.ok) return;
        const town = await response.json();
        if (edit !== revision || input.value.trim() !== zip) return;
        if (typeof town?.city !== "string" || typeof town.state !== "string") return;
        const city = town.city.trim();
        const state = town.state.trim();
        if (!city || !state) return;
        line.textContent = city + ", " + state;
        // render.toggleHidden hides the whole boxed field, or the bare input's helper siblings.
        line.hidden = input.hidden && !input.closest(".lg-field-boxed");
        box.after(line);
      } catch {
        // A town is optional. The ZIP input and Continue use ordinary validation.
      }
    }, 300);
  }
  input.addEventListener("input", sync);
  input.addEventListener("change", sync);
  inputRefresh.set(part, sync);
  if (!input.closest("[hidden]")) sync();
}

function mountFullName(part: InputPart, el: HTMLElement): void {
  const first = el.querySelector<HTMLInputElement>('input[data-name-field="first"]');
  const last = el.querySelector<HTMLInputElement>('input[data-name-field="last"]');
  const firstLabel = first?.closest<HTMLElement>("label.lg-field");
  const lastLabel = last?.closest<HTMLElement>("label.lg-field");
  const [firstKey, lastKey] = groupSubfields(part) ?? [];
  if (!first || !last || !firstLabel || !lastLabel || !firstKey || !lastKey) return;

  const label = document.createElement("label");
  label.className = firstLabel.className;
  const caption = label.appendChild(document.createElement("span"));
  caption.className = "lg-label";
  caption.textContent = "Full name";
  const full = label.appendChild(document.createElement("input"));
  full.className = first.className;
  full.setAttribute("type", "text");
  full.setAttribute("autocomplete", "name");
  full.setAttribute("data-lg-input", ""); // First focus target. Only the originals have answer slots.
  if (first.hasAttribute("required")) full.required = true;
  if (label.classList.contains("l1-contact-inside")) full.placeholder = " ";
  const focused = document.activeElement === first || document.activeElement === last;
  el.insertBefore(label, firstLabel);
  firstLabel.hidden = lastLabel.hidden = true;

  const joined = () => [first.value, last.value].filter(Boolean).join(" ");
  let editing = false;
  const show = () => { if (!editing) full.value = joined(); };
  for (const input of [first, last]) {
    input.addEventListener("input", show);
    input.addEventListener("change", show);
  }
  // maps.ts:142–145 fills the original control and bubbles the edit to the engine.
  function write(input: HTMLInputElement, value: string, stored: unknown, eventType: string) {
    if (input.value === value && (stored ?? "") === value) return;
    input.value = value;
    input.dispatchEvent(new Event(eventType, { bubbles: true }));
  }
  const edit = (event: Event) => {
    event.stopPropagation();
    let given = first.value, family = last.value;
    if (full.value !== joined()) {
      const words = full.value.trim().split(/\s+/);
      given = words.shift() ?? "";
      family = words.join(" ");
    }
    // The browser can prefill either original before the engine receives its first event.
    const answers = inputEngine.answers();
    editing = true;
    write(first, given, answers[firstKey], event.type);
    write(last, family, answers[lastKey], event.type);
    editing = false;
  };
  full.addEventListener("input", edit);
  full.addEventListener("change", edit);

  // A deferred pack may find an existing draft or autofill. Refilling never records an edit.
  const firstDraft = first.value, lastDraft = last.value;
  const restore = () => {
    const answers = inputEngine?.answers() ?? {};
    const given = answers[firstKey], family = answers[lastKey];
    first.value = typeof given === "string" ? given : firstDraft;
    last.value = typeof family === "string" ? family : lastDraft;
    show();
  };
  inputRefresh.set(part, restore);
  restore();
  if (focused) full.focus({ preventScroll: true });
}

function mountSeveralLines(input: HTMLInputElement): void {
  const box = document.createElement("textarea");
  for (const { name, value } of Array.from(input.attributes)) box.setAttribute(name, value);
  box.rows = 3;
  box.defaultValue = input.defaultValue;
  box.value = input.value;

  // A deferred pack can arrive after autofill or while the visitor is typing.
  const focused = document.activeElement === input;
  const { selectionStart, selectionEnd, selectionDirection } = input;
  input.replaceWith(box);
  if (focused) {
    box.focus({ preventScroll: true });
    box.setSelectionRange(selectionStart, selectionEnd, selectionDirection ?? undefined);
  }
}

function mountNumberStepper(part: InputPart, input: HTMLInputElement): void {
  if (!input.getAttribute("data-lg-question") || !input.parentNode) return;
  const box = input.closest<HTMLElement>(".lg-field-box") ?? input;
  const unitsBox = input.nextElementSibling;
  const row = document.createElement("span");
  row.className = "lg-range-stepper-row";
  row.setAttribute("data-l1-number-stepper", "");
  // Keep one question host for the engine and later packs, with both buttons inside.
  for (const attr of ["data-lg-question", "data-question-id", "data-question-key"]) {
    const value = input.getAttribute(attr);
    if (value === null) continue;
    row.setAttribute(attr, value);
    input.removeAttribute(attr);
  }
  row.hidden = input.hidden;
  input.hidden = false;
  box.before(row);

  // Match the slider buttons in presets.ts:1435–1438, including their tap targets.
  function button(direction: "dec" | "inc") {
    const el = document.createElement("button");
    el.setAttribute("type", "button");
    el.className = "lg-range-stepper-btn lg-range-stepper-" + direction;
    el.setAttribute("data-lg-step", direction);
    el.setAttribute("aria-label", direction === "dec" ? "Decrease" : "Increase");
    el.textContent = direction === "dec" ? "−" : "＋";
    return el;
  }
  const dec = button("dec"), inc = button("inc");
  row.append(dec, box);
  if (box === input && unitsBox?.classList.contains("l2-number")) row.appendChild(unitsBox);
  row.appendChild(inc);
  addInputStyles("data-l1-number-stepper-styles", `
[data-l1-number-stepper]>:is(.lg-input,.lg-field-box,.l2-number){min-width:0}
[data-l1-number-stepper]:has(.l2-number)>.lg-range-stepper-btn{align-self:flex-end}
[data-l1-number-stepper]>.lg-range-stepper-btn:disabled{opacity:.5;cursor:default}
`);

  // l2/client/units.ts:186–193,247–265 converts a separate visible editor.
  // The engine input and its authored limits stay in the stored unit.
  for (const attr of ["min", "max", "step"]) {
    const bound = input.getAttribute("data-" + attr);
    if (bound !== null) input.setAttribute(attr, bound);
  }
  const min = Number(input.getAttribute("min") || 0), max = Number(input.getAttribute("max") || 100);
  const key = part.question_key || part.internal_field;
  const units = part.dyn?.units;
  let lastTyped: string | undefined = input.value;
  function refresh() {
    const value = finiteNumber(input.value);
    dec.disabled = value !== undefined && value <= min;
    inc.disabled = value !== undefined && value >= max;
    dec.setAttribute("aria-disabled", String(dec.disabled));
    inc.setAttribute("aria-disabled", String(inc.disabled));
    if (!units || value === undefined || input.value === lastTyped) return;
    // A delegated step writes the engine input directly. Preserve proxy keystrokes
    // and use the switch's own display conversion for a stepped answer.
    lastTyped = undefined;
    const unit = row.querySelector('[data-l2-unit][aria-pressed="true"]')?.getAttribute("data-l2-unit");
    if (unit !== "a" && unit !== "b") return;
    const parts = fromStored(units, unit, value);
    row.querySelectorAll<HTMLInputElement>("[data-l2-proxy]").forEach((proxy, i) => { proxy.value = String(parts[i]); });
    // The unit getter expires the last unrounded keystroke on an independent write.
    void window[DYN_READY_GLOBAL]?.[UNIT_EXACT_PREFIX + part.internal_field];
  }
  input.addEventListener("input", () => { lastTyped = input.value; refresh(); });
  input.addEventListener("change", refresh);
  numericAnswers.add(changed => { if (changed === key) refresh(); });
  if (units) window.addEventListener(EVENT_UNIT_CHOSEN, event => {
    if ((event as CustomEvent).detail.question_key === key) refresh();
  });
  const restore = () => {
    if (!input.value && part.internal_field) input.value = String(inputEngine.answers()[part.internal_field] ?? part.default_answer?.value ?? "");
    refresh();
  };
  inputRefresh.set(part, restore);
  restore();
}

function mountAmount(part: InputPart, input: HTMLInputElement): void {
  const context = { locale: document.documentElement.lang || navigator.language || "en-US" };
  const format = (value: string) => formatValue(value, "thousands", context);
  const digits = new Map<string, string>();
  const localDigits = Array.from("0123456789", digit => {
    const local = format(digit) || digit;
    digits.set(local, digit);
    digits.set(digit, digit);
    return local;
  });
  const readDigits = (text: string) => Array.from(text, ch => digits.get(ch) ?? "").join("");
  function display(raw: string): string {
    if (!/^\d+$/.test(raw)) return raw;
    const formatted = format(raw);
    if (readDigits(formatted) === raw) return formatted;
    // Number drops leading zeroes and can round long amounts. Reuse the
    // shared formatter's grouping for this length with the visitor's exact digits.
    let index = 0;
    const pattern = format("1".padEnd(raw.length, "0"));
    return Array.from(pattern, ch => digits.has(ch) ? localDigits[Number(raw[index++])]! : ch).join("") || raw;
  }

  // As in l2/client/units.ts:150–162, only the original input feeds the engine.
  // Clone its appearance, keyboard and accessible label inside the currency prefix's wrapper.
  const focused = document.activeElement === input;
  const proxy = input.cloneNode(false) as HTMLInputElement;
  proxy.removeAttribute("data-lg-input");
  input.after(proxy);
  // Keep the engine's focus target reachable while giving it no visible box.
  Object.assign(input.style, { position: "absolute", transform: "scale(0)", pointerEvents: "none" });
  input.tabIndex = -1;
  input.setAttribute("aria-hidden", "true");
  const focusProxy = () => proxy.focus({ preventScroll: true });
  input.addEventListener("focus", focusProxy);
  // The engine marks the original field when Continue reports a validation error.
  if (typeof MutationObserver !== "undefined") {
    new MutationObserver(() => { proxy.ariaInvalid = input.getAttribute("aria-invalid"); })
      .observe(input, { attributes: true, attributeFilter: ["aria-invalid"] });
  }
  function sync() {
    const formatted = display(input.value);
    if (proxy.value !== formatted) proxy.value = formatted;
  }
  input.addEventListener("input", sync);
  input.addEventListener("change", sync);
  function placeCaret(digitsBefore: number, forwardDelete: boolean) {
    let position = 0;
    for (const ch of proxy.value) {
      const digit = digits.has(ch);
      if (digitsBefore === 0 && (digit || !forwardDelete)) break;
      if (digit) digitsBefore--;
      position += ch.length;
    }
    proxy.setSelectionRange(position, position);
  }
  function edit(event: Event) {
    event.stopPropagation();
    const typed = proxy.value;
    const before = readDigits(typed.slice(0, proxy.selectionStart ?? typed.length)).length;
    input.value = readDigits(typed);
    input.dispatchEvent(new Event(event.type, { bubbles: true }));
    if (proxy.value !== typed) placeCaret(before, (event as InputEvent).inputType === "deleteContentForward");
  }
  proxy.addEventListener("input", edit);
  proxy.addEventListener("change", edit);
  function restore() {
    const stored = inputEngine?.answers()[part.internal_field ?? ""] ?? part.default_answer?.value;
    if (typeof stored === "string" || typeof stored === "number") input.value = String(stored);
    sync();
  }
  inputRefresh.set(part, restore);
  const caret = input.selectionStart;
  restore();
  if (focused) {
    focusProxy();
    placeCaret(caret ?? input.value.length, false);
  }
}

type ShowDate = (iso: string) => void;

function dateWheel(host: HTMLElement, label: string, limit: number, edit: ShowDate): ShowDate {
  const wheel = host.appendChild(document.createElement("div"));
  wheel.className = "l1-wheel";
  wheel.tabIndex = 0;
  wheel.setAttribute("role", "spinbutton");
  wheel.setAttribute("aria-label", label);
  wheel.setAttribute("aria-valuemin", "0");
  wheel.setAttribute("aria-valuemax", String(limit));
  const start = label === "Year" ? new Date().getFullYear() : 1;
  let low = 1, high = 0, selected = "";
  let rows: string[] = [];
  const align = () => { wheel.scrollTop = rows.indexOf(selected) * 44; };
  function show(value: string, snap = true) {
    const n = Number(value) || start;
    // Extend the year list at either edge, keeping all four-digit years reachable.
    if (!rows.length || Boolean(value) !== Boolean(selected) || (n <= low && low > 1) || (n >= high && high < limit)) {
      low = Math.max(1, n - 60); high = Math.min(limit, n + 60);
      rows = Array.from({ length: high - low + 1 }, (_, i) => String(low + i).padStart(label === "Year" ? 4 : 2, "0"));
      if (!value) rows.splice(start - low, 0, "");
      wheel.innerHTML = rows.map(v => `<span data-value="${v}">${v || label}</span>`).join("");
      snap = true;
    }
    selected = value;
    wheel.querySelector("[aria-current]")?.removeAttribute("aria-current");
    wheel.children[rows.indexOf(value)]?.setAttribute("aria-current", "true");
    wheel.setAttribute("aria-valuenow", String(Number(value)));
    wheel.setAttribute("aria-valuetext", value || "Not set");
    if (snap) align();
  }
  function choose(value: string | null | undefined, snap: boolean) {
    if (value == null || value === selected) return;
    show(value, snap);
    edit(value);
  }
  wheel.addEventListener("click", e => choose((e.target as HTMLElement).getAttribute("data-value"), true));
  wheel.addEventListener("scroll", () => { if (wheel.clientHeight !== 0) choose(rows[Math.round(wheel.scrollTop / 44)], false); });
  wheel.addEventListener("keydown", e => {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    choose(rows[rows.indexOf(selected) + (e.key === "ArrowDown" ? 1 : -1)], true);
  });
  // Sections and conditional parts can be hidden when the pack first mounts.
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(align).observe(wheel);
  return show;
}

function dateCalendar(host: HTMLElement, input: HTMLInputElement, save: ShowDate): ShowDate {
  host.innerHTML = '<div class="l1-date-nav"><button type="button" aria-label="Previous month">‹</button><strong aria-live="polite"></strong><button type="button" aria-label="Next month">›</button></div><div class="l1-date-days"></div>';
  const [prev, next] = Array.from(host.querySelectorAll("button"));
  const grid = host.querySelector<HTMLElement>(".l1-date-days")!;
  const min = input.getAttribute("min") || "0001-01-01", max = input.getAttribute("max") || "9999-12-31";
  let month: Date;
  function draw() {
    const prefix = month.toISOString().slice(0, 7);
    prev!.disabled = prefix <= min.slice(0, 7); next!.disabled = prefix >= max.slice(0, 7);
    host.querySelector("strong")!.textContent = month.toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" });
    let days = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map(s => `<span>${s}</span>`).join("") + "<span></span>".repeat(month.getUTCDay());
    for (let day = 1; day <= 31; day++) {
      const iso = prefix + "-" + String(day).padStart(2, "0");
      if (isoDateMillis(iso) === undefined) break;
      days += `<button type="button" aria-label="${iso}" aria-pressed="${iso === input.value}"${iso < min || iso > max ? " disabled" : ""}>${day}</button>`;
    }
    grid.innerHTML = days;
  }
  [prev!, next!].forEach((button, i) => button.addEventListener("click", () => {
    month.setUTCMonth(month.getUTCMonth() + (i ? 1 : -1)); draw();
  }));
  grid.addEventListener("click", e => {
    const day = (e.target as HTMLElement).closest("button");
    if (!day || day.hasAttribute("disabled")) return;
    grid.querySelector('[aria-pressed="true"]')?.setAttribute("aria-pressed", "false");
    day.setAttribute("aria-pressed", "true");
    save(day.getAttribute("aria-label")!);
  });
  return iso => {
    const today = new Date().toISOString().slice(0, 10);
    const start = isoDateMillis(iso) !== undefined ? iso : (today < min ? min : today > max ? max : today);
    month = new Date(start.slice(0, 7) + "-01"); draw();
  };
}

function orderDateByCountry(host: HTMLElement): void {
  const [day, month, year] = Array.from(host.children);
  const controls: Record<string, Element | undefined> = { day, month, year, relatedYear: year };
  function applyLocale(locale: string): boolean {
    let parts: Intl.DateTimeFormatPart[];
    try { parts = new Intl.DateTimeFormat(locale).formatToParts(); }
    catch { return false; }
    const order = parts.map(({ type }) => controls[type]).filter((el): el is Element => el !== undefined);
    if (order.length !== 3) return false;
    if (order.every((el, i) => host.children[i] === el)) return true;

    // Keep the active control attached so a late country preserves focus and in-progress typing.
    let anchor = order.find(el => el === document.activeElement) ?? null;
    for (const control of order) {
      if (control === anchor) anchor = null;
      else {
        const scrollTop = control.scrollTop;
        host.insertBefore(control, anchor);
        control.scrollTop = scrollTop;
      }
    }
    return true;
  }

  const lang = document.documentElement.lang;
  if (!lang || !applyLocale(lang)) applyLocale(navigator.language || "en-US");
  const countryRef = "ready:visitor_country";
  function readCountry(event?: Event) {
    // pack.ts:159 announces l1 boot with []; resolve.ts:156 announces the visitor response.
    const ids = (event as CustomEvent<{ ids: string[] }> | undefined)?.detail?.ids;
    if (ids?.length && !ids.includes(countryRef)) return;
    const country = window.__LG_DYN__.vars(countryRef);
    if (country === undefined) return;
    window.removeEventListener(EVENT_DYN_VARS, readCountry);
    if (typeof country === "string" && /^[a-z]{2}$/i.test(country)) applyLocale("en-" + country);
  }
  window.addEventListener(EVENT_DYN_VARS, readCountry);
  readCountry();
}

function mountDateLook(part: InputPart, input: HTMLInputElement, look: string): void {
  const order = look === "day_month_year_boxes" || look === "scroll_wheels" ? part.dyn?.date_look?.date_order : undefined;
  const host = document.createElement("div");
  host.className = "l1-date-look";
  host.setAttribute("data-look", look);
  for (const prop of ["width", "marginLeft", "marginRight"] as const) host.style[prop] = input.style[prop];
  input.after(host);
  input.style.display = "none";
  input.tabIndex = -1;
  input.setAttribute("aria-hidden", "true");
  let writing = false;
  function save(iso: string) {
    writing = true;
    input.value = iso;
    for (const type of ["input", "change"]) input.dispatchEvent(new Event(type, { bubbles: true }));
    writing = false;
  }
  const segments = ["", "", ""];
  const shows: ShowDate[] = [];
  if (look === "calendar_on_page") shows.push(dateCalendar(host, input, save));
  else ["Day", "Month", "Year"].forEach((label, i) => {
    if (look === "year_only" && i !== 2) return;
    const edit = (value: string) => {
      segments[i] = value;
      const [day, month, year] = segments;
      const iso = look === "year_only" ? year + "-07-01" : `${year}-${month!.padStart(2, "0")}-${day!.padStart(2, "0")}`;
      save(Number(year) > 0 && isoDateMillis(iso) !== undefined ? iso : "");
    };
    const limit = [31, 12, 9999][i]!;
    let show: ShowDate;
    if (look === "scroll_wheels") show = dateWheel(host, label, limit, edit);
    else {
      const box = host.appendChild(document.createElement("input"));
      box.setAttribute("type", "number");
      box.inputMode = "numeric"; box.min = "1"; box.max = String(limit);
      box.className = "lg-input"; box.placeholder = label; box.setAttribute("aria-label", label);
      box.addEventListener("input", () => {
        edit(box.value);
        const complete = i === 2 ? order === "by_country" && /^\d{4}$/.test(box.value) : /^\d{2}$/.test(box.value);
        if (complete && +box.value > 0 && +box.value <= limit) {
          const boxes = Array.from(host.querySelectorAll("input"));
          boxes[boxes.indexOf(box) + 1]?.focus();
        }
      });
      show = value => { box.value = value; };
    }
    shows.push(iso => { segments[i] = iso.split("-")[2 - i] || ""; show(segments[i]!); });
  });
  if (order === "month_day_year") host.insertBefore(host.children[1]!, host.children[0]!);
  else if (order === "by_country") orderDateByCountry(host);
  const sync = () => { if (!writing) shows.forEach(show => show(input.value)); };
  input.addEventListener("input", sync);
  input.addEventListener("change", sync);
  const restore = () => {
    const stored = inputEngine?.answers()[part.internal_field ?? ""] ?? part.default_answer?.value;
    if (typeof stored === "string") input.value = stored;
    sync();
    const clear = input.closest(".l1-date-box")?.querySelector("button[aria-label=Clear]") as HTMLButtonElement | null;
    if (clear) clear.hidden = !input.value;
  };
  inputRefresh.set(part, restore);
  restore();
}

export const hooks: Partial<LgDynHooks> = {
  boot(api) { inputEngine = api; emailChecks.clear(); },
  beforeNext: checkEmailEndings,
  answer(key) { for (const repaint of numericAnswers) repaint(key); },
  screenEnter(_index, section) {
    for (const part of section.components) {
      inputRefresh.get(part)?.();
      const line = liveLines.get(part);
      if (line) {
        line.refresh();
        window.addEventListener(EVENT_DYN_VARS, line.refresh);
      }
    }
  },
  screenLeave(_index, section) {
    for (const part of section.components) {
      const line = liveLines.get(part);
      if (line) {
        window.removeEventListener(EVENT_DYN_VARS, line.refresh);
        line.stopCount?.();
      }
    }
  },
  decorateSection(section: LgDynSection, el) {
    // Flattening retains these child objects, including children with no dyn.
    for (const grid of section.lgGrids ?? []) {
      const message = requiredMessage(grid);
      if (message) grid.children?.forEach(child => gridMessages.set(child, message));
    }
    for (const part of section.components) bindRangeError(part, el);
  },
  formatText(text, part: InputPart, code?: LgValidationCode) {
    if (text === REQUIRED_MSG && (code === undefined || code === "required")) return requiredMessage(part);
  },
  decorateComponent(part: InputPart, el) {
    const under = part.dyn?.live_line?.live_line_under;
    if (under && (part.type === "NumberInputQuestion" || part.type === "DateQuestion")) {
      const input = el.tagName === "INPUT" ? el as HTMLInputElement : el.querySelector<HTMLInputElement>("input[data-lg-input]");
      if (input) mountLiveLine(part, input, under);
    }
    if (part.dyn?.input_look?.text_box === "centre") addInputStyles("data-l1-align-styles", centreCss);
    if (part.type === "QuestionGrid" || part.type === "Stack") {
      decorateGroup(part, el);
    } else if (part.type === "NumberRangeQuestion") {
      decorateSlider(part, el);
    } else if (part.type === "NumberInputQuestion" && part.dyn?.number_look?.look === "stepper") {
      const input = el.tagName === "INPUT" ? el as HTMLInputElement : el.querySelector<HTMLInputElement>("input[data-lg-input]");
      if (input) mountNumberStepper(part, input);
    } else if (part.type === "AddressAutocompleteQuestion") {
      decorateLayout(part, el);
      decorateLookup(el, part.dyn?.answer_motion?.lookup_fills_boxes);
    } else if (part.type === "NameFieldsGroup") {
      const look = part.dyn?.input_look;
      if (look?.name_full) {
        if (!inputRefresh.has(part)) mountFullName(part, el);
      } else if (look?.name_layout) {
        addInputStyles("data-l1-name-layout-styles", nameLayoutCss);
      }
    } else if (part.type === "PhoneInputQuestion" && part.dyn?.phone_country?.country?.picker === "flag_and_code") {
      const input = el.tagName === "INPUT" ? el as HTMLInputElement : el.querySelector<HTMLInputElement>('input[type="tel"]');
      if (input) mountPhoneCountry(part, input, part.dyn.phone_country.country);
    } else if (part.type === "EmailInputQuestion" && part.dyn?.email_check) {
      const check = part.dyn.email_check;
      if (part.internal_field && check.blocked_domains?.length) {
        emailChecks.set(el, { part, field: part.internal_field, domains: check.blocked_domains });
      }
      if (check.suggest_fix_common === true && !inputRefresh.has(part)) {
        const input = el.tagName === "INPUT" ? el as HTMLInputElement : el.querySelector<HTMLInputElement>('input[type="email"]');
        if (input) mountEmailSuggestion(part, input, check.blocked_domains ?? []);
      }
    } else if (part.type === "ZIPInputQuestion" && part.dyn?.zip_town?.show_town_under === true && !inputRefresh.has(part)) {
      const input = el.tagName === "INPUT" ? el as HTMLInputElement : el.querySelector<HTMLInputElement>("input[data-lg-input]");
      if (input) mountZipTown(part, input);
    } else if (part.type === "FreeTextQuestion" && part.dyn?.input_look?.box_size === "several_lines") {
      const input = el.tagName === "INPUT" ? el as HTMLInputElement : el.querySelector<HTMLInputElement>("input[data-lg-input]");
      if (input) mountSeveralLines(input);
    } else if (part.type === "CurrencyInputQuestion" && part.dyn?.input_look?.format === "thousands" && !inputRefresh.has(part)) {
      const input = el.querySelector<HTMLInputElement>("input[data-lg-input]");
      if (input) mountAmount(part, input);
    } else if (part.type === "DateQuestion") {
      const date = part.dyn?.date_look;
      const clear = part.dyn?.input_look?.clear_button_box;
      if (!date?.look && !clear && !date?.add_no_specific) return;
      const input = el.tagName === "INPUT" ? el as HTMLInputElement : el.querySelector<HTMLInputElement>('input[type="date"]');
      if (!input) return;
      if (date?.add_no_specific) mountNoSpecificDate(input, date.no_date_label ?? "No specific date");
      if (clear) decorateDate(input);
      if (date?.look && !inputRefresh.has(part)) mountDateLook(part, input, date.look);
    }
  },
};
