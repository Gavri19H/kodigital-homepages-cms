import type { LgDynRuntime } from "../../client/hooks";
import { answerRefNames } from "../../l1/answer-key";
import { runAccountCell, signUpRetry } from "./account";
import { ACCOUNT_PACK } from "./core";
import { serverFormatContext } from "./picks";

declare const window: Window & { __LG_DYN__: LgDynRuntime & { answerRefNames: typeof answerRefNames } };

// Also provide names when the account pack loads ahead of the variable pack.
window.__LG_DYN__.answerRefNames = answerRefNames;
window.__LG_DYN__.actions[ACCOUNT_PACK] = setAccountRunner => {
  if (typeof setAccountRunner === "function") setAccountRunner(runAccountCell, serverFormatContext, signUpRetry);
};
