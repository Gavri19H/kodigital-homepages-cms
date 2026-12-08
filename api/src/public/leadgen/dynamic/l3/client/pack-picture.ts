import type { LgDynRuntime } from "../../client/hooks";
import { pictureHooks } from "./picture";

declare const window: Window & { __LG_DYN__?: LgDynRuntime };

if (typeof window !== "undefined" && window.__LG_DYN__) {
  window.__LG_DYN__.register("l3", pictureHooks);
}
