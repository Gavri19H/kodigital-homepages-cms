// Screens fixture, list interception and menu measurements from dyn-t164-chips.
import { describe, it } from "vitest";
import { inFunnelMenu } from "./helpers/t133-funnel-menu";
import type { Locator, Page } from "playwright";
import { API, EDITOR, next, openStage, words, type Stage } from "./helpers/t39-stage";
import { judge, labels, picture, twice, type Finding, type Region } from "./helpers/cms-design";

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
type Ask = { list:List; at:number; status:number; body:string; delivered:boolean };
type Answer = "real" | "fail";
async function visit(width: number, answer: Answer = "real", custom = false) {
  const s = await openStage({runtimeAssets:true, seedOffers:false, hasTouch:width===390, usVisitor:true});
  const close = async () => { try { await s.close(); } finally { s.db.close(); } };
  try {
    const cover = await seed(s);
    // Settings only lists copies (id > 6). Same assignment as T223.
    let original = "Centered card";
    if (custom) {
      const source = s.db.prepare("SELECT public_id FROM leadgen_frame_templates WHERE id=1").get() as {public_id:string};
      const copy = await s.send("POST","/frame-template-records/"+source.public_id+"/duplicate",{});
      original = "Autumn collection";
      await s.send("PATCH","/frame-template-records/"+copy.public_id,{name:original});
      s.db.prepare("UPDATE leadgen_funnels SET frame_template_id=? WHERE public_id=?").run(copy.id,cover.funnel);
    }
    const p = await s.open(width, width===390 ? 844 : 900);
    p.setDefaultTimeout(5000);
    p.setDefaultNavigationTimeout(10000);
    const asks: Ask[] = [], net = {answer};
    await p.route(url => url.origin===EDITOR && (Object.values(lists) as string[]).includes(url.pathname), async route => {
      const req = route.request(), url = new URL(req.url());
      if (req.method()!=="GET") return route.fallback();
      const list: List = url.pathname===lists.themes ? "themes" : "templates";
      const one: Ask = {list, at:Date.now(), status:500, body:'{"items":[]}', delivered:false};
      asks.push(one);
      let headers: Record<string,string> = {"content-type":"application/json"};
      if (net.answer!=="fail") {
        const real = await s.ask(url.pathname+url.search,{method:"GET",headers:req.headers()});
        one.status = real.status; one.body = await real.text(); headers = Object.fromEntries(real.headers);
      }
      await route.fulfill({status:one.status, headers, body:one.body}).catch(() => {});
      one.delivered = true;
    });
    await p.goto(cover.url);
    await boardReady(p);
    return {s,p,width,cover,asks,net,original,close};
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
const rules = ["Funnel editor","One place","Words","Controls","Look","Minimal","Phone and computer"] as const;
type Rule = typeof rules[number];
// T133 menu rows carry the names. Measure both the text and its menu frame.
async function assignmentDesign(menu: Locator, funnel: string, expected: string[]): Promise<Finding[]> {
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
  if (funnel==="West" && JSON.stringify(names)!==JSON.stringify(expected)) say("Words","assignments after a save",names);
  return out;
}
async function measure(v: Visit, expected: string[], action: string) {
  const {p} = v, root = "[data-t447-west]";
  await col(p,"West").evaluate(e=>e.setAttribute("data-t447-west",""));
  const region: Region = {root,tabs,tabsAt,content:".lg-sc-name",fits:true};
  const findings = [...await judge(p,region),...twice(await labels(p,root))];
  await inFunnelMenu(col(p,"West"),async menu=>{
    await settle(p);
    await picture(p,"t447-"+action);
    findings.push(...await assignmentDesign(menu,"West",expected));
  });
  same(findings,[],action+" — open West menu, expected both assignments and approved board");
}
const usage = '[data-insp-control="theme-templates/templates/saved-templates"]';
describe("piece 1",()=>{
  for(const width of [390,1280]) {
    const hand = width===390 ? "touch" : "mouse";
    it("T447.3-8 S0:BOARD-LISTS-FAIL both lists recover on Screens "+width,async()=>{
      const v=await visit(width,"fail");
      try {
        const failed=()=>v.asks.filter(a=>a.delivered && a.status===500).map(a=>a.list);
        await until(v.p,"open Screens, expected both initial lists to fail",()=>failed().includes("themes") && failed().includes("templates"),failed);
        const before=await chips(v.p);
        v.net.answer="real";
        const ok=()=>v.asks.filter(a=>a.delivered && a.status===200).map(a=>a.list);
        // Don't re-open the menu while waiting. Opening a picker must not cause the recovery.
        await until(v.p,"Screens after both failures, expected automatic reads and "+NAMES.join(" / "),()=>ok().includes("themes") && ok().includes("templates"),async()=>({before,reads:ok(),now:await chips(v.p)}));
        await settle(v.p);
        await measure(v,NAMES,"lists");
      } finally {await v.close();}
    },60000);
    for (const settings of [false,true]) {
      const place=settings?"Settings binding":"Layout";
      it("T447.3-9 S0:TEMPLATE-RENAME-CHIPS "+place+" Rename then Screens "+width, async()=>{
        const v=await visit(width,"real",true), {p,original}=v;
        try {
          await named(p,["Warm autumn",original]);
          await toTemplates(v,hand);
          const name=settings?"Summer":"M".repeat(60);
          if(settings) {
            await press(visible(p,'[data-template-view="settings"]'),hand);
            // Builder CSS hides this legacy list. Exercise its binding as in
            // fbc-8b-19-bind-theme-b, without changing CSS or opening ?inspector.
            const row=p.locator(usage+" li").filter({hasText:original});
            await row.waitFor({state:"attached"});
            p.removeAllListeners("dialog"); p.once("dialog",d=>void d.accept(name));
            await row.locator("button").filter({hasText:/^Rename$/}).evaluate((el:any)=>el.click());
            await p.locator(usage+" li").filter({hasText:name}).waitFor({state:"attached"});
          } else {
            await press(pick(p),hand);
            await press(visible(p,'[aria-label="Template actions for '+original+'"]'),hand);
            const rename=p.getByRole("menuitem",{name:"Rename",exact:true}).or(p.getByRole("button",{name:"Rename",exact:true})).filter({visible:true});
            await press(rename.first(),hand);
            await visible(p,'input:not([type]),input[type="text"]').and(p.locator(":focus")).fill(name);
            await press(rename.last(),hand);
            await until(p,"Layout Rename expected stored name",()=>!!v.s.db.prepare("SELECT 1 FROM leadgen_frame_templates WHERE name=?").get(name),()=>original);
            if(!await saved(p).isVisible()) await press(pick(p),hand);
            await saved(p).getByText(name,{exact:true}).first().waitFor();
            await p.keyboard.press("Escape");
          }
          await toScreens(v,hand);
          const expected=["Warm autumn",name];
          same(await chips(p),expected,place+" Rename then immediately Screens › West");
          await measure(v,expected,settings?"settings":"longest");
          await p.reload(); await boardReady(p); await named(p,expected);
        } finally { await v.close(); }
      },60000);
    }
  }
});
