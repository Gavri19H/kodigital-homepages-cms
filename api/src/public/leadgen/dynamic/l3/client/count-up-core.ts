export interface NumberToken {
  start: number;
  end: number;
  value: number;
  sign: string;
  decimal: string;
  places: number;
  groups: { mark: string; width: number }[];
}

export function parseNumberTokens(text: string): NumberToken[] {
  const tokens: NumberToken[] = [];
  const numbers = /\d+(?:[.,]\d+)*/g;
  let match: RegExpExecArray | null;
  while ((match = numbers.exec(text)) !== null) {
    let start = match.index;
    let raw = match[0];
    // Keep digits in words such as RV1TXT literal. A numeric quantity can
    // still carry a unit or a compact suffix, as in 500K+.
    if (/[\p{L}\p{M}_]$/u.test(text.slice(Math.max(0, start - 2), start))) continue;
    // A leading decimal in ".75" belongs to the number. Punctuation after
    // a word (as in "total,500") stays with the surrounding text.
    const before = text.charAt(start - 1);
    if ((before === "." || before === ",") && (start === 1 || /[\s(+\u2212-]/.test(text.charAt(start - 2)))) {
      start--;
      raw = before + raw;
    }
    const prefix = text.charAt(start - 1);
    const sign = /^[+\u2212-]$/.test(prefix) && !/\d/.test(text.charAt(start - 2)) ? prefix : "";
    const marks: string[] = raw.match(/[.,]/g) ?? [];
    const digits = raw.split(/[.,]/);
    const hasDecimal = (marks.includes(",") && marks.includes("."))
      || (marks.length === 1 && digits[digits.length - 1]!.length !== 3);
    const decimal = hasDecimal ? marks.pop()! : "";
    const fraction = hasDecimal ? digits.pop()! : "";
    const magnitude = Number(digits.join("") + "." + fraction);
    if (!Number.isFinite(magnitude)) continue;

    // Work from the units end so a shorter intermediate keeps the authored
    // grouping, including group widths such as those in 12,34,567.
    const groups = marks.map((mark, i) => ({ mark, width: digits[i + 1]!.length })).reverse();
    tokens.push({
      start: start - sign.length, end: numbers.lastIndex, sign,
      value: sign === "-" || sign === "\u2212" ? -magnitude : magnitude,
      decimal, places: fraction.length, groups,
    });
  }
  return tokens;
}

function formatValue(value: number, token: NumberToken): string {
  const magnitude = Math.abs(value);
  // toFixed switches to exponent notation at 1e21 and accepts at most 100 places.
  const fixed = magnitude >= 1e21
    ? magnitude.toLocaleString("en-US", { useGrouping: false, maximumFractionDigits: 0 })
    : magnitude.toFixed(Math.min(token.places, 100));
  const [integer, fraction = ""] = fixed.split(".");
  let whole = integer!;
  let grouped = "";
  for (let i = 0; token.groups.length; i++) {
    const { mark, width } = token.groups[Math.min(i, token.groups.length - 1)]!;
    if (whole.length <= width) break;
    grouped = mark + whole.slice(-width) + grouped;
    whole = whole.slice(0, -width);
  }
  const sign = value < 0 ? (token.sign === "\u2212" ? "\u2212" : "-") : (token.sign === "+" ? "+" : "");
  return sign + whole + grouped + token.decimal + fraction.padEnd(token.places, "0");
}

export type CountUpSpeed = "steady" | "slows_end";

// With no endpoints this returns eased progress. For a text value, use the
// original remaining fraction directly so a nonzero start rounds as before.
export function countUpEase(progress: number, speed?: CountUpSpeed, from = 0, to = 1): number {
  const elapsed = Math.max(0, Math.min(1, progress));
  if (speed === "steady") return from * (1 - elapsed) + to * elapsed;
  const remaining = (1 - elapsed) ** 2;
  return from * remaining + to * (1 - remaining);
}

export function countUpText(
  text: string, tokens: readonly NumberToken[], from: number, progress: number, speed?: CountUpSpeed,
): string {
  if (progress >= 1) return text;
  let result = "";
  let cursor = 0;
  for (const token of tokens) {
    if (token.value <= from) continue;
    const value = countUpEase(progress, speed, from, token.value);
    result += text.slice(cursor, token.start) + formatValue(value, token);
    cursor = token.end;
  }
  return result + text.slice(cursor);
}

export interface CountText { original: string; tokens: NumberToken[] }

// "Numbers count one after another": the numbers of all texts form one chain.
// Each number counts from the one before (the first from `from`), so the whole
// chain eases as one count. Text between two numbers appears when the second
// starts; text after the last number appears when the last one starts.
export function countUpInTurn(texts: readonly CountText[], from: number, progress: number, speed?: CountUpSpeed): string[] {
  const values = texts.flatMap(text => text.tokens.map(token => token.value));
  let total = 0;
  let prev = from;
  for (const value of values) {
    total += Math.abs(value - prev);
    prev = value;
  }
  if (progress >= 1 || !(total > 0)) return texts.map(text => text.original);
  let left = countUpEase(progress, speed) * total;
  let turn = 0;
  prev = from;
  while (turn < values.length - 1 && left >= Math.abs(values[turn]! - prev)) {
    left -= Math.abs(values[turn]! - prev);
    prev = values[turn++]!;
  }
  const step = Math.abs(values[turn]! - prev);
  const current = prev + (values[turn]! - prev) * (step ? left / step : 1);
  let index = 0;
  return texts.map(({ original, tokens }) => {
    let out = "";
    let cursor = 0;
    for (const token of tokens) {
      if (index > turn) return out;
      out += original.slice(cursor, token.start)
        + (index++ === turn ? formatValue(current, token) : original.slice(token.start, token.end));
      cursor = token.end;
    }
    return index <= turn || index === values.length ? out + original.slice(cursor) : out;
  });
}
