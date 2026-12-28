// T318.1 and T318.2, beside the table: a Save that fails, the focus, the two faults planted for the table, and the design of the
// side panel with a Text picked. The design checks are those of dyn-t226-3-design.test.ts; Clear has a check of its own here.
import { appendFileSync } from "node:fs";
import { animation, frames, js, N, openEditor, PAGE, panel, phone, picsDir, quiet, save, toPanel, vis, type Ed, type World } from "./dyn-t226-page";
import { breakIt, judge, labels, noteBreak, picture, twice, type Finding, type Region } from "./cms-design";
import { content, flat, here, press, setUp, tab, TABLE, walk } from "./dyn-t318-words";

const PART = ["Content", "Style", "Animation", "Show when"];
const top = "[data-studio-topbar]", layers = ".studio-cell-library", canvas = ".studio-cell-canvas";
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

/** Clear: the name of each setting stands above its box or in one line with it, and is a word a person can read. */
const clear = (p: Ed) => js<Finding[]>(p, `(()=>{${PAGE}
  const out=[],bad=says=>out.push({rule:"Clear",says}),boxes="button,select,input,textarea,[role=switch]";
  for(const c of all("[data-insp-control]").filter(e=>!e.querySelector("[data-insp-control]"))){
    const box=all(boxes,c)[0]??all("label",c)[0];if(!box)continue;const id=c.dataset.inspControl,g=c.closest(".form-group")??c,b=rect(box);
    const names=all("*",g).filter(e=>own(e)&&!e.closest("button,select,option,[data-insp-option]")).filter(e=>{const r=rect(e);return r.bottom<=b.top+3&&b.top-r.bottom<40||Math.min(r.bottom,b.bottom)-Math.max(r.top,b.top)>4});
    if(!names.some(e=>/[a-z]{3}/i.test(own(e))))bad(id+": no name above or beside its box; there stands "+JSON.stringify(clean(g).slice(0,60)))}
  return out})()`);
const openTab = async (p: Ed, name: string) => { const b = vis(p, `[data-insp-tab-btn="${name}"]`).first(); if (await b.getAttribute("aria-selected") !== "true") await b.click(); await quiet(p); await toPanel(p); };
/** Design faults of today's panel that the order's page doesn't name: written down, not red. */
export const OLDER: RegExp[] = [];
export async function design(w: World, width: number): Promise<string[]> {
  const one = w.parts.get("part-text")!, errors: string[] = [], dir = picsDir(); setUp(w, one, "text");
  const p = await openEditor(w.s, one, width), at = region(PART);
  const found = async () => [...await layout(p), ...await canvasCheck(p, true), ...await once(p), ...await gaps(p), ...await clear(p), ...await judge(p as never, at)];
  try {
    await animation(p, one.q);
    for (const [screen, name] of [["panel-text", "Content"], ["panel-style", "Style"], ["panel-animation", "Animation"]] as const) {
      await openTab(p, name); await p.mouse.move(1, 1); await frames(p);
      try { await picture(p as never, screen); } catch (e) { errors.push(`Design Look ${screen} ${width}: ${String(e).split("\n")[0]}`); }
      for (const f of await found()) { const t = `Design ${f.rule} ${screen} ${width}: ${f.says}`; if (!OLDER.some(o => o.test(t))) errors.push(t); else if (dir) appendFileSync(`${dir}/OLDER-${width}.md`, t + "\n"); }
    }
    const where = `panel-animation ${width}`, put = (html: string) => `document.querySelector("${panel}").insertAdjacentHTML("afterbegin",${N(`<div id="f318">${html}</div>`)})`, gone = `document.querySelector("#f318")?.remove()`;
    for (const [rule, what, html] of [["Look", "words in magenta", '<div style="color:#ff00ff!important">Ink</div>'], ["Words", "a label of six words", "<label>Choose when this part starts here</label>"],
      ["Controls", "a slider of the browser", '<input type="range" style="display:block!important">'], ["Phone and computer", "a word past the edge", '<div style="position:fixed!important;right:-30px!important;top:200px!important">Outside</div>'],
      ["Minimal", "a line under the window", '<div style="position:fixed!important;top:110vh!important">Below</div>']] as const)
      if (!await breakIt(p as never, at, rule, `${where} ${what}`, put(html), gone)) errors.push(`${where}: the planted fault stayed unnoticed: ${rule}, ${what}`);
    const own = async (rule: string, what: string, script: string, undo: string, check: () => Promise<Finding[]>) => {
      const old = (await check()).map(f => f.says); let red: Finding | undefined;
      for (let i = 0; i < 3 && !red; i++) { await js(p, script); await frames(p); red = (await check()).find(f => f.rule === rule && !old.includes(f.says)); await js(p, undo); await frames(p); }
      if (red) noteBreak(rule, `${where} ${what}`, red.says); else errors.push(`${where}: the planted fault stayed unnoticed: ${rule}, ${what}`);
    };
    await own("One place", "a setting named twice", put("<label>Repeated</label><label>Repeated</label>"), gone, () => once(p));
    await own("Layout", "Save missing", `document.querySelector("#lg-section-save").style.setProperty("display","none","important")`, `document.querySelector("#lg-section-save").style.removeProperty("display")`, () => layout(p));
    const name = `[...document.querySelectorAll('${panel} [data-insp-control="part-text/animation/words-appear"],${panel} [data-insp-control="part-text/animation/words-appear"] *')].flatMap(e=>[e.closest(".form-group")??e]).flatMap(g=>[...g.querySelectorAll("label,.form-label")])`;
    await own("Clear", "the name of ‘Words appear’ hidden", `${name}.forEach(e=>e.style.setProperty("visibility","hidden","important"))`, `${name}.forEach(e=>e.style.removeProperty("visibility"))`, () => clear(p));
  } catch (e) { errors.push(`design ${width} stopped: ${String(e).split("\n")[0]}`); } finally { await p.context().close().catch(() => {}); }
  return errors;
}

/* ---------- a Save that fails, and one with nothing to say: on a Divider with a line ---------- */
const LINE = TABLE.divider!.find(r => r.id.endsWith("/line"))!, AT = "props.dyn.divider_look.line";
const status = (p: Ed) => js<string>(p, `[...document.querySelectorAll("[data-insp-save-status],[data-studio-status]")].filter(e=>e.checkVisibility()).map(e=>e.innerText.replace(/\\s+/g," ").trim()).filter(Boolean).join(" / ")`);
export async function trial(w: World, width: number, kind: "refused" | "lost" | "offline"): Promise<string[]> {
  const one = w.parts.get("part-divider")!, out: string[] = [], bad = (t: string) => out.push(`${kind} ${width}: ${t}`); setUp(w, one, "divider");
  const start = flat(content(w, one).part), p = await openEditor(w.s, one, width), held = () => flat(content(w, one).part)[AT];
  let broken = true, hit = 0;
  try {
    await animation(p, one.q); await press(p, LINE, "Thick");
    await p.route("**/*", async route => {
      const r = route.request(), u = new URL(r.url()), patch = r.method() === "PATCH" && /\/sections\/[^/]+$/.test(u.pathname);
      if (!broken || !/\/admin\//.test(u.pathname) || kind !== "offline" && !patch) return route.fallback();
      hit++; if (kind === "offline") return route.abort("internetdisconnected");
      if (kind === "refused") return route.fulfill({ status: 422, json: { code: "unknown", error: "refused by the test" } });
      const headers = Object.fromEntries(Object.entries(await r.allHeaders()).filter(([k]) => !/^:|^(host|content-length|connection)$/.test(k)));
      const res = await w.s.ask(u.pathname + u.search, { method: "PATCH", headers, body: r.postData() ?? "" }); if (res.status >= 400) bad(`the test's own request was refused: ${res.status}`);
      return route.abort("connectionreset");
    });
    const click = async () => { await p.locator("#lg-section-save").click(); const all = p.locator("[data-insp-save-all]").filter({ visible: true }).first(); await all.waitFor({ timeout: 1500 }).then(() => all.click(), () => {}); };
    await click(); const wanted = kind === "refused" ? /Not saved\. Try again\./ : kind === "offline" ? /Save not confirmed\. Try again\./ : /Save not confirmed\. Try again\.|\bSaved\b/; let says = "";
    for (let i = 0; i < 100 && !wanted.test(says = await status(p)); i++) await p.waitForTimeout(100);
    await p.waitForTimeout(3000); const later = await status(p);
    if (!hit) bad("no request of Save was seen, the trial proves nothing");
    if (!wanted.test(says) || !wanted.test(later)) bad(`the editor says ${N(says)}, 3 s later ${N(later)}; wanted ${wanted}`);
    if (kind === "lost" ? held() !== "thick" : held() !== undefined) bad(`the store holds ${N(held())} after it`);
    await tab(p, LINE); if (await here(p, LINE) !== "Thick") bad(`the panel lost the choice: ${N(await here(p, LINE))}`);
    broken = false; if (!/\bSaved\b/.test(later) || /not/i.test(later)) { await save(p); await p.waitForTimeout(500); }
    const now = flat(content(w, one).part), changed = Object.keys(now).filter(k => now[k] !== start[k]); if (N(changed) !== N([AT]) || held() !== "thick") bad(`with the connection back the store holds ${N(changed.map(k => [k, now[k]]))}`);
    if (!/Saved/.test(says = await status(p))) bad(`with the connection back the editor says ${N(says)}`);
  } catch (e) { bad(`stopped: ${String(e).split("\n")[0]}`); } finally { await p.context().close().catch(() => {}); }
  return out;
}
/** A Save without a change stores the same content; the focus stays on the row after a press by mouse and by Space. */
export async function still(w: World, width: number): Promise<string[]> {
  const one = w.parts.get("part-divider")!, out: string[] = []; setUp(w, one, "divider");
  const p = await openEditor(w.s, one, width), before = N(content(w, one).json);
  try {
    await animation(p, one.q); const b = p.locator("#lg-section-save"); if (await b.isEnabled()) await save(p);
    if (N(content(w, one).json) !== before) out.push(`${width}: a Save without a change altered the content: ${N(content(w, one).part).slice(0, 300)}`);
    for (const [v, key] of [["Dashed", false], ["Thick", true]] as const) { await press(p, LINE, v, key);
      const at = await here(p, LINE, "[c.contains(document.activeElement),document.activeElement.dataset.inspOption??document.activeElement.tagName,state(c)]");
      if (N(at) !== N([true, v, v])) out.push(`${width}: after a press ${key ? "by Space" : "by mouse"} on ${v}: focus in the row, on, chosen = ${N(at)}`); }
  } catch (e) { out.push(`${width}: stopped: ${String(e).split("\n")[0]}`); } finally { await p.context().close().catch(() => {}); }
  return out;
}
/** The table itself: a choice that is stored and changes nothing, and a value left behind after Reset, must both turn it red. */
export async function faults(w: World, width: number): Promise<string[]> {
  const out: string[] = [];
  for (const [fault, row, wanted] of [["no effect", "line", /visitor: wanted thin/], ["leftover", "line-width", /after Reset and save the store holds/]] as const) {
    const says = (await walk(w, "divider", width, { rows: [row], fault })).find(t => wanted.test(t));
    if (says) noteBreak("Table", `divider ${width} ${fault}`, says.slice(0, 300)); else out.push(`${width}: the planted fault stayed unnoticed: ${fault}`);
  }
  return out;
}
