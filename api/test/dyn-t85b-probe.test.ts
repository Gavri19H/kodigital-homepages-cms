// Batch T17: whoever paid at the bank gets the purchase finished, also in a browser that remembers nothing, and never pays
// twice. Judged only by what the buyer sees from the return on, by the server's answers, and by what the stand-in card
// company was asked for; see helpers/t17-new-browser.ts. The return address is taken as the page gives it to the card company.
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { forgetConnectorsArea } from "../src/public/leadgen/dynamic/l11/server/area-cache";
import { validateConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/validate";
import { vaultPut } from "../src/leadgen/dyn-vault";
import { hasBrowser } from "./helpers/t07-checkout";
import { createHash } from "node:crypto";
import { RETRY_TASK } from "../src/public/leadgen/dynamic/l11/server/retry";
import { BUYERS, CLAIM, closeBrowsers, END, GO, NEXT, openShop, OTHER, PAID, PLAN, SECOND as SECOND_PLAN, THANKS, type Setup, type Shop, type Trouble, type Visit, type Way, type Who } from "./helpers/t17-new-browser";

type InPage = any; // eslint-disable-line @typescript-eslint/no-explicit-any
declare const sessionStorage: InPage, localStorage: InPage, location: InPage, globalThis: InPage;

const NOTHING = /nothing (was|has been|is|got) charged|(not|n.t)( been| yet)? charged|no (money|payment|charge) (was|has been) (taken|made)/i;
const UNSURE = /could ?n.t|could not|can.t|cannot|unable|not confirmed|still (checking|confirming)|not sure/i;
const REFUSED = /declin|refus|reject|(didn.t|did not|wasn.t|was not|not) (approved?|authori[sz]ed|go through|confirm(ed)?)|payment failed|couldn.t (verify|authenticate|approve)|unable to (verify|authenticate)/i;
const RETRY = /^(try again|retry|check again|try once more)/i;
const PAY = /\b(pay|buy|subscribe|purchase|paypal)\b/i;
const FIRST = BUYERS[0]!, SECOND = BUYERS[1]!;

const hash = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 12);

let shop: Shop;
afterEach(async () => { const last = shop as Shop | undefined; shop = undefined!; await last?.close(); }, 30_000);
afterAll(closeBrowsers, 30_000);

const button = (visit: Visit, name: RegExp | string) => visit.page.getByRole("button", { name }).filter({ visible: true }).first();
const ready = (visit: Visit, name: RegExp | string) => button(visit, name).isEnabled({ timeout: 50 }).catch(() => false);
const thanked = (visit: Visit) => visit.page.getByText(THANKS).isVisible().catch(() => false);
const words = (text = "") => text.replace(/\s+/g, " ").trim();
const now = (visit: Visit) => words(visit.seen.at(-1)?.text);
async function until(visit: Visit, ms: number, what: () => Promise<boolean>) {
  const from = Date.now();
  while (Date.now() - from < ms) { if (await what()) return Date.now() - from; await visit.page.waitForTimeout(50); }
  return undefined;
}

/** From wherever the funnel stands to the bank's page, as a buyer goes: types the email, picks the plan, presses Pay. */
async function pay(visit: Visit, email: string, options: { exit?: boolean; plan?: string } = {}) {
  let claimed = !options.exit;
  const plan = options.plan ?? PLAN;
  const there = await until(visit, 25_000, async () => {
    const field = visit.page.locator("input[type=email]:visible").first();
    if (await field.isVisible().catch(() => false) && !(await field.inputValue().catch(() => "-"))) await field.fill(email).catch(() => {});
    if (await ready(visit, GO)) { await button(visit, GO).click({ timeout: 1000 }).catch(() => {}); return false; }
    if (!await ready(visit, PAY)) return false;
    if (!claimed) { claimed = true; await claimDiscount(visit); return false; }
    return true;
  });
  if (there === undefined) throw new Error("SET-UP: no way to the pay button; the page says: " + now(visit).slice(0, 600) + " | " + visit.errors.join("; ") + " | " + shop.side.unknown.join(", ")
    + " | " + visit.replies.filter(one => one.status >= 400).map(one => one.path + " " + one.status + " " + one.body.slice(0, 200)).join("; "));
  await visit.page.getByText(plan, { exact: true }).filter({ visible: true }).first().click();
  if (plan === PLAN) await expect.poll(() => now(visit), { timeout: 5000 }).toContain("$24.99");
  await visit.page.waitForTimeout(300);
  await button(visit, await ready(visit, /^paypal$/i) ? /^paypal$/i : PAY).click();
  await visit.page.waitForURL(/bank\.example\.com/, { timeout: 15_000 });
  return new URL(visit.page.url()).searchParams.get("id")!;
}
/** The visitor wants to leave, and takes the lower price that is offered. */
async function claimDiscount(visit: Visit) {
  await visit.page.waitForTimeout(500);
  const before = now(visit);
  await visit.page.evaluate(() => globalThis.history.back());
  await button(visit, CLAIM).click().catch(error => { throw new Error(`SET-UP: no exit discount; before "${before.slice(0, 200)}", after "${now(visit).slice(0, 200)}" ${String(error).slice(0, 80)}`); });
}

/** A buyer stands at the bank and says yes or no there: the address the card company then sends the browser to. */
async function atTheBank(setup: Setup, yes = true) {
  shop = await openShop(setup);
  const visit = await shop.browser(setup.who === "signed in" ? FIRST : undefined);
  await visit.page.goto(setup.test ? shop.testAddress : shop.address);
  await until(visit, 15_000, () => ready(visit, GO));
  await visit.page.waitForTimeout(300);
  shop.usual = new Set(visit.replies.map(one => one.path));
  const payment = await pay(visit, FIRST.email, setup);
  return { visit, payment, address: shop.side.decide(payment, yes) };
}
interface From { seen: number; replies: number; at: number }
/** Opens an address and gives the point from which everything counts. */
async function back(visit: Visit, address: string): Promise<From> {
  const from = { seen: visit.seen.length, replies: visit.replies.length, at: Date.now() };
  await visit.page.goto(address, { waitUntil: "commit" });
  return from;
}


type Row = { attempt_id: string; status: string; provider_ref: string; amount_cents: number; result_json: string; updated_at: string };
const row = () => shop.sqlite.prepare("SELECT * FROM leadgen_dyn_pay_attempts ORDER BY rowid").get() as Row;
const sql = (text: string, ...values: unknown[]) => shop.sqlite.prepare(text).run(...values);
const job = () => RETRY_TASK.run(shop.env, new Date());
type Hook = (path: string, method: string, go: () => Promise<Response>) => Promise<Response> | undefined;
function hook(fn?: Hook) {
  const side = shop.side as any, real = side.realAnswer ??= side.answer.bind(side); // eslint-disable-line @typescript-eslint/no-explicit-any
  side.answer = (request: Request) => {
    const go = () => real(request) as Promise<Response>;
    return fn?.(new URL(request.url).pathname, request.method, go) ?? go();
  };
}
const seenId = () => row().provider_ref;
const inner = () => [...(shop.side as any).subs.values()][0]; // eslint-disable-line @typescript-eslint/no-explicit-any
const seen = () => ({ status: row().status, charges: shop.side.charges.length,
  schedules: shop.side.calls.filter(one => /^POST api\/v1\/subscription_schedules$/.test(one)).length,
  told: shop.side.partners.filter(one => one.body.includes('"purchase"')).length });
const DONE = { status: "succeeded", charges: 1, schedules: 1, told: 1 }, OPEN = { status: "requires_payment", charges: 1, schedules: 0, told: 0 };
const sleep = (ms: number) => new Promise(done => setTimeout(done, ms));
async function gone(yes = true) {
  const at = await atTheBank({ way: "bank check", who: "email only", partners: true, ...{ plan: OTHER } } as Setup, yes);
  await at.visit.context.close();
  return at;
}
async function thanks(visit: Visit, since = 0, ms = 15_000) {
  const took = await until(visit, ms, () => thanked(visit));
  await visit.page.waitForTimeout(700);
  expect(took, now(visit)).toBeDefined();
  expect(visit.seen.slice(since).flatMap(one => one.buttons).filter(one => PAY.test(one) || RETRY.test(one))).toEqual([]);
}
describe.runIf(hasBrowser)("T85 probe", () => {
  it("nobody comes back; another run changes nothing", async () => { await gone(); await job(); expect(seen()).toEqual(DONE); await job(); expect(seen()).toEqual(DONE);
    expect(JSON.parse(row().result_json)).toMatchObject({ paymentId: expect.any(String), visitor: expect.any(String) }); expect(row().result_json).not.toContain("buyerAt"); }, 60_000);
  it("two jobs at once", async () => { await gone(); await Promise.all([job(), job()]); expect(seen()).toEqual(DONE); }, 60_000);
  it("refused at the bank", async () => { await gone(false); await job(); await job(); expect(seen()).toEqual({ ...OPEN, charges: 0 }); }, 60_000);
  it("dies after the schedule, before the receipt", async () => { await gone(); let cut = 1;
    hook((path, method, go) => method === "POST" && /subscription_schedules\/./.test(path) && cut-- > 0 ? Promise.reject(new TypeError("cut")) : go());
    await job(); expect(seen()).toEqual({ ...OPEN, schedules: 1 }); await job(); expect(seen()).toEqual(DONE); }, 60_000);
  it("the receipt cannot be written: nothing is told until it is", async () => { await gone();
    sql("CREATE TRIGGER nope BEFORE UPDATE ON leadgen_dyn_pay_attempts WHEN NEW.status = 'succeeded' BEGIN SELECT RAISE(ABORT, 'no'); END");
    await job(); expect(seen()).toEqual({ ...OPEN, schedules: 1 }); sql("DROP TRIGGER nope"); await job(); expect(seen()).toEqual(DONE); }, 60_000);
  it("after the receipt, before the Purchase", async () => { await gone();
    sql("CREATE TRIGGER nope BEFORE INSERT ON leadgen_dyn_event_seen BEGIN SELECT RAISE(ABORT, 'no'); END");
    await job(); sql("DROP TRIGGER nope"); await job(); expect(seen()).toEqual({ ...DONE, told: 0 }); }, 60_000);
  it("500 and slow", async () => { await gone();
    hook(path => path.startsWith("/v1/subscriptions/") ? Promise.resolve(Response.json({ error: {} }, { status: 500 })) : undefined);
    await job(); expect(seen()).toEqual(OPEN);
    hook((path, _m, go) => path.startsWith("/v1/subscriptions/") ? sleep(1500).then(go) : undefined);
    await job(); expect(seen()).toEqual(DONE); }, 60_000);
  it.each(["succeeded", "canceled"])("already %s", async status => { await gone(); sql("UPDATE leadgen_dyn_pay_attempts SET status = ?", status);
    await job(); expect(seen()).toEqual({ ...OPEN, status }); }, 60_000);
  it("retired between the look and the lock", async () => { await gone(); let once = 1;
    hook((path, _m, go) => { if (path.startsWith("/v1/subscriptions/") && once-- > 0) sql("UPDATE leadgen_dyn_pay_attempts SET status = 'canceled', result_json = NULL"); return go(); });
    await job(); expect(seen()).toEqual({ ...OPEN, status: "canceled" }); }, 60_000);
  it("canceled at the card company", async () => { await gone(); inner().canceled = true; await job(); expect(seen()).toEqual(OPEN); }, 60_000);
  it("will be canceled at the card company", async () => { await gone(); inner().cancel_at_period_end = true; await job(); expect(seen()).toEqual(OPEN); }, 60_000);
  it.each(["amount_cents = amount_cents - 1", "currency = 'eur'", "result_json = json_set(result_json, '$.plan.id', 'other')",
    "result_json = json_set(result_json, '$.clientSecret', 'pi_other_secret_x')", "created_at = datetime('now', '-8 days')", "buyer_key = 'else@example.com'"])("doesn't match: %s", async change => {
    await gone(); sql("UPDATE leadgen_dyn_pay_attempts SET " + change); await job(); expect(seen()).toEqual(OPEN); }, 60_000);
  it("the offer is deleted", async () => { await gone(); sql("UPDATE leadgen_dyn_pay_attempts SET offer_id = 'lgpo_gone'"); await job(); expect(seen()).toEqual(OPEN); }, 60_000);
  it("a hundred open ones, the paid one last", async () => { await gone(); const { attempt_id } = row();
    for (let i = 0; i < 100; i++) sql(`INSERT INTO leadgen_dyn_pay_attempts (attempt_id, quote_id, offer_id, product_id, provider, mode, kind, buyer_key, status, provider_ref, amount_cents, currency, result_json, updated_at)
      SELECT ?, quote_id, offer_id, product_id, provider, mode, kind, 'n@example.com', status, 'sub_none' || ?, amount_cents, currency, result_json, datetime('now', '-1 hour') FROM leadgen_dyn_pay_attempts WHERE attempt_id = ?`, "none" + i, i, attempt_id);
    const before = shop.side.calls.length; let runs = 0;
    while (row().status !== "succeeded" && runs < 9) { await job(); if (!runs++) console.error("PROBE calls in the first minute", shop.side.calls.length - before); }
    expect(runs).toBe(6); expect(seen()).toEqual(DONE); }, 60_000);
  it("an empty list", async () => { await gone(false); sql("DELETE FROM leadgen_dyn_pay_attempts"); const before = shop.side.calls.length; await job(); expect(shop.side.calls.length).toBe(before); }, 60_000);
  it("the job keeps the buyer's own time for another tab", async () => { await gone(false);
    sql("UPDATE leadgen_dyn_pay_attempts SET updated_at = datetime('now', '-130 seconds')"); const old = row().updated_at; await job(); await job();
    expect(JSON.parse(row().result_json).buyerAt).toBe(old); expect(row().updated_at > old).toBe(true); }, 60_000);
  it.each(["new browser", "same browser"])("job first, %s returns during it", async which => {
    const { visit, address } = await atTheBank({ way: "bank check", who: "email only", partners: true, ...{ plan: OTHER } } as Setup);
    let open!: () => void, held = false; const gate = new Promise<void>(done => { open = done; });
    hook((path, method, go) => method === "POST" && /subscription_schedules\/./.test(path) && !held ? (held = true, gate.then(go)) : undefined);
    const running = job(); await expect.poll(() => held, { timeout: 5000 }).toBe(true);
    const buyer = which === "new browser" ? await shop.browser() : visit;
    const from = await back(buyer, address); setTimeout(open, 3000);
    await thanks(buyer, from.seen); await running; expect(seen()).toEqual(DONE);
    await buyer.page.reload(); await thanks(buyer).catch(() => {}); expect(seen()).toEqual(DONE); }, 90_000);
  it("the buyer first, the job during it", async () => {
    const { address } = await atTheBank({ way: "bank check", who: "email only", partners: true, ...{ plan: OTHER } } as Setup);
    let open!: () => void, held = false; const gate = new Promise<void>(done => { open = done; });
    hook((path, method, go) => method === "POST" && /subscription_schedules\/./.test(path) && !held ? (held = true, gate.then(go)) : undefined);
    const buyer = await shop.browser(); await back(buyer, address); await expect.poll(() => held, { timeout: 8000 }).toBe(true);
    await job(); expect(row().status).toBe("requires_payment"); open(); await thanks(buyer); await job(); expect(seen()).toEqual(DONE); }, 90_000);
  it("Facebook gets the amount, and nothing about the browser", async () => { await gone();
    const { quote_id, json } = shop.sqlite.prepare("SELECT quote_id, json FROM leadgen_dyn_quote_settings WHERE area = 'connectors'").get() as { quote_id: number; json: string };
    const area = JSON.parse(json), id = "22222222-2222-4222-8222-222222222222", from = (ref: string) => ({ template: "{{v:a}}", spans: { a: { var: ref } } });
    area.connectors.push({ id, name: "Shop", kind: "facebook", preset: "facebook_server", facebook: { pixel_ids: ["1234567890"], browser: true, server: true, api_version: "v21.0" } });
    const fields = [["value", "ready:predicted_value"], ["actual_amount", "ready:m_amount"], ["currency", "ready:m_currency"]].map(([name, ref]) => ({ name, group: "custom", source: from(ref!) }));
    const row = area.plan.find((one: { moment: string }) => one.moment === "purchase"), cell = (key: string, rules: object) => ({ key, connector_id: id, event: "Purchase", rules, fields });
    row.cells.push(cell("fb", { plans_only: true }), cell("only", { only_if_browser_fired: true }), cell("shown", { screens: ["lgs_x"] }));
    sql("UPDATE leadgen_dyn_quote_settings SET json = ? WHERE quote_id = ? AND area = 'connectors'", JSON.stringify(area), quote_id);
    console.error("PROBE area", JSON.stringify(validateConnectorsArea(area, { secretAnswerKeys: [] })));
    forgetConnectorsArea((shop.sqlite.prepare("SELECT public_id FROM leadgen_quotes WHERE id = ?").get(quote_id) as { public_id: string }).public_id);
    await vaultPut(shop.env.DB, shop.env, { kind: "connector", id }, "capi_token", "fixture");
    const sent: string[] = [], real = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => { const request = new Request(input, init);
      if (!/facebook/.test(request.url)) return real(request); sent.push(await request.text()); return Response.json({ events_received: 1 }); });
    await job(); console.error("PROBE facebook", JSON.stringify(seen()), sent.join(" | "));
    expect(sent.length).toBe(1);
    expect(JSON.parse(sent[0]!).data[0]).toMatchObject({ event_name: "Purchase", event_id: seenId(), custom_data: { value: 59.99, actual_amount: 59.99, currency: "USD" } }); }, 60_000);
});
