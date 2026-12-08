import type { LgDynRuntime } from "../../client/hooks";

declare const window: Window & { __LG_DYN__: LgDynRuntime };

// A hidden answer is read from the L2 page memory on each use and never stored.
// Undefined means the reference is not a hidden answer on this page.
export function secretValue(ref: string): string | undefined {
  let secret: string | undefined;
  window.__LG_DYN__.actions["l2.secret"]?.({ ref, use(value: string | undefined) { secret = value; } });
  return secret;
}

export function secretText(ref: string): string {
  return secretValue(ref) ?? "";
}
