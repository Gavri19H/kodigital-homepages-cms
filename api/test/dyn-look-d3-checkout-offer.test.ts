import { expect, it } from "vitest";
import { ADD_PART_TYPES } from "../src/admin/leadgen/studio/add-part";
import { publishChecks, next, type Id } from "./helpers/publish-checks";

const t = publishChecks();
const checkout = (question_id: string, source: Record<string, unknown>, more = {}) => ({ type: "Checkout", question_id, props: { source, ...more } });
const row = (section: Id, message: string, qid = "pay", n = 0) => ({
  path: `activation.check.checkout_not_connected.${section.public_id}.${qid}.${n}`, scope: "component", severity: "warning",
  message: expect.stringContaining(message), fix_url: `/admin/leadgen/sections/${section.public_id}/edit?q=${qid}&tab=content`,
});
const split = (members: { offer: string; share: number }[]) => t.save("POST", "/auctions",
  { quote_id: t.quote.id, auction_name: "Plans split", auction_type: "static" }, 201).then(async auction => {
  if (members.length) await t.save("PUT", `/dyn/l8/auctions/${auction.public_id}/members`, { members });
  return auction;
});
// The check reads only the names of the stored keys.
const addKeys = (offer: string) => {
  for (const name of ["stripe_secret_key", "stripe_publishable_key"]) t.sqlite.prepare(`INSERT INTO leadgen_dyn_vault
    (owner_kind, owner_id, key_name, cipher, key_id) VALUES ('product_offer', ?, ?, 'sealed', 'k1')`).run(offer, name);
};

// R7-051 "A new Checkout starts safe and warns when no offer or payment is connected".
it.each(["part-checkout", "part-plan-cards", "part-addon-offer"])("warns about a stored %s that has no offer yet", async tile => {
  const { type, defaultProps } = ADD_PART_TYPES[tile]!;
  const part = { type, question_id: "pay", props: defaultProps };
  const plans = await t.section("Plans");
  // The save route refuses the tile's start until an offer is picked, so only an older or imported row can hold it.
  await t.save("PATCH", "/sections/" + plans.public_id, { content_json: { components: [part] } }, 400);
  t.sqlite.prepare("UPDATE leadgen_sections SET content_json = ? WHERE id = ?").run(JSON.stringify({ components: [part] }), plans.id);
  await t.place([plans]);
  expect(await t.rows("checkout_not_connected")).toEqual([row(plans, "This checkout has no offer")]);
});

it("warns about a split with no active offer", async () => {
  const offer = await t.offer();
  const plans = await t.section("Plans", [checkout("pay", { auction: (await split([])).public_id })]);
  await t.place([plans]);
  expect(await t.rows("checkout_not_connected")).toEqual([row(plans, "No active offer in the split this checkout uses (Plans split)")]);
  await t.edit(plans, checkout("pay", { auction: (await split([{ offer: offer.id, share: 100 }])).public_id }));
  t.sqlite.prepare("UPDATE leadgen_dyn_product_offers SET status = 'archived'").run();
  expect(await t.rows("checkout_not_connected")).toEqual([row(plans, "No active offer")]);
});

it("warns about each offer of the split without payment keys, and stops once they are stored", async () => {
  const [club, pass, spare] = [await t.offer("Club"), await t.offer("Pass"), await t.offer("Spare")];
  const auction = await split([{ offer: club.id, share: 60 }, { offer: pass.id, share: 40 }, { offer: spare.id, share: 0 }]);
  const plans = await t.section("Plans", [checkout("pay", { auction: auction.public_id })]);
  await t.place([plans]);
  expect(await t.rows("checkout_not_connected")).toEqual([row(plans, "no payment keys (Club)"), row(plans, "no payment keys (Pass)", "pay", 1)].map(found => ({ ...found, severity: "error" })));
  addKeys(club.id);
  expect(await t.rows("checkout_not_connected")).toEqual([row(plans, "no payment keys (Pass)")]);
  addKeys(pass.id);
  expect(await t.rows("checkout_not_connected")).toEqual([]);
});

it("says nothing about a Checkout with an offer, nor an add-on that follows the payment", async () => {
  const offer = await t.offer();
  const plans = await t.section("Plans", [checkout("pay", { offer: offer.id })]);
  const extra = await t.section("Extra", [checkout("extra", { follow_payment: true }, { mode: "one_tap" }), next]);
  await t.place([plans, extra]);
  expect(await t.rows("checkout_not_connected")).toEqual([]);
});
