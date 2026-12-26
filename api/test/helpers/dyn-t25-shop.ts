// The shop of T25: T07's checkout with a card company that knows percentages and limited coupons, as its documents
// say (docs.stripe.com/billing/subscriptions/coupons and /api/coupons/object), and a note of the page at every change.
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Page } from "playwright";
import recorded from "./dyn-t25-recorded.json";
import { closeBrowser, EXTRA, openShop as openT07, OTHER, PLAN, PriceSide, THANKS, type Plan } from "./t07-checkout";
export { closeBrowser, hasBrowser } from "./t07-checkout";

export type Letter = "A" | "B";
type What = Letter | "E";
type Limit = What[] | "everything";
type Fields = Record<string, unknown>;
export interface ShopSetup {
  plansFrom: "cms" | "account";
  /** The running sale: A at $12.49, E at $4.99, 'SAVE {%}'. Its coupon takes 50 % off the products it holds for. */
  sale: { couponHoldsFor: Limit } | null;
  /** A promotion code of the card company, in the address. It is none of the offer's own codes. */
  linkCode?: { percentOff: number; couponHoldsFor: Limit };
  extraOffer?: boolean;
  couponUnreadable?: boolean;
  width?: number;
}
/** What the page said at one moment. The card is the picked plan's; `badges` is every line that promises a saving. */
export interface Sight { cardPrices: string[]; totalPrices: string[]; buttonPrices: string[]; crossedOut: string[]; badges: string[] }
export interface Charged { what: string; cents: number; currency: string }
interface Moment extends Sight {
  payable: boolean; picked: Letter | ""; tryAgain: boolean; bought: boolean; thanks: boolean; sentences: string[]; text: string[];
  extra: { open: boolean; card: string[]; button: string[] };
}
export interface Visit {
  firstPayable(plan?: Letter): Promise<Sight>; payableSights(): Promise<Sight[]>; now(): Promise<Sight>;
  pick(plan: Letter): Promise<void>; pressPay(): Promise<void>; purchaseSettled(): Promise<void>;
  extraOfferOpen(): Promise<void>; pressExtraOffer(): Promise<string[]>; extraOfferSettled(): Promise<void>;
  sentenceOrPayable(): Promise<"sentence" | "payable">; sentenceOrCharge(): Promise<void>; sentences(): Promise<string[]>;
  pressTryAgain(): Promise<void>; payableOrCharge(): Promise<"payable" | "charge">;
}
export interface Shop {
  visit(how?: { withLinkCode?: boolean }): Promise<Visit>;
  charges(): Charged[]; /** The card company was asked for the code from the link. */ linkCodeAsked(): boolean; strangers(): string[]; couponReadableAgain(): void; close(): Promise<void>;
}

const REGULAR: Record<What, number> = { A: 2499, B: 5999, E: 999 };
const NAME: Record<What, string> = { A: PLAN, B: OTHER, E: EXTRA };
const SALE = "FIXTURE_T25_SALE", LINK = "FIXTURE_T25_LINK", CODE = "WINTER25";
/** Only a net under a test that hangs. Nothing is measured by it. */
const NET = 100_000;

// ---- What c68ec6663 does with a coupon without a limit. T25_RECORD=1 writes it; it is run on that version only.
export const AS_RECORDED = recorded as { noLimit: { first: Sight; charges: Charged[] } };
export function record(noLimit: { first: Sight; charges: Charged[] }): void {
  writeFileSync(fileURLToPath(new URL("./dyn-t25-recorded.json", import.meta.url)), JSON.stringify({ noLimit }, null, 1) + "\n");
}

/** The stand-in card company. The amount comes from what it was told and what its coupon holds for, never from the page. */
class LimitedCards extends PriceSide {
  readonly bought: Charged[] = [];
  readonly strangers: string[] = [];
  unreadable = false;
  private limits = new Map<string, string[] | null>();

  addCoupon(id: string, percent: number, holdsFor: Limit) {
    this.coupons.set(id, { id, object: "coupon", amount_off: null, created: 1678037688, currency: null, duration: "once", duration_in_months: null,
      livemode: false, max_redemptions: null, metadata: {}, name: null, percent_off: percent, redeem_by: null, times_redeemed: 0, valid: true });
    this.limits.set(id, holdsFor === "everything" ? null : holdsFor.map(what => this.productOf(what)));
  }
  private productOf(what: What) { return "prod_" + this.plans.find(plan => plan.name === NAME[what])!.appId; }
  private whatIs(product: unknown) { return (["A", "B", "E"] as const).find(what => this.plans.some(plan => plan.name === NAME[what]) && this.productOf(what) === product) ?? "?"; }

  /** "If ... a subscription doesn't have any applicable products, no discount is applied." Half a cent goes to the buyer. */
  protected override takenOff(coupon: Fields | undefined, price: { unit_amount: number; product: string }, amount: number): number {
    if (!coupon || !this.limits.has(String(coupon.id))) return super.takenOff(coupon, price, amount);
    const only = this.limits.get(String(coupon.id));
    return only && !only.includes(price.product) ? 0 : Math.round(amount * Number(coupon.percent_off) / 100);
  }

  override async answer(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const cards = url.origin === "https://api.stripe.com";
    if (!cards && url.origin !== this.home) { this.strangers.push(request.method + " " + url.origin + url.pathname); return super.answer(request); }
    if (cards && this.unreadable && request.method === "GET" && /^\/v1\/(coupons|promotion_codes)/.test(url.pathname)) {
      this.calls.push("GET api" + url.pathname + " 500");
      return Response.json({ error: { type: "api_error", message: "Unavailable" } }, { status: 500 });
    }
    return super.answer(request);
  }

  protected override cards(method: string, parts: string[], query: URLSearchParams, body: Fields): [number, unknown] {
    const [kind, id] = parts;
    const asked = [...query, ...Object.entries(body)].filter(([key]) => /^expand\[\d*\]$/.test(key)).map(([, value]) => String(value));
    const couponObject = (ref: string, path: string) => ({ ...this.coupons.get(ref),
      // "includable (not returned by default; request it with the expand request parameter)"
      ...(asked.includes(path + "applies_to") && { applies_to: this.limits.get(ref) ? { products: this.limits.get(ref) } : null }) });
    if (method === "GET" && kind === "coupons" && id && this.limits.has(id)) return [200, couponObject(id, "")];
    if (method === "GET" && kind === "promotion_codes") {
      const found = this.coupons.has(LINK) && query.get("code")?.toUpperCase() === CODE;
      const opened = asked.some(path => path.startsWith("data.promotion.coupon"));
      return [200, { object: "list", has_more: false, data: found ? [{ id: "promo_fixture", object: "promotion_code", active: true, code: CODE,
        promotion: { type: "coupon", coupon: opened ? couponObject(LINK, "data.promotion.coupon.") : LINK }, created: 1678040164, customer: null,
        expires_at: null, livemode: false, max_redemptions: null, metadata: {}, times_redeemed: 0,
        restrictions: { first_time_transaction: false, minimum_amount: null, minimum_amount_currency: null } }] : [] }];
    }
    if (method === "GET" && kind === "products" && id) return [200, { id, object: "product", active: true, name: NAME[this.whatIs(id) as What], metadata: {} }];
    if (method === "POST" && kind === "invoices" && id === "create_preview") {
      const price = this.priceObject(String(body["subscription_details[items][0][price]"]));
      if (!price) return [404, { error: { code: "resource_missing", type: "invalid_request_error" } }];
      const ref = body["discounts[0][coupon]"];
      const off = this.takenOff(ref ? this.coupons.get(String(ref)) : undefined, price, price.unit_amount);
      const total = price.unit_amount - off;
      return [200, { object: "invoice", currency: "usd", subtotal: price.unit_amount, total, amount_due: total,
        total_discount_amounts: off ? [{ amount: off, discount: "di_fixture" }] : [] }];
    }
    return super.cards(method, parts, query, body);
  }

  protected override pay(intent: Parameters<PriceSide["pay"]>[0], way: Parameters<PriceSide["pay"]>[1]): boolean {
    const paid = super.pay(intent, way);
    if (paid && intent.amount > 0) {
      const sub = [...this.subs.values()].find(row => row.intent === intent);
      this.bought.push({ what: this.whatIs(sub && this.priceObject(sub.price)?.product), cents: intent.amount, currency: intent.currency });
    }
    return paid;
  }
}

/** Runs inside the page. A note is taken in a task of its own after every change and before every picture: between two
 *  tasks a buyer can press, inside one nobody can (as in dyn-t21-till.ts). */
function takeNotes({ a, b, e, thanks }: { a: string; b: string; e: string; thanks: string }) {
  type InPage = any; // eslint-disable-line @typescript-eslint/no-explicit-any
  const g = globalThis as InPage, doc = g.document;
  if (g.top !== g) return;
  const seen = (el: InPage) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && el.getClientRects().length > 0;
  const lines = (el: InPage): string[] => String(el?.innerText ?? "").split("\n").map(text => text.replace(/\s+/g, " ").trim()).filter(Boolean);
  const prices = (text: string): string[] => text.match(/\$\d[\d,]*(?:\.\d+)?/g) ?? [];
  const free = (el: InPage) => seen(el) && !el.disabled && el.getAttribute("aria-disabled") !== "true" && !el.closest("[inert]") && g.getComputedStyle(el).pointerEvents !== "none";
  const struck = (el: InPage) => { for (let at = el; at && at !== doc.body; at = at.parentElement) if (g.getComputedStyle(at).textDecorationLine.includes("line-through")) return true; return false; };
  let last = "";
  const look = () => {
    if (!doc.body) return;
    const pays = [...doc.querySelectorAll(".lg-dyn-pay-submit")].filter(seen);
    const pay = pays.find(free);
    const cards = [...doc.querySelectorAll("[data-l9-plan]")].filter(seen);
    const card = cards.find(el => el.getAttribute("aria-checked") === "true" || el.getAttribute("aria-selected") === "true");
    // Every piece of text a buyer sees: on the picked card, or outside the cards. The other plan's card isn't asked about.
    const pieces: Array<{ text: string; el: InPage }> = [];
    const walker = doc.createTreeWalker(doc.body, 4);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const el = node.parentElement, own = el?.closest("[data-l9-plan]");
      if (node.data.trim() && !/^(SCRIPT|STYLE|NOSCRIPT)$/.test(el.tagName) && seen(el) && (!own || own === card)) pieces.push({ text: node.data.replace(/\s+/g, " ").trim(), el });
    }
    const crossed = pieces.filter(piece => struck(piece.el));
    const text = lines(doc.body);
    const others = cards.filter(el => el !== card).flatMap(lines);
    const outside = [...new Set(pieces.filter(piece => !piece.el.closest("[data-l9-plan]")).map(piece => piece.text))];
    const totalAt = text.findIndex(line => /^total\b/i.test(line));
    const totalLine = totalAt < 0 ? "" : prices(text[totalAt]!).length ? text[totalAt]! : text[totalAt + 1] ?? "";
    const name = lines(card).join(" ");
    const add = [...doc.querySelectorAll("[data-l9-add]")].find(seen);
    const priced = [...doc.querySelectorAll(".lg-dyn-pay-retry")].find(el => free(el) && prices(el.innerText).length);
    const spoken = [...doc.querySelectorAll("[role=alert],[role=status]")].filter(seen).flatMap(lines);
    const note = {
      payable: !!pay && !add, picked: !add && name.includes(a) ? "A" : !add && name.includes(b) ? "B" : "",
      tryAgain: [...doc.querySelectorAll("button")].some(el => free(el) && /^try again$/i.test(el.innerText.trim())),
      bought: !!add || text.includes(thanks), thanks: text.includes(thanks),
      cardPrices: pieces.filter(piece => card?.contains(piece.el) && !struck(piece.el)).flatMap(piece => prices(piece.text)),
      totalPrices: prices(totalLine), buttonPrices: prices(lines(pay ?? pays[0]).join(" ")),
      crossedOut: crossed.flatMap(piece => prices(piece.text)),
      badges: pieces.map(piece => piece.text).filter(line => /\d\s*%|\bsave\b/i.test(line)),
      sentences: [...new Set([...spoken, ...outside.filter(line => /\s.*[.!?]$/.test(line) && !others.includes(line))])],
      text,
      extra: { open: !!priced || !!add && free(add), card: cards.filter(el => el.innerText.includes(e)).flatMap(el => {
        const inside = [...el.querySelectorAll("*")].filter(child => child.childElementCount === 0 && seen(child) && !struck(child));
        return inside.flatMap(child => prices(child.textContent));
      }), button: priced ? prices(priced.innerText) : prices(lines(add).join(" ")) },
    };
    const now = JSON.stringify(note);
    if (now === last) return;
    last = now;
    void g.__t25Note(note);
  };
  const channel = new g.MessageChannel();
  channel.port1.onmessage = look;
  new g.MutationObserver(() => channel.port2.postMessage(0)).observe(doc, { subtree: true, childList: true, characterData: true, attributes: true });
  const everyPicture = () => { look(); g.requestAnimationFrame(everyPicture); };
  everyPicture();
}

export async function openShop(setup: ShopSetup): Promise<Shop> {
  let side: LimitedCards | undefined;
  let opened: Awaited<ReturnType<typeof openT07>> | undefined;
  const blocked: string[] = [];

  async function visit({ withLinkCode = false } = {}): Promise<Visit> {
    const moments: Moment[] = [];
    const waiting = new Set<() => void>();
    let pressedAt = 0;
    const saleItems = (names: Map<string, string>) => (["A", "E"] as const).filter(what => names.has(NAME[what]))
      .map(what => ({ product: names.get(NAME[what]), price_cents: what === "A" ? 1249 : 499, provider_ref: SALE }));
    opened = await openT07({
      typed: { regular: REGULAR.A }, charged: { regular: REGULAR.A }, otherCharged: { regular: REGULAR.B },
      width: setup.width, source: setup.plansFrom === "cms" ? "offer" : "app_account",
      ...(setup.extraOffer && { addon: { typed: REGULAR.E, charged: REGULAR.E } }),
      standIn(plans: Plan[]) {
        side = new LimitedCards(plans);
        if (setup.sale) side.addCoupon(SALE, 50, setup.sale.couponHoldsFor);
        if (setup.linkCode) side.addCoupon(LINK, setup.linkCode.percentOff, setup.linkCode.couponHoldsFor);
        side.unreadable = setup.couponUnreadable === true;
        return side;
      },
      offerDoc(doc) {
        const products = (doc.products as Fields[]).map(row => row.name === OTHER ? { ...row, regular_cents: REGULAR.B } : row);
        const names = new Map(products.map(row => [String(row.name), String(row.key)]));
        return { ...doc, products,
          price_lists: setup.sale ? [{ key: "new_9", name: "Sale", kind: "sale", label: "SAVE {%}", items: saleItems(names) }] : [],
          codes: { from_link: !!setup.linkCode, items: [] },
          settings: { ...(doc.settings as Fields), ...(setup.linkCode && { promo_from_link: true }) } };
      },
      // The offer's two switches do nothing until the funnel itself applies codes from the link.
      ...(setup.linkCode && { flow: { v: 1, codes: true } }), ...(withLinkCode && { query: "&promo=" + CODE }),
      async before(page: Page) {
        page.setDefaultTimeout(NET);
        page.on("request", request => {
          const { protocol, hostname, origin } = new URL(request.url());
          if (/^https?:$/.test(protocol) && hostname !== "shop.t07.test" && hostname !== "js.stripe.com" && origin !== side!.home) blocked.push(request.method() + " " + origin);
        });
        await page.exposeFunction("__t25Note", (moment: Moment) => { moments.push(moment); for (const go of waiting) go(); });
        await page.addInitScript(takeNotes, { a: PLAN, b: OTHER, e: EXTRA, thanks: THANKS });
      },
    });
    const { page } = opened;
    const until = (name: string, test: (moment: Moment, index: number) => boolean, from = 0) => new Promise<Moment>((resolve, reject) => {
      const net = setTimeout(() => {
        waiting.delete(go);
        reject(new Error(`Never seen: ${name}. The page last said: ${JSON.stringify(moments.at(-1))}. Last calls: ${side!.calls.slice(-14).join(", ")}`));
      }, NET);
      const go = () => {
        const at = moments.findIndex((moment, index) => index >= from && test(moment, index));
        if (at >= 0) { clearTimeout(net); waiting.delete(go); resolve(moments[at]!); }
      };
      waiting.add(go);
      go();
    });
    const sight = ({ cardPrices, totalPrices, buttonPrices, crossedOut, badges }: Moment): Sight => ({ cardPrices, totalPrices, buttonPrices, crossedOut, badges });
    /** From the last moment at which another plan was picked. */
    const since = (plan: Letter) => moments.map(moment => moment.picked !== "" && moment.picked !== plan).lastIndexOf(true) + 1;
    const latest = () => moments.at(-1)!;
    /** After a press: the page went on, or it lets the buyer press once more after having held the button. */
    const settled = (from: number) => (moment: Moment, index: number) => moment.bought || moment.tryAgain
      || moment.payable && moments.slice(from, index).some(earlier => !earlier.payable) && moment.sentences.length > 0;
    let pictures = 0;
    async function picture(name: string) {
      if (!process.env.T25_PICTURES) return;
      const folder = `${process.env.HOME}/looks-mission/runs/t25`;
      mkdirSync(folder, { recursive: true });
      const row = [setup.plansFrom, setup.sale ? "sale-" + String(setup.sale.couponHoldsFor) : "link", setup.extraOffer && "extra", setup.couponUnreadable && "unreadable", setup.width ?? 390].filter(Boolean).join("-");
      await page.screenshot({ path: `${folder}/${row}-${++pictures}-${name}.png`, fullPage: true });
    }

    return {
      async firstPayable(plan = latest()?.picked || "A") {
        const found = await until(`plan ${plan} picked and a Pay button that can be pressed`, (moment, index) => moment.payable && moment.picked === plan && index >= since(plan));
        await picture("payable-" + plan);
        return sight(found);
      },
      payableSights: async () => moments.slice(since(latest().picked || "A")).filter(moment => moment.payable && moment.picked !== "").map(sight),
      now: async () => sight(latest()),
      async pick(plan) {
        await until("a picked plan", moment => moment.picked !== "");
        // A click on the plan that is picked already draws the whole payment anew, and what was seen before it is worth nothing.
        if (latest().picked === plan) return;
        await page.locator("[data-l9-plan]").filter({ hasText: NAME[plan] }).click();
        await until(`plan ${plan} picked`, (moment, index) => moment.picked === plan && index >= since(plan));
      },
      async pressPay() { pressedAt = moments.length; await page.locator(".lg-dyn-pay-submit:visible").click(); },
      async purchaseSettled() { await until("the end of the purchase", settled(pressedAt), pressedAt); await picture("after-pay"); },
      async extraOfferOpen() { await until("an extra offer that can be pressed", moment => moment.extra.open); await picture("extra"); },
      async pressExtraOffer() {
        const { extra } = latest();
        // 'Add to my plan' says no price of its own: then the price is the one on the offer it stands under.
        const said = extra.button.length ? extra.button : [...new Set(extra.card)];
        pressedAt = moments.length;
        const priced = page.locator(".lg-dyn-pay-retry:visible").filter({ hasText: "$" });
        await (extra.button.length && await priced.count() ? priced : page.locator("[data-l9-add]:visible")).first().click();
        return said;
      },
      async extraOfferSettled() {
        await until("the end of the press on the extra offer", (moment, index) => moment.thanks || moment.tryAgain
          || moment.extra.open && moments.slice(pressedAt, index).some(earlier => !earlier.extra.open), pressedAt);
        await picture("extra-after-press");
      },
      async sentenceOrPayable() {
        const found = await until("a sentence to the buyer or a Pay button that can be pressed", moment => moment.payable || moment.tryAgain && moment.sentences.length > 0);
        await picture("unreadable");
        return found.payable ? "payable" : "sentence";
      },
      async sentenceOrCharge() { await until("a sentence to the buyer", moment => moment.bought || moment.tryAgain && moment.sentences.length > 0, pressedAt); await picture("unreadable-pressed"); },
      sentences: async () => latest().bought ? [] : latest().sentences,
      async pressTryAgain() { pressedAt = moments.length; await page.getByRole("button", { name: /^try again$/i }).click(); },
      async payableOrCharge() {
        const found = await until("a Pay button that can be pressed after 'Try again'", moment => moment.bought || moment.payable, pressedAt);
        await picture("readable-again");
        return found.bought ? "charge" : "payable";
      },
    };
  }

  return {
    visit,
    charges: () => side?.bought.map(row => ({ ...row })) ?? [],
    linkCodeAsked: () => side!.calls.some(line => line.endsWith("/v1/promotion_codes")),
    strangers: () => [...(side?.strangers ?? []), ...blocked, ...(side?.unknown ?? [])],
    couponReadableAgain() { side!.unreadable = false; },
    async close() { await opened?.close(); await closeBrowser(); },
  };
}
