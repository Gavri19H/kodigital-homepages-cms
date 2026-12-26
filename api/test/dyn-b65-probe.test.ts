import type { Page } from "playwright";
import { afterAll, expect, it } from "vitest";
import { closeBrowser, openShop, type Setup } from "./helpers/t07-checkout";

afterAll(closeBrowser, 30_000);
const soon = { timeout: 8000, interval: 50 };
const wait = (ms: number) => new Promise<void>(done => setTimeout(done, ms));
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: true }).filter({ visible: true });
const text = (page: Page, value: string | RegExp) => page.getByText(value).filter({ visible: true });
let serial = 0;
type State = "unpaid" | "pending" | "receipt" | "paid";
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
  const s = { state: "unpaid" as State, openings: [] as string[], mints: 0, mintDelay: 0, drop: false, register: true, emits: [] as string[], statusReads: 0 };
  let db: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  const attempts = () => db.prepare("SELECT attempt_id AS id, status FROM leadgen_dyn_pay_attempts ORDER BY rowid").all() as { id: string; status: string }[];
  const shop = await openShop({
    typed: { regular: 2499 }, charged: { regular: 2499 }, width: 390, source: "offer", payproOpens: true,
    checkout: {
      single: true, paypro: true, sections,
      registration: { buyer: { id, email, token }, delivery: "redirect", async register() {
        return s.register ? Response.json({ success: true, data: { accessToken: token, user: { id, email } } }) : Response.json({ success: false }, { status: 503 });
      } },
      async intercept(request) { if (request.url.includes("paypro/mint")) { s.mints++; if (s.mintDelay) await wait(s.mintDelay); } },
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
        const first = attempts()[0]?.id, paid = s.state === "paid", at = new Date().toISOString();
        return Response.json({ success: true, data: { hasPrimarySubscription: paid, isPremium: paid, specialSubscription: null,
          primarySubscription: paid ? { provider: "payproglobal", status: "active", planId: "100000000000000000000001", providerOrderId: "65001", createdAt: at } : null,
          pendingPayproOrder: s.state === "pending" ? { orderId: "65001", attemptId: first } : null, payproOrderOutcomes: [],
          payproMonetaryReceipts: s.state === "receipt" || paid ? [{ orderId: "65001", attemptId: first, at, applied: paid }] : [] } });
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
  async function leave() { await enter(); await pay("24.99").tap(); await expect.poll(() => s.openings.length, soon).toBe(1); await text(page, "The PayPro shop").waitFor(); }
  async function back(before?: () => Promise<unknown>) {
    await page.goBack({ waitUntil: "domcontentloaded" });
    expect(await page.evaluate(() => ((performance as any).getEntriesByType("navigation")[0] as any).type)).toBe("back_forward");
    await before?.();
    await enter();
  }
  const why = () => page.evaluate(() => { const c = JSON.parse((globalThis as any).document.getElementById("lg-config").textContent), w = globalThis as any;
    return JSON.stringify({ rules: c.dyn?.quote?.popups, popup: c.sections.filter((x: any) => x.display_mode).map((x: any) => [x.section_public_id, x.components.map((p: any) => [p.type, p.dyn])]), ids: c.sections.map((x: any) => x.section_public_id),
      saved: w.sessionStorage.getItem("lg-dyn-pay:" + c.quote_id), account: Object.keys(w.__LG_DYN_ACCOUNT__ ?? {}), triggers: !!w.__LG_DYN__?.createL7Triggers }); }).catch(String);
  const seen = async () => ({ openings: s.openings.length, mints: s.mints, attempts: attempts().map(row => row.status),
    stay: await text(page, "Stay a while").count(), purchase: s.emits.filter(name => name === "purchase").length });
  return { ...shop, s, why, pay, enter, leave, back, seen, attempts };
}
const run = (name: string, rule: boolean, body: (v: Awaited<ReturnType<typeof visit>>) => Promise<void>) =>
  it(name, async () => { const v = await visit(rule); try { await body(v); } catch (error) {
    throw new Error(String(error).slice(0, 600) + "\nSEEN " + JSON.stringify(await v.seen().catch(String)) + "\nWHY " + JSON.stringify([v.s.statusReads, v.s.emits]) + await v.why() + "\nPAGE " + (await v.page.locator("body").innerText().catch(String)).slice(0, 400));
  } finally { await v.close(); } }, 60_000);

run("1.1+1.2 one tap", false, async v => {
  await v.leave(); await v.back(); await v.pay("24.99").waitFor(); await wait(1500);
  expect(await v.seen()).toMatchObject({ openings: 1, attempts: ["pending"] });
  await v.pay("24.99").tap(); await expect.poll(() => v.s.openings.length, soon).toBe(2); await text(v.page, "The PayPro shop").waitFor();
  expect(await v.seen()).toMatchObject({ openings: 2, mints: 2, attempts: ["canceled", "pending"] });
  await v.back(); await v.pay("24.99").tap(); await expect.poll(() => v.s.openings.length, soon).toBe(3);
  expect(await v.seen()).toMatchObject({ mints: 3, attempts: ["canceled", "canceled", "pending"] });
});
run("1.2 two taps, slow address", false, async v => {
  await v.leave(); await v.back(); await v.pay("24.99").waitFor(); v.s.mintDelay = 3000;
  const box = (await v.pay("24.99").boundingBox())!;
  for (let i = 0; i < 2; i++) await v.page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await expect.poll(() => v.s.openings.length, soon).toBe(2); await wait(500);
  expect(await v.seen()).toMatchObject({ openings: 2, mints: 2, attempts: ["canceled", "pending"] });
});
run("1.3 lost reply", false, async v => {
  await v.leave(); await v.back(); v.s.drop = true; await v.pay("24.99").tap();
  await text(v.page, "We couldn't open secure checkout. Please try again.").first().waitFor();
  expect(await v.seen()).toMatchObject({ openings: 1, mints: 2 });
});
for (const state of ["pending", "receipt"] as const) run("1.4+2.6 " + state, true, async v => {
  await v.leave(); v.s.state = state; await v.back(); await v.pay("24.99").waitFor(); await wait(2000);
  expect(await v.seen()).toMatchObject({ stay: 0 });
  await v.pay("24.99").tap(); await wait(2500);
  const again = button(v.page, "Check again"); if (await again.count()) { await again.first().tap(); await wait(1500); }
  expect(await v.seen()).toMatchObject({ openings: 1, attempts: ["pending"].concat(v.attempts().slice(1).map(() => "failed")), stay: 0, purchase: 0 });
});
run("1.5+2.6 paid", true, async v => {
  await v.leave(); v.s.state = "paid"; await v.back(); await v.pay("24.99").waitFor(); await wait(2000);
  expect(await v.seen()).toMatchObject({ stay: 0 });
  await v.pay("24.99").tap(); await text(v.page, "You already have an active membership.").first().waitFor();
  await button(v.page, "Continue").first().tap(); await text(v.page, "Thanks").first().waitFor();
  expect(await v.seen()).toMatchObject({ openings: 1, purchase: 0 });
});
run("1.6 two windows", false, async v => {
  await v.leave();
  const other = await v.page.context().newPage(); await v.connect(other, { id: "x", email: "x", token: "x" });
  await other.goto(v.address, { waitUntil: "domcontentloaded" }); await v.enter(other);
  await v.pay("24.99", other).tap(); await wait(2500); expect(v.s.openings.length).toBe(1);
  await v.back(); await v.pay("24.99").tap(); await expect.poll(() => v.s.openings.length, soon).toBe(2);
  expect(v.attempts().filter(row => row.status === "pending").length).toBe(1);
});
run("2.1-2.4 claim", true, async v => {
  await v.enter(); await v.pay("24.99").waitFor(); await v.page.reload({ waitUntil: "domcontentloaded" }); await v.enter();
  await v.pay("24.99").waitFor(); await wait(1500); expect(await v.seen()).toMatchObject({ stay: 0, openings: 0 });
  await v.pay("24.99").tap(); await expect.poll(() => v.s.openings.length, soon).toBe(1); await text(v.page, "The PayPro shop").waitFor();
  await v.back(); await text(v.page, "Stay a while").waitFor(); expect(v.s.openings.length).toBe(1);
  await button(v.page, "Claim").tap(); await v.pay("12.49").waitFor(); expect(await v.pay("24.99").count()).toBe(0);
  await expect.poll(() => text(v.page, "Stay a while").count(), soon).toBe(0);
  await v.pay("12.49").tap(); await expect.poll(() => v.s.openings.length, soon).toBe(2);
  expect(v.s.openings[1]).toContain("EXIT12"); expect(v.s.openings[0]).not.toContain("EXIT12");
  expect(await v.seen()).toMatchObject({ mints: 2, attempts: ["canceled", "pending"] });
});
run("2.5+2.7 no thanks", true, async v => {
  await v.leave(); await v.back(); await text(v.page, "Stay a while").waitFor(); await button(v.page, "No thanks").tap();
  await expect.poll(() => text(v.page, "Stay a while").count(), soon).toBe(0); await wait(1000);
  await v.pay("24.99").tap(); await expect.poll(() => v.s.openings.length, soon).toBe(2); expect(v.s.openings[1]).not.toContain("EXIT12"); await text(v.page, "The PayPro shop").waitFor();
  expect(await v.seen()).toMatchObject({ mints: 2, attempts: ["canceled", "pending"] });
  await v.back(); await wait(2000); expect(await v.seen()).toMatchObject({ stay: 0 });
  await v.page.reload({ waitUntil: "domcontentloaded" }); await v.enter(); await wait(1500); expect(await v.seen()).toMatchObject({ stay: 0 });
});
run("no saved attempt", true, async v => {
  await v.leave(); await v.back(() => v.page.evaluate(() => (globalThis as any).sessionStorage.clear())); await v.pay("24.99").waitFor(); await wait(1500);
  expect(await v.seen()).toMatchObject({ stay: 0 }); await v.pay("24.99").tap(); await wait(2500);
  expect((await v.seen()).openings).toBe(1); expect(v.attempts()[0]!.status).toBe("pending");
});
run("no account", true, async v => {
  await v.leave(); v.s.register = false; await v.back(() => v.page.evaluate(() => { const w = globalThis as any; for (const key of Object.keys(w.sessionStorage)) if (key.startsWith("lg-dyn-acct:")) w.sessionStorage.removeItem(key); delete w.__LG_DYN_ACCOUNT__; })).catch(() => {});
  await wait(1500); const pay = v.pay("24.99"); if (await pay.count()) { await pay.tap(); await wait(2000); }
  expect(await v.seen()).toMatchObject({ openings: 1, attempts: ["pending"], stay: 0 });
});
run("session storage blocked", false, async v => {
  await v.page.addInitScript(() => { Object.defineProperty(globalThis, "sessionStorage", { get() { throw new Error("blocked"); } }); });
  await v.page.reload({ waitUntil: "domcontentloaded" }); await v.enter(); await v.pay("24.99").tap(); await wait(3000);
  expect(await v.seen()).toMatchObject({ openings: 0, purchase: 0 });
});
