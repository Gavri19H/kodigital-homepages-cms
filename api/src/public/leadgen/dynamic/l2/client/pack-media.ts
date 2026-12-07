import type { LgDynRuntime } from "../../client/hooks";
import { css, hooks } from "./media";

declare const window: Window & { __LG_DYN__: LgDynRuntime };

const style = document.createElement("style");
style.id = "lg-dyn-l2-media";
style.textContent = css;
document.head.append(style);

window.__LG_DYN__.register("l2-media", hooks);
