// Values can repeat. The analytics id survives layout changes and shuffling;
// the occurrence distinguishes rows that also share their tracking id.
export function markerRowId(seen: Map<string, number>, value: string, analyticsId: string): string {
  const pair = JSON.stringify([value, analyticsId]);
  const index = seen.get(pair) ?? 0;
  seen.set(pair, index + 1);
  return pair + "#" + index;
}

interface MarkerButton {
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
}

export function markMultiOverrides(
  host: { querySelectorAll(selector: string): ArrayLike<MarkerButton> }, ids: string[], answers = Array.from(host.querySelectorAll("button[data-lg-choice]")),
): void {
  const targets = new Set(ids);
  const seen = new Map<string, number>();
  for (const choice of answers) {
    const id = markerRowId(seen, choice.getAttribute("data-lg-choice")!, choice.getAttribute("data-analytics-id") ?? "");
    if (targets.has(id)) choice.setAttribute("data-multi-own-marker", "");
    else choice.removeAttribute("data-multi-own-marker");
  }
}
