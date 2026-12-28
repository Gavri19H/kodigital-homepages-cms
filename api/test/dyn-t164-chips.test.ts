// T164: a funnel's chips on the Screens board name its theme and its template, before and after a save.
// One stage, one browser page and one board per trial. LISTS = the GETs of all themes and of all saved templates.
import { afterAll, beforeAll, describe, it } from "vitest";
import { inFunnelMenu } from "./helpers/t133-funnel-menu";
import type { Locator, Page } from "playwright";
import { API, EDITOR, button, next, openStage, seen, words, type Stage } from "./helpers/t39-stage";
import { breakIt, judge, labels, noteBreak, picture, twice, type Finding, type Region } from "./helpers/cms-design";

const header = ".lg-editor-head", tabsAt = ".lg-qtabs .lg-qgroup", board = '[data-insp-entry="fn-board"]';
const tabs = ["Screens", "Look", "Logic", "Data", "Launch"];
const names = ["Welcome", "Details", "Family budget", "Finish", "Extra"];
type Hand = "touch" | "mouse" | "keys";
const lists = {themes:API+"/themes", templates:API+"/frame-template-records"} as const;
type List = keyof typeof lists;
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
  const second = await s.send("POST", "/quotes/" + id + "/funnels", {funnel_name:"West"});
  const west = String(second.variants[0].public_id);
  await s.send("PUT", "/variants/" + west, {pages:[{slots:[fixed(3)]}]});
  const theme = await s.send("POST", "/themes", { name:"Warm autumn",
    roles:{brand_primary:"#3157AB", accent:"#DD6611", page_bg:"#FFFFFF", card:"#263543", text:"#242424", success:"#007733", error:"#AA3322"},
    typography:{headline_font:"Newsreader", body_font:"Inter", base_px:16}, controls:{field_height:"medium", button_size:"m", corners:"rounded"} });
  const funnel = s.db.prepare("SELECT f.public_id AS id FROM leadgen_funnels f JOIN leadgen_funnel_variants v ON v.funnel_id=f.id WHERE v.public_id=?").get(west) as {id:string};
  await s.send("PUT", "/funnels/" + funnel.id + "/theme", {theme_json:{theme_id:theme.item.id}});
  const given = s.db.prepare("SELECT t.name FROM leadgen_funnels f JOIN leadgen_frame_templates t ON t.id=f.frame_template_id WHERE f.public_id=?").get(funnel.id) as {name:string}|undefined;
  same(given?.name,"Centered card","set-up: West's template");
  return {east, west, funnel:funnel.id, url: EDITOR + "/admin/leadgen/quotes/" + id + "/edit"};
}

const plan = (s: Stage, variant: string) => {
  const rows = s.db.prepare(`SELECT p.id AS page, x.section_name AS name FROM leadgen_funnel_variants v JOIN leadgen_funnel_pages p ON p.variant_id=v.id
    LEFT JOIN leadgen_funnel_page_slots s ON s.page_id=p.id LEFT JOIN leadgen_funnel_variant_sections vs ON vs.slot_id=s.id AND vs.page_id=p.id
    LEFT JOIN leadgen_sections x ON x.id=vs.section_id WHERE v.public_id=? ORDER BY p.position, s.position`).all(variant) as {page:number; name:string|null}[];
  const out = new Map<number,string[]>();
  for (const r of rows) { if (!out.has(r.page)) out.set(r.page,[]); if (r.name) out.get(r.page)!.push(r.name); }
  return [...out.values()];
};
type Ask = { list:List; at:number; status:number; body:string; delivered:boolean };
type Answer = "real" | "fail" | "hold first templates";
async function visit(width: number, answer: Answer = "real", designBoard = false) {
  const s = await openStage({runtimeAssets:true, seedOffers:false, hasTouch:width===390, usVisitor:true});
  const close = async () => { try { await s.close(); } finally { s.db.close(); } };
  try {
    const cover = await seed(s);
    // T223 leaves an unassigned template blank. Only the second funnel is
    // seeded with the default. Give both columns a real name to measure.
    if (designBoard) {
      const result = s.db.prepare(`UPDATE leadgen_funnels SET frame_template_id =
        (SELECT frame_template_id FROM leadgen_funnels WHERE public_id = ?)
        WHERE id = (SELECT funnel_id FROM leadgen_funnel_variants WHERE public_id = ?)`).run(cover.funnel, cover.east);
      same(result.changes, 1, "set-up: East's template");
    }
    const p = await s.open(width, width===390 ? 844 : 900);
    p.setDefaultTimeout(5000);
    p.setDefaultNavigationTimeout(10000);
    const asks: Ask[] = [], saves: {status:number; delivered:boolean}[] = [], net = {answer}, traffic = {open:0, last:Date.now()};
    let release = () => {};
    const held = new Promise<void>(done => { release = done; });
    p.on("request", () => { traffic.open++; traffic.last = Date.now(); });
    for (const end of ["requestfinished","requestfailed"] as const) p.on(end as "requestfinished", () => { traffic.open--; traffic.last = Date.now(); });
    await p.route(url => url.origin===EDITOR && (Object.values(lists) as string[]).includes(url.pathname), async route => {
      const req = route.request(), url = new URL(req.url());
      if (req.method()!=="GET") return route.fallback();
      const list: List = url.pathname===lists.themes ? "themes" : "templates";
      const one: Ask = {list, at:Date.now(), status:500, body:'{"items":[]}', delivered:false};
      const wait = net.answer==="hold first templates" && list==="templates" && !asks.some(a => a.list==="templates");
      asks.push(one);
      let headers: Record<string,string> = {"content-type":"application/json"};
      if (net.answer!=="fail") {
        const real = await s.ask(url.pathname+url.search,{method:"GET",headers:req.headers()});
        one.status = real.status; one.body = await real.text(); headers = Object.fromEntries(real.headers);
      }
      if (wait) await held;
      await route.fulfill({status:one.status, headers, body:one.body}).catch(() => {});
      one.delivered = true;
    });
    await p.route(/\/variants\/[^/?]+(?:\?.*)?$/, async route => {
      const req = route.request(), url = new URL(req.url());
      if (req.method()!=="PUT" || url.origin!==EDITOR) return route.fallback();
      const one = {status:0, delivered:false};
      saves.push(one);
      const real = await s.ask(url.pathname+url.search,{method:"PUT", headers:req.headers(), body:req.postData()});
      one.status = real.status;
      await route.fulfill({status:real.status, headers:Object.fromEntries(real.headers), body:Buffer.from(await real.arrayBuffer())}).catch(() => {});
      one.delivered = true;
    });
    await p.goto(cover.url);
    await boardReady(p);
    return {s, p, width, cover, asks, saves, net, traffic, release, close:async () => { release(); await close(); }};
  } catch (e) { await close(); throw e; }
}
type Visit = Awaited<ReturnType<typeof visit>>;
async function until(p: Page, what: string, ok: () => Promise<boolean> | boolean, got: () => unknown, ms = 6000) {
  const end = Date.now()+ms;
  while (!await ok()) { check(Date.now()<end,what,await got()); await p.waitForTimeout(25); }
}
async function press(at: Locator, hand: Hand) {
  if (hand==="touch") await at.tap();
  else if (hand==="mouse") await at.click();
  else { await at.focus(); await at.page().keyboard.press("Enter"); }
}
const assignments = ".lg-menu-name:visible";
const chips = (p: Page, funnel = "West") => inFunnelMenu(col(p,funnel), async menu =>
  (await menu.locator(assignments).allInnerTexts()).map(x => x.trim()));
const NAMES = ["Warm autumn","Centered card"];
const named = (p: Page, want: string[]) =>
  until(p,"set-up: at opening West's chips say "+want.join(" and "),async () => JSON.stringify(await chips(p))===JSON.stringify(want),() => chips(p));
const main = (p: Page, name: string) => visible(p,tabsAt).filter({hasText:new RegExp("^\\s*"+name+"\\s*$")});
const look = (p: Page, name: string) => visible(p,'[role="tab"][data-tab]').filter({hasText:new RegExp("^\\s*"+name+"\\s*$")});
const pick = (p: Page) => visible(p,"[data-tpl-pick] > summary");
const saved = (p: Page) => p.getByRole("dialog",{name:"Saved templates"}).filter({visible:true});
const layout = (p: Page) => visible(p,'[data-template-view="layout"]');
async function toTemplates(v: Visit, hand: Hand) {
  await press(main(v.p,"Look"),hand);
  await press(look(v.p,"Templates"),hand);
  await layout(v.p).waitFor();
}
/** Back on the board without a reload; what stands there is read by the caller at once. */
async function toScreens(v: Visit, hand: Hand) {
  await press(main(v.p,"Screens"),hand);
  await col(v.p,"West").waitFor();
  await settle(v.p);
}
const entry = (p: Page, name: string) => saved(p).getByText(name,{exact:true}).filter({visible:true});
async function openMenu(v: Visit, hand: Hand) {
  const {p} = v;
  await pick(p).waitFor();
  await press(pick(p),hand);
  await saved(p).waitFor();
  // With the first answer still held the list has nothing yet: Layout asks for it again, as in row 1.
  if (!await entry(p,"Centered card").first().waitFor({timeout:2500}).then(() => true,() => false)) {
    await press(layout(p),hand);
    await until(p,"set-up: the saved list is asked for again",() => v.asks.some(a => a.list==="templates" && a.delivered),() => v.asks.map(a => [a.list,a.status,a.delivered]));
    if (!await saved(p).isVisible()) await press(pick(p),hand);
    await entry(p,"Centered card").first().waitFor();
  }
}
const dots = (p: Page) => visible(p,'[aria-label="Template actions for Centered card"]');
const renameItem = (p: Page) => p.getByRole("menuitem",{name:"Rename",exact:true}).or(p.getByRole("button",{name:"Rename",exact:true})).filter({visible:true});
const nameBox = (p: Page) => visible(p,'input:not([type]),input[type="text"]').and(p.locator(":focus"));
async function openForm(v: Visit, hand: Hand) {
  await press(renameItem(v.p).first(),hand);
  await nameBox(v.p).waitFor();
}
/** RENAME: Look, Templates, the list with Centered card, its ⋯, Rename, type Summer, Rename; the list says Summer. */
async function rename(v: Visit, hand: Hand) {
  const {p} = v;
  await toTemplates(v,hand);
  await openMenu(v,hand);
  await press(dots(p),hand);
  await openForm(v,hand);
  await p.keyboard.press("Control+A");
  await p.keyboard.type("Summer");
  await press(renameItem(p).last(),hand);
  await until(p,"set-up: Summer is stored",() => !!v.s.db.prepare("SELECT 1 FROM leadgen_frame_templates WHERE id=1 AND name='Summer'").get(),() => seen(p));
  if (!await saved(p).isVisible()) await press(pick(p),hand);
  await entry(p,"Summer").first().waitFor();
  await p.keyboard.press("Escape");
}
const START = [["Details"],["Family budget"]], AFTER = [...START,[]];
const drawn = (p: Page, name: string): Promise<string[][]> => pages(col(p,name)).evaluateAll((cards:any[]) => cards.map(c =>
  [...c.querySelectorAll("[data-sec-chip]")].filter(e => e.checkVisibility()).map(e => e.querySelector(".lg-sc-name")?.innerText.trim())));
/** East's + Page: stored, and the board has drawn itself again. Gives the LISTS asked for since the press (none may come). */
async function addPage(v: Visit, hand: Hand) {
  const {p} = v, asked = v.asks.length, n = v.saves.length;
  same(plan(v.s,v.cover.east),START,"set-up: East before + Page");
  await press(visible(col(p,"East"),"[data-add-page]"),hand);
  await until(p,"set-up: + Page is answered",() => !!v.saves[n]?.delivered,() => v.saves);
  same(v.saves.slice(n).map(x => x.status),[200],"set-up: one stored save");
  same(plan(v.s,v.cover.east),AFTER,"set-up: East stored after + Page");
  await until(p,"set-up: the board is drawn again",async () => JSON.stringify(await drawn(p,"East").catch(() => []))===JSON.stringify(AFTER),() => drawn(p,"East"));
  // The redraw may ask for the page once more: go on when nothing was asked or answered for 600 ms (at most 4 s).
  for (const end = Date.now()+4000; Date.now()<end && (v.traffic.open>0 || Date.now()-v.traffic.last<600);) await p.waitForTimeout(50);
  await settle(p);
  return {asked:v.asks.slice(asked).map(a => a.list)};
}
/** Every departure is named at once, so a red row shows all that was seen and not only its first line. */
function book() {
  const wrong: string[] = [];
  return {
    is(what: string, got: unknown, want: unknown) {
      if (JSON.stringify(got)!==JSON.stringify(want)) wrong.push(what+" expected "+JSON.stringify(want)+" saw "+JSON.stringify(got));
    },
    end() { check(!wrong.length,wrong.join(" ; "),wrong.length); },
  };
}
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

type Screen = "screens-pages" | "screens-funnel" | "screens-first";
const sub: Record<Screen,string> = {"screens-pages":"Pages","screens-funnel":"Funnel","screens-first":"First page"};
const rules = ["Funnel editor","One place","Words","Controls","Look","Minimal","Phone and computer"] as const;
type Rule = typeof rules[number];
const headActions = [["Back",/back|funnels|quotes|‹/i],["Preview",/preview|▶/i],["Publish",/^publish$/i],["Save",/^save$/i]] as const;
const region: Region = {root:"[data-t164-east]",tabs,tabsAt,fits:true,content:".lg-sc-name"};
const west = "[data-t164-west]", shared = "[data-t164-shared]";
const roots = (screen: Screen) => screen==="screens-first" ? [region.root,west,shared] : [region.root,west];

// T133 menu rows carry the names. Measure both the text and its menu frame.
async function assignmentDesign(menu: Locator, funnel: string): Promise<Finding[]> {
  const out: Finding[] = [];
  const say = (rule: Rule, what: string, got: unknown) => out.push({rule,says:funnel+" "+what+" — saw "+JSON.stringify(got)});
  const all = await menu.locator(assignments).evaluateAll((els:any[]) => els.map(e => {
    const w=globalThis as any, s=w.getComputedStyle(e), b=e.getBoundingClientRect(), r=w.document.createRange();
    const item=e.closest("[data-menu-action]"), frame=e.closest("[data-board-menu]"), m=w.getComputedStyle(frame);
    r.selectNodeContents(e);
    return {text:e.innerText.trim(), action:item.dataset.menuAction, size:s.fontSize, weight:s.fontWeight,
      ground:m.backgroundColor, line:["Top","Right","Bottom","Left"].map(k => [m["border"+k+"Width"],m["border"+k+"Style"],m["border"+k+"Color"]].join(" ")),
      round:m.borderTopLeftRadius, height:b.height, y:b.top, bottom:b.bottom, right:b.right,
      edge:item.getBoundingClientRect().right, cut:e.scrollWidth>e.clientWidth+1,
      lines:new Set([...r.getClientRects()].map((x:any) => Math.round(x.top))).size};
  }));
  const names=all.map(c=>c.text);
  out.push(...twice(names));
  if (all.map(c=>c.action).join()!=="theme,template") say("Minimal","theme and template once in order",all);
  for (const c of all) {
    if (c.size!=="10.5px") say("Look","10.5 px letters",c);
    if (c.weight!=="400") say("Look","weight 400",c);
    if (c.ground!=="rgb(255, 255, 255)") say("Look","white menu",c);
    if (c.line.some(l=>l!=="1px solid rgb(214, 221, 232)")) say("Look","thin menu line",c);
    if (Math.abs(c.height-17)>0.5) say("Look","17 px high",c);
    if (c.round!=="8px") say("Look","menu radius",c);
    if (c.lines!==1 || c.cut || c.right>c.edge) say("Phone and computer","whole on one line inside its row",c);
  }
  if (all.length===2 && (Math.abs(all[0]!.right-all[1]!.right)>1 || Math.abs(all[1]!.y-all[0]!.bottom-8)>0.5))
    say("Phone and computer","right aligned in successive rows with 8 px between",all);
  if (funnel==="East" && JSON.stringify(names)!==JSON.stringify(["Default theme","Centered card"])) say("Words","assignments after a save",names);
  if (funnel==="West" && JSON.stringify(names)!==JSON.stringify(NAMES)) say("Words","assignments after a save",names);
  return out;
}
async function onePlace(p: Page, screen: Screen) {
  const problems: Finding[] = [];
  for (const root of roots(screen)) {
    problems.push(...twice(await labels(p,root)));
    for (const css of ["[data-add-page]","[data-funnel-name]","[data-page-card] .lg-page-num","[data-sec-chip] .lg-sc-name"])
      problems.push(...twice(await visible(visible(p,root),css).allInnerTexts()));
  }
  return problems;
}
async function specifics(v: Visit, screen: Screen): Promise<Finding[]> {
  const {p} = v, out: Finding[] = [], head = visible(p,header), row = [];
  const say = (rule: Rule, what: string, got: unknown) => out.push({rule, says:what+" — saw "+JSON.stringify(got)});
  for (const [name,match] of headActions) {
    const action = button(head,match);
    if (!await action.isVisible()) say("Funnel editor",name+" missing",await seen(head));
    else row.push(await action.boundingBox());
  }
  const mid = row.flatMap(b => b ? [b.y+b.height/2] : []);
  if (Math.max(...mid)-Math.min(...mid)>2) say("Phone and computer","top actions on different lines",row);
  if (await subTab(p,sub[screen]).getAttribute("aria-selected")!=="true") say("Funnel editor",sub[screen]+" not selected",await seen(p));
  const mark = await dot(p);
  if (!mark.title || mark.dots.length) say("Look","Cover and no unsaved dot after a stored save",mark);
  for (const funnel of ["East","West"]) {
    if (await visible(col(p,funnel),"[data-add-page]").count()!==1) say("Minimal","one + Page at "+funnel,await seen(col(p,funnel)));
    out.push(...await inFunnelMenu(col(p,funnel),menu=>assignmentDesign(menu,funnel)));
  }
  if (screen==="screens-first" && !(await seen(visible(p,shared))).includes("Welcome")) say("Minimal","the shared page's screen",await seen(p));
  const lines = await reds(p);
  if (lines.length) say("Words","no red message after a stored save",lines);
  const east = await drawn(p,"East");
  if (JSON.stringify(east)!==JSON.stringify(AFTER)) say("Words","East after + Page",east);
  return out;
}
const faults = {
  Words:["a four word label","<label>Four words on label</label>"],
  Look:["pink text","<div style='color:rgb(255, 0, 175)!important'>Wrong ink</div>"],
  Controls:["a range slider","<input type='range'>"],
  Minimal:["an action below the window","<div style='position:fixed!important;top:110vh!important'>Hidden action</div>"],
  "Phone and computer":["cut off words","<div style='width:8px!important;white-space:nowrap!important;overflow:hidden!important;text-overflow:clip!important'>Clipped words</div>"],
} as const;
const plant = (html: string) => `{ const x=document.createElement("div"); x.id="t164-fault"; x.innerHTML=${JSON.stringify(html)};
  x.style.setProperty("display","block","important"); document.querySelector(${JSON.stringify(region.root)}).append(x); }`;
const unplant = 'document.querySelector("#t164-fault").remove()';
/** The first visible element of `css` (whose words fit `text`), as an expression in the page. */
const first = (css: string, text = "") => `[...document.querySelectorAll(${JSON.stringify(css)})].find(e => e.checkVisibility() && new RegExp(${JSON.stringify(text)},"i").test(e.innerText))`;
type Break = readonly [what:string, put:string, undo:string];
/** Changes one painted element itself, inline and important. */
const styled = (what: string, find: string, css: string): Break => [what,
  `{ const e=${find}; e.dataset.t164Old=e.style.cssText; e.style.cssText+=${JSON.stringify(";transition:none!important;"+css)}; }`,
  `{ const e=document.querySelector("[data-t164-old]"); e.style.cssText=e.dataset.t164Old; delete e.dataset.t164Old; }`];
const menuFrame = first("[data-board-menu=funnel]");
const chip = first("[data-board-menu=funnel] .lg-menu-name");
const breaks = (screen: Screen): Record<Rule,Break[]> => ({
  "Funnel editor":[styled("hid Save",first(header+" button","^\\s*Save\\s*$"),"display:none!important"),
    ["nothing picked in the second row",`{ const e=${first(board+` [data-insp-tab-btn="${sub[screen]}"]`)}; e.setAttribute("aria-selected","false"); e.dataset.t164Sel=""; }`,
      `{ const e=document.querySelector("[data-t164-sel]"); e.setAttribute("aria-selected","true"); delete e.dataset.t164Sel; }`]],
  "One place":[["a doubled chip",`{ const e=${chip}, c=e.cloneNode(true); c.dataset.t164Copy=""; e.after(c); }`,'document.querySelector("[data-t164-copy]").remove()'],
    ["a doubled page number",`{ const e=${first(region.root+" [data-page-card] .lg-page-num")}, c=e.cloneNode(true); c.dataset.t164Copy=""; e.after(c); }`,'document.querySelector("[data-t164-copy]").remove()']],
  Words:[["a chip without its name",`{ const e=${chip}; e.dataset.t164Text=e.textContent; e.textContent="Choose one"; }`,
      `{ const e=document.querySelector("[data-t164-text]"); e.textContent=e.dataset.t164Text; delete e.dataset.t164Text; }`],
    ["a red message after a stored save",plant("<div style='color:rgb(192,57,43)!important'>Not saved.</div>"),unplant],
    styled("a page not drawn",first(region.root+" [data-page-card]"),"display:none!important")],
  Controls:[],
  Look:[styled("a chip with 13 px letters",chip,"font-size:13px!important;height:22px!important;box-sizing:border-box!important"),
    styled("a bold assignment",chip,"font-weight:600!important"), styled("a pink menu",menuFrame,"background:rgb(255,0,175)!important"),
    styled("a menu without a line",menuFrame,"border-color:transparent!important"),
    styled("a chip 30 px high",chip,"height:30px!important;box-sizing:border-box!important"), styled("a square menu",menuFrame,"border-radius:3px!important"),
    ["an orange dot in the bar",`{ const x=document.createElement("i"); x.className="studio-unsaved"; x.id="t164-dot";
      x.style.cssText="display:block!important;width:6px!important;height:6px!important;background:rgb(196,122,0)!important"; ${first(header)}.append(x); }`,'document.querySelector("#t164-dot").remove()']],
  Minimal:[styled("no + Page",first(region.root+" [data-add-page]"),"display:none!important"), styled("a missing chip",chip,"display:none!important"),
    ...(screen==="screens-first" ? [styled("no shared screen",first(shared+" .lg-sc-name","Welcome"),"display:none!important")] : [])],
  "Phone and computer":[styled("Save on another line",first(header+" button","^\\s*Save\\s*$"),"position:relative!important;top:30px!important"),
    styled("a cut chip",chip,"width:30px!important;min-width:0!important;overflow:hidden!important;white-space:nowrap!important;display:inline-block!important"),
    ["a chip on two lines",`{ const e=${chip}; e.dataset.t164Text=e.textContent; e.innerHTML="Two<br>lines"; }`,
      `{ const e=document.querySelector("[data-t164-text]"); e.textContent=e.dataset.t164Text; delete e.dataset.t164Text; }`],
    styled("a displaced assignment",chip,"position:relative!important;top:12px!important")],
});
async function prove(v: Visit, screen: Screen, rule: Rule, where: string) {
  const {p} = v;
  if (rule==="Funnel editor") {
    const [,put,undo] = styled("",first(tabsAt),"display:none!important");
    check(await breakIt(p,region,rule,where+" hid first tab",put,undo),where+" missed missing tab",tabs);
  } else if (rule!=="One place") {
    const [what,html] = faults[rule];
    check(await breakIt(p,region,rule,where+" "+what,plant(html),unplant),where+" missed "+what,html);
  }
  const measure = async () => [...await onePlace(p,screen),...await specifics(v,screen)];
  const prior = await measure();
  for (const [what,put,undo] of breaks(screen)[rule]) {
    const proveOne = async (menu?: Locator) => {
      await p.evaluate(put);
      try {
        await settle(p);
        const seen = menu ? await assignmentDesign(menu,"West") : await measure();
        const red = seen.find(f => f.rule===rule && !prior.some(x => x.says===f.says));
        check(red,where+" missed "+what,prior);
        noteBreak(rule,where+" "+what,red.says);
      } finally { await p.evaluate(undo); }
    };
    if (put.includes("data-board-menu")) await inFunnelMenu(col(p,"West"),proveOne);
    else await proveOne();
  }
  await settle(p);
  same((await measure()).map(f => f.says),prior.map(f => f.says),where+" as before once the faults are out");
}
/** One board per width, after East's + Page; its three screens are judged one after the other. Nothing is typed here. */
function design(width: number) {
  describe("design", () => {
    let v: Visit;
    const hand: Hand = width===390 ? "touch" : "mouse";
    beforeAll(async () => {
      v = await visit(width, "real", true);
      await named(v.p,NAMES);
      await addPage(v,hand);
      await v.p.mouse.move(0,0);
    },40000);
    afterAll(async () => { await v?.close(); });
    for (const screen of ["screens-pages","screens-funnel","screens-first"] as const) {
      const where = screen+" "+width;
      describe(screen, () => {
        const findings: Finding[] = [];
        beforeAll(async () => {
          const {p} = v;
          await show(p,sub[screen]);
          await p.evaluate(`{ scrollTo(0,0); for (const n of ["east","west","shared"]) document.querySelectorAll("[data-t164-"+n+"]").forEach(e => e.removeAttribute("data-t164-"+n)); }`);
          await col(p,"East").evaluate((e:any) => e.setAttribute("data-t164-east",""));
          await col(p,"West").evaluate((e:any) => e.setAttribute("data-t164-west",""));
          await visible(p,board).getByText("Shared first page",{exact:true}).filter({visible:true}).first().evaluate((e:any) => {
            while (!e.querySelector("[data-page-card],.lg-page-num")) e = e.parentElement;
            e.setAttribute("data-t164-shared","");
          });
          await settle(p);
          await picture(p,screen).catch(e => findings.push({rule:"Look",says:String(e)}));
          findings.push(...await judge(p,region),...await onePlace(p,screen),...await specifics(v,screen));
          for (const root of roots(screen).slice(1)) findings.push(...await judge(p,{root,content:".lg-sc-name",fits:true}));
        },20000);
        for (const rule of rules) it("Design "+rule+" "+where, async () => {
          await prove(v,screen,rule,where);
          const red = findings.filter(f => f.rule===rule || f.rule==="Clear");
          check(!red.length,rule+" "+where,red);
        },20000);
      });
    }
    // Screens the page calls "used": one picture each, no measure and no break.
    it("pictures of the used screens "+width, async () => {
      const {p} = v, shot = async (name: string) => { await settle(p); await picture(p,name); };
      await show(p,"Pages");
      await shot("top-screens");
      await press(main(p,"Look"),hand);
      await look(p,"Themes").waitFor();
      await p.waitForLoadState("networkidle",{timeout:1500}).catch(() => {});
      await shot("themes");
      await shot("top-look");
      await press(look(p,"Templates"),hand);
      await layout(p).waitFor();
      await p.waitForLoadState("networkidle",{timeout:1500}).catch(() => {});
      await shot("tpl-desk");
      await openMenu(v,hand);
      await shot("tpl-saved");
      await press(dots(p),hand);
      await renameItem(p).first().waitFor();
      await shot("tpl-menu");
      await openForm(v,hand);
      await shot("tpl-new");
    },40000);
  });
}
const RULE = "(S0:BOARD-TEMPLATE-NAME: the chip names the template before and after a save)";
for (const width of [390,1280]) describe(width+"px", () => {
  function row(name: string, answer: Answer, run: (v: Visit) => Promise<void>) {
    it("T164.1 row "+name, async () => {
      const v = await visit(width,answer);
      try {
        same(await drawn(v.p,"East"),START,"set-up: East drawn at the start");
        await run(v);
      } catch (e) {
        throw new Error(String(e)+" — "+JSON.stringify({lists:v.asks.map(a => [a.list,a.status,a.delivered]),chips:await chips(v.p).catch(String),board:(await seen(v.p).catch(String)).slice(0,500)}));
      } finally { await v.close(); }
    },60000);
  }
  for (const hand of (width===390 ? ["touch"] : ["mouse","keys"]) as Hand[]) {
    row("1 the chips say Warm autumn and Centered card on Pages, Funnel and First page after + Page "+RULE+": "+hand,"real",async v => {
      const {p} = v, b = book();
      await named(p,NAMES);
      const {asked} = await addPage(v,hand);
      b.is("LISTS asked for after the save",asked,[]);
      for (const name of ["Pages","Funnel","First page"]) {
        await press(subTab(p,name),hand);
        await settle(p);
        same(await subTab(p,name).getAttribute("aria-selected"),"true","set-up: "+name+" is selected");
        b.is(name+" after the save: CHIPS",await chips(p),NAMES);
      }
      b.end();
    });
    row("1, fresh trial: both lists fail in Look and the chips keep their names, also after + Page "+RULE+": "+hand,"real",async v => {
      const {p} = v, b = book();
      await named(p,NAMES);
      await until(p,"set-up: the first lists are in",() => v.asks.every(a => a.delivered),() => v.asks.length);
      const from = v.asks.length, failed = () => v.asks.slice(from).filter(a => a.delivered && a.status===500).map(a => a.list);
      v.net.answer = "fail";
      await toTemplates(v,hand);
      await press(layout(p),hand);
      await until(p,"set-up: both LISTS failed",() => failed().includes("themes") && failed().includes("templates"),failed);
      await p.waitForTimeout(300);
      await toScreens(v,hand);
      b.is("back on Screens after failed LISTS: CHIPS",await chips(p),NAMES);
      const {asked} = await addPage(v,hand);
      b.is("LISTS asked for after the save",asked,[]);
      b.is("after failed LISTS and the save: CHIPS",await chips(p),NAMES);
      b.end();
    });
    row("2 a renamed template: the second chip says Summer at once, after + Page and after a reload "+RULE+": "+hand,"real",async v => {
      const {p} = v, b = book();
      await named(p,NAMES);
      await rename(v,hand);
      await toScreens(v,hand);
      b.is("at once on Screens: second chip",(await chips(p))[1],"Summer");
      const {asked} = await addPage(v,hand);
      b.is("LISTS asked for after the save",asked,[]);
      b.is("after the save: second chip",(await chips(p))[1],"Summer");
      const before = v.asks.length;
      await p.reload({waitUntil:"load"});
      await boardReady(p);
      await until(p,"set-up: the lists after the reload",() => v.asks.length>before && v.asks.every(a => a.delivered),() => v.asks.length);
      await p.waitForTimeout(300);
      b.is("after the reload: second chip",(await chips(p))[1],"Summer");
      b.end();
    });
    row("3 an old answer that comes late does not bring the old name back (S0): "+hand,"hold first templates",async v => {
      const {p} = v, b = book(), old = () => v.asks.find(a => a.list==="templates");
      await until(p,"set-up: the first GET of the saved templates is held",() => !!old()?.body.includes("Centered card"),() => v.asks.length);
      await rename(v,hand);
      check(!old()!.delivered && !old()!.body.includes("Summer"),"set-up: the held answer has the old name",old());
      await toScreens(v,hand);
      b.is("before the old answer: second chip",(await chips(p))[1],"Summer");
      v.release();
      await until(p,"set-up: the old answer is in",() => old()!.delivered,() => old()!.status);
      await p.waitForTimeout(1000);
      await settle(p);
      b.is("a second after the old answer: second chip",(await chips(p))[1],"Summer");
      b.end();
    });
  }
  design(width);
});
