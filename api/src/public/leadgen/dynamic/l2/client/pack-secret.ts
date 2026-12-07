import type { LgDynRuntime } from "../../client/hooks";
import { css, hooks } from "./secret";

declare const window: Window & { __LG_DYN__: LgDynRuntime };

const style = document.createElement("style");
style.id = "lg-dyn-l2-secret";
style.textContent = css;
document.head.append(style);

window.__LG_DYN__.register("l2-secret", hooks);
