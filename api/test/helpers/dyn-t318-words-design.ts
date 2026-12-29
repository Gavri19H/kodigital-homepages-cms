// T318.1 and T318.2, beside the table: a Save that fails, the focus, the two faults planted for the table, and the design of the
// side panel with a Text picked. The design checks are those of dyn-t226-3-design.test.ts; Clear has a check of its own here.
import { exactWait } from "./page-ready";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { animation, frames, js, N, openEditor, PAGE, panel, phone, picsDir, quiet, save, toPanel, vis, type Ed, type World } from "./dyn-t226-page";
import { breakIt, judge, labels, noteBreak, picture, twice, type Finding, type Region } from "./cms-design";
import { content, flat, here, press, setUp, tab, TABLE, walk } from "./dyn-t318-words";

const lines = (file: string): string[] => { const f = `${picsDir()}/${file}`; return picsDir() && existsSync(f) ? readFileSync(f, "utf8").split("\n").filter(Boolean) : []; };
/** What an older part of the editor does wrong: written down once with place and measure, not red. */
const old = (t: string) => { const l = lines("OLD.md"); if (picsDir() && !l.includes(t)) writeFileSync(`${picsDir()}/OLD.md`, [...l, t].join("\n") + "\n"); };
/** Each run writes BROKEN.md anew: the lines of the runs before, the other width above all, stay in it. */
const before = lines("BROKEN.md"), place = (t: string) => t.split(" | ").slice(0, 2).join(" | ");
const keep = () => { const now = lines("BROKEN.md"), l = [...before.filter(b => !now.some(n => place(n) === place(b))), ...now]; if (picsDir() && l.length) writeFileSync(`${picsDir()}/BROKEN.md`, [...new Set(l)].join("\n") + "\n"); };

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
  // Not every setting carries the mark of a control: a group with a box, and a list that stands alone, count too.
  const free=e=>!e.closest("[data-insp-control]")&&!e.querySelector("[data-insp-control]"),groups=all(".form-group").filter(e=>free(e)&&!e.querySelector(".form-group")&&all(boxes,e).length);
  for(const c of [...all("[data-insp-control]").filter(e=>!e.querySelector("[data-insp-control]")),...groups,...all("select").filter(e=>free(e)&&!groups.some(g=>g.contains(e)))]){
    const box=c.matches("select")?c:all(boxes,c)[0]??all("label",c)[0];if(!box)continue;const id=c.dataset.inspControl??(c.getAttribute("aria-label")||c.name||c.id||"a setting without a mark"),g=c.closest(".form-group")??c,b=rect(box);
    const only=a=>all("[data-insp-control]",a).every(x=>g.contains(x)||x.contains(g));let wide=g;for(let n=0;n<4&&wide.parentElement&&wide.parentElement!==document.querySelector("${panel}")&&only(wide.parentElement);n++)wide=wide.parentElement;
    const names=all("label,legend,summary,.form-label,span",wide).filter(e=>/[a-z]{3}/i.test(own(e))&&!e.closest("button,select,option,[data-insp-option]")).filter(e=>{const r=rect(e);return r.bottom<=b.top+3&&b.top-r.bottom<20||Math.min(r.bottom,b.bottom)-Math.max(r.top,b.top)>4});
    if(!names.length)bad(id+": no name above or beside its box; there stands "+JSON.stringify(clean(g).slice(0,60))+" in "+(()=>{const l=[];for(let a=box,n=0;a&&n<7;a=a.parentElement,n++)l.push(a.tagName.toLowerCase()+"."+String(a.className).split(" ").slice(0,2).join("."));return l.join(" < ")})()+", above it "+all("*",g.parentElement).filter(e=>own(e)&&rect(e).bottom<=b.top+3).slice(-2).map(e=>e.tagName+"."+e.className+" "+own(e)).join(", "))}
  return out})()`);
const openTab = async (p: Ed, name: string) => { const b = vis(p, `[data-insp-tab-btn="${name}"]`).first(); if (await b.getAttribute("aria-selected") !== "true") await b.click(); await quiet(p); await toPanel(p); };
/** Design faults of today's panel that the order's page doesn't name: written down, not red. */
export const OLDER: RegExp[] = [];
export async function design(w: World, width: number): Promise<string[]> {
  const one = w.parts.get("part-text")!, errors: string[] = []; setUp(w, one, "text");
  const p = await openEditor(w.s, one, width), at = region(PART);
  const found = async () => [...await layout(p), ...await canvasCheck(p, true), ...await once(p), ...await gaps(p), ...await clear(p), ...await judge(p as never, at)];
  try {
    await animation(p, one.q);
    for (const [screen, name] of [["panel-text", "Content"], ["panel-style", "Style"], ["panel-animation", "Animation"]] as const) {
      await openTab(p, name); await p.mouse.move(1, 1); await frames(p);
      try { await picture(p as never, screen); } catch (e) { errors.push(`Design Look ${screen} ${width}: ${String(e).split("\n")[0]}`); }
      for (const f of await found()) { const t = `Design ${f.rule} ${screen} ${width}: ${f.says}`; if (!OLDER.some(o => o.test(t))) errors.push(t); else old(t); }
    }
    if (width !== 1280) return errors; // the planted faults: one screen, one width
    const where = `panel-animation ${width}`, put = (html: string) => `document.querySelector("${panel}").insertAdjacentHTML("afterbegin",${N(`<div id="f318">${html}</div>`)})`, gone = `document.querySelector("#f318")?.remove()`;
    for (const [rule, what, html] of [["Look", "words in magenta", '<div style="color:#ff00ff!important">Ink</div>'], ["Words", "a label of six words", "<label>Choose when this part starts here</label>"],
      ["Controls", "a slider of the browser", '<input type="range" style="display:block!important">'], ["Phone and computer", "a word past the edge", '<div style="position:fixed!important;right:-30px!important;top:200px!important">Outside</div>'],
      ["Minimal", "a line under the window", '<div style="position:fixed!important;top:110vh!important">Below</div>']] as const)
      if (!await breakIt(p as never, at, rule, `${where} ${what}`, put(html), gone)) errors.push(`${where}: the planted fault stayed unnoticed: ${rule}, ${what}`);
    const own = async (rule: string, what: string, script: string, undo: string, check: () => Promise<Finding[]>) => {
      const stood = (await check()).map(f => f.says); let red: Finding | undefined;
      for (let i = 0; i < 3 && !red; i++) { await js(p, script); await frames(p); red = (await check()).find(f => f.rule === rule && !stood.includes(f.says)); await js(p, undo); await frames(p); }
      if (red) noteBreak(rule, `${where} ${what}`, red.says); else errors.push(`${where}: the planted fault stayed unnoticed: ${rule}, ${what}`);
    };
    await own("One place", "a setting named twice", put("<label>Repeated</label><label>Repeated</label>"), gone, () => once(p));
    await own("Layout", "Save missing", `document.querySelector("#lg-section-save").style.setProperty("display","none","important")`, `document.querySelector("#lg-section-save").style.removeProperty("display")`, () => layout(p));
    const name = `[...document.querySelectorAll('${panel} *')].filter(e=>!e.closest("select,button")&&/^entrance/i.test([...e.childNodes].filter(n=>n.nodeType===3).map(n=>n.data).join("").trim()))`;
    const why = async () => N(await js(p, `(()=>{${PAGE}const h=${name};return [h.length+" found, in sight "+h.filter(e=>all("*").includes(e)).map(e=>{const l=[];for(let a=e,n=0;a&&n<5;a=a.parentElement,n++)l.push(a.tagName+"."+a.className);return l.join(" < ")}),all("[data-insp-control],.form-group,select").map(e=>(e.dataset.inspControl??e.tagName)+": "+clean(e).slice(0,40))]})()`));
    await own("Clear", "the name of ‘Entrance’ hidden", `${name}.forEach(e=>e.style.setProperty("visibility","hidden","important"))`, `${name}.forEach(e=>e.style.removeProperty("visibility"))`, () => clear(p)); if (errors.some(e => /unnoticed: Clear/.test(e))) errors.push(`the names and settings there: ${(await why()).slice(0, 900)}`);
  } catch (e) { errors.push(`design ${width} stopped: ${String(e).split("\n")[0]}`); } finally { keep(); await p.context().close().catch(() => {}); }
  return errors;
}

/* ---------- a Save that fails, and one with nothing to say: on a Text with a box ---------- */
const at = (id: string) => TABLE.text!.find(r => r.id.endsWith("/" + id))!, ROW = at("box-width"), OTHER = at("box-strength"), CHOICE = "Hug the words", STORED = "fit_content";
const status = (p: Ed) => js<string>(p, `[...new Set(document.body.innerText.split("\\n").map(t=>t.trim()).filter(t=>/^(Saved\\b|Not saved|Save not confirmed)/.test(t)))].join(" / ")`).catch(() => "");
/** A Text that has a box, so that the settings of the box stand in the panel. */
function boxedText(w: World) {
  const one = w.parts.get("part-text")!; setUp(w, one, "text"); const c = content(w, one); c.part.props.dyn = { text_look: { background: "soft_box_theme_colour" } };
  (w.s.db as any).prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(N(c.json), c.id); return one;
}
const isSave = (r: { method(): string; url(): string }) => r.method() === "PATCH" && /\/sections\/[^/]+$/.test(new URL(r.url()).pathname);
/** What the older Save says wrongly goes to OLD.md; red is only what loses work: the store, or the choice in the panel. */
export async function trial(w: World, width: number, kind: "refused" | "lost" | "offline"): Promise<string[]> {
  const one = boxedText(w), out: string[] = [], bad = (t: string) => out.push(`${kind} ${width}: ${t}`), late = (t: string) => old(`Save ${kind} ${width}: ${t}`);
  const start = flat(content(w, one).part), p = await openEditor(w.s, one, width), held = () => flat(content(w, one).part)[ROW.path];
  let broken = true, hit = 0, sent = 0, step = "opening", loads = 0; const asked: string[] = [];
  const shown = async () => { await p.waitForTimeout(1500); await quiet(p); if (!await vis(p, '[data-insp-tab-btn="Style"]').first().isVisible()) await animation(p, one.q); await tab(p, ROW); return here(p, ROW); };
  try {
    await animation(p, one.q); await press(p, ROW, CHOICE); p.on("framenavigated", f => { if (f === p.mainFrame()) loads++; });
    await p.route("**/*", async route => {
      const r = route.request(), u = new URL(r.url()), patch = isSave(r); if (patch) sent++;
      if (!broken || !/\/admin\//.test(u.pathname) || kind !== "offline" && !patch) return route.fallback();
      if (patch) hit++; else asked.push(`${r.method()} ${u.pathname.replace(/[^/]{20,}/g, "…")}`);
      if (kind === "offline") return route.abort("internetdisconnected");
      if (kind === "refused") return route.fulfill({ status: 422, json: { code: "unknown", error: "refused by the test" } });
      const headers = Object.fromEntries(Object.entries(await r.allHeaders()).filter(([k]) => !/^:|^(host|content-length|connection)$/.test(k)));
      const res = await w.s.ask(u.pathname + u.search, { method: "PATCH", headers, body: r.postData() ?? "" }); if (res.status >= 400) bad(`the test's own request was refused: ${res.status}`);
      return route.abort("connectionreset");
    });
    const click = async () => { await p.locator("#lg-section-save").click(); const all = p.locator("[data-insp-save-all]").filter({ visible: true }).first(); await all.waitFor({ timeout: 1500 }).then(() => all.click(), () => {}); };
    step = "the failing Save"; await click(); const wanted = kind === "refused" ? /^Not saved\. Try again\.$/ : kind === "offline" ? /^Save not confirmed\. Try again\.$/ : /^(Save not confirmed\. Try again\.|Saved\b.*)$/; let says = "";
    for (let i = 0; i < 100 && !wanted.test(says = await status(p)); i++) await p.waitForTimeout(100);
    await exactWait(p, 3000); const later = await status(p);
    if (!hit) bad("no request of Save was seen, the trial proves nothing");
    if (kind === "offline") { // pressed again, still without a connection: this press reads first, and the reading fails too
      step = "the second press without connection"; await click(); await exactWait(p, 3000); const again = await status(p); if (!wanted.test(again)) late(`pressed again without connection the editor says ${N(again)}; wanted ${wanted}`);
      if (!asked.some(a => a.startsWith("GET"))) late(`pressed twice without connection nothing was read, only ${hit} times sent`); hit = 1; }
    if (kind !== "lost" && loads) late(`the page loaded itself anew ${loads} times after the failing Save`);
    if (!wanted.test(says) || !wanted.test(later)) late(`the editor says ${N(says)}, 3 s later ${N(later)}; wanted ${wanted}`);
    if (kind === "lost" ? held() !== STORED : held() !== undefined) bad(`the store holds ${N(held())} after it`);
    if (hit > 1) late(`one press of Save sent ${hit} requests`);
    step = "the panel after it"; const stays = await shown(); if (stays !== CHOICE) bad(`the panel lost the choice: ${N(stays)}`);
    step = "the connection back"; broken = false; sent = 0; let end = ""; if (!/^Saved\b/.test(later)) { await click(); for (let i = 0; i < 100 && !/^Saved\b/.test(end = await status(p)); i++) await p.waitForTimeout(100); } else end = later;
    const back = await shown();
    if (kind === "lost" ? sent > 1 : sent !== 1) late(`with the connection back the next press sent ${sent} requests of Save`);
    const now = flat(content(w, one).part), changed = [...new Set([...Object.keys(now), ...Object.keys(start)])].filter(k => now[k] !== start[k]);
    if (N(changed) !== N([ROW.path]) || held() !== STORED) bad(`with the connection back the store holds ${N(changed.map(k => [k, now[k]]))}`);
    if (back !== CHOICE) bad(`with the connection back the panel shows ${N(back)}`);
    if (!/^Saved\b/.test(end)) late(`with the connection back the editor says ${N(end)}, later ${N(await status(p))}`);
  } catch (e) { bad(`stopped at ${step}: ${String(e).split("\n")[0]}`); } finally { await p.context().close().catch(() => {}); }
  return out;
}
/** Without a change Save is off; another change leaves the untouched settings stored as they were; the focus stays on the row. */
export async function still(w: World, width: number): Promise<string[]> {
  const one = boxedText(w), out: string[] = [], start = flat(content(w, one).part), stood = N(content(w, one).json), p = await openEditor(w.s, one, width);
  try {
    await animation(p, one.q); await tab(p, ROW); const b = p.locator("#lg-section-save");
    if (await b.isEnabled()) out.push(`${width}: Save can be pressed without a change`);
    if (N(content(w, one).json) !== stood) out.push(`${width}: opening the editor altered the content`);
    await press(p, OTHER, "Solid"); await save(p); const now = flat(content(w, one).part), changed = [...new Set([...Object.keys(now), ...Object.keys(start)])].filter(k => now[k] !== start[k]);
    if (N(changed) !== N([OTHER.path])) out.push(`${width}: saving Box strength changed in the store ${N(changed.map(k => [k, start[k], now[k]]))}`);
    for (let i = 0; i < 40 && await b.isEnabled(); i++) await p.waitForTimeout(100); // off a moment after the answer, later on a slow machine
    if (await b.isEnabled()) out.push(`${width}: Save can still be pressed after it saved`);
    for (const [v, key] of [[CHOICE, false], ["Part width", true]] as const) { await press(p, ROW, v, key);
      const got = await here(p, ROW, "[c.contains(document.activeElement),document.activeElement.dataset.inspOption??document.activeElement.tagName,state(c)]");
      if (N(got) !== N([true, v, v])) out.push(`${width}: after a press ${key ? "by Space" : "by mouse"} on ${v}: focus in the row, on, chosen = ${N(got)}`); }
  } catch (e) { out.push(`${width}: stopped: ${String(e).split("\n")[0]}`); } finally { await p.context().close().catch(() => {}); }
  return out;
}
/** The table itself: a choice that is stored and changes nothing turns it red. */
export async function noEffect(w: World, width: number): Promise<string[]> {
  const out: string[] = [], says = (await walk(w, "divider", width, { rows: ["line"], fault: "no effect" })).find(t => /visitor: wanted thin/.test(t));
  if (says) noteBreak("Table", `divider ${width} stored without effect`, says.slice(0, 400)); else out.push(`${width}: the planted fault stayed unnoticed: stored without effect`);
  keep(); return out;
}
/** The table itself: a value that stays in the store after the way back is noted. */
export async function leftover(w: World, width: number): Promise<string[]> {
  const out: string[] = [];
  // No row here has a Reset: the way back is the first choice. Right after that Save the box is put back into the store, behind the editor's back.
  const one = w.parts.get("part-text")!, row = at("background"), box = "soft_box_theme_colour", kept = lines("LEFT.md"); let after: unknown = "no Save of the way back was seen", saves = 0;
  const seen = await walk(w, "text", width, { rows: ["background"], fault: "no effect", look: async p => {
    await p.route("**/*", async route => {
      const r = route.request(), u = new URL(r.url()); if (!isSave(r) || ++saves !== 2) return route.fallback();
      const headers = Object.fromEntries(Object.entries(await r.allHeaders()).filter(([k]) => !/^:|^(host|content-length|connection)$/.test(k)));
      const res = await w.s.ask(u.pathname + u.search, { method: "PATCH", headers, body: r.postData() ?? "" }), body = await res.text(), c = content(w, one); after = flat(c.part)[row.path];
      (((c.part.props.dyn ??= {}) as any).text_look ??= {}).background = box; (w.s.db as any).prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(N(c.json), c.id);
      return route.fulfill({ status: res.status, contentType: "application/json", body });
    }); return []; } });
  const noted = lines("LEFT.md").filter(t => !kept.includes(t)).find(t => t.includes(row.path) && t.includes(box)), drawn = seen.find(t => /after the way back the visitor's part draws otherwise/.test(t));
  if (picsDir() && noted) writeFileSync(`${picsDir()}/LEFT.md`, lines("LEFT.md").filter(t => t !== noted).map(t => t + "\n").join("")); // the planted line is no finding; those of the walks beside it stay
  if (after === box || typeof after === "string" && /^no Save/.test(after)) out.push(`${width}: left in the store: the plant proves nothing, before it the store held ${N(after)}`);
  if (drawn && (noted || !picsDir())) noteBreak("Table", `text ${width} left in the store`, `${noted ?? ""} ; ${drawn}`.slice(0, 500)); else out.push(`${width}: the planted fault stayed unnoticed: left in the store; LEFT.md ${N(noted)}, the page ${N(drawn)}, all ${N(seen).slice(0, 400)}`);
  keep(); return out;
}
