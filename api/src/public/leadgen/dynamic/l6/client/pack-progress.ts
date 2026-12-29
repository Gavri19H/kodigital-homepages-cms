import { phoneProgress } from "./progress-slot";
import type { LgDynRuntime } from "../../client/hooks";
import { progressHooks } from "./progress";

declare const window: Window & { __LG_DYN__: LgDynRuntime };
phoneProgress(document);
window.__LG_DYN__.register("l6-progress", progressHooks());
