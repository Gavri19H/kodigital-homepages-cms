// l1-stepper pack: the Number stepper look and the live line under a Number or
// Date answer. Split from l1-inputs (L5b-INT4-1) so only funnels that store
// number_look "stepper" or live_line download this code. Both stay in one pack
// so a part with both keeps today's order: live line first, then the stepper.
import { isAnswered } from "../../../runtime/dependencies";
import { validateValue } from "../../../runtime/validation";
import type { LgDynEngineApi, LgDynHooks, LgDynRuntime } from "../../client/hooks";
import { fromStored, UNIT_EXACT_PREFIX } from "../../l2/shared/units-math";
import { countUpText, parseNumberTokens } from "../../l3/client/count-up-core";
import { DYN_READY_GLOBAL, EVENT_DYN_VARS, EVENT_UNIT_CHOSEN, GLOBAL_TEXT } from "../../shared/actions";
import { finiteNumber, isoDateMillis } from "../calc";
import type { Spans } from "./fill";
import { addPackStyles } from "./input-styles";
import type { InputPart, LiveLineUnder } from "./inputs";

declare const window: Window & {
  __LG_DYN__: LgDynRuntime;
  [DYN_READY_GLOBAL]?: Record<string, unknown>;
  [GLOBAL_TEXT]?: { fill(text: string, spans: Spans): string };
};

const addInputStyles = (marker: string, rules: string) => addPackStyles("lg-dyn-l1-stepper", marker, rules);
const inputRefresh = new WeakMap<InputPart, () => void>();
const numericAnswers = new Set<(key: string) => void>();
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

export const hooks: Partial<LgDynHooks> = {
  boot(api) { inputEngine = api; },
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
  decorateComponent(part: InputPart, el) {
    if (part.type !== "NumberInputQuestion" && part.type !== "DateQuestion") return;
    const input = el.tagName === "INPUT" ? el as HTMLInputElement : el.querySelector<HTMLInputElement>("input[data-lg-input]");
    if (!input) return;
    const under = part.dyn?.live_line?.live_line_under;
    if (under) mountLiveLine(part, input, under);
    if (part.type === "NumberInputQuestion" && part.dyn?.number_look?.look === "stepper") mountNumberStepper(part, input);
  },
};
