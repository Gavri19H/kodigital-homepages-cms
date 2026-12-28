// T344: the eight measured design rules on offer-plans, offer-prices and section-layers. The shared judge, and beside it what it doesn't read.
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";
import { judge, labels, picture, twice, type Finding, type Region } from "./cms-design";
import { doubled, groups, toTop } from "./dyn-t242-offer";
import { openPrices } from "./dyn-t278";
import { inlet, newStage, openSection } from "./dyn-t156-title";

const RULES = ["Layout", "One place", "Minimal", "Words", "Controls", "Look", "Clear", "Phone and computer"] as const;
/** `save` stands above `under`; `first` is a common setting; `boxes`: the part whose boxes need a name in sight. */
interface Spec { regions: Region[]; save: string; under: string; first: string; boxes: string; double(p: Page): Promise<Finding[]> }
const offer: Spec = { regions: [{ root: "[data-builder]", tables: true, panelSpacing: true }], save: "button[data-insp-host-save]", under: "[data-insp-tab-btn]",
  first: "[data-builder] :is(input,select):not([type=hidden])", boxes: "[data-builder]", double: async p => doubled(await groups(p), []) };
const bar = "[data-studio-topbar]", list = ".studio-cell-library", rail = ".studio-rail-tabs";
const section: Spec = { regions: [{ root: bar, content: "#lg-section-name", fits: true }, { root: list, content: "[data-outline-words]" }, { root: rail, tabs: ["Layers", "Add"] }],
  save: "#lg-section-save", under: rail, first: "[data-outline-row]", boxes: bar, double: async p => twice(await labels(p, list)) };

async function measure(p: Page, s: Spec): Promise<Finding[]> {
  const out: Finding[] = []; for (const r of s.regions) out.push(...await judge(p, r));
  out.push(...await s.double(p));
  out.push(...await p.evaluate(`(() => { const out = [], say = (rule, says) => out.push({ rule, says }), box = e => e.getBoundingClientRect(), n = Math.round;
    const drawn = e => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && box(e).height > 1, one = q => [...document.querySelectorAll(q)].find(drawn);
    const save = one(${JSON.stringify(s.save)}), under = one(${JSON.stringify(s.under)}), first = one(${JSON.stringify(s.first)}), root = one(${JSON.stringify(s.boxes)});
    if (!save || !under || !first || !root) return [{ rule: "Layout", says: "missing: " + ["Save", "tabs", "first setting", "root"].filter((_, i) => ![save, under, first, root][i]) }];
    if (box(save).bottom > box(under).top + 1) say("Layout", "Save ends at " + n(box(save).bottom) + ", under the start of the tabs at " + n(box(under).top));
    if (box(first).bottom > innerHeight) say("Minimal", "the first setting ends at " + n(box(first).bottom) + " in a window of " + innerHeight);
    if (document.documentElement.scrollWidth > innerWidth + 1) say("Phone and computer", "the page is " + document.documentElement.scrollWidth + " wide in a window of " + innerWidth);
    for (const e of root.querySelectorAll("input:not([type=hidden]),select,textarea,button")) if (drawn(e)) {
      const r = box(e), label = [...(e.labels || [])].map(l => l.innerText).join(" ").trim(), name = label || e.getAttribute("aria-label") || (e.getAttribute("aria-labelledby") || "").split(" ").map(i => document.getElementById(i)?.innerText || "").join(" ").trim() || e.innerText || e.title;
      if (!name) say("Clear", "a box without a name: " + (e.name || e.id || e.outerHTML.slice(0, 80)));
      if (r.right > innerWidth + 1 || r.left < -1) say("Phone and computer", (name || e.name) + " stands at " + n(r.left) + "-" + n(r.right) + " in a window of " + innerWidth);
    }
    return out; })()`) as Finding[]);
  return out;
}
const words = (screen: string, f: Finding[]) => f.map(x => `${screen}: ${x.rule}: ${x.says}`);
export async function designOffer(p: Page, width: number): Promise<string[]> {
  await toTop(p); const out = words(`offer-plans ${width}`, await measure(p, offer)); await picture(p, "offer-plans");
  await openPrices(p); await toTop(p); out.push(...words(`offer-prices ${width}`, await measure(p, offer))); await picture(p, "offer-prices");
  return out;
}
/** On a stage of its own: the one of the focus test doesn't serve the page's fonts. */
export async function designSection(width: 390 | 1280): Promise<string[]> {
  const stage = await newStage();
  try {
    const { page: p } = await openSection(stage, width, "stored", await inlet(stage));
    await p.evaluate(`{ scrollTo(0, 0); document.querySelector("${bar}").scrollIntoView({ block: "start", behavior: "instant" }); }`);
    const out = words(`section-layers ${width}`, await measure(p, section)); await picture(p, "section-layers"); return out;
  } finally { await stage.close(); }
}
const FAULTS: Record<typeof RULES[number], [string, string]> = {
  Layout: ["Save 400 px further down", "hard(save,{position:'relative',top:'400px'})"],
  "One place": ["Offer name a second time", "const c=box.cloneNode();root.append(c);undo.push(()=>c.remove())"],
  Minimal: ["Offer name two windows further down", "hard(box,{position:'relative',top:'200vh'})"],
  Words: ["a paragraph of 14 words", "const c=document.createElement('p');c.textContent='Here you can type every price that a visitor sees when the page opens';root.append(c);undo.push(()=>c.remove())"],
  Controls: ["Offer name as a slider", "const v=box.value,t=box.getAttribute('type');box.type='range';undo.push(()=>{t===null?box.removeAttribute('type'):box.setAttribute('type',t);box.value=v})"],
  Look: ["the name of the box in magenta", "hard(label,{color:'#ff00ff'})"],
  Clear: ["Offer name without its name", "const l=box.getAttribute('aria-label');for(const t of [...label.childNodes].filter(n=>n.nodeType===3)){const was=t.data;t.data='';undo.push(()=>{t.data=was})}for(const e of label.children)if(!e.contains(box))hard(e,{display:'none'});box.removeAttribute('aria-label');if(l!==null)undo.push(()=>box.setAttribute('aria-label',l))"],
  "Phone and computer": ["Offer name twice as wide as the window", "hard(box,{width:'200vw','max-width':'none','min-width':'200vw'})"],
};
/** Each fault put in on offer-plans, seen by the same reading, taken out; returns the ones it did not notice. */
export async function plantEight(p: Page): Promise<string[]> {
  await toTop(p); const missed: string[] = [], dir = process.env.DESIGN_PICS;
  for (const rule of RULES) {
    const [what, put] = FAULTS[rule], old = (await measure(p, offer)).map(f => f.rule + f.says);
    await p.evaluate(`(() => { const undo = window.__t344 = [], drawn = e => e.checkVisibility() && e.getBoundingClientRect().height > 1, one = q => [...document.querySelectorAll(q)].find(drawn);
      const hard = (e, css) => { const was = e.getAttribute("style"); e.style.setProperty("transition", "none", "important"); for (const k in css) e.style.setProperty(k, css[k], "important"); undo.push(() => was === null ? e.removeAttribute("style") : e.setAttribute("style", was)); };
      const root = one("[data-builder]"), save = one(${JSON.stringify(offer.save)});
      const label = [...root.querySelectorAll("*")].find(e => drawn(e) && [...e.childNodes].some(n => n.nodeType === 3 && n.data.trim() === "Offer name")); let around = label;
      while (!around.querySelector("input")) around = around.parentElement; const box = around.querySelector("input"); ${put}; })()`);
    const red = (await measure(p, offer)).find(f => f.rule === rule && !old.includes(f.rule + f.says));
    await p.evaluate("window.__t344.reverse().forEach(f => f())");
    const left = (await measure(p, offer)).map(f => f.rule + f.says).filter(f => !old.includes(f));
    if (!red || left.length) missed.push(`${rule}: ${red ? "not taken out: " + left : "not noticed"}`);
    // Appended, not noteBreak: another test of this batch writes its own lines into the same file.
    else if (dir) { mkdirSync(dir, { recursive: true }); appendFileSync(join(dir, "BROKEN.md"), `offer-plans 1280 | ${rule} | ${what} | red: ${red.says}\n`); }
  }
  return missed;
}
