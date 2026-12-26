import { afterAll, afterEach, describe, expect, it } from "vitest";
import { hasBrowser } from "./helpers/t07-checkout";
import { closeBrowser, openShop, type Order, type Shop } from "./helpers/probe61-shop";
let shop: Shop | undefined;
afterEach(async () => { await shop?.close(); shop = undefined; });
afterAll(closeBrowser);
const say = (name: string, what: unknown) => process.stdout.write("PROBE " + name + " " + JSON.stringify(what) + "\n");
const state = (s: Shop) => s.page.evaluate(() => { const d = (globalThis as any).document, t = String(d.body.innerText);
  const seen = (q: string) => [...d.querySelectorAll(q)].filter((e: any) => e.checkVisibility() && e.getClientRects().length).length;
  return { ok: t.split("Payment successful!").length - 1, pay: seen(".lg-dyn-pay-submit"), allPay: d.querySelectorAll(".lg-dyn-pay-submit").length, plans: seen("[data-l9-plan]"), renews: /Renews at/.test(t),
    money: /29[.,]99/.test(t), cont: seen("[data-lg-continue]"), auction: d.querySelector("#lg-funnel-root")?.dataset.lgAuction, text: t.replace(/\s+/g, " ").slice(0, 260) }; });
const subs = (s: Shop) => s.side.sent.filter(one => one.line === "POST /v1/subscriptions" && one.status === 200).length;
const PAID = { ok: 1, pay: 0, plans: 0, renews: false, money: false };
async function start(order: Partial<Order>) {
  shop = await openShop({ plans: ["T"], ...order });
  const s = shop, pays = order.apart ? 1 : 2;
  await expect.poll(() => s.page.locator(".lg-dyn-pay-submit:visible:enabled").count(), { timeout: 25_000 }).toBe(pays);
  await s.page.waitForTimeout(1500);
  await s.page.evaluate(() => { (globalThis as any).__buys = 0; (globalThis as any).addEventListener("purchase", () => { (globalThis as any).__buys++; }); });
  return s;
}
const kinds: [string, Partial<Order>][] = [["trial", {}], ["full", { noTrial: true }], ["trial summary", { summary: true }], ["full summary", { noTrial: true, summary: true }], ["split trial", { apart: true }], ["split full", { apart: true, noTrial: true }]];
describe.skipIf(!hasBrowser)("probe", () => {
  it.each(kinds)("rows 1-5 %s", async (name, order) => {
    const s = await start(order);
    await s.page.route("**/lg/auction", route => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ unfilled: true, banners_html: "", auction_result_id: "", banner_render_id: "", impressions: [] }) }));
    await s.page.locator(".lg-dyn-pay-submit:visible").first().click();
    await s.page.waitForFunction(() => (globalThis as any).document.querySelector("#lg-funnel-root")?.dataset.lgAuction === "unfilled", undefined, { timeout: 25_000 });
    await s.page.waitForTimeout(1200);
    const end = await state(s), buys = await s.page.evaluate(() => (globalThis as any).__buys);
    await s.page.goBack().catch(() => {}); await s.page.waitForTimeout(1500);
    const back = await state(s);
    let again = back;
    if (await s.page.locator("input[type=email]:visible").count()) { await s.enter(); await s.page.waitForTimeout(2000); again = await state(s); }
    await s.page.evaluate(() => (globalThis as any).document.querySelectorAll(".lg-dyn-pay-submit").forEach((b: any) => b.click())); await s.page.waitForTimeout(3000);
    await s.page.reload(); await s.page.waitForTimeout(3000);
    const reload = await state(s);
    say("1-5 " + name, { subs: subs(s), charges: s.side.charges, buys, end, back, again, reload, trouble: s.trouble });
    expect.soft(end).toMatchObject(PAID); expect.soft(again).toMatchObject(PAID); expect.soft(reload).toMatchObject(PAID);
    expect.soft(buys).toBe(1); expect.soft(subs(s)).toBe(1); expect(s.side.charges.length).toBe(order.noTrial ? 1 : 0);
  }, 120_000);
  it.each([...kinds, ["app trial", { app: "plans and identity" }], ["app full", { app: "plans and identity", noTrial: true }]] as [string, Partial<Order>][])("rows 6-7 %s", async (name, order) => {
    const s = await start(order);
    let asked = 0, done = false;
    await s.page.route("**/lg/auction", async route => { asked++; await new Promise(r => setTimeout(r, 2000)); await route.fulfill({ status: 403, contentType: "application/json", body: "{}" }); done = true; });
    await s.page.evaluate(() => { (globalThis as any).__old = [...(globalThis as any).document.querySelectorAll(".lg-dyn-pay-submit")].slice(1); });
    const press = () => s.page.evaluate(() => { const g = globalThis as any; for (const b of new Set([...g.__old, ...g.document.querySelectorAll(".lg-dyn-pay-submit")]) as Set<any>) b.click(); });
    await s.page.locator(".lg-dyn-pay-submit:visible").first().click();
    await expect.poll(() => asked, { timeout: 25_000 }).toBe(1);
    const wait = await state(s);
    await press(); await s.page.waitForTimeout(700); await press();
    await expect.poll(() => done, { timeout: 5000 }).toBe(true);
    await s.page.waitForTimeout(800);
    const during = subs(s), after = await state(s);
    const second = s.page.locator(".lg-dyn-pay-submit:visible:enabled").first();
    if (await second.count()) await second.click({ timeout: 2000 }).catch(() => {});
    await press(); await s.page.waitForTimeout(3500);
    const last = await state(s);
    say("6-7 " + name, { subs: { during, last: subs(s) }, charges: s.side.charges, asked, buys: await s.page.evaluate(() => (globalThis as any).__buys), wait, after, last, trouble: s.trouble });
    expect.soft(after).toMatchObject(PAID); expect.soft(after.cont).toBeGreaterThan(0); expect.soft(last).toMatchObject(PAID);
    expect.soft(subs(s)).toBe(1); expect(s.side.charges.length).toBe(order.noTrial ? 1 : 0);
  }, 120_000);
});
