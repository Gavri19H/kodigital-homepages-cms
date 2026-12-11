import { existsSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { KEYS_9A } from "../src/public/leadgen/dynamic/keys/9a";

// The lane 9a registry ids (K9a-NN). Full-editor slices P13 / P14 add KR6-* keys whose owner lane is also 9a; they
// have their own registries and pins (keys/r6-p13.ts, keys/r6-p14.ts).
const keys = ALL_KEYS.filter(key => key.owner === "9a" && key.id.startsWith("K9a-"));
const locations = keys.map(({ id, record, path }) => [id, record, path]);
const registryFile = new URL("../../../funnel-cms-plan/lanes/EXEC/data/keys.tsv", import.meta.url);

it("exports exactly the 37 stored lane 9a IDs and their paths in registry order", () => {
  expect(keys).toEqual(KEYS_9A);
  expect(keys).toHaveLength(37);
  // The frozen TSV locations also run in checkouts without the sibling plan repository.
  expect(locations).toEqual([
    ["K9a-01", "part-type:Checkout", "props.plan_cards_look.line_under_button"],
    ["K9a-02", "part-type:Checkout", "props.plan_cards_look.price_look"],
    ["K9a-03", "part-type:Checkout", "props.plan_cards_look.badge_look"],
    ["K9a-04", "part-type:Checkout", "props.plan_cards_look.unpicked_badge_colour"],
    ["K9a-05", "part-type:Checkout", "props.plan_cards_look.ribbon_look"],
    ["K9a-06", "part-type:Checkout", "props.plan_cards_look.ribbon_colour"],
    ["K9a-07", "part-type:Checkout", "props.plan_cards_look.size"],
    ["K9a-08", "part-type:Checkout", "props.plan_cards_look.columns_desktop"],
    ["K9a-09", "part-type:Checkout", "props.plan_cards_look.plan_picked"],
    ["K9a-10", "part-type:Checkout", "props.plan_cards_look.most_popular_ribbon"],
    ["K9a-11", "part-type:Checkout", "props.plan_cards_look.tap_action"],
    ["K9a-12", "part-type:Checkout", "props.pay_look.wallet_buttons"],
    ["K9a-13", "part-type:Checkout", "props.pay_look.payment_method_picked"],
    ["K9a-14", "part-type:Checkout", "props.pay_look.card_brand_logos"],
    ["K9a-15", "part-type:Checkout", "props.pay_look.secure_line"],
    ["K9a-16", "part-type:Checkout", "props.pay_look.legal_line_above"],
    ["K9a-17", "part-type:Checkout", "props.summary_look.summary_look"],
    ["K9a-18", "part-type:Checkout", "props.summary_look.discount_save_colour"],
    ["K9a-19", "part-type:Checkout", "props.pay_look.card_fields"],
    ["K9a-20", "part-type:Checkout", "props.pay_look.pay_button"],
    ["K9a-21", "part-type:Checkout", "props.pay_look.messages_show"],
    ["K9a-22", "part-type:Checkout", "props.pay_look.while_paying"],
    ["K9a-23", "part-type:Checkout", "props.summary_look.total_changes"],
    ["K9a-24", "part-type:Checkout", "props.summary_look.new_price"],
    ["K9a-25", "part-type:Checkout", "props.after_payment.after_payment_go"],
    ["K9a-26", "part-type:Checkout", "props.summary_look.show_old_new"],
    ["K9a-27", "part", "props.dyn.button_look.look"],
    ["K9a-28", "quote-area:popups", "rules[].exit.never_right_after"],
    ["K9a-29", "part-type:Checkout", "props.addon_look.steps_shown"],
    ["K9a-30", "quote-area:connectors", "plan[].cells[op=register].messages"],
    ["K9a-33", "part-type:GetApp", "props.buttons_shown"],
    ["K9a-34", "part-type:GetApp", "props.app_store_rating"],
    ["K9a-35", "part-type:GetApp", "props.google_play_rating"],
    ["K9a-36", "part-type:GetApp", "props.badge_look"],
    ["K9a-38", "theme", "dyn.checkout.selected"],
    ["K9a-39", "quote-area:connectors", "plan[].cells[op=register].wait_s"],
    ["K9a-40", "part-type:Checkout", "props.source"],
  ]);
});

it("gives every stored lane 9a key a unique record and path pair", () => {
  const pairs = keys.map(({ record, path }) => JSON.stringify([record, path]));
  expect(new Set(pairs).size).toBe(keys.length);
});

it.skipIf(!existsSync(registryFile))("matches each stored ID, record and path in keys.tsv byte for byte", () => {
  const expected = [];
  for (const line of readFileSync(registryFile, "utf8").split(/\r?\n/)) {
    const [lane, id, , , , status, record, path] = line.split("\t");
    if (lane === "9a" && status !== "drop") expected.push([id, record, path]);
  }
  expect(locations).toEqual(expected);
});
