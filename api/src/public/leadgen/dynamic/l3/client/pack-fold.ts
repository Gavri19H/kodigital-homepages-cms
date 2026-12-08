import type { LgDynRuntime } from "../../client/hooks";
import { collapsibleHooks } from "./collapsible";

declare const window: Window & { __LG_DYN__?: LgDynRuntime };

// R3: the collapsible container moved out of the l3-containers pack so the
// slide settings fit; Show as loads both packs.
if (typeof window !== "undefined" && window.__LG_DYN__) {
  window.__LG_DYN__.register("l3", collapsibleHooks);
}
