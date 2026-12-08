import type { LgDynRuntime } from "../../client/hooks";
import { css, hooks } from "./choice-look";

declare const window: Window & { __LG_DYN__: LgDynRuntime };

const style = document.createElement("style");
style.id = "lg-dyn-l2-choice";
style.textContent = css;
document.head.append(style);

window.__LG_DYN__.register("l2-choice", hooks);
