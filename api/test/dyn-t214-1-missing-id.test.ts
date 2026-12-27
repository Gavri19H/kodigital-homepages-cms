// T214.1: older answers without an Analytics ID don't stop a save. Written from the batch page alone (tasks/T214-tester.md).
// RUN (from api): npx vitest run -t "390px" test/dyn-t214-1-missing-id.test.ts (or "1280px"). DESIGN_PICS=<folder> gives the pictures, BROKEN.md and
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

/* ---------- T214.1: a question with four answers, two of them in the older form ---------- */

const QUESTION = "Which one suits you", CHOICE = "[data-insp-entry=part-choice]", MISSING = "Analytics ID is missing.";
const AMBER = "rgb(138, 90, 0)", RED = "rgb(192, 57, 43)", BLOCKED = "Not saved. Check the marked part.";
interface Place { section: string; query: string }
let made = 0;
/** `noJump`: a saved value no jump goes by, for a jump by the old value refuses its change for a reason of its own. */
async function place(older = true, noJump = ""): Promise<Place> {
  const plain = (n: string): Obj[] => [{ type: "TextBlock", question_id: "x", props: { role: "body", text: `Text of ${n}` } }, NEXT];
  const q = await kit.quote(`Four ${++made}`, ["Start", "Next screen", "Alpha screen", "Beta screen", "Gamma screen"].map(h => ({ headline: h, parts: plain(h) })));
  const [section, , a, b, g] = q.sections as [string, string, string, string, string];
  const choices: Obj[] = [["Red one", "val_red", "id_red"], ["Green one", "val_green", "id_green"], ["Blue one", "val_blue", "id_blue"], ["Grey one", "val_grey", "id_grey"]].map(([label, value, analytics_id]) => ({ label, value, analytics_id }));
  const question: Obj = { type: "ButtonAnswerGroup", question_id: "q_one", question_key: "one", internal_field: "one", answer_type: "enum", required: true,
    props: { label: QUESTION, auto_advance: false, dyn: { after_answer: { then: "go_to", go_to: { val_red: a, val_green: b, val_blue: g } } } }, choices };
  delete question.props.dyn.after_answer.go_to[noJump];
  await kit.send("PATCH", `/sections/${section}`, { content_json: JSON.stringify({ components: [question, NEXT] }) });
  if (older) { // straight into the store, as an earlier version left it: Red one has no analytics_id at all, Green one an empty one
    const parts = kit.stored(section); delete parts[0]!.choices[0].analytics_id; parts[0]!.choices[1].analytics_id = "";
    kit.database.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify({ components: parts }), section);
  }
  return { section, query: `?quote_id=${q.id}&funnel=${q.funnel}` };
}
const raw = (at: Place) => String((kit.database.prepare("SELECT content_json AS c FROM leadgen_sections WHERE public_id = ?").get(at.section) as Obj).c);
/** The stored question; "no ID" and "an empty ID" both count as none. */
function question(at: Place): Obj { const q = structuredClone(kit.stored(at.section)[0]!); for (const c of q.choices) c.analytics_id ||= null; return q; }
const field = (p: Page, f: string) => p.locator(`${CHOICE} [data-choice-field=${f}]`);
const values = (p: Page, f: string) => field(p, f).evaluateAll((l: any[]) => l.map(e => e.value as string));
async function pick(p: Page) { await press(vis(p, "[data-outline-row=part]").filter({ hasText: /Choice/ }).first()); await vis(p, `${CHOICE} [data-choice-field=label]`).first().waitFor(); await p.waitForTimeout(400); }
const start = async (at: Place) => { const p = await open(at.section, at.query); await pick(p); return p; };
async function type(p: Page, box: Locator, words: string) { await box.fill(words); await box.blur(); await p.waitForTimeout(400); }
async function idBox(p: Page, label: string): Promise<Locator> {
  const i = (await values(p, "label")).indexOf(label), box = field(p, "analytics_id").nth(i);
  if (i < 0) throw new Error(`set-up: no answer "${label}" in the panel`);
  if (!await box.isVisible()) await press(p.locator(`${CHOICE} [data-choice-row]`).nth(i).locator("summary").filter({ hasText: /^\s*More\s*$/ }).first());
  await box.waitFor(); return box;
}
type Said = Record<string, string[]>;
/** Per answer, the lines about its Analytics ID that stand below its Label box and above the next one: words and colour. */
const said = (p: Page) => look<Said>(p, `const F=all("${CHOICE} [data-choice-field=label]"), out=Object.fromEntries(F.map(f=>[f.value,[]]));
  for(const e of all("${CHOICE} *")) if(/analytics id.*missing|missing.*analytics id/i.test(own(e))){ const f=F.filter(f=>box(f).bottom<=box(e).top+2).pop(); (out[f?.value??"above the answers"]??=[]).push(own(e)+" "+css(e).color); }
  return out;`);
const older = (more: Said = {}): Said => ({ "Red one": [`${MISSING} ${AMBER}`], "Green one": [`${MISSING} ${AMBER}`], "Blue one": [], "Grey one": [], ...more });
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const says = async (p: Page, want: Said, what: string) => eq(await poll(() => said(p), v => same(v, want), 4000), want, what);
interface Bar { saved: number; red: string[] }
const bar = (p: Page, want: Bar) => poll(() => look<Bar>(p, `const L=all("body *").filter(e=>!e.closest("[data-insp-entry],svg")); return {saved:L.filter(e=>/^Saved\\.$/.test(own(e))).length, red:L.filter(e=>e.matches("[role=alert]")&&e.innerText.trim()).map(e=>e.innerText.trim())}`), v => same(v, want), 5000);
/** Every warning in the answer of a request: under a key named like one, or an entry whose severity is 'warning'; an entry of another severity never counts. */
function warnings(v: unknown, under = false): string {
  if (!v || typeof v !== "object") return under ? String(v) : "";
  const severity = (v as Obj).severity; if (typeof severity === "string") { if (!/^warn(ing)?$/i.test(severity)) return ""; under = true; }
  return Object.entries(v).map(([k, x]) => under || /warn/i.test(k) ? `${k} ${warnings(x, true)}` : warnings(x)).join(" ");
}

const WHY = "(S0:ANALYTICS-ID-BLOCKS-SAVE)";
async function stores(change: "label" | "answer" | null, at: Place) {
  const p = await start(at), want = question(at), asked = kit.sent.length;
  if (change === "answer") { want.choices[0].label = "Red two"; await type(p, field(p, "label").first(), "Red two"); }
  else { want.props.label = "Which one today"; await type(p, vis(p, `${CHOICE} input, ${CHOICE} textarea`).and(p.locator(`[data-insp-control*=label] *`)).first(), "Which one today"); }
  if (change) { // check-save gets the same words and accepts, answering ok alone (S0-0632, 3)
    const check = await poll(async () => kit.sent.slice(asked).filter(s => s.path.endsWith("/check-save")).at(-1), Boolean, 4000);
    const res = await kit.ask(`/api/admin/leadgen/sections/${at.section}/check-save`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(check?.body ?? { content_json: { components: [want, NEXT] } }) });
    eq([res.status, await res.text()], [200, '{"ok":true}'], "check-save accepts, ok alone");
  }
  const res = await save(p, at.section), line = await bar(p, { saved: 1, red: [] });
  eq(res.status, 200, `the first press on Save ${res.body.slice(0, 200)}`); eq(line, { saved: 1, red: [] }, "'Saved.' under the bar, no red line");
  if (change) {
    let answer: unknown = null; try { answer = JSON.parse(res.body); } catch { /* said below */ }
    const w = warnings(answer); eq([/choices\[0\]|Red (one|two)/.test(w), /choices\[1\]|Green one/.test(w), /choices\[[23]\]|Blue one|Grey one/.test(w)], [true, true, false], `the Save's answer warns of Red and Green, of no other: ${w.slice(0, 300)}`);
    if (change === "label") await shot(p, "save-bar-saved");
  }
  eq(question(at), want, "stored: the new words, all else as it was");
  await load(p, at.section, at.query); await pick(p);
  eq([await values(p, "label"), await values(p, "value"), await values(p, "analytics_id")], [want.choices.map((c: Obj) => c.label), want.choices.map((c: Obj) => c.value), want.choices.map((c: Obj) => c.analytics_id ?? "")], "the editor after a reload");
}
async function refused(p: Page, at: Place, before: string, want: Said) {
  const res = await save(p, at.section), line = await bar(p, { saved: 0, red: [BLOCKED] });
  eq(res.status === null || res.status === 400, true, `refused, the Save's status ${res.status}`); eq(line, { saved: 0, red: [BLOCKED] }, "the bar after the refusal");
  eq(raw(at) === before, true, "nothing is stored");
  if (!await vis(p, `${CHOICE} [data-choice-field=label]`).count()) await pick(p);
  await says(p, want, "the emptied answer's line is red, the older ones stay as they were");
}

eachWidth(() => {
  it(`T214.1 control: every answer has its ID, the question label changed and saved ${WHY}`, async () => { await stores(null, await place(false)); });
  it(`T214.1 row 1: the question label changed, saved at the first press ${WHY}`, async () => { await stores("label", await place()); });
  it(`T214.1 row 1: Red one's label changed to Red two, saved at the first press ${WHY}`, async () => { await stores("answer", await place()); });

  const VALUE = "(S0:ANALYTICS-ID-BLOCKS-SAVE, S0-0662)";
  /** The box Saved value under an answer's More, opened with it. */
  const valueBox = async (p: Page, label: string) => { await idBox(p, label); const box = field(p, "value").nth((await values(p, "label")).indexOf(label)); await box.waitFor(); return box; };
  it(`T214.1 row 1b: an older answer's saved value changed ${VALUE}`, async () => {
    const at = await place(true, "val_red"), p = await start(at), want = question(at);
    await type(p, await valueBox(p, "Red one"), "val_ruby"); want.choices[0].value = "val_ruby";
    const res = await save(p, at.section), line = await bar(p, { saved: 1, red: [] });
    eq(res.status, 200, `the first press on Save ${res.body.slice(0, 200)}`); eq(line, { saved: 1, red: [] }, "'Saved.' under the bar, no red line");
    eq(question(at), want, "stored: the new saved value, Red one still without an ID, all else as it was");
    await load(p, at.section, at.query); await pick(p);
    eq([await values(p, "label"), await values(p, "value"), await values(p, "analytics_id")], [want.choices.map((c: Obj) => c.label), want.choices.map((c: Obj) => c.value), want.choices.map((c: Obj) => c.analytics_id ?? "")], "the editor after a reload");
    await says(p, older(), "after a reload Red one and Green one keep the amber line");
  });
  it(`T214.1 row 1b: Blue one's ID emptied and its saved value changed in one save is refused ${VALUE}`, async () => {
    const at = await place(true, "val_blue"), p = await start(at), before = raw(at);
    await type(p, await valueBox(p, "Blue one"), "val_navy"); await type(p, await idBox(p, "Blue one"), "");
    eq([(await values(p, "value"))[2], (await values(p, "analytics_id"))[2]], ["val_navy", ""], "typed at Blue one");
    await refused(p, at, before, older({ "Blue one": [`${MISSING} ${RED}`] }));
  });

  it(`T214.1 row 2: each answer without an ID says so once under its label, red typed at Red one and saved ${WHY}`, async () => {
    const at = await place(), p = await start(at), want = question(at);
    await says(p, older(), "More closed"); const box = await idBox(p, "Red one"); await says(p, older(), "More of Red one open");
    await box.fill("red"); await says(p, older({ "Red one": [] }), "red typed: only Red one's line goes");
    const res = await save(p, at.section); eq(res.status, 200, `the Save ${res.body.slice(0, 200)}`);
    want.choices[0].analytics_id = "red"; eq(question(at), want, "stored: Red one has red, Green one still none");
  });

  it(`T214.1 row 3: Blue one's ID emptied is refused, navy is saved ${WHY}`, async () => {
    const at = await place(), p = await start(at), want = question(at), before = raw(at);
    await type(p, await idBox(p, "Blue one"), "");
    await refused(p, at, before, older({ "Blue one": [`${MISSING} ${RED}`] }));
    await type(p, await idBox(p, "Blue one"), "navy");
    const res = await save(p, at.section); eq(res.status, 200, `the Save with navy ${res.body.slice(0, 200)}`);
    want.choices[2].analytics_id = "navy"; eq(question(at), want, "stored with navy");
  });
  it(`T214.1 row 3: a new answer Pink with its ID emptied is refused ${WHY}`, async () => {
    const at = await place(), p = await start(at), before = raw(at);
    await press(vis(p, "#lg-choice-add").first()); await poll(async () => (await values(p, "label")).length, n => n === 5);
    await type(p, field(p, "label").nth(4), "Pink");
    const box = await idBox(p, "Pink"); await box.fill("x"); await type(p, box, "");
    await refused(p, at, before, older({ Pink: [`${MISSING} ${RED}`] }));
  });

  // Two answers with one label, no jumps, straight into the store; then one PATCH, as the panel sends it.
  const YES_X: Obj = { label: "Yes", value: "x" }, YES_Y: Obj = { label: "Yes", value: "y", analytics_id: "b" };
  async function twins(before: Obj[], after: Obj[]) {
    const at = await place(false), parts = kit.stored(at.section); delete parts[0]!.props.dyn; parts[0]!.choices = before;
    kit.database.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify({ components: parts }), at.section);
    const was = raw(at), sent = structuredClone(parts); sent[0]!.choices = after;
    const res = await kit.ask(`/api/admin/leadgen/sections/${at.section}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ content_json: JSON.stringify({ components: sent }) }) });
    return { status: res.status, body: (await res.text()).slice(0, 300), untouched: raw(at) === was, choices: question(at).choices.map((c: Obj) => [c.label, c.value, c.analytics_id]) };
  }
  for (const mirror of [false, true]) it(`T214.1 row 3b: two answers with the same label, the emptied ID is refused${mirror ? ", the order turned round" : ""} ${WHY}`, async () => {
    const turn = <V>(l: V[]) => (mirror ? l.reverse() : l);
    const r = await twins(turn([YES_X, YES_Y]), turn([{ ...YES_X, value: "p", analytics_id: "n" }, { ...YES_Y, value: "q", analytics_id: "" }]));
    eq(r.status, 400, `the save is refused ${r.body}`); eq(r.untouched, true, `nothing is stored, the answers now ${JSON.stringify(r.choices)}`);
    eq(r.choices, turn([["Yes", "x", null], ["Yes", "y", "b"]]), "stored: ID b still there");
    if (r.status === 400) eq(/analytics_id/.test(r.body), true, `refused for the Analytics ID ${r.body}`);
  });
  it(`T214.1 row 3b: control, two answers with the same label, only x changed to p is saved ${WHY}`, async () => {
    const r = await twins([YES_X, YES_Y], [{ ...YES_X, value: "p" }, YES_Y]);
    eq(r.status, 200, `the save ${r.body}`); eq(r.choices, [["Yes", "p", null], ["Yes", "y", "b"]], "stored: p, the first still without an ID, b still there");
  });

  const own = (colours: string[]) => (p: Page) => look<Finding[]>(p, `const out=[], say=(rule,says,got)=>out.push({rule,says:says+" | seen: "+JSON.stringify(got)});
    const F=all("${CHOICE} [data-choice-field=label]"), L=all("${CHOICE} *").filter(e=>own(e)==="${MISSING}"), M=all("${CHOICE} [data-choice-row] summary").filter(e=>/^More$/.test(own(e)));
    if(JSON.stringify(L.map(e=>css(e).color))!==${JSON.stringify(JSON.stringify(colours))}) say("Look","colours of the lines, answer by answer",L.map(e=>css(e).color));
    for(const e of L){ const r=document.createRange(); r.selectNodeContents(e); const b=r.getBoundingClientRect(), f=F.filter(f=>box(f).bottom<=b.top+2).pop(), rows=new Set([...r.getClientRects()].map(x=>Math.round(x.top))).size;
      if(!f||box(e).top-box(f).bottom>16) say("Words","the line stands right under its label",f?Math.round(box(e).top-box(f).bottom)+" px under "+f.value:"under none");
      if(rows!==1||e.scrollWidth>e.clientWidth+1&&css(e).display!=="inline") say("Phone and computer","the line stands whole on one row",rows); }
    if(F.length<4||M.length<4) say("Minimal","Label and More of each answer",[F.length,M.length]);
    const open=all("${CHOICE} details[data-answer-more][open]").reduce((n,e)=>n+box(e).height-box(e.querySelector("summary")).height,0), high=Math.round(M.length?box(M[M.length-1]).bottom-box(panel).top-open:9999), room=innerWidth<900?844:900-Math.round(box(document.querySelector("[data-studio-topbar]")).bottom);
    if(high>room) say("Minimal","the answers fit without scrolling",high+" px in "+room);
    return out;`);
  const rules = ["Layout", "Side panel", "One place", "Words", "Controls", "Look", "Canvas", "Minimal", "Phone and computer"];
  const screen = (name: string, colours: string[]): Screen => ({ name, rules, picked: "Choice", region: { tabs: ["Content", "Style", "Animation", "Show when"] }, skip: "[data-choice-row]", own: own(colours), breaks: [
    styled("Side panel", "no tab Style", `all("${ROOT} [role=tab]").find(e=>own(e)==="Style")`, "display:none!important"),
    styled("Minimal", "an answer without More", `all("${CHOICE} [data-choice-row] summary")[1]`, "display:none!important"),
    plant("Look", "one line more, in green", `<div style="color:rgb(31,138,91)!important">${MISSING}</div>`),
    plant("Words", "a line far from its label", `<div style="padding-top:60px!important">.</div><div style="color:${AMBER}!important">${MISSING}</div>`),
    plant("Phone and computer", "a line on two rows", `<div style="width:70px!important;color:${AMBER}!important">${MISSING}</div>`)] });
  design(screen("panel-answers", [AMBER, AMBER]), async () => { const at = await place(), p = await start(at); await idBox(p, "Red one"); return p; });
  design(screen("panel-answers-refused", [AMBER, AMBER, RED]), async () => { const at = await place(), p = await start(at); await type(p, await idBox(p, "Blue one"), ""); await save(p, at.section); return p; });
});
