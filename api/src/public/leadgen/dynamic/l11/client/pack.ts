import type { LgDynRuntime } from "../../client/hooks";
import type { PublicConnectorsPlan } from "../shared/project";
import { ACCOUNT_PACK, createCore, PIXEL_PACK, type Runners } from "./core";

const runtime = (window as unknown as { __LG_DYN__: LgDynRuntime }).__LG_DYN__;
const runners: Runners = { account() {}, pixel: () => [] };
export function setAccountRunner(fn: Runners["account"], format?: Runners["format"], signup?: Runners["signup"]) {
  runners.account = fn;
  runners.format = format;
  runners.signup = signup;
}
export function setPixelRunner(fn: Runners["pixel"], parts?: Runners["parts"], notes?: Runners["notes"]) {
  runners.pixel = fn;
  runners.parts = parts;
  runners.notes = notes;
}

let core: ReturnType<typeof createCore> | undefined;
let bootScreens: Array<() => void> | undefined;
runtime.register("l11", {
  boot(engine) {
    const config = engine.config as typeof engine.config & { dyn?: { quote?: { connectors?: PublicConnectorsPlan } } };
    const plan = config.dyn?.quote?.connectors;
    if (!plan || core) return;
    // All deferred packs have registered their actions by boot, in either script order.
    runtime.actions[ACCOUNT_PACK]?.(setAccountRunner);
    runtime.actions[PIXEL_PACK]?.(setPixelRunner);
    core = createCore(engine, plan, runtime, runners);
    core.start();
    runners.signup?.boot(engine);
  },
  decorateSection() {
    // The registry visits the server-rendered sections before the engine shows the restored page.
    if (!core || bootScreens) return;
    const pending: Array<() => void> = [];
    bootScreens = pending;
    void Promise.resolve().then(() => {
      bootScreens = undefined;
      for (const replay of pending) replay();
    });
  },
  screenEnter(index, section, el) {
    if (bootScreens) {
      bootScreens.push(() => { if (!el.hidden) core?.screenEnter(index, section, el); });
    } else {
      core?.screenEnter(index, section, el);
    }
  },
  screenLeave(index) {
    if (bootScreens) bootScreens.push(() => core?.screenLeave(index));
    else core?.screenLeave(index);
  },
  answer(key, value) { core?.answer(key, value); },
  takenBack(keys, back) { core?.takenBack(keys, back); },
  // Never vetoes: reports what the visitor submits on the screens being left.
  acceptedNext(index) {
    core?.beforeNext();
    runners.signup?.beforeNext(index);
  },
  ruleValue(id) { return core?.ruleValue(id); },
});
