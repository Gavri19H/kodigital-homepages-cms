import { registerDynRuleFieldProvider, registerDynServerRuleEvaluator } from "../registry";
import { l1RuleFields, readL1Settings } from "./area";

export function registerL1RuleFields(): void {
  registerDynRuleFieldProvider({
    lane: "l1",
    async fields({ db, quoteId }) {
      return l1RuleFields(await readL1Settings(db, quoteId));
    },
  });
  // Claim the prefix for save-time validation. Calculation and timer rule values exist only in the browser.
  registerDynServerRuleEvaluator({ lane: "l1", prefix: "dyn:l1:", value: () => undefined });
}
