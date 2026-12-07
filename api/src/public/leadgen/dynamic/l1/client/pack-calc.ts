import type { LgDynEngineApi, LgDynRuntime } from "../../client/hooks";
import type { CalcNode } from "../../shared/variables";
import { evaluateTree } from "../calc";
import { CALC_RULE_PREFIX, notifyVars, readAnswerField } from "./resolve";
import { createRuleValue, reapplyTimerRules } from "./rules";
import { EVENT_TIMER_END } from "./timers";

type QuoteConfig = LgDynEngineApi["config"] & {
  dyn?: { quote?: { variables?: { calcs?: { id: string; tree: CalcNode }[] } } };
};

declare const window: Window & { __LG_DYN__: LgDynRuntime };
const runtime = window.__LG_DYN__;
type Calculation = { tree: CalcNode; inputs?: Map<string, unknown>; value?: unknown };
const calculations = new Map<string, Calculation>();
let engine: LgDynEngineApi;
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
    return field.startsWith("dyn:") ? runtime.c("ruleValue", field) : readAnswerField(engine, field);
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

const ruleValue = createRuleValue({ resolve: resolveCalc });
// The variables area loads this pack for timer definitions as well as calculations.
window.addEventListener?.(EVENT_TIMER_END, () => {
  if (engine) reapplyTimerRules(engine, engine.current());
});
runtime.register("l1-calc", {
  boot(api) {
    engine = api;
    calculations.clear();
    const config: QuoteConfig = api.config;
    for (const { id, tree } of config.dyn?.quote?.variables?.calcs ?? []) calculations.set("calc:" + id, { tree });
  },
  ruleValue,
  screenEnter(index) {
    reapplyTimerRules(engine, index);
  },
});

// register replays boot synchronously if this pack arrives on an already displayed quote.
if (calculations.size) notifyVars(Array.from(calculations.keys()));
