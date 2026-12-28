// T344.1: Here's own wire over the two windows of T278: the next Save refused before the server, or without any connection.
import type { Page } from "playwright";
import { field, plans } from "./dyn-t242-offer";
import { openTwo, planA, saveButton, setPriceA, standing, until, STOP, type Two } from "./dyn-t278";

export const REFUSED = "Not saved. Try again.";
export interface Wire { two: Two; page: Page; sent: { body: string; match: string | null; how: string }[]; refuseNext(): void; offline(on: boolean): void }
export async function openWire(width: 390 | 1280): Promise<Wire> {
  const two = await openTwo(width), sent: Wire["sent"] = []; let refuse = false, off = false;
  await two.page.route(/\/api\/admin\/leadgen\/dyn\/l8\/offers\//, async route => {
    const r = route.request(), write = r.method() !== "GET", how = off ? "no connection" : refuse && write ? "refused" : "passed";
    if (write) { sent.push({ body: r.postData() ?? "", match: r.headers()["if-match"] ?? null, how }); refuse = false; }
    if (how === "no connection") return route.abort("internetdisconnected");
    if (how === "refused") return route.fulfill({ status: 422, contentType: "application/json", body: JSON.stringify({ error: "x".repeat(200) }) });
    return route.fallback();
  });
  return { two, page: two.page, sent, refuseNext() { refuse = true; }, offline(on) { off = on; } };
}
export const priceA = (page: Page) => field(planA(page), "Regular price").inputValue();
/** Presses Save and waits until the page says these words and is no longer saving; "" or what it says instead. */
export async function save(page: Page, words: string, times = 1): Promise<string> {
  const button = saveButton(page);
  if (times === 2) await button.dblclick(); else await button.click();
  await page.waitForTimeout(300);
  const right = await until(page, async () => { const s = await standing(page); return s.says.includes(words) && !s.saving ? 1 : 0; }, n => n > 0, STOP);
  const s = await standing(page);
  return right && s.says.includes(words) ? "" : `"${words}" expected, the page says "${s.says}"`;
}
export { plans, setPriceA };
