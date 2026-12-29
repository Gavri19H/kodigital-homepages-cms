// T37.3: a Checkout before an offer and payment are connected. Written from tasks/T37-tester.md and its writer's corrections
// alone: rows 4 and 7 are right when the finding is there and names the split or says to pick one under Offer from; that it
// is a warning and not a block is known and only written down. The card company is a stand-in that writes every request down.
import { setUp } from "./helpers/t37-controls";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { DEFAULT_OFFER_SETTINGS } from "../src/public/leadgen/dynamic/l8/model";
import { next, tell, type Made, type SetUp } from "./helpers/t37-set-up";
import type { Finding } from "./helpers/t37-operator";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const email = { type: "EmailInputQuestion", question_id: "q_email", question_key: "email", internal_field: "email", answer_type: "string", required: true, props: { label: "Email" } };
const keys = (f: Finding) => /Club/.test(f.text) && /payment keys?|\bkeys?\b/i.test(f.text);
const cannotPay = (f: Finding) => /(can(no|')t|cannot|not able to) (pay|buy)|no payment keys/i.test(f.text);
const noOffer = (f: Finding) => /Plans split/.test(f.text) && /no (active )?(product )?offer/i.test(f.text);
const pick = (f: Finding) => /Offer from/.test(f.text);
const blocks = (f: Finding) => f.kind !== "warning";

describe.skipIf(!hasSqlite)("T37.3 a Checkout before an offer and payment are connected", () => {
  let t: SetUp, q: Made, older: Made, club: string, split: string, plans: string, olderPlans: string;
  const card: string[] = [];
  beforeAll(async () => {
    t = await setUp();
    vi.mocked(globalThis.fetch).mockImplementation(async (input: any, init?: any) => {
      const url = new URL(String(input?.url ?? input)), method = String(init?.method ?? input?.method ?? "GET");
      card.push(`${method} ${url.origin}${url.pathname}`);
      if (method === "GET" && /\/v1\/prices\/price_four_weeks$/.test(url.pathname)) return Response.json({ id: "price_four_weeks", object: "price", active: true, livemode: false, currency: "usd", type: "recurring",
        unit_amount: 900, unit_amount_decimal: "900", recurring: { interval: "week", interval_count: 4 }, product: "prod_four_weeks", metadata: {} });
      if (method === "GET") return Response.json({ object: "list", has_more: false, data: [] });
      return Response.json({ error: { type: "invalid_request_error", message: "Not part of this stand-in" } }, { status: 400 });
    });
    const make = async (name: string) => { const own = await t.plain("Plans"); return { own, q: await t.funnel(name, await t.screen("Email", [email, next]), [own, await t.plain("Thanks")]) }; };
    const now = await make("Checkout"), then = await make("Older copy");
    q = now.q; plans = now.own.public_id; older = then.q; olderPlans = then.own.public_id;
    const offer = await t.kit.send("POST", "/dyn/l8/offers", { name: "Club", provider: "stripe", mode: "test", status: "active", settings: DEFAULT_OFFER_SETTINGS,
      products: [{ name: "Four weeks", kind: "subscription", addon: false, regular_cents: 900, interval: { unit: "week", count: 4 }, app_plan_id: "four_weeks", provider_ref: "price_four_weeks", labels: [] }],
      price_lists: [], codes: { from_link: false, items: [] } });
    club = String(offer.id);
    split = String((await t.kit.send("POST", "/auctions", { auction_name: "Plans split", quote_id: q.num, status: "active" })).public_id);
    await t.kit.send("PUT", `/dyn/l8/auctions/${split}/members`, { members: [{ offer: club, share: 100 }] });
  }, 180_000);
  afterAll(() => t?.close());

  async function addCheckout() {
    await t.op.screen(plans, q.id);
    await t.page.locator('[data-rail-tab="add"]').click();
    // T118: + Add has no search box; the part stands in the fold 'Paywall and checkout'.
    const fold = t.page.locator("details[data-part-group]:visible").filter({ has: t.page.locator('[data-part-id="part-checkout"]') });
    if (!await fold.evaluate((e: any) => e.open)) await fold.locator(":scope > summary").click();
    await fold.locator('[data-part-id="part-checkout"]:visible').click();
    await source().waitFor();
  }

  const source = () => t.page.locator("#l9-source:visible");
  const checkout = () => t.kit.stored(plans).find(c => c.type === "Checkout");

  it("row 1: a new Checkout: 'Choose an offer or auction'; Plans and Payment on, Order summary and Guarantee line off", async () => {
    await addCheckout();
    expect((await source().locator("option:checked").innerText()).trim()).toBe("Choose an offer or auction");
    const shown = (id: string) => t.page.locator(`#l9-show-${id}:visible`).isChecked();
    expect({ plans: await shown("plans"), summary: await shown("summary"), payment: await shown("payment"), guarantee: await shown("guarantee") })
      .toEqual({ plans: true, summary: false, payment: true, guarantee: false });
  }, 90_000);

  it("row 2: Save without an offer: refused with a request to choose one, nothing stored", async () => {
    const before = JSON.stringify(t.kit.stored(plans)), from = t.kit.sent.length;
    await t.page.locator("#lg-section-save").click(); await t.op.settle();
    // T118: under Save stands one short line; the request itself stands under Checks.
    await t.page.locator("[data-studio-validation-chip]").click();
    await t.page.getByRole("button", { name: "Check again" }).waitFor();
    const says = await t.page.evaluate(() => (globalThis as any).document.body.innerText) as string;
    console.log("T37 | T37.3 row 2 |", says.replace(/\s+/g, " "));
    expect(says).toMatch(/choose .*auction or product offer/i);
    expect(JSON.stringify(t.kit.stored(plans))).toBe(before);
    expect(t.kit.sent.slice(from).filter(s => /\/sections\/lgs_\w+$/.test(s.path) && s.status < 400)).toEqual([]);
    await t.op.screen(plans, q.id);
    expect(await t.page.locator("[data-outline-row]:visible", { hasText: "Checkout" }).count()).toBe(0);
  }, 90_000);

  it("row 3: Offer from Offer · Club: publishing blocked for missing payment keys, Club named", async () => {
    await addCheckout();
    await source().selectOption({ label: "Offer · Club" });
    await t.op.more("After"); await t.page.getByLabel("After payment", { exact: true }).filter({ visible: true }).first().selectOption({ label: "Thanks" });
    await t.op.saveScreen();
    const all = await t.list(q); tell("T37.3 row 3", all);
    const mine = all.filter(f => keys(f) && !/not been checked/.test(f.text));
    expect(mine).toHaveLength(1);
    expect(blocks(mine[0]!)).toBe(true);
    expect(await t.page.locator("[data-publish-verdict]").first().getAttribute("data-publish-verdict")).not.toBe("ok");
  }, 90_000);

  it("row 4: Offer from Auction · Plans split: the check names Club and says visitors sent to it cannot pay", async () => {
    await t.op.screen(plans, q.id); await t.op.layer(/Checkout/);
    await source().selectOption({ label: "Auction · Plans split" }); await t.op.saveScreen();
    const all = await t.list(q); tell("T37.3 row 4", all);
    const mine = all.filter(f => /Club/.test(f.text) && cannotPay(f));
    expect(mine).toHaveLength(1);
    expect(mine[0]!.text).toMatch(/split|sent/i);
    console.log("T37 | T37.3 row 4 is a", mine[0]!.kind);
  }, 90_000);

  it("row 5: both Stripe keys for Test saved: the missing-keys finding goes", async () => {
    await t.op.go(`/dyn/l8/offers/${club}`); await t.op.tab("Keys and test");
    await t.page.locator('[data-p17-option="Test"]:visible').first().click();
    for (const [key, value] of [["test_stripe_secret_key", ["sk", "test", "StandIn000000000000000000"]], ["test_stripe_publishable_key", ["pk", "test", "StandIn000000000000000000"]]] as const) {
      const entry = t.page.locator(`[data-l8-key="${key}"]:visible`).first();
      await entry.locator("input").fill(value.join("_"));
      await t.op.sends(() => entry.locator("[data-l8-action=save-key]").click(), /keys?/);
      expect(await entry.locator("[data-l8-key-status]").innerText()).not.toMatch(/Not set/);
      if (key.includes("secret")) { const half = await t.list(q); tell("T37.3 row 5, only the secret key", half); expect(half.filter(f => /Club/.test(f.text) && cannotPay(f)), "one key alone is not enough").toHaveLength(1); await t.op.go(`/dyn/l8/offers/${club}`); await t.op.tab("Keys and test"); await t.page.locator('[data-p17-option="Test"]:visible').first().click(); }
    }
    const all = await t.list(q); tell("T37.3 row 5", all);
    expect(all.filter(f => cannotPay(f) || (keys(f) && !/not been checked/.test(f.text)))).toEqual([]);
    expect(all.filter(noOffer)).toEqual([]);
  }, 150_000);

  it("row 6: Club removed from Plans split: a warning names the split, no active offer, visitors cannot buy", async () => {
    await t.op.go(`/dyn/l8/auctions/${split}`);
    await t.page.locator("[data-l8-remove-member]:visible").first().click();
    const yes = t.page.getByRole("button", { name: "Remove", exact: true }).filter({ visible: true }).last();
    await t.op.sends(() => yes.click(), /members/);
    const all = await t.list(q); tell("T37.3 row 6", all);
    const mine = all.filter(noOffer);
    expect(mine).toHaveLength(1);
    expect(mine[0]!.kind).toBe("warning");
    expect(mine[0]!.text).toMatch(/(can(no|')t|cannot) (buy|pay)/i);
  }, 90_000);

  it("row 7: an older copy whose Checkout is stored without an offer: a warning says to pick one under Offer from", async () => {
    const stored = structuredClone(checkout()!); delete stored.props.source;
    const content = { components: [...t.kit.stored(olderPlans), stored] };
    t.kit.database.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify(content), olderPlans);
    const all = await t.list(older); tell("T37.3 row 7", all);
    const mine = all.filter(pick);
    expect(mine).toHaveLength(1);
    console.log("T37 | T37.3 row 7 is a", mine[0]!.kind);
    expect((await t.list(q)).filter(pick), "the funnel that has an auction is not told so").toEqual([]);
  }, 90_000);

  it("nobody was charged: every request to the card company only read", () => {
    console.log("T37 | T37.3 card company |", JSON.stringify([...new Set(card)]));
    expect(card.filter(c => !c.startsWith("GET "))).toEqual([]);
  });
});
