import { describe, it } from "vitest";
import type { Page } from "playwright";
import { API, EDITOR, VISITOR, openKit } from "./helpers/t02-nothing-lost";
import { openPlace } from "./helpers/quote-tabs";

type Kit = Awaited<ReturnType<typeof openKit>>;
const pictures = "https://pictures.example";

async function publish(kit: Kit) {
  const { env, send, database } = kit;
  env.CLOUDFLARE_CF_FETCH_ENABLED = "false";
  // The SQLite shim batches by calling run() on every statement. Return the
  // rows of batched reads as D1 does, including the active auction's buckets.
  const prepare = env.DB.prepare.bind(env.DB);
  env.DB.prepare = (sql: string) => {
    const statement = prepare(sql);
    if (/^\s*SELECT\b/i.test(sql)) statement.run = statement.all;
    return statement;
  };
  const screen = (name: string) => ({ headline: name, parts: [
    { type: "TextBlock", question_id: name.toLowerCase(), props: { role: "body", text: name } },
    { type: "ContinueButton", question_id: "go_" + name.toLowerCase(), props: { label: "Continue" } },
  ] });
  const q = await kit.quote("Frame", ["Details", "Finish"].map(screen));
  const quote = database.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?").get(q.id);
  const welcome = await send("POST", "/sections", {
    section_name: "Welcome", activity: "quote_funnel", vertical: "life", status: "active",
    headline_text: "Welcome", continue_mode: "button", content_json: { components: screen("Welcome").parts },
  });
  const shared = "/quotes/" + q.id + "/shared-page";
  await send((await send("GET", shared)).shared_page ? "PUT" : "POST", shared, { sections: [{ section_id: welcome.id }] });
  await send("PUT", "/quotes/" + q.id + "/default-funnel", { funnel_id: q.funnel });
  await send("PUT", "/funnels/" + q.funnel + "/frame", { frame_config_json: { version: 1, template: "centered" } });

  const oak = await send("POST", "/offers", {
    offer_name: "Oak", provider: "Oak", activity: "quote_funnel", vertical: "life", status: "active",
    conversion_tracking_method: "s2s_postback", offer_type: "cpc", placements: ["main"], cap_enabled: false,
    calls_provider_api: false, bid_source: "static", static_bid_value: 5, static_bid_currency: "USD",
  });
  await send("PATCH", "/offers/" + oak.id, {
    banner_url_template: "https://oak.example/go", static_brand_name: "Oak", static_headline: "Oak",
  });
  const placement = (await send("GET", "/offers/" + oak.id)).placements[0].id;
  const auction = await send("POST", "/auctions", {
    auction_name: "Frame", quote_id: quote.id, auction_type: "static", status: "active",
  });
  await send("PUT", "/auctions/" + auction.id + "/offers", {
    offers: [{ offer_placement_id: placement, static_order: 1, enabled: true }],
  });
  await send("PUT", "/variants/" + q.variant, { auction_id: auction.id });
  await send("POST", "/variants/" + q.variant + "/rules", {
    rule_name: "Oak", rule_type: "redirect_direct_offer", status: "active", priority: 1,
    conditions_json: { groups: [] }, target_offer_id: oak.id, redirect_pct: 100,
    redirect_show_seconds: 10, redirect_display: "banner",
  });
  kit.live(q);
  // Centered has a zero-height header on an unbranded site. Give it the
  // kit's local image so "above the header" is a visible placement.
  database.prepare("INSERT INTO site_settings (site_id, key, value) VALUES ('sample', 'site_logo_url', '/media/hero.webp')").run();
  await send("PUT", "/quotes/" + q.id + "/activation/sample", { enabled: true, slug: "frame" });
  return q;
}
type Quote = Awaited<ReturnType<typeof publish>>;

function stored(kit: Kit, q: Quote) {
  const row = kit.database.prepare(`SELECT f.frame_config_json, f.theme_json, v.frame_overrides_json
    FROM leadgen_funnels f JOIN leadgen_funnel_variants v ON v.funnel_id = f.id
    WHERE f.public_id = ? AND v.public_id = ?`).get(q.funnel, q.variant);
  const { looks = {}, ...theme } = JSON.parse(row.theme_json ?? "{}");
  return { looks, other: { theme, frame: JSON.parse(row.frame_config_json ?? "{}"),
    overrides: JSON.parse(row.frame_overrides_json ?? "{}") } };
}

async function screen(page: Page, name: string) {
  const line = page.locator(`[data-question-id="${name.toLowerCase()}"]:visible`, { hasText: name });
  await line.waitFor();
  // Let the frame settle after a screen change before comparing positions.
  await page.evaluate("new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))");
}
async function servePictures(page: Page) {
  const requests = new Set<string>();
  await page.route(pictures + "/**", route => {
    requests.add(new URL(route.request().url()).pathname);
    return route.fulfill({ contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><rect width="300" height="300" fill="teal"/></svg>' });
  });
  return requests;
}

const next = (page: Page) => page.locator("[data-lg-continue]:visible", { hasText: /^Continue$/ }).click();

import { action, inspect, see, widths, type Width } from "./helpers/dyn-t461-screen";
import { settle } from "./helpers/dyn-t247-pieces";

const title="T461.1-2 P06:R7-381", link="https://support.example/help/choosing-a-plan";
const panel='[data-tplbox-panel="help"]:visible';
const enabled=panel+' [data-frame-key="help.enabled"]';
const address=panel+' [data-frame-key="help.url"]';
const help=(page:Page)=>page.getByRole("link",{name:"Help",exact:true}).or(page.getByRole("button",{name:"Help",exact:true}));
async function openHelp(kit:Kit,q:Quote,width:Width){
  const page=await kit.open(width);
  await servePictures(page);
  await page.goto(EDITOR+"/admin/leadgen/quotes/"+q.id+"/edit?funnel="+q.funnel+"#tab=templates");
  await layout(page);
  return page;
}
async function layout(page:Page){
  await openPlace(page,"templates");
  const pick=page.locator('[data-tplbox-pick="help"]:visible');
  if(!await pick.count()) throw Error("Look → Layout → "+(await page.locator("[data-tplbox-pick]:visible").allInnerTexts()).join(", ")+" → expected Help");
  await pick.click();
  await page.locator(panel).evaluate((el:any)=>{for(const d of el.querySelectorAll("details")) d.open=true;});
}
async function edit(page:Page,url:string){
  await page.locator(enabled).check();
  await page.locator(address).fill(url);
  await page.locator(address).press("Tab");
  await settle(page);
}
async function checkHelp(page:Page,name:string){
  await screen(page,name);
  const button=help(page);
  const seen=await button.evaluateAll((nodes:any[])=>nodes.map(e=>{
    const w=e.ownerDocument.defaultView;
    const b=e.getBoundingClientRect();
    let fixed=false;
    for(let a=e;a;a=a.parentElement) if(w.getComputedStyle(a).position==="fixed") fixed=true;
    const onTop=e.contains(e.ownerDocument.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
    return {fixed,onTop,round:Math.abs(b.width-b.height)<=1 && parseFloat(w.getComputedStyle(e).borderRadius)>=Math.min(50,b.width/2),
      corner:b.left>=0 && b.top>=0 && b.bottom<=w.innerHeight && b.right<=w.innerWidth &&
        Math.min(b.left,w.innerWidth-b.right)<=48 && Math.min(b.top,w.innerHeight-b.bottom)<=48,
      href:e.href};
  }));
  see(seen.length===1 && seen.every(e=>e.fixed && e.round && e.corner && e.onTop && e.href===link),
    name+" → Help",seen,"one reachable round fixed corner link to the saved address");
}
const saveButton="#lg-variant-save";
async function save(page:Page,q:Quote){
  const reply=page.waitForResponse(r=>new URL(r.url()).pathname===API+"/funnels/"+q.funnel+"/frame" && r.request().method()==="PUT");
  const [response]=await Promise.all([reply,page.locator(saveButton).click()]);
  see(response.ok(),"Save Help",response.status(),"stored");
  await page.locator(saveButton+":enabled").waitFor();
  await settle(page);
}
async function run(width:Width,fn:(kit:Kit,q:Quote)=>Promise<void>){
  const kit=await openKit({seedOffers:false,usVisitor:true,ordinaryBrowser:true});
  try {await fn(kit,await publish(kit));} finally {await kit.close();kit.database.close();}
}
describe("piece 16",()=>{
  for(const width of widths) it(title+" -longest- "+width,()=>run(width,async(kit,q)=>{
    const visit=await kit.open(width);
    await visit.goto(VISITOR+"/lg/frame");
    await screen(visit,"Welcome");
    see(!await help(visit).count(),"Previous frame",await help(visit).count(),"no unsolicited Help");
    const page=await openHelp(kit,q,width);
    await edit(page,link);
    await action("Help panel",()=>inspect(page,"help-longest-"+width,{root:'[data-tplbox-panel="help"]',fits:true}));
    await action("Funnel tabs",()=>inspect(page,"help-tabs-"+width,{root:".lg-editor-head",tabs:["Screens","Look","Logic","Data","Launch"],tabsAt:".lg-qgroup"}));
    await save(page,q);
    await page.reload(); await layout(page);
    see(await page.locator(enabled).isChecked() && await page.locator(address).inputValue()===link,"Reload Help",await page.locator(address).inputValue(),link);
    await visit.reload();
    for(const screenName of ["Welcome","Details","Finish"]){
      if(screenName!=="Welcome") await next(visit);
      await checkHelp(visit,screenName);
    }
    const b=await kit.send("POST","/variants/"+q.variant+"/fork",{});
    const frame=stored(kit,{...q,variant:b.public_id});
    see(JSON.stringify(frame).includes(link),"Fork B",frame,"same Help address");
    await page.reload(); await layout(page); await page.locator(enabled).uncheck(); await save(page,q);
    await visit.reload(); await screen(visit,"Welcome");
    see(!await help(visit).count(),"Turn off Help",await help(visit).count(),"no corner link");
  }),100_000);
});

describe("piece 17",()=>{
  for(const width of widths) for(const fault of ["refused","offline","lost","twice","other"] as const)
    it(title+" Save "+fault+" "+width,()=>run(width,async(kit,q)=>{
      const p=await openHelp(kit,q,width),path=API+"/funnels/"+q.funnel+"/frame";
      await edit(p,link);
      const second=link+"/second";
      if(fault==="other"){
        const other=await openHelp(kit,q,width);
        await edit(other,second);
        await save(other,q);
      }
      let writes=0,active=true,release=()=>{};
      const held=new Promise<void>(done=>{release=done;});
      const events:string[]=[];
      await p.route(u=>u.pathname===path,async route=>{
        const r=route.request(),method=r.method();
        events.push(method);
        if(active && fault==="offline") return route.abort();
        if(method!=="PUT" || !r.postData()?.includes(link)) return route.fallback();
        writes++;
        if(active && fault==="refused") return route.fulfill({status:422,json:{error:"private server details"}});
        const response=await kit.ask(path,{method:"PUT",headers:await r.allHeaders(),body:r.postData()});
        if(active && fault==="lost") return route.abort();
        if(active && fault==="twice") await held;
        await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
      });
      const button=p.locator(saveButton);
      const sent=p.waitForRequest(r=>new URL(r.url()).pathname===path && r.method()==="PUT");
      await Promise.all([sent,button.click()]);
      if(fault==="twice"){
        try{
          const box=await button.boundingBox();
          if(box) await p.mouse.click(box.x+box.width/2,box.y+box.height/2);
          see(!!box && await button.isDisabled(),"Press Save twice",await button.isDisabled(),"locked");
        } finally {release();}
      }
      const storedText=()=>JSON.stringify(stored(kit,q));
      if(fault==="refused" || fault==="offline"){
        await p.getByText(fault==="refused"?"Not saved. Try again.":"Save not confirmed. Try again.",{exact:true}).first().waitFor();
        see(!storedText().includes(link) && await p.locator(address).inputValue()===link && !(await p.locator("body").innerText()).includes("private server details"),
          "Save "+fault,storedText(),"private refusal, draft retained and no write");
        active=false; events.length=0;
        await save(p,q);
        if(fault==="offline") see(events[0]==="GET","Save again",events,"read before retry");
      }
      await p.locator(saveButton+":enabled").waitFor();
      await settle(p);
      if(fault==="other"){
        see(storedText().includes(second),"Save stale Help",storedText(),"newer address retained");
        return;
      }
      if(fault==="lost"){
        const warning=p.getByText("Save not confirmed. Try again.",{exact:true});
        if(await warning.isVisible()) {active=false;await button.click();}
        await warning.waitFor({state:"hidden"});
      }
      see(writes===(fault==="refused"?2:1) && storedText().includes(link),"Save "+fault,[writes,storedText()],"one stored Help change");
    }),100_000);
});
