// T238.3: Checkout's own choices in at most three words. From the page tasks/T238-tester.md alone, in the real editor at 390 and 1280.
import { afterAll, describe, expect, it } from "vitest";
import type { Locator, Page } from "playwright";
import { closeBrowser, hasBrowser } from "./helpers/dyn-t74-shop";
import { line, pressAndHear } from "./helpers/dyn-t238-pieces";
import { choices, choose, design, only, open, reach, reload, setting, shoot, shutOthers, tab, withWorld } from "./helpers/dyn-t238-shop";

const PLACES: [string, string, string, string[], string][] = [["Style", "Size", "Width", ["Fits the screen", "Narrow card"], "Narrow card"], ["Style", "More", "Messages show", ["Below Pay", "Above the form"], "Above the form"],
  ["Animation", "More", "While paying", ["Button spinner", "Dim the form"], ""], ["Animation", "More", "Total change", ["Jump", "Count"], "Count"]];
const guarantee = async (p: Page) => { await tab(p, "Content"); await reach(p, "Guarantee and legal"); return (await setting(p, "Guarantee line")).locator("textarea, input:not([type=hidden]), [contenteditable=true]").filter({ visible: true }).first(); };
const words = (box: Locator) => box.evaluate((e: any) => String(e.value ?? e.innerText).trim());
const loads = async (p: Page) => { await tab(p, "Content"); await only(p, ["After"]); const sw = (await setting(p, "Load on opening")).locator("[role=switch], input[type=checkbox]").first(); return { sw, on: () => sw.evaluate((e: any) => e.matches("input") ? e.checked : e.getAttribute("aria-checked") === "true") as Promise<boolean> }; };

afterAll(closeBrowser);
describe.skipIf(!hasBrowser).each([390, 1280])("%ipx", width => {
  it("T238.3 row 1 the short names, kept over Save and reload, and the lock of a live funnel [S0:CMS-DESIGN-PASS]", () => withWorld(async w => {
    const p = await open(w, "BUY", width), miss: string[] = [], step = async (what: string, act: () => Promise<unknown>) => { try { await act(); } catch (e) { miss.push(`BUY, ${what}: ${String(e).slice(0, 500)}`); } };
    for (const [where, fold, name, want, take] of PLACES) await step(name, async () => { await tab(p, where); await only(p, [fold]); const one = await setting(p, name), saw = await choices(one);
      if (JSON.stringify(saw.map(c => c.words)) !== JSON.stringify(want)) miss.push(`BUY, ${where}, ${name}: the choices are ${JSON.stringify(saw.map(c => c.words))}`);
      for (const c of saw) if (c.words.split(" ").length > 3 || c.cut) miss.push(`BUY, ${name}: "${c.words}" has ${c.words.split(" ").length} words, cut: ${c.cut}`);
      if (new Set(saw.map(c => c.top)).size > 1) miss.push(`BUY, ${name}: the choices stand in more than one row`);
      if (take && saw.some(c => c.words === take)) await choose(one, take); });
    await step("Guarantee line", async () => { const box = await guarantee(p); await box.fill("Money back"); await box.press("Tab"); });
    await step("Load on opening", async () => { const { sw, on } = await loads(p); if (await on()) await sw.click({ force: true }); if (await on()) miss.push("BUY: Load on opening doesn't go off"); });
    await p.waitForTimeout(400); const said = await pressAndHear(p, p.locator("#lg-section-save"), (m, path) => m === "PATCH" && /\/sections\/lgs_\w+$/.test(path), line(p, "Saved.")); if (said) miss.push("BUY, Save: " + said.slice(0, 300));
    await reload(p);
    for (const [where, fold, name, , take] of PLACES) if (take) await step(name + " after the reload", async () => { await tab(p, where); await only(p, [fold]); const on = (await choices(await setting(p, name))).filter(c => c.on).map(c => c.words); if (on.join() !== take) miss.push(`BUY after the reload: ${name} is ${JSON.stringify(on)}, not ${take}`); });
    await step("Guarantee line after the reload", async () => { const saw = await words(await guarantee(p)); if (saw !== "Money back") miss.push("BUY after the reload: Guarantee line is " + JSON.stringify(saw)); });
    await step("Load on opening after the reload", async () => { if (await (await loads(p)).on()) miss.push("BUY after the reload: Load on opening is on"); });
    const props = JSON.stringify(w.checkout("BUY").props); for (const value of ["narrow_desktop", "box_above_form", "count_new_price"]) if (!props.includes(`"${value}"`)) miss.push(`BUY: ${value} isn't stored: ${props}`);
    w.shop.live(w.quote); const q = await open(w, "BUY", width);
    await step("Name in reports, live", async () => { await only(q, ["After"]); const saw = await (await setting(q, "Name in reports")).evaluate((e: any) => { const w = globalThis as any, box = (x: any) => x.getBoundingClientRect(), vis = (x: any) => x.checkVisibility() && box(x).width > 0;
        const press = [...e.querySelectorAll("button, a, [role=button]")].find((x: any) => vis(x) && /Unlock…/.test(x.innerText)), locks = [...e.querySelectorAll("*")].filter((x: any) => vis(x) && (x.matches("svg") || /lock/i.test(x.getAttribute("class") ?? "") && !x.matches("button, a") || !x.children.length && /🔒/.test(x.textContent)) && !(press && x.contains(press)));
        if (!press || !locks.length) return { gap: null, html: e.outerHTML.slice(0, 600) }; const lock = locks[0], range = w.document.createRange(); range.selectNodeContents(press); const left = press.contains(lock) ? Math.max(...[...range.getClientRects()].map((b: any) => b.left)) : box(press).left; return { gap: Math.round((left - box(lock).right) * 10) / 10, html: e.outerHTML.slice(0, 600) }; }) as { gap: number | null; html: string };
      if (saw.gap === null || saw.gap < 4 || saw.gap > 8) miss.push(`BUY, live: ${saw.gap} px between the lock and Unlock…: ${saw.html}`); });
    expect(miss, miss.join("\n")).toEqual([]);
  }), 170_000);
  for (const [screen, where, names] of [["checkout-style", "Style", ["Size", "More"]], ["checkout-animation", "Animation", ["More"]]] as [string, string, string[]][])
    it(`Design ${screen} [DESIGN.md]`, () => withWorld(async w => {
      const p = await open(w, "BUY", width); await tab(p, where); await only(p, names); await shutOthers(p, names); await shoot(p, screen, width); const miss = await design(p, screen); expect(miss, miss.join("\n")).toEqual([]);
    }));
});
