import type { FunnelColour } from "../../../designs/colour";
import { keyedValues } from "./keyed-values";
import { fillPattern, formatMoney, perUnit, type productPrice, type OfferAnswer, type OfferProduct } from "./price";

export type SummarySettings = {
  items?: Record<string, { name?: string; summary_name?: string }>;
  texts?: { discount_line?: string; total?: string; save_line?: string; guarantee?: string; day_total?: string };
  show_save_line?: boolean;
  show_day_total?: boolean;
  // The per-day and save lines show only while the price is discounted.
  only_on_discount?: boolean;
  // The theme supplies the discount and save colour unless this part sets one.
  summary_look?: {
    discount_save_colour?: FunnelColour;
    total_changes?: "jump" | "count_new_price";
    new_price?: "at_once" | "count_down_old_price";
    summary_look?: "lines" | "boxed";
    show_old_new?: boolean;
  };
};
export type SummaryAmount = { kind: "line" | "discount" | "daily" | "total"; amount: string };
type SummaryLine = [part: SummaryAmount | "save", label: string];

const DEFAULT_DISCOUNT_AMOUNT = "\u2212{amount}";
const DEFAULT_DISCOUNT_LABEL = "{list} discount ({%})";
const DEFAULT_DISCOUNT_LINE = DEFAULT_DISCOUNT_LABEL + " " + DEFAULT_DISCOUNT_AMOUNT;

export function buildSummaryLines(
  answer: OfferAnswer, product: OfferProduct, { cents, list, crossed, savingPct }: ReturnType<typeof productPrice>, props: SummarySettings,
  payable?: string,
): SummaryLine[] {
  const money = (value: number) => formatMoney(value, answer.currency);
  const { name = product.name, summary_name = name } = keyedValues(props.items)[product.key] || {};
  const {
    discount_line = DEFAULT_DISCOUNT_LINE, total = "Total today:", save_line = "You save {amount} ({%})", day_total = "Total per day:",
  } = props.texts || {};
  const extras = !props.only_on_discount || crossed !== undefined;
  const values = {
    list: list?.name ?? "",
    pct: savingPct,
    amount: money((crossed ?? cents) - cents),
  };
  const lines: SummaryLine[] = [[{ kind: "line", amount: money(product.regular_cents) }, summary_name]];
  if (crossed !== undefined) {
    // Take the sign from the authored pattern before substituting any list or money.
    // Older patterns contain only a label and use the default signed amount.
    let amountPattern = DEFAULT_DISCOUNT_AMOUNT;
    const label = discount_line.replace(/(\s*)(\(\{amount\}\)|(?:[+\u2212-]\s*)?\{amount\}[+\u2212-]?)(\s*)/,
      (_match, before: string, token: string, after: string) => {
        amountPattern = token;
        return before || after;
      }).trim();
    let wording = label;
    if (!list && label === DEFAULT_DISCOUNT_LABEL) wording = "Introductory discount ({%})";
    else if (/discount\s*$/i.test(values.list)) {
      wording = label.replace(/(\{list\})\s+discount\b/gi, (match, token: string) => token === "{list}" ? token : match);
    }
    lines.push([{ kind: "discount", amount: fillPattern(amountPattern, values) }, fillPattern(wording, values).trim()]);
  }
  if (props.show_day_total && extras && product.interval.unit !== "once") {
    lines.push([{ kind: "daily", amount: money(perUnit(cents, product.interval, "per_day")) }, day_total]);
  }
  // "{amount}" in the Total text places the total inside the sentence.
  const inline = total.includes("{amount}");
  const amount = payable ?? money(cents);
  lines.push([{ kind: "total", amount: inline ? "" : amount }, inline ? total.split("{amount}").join(amount) : total]);
  if (props.show_save_line && crossed !== undefined) lines.push(["save", fillPattern(save_line, values)]);
  return lines;
}
