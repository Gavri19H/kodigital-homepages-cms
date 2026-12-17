import type { LgDynRuntime } from "../../client/hooks";
import { PIXEL_PACK } from "./core";
import { watchParts } from "./parts";
import { drainNotes, runPixelCell } from "./pixels";

declare const window: Window & { __LG_DYN__: LgDynRuntime };

window.__LG_DYN__.actions[PIXEL_PACK] = setPixelRunner => {
  if (typeof setPixelRunner === "function") setPixelRunner(runPixelCell, watchParts, drainNotes);
};
