import { expect } from "vitest";

// S0-0362 (5): an add-on that renews says so. Takes exactly that one line out; the rest is compared with the old capture.
export function withoutAddonRenewal(html: string, mode: string): string {
  const line = /<small data-l9-renewal="" class="lg-legal" style="[^"<>]*">Renews at \$[\d,]+\.\d\d every \d+ (?:week|month)s?\.<\/small>/g;
  expect(html.match(line) ?? []).toHaveLength(mode === "one_tap" ? 1 : 0);
  return html.replace(line, "");
}
