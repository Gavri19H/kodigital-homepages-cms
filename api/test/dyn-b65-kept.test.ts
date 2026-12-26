import { chromium, type Page } from "playwright";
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
      await page.addInitScript(() => { (globalThis as any).addEventListener("pageshow", (event: any) => { (globalThis as any).persisted = event.persisted; const w = globalThis as any, t0 = w.performance.now(), look = () => { const k = Object.keys(w.sessionStorage).find((x: string) => x.startsWith("lg-dyn-pay:")); const a = k && JSON.parse(w.sessionStorage.getItem(k)); return Math.round(w.performance.now() - t0) + ":" + (a ? a.attemptId.slice(0, 4) + "/" + a.redirected : "none"); }; w.marks = [look()]; w.addEventListener("storage", (e: any) => w.marks.push("event " + String(e.key).slice(0, 11) + " " + look())); Promise.resolve().then(() => w.marks.push("micro " + look())); for (const ms of [0, 20, 100, 500, 1000]) w.setTimeout(() => w.marks.push(look()), ms); }); for (const name of ["purchase", "payment_failed"]) (globalThis as any).addEventListener(name, () => (globalThis as any).__b65(name)); (globalThis as any).addEventListener("lg-dyn-unpaid-back", () => (globalThis as any).__b65("signal")); });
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
        if (s.statusDown) return new Response(null, { status: 503 });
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
  async function leave() { await enter(); await page.evaluate(() => { (globalThis as any).kept = 1; }); s.url = page.url(); await pay("24.99").tap(); await expect.poll(() => s.openings.length, soon).toBe(1); await text(page, "The PayPro shop").waitFor(); }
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
    await page.evaluate((to: string) => { setTimeout(() => { (globalThis as any).location.href = to; }, 0); }, url.href); await page.waitForURL(to => to.host === url.host);
    await expect.poll(() => page.url().includes("lg_pp_return"), soon).toBe(false);
  }
  const seen = async () => ({ openings: s.openings.length, mints: s.mints, named: s.named.map(id => id ? attempts().findIndex(row => row.id === id) : null), attempts: attempts().map(row => row.status),
    stay: await text(page, "Stay a while").count(), purchase: s.emits.filter(name => name === "purchase").length });
  return { ...shop, age, giveBack, s, why, pay, enter, leave, back, seen, attempts };
}
const run = (name: string, rule: boolean, body: (v: Awaited<ReturnType<typeof visit>>) => Promise<void>) =>
  it(name, async () => { const v = await visit(rule); try { await body(v); } catch (error) {
    throw new Error(String(error).slice(0, 600) + "\nSEEN " + JSON.stringify(await v.seen().catch(String)) + "\nWHY " + JSON.stringify([v.s.statusReads, v.s.emits]) + await v.why() + "\nPAGE " + (await v.page.locator("body").innerText().catch(String)).slice(0, 400));
  } finally { await v.close(); } }, 260_000);

const launch = chromium.launch.bind(chromium);
chromium.launch = (options: any) => launch({ ...options, channel: "chromium", ignoreDefaultArgs: ["--disable-back-forward-cache"] });
type V = Awaited<ReturnType<typeof visit>>;
async function toKept({ page }: V) {
  const cdp = await page.context().newCDPSession(page); const reasons: string[] = [];
  await cdp.send("Page.enable"); cdp.on("Page.backForwardCacheNotUsed", (e: any) => reasons.push(JSON.stringify(e.notRestoredExplanations)));
  for (let i = 0; i < 6; i++) {
    await page.evaluate(() => { setTimeout(() => (globalThis as any).history.back(), 0); }).catch(() => {});
    await wait(1200);
    const state = await page.evaluate(() => [(globalThis as any).kept, (globalThis as any).persisted]).catch(() => []);
    if (state[0] === 1) { expect(state[1]).toBe(true); return; }
  }
  throw new Error("page not kept " + page.url() + reasons.join().slice(0, 500));
}
const body = async (v: V) => (await v.page.locator("body").innerText()).replace(/\s+/g, " ").slice(-260);
for (const outcome of ["completed", "waiting", "review"]) run("K1 kept page after " + outcome, false, async v => {
  const { page, s } = v;
  await v.leave(); await v.giveBack(outcome); await wait(1000);
  await toKept(v); const opened = s.openings.length; await wait(1500);
  console.error("SEES nothing yet:", await page.evaluate(() => JSON.stringify((globalThis as any).marks)), await body(v));
  if (await v.pay("24.99").count() && await v.pay("24.99").isEnabled()) { await v.pay("24.99").tap(); await wait(3000); }
  expect(s.openings.length).toBe(opened); expect(v.attempts().map(row => row.status)).toEqual(["pending"]);
  s.state = "paid"; await text(page, "Thanks").first().waitFor();
  console.error("SEES paid:", await body(v)); expect(s.openings.length).toBe(opened);
  expect(s.emits.filter(name => name === "purchase").length).toBeLessThanOrEqual(1);
});
run("K2 kept page, unpaid for good", false, async v => {
  const { page, s } = v;
  await v.leave(); await v.giveBack("completed"); await wait(1000); await toKept(v); const opened = s.openings.length, from = Date.now();
  await button(page, "Check again").waitFor({ timeout: 130_000 });
  console.error("SEES unpaid after", Math.round((Date.now() - from) / 1000), "s:", await body(v));
  await button(page, "Check again").tap(); await wait(1000); console.error("SEES after Check again:", await body(v));
  await page.reload({ waitUntil: "domcontentloaded" }); await v.enter(); await v.pay("24.99").tap();
  await button(page, "Check again").waitFor(); console.error("SEES reload + Pay:", await body(v)); expect(s.openings.length).toBe(opened);
  v.age(v.attempts()[0]!.id); await button(page, "Check again").tap(); await expect.poll(() => s.openings.length, soon).toBe(opened + 1);
});
for (const way of ["plain", "declined"]) run("K3 kept page, " + way + " Back", false, async v => {
  const { s } = v;
  await v.leave(); if (way === "declined") { await v.giveBack("declined"); await wait(1000); }
  await toKept(v); await v.pay("24.99").waitFor({ timeout: 2000 }); const opened = s.openings.length;
  await v.pay("24.99").tap(); await expect.poll(() => s.openings.length, soon).toBe(opened + 1);
  expect(v.attempts().map(row => row.status)).toEqual(["canceled", "pending"]);
});
