import type { LgDynRuntime } from "../../client/hooks";
import { containerHooks } from "./containers";

declare const window: Window & { __LG_DYN__?: LgDynRuntime };

if (typeof window !== "undefined" && window.__LG_DYN__) {
  for (const hooks of containerHooks) window.__LG_DYN__.register("l3", hooks);
}
