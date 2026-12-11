import type { LgDynRuntime } from "../../client/hooks";
import { barEffects } from "./bars";
import { visualEffects } from "./visuals";

const chartEffects = { ...barEffects, ...visualEffects };
export type ChartEffects = typeof chartEffects;
declare const window: Window & { __LG_DYN__: LgDynRuntime & { chartEffects?: ChartEffects; registerChartOptions?: () => void } };
window.__LG_DYN__.chartEffects = chartEffects;
window.__LG_DYN__.registerChartOptions?.();
