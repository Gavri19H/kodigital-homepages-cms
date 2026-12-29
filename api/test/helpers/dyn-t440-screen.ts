import type { Page } from "playwright";
import { expect } from "vitest";
import { judge, picture } from "./cms-design";

// The visitor's checkout is funnel content, including the theme and button copy.
export async function checkoutView(page: Page, name: string) {
  await picture(page, name);
  const findings = await judge(page, { root: "body", content: "body" });
  expect.soft(findings, `Open ${name}, saw ${JSON.stringify(findings)}, expected the checkout to fit`).toEqual([]);
}

export function check(action: string, seen: unknown, expected: unknown) {
  expect.soft(seen, `${action}, saw ${JSON.stringify(seen)}, expected ${JSON.stringify(expected)}`).toEqual(expected);
}
