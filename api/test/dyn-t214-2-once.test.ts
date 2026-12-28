// T214.2: Screen settings without a funnel says so once. Written from the batch page alone (tasks/T214-tester.md).
// RUN (from api): npx vitest run -t "390px" test/dyn-t214-2-once.test.ts (or "1280px"). DESIGN_PICS=<folder> gives the pictures, BROKEN.md and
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

/* ---------- T214.2: Screen settings, of a section no funnel uses and of one in a funnel ---------- */

const PANEL = "[data-insp-entry=screen-settings]", LINE = "No funnel uses this section yet.", WHY = "(S0:SCREEN-SETTINGS-REPEATS)";
const PARTS = [TITLE, { type: "TextBlock", question_id: "words", props: { role: "body", text: "Own words" } }, NEXT];
/** Names and controls as read on aea6cb4e8, the version before. */
const LOOK = ["Header: Theme, Hide on this screen", "Logo: Theme, Hide on this screen", "Logo alignment: Theme, Left, Centre, Right", "Back button: Theme, Hide on this screen, Arrow only",
  "Counter: Theme, Hide on this screen", "Counter number: Counter number", "Progress: Theme, Hide on this screen", "Include in progress: Include in progress", "Background: Theme, A theme colour, An image",
  "Keep on top: Funnel setting, Nothing, Progress, Timer bar", "Show as: A screen, A pop-up"];
const FLOW = ["Show this screen only when: + Condition", "Back: Back allowed: previous screen shown, Back to a chosen screen, No back from this screen", "Chosen screen: Chosen screen",
  "Name in reports: Name in reports", "Address name: Address name", "The quiz ends after this screen: The quiz ends after this screen"];
const nameOf = (l: string) => l.slice(0, l.indexOf(":"));
let made = 0;
const alone = async () => String((await kit.send("POST", "/sections", { section_name: `Alone ${++made}`, activity: "quote_funnel", vertical: "life", headline_text: "Your plan", status: "active", continue_mode: "button", content_json: { components: PARTS } })).public_id);
const used = async () => (await kit.quote(`Used ${++made}`, [{ headline: "Your plan", parts: PARTS }])).sections[0]!;
/** ⋯ on top, Funnel screens, Flow and screens, Screen settings. */
async function settings(p: Page, shots = false) {
  await press(vis(p, ".builder-menu summary").first()); await p.waitForTimeout(300); if (shots) await shot(p, "more");
  await press(p.getByText("Funnel screens", { exact: true }).filter({ visible: true }).first()); await p.waitForTimeout(500);
  const row = vis(p, "[data-insp-screen=screen-settings]"); if (!await row.count()) await press(vis(p, "summary").filter({ hasText: "Flow and screens" }).first());
  await row.first().waitFor(); if (shots) { await row.first().scrollIntoViewIfNeeded(); await shot(p, "layers-funnel"); }
  await press(row.first()); await vis(p, PANEL).first().waitFor(); await p.waitForTimeout(1000);
}
const tab = async (p: Page, name: string) => { await press(vis(p, `${PANEL} [role=tab]`).filter({ hasText: new RegExp(`^\\s*${name}\\s*$`) }).first()); await p.waitForTimeout(400); };
const controls = (p: Page) => look<string[]>(p, `return all("${PANEL} [data-insp-control]").map(r=>own(all(".form-label",r)[0]??r)+": "+all("button,select,input,textarea,a,summary",r).map(e=>e.getAttribute("aria-label")||e.innerText.trim()||e.type).join(", "))`);
interface Seen { head: string[]; lines: { text: string; rows: number; cut: boolean; size: string; color: string; under: boolean }[]; names: string[]; tabs: string[]; options: string[]; gap: number | null }
const read = (p: Page) => look<Seen>(p, `const P=all("${PANEL}")[0], T=all("*",P).filter(own), head=T.find(e=>own(e)==="Screen settings"), s=head&&css(head), foot=e=>{ const b=box(e), h=parseFloat(css(e).lineHeight); return css(e).display==="inline"&&h?(b.top+b.bottom+h)/2:b.bottom; }, show=T.find(e=>own(e)==="Show as"), g=all('[role=group][aria-label="Show as"]',P)[0];
  const first=T.filter(e=>e!==head&&!e.closest("[role=tablist]")&&!e.contains(head)&&!/‹|▣/.test(own(e)))[0];
  return {head:s?[s.fontSize,s.fontWeight,s.textTransform]:[], lines:T.filter(e=>/No funnel uses/i.test(own(e))).map(e=>{ const r=document.createRange(); r.selectNodeContents(e); const c=css(e); return {text:own(e),rows:new Set([...r.getClientRects()].map(x=>Math.round(x.top))).size,cut:c.display!=="inline"&&e.scrollWidth>e.clientWidth+1,size:c.fontSize,color:c.color,under:e===first}; }),
    names:T.map(own).filter(t=>${JSON.stringify([...LOOK, ...FLOW].map(nameOf).filter(n => n !== "Show as"))}.includes(t)), tabs:all("[role=tab]",P).map(own), options:g?all("button",g).map(own):[], gap:show&&g?Math.round((box(g).top-foot(show))*2)/2:null};`);
const HEAD = ["13px", "600", "none"];

eachWidth(() => {
  it(`T214.2 row 1: no funnel uses it: one line once, no names that can't be changed, Show as stays, no Flow ${WHY}`, async () => {
    const p = await open(await alone()); await settings(p); const s = await read(p);
    eq(s.lines.map(l => l.text), [LINE], "the sentence stands once"); eq(s.lines.map(l => [l.rows, l.cut, l.under]), [[1, false, true]], "one line, whole, the first thing under the head");
    eq(s.names, [], "names of settings that can't be changed here"); eq(s.options, ["A screen", "A pop-up"], "Show as stays"); eq(s.gap, 3, "px between Show as and its bar");
    eq(s.tabs.includes("Flow"), false, `the tab Flow isn't shown, tabs ${s.tabs}`);
  });
  it(`T214.2 row 1: the head reads like Section's, 13 px, 600, no capitals ${WHY}`, async () => {
    const p = await open(await alone()); await press(vis(p, "[data-outline-row=section]").first()); await vis(p, "[data-insp-entry=section-settings]").first().waitFor();
    const section = await look<string[]>(p, `const e=all("[data-insp-entry=section-settings] *").find(e=>own(e)==="Section"), s=css(e); return [s.fontSize,s.fontWeight,s.textTransform]`);
    eq(section, HEAD, "Section's own head"); await settings(p); eq((await read(p)).head, HEAD, "the head of Screen settings");
  });
  it("T214.2 row 2: in a funnel, Look and Flow hold the same names and controls as before, no such line (S0)", async () => {
    const p = await open(await used()); await settings(p, true); await tab(p, "Look"); await toTop(p); await shot(p, "screen-settings-funnel");
    eq(await controls(p), LOOK, "Look"); eq((await read(p)).lines, [], "no such line in Look");
    await tab(p, "Flow"); await shot(p, "screen-settings-funnel-flow"); eq(await controls(p), FLOW, "Flow"); eq((await read(p)).lines, [], "no such line in Flow");
  });
  it("T214.2 row 2: in a funnel the head is the new one too (S0-0632, 6)", async () => { const p = await open(await used()); await settings(p); eq((await read(p)).head, HEAD, "the head"); });
  for (const how of ["held back", "failed"] as const) it(`T214.2 row 2: in a funnel, the funnel read ${how}: nothing is left out (S0-0632, 7)`, async () => {
    let reads = 0, go = () => {}; const gate = new Promise<void>(r => { go = r; });
    const p = await open(await used(), "", q => q.context().route("**/admin/leadgen/quotes/*/structure*", async r => {
      reads++; if (how === "failed") return r.fulfill({ status: 500, json: { error: "x" } }); await gate; await r.fallback().catch(() => {}); }));
    try {
      await settings(p); eq(reads > 0, true, "set-up: the funnel was read");
      const names = async () => (await controls(p)).map(nameOf);
      eq(await names(), LOOK.map(nameOf), "names in Look"); eq((await read(p)).lines.map(l => l.text), [], "the line of a section no funnel uses");
      await tab(p, "Flow"); eq(await names(), FLOW.map(nameOf), "names in Flow");
    } finally { go(); }
  });

  const text = (t: string) => `all("${ROOT} *").find(e=>own(e)===${JSON.stringify(t)})`;
  design({ name: "screen-settings", rules: ["Layout", "Side panel", "One place", "Words", "Controls", "Look", "Canvas", "Minimal", "Phone and computer"], picked: "", region: { fits: true },
    own: async p => {
      const s = await read(p), out: Finding[] = [], say = (rule: string, says: string, got: unknown) => out.push({ rule, says: `${says} | seen: ${JSON.stringify(got)}` });
      if (s.tabs.includes("Flow")) say("Side panel", "an empty tab isn't shown", s.tabs);
      if (s.lines.length !== 1) say("One place", "the sentence once", s.lines.map(l => l.text));
      if (s.lines.some(l => l.text !== LINE || l.rows !== 1)) say("Words", "one short hint on one line", s.lines.map(l => [l.text, l.rows]));
      if (s.lines.some(l => l.size !== "10.5px" || l.color !== "rgb(138, 147, 163)")) say("Look", "a hint is 10.5 px and faint", s.lines.map(l => [l.size, l.color]));
      if (JSON.stringify(s.head) !== JSON.stringify(HEAD)) say("Look", "the head 13 px, 600, no capitals", s.head);
      if (s.gap !== 3) say("Look", "3 px from Show as to its bar", s.gap);
      if (s.options.length !== 2 || s.names.length) say("Minimal", "only Show as stands here", [s.options, s.names]);
      return out;
    },
    breaks: [plant("Side panel", "an empty tab", "<button role='tab'>Flow</button>"), plant("One place", "the sentence once more", `<div>${LINE}</div>`),
      plant("Words", "the old long sentence", "<div style='width:150px!important'>No funnel uses this section yet. Add it to a funnel to change this.</div>"),
      styled("Look", "a head of 17 px", text("Screen settings"), "font-size:17px!important"), styled("Look", "Show as 9 px lower", `all('${ROOT} [role=group][aria-label="Show as"]')[0]`, "position:relative!important;top:9px!important"),
      plant("Look", "a big hint", `<div style="font-size:13px!important">${LINE}</div>`), styled("Minimal", "no Show as", `all('${ROOT} [role=group][aria-label="Show as"] button')[0]`, "display:none!important"),
      plant("Minimal", "words under the window", "<div style='position:fixed!important;top:110vh!important'>Hidden words</div>")] },
    async () => { const p = await open(await alone()); await settings(p); return p; });
});
