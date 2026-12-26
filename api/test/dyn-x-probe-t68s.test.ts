// Batch T55, table T55.1: one purchase, two tabs of the same browser open at the Checkout. The real worker, a real
// browser, and stand-ins for the card company and the app (helpers/t07-checkout.ts); nothing leaves this machine.
// Judged by what both tabs show and by four lists, each counted by itself: charges, paid subscriptions, succeeded
// payment attempts, and purchase events of all tabs together.
import type { Page } from "playwright";
import { afterAll, afterEach, describe, expect, it } from "vitest";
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
let sql: any; // eslint-disable-line @typescript-eslint/no-explicit-any
interface Opts { wallet?: boolean; two?: boolean; script?: string; secondEmail?: string }
async function twoTabs(identity: Identity, order: Order, hold = false, opts: Opts = {}) {
  const purchases: string[] = [], secondPays = order === "second tab pays";
  let email = `buyer${++runs}@example.com`;
  const shop = await openShop({
    // Each paying order has a width of its own: a phone and a desk.
    width: secondPays ? 1280 : 390, typed: { regular: 1299 }, charged: { regular: 1299 }, source: "offer", terminalCheckout: "single", ...(opts.wallet && { wallet: true }),
    before: async page => { if (opts.script) await page.addInitScript(opts.script); await prepare(page, identity, purchases, "first tab", hold && secondPays); },
    async arrange({ sqlite, ok, shown, quote, buyer }) {
      sql = sqlite;
      if (identity === "app_account") email = buyer.email;
      const at = "/dyn/l8/offers/" + shown, offer = await ok("GET", at);
      await ok("PUT", at, { ...offer, name: "Shop", payment_settings: { ...offer.payment_settings, identity }, ...(opts.two && { products: [...offer.products, { key: "new_2", name: "Twelve weeks",
        kind: "subscription", addon: false, regular_cents: 2999, interval: { unit: "week", count: 12 }, period: { unit: "week", count: 12 }, app_plan_id: "100000000000000000000002", provider_ref: "price_fixture12", plan_type_label: "12_week", labels: [], renews_into: offer.products[0].key }] }) });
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
      const last = await section("Thanks", [text("t55_thanks", THANKS), go("t55_end")]);
      const { public_id, funnels } = quote as Fields;
      await ok("PUT", "/variants/" + funnels[0].variants[0].public_id, { pages: [checkout, last].map(section_id => ({ slots: [{ kind: "fixed", section_id }] })) });
      await ok("PUT", `/quotes/${public_id}/shared-page`, { name: "First", sections: [{ section_id: first, position: 0 }] });
    },
  });
  docs(shop.side);
  if (opts.two) (shop.side as any).plans.push({ appId: "100000000000000000000002", ref: "price_fixture12", introRef: "price_fixture12first", name: "Twelve weeks", weeks: 12, price: { regular: 2999 } }); // eslint-disable-line @typescript-eslint/no-explicit-any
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

describe.runIf(hasBrowser)("probe", () => {
  describe.each(["first tab pays", "second tab pays"] as const)("%s", order => {
    it("1.2 create held", async () => { const now = await twoTabs("email", order), h = holdCreate(now);
      await press(now.payer); await h.hit.wait; await press(now.other); const refused = await until(2000, async () => (await words(now.other)).includes(PROGRESS)); h.hold.open();
      const wrong = [...refused ? [] : ["no progress line"], ...await thanks(now.payer, "payer"), ...wrongMoney(now)];
      // Then the other tab goes on by itself or by a press.
      if (await tryAgain(now.other).count()) { await now.other.bringToFront(); await tryAgain(now.other).click(); await wait(1500); wrong.push(...wrongMoney(now)); }
      verdict("1.2 " + order, wrong); }, 90_000);
    it("1.3 confirm held", async () => { const now = await twoTabs("email", order), h = holdConfirm(now, "before");
      await press(now.payer); await h.hit.wait; await press(now.other); const refused = await until(2000, async () => (await words(now.other)).includes(PROGRESS)); h.hold.open();
      const wrong = [...await thanks(now.payer, "payer"), ...refused ? [] : ["no progress line"], ...wrongMoney(now)]; verdict("1.3 " + order, wrong); }, 90_000);
    it("1.4 receipt request held", async () => { const now = await twoTabs("email", order), g = gate(), hit = gate();
      await now.payer.route(finalizeUrl, async route => { hit.open(); await g.wait; await route.continue(); });
      await press(now.payer); await hit.wait; await press(now.other); const wrong = await member(now.other); g.open();
      wrong.push(...await thanks(now.payer, "payer"), ...await member(now.other)); await next(now.other).click(); wrong.push(...await thanks(now.other, "other"), ...wrongMoney(now)); verdict("1.4 " + order, wrong); }, 90_000);
    it("1.5 1.12 receipt reply cut", async () => { const now = await twoTabs("email", order); now.shop.side.loseFinalize = true;
      await press(now.payer); await until(15_000, async () => await tryAgain(now.payer).count() === 1); await press(now.other);
      const wrong = [...await member(now.other), ...wrongMoney(now, { ...ONE, purchases: 0 })];
      await now.payer.bringToFront(); await tryAgain(now.payer).click(); wrong.push(...await thanks(now.payer, "payer"), ...wrongMoney(now)); verdict("1.5 " + order, wrong); }, 90_000);
    it.each(["email", "app_account"] as const)("1.7 1.8 local storage blocked %s", async identity => { const now = await twoTabs(identity, order, false, { script: NOSTORE });
      await paid(now); await press(now.other); const wrong = [...await member(now.other), ...wrongMoney(now)]; await next(now.other).click(); wrong.push(...await thanks(now.other, "other"), ...wrongMoney(now)); verdict("1.7 " + identity + order, wrong); }, 90_000);
    it("1.10 other address", async () => { const now = await twoTabs("email", order, false, { script: NOSTORE, secondEmail: "someone@example.com" });
      await paid(now); await press(now.other); verdict("1.10 " + order, [...await thanks(now.other, "other"), ...wrongMoney(now, { charges: 2, subscriptions: 2, attempts: 2, purchases: 2 })]); }, 90_000);
    it.each(["plain", "blocked"])("1.11 decline %s", async kind => { const now = await twoTabs("email", order, false, kind === "blocked" ? { script: NOSTORE } : {}), side = now.shop.side as any, old = side.browser.bind(side); // eslint-disable-line @typescript-eslint/no-explicit-any
      side.browser = (operation: string, secret: string) => { const error = { type: "card_error", code: "card_declined", message: "Declined" }; const intent = [...side.intents.values()].find((one: Fields) => one.client_secret === secret) as Fields;
        if (kind === "blocked") Object.assign(intent, { status: "requires_payment_method", last_payment_error: error }); side.browser = old; return { error }; };
      await press(now.payer); await until(9000, async () => await tryAgain(now.payer).count() === 1); await tryAgain(now.payer).click(); await press(now.payer);
      verdict("1.11 " + kind + order, [...await thanks(now.payer, "payer"), ...wrongMoney(now)]); }, 90_000);
    it.each(["requires_action", "processing", "requires_action old"])("bank or abandoned: %s", async kind => { const now = await twoTabs("email", order), state = kind.split(" ")[0]!, h = holdConfirm(now, "before", state);
      await press(now.payer); await h.hit.wait;
      if (kind.includes("old")) sql.prepare("UPDATE leadgen_dyn_pay_attempts SET updated_at = datetime('now','-1 hour')").run();
      await press(now.other);
      const wrong = kind.includes("old") ? await thanks(now.other, "other") : await has(now.other, PROGRESS) ? [] : ["no progress"];
      h.hold.open(); await wait(2500); const said = (await words(now.payer)).slice(0, 200);
      verdict("bank " + kind + order + " payer says " + said, [...wrong, ...wrongMoney(now)]); }, 90_000);
    it.each(["no cookie", "old version", "decline in the other tab"])("%s", async kind => { const now = await twoTabs("email", order), wrong: string[] = [];
      if (kind === "no cookie") { await now.payer.context().clearCookies(); await paid(now); }
      else if (kind === "old version") { now.shop.side.loseFinalize = true; await press(now.payer); await until(15_000, async () => await tryAgain(now.payer).count() === 1);
        sql.prepare("UPDATE leadgen_dyn_pay_attempts SET result_json = json_remove(result_json,'$.visitor')").run(); await tryAgain(now.payer).click(); wrong.push(...await thanks(now.payer, "payer"), ...wrongMoney(now)); }
      else { await declined(now); await paid(now); }
      verdict(kind + order, wrong); }, 90_000);

    // Our server has answered; the tab gets the reply only when the gate opens.
    async function holdIntent(tab: Page) { const hit = gate(); await tab.exposeFunction("__hit", () => hit.open());
      await tab.evaluate(() => { const win = globalThis as any, real = win.fetch; let first = true; // eslint-disable-line @typescript-eslint/no-explicit-any
        win.fetch = async (...a: any[]) => { const mine = first && String(a[0]?.url ?? a[0]).includes("/pay/stripe/intent"); if (mine) first = false; // eslint-disable-line @typescript-eslint/no-explicit-any
          const reply = await real(...a); if (mine) { win.__hit(); await new Promise(done => { win.__go = done; }); } return reply; }; });
      return { hit, g: { open: () => tab.evaluate(() => (globalThis as any).__go()) } }; } // eslint-disable-line @typescript-eslint/no-explicit-any
    const REPLACED = "This checkout attempt was replaced. Please try again.";
    async function replaced(tab: Page) { return await has(tab, REPLACED) && await tryAgain(tab).count() === 1 ? [] : ["dead: " + (await words(tab)).slice(0, 200)]; }
    const older = (time: string) => sql.prepare("UPDATE leadgen_dyn_pay_attempts SET updated_at = datetime('now',?)").run(time);
    it("R1a at once", async () => { const now = await twoTabs("email", order), h = await holdIntent(now.payer);
      await press(now.payer); await h.hit.wait; await press(now.other); const wrong = await has(now.other, PROGRESS) && await tryAgain(now.other).count() === 1 ? [] : ["no progress line: " + (await words(now.other)).slice(0, 200)];
      await h.g.open(); wrong.push(...await thanks(now.payer, "payer"), ...wrongMoney(now)); verdict("R1a " + order, wrong); }, 90_000);
    it("R1a 1c after 25 seconds", async () => { const now = await twoTabs("email", order), h = await holdIntent(now.payer);
      await press(now.payer); await h.hit.wait; await wait(25_000); await press(now.other); const wrong = await thanks(now.other, "other");
      await h.g.open(); await now.payer.bringToFront(); wrong.push(...await replaced(now.payer), ...wrongMoney(now)); verdict("R1c " + order, wrong); }, 90_000);
    it.each(["unnamed", "named old"])("R1b paid between reading and closing: %s", async kind => { const now = await twoTabs("email", order), side = now.shop.side as any; // eslint-disable-line @typescript-eslint/no-explicit-any
      const h = kind === "unnamed" ? await holdIntent(now.payer) : undefined, c = h ? undefined : holdConfirm(now, "before");
      await press(now.payer); await (h ?? c!).hit.wait; older(h ? "-30 seconds" : "-1 hour"); late = intent => side.pay(intent, "card");
      await press(now.other); const wrong = await has(now.other, PROGRESS) ? [] : ["no progress: " + (await words(now.other)).slice(0, 200)];
      await h?.g.open(); c?.hold.open(); wrong.push(...await thanks(now.payer, "payer"), ...wrongMoney(now)); verdict("R1b " + kind + order, wrong); }, 90_000);
    it("R1c revised total", async () => { const now = await twoTabs("email", order), side = now.shop.side as any; side.plans[0].atCard = 1399; // eslint-disable-line @typescript-eslint/no-explicit-any
      const revised = (tab: Page) => until(9000, async () => /13\.99/.test(await pay(tab).innerText({ timeout: 200 })));
      await press(now.payer); const wrong = await revised(now.payer) ? [] : ["payer sees no new total"]; older("-30 seconds");
      await press(now.other); if (!await revised(now.other)) wrong.push("other sees no new total"); older("-30 seconds");
      await press(now.payer); wrong.push(...await replaced(now.payer)); if (side.charges.length) wrong.push("charged");
      if (await tryAgain(now.payer).count()) { await tryAgain(now.payer).click(); await press(now.payer); wrong.push(...await thanks(now.payer, "payer")); }
      if (side.charges.length !== 1 || now.purchases.length !== 1) wrong.push("not one"); verdict("R1c revised " + order, wrong); }, 90_000);
    it("R1c reloaded", async () => { const now = await twoTabs("email", order), c = holdConfirm(now, "before");
      await press(now.payer); await c.hit.wait; older("-1 hour"); await now.payer.goto("about:blank"); await press(now.other); const wrong = await thanks(now.other, "other");
      const key = await now.other.evaluate(() => Object.keys((globalThis as any).localStorage).join()); // eslint-disable-line @typescript-eslint/no-explicit-any
      await now.payer.goto(now.shop.address); await wait(4000); verdict("R1c reloaded " + order + " " + key + " payer says " + (await words(now.payer)).slice(0, 200), [...wrong, ...wrongMoney(now)]); }, 90_000);
    it("R2 another plan after the message", async () => { const now = await twoTabs("email", order, false, { two: true }), g = gate(), hit = gate();
      await now.payer.route(finalizeUrl, async route => { hit.open(); await g.wait; await route.continue(); });
      await press(now.payer); await hit.wait; await press(now.other); const wrong = await member(now.other); g.open(); wrong.push(...await thanks(now.payer, "payer"));
      await now.other.bringToFront(); await now.other.locator("[data-l9-plan]").filter({ hasText: "Twelve weeks", visible: true }).first().click(); await wait(2500);
      const there = await pay(now.other).count(); if (!there) wrong.push("SET-UP no Pay after another plan"); else { await pay(now.other).click(); await wait(4000); }
      verdict("R2 " + order + " other says " + (await words(now.other)).slice(0, 200), [...wrong, ...wrongMoney(now)]); }, 90_000);
    it("R3 a lock never given back", async () => { const now = await twoTabs("email", order, false, { script:
      "{const l=navigator.locks,r=l.request.bind(l);l.request=(k,...a)=>{r(k,()=>new Promise(()=>{}));return r(k,...a)}}" });
      await press(now.payer); verdict("R3 " + order, [...await thanks(now.payer, "payer"), ...wrongMoney(now)]); }, 90_000);
    it.each(["no matching Checkout", "payer first", "other first", "together"])("R4 T68.2 %s", async kind => { const now = await twoTabs("email", order), none = kind.startsWith("no "), g = gate(), o = gate(), hit = gate(), seen = gate();
      await now.payer.route(finalizeUrl, async route => { hit.open(); await g.wait; await route.continue(); });
      await now.other.route(finalizeUrl, async route => { seen.open(); await o.wait; await route.continue(); });
      await press(now.payer); await hit.wait;
      if (none) await now.payer.evaluate(() => { const l = (globalThis as any).localStorage; for (const k of Object.keys(l)) if (k.startsWith("lg-dyn-finalize")) { const e = JSON.parse(l.getItem(k)); e.attempt.section = 0; e.attempt.checkoutSource = "gone"; l.setItem(k, JSON.stringify(e)); } }); // eslint-disable-line @typescript-eslint/no-explicit-any
      now.other.on("response", async reply => { if (finalizeUrl.test(reply.url())) console.error("R4 reply", kind, reply.status(), await reply.text().catch(e => String(e))); });
      now.other.on("requestfailed", request => { if (finalizeUrl.test(request.url())) console.error("R4 failed", kind, request.failure()?.errorText); });
      await now.other.goto("about:blank"); await now.other.goto(now.shop.address); await seen.wait;
      const bought = () => until(5000, async () => now.purchases.length > 0);
      if (kind === "together") { g.open(); o.open(); } else if (kind === "payer first") { g.open(); await bought(); o.open(); } else { o.open(); await bought(); g.open(); }
      const wrong = await thanks(now.payer, "payer"); await wait(1000);
      verdict("R4 " + kind + order + " other says " + (await words(now.other)).slice(0, 120), [...wrong, ...wrongMoney(now)]); }, 90_000);

    const keys = (tab: Page) => tab.evaluate(() => Object.keys((globalThis as any).localStorage).filter(k => k.startsWith("lg-dyn-finalize")).map(k => k.slice(-6) + "=" + (globalThis as any).localStorage.getItem(k).slice(0, 18)).join()); // eslint-disable-line @typescript-eslint/no-explicit-any
    /** Nothing that pays or leads to paying, now and while the page goes on to its Checkout. */
    async function clean(tab: Page, name: string) { const wrong: string[] = [], end = Date.now() + 5000;
      while (Date.now() < end) { const said = await words(tab); if (await pay(tab).count()) wrong.push(name + " sees Pay"); if (await tryAgain(tab).count()) wrong.push(name + " sees Try again");
        if (said.includes(REPLACED)) wrong.push(name + " reads replaced"); if (wrong.length) break; await wait(100); }
      return wrong.length ? [...wrong, "it says " + (await words(tab)).slice(0, 200)] : []; }
    describe.each(["B", "A"] as const)("T68S1 reload of %s", which => {
      it.each(["", "ko_sid gone after", "ko_sid gone before B pays", "at the bank's address"])("paid %s", async kind => { const now = await twoTabs("email", order), c = holdConfirm(now, "before", "requires_action");
        await press(now.payer); await c.hit.wait; older("-3 minutes"); const drop = () => now.payer.context().clearCookies({ name: "ko_sid" });
        const intent = [...(now.shop.side as any).intents.values()][0]; // eslint-disable-line @typescript-eslint/no-explicit-any
        // The proof's cookie is Secure, and this stand-in site isn't: the token stands in for it, as the browser would send it.
        const proofs: Record<string, string> = await now.payer.evaluate(() => Object.fromEntries(Object.entries({ ...(globalThis as any).sessionStorage }).filter(([k]) => k.startsWith("lg_dyn_ft_")).map(([k, v]) => [k.slice(10), v as string]))); // eslint-disable-line @typescript-eslint/no-explicit-any
        if (which === "B") await now.other.route(finalizeUrl, async route => { const body = route.request().postDataJSON(); await route.continue({ postData: JSON.stringify({ finalize_token: proofs[body.attempt_id], ...body }) }); });
        await now.payer.goto("about:blank"); if (kind.includes("before")) await drop();
        await press(now.other); const wrong = await thanks(now.other, "B"); if (kind.includes("after")) await drop();
        const tab = which === "B" ? now.other : now.payer, before = await keys(now.other); await tab.bringToFront();
        const url = new URL(now.shop.address); if (kind.includes("bank")) { url.searchParams.set("lg_pay_return", "1"); url.searchParams.set("payment_intent", intent.id); url.searchParams.set("payment_intent_client_secret", intent.client_secret); }
        tab.on("response", async reply => { if (finalizeUrl.test(reply.url())) console.error("T68S1 REPLY", which, kind, reply.status(), await reply.text().catch(e => String(e)), (await reply.request().allHeaders()).cookie?.replace(/=[^;]*/g, "")); });
        if (which === "B" && !kind.includes("bank")) await tab.reload(); else await tab.goto(url.href);
        wrong.push(...await clean(tab, which)); const stood = (await words(tab)).slice(0, 80), after = await keys(tab);
        await tab.reload(); wrong.push(...await clean(tab, which + " again"));
        verdict(`T68S1 ${which} ${kind} ${order} | keys ${before} -> ${after} | stands at ${stood}`, [...wrong, ...wrongMoney(now)]); }, 90_000);
    });
    it("T68S1 nobody paid", async () => { const now = await twoTabs("email", order), side = now.shop.side as any, c = holdConfirm(now, "before", "requires_action"); // eslint-disable-line @typescript-eslint/no-explicit-any
      await press(now.payer); await c.hit.wait; older("-3 minutes"); await now.payer.goto("about:blank"); c.off(); const old = side.browser.bind(side);
      side.browser = (_: string, secret: string) => { const error = { type: "card_error", code: "card_declined", message: "Declined" }; const intent = [...side.intents.values()].find((one: Fields) => one.client_secret === secret) as Fields;
        Object.assign(intent, { status: "requires_payment_method", last_payment_error: error }); side.browser = old; return { error }; };
      await press(now.other); const wrong = await until(9000, async () => await tryAgain(now.other).count() === 1) ? [] : ["SET-UP B isn't declined"];
      await now.payer.bringToFront(); await now.payer.goto(now.shop.address); wrong.push(...await replaced(now.payer));
      await tryAgain(now.payer).click(); await until(9000, async () => await pay(now.payer).isEnabled()); await wait(500); await press(now.payer);
      verdict("T68S1 nobody paid " + order, [...wrong, ...await thanks(now.payer, "payer"), ...wrongMoney(now)]); }, 90_000);
    const FUNDING = "{let real;Object.defineProperty(window,'Stripe',{configurable:true,set(v){real=v},get(){return real&&(k=>{const s=real(k);s.createPaymentMethod=async()=>({paymentMethod:{id:'pm_fixture',type:'card',card:{funding:window.__funding||'credit'}}});return s})}})}";
    const wallet = (tab: Page) => tab.locator("[data-stand-in-wallet]").filter({ visible: true });
    it.each(["card then wallet", "second funding", "card then wallet, storage blocked"])("T68S2 %s", async kind => { const now = await twoTabs("email", order, false, { wallet: true, script: FUNDING + (kind.includes("blocked") ? ";" + NOSTORE : "") }), side = now.shop.side as any; // eslint-disable-line @typescript-eslint/no-explicit-any
      side.plans[0].atCard = 1399; const tab = now.payer; await tab.bringToFront();
      if (kind.startsWith("card")) await pay(tab).click(); else await wallet(tab).click();
      const wrong = await until(9000, async () => /13\.99/.test(await pay(tab).innerText({ timeout: 200 }))) ? [] : ["SET-UP no new total"];
      await tab.evaluate(() => { (globalThis as any).__funding = "debit"; }); await until(5000, async () => await wallet(tab).count() === 1); await wait(300); // eslint-disable-line @typescript-eslint/no-explicit-any
      await wallet(tab).click(); wrong.push(...await thanks(tab, "the tab"));
      if (side.charges.length !== 1 || side.charges[0].cents !== 1399 || now.purchases.length !== 1) wrong.push("not one");
      verdict("T68S2 " + kind + " " + order, wrong); }, 90_000);
    it("T68S2 redraw while the reply travels", async () => { const now = await twoTabs("email", order, false, { script:
      "window.addEventListener('lg-dyn-payment-ready',e=>{const p=e.detail.payment,m=p.mount;p.mount=(...a)=>{window.__again=()=>m(...a);return m(...a)}})" }), tab = now.payer, h = await holdIntent(tab);
      await press(tab); await h.hit.wait; await tab.evaluate(() => (globalThis as any).__again()); // eslint-disable-line @typescript-eslint/no-explicit-any
      const wrong = await until(9000, async () => await pay(tab).isEnabled()) ? [] : ["SET-UP no new form"]; await h.g.open(); await wait(500);
      await press(tab); verdict("T68S2 redraw " + order, [...wrong, ...await thanks(tab, "the tab"), ...wrongMoney(now)]); }, 90_000);
  });
});
