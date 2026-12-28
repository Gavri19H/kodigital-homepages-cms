// @ts-nocheck
// T229: the planted faults of THE QUESTION. Each goes inline and important into the open window, question() must say something new, then it is taken out.
import type { Page } from "playwright";
import { breakIt, noteBreak, type Region } from "./cms-design";
import { question, type Ask } from "./dyn-t229-question";
const S = (part: string, prop: string, value: string) => [`(() => { const e = document.querySelector("[data-t229-${part}]"); window.__t229 = [e, e.getAttribute("style")]; e.style.setProperty("transition", "none", "important"); e.style.setProperty("${prop}", "${value}", "important"); })()`,
  `(() => { const [e, s] = window.__t229; s === null ? e.removeAttribute("style") : e.setAttribute("style", s); })()`] as const;
const FAULTS: [rule: string, what: string, put: string, undo: string, says: RegExp, line?: true][] = [
  ["Look", "the window's corners 4 px", ...S("card", "border-radius", "4px"), /window's corner/], ["Look", "the window's line navy", ...S("card", "border-color", "#1b3a5c"), /window's line/], ["Look", "the window 300 px wide", ...S("card", "width", "300px"), /window's width/],
  ["Look", "the window grey", ...S("card", "background", "#f7f9fc"), /window's ground/], ["Look", "10 px more above the title", ...S("card", "padding-top", "26px"), /title from the window's line above/], ["Look", "the title 15 px", ...S("title", "font-size", "15px"), /title's letters/],
  ["Look", "the title not in Inter", ...S("title", "font-family", "serif"), /title is in/], ["Look", "a gap of 8 px more under the title", ...S("title", "margin-bottom", "20px"), /gap between title/], ["Look", "the line grey", ...S("line", "color", "#8a93a3"), /line's colour/, true],
  ["Look", "Cancel with corners of 3 px", ...S("cancel", "border-radius", "3px"), /Cancel's corners/], ["Look", "Cancel 12 px further from the action", ...S("action", "margin-left", "18px"), /gap between Cancel and the action/], ["Look", "the action green", ...S("action", "background", "#1f8a5b"), /action's ground/],
  ["Look", "the action's words black", ...S("action", "color", "#000000"), /action's colour/], ["Look", "no ring on Cancel", ...S("cancel", "outline", "0px solid red"), /ring of Cancel/], ["Phone and computer", "the title cut", ...S("title", "max-height", "6px"), /title is cut|gap between title/],
  ["Phone and computer", "the action on a lower row", ...S("action", "transform", "translateY(30px)"), /top against|height against/], ["Phone and computer", "the window at the top", ...S("card", "transform", "translateY(-60px)"), /middle of the window from the top/],
  ["Words", "a further sentence", `(() => { const p = document.createElement("p"); p.id = "t229-p"; p.textContent = "This can't be taken back and there is more to read here."; document.querySelector("[data-t229-title]").after(p); })()`, `document.querySelector("#t229-p").remove()`, /it reads/],
  ["Clear", "the focus on the action", `document.querySelector("[data-t229-action]").focus()`, `document.querySelector("[data-t229-cancel]").focus()`, /the focus is on/],
  ["Look", "the page behind not dimmed", `(() => { const s = document.createElement("style"); s.id = "t229-s"; s.textContent = "*::backdrop{background:transparent!important}"; document.head.append(s); })()`, `document.querySelector("#t229-s").remove()`, /isn't dimmed/],
];
/** Every fault that stayed unnoticed. The question must be open; what is wrong with it already doesn't count as noticed. */
export async function breakQuestion(page: Page, o: Ask, where: string): Promise<string[]> {
  const out: string[] = [], old = (await question(page, o)).split("; ");
  for (const [rule, what, put, undo, says, line] of FAULTS) { if (line && !o.line) continue; await page.evaluate(put);
    const red = (await question(page, o)).split("; ").find(t => says.test(t) && !old.includes(t)); await page.evaluate(undo);
    if (red) noteBreak(rule, `${where}: ${what}`, red); else out.push(`unnoticed at ${where}: ${what}`); }
  return out;
}
/** The window as a region of cms-design: the title is a question with the operator's own names, not a label. */
export const WINDOW: Region = { root: "[data-t229-card]", content: "[data-t229-title]", fits: true };
const PLANTS = [["Words", "a label of four words", "<label>Four words on label</label>"], ["Look", "pink text", "<div style='color:rgb(255, 0, 175)!important'>Wrong ink</div>"], ["Controls", "a range slider", "<input type='range'>"],
  ["Minimal", "an action below the window", "<div style='position:fixed!important;top:110vh!important'>Hidden action</div>"], ["Phone and computer", "cut off words", "<div style='width:8px!important;white-space:nowrap!important;overflow:hidden!important;text-overflow:clip!important'>Clipped words</div>"]] as const;
export async function breakDesign(page: Page, where: string): Promise<string[]> { const out: string[] = [];
  for (const [rule, what, html] of PLANTS) if (!await breakIt(page, WINDOW, rule, `${where}: ${what}`, `(() => { const x = document.createElement("div"); x.id = "t229-f"; x.innerHTML = ${JSON.stringify(html)}; document.querySelector("[data-t229-card]").append(x); })()`, `document.querySelector("#t229-f").remove()`)) out.push(`unnoticed at ${where}: ${what} (${rule})`);
  return out; }
/** Exactly the five funnel tabs in their order; behind the question they still stand. "" or what was seen. */
export const funnelTabs = (page: Page): Promise<string> => page.evaluate(`(() => { const five = ["Screens", "Look", "Logic", "Data", "Launch"], seen = [...document.querySelectorAll("[role=tab], nav a, nav button, [role=tablist] button, [role=tablist] a")].filter(e => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })), first = seen.find(e => e.innerText.trim() === "Screens"); if (!first) return "no tab Screens in sight: " + JSON.stringify(seen.map(e => e.innerText.trim()));
  const row = [...first.parentElement.children].filter(e => e.checkVisibility()).map(e => e.innerText.trim()); return JSON.stringify(row) === JSON.stringify(five) ? "" : "the funnel tabs are " + JSON.stringify(row); })()`) as Promise<string>;
