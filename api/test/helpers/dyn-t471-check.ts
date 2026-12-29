import { isDeepStrictEqual } from "node:util";

function show(value: unknown) {
  return String(JSON.stringify(value) ?? value).replace(/\s+/g, " ").slice(0, 280);
}

export function check(action: string, seen: unknown, expected: unknown, ok = isDeepStrictEqual(seen, expected)) {
  if (!ok) throw new Error(`${action} | saw ${show(seen)} | expected ${show(expected)}`);
}

// Keep independent observations on the same screen even if one is wrong.
export function report(errors: string[], assertion: () => void) {
  try { assertion(); } catch (e) {
    errors.push(String(e instanceof Error ? e.message : e).replace(/\s+/g, " "));
  }
}
export function finish(errors: string[]) {
  if (errors.length) throw new Error(errors.slice(0, 4).join(" / ") + (errors.length > 4 ? " and " + (errors.length - 4) + " more" : ""));
}
