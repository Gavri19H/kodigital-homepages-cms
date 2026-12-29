import type { LgPublicConfig } from "../../../runtime/state";
import type { LgDynHooks, LgDynRuntime } from "../../client/hooks";
import type { answerRefNames } from "../../l1/answer-key";
import type { ScopedVars } from "../../l1/client/fill";
import { notifyVars } from "../../l1/client/resolve";
import { countUpIsOn } from "../../l3/client/count-up";
import { countUpText, parseNumberTokens } from "../../l3/client/count-up-core";
import { DYN_READY_GLOBAL, EVENT_DYN_VARS, EVENT_UNIT_CHOSEN, EVENT_VISUAL_FINISHED } from "../../shared/actions";
import { markRuleHost } from "../../shared/part-rule";
import type { ValueRef, VisualKind, VisualProps } from "../visual-model";
import type { BarChartOptions } from "../../r6-p10/bars";
import type { VisualChartOptions } from "../../r6-p10/visuals";
import type { ChartEffects } from "../../r6-p10/client/pack";
import type { TextComponent, VisualFormatters } from "./pack-text";

// The worker writes these palette names to :root. Keep the same fallbacks
// for a document with no Visuals declarations (e.g. an editor preview).
const paletteDefaults = {
  line: "primary", fill: "primary-wash", good: "success", mid: "accent",
  bad: "error", labels: "text", track: "border", highlight: "accent",
};
export type VisualToken = keyof typeof paletteDefaults;
type ChartOptions = BarChartOptions & VisualChartOptions;

export function themeColor(token: VisualToken, theme: Pick<CSSStyleDeclaration, "getPropertyValue"> = getComputedStyle(document.documentElement)): string {
  const name = theme.getPropertyValue(`--lg-dyn-visuals-${token}`).trim() || paletteDefaults[token];
  if (name === "text") return "currentColor";
  return name.startsWith("#") ? name : `var(--lg-${name})`;
}

interface VisualComponent extends TextComponent {
  dyn_id?: string;
  dyn?: TextComponent["dyn"] & { count_up?: { from?: number }; chart?: ChartOptions };
}

export interface VisualCtx {
  /** The registered part element. Its visualRoot reserves space for the drawing. */
  host: HTMLElement;
  comp: VisualComponent;
  props: VisualProps;
  chart?: ChartOptions;
  effects?: ChartEffects;
  question?(ref: string): ReturnType<VisualFormatters["question"]>;
  ease?(t: number): number;
  section: string;
  answers(): Readonly<Record<string, unknown>>;
  value(ref?: ValueRef): number | undefined;
  publishShownCount(count: number): void;
  nonnumericLabel(ref?: ValueRef): string | undefined;
  text(raw?: string): string;
  format(value: unknown, ref?: ValueRef, defaultFormat?: string, fallback?: string): string;
  /** Prepare the formatted number once. Its drawer supplies the fill progress. */
  countUp?(el: HTMLElement, value: string, prefix?: string, suffix?: string): (progress: number) => void;
  resetColors?(): void;
  color(token: VisualToken | "card_background" | "button_primary_text"): string;
  svg(tag: string, attrs: Record<string, string | number>): SVGElement;
  reduced: boolean;
}

// A drawer with a value scale can report exactly how much it painted on this frame.
export type Drawer = (ctx: VisualCtx) => { seconds?: number; frame(t: number, refreshing?: boolean, elapsed?: number): number | void };
declare const window: Window & {
  __LG_DYN__: LgDynRuntime & {
    l6Drawers?: Map<VisualKind, Drawer>;
    l6Text: VisualFormatters;
    chartEffects?: ChartEffects;
    answerRefNames: typeof answerRefNames;
  };
  [DYN_READY_GLOBAL]?: Record<string, unknown>;
};
// Each pack is a separate script. Keep one drawer registry per page runtime.
// Node imports of chart helpers use a local registry.
const drawers = typeof window === "undefined"
  ? new Map<VisualKind, Drawer>()
  : (window.__LG_DYN__.l6Drawers ??= new Map<VisualKind, Drawer>());
export function registerDrawer(kind: VisualKind, drawer: Drawer): void {
  drawers.set(kind, drawer);
}

export function visualRoot(host: HTMLElement): HTMLElement {
  return host.querySelector<HTMLElement>(".lg-dyn-visual") ?? host;
}

export function targetFraction(ctx: VisualCtx, value?: number): number {
  const end = ctx.value(ctx.props.end) ?? 0;
  const max = ctx.props.max ? ctx.value(ctx.props.max) : end;
  const min = ctx.props.kind === "ring" && ctx.props.start ? ctx.value(ctx.props.min) ?? 0 : 0;
  return max === undefined || max === min ? 0 : Math.min(1, Math.max(0, ((value ?? end) - min) / (max - min)));
}

function numericValue(raw: unknown): number {
  return typeof raw === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw) ? Date.parse(raw) : Number(raw);
}

function fillProgress(t: number, curve: VisualProps["fill"]["curve"]): number {
  if (curve === "slows_end") return 1 - (1 - t) ** 2;
  if (curve === "stops_starts_like_real") {
    // Two short waits at 37.5% and 75%, then a final run to the deadline.
    if (t < 0.375) return Math.min(1.5 * t, 0.375);
    if (t < 0.75) return Math.min(0.375 + 1.5 * (t - 0.375), 0.75);
  }
  return t;
}

// Item-scoped picks (a ranked list's position and count, l3/client/limit.ts)
// read the element being filled. A Visual reads them for its own part.
function scoped<T>(runtime: LgDynRuntime, host: HTMLElement, read: () => T): T {
  const vars = runtime.vars as ScopedVars;
  const before = vars.at;
  vars.at = host;
  try {
    return read();
  } finally {
    vars.at = before;
  }
}

function context(runtime: LgDynRuntime, comp: VisualComponent, props: VisualProps, host: HTMLElement, root: HTMLElement, part: string,
  answers: VisualCtx["answers"], config?: LgPublicConfig): VisualCtx {
  const override = "--lg-dyn-visual-line";
  // The part's own colour is fixed when it renders. An inherited one is read
  // per draw: a ranked list item can set or change it after this part rendered.
  const own = root.style.getPropertyValue(override);
  const colors = new Map<VisualToken, string>();
  // CR-S3-3: tokens are read on the chart's own root first, so a look's chart colours written on the chart host reach
  // the drawers; with nothing stored there the page root's values are read as before.
  const chartStyle = getComputedStyle(root), pageStyle = getComputedStyle(document.documentElement);
  const theme = { getPropertyValue: (name: string) => chartStyle.getPropertyValue(name).trim() || pageStyle.getPropertyValue(name) };
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const option = comp.dyn?.count_up;
  const spans = comp.dyn?.vars?.spans ?? {};
  const text = window.__LG_DYN__.l6Text;
  const values = new Map<string, unknown>();
  const formats = new Map<string, string | undefined>();
  // Older value picks can have a standalone span. A token in authored text
  // chooses the format for that occurrence only, even when it uses the same ref.
  let authored: string | undefined;
  for (const [key, { var: ref, format }] of Object.entries(spans)) {
    if (!format || (authored ??= JSON.stringify([props, comp.dyn?.chart?.ring_caption])).includes(`{{v:${key}}}`)) continue;
    formats.set(ref, formats.has(ref) && formats.get(ref) !== format ? undefined : format);
  }
  return {
    host, comp, props, answers, chart: comp.dyn?.chart,
    get effects() { return comp.dyn?.chart && window.__LG_DYN__.chartEffects; },
    question: ref => text.question(ref, config),
    ease: t => fillProgress(t, props.fill.curve),
    countUp: (props.kind === "bars" || props.kind === "scale") && countUpIsOn(option)
      ? (el, value, prefix = "", suffix = "") => {
        const tokens = parseNumberTokens(value);
        const from = option.from ?? 0;
        return progress => {
          const label = prefix + countUpText(value, tokens, from, motion.matches ? 1 : progress) + suffix;
          if (el.textContent !== label) el.textContent = label;
        };
      } : undefined,
    section: host.closest("[data-lg-section-id]")?.getAttribute("data-lg-section-id") ?? "",
    get reduced() { return motion.matches; },
    value(ref) {
      if (!ref) return undefined;
      const raw = "num" in ref ? ref.num : scoped(runtime, host, () => runtime.vars(ref.var));
      if ("var" in ref) values.set(ref.var, raw);
      const n = numericValue(raw);
      return Number.isFinite(n) ? n : undefined;
    },
    publishShownCount(count) {
      const [name] = window.__LG_DYN__.answerRefNames({ question_id: part });
      if (!this.section || !name) return;
      const ref = `ready:bars_shown_${this.section}_${name}`;
      const ready = window[DYN_READY_GLOBAL] ??= {};
      if (ready[ref] === count) return;
      ready[ref] = count;
      // Value listeners can redraw this same chart. Finish its current draw first.
      void Promise.resolve().then(() => notifyVars([ref]));
    },
    nonnumericLabel(ref) {
      if (!ref || !("var" in ref)) return;
      const raw = values.get(ref.var);
      if (raw == null || Number.isFinite(numericValue(raw))) return;
      const chosen = ref.format ?? formats.get(ref.var) ?? (text.question(ref.var, config)?.choices?.length && "words");
      if (chosen === "words" || chosen === "as_is") {
        return this.format(raw, ref);
      }
    },
    text(raw = "") {
      return scoped(runtime, host, () => text.fill(raw, spans, runtime, config, comp));
    },
    format(value, ref, defaultFormat, fallback = String(value)) {
      const pick = ref && "var" in ref ? ref : undefined;
      const key = pick?.var;
      const chosen = pick && (pick.format ?? formats.get(pick.var));
      const source = key ? text.question(key, config) : undefined;
      const raw = key ? values.get(key) : undefined;
      // The date axis supplies its own automatic Now/month labels. Direct
      // operand labels use the same date, timer and choice defaults as spans.
      const fallbackFormat = defaultFormat ?? (key ? "unit_visitor" : "as_is");
      const format = chosen ?? (key && defaultFormat !== "as_is"
        ? text.automaticFormat(key, source, raw, fallbackFormat) : fallbackFormat);
      let input: unknown = value;
      if (key && typeof value === "number") {
        // Geometry uses numbers. The shared word formatter matches the original typed
        // choice ID exactly, and its date formats accept ISO calendar days.
        if ((format === "words" || format === "as_is") && raw != null && numericValue(raw) === value) input = raw;
        else if (/^(date_|month$|weekday$|year$)/.test(format)) {
          if (raw == null || raw === "") return "";
          const date = new Date(value);
          if (Number.isFinite(date.getTime())) input = date.toISOString().slice(0, 10);
        }
      }
      const result = text.format(input, format, key, runtime, config, Boolean(chosen || source));
      // Preserve the chart's short date/grouped number if L1 left an unformatted
      // value as-is. An explicit format (including "as_is") always owns its text.
      return result !== undefined && (chosen || result !== String(value)) ? result : fallback;
    },
    resetColors() { colors.clear(); },
    color(token) {
      if (token === "card_background") return "var(--lg-dyn-role-card_background,var(--lg-card))";
      if (token === "button_primary_text") return "var(--lg-dyn-role-button_primary_text)";
      let value = colors.get(token);
      if (value === undefined) {
        const picked = token === "line" && (own || chartStyle.getPropertyValue(override)).trim();
        value = picked || themeColor(token, theme);
        colors.set(token, value);
      }
      return value;
    },
    svg(tag, attrs) {
      const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
      for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value));
      return el;
    },
  };
}

function visual(runtime: LgDynRuntime, ctx: VisualCtx, root: HTMLElement, part: string, drawer: Drawer) {
  const { host } = ctx;
  const { fill, kind, title } = ctx.props;
  function caption(attribute: string) {
    const el = host.querySelector<HTMLElement>(`[${attribute}]`) ?? document.createElement("div");
    el.setAttribute(attribute, "");
    el.style.color = ctx.color("labels");
    return el;
  }
  const count = fill.show === "none" ? undefined : caption("data-lg-dyn-count");
  const message = fill.messages?.length ? caption("data-lg-dyn-message") : undefined;
  message?.setAttribute("aria-live", "polite");
  let lastMessage = message?.textContent;
  let seconds = fill.seconds;

  // Snapshot the picked values and text for a draw, outside the frame loop.
  function prepare(initial = false) {
    if (!initial) ctx.resetColors?.();
    root.textContent = "";
    if (title?.trim()) root.setAttribute("aria-label", ctx.text(title) || kind);
    // Drawers can position the shared count. Its normal flow follows the drawing.
    if (count) root.appendChild(count);
    const drawing = drawer(ctx);
    seconds = drawing.seconds ?? fill.seconds;
    if (count) root.appendChild(count);
    if (message && message.parentNode !== host) host.appendChild(message);
    const caption = count?.hidden ? undefined : count;
    const percent = fill.show === "percent";
    const endRef = ctx.props.end ?? (kind === "scale" ? ctx.props.start : undefined);
    const endValue = caption && !percent ? ctx.value(endRef) : undefined;
    const end = endValue ?? 0;
    const from = kind === "ring" && !percent && ctx.props.start ? ctx.value(ctx.props.start) ?? 0 : 0;
    const nonnumeric = caption && !percent ? ctx.nonnumericLabel(endRef) : undefined;
    const numbers = caption && !percent ? new Intl.NumberFormat(document.documentElement.lang || undefined) : undefined;
    const countUp = caption && numbers && endValue !== undefined
      ? ctx.countUp?.(caption, ctx.format(end, endRef, undefined, numbers.format(end))) : undefined;
    const messages = fill.messages?.map(raw => ctx.text(raw));
    let fallbackFraction: number | undefined;
    let lastCount: number | undefined;
    return (t: number, refreshing?: boolean, elapsed = t) => {
      const drawn = drawing.frame(t, refreshing, elapsed);
      const fixedCount = kind === "ring" && ctx.chart?.number_counts === "off";
      const countProgress = fixedCount ? 1 : t;
      if (countUp) countUp(countProgress);
      else if (caption) {
        let n = from + (end - from) * countProgress;
        if (percent) {
          if (fill.mode === "time" || (drawn === undefined && ctx.props.max === undefined)) n = Math.floor(100 * countProgress);
          else {
            const fraction = fixedCount ? (fallbackFraction ??= targetFraction(ctx)) : drawn ?? t * (fallbackFraction ??= targetFraction(ctx));
            n = Math.round(100 * fraction);
          }
        }
        if (n !== lastCount) {
          const value = percent
            ? ctx.format(n / 100, undefined, "percent", `${n}%`)
            : nonnumeric ?? ctx.format(n, endRef, undefined, numbers!.format(Number.isInteger(end) ? Math.round(n) : n));
          if (caption.textContent !== value) caption.textContent = value;
          lastCount = n;
        }
      }
      if (message && messages) {
        const label = messages[Math.min(Math.floor(t * messages.length), messages.length - 1)]!;
        if (lastMessage !== label) {
          message.textContent = label;
          lastMessage = label;
        }
      }
      return drawn ?? t;
    };
  }

  let frame = prepare(true);
  let progress = 0;
  let linearProgress = 0;
  function draw(t: number, refreshing?: boolean, elapsed = t) {
    progress = t;
    linearProgress = elapsed;
    return frame(t, refreshing, elapsed);
  }
  const instant = kind === "line" && ctx.chart?.line_draws === "instant";
  draw(instant ? 1 : 0);
  let raf: number | undefined;
  let timer: number | undefined;
  let deadline = 0;
  let start = 0;
  let duration = 0;
  // While a pop-up is open: when it opened, and whether the fill or only its finish was waiting.
  let held: number | undefined;
  let heldFill = false;
  let heldFinish = false;
  let visit: { percent: number; peak: number; announcing: boolean; finished: boolean } | undefined;

  function announce(painted = 0) {
    const current = visit;
    if (!current) return;
    current.peak = Math.max(current.peak, painted);
    if (current.announcing) return;
    current.announcing = true;
    // Compare fractions directly: 29 / 100 is reached at .29 even though .29 * 100 is below 29.
    while (visit === current && held === undefined && current.percent < 100 && (current.percent + 1) / 100 <= current.peak) {
      const detail = { part, section: ctx.section, percent: ++current.percent };
      window.dispatchEvent?.(new CustomEvent("part_percent", { detail }));
    }
    current.announcing = false;
  }

  function cancelPending() {
    if (raf !== undefined) cancelAnimationFrame(raf);
    if (timer !== undefined) clearTimeout(timer);
    raf = timer = undefined;
  }
  function finish() {
    raf = timer = undefined;
    const current = visit;
    if (!current) return;
    if (!current.finished) {
      current.finished = true;
      host.dispatchEvent(new CustomEvent(EVENT_VISUAL_FINISHED, { bubbles: true, detail: { part, section: ctx.section } }));
    }
    if (visit === current && kind === "ring" && ctx.chart?.ring_repeat === "loop" && duration > 0 && !ctx.reduced) {
      start = performance.now();
      deadline = start + duration;
      draw(0);
      if (held === undefined) requestTick();
      else { held = start; heldFill = true; heldFinish = false; }
    }
  }
  function requestTick() {
    const id = requestAnimationFrame(now => {
      if (raf !== id) return;
      const elapsed = Math.min(1, Math.max(0, (now - start) / duration));
      announce(draw(fillProgress(elapsed, fill.curve), false, elapsed));
      // A percent listener can replace or cancel this frame by answering, pausing or navigating.
      if (raf !== id) return;
      if (elapsed === 1) finish();
      else requestTick();
    });
    raf = id;
  }
  function waitForFinish() {
    timer = setTimeout(finish, Math.max(0, deadline - performance.now()));
  }
  // "Pause while a pop-up is open": the fill and its finish wait for the pop-up.
  function hold(on: boolean) {
    if (!fill.pause_for_popup || on === (held !== undefined)) return;
    const now = performance.now();
    if (on) {
      held = now;
      heldFill = raf !== undefined && progress < 1;
      // The last frame can open a pop-up after painting, while its percent events are delivered.
      heldFinish = timer !== undefined || (raf !== undefined && progress === 1);
      cancelPending();
      return;
    }
    const gap = now - held!;
    held = undefined;
    start += gap;
    deadline += gap;
    if (heldFill) requestTick();
    else if (heldFinish) waitForFinish();
    announce();
  }
  return {
    stop() {
      visit = undefined;
      cancelPending();
    },
    hold,
    enter(section: string, popupOpen: boolean) {
      ctx.section = section;
      frame = prepare();
      held = undefined;
      duration = ctx.reduced || instant ? 0 : seconds * 1000;
      start = performance.now();
      deadline = start + duration;
      // Reduced motion announces only 100, including when a value scale ends below 100%.
      const current = visit = { percent: duration ? 0 : 99, peak: duration ? 0 : 1, announcing: false, finished: false };
      const painted = draw(duration > 0 ? 0 : 1);
      if (duration > 0) requestTick();
      else waitForFinish();
      hold(popupOpen);
      runtime.emit("visual_started", { part, kind, section, visual_name: title?.trim() || kind });
      if (visit === current) announce(painted);
    },
    refresh() {
      if (ctx.chart?.redraw === false) return;
      frame = prepare();
      announce(draw(progress, true, linearProgress));
    },
    answer(keepProgress = false) {
      if (ctx.chart?.redraw === false) return;
      if (held !== undefined || keepProgress) {
        // The answer can change row visibility while the fill stays on its current frame.
        if (kind === "bars" && ctx.props.bars?.items.some(item => item.conditional)) this.refresh();
        return;
      }
      frame = prepare();
      if (raf !== undefined) {
        // Keep the authored finish time without painting over the new answer.
        cancelAnimationFrame(raf);
        raf = undefined;
        waitForFinish();
      }
      announce(draw(1));
    },
  };
}

export function visualHooks(runtime: LgDynRuntime, chartOptions?: boolean): Partial<LgDynHooks> {
  type Visual = ReturnType<typeof visual>;
  // Generated part IDs such as p0 can occur on more than one screen.
  const parts = new Map<string, WeakMap<HTMLElement, Visual>>();
  const visible = new Map<string, Visual[]>();
  let config: LgPublicConfig | undefined;
  let answers: VisualCtx["answers"] = () => ({});
  // The open pop-up's screen (L7 emits these moments on window). Its own Visuals keep running.
  let popup: string | undefined;
  function eachVisible(run: (visit: Visual, section: string) => void) {
    // A percent listener can leave and re-enter this screen during a refresh, answer or resume.
    for (const [section, visits] of Array.from(visible)) {
      for (const visit of visits) {
        if (visible.get(section) !== visits) break;
        run(visit, section);
      }
    }
  }
  function hold(on: boolean) {
    const target = popup;
    eachVisible((v, section) => { if (popup === target && section !== target) v.hold(on); });
  }
  window.addEventListener?.("popup_shown", event => {
    popup = (event as CustomEvent).detail?.popup;
    hold(true);
  });
  // A converted pop-up ends with L7's POPUP_ENDED_EVENT instead of "popup_closed".
  for (const gone of ["popup_closed", "lg-dyn-popup-ended"]) {
    window.addEventListener?.(gone, () => {
      popup = undefined;
      hold(false);
    });
  }
  let unitChange: { key: string; value: string } | undefined;
  window.addEventListener?.(EVENT_UNIT_CHOSEN, event => {
    const key: unknown = (event as CustomEvent).detail?.question_key;
    if (!visible.size || typeof key !== "string") return;
    const before = runtime.vars(`answer:${key}`);
    if (typeof before !== "number" && typeof before !== "string") return;
    // A manual unit switch then emits ready:unit_<field> and a native change
    // with the stored number as input text. Automatic unit selection emits no change.
    const choice = { key, value: String(before) };
    unitChange = choice;
    void Promise.resolve().then(() => { if (unitChange === choice) unitChange = undefined; });
  });
  window.addEventListener?.(EVENT_DYN_VARS, event => {
    const ids = (event as CustomEvent).detail?.ids;
    // L1 dispatches answer-only changes inside the answer hook handled below.
    if (Array.isArray(ids) && ids.length && ids.every(id => typeof id === "string" && id.startsWith("answer:"))) return;
    eachVisible(visit => visit.refresh());
  });
  function leave(section: string) {
    visible.get(section)?.forEach(v => v.stop());
    visible.delete(section);
  }
  return {
    boot(engine) {
      config = engine.config;
      answers = () => engine.answers();
      for (const section of visible.keys()) leave(section);
      parts.clear();
    },
    renderComponent(comp: VisualComponent, host) {
      if (comp.type !== "Visual" || (chartOptions !== undefined && Boolean(comp.dyn?.chart) !== chartOptions)) return false;
      markRuleHost(comp, host);
      const props = comp.props as VisualProps;
      const drawer = drawers.get(props.kind);
      if (!drawer) return true;
      const part = comp.dyn_id ?? host.getAttribute("data-lg-dyn-id") ?? comp.question_id;
      const byHost = parts.get(part) ?? new WeakMap<HTMLElement, Visual>();
      const root = visualRoot(host);
      const ctx = context(runtime, comp, props, host, root, part, answers, config);
      byHost.set(host, visual(runtime, ctx, root, part, drawer));
      parts.set(part, byHost);
      return true;
    },
    screenEnter(_index, section, el) {
      const id = section.section_public_id;
      leave(id);
      const visits: Visual[] = [];
      visible.set(id, visits);
      for (const host of Array.from(el.querySelectorAll<HTMLElement>('[data-lg-dyn="Visual"]'))) {
        const visit = parts.get(host.getAttribute("data-lg-dyn-id")!)?.get(host);
        if (visit) {
          visits.push(visit);
          visit.enter(id, popup !== undefined && popup !== id);
          if (visible.get(id) !== visits) break; // A visual_started listener navigated away.
        }
      }
    },
    screenLeave(_index, section) { leave(section.section_public_id); },
    answer(key, value) {
      if (unitChange?.key === key) {
        const unchanged = (typeof value === "string" || typeof value === "number") && String(value) === unitChange.value;
        unitChange = undefined;
        if (unchanged) return eachVisible(v => v.answer(true));
      }
      eachVisible(v => v.answer());
    },
  };
}
