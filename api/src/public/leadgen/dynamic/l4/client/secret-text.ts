import type { LgDynRuntime } from "../../client/hooks";

declare const window: Window & { __LG_DYN__: LgDynRuntime };

// A hidden answer is read from the L2 page memory on each use and never stored.
export function secretText(ref: string): string {
  let secret: string | undefined;
  window.__LG_DYN__.actions["l2.secret"]?.({ ref, use(value: string | undefined) { secret = value; } });
  return secret ?? "";
}
