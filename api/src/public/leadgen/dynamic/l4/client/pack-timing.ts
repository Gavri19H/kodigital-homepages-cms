import type { LgDynRuntime } from "../../client/hooks";
import * as timing from "./timing";

declare const window: { __LG_DYN__?: LgDynRuntime };

if (timing.css && !document.getElementById("lg-dyn-l4-timing")) {
  const style = document.createElement("style");
  style.id = "lg-dyn-l4-timing";
  style.textContent = timing.css;
  document.head.append(style);
}

window.__LG_DYN__!.register("l4", timing.hooks);
