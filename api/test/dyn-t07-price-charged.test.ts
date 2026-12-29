// Batch T07: the price a buyer presses Pay under is the price charged. Judged only by what the buyer sees and by what
// the stand-in card company is told to charge; see helpers/t07-checkout.ts. Only today's charge counts, not a renewal.
import { exactWait } from "./helpers/page-ready";
import { mkdirSync } from "node:fs";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { closeBrowser, hasBrowser, EXTRA, openShop, OTHER, PLAN, THANKS, type Price, type Setup, type Shop } from "./helpers/t07-checkout";

// Only for the code that runs inside the page; the test itself has no page types.
type InPage = any; // eslint-disable-line @typescript-eslint/no-explicit-any
declare const document: InPage, NodeFilter: InPage, getComputedStyle: InPage;

/** "A few seconds" for an app that doesn't answer, with a second for the browser. */
const FEW_SECONDS = 11_000;
const today = (price: Price) => price.first ?? price.regular;
const dollars = (cents: number) => "$" + (cents / 100).toFixed(2);
const yen = { code: "JP", currency: "JPY", rate: 155, decimals: 0 };
const inYen = (cents: number) => "¥" + Math.round(cents / 100 * yen.rate).toLocaleString("en-US");

let shop: Shop | undefined;
afterEach(async () => { await shop?.close(); shop = undefined; }, 30_000);
afterAll(closeBrowser, 30_000);

async function open(setup: Setup) {
  shop = await openShop(setup);
  // Open means: the card form is there and Pay can be pressed. A page that can't read its price may say so instead.
  const readable = (setup.prices ?? "ok") === "ok";
  if (readable) await expect.poll(async () => {
    const { ready, lines, total } = await look();
    return ready && total !== undefined && (!!setup.payproTyped || lines.includes("Test card"));
  }, { timeout: 15_000 }).toBe(true);
  else await shop.page.waitForTimeout(3000);
  return shop;
}

interface Seen { lines: string[]; card: string[]; total: string | undefined; button: string | undefined; ready: boolean; adds: boolean; beside: string }

/** The page as the buyer reads it. A price that is struck through is an old one and doesn't count. */
function look(plan = PLAN, other = OTHER): Promise<Seen> {
  return shop!.page.evaluate(({ plan, other }) => {
    const money = /[−-]?\s?(?:US)?[$¥€£]\s?\d[\d.,]*\d|[−-]?\s?(?:US)?[$¥€£]\s?\d/g;
    const words: { text: string; parent: InPage; box: { left: number; top: number; bottom: number; width: number; height: number } }[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent!.replace(/\s+/g, " ").trim();
      const parent = node.parentElement!;
      if (!text || parent.closest("script,style,noscript") || !parent.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const box = range.getBoundingClientRect();
      if (box.width < 2 || box.height < 2) continue;
      let struck = false;
      for (let el = parent; el; el = el.parentElement) struck ||= getComputedStyle(el).textDecorationLine.includes("line-through");
      if (!struck) words.push({ text, parent, box });
    }
    const texts = words.map(word => word.text);
    const amounts = (from: number, to: number) => texts.slice(from, to).join(" ").match(money)?.map(text => text.replace(/\s/g, "")) ?? [];
    const next = (from: number, match: (text: string) => boolean) => { const at = texts.findIndex((text, i) => i > from && match(text)); return at < 0 ? texts.length : at; };
    const isTotal = (text: string) => /\btotal\b.{0,12}$/i.test(text);
    const start = texts.indexOf(plan);
    const end = next(start, text => text === plan || text === other || isTotal(text));
    const total = texts.findIndex(isTotal);
    // The lines of the sum stand between the last plan name above the total and the total.
    const sumFrom = total < 0 ? -1 : texts.slice(0, total).lastIndexOf(plan);
    const cents = (text: string | undefined) => text === undefined ? NaN : Number(text.replace(/[^\d.]/g, "")) * (/^[−-]/.test(text) ? -1 : 1);
    const totalText = total < 0 ? undefined : amounts(total, total + 3)[0];
    const parts = sumFrom < 0 || sumFrom === start && end !== total ? [] : amounts(sumFrom, total);
    const buttons = ([...document.querySelectorAll("button,[role=button],input[type=submit]")] as InPage[]).filter(button =>
      button.checkVisibility({ visibilityProperty: true }) && button.getBoundingClientRect().height > 2 &&
      !button.innerText.includes(plan) && !button.innerText.includes(other) && !("standInWallet" in button.dataset));
    const pay = buttons.at(-1);
    pay?.setAttribute("data-t07-pay", "");
    for (const button of document.querySelectorAll("[data-t07-pay]")) if (button !== pay) button.removeAttribute("data-t07-pay");
    const at = pay?.getBoundingClientRect();
    return {
      lines: (document.body.innerText as string).split("\n").map(line => line.trim()).filter(Boolean),
      card: start < 0 ? [] : amounts(start, end), total: totalText,
      button: pay?.innerText.match(money)?.[0].replace(/\s/g, ""),
      ready: !!pay && !pay.disabled && pay.getAttribute("aria-disabled") !== "true" && pay.getAttribute("aria-busy") !== "true",
      adds: parts.length === 0 || Math.abs(parts.reduce((sum, part) => sum + cents(part), 0) - cents(totalText)) < 0.005,
      // What stands within a finger's width of the button, not on it, and is seen without scrolling.
      beside: at ? words.filter(({ box, parent }) => !pay.contains(parent) && box.bottom > at.top - 90 && box.top < at.bottom + 90 &&
        box.top >= 0 && box.bottom <= document.documentElement.clientHeight).map(word => word.text).join(" ") : "",
    };
  }, { plan, other });
}

const numbers = ({ card, total, button, adds }: Seen) => ({ card, total, button, "lines add up to the total": adds });
const saying = (price: string) => ({ card: [price], total: price, button: price, "lines add up to the total": true });

/** Waits for the numbers, then compares, so that a failure shows what the buyer really read. */
async function shows(price: string, plan = PLAN, other = OTHER) {
  await expect.poll(async () => numbers(await look(plan, other)), { timeout: 8000, interval: 200 }).toEqual(saying(price));
}

const sentences = (lines: string[]) => lines.filter(line => line.split(" ").filter(word => /[a-z]/i.test(word)).length >= 4);
function plain(found: string[]) {
  expect(found, "one plain sentence for the buyer").not.toEqual([]);
  expect(found.join(" ")).not.toMatch(/undefined|null|NaN|\[object|[A-Z]+_[A-Z]+|\b[45]\d\d\b/);
}

async function tap(times: number, must: boolean) {
  const seen = await look();
  if (!seen.ready) {
    if (must) throw new Error("There is no Pay button to press: " + seen.lines.join(" | "));
    return seen;
  }
  await shop!.page.locator("[data-t07-pay]").click({ clickCount: times, delay: 20 });
  return seen;
}

/** Presses Pay and waits until the page has said something new or has moved on; then a moment more, for a late charge. */
async function press(limit = 8000, times = 1, must = true) {
  const before = await tap(times, must);
  const from = Date.now();
  let said: string[] = [];
  let paid = false;
  while (Date.now() - from < limit && !said.length && !paid) {
    await exactWait(shop!.page, 100);
    const now = await look();
    paid = now.lines.includes(THANKS);
    said = now.ready ? sentences(now.lines).filter(line => !before.lines.includes(line)) : [];
  }
  const took = Date.now() - from;
  await shop!.page.waitForTimeout(1200);
  return { before, said, paid, took };
}

const charges = () => shop!.side.charges.map(({ cents, currency }) => dollars(cents) + " " + currency);
const one = (cents: number) => [dollars(cents) + " usd"];

async function picture(name: string) {
  const folder = process.env.T07_PICTURES;
  if (!folder) return;
  mkdirSync(folder, { recursive: true });
  await shop!.page.screenshot({ path: `${folder}/${name}.png`, fullPage: true });
}

describe.skipIf(!hasBrowser)("T07 the price a buyer presses Pay under is the price charged", { timeout: 60_000 }, () => {
  const low = { regular: 2499 }, high = { regular: 2999 };
  const lowFirst = { regular: 2499, first: 1299 }, highFirst = { regular: 2999, first: 1499 };

  describe("typed and charged price differ: card, total and button say the charged one before the press", () => {
    it.each<[string, Price, Price, Setup["source"], number]>([
      ["typed 24.99, charged 29.99", low, high, "app_account", 390],
      ["typed 24.99, charged 29.99, on a computer", low, high, "app_account", 1280],
      ["typed 29.99, charged 24.99", high, low, "app_account", 390],
      ["lower first price, typed 12.99, charged 14.99", lowFirst, highFirst, "app_account", 390],
      ["lower first price, typed 14.99, charged 12.99", highFirst, lowFirst, "app_account", 390],
      ["a first price typed that the payment side doesn't have", lowFirst, high, "app_account", 390],
      ["a first price at the payment side that isn't typed", high, lowFirst, "app_account", 390],
      ["plans from the offer, typed 24.99, charged 29.99", low, high, "offer", 390],
      ["plans from the offer, typed 29.99, charged 24.99", high, low, "offer", 390],
    ])("%s", async (name, typed, charged, source, width) => {
      await open({ typed, charged, source, width });
      await picture("differs-" + name.replace(/\W+/g, "-"));
      await shows(dollars(today(charged)));
      const { paid } = await press();
      expect(charges()).toEqual(one(today(charged)));
      expect(paid).toBe(true);
    });

    it.each(["app_account", "offer"] as const)("a sale: typed 19.99, its coupon leaves 24.99 of 29.99 (plans from %s)", async source => {
      await open({ typed: high, charged: high, source, sale: { typed: 1999, off: 500 } });
      await shows("$24.99");
      await press();
      expect(charges()).toEqual(one(2499));
    });

    // With plans from the offer nobody but the offer holds the lower first price: whatever is taken off the card company's
    // regular price, the page and the charge have to be the same amount, and that is the first price of the offer.
    it("plans from the offer, first price 12.99 off a regular price typed 24.99 and really 29.99", async () => {
      await open({ typed: lowFirst, charged: high, source: "offer" });
      await shows("$12.99");
      const { before } = await press();
      expect(charges()).toEqual([before.total + " usd"]);
      expect(charges()).toEqual(one(1299));
    });

    it("the other plan, picked by the buyer", async () => {
      const { page } = await open({ typed: high, charged: high, otherCharged: { regular: 8888 } });
      await page.getByText(OTHER).filter({ visible: true }).first().click({ force: true });
      await shows("$88.88", OTHER, PLAN);
      await press();
      expect(charges()).toEqual(one(8888));
    });
  });

  // Whatever the page says or asks: no charge under another number than the one on the page at the press.
  it.each<[string, Price, Price, Setup["source"], Setup["sale"]?]>([
    ["app plans, up", low, high, "app_account"], ["app plans, down", high, low, "app_account"],
    ["offer plans, up", low, high, "offer"], ["offer plans, down", high, low, "offer"],
    ["app plans, a sale", high, high, "app_account", { typed: 1999, off: 500 }], ["offer plans, a sale", high, high, "offer", { typed: 1999, off: 500 }],
  ])("no press is charged another amount than the total it was made under (%s)", async (_name, typed, charged, source, sale) => {
    await open({ typed, charged, source, sale });
    let last = await press();
    if (!charges().length) last = await press();
    expect(charges()).toEqual([last.before.total + " usd"]);
  });

  describe("the price changes while the checkout stands open", () => {
    it.each<[string, Price, Price, Setup["source"]]>([
      ["it rises", high, { regular: 3499 }, "app_account"],
      ["it falls", high, { regular: 1999 }, "app_account"],
      ["the first price rises", highFirst, { regular: 2999, first: 1799 }, "app_account"],
      ["the first price ends", highFirst, high, "app_account"],
      ["plans from the offer, it rises", high, { regular: 3499 }, "offer"],
    ])("%s: the first press charges nothing and shows the new price, the second charges it once", async (name, before, after, source) => {
      const { plan } = await open({ typed: before, charged: before, source });
      plan.price = after;
      const first = await press();
      await picture("changed-" + name.replace(/\W+/g, "-"));
      expect(charges(), "charged at the first press").toEqual([]);
      plain(first.said);
      await shows(dollars(today(after)));
      const second = await press();
      expect(charges()).toEqual(one(today(after)));
      expect(second.paid).toBe(true);
    });

    it("a double tap is one press: nothing is charged at a price the buyer hasn't read", async () => {
      const { plan, side } = await open({ typed: high, charged: high });
      side.delay = 250;
      plan.price = { regular: 3499 };
      await press(8000, 2);
      expect(charges()).toEqual([]);
    });
  });

  describe("the page is drawn for the PayPro way and the buyer pays by card", () => {
    it.each([["PayPro 24.99, card 29.99", 2499], ["PayPro 34.99, card 29.99", 3499]])("%s", async (name, shown) => {
      await open({ typed: high, charged: high, payproTyped: { regular: shown } });
      const handed = await press();
      await picture("paypro-" + name.replace(/\W+/g, "-"));
      expect(charges(), "charged before the card's price was shown").toEqual([]);
      plain(handed.said);
      await shows("$29.99");
      await press();
      expect(charges()).toEqual(one(2999));
    });
  });

  describe("the price can't be read", () => {
    it.each(["fails", "blank"] as const)("at the press (the app's price list %s): nothing is charged, one plain sentence", async mood => {
      const { side } = await open({ typed: high, charged: high });
      side.prices = mood;
      const { said } = await press();
      await picture("unreadable-" + mood);
      expect(charges()).toEqual([]);
      plain(said);
    });

    it.each(["fails", "blank"] as const)("from the start (the app's price list %s): nothing is charged, one plain sentence", async mood => {
      await open({ typed: high, charged: high, prices: mood });
      await press(4000, 1, false);
      await picture("unreadable-from-the-start-" + mood);
      expect(charges()).toEqual([]);
      plain(sentences((await look()).lines));
    });
  });

  describe("plans from the offer: the card company's price at the opening", () => {
    it.each(["fails", "blank"] as const)("can't be read (%s): nothing is charged under an unread price", async mood => {
      await open({ typed: low, charged: high, source: "offer", prices: mood });
      await picture("offer-unreadable-" + mood);
      const { before } = await press(4000, 1, false);
      expect(charges()).toEqual([]);
      plain(sentences((await look()).lines));
      expect(before.lines.join(" "), "a price that nobody could read").not.toMatch(/Pay \$?24\.99/);
    });

    it("never comes: nothing is charged and the page doesn't hang", async () => {
      await open({ typed: high, charged: high, source: "offer", prices: "silent" });
      await expect.poll(async () => sentences((await look()).lines), { timeout: FEW_SECONDS - 3000 }).not.toEqual([]);
      await picture("offer-silent");
      await press(FEW_SECONDS, 1, false);
      expect(charges()).toEqual([]);
      plain(sentences((await look()).lines));
    });

    it("comes after four seconds, the same: the form still comes, one press, one charge", async () => {
      await open({ typed: high, charged: high, source: "offer", slow: 4000 });
      const { said, paid } = await press(20_000);
      expect(charges()).toEqual(one(2999));
      expect({ said, paid }).toEqual({ said: [], paid: true });
    });
  });

  describe("the app gives no answer at all", () => {
    it.each([["its price list", false], ["everything", true]] as const)("%s, at the press: nothing is charged and the page doesn't hang", async (name, all) => {
      const { side } = await open({ typed: high, charged: high });
      side.prices = "silent";
      if (all) side.account = "silent";
      const { said, took } = await press(FEW_SECONDS);
      await picture("silent-" + name.replace(/\W+/g, "-"));
      expect(charges()).toEqual([]);
      plain(said);
      expect(took).toBeLessThan(FEW_SECONDS);
      // The late answer charges nothing by itself; the buyer can pay again, once.
      side.wake();
      await shop!.page.waitForTimeout(1500);
      expect(charges(), "charged by the late answer").toEqual([]);
      for (let i = 0; i < 3 && !charges().length; i++) await press(4000, 1, false);
      expect(charges()).toEqual(one(2999));
    });

    it("its price list, from the start: nothing is charged and the page doesn't hang", async () => {
      await open({ typed: high, charged: high, prices: "silent" });
      await shop!.page.waitForTimeout(5000);
      await picture("silent-from-the-start");
      await expect.poll(async () => sentences((await look()).lines), { timeout: FEW_SECONDS - 8000 }).not.toEqual([]);
      plain(sentences((await look()).lines));
      await press(FEW_SECONDS, 1, false);
      expect(charges()).toEqual([]);
    });
  });

  describe("the same price on both sides", () => {
    it.each<[string, Price, Setup["source"]]>([
      ["one price", high, "app_account"], ["a lower first price", highFirst, "app_account"], ["plans from the offer", high, "offer"],
    ])("%s: one press, one charge, no extra question", async (_name, price, source) => {
      await open({ typed: price, charged: price, source });
      const { before, said, paid } = await press();
      expect(charges()).toEqual(one(today(price)));
      expect(paid).toBe(true);
      expect(said).toEqual([]);
      expect(before).toMatchObject({ card: [dollars(today(price))], total: dollars(today(price)) });
    });

    it("the button says the price before the press", async () => {
      await open({ typed: high, charged: high });
      await shows("$29.99");
    });

    it("a double tap on Pay is charged once", async () => {
      const { side } = await open({ typed: high, charged: high });
      side.delay = 100;
      const { paid } = await press(8000, 2);
      expect(charges()).toEqual(one(2999));
      expect(paid).toBe(true);
    });
  });

  describe("a price shown in the visitor's own currency", () => {
    const really = (cents: number) => new RegExp("(US ?)?\\$ ?" + (cents / 100).toFixed(2) + "|" + (cents / 100).toFixed(2) + " ?(USD|US dollars)|USD ?" + (cents / 100).toFixed(2));

    it.each([390, 1280])("the amount and currency really charged stand beside the button, seen without scrolling (%i wide); one press charges it once", async width => {
      await open({ typed: high, charged: high, country: yen, width });
      await picture("yen-" + width);
      const { before } = await press();
      expect(charges()).toEqual(one(2999));
      expect(before.card).toEqual([inYen(2999)]);
      expect(before.beside).toMatch(really(2999));
    });

    it("card, total and button show the same price", async () => {
      await open({ typed: high, charged: high, country: yen });
      await shows(inYen(2999));
    });

    it("typed 24.99, charged 29.99: the converted price is that of the charged one", async () => {
      await open({ typed: low, charged: high, country: yen });
      await shows(inYen(2999));
      expect((await look()).beside).toMatch(really(2999));
      await press();
      expect(charges()).toEqual(one(2999));
    });

    it("the price rises while the page stands open: card, total and button change together, and so does the real amount", async () => {
      const { plan } = await open({ typed: high, charged: high, country: yen });
      plan.price = { regular: 3499 };
      const first = await press();
      await picture("yen-changed");
      expect(charges()).toEqual([]);
      plain(first.said);
      await shows(inYen(3499));
      expect((await look()).beside).toMatch(really(3499));
      await press();
      expect(charges()).toEqual(one(3499));
    });
  });

  describe("a lower first price, and the app and the card company hold a regular price each", () => {
    const app = { regular: 2400, first: 650 };
    it("app 24.00, card company 30.00: the first charge is what card, total and button said at the press, or there is none", async () => {
      await open({ typed: app, charged: app, atCard: 3000 });
      for (let i = 0; i < 3 && !charges().length; i++) {
        const { before, said } = await press();
        if (charges().length) {
          expect(charges()).toEqual([before.total + " usd"]);
          expect(numbers(before)).toEqual(saying(before.total!));
        } else plain(said);
      }
      expect(charges().length).toBeLessThan(2);
    });

    it("they agree: one press, one charge, no extra question", async () => {
      await open({ typed: app, charged: app });
      const { before, said, paid } = await press();
      expect(numbers(before)).toEqual(saying("$6.50"));
      expect(charges()).toEqual(one(650));
      expect({ said, paid }).toEqual({ said: [], paid: true });
    });
  });

  describe("a monthly add-on, one tap on the card just used", () => {
    const priceOf = async () => {
      const { card, lines } = await look(EXTRA);
      const named = (await more().allInnerTexts()).join(" ").match(/\$[\d.]+/)?.[0];
      return { said: named ?? card[0], lines };
    };
    // Every button but the plan card and the one that declines.
    const more = () => shop!.page.locator("button").filter({ visible: true, hasNotText: new RegExp(EXTRA + "|^\\s*No\\b|skip", "i") }).last();
    const done = async () => (await look()).lines.includes(THANKS);
    const extras = () => charges().slice(1);
    const toExtra = async (setup: Setup) => {
      await open(setup);
      await tap(1, true);
      await shop!.page.getByText(EXTRA).filter({ visible: true }).first().waitFor();
      await shop!.page.waitForTimeout(1500);
      expect(charges()).toEqual(one(2999));
    };
    const buy = async () => {
      const seen = await priceOf();
      await more().click();
      await shop!.page.waitForTimeout(3500);
      return seen.said;
    };

    it.each([["the price can still be read", "ok"], ["the price can't be read any more", "fails"]] as const)(
      "paid, but the answer got lost, and %s: pressing again gives the purchase, no second charge", async (_name, mood) => {
        await toExtra({ typed: high, charged: high, addon: { typed: 999, charged: 999 } });
        shop!.side.dropAfterCharge = true;
        await buy();
        expect(shop!.side.dropAfterCharge, "the add-on was charged and its answer lost").toBe(false);
        expect(await done(), "the purchase before the page could hear of it").toBe(false);
        const unheard = await look();
        await picture("add-on-lost");
        shop!.side.prices = mood;
        shop!.side.offline = false;
        expect(unheard.lines.join(" "), "said after the add-on was paid").not.toMatch(/(nothing|not|n[’']t|no\b).{0,25}charge/i);
        for (let i = 0; i < 3 && !await done(); i++) {
          expect((await look()).lines.join(" "), "said after the add-on was paid").not.toMatch(/(nothing|not|n[’']t|no\b).{0,25}charge/i);
          await buy();
        }
        await picture("add-on-lost-" + mood);
        expect(extras()).toEqual(one(999));
        expect((await look()).lines).toContain(THANKS);
      });

    it.each([["typed 9.99, charged 12.99", 999, 1299], ["typed 12.99, charged 9.99", 1299, 999]])(
      "%s: never charged at another amount than the buyer read at the press", async (_name, typed, charged) => {
        await toExtra({ typed: high, charged: high, addon: { typed, charged } });
        let said: string | undefined;
        for (let i = 0; i < 3 && !extras().length && !await done(); i++) said = await buy();
        await picture("add-on-differs-" + typed);
        expect(extras()).toEqual([said + " usd"]);
      });
  });

  describe("the PayPro way, and the offer's price is changed in the CMS while the page stands open", () => {
    const pay = async () => { await tap(1, true); await shop!.page.waitForTimeout(3500); };
    it.each([["it rises", 3499], ["it falls", 1999]])("%s: the press doesn't open PayPro under the old amount", async (_name, cents) => {
      const { side, reprice } = await open({ typed: high, charged: high, payproTyped: high, payproOpens: true, source: "offer" });
      await reprice(cents);
      const { before, said } = await press();
      await picture("paypro-changed-" + cents);
      expect(before.total).toBe("$29.99");
      expect(side.payproOpened, "PayPro opened under 29.99").toBe(0);
      plain(said);
      await shows(dollars(cents));
      await pay();
      expect(side.payproOpened).toBe(1);
      expect(charges()).toEqual([]);
    });

    it("the same price: opens at the first press", async () => {
      const { side } = await open({ typed: high, charged: high, payproTyped: high, payproOpens: true, source: "offer" });
      await pay();
      expect(side.payproOpened).toBe(1);
    });
  });

  describe("the wallet button", () => {
    const wallet = async () => {
      await shop!.page.locator("[data-stand-in-wallet]").click();
      await shop!.page.waitForTimeout(4000);
    };
    it("typed 24.99, charged 29.99: the wallet's own sheet and the charge say 29.99", async () => {
      const { side } = await open({ typed: low, charged: high, wallet: true });
      await wallet();
      const told = side.walletSheets.filter(cents => cents !== null);
      expect(told).toEqual(told.map(() => 2999));
      expect(charges()).toEqual(one(2999));
    });
    it("the price rises after the page opened: the press in the wallet charges nothing", async () => {
      const { plan } = await open({ typed: high, charged: high, wallet: true });
      plan.price = { regular: 3499 };
      await wallet();
      expect(charges()).toEqual([]);
    });
  });
});
