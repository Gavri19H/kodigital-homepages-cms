import { escapeHtml } from "../../../../editor/sanitize";
import { fieldAppearanceP03 } from "../r6-p03";
import type { Appearance } from "../r6-p03/appearance";
import { numberAppearance, unitCss, unitLinksCss } from "./shared/number-appearance";
import type { DynIssue, DynOptionGroupDef } from "../registry";
import { CHOICE_UNITS_KEY, L2_CHOICE_TYPES, L2_KEYS, type ChoiceUnits, type NumberLook, type Units } from "./shared/types";
import { alternatePerBase, UNIT_COUNTRIES, unitLabels, splitHeight, switchLabel, switchUnits } from "./shared/units-math";
import { lookAttrs } from "../../look/css";

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function invalid(path: string, message: string): DynIssue {
  return { path, code: "invalid_units", message };
}

function validLabel(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "" && [...value].length <= 8;
}

function readUnits(value: unknown, node: Record<string, unknown>): Units | DynIssue {
  if (!isRecord(value)) return invalid("", "Choose a unit pair and a starting unit.");
  const { pair, start, custom, b_countries, follow, switch_look } = value;
  if (pair !== "kg_lbs" && pair !== "cm_ftin" && pair !== "custom") {
    return invalid("pair", "Choose kg / lbs, cm / ft + in, or a custom pair.");
  }
  if (start !== "a" && start !== "b" && start !== "country") {
    return invalid("start", "Start in the first unit, the second unit, or choose by country.");
  }
  const units: Units = { pair, start };
  if (node.type === "NumberInputQuestion") {
    if (value.height_input !== undefined) {
      if (value.height_input !== "inches") return invalid("height_input", "Choose Feet and inches or Inches only.");
      if (pair === "cm_ftin") units.height_input = "inches";
    }
    if (value.switch_order !== undefined) {
      if (value.switch_order !== "ba") return invalid("switch_order", "Choose which unit goes on the left.");
      units.switch_order = "ba";
    }
    if (value.switch_label_b !== undefined) {
      if (typeof value.switch_label_b !== "string" || !value.switch_label_b.trim() || [...value.switch_label_b].length > 24) {
        return invalid("switch_label_b", "Enter a switch label of 1 to 24 characters.");
      }
      units.switch_label_b = value.switch_label_b;
    }
  }
  if (pair === "custom" || custom !== undefined) {
    if (!isRecord(custom)) return invalid("custom", "Enter both unit labels and their conversion factor.");
    const { a, b, factor } = custom;
    if (!validLabel(a)) return invalid("custom.a", "Enter 1 to 8 characters for the first unit.");
    if (!validLabel(b)) return invalid("custom.b", "Enter 1 to 8 characters for the second unit.");
    if (typeof factor !== "number" || !Number.isFinite(factor) || factor <= 0 || factor > 1_000_000) {
      return invalid("custom.factor", "Enter how many second units make one first unit, above 0 and up to 1,000,000.");
    }
    units.custom = { a, b, factor };
  }
  if (b_countries !== undefined) {
    if (start !== "country" || !Array.isArray(b_countries)) {
      return invalid("b_countries", "Choose countries from the list when starting by country.");
    }
    const countries: string[] = [];
    for (const [index, code] of b_countries.entries()) {
      if (!UNIT_COUNTRIES.some(country => country.code === code)) {
        return invalid(`b_countries[${index}]`, "Choose a country from the list.");
      }
      countries.push(code);
    }
    units.b_countries = countries;
  }
  if (follow !== undefined) {
    if (typeof follow !== "string" || !/^[A-Za-z0-9_.-]{1,64}$/.test(follow) || follow === node.internal_field) {
      return invalid("follow", "Choose another number question from the list to share its unit choice.");
    }
    units.follow = follow;
  }
  if (switch_look !== undefined) {
    if (switch_look !== "hidden" && switch_look !== "segmented" && switch_look !== "text_links") {
      return invalid("switch_look", "Choose Hidden, Segmented, or Text links for the unit switch.");
    }
    units.switch_look = switch_look;
  }
  if (value.switch_place !== undefined) return invalid("switch_place", "Only choice questions can set where the unit switch sits.");
  return units;
}

// A choice question shares the number settings (pair, start, countries, follow and switch look). Its
// custom pair needs only the two names, and each answer may have a second-unit label.
function readChoiceUnits(value: unknown, node: Record<string, unknown>): ChoiceUnits | DynIssue {
  if (!isRecord(value)) return invalid("", "Choose a unit pair and a starting unit.");
  const { custom, labels, switch_place, ...shared } = value;
  if (custom !== undefined && !isRecord(custom)) return invalid("custom", "Enter both unit labels.");
  const read = readUnits(custom === undefined ? shared : { ...shared, custom: { ...custom, factor: 1 } }, node);
  if ("code" in read) return read;
  const { custom: names, ...rest } = read;
  const units: ChoiceUnits = { ...rest, ...(names && { custom: { a: names.a, b: names.b } }), labels: {} };
  if (switch_place !== undefined) {
    if (switch_place !== "above_answers" && switch_place !== "under_headline") {
      return invalid("switch_place", "Place the unit switch above the answers or under the headline.");
    }
    units.switch_place = switch_place;
  }
  if (!isRecord(labels)) return invalid("labels", "Enter the answers in the second unit.");
  const values = new Set((Array.isArray(node.choices) ? node.choices : [])
    .map(choice => isRecord(choice) ? String(choice.value) : ""));
  for (const [key, text] of Object.entries(labels)) {
    // Words kept for an answer that was later removed are not published.
    if (!values.has(key)) continue;
    if (typeof text !== "string" || !text.trim() || text.length > 120) {
      return invalid(`labels.${key}`, "Enter 1 to 120 characters for the answer in the second unit, or leave it empty.");
    }
    units.labels[key] = text;
  }
  return units;
}

function readLook(value: unknown, node: Record<string, unknown>): NumberLook | { look: "stepper" } | DynIssue {
  const number = node.type === "NumberInputQuestion";
  if (isRecord(value) && Object.keys(value).length === 1) {
    if (value.look === "big") return { look: "big" };
    if (number && value.look === "stepper") return { look: "stepper" };
  }
  return { path: "look", code: "invalid_number_look", message: number
    ? "Choose Big number or Stepper − 3 +, or clear the setting."
    : "Choose Big number or clear the setting. Stepper − 3 + is available on Number parts only." };
}

function unitAlignment(node: Record<string, unknown>): Record<string, string> {
  const align = isRecord(node.layout) && node.layout.align;
  return align === "center" || align === "start" || align === "end" ? { "data-l2-align": align } : {};
}

// Script-free previews use the same labels, proxy structure and sizing as the visitor's unit switch.
function previewUnits(value: unknown, node: Record<string, unknown>, html: string, studio: boolean): string {
  const units = readUnits(value, node);
  if ("code" in units || !isRecord(node.props) || !isRecord(node.props.dyn)) return html;
  const dyn = node.props.dyn;
  const appearance = fieldAppearanceP03.project(dyn.field_appearance, node) as Appearance | undefined;
  const big = isRecord(dyn.number_look) && dyn.number_look.look === "big";
  // The classic Studio keeps its own drawing of a plain unit switch.
  if (!studio && dyn.live_value !== true && !appearance && !Object.keys(unitAlignment(node)).length &&
      !units.switch_label_b && !units.switch_order && !units.height_input) return html;
  const active = units.start === "b" ? "b" : "a";
  const names = unitLabels(units);
  const split = splitHeight(units) && active === "b";
  const labels = split ? ["ft", "in"] : [units.height_input && active === "b" ? "in" : names[active]];
  const style = { ...numberAppearance(appearance ?? {}), ...unitAlignment(node) };
  if (big) style["data-l2-look"] = "big";
  Object.assign(style, lookAttrs(node)); // as the page script marks its box (shared/look-mark.ts)
  const attributes = Object.entries(style).map(([key, attr]) => ` ${key}="${escapeHtml(attr)}"`).join("");
  const compact = appearance?.look === "underline" && units.pair === "cm_ftin";
  const buttons = switchUnits(units).map(unit =>
    `<button type="button" data-l2-unit="${unit}" aria-pressed="${active === unit}">${escapeHtml(switchLabel(units, names, unit, compact))}</button>`);
  const links = units.switch_look === "text_links";
  const toggle = units.switch_look === "hidden" ? "" :
    `<span data-l2-units="${links ? "text_links" : ""}">${buttons.join(links ? " · " : "")}</span>`;
  const placeholder = typeof node.props.placeholder === "string" ? node.props.placeholder : big && appearance?.unit_position === "beside" ? "0" : "";
  const digits = labels.map(label => {
    const suffix = appearance?.unit_position || appearance?.unit_size || appearance?.unit_colour
      ? `<span class="l2-unit-label">${escapeHtml(label)}</span>` : escapeHtml(label);
    return `<input class="lg-input" type="number" data-l2-proxy="${split ? label : "value"}" placeholder="${escapeHtml(placeholder)}">${suffix}`;
  }).join("");
  const display = dyn.live_value === true ? previewValue(labels) : "";
  return html.replace(/<input\b[^<>]*data-lg-input[^<>]*>/, input =>
    input.replace("<input ", '<input data-l2-source="" ') + `<span class="l2-number"${attributes}>${toggle}${display}<span class="l2-digits">${digits}</span></span>`) +
    `<style>[data-l2-source]{display:none!important}${unitCss}${links ? unitLinksCss : ""}</style>`;
}

function previewValue(labels: string[]): string {
  const parts = labels.map(label => label ? `0<small> ${escapeHtml(label)}</small>` : "0");
  return `<span data-l2-live-value aria-hidden="true">${parts.join(" ")}</span>`;
}

export const groups: DynOptionGroupDef[] = [
  {
    lane: "l2",
    key: L2_KEYS.units,
    forTypes: ["NumberInputQuestion"],
    packs: ["l1", "l2-units"],
    serverAttrs: (value, node) => "code" in readUnits(value, node) ? {} : unitAlignment(node),
    previewMarkup(value, node, html, preview) {
      // Play mounts its own switch and proxies next to the original field.
      return preview?.studio && preview.runtime ? html : previewUnits(value, node, html, preview?.studio === true);
    },
    validate(value, node) {
      // The unit-switch preference can precede a unit pair; the projector waits for the pair.
      if (isRecord(value) && Object.keys(value).length &&
          Object.keys(value).every(key => ["switch_look", "switch_label_b", "switch_order", "height_input"].includes(key))) {
        const preferences = readUnits({ pair: "cm_ftin", start: "a", ...value }, node);
        return "code" in preferences ? [preferences] : [];
      }
      const result = readUnits(value, node);
      return "code" in result ? [result] : [];
    },
    project(value, node) {
      const units = readUnits(value, node);
      if ("code" in units) return undefined;
      const { a, b } = unitLabels(units);
      return { ...units, base: a, alt: units.pair === "cm_ftin" ? "in" : b, factor: alternatePerBase(units) };
    },
  },
  {
    lane: "l2", key: "live_value", forTypes: ["NumberInputQuestion"], packs: ["l2-units"],
    validate: value => value === true ? [] : [{ path: "", code: "invalid_live_value", message: "Turn on the live value or clear it." }],
    project: value => value === true ? true : undefined,
    previewMarkup(value, _node, html, preview) {
      // A unit switch draws the display between its buttons and the converted inputs.
      if (value !== true || preview?.runtime || html.includes("data-l2-source")) return html;
      return html.replace(/<input\b[^<>]*data-lg-input[^<>]*>/, input => previewValue([""]) + input);
    },
  },
  {
    lane: "l2",
    key: CHOICE_UNITS_KEY,
    forTypes: L2_CHOICE_TYPES,
    packs: ["l1", "l2-units"],
    validate(value, node) {
      const result = readChoiceUnits(value, node);
      return "code" in result ? [result] : [];
    },
    project(value, node) {
      const units = readChoiceUnits(value, node);
      return "code" in units ? undefined : units;
    },
  },
  {
    lane: "l2",
    key: L2_KEYS.numberLook,
    forTypes: ["NumberInputQuestion", "CurrencyInputQuestion"],
    packs: ["l2-units"],
    valuePacks: value => isRecord(value) && value.look === "stepper" ? ["l1-stepper"] : [],
    validate(value, node) {
      const result = readLook(value, node);
      return "code" in result ? [result] : [];
    },
    project(value, node) {
      const result = readLook(value, node);
      return "code" in result ? undefined : result;
    },
    serverAttrs(value, node): Record<string, string> {
      if (node.type !== "CurrencyInputQuestion") return {};
      const result = readLook(value, node);
      return "look" in result && result.look === "big" ? { "data-l2-look": result.look } : {};
    },
  },
];
