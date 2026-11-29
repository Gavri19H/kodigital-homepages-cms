// FIXES #13: the engine treats a missing (never-set) emergency stop as stopped,
// so the Controls page must say so instead of "Running".
type Item = Record<string, unknown>;
/** Plain-English state for a switch. The engine treats a never-set emergency stop as stopped. */
export function controlStateLabel(item: Item, inverted: boolean): string {
  const on = item.value === true;
  if (inverted) return item.never_set === true ? "Stopped (never set)" : on ? "STOPPED" : "Running";
  return on ? "Enabled" : "Disabled";
}
