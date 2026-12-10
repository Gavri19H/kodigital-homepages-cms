import type { LgDynRuntime } from "../../client/hooks";
import { css, hooks } from "./inputs";
import { wireMapsFields } from "../../../runtime/maps";

declare const window: Window & { __LG_DYN__: LgDynRuntime & { maps?: typeof wireMapsFields } };

if (!document.getElementById("lg-dyn-l1-inputs")) {
  const style = document.createElement("style");
  style.setAttribute("id", "lg-dyn-l1-inputs");
  style.textContent = css;
  document.head.appendChild(style);
}
// Address autocomplete (runtime/maps.ts) for the dynamic engine; pack-maps.ts
// carries the same wiring for pages that need it without this pack.
window.__LG_DYN__.maps = wireMapsFields;
window.__LG_DYN__.register("l1-inputs", hooks);
