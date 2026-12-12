import { escapeHtml } from "../../../../editor/sanitize";
import { funnelColourCss } from "../../designs/colour";
import { clockUnits, type TimerFace } from "../r6-p12/types";
import { formatValue } from "../l1/formats";
import { readTimerProps, type TimerLook } from "./model";

const card = "var(--lg-dyn-role-card_background,var(--lg-card))";
const brand = "var(--lg-dyn-role-brand_primary,var(--lg-primary))";
const border = "var(--lg-dyn-role-border,var(--lg-border))";
const text = "var(--lg-dyn-role-text_primary,var(--lg-text))";

export function timerText(seconds: number, face?: TimerFace): string {
  if (face?.format || face?.separator === "words") {
    const units = clockUnits(face.format ?? (seconds >= 3600 ? "hmmss" : "mmss"));
    const values = { hours: Math.floor(seconds / 3600), minutes: Math.floor(seconds / 60), seconds };
    if (units.includes("hours")) values.minutes %= 60;
    if (units.length > 1) values.seconds %= units.includes("minutes") ? 60 : 3600;
    if (face.format === "minutes") values.minutes = Math.ceil(seconds / 60);
    return units.map((unit, index) => {
      const n = values[unit];
      if (face.separator === "words") return n + " " + (n === 1 ? unit.slice(0, -1) : unit);
      return String(n).padStart(index || (units.length > 1 && unit === "minutes") ? 2 : 1, "0");
    }).join(face.separator === "words" ? " " : ":");
  }
  return formatValue(seconds, seconds >= 3600 ? "hmmss" : "mmss", { locale: "en" });
}

// Clock text comes exclusively from the numeric mmss / hmmss formatter.
export function renderTimerDigits(look: TimerLook, clock: string): string {
  let style = "";
  if (look === "boxes" || look === "flip_cards") {
    const surface = look === "boxes" ? card : `linear-gradient(to bottom,${card} calc(50% - 1px),${border} calc(50% - 1px),${border} 50%,${card} 50%)`;
    style = ` style="display:grid;place-items:center;min-width:1.05em;height:1.45em;background:${surface};border:1px solid ${border};border-radius:var(--lg-radius-sm,.25rem)"`;
  }
  return Array.from(clock, digit => !/\d/.test(digit) ? `<span>${escapeHtml(digit)}</span>` : `<span data-lg-timer-digit${style}>${digit}</span>`).join("");
}

type TimerDefinition = { id: string; seconds: number };

// The section renderer passes only the node. A caller with Values definitions can paint the same face immediately.
export function renderTimer(node: { props?: unknown }, definitions?: readonly TimerDefinition[], face?: TimerFace): string {
  const props = readTimerProps(node.props);
  const look = props.digits_look ?? "plain";
  const seconds = definitions?.find(def => def.id === props.timer_id)?.seconds;
  const known = typeof seconds === "number" && Number.isFinite(seconds) && seconds >= 0;
  const clock = known ? timerText(seconds, face) : "";
  const height = look === "plain" ? "2.25rem" : "3rem";
  let faceStyle = "display:flex;align-items:center;justify-content:center";
  if (look === "boxes" || look === "flip_cards") faceStyle += ";gap:.12em";
  if (look === "banner") {
    faceStyle += `;padding-block:.2em;background:${card};border-inline-start:.25rem solid ${brand}`;
  }
  const bar = look === "bar_empties"
    ? `<div style="height:.3rem;margin-top:.25rem;background:${border};overflow:hidden;border-radius:1rem"><div data-lg-timer-fill style="height:100%;width:${known && seconds > 0 ? 100 : 0}%;background:${brand}"></div></div>`
    : "";
  const size = face?.size === "small" ? "1rem" : face?.size === "medium" ? "1.25rem" : "1.5rem";
  const ink = face?.colour ? funnelColourCss(face.colour) : text;
  const background = face?.background ? ";background:" + funnelColourCss(face.background) : "";
  const copy = (field: "before" | "under") => face?.[field] ? `<span data-lg-timer-${field} style="font-size:.8125rem;line-height:1.3">${escapeHtml(face[field]!)}</span>` : "";
  return `<div data-lg-timer="${look}" role="timer"${clock ? ` aria-label="${clock}"` : ' aria-hidden="true"'} style="display:grid;align-content:center;width:100%;${face?.before || face?.under ? "min-height" : "height"}:${height};color:${ink};font-size:${size};line-height:1;font-variant-numeric:tabular-nums${background}">` +
    copy("before") + `<div data-lg-timer-face aria-hidden="true"${clock ? "" : " hidden"}><div data-lg-timer-digits dir="ltr" style="${faceStyle}">${renderTimerDigits(look, clock)}</div>${bar}</div>` + copy("under") + "</div>";
}
