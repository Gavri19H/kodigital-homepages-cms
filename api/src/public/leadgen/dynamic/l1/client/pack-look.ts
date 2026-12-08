import type { LgDynEngineApi, LgDynRuntime } from "../../client/hooks";
import { matchShowWhen } from "../cond";

// "Use this other theme when" (l1/look.ts, look-shell.ts). Loaded only for a quote
// with a saved look rule. The rule is checked once, after every pack has booted
// (the engine boots at DOMContentLoaded, after all deferred packs registered),
// with the same field values a part's show-when reads.
type LookConfig = LgDynEngineApi["config"] & { dyn?: { quote?: { look?: { when?: unknown } } } };
declare const window: Window & { __LG_DYN__: LgDynRuntime };
const runtime = window.__LG_DYN__;
// RETURNING_FIELD in ../look.ts, written out to keep this pack free of server code.
const RETURNING = "dyn:l1:returning";
let returning: boolean | undefined;
let decided = false;

// An earlier page load of this quote in this browser left the marker.
function seenBefore(quote: string): boolean {
  const key = "lgd:r:" + quote;
  try {
    const store = window.localStorage;
    const before = store.getItem(key) !== null;
    store.setItem(key, "1");
    return before;
  } catch {
    return false;
  }
}

function decide(engine: LgDynEngineApi): void {
  if (decided) return;
  decided = true;
  const look = (engine.config as LookConfig).dyn?.quote?.look;
  let answers: Record<string, unknown> | undefined;
  const alt = !!look && matchShowWhen(look.when, field => field.startsWith("dyn:") ? runtime.c("ruleValue", field)
    : field.startsWith("answer:") ? runtime.vars(field) : (answers ??= engine.answers())[field]);
  document.querySelectorAll<HTMLStyleElement>("style[data-lg-look]").forEach(style => {
    style.media = (style.getAttribute("data-lg-look") === "alt") === alt ? "all" : "not all";
  });
  document.documentElement.removeAttribute("data-lg-look-wait");
}

runtime.register("l1-look", {
  boot(engine) {
    returning ??= seenBefore(engine.config.quote_id);
    // Every pack's boot runs in this same call: decide once they all have.
    void Promise.resolve().then(() => decide(engine));
  },
  ruleValue(field) {
    if (field === RETURNING) return returning ? "yes" : "no";
  },
});
