import { timerFormats, type LoadingBars, type LoadingFill, type TimerEnd, type TimerFace } from "./types";
import { funnelColourCss, isFunnelColour } from "../../designs/colour";
import type { DynIssue } from "../registry";

type Predicate = (value: unknown) => boolean;
export const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const oneOf = (...items: string[]): Predicate => value => typeof value === "string" && items.includes(value);
const shortText = (max: number): Predicate => value => typeof value === "string" && [...value].length <= max;

export function readFields<T extends object>(value: unknown, rules: Record<keyof T, Predicate>, path: string, issues: DynIssue[] = []): T | undefined {
  function reject(field: string) {
    issues.push({ path: [path, field].filter(Boolean).join("."), code: "invalid_part_setting", message: "Choose a valid " + (field || "setting").replace(/_/g, " ") + "." });
  }
  if (!isObject(value)) { reject(""); return; }
  const result: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (Object.hasOwn(rules, key) && rules[key as keyof T](item)) result[key] = item;
    else reject(key);
  }
  return result as T;
}
export function timerFace(value: unknown, issues?: DynIssue[]) {
  return readFields<TimerFace>(value, {
    before: shortText(240), under: shortText(240), format: oneOf(...timerFormats), separator: oneOf("colon", "words"),
    colour: isFunnelColour, background: isFunnelColour, size: oneOf("small", "medium", "large"),
  }, "", issues);
}
export function timerEnd(value: unknown, issues?: DynIssue[]) {
  return readFields<TimerEnd>(value, { action: oneOf("go_screen", "hide", "message", "restart"), message: shortText(240),
    screen: key => typeof key === "string" && /^lgs_[A-Za-z0-9_-]{1,64}$/.test(key) }, "", issues);
}
export function loadingFill(value: unknown, issues: DynIssue[]) {
  return readFields<LoadingFill>(value, {
    seconds: n => typeof n === "number" && n >= 0.2 && n <= 60, show: oneOf("none", "percent"), counts: oneOf("with_bar", "off"),
    messages: items => Array.isArray(items) && items.length <= 8 && Array.from(items).every(shortText(120)),
    curve: oneOf("steady", "slows_end", "stops_starts_like_real"),
  }, "props.fill", issues);
}
export function loadingBars(value: unknown, issues: DynIssue[]) {
  return readFields<LoadingBars>(value, { thickness: oneOf("thin", "medium", "thick"),
    order: oneOf("sequence", "together"), tick: flag => typeof flag === "boolean",
    words: oneOf("under"), percent: oneOf("bold_dark"),
    height_px: px => Number.isInteger(px) && Number(px) >= 1 && Number(px) <= 40 }, "props.bars", issues);
}
export function featureColour(node: { design_overrides?: unknown }, issues?: DynIssue[]): string | undefined {
  if (!isObject(node.design_overrides)) return;
  const stored = node.design_overrides.featureColor;
  if (stored === undefined) return;
  if (isFunnelColour(stored)) return funnelColourCss(stored);
  if (typeof stored === "string" && /^#(?:[\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i.test(stored)) return stored;
  issues?.push({ path: "design_overrides.featureColor", code: "invalid_colour", message: "Choose a theme colour or a hex colour." });
}

