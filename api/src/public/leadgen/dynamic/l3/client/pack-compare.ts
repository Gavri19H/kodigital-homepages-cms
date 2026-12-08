import type { LgDynRuntime } from "../../client/hooks";
import { compareHooks } from "./compare";

declare const window: Window & { __LG_DYN__?: LgDynRuntime };

// R5 N-12: Compare (two pictures, captions, chips, gradient) loads only with a
// picture that compares, which keeps the l3 pack within its budget.
if (typeof window !== "undefined" && window.__LG_DYN__) {
  window.__LG_DYN__.register("l3", compareHooks);
}
