// T21: from the moment Pay can be pressed, whatever the page says a plan costs at its renewal is what is charged then.
// What the page says is noted inside the page at every change, so a wrong price that stands for a moment beside a Pay
// button that can be pressed is seen. The later charge is read from what the stand-in card company was told.
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { asRecorded, closeBrowser, hasBrowser, openTill, plain, type Moment, type Order, type Till } from "./helpers/dyn-t21-till";

const LINE = "Renews at $29.99 every 4 weeks";
const LATER = { cents: 2999, currency: "usd", weeks: 4 };
const TYPED = /24[.,]99|\$12\.00|48\s?%/; // the typed price, and the two savings that would follow from it
/** What a5be20646, the version before T21, asks for in the two layouts with Pay in a section of its own: one preparation
 *  at the opening and one for each plan tapped since. */
const PREPARATIONS = 1;
const minute = 60_000;

let till: Till | undefined;
const open = async (order: Order) => (till = await openTill(order));
afterEach(async () => { await till?.close(); till = undefined; });
afterAll(closeBrowser);

/** Every moment at which Pay could be pressed, from the first on. */
const pressable = (moments: Moment[]) => moments.filter(moment => moment.payable);

/** Pay pressed once: the plan is bought, nothing but the amount named was taken, and the card company knows the later one. */
async function buysWithOnePress(shop: Till, cents: number) {
  const from = shop.moments.length;
  expect(await shop.press(), "after one press").toBe("bought");
  expect(shop.side.charges).toEqual([{ way: "card", cents, currency: "usd" }]);
  const said = shop.moments.slice(from).flatMap(moment => shop.added(moment)).filter(line => /total|price|changed|[$¥]\s?\d/i.test(line));
  expect(said, "sentences about another total after the press").toEqual([]);
}

/** Rows 1 and 3: A, then B, then A again. */
async function bothPlansNameTheRealPrice(shop: Till) {
  const first = await shop.firstPayable();
  expect(first.picked).toBe("A");
  // What the page says when the typed price is the real one is what it has to say here.
  const right = asRecorded("same price, A");
  const visits: Array<[string, Moment]> = [["A at the opening", first], ["B", await shop.pick("B")], ["A again", await shop.pick("A")]];
  for (const [name, moment] of visits) expect.soft(moment.line, `line under the plans, ${name}`).toBe(LINE);
  for (const [name, moment] of visits) if (moment.picked === "A") {
    expect.soft(moment.crossed, `crossed-out price, ${name}`).toEqual(right.crossed);
    expect.soft(moment.text, `the whole screen with its saving, ${name}`).toEqual(right.text);
    expect.soft(moment.text.join("\n"), `the typed price or its saving, ${name}`).not.toMatch(TYPED);
  }
  // Not only at those three moments: at none at which Pay could be pressed.
  expect.soft([...new Set(pressable(shop.moments).map(moment => moment.line))], "every line that stood beside a Pay that could be pressed").toEqual([LINE]);
  expect.soft(shop.added(visits[1]![1]), "sentences that B brings along").toEqual([]);
  expect.soft(right.crossed.length > 0 && right.crossed.every((price: string) => price === "$29.99"), "the recorded crossed-out price is $29.99").toBe(true);
  expect.soft(right.text, "the recorded saving fits 12.99 of 29.99").toEqual(expect.arrayContaining(["Introductory discount (56%)", "−$17.00"]));
}

describe.skipIf(!hasBrowser)("T21: the renewal price a checkout opens with", () => {
  for (const source of ["offer", "app_account"] as const) {
    it(`row 1: A, B, A name $29.99 before Pay can be pressed, and A renews at it (${source})`, async () => {
      const shop = await open({ picked: "A", source });
      await bothPlansNameTheRealPrice(shop);
      await buysWithOnePress(shop, 1299);
      expect(await shop.laterCharge()).toEqual(LATER);
    }, 3 * minute);

    it(`row 1: B is bought with one press, without a word about a new total, and renews at what the line said (${source})`, async () => {
      const shop = await open({ picked: "A", source });
      await shop.firstPayable();
      const chosen = await shop.pick("B");
      expect.soft(chosen.line).toBe(LINE);
      expect.soft(shop.added(chosen)).toEqual([]);
      await buysWithOnePress(shop, 699);
      expect(await shop.laterCharge()).toEqual(LATER);
    }, 3 * minute);

    it(`row 2: C says $29.99 on card, button and line (${source})`, async () => {
      const shop = await open({ picked: "C", source });
      const first = await shop.firstPayable();
      expect(first.picked).toBe("C");
      expect.soft(first.card.join(" "), "card").toContain("$29.99");
      expect.soft(first.button, "button").toContain("$29.99");
      expect.soft(first.line, "line").toBe(LINE);
      for (const moment of pressable(shop.moments)) expect.soft(moment.text.join("\n"), "whole page while Pay can be pressed").not.toMatch(/24[.,]99/);
      await buysWithOnePress(shop, 2999);
      expect(await shop.laterCharge()).toEqual(LATER);
    }, 3 * minute);
  }

  it("row 3: plans and line in one Checkout, Pay in another", async () => {
    const shop = await open({ picked: "A", apart: true });
    await bothPlansNameTheRealPrice(shop);
    await buysWithOnePress(shop, 1299);
    expect(await shop.laterCharge()).toEqual(LATER);
  }, 3 * minute);

  it("row 3: the same screen, B is bought", async () => {
    const shop = await open({ picked: "A", apart: true });
    await shop.firstPayable();
    expect.soft((await shop.pick("B")).line).toBe(LINE);
    await buysWithOnePress(shop, 699);
    expect(await shop.laterCharge()).toEqual(LATER);
  }, 3 * minute);

  /** Pay stands there, and the page has asked for no more preparations than before T21, however long nobody touches it. */
  async function asksNoMore(shop: Till, tapped = 0) {
    await shop.untouched();
    const asked = shop.preparations();
    expect.soft(asked, "preparations so far").toBeLessThanOrEqual(PREPARATIONS + tapped);
    await shop.untouched();
    expect.soft(shop.preparations(), "preparations while nothing is touched").toBe(asked);
    expect.soft(shop.moments.at(-1)!.payable, "Pay can still be pressed").toBe(true);
  }

  for (const [name, weekTyped] of [["its own price typed right", undefined], ["its own price typed 5.99, really 6.99", 599]] as const) {
    it(`row 3: plans and line in one section, Pay in another of the same page: B, ${name}`, async () => {
      const shop = await open({ picked: "B", apart: "section", weekTyped });
      const first = await shop.firstPayable();
      expect(first.picked).toBe("B");
      expect.soft(first.line, "line").toBe(LINE);
      expect.soft(first.card.join(" "), "card").toContain("$6.99");
      expect.soft(first.button, "button").toContain("$6.99");
      await asksNoMore(shop);
      for (const plan of ["A", "B"] as const) expect.soft((await shop.pick(plan)).line, `line, ${plan} tapped`).toBe(LINE);
      await asksNoMore(shop, 2);
      await buysWithOnePress(shop, 699);
      expect.soft([...new Set(pressable(shop.moments).map(moment => moment.line))], "every line that stood beside a Pay that could be pressed").toEqual([LINE]);
      expect(await shop.laterCharge()).toEqual(LATER);
    }, 3 * minute);

    it(`next screen, as before T21: plans and line on one screen, Pay on the next: B, ${name}`, async () => {
      const shop = await open({ picked: "A", apart: "screen", weekTyped });
      await shop.page.getByText("One week", { exact: true }).click();
      await shop.until("B picked", moment => moment.picked === "B");
      await shop.page.getByText("On to the payment").click();
      const first = await shop.firstPayable();
      expect.soft(first.button, "button").toContain("$6.99");
      await asksNoMore(shop);
      await buysWithOnePress(shop, 699);
      expect(await shop.laterCharge()).toEqual(LATER);
    }, 3 * minute);
  }

  for (const [name, renewal] of [["error 500", "fails"], ["no answer", "silent"]] as const) {
    it(`row 4: B, the renewal price can't be read at the opening (${name})`, async () => {
      const shop = await open({ picked: "B", renewal });
      // Whichever comes first: the way out, or a Pay button that can be pressed although nobody knows the later price.
      const stopped = await shop.until("'Try again', or a Pay button that can be pressed", moment => moment.tryAgain || moment.payable);
      expect(stopped.payable, `Pay can be pressed while the page says: ${stopped.line}`).toBe(false);
      const sentences = shop.added(stopped).filter(line => !/^(try again|retry)$/i.test(line));
      expect(sentences, "one plain sentence").toHaveLength(1);
      expect(plain(sentences[0]!), sentences[0]).toBe(true);
      expect(stopped.at - shop.waitingSince(), "milliseconds until it is said").toBeLessThanOrEqual(10_000);
      expect(shop.side.charges).toEqual([]);
      await shop.picture("row4-stopped-" + renewal);
      shop.readableAgain();
      const going = await shop.tryAgain();
      await shop.picture("row4-going-on-" + renewal);
      expect(going.picked).toBe("B");
      expect(going.line).toBe(LINE);
      expect(shop.added(going)).toEqual([]);
      expect(shop.side.charges).toEqual([]);
      await buysWithOnePress(shop, 699);
      // From the opening to the end of the purchase. Without Pay the line may still say the typed price.
      expect([...new Set(pressable(shop.moments).map(moment => moment.line))], "every line that stood beside a Pay that could be pressed").toEqual([LINE]);
      expect(await shop.laterCharge()).toEqual(LATER);
    }, 3 * minute);
  }

  it("row 5: the visitor's own currency shows 29.99 converted, the charge stays in dollars", async () => {
    const shop = await open({ picked: "A", yen: true });
    // 29.99 x 155 = 4648.45; the typed 24.99 would be 3873.
    const first = await shop.firstPayable();
    const back = [first, await shop.pick("B"), await shop.pick("A")];
    for (const moment of back) expect.soft(moment.line).toMatch(/^Renews at \D{0,4}4,648\D{0,4} every 4 weeks$/);
    for (const moment of back) if (moment.picked === "A") {
      expect.soft(moment.crossed.length).toBeGreaterThan(0);
      for (const price of moment.crossed) expect.soft(price, "crossed-out price").toMatch(/^\D{0,4}4,648\D{0,4}$/);
    }
    for (const moment of pressable(shop.moments)) expect.soft(moment.line, "line beside a Pay that can be pressed").toContain("4,648");
    await buysWithOnePress(shop, 1299);
    expect(await shop.laterCharge()).toEqual(LATER);
  }, 3 * minute);

  for (const [picked, cents] of [["A", 1299], ["B", 699], ["C", 2999]] as const) {
    it(`row 6: ${picked}, typed and charged prices are the same: one press, one charge, the texts as before`, async () => {
      const shop = await open({ picked, typed: 2999 });
      const first = await shop.firstPayable();
      expect(shop.record(`same price, ${picked}`, first)).toEqual(asRecorded(`same price, ${picked}`));
      const from = shop.moments.length;
      await buysWithOnePress(shop, cents);
      expect(shop.recordLines(`same price, ${picked}, press`, shop.moments.slice(from))).toEqual(asRecorded(`same price, ${picked}, press`));
      expect(await shop.laterCharge()).toEqual(LATER);
    }, 3 * minute);
  }

  for (const [name, renewal] of [["typed 24.99, really 29.99", "ok"], ["error 500", "fails"], ["no answer", "silent"]] as const) {
    it(`row 7: B without the line, renewal price ${name}: one press buys, as before`, async () => {
      const shop = await open({ picked: "B", alone: true, line: false, renewal });
      const first = await shop.firstPayable();
      expect(shop.record("no line, B", first)).toEqual(asRecorded("no line, B"));
      await buysWithOnePress(shop, 699);
      expect(await shop.laterCharge()).toEqual(LATER);
    }, 3 * minute);
  }
});
