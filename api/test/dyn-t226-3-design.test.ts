// T226, CMS DESIGN: the three screens the page names and the states of the picked row, at 390 (touch) and 1280 (mouse).
import { describe, it } from "vitest";
import { writeFileSync } from "node:fs";
import { animation, choose, frames, js, N, openEditor, PAGE, picsDir, timing, toPanel, type, words, world, panel, phone, type Ed, type World, type Choice } from "./helpers/dyn-t226-page";
import { breakIt, judge, labels, noteBreak, picture, twice, type Finding, type Region } from "./helpers/cms-design";

const top = "[data-studio-topbar]", layers = ".studio-cell-library", canvas = ".studio-cell-canvas";
const SECTION = ["Content", "Timing", "Show when"], PART = ["Content", "Style", "Animation", "Show when"];
const region = (tabs: readonly string[]): Region => ({ root: panel, tabs, tabsAt: panel + " [data-insp-tab-btn]", panelSpacing: true, fits: true });
const bar = [".studio-back", "#lg-section-name", "[data-studio-status]", "[data-studio-validation-chip]", ".builder-context > summary", "[data-preview-show]", "#lg-section-save"];
const layout = (p: Ed) => js<Finding[]>(p, `(()=>{${PAGE}
  const out=[],fail=(w,d)=>out.push({rule:"Layout",says:w+" "+JSON.stringify(d)}),items=${N(bar)}.map(s=>all(s,document.querySelector("${top}"))[0]);
  if(items.some(e=>!e)||Math.max(...items.map(e=>rect(e).top))>=Math.min(...items.map(e=>rect(e).bottom)))fail("Back, name, status, Checks, menu, Preview, Save in one row",items.map(e=>e?clean(e):"missing"));
  const b=["${layers}","${canvas}","${panel}"].map(s=>rect(document.querySelector(s)));
  if(b.some((r,i)=>!r.width||!r.height||i&&(innerWidth===390?r.top<b[i-1].bottom-1:r.left<b[i-1].right-1))||innerWidth===1280&&(Math.abs(b[0].width-230)>1||Math.abs(b[2].width-270)>1))fail("Layers, canvas, settings",b.map(r=>[r.left,r.top,r.width,r.height].map(Math.round)));
  const f=rect(document.querySelector("${phone}"));if(!f.width||f.width>=f.height)fail("the canvas opens on Phone",[f.width,f.height]);
  return out})()`);
/** Names and marks the editor adds in the phone cover no words of the page; nothing picked and nothing pointed at: no name. */
const canvasCheck = (p: Ed, picked: boolean) => js<Finding[]>(p, `(()=>{
  const d=document.querySelector("${phone}")?.contentDocument,out=[],bad=says=>out.push({rule:"Canvas",says});
  if(!d?.body.innerText.includes("Sample headline")){bad("the page is not in the phone: "+d?.body.innerText.slice(0,80));return out}
  const names=[...d.querySelectorAll("[data-lg-editor-only],[data-admin-preview-hint],[role=tooltip]")].filter(e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&e.innerText.trim());
  const r=d.createRange(),w=d.createTreeWalker(d.body,4);
  for(const n of names){if(!${picked})bad("a name with nothing picked: "+n.innerText);const b=n.getBoundingClientRect();w.currentNode=d.body;
    for(let t;t=w.nextNode();){if(names.some(x=>x.contains(t))||!t.data.trim()||!t.parentElement.checkVisibility())continue;r.selectNodeContents(t);
      for(const q of r.getClientRects())if(Math.min(b.right,q.right)-Math.max(b.left,q.left)>=1&&Math.min(b.bottom,q.bottom)-Math.max(b.top,q.top)>=1)bad("the name "+n.innerText.trim()+" covers "+t.data.trim())}}
  return out})()`);
const once = async (p: Ed): Promise<Finding[]> => [...twice(await labels(p as never, panel)), ...twice(await js<string[]>(p, `(()=>{${PAGE}return all("input,select,[data-insp-control]").map(e=>e.getAttribute("data-insp-control")||e.name||e.id).filter(Boolean)})()`))];
/** In the picked row two painted neighbours of one line stand 3 px apart at least (the choices of one bar touch). */
const gaps = (p: Ed) => js<Finding[]>(p, `(()=>{${PAGE}
  const r=row(),out=[];if(!r)return out;const s=starts(),seg=new Set(s?.kind==="bar"?s.parts:[]);
  const boxes=all("button,select,input,[data-here-dot]",r).filter((e,i,L)=>!L.some(x=>x!==e&&x.contains(e))&&!seg.has(e)).map(e=>[clean(e).slice(0,20)||e.getAttribute("aria-label")||e.tagName,rect(e)]);
  if(s?.kind==="bar")boxes.push(["the bar",rect(s.box)]);
  for(const e of all("*",r))if(own(e)&&!e.closest("button,select,input,[data-here-dot]"))for(const b of ink(e))boxes.push([own(e),b]);
  for(const [a,x] of boxes)for(const [b,y] of boxes)if(x!==y&&y.left>=x.left&&(y.left>x.left||a<b)&&Math.min(x.bottom,y.bottom)-Math.max(x.top,y.top)>2&&y.left-x.right<2.9&&a!==b)out.push({rule:"Phone and computer",says:a+" and "+b+" stand "+Math.round((y.left-x.right)*10)/10+" px apart"});
  return out})()`);

/** No row of the timeline is cut at the list's edges, and the picked one stands whole in the list and in the window. */
const rows = (p: Ed) => js<Finding[]>(p, `(()=>{${PAGE}
  const out=[],bad=says=>out.push({rule:"Phone and computer",says}),L=[...root.querySelectorAll("[data-timing-part]")].filter(e=>e.checkVisibility()&&rect(e).height>1);
  if(!L.length){bad("no row in the timeline");return out}
  let list=L[0].parentElement;while(list!==root&&getComputedStyle(list).overflowY==="visible")list=list.parentElement;const b=rect(list),pick=row()?.closest("[data-timing-part]"),name=e=>clean(e).slice(0,40);
  for(const e of L){const r=rect(e),up=b.top-r.top,down=r.bottom-b.bottom;if(r.bottom>b.top+1&&r.top<b.bottom-1&&(up>1||down>1))bad("the row "+name(e)+" is cut at the list's "+(up>1?"upper":"lower")+" edge by "+Math.round(Math.max(up,down))+" px")}
  if(!pick)bad("no picked row");else{const r=rect(pick);if(r.top<Math.max(0,b.top)-1||r.bottom>Math.min(innerHeight,b.bottom)+1)bad("the picked row is not whole in sight: "+[r.top,r.bottom].map(Math.round)+" in "+[b.top,b.bottom,innerHeight].map(Math.round))}
  return out})()`);

async function design(p: Ed, errors: string[], screen: string, tabs: readonly string[], prove: boolean) {
  const width = p.viewportSize()!.width, picked = tabs === PART, bar = screen === "save-bar", at = bar ? { root: layers } : region(tabs);
  if (bar) { await js(p, `(()=>{for(let a=document.querySelector("${panel}");a;a=a.parentElement)a.scrollTop=0;scrollTo(0,0)})()`); await frames(p); } else await toPanel(p);
  await p.mouse.move(1, 1); await frames(p);
  try { await picture(p as never, screen); } catch (e) { errors.push(`Design Look ${screen} ${width}: ${String(e).split("\n")[0]}`); }
  const found = async () => [...await layout(p), ...await canvasCheck(p, picked), ...bar ? [] : [...await once(p), ...await gaps(p), ...await judge(p as never, at)], ...await judge(p as never, { root: layers })];
  const seen = (await found()).map(f => `Design ${f.rule} ${screen} ${width}: ${f.says}`), dir = picsDir();
  // The bar's Save and Layers are used here, not changed: what is seen there is written down, not red. The top bar itself is left out (S0).
  if (!bar) errors.push(...seen); else if (dir) writeFileSync(`${dir}/USED-${width}.md`, (seen.join("\n") || "nothing seen") + "\n");
  if (!prove) return;
  const where = `${screen} ${width}`, put = (html: string) => `document.querySelector("${bar ? layers : panel}").insertAdjacentHTML("afterbegin",${N(`<div id="f226d">${html}</div>`)})`, gone = `document.querySelector("#f226d")?.remove()`;
  for (const [rule, what, html] of [["Side panel", "a tab too many", '<div data-insp-tab-btn role="tab">Surplus</div>'], ["Look", "words in magenta", '<div style="color:#ff00ff!important">Ink</div>'],
    ["Words", "a label of six words", "<label>Choose when this part starts here</label>"], ["Controls", "a slider of the browser", '<input type="range" style="display:block!important">'],
    ["Phone and computer", "a word past the edge", '<div style="position:fixed!important;right:-30px!important;top:200px!important">Outside</div>'],
    ["Minimal", "a line under the window", '<div style="position:fixed!important;top:110vh!important">Below</div>']] as const)
    if (!(bar && /Side panel|Minimal/.test(rule)) && !await breakIt(p as never, at, rule, `${where} ${what}`, put(html), gone)) errors.push(`${where}: the planted fault stayed unnoticed: ${rule}, ${what}`);
  const own = async (rule: string, what: string, script: string, undo: string, check: () => Promise<Finding[]>) => {
    const old = (await check()).map(f => f.says); let red: Finding | undefined;
    for (let i = 0; i < 3 && !red; i++) { await js(p, script); await frames(p); red = (await check()).find(f => f.rule === rule && !old.includes(f.says)); await js(p, undo); await frames(p); }
    if (red) noteBreak(rule, `${where} ${what}`, red.says); else errors.push(`${where}: the planted fault stayed unnoticed: ${rule}, ${what}`);
  };
  if (!bar) await own("One place", "a setting named twice", put("<label>Repeated</label><label>Repeated</label>"), gone, () => once(p));
  await own("Layout", "Save missing", `document.querySelector("#lg-section-save").style.setProperty("display","none","important")`, `document.querySelector("#lg-section-save").style.removeProperty("display")`, () => layout(p));
  const doc = `const d=document.querySelector("${phone}").contentDocument;`;
  await own("Canvas", "a name over the headline", `(()=>{${doc}const w=d.createTreeWalker(d.body,4);let n;while((n=w.nextNode())&&!n.data.includes("Sample headline"));const r=d.createRange();r.selectNodeContents(n);const b=r.getBoundingClientRect(),e=d.body.appendChild(d.createElement("div"));e.id="f226c";e.setAttribute("data-lg-editor-only","");e.textContent="Title";e.style.cssText="position:fixed!important;z-index:2147483647!important;display:block!important;left:"+(b.left+10)+"px!important;top:"+b.top+"px!important"})()`,
    `(()=>{${doc}d.querySelector("#f226c")?.remove()})()`, () => canvasCheck(p, picked));
  if (screen === "panel-timing-starts") await own("Phone and computer", "a row cut at the list's edge", `(()=>{${PAGE}const e=all("[data-timing-part]")[0];e.style.setProperty("transition","none","important");e.style.setProperty("margin-top","-12px","important");let l=e.parentElement;while(l!==root&&getComputedStyle(l).overflowY==="visible")l=l.parentElement;window.f226l=[l,l.style.overflowY];if(l===root)e.parentElement.style.setProperty("overflow-y","hidden","important")})()`, `(()=>{${PAGE}const e=all("[data-timing-part]")[0];e.style.removeProperty("margin-top");if(window.f226l[0]===root)e.parentElement.style.removeProperty("overflow-y")})()`, () => rows(p));
  if (screen === "panel-timing-starts") await own("Phone and computer", "the box against its word", `(()=>{${PAGE}wait().style.setProperty("margin-left","-14px","important")})()`, `(()=>{${PAGE}wait().style.removeProperty("margin-left")})()`, () => gaps(p));
}

for (const width of [390, 1280] as const) describe(`${width}px`, () => {
  const row = (screen: string, entry: string, body: (p: Ed, q: string, errors: string[]) => Promise<void>) => it(`Design ${screen} ${width}`, async () => {
    const errors: string[] = []; let w: World | undefined, p: Ed | undefined;
    try { w = await world([entry], width === 390); const one = w.parts.get(entry)!; p = await openEditor(w.s, one, width); await body(p, one.q, errors); }
    catch (e) { errors.push(String(e).split("\n")[0]! + (p ? " | the panel: " + await words(p) : "")); const dir = picsDir(); if (p && dir) await p.screenshot({ path: `${dir}/stopped-${screen}-${width}.png` }).catch(() => {}); }
    finally { await w?.close(); }
    if (errors.length) throw new Error(errors.join("\n"));
  }, 180_000);
  row("save-bar", "part-button", (p, _q, errors) => design(p, errors, "save-bar", SECTION, true));
  row("panel-animation", "part-button", async (p, q, errors) => { await animation(p, q); await design(p, errors, "panel-animation", PART, true); });
  row("panel-timing-starts", "part-button", async (p, q, errors) => { await animation(p, q); await timing(p);
    errors.push(...(await rows(p)).map(f => `Design ${f.rule} panel-timing-starts ${width}: ${f.says}`)); await design(p, errors, "panel-timing-starts", SECTION, true); });
  const state = (screen: string, entry: string, choice: Choice, wait: string) => row(screen, entry, async (p, q, errors) => {
    await animation(p, q); await timing(p); await choose(p, choice); await type(p, wait); await design(p, errors, screen, SECTION, false);
  });
  state("state-starts-previous", "part-button", "After previous", "1.5");
  state("state-starts-time", "part-button", "At time", "2");
  state("state-starts-scroll", "part-button", "On scroll", "0");
  state("state-card-row", "part-card", "At time", "2");
});
