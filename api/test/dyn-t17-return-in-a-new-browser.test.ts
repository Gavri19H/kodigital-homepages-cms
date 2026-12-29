// Batch T17: whoever paid at the bank gets the purchase finished, also in a browser that remembers nothing, and never pays
// twice. Judged only by what the buyer sees from the return on, by the server's answers, and by what the stand-in card
// company was asked for; see helpers/t17-new-browser.ts. The return address is taken as the page gives it to the card company.
import { exactWait } from "./helpers/page-ready";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { hasBrowser } from "./helpers/t07-checkout";
import { createHash } from "node:crypto";
import { request } from "node:http";
import { BUYERS, CLAIM, closeBrowsers, END, GO, NEXT, openShop, OTHER, PAID, PLAN, SECOND as SECOND_PLAN, THANKS, type Setup, type Shop, type Trouble, type Visit, type Way, type Who } from "./helpers/t17-new-browser";

type InPage = any; // eslint-disable-line @typescript-eslint/no-explicit-any
declare const sessionStorage: InPage, localStorage: InPage, location: InPage, globalThis: InPage;

const NOTHING = /nothing (was|has been|is|got) charged|(not|n.t)( been| yet)? charged|no (money|payment|charge) (was|has been) (taken|made)/i;
// 1cff662315 (T438) requires a possible-charge warning before a retry.
const UNSURE = "Your card may have been charged. Retry to confirm your payment.";
const REFUSED = /declin|refus|reject|(didn.t|did not|wasn.t|was not|not) (approved?|authori[sz]ed|go through|confirm(ed)?)|payment failed|couldn.t (verify|authenticate|approve)|unable to (verify|authenticate)/i;
const RETRY = /^(try again|retry|check again|try once more)/i;
const PAY = /\b(pay|buy|subscribe|purchase|paypal)\b/i;
const FIRST = BUYERS[0]!, SECOND = BUYERS[1]!;

const hash = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 12);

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
  await visit.page.goto(setup.test ? shop.testAddress : shop.address);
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
    await exactWait(fresh.page, 1500);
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
    // The words are read once per painted picture: the picture with the button must have come in.
    await fresh.page.waitForTimeout(150);
    if (!shop.trouble.met) wrong.push("the page never asked the server to finish");
    if (ms === undefined) wrong.push(`no "Try again" within 15 s; it says "${now(fresh).slice(0, 160)}"`);
    else if (!now(fresh).includes(UNSURE)) wrong.push(`doesn't say that it can't confirm yet: "${now(fresh).slice(0, 160)}"`);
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
    // A price in cents stands alone: inside an id or a signed part the same four digits come by chance.
    const count = (text: string, one: string) => text.split(/^\d+$/.test(one) ? new RegExp(`(?<![\\w-])${one}(?![\\w-])`) : one).length - 1;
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

  /** The tellings of the purchase that partner one got. */
  const told = () => shop.side.partners.filter(one => one.body.includes('"moment":"purchase"'));
  // "You already have an active membership." is a sentence the shop had before.
  const STANDS = /\bactive membership\b|\b(payment|purchase|order|plan)\b.{0,40}\b(received|went through|gone through|confirmed|successful|complete[d]?|active|on its way|is yours|stands)\b/i;
  it.each(["another offer", "no paywall"] as const)("row 1a: the new browser gets a version with %s", async other => {
    const setup: Setup = { way: "bank check", who: "email only", other, partners: true };
    const { address } = await atTheBank(setup);
    shop.versionB();
    // The set-up holds only if an ordinary visitor really gets the other version now.
    const plain = await shop.browser();
    await plain.page.goto(shop.address);
    await until(plain, 10_000, () => ready(plain, GO));
    await plain.page.locator("input[type=email]:visible").first().fill("visitor@example.com");
    await button(plain, GO).click();
    const b = await until(plain, 10_000, async () => now(plain).includes(other === "another offer" ? SECOND_PLAN : "Nothing is sold here."));
    if (b === undefined) throw new Error("SET-UP: an ordinary visitor doesn't get version B: " + now(plain).slice(0, 300));
    shop.side.partners.length = 0;
    const fresh = await shop.browser(), from = await back(fresh, address), wrong: string[] = [];
    // The other version has a screen of its own after its paywall; without a paywall no screen is "after the purchase".
    const after = async () => await thanked(fresh) || other === "another offer" && now(fresh).includes(END);
    const ms = await until(fresh, 10_000, async () => await after() || STANDS.test(now(fresh)));
    await exactWait(fresh.page, 2500);
    if (ms === undefined) wrong.push(`never told that the purchase stands; it says "${now(fresh).slice(0, 160)}"`);
    else if (!await after() && !STANDS.test(now(fresh))) wrong.push("the word that the purchase stands went away");
    wrong.push(...neverShown(fresh, from), ...oneCharge());
    if (told().length !== 1) wrong.push(`purchase told ${told().length} times`);
    line("1a", `${name(setup)}, version with ${other}`, wrong, `it says "${now(fresh).slice(0, 120)}"; ${money()}; told ${told().length}`);
  }, LONG);

  /** The text and whatever is packed in it: percent signs and signed or packed parts are opened, so that nothing hides there. */
  const opened = (text: string) => {
    let all = text;
    for (let i = 0; i < 3; i++) { try { all += "\n" + decodeURIComponent(all.split("\n").at(-1)!.replace(/%(?![0-9a-f]{2})/gi, "%25")); } catch { break; } }
    for (const part of text.match(/[\w-]{24,}/g) ?? []) all += "\n" + Buffer.from(part, "base64url").toString("latin1");
    return all;
  };
  /** Everything that left after the return, but for the page's own first load, its request for the attempt and the finishing requests. */
  function carried(visit: Visit, from: number, secrets: string[], lines: string[]) {
    const wrong: string[] = [];
    const look = (where: string, text: string) => { for (const one of secrets) if (new RegExp(one + "(?!\\d)").test(opened(text))) wrong.push(`${where.replace(/\/lg\/runtime\/\S+/, "the page's script files")} carries ${one}`); };
    visit.asked.slice(from).forEach((one, i) => {
      if (i === 0 && one.from.endsWith("(page)") || shop.aboutMoney.has(one.from) || one.from === "GET /lg/attempt") return;
      const event = one.from === "POST /lg/dyn/events" ? " " + (/"moment":"(\w+)"/.exec(one.body)?.[1] ?? "") : "";
      look(one.from + event + ", address", one.url); look(one.from + event + ", body", one.body);
      // The page's own script files are asked before a script can clean the address, and only from our own server: not counted.
      if (!one.from.startsWith("GET /lg/runtime/")) look(one.from + event + ", Referer", one.referer);
      // Another origin sees at most the site's name.
      if (one.from.startsWith("page to ") && one.referer && one.referer !== new URL(shop.address).origin + "/") wrong.push(`${one.from} sees more than the site's name: ${one.referer}`);
    });
    for (const one of visit.replies.filter(row => row.path === "GET /lg/attempt")) look("the answer to GET /lg/attempt", one.body);
    for (const one of shop.side.partners) look(`partner ${new URL(one.url).hostname}`, one.url + "\n" + one.referer + "\n" + one.body);
    for (const one of lines) look("a log line", one);
    for (const [table, row] of shop.holding(secrets)) if (!/pay/.test(table)) look("the table " + table, row);
    return [...new Set(wrong)];
  }
  // Once in the same browser, where the purchase is finished on every version, so that the events and the later step are seen.
  // The purchase's own id isn't asked for: it is the purchase event's event_id for every purchase, as before.
  it.each(["a new browser", "the same browser"] as const)("row 1b: %s, the payment's id and secret", async where => {
    const setup: Setup = { way: "bank check", who: "email only", partners: true, pixels: true };
    const { visit: old, address, payment } = await atTheBank(setup);
    const visit = where === "a new browser" ? await shop.browser() : old, from = visit.asked.length;
    shop.side.partners.length = 0; visit.replies.length = 0;
    // Our log lines: the server's (it runs in this process) and the page's own.
    const lines: string[] = [], write = (...words: unknown[]) => { lines.push(words.map(one => one instanceof Error ? String(one.stack) : typeof one === "string" ? one : JSON.stringify(one)).join(" ")); };
    for (const way of ["log", "info", "warn", "error", "debug"] as const) vi.spyOn(console, way).mockImplementation(write);
    visit.page.on("console", one => write("page:", one.text()));
    await back(visit, address);
    const done = await until(visit, 10_000, () => thanked(visit)), wrong: string[] = [];
    if (done === undefined) wrong.push("not finished, so nothing after the purchase could be looked at");
    else { await visit.page.waitForTimeout(500); await button(visit, NEXT).click(); await until(visit, 5000, async () => shop.side.partners.some(one => one.url.includes("partner-two"))); }
    await visit.page.waitForTimeout(1500);
    vi.mocked(console.error).mockRestore();
    if (done !== undefined && !shop.side.partners.some(one => one.url.includes("partner-two"))) throw new Error("SET-UP: the later step asked no partner");
    const away = visit.asked.slice(from).filter(one => one.from.startsWith("page to ")), named = away.filter(one => one.referer);
    // 5c1603a4f2 (T451) suppresses even the origin on a page carrying a bank secret.
    if (done !== undefined && !away.length) throw new Error("SET-UP: no request to another origin");
    const page = visit.replies.find(one => one.page);
    expect(page && new Headers(JSON.parse(page.headers)).get("referrer-policy")).toBe("no-referrer");
    expect(named.map(one => one.from), "no Referer on a bank return").toEqual([]);
    const secret = new URL(address).searchParams.get("payment_intent_client_secret")!;
    wrong.push(...carried(visit, from, [payment, secret, secret.slice(secret.indexOf("_secret_"))], lines));
    line("1b", `${name(setup)}, ${where}, the payment's id and secret`, wrong, `${visit.asked.length - from} requests of the page, ${shop.side.partners.length} to partners, ${lines.length} log lines looked at; ${away.length} to other origins, which see ${[...new Set(named.map(one => one.referer.replace(/:\d+/, "")))].join(", ")}`);
  }, LONG);

  const marks = () => shop.side.partners.filter(one => one.url.includes("partner-one")).map(one => `${/"moment":"(\w+)"/.exec(one.body)?.[1]} ${/"test":(\w+)/.exec(one.body)?.[1]}`);
  it.each([["a test purchase", "a new browser"], ["a test purchase", "the same browser"], ["a real purchase", "a tab with an old test mark"]] as const)("row 1c: %s, %s", async (what, where) => {
    const test = what === "a test purchase", setup: Setup = { way: "bank check", who: "email only", partners: true, test };
    const { visit: old, address, payment } = await atTheBank(setup);
    const visit = where === "the same browser" ? old : await shop.browser(), wrong: string[] = [];
    if (!test) {
      shop.side.partners.length = 0;
      await visit.page.goto(shop.testAddress);
      await until(visit, 10_000, () => ready(visit, GO));
      if (await until(visit, 5000, async () => marks().some(one => one.endsWith(" true"))) === undefined) throw new Error("SET-UP: the tab has no test mark");
      await visit.page.waitForTimeout(500);
    }
    shop.side.partners.length = 0;
    await back(visit, address);
    if (await until(visit, 10_000, () => thanked(visit)) === undefined) wrong.push("not finished");
    await visit.page.waitForTimeout(1500);
    const first = marks();
    await visit.page.reload();
    await visit.page.waitForTimeout(2500);
    const after = marks().slice(first.length);
    if (!first.some(one => one.startsWith("purchase"))) wrong.push("no purchase event");
    if (!after.length) wrong.push("no event after the reload");
    // What was told before the server had looked at the payment can't know better, and isn't asked: the purchase and all after it.
    const since = first.findIndex(one => one.startsWith("purchase"));
    const bad = [...first.slice(since < 0 ? first.length : since).filter(one => !one.endsWith(" " + test)), ...after.filter(one => !one.endsWith(" " + test)).map(one => "after the reload: " + one)];
    if (bad.length) wrong.push(`${test ? "without the" : "with a"} test mark: ${[...new Set(bad)].join(", ")}`);
    const kept = shop.holding([String(shop.side.owner(payment)!.id)]).filter(([table]) => /pay/.test(table)).map(([, row]) => /"test":(\d)/.exec(row)?.[1]);
    if (kept.some(one => one !== (test ? "1" : "0"))) wrong.push("the shop's own record has test " + kept.join(", "));
    line("1c", `${what}, ${where}`, wrong, `purchase event: ${first.find(one => one.startsWith("purchase")) ?? "none"}; ${first.length} events before and ${after.length} after the reload; own record test ${kept.join(", ") || "-"}`);
  }, LONG);

  // Every ordinary visitor: what the attempt keeps of twenty ordinary addresses, as recorded at 780741974.
  const page = "http://shop.t17.test/lg/plans";
  const ordinary = ["", "?", "?utm_source=fb&utm_medium=cpc&utm_campaign=winter&utm_content=ad1", "?utm_source=&utm_medium=&fbclid=", "?utm_source", "?utm_source=one&utm_source=two", "?sub1=a&sub1=&sub1=b",
    "?utm_campaign=M%C3%BCnchen%20Gr%C3%B6%C3%9Fe", "?utm_campaign=M\u00fcnchen", "?utm_campaign=100%", "?utm_campaign=50%25%20off&x=%zz", "?utm_campaign=a+b+c&utm_content=a%2Bb", "?utm_source=fb#plans", "#utm_source=fb",
    "?fbclid=" + "IwAR0".repeat(100), "?utm_campaign=" + "long%20".repeat(700), "?utm_source=a;b&utm_medium=c%26d%3De", "?UTM_SOURCE=Fb&utm_Source=x&sub2=%0A%09", "?payment=1&intent=2&status=ok&redirect=no&secret=x&session_id=9&token=t", "/?gclid=1&cpc=0.35&placement=Feed&sub5=%F0%9F%98%80&&=&x"];
  // For each address the mark of all that is kept (the answer and what is packed in its token): as `u`, then as Referer.
  const RECORDED = "f4e1ae693685 fb7c458ff422 017f30758566 fb7c458ff422 d406eb120b0f fb7c458ff422 365454b8379e fb7c458ff422 3a5e9a6a03ce fb7c458ff422 decfc2c07923 fb7c458ff422 c070e35e7d3b fb7c458ff422 d03d5e5bd77d fb7c458ff422 619b1d68b5d8 fb7c458ff422 d88423c1bebf fb7c458ff422 cca1ea77bf8a fb7c458ff422 7f490ec47179 fb7c458ff422 e3e1b7b87c0c fb7c458ff422 d5e5e693ff71 fb7c458ff422 6636be200d37 fb7c458ff422 28df07ae14f0 fb7c458ff422 f47d89ab6c80 fb7c458ff422 423c50541a03 fb7c458ff422 79f57abd64a1 fb7c458ff422 cc0bbe74b421 fb7c458ff422";
  it("row 1d: twenty ordinary addresses, what the attempt keeps", async () => {
    shop = await openShop({ way: "bank check", who: "email only" });
    const plain = await shop.browser();
    await plain.page.goto(shop.address);
    await until(plain, 10_000, () => ready(plain, GO));
    const vid = new URLSearchParams(plain.asked.find(one => one.from === "GET /lg/attempt")!.url.split("?")[1]).get("vid")!, home = new URL(shop.address);
    const ask = (query: string, referer?: string) => new Promise<string>((done, fail) => request({ host: "127.0.0.1", port: home.port, path: "/lg/attempt?" + query, headers: { host: home.host, "user-agent": "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36", ...(referer && { referer }) } }, answer => {
      let body = ""; answer.on("data", chunk => { body += chunk; }).on("end", () => done(answer.statusCode + " " + body));
    }).on("error", fail).end());
    // Numbers that are new for each visit or each shop are taken out; every other byte stays.
    const kept = (answer: string) => {
      const token = /"signed_config_token":"v2\.([\w-]+)/.exec(answer)?.[1];
      const inside = token ? JSON.parse(Buffer.from(token, "base64url").toString()) as Record<string, unknown> : {};
      return JSON.stringify([answer.replace(/"signed_config_token":"[^"]+"/, ""), inside]).replace(/\b[a-z]+_01[0-9A-Z]{24}/g, "#").replace(/\b01[0-9A-Z]{24}\b/g, "#").replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "#").replace(/\b1[78]\d{8}(\d{3})?\b/g, "#").replaceAll(home.port, "#").replace(/\b[0-9a-f]{32,}\b/g, "#");
    };
    const rows: string[] = [];
    for (const one of ordinary) {
      rows.push(kept(await ask(`vid=${vid}&u=${encodeURIComponent(page + one)}`)), kept(await ask(`vid=${vid}`, page + one)));
    }
    if (process.env.T17_LOG) for (const one of [rows[0], rows[4], rows[5], rows[17]]) console.error("KEPT " + one!.slice(0, 2500));
    const wrong = rows.flatMap((one, i) => hash(one) === RECORDED.split(" ")[i] ? [] : [`${i % 2 ? "Referer" : "u"} ${ordinary[i >> 1]!.slice(0, 40)} keeps ${/"landing_url":"[^"]{0,120}/.exec(one)?.[0]}`]);
    const same = rows.filter((one, i) => i % 2 === 0 && one.includes(`"landing_url":${JSON.stringify(page + ordinary[i >> 1]!)}`)).length;
    line("1d", "twenty ordinary addresses, as u and as Referer", wrong.length ? ["not as recorded: " + wrong.join(" | ")] : [], `${same} of 20 given as u are kept as they are; ${new Set(rows).size} different; ${rows.map(hash).join(" ")}`);
  }, LONG);

  // Without the setting the same three fire once: in the same browser on every version, which proves the set-up.
  it.each([[false, "the same browser"], [false, "a new browser"], [true, "a new browser"]] as const)("row 1g: every visit a test %s, %s", async (testAll, where) => {
    const setup: Setup = { way: "bank check", who: "email only", partners: true, pixels: true, testAll };
    const { visit: old, address } = await atTheBank(setup), visit = where === "a new browser" ? await shop.browser() : old, wrong: string[] = [];
    shop.side.partners.length = 0;
    const from = visit.asked.length;
    await back(visit, address);
    if (await until(visit, 10_000, () => thanked(visit)) === undefined) wrong.push("not finished");
    await visit.page.waitForTimeout(2000);
    const calls = await visit.page.evaluate(() => globalThis.__standInOwn.pixels as string[]);
    const fired = ["fbq", "gtag", "axon"].map(one => `${one} ${calls.filter(call => call.startsWith(one) && /purchase/i.test(call)).length}x`);
    const loaded = [...new Set(visit.asked.slice(from).filter(one => one.from.startsWith("page to ") && !/stripe|example/.test(one.from)).map(one => one.from.slice(8)))];
    if (testAll && calls.length) wrong.push("fired: " + calls.join(" ").slice(0, 400));
    if (testAll && loaded.length) wrong.push("loaded: " + loaded.join(", "));
    if (!testAll && (fired.some(one => !one.endsWith(" 1x")) || !loaded.length)) wrong.push("doesn't fire once: " + fired.join(", "));
    if (told().length !== 1) wrong.push(`the server's copy of the purchase left ${told().length} times`);
    const bad = [...new Set(marks().filter(one => !one.endsWith(" " + testAll)))];
    if (bad.length) wrong.push("wrong test mark: " + bad.join(", "));
    line(where === "the same browser" ? "0 (set-up of the pixels)" : "1g", `every visit a test: ${testAll}, ${where}`, wrong, `for the purchase: ${fired.join(", ")}; loaded: ${loaded.join(", ") || "none"}; server's copy: ${marks().find(one => one.startsWith("purchase")) ?? "-"}`);
  }, LONG);

  it("row 1h: finished on a version without a Checkout, later the same browser gets one with a Checkout", async () => {
    const { address } = await atTheBank({ way: "bank check", who: "email only", other: "no paywall", partners: true });
    shop.versionB();
    const fresh = await shop.browser(), wrong: string[] = [];
    await back(fresh, address);
    if (await until(fresh, 10_000, async () => STANDS.test(now(fresh))) === undefined) wrong.push("never told that the purchase stands");
    await fresh.page.waitForTimeout(1500);
    shop.versionA();
    const from = await back(fresh, shop.address);
    await until(fresh, 8000, async () => {
      const field = fresh.page.locator("input[type=email]:visible").first();
      if (await field.isVisible().catch(() => false) && !(await field.inputValue().catch(() => "-"))) await field.fill(FIRST.email).catch(() => {});
      if (await ready(fresh, GO)) await button(fresh, GO).click({ timeout: 1000 }).catch(() => {});
      return await ready(fresh, PAY) || await thanked(fresh);
    });
    await fresh.page.waitForTimeout(1500);
    wrong.push(...neverShown(fresh, from), ...oneCharge());
    if (fresh.seen.slice(from.seen).some(one => one.text.includes("Test card"))) wrong.push("a payment form");
    if (now(fresh).includes(GO)) wrong.push("SET-UP: never came past the first screen");
    line("1h", "bank check, email only, first a version without a Checkout, then one with", wrong, `it says "${now(fresh).slice(0, 200)}"`);
  }, LONG);

  it("row 1i: tab storage blocked, a version without a Checkout", async () => {
    const { address, payment } = await atTheBank({ way: "bank check", who: "email only", other: "no paywall", partners: true });
    shop.versionB();
    shop.side.partners.length = 0;
    const fresh = await shop.browser(), wrong: string[] = [];
    await fresh.page.addInitScript(() => Object.defineProperty(globalThis, "sessionStorage", { configurable: true, get() { throw new globalThis.DOMException("The operation is insecure.", "SecurityError"); } }));
    const from = await back(fresh, address);
    if (await until(fresh, 10_000, async () => STANDS.test(now(fresh))) === undefined) wrong.push("never told that the purchase stands");
    await exactWait(fresh.page, 2500);
    if (!wrong.length && !STANDS.test(now(fresh))) wrong.push("the sentence went away");
    if (!naming(fresh, from).length) wrong.push("no answer of the server names $24.99");
    const record = shop.holding([String(shop.side.owner(payment)!.id)]).find(([table]) => /pay/.test(table))?.[1] ?? "";
    if (!/"status":"succeeded"/.test(record)) wrong.push("the shop's own record isn't finished");
    if (told().length !== 1) wrong.push(`purchase told ${told().length} times`);
    wrong.push(...neverShown(fresh, from), ...oneCharge());
    line("1i", "bank check, email only, tab storage blocked", wrong, `it says "${now(fresh).slice(0, 120)}"; told ${told().length}; ${fresh.errors.join("; ").slice(0, 200) || "no page error"}`);
  }, LONG);

  // An ordinary visitor's page: all it asks for, what it does to its address, and what it keeps, as recorded at 780741974.
  // 1cff662315 (T438) prepares only once when the price is unchanged.
  const USUAL: Record<string, string> = {
    "a paywall ": "first screen\n1x GET /lg/attempt\n1x GET /lg/plans (page)\n1x GET /lg/runtime/dyn/engine.js\n1x GET /lg/runtime/dyn/f-history.js\n1x GET /lg/runtime/dyn/l1.js\n1x GET /lg/runtime/dyn/l10.js\n1x GET /lg/runtime/dyn/l11-account.js\n1x GET /lg/runtime/dyn/l11-pixels.js\n1x GET /lg/runtime/dyn/l11.js\n1x GET /lg/runtime/dyn/l12.js\n1x GET /lg/runtime/dyn/l3-prefetch.js\n1x GET /lg/runtime/dyn/l9-guards.js\n1x GET /lg/runtime/dyn/l9-layout.js\n1x GET /lg/runtime/dyn/l9-memory.js\n1x GET /lg/runtime/dyn/l9-onetap.js\n1x GET /lg/runtime/dyn/l9-payment.js\n1x GET /lg/runtime/dyn/l9.js\n5x POST /lg/dyn/events\n1x POST /lg/dyn/l8/offer\n1x POST /lg/track\nat /lg/plans, 2 in the history, changes: \nkeeps local lg_dyn_vid, session lg-dyn-sid, session lgd:routed\nnext screen\n1x GET /lg/attempt\n1x GET /lg/plans (page)\n1x GET /lg/runtime/dyn/engine.js\n1x GET /lg/runtime/dyn/f-history.js\n1x GET /lg/runtime/dyn/l1.js\n1x GET /lg/runtime/dyn/l10-checkout.js\n1x GET /lg/runtime/dyn/l10-form.js\n1x GET /lg/runtime/dyn/l10-stripe.js\n1x GET /lg/runtime/dyn/l10.js\n1x GET /lg/runtime/dyn/l11-account.js\n1x GET /lg/runtime/dyn/l11-pixels.js\n1x GET /lg/runtime/dyn/l11.js\n1x GET /lg/runtime/dyn/l12.js\n1x GET /lg/runtime/dyn/l3-prefetch.js\n1x GET /lg/runtime/dyn/l9-guards.js\n1x GET /lg/runtime/dyn/l9-layout.js\n1x GET /lg/runtime/dyn/l9-memory.js\n1x GET /lg/runtime/dyn/l9-onetap.js\n1x GET /lg/runtime/dyn/l9-payment.js\n1x GET /lg/runtime/dyn/l9.js\n13x POST /lg/dyn/events\n1x POST /lg/dyn/l8/offer\n1x POST /lg/dyn/pay/prepare\n2x POST /lg/track\n1x page to js.stripe.com https://js.stripe.com/v3/\nat /lg/plans, 3 in the history, changes: replaceState  pushState \nkeeps local lg_dyn_vid, session lg-dyn-sid, session lg:#, session lg_dyn_l9_pending, session lgd:routed",
    "a paywall ?utm_source=fb&utm_campaign=a+b%20c&fbclid=x1": "first screen\n1x GET /lg/attempt\n1x GET /lg/plans (page)\n1x GET /lg/runtime/dyn/engine.js\n1x GET /lg/runtime/dyn/f-history.js\n1x GET /lg/runtime/dyn/l1.js\n1x GET /lg/runtime/dyn/l10.js\n1x GET /lg/runtime/dyn/l11-account.js\n1x GET /lg/runtime/dyn/l11-pixels.js\n1x GET /lg/runtime/dyn/l11.js\n1x GET /lg/runtime/dyn/l12.js\n1x GET /lg/runtime/dyn/l3-prefetch.js\n1x GET /lg/runtime/dyn/l9-guards.js\n1x GET /lg/runtime/dyn/l9-layout.js\n1x GET /lg/runtime/dyn/l9-memory.js\n1x GET /lg/runtime/dyn/l9-onetap.js\n1x GET /lg/runtime/dyn/l9-payment.js\n1x GET /lg/runtime/dyn/l9.js\n5x POST /lg/dyn/events\n1x POST /lg/dyn/l8/offer\n1x POST /lg/track\nat /lg/plans?utm_source=fb&utm_campaign=a+b%20c&fbclid=x1, 2 in the history, changes: \nkeeps local lg_dyn_vid, session lg-dyn-sid, session lgd:routed\nnext screen\n1x GET /lg/attempt\n1x GET /lg/plans (page)\n1x GET /lg/runtime/dyn/engine.js\n1x GET /lg/runtime/dyn/f-history.js\n1x GET /lg/runtime/dyn/l1.js\n1x GET /lg/runtime/dyn/l10-checkout.js\n1x GET /lg/runtime/dyn/l10-form.js\n1x GET /lg/runtime/dyn/l10-stripe.js\n1x GET /lg/runtime/dyn/l10.js\n1x GET /lg/runtime/dyn/l11-account.js\n1x GET /lg/runtime/dyn/l11-pixels.js\n1x GET /lg/runtime/dyn/l11.js\n1x GET /lg/runtime/dyn/l12.js\n1x GET /lg/runtime/dyn/l3-prefetch.js\n1x GET /lg/runtime/dyn/l9-guards.js\n1x GET /lg/runtime/dyn/l9-layout.js\n1x GET /lg/runtime/dyn/l9-memory.js\n1x GET /lg/runtime/dyn/l9-onetap.js\n1x GET /lg/runtime/dyn/l9-payment.js\n1x GET /lg/runtime/dyn/l9.js\n13x POST /lg/dyn/events\n1x POST /lg/dyn/l8/offer\n1x POST /lg/dyn/pay/prepare\n2x POST /lg/track\n1x page to js.stripe.com https://js.stripe.com/v3/\nat /lg/plans?utm_source=fb&utm_campaign=a+b%20c&fbclid=x1, 3 in the history, changes: replaceState  pushState \nkeeps local lg_dyn_vid, session lg-dyn-sid, session lg:#, session lg_dyn_l9_pending, session lgd:routed",
    "no paywall ": "first screen\n1x GET /lg/attempt\n1x GET /lg/plans (page)\n1x GET /lg/runtime/dyn/engine.js\n1x GET /lg/runtime/dyn/f-history.js\n1x GET /lg/runtime/dyn/l1.js\n1x GET /lg/runtime/dyn/l11-account.js\n1x GET /lg/runtime/dyn/l11-pixels.js\n1x GET /lg/runtime/dyn/l11.js\n1x GET /lg/runtime/dyn/l12.js\n1x GET /lg/runtime/dyn/l3-prefetch.js\n5x POST /lg/dyn/events\n1x POST /lg/track\nat /lg/plans, 2 in the history, changes: \nkeeps local lg_dyn_vid, session lg-dyn-sid, session lgd:routed\nnext screen\n1x GET /lg/attempt\n1x GET /lg/plans (page)\n1x GET /lg/runtime/dyn/engine.js\n1x GET /lg/runtime/dyn/f-history.js\n1x GET /lg/runtime/dyn/l1.js\n1x GET /lg/runtime/dyn/l11-account.js\n1x GET /lg/runtime/dyn/l11-pixels.js\n1x GET /lg/runtime/dyn/l11.js\n1x GET /lg/runtime/dyn/l12.js\n1x GET /lg/runtime/dyn/l3-prefetch.js\n11x POST /lg/dyn/events\n2x POST /lg/track\nat /lg/plans, 3 in the history, changes: replaceState  pushState \nkeeps local lg_dyn_vid, session lg-dyn-sid, session lg:#, session lgd:routed",
    "no paywall ?utm_source=fb&utm_campaign=a+b%20c&fbclid=x1": "first screen\n1x GET /lg/attempt\n1x GET /lg/plans (page)\n1x GET /lg/runtime/dyn/engine.js\n1x GET /lg/runtime/dyn/f-history.js\n1x GET /lg/runtime/dyn/l1.js\n1x GET /lg/runtime/dyn/l11-account.js\n1x GET /lg/runtime/dyn/l11-pixels.js\n1x GET /lg/runtime/dyn/l11.js\n1x GET /lg/runtime/dyn/l12.js\n1x GET /lg/runtime/dyn/l3-prefetch.js\n5x POST /lg/dyn/events\n1x POST /lg/track\nat /lg/plans?utm_source=fb&utm_campaign=a+b%20c&fbclid=x1, 2 in the history, changes: \nkeeps local lg_dyn_vid, session lg-dyn-sid, session lgd:routed\nnext screen\n1x GET /lg/attempt\n1x GET /lg/plans (page)\n1x GET /lg/runtime/dyn/engine.js\n1x GET /lg/runtime/dyn/f-history.js\n1x GET /lg/runtime/dyn/l1.js\n1x GET /lg/runtime/dyn/l11-account.js\n1x GET /lg/runtime/dyn/l11-pixels.js\n1x GET /lg/runtime/dyn/l11.js\n1x GET /lg/runtime/dyn/l12.js\n1x GET /lg/runtime/dyn/l3-prefetch.js\n11x POST /lg/dyn/events\n2x POST /lg/track\nat /lg/plans?utm_source=fb&utm_campaign=a+b%20c&fbclid=x1, 3 in the history, changes: replaceState  pushState \nkeeps local lg_dyn_vid, session lg-dyn-sid, session lg:#, session lgd:routed"
  };
  it.each([["a paywall", ""], ["a paywall", "?utm_source=fb&utm_campaign=a+b%20c&fbclid=x1"], ["no paywall", ""], ["no paywall", "?utm_source=fb&utm_campaign=a+b%20c&fbclid=x1"]] as const)("row 1e: an ordinary page with %s, %s", async (what, query) => {
    shop = await openShop({ way: "bank check", who: "email only", partners: true, sellsNothing: what === "no paywall" });
    const visit = await shop.browser(), found: string[] = [];
    await back(visit, shop.address + query);
    const plain = (text: string) => text.replaceAll(new URL(shop.address).origin, "").replace(/\.[0-9a-f]{8}\.js/g, ".js").replace(/\b[a-z]+_01[0-9A-Z]{24}/g, "#").replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "#");
    const note = async (where: string) => {
      await visit.page.waitForTimeout(1500);
      const state = await visit.page.evaluate(() => ({ at: location.href as string, length: globalThis.history.length as number, history: globalThis.__standInOwn.history as string[], kept: [...Object.keys(localStorage).map(one => "local " + one), ...Object.keys(sessionStorage).map(one => "session " + one)].sort() }));
      const asked = visit.asked.map(one => plain(one.from + (one.from.startsWith("page to") ? " " + one.url : ""))).sort();
      found.push(where, ...[...new Set(asked)].map(one => `${asked.filter(row => row === one).length}x ${one}`), plain(`at ${state.at}, ${state.length} in the history, changes: ${state.history.join(" ")}`), plain("keeps " + state.kept.join(", ")));
    };
    await until(visit, 10_000, () => ready(visit, GO));
    await note("first screen");
    await visit.page.locator("input[type=email]:visible").first().fill("visitor@example.com");
    await button(visit, GO).click();
    await note("next screen");
    const key = what + " " + query, was = (USUAL[key] ?? "").split("\n");
    if (process.env.T17_LOG) console.error("USUAL" + JSON.stringify([key, found.join("\n")]));
    const wrong = [...found.filter(one => !was.includes(one)).map(one => "new: " + one), ...was.filter(one => !found.includes(one)).map(one => "gone: " + one)];
    line("1e", `ordinary page with ${what} ${query}`, wrong, `${visit.asked.length} requests, ${found.length} lines compared`);
  }, LONG);

  it("row 1f: return words that belong to nobody", async () => {
    shop = await openShop({ way: "bank check", who: "email only" });
    const { wrong, note } = await stranger(shop.address + "?lg_pay_return=1&payment_intent=pi_nobody1&payment_intent_client_secret=pi_nobody1_secret_nobody&redirect_status=succeeded");
    const visit = await shop.browser();
    await back(visit, shop.address + "?lg_pay_return=1&payment_intent=pi_nobody1&payment_intent_client_secret=pi_nobody1_secret_nobody&redirect_status=succeeded");
    try { const payment = await pay(visit, FIRST.email); wrong.push(...(await finished(visit, await back(visit, shop.side.decide(payment, true)))).wrong); } catch (error) { wrong.push("can't go on and buy: " + String(error).slice(0, 300)); }
    if (visit.errors.length) wrong.push("errors in the page: " + visit.errors.join("; "));
    line("1f", "return words of nobody", wrong, note + "; then bought as usual");
  }, LONG);
});
