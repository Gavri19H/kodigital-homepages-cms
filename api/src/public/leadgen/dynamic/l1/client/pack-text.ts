import type { LgDynRuntime } from "../../client/hooks";
import { packStyle } from "./input-styles";
import { hooks } from "./inputs-text";

declare const window: Window & { __LG_DYN__: LgDynRuntime };

packStyle("lg-dyn-l1-text");
window.__LG_DYN__.register("l1-text", hooks);
