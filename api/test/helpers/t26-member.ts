// The set-up of batch T26 on top of t07-checkout.ts: more than one buyer, the screens after the checkout, a partner that
// hears every moment, a second funnel that sells the same plan by card, and a list of every picture the page painted.
import { DYN_MOMENTS } from "../../src/public/leadgen/dynamic/shared/moments";
import { openShop as openT07, PLAN, OTHER, EXTRA, type Kit, type Shop as T07Shop } from "./t07-checkout";

type Fields = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export const PRICE = 2499, GO = "See the plans", EVENTS = "https://partner-one.example/event";
/** One sentence on every screen that stands nowhere else: how the test knows which screen it sees. */
export const SCREENS = {
  first: "Two plans are waiting.", checkout: "Pick what suits you.", "create account": "Make your login.", "extra offer": "Would you like a coach?",
  "get the app": "Put it on your phone.", plain: "Good to know.", last: "That is all for today.",
} as const;
export type Screen = keyof typeof SCREENS;
export const BUYERS = [
  { id: "000000000000000000000001", token: "fixture-buyer", email: "buyer@example.com" },
  { id: "000000000000000000000002", token: "fixture-second", email: "second.buyer@example.com" },
] as const;
export type Buyer = (typeof BUYERS)[number];

export interface Painted { screens: Screen[]; buttons: string[]; text: string; at: number }
export interface Setup {
  /** The screens after the checkout, in this order. */
  after: Screen[];
  /** The page sells by PayPro, with the card offer beside it; "cards" is a second funnel with the card offer only. */
  paypro?: boolean;
  /** These screens are only shown to a visitor who answers Yes on the first screen. */
  onlyForYes?: Screen[];
  width?: number;
}
export interface Shop extends T07Shop {
  /** While this is on, the bank says no to every card. */
  bank: { declines: boolean };
  painted: Painted[]; partner: Fields[]; pageErrors: () => string[];
  /** The funnel under test, and the one where the first purchase is made (the same but for PayPro). */
  cards: string;
  /** From the next page on this buyer is signed in. */
  become(buyer: Buyer): Promise<void>;
  /** Another browser: the same page with cookies and both storages emptied. */
  empty(): Promise<void>;
  /** A new tab of the same browser: cookies and the lasting storage stay, what belongs to one tab is gone. */
  newTab(): Promise<void>;
}

/** The app and the card company know more than one buyer; lists only hold the customer that was asked for (as in t17). */
export function manyBuyers(side: Kit["side"]) {
  const inner = side as unknown as Fields, run = inner.cards.bind(side), app = inner.app.bind(side), customers: Fields[] = [];
  const list = (data: unknown[]) => ({ object: "list", has_more: false, data });
  const matches = (query: URLSearchParams) => {
    const wanted = [...(query.get("query") ?? "").matchAll(/:\s*(["'])(.*?)\1/g)].map(one => one[2]!);
    return (row: Fields) => wanted.every(value => JSON.stringify({ email: row.email, metadata: row.metadata, customer: row.customer }).includes(JSON.stringify(value)))
      && ["email", "customer"].every(name => !query.get(name) || row[name] === query.get(name));
  };
  inner.cards = (method: string, parts: string[], query: URLSearchParams, body: Fields): [number, Fields] => {
    const [kind, id] = parts, post = method === "POST";
    if (kind === "customers") {
      if (!post && (!id || id === "search")) return [200, list(customers.filter(matches(query)))];
      if (id) inner.customer = customers.find(row => row.id === id);
      const out = run(method, parts, query, body);
      if (!id) customers.push(inner.customer);
      return out;
    }
    if (kind === "subscriptions" && !post && !id) {
      const [, all] = run(method, parts, query, body);
      return [200, list(all.data.filter(matches(query)))];
    }
    if (post && !id && body.customer) inner.customer = customers.find(row => row.id === body.customer);
    return run(method, parts, query, body);
  };
  inner.app = (request: Request, url: URL) => {
    const buyer = BUYERS.find(one => request.headers.get("Authorization") === "Bearer " + one.token);
    if (!buyer) return app(request, url);
    if (url.pathname === "/users/profile") return Response.json({ success: true, data: { user: { id: buyer.id, email: buyer.email } } });
    if (url.pathname !== "/stripe/subscription/status") return app(request, url);
    const paid = [...inner.subs.values()].find((sub: Fields) => sub.intent.status === "succeeded" && !sub.canceled && customers.find(row => row.id === sub.customer)?.email === buyer.email);
    const primary = paid ? { planId: side.plans.find(plan => plan.ref === paid.price)?.appId, provider: "stripe", providerSubscriptionId: paid.id, status: "active" } : null;
    return Response.json({ success: true, data: { hasPrimarySubscription: !!primary, isPremium: !!primary, primarySubscription: primary,
      specialSubscription: null, pendingPayproOrder: null, payproOrderOutcomes: [], payproMonetaryReceipts: [] } });
  };
}

async function arrange(kit: Kit, setup: Setup, partner: Fields[], painted: Painted[]) {
  const { ok, side, page, sqlite } = kit;
  manyBuyers(side);
  const answer = side.answer.bind(side);
  side.answer = async request => {
    if (new URL(request.url).hostname !== "partner-one.example") return answer(request);
    partner.push(JSON.parse(await request.text() || "{}"));
    return Response.json({ ok: true });
  };

  const say = (screen: Screen) => ({ type: "TextBlock", question_id: "t26_" + screen.replace(/ /g, "_"), props: { role: "body", text: SCREENS[screen] } });
  const go = (id: string, label: string) => ({ type: "ContinueButton", question_id: id, props: { label } });
  const make = async (screen: Screen, parts: unknown[]) => await ok("POST", "/sections", { section_name: "T26 " + screen, activity: "quote_funnel", vertical: "life",
    headline_text: "T26", status: "active", continue_mode: "button", content_json: { components: [say(screen), ...parts] } });
  const keyOf = async (offer: string, name: string) => (await ok("GET", "/dyn/l8/offers/" + offer)).products.find((row: Fields) => row.name === name).key;
  const checkout = async (offer: string) => make("checkout", [{ type: "Checkout", question_id: "t26_pay", props: { source: { offer }, mode: "buy",
    show: { plans: true, summary: true, payment: true, guarantee: false }, plans_look: "theme", price_shown: "total",
    products: [await keyOf(offer, PLAN), await keyOf(offer, OTHER)], picked_first: await keyOf(offer, PLAN) } }]);
  const parts: Partial<Record<Screen, () => Promise<unknown[]>>> = {
    "create account": async () => [
      { type: "EmailInputQuestion", question_id: "t26_email", question_key: "email", internal_field: "email", answer_type: "string", required: true, props: { label: "Your email" } },
      { type: "FreeTextQuestion", question_id: "t26_word", question_key: "password", internal_field: "password", answer_type: "string", required: true, props: { label: "Password" } },
      go("t26_make", "Create my account")],
    "extra offer": async () => [{ type: "Checkout", question_id: "t26_extra", props: { source: { offer: kit.card }, mode: "one_tap",
      show: { plans: true, summary: false, payment: false, guarantee: false }, plans_look: "theme", price_shown: "total", products: [await keyOf(kit.card, EXTRA)] } }],
    "get the app": async () => [{ type: "GetApp", question_id: "t26_app", props: { badge_look: "rating", dyn: { button_action: { do: "link", new_tab: true,
      links: { ios: "https://store.example.com/ios", android: "https://store.example.com/android", other: "https://store.example.com/download" } } } } }, go("t26_on", "Later")],
    plain: async () => [go("t26_next", "Next")],
  };
  const first = await make("first", [
    ...(setup.onlyForYes ? [{ type: "ButtonAnswerGroup", question_id: "t26_phone", question_key: "phone_at_hand", internal_field: "phone_at_hand", answer_type: "enum", required: false,
      props: { label: "Is your phone at hand?" }, choices: [{ label: "Yes", value: "yes", analytics_id: "yes" }, { label: "No", value: "no", analytics_id: "no" }] }] : []), go("t26_go", GO)]);
  const fill = async (quote: Fields, screens: number[]) => {
    await ok("PUT", "/variants/" + quote.funnels[0].variants[0].public_id, { sections: screens.map((section_id, position) => ({ section_id, position })) });
    await ok("PUT", `/quotes/${quote.public_id}/shared-page`, { name: "First", sections: [{ section_id: first.id, position: 0 }] });
  };
  const made = new Map<Screen, Fields>();
  for (const screen of setup.after) made.set(screen, await make(screen, await parts[screen]?.() ?? []));
  await fill(kit.quote, [(await checkout(kit.shown)).id, ...[...made.values()].map(one => one.id)]);
  if (setup.onlyForYes) await ok("PUT", "/dyn/l12/flow?quote_id=" + kit.quote.public_id, { v: 1, screens: setup.onlyForYes.map(screen => ({ section: made.get(screen)!.public_id,
    show_when: { match: "all", conditions: [{ when: "phone_at_hand", op: "eq", value: "yes" }] } })) });

  const at = `/dyn/l11/quotes/${kit.quote.public_id}/connectors`, now = await ok("GET", at), connector = "11111111-1111-4111-8111-111111111111";
  const area = { v: 1, connectors: [{ id: connector, name: "Partner one", kind: "web", web: { method: "POST", url: EVENTS, headers: [], body: "json" } }],
    plan: DYN_MOMENTS.map(moment => ({ moment, cells: [{ key: "cell-" + moment, connector_id: connector, event: moment, rules: {}, fields: [{ name: "moment", source: { const: moment } }] }] })) };
  await ok("PUT", at, "revision" in now ? { ...area, revision: now.revision } : area);

  let cards = "";
  if (setup.paypro) {
    const quote = await ok("POST", "/quotes", { quote_name: "Cards", activity: "quote_funnel", verticals: ["life"] });
    await fill(quote, [(await checkout(kit.card)).id, (await make("create account", [])).id]);
    const { id } = sqlite.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?").get(quote.public_id) as { id: number };
    sqlite.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) VALUES (?, ?, 1, 'cards')").run(kit.site, id);
    cards = await kit.addressOf(id, "cards");
  }

  await page.route(/^https:\/\/partner-one\.example\//, async route => {
    if (route.request().method() !== "OPTIONS") partner.push(JSON.parse(route.request().postData() || "{}"));
    await route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "content-type": "application/json" }, body: "{}" });
  });
  await page.exposeFunction("__t26Painted", (one: Painted) => { painted.push(one); });
  await page.addInitScript(screens => {
    const win = globalThis as unknown as Fields;
    if (win.top !== win) return;
    // Once per painted picture: what stands there only for a moment is seen, what is never painted isn't.
    let last = "";
    const look = () => {
      win.requestAnimationFrame(look);
      if (!win.document.body) return;
      const there = (el: Fields) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && el.getBoundingClientRect().width > 1 && el.getBoundingClientRect().height > 1;
      const shown = Object.entries(screens).filter(([, words]) => {
        const texts = win.document.createTreeWalker(win.document.body, 4);
        for (let node = texts.nextNode(); node; node = texts.nextNode()) if (node.textContent.includes(words) && !node.parentElement.closest("script,style,template") && there(node.parentElement)) return true;
        return false;
      }).map(([name]) => name);
      const buttons = [...win.document.querySelectorAll("button,[role=button],input[type=submit],a")].filter(there)
        .map((el: Fields) => String("standInWallet" in el.dataset ? "Wallet" : el.innerText || el.value || el.ariaLabel || "").replace(/\s+/g, " ").trim()).filter(Boolean);
      const one = { screens: shown, buttons, text: String(win.document.body.innerText).replace(/\s+/g, " ").trim() }, key = JSON.stringify(one);
      if (key !== last) { last = key; win.__t26Painted({ ...one, at: Date.now() }); }
    };
    win.requestAnimationFrame(look);
  }, SCREENS as Record<string, string>);
  return cards;
}

export async function openShop(setup: Setup): Promise<Shop> {
  const painted: Painted[] = [], partner: Fields[] = [];
  let cards = "";
  const price = { regular: PRICE };
  const shop = await openT07({ typed: price, charged: price, source: "offer", wallet: !setup.paypro, addon: { typed: 999, charged: 999 }, width: setup.width,
    ...(setup.paypro && { payproTyped: price, payproOpens: true }), arrange: async kit => { cards = await arrange(kit, setup, partner, painted); } });
  const bank = { declines: false }, browser = shop.side.browser.bind(shop.side);
  shop.side.browser = (operation, secret, wallet) => operation === "pay" && bank.declines
    ? { error: { type: "card_error", code: "card_declined", decline_code: "generic_decline", message: "Your card was declined." } } : browser(operation, secret, wallet);
  return { ...shop, bank, painted, partner, cards: cards || shop.address,
    pageErrors: () => shop.side.calls.filter(one => /error|crashed/.test(one)),
    become: async buyer => { await shop.page.addInitScript(account => { (globalThis as unknown as Fields).__LG_DYN_ACCOUNT__ = account; }, { accessToken: buyer.token, userId: buyer.id, email: buyer.email }); },
    async newTab() {
      await shop.page.goto(new URL("/t26-empty", shop.address).href);
      await shop.page.evaluate(() => { (globalThis as unknown as Fields).sessionStorage.clear(); });
    },
    async empty() {
      await shop.page.goto(new URL("/t26-empty", shop.address).href);
      await shop.page.evaluate(() => { const win = globalThis as unknown as Fields; win.localStorage.clear(); win.sessionStorage.clear(); });
      await shop.page.context().clearCookies();
    } };
}
