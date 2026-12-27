// T235.2 row 2 and the CMS DESIGN of the tab Animation, at 390 and 1280. Every case opens its own window.
import { afterAll, beforeAll, describe, it } from "vitest";
import { animation, frames, js, N, openEditor, PAGE, panel, phone, picsDir, toPanel, words, type Ed } from "./helpers/dyn-t226-page";
import { judge, labels, picture, twice, type Finding, type Region } from "./helpers/cms-design";
import { pickIn, plant, readLists, world235, type ListName, type World235 } from "./helpers/dyn-t235-pieces";

const top = "[data-studio-topbar]", layers = ".studio-cell-library", canvas = ".studio-cell-canvas", LIST: ListName[] = ["Entrance", "Loop"];
const region: Region = { root: panel, tabs: ["Content", "Style", "Animation", "Show when"], tabsAt: panel + " [data-insp-tab-btn]", panelSpacing: true, fits: true };
const bar = [".studio-back", "#lg-section-name", "[data-studio-status]", "[data-studio-validation-chip]", ".builder-context > summary", "[data-preview-show]", "#lg-section-save"];
/** S0: no mark for a navy focus ring on a navy choice, nor for long labels of other rows. */
const allowed = (f: Finding) => /Fill in one by one|Take out of the row/.test(f.says) || /focus/i.test(f.says) && /navy|1b3a5c/i.test(f.says);
const layout = (p: Ed) => js<Finding[]>(p, `(()=>{${PAGE}
  const out=[],fail=(w,d)=>out.push({rule:"Layout",says:w+" "+JSON.stringify(d)}),items=${N(bar)}.map(s=>all(s,document.querySelector("${top}"))[0]);
  if(items.some(e=>!e)||Math.max(...items.map(e=>rect(e).top))>=Math.min(...items.map(e=>rect(e).bottom)))fail("Back, name, status, Checks, menu, Preview, Save in one row",items.map(e=>e?clean(e):"missing"));
  const b=["${layers}","${canvas}","${panel}"].map(s=>rect(document.querySelector(s)));
  if(b.some((r,i)=>!r.width||!r.height||i&&(innerWidth===390?r.top<b[i-1].bottom-1:r.left<b[i-1].right-1))||innerWidth===1280&&(Math.abs(b[0].width-230)>1||Math.abs(b[2].width-270)>1))fail("Layers, canvas, settings",b.map(r=>[r.left,r.top,r.width,r.height].map(Math.round)));
  const f=rect(document.querySelector("${phone}"));if(!f.width||f.width>=f.height)fail("the canvas opens on Phone",[f.width,f.height]);
  return out})()`);
const canvasCheck = (p: Ed) => js<Finding[]>(p, `(()=>{
  const d=document.querySelector("${phone}")?.contentDocument,out=[],bad=says=>out.push({rule:"Canvas",says});
  if(!d?.body.innerText.includes("Sample headline")){bad("the page is not in the phone: "+d?.body.innerText.slice(0,80));return out}
  const names=[...d.querySelectorAll("[data-lg-editor-only],[data-admin-preview-hint],[role=tooltip]")].filter(e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&e.innerText.trim());
  const r=d.createRange(),w=d.createTreeWalker(d.body,4);
  for(const n of names){const b=n.getBoundingClientRect();w.currentNode=d.body;
    for(let t;t=w.nextNode();){if(names.some(x=>x.contains(t))||!t.data.trim()||!t.parentElement.checkVisibility())continue;r.selectNodeContents(t);
      for(const q of r.getClientRects())if(Math.min(b.right,q.right)-Math.max(b.left,q.left)>=1&&Math.min(b.bottom,q.bottom)-Math.max(b.top,q.top)>=1)bad("the name "+n.innerText.trim()+" covers "+t.data.trim())}}
  return out})()`);
const once = async (p: Ed): Promise<Finding[]> => [...twice(await labels(p as never, panel)), ...twice(await js<string[]>(p, `(()=>{${PAGE}return all("[data-insp-control]").map(e=>e.getAttribute("data-insp-control"))})()`))];
const measure = async (p: Ed, rule: string): Promise<string[]> => (rule === "Layout" ? await layout(p) : rule === "Canvas" ? await canvasCheck(p) : rule === "One place" ? await once(p) : await judge(p as never, region))
  .filter(f => f.rule === rule && !allowed(f)).map(f => f.says);

/* ---------- T235.2 row 2 ---------- */
/** `chosen` = Slide in and Pulse stand there now. */
async function rowTwo(p: Ed, chosen: boolean): Promise<string[]> {
  const l = await readLists(p), out: string[] = [];
  for (const n of LIST) { const x = l[n]; if (!x) { out.push(`no list ${n}`); continue; }
    if (x.spoken !== n) out.push(`${n} is called "${x.spoken}" for a screen reader`);
    out.push(...x.cut.map(t => `${n}: ${t}`));
    if (!chosen) continue;
    const want = n === "Entrance" ? "Slide in" : "Pulse"; if (x.picked !== want) out.push(`${n} shows ${x.picked || "nothing"}, not ${want}`);
    if (x.kind === "list" ? x.ink !== "#1a1f36" : x.ink !== "#ffffff" || x.ground !== "#1b3a5c") out.push(`${n}: the chosen value is ${x.ink} on ${x.ground} in a ${x.kind}`); }
  const above = await js<string[]>(p, `(()=>{${PAGE} const t=all("[data-part-timing]")[0],o=t?[[rect(t).top,"the blue line"]]:[];
    // A name = the words one sees, without the mark ● before it and without buttons (Desktop, Reset) and boxes beside it.
    const name=e=>{const w=document.createTreeWalker(e,4),s=[];for(let n;n=w.nextNode();){const h=n.parentElement;if(seen(h)&&!h.closest("button,select,input,textarea,[role=group],[role=radiogroup],[data-here-dot]"))s.push(n.data)}
      return s.join(" ").replace(/[●↺]/g," ").replace(/\\s+/g," ").trim()};
    const rows=all("[data-look-key]").map(r=>[...r.children].find(e=>e.matches("span")&&seen(e)&&name(e))).filter(Boolean);
    for(const e of new Set([...all(".form-label,label,legend,summary"),...rows]))if(!e.closest("[data-part-timing]")&&name(e))o.push([rect(e).top,name(e)]);
    return [...new Set(o.sort((a,b)=>a[0]-b[0]).map(x=>x[1]))].slice(0,3)})()`);
  if (N(above) !== N(["the blue line", "Entrance", "Loop"])) out.push(`from top to bottom stand ${above.join(", ")}`);
  return out;
}
const own = `const c=ctl(rowOf("Entrance")),b=c.box,on=c.kind==="list"?b:c.parts.find(isOn);`;
const rowPlants: [string, string, string][] = [
  ["the chosen value pale", own + `on.style.setProperty("transition","none","important");on.style.setProperty("color","#8a93a3","important")`, own + `on.style.removeProperty("color")`],
  ["another name for a screen reader", own + `window.f235=b.getAttribute("aria-label");window.f235by=b.getAttribute("aria-labelledby");b.removeAttribute("aria-labelledby");b.setAttribute("aria-label","How it appears")`, own + `window.f235===null?b.removeAttribute("aria-label"):b.setAttribute("aria-label",window.f235);if(window.f235by)b.setAttribute("aria-labelledby",window.f235by)`],
  ["a list pushed past the edge", own + `b.style.setProperty("position","relative","important");b.style.setProperty("left","120px","important")`, own + `b.style.removeProperty("left");b.style.removeProperty("position")`],
  ["another setting above them", `root.insertAdjacentHTML("afterbegin",'<label class="f235l" style="display:block;position:fixed;top:1px;width:60px;height:12px">Speed</label>')`, `document.querySelectorAll(".f235l").forEach(e=>e.remove())`]];

/* ---------- the design: each rule with its planted fault ---------- */
const put = (html: string) => `root.insertAdjacentHTML("afterbegin",${N(`<div id="f235d">${html}</div>`)})`, gone = `document.querySelector("#f235d")?.remove()`;
const doc = `const d=document.querySelector("${phone}").contentDocument;`;
const RULES: [string, string, string, string][] = [
  ["Layout", "Save missing", `document.querySelector("#lg-section-save").style.setProperty("display","none","important")`, `document.querySelector("#lg-section-save").style.removeProperty("display")`],
  ["Side panel", "a tab too many", put('<div data-insp-tab-btn role="tab">Surplus</div>'), gone],
  ["One place", "a setting named twice", put("<label>Repeated</label><label>Repeated</label>"), gone],
  ["Words", "a label of six words", put("<label>Choose when this part starts here</label>"), gone],
  ["Controls", "a slider of the browser", put('<input type="range" style="display:block!important">'), gone],
  ["Look", "words in magenta", put('<div style="color:#ff00ff!important">Ink</div>'), gone],
  ["Canvas", "a name over the headline", `${doc}const w=d.createTreeWalker(d.body,4);let n;while((n=w.nextNode())&&!n.data.includes("Sample headline"));const r=d.createRange();r.selectNodeContents(n);const b=r.getBoundingClientRect(),e=d.body.appendChild(d.createElement("div"));e.id="f235c";e.setAttribute("data-lg-editor-only","");e.textContent="Title";e.style.cssText="position:fixed!important;z-index:2147483647!important;display:block!important;left:"+(b.left+10)+"px!important;top:"+b.top+"px!important"`, `${doc}d.querySelector("#f235c")?.remove()`],
  ["Minimal", "a line under the window", put('<div style="position:fixed!important;top:110vh!important">Below</div>'), gone],
  ["Phone and computer", "a word past the edge", put('<div style="position:fixed!important;right:-30px!important;top:200px!important">Outside</div>'), gone]];

for (const width of [390, 1280] as const) describe(`${width}px`, () => {
  let w: World235; const parts = new Map<string, ReturnType<World235["part"]>>();
  beforeAll(async () => { w = await world235(); }, 120_000);
  afterAll(async () => { await w?.close(); }, 60_000);
  const row = (name: string, entry: string, body: (p: Ed, red: string[]) => Promise<void>, picked = true) => it(name, async () => {
    const red: string[] = []; let p: Ed | undefined;
    try {
      if (!parts.has(entry)) parts.set(entry, w.part(entry));
      const one = await parts.get(entry)!; p = await openEditor(w.s, one, width); if (picked) await animation(p, one.q); await rest(p); await body(p, red);
    } catch (e) { red.push("stopped: " + String(e).split("\n")[0]! + (p ? " | the panel: " + (await words(p)).slice(0, 250) : "")); const d = picsDir(); if (p && d) await p.screenshot({ path: `${d}/stopped-${name.replace(/\W+/g, "-")}.png` }).catch(() => {}); }
    finally { await p?.context().close().catch(() => {}); }
    if (red.length) throw new Error(red.map(t => `${name}: ${t}`).join("\n"));
  }, 90_000);
  /** Nothing pointed at, no focus, no fade under way. */
  const rest = async (p: Ed) => { await p.mouse.move(1, 1); await js(p, `(()=>{document.activeElement?.blur?.();for(const a of document.getAnimations())if(a instanceof CSSTransition)a.finish()})()`); await frames(p); };
  const chooseBoth = async (p: Ed, red: string[]) => { for (const [l, v] of [["Entrance", "Slide in"], ["Loop", "Pulse"]] as const) try { await pickIn(p, l, v); } catch (e) { red.push(String(e).split("\n")[0]!); } await rest(p); };

  for (const [name, entry] of [["Button", "part-button"], ["Choice", "part-choice"], ["Name", "part-name"], ["Card", "part-card"]] as const) row(`T235.2 row 2 ${name} ${width}`, entry, async (p, red) => {
    red.push(...(await rowTwo(p, false)).map(t => "as it opens: " + t));
    await chooseBoth(p, red); red.push(...(await rowTwo(p, true)).map(t => "Slide in and Pulse chosen: " + t));
    if (entry === "part-button" && (await readLists(p)).Entrance) for (const [what, on, off] of rowPlants) { const t = await plant(p, "T235.2 row 2", `${width}: ${what}`, on, off, () => rowTwo(p, true)); if (t) red.push(t); }
  });
  for (const [screen, entry] of [["panel-animation", "part-button"], ["panel-animation-short", "part-choice"]] as const) {
    for (const [rule, what, on, off] of RULES) row(`Design ${rule} ${screen} ${width}`, entry, async (p, red) => {
      red.push(...(await measure(p, rule)).map(t => "as it opens: " + t));
      const t = await plant(p, rule, `${screen} ${width} ${what}`, on, off, () => measure(p, rule)); if (t) red.push(t);
      await chooseBoth(p, red); red.push(...(await measure(p, rule)).map(t => "Slide in and Pulse chosen: " + t));
    });
    row(`Design picture ${screen} ${width}`, entry, async (p, red) => {
      await toPanel(p); await picture(p as never, screen); await chooseBoth(p, red); await toPanel(p); await picture(p as never, screen + "-chosen");
    });
  }
  row(`Design picture save-bar ${width}`, "part-button", async p => { await js(p, "scrollTo(0,0)"); await frames(p); await picture(p as never, "save-bar"); }, false);
});
