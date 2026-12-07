import type { LgDynRuntime } from "../../client/hooks";
import { visualHooks } from "./core";
import "./ring";
import "./scale";

declare const window: Window & { __LG_DYN__: LgDynRuntime };
const runtime = window.__LG_DYN__;
runtime.register("l6", visualHooks(runtime));
