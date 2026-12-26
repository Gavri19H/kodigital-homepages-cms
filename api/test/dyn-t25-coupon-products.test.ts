import type { Page } from "playwright";
import { afterAll, afterEach, expect, it } from "vitest";
import { closeBrowser, EXTRA, openShop, OTHER, PLAN, THANKS, type Setup, type Shop } from "./helpers/t07-checkout";

let shop: Shop | undefined;
afterEach(async () => {
  const current = shop;
  shop = undefined;
  await current?.close();
  expect(current?.side.unknown ?? []).toEqual([]);
});
afterAll(closeBrowser);

const pay = ".lg-dyn-pay-submit";
const add = "[data-l9-add]";
const retry = /^Try again$/i;
const prices = (text: string) => text.match(/\$\d+\.\d\d/g) ?? [];

interface View {
  card: string;
  price: string;
  crossed: string[];
  badges: string[];
  total: string;
  button: string;
  retry: boolean;
  payable: boolean;
}
type Screen = typeof globalThis & { t25: { history: View[]; presses: View[] } };

// Only the code serialized into Chromium has a DOM. The test runs under the worker tsconfig.
interface PageElement {
  innerText: string;
  matches(selector: string): boolean;
  closest(selector: string): PageElement | null;
  querySelectorAll(selector: string): Iterable<PageElement>;
  getClientRects(): { length: number };
  checkVisibility(options: { opacityProperty: boolean; visibilityProperty: boolean }): boolean;
}
declare const document: {
  body: PageElement;
  addEventListener(name: "click", listener: (event: { target: PageElement }) => void, capture: boolean): void;
};
declare function getComputedStyle(el: PageElement): { pointerEvents: string; textDecorationLine: string };
declare function requestAnimationFrame(callback: () => void): void;
declare const MutationObserver: new (callback: () => void) => { observe(root: typeof document, options: object): void };

// Keep the first actionable view even if the page repaints before Playwright gets control.
// Capture each actual press before the handler can disable or replace its button.
function observe({ pay, add }: { pay: string; add: string }) {
  const visible = (el: PageElement) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !!el.getClientRects().length;
  const all = (selector: string, root = document.body) => Array.from(root.querySelectorAll(selector)).filter(visible);
  const enabled = (el: PageElement) => !el.matches(":disabled,[aria-disabled=true],[aria-busy=true]") &&
    !el.closest("[inert]") && getComputedStyle(el).pointerEvents !== "none";
  const read = (clicked?: PageElement): View => {
    const button = all(pay).find(enabled);
    const card = all("[data-l9-plan]").find(el => el.matches('[aria-checked="true"],[aria-selected="true"]'));
    const crossed = card ? all("*", card).filter(el => getComputedStyle(el).textDecorationLine.includes("line-through")) : [];
    return {
      card: card?.innerText ?? "",
      price: card ? all("[data-l9-price]", card).filter(el => !crossed.includes(el)).map(el => el.innerText).join(" ") : "",
      crossed: crossed.map(el => el.innerText.trim()),
      badges: card ? all("[data-l9-badge]", card).map(el => el.innerText.trim()).filter(Boolean) : [],
      total: all("[data-l9-total]").map(el => el.innerText).join(" "),
      button: (clicked ?? button)?.innerText ?? "",
      retry: all("button").some(el => enabled(el) && /^Try again$/i.test(el.innerText.trim())),
      payable: !!button,
    };
  };
  const history: View[] = [], presses: View[] = [];
  (globalThis as Screen).t25 = { history, presses };
  document.addEventListener("click", event => {
    const button = event.target.closest(pay + "," + add + ",.lg-dyn-pay-retry");
    if (button && !/^Try again$/i.test(button.innerText.trim())) presses.push(read(button));
  }, true);
  const record = () => {
    if (!document.body) return;
    const view = read();
    if (JSON.stringify(view) !== JSON.stringify(history.at(-1))) history.push(view);
  };
  const frame = () => { record(); requestAnimationFrame(frame); };
  requestAnimationFrame(frame);
  const channel = new MessageChannel();
  channel.port1.onmessage = record;
  new MutationObserver(() => channel.port2.postMessage(0)).observe(document, { subtree: true, attributes: true, childList: true, characterData: true });
}

async function open(coupon: NonNullable<Setup["halfOff"]>, source: Setup["source"] = "offer") {
  shop = await openShop({
    width: 390, source, typed: { regular: 2499 }, charged: { regular: 2499 }, otherCharged: { regular: 5999 },
    addon: { typed: 999, charged: 999 }, halfOff: coupon,
    async before(page) { await page.addInitScript(observe, { pay, add }); },
    // Flow: "Apply codes from the link (promo, coupon, ref)".
    ...(coupon.link && { async arrange({ ok, quote }) { await ok("PUT", "/dyn/l12/flow?quote_id=" + quote.public_id, { v: 1, codes: true }); } }),
  });
  return shop;
}

const history = (page: Page) => page.evaluate(() => (globalThis as Screen).t25.history);
const presses = (page: Page) => page.evaluate(() => (globalThis as Screen).t25.presses);

async function ready(page: Page, from = 0, plan?: string) {
  await page.waitForFunction(({ from, plan }) => (globalThis as Screen).t25.history.slice(from)
    .some(v => v.retry || (v.payable && (!plan || v.card.includes(plan)))), { from, plan });
  const first = (await history(page)).slice(from).find(v => v.retry || (v.payable && (!plan || v.card.includes(plan))))!;
  expect(first.retry, JSON.stringify(first)).toBe(false);
  return first;
}

function check(view: View, amount: string, plan = PLAN) {
  expect.soft({ ...view, price: prices(view.price), total: prices(view.total), button: prices(view.button) }).toMatchObject({
    payable: true, card: expect.stringContaining(plan), price: [amount], total: [amount], button: [amount],
    ...(amount === "$24.99" && { crossed: [], badges: [] }),
    ...(plan === OTHER && { crossed: ["$59.99"] }),
  });
  if (amount === "$24.99") expect.soft(prices(view.card)).toEqual([amount]);
}

async function purchase({ page, side }: Shop, cents: number, plan = PLAN) {
  expect(side.charges).toEqual([]);
  await page.locator(pay + ":visible").click();
  const [press] = await presses(page);
  check(press!, "$" + (cents / 100).toFixed(2), plan);
  // A revised total after the click means one press did not buy the plan.
  await expect.poll(async () => side.charges.length > 0 || await page.locator(pay + ":enabled:visible")
    .filter({ hasNotText: press!.button }).isVisible(), { timeout: 10_000 }).toBe(true);
  expect(side.charges).toEqual([{ way: "card", cents, currency: "usd" }]);
  await page.locator(add + ":visible").waitFor();
  return press!;
}

for (const [row, source] of [[1, "offer"], [2, "app_account"]] as const) {
  it(`T25.1.${row} B-only sale leaves A at full price from ${source}`, async () => {
    const visit = await open({ products: ["B"] }, source);
    check(await ready(visit.page), "$24.99");
    await purchase(visit, 2499);
  }, 30_000);
}

for (const source of ["offer", "app_account"] as const) it(`T25.1.3 the sale applies to A from ${source}`, async () => {
  const visit = await open({ products: ["A"] }, source);
  check(await ready(visit.page), "$12.49");
  await purchase(visit, 1249);
}, 30_000);

it("T25.1.4 unrestricted sale preserves the checkout and charge", async () => {
  const visit = await open({});
  const first = await ready(visit.page);
  const press = await purchase(visit, 1249);
  const observed = { first, press, charges: visit.side.charges };
  // Capture this line at c68ec6663, then pass its JSON back on the comparison run.
  if (process.env.T25_C68EC6663) expect(observed).toEqual(JSON.parse(process.env.T25_C68EC6663));
  else process.stdout.write("T25_C68EC6663=" + JSON.stringify(observed) + "\n");
  check(first, "$12.49");
  expect(first.badges).toEqual(["SAVE 50%"]);
  expect(first.crossed).toEqual(["$24.99"]);
}, 30_000);

it("T25.1.5 a B-only promotion from the link follows the buyer's selection", async () => {
  const visit = await open({ products: ["B"], link: true });
  const { page } = visit;
  check(await ready(page), "$24.99");
  const from = (await history(page)).length;
  await page.locator("[data-l9-plan]:visible").filter({ hasText: OTHER }).click();
  check(await ready(page, from, OTHER), "$29.99", OTHER);
  await purchase(visit, 2999, OTHER);
}, 30_000);

it("T25.1.6 the extra offer costs at most the amount accepted on its button", async () => {
  const visit = await open({ products: ["A", "B"] });
  const { page, side } = visit;
  check(await ready(page), "$12.49");
  await purchase(visit, 1249);
  await page.getByText(EXTRA, { exact: true }).filter({ visible: true }).first().waitFor();
  await page.locator(add + ":visible").click();
  const initial = prices((await presses(page))[1]!.button);
  expect([["$4.99"], ["$9.99"]]).toContainEqual(initial);
  if (initial[0] === "$4.99") {
    const revised = page.getByRole("button", { name: /\$9\.99/ }).filter({ hasNotText: EXTRA });
    await expect.poll(async () => side.charges.length > 1 || await revised.isVisible(), { timeout: 10_000 }).toBe(true);
    expect(side.charges.slice(1), "E charged before the buyer accepted $9.99").toEqual([]);
    await revised.click();
  }
  const accepted = (await presses(page)).slice(1).map(v => prices(v.button));
  expect(accepted).toEqual(accepted.length === 2 ? [["$4.99"], ["$9.99"]] : [["$9.99"]]);
  await page.getByText(THANKS).waitFor();
  expect(side.charges.slice(1)).toEqual([{ way: "saved card", cents: 999, currency: "usd" }]);
}, 30_000);

it("T25.1.7 a failed coupon lookup blocks payment until Try again succeeds", async () => {
  const visit = await open({ products: ["B"], fails: true });
  const { page, side } = visit;
  const again = page.getByRole("button", { name: retry });
  await page.waitForFunction(() => (globalThis as Screen).t25.history.some(v => v.retry || v.payable));
  const stopped = await history(page);
  expect(stopped.some(v => v.payable)).toBe(false);
  await again.waitFor();
  expect(side.failedCouponReads).toBeGreaterThan(0);
  const message = (await page.locator('[role="alert"]:visible').innerText()).trim();
  expect.soft(message).toMatch(/^[A-Z][^.!?]+[.!?]( [A-Z][^.!?]+[.!?])?$/); // what is wrong, and at most what to do
  expect.soft(message).not.toMatch(/stripe|\b\d{3}\b|undefined|null|http|api|json|upstream|[{}<>_]/i);
  expect(side.charges).toEqual([]);
  side.couponFails = false;
  await again.click();
  check(await ready(page, stopped.length), "$24.99");
  await purchase(visit, 2499);
}, 30_000);
