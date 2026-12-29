// Keep each observation independent, even when several cases inspect one open part.
export const widths = [390, 1280] as const;
export type Issues = string[];
export function check(issues: Issues, action: string, seen: unknown, expected: string, ok: boolean) {
  if (!ok) issues.push(`${action} saw ${JSON.stringify(seen)} expected ${expected}`);
}
export async function record(issues: Issues, action: string, read: () => Promise<void>) {
  try { await read(); }
  catch (error) { issues.push(action + " failed " + String(error).split("\n")[0]); }
}
export function report(issues: Issues) {
  if (issues.length) throw Error(issues.join(" | ").replace(/\s+/g, " "));
}
