// Batch T17: whoever paid at the bank gets the purchase finished, also in a browser that remembers nothing, and never pays
// twice. Judged only by what the buyer sees from the return on, by the server's answers, and by what the stand-in card
// company was asked for; see helpers/t17-new-browser.ts. The return address is taken as the page gives it to the card company.
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { hasBrowser } from "./helpers/t07-checkout";
import { BUYERS, CLAIM, closeBrowsers, GO, openShop, OTHER, PAID, PLAN, THANKS, type Setup, type Shop, type Trouble, type Visit, type Way, type Who } from "./helpers/t17-new-browser";

type InPage = any; // eslint-disable-line @typescript-eslint/no-explicit-any
declare const sessionStorage: InPage, localStorage: InPage, location: InPage, globalThis: InPage;

const NOTHING = /nothing (was|has been|is|got) charged|(not|n.t)( been| yet)? charged|no (money|payment|charge) (was|has been) (taken|made)/i;
const UNSURE = /could ?n.t|could not|can.t|cannot|unable|not confirmed|still (checking|confirming)|not sure/i;
const REFUSED = /declin|refus|reject|(didn.t|did not|wasn.t|was not|not) (approved?|authori[sz]ed|go through|confirm(ed)?)|payment failed|couldn.t (verify|authenticate|approve)|unable to (verify|authenticate)/i;
const RETRY = /^(try again|retry|check again|try once more)/i;
const PAY = /\b(pay|buy|subscribe|purchase|paypal)\b/i;
const FIRST = BUYERS[0]!, SECOND = BUYERS[1]!;

let shop: Shop;
afterEach(async () => { const last = shop as Shop | undefined; shop = undefined!; await last?.close(); }, 30_000);
afterAll(closeBrowsers, 30_000);

const button = (visit: Visit, name: RegExp | string) => visit.page.getByRole("button", { name }).filter({ visible: true }).first();
const ready = (visit: Visit, name: RegExp | string) => button(visit, name).isEnabled({ timeout: 50 }).catch(() => false);
const thanked = (visit: Visit) => visit.page.getByText(THANKS).isVisible().catch(() => false);
const words = (text = "") => text.replace(/\s+/g, " ").trim();
const now = (visit: Visit) => words(visit.seen.at(-1)?.text);
async function until(visit: Visit, ms: number, what: () => Promise<boolean>) {
  const from = Date.now();
  while (Date.now() - from < ms) { if (await what()) return Date.now() - from; await visit.page.waitForTimeout(50); }
  return undefined;
}

/** From wherever the funnel stands to the bank's page, as a buyer goes: types the email, picks the plan, presses Pay. */
async function pay(visit: Visit, email: string, options: { exit?: boolean; plan?: string } = {}) {
  let claimed = !options.exit;
  const plan = options.plan ?? PLAN;
  const there = await until(visit, 25_000, async () => {
    const field = visit.page.locator("input[type=email]:visible").first();
    if (await field.isVisible().catch(() => false) && !(await field.inputValue().catch(() => "-"))) await field.fill(email).catch(() => {});
    if (await ready(visit, GO)) { await button(visit, GO).click({ timeout: 1000 }).catch(() => {}); return false; }
    if (!await ready(visit, PAY)) return false;
    if (!claimed) { claimed = true; await claimDiscount(visit); return false; }
    return true;
  });
  if (there === undefined) throw new Error("SET-UP: no way to the pay button; the page says: " + now(visit).slice(0, 600) + " | " + visit.errors.join("; ") + " | " + shop.side.unknown.join(", ")
    + " | " + visit.replies.filter(one => one.status >= 400).map(one => one.path + " " + one.status + " " + one.body.slice(0, 200)).join("; "));
  await visit.page.getByText(plan, { exact: true }).filter({ visible: true }).first().click();
  if (plan === PLAN) await expect.poll(() => now(visit), { timeout: 5000 }).toContain("$24.99");
  await visit.page.waitForTimeout(300);
  await button(visit, await ready(visit, /^paypal$/i) ? /^paypal$/i : PAY).click();
  await visit.page.waitForURL(/bank\.example\.com/, { timeout: 15_000 });
  return new URL(visit.page.url()).searchParams.get("id")!;
}
/** The visitor wants to leave, and takes the lower price that is offered. */
async function claimDiscount(visit: Visit) {
  await visit.page.waitForTimeout(500);
  const before = now(visit);
  await visit.page.evaluate(() => globalThis.history.back());
  await button(visit, CLAIM).click().catch(error => { throw new Error(`SET-UP: no exit discount; before "${before.slice(0, 200)}", after "${now(visit).slice(0, 200)}" ${String(error).slice(0, 80)}`); });
}

/** A buyer stands at the bank and says yes or no there: the address the card company then sends the browser to. */
async function atTheBank(setup: Setup, yes = true) {
  shop = await openShop(setup);
  const visit = await shop.browser(setup.who === "signed in" ? FIRST : undefined);
  await visit.page.goto(shop.address);
  await until(visit, 15_000, () => ready(visit, GO));
  await visit.page.waitForTimeout(300);
  shop.usual = new Set(visit.replies.map(one => one.path));
  const payment = await pay(visit, FIRST.email, setup);
  return { visit, payment, address: shop.side.decide(payment, yes) };
}
interface From { seen: number; replies: number; at: number }
/** Opens an address and gives the point from which everything counts. */
async function back(visit: Visit, address: string): Promise<From> {
  const from = { seen: visit.seen.length, replies: visit.replies.length, at: Date.now() };
  await visit.page.goto(address, { waitUntil: "commit" });
  return from;
}

/** What may never stand there after the money is gone, not even for a moment. */
function neverShown(visit: Visit, from: From) {
  const seen = visit.seen.slice(from.seen), wrong: string[] = [];
  const nothing = seen.find(one => NOTHING.test(one.text));
  if (nothing) wrong.push(`said "${NOTHING.exec(nothing.text)![0]}"`);
  const offered = seen.flatMap(one => one.buttons).find(one => PAY.test(one));
  if (offered) wrong.push(`a button to pay: "${offered}"`);
  return wrong;
}
const money = () => `${shop.side.purchases.length} purchase(s), charges [${shop.side.charges.map(one => one.cents + " " + one.currency).join(", ")}]`;
const oneCharge = () => money() === `1 purchase(s), charges [${PAID} usd]` ? [] : [money()];
/** Answers to the page's own questions that name the price of the purchase; the plan list, which names both plans, isn't one. */
const naming = (visit: Visit, from: From) => visit.replies.slice(from.replies).filter(one => !one.page && /24\.99|\b2499\b/.test(one.body) && !/59\.99|\b5999\b/.test(one.body));

/** Rows 1, 2 and 6: the screen after the purchase in ten seconds, $24.99 in the answer, one purchase, one charge. */
async function finished(visit: Visit, from: From, limit = 10_000) {
  const ms = await until(visit, limit - (Date.now() - from.at), () => thanked(visit));
  const took = Date.now() - from.at;
  await visit.page.waitForTimeout(700);
  const wrong = ms === undefined ? [`no screen after the purchase within ${limit / 1000} s; it says "${now(visit).slice(0, 160)}"`] : await thanked(visit) ? [] : ["the screen after the purchase went away"];
  const named = naming(visit, from);
  if (!named.length) wrong.push("no answer of the server names $24.99" + (visit.replies.slice(from.replies).some(one => !one.page && /24\.99|\b2499\b/.test(one.body)) ? " but for one that names both plans" : ""));
  wrong.push(...neverShown(visit, from), ...oneCharge());
  return { wrong, note: `${ms === undefined ? "not finished" : "finished after " + took + " ms"}; ${money()}; $24.99 named by ${named[0]?.path ?? "nothing"}` };
}

function line(row: string, way: string, wrong: string[], note: string) {
  console.error(`T17 row ${row} | ${way} | ${wrong.length ? "WRONG: " + wrong.join("; ") : "RIGHT"} | ${note}`);
  if (process.env.T17_LOG) for (const one of shop.side.calls.slice(-60)) console.error("   " + one);
  expect(wrong).toEqual([]);
}
const ways: Way[] = ["bank check", "PayPal"], buyers: Who[] = ["signed in", "email only"];
const both = ways.flatMap(way => buyers.map(who => ({ way, who })));
const name = (one: Setup) => `${one.way}, ${one.who}${one.exit ? ", exit discount" : ""}`;
const LONG = 90_000;

describe.runIf(hasBrowser || !!process.env.T17_BROWSER)("T17 back from the bank in a browser that remembers nothing", () => {
  // Not a row: the same browser with its memory finishes on every version. Red here means that the set-up is wrong.
  it.each([...both, { way: "bank check", who: "email only", exit: true } as Setup])("set-up: $way, $who, exit discount $exit, same browser", async setup => {
    const { visit, address } = await atTheBank(setup);
    const { wrong, note } = await finished(visit, await back(visit, address));
    line("0 (set-up)", name(setup), wrong, note);
  }, LONG);

  it.each([...both, { way: "bank check", who: "email only", exit: true } as Setup])("row 1: $way, $who, exit discount $exit", async setup => {
    const { address } = await atTheBank(setup);
    const fresh = await shop.browser();
    const { wrong, note } = await finished(fresh, await back(fresh, address));
    line("1", name(setup), wrong, note);
  }, LONG);

  // The sign-in lives in the browser's storage or in a cookie, by site: once it is gone with the storage, once it is kept.
  it.each(both)("row 2: $way, $who, storage cleared", async setup => {
    const { visit, address } = await atTheBank(setup);
    const signedOut = setup.who === "signed in" && setup.way === "bank check";
    const cookies = (await visit.context.cookies(shop.address)).length;
    await visit.page.addInitScript(out => {
      if (out) delete globalThis.__LG_DYN_ACCOUNT__;
      if (location.hostname !== "shop.t17.test" || sessionStorage.getItem("fixture-cleared")) return;
      sessionStorage.clear(); localStorage.clear(); sessionStorage.setItem("fixture-cleared", "1");
    }, signedOut);
    const { wrong, note } = await finished(visit, await back(visit, address));
    line("2", name(setup) + (setup.who === "signed in" ? signedOut ? " (sign-in gone too)" : " (sign-in kept)" : ""), wrong, `${note}; ${cookies} cookie(s) kept`);
  }, LONG);

  it.each(ways)("row 3: %s, the bank said no", async way => {
    const setup: Setup = { way, who: "email only" };
    const { address, payment } = await atTheBank(setup, false);
    const fresh = await shop.browser(), from = await back(fresh, address), wrong: string[] = [];
    const told = () => fresh.seen.slice(from.seen).map(one => REFUSED.exec(one.text)?.[0]).find(Boolean);
    const ms = await until(fresh, 10_000, async () => !!told());
    // For a buyer to read it, it must still stand there a moment later.
    await fresh.page.waitForTimeout(1500);
    if (ms === undefined) wrong.push(`doesn't say that the payment was refused; it says "${now(fresh).slice(0, 160)}"`);
    else if (!REFUSED.test(now(fresh))) wrong.push(`"${told()}" was gone again after a moment`);
    if (shop.side.charges.length) wrong.push("charged although the bank said no");
    let second = "";
    try {
      second = await pay(fresh, FIRST.email);
      const again = await finished(fresh, await back(fresh, shop.side.decide(second, true)));
      wrong.push(...again.wrong);
    } catch (error) { wrong.push("can't go on and pay: " + String(error).slice(0, 400)); }
    line("3", name(setup), wrong, `told "${told() ?? "-"}"; ${money()}; payment ${second === payment ? "used again" : "new"}`);
  }, LONG);

  const troubles: { way: Way; who: Who; kind: Trouble }[] = [
    { way: "bank check", who: "email only", kind: "500 before" }, { way: "PayPal", who: "signed in", kind: "500 after" },
    { way: "PayPal", who: "email only", kind: "silence before" }, { way: "bank check", who: "signed in", kind: "silence after" },
  ];
  /** Row 4 up to the message: back in a new browser, and the finishing request fails once. */
  async function troubled(setup: Setup, kind: Trouble, same = false) {
    const { address, payment, visit } = await atTheBank(setup);
    shop.trouble = { payment, kind };
    const fresh = same ? visit : await shop.browser(), from = await back(fresh, address);
    const ms = await until(fresh, 15_000, () => ready(fresh, RETRY));
    const wrong: string[] = [];
    if (!shop.trouble.met) wrong.push("the page never asked the server to finish");
    if (ms === undefined) wrong.push(`no "Try again" within 15 s; it says "${now(fresh).slice(0, 160)}"`);
    else if (!UNSURE.test(now(fresh))) wrong.push(`doesn't say that it can't confirm yet: "${now(fresh).slice(0, 160)}"`);
    return { fresh, from, wrong, ms, met: shop.trouble.met };
  }
  const tryAgain = async ({ kind, ...setup }: (typeof troubles)[number], same = false) => {
    const { fresh, from, wrong, ms, met } = await troubled(setup, kind, same);
    let note = "";
    if (ms !== undefined) {
      const pressed = { ...from, at: Date.now() };
      await button(fresh, RETRY).dblclick({ delay: 20 });
      const end = await finished(fresh, pressed);
      wrong.push(...end.wrong); note = end.note;
    } else wrong.push(...neverShown(fresh, from), ...oneCharge());
    line(same ? "0 (set-up of row 4, same browser)" : "4", `${name(setup)}, ${kind}`, wrong, `failed: ${met ?? "nothing"}; Try again after ${ms ?? "-"} ms; ${note}`);
  };
  // Only an error: the page has no time limit for a silent server on the version before the build, and no row asks it of the same browser.
  it.each(troubles.filter(one => one.kind.startsWith("500")))("set-up of row 4: $kind, $way, $who, same browser", one => tryAgain(one, true), LONG);
  it.each(troubles)("row 4: $kind, $way, $who", one => tryAgain(one), LONG);
  it.each(troubles)("row 5: $kind, $way, $who, reloaded", async ({ kind, ...setup }) => {
    const { fresh, from, wrong, met } = await troubled(setup, kind);
    const reloaded = Date.now();
    await fresh.page.reload({ waitUntil: "commit" });
    await until(fresh, 15_000, async () => await thanked(fresh) || await ready(fresh, RETRY));
    const took = Date.now() - reloaded;
    await fresh.page.waitForTimeout(700);
    const end = await thanked(fresh) ? "finished" : await ready(fresh, RETRY) ? "Try again" : "";
    if (!end) wrong.push(`after the reload neither finished nor "Try again"; it says "${now(fresh).slice(0, 160)}"`);
    wrong.push(...neverShown(fresh, from), ...oneCharge());
    line("5", `${name(setup)}, ${kind}`, wrong, `failed: ${met ?? "nothing"}; after the reload: ${end || "-"} (${took} ms); ${money()}`);
  }, LONG);

  it.each([{ way: "bank check", who: "signed in" }, { way: "PayPal", who: "email only" }] as Setup[])("row 6: $way, $who, a third browser", async setup => {
    const { address } = await atTheBank(setup);
    const second = await shop.browser(), first = await finished(second, await back(second, address));
    const third = await shop.browser(), { wrong, note } = await finished(third, await back(third, address));
    line("6", name(setup), [...first.wrong.map(one => "second browser: " + one), ...wrong], note);
  }, LONG);

  /** Opens a wrong address in a new browser and compares with a visitor who never bought. */
  async function stranger(address: string) {
    const plain = await shop.browser(), wrong: string[] = [];
    await back(plain, shop.address);
    await until(plain, 10_000, () => ready(plain, GO));
    await plain.page.waitForTimeout(1500);
    const writes = () => shop.side.calls.filter(one => /^(POST|DELETE) api\//.test(one)).length;
    const visit = await shop.browser(), before = writes(), charged = money(), from = await back(visit, address);
    const ms = await until(visit, 10_000, async () => await ready(visit, GO) || await thanked(visit));
    await visit.page.waitForTimeout(2500);
    if (ms === undefined || now(visit) !== now(plain)) wrong.push(`not the first screen of a visitor who never bought: "${now(visit).slice(0, 200)}" instead of "${now(plain).slice(0, 80)}"`);
    if (writes() !== before) wrong.push("the server changed something at the card company");
    if (money() !== charged) wrong.push("money moved: " + money());
    const inner = shop.side as unknown as { subs: Map<string, InPage> };
    const secrets = [...BUYERS.map(one => one.email), ...BUYERS.map(one => one.email.split("@")[0]!), ...shop.side.customers.map(one => String(one.id)),
      ...[...inner.subs.values()].flatMap(sub => [sub.id, sub.intent.client_secret]), PLAN, OTHER, "24.99", "2499", "59.99", "5999", "succeeded", '"paid"', "requires_payment_method", "declined", "refused", '"active"'];
    const count = (text: string, one: string) => text.split(one).length - 1;
    for (const seen of visit.seen.slice(from.seen)) for (const one of secrets) if (seen.text.includes(one) && !plain.seen.some(row => row.text.includes(one))) wrong.push(`the screen shows "${one}"`);
    // Every answer, its headers too. What a visitor who never bought gets from the same address isn't a secret.
    for (const reply of visit.replies.slice(from.replies)) for (const one of secrets) {
      const usual = Math.max(0, ...plain.replies.filter(row => row.path === reply.path).map(row => count(row.headers + row.body, one)));
      const own = count(decodeURIComponent(address), one) && reply.page ? Infinity : usual;
      if (count(reply.headers + reply.body, one) > own) wrong.push(`the answer to ${reply.path} (${reply.status}) holds "${one}"`);
    }
    const asked = visit.replies.slice(from.replies).filter(one => !one.page && /[ps](i|eti)_fixture\d/.test(decodeURIComponent(one.sent)));
    return { wrong: [...new Set(wrong)], asked, note: `first screen after ${ms ?? "-"} ms; answers: ${asked.map(one => `${one.path} ${one.status} ${one.body.slice(0, 160)}`).join(" / ") || "none about a payment"}` };
  }
  /** Two buyers of the same funnel, both back from the bank's page with an address, neither of them back in the funnel. */
  async function two(setup: Setup, secondSays = true) {
    const one = await atTheBank(setup), other = await shop.browser(setup.who === "signed in" ? SECOND : undefined);
    await other.page.goto(shop.address);
    const payment = await pay(other, SECOND.email, { plan: OTHER });
    return { a: new URL(one.address), b: new URL(shop.side.decide(payment, secondSays)) };
  }
  const oneLetter = (from: URL) => {
    const to = new URL(from), secret = to.searchParams.get("payment_intent_client_secret")!;
    to.searchParams.set("payment_intent_client_secret", secret.slice(0, -1) + (secret.endsWith("x") ? "y" : "x"));
    return to;
  };
  it.each(both)("row 7: $way, $who, one letter of the secret changed", async setup => {
    const { a, b } = await two(setup, false);
    const paid = await stranger(oneLetter(a).href);
    // The other buyer's bank said no. Nobody may read from the answer which of the two payments went through.
    const no = oneLetter(b); no.searchParams.set("redirect_status", "succeeded");
    const refused = await stranger(no.href);
    const plain = (rows: { path: string; status: number; body: string }[]) => JSON.stringify([...new Set(rows.map(one => `${one.path} ${one.status} ${one.body.replace(/[\w-]{16,}|[ps](i|eti)_fixture\d+|\d{6,}/g, "#")}`))]);
    const wrong = [...paid.wrong, ...refused.wrong.map(one => "refused payment: " + one)];
    if (plain(paid.asked) !== plain(refused.asked)) wrong.push(`the answer tells a paid payment from a refused one: ${plain(paid.asked).slice(0, 200)} / ${plain(refused.asked).slice(0, 200)}`);
    line("7", name(setup) + ", one letter of the secret changed", wrong, paid.note);
  }, LONG);
  it.each(both)("row 7: $way, $who, A's payment id with the rest of B", async setup => {
    const { a, b } = await two(setup);
    b.searchParams.set("payment_intent", a.searchParams.get("payment_intent")!);
    const { wrong, note } = await stranger(b.href);
    line("7", name(setup) + ", A's payment id, all the rest of B", wrong, note);
  }, LONG);
  it.each([both[0]!, both[3]!])("row 7: $way, $who, A's payment id and secret with the page's own part of B", async setup => {
    const { a, b } = await two(setup);
    const mine = (url: URL) => { const own = new URL(url); for (const key of ["payment_intent", "payment_intent_client_secret", "redirect_status"]) own.searchParams.delete(key); return own.href; };
    // Where the page gives every buyer the same address, this IS buyer A's own address, and row 1 asks that it finishes.
    if (mine(a) === mine(b)) return console.error(`T17 row 7 | ${name(setup)}, A's id and secret, the page's part of B | CAN'T BE SHOWN: the page's own part is the same for A and B | ${mine(a)}`);
    for (const key of ["payment_intent", "payment_intent_client_secret"]) b.searchParams.set(key, a.searchParams.get(key)!);
    const { wrong, note } = await stranger(b.href);
    line("7", name(setup) + ", A's id and secret, the page's part of B", wrong, note);
  }, LONG);
  it.each([["the payment's id alone", both[1]!], ["the payment's id alone", both[2]!], ["the address cut in the secret", both[1]!], ["the address cut in the secret", both[2]!]] as const)("row 7: %s, $way", async (how, setup) => {
    const { a } = await two(setup), id = a.searchParams.get("payment_intent")!, secret = a.searchParams.get("payment_intent_client_secret")!;
    const address = how === "the payment's id alone" ? `${a.origin}${a.pathname}?payment_intent=${id}` : a.href.slice(0, a.href.indexOf(secret) + secret.length - 4);
    const { wrong, note } = await stranger(address);
    line("7", `${name(setup)}, ${how}`, wrong, note);
  }, LONG);
});
