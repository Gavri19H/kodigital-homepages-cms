import type { LgDynRuntime } from "../../client/hooks";
import { limitHooks, rememberRowSlots } from "./limit";
import { stickHooks } from "./stick";

declare const window: Window & { __LG_DYN__?: LgDynRuntime };

if (typeof window !== "undefined" && window.__LG_DYN__) {
  if (typeof document !== "undefined") rememberRowSlots(document);
  window.__LG_DYN__.register("l3", limitHooks);
  window.__LG_DYN__.register("l3", stickHooks);
}
