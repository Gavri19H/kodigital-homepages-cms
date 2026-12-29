// T320. The judge of helpers/cms-design.ts sees a fault of each design rule on the side panel of the section editor.
// One fault at a time is put into the open page, the rule must turn red by name, and without the fault all stands as before.
// Not here: "Funnel editor" can't stand on these screens. The judge has no eye of its own for Layout and Canvas
// (helpers/cms-design.ts says so at noteBreak): those two are looked at by the checks of dyn-t308-5-design, copied below.
import { afterAll, describe, expect, it } from "vitest";
import { judge, labels, noteBreak, twice, type Finding } from "./helpers/cms-design";
import { js, world, WORDS, type World } from "./helpers/dyn-t304-rows";
import { openTab, settle } from "./helpers/dyn-t304-pieces";
import { PAGE, panel, phone } from "./helpers/dyn-t308-page";
import type { Page } from "./helpers/t39-stage";

const N = JSON.stringify, say = (s: string) => process.stdout.write(s + "\n");
const top = "[data-studio-topbar]", layers = ".studio-cell-library", canvas = ".studio-cell-canvas";
const bar = [".studio-back", "#lg-section-name", "[data-studio-status]", "[data-studio-validation-chip]", ".builder-context > summary", "[data-preview-show]", "#lg-section-save"];
const CARD = { type: "CardPanel", question_id: "p_card", props: { background: "wash", radius: "md", shadow: "sm" }, children: [{ type: "TextBlock", question_id: "p_inside", props: { role: "heading", text: "Overview" } }] };
const CHOICE = { type: "ButtonAnswerGroup", question_id: "p_choice", internal_field: "goal", props: { label: "Pick a plan" }, choices: ["beta", "alpha", "gamma"].map(value => ({ label: value, value, analytics_id: "a_" + value })) };
const SCREENS = [
  { screen: "panel-style", qid: "p_card", tab: "Style", folds: false },
  { screen: "panel-text", qid: "p_choice", tab: "Content", folds: true },
  { screen: "panel-folds", qid: "p_text", tab: "Style", folds: true },
  { screen: "panel-button-lists", qid: "p_go", tab: "Style", folds: false },
] as const;

type Eye = (p: Page) => Promise<Finding[]>;
const region = { root: panel, tabs: ["Content", "Style", "Animation", "Show when"], tabsAt: panel + " [data-insp-tab-btn]", panelSpacing: true, fits: true };
const judged: Eye = p => judge(p, region);
const once: Eye = async p => twice(await labels(p, panel));
/** As in dyn-t308-5-design: the bar in one row; layers, canvas and settings side by side at their widths. */
const layout: Eye = p => js<Finding[]>(p, `(()=>{${PAGE}
  const out=[],fail=(w,d)=>out.push({rule:"Layout",says:w+" "+JSON.stringify(d)}),items=${N(bar)}.map(s=>all(s,document.querySelector("${top}"))[0]);
  if(items.some(e=>!e)||Math.max(...items.map(e=>rect(e).top))>=Math.min(...items.map(e=>rect(e).bottom)))fail("Back, name, status, Checks, menu, Preview, Save in one row",items.map(e=>e?clean(e):"missing"));
  const b=["${layers}","${canvas}","${panel}"].map(s=>rect(document.querySelector(s)));
  if(b.some((r,i)=>!r.width||!r.height||i&&r.left<b[i-1].right-1)||Math.abs(b[0].width-230)>1||Math.abs(b[2].width-270)>1)fail("Layers, canvas, settings",b.map(r=>[r.left,r.top,r.width,r.height].map(Math.round)));
  return out})()`);
/** As in dyn-t308-5-design: a name the editor adds in the phone covers no words of the page. */
const canvasNames: Eye = p => js<Finding[]>(p, `(()=>{
  const d=document.querySelector("${phone}").contentDocument,out=[],r=d.createRange();
  const names=[...d.querySelectorAll("[data-canvas-name],[data-container-chip],[data-lg-editor-only],[data-admin-preview-hint],[role=tooltip]")].filter(e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&e.innerText.trim());
  for(const n of names){const b=n.getBoundingClientRect(),w=d.createTreeWalker(d.body,4);
    for(let t;t=w.nextNode();){if(names.some(x=>x.contains(t))||!t.data.trim()||!t.parentElement.checkVisibility())continue;r.selectNodeContents(t);
      if([...r.getClientRects()].some(q=>Math.min(b.right,q.right)-Math.max(b.left,q.left)>=1&&Math.min(b.bottom,q.bottom)-Math.max(b.top,q.top)>=1))out.push({rule:"Canvas",says:"the name "+n.innerText.trim()+" covers "+t.data.trim()})}}
  return out})()`);

const put = (html: string) => `document.querySelector("${panel}").insertAdjacentHTML("afterbegin",${N(`<div id="t320plant">${html}</div>`)})`, gone = `document.querySelector("#t320plant")?.remove()`;
const inPhone = (code: string) => `(()=>{const d=document.querySelector("${phone}").contentDocument;${code}})()`;
interface Fault { rule: string; what: string; put: string; undo: string; eye: Eye; red: RegExp; phone?: true }
const FAULTS: Fault[] = [
  { rule: "Layout", what: "Save gone from the top bar", put: `document.querySelector("#lg-section-save").style.setProperty("display","none","important")`, undo: `document.querySelector("#lg-section-save").style.removeProperty("display")`, eye: layout, red: /in one row .*missing/ },
  { rule: "Side panel", what: "a tab too many", put: put('<div data-insp-tab-btn role="tab">Surplus</div>'), undo: gone, eye: judged, red: /^tabs .*Surplus.* instead of/, phone: true },
  { rule: "One place", what: "a setting named twice", put: put("<label>Repeated</label><label>Repeated</label>"), undo: gone, eye: once, red: /^repeated stands there 2 times/i },
  { rule: "Words", what: "a label of seven words", put: put("<label>Choose when this part starts right here</label>"), undo: gone, eye: judged, red: /^label of 7 words: Choose when/ },
  { rule: "Controls", what: "a slider of the browser", put: put('<input type="range" style="display:block!important">'), undo: gone, eye: judged, red: /range/ },
  { rule: "Look", what: "words in magenta", put: put('<div style="color:#ff00ff!important">Ink</div>'), undo: gone, eye: judged, red: /#ff00ff.*Ink/, phone: true },
  { rule: "Canvas", what: "a name over the text of the page", put: inPhone(`const w=d.createTreeWalker(d.body,4);let n;while((n=w.nextNode())&&!n.data.includes(${N(WORDS.slice(0, 20))}));const r=d.createRange();r.selectNodeContents(n);const b=r.getBoundingClientRect(),e=d.body.appendChild(d.createElement("div"));e.id="t320plant";e.setAttribute("data-lg-editor-only","");e.textContent="Planted";e.style.cssText="position:fixed!important;z-index:2147483647!important;display:block!important;left:"+(b.left+10)+"px!important;top:"+b.top+"px!important"`),
    undo: inPhone(`d.querySelector("#t320plant")?.remove()`), eye: canvasNames, red: /^the name Planted covers A short plan/ },
  { rule: "Minimal", what: "a list with a scroll bar of its own", put: put('<div style="height:40px!important;overflow-y:scroll!important"><div style="height:173px!important">Low</div></div>'), undo: gone, eye: judged, red: /^scrolls inside: 173 px in 40/ },
  { rule: "Phone and computer", what: "a word past the edge", put: put('<div style="position:fixed!important;right:-30px!important;top:200px!important">Outside</div>'), undo: gone, eye: judged, red: /^stands past the edge: Outside/, phone: true },
];

const worlds: Record<number, Promise<World>> = {};
afterAll(async () => { for (const w of Object.values(worlds)) await (await w).close(); }, 30_000);
const stand = (width: number) => worlds[width] ??= world(width, {}, [CARD, CHOICE]);
const calm = async (p: Page) => { await p.mouse.move(2, 2); await settle(p); };
const list = (found: Finding[]) => found.map(f => `${f.rule}: ${f.says}`).sort();

describe("T320 rules", () => {
  for (const width of [1280, 390] as const) for (const c of SCREENS) it(`T320 rules ${c.screen} at ${width}: each planted fault turns its rule red and leaves no trace`, async () => {
    const { page: p } = await stand(width), start = Date.now(), missed: string[] = [];
    await p.locator(`[data-outline-qid="${c.qid}"] [data-outline-row]`).first().click();
    await openTab(p, panel + " [data-insp-tab-btn]", c.tab);
    if (c.folds) await js(p, `document.querySelectorAll('${panel} details').forEach(e=>{e.open=true})`);
    await p.waitForTimeout(400); await calm(p);
    const faults = FAULTS.filter(f => width === 1280 || f.phone), before = new Map<Eye, string[]>();
    for (const eye of new Set(faults.map(f => f.eye))) before.set(eye, list(await eye(p)));
    for (const s of [...before.values()].flat()) say(`T320 STANDS | ${c.screen} ${width} | ${s}`); // older faults: shown, not judged here
    for (const f of faults) {
      const old = before.get(f.eye)!;
      await js(p, f.put); await calm(p);
      const red = (await f.eye(p)).find(x => x.rule === f.rule && f.red.test(x.says) && !old.includes(`${x.rule}: ${x.says}`));
      await js(p, f.undo); await calm(p);
      say(`T320 PLANT | ${c.screen} ${width} | ${f.rule} | ${red?.says ?? "NOT NOTICED"}`);
      if (red) noteBreak(f.rule, `${c.screen} ${width}: ${f.what}`, red.says); else missed.push(`${f.rule}: ${f.what}`);
      expect(list(await f.eye(p)), `${f.rule}: without the fault all stands as before`).toEqual(old);
    }
    say(`T320 TIME | ${c.screen} ${width} | ${Math.round((Date.now() - start) / 1000)} s`);
    expect(missed, "faults nobody noticed").toEqual([]);
  }, 110_000);
});
