// @ts-nocheck -- its measurements run inside the page, and this build has no DOM types.
// T323: the design of Screen settings (as a screen, and with 'A pop-up' chosen: its four rows in sight) and of Section, at 390 and 1280.
// Written blind, from the page, decision 7 and DESIGN.md. A fault that touches none of the nine settings is older than this order: printed with OLD, not red.
import { afterAll, beforeAll, describe, it } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { openKit } from "./helpers/t02-nothing-lost";
import { questions } from "./helpers/dyn-t323-asked";
import { frames, js, PAGE, panel, phone, toPanel } from "./helpers/dyn-t308-page";
import { breakIt, judge as measured, labels, noteBreak, picture, twice, type Finding, type Region } from "./helpers/cms-design";
import { funnel, N, say, SCREEN, SECTION, Stage, vis, type Kit } from "./helpers/dyn-t323-save";
import { control, FIVE, look, mark, MARKED, NINE, names9, pick, proveBoxes, slug, tell } from "./helpers/dyn-t323-look";

if (process.env.D2_PICS) process.env.DESIGN_PICS ??= process.env.D2_PICS;
const HEAD = "Middle screen", TABS = panel + " [role=tab]";
const SCREENS = [["screen-settings-funnel", false, ["Look", "Flow"]], ["screen-settings-funnel-popup", true, ["Look", "Flow"]], ["panel-section", false, ["Content", "Timing", "Show when"]]] as const;
const bar = [".studio-back", "#lg-section-name", "[data-studio-status]", "[data-studio-validation-chip]", ".builder-context > summary", "[data-preview-show]", "#lg-section-save"];

/** cms-design files wrong tabs under "Funnel editor" as soon as "Look" is one of them. Look and Flow of Screen settings are tabs of the side panel: the same finding, under its own rule. */
const judge = async (p: any, at: Region): Promise<Finding[]> => (await measured(p, at)).map(f => f.rule === "Funnel editor" && f.says.startsWith("tabs ") ? { ...f, rule: "Side panel" } : f);
const layout = (p: any) => js<Finding[]>(p, `(()=>{${PAGE}
  const out=[],fail=(w,d)=>out.push({rule:"Layout",says:w+" "+JSON.stringify(d)}),items=${N(bar)}.map(s=>all(s,document.querySelector("[data-studio-topbar]"))[0]);
  if(items.some(e=>!e)||Math.max(...items.map(e=>rect(e).top))>=Math.min(...items.map(e=>rect(e).bottom)))fail("Back, name, status, Checks, menu, Preview, Save in one row",items.map(e=>e?clean(e):"missing"));
  const b=[".studio-cell-library",".studio-cell-canvas","${panel}"].map(s=>rect(document.querySelector(s)));
  if(b.some((r,i)=>!r.width||!r.height||i&&(innerWidth===390?r.top<b[i-1].bottom-1:r.left<b[i-1].right-1))||innerWidth===1280&&(Math.abs(b[0].width-230)>1||Math.abs(b[2].width-270)>1))fail("Layers, canvas, settings",b.map(r=>[r.left,r.top,r.width,r.height].map(Math.round)));
  const f=rect(document.querySelector("${phone}"));if(!f.width||f.width>=f.height)fail("the canvas opens on Phone",[f.width,f.height]);
  return out})()`);
/** What the editor adds in the phone covers no words of the page. */
const canvasCheck = (p: any) => js<Finding[]>(p, `(()=>{
  const d=document.querySelector("${phone}")?.contentDocument,out=[],bad=says=>out.push({rule:"Canvas",says});
  if(!d?.body?.innerText.includes(${N(HEAD)})){bad("the page is not in the phone: "+d?.body?.innerText.slice(0,80));return out}
  const names=[...d.querySelectorAll("[data-canvas-name],[data-container-chip],[data-lg-editor-only],[data-admin-preview-hint],[role=tooltip]")].filter(e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&e.innerText.trim());
  const r=d.createRange(),w=d.createTreeWalker(d.body,4);
  for(const n of names){const b=n.getBoundingClientRect();w.currentNode=d.body;
    for(let t;t=w.nextNode();){if(names.some(x=>x.contains(t))||!t.data.trim()||!t.parentElement.checkVisibility())continue;r.selectNodeContents(t);
      for(const q of r.getClientRects())if(Math.min(b.right,q.right)-Math.max(b.left,q.left)>=1&&Math.min(b.bottom,q.bottom)-Math.max(b.top,q.top)>=1)bad("the name "+n.innerText.trim()+" covers "+t.data.trim())}}
  return out})()`);
const ids = (p: any) => js<string[]>(p, `(()=>{${PAGE}return all("[data-insp-control],[data-look-key],[data-look-preset]").filter(e=>all("input,select,button,textarea,[role=switch]",e).length).map(e=>e.getAttribute("data-look-key")||e.getAttribute("data-look-preset")||e.getAttribute("data-insp-control")).filter(Boolean)})()`);
const once = async (p: any): Promise<Finding[]> => [...twice(await labels(p, panel)), ...twice(await ids(p))];

async function design(s: Stage, screen: string, tabs: readonly string[], popup: boolean, errors: string[]) {
  const p = s.p as any, width = s.width, id = `Design ${screen}`, at: Region = { root: panel, tabs, tabsAt: TABS, panelSpacing: true, fits: false }, seen = new Set<string>();
  // Each of the nine by itself: here every fault is this order's, unless an untouched bar of the same panel has the very same one.
  const alone = async (name: string) => await mark(s, name) ? (await judge(p, { root: MARKED, panelSpacing: true })).map(f => ({ ...f, says: f.says.replaceAll(name, "the setting") })) : [];
  const shared = new Set((await alone("Show as")).map((f: Finding) => f.rule + f.says));
  const bare = (says: string) => NINE.map(x => x[0]).sort((a, b) => b.length - a.length).reduce((x, name) => x.replaceAll(name, "the setting"), says);
  const report = (found: Finding[], ours = false) => { for (const f of found) {
    if (seen.has(f.rule + f.says)) continue; seen.add(f.rule + f.says);
    if (ours || names9(f.says) && !shared.has(f.rule + bare(f.says))) { const t = `T323 | ${id} | ${f.rule} ${width} | wanted no fault | saw ${f.says.slice(0, 300)} | WRONG: ${f.rule}`; say(t); errors.push(t); }
    else say(`OLD | T323 | ${id} | ${f.rule} ${width} | saw ${f.says.slice(0, 300)}`);
  } };
  const all = async () => [...await layout(p), ...await canvasCheck(p), ...await once(p), ...await judge(p, at)];
  await p.mouse.move(1, 1); await toPanel(p);
  report(await all()); // every fold open
  const own = async (state: string, list: typeof NINE) => { for (const [name, kind] of list) {
    if (!await mark(s, name)) { // Section shows its three boxes only as a pop-up (dyn-t323-6-longest measures them there); Screen settings must hold what is listed.
      if (screen === "panel-section") say(`T323 | ${id} | ${name} ${width} | saw not in this panel | SEEN`); else errors.push(...tell(id, name, state, width, await look(s, name, kind)));
      continue;
    }
    errors.push(...tell(id, name, state, width, await look(s, name, kind)));
    for (const f of await alone(name)) { const old = shared.has(f.rule + f.says); report([{ rule: f.rule, says: old ? `every bar of this panel, 'Show as' too (${slug(name)}): ${f.says}` : `${name} alone: ${f.says}` }], !old); }
  } };
  const list = screen === "panel-section" || popup ? NINE : FIVE;
  await own("as it opens", list);
  if (popup) {
    for (const [name, kind] of NINE) if (kind === "time" && await control(s, name).count()) { const box = control(s, name).locator("input").filter({ visible: true }).first(); if (!await box.count()) continue; await box.fill("5000"); await box.press("Tab"); await s.rest(); }
    await own("with 5000 in it", NINE.filter(x => x[1] === "time"));
    report(await judge(p, at));
  }
  // The picture as the approved one: the folds of Section closed.
  if (screen === "panel-section") { await js(p, `(()=>{${PAGE}for(const e of root.querySelectorAll("details"))e.open=false})()`); await frames(p); report([...await once(p), ...await judge(p, at)]); }
  await p.mouse.move(1, 1); await toPanel(p);
  if (popup && await mark(s, "Sheet slides down")) await js(p, `document.querySelector("${MARKED}").scrollIntoView({block:"end",behavior:"instant"})`);
  await frames(p);
  await picture(p, screen).catch(async e => { report([{ rule: "Look", says: "the picture: " + String(e.message).split("\n")[0] }]); if (process.env.DESIGN_PICS) await p.screenshot({ path: `${process.env.DESIGN_PICS}/${screen}-${width}.png` }); });
  // Every tab, every fold open: no setting named or standing twice in one panel, none empty.
  const everywhere: string[] = [];
  for (const tab of tabs) {
    const b = vis(p, TABS).filter({ hasText: new RegExp(`^\\s*${tab}\\s*$`) }).first();
    if (!await b.count()) { report([{ rule: "Side panel", says: `no tab ${tab}` }]); continue; }
    await s.press(b); await s.rest(); await s.folds(panel); await toPanel(p);
    const now = await ids(p); everywhere.push(...now);
    if (!now.length && !await p.locator(`${panel} :is(input,select,textarea,button:not([role=tab]))`).filter({ visible: true }).count()) report([{ rule: "Side panel", says: `${tab} has no setting` }]);
    report((await judge(p, at)).map(f => ({ ...f, says: `${tab}: ${f.says}` })));
  }
  report(twice(everywhere));

  // Eleven rules: nine are broken here. Clear is a person's judgement; Funnel editor (its five tabs) is another page.
  await s.press(vis(p, TABS).first()); await s.rest(); await s.folds(panel); await toPanel(p);
  const where = `${screen} ${width}`, put = (html: string) => `document.querySelector("${panel}").insertAdjacentHTML("afterbegin",${N(`<div id="t323-plant">${html}</div>`)})`, gone = `document.querySelector("#t323-plant")?.remove()`;
  const noticed = (rule: string, what: string, red: boolean) => { say(`T323 | ${id} | planted: ${rule}, ${what} ${width} | wanted noticed | saw ${red ? "noticed" : "nothing"} | ${red ? "ok" : "WRONG: planted fault unnoticed"}`); if (!red) errors.push(`${where}: the planted fault stayed unnoticed: ${rule}, ${what}`); };
  for (const [rule, what, html] of [["Look", "words in magenta", '<div style="color:#ff00ff!important">Ink</div>'],
    ["Words", "a label of six words", "<label>Choose when this part starts here</label>"], ["Controls", "a slider of the browser", '<input type="range" style="display:block!important">'],
    ["Phone and computer", "a word past the edge", '<div style="position:fixed!important;right:-30px!important;top:200px!important">Outside</div>'],
    ["Minimal", "a line under the window", '<div style="position:fixed!important;top:400vh!important">Below</div>']] as const)
    noticed(rule, what, await breakIt(p, { ...at, fits: true }, rule, `${where} ${what}`, put(html), gone));
  const plant = async (rule: string, what: string, script: string, undo: string, check: () => Promise<Finding[]>) => {
    const old = (await check()).map(f => f.says); let red: Finding | undefined;
    for (let i = 0; i < 3 && !red; i++) { await js(p, script); await frames(p); red = (await check()).find(f => f.rule === rule && !old.includes(f.says)); await js(p, undo); await frames(p); }
    if (red) noteBreak(rule, `${where} ${what}`, red.says); noticed(rule, what, !!red);
  };
  await plant("Side panel", "a tab too many", put('<div data-insp-tab-btn role="tab">Surplus</div>'), gone, async () => (await judge(p, at)).filter(f => f.says.startsWith("tabs ")));
  await plant("One place", "a setting named twice", put("<label>Repeated</label><label>Repeated</label>"), gone, () => once(p));
  await plant("Layout", "Save missing", `document.querySelector("#lg-section-save").style.setProperty("display","none","important")`, `document.querySelector("#lg-section-save").style.removeProperty("display")`, () => layout(p));
  const doc = `const d=document.querySelector("${phone}").contentDocument;`;
  await plant("Canvas", "a name over the headline", `(()=>{${doc}const w=d.createTreeWalker(d.body,4);let n;while((n=w.nextNode())&&!(n.data.includes(${N(HEAD)})&&n.parentElement.checkVisibility()));if(!n)return;const r=d.createRange();r.selectNodeContents(n);const b=r.getBoundingClientRect(),e=d.body.appendChild(d.createElement("div"));e.id="t323-name";e.setAttribute("data-lg-editor-only","");e.textContent="Title";e.style.cssText="position:fixed!important;z-index:2147483647!important;display:block!important;left:"+(b.left+5)+"px!important;top:"+b.top+"px!important"})()`,
    `(()=>{${doc}d.querySelector("#t323-name")?.remove()})()`, () => canvasCheck(p));
  if (screen !== "panel-section") await plant("Setting", "the last choice of 'Logo alignment' falls into a second row",
    `(()=>{const b=[...document.querySelectorAll(${N(`${panel} [data-insp-control$="/${slug("Logo alignment")}"] button[data-insp-option]`)})].at(-1);if(b){b.id="t323-choice";b.style.setProperty("position","relative","important");b.style.setProperty("top","30px","important")}})()`,
    `(()=>{const b=document.querySelector("#t323-choice");if(b){b.style.removeProperty("top");b.style.removeProperty("position");b.removeAttribute("id")}})()`,
    async () => { await mark(s, "Logo alignment"); return (await look(s, "Logo alignment", "bar")).filter(x => !x.ok).map(x => ({ rule: "Setting", says: x.what + ": " + x.saw })); });
  if (popup) errors.push(...await proveBoxes(s, `${id} ${width}`));
}

describe.skipIf(!hasSqlite)("T323 the design", () => {
  for (const width of [390, 1280]) describe(`${width}px`, () => {
    let kit: Kit;
    beforeAll(async () => { kit = await openKit({ hasTouch: width === 390 }); }, 60_000);
    afterAll(async () => { await kit?.close(); });
    for (const [screen, popup, tabs] of SCREENS) it(`T323 Design ${screen} ${width}`, async () => {
      const errors: string[] = []; let s: Stage | undefined;
      try {
        s = await Stage.open(kit, (await funnel(kit)).sections[1]!, width);
        await (screen === "panel-section" ? s.sectionPanel() : s.screen());
        if (popup) { const no = await pick(s, "Show as", "A pop-up"); if (no) throw new Error(`'A pop-up' in 'Show as': ${no}`); await s.screen(); }
        if (!await s.p.locator(`${panel} ${screen === "panel-section" ? SECTION : SCREEN}, ${panel}${screen === "panel-section" ? SECTION : SCREEN}`).filter({ visible: true }).count()) throw new Error("the panel is not in sight");
        await design(s, screen, tabs, popup, errors);
      } catch (e) {
        errors.push(`T323 | Design ${screen} | stopped ${width} | ${String(e).slice(0, 500)}`); say(errors.at(-1)!);
        if (process.env.D2_PICS) await s?.p.screenshot({ path: `${process.env.D2_PICS}/stopped-design-${screen}-${width}.png` }).catch(() => {});
      } finally { await s?.p.context().close(); }
      errors.push(...questions()); if (errors.length) throw new Error(errors.join("\n"));
    }, 220_000);
  });
});
