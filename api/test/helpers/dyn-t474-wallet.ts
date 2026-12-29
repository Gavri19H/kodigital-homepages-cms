import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import type { Page } from "playwright";
import { afterAll, expect, it } from "vitest";
import { closeBrowser, openShop, PLAN, type Kit, type Setup, type Shop } from "./t07-checkout";

afterAll(closeBrowser);

type Layout = "last" | "split" | "thanks" | "download";
type Checkout = NonNullable<Setup["checkout"]>;
// The worker TypeScript project has no DOM library. Only used inside Chromium.
type BrowserValue = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const price = { regular: 1299 };
const ref = "price_fixture4";
const success = "Payment successful!";
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).filter({ visible: true });
const next = (page: Page) => button(page, "Continue");
const wallet = (page: Page) => page.locator("[data-stand-in-wallet]:visible");
const pay = (page: Page) => button(page, "Pay $12.99");
const input = (page: Page) => page.locator("input[type=email]:visible");
const words = async (page: Page) => (await page.locator("body").innerText()).replace(/\s+/g, " ").trim();

function screens(layout: Layout): Checkout["sections"] {
  return (offer, first) => {
    if (!first) throw Error("Four weeks missing from Shop");
    const screen = (name: string, ...parts: unknown[]) => {
      const id = name.toLowerCase();
      return { name, components: [
        { type: "TextBlock", question_id: id + "_line", props: { role: "body", text: name } },
        ...parts,
        { type: "ContinueButton", question_id: id + "_go", props: { label: "Continue" } },
      ] };
    };
    const checkout = (plans: boolean, payment: boolean) => ({
      type: "Checkout", question_id: plans ? "shop_plans" : "shop_pay",
      props: { source: { offer }, mode: "buy", plans_look: "theme", price_shown: "total",
        ...(plans && { picked_first: first }), show: { plans, payment, summary: payment, guarantee: false } },
    });
    const split = layout === "split";
    const pages = [screen("Checkout", {type:"TextBlock",question_id:"expiry",props:{role:"body",text:"Remaining {{v:time}}",dyn:{vars:{spans:{time:{var:"timer:t1",format:"mmss"}}}}}}, checkout(true, !split), ...(split ? [checkout(false, true)] : []))];
    if (layout === "thanks" || layout === "download") pages.push(screen("Thanks"));
    if (layout === "download") pages.push(screen("Download"));
    return {
      welcome: screen("Email", { type: "EmailInputQuestion", question_id: "shop_email", question_key: "email",
        internal_field: "email", answer_type: "string", required: true, props: { label: "Email" } }).components,
      checkout: pages, thanks: false,
    };
  };
}

// Only the browser sees these events. Keep the counter outside both documents, including during reload.
async function listen(page: Page, purchases: string[], tab: string) {
  await page.exposeFunction("t71Purchase", () => { purchases.push(tab); });
  await page.addInitScript(() => {
    const w = globalThis as BrowserValue;
    if (w.top !== w) return;
    w.__standInCardInput = true;
    w.addEventListener("purchase", () => w.t71Purchase(), true);
    // Install before the funnel can register listeners. Storage itself stays shared and readable.
    w.addEventListener("storage", (event: BrowserValue) => {
      if (!w.t71Held) return;
      event.stopImmediatePropagation();
      w.t71Held.push(event);
    }, true);
  });
}

type Visit = Shop & { purchases: string[]; other(): Promise<Page>; receipts: number };
export async function visit(width: number, layout: Layout, run: (v: Visit) => Promise<void>, receipt?: "cut" | "slow") {
  const purchases: string[] = [];
  const email = "shop-" + randomUUID() + "@example.com";
  let buyer!: Kit["buyer"];
  let receipts = 0;
  const shop = await openShop({
    typed: price, charged: price, width, wallet: true, source: "offer",
    checkout: {
      single: true, paypro: false, emailOffer: { name: "Shop", product: PLAN, ref },
      separatePages: true, sections: screens(layout),
      confirm: (side, secret, apple) => side.browser("pay", secret, apple),
      async partner() {}, opened() {},
      async reply(path, status, body) {
        if (path !== "/lg/dyn/pay/stripe/finalize" || status !== 200 || !JSON.parse(body.toString()).transactionId) return;
        receipts++;
        if (receipt === "cut" && receipts === 1) return "drop";
        if (receipt === "slow") await delay(2000);
      },
    },
    async arrange(kit) { buyer = kit.buyer; const start = (kit.sqlite.prepare("SELECT public_id FROM leadgen_sections WHERE section_name = ?").get("Checkout") as {public_id:string}).public_id; await kit.ok("PUT","/dyn/l1/variables?quote_id="+kit.quote.public_id,{v:1,samples:{},calcs:[],timers:[{id:"t1",label:"Sale",seconds:60,start}]}); },
    before: page => listen(page, purchases, "first"),
  });
  try {
    await enter(shop.page, email);
    await run({
      ...shop, purchases, get receipts() { return receipts; },
      async other() {
        const tab = await shop.page.context().newPage();
        await shop.connect(tab, buyer);
        await listen(tab, purchases, "second");
        await tab.goto(shop.address, { waitUntil: "domcontentloaded" });
        await enter(tab, email);
        await ready(shop.page);
        expect(shop.side.charges).toEqual([]);
        expect(shop.side.paidSubscriptions).toEqual([]);
        expect(purchases).toEqual([]);
        return tab;
      },
    });
  } finally { await shop.close(); }
}

async function enter(page: Page, email: string) {
  await input(page).fill(email);
  await input(page).press("Tab");
  expect(await input(page).inputValue()).toBe(email);
  await next(page).tap();
  await ready(page);
}

async function ready(page: Page) {
  await page.getByText("Checkout", { exact: true }).filter({ visible: true }).waitFor();
  await pay(page).tap({ trial: true });
  await wallet(page).waitFor();
  await page.locator("[data-l9-plan]:visible").filter({ hasText: PLAN }).waitFor();
}

