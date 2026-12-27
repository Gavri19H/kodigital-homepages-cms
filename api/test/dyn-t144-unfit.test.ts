// T144: a screen that no longer fits its funnel can stay while another one is removed beside it.
// One stage, one browser page and one board per trial. PUTs are counted only to a version's address.
import { afterAll, beforeAll, describe, it } from "vitest";
import type { Locator, Page } from "playwright";
import { API, EDITOR, button, next, openStage, seen, words, type Stage } from "./helpers/t39-stage";
import { breakIt, judge, labels, noteBreak, picture, twice, type Finding, type Region } from "./helpers/cms-design";

const header = ".lg-editor-head", tabsAt = ".lg-qtabs .lg-qgroup", board = '[data-insp-entry="fn-board"]';
const tabs = ["Screens", "Look", "Logic", "Data", "Launch"];
const names = ["Welcome", "Details", "Family budget", "Finish", "Extra"];
const unfits = {
  "Details archived": "status='archived'",
  "Details' activity Travel": "activity='Travel'",
  "Details' vertical Car": "vertical='Car'",
} as const;
type Unfit = keyof typeof unfits;
type Hand = "touch" | "mouse" | "keys";
const visible = (root: Locator | Page, css: string) => root.locator(css).filter({ visible: true });
const col = (p: Page, name: string) => visible(p, "[data-funnel-col]").filter({
  has: visible(p, "[data-funnel-name]").filter({ hasText: new RegExp("^" + name + "$") })
});
const pages = (l: Locator) => visible(l, "[data-page-card]");
const settle = (p: Page) => p.evaluate(`(async () => {
  await document.fonts.ready;
  for (const a of document.getAnimations()) if (a instanceof CSSTransition) a.finish();
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
})()`);
function check(ok: unknown, what: string, got: unknown): asserts ok {
  if (!ok) throw new Error(what + " — saw " + JSON.stringify(got));
}
function same(got: unknown, want: unknown, what: string) {
  check(JSON.stringify(got) === JSON.stringify(want), what + " expected " + JSON.stringify(want), got);
}
const subTab = (p: Page, name: string) => visible(p, `${board} [data-insp-tab-btn="${name}"]`);
async function show(p: Page, name: string) {
  await subTab(p,name).click();
  await settle(p);
  same(await subTab(p,name).getAttribute("aria-selected"),"true","Screens / "+name+" selected");
}
async function boardReady(p: Page) {
  await visible(p, board+" [data-funnel-col]").first().waitFor({timeout:8000});
  await p.waitForLoadState("networkidle", {timeout:1500}).catch(() => {});
  await show(p,"Pages");
}
async function seed(s: Stage) {
  const ids: string[] = [];
  for (const [i, name] of names.entries())
    ids.push(await s.section(name, [words(name, i+1), next(i+1)], {activity:"Insurance", vertical:"Home"}));
  const made = await s.send("POST", "/quotes", { quote_name:"Cover", funnel_name:"East", status:"draft",
    activity:"Insurance", verticals:["Home"] });
  const id = String(made.public_id ?? made.quote?.public_id);
  const east = String(made.funnels[0].variants[0].public_id);
  if (!(await s.send("GET", "/quotes/" + id + "/shared-page")).shared_page)
    await s.send("POST", "/quotes/" + id + "/shared-page", {});
  const fixed = (i: number) => ({kind:"fixed", section_id:ids[i]});
  await s.send("PUT", "/quotes/" + id + "/shared-page", {slots:[fixed(0)]});
  await s.send("PUT", "/variants/" + east, {pages:[{slots:[fixed(1)]}, {slots:[fixed(2)]}]});
  const west = String((await s.send("POST", "/quotes/" + id + "/funnels", {funnel_name:"West"})).variants[0].public_id);
  await s.send("PUT", "/variants/" + west, {pages:[{slots:[fixed(3)]}]});
  return {east, west, details:ids[1]!, url: EDITOR + "/admin/leadgen/quotes/" + id + "/edit"};
}
function stored(s: Stage, variant: string) {
  const version = s.db.prepare("SELECT content_version FROM leadgen_funnel_variants WHERE public_id=?").get(variant).content_version;
  const rows = s.db.prepare(`SELECT p.id AS page, p.position AS pos, s.id AS slot, s.position AS placement, x.section_name AS name
    FROM leadgen_funnel_variants v JOIN leadgen_funnel_pages p ON p.variant_id=v.id
    LEFT JOIN leadgen_funnel_page_slots s ON s.page_id=p.id
    LEFT JOIN leadgen_funnel_variant_sections vs ON vs.slot_id=s.id AND vs.page_id=p.id
    LEFT JOIN leadgen_sections x ON x.id=vs.section_id
    WHERE v.public_id=? ORDER BY p.position, s.position`).all(variant);
  const plan = new Map<number, string[]>();
  for (const r of rows) {
    if (!plan.has(r.page)) plan.set(r.page, []);
    if (r.slot != null) plan.get(r.page)!.push(r.name);
  }
  return {version, rows, screens:[...plan.values()]};
}
type Attempt = { url:string; body:string|null; status?:number; delivered?:boolean; reply?:string };
async function visit(width: number, unfit: Unfit) {
  const s = await openStage({runtimeAssets:true, seedOffers:false, hasTouch:width===390, usVisitor:true});
  const close = async () => { try { await s.close(); } finally { s.db.close(); } };
  try {
    const cover = await seed(s);
    const changed = s.db.prepare("UPDATE leadgen_sections SET "+unfits[unfit]+" WHERE public_id=?").run(cover.details);
    same(Number(changed.changes),1,unfit+" in the database");
    const p = await s.open(width, width===390 ? 844 : 900);
    p.setDefaultTimeout(4000);
    p.setDefaultNavigationTimeout(10000);
    await p.goto(cover.url);
    await boardReady(p);
    const read = () => ({east:stored(s, cover.east), west:stored(s, cover.west)});
    const initial = read(), puts: Attempt[] = [], menus: Record<string,string[]> = {};
    await p.route(/\/variants\/[^/?]+(?:\?.*)?$/, async route => {
      const req = route.request(), url = new URL(req.url());
      if (req.method() !== "PUT" || url.origin !== EDITOR) return route.fallback();
      const a: Attempt = {url:req.url(), body:req.postData()};
      puts.push(a);
      const response = await s.ask(url.pathname + url.search, {method:"PUT", headers:req.headers(), body:a.body});
      const body = Buffer.from(await response.arrayBuffer());
      a.status = response.status;
      if (a.status!==200) a.reply = body.toString().slice(0,300);
      await route.fulfill({status:a.status, headers:Object.fromEntries(response.headers), body}).catch(() => {});
      a.delivered = true;
    });
    return {s, p, width, cover, puts, read, initial, menus, close};
  } catch (e) { await close(); throw e; }
}
type Visit = Awaited<ReturnType<typeof visit>>;
const card = (p: Page, name: string) => pages(col(p,"East")).filter({
  has:visible(p,"[data-sec-chip] .lg-sc-name").filter({hasText:new RegExp("^"+name+"$")})
});
const items = (p: Page) => visible(p,"[data-board-menu] .lg-menu-item");

/** Points at the thing (390: taps it), then opens its own ⋯. `of` = a screen's name, or "Page 3". */
async function openMenu(v: Visit, of: string, hand: Hand) {
  const {p} = v, page = /^Page \d$/.test(of);
  const own = page ? pages(col(p,"East")).filter({has:visible(p,".lg-page-num").filter({hasText:new RegExp("^"+of+"$","i")})}) : card(p,of);
  same(await own.count(),1,"one card of "+of);
  const thing = page ? visible(own,".lg-page-num") : visible(own,"[data-sec-chip] .lg-sc-name").filter({hasText:new RegExp("^"+of+"$")});
  const dots = page ? own.getByRole("button",{name:"Page options"}) : own.locator('[data-chip-menu="funnel-chip"]');
  if (hand==="touch") { await thing.tap(); await settle(p); await dots.tap(); }
  else if (hand==="mouse") { await thing.hover(); await settle(p); await dots.click(); }
  else { await dots.focus(); await p.keyboard.press("Enter"); }
  await items(p).first().waitFor();
  await settle(p);
  v.menus[page ? "page" : "screen"] = (await items(p).allInnerTexts()).map(s => s.trim());
}
async function choose(v: Visit, of: string, name: string, hand: Hand) {
  const {p} = v;
  await openMenu(v,of,hand);
  const item = items(p).filter({hasText:new RegExp("^\\s*"+name+"\\s*$")});
  same(await item.count(),1,"one "+name+" in ⋯ of "+of);
  if (hand==="touch") await item.tap();
  else if (hand==="mouse") await item.click();
  else {
    const there = () => item.evaluate((e:any) => e.contains(e.ownerDocument.activeElement));
    for (const key of ["ArrowDown","Tab"]) for (let i=0; i<10 && !await there(); i++) await p.keyboard.press(key);
    check(await there(),name+" can be reached by keys",await seen(p));
    await p.keyboard.press("Enter");
  }
}
/** The first answer has reached the page, and no second request follows it. */
async function answered(v: Visit) {
  const until = Date.now()+6000;
  while (!v.puts[0]?.delivered && Date.now()<until) await v.p.waitForTimeout(20);
  check(v.puts[0]?.delivered,"no answered PUT to a version",v.puts);
  await v.p.waitForLoadState("networkidle",{timeout:1500}).catch(() => {});
  await v.p.waitForTimeout(500);
  await settle(v.p);
}
const drawn = (p: Page, name: string): Promise<[string,string[]][]> => pages(col(p,name)).evaluateAll((cards:any[]) => cards.map(c =>
  [c.querySelector(".lg-page-num")?.innerText.trim().toLowerCase(),
    [...c.querySelectorAll("[data-sec-chip]")].filter(e => e.checkVisibility()).map(e => e.querySelector(".lg-sc-name")?.innerText.trim())]));
/** Every line of a refusal a person sees, anywhere on the page: red words or an alert, never a button or a menu's Remove. */
type Red = {text:string; color:string; size:string; weight:string; lines:number; cut:boolean};
const reds = (p: Page): Promise<Red[]> => p.evaluate(`[...document.querySelectorAll("body *")].filter(e =>
    e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && !e.closest("button,a,[role=menuitem],[data-board-menu],option,script,style") &&
    [...e.childNodes].some(n => n.nodeType===3 && n.data.trim()) && e.getBoundingClientRect().height>1 &&
    (getComputedStyle(e).color==="rgb(192, 57, 43)" || e.closest("[role=alert]"))).map(e => {
      const s = getComputedStyle(e), r = document.createRange(); r.selectNodeContents(e);
      const b = r.getBoundingClientRect();
      return {text:e.innerText.trim(), color:s.color, size:s.fontSize, weight:s.fontWeight,
        lines:new Set([...r.getClientRects()].map(x => Math.round(x.top))).size,
        cut:b.left<0 || b.right>innerWidth || e.scrollWidth>e.clientWidth+1 && s.display!=="inline"};
    })`) as Promise<Red[]>;
async function dot(p: Page) {
  return visible(p,header).evaluate((head:any) => {
    const win = globalThis as any;
    const title = [...head.querySelectorAll("*")].some(e => e.checkVisibility() &&
      [...e.childNodes].some(n => n.nodeType===3 && n.textContent.trim()==="Cover"));
    const dots = [...head.querySelectorAll(".studio-unsaved")].filter(e => {
      const b = e.getBoundingClientRect();
      return e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && b.width>0 && b.height>0 &&
        win.getComputedStyle(e).backgroundColor!=="rgba(0, 0, 0, 0)";
    }).map(e => e.getBoundingClientRect().toJSON());
    return {dots, title};
  });
}
type Plan = string[][];
const start: Plan = [["Details"],["Family budget"]], removed: Plan = [["Details"],[]], deleted: Plan = [["Details"]];
const west: Plan = [["Finish"]];
const numbered = (plan: Plan) => plan.map((screens,i) => ["page "+(i+2),screens]);
/** Every departure is named at once, so a red row shows all that was seen and not only its first line. */
async function holds(v: Visit, when: string, status: number, plan: Plan, red: number) {
  const {p} = v, now = v.read(), wrong: string[] = [];
  const is = (what: string, got: unknown, want: unknown) => {
    if (JSON.stringify(got)!==JSON.stringify(want)) wrong.push(when+": "+what+" expected "+JSON.stringify(want)+" saw "+JSON.stringify(got));
  };
  is("PUTs to a version and their answers",v.puts.map(a => [new URL(a.url).pathname,a.status]),[[API+"/variants/"+v.cover.east,status]]);
  is("East stored",now.east.screens,plan);
  if (plan===start) is("East's rows untouched",now.east,v.initial.east);
  is("West untouched",now.west,v.initial.west);
  is("East drawn",await drawn(p,"East"),numbered(plan));
  is("West drawn",await drawn(p,"West"),numbered(west));
  const lines = await reds(p);
  if (lines.length!==red) wrong.push(when+": "+red+" red lines expected, saw "+JSON.stringify(lines));
  const mark = await dot(p);
  if (!mark.title || mark.dots.length) wrong.push(when+": Cover without a dot expected, saw "+JSON.stringify(mark));
  is("questions asked",p.asked,[]);
  return wrong;
}
async function removal(v: Visit, plan: Plan) {
  await answered(v);
  const wrong = await holds(v,"after the press",200,plan,0);
  await v.p.reload({waitUntil:"load"});
  await boardReady(v.p);
  wrong.push(...await holds(v,"after a reload",200,plan,0));
  check(!wrong.length,wrong.join(" ; "),v.puts);
}
async function refusal(v: Visit) {
  await answered(v);
  const wrong = await holds(v,"after the press",400,start,1);
  check(!wrong.length,wrong.join(" ; "),v.puts);
}
async function addPage(v: Visit, hand: Hand) {
  const add = visible(col(v.p,"East"),"[data-add-page]");
  if (hand==="touch") await add.tap(); else await add.click();
}

type Screen = "screens-pages" | "screens-funnel" | "screens-first" | "top-screens";
type State = "removed" | "refused";
const sub: Record<Screen,string> = {"screens-pages":"Pages","screens-funnel":"Funnel","screens-first":"First page","top-screens":"Pages"};
const rules = ["Funnel editor","One place","Words","Controls","Look","Minimal","Phone and computer"] as const;
type Rule = typeof rules[number];
const headActions = [["Back",/back|funnels|quotes|‹/i],["Preview",/preview|▶/i],["Publish",/^publish$/i],["Save",/^save$/i]] as const;
const region: Region = {root:"[data-t144-region]",tabs,tabsAt,fits:true,content:".lg-sc-name"};
const shared = "[data-t144-shared]";

async function onePlace(p: Page, screen: Screen) {
  const problems: Finding[] = [];
  for (const root of screen==="screens-first" ? [region.root,shared] : [region.root]) {
    const area = visible(p,root);
    problems.push(...twice(await labels(p,root)));
    for (const css of screen==="top-screens" ? ["button,a"] : ["[data-add-page]","[data-funnel-name]","[data-page-card] .lg-page-num","[data-sec-chip] .lg-sc-name"])
      problems.push(...twice(await visible(area,css).allInnerTexts()));
  }
  return problems;
}
async function specifics(v: Visit, screen: Screen, state: State): Promise<Finding[]> {
  const {p,width} = v, out: Finding[] = [], head = visible(p,header), row = [];
  const say = (rule: Rule, what: string, got: unknown) => out.push({rule, says:what+" — saw "+JSON.stringify(got)});
  for (const [name,match] of headActions) {
    const action = button(head,match);
    if (!await action.isVisible()) say("Funnel editor",name+" missing",await seen(head));
    else row.push(await action.boundingBox());
  }
  const mid = row.flatMap(b => b ? [b.y+b.height/2] : []);
  if (Math.max(...mid)-Math.min(...mid)>2) say("Phone and computer","top actions on different lines",row);
  if (await subTab(p,sub[screen]).getAttribute("aria-selected")!=="true") say("Funnel editor",sub[screen]+" not selected",await seen(p));
  if (screen==="top-screens") {
    const mark = await dot(p);
    if (!mark.title || mark.dots.length) say("Look","Cover and no unsaved dot in "+state,mark);
    if (width===390 && !await visible(head,"summary").filter({hasText:/⋯|…/}).count()) say("Funnel editor","missing phone menu",await seen(head));
    const sizes = await visible(p,tabsAt).evaluateAll((els:any[]) => els.map(e => {
      const s = (globalThis as any).getComputedStyle(e);
      return [s.fontSize,s.paddingTop,s.paddingLeft];
    }));
    if (sizes.some(([size,y,x]) => size!=="12px" || y!=="8px" || x!=="12px")) say("Look","12px tabs with 8 by 12 padding",sizes);
    return out;
  }
  // The common settings: + Page, and what the two ⋯ hold (their look is not judged here).
  if (await visible(p,region.root).locator("[data-add-page]").filter({visible:true}).count()!==1) say("Minimal","one + Page at East",await seen(p));
  same(Object.keys(v.menus).sort(),["page","screen"],"both menus were read");
  for (const [of,wanted] of [["screen",["A/B this slot","Slot rule","Move up","Move down","Remove"]],["page",["Move up","Move down","Delete page"]]] as const)
    if (wanted.some(x => !v.menus[of]!.includes(x))) say("Minimal","⋯ of a "+of+" holds "+wanted.join(", "),v.menus[of]);
  if (screen==="screens-first" && !(await seen(visible(p,shared))).includes("Welcome")) say("Minimal","the shared page's screen",await seen(p));
  const lines = await reds(p);
  if (state==="removed") {
    if (lines.length) say("Words","no red message after a removal",lines);
    const now = await drawn(p,"East");
    if (JSON.stringify(now)!==JSON.stringify(numbered(removed))) say("Words","East after a removal",now);
  } else {
    if (lines.length!==1) say("Words","one red message",lines);
    for (const x of lines) {
      if (x.text.split(/\s+/).length>12 || /[_{}<>]|\b(?:4|5)\d\d\b/.test(x.text)) say("Words","at most twelve plain words",x);
      if (x.color!=="rgb(192, 57, 43)" || x.size!=="11.5px" || x.weight!=="600") say("Look","red message 11.5px / 600 / #C0392B",x);
      if (x.lines!==1 || x.cut) say("Phone and computer","red message on one whole line",x);
    }
  }
  return out;
}
const faults = {
  Words:["a four word label","<label>Four words on label</label>"],
  Look:["pink text","<div style='color:rgb(255, 0, 175)!important'>Wrong ink</div>"],
  Controls:["a range slider","<input type='range'>"],
  Minimal:["an action below the window","<div style='position:fixed!important;top:110vh!important'>Hidden action</div>"],
  "Phone and computer":["cut off words","<div style='width:8px!important;white-space:nowrap!important;overflow:hidden!important;text-overflow:clip!important'>Clipped words</div>"],
} as const;
const plant = (html: string) => `{ const x=document.createElement("div"); x.id="t144-fault"; x.innerHTML=${JSON.stringify(html)};
  x.style.setProperty("display","block","important"); document.querySelector(${JSON.stringify(region.root)}).append(x); }`;
const unplant = 'document.querySelector("#t144-fault").remove()';
/** A fault for a measure of this file: put in, seen by the same measure, taken out. */
async function own(v: Visit, screen: Screen, state: State, rule: Rule, where: string, what: string, put: string, undo: string) {
  const measure = async () => [...await onePlace(v.p,screen),...await specifics(v,screen,state)];
  const prior = await measure();
  await v.p.evaluate(put);
  try {
    const red = (await measure()).find(f => f.rule===rule && !prior.some(x => x.says===f.says));
    check(red,where+" missed "+what,prior);
    noteBreak(rule,where+" "+what,red.says);
  } finally { await v.p.evaluate(undo); }
}
/** Changes the painted red message itself, inline and important. */
const onRed = (css: string) => `{ const e=[...document.querySelectorAll("body *")].find(e => e.checkVisibility() && !e.closest("button,a,[data-board-menu]") &&
    getComputedStyle(e).color==="rgb(192, 57, 43)" && [...e.childNodes].some(n => n.nodeType===3 && n.data.trim()));
  if (e) { e.dataset.t144Old=e.style.cssText; e.style.cssText+=${JSON.stringify(";transition:none!important;"+css)}; } }`;
const offRed = `{ const e=document.querySelector("[data-t144-old]"); if (e) { e.style.cssText=e.dataset.t144Old; delete e.dataset.t144Old; } }`;
async function prove(v: Visit, screen: Screen, state: State, rule: Rule, where: string) {
  const {p} = v, top = screen==="top-screens";
  if (rule==="One place") {
    const css = top ? "button" : "[data-page-card] .lg-page-num";
    await own(v,screen,state,rule,where,"a doubled "+(top ? "button" : "page number"),
      `{ const e=[...document.querySelector(${JSON.stringify(region.root)}).querySelectorAll(${JSON.stringify(css)})].find(e => e.checkVisibility() && /[a-z]{3}/i.test(e.innerText));
        const c=e.cloneNode(true); c.dataset.t144Copy=""; e.after(c); }`,'document.querySelector("[data-t144-copy]").remove()');
    return;
  }
  if (rule==="Funnel editor") {
    const put = `{ const t=[...document.querySelectorAll(${JSON.stringify(tabsAt)})].find(e=>e.checkVisibility());
      t.dataset.t144Tab=t.style.cssText; t.style.setProperty("display","none","important"); }`;
    const undo = `{ const t=document.querySelector("[data-t144-tab]"); t.style.cssText=t.dataset.t144Tab; delete t.dataset.t144Tab; }`;
    check(await breakIt(p,region,rule,where+" hid first tab",put,undo),where+" missed missing tab",tabs);
    return;
  }
  const [what,html] = faults[rule];
  check(await breakIt(p,region,rule,where+" "+what,plant(html),unplant),where+" missed "+what,html);
  if (top && rule==="Look")
    await own(v,screen,state,rule,where,"an orange dot in the bar",
      plant("<i class='studio-unsaved' style='display:block!important;width:6px;height:6px;background:rgb(196,122,0)!important'></i>"),unplant);
  if (top) return;
  if (state==="removed" && rule==="Words")
    await own(v,screen,state,rule,where,"a red message after a removal",plant("<div style='color:rgb(192,57,43)!important'>Not saved.</div>"),unplant);
  if (state==="refused" && rule==="Words") await own(v,screen,state,rule,where,"no red message",onRed("display:none!important"),offRed);
  if (state==="refused" && rule==="Look") await own(v,screen,state,rule,where,"a thin red message",onRed("font-weight:400!important"),offRed);
  if (state==="refused" && rule==="Phone and computer")
    await own(v,screen,state,rule,where,"a red message on two lines",onRed("display:block!important;width:60px!important;white-space:normal!important"),offRed);
}
/** One board per state and width; its four screens are judged one after the other. The state after a removal
 * gives the page's picture names, the red message adds "-refused". Nothing is typed here, so there is no typed state. */
function design(width: number, state: State) {
  describe("design, "+state, () => {
    let v: Visit;
    beforeAll(async () => {
      v = await visit(width,"Details archived");
      const hand: Hand = width===390 ? "touch" : "mouse";
      await openMenu(v,"Page 3",hand);
      await v.p.keyboard.press("Escape");
      await items(v.p).first().waitFor({state:"hidden"});
      await choose(v,state==="removed" ? "Family budget" : "Details",state==="removed" ? "Remove" : "Move down",hand);
      await answered(v);
      await v.p.mouse.move(0,0);
    },40000);
    afterAll(async () => { await v?.close(); });
    for (const screen of ["screens-pages","screens-funnel","screens-first","top-screens"] as const) {
      const title = screen+(state==="removed" ? "" : "-refused"), where = title+" "+width;
      describe(title, () => {
        const findings: Finding[] = [];
        beforeAll(async () => {
          const {p} = v;
          await show(p,sub[screen]);
          await p.evaluate(`{ scrollTo(0,0); for (const n of ["region","shared"]) document.querySelectorAll("[data-t144-"+n+"]").forEach(e => e.removeAttribute("data-t144-"+n)); }`);
          await (screen==="top-screens" ? visible(p,header) : col(p,"East")).evaluate((e:any) => e.setAttribute("data-t144-region",""));
          await visible(p,board).getByText("Shared first page",{exact:true}).filter({visible:true}).first().evaluate((e:any) => {
            while (!e.querySelector("[data-page-card],.lg-page-num")) e = e.parentElement;
            e.setAttribute("data-t144-shared","");
          });
          await settle(p);
          await picture(p,title).catch(e => findings.push({rule:"Look",says:String(e)}));
          findings.push(...await judge(p,region),...await onePlace(p,screen),...await specifics(v,screen,state));
          if (screen==="screens-first") findings.push(...await judge(p,{root:shared,content:".lg-sc-name",fits:true}));
          if (screen==="top-screens") findings.push(...await judge(p,{root:".lg-qtabs",fits:true}));
        },20000);
        for (const rule of rules) it("Design "+rule+" "+where, async () => {
          await prove(v,screen,state,rule,where);
          const red = findings.filter(f => f.rule===rule || f.rule==="Clear");
          check(!red.length,rule+" "+where,red);
        },15000);
      });
    }
  });
}
for (const width of [390,1280]) describe(width+"px", () => {
  function row(name: string, unfit: Unfit, run: (v: Visit) => Promise<void>) {
    it("T144.1 row "+name, async () => {
      const v = await visit(width,unfit);
      try {
        same(v.initial.east.screens,start,"East at the start");
        same(await drawn(v.p,"East"),numbered(start),"East drawn at the start");
        same(await reds(v.p),[],"no red line at the start");
        await run(v);
      } catch (e) {
        throw new Error(String(e)+" — "+JSON.stringify({replies:v.puts.map(a => a.reply),board:await seen(v.p).catch(String),errors:v.p.said}));
      } finally { await v.close(); }
    },40000);
  }
  const phone = width===390;
  for (const [unfit,hand] of [["Details archived","mouse"],["Details' activity Travel","keys"],["Details' vertical Car","mouse"]] as const)
    row("1 a screen beside one that no longer fits is removed and its page stays empty: "+unfit+(phone ? "" : ", "+hand),unfit,async v => {
      await choose(v,"Family budget","Remove",phone ? "touch" : hand);
      await removal(v,removed);
    });
  for (const hand of phone ? ["touch"] as const : ["mouse","keys"] as const)
    row("2 a page beside a screen that no longer fits is deleted whole: "+hand,"Details archived",async v => {
      await choose(v,"Page 3","Delete page",hand);
      await removal(v,deleted);
    });
  row("3 a screen that no longer fits is not moved: ⋯ of Details, Move down","Details archived",async v => {
    await choose(v,"Details","Move down",phone ? "touch" : "keys");
    await refusal(v);
  });
  row("3 no page is added beside a screen that no longer fits: + Page","Details archived",async v => {
    await addPage(v,phone ? "touch" : "mouse");
    await refusal(v);
  });
  design(width,"removed");
  design(width,"refused");
});
