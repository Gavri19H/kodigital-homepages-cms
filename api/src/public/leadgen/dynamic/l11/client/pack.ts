import type { LgDynRuntime } from "../../client/hooks";
import type { PublicConnectorsPlan } from "../shared/project";
import { ACCOUNT_PACK, createCore, PIXEL_PACK, type Runners } from "./core";

const runtime = (window as unknown as { __LG_DYN__: LgDynRuntime }).__LG_DYN__;
const runners: Runners = { account() {}, pixel: () => [] };
export function setAccountRunner(fn: Runners["account"]) { runners.account = fn; }
export function setPixelRunner(fn: Runners["pixel"]) { runners.pixel = fn; }

let core: ReturnType<typeof createCore> | undefined;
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
  },
  screenEnter(index, section, el) { core?.screenEnter(index, section, el); },
  screenLeave(index) { core?.screenLeave(index); },
  answer(key, value) { core?.answer(key, value); },
  ruleValue(id) { return core?.ruleValue(id); },
});
