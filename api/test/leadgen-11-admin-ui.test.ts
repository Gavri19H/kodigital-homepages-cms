// #11 stream C (admin), C7: the legacy auction page's pure pieces.
//   - hole 18: a key-only company picked in the Companies tag box saves into
//     carrier_keys and still matches that carrier in the real engine
//     (evaluateCarrierRules, src/leadgen/auction-rules.ts);
//   - the share summary line on Bucket edit.
// The rendered pages are checked in leadgen-11-admin-api.test.ts (it has the D1 harness).

import { describe, expect, it } from "vitest";
import { companyTagsToMatch, matchToCompanyTags, renderRulesPanel, ruleCompanies, shareSummary, type BucketsView } from "../src/admin/leadgen/ui-auctions";
import { embedFn } from "../src/admin/leadgen/embed-fn";
import { evaluateCarrierRules } from "../src/leadgen/auction-rules";
import { defaultShareSettings } from "../src/admin/leadgen/auctions-handlers";

describe("#11 hole 18 — the Companies tag box saves what the engine matches", () => {
  it("a key-only company saves into carrier_keys and matches that carrier; a named one saves into carrier_names (case-blind)", () => {
    const match = companyTagsToMatch([
      { name: "", key: "ratezip" },
      { name: "Geico", key: "geico_2" },
    ]);
    expect(match).toEqual({ carrier_names: ["Geico"], carrier_keys: ["ratezip"] });
    const rule = { rule_id: 1, action: "exclude" as const, carrier_match: match, enabled: 1 };
    // the key-only company: matched by its key, it has no name in the reply
    expect(evaluateCarrierRules([rule], { carrier_key: "ratezip" }, {}).excluded_pre_floor).toBe(true);
    // the named one: matched by name whatever its key
    expect(evaluateCarrierRules([rule], { carrier_key: "x", carrier_name: "GEICO " }, {}).excluded_pre_floor).toBe(true);
    // refuse: another company is untouched
    expect(evaluateCarrierRules([rule], { carrier_key: "progressive", carrier_name: "Progressive" }, {}).excluded_pre_floor).toBe(false);
  });

  it("the same function, as embedded in the page script, gives the same answer; an edit reads a saved match back", () => {
    const embedded = new Function(`return ${embedFn(companyTagsToMatch)};`)() as typeof companyTagsToMatch;
    expect(embedded([{ name: "", key: "ratezip" }])).toEqual({ carrier_keys: ["ratezip"] });
    expect(embedded([{ name: "  ", key: "" }])).toEqual({});
    expect(matchToCompanyTags({ carrier_names: ["Geico"], carrier_keys: ["ratezip"] })).toEqual([
      { name: "Geico", key: "" },
      { name: "", key: "ratezip" },
    ]);
    expect(matchToCompanyTags(null)).toEqual([]);
  });
});

describe("#11 C7 — a share's summary line", () => {
  it("reads like the screens: winner · floor · show · cards, per offer · suffix", () => {
    const settings = { ...defaultShareSettings(), show_at_most: 5, per_offer_at_most: 1, multi_offer: "disabled" as const };
    expect(shareSummary({ settings, rule_count: 1, has_waterfall: true })).toBe("Highest bid · 10% floor · winner only · 5 cards, 1 per offer · waterfall");
    expect(shareSummary({ settings, rule_count: 2, has_waterfall: false })).toBe("Highest bid · 10% floor · winner only · 5 cards, 1 per offer · 2 rules");
    expect(shareSummary({ settings: { ...settings, floor_type: "absolute_bid", floor_value: 3, show_at_most: 0, per_offer_at_most: 0 }, rule_count: 0, has_waterfall: false })).toBe(
      "Highest bid · $3 floor · winner only · no card limit, no limit per offer · 0 rules",
    );
  });
});

describe("#11 re-review — rules panel edge states", () => {
  const view = (over: Partial<BucketsView>): BucketsView => ({
    loaded: false, rulesInShares: true, buckets: [], auctionRuleCount: 0, editorPath: "/admin/leadgen/auction/lga_x/edit",
    share: null, shareMissing: false, clickBehavior: "keep", companiesSeen: [], ...over,
  } as BucketsView);
  it("buckets that fail to load draw no rule list and no rule form (rules belong to a share)", () => {
    const html = renderRulesPanel([], [], [], false, view({}));
    expect(html).toContain("Couldn't load the Buckets");
    expect(html).not.toContain('id="lg-a-rule-builder"');
    expect(html).not.toContain('id="lg-a-rules-list"');
  });
  it("a database before Buckets keeps its flat rules and the rule form", () => {
    expect(renderRulesPanel([], [], [], false, view({ rulesInShares: false }))).toContain('id="lg-a-rule-builder"');
  });
  it("a company rule with no companies reads 'every company'", () => {
    expect(ruleCompanies(null)).toBe("every company");
  });
});
