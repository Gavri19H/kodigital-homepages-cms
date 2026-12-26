// T92.2: two Checkouts on one page sell the plan once, whichever goes first. Every row runs with North first and with
// South first. The rows are the page's. ONE = Thanks, one active subscription, one charge of $24.99, one purchase event.
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { INTENT } from "./helpers/dyn-t68-till";
import { again, all, closeBrowser, Gate, lines, openShop, pays, ready, running, submitted, thanks, until, wait, type Shop } from "./helpers/dyn-t92-shop";

let shop: Shop | undefined;
afterEach(async () => { await shop?.close(); shop = undefined; });
afterAll(closeBrowser);

/** The Checkout of this place on the page: marked at rest, so that it's still known when the other's button has gone. */
const place = (at: Shop, n: 0 | 1) => pays(at.page).and(at.page.locator(`[data-t92="${n}"] *, [data-t92="${n}"]`));
async function open(names: string[]) {
  const at = shop = await openShop({ offers: names });
  if (!await until(20_000, async () => await pays(at.page).count() === 2 && !!await ready(pays(at.page).nth(0)) && !!await ready(pays(at.page).nth(1)))) throw new Error("SET-UP: not two Pay buttons that work; " + await all(at));
  const texts = [await ready(pays(at.page).nth(0)), await ready(pays(at.page).nth(1))];
  if (texts.some(one => one !== "Pay $24.99")) throw new Error("SET-UP: the buttons say " + JSON.stringify(texts));
  for (const n of [0, 1]) await pays(at.page).nth(n).evaluate((button, [mark, other]) => {
    let box: any = button; // eslint-disable-line @typescript-eslint/no-explicit-any
    while (box.parentElement && !box.parentElement.contains(other as never)) box = box.parentElement;
    box.setAttribute("data-t92", String(mark));
  }, [n, await pays(at.page).nth(1 - n).elementHandle()] as const);
  if (await place(at, 0).count() !== 1 || await place(at, 1).count() !== 1) throw new Error("SET-UP: the two Checkouts can't be told apart; " + await all(at));
  return at;
}
const press = (at: Shop, n: 0 | 1 = 0) => place(at, n).click();
/** The other Pay is pressed when it can be; "Disabled is fine". */
async function tryOther(at: Shop) {
  const other = place(at, 1);
  // A page that draws its Checkouts anew loses the marks: then "not available" would hide a button that works.
  if (await at.page.locator("[data-t92='1']").count() === 0 && await pays(at.page).count() > 0) throw new Error("SET-UP: the other Checkout's mark is gone while a Pay button shows; " + await all(at));
  if (!await ready(other)) return "not available";
  return other.click({ timeout: 1500 }).then(() => "pressed", () => "covered");
}
const settled = async (at: Shop) => { await until(20_000, () => thanks(at)); await at.quiet(); };

/** The names and numbers a purchase event holds, at any depth. */
const values = (one: unknown): string[] => one && typeof one === "object" ? Object.values(one).flatMap(values) : [String(one)];
async function outcome(at: Shop) {
  const { cardCompany, firstOf } = at.side, live = running(at), first = live[0] && firstOf.get(live[0]);
  const ids = live[0] ? [live[0].id, "in_" + live[0].id, String(first?.id)] : [];
  const bought = first ? submitted(at, String(first.id)) : "none", event = values(at.sales[0]);
  return { thanks: await thanks(at), subscriptions: live.length, charges: cardCompany.charges.map(one => one.cents), purchases: at.sales.length, offer: bought,
    eventNamesOffer: event.includes(at.offers[bought!]!) || event.includes(bought!), eventNamesTransaction: event.some(one => ids.includes(one)) };
}
const ONE = (offer: string) => ({ thanks: true, subscriptions: 1, charges: [2499], purchases: 1, offer, eventNamesOffer: true, eventNamesTransaction: true });
async function isOne(at: Shop, offer: string, note = "") { expect(await outcome(at), `${note} ${await all(at)}`).toEqual(ONE(offer)); }
const buy = async (at: Shop) => { await press(at); await settled(at); };

/** Row 4, up to the moment when the other Pay was tried. */
async function cutOff(at: Shop) {
  at.cutReceipt();
  await press(at);
  const offered = await until(30_000, async () => at.cuts.length === 1 && await again(at.page).count() > 0);
  if (at.cuts.length !== 1) throw new Error("SET-UP: no receipt reply was cut; " + await all(at));
  expect(offered, "no Try again after the cut; " + await all(at)).toBe(true);
  const tried = await tryOther(at);
  await wait(2000);
  await at.quiet();
  return tried;
}

describe.each([["North", "South"], ["South", "North"]] as const)("T92.2 %s first", { timeout: 120_000 }, (first, second) => {
  const names = [first, second];

  it("row 1: a double click buys ONE", async () => {
    const at = await open(names);
    await place(at, 0).dblclick();
    await settled(at);
    await isOne(at, first);
  });

  it("row 2: the other Pay while the confirmation is held", async () => {
    const at = await open(names), gate = at.hold.confirm = new Gate();
    await press(at);
    if (!await until(15_000, () => gate.came)) throw new Error("SET-UP: no confirmation came by; " + await all(at));
    expect(at.side.cardCompany.charges, "charged while the confirmation is held").toEqual([]);
    const tried = await tryOther(at);
    await wait(2000);
    const during = `the other Pay: ${tried}, charges before the release ${JSON.stringify(at.side.cardCompany.charges)};`;
    gate.release();
    await settled(at);
    await isOne(at, first, during);
  });

  it("row 3: the other Pay while the receipt request is held before our server", async () => {
    const at = await open(names), gate = at.hold.request = new Gate();
    await press(at);
    if (!await until(15_000, () => gate.came)) throw new Error("SET-UP: no receipt request came by; " + await all(at));
    expect(at.side.cardCompany.charges.map(one => one.cents), "the first card is charged before the hold").toEqual([2499]);
    const tried = await tryOther(at);
    await wait(2000);
    gate.release();
    await settled(at);
    await isOne(at, first, `the other Pay: ${tried};`);
  });

  it("row 4: the other Pay at Try again after a cut reply: one charge, no purchase event yet, Try again stays", async () => {
    const at = await open(names), tried = await cutOff(at);
    expect({ charges: at.side.cardCompany.charges.map(one => one.cents), subscriptions: running(at).length, purchases: at.sales.length, again: await again(at.page).count() > 0, thanks: await thanks(at) },
      `the other Pay: ${tried}; ${await all(at)}`).toEqual({ charges: [2499], subscriptions: 1, purchases: 0, again: true, thanks: false });
  });

  it("row 5: Try again after row 4 finishes ONE", async () => {
    const at = await open(names), tried = await cutOff(at);
    if (!await again(at.page).count()) expect.fail(`the other Pay: ${tried}; Try again is gone; ${await all(at)}`);
    await again(at.page).first().click();
    await settled(at);
    await isOne(at, first, `the other Pay: ${tried};`);
  });

  it("row 6: the first card is declined, the other Pay buys ONE for its own offer", async () => {
    const at = await open(names);
    at.declineNext();
    await press(at);
    if (!await until(15_000, () => at.confirms.some(one => one.endsWith("card_declined")))) throw new Error("SET-UP: no card was declined; " + await all(at));
    await at.quiet();
    expect(at.side.cardCompany.charges, "a declined card is charged").toEqual([]);
    expect(await until(10_000, async () => !!await ready(place(at, 1))), "the other Pay can't be pressed after the refusal; " + await all(at)).toBe(true);
    await press(at, 1);
    await settled(at);
    await isOne(at, second);
  });

  it("row 7: browser Back after the purchase changes nothing", async () => {
    const at = await open(names);
    await buy(at);
    await isOne(at, first, "before Back;");
    await at.page.goBack({ timeout: 5000 }).catch(() => null);
    await wait(2000);
    await at.quiet();
    await isOne(at, first, `after Back, at ${at.page.url().split("?")[0]};`);
    expect(await pays(at.page).count(), "a Pay button after Back; " + await all(at)).toBe(0);
  });

  it("row 8: a reload after the purchase shows no Pay and sells nothing", async () => {
    const at = await open(names);
    await buy(at);
    await isOne(at, first, "before the reload;");
    await at.page.reload();
    await wait(4000);
    await at.quiet();
    expect({ pay: await pays(at.page).count(), charges: at.side.cardCompany.charges.map(one => one.cents), subscriptions: running(at).length, purchases: at.sales.length }, await all(at))
      .toEqual({ pay: 0, charges: [2499], subscriptions: 1, purchases: 1 });
  });

  // Outside the page's table, asked by the manager: the first Checkout never got as far as a confirmation.
  it("beside the table: the first payment request fails, the other Pay is held, then the first one's Try again: ONE for the other", async () => {
    const at = await open(names);
    let failed = 0;
    await at.page.route(url => url.pathname === INTENT, route => { failed++; return route.abort("failed"); });
    await press(at);
    if (!await until(20_000, async () => failed > 0 && await again(at.page).count() > 0)) throw new Error(`SET-UP: no Try again after ${failed} failed requests; ${await all(at)}`);
    await at.page.unrouteAll({ behavior: "wait" });
    await at.cards();
    if (!await ready(place(at, 1))) expect.fail("the other Pay can't be pressed although nothing is under way; " + await all(at));
    const gate = at.hold.confirm = new Gate();
    await press(at, 1);
    if (!await until(15_000, () => gate.came)) throw new Error("SET-UP: the other confirmation never came by; " + await all(at));
    const retry = again(at.page).first();
    const tried = !await ready(retry) ? "not available" : await retry.click({ timeout: 1500 }).then(() => "pressed", () => "covered");
    await wait(2000);
    const during = `the first one's Try again: ${tried}, charges before the release ${JSON.stringify(at.side.cardCompany.charges)};`;
    gate.release();
    await settled(at);
    await isOne(at, second, during);
  });

  it.each(["the same", "the other"] as const)("beside the table: the bank's question fails inside the page, then %s Checkout buys ONE", async which => {
    const at = await open(names), before = await lines(at);
    at.bankFailsNext();
    await press(at);
    if (!await until(15_000, () => at.confirms.some(one => one.endsWith("payment_intent_authentication_failure")))) throw new Error("SET-UP: the bank's question never failed; " + await all(at));
    await at.quiet();
    const fresh = (await lines(at)).filter(one => !before.includes(one));
    expect(fresh.some(one => /declin|refus|bank|card|not (approved|verified|confirmed)/i.test(one)), `no refusal to read; new lines ${JSON.stringify(fresh)}; ${await all(at)}`).toBe(true);
    expect({ charges: at.side.cardCompany.charges, purchases: at.sales.length }, await all(at)).toEqual({ charges: [], purchases: 0 });
    if (which === "the other") await press(at, 1);
    else {
      // The same Checkout goes on by Try again, by Pay, or by one after the other.
      if (await again(at.page).count()) { await again(at.page).first().click(); await wait(1500); await at.quiet(); }
      if (!await thanks(at) && await ready(pays(at.page).first())) await pays(at.page).first().click();
    }
    await settled(at);
    await isOne(at, which === "the other" ? second : first, `new lines after the refusal ${JSON.stringify(fresh)};`);
  });
});
