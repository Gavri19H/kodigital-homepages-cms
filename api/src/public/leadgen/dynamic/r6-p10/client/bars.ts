import { funnelColourCss as roleColour } from "../../../designs/colour";
import type { LgDynRuntime } from "../../client/hooks";
import type { VisualCtx } from "../../l6/client/core";
import type { BarChartOptions } from "../bars";

declare const window: Window & { __LG_DYN__: LgDynRuntime };
type Bar = NonNullable<VisualCtx["props"]["bars"]>["items"][number];
type Candidate = { item: Bar; label: string; value?: number; visible: boolean };

function linkedChoices(rule: Bar["conditional"], fields: ReadonlySet<string>): string[] {
  if (!rule) return [];
  if ("conditions" in rule) return rule.conditions.flatMap(child => linkedChoices(child, fields));
  if (!fields.has(rule.when)) return [];
  if (rule.op === "eq" && rule.value !== undefined) return [String(rule.value)];
  return rule.op === "in" && Array.isArray(rule.values) ? rule.values.map(String) : [];
}

// Only linked rows take each other's slots. An unrelated age or baseline row stays where the person put it.
function sortByTaps<T extends Candidate>(rows: T[], answer: string, ctx: VisualCtx): T[] {
  const raw = window.__LG_DYN__.vars(answer);
  const tapped = Array.isArray(raw) ? raw.map(String) : [];
  const question = ctx.question?.(answer);
  const fields = new Set([answer, answer.slice(7)]);
  for (const field of [question?.question_key, question?.internal_field, question?.question_id]) {
    if (field) fields.add(field);
  }
  const linked = rows.flatMap((row, slot) => {
    const explicit = row.item.tap_value;
    const values = explicit === undefined ? linkedChoices(row.item.conditional, fields) : [explicit];
    if (!values.length) {
      const choice = question?.choices?.find(item => String(item.value) === row.item.label || item.label === row.item.label);
      if (choice) values.push(String(choice.value));
    }
    if (!values.length) return [];
    const ranks = values.map(value => tapped.indexOf(value)).filter(rank => rank >= 0);
    if (explicit !== undefined && !ranks.length) row.visible = false;
    return [{ row, slot, rank: ranks.length ? Math.min(...ranks) : Infinity }];
  });
  const ordered = [...rows];
  const slots = linked.map(link => link.slot);
  linked.sort((a, b) => a.rank - b.rank || a.slot - b.slot);
  linked.forEach((link, index) => { ordered[slots[index]!] = link.row; });
  return ordered;
}

function selectBars<T extends Candidate>(rows: T[], ctx: VisualCtx, opts: BarChartOptions): T[] {
  const sort = ctx.props.bars?.sort;
  const ordered = sort === "tap_order" && opts.bar_answer ? sortByTaps(rows, opts.bar_answer, ctx) : rows;
  const visible = ordered.filter(row => row.visible);
  if (sort === "biggest_first") visible.sort((a, b) => (b.value ?? -Infinity) - (a.value ?? -Infinity));
  const chosen = visible.slice(0, opts.bar_max);
  // A minimum appends the first hidden bars in their original authored order, independent of the chosen rank.
  const needed = (opts.bar_min ?? 0) - chosen.length;
  if (needed > 0) chosen.push(...rows.filter(row => !row.visible).slice(0, needed));
  return chosen;
}

function barColour(opts: BarChartOptions, item: Bar, rank: number, count: number): string | undefined {
  if (!opts.bar_colour && !opts.bar_ends) return;
  if (opts.bar_colour === "per_bar") {
    if (item.colour) return roleColour(item.colour);
    if (!opts.bar_ends) return;
  }
  const first = roleColour(opts.bar_ends?.first ?? "brand_primary");
  if (opts.bar_colour === "one" || rank === 0 || count < 2) return first;
  const last = roleColour(opts.bar_ends?.last ?? "success");
  if (rank === count - 1) return last;
  return `color-mix(in srgb, ${first} ${100 * (1 - rank / (count - 1))}%, ${last})`;
}

const thickness = { thin: "4px", medium: "8px", thick: "16px" };
function sizeTrack(track: HTMLElement, opts: BarChartOptions, direction: NonNullable<VisualCtx["props"]["bars"]>["direction"],
  inside: boolean): void {
  if (!opts.bar_thickness) return;
  const size = thickness[opts.bar_thickness];
  if (direction === "up") {
    track.style.width = inside ? `min(100%, calc(2ch + ${size}))` : `min(100%, ${size})`;
    if (inside) track.style.minWidth = "0";
  } else if (direction === "behind_label") {
    Object.assign(track.style, { insetBlock: "auto", top: "50%", height: size, transform: "translateY(-50%)" });
  } else if (inside) {
    // A value inside the bar keeps room for its text at every setting.
    track.style.minHeight = `calc(1.2em + ${size})`;
  } else track.style.height = size;
}

function barTiming(opts: BarChartOptions, count: number) {
  if (!count || (opts.bar_grow === undefined && opts.bar_seconds === undefined && opts.bar_gap === undefined)) return;
  const each = opts.bar_seconds ?? 0.8;
  const stride = opts.bar_grow === "together" ? 0 : each + (opts.bar_gap ?? 0.15);
  const seconds = each + (count - 1) * stride;
  return {
    seconds,
    progress(elapsed: number, rank: number, ease?: (value: number) => number): number {
      const part = Math.max(0, Math.min(1, (elapsed * seconds - rank * stride) / each));
      return ease ? ease(part) : part;
    },
  };
}

function barGradient(opts: BarChartOptions, up: boolean): string {
  const first = roleColour(opts.bar_ends?.first ?? "brand_primary");
  const last = roleColour(opts.bar_ends?.last ?? "success");
  return `linear-gradient(to ${up ? "top" : "right"}, ${first}, ${last})`;
}

export const barEffects = { selectBars, barColour, barGradient, roleColour, sizeTrack, barTiming };
