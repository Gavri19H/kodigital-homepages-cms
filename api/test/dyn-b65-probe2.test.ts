import type { Page } from "playwright";
import { afterAll, expect, it } from "vitest";
import { closeBrowser, openShop, type Setup } from "./helpers/t07-checkout";

afterAll(closeBrowser, 30_000);
const soon = { timeout: 8000, interval: 50 };
const wait = (ms: number) => new Promise<void>(done => setTimeout(done, ms));
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: true }).filter({ visible: true });
const text = (page: Page, value: string | RegExp) => page.getByText(value).filter({ visible: true });
let serial = 0;
type State = "unpaid" | "pending" | "receipt" | "paid" | "old";
const sections: NonNullable<Setup["checkout"]>["sections"] = offer => {
  const section = (id: string, line: string, part?: unknown) => [
    { type: "TextBlock", question_id: id + "_line", props: { role: "body", text: line } }, ...(part ? [part] : []),
    { type: "ContinueButton", question_id: id + "_next", props: { label: "Continue" } }];
  return {
    welcome: section("welcome", "Your address", { type: "EmailInputQuestion", question_id: "shop_email", question_key: "email", internal_field: "email",
      answer_type: "string", required: true, props: { label: "Email" } }),
    checkout: [{ name: "Pay", components: section("payment", "Payment details", { type: "Checkout", question_id: "shop_checkout", props: {
      source: { offer }, mode: "buy", plans_look: "theme", price_shown: "total", show: { plans: true, summary: true, payment: true, guarantee: false } } }) }],
    thanks: section("thanks", "Thanks"),
  };
};
async function visit(rule: boolean) {
  const n = ++serial, email = `b65buyer${n}@example.com`, id = "65" + String(n).padStart(22, "0"), token = "fixture-b65-" + n;
  const s = { state: "unpaid" as State, openings: [] as string[], mints: 0, mintDelay: 0, drop: false, register: true, emits: [] as string[], statusReads: 0, statusDown: false, prepare: "ok" as "ok" | "fail" | "hold", busy: false, named: [] as (string | undefined)[], url: "" };
  let db: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  const attempts = () => db.prepare("SELECT attempt_id AS id, status FROM leadgen_dyn_pay_attempts ORDER BY rowid").all() as { id: string; status: string }[];
  const shop = await openShop({
    typed: { regular: 2499 }, charged: { regular: 2499 }, width: 390, source: "offer", payproOpens: true,
    checkout: {
      single: true, paypro: true, sections,
      registration: { buyer: { id, email, token }, delivery: "redirect", async register() {
        return s.register ? Response.json({ success: true, data: { accessToken: token, user: { id, email } } }) : Response.json({ success: false }, { status: 503 });
      } },
      async intercept(request, response) {
        const say = (status: number, code: string) => { response.writeHead(status, { "Content-Type": "application/json" }); response.end(JSON.stringify({ error: { code, message: "x" } })); return "handled" as const; };
        if (request.url.includes("pay/prepare")) { while (s.prepare === "hold") await wait(50); if (s.prepare === "fail") return say(500, "BROKEN"); }
        if (!request.url.includes("paypro/mint")) return;
        s.mints++; s.named.push((await request.clone().json() as any).replaces_attempt_id);
        if (s.busy) { s.busy = false; return say(409, "PURCHASE_IN_PROGRESS"); }
      },
      async partner() {},
      async reply(path, status) { if (s.drop && path.includes("paypro/mint") && status === 200) return "drop"; },
      opened(url) { s.openings.push(url); }, confirm: (side, secret) => side.browser("pay", secret, false),
    },
    async before(page) {
      await page.exposeFunction("__b65", (name: string) => { s.emits.push(name); });
      await page.addInitScript(() => { for (const name of ["purchase", "payment_failed"]) (globalThis as any).addEventListener(name, () => (globalThis as any).__b65(name)); (globalThis as any).addEventListener("lg-dyn-unpaid-back", () => (globalThis as any).__b65("signal")); });
    },
    async arrange({ ok, quote, side, sqlite, shown }) {
      db = sqlite;
      const app = "22222222-2222-4222-8222-222222222222", path = `/dyn/l11/quotes/${quote.public_id}/connectors`;
      await ok("PUT", path, { v: 1, revision: (await ok("GET", path)).revision,
        connectors: [{ id: app, name: "App", kind: "app_account", app_account: { base_url: side.home } }],
        plan: [{ moment: "email_given", cells: [{ key: "make", event: "", connector_id: app, op: "register", rules: { on_existing: "reset_password" },
          fields: [{ name: "email", source: { template: "{{v:a}}", spans: { a: { var: "ready:m_email" } } } }] }] }] });
      const real = side.answer.bind(side);
      side.answer = async request => {
        if (!request.url.includes("/stripe/subscription/status")) return real(request);
        s.statusReads++;
        if (s.statusDown) return new Response("{}", { status: 503 });
        const first = attempts()[0]?.id, paid = s.state === "paid", at = new Date().toISOString();
        return Response.json({ success: true, data: { hasPrimarySubscription: paid, isPremium: paid, specialSubscription: null,
          primarySubscription: paid ? { provider: "payproglobal", status: "active", planId: "100000000000000000000001", providerOrderId: "65001", createdAt: at } : null,
          pendingPayproOrder: s.state === "pending" ? { orderId: "65001", attemptId: first } : null, payproOrderOutcomes: [],
          payproMonetaryReceipts: s.state === "old" ? [{ orderId: "64001", attemptId: "ended-plan-attempt", at, applied: true }] : s.state === "receipt" || paid ? [{ orderId: "65001", attemptId: first, at, applied: paid }] : [] } });
      };
      if (!rule) return;
      const doc = await ok("GET", "/dyn/l8/offers/" + shown);
      doc.price_lists = [{ key: "new_9", name: "Exit", kind: "extra", items: [{ product: doc.products[0].key, price_cents: 1249, provider_ref: "EXIT12" }] }];
      await ok("PUT", "/dyn/l8/offers/" + shown, doc);
      const list = (await ok("GET", "/dyn/l8/offers/" + shown)).price_lists[0].key;
      const popup = await ok("POST", "/sections", { section_name: "Stay", activity: "quote_funnel", vertical: "life", headline_text: "Stay", status: "active", display_mode: "popup", continue_mode: "button",
        content_json: { components: [{ type: "TextBlock", question_id: "stay_line", props: { role: "body", text: "Stay a while" } },
          { type: "ContinueButton", question_id: "claim", props: { label: "Claim", dyn: { button_action: { do: "price_list", list, close_popup: true } } } },
          { type: "ContinueButton", question_id: "no", props: { label: "No thanks", dyn: { button_action: { do: "popup_close" } } } }] } });
      const pay = sqlite.prepare("SELECT public_id FROM leadgen_sections WHERE section_name = 'Pay'").get() as { public_id: string };
      await ok("PUT", "/dyn/l7/settings?quote=" + quote.public_id, { rules: [{ id: "stay", popup: popup.public_id, trigger: { kind: "back_press" }, where: [pay.public_id], once: true }] });
    },
  });
  const { page } = shop;
  async function enter(tab = page) {
    const box = tab.locator("input:visible").first(), pay = button(tab, /^Pay \$/);
    await box.or(pay).first().waitFor();
    if (await box.isVisible()) {
      await box.fill(email); await box.press("Tab"); await wait(300);
      await button(tab, "Continue").first().tap();
    }
    await text(tab, "Payment details").waitFor();
  }
  const pay = (cents: string, tab = page) => button(tab, "Pay $" + cents);
  async function leave() { await enter(); s.url = page.url(); await pay("24.99").tap(); await expect.poll(() => s.openings.length, soon).toBe(1); await text(page, "The PayPro shop").waitFor(); }
  async function back(before?: () => Promise<unknown>) {
    await page.goBack({ waitUntil: "domcontentloaded" });
    expect(await page.evaluate(() => ((performance as any).getEntriesByType("navigation")[0] as any).type)).toBe("back_forward");
    await before?.();
    await enter();
  }
  const why = () => page.evaluate(() => { const c = JSON.parse((globalThis as any).document.getElementById("lg-config").textContent), w = globalThis as any;
    return JSON.stringify({ rules: c.dyn?.quote?.popups, popup: c.sections.filter((x: any) => x.display_mode).map((x: any) => [x.section_public_id, x.components.map((p: any) => [p.type, p.dyn])]), ids: c.sections.map((x: any) => x.section_public_id),
      saved: w.sessionStorage.getItem("lg-dyn-pay:" + c.quote_id), account: Object.keys(w.__LG_DYN_ACCOUNT__ ?? {}), triggers: !!w.__LG_DYN__?.createL7Triggers }); }).catch(String);
  const age = (id: string) => db.prepare("UPDATE leadgen_dyn_pay_attempts SET created_at = datetime('now', '-6 minutes') WHERE attempt_id = ?").run(id);
  async function giveBack(outcome: string) {
    const url = new URL(s.url); url.searchParams.set("lg_pp_return", "1"); url.searchParams.set("outcome", outcome);
    await page.goto(url.href, { waitUntil: "domcontentloaded" });
    await expect.poll(() => page.url().includes("lg_pp_return"), soon).toBe(false);
  }
  const seen = async () => ({ openings: s.openings.length, mints: s.mints, named: s.named.map(id => id ? attempts().findIndex(row => row.id === id) : null), attempts: attempts().map(row => row.status),
    stay: await text(page, "Stay a while").count(), purchase: s.emits.filter(name => name === "purchase").length });
  return { ...shop, age, giveBack, s, why, pay, enter, leave, back, seen, attempts };
}
const run = (name: string, rule: boolean, body: (v: Awaited<ReturnType<typeof visit>>) => Promise<void>) =>
  it(name, async () => { const v = await visit(rule); try { await body(v); } catch (error) {
    throw new Error(String(error).slice(0, 600) + "\nSEEN " + JSON.stringify(await v.seen().catch(String)) + "\nWHY " + JSON.stringify([v.s.statusReads, v.s.emits]) + await v.why() + "\nPAGE " + (await v.page.locator("body").innerText().catch(String)).slice(0, 400));
  } finally { await v.close(); } }, 60_000);


const ways = ["choose plan", "prepare fails", "script fails", "Back while loading"] as const;
for (const way of ways) for (const outcome of way === "prepare fails" ? ["completed", "waiting", "review", "unknown"] : ["completed", "waiting", "review"]) run("P1 " + way + " " + outcome, false, async v => {
  const { page, s } = v;
  await v.leave();
  let opened = 1;
  // The page draws another plan than the one that went to PayPro.
  if (way === "choose plan") await page.addInitScript(() => { const w = globalThis as any; if (!w.location.search.includes("lg_pp_return")) return;
    const key = Object.keys(w.sessionStorage).find(k => k.startsWith("lg-dyn-pay:"))!; w.sessionStorage.setItem(key, JSON.stringify({ ...JSON.parse(w.sessionStorage.getItem(key)), planId: "another-plan" })); });
  const script = /l10-paypro\.[a-f0-9]{8}\.js/;
  if (way === "prepare fails") s.prepare = "fail";
  if (way === "Back while loading") s.prepare = "hold";
  if (way === "script fails") await page.route(script, route => route.abort());
  await v.giveBack(outcome);
  if (way === "choose plan") await text(page, "Choose the plan from your PayPro checkout to finish this payment.").first().waitFor();
  else if (way !== "Back while loading") await button(page, "Try again").first().waitFor();
  const back = page.goBack({ waitUntil: "domcontentloaded" }); await back; await text(page, "The PayPro shop").waitFor();
  s.prepare = "ok"; await page.unroute(script);
  opened = s.openings.length; const mints = s.mints, open = v.attempts().length;
  await v.back(); await v.pay("24.99").waitFor(); await wait(500); await v.pay("24.99").tap();
  await expect.poll(() => s.mints, soon).toBe(mints + 1); await wait(1500);
  expect(await v.seen()).toMatchObject({ openings: opened });
  expect(s.named.at(-1)).toBeUndefined();
  expect(v.attempts()[open - 1]!.status).toBe("pending");
});
for (const after of [false, true]) run("P1 declined pays at once" + (after ? " after Back" : ""), false, async v => {
  const { page, s } = v;
  await v.leave(); await v.giveBack("declined"); await button(page, "Try again").first().waitFor();
  if (after) { await page.goBack({ waitUntil: "domcontentloaded" }); await text(page, "The PayPro shop").waitFor(); await v.back(); }
  const opened = s.openings.length;
  await (after ? v.pay("24.99") : button(page, "Try again").first()).tap();
  await expect.poll(() => s.openings.length, soon).toBe(opened + 1);
  expect(v.attempts().map(row => row.status)).toEqual(["canceled", "pending"]);
});
run("P2 earlier attempt's receipt", true, async v => {
  const { page, s } = v;
  await v.leave(); s.statusDown = true; await v.back(); await v.pay("24.99").waitFor(); await wait(1000); s.statusDown = false;
  await v.pay("24.99").tap(); await expect.poll(() => s.openings.length, soon).toBe(2); await text(page, "The PayPro shop").waitFor();
  s.state = "receipt"; const reads = s.statusReads; await v.back(); await expect.poll(() => s.statusReads, soon).toBeGreaterThan(reads); await wait(1500);
  expect(await v.seen()).toMatchObject({ stay: 0 }); expect(s.emits).not.toContain("signal");
});
run("P2 applied receipt of an ended plan", true, async v => {
  await v.leave(); v.s.state = "old"; await v.back(); await text(v.page, "Stay a while").waitFor();
});
run("P3 the other tab's attempt expired", false, async v => {
  const { page, s } = v;
  await v.leave(); await v.back(); await v.pay("24.99").waitFor();
  const saved = await page.evaluate(() => JSON.stringify(Object.entries((globalThis as any).sessionStorage)));
  const other = await page.context().newPage(); await v.connect(other, { id: "x", email: "x", token: "x" });
  await other.addInitScript((all: string) => { const w = globalThis as any; try { if (!w.sessionStorage.getItem("copied")) { for (const [k, x] of JSON.parse(all)) w.sessionStorage.setItem(k, x); w.sessionStorage.setItem("copied", "1"); } } catch { /* blank */ } }, saved);
  await other.goto(s.url, { waitUntil: "domcontentloaded" }); await other.goto("about:blank"); await other.goBack({ waitUntil: "domcontentloaded" });
  await v.enter(other); await v.pay("24.99", other).tap(); await expect.poll(() => s.openings.length, soon).toBe(2);
  expect(v.attempts().map(row => row.status)).toEqual(["canceled", "pending"]);
  await v.pay("24.99").tap(); await text(page, "Another checkout is still open. Please check again in a moment.").waitFor(); expect(s.named.at(-1)).toBeDefined();
  await button(page, "Check again").tap(); await expect.poll(() => s.mints, soon).toBe(4); await wait(1000);
  expect(s.openings.length).toBe(2);
  v.age(v.attempts()[1]!.id);
  await button(page, "Check again").tap(); await expect.poll(() => s.openings.length, soon).toBe(3);
});
run("P3 a busy lock keeps the name", false, async v => {
  await v.leave(); await v.back(); await v.pay("24.99").waitFor(); v.s.busy = true; await v.pay("24.99").tap();
  await button(v.page, "Check again").tap(); await expect.poll(() => v.s.openings.length, soon).toBe(2);
  expect(v.attempts().filter(row => row.status === "pending").length).toBe(1);
});
