import type { Locator, Page } from "playwright";
import { judge, labels, picture, twice } from "./cms-design";
import { settle } from "./dyn-t244-offer";
import { add, setFold, summary } from "./dyn-t282";
import type { Check } from "./dyn-t441-cases";

export const panel = (p: Page, name: string) => summary(p, name).locator("..");
export const focus = (at: Locator) => at.evaluate((e: any) => e === (globalThis as any).document.activeElement || e.contains((globalThis as any).document.activeElement));
export const field = (p: Locator | Page, name: string) => p.locator('[name="' + name + '"]').first();
export const rect = async (at: Locator) => {
  const b = await at.boundingBox();
  if (!b) throw Error("not drawn " + at.toString());
  return { ...b, end: b.y + b.height };
};
export async function design(at: Locator, name: string, check: Check) {
  const p = at.page(), root = "[data-t441-region]";
  await settle(p);
  await at.evaluate((e: any) => e.setAttribute("data-t441-region", ""));
  try {
    const findings = [...await judge(p, { root, panelSpacing: true }), ...twice(await labels(p, root))];
    const overflow = await at.evaluate((e: any) => [e, ...e.querySelectorAll("*")].filter(x =>
      x.clientWidth && !x.matches("input,textarea,select") && x.scrollWidth > x.clientWidth + 1 &&
      ["auto","hidden","scroll","clip"].includes((globalThis as any).getComputedStyle(x).overflowX)).map(x => x.tagName + " " + x.scrollWidth + "/" + x.clientWidth));
    check(name, overflow, "no clipping or horizontal scrolling", !overflow.length);
    for (const f of findings) check(name, f.says, f.rule, false);
    await picture(p, "t441-" + name);
  } finally { await at.evaluate((e: any) => e.removeAttribute("data-t441-region")); }
}
export async function purchase(p: Page) {
  await setFold(p, "Purchase labels", true);
  const at = panel(p, "Purchase labels");
  if (!await field(at,"label_name").count()) await add(p, "label");
  await field(at,"label_name").fill("funnel_source");
  return at;
}
export async function short(at: Locator, check: Check) {
  const info = await at.evaluate((e: any) => {
    const r = (globalThis as any).document.createRange(); r.selectNodeContents(e);
    return { text: e.innerText.trim(), lines: new Set(Array.from(r.getClientRects(), (b: any) => b.top)).size };
  });
  check("type", info, "a visible single line shorter than 13 words", info.lines === 1 && !!info.text && info.text.split(/\s+/).length < 13);
}
export async function labelsLook(at: Locator, width: number, name: string, check: Check) {
  const heads = await at.locator("th:visible").evaluateAll((es:any[]) => es.map(e => (globalThis as any).getComputedStyle(e).backgroundColor));
  check(name, heads, "white or transparent headers", heads.every(c => ["rgb(255, 255, 255)", "rgba(0, 0, 0, 0)"].includes(c)));
  const row = field(at, "label_name").locator("xpath=ancestor::*[self::tr or @data-l8-label][1]");
  const cells = await row.locator("td:visible").all();
  if (width === 390 && cells.length) {
    const bounds = await Promise.all(cells.map(rect));
    check(name, bounds, "stacked cells inside 390", bounds.every((b,i) => b.x >= 0 && b.x+b.width <= 390 && (!i || b.y >= bounds[i-1]!.end-1)));
  }
  await design(at, name, check);
}
