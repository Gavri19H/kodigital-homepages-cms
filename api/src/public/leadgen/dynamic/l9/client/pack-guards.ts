import type { LgDynRuntime } from "../../client/hooks";
import { createCheckoutGuards, type GuardEngine } from "./guards";

declare const window: Window & { __LG_DYN__: LgDynRuntime };

const runtime = window.__LG_DYN__;
const guards = createCheckoutGuards(runtime);
// All packs receive the same page-scoped engine. The Checkout binds its
// live payment and offer state when its boot hook runs next.
runtime.register("l9-guards", { boot(engine: GuardEngine) { engine.l9Guards = guards; } });
