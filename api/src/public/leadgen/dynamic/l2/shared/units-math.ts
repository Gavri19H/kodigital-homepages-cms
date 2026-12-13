import type { Units } from "./types";

export type Unit = "a" | "b";

export const UNIT_COUNTRIES = [
  { code: "US", name: "United States" },
  { code: "LR", name: "Liberia" },
  { code: "MM", name: "Myanmar" },
  { code: "GB", name: "United Kingdom" },
  { code: "CA", name: "Canada" },
  { code: "AU", name: "Australia" },
  { code: "NZ", name: "New Zealand" },
  { code: "IE", name: "Ireland" },
] as const;

const CM_PER_INCH = 2.54;
const POUNDS_PER_KG = 2.205;

export function unitLabels(units: Pick<Units, "pair"> & { custom?: { a: string; b: string } }): Record<Unit, string> {
  if (units.pair === "kg_lbs") return { a: "kg", b: "lbs" };
  if (units.pair === "cm_ftin") return { a: "cm", b: "ft + in" };
  const { a, b } = units.custom!;
  return { a, b };
}

// Only the drawing changes. The unit member keys, stored cm and follow links
// continue to use the native pair and its original labels.
export function switchUnits(units: Pick<Units, "switch_order">): Unit[] {
  return units.switch_order === "ba" ? ["b", "a"] : ["a", "b"];
}

export function splitHeight(units: Pick<Units, "pair" | "height_input">): boolean {
  return units.pair === "cm_ftin" && units.height_input !== "inches";
}

export function switchLabel(units: Pick<Units, "pair" | "height_input" | "switch_label_b">,
  names: Record<Unit, string>, unit: Unit, compact: boolean): string {
  if (unit === "a") return names.a;
  if (units.switch_label_b) return units.switch_label_b;
  if (units.pair === "cm_ftin") {
    if (!splitHeight(units)) return "in";
    if (compact) return "ft";
  }
  return names.b;
}

// Ready value with the name of the unit the visitor chose for a number question.
export const UNIT_CHOSEN_PREFIX = "ready:unitlabel_";
export const UNIT_EXACT_PREFIX = "ready:exact_";

// The feet-and-inches unit is named ft, as the live funnel records it.
export function unitName(units: Units, unit: Unit): string {
  return units.pair === "cm_ftin" && unit === "b" ? (splitHeight(units) ? "ft" : "in") : unitLabels(units)[unit];
}

// L1 uses plain inches as its conversion factor and formats feet itself.
export function alternatePerBase(units: Units): number {
  if (units.pair === "kg_lbs") return POUNDS_PER_KG;
  if (units.pair === "cm_ftin") return 1 / CM_PER_INCH;
  return units.custom!.factor;
}

function decimal(value: number): number {
  return Number(value.toPrecision(15));
}

export function roundToStep(value: number, step = 1, base = 0): number {
  const spacing = Number.isFinite(step) && step > 0 ? step : 1;
  const steps = Math.round(decimal((value - base) / spacing));
  return decimal(base + steps * spacing);
}

export function toExact(units: Units, unit: Unit, parts: number[]): number {
  const [first = NaN, inches = 0] = parts;
  if (unit !== "b") return first;
  if (units.pair === "cm_ftin") return splitHeight(units) ? first * 30.48 + inches * CM_PER_INCH : first * CM_PER_INCH;
  return first / alternatePerBase(units);
}

export function toStored(units: Units, unit: Unit, parts: number[], step = 1, base = 0): number {
  return roundToStep(toExact(units, unit, parts), step, base);
}

export function fromStored(units: Units, unit: Unit, stored: number): number[] {
  if (unit === "a") return [stored];
  if (units.pair === "cm_ftin") {
    const inches = Math.round(stored / CM_PER_INCH);
    if (!splitHeight(units)) return [inches];
    const feet = Math.floor(inches / 12);
    return [feet, inches - feet * 12];
  }
  const value = stored * alternatePerBase(units);
  return [units.pair === "kg_lbs" ? Math.round(value) : decimal(value)];
}

export function startUnit(units: Pick<Units, "start" | "b_countries">, country?: unknown): Unit {
  if (units.start !== "country") return units.start;
  const countries = units.b_countries ?? ["US", "LR", "MM"];
  return typeof country === "string" && countries.includes(country.toUpperCase()) ? "b" : "a";
}

export function convertNumbersInText(text: string, units: Units, unit: Unit): string {
  if (unit === "a") return text;
  const { a } = unitLabels(units);
  const b = unitName(units, "b");
  // Consume an authored base-unit suffix too. Labels may contain punctuation.
  const suffix = a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const number = /[+-]?(?:(?:\d{1,3}(?:,\d{3})+(?!\d)|\d+)(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?/;
  // Keep a range's first hyphen with its lower limit so the next limit keeps its own sign.
  const limits = new RegExp(`(${number.source})(?:[ \\t]*${suffix}(?!\\w))?(-?)`, "gi");
  return text.replace(limits, (match, raw: string, hyphen: string) => {
    const [first, inches] = fromStored(units, unit, Number(raw.replace(/,/g, "")));
    if (!Number.isFinite(first)) return match;
    const displayed = inches === undefined ? `${first} ${b}` : `${first} ft ${inches} in`;
    return displayed + hyphen;
  });
}
