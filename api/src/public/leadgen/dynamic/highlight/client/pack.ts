import { conditionMet } from "../../../runtime/dependencies";
import { toggleHidden } from "../../../runtime/render";
import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynEngineApi, LgDynHooks, LgDynRuntime } from "../../client/hooks";
import { fillText, formatRef, type Spans } from "../../l1/client/fill";
import { createResolver } from "../../l1/client/resolve";
import { countUpIsOn } from "../../l3/client/count-up";
import { countUpInTurn, countUpText, parseNumberTokens, type CountText, type CountUpSpeed } from "../../l3/client/count-up-core";
import type { ValueRef } from "../../l6/visual-model";
import { EVENT_DYN_VARS, EVENT_PART_ENTER, GLOBAL_TEXT } from "../../shared/actions";
import { highlightCss } from "./css";

declare const window: Window & { __LG_DYN__: LgDynRuntime; [GLOBAL_TEXT]?: unknown };

type Tile = { label: string; value: string; icon?: string; spans?: Spans; rule?: Parameters<typeof conditionMet>[0] };
type CountUp = { on: true; from?: number; seconds?: number; in_turn?: boolean; speed?: CountUpSpeed };
type NumberSlot = CountText & { element: HTMLElement; ref: ValueRef };
type Props = { number?: ValueRef; number_to?: ValueRef; number_mode?: "one" | "range"; tiles_under_number?: Tile[] };

const runtime = window.__LG_DYN__;
let engine: LgDynEngineApi;
let localValues: ReturnType<typeof createResolver> | undefined;
const highlights = new Map<HTMLElement, ReturnType<typeof bindHighlight>>();

function picked(ref: string): unknown {
  const value = runtime.vars(ref);
  if (value !== undefined || window[GLOBAL_TEXT]) return value;
  // A picked stat alone need not load the variables pack. Use the same
  // resolver for visit clocks, request data and fields on grouped questions.
  localValues ??= createResolver(engine, runtime.vars);
  return localValues(ref);
}

// The shared rule picker stores US Eastern dates as YYYYMMDD, times as HHMM
// and weekdays as lowercase names. Derive them from one visitor-side instant.
function visitorClock() {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
    weekday: "long", hour: "2-digit", minute: "2-digit", hour12: false,
  });
  const parts = formatter.formatToParts(new Date());
  const part = (name: string) => parts.find(value => value.type === name)!.value;
  const hour = Number(part("hour")) % 24;
  return {
    date_et: Number(part("year") + part("month") + part("day")), hour_et: hour,
    time_et: hour * 100 + Number(part("minute")), weekday_et: part("weekday").toLowerCase(),
  };
}

function ruleAnswers(): Record<string, unknown> {
  let clock: ReturnType<typeof visitorClock> | undefined;
  return new Proxy(engine.answers(), {
    get(answers, field) {
      if (typeof field !== "string") return Reflect.get(answers, field);
      if (field.startsWith("answer:")) return picked(field);
      if (Object.prototype.hasOwnProperty.call(answers, field)) return answers[field];
      switch (field) {
        case "state": return picked("ready:visitor_region") ?? undefined;
        case "device": case "os": return picked("ready:" + field);
        case "utm_source": case "utm_medium": case "utm_campaign": case "utm_content": case "placement":
          return new URL(location.href).searchParams.get(field) || undefined;
        case "date_et": case "time_et": case "hour_et": case "weekday_et":
          clock ??= visitorClock();
          return clock[field];
      }
    },
  });
}

function bindHighlight(host: HTMLElement, props: Props, count?: CountUp) {
  const slots: NumberSlot[] = [];
  const refs = [props.number, props.number_to];
  host.querySelectorAll<HTMLElement>("[data-hl-value]").forEach((element, index) => {
    const ref = refs[index];
    if (ref) slots.push({ element, ref, original: "", tokens: [] });
  });
  const tiles = Array.from(host.querySelectorAll<HTMLElement>("[data-hl-tile]")).map((element, index) => ({
    element, row: props.tiles_under_number?.[index],
    fields: { label: element.querySelector<HTMLElement>("[data-hl-tile-label]"),
      value: element.querySelector<HTMLElement>("[data-hl-tile-value]"), icon: element.querySelector<HTMLElement>('[aria-hidden="true"]') },
  }));
  const from = count?.from ?? 0;
  const duration = (count?.seconds ?? 1.5) * 1000;
  let progress = 1;
  let visit: number | undefined;
  let startTime: number | undefined;
  let frame: number | undefined;

  function drawNumbers() {
    // Both range ends share one clock. A formatted end can itself contain several numbers.
    // One after another, the ends form one chain, as the numbers of a Text do.
    const inTurn = progress < 1 && count?.in_turn ? countUpInTurn(slots, from, progress, count.speed) : undefined;
    slots.forEach((slot, index) => {
      const value = inTurn ? inTurn[index]!
        : progress < 1 && slot.tokens.length ? countUpText(slot.original, slot.tokens, from, progress, count?.speed)
        : slot.original;
      if (slot.element.textContent !== value) slot.element.textContent = value;
    });
  }

  function refresh(answers: Record<string, unknown>) {
    for (const slot of slots) {
      const { ref } = slot;
      const value = "num" in ref ? String(ref.num) : formatRef(ref.var, ref.format, picked, engine.config);
      if (slot.original !== value) {
        slot.original = value;
        if (count) slot.tokens = parseNumberTokens(value);
      }
    }
    drawNumbers();
    for (const { element, fields, row } of tiles) {
      if (!row) continue;
      if (row.spans) {
        for (const key of ["label", "value", "icon"] as const) {
          const target = fields[key], template = row[key];
          if (!target || !template?.includes("{{")) continue;
          const filled = fillText(template, row.spans, picked, engine.config, true);
          if (target.textContent !== filled) target.textContent = filled;
        }
      }
      if (row.rule) {
        const visible = conditionMet(row.rule, answers);
        if (element.hidden === visible) toggleHidden(element, visible);
      }
    }
  }

  function draw(now: number) {
    startTime ??= now;
    progress = Math.min(1, (now - startTime) / duration);
    drawNumbers();
    host.dataset.lgCountup = progress < 1 ? "running" : "done";
    frame = progress < 1 ? requestAnimationFrame(draw) : undefined;
  }

  function partEntered(event: Event) {
    if (event.target !== host) return;
    host.removeEventListener(EVENT_PART_ENTER, partEntered);
    draw(performance.now());
  }

  function enter(index: number) {
    if (!count || visit !== undefined) return;
    visit = index;
    // Follow l3/client/count-up.ts for the theme's reduced-motion override and deferred entry.
    if (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches
      && getComputedStyle(document.documentElement).getPropertyValue("--lg-dyn-motion-reduce").trim() !== "0") {
      host.dataset.lgCountup = "done";
      return;
    }
    frame = requestAnimationFrame(now => {
      frame = undefined;
      if (host.dataset.lgMotion === "pending") host.addEventListener(EVENT_PART_ENTER, partEntered);
      else draw(now);
    });
  }

  function leave(index?: number) {
    if (visit === undefined || (index !== undefined && visit !== index)) return;
    if (frame !== undefined) cancelAnimationFrame(frame);
    host.removeEventListener(EVENT_PART_ENTER, partEntered);
    frame = undefined;
    startTime = undefined;
    visit = undefined;
    progress = 1;
    drawNumbers();
    delete host.dataset.lgCountup;
  }
  return { refresh, enter, leave };
}

function refreshHighlights() {
  if (!highlights.size) return;
  const answers = ruleAnswers();
  for (const highlight of highlights.values()) highlight.refresh(answers);
}

const hooks: Partial<LgDynHooks> = {
  boot(api) {
    for (const highlight of highlights.values()) highlight.leave();
    highlights.clear();
    engine = api;
    localValues = undefined;
  },
  renderComponent(component: LgComponentConfig & { dyn?: { count_up?: CountUp } }, host) {
    if (component.type !== "BigNumber") return false;
    const props: Props = component.props;
    const option = component.dyn?.count_up;
    const count = countUpIsOn(option) ? option : undefined;
    if (!props.number || (!("var" in props.number) && !props.number_mode && !props.tiles_under_number && !count)) return true;
    if (!highlights.has(host)) {
      const highlight = bindHighlight(host, props, count);
      if (!highlights.size) window.addEventListener(EVENT_DYN_VARS, refreshHighlights);
      highlights.set(host, highlight);
      highlight.refresh(ruleAnswers());
    }
    return true;
  },
  answer: refreshHighlights,
  screenEnter(index, _section, root) {
    localValues?.screenEnter();
    for (const [host, highlight] of highlights) {
      if (root.contains(host)) {
        highlight.refresh(ruleAnswers());
        highlight.enter(index);
      }
    }
  },
  screenLeave(index) {
    for (const highlight of highlights.values()) highlight.leave(index);
  },
};

const sheetId = "lg-dyn-highlight-looks";
if (!document.getElementById(sheetId)) {
  const sheet = document.createElement("style");
  sheet.setAttribute("id", sheetId);
  sheet.textContent = highlightCss();
  document.head.appendChild(sheet);
  runtime.register("highlight", hooks);
}
