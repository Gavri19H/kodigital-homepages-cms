import type { LgDynRuntime } from "../../client/hooks";
import { partHooks } from "./parts";

declare const window: Window & { __LG_DYN__?: LgDynRuntime };

if (typeof window !== "undefined" && window.__LG_DYN__) {
  for (const hooks of partHooks) window.__LG_DYN__.register("l3", hooks);
}
