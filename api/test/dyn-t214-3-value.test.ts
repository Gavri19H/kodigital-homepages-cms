// T214.3: a value in Title or Subtitle stays after Save. Written from the batch page alone (tasks/T214-tester.md).
// RUN (from api): npx vitest run -t "390px" test/dyn-t214-3-value.test.ts (or "1280px"). DESIGN_PICS=<folder> gives the pictures, BROKEN.md and
// a red-*.png of every red row; one folder per file and width, for BROKEN.md is written anew by each run.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { judge, noteBreak, picture, twice, type Finding, type Region } from "./helpers/cms-design";
import { EDITOR, openKit, type Obj } from "./helpers/t02-nothing-lost";

let kit: Awaited<ReturnType<typeof openKit>>, wide = 1280;
const TITLE: Obj = { type: "QuestionHeadline", question_id: "title", bind: "section_headline" };
const NEXT: Obj = { type: "ContinueButton", question_id: "next", props: { label: "Continue" } };
const press = (l: Locator) => (wide === 390 ? l.tap() : l.click());
const vis = (p: Page, css: string) => p.locator(css).filter({ visible: true });
const eq = (got: unknown, want: unknown, what: string) => { expect.soft(got, `${what} | seen: ${JSON.stringify(got)}`).toEqual(want); };
/** Reads until it is right, or gives back what was seen last. */
async function poll<V>(read: () => Promise<V>, right: (v: V) => boolean, ms = 6000): Promise<V> {
  for (const end = Date.now() + ms; ;) { const v = await read(); if (right(v) || Date.now() > end) return v; await new Promise(r => setTimeout(r, 100)); }
}
/** Helpers inside the page. */
const IN = `const vis=e=>!!e&&e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&e.getBoundingClientRect().width>1,
  own=e=>[...e.childNodes].filter(n=>n.nodeType===3).map(n=>n.data).join(" ").replace(/\\s+/g," ").trim(), all=(css,r=document)=>[...r.querySelectorAll(css)].filter(vis),
  panel=all("[data-insp-entry]")[0], box=e=>e.getBoundingClientRect(), css=e=>getComputedStyle(e);`;
const look = <V>(p: Page, body: string) => p.evaluate(`(()=>{ ${IN} ${body} })()`) as Promise<V>;

const shown = new Set<Page>();
async function open(section: string, query = "", before?: (p: Page) => Promise<unknown>): Promise<Page> {
  const p = await kit.open(wide, wide === 390 ? 844 : 900); shown.add(p);
  await p.context().route("**/lg/runtime/lgfonts/**", async r => { // the editor's own Inter
    const res = await leadgenPublicRouter.request(new URL(r.request().url()).pathname, undefined, { ...kit.env, EDGE_INNER: "1" } as never, { waitUntil() {}, passThroughOnException() {}, props: {} } as never);
    await r.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) });
  });
  await before?.(p); await load(p, section, query); return p;
}
async function load(p: Page, section: string, query = "") {
  await p.goto("about:blank"); await p.goto(`${EDITOR}/admin/leadgen/sections/${section}/edit${query}`);
  await vis(p, "[data-outline-row=part]").first().waitFor(); await p.waitForTimeout(1200);
}
interface Answered { status: number | null; body: string }
/** Save as a person does, "Save for all" when asked; after a stored save the editor loads itself again. */
async function save(p: Page, section: string): Promise<Answered> {
  await p.evaluate("window.beforeSave = true");
  const mine = (r: { request(): { method(): string }; url(): string }) => r.request().method() === "PATCH" && r.url().split("?")[0]!.endsWith(`/sections/${section}`);
  let body = Promise.resolve(""); p.on("response", r => { if (mine(r)) body = r.text().catch(() => ""); });
  const came = p.waitForResponse(mine, { timeout: 12_000 }).catch(() => null), all = vis(p, "button").filter({ hasText: /^\s*Save for all\s*$/ });
  await press(vis(p, "#lg-section-save").first());
  await Promise.race([came, all.first().waitFor({ timeout: 11_000 }).then(() => press(all.first()), () => null)]);
  const res = await came;
  if (res?.ok()) await poll(() => p.evaluate("!window.beforeSave && document.readyState==='complete' && document.querySelector('#lg-section-save')?.disabled === true").catch(() => false), v => v === true, 15_000);
  await p.waitForTimeout(400);
  return { status: res?.status() ?? null, body: await body };
}
const OUT = process.env.DESIGN_PICS;
const shot = async (p: Page, name: string) => { if (OUT) { mkdirSync(OUT, { recursive: true }); await p.screenshot({ path: join(OUT, `${name}-${wide}.png`) }); } };
const toTop = (p: Page) => look(p, `innerWidth<900 ? panel?.scrollIntoView({block:"start"}) : 0; return 0`);

/* ---------- the design rows ---------- */

type Break = readonly [rule: string, what: string, put: string, undo: string];
const ROOT = "[data-t214-root]";
const plant = (rule: string, what: string, html: string, into = `document.querySelector("${ROOT}")`): Break =>
  [rule, what, `{ const d=${into}.ownerDocument, x=d.createElement("div"); x.id="t214-fault"; x.innerHTML=${JSON.stringify(html)}; ${into}.append(x); }`, `${into}.ownerDocument.querySelector("#t214-fault").remove()`];
/** Changes one painted element itself, inline and important. `find` is an expression in the page. */
const styled = (rule: string, what: string, find: string, css: string): Break => [rule, what,
  `(()=>{ ${IN} const e=${find}; if(!e) return; e.dataset.t214Old=e.style.cssText; e.style.cssText+=${JSON.stringify(";transition:none!important;" + css)}; })()`,
  `(()=>{ const e=document.querySelector("[data-t214-old]"); if(!e) return; e.style.cssText=e.dataset.t214Old; delete e.dataset.t214Old; })()`];
const FRAME = `[...document.querySelectorAll("iframe")].find(e=>e.checkVisibility()&&(e.id==="lg-studio-canvas-frame"||e.name==="lg-studio-canvas-frame"))`;
const COMMON: Break[] = [
  plant("Words", "a label of four words", "<label>Four words on label</label>"),
  plant("Look", "pink words", "<div style='color:rgb(255,0,175)!important'>Wrong ink</div>"),
  plant("Controls", "a range slider", "<input type='range'>"),
  plant("Phone and computer", "cut words", "<div style='width:8px!important;white-space:nowrap!important;overflow:hidden!important'>Clipped words</div>"),
  plant("One place", "a doubled setting", "<label>Twin</label><label>Twin</label>"),
  styled("Layout", "no Save in the bar", `document.querySelector("#lg-section-save")`, "display:none!important"),
  plant("Canvas", "the name of a part nobody picked", "<div style='position:fixed!important;top:4px!important;left:4px!important'>Button</div>", `${FRAME}.contentDocument.body`),
];
/** Layout and Canvas: places of list, phone and panel, the bar, names in the phone only for what is picked and over no words. */
const places = (p: Page, picked: string) => look<Finding[]>(p, `const out=[], say=(rule,says,got)=>out.push({rule,says:says+" | seen: "+JSON.stringify(got)}), R=e=>{ let {left:l,top:t,right:r,bottom:b}=box(e); for(let q=e.parentElement;q&&q!==document.body;q=q.parentElement) if(css(q).overflowY!=="visible"){ const c=box(q); l=Math.max(l,c.left); t=Math.max(t,c.top); r=Math.min(r,c.right); b=Math.min(b,c.bottom); } return [l,t,r,b].map(Math.round); }, /* the part that is drawn: the phone cuts its frame */
  ink=e=>[...e.childNodes].filter(n=>n.nodeType===3&&n.data.trim()).flatMap(n=>{ const r=e.ownerDocument.createRange(); r.selectNodeContents(n); return [...r.getClientRects()]; });
  const f=${FRAME}, list=all("[data-outline-row]")[0];
  if(!f||!list||!panel) say("Layout","list, phone and settings stand there",[!!list,!!f,!!panel]); else { const [a,b,c]=[R(list),R(f),R(panel)], w=innerWidth>=900;
    if(w ? a[2]>b[0]||b[2]>c[0] : a[3]>b[1]||b[3]>c[1]) say("Layout",w?"list, phone, settings from left to right":"list, phone, settings one under the other",[a,b,c]); }
  const bar=all("[data-studio-topbar] :is(a,button,summary)").map(e=>(e.innerText+" "+(e.getAttribute("aria-label")||"")).trim());
  for(const [n,r] of [["Back",/‹|back/i],["Checks",/checks/i],["Preview",/preview|▶/i],["Save",/save/i]]) if(!bar.some(t=>r.test(t))) say("Layout",n+" in the top bar",bar);
  if(f){ const names=["Title","Subtitle","Text","Choice","Button"].filter(n=>n!==${JSON.stringify(picked)}), d=f.contentDocument, L=all("body *",d).filter(own);
    const odd=L.filter(e=>names.includes(own(e))).map(own); if(odd.length) say("Canvas","names of parts nobody picked",odd);
    for(const n of L.filter(e=>own(e)===${JSON.stringify(picked)})){ const a=box(n), hit=L.filter(e=>e!==n&&!n.contains(e)&&ink(e).some(b=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1)).map(own); if(hit.length) say("Canvas","the picked name covers words",hit); } }
  return out;`);
interface Screen { name: string; rules: readonly string[]; picked: string; region?: Partial<Region>; skip?: string; own(p: Page): Promise<Finding[]>; breaks: Break[] }
/** One opened screen: every rule measured, each measure broken on purpose. `go` is run once, in the first case. */
function design(s: Screen, go: () => Promise<Page>) {
  let page: Promise<{ p: Page; found: Finding[] }> | null = null;
  const measure = async (p: Page): Promise<Finding[]> => {
    await look(p, `document.querySelectorAll("${ROOT}").forEach(e=>e!==panel&&e.removeAttribute("data-t214-root")); panel?.setAttribute("data-t214-root",""); return 0`);
    const names = await look<string[]>(p, `return all("${ROOT} :is(label,legend,summary,.form-label)").filter(e=>!e.closest(${JSON.stringify(s.skip ?? "[data-none]")})).map(own).filter(Boolean)`);
    // The row of tabs begins at the edge of the settings column, 10 px left of the marked root: past the edge is only what leaves the window or reaches the phone.
    const inside = await look<string[]>(p, `const f=${FRAME}, left=innerWidth>=900&&f?box(f).right:0; return all("[role=tab]",panel).filter(e=>box(e).left>=left&&box(e).right<=innerWidth).map(e=>"stands past the edge: "+own(e))`);
    return [...(await judge(p, { root: ROOT, ...s.region })).filter(f => !inside.includes(f.says)), ...twice(names), ...await places(p, s.picked), ...await s.own(p)];
  };
  const ready = () => (page ??= (async () => {
    const p = await go(), found: Finding[] = []; shown.delete(p); held.push(p);
    await toTop(p); await p.mouse.move(0, 0); await p.waitForTimeout(300);
    await picture(p, s.name).catch(e => { found.push({ rule: "Look", says: String(e) }); });
    found.push(...await measure(p)); return { p, found };
  })());
  for (const rule of s.rules) it(`Design ${rule} ${s.name} ${wide} (DESIGN.md, ${rule})`, async () => {
    const { p, found } = await ready();
    for (const [, what, put, undo] of [...COMMON, ...s.breaks].filter(b => b[0] === rule)) {
      const before = (await measure(p)).map(f => f.says); await p.evaluate(put);
      const red = (await measure(p)).find(f => f.rule === rule && !before.includes(f.says)); await p.evaluate(undo);
      if (red) noteBreak(rule, `${s.name} ${wide}: ${what}`, red.says);
      expect.soft(!!red, `${rule}: the break "${what}" was not noticed; before it ${JSON.stringify(before)}`).toBe(true);
    }
    eq(found.filter(f => f.rule === rule || f.rule === "Clear").map(f => f.says), [], `${rule} on ${s.name}`);
  });
}
const held: Page[] = [];
const eachWidth = (rows: () => void) => { for (const width of [390, 1280]) describe(`${width}px`, () => {
  wide = width; // also while the rows are named
  beforeAll(async () => { wide = width; kit = await openKit({ hasTouch: width === 390 }); }, 60_000);
  afterEach(async c => {
    for (const p of shown) { if (OUT && c.task.result?.state === "fail") await shot(p, `red-${c.task.name.replace(/[^\w.]+/g, "-").slice(0, 60)}`).catch(() => {}); await p.context().close(); }
    shown.clear();
  });
  afterAll(async () => { held.length = 0; await kit?.close(); });
  rows();
}); };

/* ---------- T214.3: a value in Title or Subtitle ---------- */

const PANEL = "[data-insp-entry=section-settings]", WHY = "(S0:TITLE-VALUE-LOST-WHEN-HIDDEN)";
const TEXTS = { Title: { box: "lg-section-headline", bind: "section_headline", column: "headline_text" }, Subtitle: { box: "lg-section-subheadline", bind: "section_subheadline", column: "subheadline_text" } } as const;
type Text = keyof typeof TEXTS;
const VAR = { Country: "ready:visitor_country", "This year": "ready:current_year" } as const;
type Value = keyof typeof VAR;
interface Place { section: string; query: string }
let made = 0;
async function place(): Promise<Place> {
  const q = await kit.quote(`Value ${++made}`, [{ headline: "Your plan", parts: [TITLE, { type: "Subheadline", question_id: "subtitle", bind: "section_subheadline" }, { type: "TextBlock", question_id: "words", props: { role: "body", text: "Own words" } }, NEXT] }]);
  await kit.send("PATCH", `/sections/${q.sections[0]}`, { subheadline_text: "Made for you" }); return { section: q.sections[0]!, query: `?quote_id=${q.id}` };
}
async function section(p: Page) { await press(vis(p, "[data-outline-row=section]").first()); await vis(p, `#${TEXTS.Title.box}`).first().waitFor(); const t = vis(p, `${PANEL} [data-insp-tab-btn=Content]`).first(); if (await t.getAttribute("aria-selected") !== "true") await press(t); await p.waitForTimeout(500); }
const start = async (at: Place) => { const p = await open(at.section, at.query); await section(p); return p; };
const isOn = (p: Page, t: Text) => vis(p, `[data-bound-toggle=${TEXTS[t].bind}]`).first().evaluate((e: any) => (e.matches("input") ? e.checked : e.getAttribute("aria-checked") === "true") as boolean);
async function show(p: Page, t: Text, on: boolean) {
  if (await isOn(p, t) === on) throw new Error(`set-up: Show of ${t} is ${on} already`);
  await press(vis(p, `[data-bound-toggle=${TEXTS[t].bind}]`).first()); await p.waitForTimeout(400);
  if (await isOn(p, t) !== on) throw new Error(`set-up: Show of ${t} didn't turn ${on}`);
}
/** {+} by its visible words: the first one below the text's box. */
async function add(p: Page, t: Text, v: Value, shots?: string) {
  await look(p, `document.querySelectorAll("[data-t214-plus]").forEach(e=>e.removeAttribute("data-t214-plus")); const b=box(document.getElementById("${TEXTS[t].box}")).bottom;
    all("${PANEL} button").filter(e=>e.innerText.trim()==="{+}"&&box(e).top>=b-1).sort((x,y)=>box(x).top-box(y).top)[0]?.setAttribute("data-t214-plus",""); return 0`);
  await press(vis(p, "[data-t214-plus]").first());
  const window = p.getByText("Insert a value", { exact: true }).filter({ visible: true }).first(); await window.waitFor(); await p.waitForTimeout(500); if (shots) await shot(p, shots);
  const row = vis(p, "[data-dyn-var-list] button").filter({ hasText: v }).first(); await row.waitFor(); await press(row); await p.waitForTimeout(500);
}
type Found = Record<Text, { line: string; on: boolean }>;
/** The whole line, the words "Shows as:" directly in it or in an element of their own inside it; never a box that holds a control or a second line. */
const WHOLE = `const words=e=>e.innerText.replace(/\\s+/g," ").trim(), whole=e=>{ const up=e.parentElement; return words(e)==="Shows as:"&&up&&/^Shows as:/.test(words(up))&&words(up).split("Shows as:").length===2&&!up.querySelector("input,textarea,select,[contenteditable]:not([contenteditable=false]),[role=switch],[data-bound-toggle]")?words(up):words(e); };`;
const lineOf = (p: Page, t: Text) => look<string>(p, `${WHOLE} const b=document.getElementById("${TEXTS[t].box}"), other=document.getElementById("${TEXTS[t === "Title" ? "Subtitle" : "Title"].box}");
  return all("${PANEL} *").filter(e=>/^Shows as:/.test(own(e))&&box(e).top>=box(b).bottom-1&&(box(other).top<box(b).top||box(e).top<box(other).top)).map(whole).join(" // ")`);
const found = async (p: Page): Promise<Found> => ({ Title: { line: await lineOf(p, "Title"), on: await isOn(p, "Title") }, Subtitle: { line: await lineOf(p, "Subtitle"), on: await isOn(p, "Subtitle") } });
/** What the row holds: the plain words of each text and the values its marks stand for. */
function stored(at: Place): Record<Text, { words: string; values: string[] }> {
  const r = kit.database.prepare("SELECT headline_text, subheadline_text, dyn_json FROM leadgen_sections WHERE public_id = ?").get(at.section) as Obj, spans = (JSON.parse(r.dyn_json || "{}").vars_section?.spans ?? {}) as Obj;
  const one = (t: Text) => { const s = String(r[TEXTS[t].column] ?? ""); return { words: s.replace(/\{\{v:\w+\}\}/g, ""), values: [...s.matchAll(/\{\{v:(\w+)\}\}/g)].map(m => String(spans[m[1]!]?.var ?? `nothing stored for ${m[1]}`)) }; };
  return { Title: one("Title"), Subtitle: one("Subtitle") };
}
const WORDS: Record<Text, string> = { Title: "Your plan", Subtitle: "Made for you" };
/** Reload, Section clicked again: each text's line, its Show and what is stored. */
async function stands(p: Page, at: Place, want: Record<Text, { value: Value | null; on: boolean }>) {
  await load(p, at.section, at.query); await section(p); const now = await found(p), row = stored(at);
  for (const t of ["Title", "Subtitle"] as const) { const { value, on } = want[t], line = now[t].line;
    eq(/Unavailable variable/i.test(line), false, `${t}: never "Unavailable variable", the line "${line}"`);
    eq((["Country", "This year"] as const).filter(v => line.includes(v)), value ? [value] : [], `${t}: the values its line names, "${line}"`);
    eq(now[t].on, on, `${t}: Show as it was left`);
    eq(row[t], { words: WORDS[t], values: value ? [VAR[value]] : [] }, `${t}: stored`);
  }
}
const saved = async (p: Page, at: Place) => { const r = await save(p, at.section); eq(r.status, 200, `the Save ${r.body.slice(0, 200)}`); };

eachWidth(() => {
  it("T214.3 control: Title shown, Country added, saved once: stays as today (S0-0632, 8)", async () => {
    const at = await place(), p = await start(at); await add(p, "Title", "Country"); await saved(p, at);
    await stands(p, at, { Title: { value: "Country", on: true }, Subtitle: { value: null, on: true } });
  });
  for (const t of ["Title", "Subtitle"] as const) it(`T214.3 row 1: ${t}'s Show off, Country added, saved ${WHY}`, async () => {
    const at = await place(), p = await start(at); await show(p, t, false); await add(p, t, "Country", t === "Title" ? "values-window" : undefined); await saved(p, at);
    if (t === "Title") { await look(p, "scrollTo(0,0); return 0"); await shot(p, "save-bar"); }
    const other = { value: null, on: true }, mine = { value: "Country" as const, on: false };
    await stands(p, at, t === "Title" ? { Title: mine, Subtitle: other } : { Title: other, Subtitle: mine });
  });
  it(`T214.3 row 1: Title's Show off, Country added, Show on again before the Save ${WHY}`, async () => {
    const at = await place(), p = await start(at); await show(p, "Title", false); await add(p, "Title", "Country"); await section(p); await show(p, "Title", true); await saved(p, at);
    await stands(p, at, { Title: { value: "Country", on: true }, Subtitle: { value: null, on: true } });
  });
  for (const twiceSaved of [false, true]) it(`T214.3 row 2: This year in Subtitle, then Country in the hidden Title, ${twiceSaved ? "a Save after each" : "one Save"} ${WHY}`, async () => {
    const at = await place(), p = await start(at); await add(p, "Subtitle", "This year");
    if (!twiceSaved) { await vis(p, "[data-insp-entry=part-subheadline]").first().scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => {}); await shot(p, "panel-subtitle"); }
    if (twiceSaved) { await saved(p, at); await load(p, at.section, at.query); }
    await section(p); await show(p, "Title", false); await add(p, "Title", "Country"); await saved(p, at);
    await stands(p, at, { Title: { value: "Country", on: false }, Subtitle: { value: "This year", on: true } });
  });

  const own = (stored: boolean) => (p: Page) => look<Finding[]>(p, `const out=[], say=(rule,says,got)=>out.push({rule,says:says+" | seen: "+JSON.stringify(got)}), T=all("${ROOT} *").filter(own), n=t=>T.filter(e=>own(e)===t).length;
    ${WHOLE} const lines=T.filter(e=>/^Shows as:/.test(own(e))).map(whole);
    if(${stored}&&(!lines.length||lines.some(l=>/Unavailable/.test(l))||!/Country/.test(lines[0]))) say("Words","Title's line names Country",lines);
    const seen={"{+}":all("${ROOT} button").filter(e=>e.innerText.trim()==="{+}").length,Format:all("${ROOT} button").filter(e=>e.innerText.trim()==="Format").length,Show:all("${ROOT} [data-bound-toggle]").length,boxes:["${TEXTS.Title.box}","${TEXTS.Subtitle.box}"].filter(i=>vis(document.getElementById(i))).length};
    if(Object.values(seen).some(v=>v!==2)) say("Minimal","Title and Subtitle each with Show, box, {+}, Format",seen);
    const missing=["Title","Subtitle","Show as","Activity","Vertical"].filter(t=>!n(t)); if(missing.length) say("Minimal","common settings missing",missing);
    return out;`);
  const screen = (name: string, stored: boolean): Screen => ({ name, rules: ["Layout", "Side panel", "One place", "Words", "Controls", "Look", "Canvas", "Minimal", "Phone and computer"], picked: "", region: { tabs: ["Content", "Timing", "Show when"], fits: true }, skip: "[data-insp-toggle], label:has([data-bound-toggle])",
    own: own(stored), breaks: [styled("Side panel", "no tab Timing", `all("${ROOT} [role=tab]").find(e=>own(e)==="Timing")`, "display:none!important"),
      styled("Minimal", "no Format at Title", `all("${ROOT} button").find(e=>e.innerText.trim()==="Format")`, "display:none!important"), plant("Minimal", "words under the window", "<div style='position:fixed!important;top:110vh!important'>Hidden words</div>"),
      ...(stored ? [plant("Words", "a line of an unavailable value", "<div>Shows as: <span>Unavailable variable</span></div>")] : [])] });
  design(screen("panel-section", true), async () => { const at = await place(), p = await start(at); await show(p, "Title", false); await add(p, "Title", "Country"); await save(p, at.section); await load(p, at.section, at.query); await section(p); return p; });
  // Title with two values: the coloured ground of each is the nearest painted element around its name; the words are measured one by one, without their spaces.
  const TWO = `const b1=box(document.getElementById("${TEXTS.Title.box}")).bottom, b2=box(document.getElementById("${TEXTS.Subtitle.box}")).top;
    let line=all("${PANEL} *").find(e=>/^Shows as:/.test(own(e))&&box(e).top>=b1-1&&box(e).top<b2); if(line&&words(line)==="Shows as:") line=line.parentElement;
    const painted=e=>{ for(let q=e;q&&q!==line;q=q.parentElement) if(!/^(transparent|rgba\\(.*, 0\\))$/.test(css(q).backgroundColor)) return q; return e; };
    const marks=["Country","This year"].map(t=>line&&all("*",line).find(e=>own(e).startsWith(t))).map(e=>e&&painted(e));`;
  const two = (p: Page) => look<Finding[]>(p, `const out=[], say=(says,got)=>out.push({rule:"Look",says:says+" | seen: "+JSON.stringify(got)}); ${WHOLE} ${TWO}
    if(marks.some(m=>!m)){ say("Title's line shows Country and This year",line?words(line):"no line"); return out; }
    const px=n=>Math.round(n*10)/10, apart=(a,b)=>px(Math.max(a.left-b.right,b.left-a.right,a.top-b.bottom,b.top-a.bottom)), [A,B]=marks.map(box);
    if(A.width<8||B.width<8||apart(A,B)<3) say("the two values stand at least 3 px apart",apart(A,B)+" px");
    const texts=[], walk=document.createTreeWalker(line,4); for(let n;n=walk.nextNode();) if(!marks.some(m=>m.contains(n))) for(const m of n.data.matchAll(/\\S+/g)){ const r=document.createRange(); r.setStart(n,m.index); r.setEnd(n,m.index+m[0].length); if(!/^(Shows|as:)$/.test(m[0])) for(const b of r.getClientRects()) if(b.width) texts.push({t:m[0],b}); }
    if(!texts.some(x=>x.t==="plan")) say("the person's own words stand in the line",texts.map(x=>x.t));
    for(const [i,m] of marks.entries()){ const M=box(m), c=css(m), ink=css(all("*",m).find(own)||m).color, near=texts.filter(({b})=>Math.min(b.bottom,M.bottom)-Math.max(b.top,M.top)>Math.min(b.height,M.height)/2).map(x=>[x.t,apart(x.b,M)]).filter(x=>x[1]<3), name=["Country","This year"][i];
      if(near.length) say(name+" stands at least 3 px from the words beside it",near);
      const r=document.createRange(); r.selectNodeContents(m); const rows=new Set([...r.getClientRects()].filter(x=>x.width).map(x=>Math.round(x.top))).size;
      if(m.getClientRects().length!==1||rows!==1||m.scrollWidth>m.clientWidth+1&&c.display!=="inline") say(name+" stands whole on one row",[m.getClientRects().length,rows]);
      if(ink!=="rgb(91, 63, 214)"||c.backgroundColor!=="rgb(239, 234, 255)") say(name+" in #5B3FD6 on #EFEAFF",[ink,c.backgroundColor]); }
    return out;`);
  const together: Break = ["Look", "the marks of two values pushed together",
    `(()=>{ ${IN} ${WHOLE} ${TWO} const [a,b]=marks; if(!a||!b) return; const A=box(a), B=box(b); b.dataset.t214Old=b.style.cssText; b.style.cssText+=";transition:none!important;position:relative!important;left:"+(A.right-B.left-2)+"px!important;top:"+(A.top-B.top)+"px!important"; })()`,
    `(()=>{ const e=document.querySelector("[data-t214-old]"); if(!e) return; e.style.cssText=e.dataset.t214Old; delete e.dataset.t214Old; })()`];
  design({ ...screen("panel-section-two", false), rules: ["Look"], own: two, breaks: [together] }, async () => {
    const at = await place(), p = await start(at); await add(p, "Title", "Country"); await section(p); await add(p, "Title", "This year"); await save(p, at.section);
    const has = stored(at).Title.values; if (has.length !== 2) throw new Error(`set-up: Title holds ${JSON.stringify(has)}`);
    await load(p, at.section, at.query); await section(p); return p;
  });
  design(screen("panel-section-typed", false), async () => { const at = await place(), p = await start(at); await show(p, "Title", false); await add(p, "Title", "Country"); await section(p); return p; });
});
