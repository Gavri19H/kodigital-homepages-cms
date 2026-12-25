import raw from "./table.json";

/**
 * The one table of the test scripts (contract 28.B P7): limits, special cases and expected results that no rule covers.
 * Data only. `expected` comes from the contract's text (`line`), never from the code.
 * kind limit: the script takes only values inside min to max (and only `values`, where given).
 * kind case: run as it stands: setting at `start`, then `value`, at `width` in `place`; `see` must be `expected`.
 * kind person: no script can judge it; it is listed as NOT CHECKED with `why`.
 */
export type Place = "page" | "canvas" | "play" | "preview" | "editor";
export type Row = {
  setting: string; kind: "limit" | "case" | "person"; line: string;
  start?: unknown; value?: unknown; width?: 390 | 1280; place?: Place;
  see?: string; expected?: unknown; min?: number; max?: number; step?: number; values?: unknown[];
  with?: Record<string, unknown>; why?: string; ms?: number;
};
/** An escaped bug (28.B B5): kept for good, also when its row became a rule. */
export type Entry = { bug: string; setting: string; line: string; caught_by: "way in" | "rule" | "row" | "person"; since: string };

export const MOST_ROW_MS = 5 * 60_000;
const same = (r: Row) => JSON.stringify([r.setting, r.kind, r.start ?? null, r.value ?? null, r.place ?? null, r.width ?? null, r.see ?? null, r.expected ?? null]);

/** What is wrong with the table itself; an empty list means it may be used. */
export function tableFaults(rows: Row[]): string[] {
  const seen = new Set<string>(), out: string[] = [];
  for (const r of rows) {
    const k = same(r);
    if (seen.has(k)) out.push(`twice the same: ${k}`);
    seen.add(k);
    if (!r.setting || !r.line) out.push(`no setting or contract line: ${k}`);
    if (r.kind === "case" && (r.expected === undefined || !r.see || r.ms === undefined)) out.push(`a case needs see, expected and measured ms: ${k}`);
    if (r.kind === "person" && !r.why) out.push(`a person's row needs why: ${k}`);
    if (r.kind === "limit" && r.min === undefined && r.max === undefined && !r.values) out.push(`a limit needs min, max or values: ${k}`);
  }
  const ms = rows.reduce((n, r) => n + (r.ms ?? 0), 0);
  if (ms > MOST_ROW_MS) out.push(`all rows together take ${Math.round(ms / 1000)} s, at most ${MOST_ROW_MS / 1000} s are allowed`);
  return out;
}
export const rows = raw.rows as Row[];
export const entries = raw.entries as Entry[];
const faults = tableFaults(rows);
if (faults.length) throw new Error("test/scripts/table.json: " + faults.join("; "));
const limitOf = new Map(rows.filter(r => r.kind === "limit").map(r => [r.setting, r]));
export const limit = (setting: string): Row | undefined => limitOf.get(setting);
/** Keep a wanted number inside the setting's own limits, so that no script flags its own mistake. */
export function inside(setting: string, n: number): number {
  const l = limitOf.get(setting);
  return Math.min(l?.max ?? Infinity, Math.max(l?.min ?? -Infinity, n));
}
export const cases = (place: Place): Row[] => rows.filter(r => r.kind === "case" && (r.place ?? "page") === place);
