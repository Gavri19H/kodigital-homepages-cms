// T226: the set-up (every part alone on a screen of its own funnel), the way to a part's Animation tab and its row in the
// section's Timing, and what a visitor gets. It reads; what is right says dyn-t226-table.ts.
import { exactWait } from "./page-ready";
import { readFileSync, mkdirSync } from "node:fs";
import { API, editSection } from "./t39-stage";
import { editor, go_on, openStage, save, text, type Obj, type Stage, type Tab } from "./t41-stage";
import { loadFixture, type Fixture } from "./dyn-look-p05-fixture-load";
import { markOlderEngine } from "./dyn-look-engine-marker";
if (process.env.HAND_PICTURES) process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;
export { save, type Obj, type Stage, type Tab };
export const N = JSON.stringify;
export const CHOICES = ["With screen", "After previous", "At time", "On scroll"] as const;
export type Choice = typeof CHOICES[number];
export const panel = ".studio-cell-inspector", phone = "#lg-studio-canvas-frame";
export const js = <T>(p: Tab, script: string) => p.evaluate(script) as Promise<T>;
export const frames = (p: Tab) => js(p, "new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))");
const fixture = () => JSON.parse(readFileSync(new URL("../fixtures/dyn-look-p05-allparts.json", import.meta.url), "utf8")) as Fixture;
/** The 52 parts: Car, Contact and Pinned are left out; Popup, Exit offer, Toast, Create account have no row in Timing. */
export const PARTS = fixture().screens.map(x => x.entry).filter(e => e.startsWith("part-") && !["part-defaults", "part-popup", "part-exit-offer",
  "part-answers-table", "part-answer-toast", "part-create-account", "part-car", "part-contact", "part-sticky"].includes(e));

export interface One { entry: string; q: string; head: string; edit: string; slug: string; funnel: string }
/** `more` = parts of other screens that stand behind the part, for the names of a screen with several. */
export async function world(entries: readonly string[], touch = false, more: readonly string[] = [], look?: Obj) {
  const s = await openStage({ seedOffers: false, usVisitor: true, runtimeAssets: true, ordinaryBrowser: true, hasTouch: touch });
  try {
    const sample = fixture(), of = (e: string) => (sample.screens.find(x => x.entry === e)!.section.content_json as Obj).components as Obj[];
    const added = more.map(e => { const c = structuredClone(of(e)[1]!); c.question_id += "_too"; if (c.props?.dyn) delete c.props.dyn.motion; return c; });
    const qids = new Map<string, string>(), heads = new Map<string, string>(), parts = new Map<string, One>();
    for (const e of PARTS) {
      const c = of(e); qids.set(e, c[1]!.question_id); heads.set(e, c[0]!.question_id);
      if (c[0]!.type !== "ContinueButton") ((c[0]!.props ??= {}).dyn ??= {}).motion = { enter: "fade_up" };
      if (e === "part-number") { delete c[1]!.props.dyn; delete c[1]!.props.unit; }
      // The plain date field: its wheels hide the box that carries the part's id and stay in sight (S0:MOTION-WHOLE-PART).
      if (e === "part-date") delete c[1]!.props.dyn.date_look;
      if (c[1]!.props?.dyn) delete c[1]!.props.dyn.motion;
      if (entries.includes(e) && added.length) c.splice(2, 0, ...added);
    }
    const ids = await loadFixture(async (method, path, body) => {
      const r = await s.ask(API + path, { method, headers: { "content-type": "application/json" }, body: N(body) });
      return { status: r.status, text: await r.text() };
    }, sample, id => markOlderEngine(s.db as never, id));
    // A look that stood stored before: straight into the section, as an older Save left it.
    if (look) for (const e of entries) {
      const db = s.db as any, row = db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(ids.sections[e]!), content = JSON.parse(row.content_json);
      const part = content.components.find((c: Obj) => c.question_id === qids.get(e)); part.look = { ...part.look, ...look };
      db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(N(content), ids.sections[e]!);
    }
    for (const entry of entries) {
      const own = ids.sections[entry]!, slug = "m-" + entry;
      const last = await s.section("Finish " + entry, [text("done", "Done"), go_on("finish")], { activity: "Sample", vertical: "Sample" });
      const made = await s.send("POST", "/quotes", { quote_name: "M " + entry, funnel_name: "M " + entry, activity: "Sample", verticals: ["Sample"], status: "active" });
      const quote = made.public_id ?? made.quote.public_id, funnel = made.funnels[0].public_id;
      await s.pages(made.funnels[0].variants[0].public_id, [own, last]);
      const engine = async () => (await s.send("GET", `/funnels/${funnel}/engine`)).dyn_engine;
      const t = await s.send("GET", `/dyn/looks-move/${funnel}/compare`).catch(() => null);
      if (t?.token) await s.send("POST", `/dyn/looks-move/${funnel}`, { token: t.token }).catch(() => {});
      if (!await engine()) throw new Error(entry + ": its funnel is not on the newer editor");
      await s.send("PUT", `/funnels/${funnel}/theme`, { theme_json: { theme_id: ids.theme } });
      s.link("one", quote, slug);
      parts.set(entry, { entry, q: qids.get(entry)!, head: heads.get(entry)!, edit: editSection(own, quote), slug, funnel });
    }
    return { s, parts, close: () => s.close() };
  } catch (e) { await s.close(); throw e; }
}
export type World = Awaited<ReturnType<typeof world>>;

/* ---------- the editor ---------- */

export type Ed = Tab & { busy: Set<unknown> };
/** No request of the editor is under way for 400 ms (at most 8 s). */
export async function quiet(p: Ed) {
  for (let calm = 0, i = 0; calm < 4 && i < 80; i++) { await p.waitForTimeout(100); calm = p.busy.size ? 0 : calm + 1; }
  await frames(p);
}
const stands = async (p: Ed) => { await p.locator("[data-outline-current-section]").first().waitFor({ state: "attached" }); await p.waitForTimeout(700); await quiet(p); };
export async function openEditor(s: Stage, one: One, width: number): Promise<Ed> {
  const p = await editor(s, width) as unknown as Ed;
  p.busy = new Set(); p.setDefaultTimeout(9000); if (process.env.CI) p.setDefaultNavigationTimeout(45_000);
  const mine = (r: any) => /\/admin\//.test(r.url()) && r.resourceType() !== "document";
  p.on("request", r => { if (mine(r)) p.busy.add(r); });
  p.on("requestfinished", r => { p.busy.delete(r); }); p.on("requestfailed", r => { p.busy.delete(r); });
  await p.setViewportSize({ width, height: width === 390 ? 844 : 900 });
  await p.goto(one.edit); await stands(p);
  return p;
}
export async function reload(p: Ed) { p.busy.clear(); await p.reload(); await stands(p); }
export const vis = (p: Ed, sel: string) => p.locator(`${panel} ${sel}`).filter({ visible: true });
export const words = (p: Ed) => p.locator(panel).first().innerText().then(t => t.replace(/\s+/g, " ").slice(0, 500), () => "no panel");
export async function toPanel(p: Ed) {
  await js(p, "document.fonts.ready.then(()=>true)");
  await js(p, `(()=>{const e=document.querySelector("${panel}");for(let a=e;a;a=a.parentElement)a.scrollTop=0;scrollTo(0,0);if(innerWidth===390)e.scrollIntoView({block:"start",behavior:"instant"})})()`);
  await frames(p);
}
const picked = new WeakMap<Ed, string>();
/** The part picked in Layers and its tab Animation open. One press alone: two quick ones on a group go on to the part inside it. */
export async function animation(p: Ed, q: string) {
  const tab = vis(p, '[data-insp-tab-btn="Animation"]').first(), press = () => p.locator(`[data-outline-qid="${q}"] [data-outline-row]`).first().evaluate((e: any) => e.click());
  await press().catch(() => {});
  for (let i = 0; i < 80 && !await tab.isVisible(); i++) { await p.waitForTimeout(100); if (i === 40) await press().catch(() => {}); }
  picked.set(p, q);
  if (!await tab.isVisible()) throw new Error(`no tab Animation for ${q}; the panel says: ${await words(p)}`);
  await tab.click(); await vis(p, "[data-part-timing]").first().waitFor().catch(async () => { throw new Error(`no blue line in Animation; the panel says: ${await words(p)}`); });
  await quiet(p); await toPanel(p);
}
const PAGE = `
  const root=document.querySelector("${panel}"),rect=e=>e.getBoundingClientRect(),
    seen=e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&rect(e).width>1&&rect(e).height>1,
    all=(s,at=root)=>[...at.querySelectorAll(s)].filter(seen),
    clean=e=>(e.innerText??"").replace(/\\s+/g," ").trim(),
    own=e=>[...e.childNodes].filter(n=>n.nodeType===3).map(n=>n.data).join(" ").replace(/\\s+/g," ").trim(),
    hex=c=>{const m=c.match(/[\\d.]+/g);return !m||m[3]==="0"?"":"#"+m.slice(0,3).map(v=>Math.round(+v).toString(16).padStart(2,"0")).join("")},
    ink=e=>{const w=document.createTreeWalker(e,4),r=document.createRange(),o=[];for(let n;n=w.nextNode();)if(n.data.trim()&&seen(n.parentElement)){r.selectNodeContents(n);o.push(...[...r.getClientRects()].filter(b=>b.width>0))}return o},
    ground=e=>{for(let a=e;a;a=a.parentElement){const h=hex(getComputedStyle(a).backgroundColor);if(h)return h}return "#ffffff"},
    CH=${N(CHOICES)},
    row=()=>all("[data-part-start]")[0]??all("[data-timing-starts]")[0]?.closest("[data-timing-part]")??null,
    starts=()=>{const r=row();if(!r)return null;
      const list=all("select",r).find(e=>[...e.options].some(o=>CH.includes(o.text.trim())));
      if(list)return {kind:"list",box:list,names:[...list.options].map(o=>o.text.trim()),picked:list.selectedOptions[0]?.text.trim()??"",parts:[list]};
      const b=all("button,[role=radio]",r).filter(e=>CH.includes(clean(e)));
      if(b.length>1){const on=e=>e.matches("[aria-pressed=true],[aria-checked=true],[aria-selected=true]")||ground(e)==="#1b3a5c";
        return {kind:"bar",box:b[0].parentElement,names:b.map(clean),picked:b.filter(on).map(clean).join("+"),parts:b,on:b.filter(on)}}
      if(b.length===1)return {kind:"menu",box:b[0],names:[clean(b[0])],picked:clean(b[0]),parts:b};
      return null},
    wait=()=>{const r=row();return r&&(all("[data-timing-wait] input",r)[0]??all("input",r)[0]??null)};
`;
export interface Row { kind: string; names: string[]; picked: string; value: string | null; name: string; dotStarts: number; dotWait: number; busy: boolean; whose: string; says: string }
export const readRow = (p: Ed) => js<Row>(p, `(()=>{${PAGE}
  const r=row(),s=starts(),w=wait(),out={kind:s?.kind??"none",names:s?.names??[],picked:s?.picked??"",value:w?.value??null,name:"",dotStarts:0,dotWait:0,busy:!!(s?.box.disabled||w?.disabled),whose:r?.getAttribute("data-part-start")??"",says:r?clean(r):"no row; "+clean(root).slice(0,300)};
  if(!r)return out;
  if(w){const holder=w.closest("[data-timing-wait]")??w.parentElement,t=[...(w.labels??[])].map(clean).concat(clean(holder),w.getAttribute("aria-label")??"");
    out.name=(t.join(" ").match(/\\b(Wait|At)\\b/)??[""])[0]}
  const over=(a,b)=>Math.min(rect(a).bottom,rect(b).bottom)-Math.max(rect(a).top,rect(b).top)>2;
  const marks=all("*",r).filter(e=>e.matches("[data-here-dot]")||/^(●|↺|Reset)$/.test(own(e))||e.matches("button")&&/^reset/i.test(e.getAttribute("aria-label")??""));
  for(const m of marks.filter(m=>!marks.some(x=>x!==m&&x.contains(m)))){
    if(m.closest("[data-timing-wait]")||w&&over(m,w)&&!(s&&over(m,s.box)))out.dotWait++;else out.dotStarts++}
  return out})()`);
/** The blue line pressed: the part's row in Timing, settled. */
export async function timing(p: Ed) {
  await vis(p, "[data-part-timing]").first().click();
  await rowReady(p);
  const open = await js<string>(p, `[...document.querySelectorAll("[data-part-start]")].filter(e=>e.checkVisibility()).map(e=>e.getAttribute("data-part-start")).join()`);
  if (open !== picked.get(p)) throw new Error(`the blue line of ${picked.get(p)} opened the row of ${open || "nothing"}`);
}
export async function rowReady(p: Ed) {
  let r = await readRow(p);
  for (let i = 0; i < 45 && (r.kind === "none" || r.busy); i++) { await p.waitForTimeout(200); r = await readRow(p); }
  if (r.kind === "none") throw new Error("no row with Starts in Timing; it says: " + r.says);
  await quiet(p); await toPanel(p);
}
/** Chosen by what stands there: a list, a bar, or a button that opens a menu. */
export async function choose(p: Ed, name: Choice, keyboard = false) {
  const now = await readRow(p);
  if (now.kind !== "menu" && !now.names.includes(name)) throw new Error(`Starts doesn't offer ${name}; it offers ${now.names.join(", ")}`);
  const h = (await p.evaluateHandle(`(()=>{${PAGE} const s=starts();return s.kind==="bar"?s.parts.find(e=>clean(e)===${N(name)}):s.box})()`)).asElement() as any;
  if (now.kind === "list" && keyboard) {
    await h.focus();
    for (let i = now.names.indexOf(name) - now.names.indexOf(now.picked), k = i < 0 ? "ArrowUp" : "ArrowDown"; i; i += i < 0 ? 1 : -1) await p.keyboard.press(k);
  } else if (now.kind === "list") await h.selectOption({ label: name });
  else if (keyboard) { await h.focus(); await p.keyboard.press("Space"); }
  else await h.click();
  if (now.kind === "menu") await p.locator("[role=option],[role=menuitemradio],[role=menuitem]").filter({ visible: true, hasText: name }).first().click();
  let r = await readRow(p);
  for (let i = 0; i < 20 && r.picked !== name; i++) { await p.waitForTimeout(100); r = await readRow(p); }
  if (r.picked !== name) throw new Error(`${name} pressed, 2 s later Starts shows ${r.picked || "nothing"}: ${r.says}`);
  await rowReady(p);
}
export async function type(p: Ed, value: string) {
  const box = async () => (await p.evaluateHandle(`(()=>{${PAGE} return wait()})()`)).asElement() as any;
  const h = await box(); if (!h) throw new Error("no box beside Starts: " + (await readRow(p)).says);
  await h.fill(value); await p.keyboard.press("Tab"); await p.waitForTimeout(400); await rowReady(p);
  const r = await readRow(p); if (r.value !== value) throw new Error(`typed ${value}, the box holds ${r.value}: ${r.says}`);
}
export interface Line { texts: string[]; colour: string; whole: boolean; boxes: string[]; tab: string }
/** The tab Animation with every fold open: the line that says when the part starts, and any box for Starts or Wait. */
export const readLine = (p: Ed) => js<Line>(p, `(()=>{${PAGE}
  const shut=[...root.querySelectorAll("details:not([open])")].filter(e=>e.checkVisibility());shut.forEach(e=>{e.open=true});
  const hits=all("*").filter(e=>/^Starts\\b.*Timing$/.test(clean(e))&&![...e.children].some(c=>seen(c)&&/^Starts\\b.*Timing$/.test(clean(c))));
  const e=hits[0],edge=rect(root),r=e&&rect(e),line=e&&ink(e);
  const out={texts:hits.map(clean),colour:e?hex(getComputedStyle(e).color):"",
    whole:!!e&&e.scrollWidth<=e.clientWidth+1&&line.length>0&&line.every(b=>b.left>=edge.left-1&&b.right<=edge.right+1&&b.right<=innerWidth+1&&b.left>=r.left-1&&b.right<=r.right+1),
    boxes:[...all("[data-insp-control]").map(e=>e.getAttribute("data-insp-control")).filter(c=>/\\/(starts|wait|extra-wait-before-it-starts)$/.test(c)),
      ...all("label,legend,.form-label,span,[data-timing-starts],[data-timing-wait]").filter(e=>/^(Starts|Wait|Extra wait.*)$/.test(own(e))||e.matches("[data-timing-starts],[data-timing-wait]")).map(e=>own(e)||e.tagName)],tab:clean(root).slice(0,300)};
  shut.forEach(e=>{e.open=false});return out})()`);

/* ---------- the visitor ---------- */

export interface Visit { there: boolean; soon: number; before: number; before6?: number; below?: boolean; seen: number; inWindow: boolean; after: number | null; eye: number | null; head: boolean; moves: number; marks: string; first: number | null; png?: Buffer }
/** What one part does on the page: `eye` = first seen after the first part was first seen, `after` = the same from the page's own marks. */
export async function visit(w: World, one: One, width: number, o: { far?: boolean; long?: boolean; fault?: "shown" | "late" } = {}): Promise<Visit> {
  const p = await w.s.open(width, 844) as Tab, sel = `[data-question-id="${one.q}"],[data-lg-dyn-id="${one.q}"]`;
  await p.context().addInitScript(`(()=>{const sel=${N(sel)},W=window,far=${!!o.far},fault=${N(o.fault ?? "")};W.__t={marks:[],eye:null,head:null,ready:null};
    // "As long as nobody scrolls": the page puts the cursor into a date field by itself, and Chromium scrolls down to it in spite of preventScroll.
    if(far){const put=HTMLElement.prototype.focus;HTMLElement.prototype.focus=function(o){return this.type==="date"?undefined:put.call(this,o)}}
    const outer=()=>[...document.querySelectorAll(sel)].find(e=>!e.parentElement.closest(sel));
    const top=()=>W.__t.top??document.querySelector('[data-question-id="${one.head}"],[data-lg-dyn-id="${one.head}"]');
    W.__sight=e=>{let o=1;for(let a=e;a;a=a.parentElement){const s=getComputedStyle(a);if(s.display==="none")return 0;o*=+s.opacity}return getComputedStyle(e).visibility==="visible"?o:0};W.__outer=outer;
    const put=()=>{const e=outer();if(!e)return;if(far&&e.style.top!=="2400px"){e.style.setProperty("position","relative","important");e.style.setProperty("top","2400px","important")}
      if(fault==="shown"&&e.style.opacity!=="1"){e.style.setProperty("animation","none","important");e.style.setProperty("transition","none","important");e.style.setProperty("opacity","1","important")}
      if(fault==="late"&&!W.__t.free&&e.style.opacity!=="0"){e.style.setProperty("opacity","0","important")}};
    // "in" can be over before the observer is told: any first change of the mark away from waiting counts, each element once.
    const begun=new Set();new MutationObserver(l=>{put();const e=outer();if(!e)return;for(const r of l){const x=r.target,m=r.attributeName==="data-lg-motion"&&x.getAttribute("data-lg-motion");
      if(!m||!/^(in|done)$/.test(m)||begun.has(x))continue;begun.add(x);const h=top(),part=x===e||x.contains(e)&&!(h&&x.contains(h));if(!part&&!h&&!e.contains(x))W.__t.top=x;
      W.__t.marks.push([performance.now(),part?"part":!e.contains(x)?"head":"inside"])}}).observe(document,{childList:true,subtree:true,attributes:true,attributeFilter:["data-lg-motion"]});
    const look=()=>{const e=outer(),h=top(),t=performance.now();if(document.querySelector('#lg-funnel-root[data-lg-ready="1"]'))W.__t.ready??=t;
      if(W.__t.ready!==null){if(h&&h!==e&&W.__t.head===null&&W.__sight(h)>.02)W.__t.head=t;if(e&&W.__t.eye===null&&W.__sight(e)>.02)W.__t.eye=t;
        if(fault==="late"&&!W.__t.free&&t-W.__t.ready>2900){W.__t.free=true;e?.style.removeProperty("opacity")}}
      requestAnimationFrame(look)};requestAnimationFrame(look)})()`);
  try {
    await p.goto(`https://one.test/lg/${one.slug}`); await p.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" });
    const read = () => js<Obj>(p, `(()=>{const e=__outer(),t=__t,r=e?.getBoundingClientRect(),m=k=>t.marks.find(x=>x[1]===k)?.[0]??null,sec=(a,b)=>a===null||b===null?null:Math.round((a-b)/10)/100;
      const marks=[];for(let a=e;a&&a.id!=="lg-funnel-root";a=a.parentElement)for(const x of a.attributes)if(/motion/.test(x.name))marks.push(x.name+"="+x.value);
      return {there:!!e,sight:e?Math.round(__sight(e)*100)/100:0,top:r?.top??0,inWindow:!!r&&r.top<innerHeight&&r.bottom>0,after:sec(m("part"),m("head")),eye:sec(t.eye,t.head??t.ready),first:sec(t.eye,t.ready),head:t.head!==null,moves:t.marks.filter(x=>x[1]==="part").length,marks:marks.sort().join(" ")}})()`);
    await exactWait(p, 700); const soon = await read();
    await exactWait(p, o.far ? 1300 : 2900); let a = await read(), before6: number | undefined; const before = a;
    if (o.long) { await exactWait(p, 4000); before6 = (await read()).sight; }
    if (o.far) { await js(p, `__outer()?.scrollIntoView({block:"center"})`); await p.waitForTimeout(1500); a = await read(); }
    return { there: a.there, soon: soon.sight, before: before.sight, before6, below: before.top > 844, seen: a.sight, inWindow: a.inWindow, after: a.after, eye: a.eye, first: a.first, head: a.head, moves: a.moves, marks: a.marks, png: await p.screenshot().catch(() => undefined) };
  } finally { await p.context().close(); }
}
export const both = async (w: World, one: One, o: Parameters<typeof visit>[3] = {}) => { const [a, b] = await Promise.all([visit(w, one, 390, o), visit(w, one, 1280, o)]); return { 390: a, 1280: b }; };
export const picsDir = () => { const d = process.env.DESIGN_PICS; if (d) mkdirSync(d, { recursive: true }); return d; };
export { PAGE };
