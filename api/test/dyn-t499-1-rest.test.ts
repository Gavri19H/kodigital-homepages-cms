import { describe, it } from "vitest";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page } from "playwright";
import { mintPublicId } from "../src/leadgen/ids";
import { judge, noteBreak, picture } from "./helpers/cms-design";
import { byName, check, gone, line, openTab, otherWindow, pressAndHear, settle, stands, toTop } from "./helpers/dyn-t499-pieces";
import { bar, fit, measure, normalTabs, repeatSpacingOnReload, step, swipe, tabRow, tabs, walk, widen } from "./helpers/dyn-t499-tabs";
import { inspectors, longName, plants, prove, screens, settings, siteName, siteRegion, siteWrite, stage,
  standalone, survey, tabNames, lateSave, siteRetry, siteSaves } from "./helpers/dyn-t456-b";
import { list, longName as offerName, storedOffersDesign, visible, type Trial } from "./helpers/dyn-t456-a";
import { url } from "./helpers/dyn-t233-pick";
import { TOOLS } from "./helpers/dyn-t290";

// T456 assigns its own fallback when the test runner supplies no picture directory.
if (!process.env.DESIGN_PICS || ["undefined","test-results/t456-2","../.try/t6/out","../.try/a1/out"].includes(process.env.DESIGN_PICS))
  process.env.DESIGN_PICS = existsSync("../.try/t4") ? "../.try/t4/out" : "test-results/t499-1";

function proof(file:string) {
  const path = join(process.env.DESIGN_PICS!,file);
  check(existsSync(path),"missing design evidence",path);
}

const N = JSON.stringify;
type Site = Awaited<ReturnType<typeof settings>>;
const failed = "Not saved. Try again.", lost = "Save not confirmed. Try again.";
const clear = (p: Page) => visible(p, "#clear-site-cache");
const success = (p: Page) => line(p, "Saved.");
const timeout = 90000;

const save = (p: Page) => visible(p, "[data-action=save-settings]");
const error = (p: Page) => visible(p, "#settings-form-error");
const leads = '[data-offer-kind="lead"]';
async function site(width: number, run: (v: Site) => Promise<void>) {
  const s = await stage();
  try {
    s.site("east");
    s.db.prepare("UPDATE sites SET name=? WHERE id='east'").run(longName);
    await run(await settings(s, width));
  } finally { await s.close(); }
}

async function reload(p: Page) {
  await p.reload();
  await settle(p);
}

async function saveName({ p, a }: Site) {
  await siteName(p).fill(longName);
  const msg = await pressAndHear(p,save(p),siteWrite,success(p));
  check(!msg && a.asked.length === 1 && a.asked[0]?.status === 200,"save longest name",{msg, writes:a.asked});
  await reload(p);
  check(await siteName(p).inputValue() === longName, "stored site name", await siteName(p).inputValue());
}

async function startTabs({p,a}: Site, state: string) {
  await openTab(p,tabs,"General");
  if (state==="Logo") await openTab(p,tabs,"Logo");
  if (state==="refused") {
    await visible(p,"#setting-tagline").fill("Winter");
    a.way = "refused";
    const msg = await pressAndHear(p,save(p),siteWrite,line(p,failed));
    check(!msg && await siteName(p).inputValue()===longName,"refused with long name",{msg,writes:a.asked});
  }
  await toTop(bar(p));
}

// Settings normally renders General first. Change only the initial selection in
// the server response, before the page script or any browser focus can reveal it.
async function openAdvanced({p,s}: Site, css: string) {
  const url = new URL(p.url());
  const response = await s.ask(url.pathname+url.search,{method:"GET"});
  check(response.ok,"Settings document",response.status);
  const body = (await response.text())
    .replace("</head>",'<style data-wider>'+css+"</style></head>")
    .replace(/<button [^>]*data-tab="(general|advanced)"[^>]*>/g,(tag,key)=>{
      const picked = key==="advanced";
      return tag.replace(/class="settings-tab( active)?"/,picked ? 'class="settings-tab active"' : 'class="settings-tab"')
        .replace(/aria-selected="(true|false)"/,'aria-selected="'+picked+'"');
    })
    .replace('data-tabpanel="general">','data-tabpanel="general" hidden>')
    .replace('data-tabpanel="advanced" hidden>','data-tabpanel="advanced">');
  await p.route(p.url(),route=>route.fulfill({contentType:"text/html",body}),{times:1});
  await reload(p);
}

const colours = [
  { name:"Primary", key:"tw-brand", initial:"#1ba8c8", pick:"#176f86" },
  { name:"Accent", key:"tw-accent", initial:"#f0a830", pick:"#bc512e" },
  { name:"Background", key:"tw-bg", initial:"#ffffff", pick:"#edf4f8" },
  { name:"Text", key:"tw-text", initial:"#2a2f38", pick:"#19364d" },
] as const;
type Colour = typeof colours[number];
const group = (p: Page, c: Colour) => visible(p,'[data-setting-key="'+c.key+'"]');
const opener = "summary, button, [role=button], [aria-haspopup], select";
async function menuButton(row: Locator) {
  const marked = visible(row,"summary,button[aria-expanded],[aria-haspopup],button[popovertarget]");
  return await marked.count() ? marked.first() : visible(row,opener).first();
}
const hexField = 'input:is([type=text],:not([type]))';
const menus = "[data-colour-menu], [data-color-menu], [role=menu], [role=listbox], .lg-pick-menu, [role=dialog], [popover]:popover-open";

async function colourBox(p: Page,c: Colour,value: string) {
  const row = group(p,c);
  const data = await row.evaluateAll((es:any[])=>es.map(e=>{
    const win = e.ownerDocument.defaultView;
    const drawn = (x:any)=>x.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && x.getBoundingClientRect().width > 1;
    const labels = [...e.querySelectorAll("label,.form-label,legend")].filter(l=>{
      const r = l.ownerDocument.createRange();
      r.selectNodeContents(l);
      return r.getBoundingClientRect().width && win.getComputedStyle(l).visibility==="visible";
    }).map(l=>l.innerText.trim());
    const samples: string[] = [], values: string[] = [];
    for (const el of e.querySelectorAll(".lg-pick-box .lg-pick-dot, .lg-pick-box .lg-pick-says")) {
      if (!drawn(el)) continue;
      const r = el.getBoundingClientRect();
      if (el.matches(".lg-pick-says")) values.push(el.innerText.trim().toLowerCase());
      else if (r.width>=8 && r.width<=36 && r.height>=8 && r.height<=36) {
        const rgb = win.getComputedStyle(el).backgroundColor.match(/^rgb\((\d+), (\d+), (\d+)\)$/);
        if (rgb) samples.push("#"+rgb.slice(1).map((s:string)=>Number(s).toString(16).padStart(2,"0")).join(""));
      }
    }
    return {labels,samples,values:values.filter(Boolean),text:e.innerText};
  }));
  const d = data[0];
  const name = new RegExp("^"+c.name+"(?: colou?r)?$","i");
  const bad = [];
  if (data.length!==1 || !d?.labels.some((s:string)=>name.test(s))) bad.push("name");
  if (N(d?.samples)!==N([value])) bad.push("swatch "+value);
  if (N(d?.values)!==N([value])) bad.push("visible value "+value);
  if (await visible(row,"summary.lg-pick-box").count()!==1) bad.push("shared colour menu");
  return bad.map(issue=>c.name+" missing "+issue+" "+N(data));
}

async function colourFaults(p: Page,c: Colour) {
  const row = group(p,c), button = await menuButton(row);
  const read = () => colourBox(p,c,c.initial);
  const before = await read();
  check(!before.length,c.name+" before planting",before);
  await prove(p,row,"Side panel",c.name+" control missing",{display:"none"},read);
  const faults = [
    ["swatch",visible(button,".lg-pick-dot")],
    ["visible value",visible(button,".lg-pick-says")],
    ["shared colour menu",button],
  ] as const;
  for (const [issue,target] of faults) {
    check(await target.count()===1,c.name+" one "+issue,await row.innerHTML());
    await prove(p,target,"Controls",c.name+" "+issue+" removed",{display:"none"},
      async ()=>(await read()).filter(f=>f.startsWith(c.name+" missing "+issue+" ")));
  }
  await button.click();
  await settle(p);
  const menu = visible(row,menus);
  const choices = () => openChoices(menu,c);
  const issues = await choices();
  check(!issues.length,c.name+" open menu before planting",issues);
  await prove(p,menu,"Controls",c.name+" open menu removed",{display:"none"},choices);
  await button.focus();
  await p.keyboard.press("Escape");
  await closedColour(p,c,button);
}

async function closedColour(p: Page,c: Colour,button: Locator) {
  await settle(p);
  const open = await visible(p,menus).allInnerTexts();
  const focus = await button.evaluate((e:any)=>e===e.ownerDocument.activeElement ? "" : e.ownerDocument.activeElement?.outerHTML.slice(0,250) ?? "none");
  check(!open.length && !focus,c.name+" menu closed with focus on the colour box",{open,focus});
}

async function cancelColour(p: Page,c: Colour,button: Locator,menu: Locator,value: string) {
  await p.keyboard.press("Tab");
  await settle(p);
  check(await menu.count()===1,c.name+" menu still open before Escape",await group(p,c).allInnerTexts());
  await p.keyboard.press("Escape");
  await closedColour(p,c,button);
  return colourBox(p,c,value);
}

async function openChoices(menu: Locator,c: Colour) {
  const contents = await menu.allInnerTexts();
  const inputs = await visible(menu,"input[type=color]").count();
  return contents.length===1 && inputs===1 ? [] : [c.name+" open colour choices "+N({contents,inputs})];
}

async function colourMenu(p: Page,c: Colour,width: number) {
  const row = group(p,c);
  const button = await menuButton(row);
  if (!await button.count()) return [c.name+" has no menu: "+N(await row.allInnerTexts())];
  if (await button.evaluate((e:any)=>e.matches("select"))) {
    // The CMS also uses a native list with a colour spot in its left edge (T127).
    const chosen = await button.inputValue();
    const choices = await button.evaluate((e:any)=>[...e.options].filter(o=>!o.disabled && o.text.trim()).map(o=>String(o.value)));
    const next = choices.find(v=>v!==chosen);
    if (next===undefined) return [c.name+" has no other choices "+N(choices)];
    await button.selectOption(next);
    await settle(p);
    const changed = await button.inputValue();
    await button.selectOption(chosen);
    await settle(p);
    return changed===next ? [] : [c.name+" menu did not select "+N({next,changed})];
  }
  await button.click();
  await settle(p);
  const menu = visible(row,menus);
  const bad = await openChoices(menu,c);
  if (!bad.length) {
    await picture(p,"t499-"+c.name+"-open");
    bad.push(...await words(p,"site"));
    await menu.evaluate((e:any)=>e.setAttribute("data-t499-menu",""));
    const issues = await judge(p,{root:"[data-t499-menu]",menu:true});
    await menu.evaluate((e:any)=>e.removeAttribute("data-t499-menu"));
    bad.push(...issues.map(f=>"Design "+f.rule+" "+c.name+" menu "+width+" "+f.says));
  }
  bad.push(...await cancelColour(p,c,button,menu,c.initial));
  return bad;
}

async function pick(p: Page,c: Colour,value: string) {
  const row = group(p,c);
  const button = await menuButton(row);
  check(await button.count(), c.name+" colour picker",await row.allInnerTexts());
  await button.click();
  await settle(p);
  const menu = visible(row,menus);
  const swatch = visible(menu,"input[type=color]");
  if (await swatch.count()) {
    check(await swatch.count()===1,c.name+" one colour input",await menu.allInnerTexts());
    await swatch.fill(value);
    await swatch.dispatchEvent("input");
    await swatch.dispatchEvent("change");
  } else {
    const exact = visible(menu,hexField);
    check(await exact.count()===1,c.name+" one exact colour field",await menu.allInnerTexts());
    await exact.fill(value);
    await (await byName(menu,"Apply")).click();
  }
  await settle(p);
  if (await menu.count()) await p.keyboard.press("Escape");
  await closedColour(p,c,button);
}

function checkTokens(raw: string | undefined, picked: boolean, where: string) {
  const obj = JSON.parse(raw || "{}");
  for (const {key,pick} of colours)
    check(obj[key]===(picked?pick:undefined) && !("--"+key in obj),where+" "+key+" with defaults omitted",raw);
}

async function stored(v: Site, picked: boolean) {
  const reply = await v.s.ask("/api/admin/settings?site_id=east",{ method:"GET" });
  const data = await reply.json() as {settings:{key:string;value:string}[]};
  checkTokens(data.settings.find(x=>x.key==="brand_tokens_json")?.value,picked,"stored");
}

async function coloursAfter(v: Site, way: "right"|"refused"|"lost") {
  const {p,a} = v;
  await openTab(p,tabs,"Logo");
  for (const c of colours) await pick(p,c,c.pick);
  const bad: string[] = [];
  const design = async (state:string) => {
    bad.push(...await survey(p,"site-Logo-"+state,siteRegion,
      state==="draft" ? undefined : way==="right" ? success(p) : error(p)));
  };
  const read = async (picked: boolean) => {
    for (const c of colours) bad.push(...await colourBox(p,c,picked?c.pick:c.initial));
  };
  await read(true);
  // Cancelling on a non-default must preserve both the displayed colour and the next PATCH.
  for (const c of colours) {
    const row = group(p,c), button = await menuButton(row);
    await button.click();
    await settle(p);
    bad.push(...await cancelColour(p,c,button,visible(row,menus),c.pick));
  }
  if (way==="right") await design("draft");
  a.way = way;
  const expected = way==="right" ? "Saved." : way==="refused" ? failed : lost;
  const miss = await pressAndHear(p,save(p),siteWrite,line(p,expected));
  check(!miss && a.asked.length===1 && a.asked[0]?.status===(way==="refused"?422:200) &&
    !(await p.locator("body").innerText()).includes("internal-storage-detail"),expected,{miss,writes:a.asked});
  checkTokens(JSON.parse(a.asked[0]!.body).updates.brand_tokens_json,true,"sent");
  await read(true);
  await design(way);
  await stored(v,way!=="refused");
  if (way==="refused") {
    const msg = await pressAndHear(p,save(p),siteWrite,success(p));
    check(!msg && a.asked.slice().length===2 && !await error(p).count(),"retry refused Save",{msg,writes:a.asked});
  } else if (way==="lost") {
    const get = p.waitForResponse(r=>r.request().method()==="GET" && new URL(r.url()).pathname==="/api/admin/settings");
    const [reply] = await Promise.all([get,save(p).click()]);
    await reply.finished();
    const stale = await gone(error(p));
    check(reply.ok() && !stale && a.asked.length===1,"read stored colour without duplicate PATCH",{stale,writes:a.asked});
  }
  await stored(v,true);
  if (way==="right") {
    await pick(p,colours[0],colours[0].initial);
    const stale = await gone(success(p));
    check(!stale,"editing a saved colour clears Saved",stale);
  }
  await reload(p);
  await openTab(p,tabs,"Logo");
  await read(true);
  if (way==="right") {
    for (const c of colours) await pick(p,c,c.initial);
    const msg = await pressAndHear(p,save(p),siteWrite,success(p));
    check(!msg,"restore defaults",msg);
    await stored(v,false);
    await reload(p);
    await openTab(p,tabs,"Logo");
    await read(false);
  }
  check(!bad.length,"Logo "+way,[...new Set(bad)]);
}

const compact = (s:string) => s.replace(/\s+/g," ").trim();
const back = (p:Page) => visible(p,"main[data-p16-screen] header a[href*='/edit']");
async function words(p:Page, screen:string) {
  const bad: string[] = [];
  const buttons = await visible(p,"main :is(button, [role=button], [role=tab], .btn, nav a, td a, input[type=button], input[type=submit], summary)")
    .evaluateAll((es:any[])=>es.map(e=>(e.innerText?.trim() || e.value || e.getAttribute("aria-label") || "").trim()));
  for (const b of buttons) if ((b.match(/[\p{L}\p{N}]+(?:[-'][\p{L}\p{N}]+)*/gu) || []).length>3)
    bad.push("long button "+N(b));
  const text = compact(await p.locator("main").innerText());
  if (/Who sees which funnel/i.test(text) || /Funnel rules(?:\s*[›→/]\s*|\s+)Funnel rules/i.test(text))
    bad.push("old or repeated crumb "+N(text));
  if (screen==="site") {
    const names = await clear(p).allInnerTexts();
    if (N(names)!==N(["Clear site"])) bad.push("Clear site "+N(names));
  } else {
    const names = (await back(p).allInnerTexts()).map(x=>compact(x).replace(/^←\s*/,""));
    if (N(names)!==N(["Back to editor"])) bad.push("Back to editor "+N(names));
    if (screen===screens[0]) {
      const heading = await visible(p,"main h1").allInnerTexts();
      const links = (await visible(p,"main a").allInnerTexts()).map(compact);
      if (N(heading)!==N(["Funnel rules"]) || links.filter(x=>x===TOOLS).length!==1)
        bad.push("heading and crumb "+N({heading,links}));
    }
  }
  return bad.map(s=>screen+" "+s);
}

async function replaceWords(el: Locator, what:string, text:string, read:()=>Promise<string[]>) {
  const before = await read();
  const handle = (await el.elementHandle())!;
  const was = await handle.innerHTML();
  try {
    await handle.evaluate((e:any,t)=>{ e.textContent=t; },text);
    await settle(el.page());
    const after = await read(), red = after.find(f=>!before.includes(f));
    check(red,"undetected "+what,{before,after});
    noteBreak("Words",what,red);
  } finally {
    await handle.evaluate((e:any,t)=>{ e.innerHTML=t; },was);
    await settle(el.page());
  }
}

async function clearSite(p:Page) {
  const purges: string[] = [];
  await p.route("**/api/admin/sites/*/purge-cache",async route=>{
    purges.push(route.request().method()+" "+new URL(route.request().url()).pathname);
    await route.fulfill({json:{resource:{purge_id:"42",status:"completed"}}});
  });
  await clear(p).click();
  const msg = await stands(line(p,"Cache clear requested for this site."));
  check(!msg && N(purges)===N(["POST /api/admin/sites/east/purge-cache"]),"clear selected site",{purges,msg});
}

async function backToEditor(p:Page) {
  const here = new URL(p.url()), quote = here.searchParams.get("quote_id");
  const link = back(p);
  check(await link.count()===1,"one link to editor",await visible(p,"main a").allInnerTexts());
  const requested = new URL((await link.getAttribute("href"))!,p.url());
  const [response] = await Promise.all([p.waitForNavigation({waitUntil:"load"}),link.click()]);
  const there = new URL(p.url()), path = "/admin/leadgen/quotes/"+quote+"/edit";
  check(response?.ok() && quote && requested.pathname===path && there.pathname===path,
    "back to this quote editor",{from:here.href,link:requested.href,to:there.href,status:response?.status()});
}

const cases = [
  {name:offerName, states:["failed","passed"]},
  {name:offerName.replace("Weightloss","Wintertime"), states:["passed","failed"]},
  {name:offerName.replace("Weightloss","Summertime"), states:["untested","untested"]},
] as const;

function offers(db: Trial["db"]) {
  // Give each offer a valid active schema. Otherwise Check shows an unrelated first reason.
  return cases.map(({name,states})=>{
    const id = mintPublicId("offer");
    db.prepare(`INSERT INTO leadgen_offers
      (public_id,offer_name,provider,activity,vertical,tag,conversion_tracking_method,offer_type,
       calls_provider_api,bid_source,static_bid_value,static_bid_currency,static_order,cap_enabled,endpoint_production)
      SELECT ?,?,'Orchard',activity,vertical,tag,conversion_tracking_method,offer_type,
       1,bid_source,static_bid_value,static_bid_currency,static_order,0,'https://orchard.invalid/test'
      FROM leadgen_offers ORDER BY calls_provider_api DESC,id LIMIT 1`).run(id,name);
    const {id:row} = db.prepare("SELECT id FROM leadgen_offers WHERE public_id=?").get(id) as {id:number};
    const schema = mintPublicId("payload_schema_version");
    db.prepare(`INSERT INTO leadgen_offer_payload_schemas
      (public_id,offer_id,version,schema_json,carrier_parse_json,carrier_parse_version)
      VALUES (?,?,1,?,?,1)`).run(schema,row,N({version:1,root:{type:"object",children:[]}}),N({fields:{}}));
    db.prepare(`UPDATE leadgen_offers SET active_payload_schema_id =
      (SELECT id FROM leadgen_offer_payload_schemas WHERE public_id=?) WHERE id=?`).run(schema,row);
    return {id,row,name,states};
  });
}

async function stateOf(p:Page,name:string,state:string) {
  const row = visible(p,leads).filter({has:line(p,name)});
  const badge = await visible(row,"[data-offer-eligibility]").allInnerTexts();
  const chip = await visible(row,"[data-offer-test-status]").allInnerTexts();
  const cell = (await visible(row,"[data-eligibility-cell]").allInnerTexts()).map(compact);
  const [reason,result] = state==="failed" ? ["Test failed","Failed"] :
    state==="passed" ? ["Ready","Passed"] : ["Not tested","Untested"];
  return N(badge)===N([reason]) && N(chip)===N([result]) && N(cell)===N([reason+" Test "+result])
    ? [] : [name+" expected "+state+" "+N({badge,chip,cell})];
}

// Both reads in the real list use the last production verdict. T456 verdicts()
// overwrote eligibility on copies of the first result, leaving its test_status.
async function apiStates(w:Trial["w"], rows:ReturnType<typeof offers>, step:0|1) {
  const response = await w.stage.ask("/api/admin/leadgen/offers?search=Orchard",{method:"GET"});
  const data = await response.json() as {items:{public_id:string;test_status:string;
    eligibility:{eligible:boolean;reasons:string[]}}[]};
  for (const {id,states} of rows) {
    const item = data.items.find(x=>x.public_id===id), state = states[step];
    const reasons = state==="passed" ? [] : ["test_"+state];
    check(item?.test_status===state && item.eligibility.eligible===(state==="passed") &&
      N(item.eligibility.reasons)===N(reasons),"real list Test and Check "+state,
      {status:response.status,test:item?.test_status,check:item?.eligibility});
  }
}

async function history(width:number,design:boolean) {
  await list(width,"offers",false,async (w,db)=>{
    const {p} = w, rows = offers(db), bad:string[] = [];
    w.names.push(...rows.map(x=>x.name));
    // A production provider test calls a partner. Use its exact durable write
    // (payload-builder-handlers savedTestStatus), never inject eligibility or badge text.
    const record = db.prepare("UPDATE leadgen_offers SET last_test_status = ?, last_test_at = ?, last_test_source = 'test', updated_at = MAX(updated_at + 1, unixepoch()) WHERE id = ?");
    const at = Math.floor(Date.now()/1000)-2;
    for (const i of [0,1] as const) {
      for (const r of rows) if (r.states[i]!=="untested") record.run(r.states[i],at+i,r.row);
      await apiStates(w,rows,i);
      if (i===0) await p.goto(url("offers")+"?show=lead&search=Orchard");
      else await p.reload();
      await settle(p);
      const names = await visible(p,leads+" [data-offer-heading] .builder-name").allInnerTexts();
      check(rows.every(r=>names.includes(r.name)),"three lead offers",{names,text:await p.locator("main").innerText()});
      for (const r of rows) bad.push(...await stateOf(p,r.name,r.states[i]));
    }
    await reload(p);
    for (const r of rows) bad.push(...await stateOf(p,r.name,r.states[1]));
    if (design) {
      await storedOffersDesign({w,p,db,width,longest:true,bad});
      proof("t456-offers-"+width+".png");
    }
    else {
      for (const [r,wrong] of [[rows[0]!,"Test failed"],[rows[1]!,"Ready"]] as const) {
        const row = visible(p,leads).filter({has:line(p,r.name)});
        await replaceWords(visible(row,"[data-offer-eligibility]"),"Check contradicts "+r.states[1],wrong,
          ()=>stateOf(p,r.name,r.states[1]));
      }
    }
    check(!bad.length,"Check and Test",[...new Set(bad)]);
  });
}

const designRules = "Design Layout Side panel One place Minimal Words Controls Look Tabs Phone and computer";
for (const width of [390,1280]) describe(width+"px",()=>{
  if (width===390) for (const state of ["General","Logo","refused"])
    it("T499.1 row 1 wider tabs "+state+" "+width,()=>site(width,async v=>{
      const {p} = v;
      await saveName(v);
      await repeatSpacingOnReload(p);
      const bad = [], widths = [];
      for (const percent of [6,10]) {
        await startTabs(v,state);
        const {css,...growth} = await widen(p,percent);
        const screen = "t499-"+state+"-plus-"+percent;
        await picture(p,screen);
        const beforePress = await measure(p);
        widths.push({percent, natural:growth.after, room:growth.room, rows:new Set(beforePress.buttons.map(b=>b.top)).size,
          overflow:beforePress.overflow, extent:beforePress.extent});
        const issues = await walk(p);
        await p.evaluate(text=>(globalThis as any).sessionStorage.setItem("t499-spacing",text),css);
        const prior = await measure(p);
        await reload(p);
        const restored = await measure(p);
        check(Math.abs(restored.natural-growth.after)<0.25,"wider letters persisted across reload",{growth,restored});
        issues.push(...(await fit(p,restored)).map(x=>step("reload",prior,restored)+" "+x));
        writeFileSync(join(process.env.DESIGN_PICS!,screen+"-"+width+".json"),N({percent,growth,beforePress,restored,issues}));
        if (issues.length) bad.push({percent,issues:[...new Set(issues)],growth});
        await p.locator("style[data-wider]").evaluateAll((es:any[])=>es.forEach(e=>e.remove()));
        await settle(p);
      }
      check(!bad.length,state+" wider tabs",{bad,widths});
    }),timeout);

  it("T499.1 row 1 opens with Advanced "+width,()=>site(width,async v=>{
    const {p} = v;
    await saveName(v);
    const growth = await widen(p,10);
    await openAdvanced(v,growth.css);
    const row = await measure(p);
    const picked = row.buttons.filter(t=>t.selected).map(t=>t.name);
    const panels = await visible(p,"main [role=tabpanel]").evaluateAll((es:any[])=>es.map(e=>e.id));
    check(N(picked)===N(["Advanced"]) && N(panels)===N(["tab-advanced"]) &&
      Math.abs(row.natural-growth.after)<0.25,"opens on Advanced with wider letters",{picked,panels,row,growth});
    const issues = await fit(p,row);
    await picture(p,"t499-open-Advanced-plus-10");
    check(!issues.length,"Advanced visible on opening",issues);
  }),timeout);

  if (width===390) it("T499.1 row 1 Advanced during momentum 390",()=>site(width,async v=>{
    const {p} = v;
    await saveName(v);
    await toTop(bar(p));
    await openTab(p,tabs,"Advanced");
    await widen(p,10);
    const before = await measure(p);
    const issues = await fit(p,before);
    check(!issues.length,"Advanced stays visible as letters widen",issues);
    if (!before.extent) return;
    // Replay the final offset of an earlier swipe just after keyboard activation.
    // No new pointer gesture intervenes. The row emits its own scrollend.
    check(before.scroll>0 && before.buttons.some(t=>t.name==="Advanced" && t.focus && t.selected),
      "focused Advanced before the last scroll",before);
    await bar(p).evaluate((row:any)=>{
      row.addEventListener("click",()=>{ row.scrollLeft = 0; row.dataset.lastOffset = String(row.scrollLeft); },{once:true});
    });
    await p.keyboard.press("Enter");
    await settle(p);
    const after = await measure(p);
    const bad = await fit(p,after);
    check(await bar(p).getAttribute("data-last-offset")==="0" && !bad.length &&
      after.buttons.some(t=>t.name==="Advanced" && t.focus && t.selected),
      step("Enter during momentum",before,after),bad);
  }),timeout);

  for (const state of ["General","Logo","refused"]) it("T499.1 row 1 tabs "+state+" "+width,()=>site(width,async v=>{
    const {p} = v;
    await saveName(v);
    const bad = [];
    for (let i=0; i<2; i++) {
      if (i) {
        await reload(p);
        bad.push(...(await fit(p)).map(x=>"reload "+x));
      }
      await startTabs(v,state);
      if (!i) await picture(p,"t499-"+state+"-longest");
      bad.push(...await walk(p));
    }
    check(!bad.length,state+" tabs",[...new Set(bad)]);
  }),timeout);

  it("T499.1 row 2 Logo shared colour boxes and menus "+width,()=>site(width,async ({p})=>{
    await openTab(p,tabs,"Logo");
    const bad = [];
    for (const c of colours) {
      bad.push(...await colourBox(p,c,c.initial));
      bad.push(...await colourMenu(p,c,width));
    }
    check(!bad.length,"Logo colour controls",bad);
  }),timeout);
  for (const way of ["right","refused","lost"] as const)
    it("T499.1 row 2 Logo Save "+way+" and reload "+width,()=>site(width,v=>coloursAfter(v,way)),timeout);

  it("T499.1 row 3 Clear site and Settings buttons "+width,()=>site(width,async ({p})=>{
    const bad = [];
    for (const name of tabNames) {
      await openTab(p,tabs,name);
      bad.push(...await words(p,"site"));
    }
    await clearSite(p);
    await reload(p);
    bad.push(...await words(p,"site"));
    check(!bad.length,"Settings words",[...new Set(bad)]);
  }),timeout);
  for (const screen of screens) it("T499.1 row 3 Back to editor "+screen+" "+width,async()=>{
    await inspectors(width,true,async p=>{
      await picture(p,"t499-"+screen);
      const bad = await words(p,screen);
      await reload(p);
      bad.push(...await words(p,screen));
      await backToEditor(p);
      check(!bad.length,screen+" words",[...new Set(bad)]);
    },[screen]);
  },timeout);

  it("T499.1 row 4 latest production test in Check and Test "+width,()=>history(width,false),timeout);

  for (const screen of ["site-General-longest","site-Logo","site-lost"]) {
    it("T499.1 row 5 "+designRules+" "+screen+" "+width,()=>site(width,async v=>{
      const {p,a} = v;
      if (screen==="site-Logo") await openTab(p,tabs,"Logo");
      else await siteName(p).fill(longName);
      if (screen==="site-lost") {
        a.way = "lost";
        const msg = await pressAndHear(p,save(p),siteWrite,line(p,lost));
        check(!msg && a.asked[0]?.status===200,"stored before cut",{msg,writes:a.asked});
      }
      const bad = await survey(p,screen,siteRegion,screen==="site-lost"?error(p):undefined);
      proof("t456-"+screen+"-"+width+".png");
      bad.push(...await normalTabs(p));
      check(!bad.length,screen,bad);
    }),timeout);
  }
  it("T499.1 row 5 "+designRules+" funnel-offer-rules-longest "+width,async()=>{
    await inspectors(width,true,async (p,screen)=>{
      const bad = await standalone(p,screen,"-longest");
      proof("t456-"+screen+"-longest-"+width+".png");
      check(!bad.length,screen,bad);
    },[screens[0]]);
  },timeout);
  it("T499.1 row 5 "+designRules+" offers "+width,()=>history(width,true),timeout);

  // Same form and single PATCH on every tab. No create, second write, archive
  // or version conflict here. T456's full failure matrix also judges the states.
  it("T499.1 row 5 "+designRules+" site save states "+width,()=>site(width,async v=>{
    const bad = await survey(v.p,"site-empty",siteRegion);
    bad.push(...await siteSaves(v,"lost-short"));
    check(!bad.length,"site states",bad);
  }),timeout);
  it("T499.1 row 5 "+designRules+" pending and second press "+width,()=>site(width,lateSave),timeout);
  for (const mode of ["lost","offline","correct"] as const)
    it("T499.1 row 2 read before retry "+mode+" "+width,()=>site(width,v=>siteRetry(v,mode)),timeout);

  for (const key of ["site_name","tagline"]) it("T499.1 row 2 second window "+key+" "+width,()=>site(width,async v=>{
    const {p,a,s} = v;
    await siteName(p).fill(longName);
    a.way = "lost";
    const msg = await pressAndHear(p,save(p),siteWrite,line(p,lost));
    check(!msg && !a.asked[0]?.match && a.asked[0]?.status===200,"unconfirmed Save without If-Match",{msg,writes:a.asked});
    await otherWindow(s,p.url(),width,"#setting-site_name",siteWrite,
      other=>visible(other,"#setting-"+key).fill("Summer"),async other=>{
        const said = await pressAndHear(other,save(other),siteWrite,success(other));
        check(!said,"other window saved",said);
      });
    const bad = await survey(p,"site-other-"+key,siteRegion,error(p));
    check(await siteName(p).inputValue()===longName && !await stands(line(p,lost)),"kept our draft",await p.locator("main").innerText());
    const read = p.waitForResponse(r=>r.request().method()==="GET" && new URL(r.url()).pathname==="/api/admin/settings");
    const [reply] = await Promise.all([read,save(p).click()]);
    await reply.finished();
    const stale = await gone(error(p));
    check(!stale && a.asked.length===(key==="site_name"?2:1),"resend only if different",{stale,writes:a.asked});
    await reload(p);
    const name = await siteName(p).inputValue(), tagline = await visible(p,"#setting-tagline").inputValue();
    check(name===longName && (key==="site_name" || tagline==="Summer") && !bad.length,
      "retry reconciled "+key,{name,tagline,bad});
  }),timeout);

  it("T499.1 row 6 planted Settings faults "+width,()=>site(width,async ({p})=>{
    await toTop(clear(p));
    await picture(p,"t499-before-plants");
    const missed = await plants(p,siteRegion);
    const first = await byName(p,"General",tabs);
    await prove(p,first,"Tabs","one tab below the others",{position:"relative",top:"100px"},()=>tabRow(p));
    for (const side of ["left","right"])
      await prove(p,first,"Tabs","too little "+side+" padding",{["padding-"+side]:"1px"},()=>tabRow(p));
    await prove(p,first,"Tabs","tab past right edge",{position:"relative",left:"110vw"},()=>fit(p));
    await prove(p,first,"Layout","overlap next tab",{position:"relative",left:"36px","z-index":"-1"},()=>fit(p));
    await prove(p,visible(p,".settings-tablist"),"Minimal","tabs a screen below the top",{position:"relative",top:"110vh"},()=>fit(p));
    await replaceWords(clear(p),"four word clear button","Clear all sites today",()=>words(p,"site"));
    await openTab(p,tabs,"Logo");
    for (const c of colours) await colourFaults(p,c);
    check(!missed.length,"planted design faults",missed);
    proof("BROKEN.md");
  }),timeout);
  if (width===390) it("T499.1 row 6 planted wider tabs 390",()=>site(width,async ({p})=>{
    const row = bar(p);
    await toTop(row);
    await widen(p,10);
    await picture(p,"t499-before-wider-plants");
    const before = await measure(p);
    const initial = await fit(p,before);
    check(!initial.length,"before planting at 10%",initial);
    const design = await judge(p,siteRegion);
    await prove(p,await byName(p,"Advanced",tabs),"Tabs","hide all Advanced letters beyond the edge",
      {position:"relative",left:"110vw"},async()=>(await fit(p)).filter(x=>x.startsWith("no Advanced letters")));
    const touch = await swipe(p,await measure(p));
    // Give the overflow plants a real edge even on systems where wider letters fit.
    if (before.natural <= before.room) {
      await row.evaluate((e:any,width)=>{ e.style.maxWidth = width+"px"; },before.natural-4);
      await settle(p);
    }
    await prove(p,row,"Tabs","allow a second row",{"flex-wrap":"wrap"},
      async()=>(await tabRow(p)).filter(x=>x.startsWith("expected seven tabs in one row")));
    await prove(p,await byName(p,"Newsletter",tabs),"Tabs","shrink Newsletter",{
      flex:"0 0 32px","min-width":"0","max-width":"32px"
    },()=>tabRow(p));
    await prove(p,row,"Phone and computer","hide horizontal overflow at 10%",{"overflow-x":"hidden"},
      async()=>(await fit(p)).filter(x=>x.startsWith("no sideways scrolling")));
    await openTab(p,tabs,"Advanced");
    await prove(p,await byName(p,"Advanced",tabs),"Tabs","picked Advanced outside the row",
      {position:"relative",left:"110vw"},async()=>(await fit(p)).filter(x=>x.startsWith("Advanced cut")));
    check(!design.length && !touch.length,"scrollable row before planting",{design,touch});
  }),timeout);
  it("T499.1 row 6 planted rule words "+width,async()=>{
    await inspectors(width,true,async (p,screen)=>{
      await picture(p,"t499-before-rule-plants");
      await replaceWords(back(p),"four word editor link","Back to this editor",()=>words(p,screen));
      await replaceWords(visible(p,"main h1"),"duplicate name","Funnel rules › Funnel rules",()=>words(p,screen));
    },[screens[0]]);
  },timeout);
});
