// Batch T55, table T55.1: one purchase, two tabs of the same browser open at the Checkout. The real worker, a real
// browser, and stand-ins for the card company and the app (helpers/t07-checkout.ts); nothing leaves this machine.
// Judged by what both tabs show and by four lists, each counted by itself: charges, paid subscriptions, succeeded
// payment attempts, and purchase events of all tabs together.
import type { Page } from "playwright";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { vaultPut } from "../src/leadgen/dyn-vault";
import { env as sqliteEnv } from "./helpers/x06-a2-sqlite";
import { closeBrowser, hasBrowser, openShop, READER, type Shop } from "./helpers/t07-checkout";

type Fields = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Identity = "app_account" | "email";
type Order = "first tab pays" | "second tab pays";

const SUCCESS = "Payment successful!";
const MEMBER = "You already have an active membership. Open Account to manage your plan instead of checking out again.";
const EMAIL = "Where can we write to you?", CHECKOUT = "Your membership", THANKS = "All set, see you inside.";
const ONE = { charges: 1, subscriptions: 1, attempts: 1, purchases: 1 };
type Counts = typeof ONE;

const next = (tab: Page) => tab.getByRole("button", { name: "Continue", exact: true }).filter({ visible: true });
const pay = (tab: Page) => tab.locator(".lg-dyn-pay-submit").or(tab.getByRole("button", { name: /^Pay\b/i })).filter({ visible: true });
const words = async (tab: Page) => (await tab.locator("body").innerText()).replace(/\s+/g, " ").trim();
const wait = (ms: number) => new Promise<void>(done => setTimeout(done, ms));
async function until(ms: number, what: () => Promise<boolean>) {
  const end = Date.now() + ms;
  do { if (await what().catch(() => false)) return true; await wait(50); } while (Date.now() < end);
  return false;
}

interface Run { shop: Shop; payer: Page; other: Page; email: string; purchases: string[]; extra: Page[] }
let run: Run | undefined;
let runs = 0;
afterEach(async () => {
  const last = run; run = undefined;
  for (const page of last?.extra ?? []) await page.context().close();
  await last?.shop.close();
}, 30_000);
afterAll(closeBrowser, 30_000);

function counts({ shop, purchases }: Run): Counts {
  const side = shop.side as unknown as Fields;
  return { charges: shop.side.charges.length, subscriptions: shop.side.paidSubscriptions.length,
    attempts: [...side.intents.values()].filter((one: Fields) => one.status === "succeeded").length, purchases: purchases.length };
}
/** Everything the lists hold, also what was only begun, for the line in the log. */
function lists(now: Run) {
  const side = now.shop.side as unknown as Fields;
  return JSON.stringify({ charges: now.shop.side.charges.map(one => `${one.way} ${one.cents} ${one.currency}`),
    subscriptions: [...side.subs.values()].map((one: Fields) => `${one.id} ${one.canceled ? "canceled" : one.intent.status}`),
    attempts: [...side.intents.values()].map((one: Fields) => `${one.id} ${one.status}`), confirmed: now.shop.side.confirmations, purchases: now.purchases });
}
function wrongMoney(now: Run, wanted: Counts = ONE) {
  const have = counts(now);
  const wrong = (Object.keys(wanted) as (keyof Counts)[]).filter(key => have[key] !== wanted[key]).map(key => `${have[key]} ${key}, not ${wanted[key]}`);
  const amounts = now.shop.side.charges.filter(one => one.cents !== 1299 || one.currency !== "usd");
  if (amounts.length) wrong.push("a charge of another amount: " + JSON.stringify(amounts));
  return wrong;
}
const setUp = async (what: string, tab: Page) => new Error(`SET-UP: ${what}; it says "${(await words(tab).catch(() => "?")).slice(0, 400)}"; ${run && lists(run)}; ${
  run?.shop.side.unknown.join(", ")}; ${run?.shop.side.calls.filter(one => /error|crashed/.test(one)).join("; ")}`);

/** What a tab has to show to be DONE; empty when it does. */
async function notDone(tab: Page) {
  const said = await words(tab), wrong: string[] = [], times = said.split(SUCCESS).length - 1;
  if (!said.includes(CHECKOUT)) wrong.push("it isn't at the Checkout");
  if (times !== 1) wrong.push(`'${SUCCESS}' ${times} times`);
  const on = await next(tab).count();
  if (on !== 1) wrong.push(`${on} buttons 'Continue'`);
  if (await tab.locator("[data-l9-plan]").filter({ visible: true }).count() || said.includes("Four weeks")) wrong.push("the plan is there");
  if (/\$|12\.99/.test(said)) wrong.push("a price is there");
  if (/Total today/i.test(said)) wrong.push("'Total today' is there");
  if (await pay(tab).count()) wrong.push("a Pay button is there");
  return wrong;
}
async function done(tab: Page, name = "the other tab") {
  await until(8000, async () => !(await notDone(tab)).length);
  // It has to stay so, and a late charge gets its time.
  await wait(1000);
  const wrong = await notDone(tab);
  return wrong.length ? [`${name} isn't DONE: ${wrong.join(", ")}; it says "${(await words(tab)).slice(0, 260)}"`] : [];
}
async function thanks(tab: Page, name: string) {
  const there = async () => { const said = await words(tab); return said.includes(THANKS) && !said.includes(CHECKOUT); };
  await until(10_000, there);
  await wait(1000);
  return await there() ? [] : [`${name} isn't at Thanks; it says "${(await words(tab)).slice(0, 260)}"`];
}
function judge(name: string, wrong: string[]) {
  console.error(`T55 ${name} | ${wrong.length ? "WRONG: " + wrong.join("; ") : "RIGHT"} | ${lists(run!)}`);
  expect(wrong).toEqual([]);
}

/** Before any script of the page: who is signed in, the purchase events, and (row 3) no storage events. */
async function prepare(tab: Page, identity: Identity, purchases: string[], name: string, hold: boolean) {
  await tab.exposeFunction("__t55Purchase", () => { purchases.push(name); });
  await tab.addInitScript(({ signedIn, hold }) => {
    const win = globalThis as unknown as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    // An Email address buyer has no account.
    if (!signedIn) delete win.__LG_DYN_ACCOUNT__;
    if (win.top !== win) return;
    win.addEventListener("purchase", () => win.__t55Purchase());
    if (!hold) return;
    win.__t55Held = [];
    win.__t55Holding = true;
    win.addEventListener("storage", (event: any) => { // eslint-disable-line @typescript-eslint/no-explicit-any
      if (!win.__t55Holding) return;
      event.stopImmediatePropagation();
      win.__t55Held.push({ key: event.key, oldValue: event.oldValue, newValue: event.newValue, url: event.url });
    }, true);
  }, { signedIn: identity === "app_account", hold });
}

async function toCheckout(tab: Page, email: string) {
  await tab.getByText(EMAIL, { exact: true }).waitFor();
  await tab.locator("input:visible").first().fill(email);
  await next(tab).click();
  await tab.getByText(CHECKOUT, { exact: true }).waitFor();
  if (!await until(12_000, async () => /\$12\.99/.test(await pay(tab).innerText({ timeout: 200 })) && await pay(tab).isEnabled())) throw await setUp("no 'Pay $12.99' at the Checkout", tab);
  await tab.getByText("Test card", { exact: true }).waitFor();
}

/** Email, then the funnel's own Checkout and Thanks; both tabs stand at the Checkout, nothing is paid. */
let swap: () => Promise<void>;
let sql: any; // eslint-disable-line @typescript-eslint/no-explicit-any
interface Opts { wallet?: boolean; two?: boolean; addon?: boolean; script?: string; secondEmail?: string }
async function twoTabs(identity: Identity, order: Order, hold = false, opts: Opts = {}) {
  const purchases: string[] = [], secondPays = order === "second tab pays";
  let email = `buyer${++runs}@example.com`;
  const shop = await openShop({
    // Each paying order has a width of its own: a phone and a desk.
    width: secondPays ? 1280 : 390, typed: { regular: 1299 }, charged: { regular: 1299 }, source: "offer", terminalCheckout: "single", ...(opts.wallet && { wallet: true }),
    before: async page => { if (opts.script) await page.addInitScript(opts.script); await prepare(page, identity, purchases, "first tab", hold && secondPays); },
    async arrange({ sqlite, ok, shown, quote, buyer }) {
      sql = sqlite; const vaultEnv = { ...sqliteEnv(sqlite), LEADGEN_CONFIG_SIGNING_KEY: "t07-fixture" } as any; // eslint-disable-line @typescript-eslint/no-explicit-any
      if (identity === "app_account") email = buyer.email;
      const at = "/dyn/l8/offers/" + shown, offer = await ok("GET", at);
      await ok("PUT", at, { ...offer, name: "Shop", payment_settings: { ...offer.payment_settings, identity }, ...(opts.two && { products: [...offer.products, { key: "new_2", name: "Twelve weeks",
        kind: "subscription", addon: false, regular_cents: 2999, interval: { unit: "week", count: 12 }, period: { unit: "week", count: 12 }, app_plan_id: "100000000000000000000002", provider_ref: "price_fixture12", plan_type_label: "12_week", labels: [], renews_into: offer.products[0].key }] }) });
      if (opts.addon) { const had = await ok("GET", at); await ok("PUT", at, { ...had, products: [...had.products, { key: "new_3", name: "Coaching", kind: "subscription", addon: true, regular_cents: 499,
        interval: { unit: "week", count: 4 }, period: { unit: "week", count: 4 }, app_plan_id: "100000000000000000000003", provider_ref: "price_fixtureextra", labels: [] }] }); }
      const saved = await ok("GET", at);
      if (saved.payment_settings?.identity !== identity || saved.payment_settings?.plan_source !== "offer") throw new Error("SET-UP: the offer didn't keep its settings: " + JSON.stringify(saved.payment_settings));
      const text = (id: string, said: string) => ({ type: "TextBlock", question_id: id, props: { role: "body", text: said } });
      const go = (id: string) => ({ type: "ContinueButton", question_id: id, props: { label: "Continue" } });
      const section = async (name: string, components: unknown[]) => (await ok("POST", "/sections", { section_name: name, activity: "quote_funnel",
        vertical: "life", headline_text: name, status: "active", continue_mode: "button", content_json: { components } })).id as number;
      const first = await section("Email", [text("t55_first", EMAIL), { type: "EmailInputQuestion", question_id: "t55_email", question_key: "email",
        internal_field: "email", answer_type: "string", required: true, props: { label: "Your email" } }, go("t55_go")]);
      const checkout = await section("Checkout", [text("t55_line", CHECKOUT), { type: "Checkout", question_id: "t55_pay", props: { source: { offer: shown }, mode: "buy",
        show: { plans: true, summary: true, payment: true, guarantee: false }, plans_look: "theme", price_shown: "total",
        picked_first: saved.products.find((row: Fields) => row.name === "Four weeks").key } }, go("t55_on")]);
      const last = await section("Thanks", [text("t55_thanks", THANKS), ...(opts.addon ? [{ type: "Checkout", question_id: "t55_extra", props: { source: { offer: shown }, mode: "one_tap", plans_look: "theme", price_shown: "total",
        show: { plans: true, summary: false, payment: false, guarantee: false }, products: [saved.products.find((row: Fields) => row.addon).key] } }] : []), go("t55_end")]);
      const { public_id, funnels } = quote as Fields;
      await ok("PUT", "/variants/" + funnels[0].variants[0].public_id, { pages: [checkout, last].map(section_id => ({ slots: [{ kind: "fixed", section_id }] })) });
      swap = async () => { const { id: _id, products, ...rest } = await ok("GET", at);
        const next = await ok("POST", "/dyn/l8/offers", { ...rest, name: "Other", products: [{ ...products[0], key: "new_1", id: undefined, renews_into: undefined }] });
        for (const [key, value] of [["stripe_secret_key", "sk_test_fixture"], ["stripe_publishable_key", "pk_test_fixture"]]) await vaultPut(vaultEnv.DB, vaultEnv, { kind: "product_offer", id: next.id }, key!, value!);
        const again = await section("Checkout two", [text("t55_line2", CHECKOUT), { type: "Checkout", question_id: "t55_pay2", props: { source: { offer: next.id }, mode: "buy",
          show: { plans: true, summary: true, payment: true, guarantee: false }, plans_look: "theme", price_shown: "total" } }, go("t55_on2")]);
        await ok("PUT", "/variants/" + funnels[0].variants[0].public_id, { pages: [again, last].map(section_id => ({ slots: [{ kind: "fixed", section_id }] })) }); };
      await ok("PUT", `/quotes/${public_id}/shared-page`, { name: "First", sections: [{ section_id: first, position: 0 }] });
    },
  });
  docs(shop.side);
  if (opts.two) (shop.side as any).plans.push({ appId: "100000000000000000000002", ref: "price_fixture12", introRef: "price_fixture12first", name: "Twelve weeks", weeks: 12, price: { regular: 2999 } }); // eslint-disable-line @typescript-eslint/no-explicit-any
  if (opts.addon) (shop.side as any).plans.push({ appId: "100000000000000000000003", ref: "price_fixtureextra", introRef: "price_fixtureextrafirst", name: "Coaching", weeks: 4, price: { regular: 499 } }); // eslint-disable-line @typescript-eslint/no-explicit-any
  const second = await shop.page.context().newPage();
  const now: Run = run = { shop, payer: secondPays ? second : shop.page, other: secondPays ? shop.page : second, email, purchases, extra: [] };
  await shop.connect(second, BUYER);
  if (opts.script) await second.addInitScript(opts.script);
  await prepare(second, identity, purchases, "second tab", hold && !secondPays);
  await toCheckout(shop.page, email);
  await second.goto(shop.address);
  if (opts.secondEmail !== "none") await toCheckout(second, opts.secondEmail ?? email);
  const none = counts(now);
  if (none.charges || none.subscriptions || none.attempts || none.purchases) throw await setUp("something is paid before anybody pressed Pay", second);
  return now;
}
const BUYER = { id: "000000000000000000000001", token: "fixture-buyer", email: "buyer@example.com" };

/** PAID: row 1 finished in the paying tab. */
async function paid(now: Run) {
  await now.payer.bringToFront();
  await pay(now.payer).click();
  const wrong = [...await thanks(now.payer, "the paying tab"), ...wrongMoney(now)];
  if (wrong.length) throw await setUp("not PAID: " + wrong.join("; "), now.payer);
}
async function goOn(now: Run) {
  await next(now.other).click();
  return [...await thanks(now.other, "after Continue the other tab"), ...wrongMoney(now)];
}

/** The other tab's card is refused: what it began stays unpaid, and the tab offers 'Try again'. */
const tryAgain = (tab: Page) => tab.getByRole("button", { name: "Try again", exact: true }).filter({ visible: true });
async function declined(now: Run) {
  const { side } = now.shop, { other } = now, bank = side.browser.bind(side);
  side.browser = (operation, secret, wallet) => operation === "pay"
    ? { error: { type: "card_error", code: "card_declined", decline_code: "generic_decline", message: "Your card was declined." } } : bank(operation, secret, wallet);
  await other.bringToFront();
  await pay(other).click();
  const said = await until(10_000, async () => REFUSED.test(await words(other)) && await tryAgain(other).count() === 1);
  side.browser = bank;
  if (!said || side.charges.length || now.purchases.length) throw await setUp("the refused card isn't told with 'Try again', or something was paid", other);
}
const REFUSED = /declin|refus|try again|(payment|card).{0,40}(fail|wasn['’]t|didn['’]t|couldn['’]t|not go)/i;
async function noRefusal(now: Run) {
  const said = await words(now.other);
  return REFUSED.test(said) ? [`the page still speaks of the refused payment: "${said.slice(0, 260)}"`] : [];
}

/** Row 3's set-up proves itself; gives the events held back so far. */
async function holding({ payer, other }: Run) {
  const held = () => other.evaluate(() => (globalThis as unknown as Fields).__t55Held as Fields[]);
  // The set-up proves itself: a value written by the paying tab can be read here, and its event was held back.
  await payer.evaluate(() => { (globalThis as unknown as Fields).localStorage.setItem("t55-probe", "1"); });
  const works = await until(3000, async () => (await held()).some(one => one.key === "t55-probe"));
  if (!works || await other.evaluate(() => (globalThis as unknown as Fields).localStorage.getItem("t55-probe")) !== "1") throw await setUp("the storage event isn't held back, or the storage isn't shared", other);
  return held;
}


/** The card company as its documentation says: only an open invoice can be voided; that cancels its payment and ends an
 *  incomplete subscription (incomplete_expired). A deleted or ended subscription can't be deleted. `late` pays just before. */
let late: ((intent: Fields) => void) | undefined;
function docs(shopSide: unknown) {
  const side = shopSide as Fields, cards = side.cards.bind(side), show = side.subscription.bind(side); late = undefined;
  side.subscription = (sub: Fields, expanded?: boolean) => { const out = show(sub, expanded);
    if (sub.voided) { out.latest_invoice.status = "void"; if (!sub.canceled) out.status = "incomplete_expired"; } return out; };
  side.cards = (method: string, parts: string[], query: unknown, body: unknown) => {
    const [kind, id, act] = parts, closing = kind === "invoices" && act === "void", sub = [...side.subs.values()].find((one: Fields) => kind === "invoices" ? "in_" + one.id === id : one.id === id) as Fields | undefined;
    if (sub && late && (closing || method === "DELETE")) { const now = late; late = undefined; now(sub.intent); }
    if (sub && closing) { if (sub.intent.status === "succeeded" || sub.voided) return [400, { error: { type: "invalid_request_error", message: "You can only void an open invoice." } }];
      sub.voided = true; sub.intent.status = "canceled"; }
    if (sub && method === "DELETE" && (sub.voided || sub.canceled)) return [404, { error: { type: "invalid_request_error", code: "resource_missing" } }];
    return cards(method, parts, query, body); };
}
const NOSTORE = "Object.defineProperty(window,'localStorage',{get(){throw new DOMException('blocked','SecurityError')}})";
const NOLOCKS = "Object.defineProperty(navigator,'locks',{value:undefined})";
const PROGRESS = "A membership checkout is already in progress";
const has = (tab: Page, text: string) => until(9000, async () => (await words(tab)).includes(text));
function gate() { let open!: () => void; const wait = new Promise<void>(done => { open = done; }); return { open, wait }; }
const rows = () => JSON.stringify(sql.prepare("SELECT status, provider_ref AS ref, json_extract(result_json,'$.visitor') IS NOT NULL AS mark FROM leadgen_dyn_pay_attempts").all());
async function member(tab: Page) { return await has(tab, MEMBER) && await next(tab).count() === 1 && !await pay(tab).count() ? [] : ["not MEMBER: " + (await words(tab)).slice(0, 260)]; }
function verdict(name: string, wrong: string[]) { console.error("PROBE " + name + " | rows " + rows() + " | stripe " + run!.shop.side.calls.filter(one => /api\/v1\/(subscriptions|payment_intents|invoices)/.test(one)).join(", ")); judge(name, wrong); }
/** Holds one kind of request to the card company; `after`: its work is done, only the reply waits. */
function holdCreate(now: Run) {
  const side = now.shop.side, old = side.answer.bind(side), hold = gate(), hit = gate(); let first = true;
  side.answer = async request => { const mine = first && request.method === "POST" && new URL(request.url).pathname === "/v1/subscriptions"; if (mine) first = false;
    const reply = await old(request); if (mine) { hit.open(); await hold.wait; } return reply; };
  return { hold, hit };
}
function holdConfirm(now: Run, when: "before" | "after", state?: string) {
  const side = now.shop.side as any, old = side.browser.bind(side), hold = gate(), hit = gate(); let first = true; // eslint-disable-line @typescript-eslint/no-explicit-any
  side.browser = (operation: string, secret: string, wallet: boolean) => {
    if (operation !== "pay" || !first) return old(operation, secret, wallet);
    first = false;
    const intent = [...side.intents.values()].find((one: Fields) => one.client_secret === secret) as Fields;
    if (when === "after") { const reply = old(operation, secret, wallet); hit.open(); return hold.wait.then(() => reply); }
    if (state) intent.status = state;
    hit.open();
    return hold.wait.then(() => { if (state && intent.status === state) intent.status = "requires_confirmation"; return old(operation, secret, wallet); });
  };
  return { hold, hit, off() { side.browser = old; } };
}
const finalizeUrl = /\/lg\/dyn\/pay\/stripe\/finalize/;
async function press(tab: Page) { await tab.bringToFront(); await pay(tab).click(); }


const walletOf = (tab: Page) => tab.locator("[data-stand-in-wallet]").filter({ visible: true });
const ready = (tab: Page) => until(9000, async () => /\$29\.99/.test(await pay(tab).innerText({ timeout: 200 })) && await pay(tab).isEnabled());
/** Picks the twelve weeks. `form`: whether a payment form then stands there. */
async function pickY(tab: Page) { await tab.bringToFront(); await tab.locator("[data-l9-plan]").filter({ hasText: "Twelve weeks", visible: true }).first().click(); }
async function noForm(tab: Page) { await wait(3000); const end = Date.now() + 1500; while (Date.now() < end) { if (await pay(tab).count() || await walletOf(tab).count()) return ["a payment form is there: " + (await words(tab)).slice(0, 200)]; await wait(100); } return []; }
const cents = (now: Run) => now.shop.side.charges.map(one => one.cents).join();
const only = (now: Run, want: string) => cents(now) === want ? [] : [`charged ${cents(now)}, not ${want}`];
const paidY = async (now: Run, tab: Page, from: number, want = "2999") => { const wrong = [...await thanks(tab, "the buyer"), ...only(now, want)]; console.error("SECONDS to Thanks " + (Date.now() - from) / 1000); return wrong; };

describe.runIf(hasBrowser)("probe t68u", () => {
  describe.each(["first tab pays", "second tab pays"] as const)("%s", order => {
    it.skip.each(["receipt before", "receipt after"])("U1 plan Y after the message, %s", async kind => { const now = await twoTabs("email", order, false, { two: true, wallet: true }), g = gate(), hit = gate();
      await now.payer.route(finalizeUrl, async route => { hit.open(); await g.wait; await route.continue(); });
      await press(now.payer); await hit.wait; await press(now.other); const wrong = await member(now.other);
      if (kind.endsWith("after")) { await pickY(now.other); await wait(1500); }
      g.open(); wrong.push(...await thanks(now.payer, "payer"));
      if (kind.endsWith("before")) { wrong.push(...await member(now.other)); await pickY(now.other); }
      wrong.push(...await noForm(now.other), ...wrongMoney(now)); verdict(`U1 ${kind} ${order} other says ` + (await words(now.other)).slice(0, 200), wrong); }, 90_000);
    it.skip.each(["receipt cut", "storage blocked"])("U2 wallet on plan Y, %s", async kind => { const now = await twoTabs("email", order, false, { two: true, wallet: true, ...(kind === "storage blocked" && { script: NOSTORE }) }), cut = kind === "receipt cut";
      if (cut) { now.shop.side.loseFinalize = true; await press(now.payer); await until(15_000, async () => await tryAgain(now.payer).count() === 1); } else await paid(now);
      await press(now.other); const wrong = await member(now.other); await pickY(now.other);
      if (!await ready(now.other) || !await until(5000, async () => await walletOf(now.other).count() === 1)) wrong.push("SET-UP no form for Y: " + (await words(now.other)).slice(0, 200));
      else { await walletOf(now.other).click(); wrong.push(...await member(now.other)); await wait(1500); }
      wrong.push(...wrongMoney(now, { ...ONE, purchases: cut ? 0 : 1 })); verdict(`U2 ${kind} ${order}`, wrong); }, 90_000);
    it.skip("U3 two plans at the same moment", async () => { const now = await twoTabs("email", order, false, { two: true }); await pickY(now.other); const wrong = await ready(now.other) ? [] : ["SET-UP no form for Y"];
      await Promise.all([pay(now.payer).click(), pay(now.other).click()]); await wait(7000);
      const have = counts(now); if (JSON.stringify(have) !== JSON.stringify(ONE)) wrong.push("not one: " + JSON.stringify(have));
      verdict(`U3 ${order} | ${(await words(now.payer)).slice(0, 160)} | ${(await words(now.other)).slice(0, 160)}`, wrong); }, 90_000);
    it.skip.each(["plain", "storage blocked"])("U4 decline, then plan Y at once, %s", async kind => { const now = await twoTabs("email", order, false, { two: true, ...(kind !== "plain" && { script: NOSTORE }) });
      await declined(now); await pickY(now.other); const wrong = await ready(now.other) ? [] : ["SET-UP no form for Y"], from = Date.now(); await pay(now.other).click();
      verdict(`U4 ${kind} ${order}`, [...wrong, ...await paidY(now, now.other, from)]); }, 90_000);
    it.skip.each(["plain", "storage blocked"])("U5 new total, then plan Y at once, %s", async kind => { const now = await twoTabs("email", order, false, { two: true, ...(kind !== "plain" && { script: NOSTORE }) }), tab = now.other;
      (now.shop.side as any).plans[0].atCard = 1399; await press(tab); // eslint-disable-line @typescript-eslint/no-explicit-any
      const wrong = await until(9000, async () => /13\.99/.test(await pay(tab).innerText({ timeout: 200 }))) ? [] : ["SET-UP no new total"];
      await pickY(tab); if (!await ready(tab)) wrong.push("SET-UP no form for Y"); const from = Date.now(); await pay(tab).click();
      verdict(`U5 ${kind} ${order}`, [...wrong, ...await paidY(now, tab, from)]); }, 90_000);
    it.skip("U6 another offer", async () => { const now = await twoTabs("email", order, false, { script: NOSTORE }); await paid(now); await swap();
      await now.other.bringToFront(); await now.other.goto(now.shop.address); await toCheckout(now.other, now.email); const from = Date.now(); await pay(now.other).click();
      verdict("U6 " + order, await paidY(now, now.other, from, "1299,1299")); }, 90_000);
    it.skip("U7 an add-on after the purchase", async () => { const now = await twoTabs("email", order, false, { addon: true }); await paid(now);
      const add = now.payer.getByRole("button", { name: "Add to my plan" }).filter({ visible: true }); const wrong = await until(8000, async () => await add.count() === 1) ? [] : ["SET-UP no Add"];
      await add.click(); await until(9000, async () => now.shop.side.charges.length === 2); await wait(1000);
      verdict(`U7 ${order} says ${(await words(now.payer)).slice(0, 200)}`, [...wrong, ...only(now, "1299,499")]); }, 90_000);
    it("U8 a press on plan X let go in a closed tab, plan Y in the other", async () => { const now = await twoTabs("email", order, false, { two: true }), hit = gate();
      await now.payer.exposeFunction("__hit", () => hit.open());
      await now.payer.evaluate(() => { const win = globalThis as any, real = win.fetch; // eslint-disable-line @typescript-eslint/no-explicit-any
        win.fetch = async (...a: any[]) => { const reply = await real(...a); if (String(a[0]?.url ?? a[0]).includes("/pay/stripe/intent")) { win.__hit(); await new Promise(() => {}); } return reply; }; }); // eslint-disable-line @typescript-eslint/no-explicit-any
      await press(now.payer); await hit.wait; const from = Date.now(); await now.payer.goto("about:blank"); await pickY(now.other); const wrong = await ready(now.other) ? [] : ["SET-UP no form for Y"];
      await pay(now.other).click(); const told = await has(now.other, PROGRESS); console.error("U8 told " + told + " " + (await words(now.other)).slice(0, 260));
      while (!now.shop.side.charges.length && Date.now() - from < 40_000) { if (await tryAgain(now.other).count()) await tryAgain(now.other).click(); await wait(500); }
      if (Date.now() - from > 26_000) wrong.push("too long");
      verdict(`U8 ${order} let through after ${(Date.now() - from) / 1000} s`, [...wrong, ...await paidY(now, now.other, from)]); }, 90_000);
  });
});
