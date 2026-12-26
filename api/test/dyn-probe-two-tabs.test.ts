import type { Page } from "playwright";
import { afterAll, describe, expect, it } from "vitest";
import { closeBrowser, openShop, type Kit, type Shop } from "./helpers/t07-checkout";
import { manyBuyers } from "./helpers/t26-member";

const DONE = "Payment successful!", THANKS = "All done, thank you.";
const pay = (page: Page) => page.locator(".lg-dyn-pay-submit:visible");
const next = (page: Page) => page.getByRole("button", { name: "Continue", exact: true }).filter({ visible: true });
type Win = any; // eslint-disable-line @typescript-eslint/no-explicit-any

async function record(page: Page, seen: string[], deaf = false) {
  await page.exposeFunction("__bought", () => { seen.push("purchase"); });
  await page.addInitScript(deaf => {
    const w = globalThis as Win;
    if (w.top !== w) return;
    w.addEventListener("purchase", () => w.__bought());
    if (deaf) w.addEventListener("storage", (event: Win) => event.stopImmediatePropagation(), true);
  }, deaf);
}
async function toPay(page: Page, address: string) {
  await page.goto(address);
  await page.locator("input:visible").first().fill("buyer@example.com");
  await next(page).click();
  await expect.poll(() => pay(page).isEnabled().catch(() => false), { timeout: 15000 }).toBe(true);
  await page.waitForTimeout(400);
}
async function done(page: Page) {
  await page.getByText(DONE, { exact: true }).filter({ visible: true }).waitFor();
  await page.waitForTimeout(300);
  const words = (await page.locator("body").innerText()).replace(/\s+/g, " ");
  expect(words.split(DONE).length).toBe(2);
  expect(words).not.toMatch(/Four weeks|12\.99|Total today|Pay \$/);
  expect(await pay(page).count()).toBe(0);
  expect(await next(page).count()).toBe(1);
}
const thanks = (page: Page) => page.getByText(THANKS, { exact: true }).filter({ visible: true }).waitFor();

function row(identity: "app_account" | "email", name: string, run: (at: { shop: Shop; a: Page; b: Page; seen: string[]; money(): void; kit: Kit }) => Promise<void>, deaf = false) {
  it(`${identity}: ${name}`, async () => {
    const seen: string[] = [];
    let kit!: Kit;
    const shop = await openShop({ typed: { regular: 1299 }, charged: { regular: 1299 }, source: "offer",
      checkout: undefined, before: page => record(page, seen), async arrange(k) {
        kit = k;
        manyBuyers(k.side);
        const offer = await k.ok("GET", "/dyn/l8/offers/" + k.card);
        await k.ok("PUT", "/dyn/l8/offers/" + k.card, { ...offer, payment_settings: { ...offer.payment_settings, identity } });
        const go = (id: string) => ({ type: "ContinueButton", question_id: id, props: { label: "Continue" } });
        const text = (id: string, words: string) => ({ type: "TextBlock", question_id: id, props: { role: "body", text: words } });
        const make = async (title: string, components: unknown[]) => (await k.ok("POST", "/sections", { section_name: title, activity: "quote_funnel", vertical: "life",
          headline_text: title, status: "active", continue_mode: "button", content_json: { components } })).id;
        const first = await make("Mail", [text("p_see", "See the plans"), { type: "EmailInputQuestion", question_id: "p_mail", question_key: "email", internal_field: "email",
          answer_type: "string", required: true, props: { label: "Your email" } }, go("p_go")]);
        const buy = await make("Buy", [text("p_buy", "Your choice"), { type: "Checkout", question_id: "p_pay", props: { source: { offer: k.shown }, mode: "buy",
          products: [offer.products[0].key], show: { plans: true, summary: true, payment: true, guarantee: false }, plans_look: "theme", price_shown: "total" } }, go("p_on")]);
        const last = await make("Last", [text("p_last", THANKS), go("p_end")]);
        await k.ok("PUT", "/variants/" + k.quote.funnels[0].variants[0].public_id, { sections: [buy, last].map((section_id, position) => ({ section_id, position })) });
        await k.ok("PUT", `/quotes/${k.quote.public_id}/shared-page`, { name: "First", sections: [{ section_id: first, position: 0 }] });
      } });
    try {
      const a = shop.page, b = await a.context().newPage();
      await shop.connect(b, kit.buyer);
      await record(b, seen, deaf);
      await toPay(a, shop.address);
      await toPay(b, shop.address);
      await run({ shop, a, b, seen, kit, money() {
        expect(shop.side.charges).toEqual([{ way: "card", cents: 1299, currency: "usd" }]);
        expect(seen).toEqual(["purchase"]);
      } });
    } finally { await shop.close(); }
  }, 90_000);
}

afterAll(closeBrowser, 30_000);
for (const identity of ["app_account", "email"] as const) describe(identity, () => {
  row(identity, "1 once", async ({ a, money }) => { await pay(a).click(); await thanks(a); money(); });
  row(identity, "1 double", async ({ a, money }) => { await pay(a).dblclick(); await thanks(a); await a.waitForTimeout(800); money(); });
  row(identity, "2+5 other tab", async ({ a, b, money }) => { await pay(a).click(); await thanks(a); await b.bringToFront(); await done(b); money(); await next(b).click(); await thanks(b); money(); });
  row(identity, "3+5 deaf tab, Pay", async ({ a, b, money }) => {
    await pay(a).click(); await thanks(a); await b.bringToFront(); await b.waitForTimeout(500);
    if (await pay(b).count()) await pay(b).click();
    await done(b); await b.waitForTimeout(800); money(); await next(b).click(); await thanks(b); money();
  }, true);
  row(identity, "4+5 reload", async ({ a, b, money }) => { await pay(a).click(); await thanks(a); await b.reload(); await done(b); money(); await next(b).click(); await thanks(b); money(); });
  row(identity, "6 lost finalize", async ({ shop, a, b, money }) => {
    shop.side.loseFinalize = true;
    await pay(a).click();
    await a.getByRole("button", { name: "Try again", exact: true }).click();
    await thanks(a); await done(b); money();
  });
  row(identity, "x refused in the other tab first, then paid here", async ({ shop, a, b, money }) => {
    const { side } = shop, browser = side.browser.bind(side);
    side.browser = (operation, secret, wallet) => operation === "pay"
      ? { error: { type: "card_error", code: "card_declined", message: "Your card was declined." } } as never : browser(operation, secret, wallet);
    await pay(b).click(); await b.getByRole("button", { name: "Try again", exact: true }).waitFor();
    side.browser = browser;
    await pay(a).click(); await thanks(a); await done(b); money();
  });
  if (identity === "email") row(identity, "x refused in the other tab after the purchase here", async ({ shop, a, b, money }) => {
    const { side } = shop, browser = side.browser.bind(side);
    let refuse!: () => void, first = true;
    const held = new Promise<void>(go => { refuse = go; });
    side.browser = ((operation: "read" | "pay", secret: string, wallet: boolean) => {
      if (operation !== "pay" || !first) return browser(operation, secret, wallet);
      first = false;
      return held.then(() => ({ error: { type: "card_error", code: "card_declined", message: "Your card was declined." } }));
    }) as never;
    await pay(b).click(); await expect.poll(() => first).toBe(false);
    await pay(a).click(); await thanks(a);
    expect(await b.getByText(DONE).filter({ visible: true }).count()).toBe(0);
    refuse(); await done(b); money();
  });
});
row("app_account", "7+8 empty browser", async ({ shop, a, kit, seen, money }) => {
  await pay(a).click(); await thanks(a);
  const context = await a.context().browser()!.newContext({ viewport: { width: 390, height: 900 } });
  try {
    const c = await context.newPage();
    await shop.connect(c, kit.buyer); await record(c, seen); await toPay(c, shop.address);
    await pay(c).click();
    await c.getByText("You already have an active membership.").filter({ visible: true }).first().waitFor();
    money(); await next(c).click(); await thanks(c); money();
  } finally { await context.close(); }
});
