import { afterAll, describe, it } from "vitest";
import type { Frame, Page, Request as BrowserRequest } from "playwright";
import { canvas, go as navigate, pick, play, tab, unfold } from "./helpers/t41-stage";
import { closeBrowser, emailQuestion, FOUR_PLAN, go, hasBrowser, plansOnly, startShop, text, wait, WIDTHS,
  type Obj, type Shop } from "./helpers/dyn-t74-shop";
import { PriceSide } from "./helpers/t07-checkout";

const FOUR = "100000000000000000000001", CLASS = "100000000000000000000003";
const ADD = "Add to my plan", buyer = { email: "buyer@example.com", id: "000000000000000000000001", token: "fixture-buyer" };
const four = { ...FOUR_PLAN, provider_ref: "price_fixture4", app_plan_id: FOUR };
const routes = { special: "/stripe/subscription/special", feature_unlock: "/stripe/payment/feature-unlock" };
type Route = keyof typeof routes;
type Money = { cents: number; currency: string };
const usd = (cents: number): Money => ({ cents, currency: "USD" });
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
function check(ok: boolean, message: string, seen: unknown): asserts ok {
  if (!ok) throw new Error(message + " " + JSON.stringify(seen));
}

afterAll(closeBrowser);
for (const width of WIDTHS) describe.runIf(hasBrowser)(`T89 at ${width}`, () => {
  for (const [row, compare, badge] of [[1, 48, "37% OFF"], [2, 50, "40% OFF"], [3, 30, ""]] as const) {
    it(`T89.1.${row} • Class $30 against $${compare} on canvas, in Play and on Extras`, async () => {
      const draws = await withShop(width, "special", row === 3 ? 30 : 48, async s => {
        const draws = await editorViews(s, row === 2);
        const p = await paidVisit(s);
        draws.visitor = await drawing(p);
        if (row === 2) {
          await p.reload();
          draws.reload = await drawing(p);
        }
        return draws;
      });
      check(Object.values(draws).every(view => same(view.current, ["$30.00"]) &&
        same(view.crossed, badge ? ["$" + compare] : []) && same(view.badges, badge ? [badge] : []) &&
        (badge || (!view.savings.length && !/\b(save|saving|savings|off)\b|%/i.test(view.words)))),
        `expected $30.00 ${badge ? "beside crossed $" + compare + " and " + badge : "alone"}`, draws);
    }, 60_000);
  }

  for (const route of ["special", "feature_unlock"] as const) {
    for (const row of route === "special" ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] : [1, 2]) {
      // Two independent verdicts over the same purchase, including when run by name.
      let result: Promise<Receipt> | undefined;
      const visit = () => result ??= exercise(width, route, row);
      const name = `T89.2.${row} ${route}`;
      const buys = row === 2 || row >= 9;
      const charge = row === 2 ? "double tap charges USD 19.99 once" : row >= 9 ? "Try again charges USD 19.99 once" : "no Class charge";
      if (row !== 6) it(name + " • " + charge, async () => {
        const r = await visit();
        check(same(r.charges, buys ? [usd(1999)] : []), "Class charges", r);
      }, 45_000);
      it(name + " • S0 requests and visible outcome", async () => {
        const r = await visit();
        check(!r.sentMoney.length, "browser sent an amount or currency", r);
        const expected = row >= 8 ? (buys ? [500, 200] : [500]) : row === 2 ? [200] : row === 4 ? [402] : [];
        check(!r.direct.length && same(r.orders.map(o => o.status), expected) && r.orders.every(o => o.path === routes[route] && o.plan === CLASS),
          "unexpected Class purchase requests", r);
        if (row >= 10) check(!!r.hold?.add, "expected Add check during held retry reply", r);
        if (buys) check(r.done && !r.extras, "expected Done", r);
        else {
          check(r.extras && !r.done, "expected Extras", r);
          if (row === 5) check(r.error, "missing Class must show an error", r);
          else if (row === 6) check(!r.charges.length && same(r.current, ["$19.99"]), "reload changed Class", r);
          else {
            // The revised total may appear in the payment message under the original card.
            const total = row === 3 ? "€19.99" : row === 7 ? "$18.99" : "$24.99";
            check(r.totals.includes(total), "expected revised total " + total, r);
          }
        }
      }, 45_000);
    }
  }
});

type Order = { path: string; plan: string; status: number; txn: string };
type RetryHold = { path: string; started?: number; released?: number; add?: "off" | "tapped" };
class Accounts extends PriceSide {
  price: Money;
  omit = false;
  decline = false;
  failOnce = false;
  retryHold?: RetryHold;
  hold = false;
  readonly orders: Order[] = [];
  readonly paid = new Map<string, Money>();
  readonly exchanges: Obj[] = [];

  constructor(regular: number) {
    super([{ appId: FOUR, name: "Four", weeks: 4, ref: four.provider_ref, introRef: "unused_four", price: { regular: 2499 } },
      { appId: CLASS, name: "Class", weeks: 4, ref: "price_fixtureextra", introRef: "unused_class", price: { regular } }], undefined, buyer);
    this.price = usd(regular);
  }

  override async answer(request: Request): Promise<Response> {
    const url = new URL(request.url), path = url.pathname;
    const body = await request.clone().text();
    const log: Obj = { buyer: buyer.id, method: request.method, path, query: url.search, body };
    this.exchanges.push(log);
    let reply: Response;
    if (url.origin === this.home && path.startsWith("/stripe/plans") && !url.searchParams.has("resolveCountry")) {
      const original = await (await super.answer(request)).json() as Obj;
      const rows = (Array.isArray(original.data) ? original.data : [original.data]).filter(Boolean)
        .filter((plan: Obj) => plan._id !== CLASS || !this.omit)
        .map((plan: Obj) => plan._id !== CLASS ? plan : { ...plan, price: this.price.cents, currency: this.price.currency.toLowerCase() });
      reply = Response.json({ success: true, data: Array.isArray(original.data) ? rows : rows[0] });
    } else if (url.origin === this.home && request.method === "POST" && Object.values(routes).includes(path)) {
      const plan = JSON.parse(body).planId;
      const status = request.headers.get("authorization") !== "Bearer " + buyer.token ? 401 : plan !== CLASS ? 404 :
        this.failOnce ? 500 : this.decline ? 402 : 200;
      const txn = request.headers.get("x-idempotency-key") || "order-" + (this.orders.length + 1);
      this.orders.push({ path, plan, status, txn });
      this.decline = false;
      this.failOnce = false;
      if (status === 200 && !this.paid.has(txn)) this.paid.set(txn, this.price);
      const charged = this.paid.get(txn);
      const data = charged && { currency: charged.currency.toLowerCase(), ...(path === routes.special
        ? { subscriptionId: "sub_class_" + this.paid.size, firstChargeAmount: charged.cents / 100, status: "active" }
        : { paymentIntentId: "pi_class_" + this.paid.size, status: "succeeded" }) };
      if (this.hold) await new Promise(done => setTimeout(done, 2000));
      reply = status === 200 ? Response.json({ success: true, data })
        : status === 500 ? Response.json({ success: false, error: { message: "Unavailable" } }, { status })
        : Response.json({ success: false, error: { type: "card_error", code: "card_declined", message: "Your card was declined." } }, { status });
    } else reply = await super.answer(request);
    const hold = this.retryHold;
    if (hold && !hold.started && url.origin === this.home && path === hold.path && !url.searchParams.has("resolveCountry")) {
      hold.started = Date.now();
      await wait(2000);
      hold.released = Date.now();
    }
    log.status = reply.status;
    log.reply = await reply.clone().json();
    return reply;
  }
}

type Fixture = { shop: Shop; side: Accounts; width: number; quote: Awaited<ReturnType<Shop["quote"]>>; section: string; sentMoney: Obj[]; direct: Obj[]; page?: Page };
async function withShop<T>(width: number, route: Route, compare: number, run: (s: Fixture) => Promise<T>) {
  const regular = compare ? 3000 : 1999;
  const side = new Accounts(regular), shop = await startShop(undefined, side);
  let fixture: Fixture | undefined;
  try {
    const extra = { ...four, key: "new_2", name: "Class", addon: true, addon_route: route, regular_cents: regular,
      app_plan_id: CLASS, provider_ref: "price_fixtureextra" };
    const offer = await shop.offer("Shop", [four, extra]);
    const key = offer.products.find((p: Obj) => p.name === "Class").key;
    const source = { offer: offer.id };
    const screen = (name: string, ...parts: Obj[]) => shop.screen(name,
      [text("title_" + name.toLowerCase(), name), ...parts, go("go_" + name.toLowerCase())]);
    const email = await screen("Email", emailQuestion);
    const pay = await screen("Pay", { type: "Checkout", question_id: "buy_four", props: { source, mode: "buy",
      show: { ...plansOnly, payment: true, summary: true }, plans_look: "theme", price_shown: "total" } });
    const extras = await screen("Extras", { type: "Checkout", question_id: "buy_class", props: { source, mode: "one_tap",
      show: plansOnly, plans_look: "theme", price_shown: "total", products: [key], picked_first: key, texts: { button: ADD },
      ...(compare && { items: { [key]: { compare_at_cents: compare * 100 } } }) } });
    const done = await screen("Done");
    const quote = await shop.quote("Shop");
    await shop.lay(quote, email, [pay, extras, done]);
    shop.live(quote);
    fixture = { shop, side, width, quote, section: extras.ref, sentMoney: [], direct: [] };
    return await run(fixture);
  } catch (error) {
    const words = await fixture?.page?.locator("body").innerText({ timeout: 1000 }).catch(() => "");
    throw new Error(String(error) + " " + JSON.stringify({ words, errors: shop.errors, writes: shop.writes, orders: side.orders,
      charges: side.charges, paid: [...side.paid], exchanges: side.exchanges }));
  } finally { await shop.close(); }
}

async function editorViews(s: Fixture, change: boolean) {
  const { shop, width, quote, section } = s;
  const op = await shop.editor(width, { runtime: true }), page = op.page;
  s.page = page;
  const asked: string[] = [];
  page.on("request", r => { if (new URL(r.url()).pathname.startsWith("/lg/dyn/")) asked.push(r.url()); });
  const open = () => navigate(page, op.path(section, quote.ref) + "&funnel=" + quote.funnel);
  await open();
  if (change) {
    await pick(page, "buy_class");
    await tab(page, "Content");
    await unfold(page, "part-addon-offer/content/compare-at-price");
    const control = page.locator("input[data-l9-compare-at]:visible").first();
    const initial = await control.inputValue();
    check(Number(initial) === 48, "Class compare-at before edit", initial);
    await control.fill("50");
    await control.press("Tab");
    const status = await op.save();
    check(status === 200, "save for all", shop.writes);
    await open();
  }
  const views: Record<string, Drawing> = { canvas: await drawing(await canvas(page, width)) };
  const show = await play(page, section, quote.ref, quote.funnel, width);
  views.play = await drawing(show.frame);
  show.stop();
  check(!asked.length, "editor contacted visitor site", asked);
  await page.context().close();
  return views;
}

const card = '[data-l9-mode="one_tap"]';
async function drawing(page: Frame | Page) {
  const root = page.locator(card).filter({ visible: true }).first();
  await root.locator("[data-l9-plan] [data-l9-price]:visible").first().waitFor();
  return root.evaluate((el: Obj) => {
    const w = el.ownerDocument.defaultView;
    const visible = (e: Obj) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getClientRects().length;
    const read = (sel: string): string[] => [...el.querySelectorAll(sel)].filter(visible).map(e => e.innerText.trim()).filter(Boolean);
    const crossed: string[] = [];
    for (const item of el.querySelectorAll("*")) {
      if (item.closest("[data-l9-unit], [data-l9-daily]") || !visible(item)) continue;
      if (w.getComputedStyle(item).textDecorationLine.includes("line-through")) crossed.push(item.innerText.trim());
      else if (item.matches("s,del,[data-l9-crossed]")) crossed.push("not struck: " + item.innerText.trim());
    }
    return { words: String(el.innerText), crossed, current: read("[data-l9-plan] [data-l9-price]"),
      badges: read("[data-l9-badge]"), savings: read("[data-l9-save]") };
  });
}
type Drawing = Awaited<ReturnType<typeof drawing>>;

// Inspect fields and complete values, never substrings of opaque tickets or transaction IDs.
function sendsMoney(value: unknown): boolean {
  if (!value || typeof value !== "object") return /^(?:USD|EUR|1999|\$?19\.99)$/i.test(String(value));
  return Object.entries(value).some(([key, field]) =>
    /(?:amount|currency|total|cents|price)$/i.test(key) || sendsMoney(field));
}

async function paidVisit(s: Fixture) {
  const { shop, side, width, quote, sentMoney, direct } = s;
  const v = await shop.visitor(quote, width, async page => {
    s.page = page;
    await page.addInitScript(account => { (globalThis as Obj).__LG_DYN_ACCOUNT__ = account; },
      { userId: buyer.id, accessToken: buyer.token, email: buyer.email });
    page.on("request", r => {
      const url = new URL(r.url());
      // The primary card payment has its own consent fields. Watch only Class.
      if (!side.charges.length && url.origin !== side.home && !r.postData()?.includes("one_tap")) return;
      if (!/^\/lg\/dyn\/(?:pay|l8)\//.test(url.pathname) && url.origin !== side.home) return;
      const data = { path: url.pathname, query: url.search, body: r.postData() };
      if (/\/stripe\/(one-tap|intent)$/.test(data.path)) direct.push(data);
      try {
        if (sendsMoney(Object.fromEntries(url.searchParams)) || (data.body && sendsMoney(r.postDataJSON()))) sentMoney.push(data);
      } catch { sentMoney.push({ ...data, error: "could not inspect payment fields" }); }
    });
    await page.route(side.home + "/**", async route => {
      const r = route.request(), headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*, authorization, content-type, x-idempotency-key", "access-control-allow-methods": "*" };
      if (r.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      const reply = await side.answer(new Request(r.url(), { method: r.method(), headers: await r.allHeaders(), body: r.postData() }));
      await route.fulfill({ headers, status: reply.status, contentType: "application/json", body: await reply.text() });
    });
  });
  const p = v.page;
  const email = p.locator("input:visible").first();
  await email.waitFor();
  if (await email.inputValue() !== buyer.email) {
    await email.fill("");
    await email.pressSequentially(buyer.email, { delay: 10 });
  }
  await v.press("Continue");
  await p.getByText("Test card", { exact: true }).first().waitFor();
  await p.locator(".lg-dyn-pay-submit:visible:enabled").first().click();
  await v.named(ADD).waitFor();
  check(same(side.paidSubscriptions.map(s => s.price), [four.provider_ref]) && side.charges.length === 1 &&
    side.charges[0]?.cents === 2499 && side.charges[0].currency === "usd", "Four by card", side.charges);
  return p;
}

// Take one look while the reply is held. A locator click could wait for Add to come back on.
async function tryAdd(p: Page) {
  const add = p.getByRole("button", { name: ADD, exact: true, disabled: false }).filter({ visible: true });
  const point = await add.evaluateAll(([button]: Obj[]) => {
    if (!button) return;
    button.scrollIntoView({ block: "center", behavior: "instant" });
    const box = button.getBoundingClientRect();
    const x = box.left + box.width / 2, y = box.top + box.height / 2;
    if (button.contains(button.ownerDocument.elementFromPoint(x, y))) return { x, y };
  });
  if (!point) return "off";
  await p.touchscreen.tap(point.x, point.y);
  return "tapped";
}

// Extras can already be network-idle before either press. Watch through the last reply,
// including a second preparation or purchase started by Add during Try again.
function watchRetry(p: Page, side: Accounts) {
  const pending = new Set<BrowserRequest>();
  let last = Date.now();
  p.on("request", request => { pending.add(request); });
  const finish = (request: BrowserRequest) => { if (pending.delete(request)) last = Date.now(); };
  p.on("requestfinished", finish);
  p.on("requestfailed", finish);
  return async () => {
    const start = last = Date.now();
    while (pending.size || side.exchanges.some(e => !e.status) || Date.now() - last < 500) {
      const hold = side.retryHold;
      if (hold?.started && !hold.released && !hold.add) {
        const add = await tryAdd(p);
        if (!hold.released) hold.add = add;
      }
      check(Date.now() - start < 10_000, "requests did not settle", [...pending].map(r => r.url()));
      await wait(25);
    }
  };
}

type Receipt = Awaited<ReturnType<typeof exercise>>;
async function exercise(width: number, route: Route, row: number) {
  return withShop(width, route, 0, async s => {
    const { side, sentMoney } = s;
    if (row === 1 || row === 5) side.price = usd(2499);
    if (row === 3) side.price = { cents: 1999, currency: "EUR" };
    side.omit = row === 5;
    const p = await paidVisit(s);
    const read = async () => {
      const view = await drawing(p);
      check(same(view.current, ["$19.99"]), "expected Class $19.99", view);
    };
    await read();
    if (row === 6 || row === 7) { await p.reload(); await read(); }
    const press = async (name: string) => {
      const button = p.getByRole("button", { name, exact: true }).filter({ visible: true }).first();
      await button.click({ trial: true });
      await read();
      if (row !== 2) return button.click();
      const box = await button.boundingBox();
      check(!!box, "no Add button", await p.locator("body").innerText());
      const x = box.x + box.width / 2, y = box.y + box.height / 2;
      const start = Date.now();
      await p.touchscreen.tap(x, y);
      await read();
      await p.waitForTimeout(Math.max(0, 80 - (Date.now() - start)));
      await p.touchscreen.tap(x, y);
      check(Date.now() - start < 2000, "second tap missed the held reply", side.orders);
    };
    if (row === 7) {
      check(!side.orders.length && !side.paid.size, "reload bought Class before Add", side.orders);
      side.price = usd(1899);
    }
    side.hold = row === 2;
    side.decline = row === 4;
    const settle = row >= 8 ? watchRetry(p, side) : undefined;
    side.failOnce = row >= 8;
    if (row !== 6) await press(ADD);
    if (settle) {
      await p.getByRole("button", { name: "Try again", exact: true }).first().waitFor();
      await settle();
      check(same(side.orders.map(o => o.status), [500]) && !side.paid.size && side.charges.length === 1,
        "expected a failed Class purchase without a charge", { orders: side.orders, paid: [...side.paid], charges: side.charges });
      if (row === 8) side.price = usd(2499);
      if (row >= 10) side.retryHold = { path: row === 10 ? "/stripe/plans" : routes.special };
      await press("Try again");
      await settle();
    }
    if (row === 4) {
      const start = Date.now();
      await p.getByRole("button", { name: "Try again", exact: true }).first().waitFor();
      check(same(side.orders.map(o => o.status), [402]), "missing decline", side.orders);
      side.price = usd(2499);
      await press("Try again");
      check(Date.now() - start < 60_000, "late retry", side.orders);
    }
    const title = (name: string) => p.getByText(name, { exact: true }).filter({ visible: true }).first();
    const alert = p.locator('[role="alert"]:visible').filter({ hasText: /\S/ });
    const revised = p.locator(card + " [data-l9-price]:visible").filter({ hasNotText: "$19.99" });
    const feedback = p.locator(card + " [data-l9-pay]:visible").filter({ hasText: /[$€]\d+\.\d{2}/ });
    if (!settle && row !== 6) {
      // A short idle interval can occur before the two-second reply. Wait for a visible outcome first.
      const outcome = title("Done").or(alert);
      await (row === 2 ? outcome : outcome.or(revised).or(feedback)).first().waitFor({ timeout: 8000 });
    }
    if (!settle) await p.waitForLoadState("networkidle", { timeout: 1500 }).catch(() => {});
    const extras = await title("Extras").isVisible(), done = await title("Done").isVisible();
    const words = await p.locator("body").innerText();
    const current = await p.locator(card + " [data-l9-plan] [data-l9-price]:visible").allInnerTexts();
    const messages = await alert.allInnerTexts();
    const copy = [...messages, ...await feedback.allInnerTexts()];
    const totals = [...current, ...copy.flatMap(message => message.match(/[$€]\d+\.\d{2}\b/g) ?? [])];
    return { extras, done, current, words, totals, error: messages.length > 0, sentMoney, direct: s.direct, orders: side.orders, hold: side.retryHold,
      charges: [...side.paid.values(), ...side.charges.slice(1)], app: side.exchanges.filter(e => e.path.startsWith("/stripe/")) };
  });
}
