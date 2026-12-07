import type { LgDynRuntime } from "../../client/hooks";
import { css, hooks } from "./units";

declare const window: Window & { __LG_DYN__: LgDynRuntime };

const style = document.createElement("style");
style.id = "lg-dyn-l2-units";
style.textContent = css;
document.head.append(style);

window.__LG_DYN__.register("l2-units", hooks);
