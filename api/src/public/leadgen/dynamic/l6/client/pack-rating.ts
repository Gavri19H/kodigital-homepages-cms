import type { LgDynRuntime } from "../../client/hooks";
import { ratingHooks } from "./rating";

declare const window: Window & { __LG_DYN__: LgDynRuntime };
const runtime = window.__LG_DYN__;
runtime.register("l6", ratingHooks(runtime));
