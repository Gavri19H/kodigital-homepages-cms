import type { LgDynRuntime } from "../../client/hooks";
import { motionHooks } from "./motion";

declare const window: Window & { __LG_DYN__?: LgDynRuntime };
window.__LG_DYN__?.register("l5", motionHooks);
