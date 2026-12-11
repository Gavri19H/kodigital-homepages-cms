import { rememberAnswerOrder, sourceAnswers } from "./answer-order";
import type { LgDynRuntime } from "../../client/hooks";
import { multiCss } from "../multi-css";
import { markMultiOverrides } from "../multi-markers";

declare const window: Window & { __LG_DYN__: LgDynRuntime };

const style = document.createElement("style");
style.textContent = multiCss;
document.head.append(style);
rememberAnswerOrder("[data-multi-outline]");
let variant = "";
window.__LG_DYN__.register("r6-p02-multi", {
  boot(engine) { variant = engine.config.funnel_variant_id; },
  decorateComponent(comp, host) {
    const group = (comp as { dyn?: { multi_style?: { own_markers?: string[] } } }).dyn?.multi_style;
    if (!group?.own_markers) return;
    markMultiOverrides(host, group.own_markers, sourceAnswers(host, comp, variant));
  },
});
