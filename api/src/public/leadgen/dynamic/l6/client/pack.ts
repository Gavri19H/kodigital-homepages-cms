import type { LgDynRuntime } from "../../client/hooks";
import { visualHooks } from "./core";
import "./ring";
import "./scale";

declare const window: Window & { __LG_DYN__: LgDynRuntime & { chartEffects?: object; registerChartOptions?: () => void } };
const runtime = window.__LG_DYN__;
runtime.register("l6", visualHooks(runtime, false));
// Deferred packs may arrive after boot. The registry hydrates these hosts
// immediately when both the chart drawers and their optional effects exist.
runtime.registerChartOptions = () => runtime.register("r6-p10", visualHooks(runtime, true));
if (runtime.chartEffects) runtime.registerChartOptions();
