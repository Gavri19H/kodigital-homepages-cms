import { afterAll, assert, beforeAll, expect, it, vi } from "vitest";
import { DEFAULT_OFFER_SETTINGS, validateOfferDoc } from "../src/public/leadgen/dynamic/l8/model";
import type { CheckoutSource } from "../src/public/leadgen/dynamic/l8/quote-sources";
import { checkoutAccountEmailIssue, type CheckoutAccountEmailInput } from "../src/public/leadgen/dynamic/l9/rules";
import { call, createDb, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

const accountId = "lgpo_01J00000000000000000000001";
const emailId = "lgpo_01J00000000000000000000002";
const archivedId = "lgpo_01J00000000000000000000003";
const legacyId = "lgpo_01J00000000000000000000004";
const otherAccountId = "lgpo_01J00000000000000000000005";
const splitId = "lga_01J00000000000000000000001";

function offer(id: string, identity?: "email" | "app_account", status: "active" | "archived" = "active") {
  const { doc, issues } = validateOfferDoc({
    id, name: "Membership", provider: "stripe", mode: "test", status,
    payment_settings: identity && { identity }, settings: DEFAULT_OFFER_SETTINGS,
    products: [{ key: "four_weeks", name: "Four weeks", kind: "subscription", addon: false,
      app_plan_id: "membership", regular_cents: 1499, interval: { unit: "week", count: 4 },
      provider_ref: "price_membership", labels: [] }],
    price_lists: [], codes: { from_link: false, items: [] },
  });
  expect(issues).toEqual([]);
  assert.isDefined(doc);
  return doc;
}

function checkout(source: CheckoutSource, question_id?: string) {
  return { type: "Checkout", question_id, props: { source, mode: "buy" } };
}

const accountCheckout = checkout({ offer: accountId }, "walk_checkout");
const emailQuestion = { type: "EmailInputQuestion", question_id: "contact", question_key: "contact",
  internal_field: "membership_address", answer_type: "string", props: { label: "Email address" } };
const stack = (...children: unknown[]) => ({ type: "Stack", question_id: "group", children });
const pay = { components: [accountCheckout] };
const email = { components: [stack(emailQuestion)] };
const split = { components: [checkout({ auction: splitId }, "split_checkout")] };

type Scenario = {
  name: string;
  screens: { components: unknown[]; display_mode?: "popup" }[];
  members?: string[];
  missing: [screenIndex: number, part: string][];
};
type SavedSection = {
  id: number;
  public_id: string;
  display_mode?: "popup";
  content_json: { components: unknown[] };
};
const scenarios: Scenario[] = [
  { name: "app-account checkout without email", screens: [pay], missing: [[0, "walk_checkout"]] },
  { name: "email on an earlier screen", screens: [email, pay], missing: [] },
  { name: "email after checkout", screens: [pay, email], missing: [[0, "walk_checkout"]] },
  { name: "explicit and legacy email identities", screens: [{ components: [
    checkout({ offer: emailId }, "email_offer"), checkout({ offer: legacyId }, "old_offer"),
  ] }], missing: [] },
  { name: "active app-account member in a mixed split", screens: [split], members: [emailId, accountId],
    missing: [[0, "split_checkout"]] },
  { name: "two app-account members produce one issue for the checkout", screens: [split],
    members: [accountId, otherAccountId], missing: [[0, "split_checkout"]] },
  { name: "only archived app-account members", screens: [split], members: [archivedId, emailId], missing: [] },
  { name: "email beside nested checkouts counts only for the next screen",
    screens: [{ components: [emailQuestion, stack(accountCheckout, checkout({ auction: splitId }))] }, pay],
    members: [accountId, emailId], missing: [[0, "walk_checkout"], [0, "p2"]] },
  { name: "pop-up email and checkout are excluded",
    screens: [{ components: [emailQuestion, accountCheckout], display_mode: "popup" }, pay],
    missing: [[1, "walk_checkout"]] },
];

let db: SqliteDb;
let variant: string;
let offers: CheckoutAccountEmailInput["offers"];
beforeAll(async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  db = createDb();
  offers = {
    [accountId]: offer(accountId, "app_account"), [emailId]: offer(emailId, "email"),
    [archivedId]: offer(archivedId, "app_account", "archived"), [legacyId]: offer(legacyId),
    [otherAccountId]: offer(otherAccountId, "app_account"),
  };
  const quote = await call(db, "POST", "/api/admin/leadgen/quotes", {
    quote_name: "Account email check", activity: "quote_funnel", verticals: ["life"],
  });
  expect(quote.status, JSON.stringify(quote.json)).toBe(201);
  const funnels = quote.json.funnels as { variants: { public_id: string }[] }[];
  variant = funnels[0]!.variants[0]!.public_id;
  await markNewerEngine(db, (quote.json.funnels as { public_id: string }[])[0]!.public_id); // CR-S2-8: Checkout parts are a newer-engine feature
});
afterAll(() => { db.close(); vi.unstubAllGlobals(); });

it.each(scenarios)("$name", async ({ screens, members = [], missing }) => {
  // Same two admin saves as dyn-l9-seed's makeSection and seedJourney.
  const saved: SavedSection[] = [];
  for (const [index, { components, display_mode }] of screens.entries()) {
    const section = await call(db, "POST", "/api/admin/leadgen/sections", {
      section_name: "Screen " + index, headline_text: "Membership", activity: "quote_funnel", vertical: "life",
      status: "active", continue_mode: "button", display_mode, content_json: { components },
    });
    expect(section.status, JSON.stringify(section.json)).toBe(201);
    saved.push(section.json as SavedSection);
  }
  const placed = await call(db, "PUT", "/api/admin/leadgen/variants/" + variant, {
    sections: saved.map((section, position) => ({ section_id: section.id, position })),
  });
  expect(placed.status, JSON.stringify(placed.json)).toBe(200);
  const order = placed.json.sections as { section_id: number }[];
  const orderedScreens = order.map(({ section_id }) => {
    const section = saved.find(row => row.id === section_id)!;
    return { section: section.public_id, displayMode: section.display_mode, nodes: section.content_json.components };
  });
  expect(checkoutAccountEmailIssue({ screens: orderedScreens, offers, auctionMembers: { [splitId]: members } }))
    .toEqual(missing.map(([index, part]) => ({ code: "ACCOUNT_EMAIL_MISSING", section: saved[index]!.public_id, part })));
});
