import type { ControlId } from "../../types";
import { funnel } from "./reasons";

// Shared reason rows of fn-popups (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "fn-popups/opens/pop-up": funnel,
  "fn-popups/opens/pop-ups-in-this-funnel": funnel,
  "fn-popups/when/opens-when": funnel,
  "fn-popups/when/timer": funnel,
  "fn-popups/when/seconds-on-the-screen": funnel,
  "fn-popups/when/question-for-after-an-answer": funnel,
  "fn-popups/when/answer-value": funnel,
  "fn-popups/when/condition-for-a-condition-is-true": funnel,
  "fn-popups/when/only-when": funnel,
  "fn-popups/where-and-how-often/on-screens": funnel,
  "fn-popups/where-and-how-often/how-often": funnel,
  "fn-popups/where-and-how-often/if-another-pop-up-is-open": funnel,
  "fn-popups/where-and-how-often/btns-5": funnel,
};
