import type { LgDynRuntime } from "../../client/hooks";
import { screenHistory } from "./history";

declare const window: Window & { __LG_DYN__: LgDynRuntime };

// Served to every dyn funnel: browser Back goes back one screen (history.ts).
window.__LG_DYN__.register("f-history", screenHistory());
