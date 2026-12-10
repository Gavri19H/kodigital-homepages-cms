import type { LgDynRuntime } from "../../client/hooks";
import { installStoredPictureStyles, pictureHooks } from "./picture";

declare const window: Window & { __LG_DYN__?: LgDynRuntime };

if (typeof window !== "undefined" && window.__LG_DYN__) {
  if (typeof document !== "undefined") installStoredPictureStyles();
  window.__LG_DYN__.register("l3", pictureHooks);
}
