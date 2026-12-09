import type { LgDynRuntime } from "../../client/hooks";
import { css, hooks } from "./inputs";

declare const window: Window & { __LG_DYN__: LgDynRuntime };

if (!document.getElementById("lg-dyn-l1-inputs")) {
  const style = document.createElement("style");
  style.setAttribute("id", "lg-dyn-l1-inputs");
  style.textContent = css;
  document.head.appendChild(style);
}
window.__LG_DYN__.register("l1-inputs", hooks);
