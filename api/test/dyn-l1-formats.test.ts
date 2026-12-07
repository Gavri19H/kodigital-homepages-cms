import { describe, expect, it } from "vitest";
import { FORMAT_DEFS, formatValue } from "../src/public/leadgen/dynamic/l1/formats";

const english = { locale: "en-US" };
const labels = [
  ["as_is", "As is"], ["whole", "Whole number"], ["dec1", "1 decimal"], ["dec2", "2 decimals"],
  ["percent", "Percent (0.15 → 15%)"], ["thousands", "12,345"], ["compact", "Short (500K)"],
  ["kg_lbs", "kg shown in lbs"], ["lbs_kg", "lbs shown in kg"], ["cm_in", "cm shown in inches"],
  ["cm_ftin", "cm shown in ft + in"], ["unit_visitor", "In the visitor's unit"], ["date_md_long", "March 1"],
  ["date_md_short", "Mar 1"], ["date_long", "March 1, 2027"], ["date_medium", "Mar 01, 2027"],
  ["weekday", "Monday"], ["month", "March"], ["year", "2027"], ["money", "$12.34"], ["money_whole", "$12"],
  ["mmss", "07:04"], ["hmmss", "1:02:03"], ["minutes", "7 min"], ["words", "As words"], ["yesno", "Yes / No"],
];

describe("the format picker", () => {
  it("offers exactly the 26 format ids and labels in plan order", () => {
    expect(FORMAT_DEFS).toHaveLength(26);
    expect(FORMAT_DEFS.map(({ id, label }) => [id, label])).toEqual(labels);
    for (const def of FORMAT_DEFS) expect(def.for.length, def.id).toBeGreaterThan(0);
  });
});

describe("formatValue", () => {
  it.each(["as_is", undefined, "future_format", "constructor", "__proto__"])("keeps values as entered for %s", id => {
    expect(formatValue("003", id, english)).toBe("003");
    expect(formatValue(0, id, english)).toBe("0");
    expect(formatValue(false, id, english)).toBe("false");
    expect(formatValue(["walk", 2, false], id, english)).toBe("walk, 2, false");
    expect(formatValue([], id, english)).toBe("");
  });

  it.each([
    ["whole", "12.5", "13"], ["whole", -1.5, "-1"], ["dec1", -1.25, "-1.2"],
    ["dec1", 12, "12.0"], ["dec2", 3.125, "3.13"], ["dec2", "3.1", "3.10"],
    ["percent", 0.146, "15%"], ["percent", 0, "0%"],
    ["kg_lbs", 70, "154 lbs"], ["lbs_kg", 154, "70 kg"], ["cm_in", 170, "67 in"],
    ["cm_ftin", 170, "5 ft 7 in"], ["cm_ftin", 182, "6 ft 0 in"],
    ["mmss", 424, "07:04"], ["mmss", 0, "00:00"], ["mmss", 3602, "60:02"],
    ["hmmss", 3723, "1:02:03"], ["hmmss", 5, "0:00:05"],
    ["minutes", 361, "7 min"], ["minutes", 0, "0 min"], ["minutes", 60.1, "2 min"],
  ] as const)("formats %s of %s as %s", (id, value, expected) => {
    expect(formatValue(value, id, english)).toBe(expected);
  });

  it.each(["en-US", "es-ES"])("uses %s for grouped numbers and compact notation", locale => {
    const n = 1_234_567.8;
    expect(formatValue(n, "thousands", { locale })).toBe(new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(n));
    expect(formatValue(n, "compact", { locale })).toBe(new Intl.NumberFormat(locale, { notation: "compact" }).format(n));
  });

  it("uses the visitor's unit and rounds after converting", () => {
    const unit = { base: "kg", alt: "lbs", factor: 2.205 };
    expect(formatValue(71.6, "unit_visitor", { ...english, unit: { ...unit, chosen: "base" } })).toBe("72 kg");
    expect(formatValue(71.6, "unit_visitor", { ...english, unit: { ...unit, chosen: "alt" } })).toBe("158 lbs");
    expect(formatValue(0, "unit_visitor", { ...english, unit: { ...unit, chosen: "alt" } })).toBe("0 lbs");
    expect(formatValue(71.6, "unit_visitor", english)).toBe("71.6");
  });

  it("formats currency from a number or an amount with a currency override", () => {
    expect(formatValue(12.34, "money", english)).toBe("$12.34");
    expect(formatValue({ amount: 12.75 }, "money_whole", english)).toBe("$13");
    const locale = "es-ES";
    const amount = 1234.56;
    const ctx = { locale, currency: "EUR" };
    expect(formatValue(amount, "money", ctx)).toBe(new Intl.NumberFormat(locale, { style: "currency", currency: "EUR" }).format(amount));
    const wholeYen = new Intl.NumberFormat(locale, { style: "currency", currency: "JPY", maximumFractionDigits: 0 });
    expect(formatValue({ amount, currency: "JPY" }, "money_whole", ctx)).toBe(wholeYen.format(amount));
    expect(formatValue(0, "money", english)).toBe("$0.00");
  });

  it("looks up exact choice values in visitor order and falls back to each unlabelled value", () => {
    const ctx = { ...english, choices: [
      { value: "walk", label: "Walking" }, { value: 1, label: "Once" },
      { value: "1", label: "Text one" }, { value: false, label: "Rest" },
    ] };
    expect(formatValue("walk", "words", ctx)).toBe("Walking");
    expect(formatValue([false, "1", 1, "other"], "words", ctx)).toBe("Rest, Text one, Once, other");
    expect(formatValue("other", "words", ctx)).toBe("other");
    expect(formatValue(["walk", false], "words", english)).toBe("walk, false");
    expect(formatValue([], "words", ctx)).toBe("");
  });

  it("renders the yes/no labels for boolean, number and text answers", () => {
    for (const no of [false, 0, "", "false", "0"]) expect(formatValue(no, "yesno", english)).toBe("No");
    for (const yes of [true, 1, "true", "1", "walk"]) expect(formatValue(yes, "yesno", english)).toBe("Yes");
  });

  it("handles invalid dates, nonnumeric arithmetic inputs and malformed locale or currency codes", () => {
    for (const invalid of ["2027-02-29", "2027-03-32", "3/1/2027", "2027-03-01T12:00:00Z", 0]) {
      expect(formatValue(invalid, "date_long", english)).toBe("");
    }
    for (const invalid of ["none", " ", false, [], [1], {}]) expect(formatValue(invalid, "whole", english)).toBe("");
    expect(formatValue({ amount: "bad", currency: "EUR" }, "money", english)).toBe("");
    expect(formatValue({ amount: 1, currency: "?" }, "money", english)).toBe("");
    expect(formatValue(123, "compact", { locale: "invalid_locale" })).toBe("");
  });
});

const dateCases: Array<[string, Intl.DateTimeFormatOptions]> = [
  ["date_md_long", { month: "long", day: "numeric" }],
  ["date_md_short", { month: "short", day: "numeric" }],
  ["date_long", { month: "long", day: "numeric", year: "numeric" }],
  ["date_medium", { month: "short", day: "2-digit", year: "numeric" }],
  ["weekday", { weekday: "long" }], ["month", { month: "long" }], ["year", { year: "numeric" }],
];

describe.each(["en-US", "es-ES"])("UTC date formats for %s", locale => {
  it.each(dateCases)("%s uses the requested date parts", (id, options) => {
    const expected = new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" });
    expect(formatValue("2027-03-01", id, { locale })).toBe(expected.format(Date.UTC(2027, 2, 1)));
    expect(formatValue("2028-02-29", id, { locale })).toBe(expected.format(Date.UTC(2028, 1, 29)));
  });
});

describe("missing values and overflow", () => {
  it.each(FORMAT_DEFS)("$id produces display text without leaking invalid numeric or missing values", ({ id }) => {
    expect(formatValue(null, id, english)).toBe("");
    expect(formatValue(undefined, id, english)).toBe("");
    const ctx = { ...english, unit: { base: "kg", alt: "lbs", factor: 2.205, chosen: "alt" as const } };
    for (const value of [
      NaN, Infinity, -Infinity, Number.MAX_VALUE, "NaN", "undefined", "Infinity", "unanswered",
      { amount: Infinity, currency: "USD" }, [null, undefined, NaN, Infinity],
    ]) {
      const output = formatValue(value, id, ctx);
      expect(typeof output).toBe("string");
      expect(output).not.toMatch(/NaN|undefined|Infinity|∞/);
    }
  });
});
