// l1-slider pack: the slider looks (number format, ruler, value display, track
// thickness, drag motion). Split from l1-inputs (L5b-INT4-1) so only funnels
// that store slider_look download this code.
import type { LgDynEngineApi, LgDynHooks, LgDynRuntime } from "../../client/hooks";
import { countUpInTurn, parseNumberTokens, type CountText } from "../../l3/client/count-up-core";
import { DYN_READY_GLOBAL, EVENT_DYN_VARS, GLOBAL_TEXT } from "../../shared/actions";
import { formatForRef, type Spans } from "./fill";
import { addPackStyles } from "./input-styles";
import type { InputPart } from "./inputs";

declare const window: Window & {
  __LG_DYN__: LgDynRuntime;
  [DYN_READY_GLOBAL]?: Record<string, unknown>;
  [GLOBAL_TEXT]?: { fill(text: string, spans: Spans): string; format(value: unknown, format: string, ref?: string): string };
};

const addInputStyles = (marker: string, rules: string) => addPackStyles("lg-dyn-l1-slider", marker, rules);
let inputEngine: LgDynEngineApi | undefined;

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
const sliderKeys = new Set<string>();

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
  keys.forEach(key => sliderKeys.add(key));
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

export const hooks: Partial<LgDynHooks> = {
  boot(api) { inputEngine = api; },
  answer(key) { for (const repaint of numericAnswers) repaint(key); },
  // The engine has just drawn the stored answers (engine.ts paint).
  screenEnter() { for (const repaint of numericAnswers) sliderKeys.forEach(repaint); },
  takenBack(keys) { for (const repaint of numericAnswers) keys.forEach(repaint); },
  decorateComponent(part: InputPart, el) {
    if (part.type === "NumberRangeQuestion") decorateSlider(part, el);
  },
};
