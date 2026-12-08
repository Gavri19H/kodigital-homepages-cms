import type { LgDynRuntime } from "../../client/hooks";
import { scratchHooks } from "./scratch";

declare const window: Window & { __LG_DYN__?: LgDynRuntime };

// T5 G11: Show as "Scratch to reveal" has its own pack (key "scratch").
if (typeof window !== "undefined" && window.__LG_DYN__) {
  window.__LG_DYN__.register("l3", scratchHooks);
}
