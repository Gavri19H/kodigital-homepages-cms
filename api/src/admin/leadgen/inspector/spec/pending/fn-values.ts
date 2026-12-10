import type { ControlId } from "../../types";
import { funnel } from "./reasons";

// Shared reason rows of fn-values (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "fn-values/calculation/calculations-and-timers": funnel,
  "fn-values/calculation/name": funnel,
  "fn-values/calculation/kind": funnel,
  "fn-values/calculation/words-for-each-answer-when-chosen/from": funnel,
  "fn-values/calculation/words-for-each-answer-when-chosen/answer-words-shown": funnel,
  "fn-values/calculation/words-for-each-answer-when-chosen/when-empty": funnel,
  "fn-values/calculation/if": funnel,
  "fn-values/calculation/then": funnel,
  "fn-values/calculation/else": funnel,
  "fn-values/calculation/round-to": funnel,
  "fn-values/calculation/unit-follows-the-question": funnel,
  "fn-values/calculation/example-with-the-sample-visitor": funnel,
  "fn-values/calculation/btns-15": funnel,
  "fn-values/timer/name": funnel,
  "fn-values/timer/timer-starts": funnel,
  "fn-values/timer/minutes": funnel,
  "fn-values/timer/seconds": funnel,
  "fn-values/timer/at-zero-set-where-it-lives-today-read-only-here": funnel,
  "fn-values/timer/at-zero-also": funnel,
  "fn-values/timer/btns-10": funnel,
  "fn-values/samples/sample-answers": funnel,
  "fn-values/save/btns-1": funnel,
};
