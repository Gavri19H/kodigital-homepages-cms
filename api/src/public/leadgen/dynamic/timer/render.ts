import { formatValue } from "../l1/formats";
import { readTimerProps, type TimerLook } from "./model";

const card = "var(--lg-dyn-role-card_background,var(--lg-card))";
const brand = "var(--lg-dyn-role-brand_primary,var(--lg-primary))";
const border = "var(--lg-dyn-role-border,var(--lg-border))";
const text = "var(--lg-dyn-role-text_primary,var(--lg-text))";

export function timerText(seconds: number): string {
  return formatValue(seconds, seconds >= 3600 ? "hmmss" : "mmss", { locale: "en" });
}

// Clock text comes exclusively from the numeric mmss / hmmss formatter.
export function renderTimerDigits(look: TimerLook, clock: string): string {
  let style = "";
  if (look === "boxes" || look === "flip_cards") {
    const surface = look === "boxes" ? card : `linear-gradient(to bottom,${card} calc(50% - 1px),${border} calc(50% - 1px),${border} 50%,${card} 50%)`;
    style = ` style="display:grid;place-items:center;min-width:1.05em;height:1.45em;background:${surface};border:1px solid ${border};border-radius:var(--lg-radius-sm,.25rem)"`;
  }
  return Array.from(clock, digit => digit === ":" ? "<span>:</span>" : `<span data-lg-timer-digit${style}>${digit}</span>`).join("");
}

type TimerDefinition = { id: string; seconds: number };

// The section renderer passes only the node. A caller with Values definitions can paint the same face immediately.
export function renderTimer(node: { props?: unknown }, definitions?: readonly TimerDefinition[]): string {
  const props = readTimerProps(node.props);
  const look = props.digits_look ?? "plain";
  const seconds = definitions?.find(def => def.id === props.timer_id)?.seconds;
  const known = typeof seconds === "number" && Number.isFinite(seconds) && seconds >= 0;
  const clock = known ? timerText(seconds) : "";
  const height = look === "plain" ? "2.25rem" : "3rem";
  let faceStyle = "display:flex;align-items:center;justify-content:center";
  if (look === "boxes" || look === "flip_cards") faceStyle += ";gap:.12em";
  if (look === "banner") {
    faceStyle += `;padding-block:.2em;background:${card};border-inline-start:.25rem solid ${brand}`;
  }
  const bar = look === "bar_empties"
    ? `<div style="height:.3rem;margin-top:.25rem;background:${border};overflow:hidden;border-radius:1rem"><div data-lg-timer-fill style="height:100%;width:${known && seconds > 0 ? 100 : 0}%;background:${brand}"></div></div>`
    : "";
  return `<div data-lg-timer="${look}" role="timer"${clock ? ` aria-label="${clock}"` : ' aria-hidden="true"'} style="display:grid;align-content:center;width:100%;height:${height};color:${text};font-size:1.5rem;line-height:1;font-variant-numeric:tabular-nums">` +
    `<div data-lg-timer-face aria-hidden="true"${clock ? "" : " hidden"}><div data-lg-timer-digits dir="ltr" style="${faceStyle}">${renderTimerDigits(look, clock)}</div>${bar}</div></div>`;
}
