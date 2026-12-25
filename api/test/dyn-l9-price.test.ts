// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  fillPattern, formatMoney, perUnit, todayPrice, type OfferAnswer, type OfferPriceList,
} from "../src/public/leadgen/dynamic/l9/client/price";

// scout/funnel/src/client/black-friday.ts, in operator order.
const walk = [
  { key: "1_week_trial", weeks: 1, regular: 1590, pay: 620, exit: 492, perDay: 0.89 },
  { key: "4_week", weeks: 4, regular: 2999, pay: 1169, exit: 929, perDay: 0.42 },
  { key: "12_week", weeks: 12, regular: 7790, pay: 2999, exit: 2399, perDay: 0.36 },
];
const usd = { code: "USD", display: "USD", rate: 1, decimals: 2 };
const sale: OfferPriceList = {
  id: "lgpr_bf", key: "bf", name: "Black Friday", kind: "sale", label: "SAVE {%}",
  items: walk.map(plan => ({ product: plan.key, price_cents: plan.pay })),
};
const exit: OfferPriceList = {
  id: "lgpr_exit", key: "exit", name: "Exit offer", kind: "extra", label: "{list} SAVE {%}",
  items: walk.map(plan => ({ product: plan.key, price_cents: plan.exit })),
};

function walkOffer(): OfferAnswer {
  return {
    offer: { id: "lgpo_walk", name: "Walk", provider: "stripe", mode: "test", wallets: { apple_pay: true, google_pay: true } },
    arm: "only_one", ticket: "fixture", currency: usd,
    products: walk.map(({ key, regular, weeks }) => ({
      id: "lgpi_" + key, key, name: key, kind: "subscription", addon: false,
      regular_cents: regular, interval: { unit: "week", count: weeks },
    })),
    price_lists: [sale, exit], applied: { sale: sale.key },
  };
}

function withCode(cents: number): OfferAnswer {
  const answer = walkOffer();
  answer.price_lists.push({
    id: "lgpr_code", key: "link", name: "Link offer", kind: "code", label: "Code {%}",
    items: [{ product: "4_week", price_cents: cents }],
  });
  answer.applied.code = { code: "WALK", kind: "discount", list: "link" };
  return answer;
}

describe("the Walk Checkout prices", () => {
  it.each(walk)("shows the sale total, crossed price, floored badge and daily price for $key", plan => {
    const answer = walkOffer();
    const price = todayPrice(answer, plan.key);
    expect(price).toEqual({
      cents: plan.pay, crossed: plan.regular, savingPct: 61, badge: "SAVE 61%",
      list: { id: sale.id, key: sale.key, name: sale.name, label: sale.label },
    });
    const daily = perUnit(price.cents, { unit: "week", count: plan.weeks }, "per_day");
    const dollars = new Intl.NumberFormat(undefined, { style: "currency", currency: "USD" });
    expect(formatMoney(daily, usd)).toBe(dollars.format(plan.perDay));
  });

  it.each(walk)("shows the applied exit price and 69% savings for $key", plan => {
    expect(todayPrice(walkOffer(), plan.key, exit.key)).toMatchObject({
      cents: plan.exit, crossed: plan.regular, savingPct: 69, badge: "Exit offer SAVE 69%", list: { id: exit.id },
    });
  });

  it.each([
    { code: 1100, winner: "link", cents: 1100 },
    { code: 1200, winner: "bf", cents: 1169 },
    { code: 1169, winner: "bf", cents: 1169 },
    { code: 0, winner: "link", cents: 0 },
  ])("picks $winner with a code price of $code cents", ({ code, winner, cents }) => {
    expect(todayPrice(withCode(code), "4_week")).toMatchObject({ cents, list: { key: winner } });
  });

  it("uses the applied extra even when a matched code is cheaper", () => {
    expect(todayPrice(withCode(800), "4_week", exit.key)).toMatchObject({ cents: 929, list: { id: exit.id } });
  });

  it("requires an extra item for this product and cannot force a sale through the extra key", () => {
    const answer = withCode(800);
    answer.price_lists = answer.price_lists.map(list => list.key === exit.key ? { ...list, items: [] } : list);
    for (const key of [exit.key, sale.key, "unavailable"]) {
      expect(todayPrice(answer, "4_week", key)).toMatchObject({ cents: 800, list: { key: "link" } });
    }
  });

  it("uses the code without a sale and ignores lists the route has not applied", () => {
    const answer = withCode(800);
    delete answer.applied.sale;
    expect(todayPrice(answer, "4_week")).toMatchObject({ cents: 800, list: { key: "link" } });
    expect(todayPrice(answer, "12_week").cents).toBe(7790);
    delete answer.applied.code;
    expect(todayPrice(answer, "4_week").cents).toBe(2999);
  });

  it("falls back from an absent ended sale to the first price, including zero, then regular", () => {
    const answer = walkOffer();
    answer.price_lists = [exit];
    answer.products[0]!.first_cents = 795;
    answer.products[1]!.first_cents = 0;
    expect(todayPrice(answer, "1_week_trial")).toEqual({ cents: 795, crossed: 1590, savingPct: 50 });
    expect(todayPrice(answer, "4_week")).toEqual({ cents: 0, crossed: 2999, savingPct: 100 });
    expect(todayPrice(answer, "12_week")).toEqual({ cents: 7790, savingPct: 0 });
  });
});

describe("display units and labels", () => {
  it("uses 7 days per week, 30 days per month, and 4.345 weeks per month before rounding", () => {
    expect(perUnit(1169, { unit: "week", count: 4 }, "per_day")).toBe(1169 / 28);
    expect(perUnit(1169, { unit: "week", count: 4 }, "per_week")).toBe(1169 / 4);
    expect(perUnit(1850, { unit: "month", count: 2 }, "per_day")).toBe(1850 / 60);
    expect(perUnit(1850, { unit: "month", count: 2 }, "per_week")).toBe(1850 / (2 * 4.345));
  });

  it("uses the total for one-time products and for the total display option", () => {
    for (const shown of ["per_day", "per_week", "total"] as const) {
      expect(perUnit(1850, { unit: "once", count: 1 }, shown)).toBe(1850);
    }
    expect(perUnit(1850, { unit: "month", count: 2 }, "total")).toBe(1850);
  });

  it("converts at 155 JPY per dollar and displays the rounded yen without decimals", () => {
    const yen = new Intl.NumberFormat(undefined, { style: "currency", currency: "JPY" });
    expect(formatMoney(1169, { ...usd, display: "JPY", rate: 155, decimals: 0 })).toBe(yen.format(1812));
    const threeDigits = new Intl.NumberFormat(undefined, { style: "currency", currency: "USD", minimumFractionDigits: 3 });
    expect(formatMoney(125, { ...usd, decimals: 3 })).toBe(threeDigits.format(1.25));
  });

  it("fills each supported placeholder in one pass and preserves variable spans and literal replacement text", () => {
    expect(fillPattern("{list} · SAVE {%} · {amount} ({%}) {{v:plan}} {other}", {
      list: "Black Friday", pct: 61, amount: "$18.30",
    })).toBe("Black Friday · SAVE 61% · $18.30 (61%) {{v:plan}} {other}");
    expect(fillPattern("{list} {amount}", { list: "$& {%}", pct: 61, amount: "$1" })).toBe("$& {%} $1");
  });
});

it.each(["four", undefined])("a code replaces the lower first payment only when it is lower still (renews into %s)", renews_into => {
  const plan = { id: "p", key: "twelve", name: "Twelve", kind: "subscription" as const, addon: false, regular_cents: 5999, first_cents: 4999,
    interval: { unit: "week" as const, count: 12 }, ...(renews_into && { renews_into }) };
  const priced = (price_cents: number) => todayPrice({
    offer: { id: "o", name: "Offer", provider: "stripe", mode: "test", wallets: { apple_pay: false, google_pay: false } },
    currency: usd, products: [plan], arm: "fixed", ticket: "t", applied: { code: { code: "TEN", kind: "discount", list: "ten" } },
    price_lists: [{ id: "l", key: "ten", name: "Ten", kind: "code", items: [{ product: "twelve", price_cents }] }],
  }, "twelve");
  expect(priced(5399)).toMatchObject({ cents: 4999 });
  expect(priced(5399).list).toBeUndefined();
  expect(priced(4499)).toMatchObject({ cents: 4499, list: { id: "l" } });
});
