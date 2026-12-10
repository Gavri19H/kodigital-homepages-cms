import type { LgDynRuntime } from "../../client/hooks";
import { binaryCss } from "../binary-css";

declare const window: Window & { __LG_DYN__: LgDynRuntime };
const sheet = document.createElement("style");
sheet.id = "lg-r6-p02-binary";
sheet.textContent = binaryCss;
document.head.append(sheet);
window.__LG_DYN__.register("r6-p02-binary", {});
