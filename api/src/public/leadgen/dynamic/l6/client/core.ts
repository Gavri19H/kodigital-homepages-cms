import type { LgPublicConfig } from "../../../runtime/state";
import type { LgDynHooks, LgDynRuntime } from "../../client/hooks";
import type { answerRefNames } from "../../l1/answer-key";
import type { ScopedVars } from "../../l1/client/fill";
import { notifyVars } from "../../l1/client/resolve";
import { DYN_READY_GLOBAL, EVENT_DYN_VARS, EVENT_UNIT_CHOSEN, EVENT_VISUAL_FINISHED } from "../../shared/actions";
import { markRuleHost } from "../../shared/part-rule";
import type { ValueRef, VisualKind, VisualProps } from "../visual-model";
import type { TextComponent, VisualFormatters } from "./pack-text";

// The worker writes these palette names to :root. Keep the same fallbacks
// for a document with no Visuals declarations (e.g. an editor preview).
const paletteDefaults = {
  line: "primary", fill: "primary-wash", good: "success", mid: "accent",
  bad: "error", labels: "text", track: "border", highlight: "accent",
};
export type VisualToken = keyof typeof paletteDefaults;

export function themeColor(token: VisualToken, theme = getComputedStyle(document.documentElement)): string {
  const name = theme.getPropertyValue(`--lg-dyn-visuals-${token}`).trim() || paletteDefaults[token];
  if (name === "text") return "currentColor";
  return name.startsWith("#") ? name : `var(--lg-${name})`;
}

interface VisualComponent extends TextComponent {
  dyn_id?: string;
}

export interface VisualCtx {
  /** The registered part element. Its visualRoot reserves space for the drawing. */
  host: HTMLElement;
  comp: VisualComponent;
  props: VisualProps;
  section: string;
  value(ref?: ValueRef): number | undefined;
  publishShownCount(count: number): void;
  nonnumericLabel(ref?: ValueRef): string | undefined;
  text(raw?: string): string;
  format(value: unknown, ref?: ValueRef, defaultFormat?: string, fallback?: string): string;
  color(token: VisualToken): string;
  svg(tag: string, attrs: Record<string, string | number>): SVGElement;
  reduced: boolean;
}

// A drawer with a value scale can report exactly how much it painted on this frame.
export type Drawer = (ctx: VisualCtx) => { frame(t: number, refreshing?: boolean): number | void };
declare const window: Window & {
  __LG_DYN__: LgDynRuntime & {
    l6Drawers?: Map<VisualKind, Drawer>;
    l6Text: VisualFormatters;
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

export function targetFraction(ctx: VisualCtx): number {
  const end = ctx.value(ctx.props.end) ?? 0;
  const max = ctx.props.max ? ctx.value(ctx.props.max) : end;
  return max === undefined || max === 0 ? 0 : Math.min(1, Math.max(0, end / max));
}

function numericValue(raw: unknown): number {
  return typeof raw === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw) ? Date.parse(raw) : Number(raw);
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

function context(runtime: LgDynRuntime, comp: VisualComponent, props: VisualProps, host: HTMLElement, root: HTMLElement, part: string, config?: LgPublicConfig): VisualCtx {
  const override = "--lg-dyn-visual-line";
  // The part's own colour is fixed when it renders. An inherited one is read
  // per draw: a ranked list item can set or change it after this part rendered.
  const own = root.style.getPropertyValue(override);
  const line = () => (own || getComputedStyle(root).getPropertyValue(override)).trim();
  const theme = getComputedStyle(document.documentElement);
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const spans = comp.dyn?.vars?.spans ?? {};
  const text = window.__LG_DYN__.l6Text;
  const values = new Map<string, unknown>();
  const formats = new Map<string, string | undefined>();
  // Older value picks can have a standalone span. A token in authored text
  // chooses the format for that occurrence only, even when it uses the same ref.
  let authored: string | undefined;
  for (const [key, { var: ref, format }] of Object.entries(spans)) {
    if (!format || (authored ??= JSON.stringify(props)).includes(`{{v:${key}}}`)) continue;
    formats.set(ref, formats.has(ref) && formats.get(ref) !== format ? undefined : format);
  }
  return {
    host, comp, props,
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
    color(token) {
      const picked = token === "line" && line();
      return picked || themeColor(token, theme);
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

  // Snapshot the picked values and text for a draw, outside the frame loop.
  function prepare() {
    root.textContent = "";
    if (title?.trim()) root.setAttribute("aria-label", ctx.text(title) || kind);
    // Drawers can position the shared count. Its normal flow follows the drawing.
    if (count) root.appendChild(count);
    const drawing = drawer(ctx);
    if (count) root.appendChild(count);
    if (message && message.parentNode !== host) host.appendChild(message);
    const caption = count?.hidden ? undefined : count;
    const percent = fill.show === "percent";
    const endRef = ctx.props.end ?? (kind === "scale" ? ctx.props.start : undefined);
    const end = caption && !percent ? ctx.value(endRef) ?? 0 : 0;
    const nonnumeric = caption && !percent ? ctx.nonnumericLabel(endRef) : undefined;
    const numbers = caption && !percent ? new Intl.NumberFormat(document.documentElement.lang || undefined) : undefined;
    const messages = fill.messages?.map(raw => ctx.text(raw));
    let fallbackFraction: number | undefined;
    let lastCount: number | undefined;
    return (t: number, refreshing?: boolean) => {
      const drawn = drawing.frame(t, refreshing);
      if (caption) {
        let n = end * t;
        if (percent) {
          if (fill.mode === "time" || (drawn === undefined && ctx.props.max === undefined)) n = Math.floor(100 * t);
          else {
            const fraction = drawn ?? t * (fallbackFraction ??= targetFraction(ctx));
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
    };
  }

  let frame = prepare();
  let progress = 0;
  function draw(t: number) {
    progress = t;
    frame(t);
  }
  draw(0);
  let raf: number | undefined;
  let timer: number | undefined;
  let deadline = 0;
  let start = 0;
  let duration = 0;
  // While a pop-up is open: when it opened, and whether the fill or only its finish was waiting.
  let held: number | undefined;
  let heldFill = false;
  let heldFinish = false;
  function stop() {
    if (raf !== undefined) cancelAnimationFrame(raf);
    if (timer !== undefined) clearTimeout(timer);
    raf = timer = undefined;
  }
  function finish() {
    raf = timer = undefined;
    host.dispatchEvent(new CustomEvent(EVENT_VISUAL_FINISHED, { bubbles: true, detail: { part, section: ctx.section } }));
  }
  function tick(now: number) {
    const t = Math.min(1, Math.max(0, (now - start) / duration));
    draw(t);
    if (t === 1) finish();
    else raf = requestAnimationFrame(tick);
  }
  return {
    stop,
    // "Pause while a pop-up is open": the fill and its finish wait for the pop-up.
    hold(on: boolean) {
      if (!fill.pause_for_popup || on === (held !== undefined)) return;
      const now = performance.now();
      if (on) {
        held = now;
        heldFill = raf !== undefined;
        heldFinish = timer !== undefined;
        stop();
        return;
      }
      const gap = now - held!;
      held = undefined;
      start += gap;
      deadline += gap;
      if (heldFill) raf = requestAnimationFrame(tick);
      else if (heldFinish) timer = setTimeout(finish, Math.max(0, deadline - now));
    },
    enter(section: string) {
      ctx.section = section;
      frame = prepare();
      held = undefined;
      duration = ctx.reduced ? 0 : fill.seconds * 1000;
      start = performance.now();
      deadline = start + duration;
      if (duration > 0) {
        draw(0);
        raf = requestAnimationFrame(tick);
      } else {
        draw(1);
        timer = setTimeout(finish, 0);
      }
      runtime.emit("visual_started", { part, kind, section, visual_name: title?.trim() || kind });
    },
    refresh() {
      frame = prepare();
      frame(progress, true);
    },
    answer() {
      if (held !== undefined) return;
      frame = prepare();
      draw(1);
      if (raf !== undefined) {
        // Keep the authored finish time without painting over the new answer.
        cancelAnimationFrame(raf);
        raf = undefined;
        timer = setTimeout(finish, Math.max(0, deadline - performance.now()));
      }
    },
  };
}

export function visualHooks(runtime: LgDynRuntime): Partial<LgDynHooks> {
  type Visual = ReturnType<typeof visual>;
  // Generated part IDs such as p0 can occur on more than one screen.
  const parts = new Map<string, WeakMap<HTMLElement, Visual>>();
  const visible = new Map<string, Visual[]>();
  let config: LgPublicConfig | undefined;
  // The open pop-up's screen (L7 emits these moments on window). Its own Visuals keep running.
  let popup: string | undefined;
  function hold(on: boolean) {
    visible.forEach((visits, section) => { if (section !== popup) visits.forEach(v => v.hold(on)); });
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
    visible.forEach(visits => visits.forEach(visit => visit.refresh()));
  });
  function leave(section: string) {
    visible.get(section)?.forEach(v => v.stop());
    visible.delete(section);
  }
  return {
    boot(engine) {
      config = engine.config;
      for (const section of visible.keys()) leave(section);
      parts.clear();
    },
    renderComponent(comp: VisualComponent, host) {
      if (comp.type !== "Visual") return false;
      markRuleHost(comp, host);
      const props = comp.props as VisualProps;
      const drawer = drawers.get(props.kind);
      if (!drawer) return true;
      const part = comp.dyn_id ?? host.getAttribute("data-lg-dyn-id") ?? comp.question_id;
      const byHost = parts.get(part) ?? new WeakMap<HTMLElement, Visual>();
      const root = visualRoot(host);
      const ctx = context(runtime, comp, props, host, root, part, config);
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
          visit.enter(id);
          if (popup !== undefined && popup !== id) visit.hold(true);
          if (visible.get(id) !== visits) break; // A visual_started listener navigated away.
        }
      }
    },
    screenLeave(_index, section) { leave(section.section_public_id); },
    answer(key, value) {
      if (unitChange?.key === key) {
        const unchanged = (typeof value === "string" || typeof value === "number") && String(value) === unitChange.value;
        unitChange = undefined;
        if (unchanged) return;
      }
      visible.forEach(visits => visits.forEach(v => v.answer()));
    },
  };
}
