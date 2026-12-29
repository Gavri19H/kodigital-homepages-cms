import { expect } from "vitest";
import type { Page } from "playwright";
import { breakIt, judge, labels, noteBreak, picture, twice, type Region } from "./cms-design";
const TABS_AT = ".lg-qgroups > [role=tab]";
const TABBAR: Region = { root: ".lg-qtabs", tabs: ["Screens", "Look", "Logic", "Data", "Launch"], tabsAt: TABS_AT };
async function breaks(p: Page, region: Region, key: string): Promise<string[]> {
  const blind: string[] = [], undo = `document.querySelectorAll("[data-t227-fault]").forEach(e => e.remove())`, add = (html: string) => `document.querySelector(${JSON.stringify(region.root)}).insertAdjacentHTML("beforeend", ${JSON.stringify(html)})`;
  for (const [rule, what, where, put] of [
    ["Funnel editor", "a sixth tab", TABBAR, `document.querySelector(${JSON.stringify(TABS_AT)}).insertAdjacentHTML("afterend", '<div data-t227-fault role=tab>Extra</div>')`],
    ["Words", "a label of five words", region, add("<div data-t227-fault><label>A label with five words</label></div>")], ["Controls", "a slider", region, add("<div data-t227-fault><input type=range></div>")],
    ["Look", "words in another font", region, add('<div data-t227-fault style="font-family:serif !important">Other font</div>')], ["Phone and computer", "words cut off", region, add('<div data-t227-fault style="width:30px;overflow:hidden;white-space:nowrap">Words that are cut off</div>')],
  ] as [string, string, Region, string][]) { let seen = false; for (let i = 0; i < 3 && !seen; i++) seen = await breakIt(p, where, rule, `${key}: ${what}`, put, undo); if (!seen) blind.push(`${rule}: blind for ${what}`); }
  await p.evaluate(add("<div data-t227-fault><label>Twin</label><label>Twin</label></div>")); const red = twice(await labels(p, region.root)).find(f => /twin/i.test(f.says)); await p.evaluate(undo);
  if (red) noteBreak("One place", `${key}: a label twice`, red.says); else blind.push("One place: blind for a label twice"); return blind;
}

// T227.3, T129.5. These are funnel panels, not a part inspector or visitor canvas.
// The reviewer judges Clear. Check the open controls, including their longest stored text.
export async function design(p: Page, root: string, key: string, fits = false) {
  const region = { root, fits };
  await p.evaluate("document.fonts.ready");
  await picture(p, "T451-" + key + "-" + p.viewportSize()!.width);
  const findings = [...await judge(p, TABBAR), ...await judge(p, region), ...twice(await labels(p, root))];
  const wrong = findings.map(f => f.rule + " " + f.says);
  wrong.push(...await breaks(p, region, key));
  if (fits && !await breakIt(p, region, "Minimal", key + " too tall",
    "document.querySelector(" + JSON.stringify(root) + ").insertAdjacentHTML('beforeend','<div data-t451-tall style=\"height:1500px\"></div>')",
    "document.querySelector('[data-t451-tall]')?.remove()")) wrong.push("Minimal missed the tall panel");
  expect.soft(wrong.join(" | "), "Open " + key + " → expected the approved controls and layout").toBe("");
}
