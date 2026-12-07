import type { LgDynRuntime } from "../../client/hooks";
import { runAccountCell } from "./account";
import { ACCOUNT_PACK } from "./core";

declare const window: Window & { __LG_DYN__: LgDynRuntime };

window.__LG_DYN__.actions[ACCOUNT_PACK] = setAccountRunner => {
  if (typeof setAccountRunner === "function") setAccountRunner(runAccountCell);
};
