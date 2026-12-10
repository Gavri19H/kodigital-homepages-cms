import { CATALOGUE } from "../../catalogue.generated";
import type { ScalarBinding, WidgetBinding } from "../../types";
import { controlId, type EntrySpecPart } from "./shared";

const entry = "scr-funnel-offer-rules";
const rules = (label: string) => controlId(entry, "Rules", label);
const rule = (label: string) => controlId(entry, "Rule", label);
const catalogue = CATALOGUE.find(item => item.id === entry)!;

function groupFields(label: string) {
  const id = rule(label);
  return catalogue.controls.find(control => control.id === id)!.items!.filter(child => child.t !== "note");
}

const advanced = groupFields("Advanced: a link of your own (straight away only)");
const conditions = groupFields("How a condition is built");
const table = rules("Rules");
const type = rule("Type");

function field(path: string, options: Pick<ScalarBinding, "valueMap" | "number" | "showIf"> = {}): ScalarBinding {
  return { kind: "scalar", owner: "offer", path, key: "existing:leadgen_funnel_rules." + path, ...options };
}

function picker(label: string, selector: string): Record<string, WidgetBinding> {
  const id = rules(label);
  return { [id]: { kind: "widget", widget: "offers-legacy", owner: "offer",
    config: { selector, container: ".form-group" }, covers: [id], owns: [] } };
}

// The variant API parses the conditions and converts the two flags to booleans
// (quotes-handlers.ts:543). The other fields are columns of the same rule row
// (db-types.ts:701 and quotes-handlers.ts:292). Keep the mappings ready for check 4.
const redirect = { control: type, equals: ["Redirect to an offer"] };
const after = { control: rule("When to redirect"), equals: ["After the offer is shown"] };
const straightAway = { control: rule("When to redirect"), equals: ["Straight away, before the auction"] };
export const funnelRuleFields: Readonly<Record<string, ScalarBinding>> = {
  [rule("Rule name")]: field("rule_name"),
  [type]: field("rule_type", { valueMap: [
    { option: "Redirect to an offer", stored: "redirect_direct_offer" },
    { option: "Who can get offers", stored: "eligibility" },
    { option: "Who is turned away", stored: "disqualification" },
    { option: "Who enters the auction", stored: "auction_entry" },
  ] }),
  [rule("Order")]: field("priority", { number: { min: 1, max: 100, step: 1 } }),
  [rule("Status")]: field("status", { valueMap: [
    { option: "On", stored: "active" }, { option: "Off", stored: "disabled" },
  ] }),
  [rule("Match")]: field("match_mode", { valueMap: [
    { option: "All of these", stored: "all" }, { option: "Any of these", stored: "any" },
  ] }),
  [rule("Show the offer for")]: field("redirect_show_seconds", { number: { min: 2, max: 30, step: 1 }, showIf: after }),
  [rule("What the visitor sees")]: field("redirect_display", { showIf: after, valueMap: [
    { option: "The redirect banner", stored: "banner" }, { option: "Only the animation", stored: "animation" },
  ] }),
  [rule("Redirect to offer")]: field("target_offer_id", { number: { min: 1, step: 1 }, showIf: redirect }),
  [rule("Redirect %")]: field("redirect_pct", { number: { min: 0, max: 100 }, showIf: redirect }),
  [advanced.find(child => child.label === "Redirect link")!.id]: field("redirect_url", { showIf: straightAway }),
  [advanced.find(child => child.label === "This link is on the approved list")!.id]: field("redirect_url_allowlisted", { showIf: straightAway }),
};

const conditionBuilder = "NEEDS: rules widget use for the selected variant's #lg-frr-cond-mount and conditions_json";

export const part: EntrySpecPart = {
  entry,
  bindings: {
    // These selects identify the variant for the read. The island looks them up
    // by document ID and never writes them to a rule (ui-rules-builder.ts:4191).
    ...picker("Quote", "#lg-frr-quote"),
    ...picker("Funnel", "#lg-frr-funnel"),
    ...picker("Version", "#lg-frr-variant"),
    // Keep the empty state, table, row buttons and dialog under the same root.
    // The existing island resolves its handlers inside it (ui-rules-builder.ts:4166–4199).
    [table]: {
      kind: "widget", widget: "offers-legacy", owner: "offer", config: { selector: "#lg-frr-root" },
      covers: [table], owns: [],
    },
  },
  pendingReasons: {
    ...Object.fromEntries(Object.entries(funnelRuleFields).map(([id, binding]) => [
      id, "NEEDS: lane 1 check 4 for " + binding.key.slice("existing:".length) + " through prepareOneRule",
    ])),
    [rules("This version uses split (set in Funnel settings, read-only here)")]:
      "NEEDS: selected version's auction name readout (the rule row only identifies its variant)",
    [rules("Also opens from the funnel (same rules)")]:
      "NEEDS: LinkBinding for the selected funnel/version and its rules return URL (fn-routing, Redirect and eligibility)",
    // Null means immediate. Every saved duration from 2 to 30 means after. A fixed
    // option mapped to 5 would misrepresent existing durations (ui-rules-builder.ts:4578).
    [rule("When to redirect")]: "NEEDS: redirect timing control preserving the selected rule's duration and dependent fields",
    [rule("Conditions")]: conditionBuilder,
    ...Object.fromEntries(conditions.map(child => [child.id, conditionBuilder])),
    [rule("In plain words")]: "NEEDS: selected funnel rule sentence including its action, target and redirect timing",
    [rule("Rule window buttons")]: "NEEDS: variant rule dialog actions with an unchanged-save guard before PATCH",
  },
};
