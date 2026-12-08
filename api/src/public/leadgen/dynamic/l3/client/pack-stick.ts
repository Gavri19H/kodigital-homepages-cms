import type { LgDynRuntime } from "../../client/hooks";
import { stickHooks } from "./stick";

declare const window: Window & { __LG_DYN__?: LgDynRuntime };

if (typeof window !== "undefined" && window.__LG_DYN__) {
  window.__LG_DYN__.register("l3", stickHooks);
}
