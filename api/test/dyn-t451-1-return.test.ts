import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { request } from "node:http";
import { BUYERS, CLAIM, closeBrowsers, END, GO, NEXT, openShop, OTHER, PAID, PLAN, SECOND as SECOND_PLAN, THANKS, type Setup, type Shop, type Trouble, type Visit, type Way, type Who } from "./helpers/t17-new-browser";

type InPage = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const PAY = /\b(pay|buy|subscribe|purchase|paypal)\b/i;
const FIRST = BUYERS[0]!, SECOND = BUYERS[1]!;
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
  await visit.page.evaluate(() => (globalThis as any).history.back());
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

for (const [index, width] of [390, 1280].entries()) describe("piece " + (5 + index), () => {
  const setup: Setup = { way: "bank check", who: "email only", width };
  it("T451.4-13 S0:SECRET-IN-LOG return page, attempt, script Referer and failed pack " + width, async () => {
    const { address } = await atTheBank(setup);
    const secret = new URL(address).searchParams.get("payment_intent_client_secret");
    if (!secret) throw Error("Bank return → no secret to check");
    const fresh = await shop.browser();
    const logs: string[] = [];
    for (const level of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, level).mockImplementation((...args) => { logs.push(args.map(a => typeof a === "string" ? a : JSON.stringify(a)).join(" ")); });
    }
    let blocked = false;
    await fresh.page.route("**/lg/dyn/pay/return.js*", route => { blocked = true; return route.abort(); });
    await back(fresh, address);
    await fresh.page.waitForLoadState("load");
    await until(fresh, 5000, async () => blocked && fresh.asked.some(a => a.from === "GET /lg/attempt"));
    const wrong: string[] = [];
    for (const [where, requests] of [
      ["page", fresh.asked.filter(r => r.from.endsWith("(page)"))],
      ["attempt", fresh.asked.filter(r => r.from === "GET /lg/attempt")],
      ["scripts", fresh.asked.filter(r => /^GET .*\.js/.test(r.from))],
    ] as const) {
      if (!requests.length) wrong.push(where + " did not reach Worker");
      if (requests.some(r => r.referer.includes(secret))) wrong.push(where + " Referer held secret");
      if (where === "attempt" && requests.some(r => r.url.includes(secret))) wrong.push("attempt URL held secret");
      if (requests.some(r => logs.some(s => s.includes(secret) && s.includes(r.url.split("?")[0]!)))) wrong.push(where + " logged secret");
    }
    if (!logs.some(line => line.includes('"t":"req"'))) wrong.push("no Worker request lines observed");
    if (logs.some(line => line.includes(secret))) wrong.push("secret in log");
    if (!blocked) wrong.push("return.js never requested");
    if (fresh.page.url().includes(secret)) wrong.push("address still holds secret");
    if (await fresh.page.evaluate("!!window.__LG_DYN_AWAY__")) wrong.push("secret left on window");
    expect(wrong, "Return with return.js refused → expected no exposed secret").toEqual([]);
  }, 90_000);

  it("T451.4-16 S0:RETURN-ADDRESS-FOREVER replay stored receipt across the 24 hour boundary " + width, async () => {
    const { address } = await atTheBank(setup);
    const fresh = await shop.browser();
    await back(fresh, address);
    expect(await until(fresh, 10000, () => thanked(fresh)), "Fresh return should finish").toBeDefined();
    const sent = fresh.asked.find(r => /^POST /.test(r.from) && r.body.includes('"client_secret"'));
    if (!sent) throw Error("New browser → expected finish by payment secret");
    const replay = () => new Promise<{ status: number; body: string }>((resolve, reject) => {
      const home = new URL(address);
      request({ host: "127.0.0.1", port: home.port, path: sent.url, method: "POST",
        headers: { host: home.host, origin: home.origin, "content-type": "application/json" } }, response => {
        let body = "";
        response.on("data", chunk => { body += chunk; }).on("end", () => resolve({ status: response.statusCode!, body }));
      }).on("error", reject).end(sent.body);
    });
    const start = Date.now(), clock = vi.spyOn(Date, "now");
    try {
      clock.mockReturnValue(start + 23 * 3600000);
      const valid = await replay();
      expect(valid.status, "Replay at 23 hours → expected receipt").toBe(200);
      expect(valid.body).toContain('"returned"');
      clock.mockReturnValue(start + 24 * 3600000 + 1);
      const stale = await replay();
      expect(stale.status, "Replay after 24 hours → expected access denied").toBe(403);
      expect(stale.body).not.toMatch(/returned|amount|card_kind|plan_name/);
    } finally { clock.mockRestore(); }
  }, 90_000);
});
