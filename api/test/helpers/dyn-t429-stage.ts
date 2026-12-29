import { sectionControl } from "../dyn-section-control";
import { unfold, type Tab } from "./t41-stage";
export async function option(p: Tab, id: string, name: string) {
  await unfold(p, id);
  await sectionControl(p.locator(`[data-insp-control="${id}"]:visible`).first(), name);
}
export function check(action: string, seen: unknown, expected: unknown, ok = JSON.stringify(seen) === JSON.stringify(expected)) {
  if (!ok) throw Error(`${action} — saw ${JSON.stringify(seen)}, expected ${JSON.stringify(expected)}`.replace(/\s+/g, " "));
}
