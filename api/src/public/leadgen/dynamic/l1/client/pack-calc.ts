import type { LgDynEngineApi, LgDynRuntime } from "../../client/hooks";
import type { CalcNode } from "../../shared/variables";
import { evaluateTree } from "../calc";
import { CALC_RULE_PREFIX, notifyVars, readAnswerField } from "./resolve";
import { reapplyTimerRules } from "./rules";
import { createTimers, EVENT_TIMER_END, quoteVariables, timerDefinitions } from "./timers";

declare const window: Window & { __LG_DYN__: LgDynRuntime };
const runtime = window.__LG_DYN__;
type Calculation = { tree: CalcNode; inputs?: Map<string, unknown>; value?: unknown };
const calculations = new Map<string, Calculation>();
let engine: LgDynEngineApi | undefined;
let timers: ReturnType<typeof createTimers> | undefined;
let currentRead: Map<string, unknown> | undefined;

function sameInput(previous: unknown, value: unknown): boolean {
  if (Array.isArray(previous) && Array.isArray(value)) {
    return previous.length === value.length && previous.every((item, index) => Object.is(item, value[index]));
  }
  return Object.is(previous, value);
}

function calculate(calc: Calculation, read: (key: string) => unknown): unknown {
  // Check only inputs the last evaluation used, including the selected if branch.
  // Ready values and timers can change between reads without an answer event.
  if (calc.inputs) {
    let unchanged = true;
    for (const [key, previous] of calc.inputs) {
      if (!sameInput(previous, read(key))) {
        unchanged = false;
        break;
      }
    }
    if (unchanged) return Array.isArray(calc.value) ? calc.value.slice() : calc.value;
  }
  const inputs = new Map<string, unknown>();
  function observe(key: string): unknown {
    const value = read(key);
    // Multi-select answers can be updated in place.
    inputs.set(key, Array.isArray(value) ? value.slice() : value);
    return value;
  }
  const value = evaluateTree(calc.tree, observe, {
    now: Date.now(),
    condValue: field => observe(field.startsWith(CALC_RULE_PREFIX)
      ? "calc:" + field.slice(CALC_RULE_PREFIX.length) : "field:" + field),
  });
  calc.inputs = inputs;
  calc.value = Array.isArray(value) ? value.slice() : value;
  return value;
}

function readValue(key: string): unknown {
  if (key.startsWith("calc:")) {
    const calc = calculations.get(key);
    return calc && calculate(calc, readOnce);
  }
  if (key.startsWith("field:")) {
    const field = key.slice(6);
    if (field.startsWith("answer:")) return runtime.vars(field);
    return field.startsWith("dyn:") ? runtime.c("ruleValue", field) : engine && readAnswerField(engine, field);
  }
  return runtime.vars(key);
}

function readOnce(key: string): unknown {
  const values = currentRead!;
  if (values.has(key)) return values.get(key);
  // Mark the reference before descending, just as the admin sample scope does.
  values.set(key, undefined);
  const value = readValue(key);
  values.set(key, value);
  return value;
}

function resolveCalc(ref: string): unknown {
  if (currentRead) return readOnce(ref);
  currentRead = new Map();
  try { return readOnce(ref); }
  finally { currentRead = undefined; }
}

// The variables area loads this pack for timer definitions as well as calculations.
if (window.addEventListener) {
  window.addEventListener(EVENT_TIMER_END, () => {
    if (engine) reapplyTimerRules(engine, engine.current());
  });
  // "Starts when a button applies a price list": L4 announces every button tap with
  // its action (the button_tapped moment); each price-list tap starts those timers again.
  window.addEventListener("button_tapped", event => {
    if ((event as CustomEvent<{ action?: string }>).detail.action === "price_list" && timers && engine) {
      timers.restart();
      reapplyTimerRules(engine, engine.current());
    }
  });
}
runtime.register("l1-calc", {
  boot(api) {
    engine = api;
    calculations.clear();
    timers = timerDefinitions(api.config).length ? createTimers(api, Date.now) : undefined;
    for (const { id, tree } of quoteVariables(api.config).calcs ?? []) calculations.set("calc:" + id, { tree });
  },
  ruleValue(field) {
    if (field.startsWith(CALC_RULE_PREFIX)) return resolveCalc("calc:" + field.slice(CALC_RULE_PREFIX.length));
    if (field.startsWith("timer:")) return timers?.value(field.slice(6));
    const timer = /^dyn:l1:timer_(.+)_ended$/.exec(field);
    if (timer) return timers?.ended(timer[1]!);
  },
  screenEnter(index, section) {
    timers?.enter(section);
    if (engine) reapplyTimerRules(engine, index);
  },
});

// register replays boot synchronously if this pack arrives on an already displayed quote.
if (engine) {
  const refs = [...calculations.keys(), ...timerDefinitions(engine.config).map(timer => "timer:" + timer.id)];
  if (refs.length) notifyVars(refs);
}
