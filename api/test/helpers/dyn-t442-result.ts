// Collect independent observations on a shared screen before reporting any one of them.
export type Results = Record<string, string[]>;
export function check(rows: Results, key: string, pressed: string, seen: unknown, want: string, ok: boolean) {
  const errors = rows[key] ??= [];
  if (!ok) errors.push(`${pressed} → saw ${JSON.stringify(seen)}, expected ${want}`);
}
export function report(rows: Results, key: string) {
  const errors = rows[key];
  if (!errors) throw Error(`${key} opened → no observation, expected a measured result`);
  if (errors.length) throw Error(errors.join(" | ").replace(/\s+/g, " "));
}
