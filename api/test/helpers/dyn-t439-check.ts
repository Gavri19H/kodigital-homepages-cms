import { expect } from "vitest";

export const widths = [390, 1280] as const;

// Report all observations from one journey together. Keep even a multi-line provider
// reply on one line in CI, and compare the original values before formatting them.
export function check(action: string, readings: [boolean, unknown, string][]) {
  const failures = readings.filter(([ok]) => !ok).map(([, seen, wanted]) =>
    "saw " + String(JSON.stringify(seen)).slice(0, 350) + ", expected " + wanted);
  expect(failures.length, [action, ...failures].join(" | ")).toBe(0);
}
