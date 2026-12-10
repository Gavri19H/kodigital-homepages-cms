import type { ControlId } from "../../types";
import { funnel } from "./reasons";

// Shared reason rows of fn-values-picker (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "fn-values-picker/insert/values-from-answers": funnel,
  "fn-values-picker/insert/search-values": funnel,
  "fn-values-picker/insert/answers-only-from-screens-before-this-one": funnel,
  "fn-values-picker/insert/calculations": funnel,
  "fn-values-picker/insert/timers": funnel,
  "fn-values-picker/insert/ready-made": funnel,
  "fn-values-picker/insert/btns-8": funnel,
  "fn-values-picker/format/show-it-as": funnel,
  "fn-values-picker/format/round-to": funnel,
  "fn-values-picker/format/unit": funnel,
  "fn-values-picker/format/letters": funnel,
  "fn-values-picker/format/if-there-is-no-answer-show": funnel,
  "fn-values-picker/preview/sample-visitor": funnel,
  "fn-values-picker/preview/shows": funnel,
};
