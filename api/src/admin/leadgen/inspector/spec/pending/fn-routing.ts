import type { ControlId } from "../../types";
import { funnel } from "./reasons";

// Shared reason rows of fn-routing (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "fn-routing/rule/routing-rules": funnel,
  "fn-routing/rule/rule-name": funnel,
  "fn-routing/rule/checked-at": funnel,
  "fn-routing/rule/priority": funnel,
  "fn-routing/rule/match": funnel,
  "fn-routing/rule/conditions": funnel,
  "fn-routing/rule/rule-is-on": funnel,
  "fn-routing/rule/btns-9": funnel,
  "fn-routing/then/send-to-funnel": funnel,
  "fn-routing/then/funnel": funnel,
  "fn-routing/then/traffic-tag": funnel,
  "fn-routing/then/tag": funnel,
  "fn-routing/then/facebook-value-multiplier": funnel,
  "fn-routing/then/multiply-the-facebook-value-by": funnel,
  "fn-routing/then/redirect-a-share-of-visitors": funnel,
  "fn-routing/then/share": funnel,
  "fn-routing/then/redirect-to": funnel,
  "fn-routing/then/present-only-this-offer": funnel,
  "fn-routing/then/offer-to-present": funnel,
};
