// @ts-nocheck -- parts of it run inside the page, and this build has no DOM types
// T229: picture, marks and planted faults of one screen, in a trial that has it open anyway. Both test builders use it.
//   await question(page, ask); wrong.push(...await design(page, "launch-ask-status", 390, { tabs: true }));
// Without `root` the question that stands open is judged (the mark data-t229-card that openQuestion/question set).
import { breakIt, judge, labels, noteBreak, picture, twice, type Region } from "./cms-design";
import { openQuestion } from "./dyn-t229-question";
import type { Page } from "playwright";
for (const [n, x] of Object.entries({ breakIt, judge, labels, noteBreak, picture, twice, openQuestion })) if (typeof x !== "function") throw new Error(`dyn-t229-design: ${n} is ${typeof x}`);

export interface Design {
  /** CSS of the part that is judged; left out: the open question. */
  root?: string;
  /** The five tabs of the funnel editor must stand behind it, in their order in one row. */
  tabs?: boolean;
  /** false for a part that may be longer than the window (Settings with open folds): then Minimal has no plant. */
  fits?: boolean;
  /** Names a person gave (Cover, Night, Harbour site): an element that holds one of them and nothing else isn't judged as the page's words. */
  names?: string[];
}
const N = JSON.stringify, TABS = ["Screens", "Look", "Logic", "Data", "Launch"];
const FRAMES = "new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(1))));";
const REMOVE = `document.getElementById("t229-put")?.remove(); ${FRAMES}`;
const put = (root: string, html: string) => `{ const d = document.createElement("div"); d.innerHTML = ${N(html)}; const e = d.firstElementChild; e.id = "t229-put"; document.querySelector(${N(root)}).append(e); } ${FRAMES}`;
const PLANTS: [string, string, string][] = [
  ["Words", "a label of seven words", "<label class='form-label' style='transition:none !important'>Choose here what the visitor gets first</label>"],
  ["Look", "a button in orange", "<button type='button' style='background:#ff8800 !important;color:#fff !important;border-radius:7px !important;transition:none !important'>Go</button>"],
  ["Controls", "a slider of the browser", "<input type='range' style='transition:none !important'>"],
  ["Minimal", "a block 2,000 px high", "<div style='width:20px !important;height:2000px !important;flex:none !important'>x</div>"],
  ["Phone and computer", "a sheet over the words", "<div style='position:fixed !important;inset:0 !important;z-index:2147483647 !important;background:#fff !important'>Sheet</div>"],
];
/** The five tabs behind the question: there, in this order, in one row. */
const tabsOf = (page: Page) => page.evaluate(`(() => { const want = ${N(TABS)}, seen = e => { const r = e.getBoundingClientRect(); return e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && r.width > 1 && r.height > 1; }, box = e => e.getBoundingClientRect();
  const all = [...document.querySelectorAll("button, a, [role=tab]")].filter(seen), t = want.map(n => all.filter(e => e.innerText.replace(/\\s+/g, " ").trim() === n).sort((a, b) => box(a).top - box(b).top)[0]), out = want.filter((n, i) => !t[i]).map(n => "no tab " + n);
  if (!out.length && t.some((e, i) => i && (box(e).left <= box(t[i - 1]).left || Math.abs(box(e).top - box(t[0]).top) > 2))) out.push("the five tabs aren't one row in this order"); return out; })()`) as Promise<string[]>;
const place = async (page: Page, root: string) => twice([...await labels(page, root), ...await page.evaluate(`[...document.querySelectorAll(${N(root)} + " :is(button, a, [role=menuitem])")].filter(e => e.checkVisibility()).map(e => { const t = e.innerText.replace(/\\s+/g, " ").trim(), of = e.matches("[data-insp-option]") && e.closest("[data-insp-control]"); return t && of ? of.getAttribute("data-insp-control").replace(/[^a-z0-9]+/gi, " ") + " " + t : t; }).filter(Boolean)`) as string[]]).map(f => f.says);

/** Everything wrong with this screen, each line "Rule: what was seen"; "blind for …" = a planted fault the same check didn't notice. [] = right. */
export async function design(page: Page, screen: string, width: number, o: Design = {}): Promise<string[]> {
  const root = o.root ?? "[data-t229-card]", out: string[] = [], at = `${screen} ${width}: `, fits = o.fits ?? true;
  if (!o.root) await openQuestion(page); // marks the card
  try { await picture(page, screen); } catch (e) { out.push("Look: no picture: " + (e as Error).message.split("\n")[0]); }
  if (!await page.locator(root).count()) return [...out, `Clear: ${screen} isn't there, nothing stands at ${root}`];
  if (page.viewportSize()!.width !== width) out.push(`Phone and computer: the window is ${page.viewportSize()!.width} px wide, not ${width}`);
  await page.evaluate(`for (const e of document.querySelectorAll(${N(root)} + " *")) if (${N(o.names ?? [])}.includes(e.textContent.replace(/\\s+/g, " ").trim())) e.setAttribute("data-t229-content", "")`);
  const region: Region = { root, content: "[data-t229-content]", fits };
  for (const f of await judge(page, region)) out.push(`${f.rule}: ${f.says}`);
  const once = await place(page, root); out.push(...once.map(s => "One place: " + s));
  for (const [rule, what, html] of PLANTS) if (fits || rule !== "Minimal") { let ok = false; for (let i = 0; i < 3 && !ok; i++) ok = await breakIt(page, region, rule, at + what, put(root, html), REMOVE); if (!ok) out.push(`blind for ${rule}: ${what}`); }
  await page.evaluate(put(root, "<div><button type='button'>Twin</button><button type='button'>Twin</button></div>")); const two = (await place(page, root)).find(x => !once.includes(x)); await page.evaluate(REMOVE);
  if (two) noteBreak("One place", at + "a button twice", two); else out.push("blind for One place: a button twice");
  if (o.tabs) {
    const was = await tabsOf(page); out.push(...was.map(s => "Funnel editor: " + s));
    const HIDE = (on: boolean) => `for (const e of [...document.querySelectorAll("button, a, [role=tab]")].filter(e => e.textContent.trim() === "Logic")) { ${on ? `e.style.setProperty("transition", "none", "important"); e.style.setProperty("display", "none", "important")` : `e.style.removeProperty("display"); e.style.removeProperty("transition")`}; } ${FRAMES}`;
    await page.evaluate(HIDE(true)); const red = (await tabsOf(page)).find(x => !was.includes(x)); await page.evaluate(HIDE(false));
    if (red) noteBreak("Funnel editor", at + "the tab Logic hidden", red); else if (!was.includes("no tab Logic")) out.push("blind for Funnel editor: the tab Logic hidden");
  }
  return [...new Set(out)];
}
