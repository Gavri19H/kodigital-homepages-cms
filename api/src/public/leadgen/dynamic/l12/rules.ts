import {
  registerDynRuleFieldProvider, registerDynServerRuleEvaluator, type DynRuleFieldProvider,
} from "../registry";
import { readL12SettingsRow } from "./area";
import { OPENED_WITH_BACK } from "./client/back";

const choices = [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }];

// Picked in a show-when rule. The Flow pack loads only for a quote with saved
// Flow settings, so the field is offered only there.
export const l12RuleFields: DynRuleFieldProvider = {
  lane: "l12",
  async fields({ db, quoteId }) {
    if (!quoteId || !await readL12SettingsRow(db, quoteId)) return [];
    return [{
      internal_field: OPENED_WITH_BACK, label: "Opened with Back", group: "visitor", choices,
      stored_choices: choices.map(({ value, label }) => ({ label, stored: value })),
    }];
  },
};

export function registerL12Rules(): void {
  registerDynRuleFieldProvider(l12RuleFields);
  // Claim the prefix for save-time validation. Only the browser knows how a screen was opened.
  registerDynServerRuleEvaluator({ lane: "l12", prefix: "dyn:l12:", value: () => undefined });
}
