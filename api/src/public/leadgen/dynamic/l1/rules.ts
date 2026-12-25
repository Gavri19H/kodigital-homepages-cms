import { registerDynRuleFieldProvider, registerDynServerRuleEvaluator } from "../registry";
import { ANSWER_RULE_PREFIX } from "./rule-refs";
import { l1RuleFields, readL1Settings } from "./area";

export function registerL1RuleFields(): void {
  registerDynRuleFieldProvider({
    lane: "l1",
    async fields({ db, quoteId }) {
      return l1RuleFields(await readL1Settings(db, quoteId));
    },
  });
  // Claim the prefix for save-time validation. Calculation, timer and ready-made values exist only in the browser.
  registerDynServerRuleEvaluator({ lane: "l1", prefix: "dyn:l1:",
    value: (id, { answers }) => id.startsWith(ANSWER_RULE_PREFIX) ? answers[id.slice(ANSWER_RULE_PREFIX.length)] : undefined });
}
