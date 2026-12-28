// T355: tpl-header and tpl-look as they open and in their longest state against the approved design, and the planted faults of the T355.2 checks.
import { describe, expect, it } from "vitest";
import { judge, type Region } from "./helpers/cms-design";
import { plantText } from "./helpers/dyn-t125-page";
import { enter, go, inWorld, js, openFolds, openTab, press, put, reads, scan, stored, type World } from "./helpers/dyn-t127-page";
import { LAWS, SETTINGS, control, drawnAs, frameOf, look, measure, once, same, visit } from "./helpers/dyn-t355-2";
import { lines } from "./helpers/dyn-t355-3";
const LONG = "Which of these many and very different plans would suit your household best", PICS = process.env.T355_PICS;
const SCREENS = { "tpl-header": async (w: World) => { await go(w, "Layout Logo"); }, "tpl-look": async (w: World) => { await go(w, "Layout Progress"); await openTab(w.page, "Look"); await w.page.waitForTimeout(300); } };
/** Every switch on, the longest text in every box, the biggest usual number. */
async function longest(w: World) { const { page } = w; await openFolds(page); for (let i = 0; i < 12; i++) { const c = (await scan(page)).find(c => c.kind === "switch" && !c.on); if (!c) break; await press(w, c); await page.waitForTimeout(200); await openFolds(page); } for (const c of await scan(page)) if (c.kind === "text") await put(w, c, LONG).catch(() => {}); else if (c.kind === "number") await put(w, c, "120").catch(() => {}); await page.waitForTimeout(400); }
async function design(w: World, width: number): Promise<string[]> {
  const { page } = w; await page.mouse.move(2, 2); await js(page, "T127.place()"); const region: Region = { root: "[data-t127=place]", content: "[data-t125=canvas], [data-insp-drawing]" };
  const spots = await js<string[]>(page, `T125.q("select, summary, button", T127.place()).filter(e => T127.tint(e) || e.matches("select") && [...e.options].some(o => /muted text/i.test(o.text))).map(e => (T125.own(e) || e.getAttribute("aria-label") || e.value || "").slice(0, 40)).filter(Boolean)`);
  return (await judge(page, region)).map(f => f.rule + ": " + f.says).filter(s => !(/: ends \d+ px under the window/.test(s)) && !(/box inside 6px x \d/.test(s) && spots.some(n => s.endsWith(": " + n)))); }
for (const width of [390, 1280]) describe(width + "px", () => {
  for (const [name, open] of Object.entries(SCREENS)) it(`T355-longest-${name} ${width}: as it opens and with everything on and the longest texts: the approved design, nothing cut or overlapping`, { timeout: 150_000 }, () => inWorld(width, {}, async (w, page) => {
    const out: string[] = [], shoot = async (what: string) => { if (PICS) { await js(page, "innerWidth > 900 || T127.place()?.scrollIntoView({ block: 'start' })"); await page.screenshot({ path: `${PICS}/${name}-${what}-${width}.png`, fullPage: true }); } };
    await open(w); out.push(...(await design(w, width)).map(x => "at rest: " + x)); await shoot("panel"); await longest(w); const l = await design(w, width); out.push(...l.map(x => "longest: " + x)); await shoot("longest");
    await js(page, `T127.place().insertAdjacentHTML("beforeend", "<button id=planted style='width:30px;height:9px;font-size:7px;overflow:hidden;white-space:nowrap'>PLANTED BUTTON TOO LONG</button>")`); if ((await design(w, width)).length <= l.length) out.push("the planted cut button isn't seen"); await js(page, `document.getElementById("planted")?.remove()`);
    const P = await look(w, width); await visit(w, width, async p => { if (PICS) await p.screenshot({ path: `${PICS}/${name}-visitor-${width}.png` }); }); if (P.logo && !P.whole) out.push("longest: the logo isn't whole"); if (out.length) console.log(`design ${name} ${width} WRONG ${[...new Set(out)].join("\n")}`); expect(out).toEqual([]);
  }));
  it(`T355.2 self test ${width}: each check sees its planted fault`, { timeout: 120_000 }, () => inWorld(width, {}, async (w, page) => {
    const blind: string[] = [], V = await visit(w, width), base = stored(w), f = await (await look(w, width), frameOf(w)), H = V.header![3], seen = (n: string, x: string[]) => { if (!x.length) blind.push(n); };
    const plant = async (css: string) => { await f.evaluate(`{ document.getElementById("planted")?.remove(); const s = document.createElement("style"); s.id = "planted"; s.textContent = ${JSON.stringify(css)}; document.head.append(s); }`); await page.waitForTimeout(250); return measure(f); };
    const small = await plant(".lg-frame-header img { height: 10px !important; width: 40px !important; }"); seen("logo smaller than the visitor's", same(small, V)); seen("sizes alike", LAWS.size!({ Small: small, Medium: small, Large: small }, V, width)); seen("drawn otherwise", drawnAs(small, V));
    const moved = await plant(".lg-frame-header img { transform: translateX(30px) !important; }"); seen("logo moved", same(moved, V)); seen("Centre not in the middle", LAWS.align!({ Left: V, Centre: moved, Right: V }, V, width));
    const cut = await plant(".lg-frame-header, .lg-frame-header * { min-height: 0 !important; } .lg-frame-header { height: 20px !important; overflow: hidden !important; padding: 0 !important; }"); seen("header too low", LAWS.row!({ [H]: cut }, V, width));
    const slim = await plant(".lg-frame-slot { width: 200px !important; min-width: 0 !important; max-width: 200px !important; } .lg-frame-progress { width: 90px !important; }"); seen("questions narrower", same(slim, V).filter(x => /^slot/.test(x))); seen("bar not across", LAWS.width!({ "Full width": slim, "Content width": V }, V, width)); if (width > 800) seen("content width not drawn", LAWS.content!({ 500: slim }, V, width));
    seen("stored twice", once(base, { ...base, a: "1", b: "1" }, new Set())); await plantText(page, "Not saved. Try again."); seen("a line on the page", await lines(w));
    await enter(w); const c = await control(w, SETTINGS.size), was = reads(c); await js(page, `(T127.scan(), T127.at(${JSON.stringify(c.sig)}, 0), document.querySelector("[data-t125-hit]").parentElement.querySelectorAll("[aria-pressed], [aria-checked]").forEach((e, i) => { for (const a of ["aria-pressed", "aria-checked"]) if (e.hasAttribute(a)) e.setAttribute(a, i === 0 ? "true" : "false"); }), document.querySelector("[data-t125-hit]").parentElement.querySelectorAll("input[type=radio]").forEach((e, i) => { e.checked = i === 0; }))`); const now = (await scan(page)).find(x => x.sig === c.sig); if (!now || reads(now) === was) blind.push("the panel names another choice"); expect(blind).toEqual([]);
  }));
});
