import { mkdir } from "node:fs/promises";
import { it, vi } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { openStage, words, next } from "./helpers/t39-stage";
import * as bank from "./helpers/t12-bank";
import * as fresh from "./helpers/t17-new-browser";
import * as checkout from "./helpers/t07-checkout";
import { EDITOR } from "./helpers/t02-nothing-lost";
import { saveSection } from "./helpers/dyn-look-section-save";
import { studioControl } from "./helpers/part-style";
import { openPlace } from "./helpers/quote-tabs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import worker from "../src/index";
import type { Env } from "../src/env";
import { vaultPut } from "../src/leadgen/dyn-vault";
import { leadgenIconSvg } from "../src/public/leadgen/components/icons.generated";
import { DYN_MOMENTS } from "../src/public/leadgen/dynamic/shared/moments";
import { PRESETS } from "../src/public/leadgen/dynamic/l11/shared/presets";
import { addSite, call, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { readFileSync } from "node:fs";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";
import { manyBuyers } from "./helpers/t26-member";
import { startSales, type Store } from "./helpers/t56-sales";
import { operator } from "./helpers/t37-operator";


type Width = 390 | 1280;
type Data = Record<string, any>;
type Hand = {
  width: Width;
  r: Data;
  check: (ok: unknown, reason: string) => void;
  close: (fn: () => unknown) => void;
  look: <P extends Page>(p: P) => P;
  capture: (p: Page) => Promise<void>;
};
type Step = [screen: string, press: string, act: (h: Hand) => Promise<void>];
const clean = (v: unknown) => String(v instanceof Error ? v.message : v).replace(/\s+/g, " ").replaceAll("|","/").trim();
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const height = (width: Width) => width === 390 ? 844 : 960;
const read = (p: Page) => p.locator("body").innerText().then(clean);
const shown = (p: Page, css: string) => p.locator(css).filter({visible:true}).first();
const tap = (p: Page, name: string) => p.getByText(name,{exact:true}).filter({visible:true}).first().click();
async function until(test: () => Promise<unknown>, why: string, ms = 15000) {
  const end = Date.now()+ms;
  do {
    if (await test()) return;
    await pause(120);
  } while (Date.now()<end);
  throw Error(why);
}

function order(task: string, title: string, ...steps: (Step | ((width:Width)=>Step))[]) {
  for (const width of [390,1280] as const) it(task+" "+width+" "+title, async () => {
    const failures: string[] = [];
    let picture = false;
    for (const step of steps) {
      const [screen,press,act]=typeof step==="function"?step(width):step;
      const r: Data = {save:null,panel:null,store:null,canvas:null,visitor:null};
      const errors: string[] = [], dispose: (() => unknown)[] = [];
      const check = (ok: unknown, why: string) => { if (!ok) errors.push(clean(why)); };
      let window: Page | undefined;
      const look = <P extends Page>(p: P) => { p.setDefaultTimeout(15000); window=p; return p; };
      const capture=async (page:Page)=>{
        const dir=process.env.DESIGN_PICS;
        if(!dir || picture) return;
        try {
          await mkdir(dir,{recursive:true});
          await page.screenshot({path:dir+"/"+task+"-"+width+".png"});
          picture=true;
        } catch(e) {errors.push("Window screenshot failed "+clean(e))}
      };
      try {
        await act({width,r,check,look,capture,close:fn=>dispose.unshift(fn)});
      } catch (e) { errors.push(clean(e)); }
      if(window && !errors.length) await capture(window);
      for (const fn of dispose) try { await fn(); } catch(e) { errors.push("Closing test failed "+clean(e)); }
      if (errors.length) {
        r.ERROR = ("The step failed because "+errors.join(", ")).slice(0,560);
        failures.push(screen+" "+r.ERROR);
      }
      const prefix = ["HAND",task,screen,width,press].map(clean).join("|")+"|";
      const line = () => prefix+JSON.stringify(r).replaceAll("|","\\u007c");
      if (line().length>2900) for (const k of Object.keys(r)) {
        const v=JSON.stringify(r[k] ?? null);
        if(v.length>385) r[k]=clean(v).slice(0,340)+"…";
      }
      if (line().length>2950) for (const k of Object.keys(r)) {
        if(typeof r[k]==="string") r[k]=r[k].slice(0,175);
      }
      process.stdout.write(line()+"\n");
    }
    if (failures.length) throw Error(failures.join("\n"));
  },150_000);
}

order("T01.1","An answer opens the right funnel",
  ["Screens and routing rules","Edit Switch to B, set Priority to 5, Save rule, reload and choose Switch",async ({width,r,look,close,check})=>{
    const s=await openStage({seedOffers:false,usVisitor:true,runtimeAssets:true,ordinaryBrowser:true});
    close(()=>s.close());
    const first=await s.section("Your goal",[
      {type:"ButtonAnswerGroup",question_id:"q_goal",question_key:"goal",internal_field:"goal",answer_type:"enum",required:true,
        props:{label:"Choose your goal",auto_advance:false},choices:["Switch","Stay"].map(label=>({label,value:label,analytics_id:label.toLowerCase()}))},next()]);
    const page=(name:string)=>{
      const number="ABC".indexOf(name)+2;
      return s.section(name,[words("Welcome to funnel "+name,number),next(number)]);
    };
    const q=await s.funnel("Main",first,[await page("A")]);
    const base="/quotes/"+q.id;
    let id="";
    for (const name of ["C","B"]) {
      const f=await s.send("POST",base+"/funnels",{funnel_name:"Funnel "+name});
      await s.pages(f.variants[0].public_id,[await page(name)]);
      const path="/dyn/looks-move/"+f.public_id;
      if (!(await s.send("GET","/funnels/"+f.public_id+"/engine")).dyn_engine)
        await s.send("POST",path,{token:(await s.send("GET",path+"/compare")).token});
      const rule=await s.send("POST",base+"/routing-rules",{rule_name:"Switch to "+name,status:"active",
        match_mode:"all",priority:name==="C"?10:20,target_funnel_id:f.public_id,
        conditions_json:{groups:[{field:"goal",op:"eq",value:"Switch"}]}});
      if(name==="B") id=rule.public_id;
    }
    s.link("one",q.id,null);
    const p=look(await s.open(width,height(width)));
    await p.goto(q.edit);
    const card=shown(p,'[data-qr-card][data-rule-public-id="'+id+'"]');
    const edit=async()=>{
      await card.locator("[data-qr-open]").click();
      await shown(p,"[data-qr-edit]").click();
      return shown(p,"[data-qr-modal-priority]");
    };
    await (await edit()).fill("5");
    const [response]=await Promise.all([p.waitForResponse(x=>x.request().method()==="PATCH" && x.url().includes("/routing-rules/")),shown(p,"[data-qr-save]").click()]);
    r.save=response.status();
    r.store=s.db.prepare("SELECT rule_name,priority FROM leadgen_quote_routing_rules WHERE public_id=?").get(id);
    await shown(p,"[data-qr-save]").waitFor({state:"hidden"});
    await p.reload();
    r.panel={rule:clean(await card.innerText()),priority:await (await edit()).inputValue()};
    check(response.ok() && r.store.priority===5 && r.panel.priority==="5","Rule priority did not survive Save");
    const v=look(await s.open(width,height(width)));
    await v.goto("https://one.test/lg");
    await v.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({state:"attached"});
    await tap(v,"Switch"); await tap(v,"Continue");
    await v.getByText(/Welcome to funnel [ABC]/).filter({visible:true}).first().waitFor();
    r.visitor=await read(v);
    check(r.visitor.includes("Welcome to funnel B"),"The smaller priority should open B");
  }]);

// These are visitor journeys. The doubles change only what the bank and price service answer.
const payButton=(p:Page)=>p.getByRole("button",{name:/^(?!paypal).*\b(pay|buy|subscribe)\b/i}).filter({visible:true}).first();
const denied=/nothing (was |has been )?charged|not (been )?charged|no (money|payment|charge) was (taken|made)/i;
const receipt=(replies:{path:string;status:number;body:string}[])=>replies.flatMap(x=>
  /finali[sz]e/.test(x.path) && x.status===200 ? [Number(/"amountCents":(\d+)/.exec(x.body)?.[1])] : []);
const bankReturn=(prices:"fails"|"silent"):Step=>["Back from the bank",
  "Pay by card, approve after the price lookup "+(prices==="fails"?"fails and reload the receipt":"stops answering"),
  async ({width,r,look,close,check})=>{
    close(bank.closeBank);
    const shop=await bank.openShop({width,way:"bank check",who:"email only",prices:"card company"});
    close(()=>shop.close());
    const p=look(shop.page);
    await payButton(p).click();
    await p.waitForURL(/bank\.example\.com/);
    shop.side.prices=prices;
    await shop.later(61000);
    const from=shop.shown.length, start=Date.now();
    await p.locator("[data-yes]").click();
    await p.waitForURL(/shop\.t12\.test/,{waitUntil:"commit"});
    await p.getByText(bank.THANKS).first().waitFor();
    const elapsed=Date.now()-start;
    r.visitor={receiptPage:await read(p),elapsed};
    if(prices==="fails"){
      await p.reload();
      await p.getByText(bank.THANKS).first().waitFor();
      r.visitor.afterReload=await read(p);
    }
    const cents=receipt(shop.replies);
    r.store={purchases:shop.side.purchases.length,charges:shop.side.charges.map(x=>x.cents),receiptCents:cents};
    r.visitor.deniedCharge=shop.shown.slice(from).some(x=>denied.test(x));
    check(r.store.purchases===1 && String(r.store.charges)==="2499" && cents.length && cents.every(x=>x===2499)
      && !r.visitor.deniedCharge,"Expected one paid purchase and a 24.99 receipt");
    if(prices==="silent") check(elapsed<=10000,"Receipt took over ten seconds");
  }];
order("T12.1","Back from the bank",w=>bankReturn(w===390?"fails":"silent"));

order("T17.1","Paid in another browser",
  ["Checkout in a new browser","Enter email, see plans, pick Four weeks, pay and open the approved return in two fresh browsers",
  async ({width,r,look,close,check})=>{
    close(fresh.closeBrowsers);
    const shop=await fresh.openShop({width,way:"bank check",who:"email only"});
    close(()=>shop.close());
    const first=look((await shop.browser()).page);
    await first.goto(shop.address);
    await first.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({state:"attached"});
    await shown(first,"input[type=email]").fill(fresh.BUYERS[0]!.email);
    await tap(first,fresh.GO);
    await until(()=>payButton(first).isEnabled({timeout:300}).catch(()=>false),"No active payment button");
    await tap(first,fresh.PLAN);
    await until(async()=> (await read(first)).includes("$24.99"),"Four weeks did not show $24.99");
    await payButton(first).click();
    await first.waitForURL(/bank\.example\.com/);
    const url=shop.side.decide(new URL(first.url()).searchParams.get("id")!,true);
    r.visitor=[];
    for (const browser of ["new browser","third browser"]) {
      const visit=await shop.browser(), p=look(visit.page), start=Date.now();
      await p.goto(url,{waitUntil:"commit"});
      await p.getByText(fresh.THANKS).first().waitFor();
      const ms=Date.now()-start;
      const price=()=>visit.replies.some(x=>!x.page && /24\.99|\b2499\b/.test(x.body) && !/59\.99|\b5999\b/.test(x.body));
      await until(async()=>price(),"No server reply named $24.99");
      const offered=visit.seen.some(x=>denied.test(x.text)||x.buttons.some(b=>/\b(pay|buy|subscribe|purchase|paypal)\b/i.test(b)));
      r.visitor.push({browser,screen:await read(p),ms,serverNamed2499:price(),payOrDenied:offered});
      r.store={purchases:shop.side.purchases.length,charges:shop.side.charges.map(x=>x.cents)};
      check(ms<=10000 && price() && !offered && r.store.purchases===1 && String(r.store.charges)==="2499",
        browser+" did not finish safely within ten seconds");
    }
  }]);

order("T24.1","Fields filled while loading",
  ["First ZIP question","Type 10001 and press Continue before the script arrives",async ({width,look,r,close,check})=>{
    const s=await openStage({seedOffers:false,usVisitor:true,runtimeAssets:true,ordinaryBrowser:true});
    close(()=>s.close());
    const first=await s.section("Your ZIP",[{type:"ZIPInputQuestion",question_id:"q_zip",question_key:"zip",internal_field:"zip",
      required:true,answer_type:"string",props:{label:"Your ZIP code"}},next()]);
    const q=await s.funnel("Early ZIP",first,[await s.section("Details",[words("Your second screen"),next(2)])]);
    s.link("one",q.id,null);
    const p=look(await s.open(width,height(width)));
    let release!:()=>void, held=false;
    const gate=new Promise<void>(done=>{release=done});
    close(release);
    const events:Data[]=[];
    p.on("request",req=>{
      if(req.method()==="POST" && new URL(req.url()).pathname==="/lg/track")
        events.push(...(req.postDataJSON()?.events??[]));
    });
    await p.route("**/lg/runtime/**",async route=>{
      if(/\/dyn\/engine\.[^/]+\.js$/.test(new URL(route.request().url()).pathname)){held=true;await gate}
      await route.fallback();
    });
    await p.goto("https://one.test/lg",{waitUntil:"commit"});
    await until(async()=>held,"The visitor runtime request was not held");
    const zip=shown(p,'input[data-lg-field="zip"], [data-lg-field="zip"] input');
    await zip.click(); await p.keyboard.type("10001",{delay:25});
    await tap(p,"Continue");
    // The first paint can defer Continue by one animation frame.
    await p.locator('[data-lg-continue][data-loading=true]').first().waitFor({state:"hidden"});
    r.visitor={typedBeforeLoad:await zip.inputValue(),scriptHeld:held};
    check(held && events.length===0 && r.visitor.typedBeforeLoad==="10001","ZIP or Continue missed the loading interval");
    release();
    await p.getByText("Your second screen").first().waitFor();
    await until(async()=>events.filter(e=>e.event_type==="section_view").length>=2 &&
      events.some(e=>e.event_type==="answer_change"),"Second screen or answer was not reported");
    const changes=events.filter(e=>e.event_type==="answer_change");
    check(changes.every(e=>e.internal_field==="zip" && String(e.answer_value_normalized)==="10001" && e.answer_source==="user_selected"),
      "Reported ZIP differs from the typed answer");
    r.store=await p.evaluate(()=>{
      const kept=(globalThis as any).sessionStorage;
      for(const key of Object.keys(kept)) try {
        const zip=JSON.parse(kept[key]).answers?.zip;
        if(zip) return {zip:zip.value,source:zip.answer_source};
      } catch { /* other session entries */ }
      return null;
    });
    Object.assign(r.visitor,{page:await read(p),continues:events.filter(e=>e.event_type==="continue_click").length});
    check(r.store?.zip==="10001" && r.store.source==="user_selected" && r.visitor.continues===1 &&
      !events.some(e=>/validation_error/.test(e.event_type)),"Expected one Continue and the visitor's ZIP without validation errors");
  }]);

const pay=".lg-dyn-pay-submit";
async function shopFor(h:Hand,setup:checkout.Setup){
  h.close(checkout.closeBrowser);
  const shop=await checkout.openShop({...setup,width:h.width,async before(p){
    h.look(p);
    await setup.before?.(p);
  }});
  h.close(()=>shop.close());
  h.look(shop.page);
  return shop;
}
const regular={regular:2499};
async function prices(p:Page){
  const button=shown(p,pay+":enabled");
  await button.waitFor();
  const plan=shown(p,'[data-l9-plan]:is([aria-checked=true],[aria-selected=true])');
  const crossed=await plan.locator("*:visible").evaluateAll(nodes=>nodes.filter((e:any)=>
    (globalThis as any).getComputedStyle(e).textDecorationLine.includes("line-through")).map((e:any)=>e.innerText));
  return {card:clean(await plan.innerText()),crossed,badges:await plan.locator("[data-l9-badge]:visible").allInnerTexts(),
    total:clean(await shown(p,"[data-l9-total]").innerText()),button:clean(await button.innerText())};
}
function checkPrice(h:Hand,view:Awaited<ReturnType<typeof prices>>,amount:string){
  h.check([view.card,view.total,view.button].every(t=>t.includes(amount)),"Card, total and button must all show "+amount);
  if(amount==="$24.99") h.check(!view.crossed.length && !view.badges.some(Boolean) && !/SAVE|12\.49/i.test(view.card),
    "Full price still shows a discount");
}
order("T25.1","Sale restricted by product",
  ["Checkout during a sale","See the plans and pay for A with a coupon limited to B",async h=>{
    const {page:p,side}=await shopFor(h,{typed:regular,charged:regular,otherCharged:{regular:5999},
      source:h.width===390?"offer":"app_account",before:observePrices,
      addon:{typed:999,charged:999},halfOff:{products:["B"]}});
    const view=await prices(p);
    const initial=await firstOffer(p);
    h.r.visitor={...view,initial};
    h.check(initial.button.includes("$24.99") && String(initial.total).includes("$24.99") &&
      initial.selected?.includes("$24.99") && !initial.selected?.includes("$12.49") && !initial.selectedBadge && !initial.selectedCrossed,
      "First active Pay, selected card or total showed an ineligible discount");
    checkPrice(h,view,"$24.99");
    h.check(view.card.includes(checkout.PLAN),"Wrong plan was selected");
    await h.capture(p);
    await shown(p,pay).click();
    await shown(p,"[data-l9-add]").waitFor();
    h.r.store={cardCharges:side.charges};
    h.r.visitor.afterPayment=await read(p);
    h.check(side.charges.length===1 && side.charges[0]?.cents===2499,"Wrong amount charged in one press");
  }]);

const admin=EDITOR+"/admin/leadgen";
const corner="box.corners.all";
const heading={type:"QuestionHeadline",question_id:"q_title",bind:"section_headline"};

async function selectPart(p:Page,id:string){
  const layers=shown(p,"[data-rail-tab=layers]");
  if(await layers.isVisible() && await layers.getAttribute("aria-selected")!=="true") await layers.click();
  await shown(p,'[data-outline-qid="'+id+'"] [data-outline-row="part"]').click();
}
async function inspector(p:Page,tab:string){
  const button=shown(p,'[data-insp-entry] [data-insp-tab-btn="'+tab+'"]');
  if(await button.getAttribute("aria-selected")!=="true") await button.click();
}
async function canvas(p:Page,width:Width,needle:string){
  const mode=shown(p,'[data-canvas-switch="'+(width===390?"mobile":"desktop")+'"]');
  if(await mode.isVisible() && await mode.getAttribute("aria-pressed")!=="true") await mode.click();
  const iframe=p.locator("#lg-studio-canvas-frame");
  await iframe.waitFor({state:"attached"});
  let previous="",result:Data={};
  await until(async()=>{
    const frame=await (await iframe.elementHandle())?.contentFrame();
    if(!frame) return false;
    const shot=await frame.evaluate(()=>{
      const w=globalThis as any;
      const parts=[...w.document.querySelectorAll("[data-component-type],.lg-headline,svg")].filter(e=>e.getClientRects().length);
      return {text:w.document.body.innerText.replace(/\s+/g," ").trim().slice(0,450),
        radii:parts.filter(e=>e.matches('.lg-headline,[data-component-type="QuestionHeadline"]')).map(e=>w.getComputedStyle(e).borderTopLeftRadius),
        icons:parts.filter(e=>e.matches("svg")).length};
    }).catch(()=>null);
    if(!shot?.text.includes(needle)){previous="";return false}
    result=shot;
    const key=JSON.stringify(shot),same=key===previous;
    previous=key;
    return same;
  },"Canvas did not settle on "+needle);
  return result;
}
order("T31.1","Typing across a Save",
  ["Headline style and corners","Change headline, Save, type 1 during Save then 2 without clicking, Save again and reopen",async h=>{
    const {width,r,check,close,look}=h;
    const s=await openStage({seedOffers:false,usVisitor:true,runtimeAssets:true,ordinaryBrowser:true});
    close(()=>s.close());
    const q=await s.quote("Cursor",[{headline:"First heading",parts:[{...heading,look:{headline:{[corner]:7}}},next()]}]);
    s.link("one",q.id,null);
    const id=q.sections[0]!,p=look(await s.open(width,height(width)));
    await p.goto(admin+"/sections/"+id+"/edit?quote_id="+q.id+"&funnel="+q.funnel);
    async function content(){
      await selectPart(p,"q_title"); await inspector(p,"Content");
      return studioControl(p.locator('[data-insp-control="part-headline/content/headline"] textarea').first()).reveal();
    }
    const title="A better heading";
    await (await content()).fill(title);
    async function style(){
      await inspector(p,"Style");
      return studioControl(p.locator('[data-insp-entry]:visible [data-insp-tab="Style"] [data-look-key="box.corners.all"] input[type=number]').first()).reveal();
    }
    const field=await style();
    const stored=()=>s.stored(id)[0]?.look?.headline?.[corner];
    let release!:()=>void, held=false;
    const gate=new Promise<void>(done=>{release=done});
    close(release);
    s.hook.beforeReply=async write=>{
      if(write.method==="PATCH" && write.path.includes("/sections/"+id)){held=true;await gate}
    };
    const save=shown(p,"#lg-section-save"), all=shown(p,"[data-insp-save-all]");
    const answer=p.waitForResponse(x=>x.request().method()==="PATCH" && x.url().includes("/sections/"+id));
    answer.catch(()=>{});
    try {
      await save.click();
      await until(async()=>held || all.isVisible(),"No Save or confirmation");
      if(!held) await all.click();
      await until(async()=>held,"No first Save reply");
      await field.click(); await field.selectText(); await p.keyboard.type("1");
      r.store={first:stored()};
    } finally {release()}
    const first=await answer;
    await first.finished();
    await shown(p,"#lg-section-save:enabled").waitFor();
    await p.keyboard.type("2");
    r.panel={typed:await field.inputValue(),saveEnabled:await save.isEnabled()};
    r.save=[first.status()];
    check(r.store.first===7 && r.panel.typed==="12" && r.panel.saveEnabled,"First Save interrupted typing");
    if(r.panel.saveEnabled) await saveSection(p);
    r.save=p.sent.filter(x=>x.method==="PATCH" && x.path.includes("/sections/"+id)).map(x=>x.status);
    r.store.final=stored();
    r.store.headline=s.db.prepare("SELECT headline_text FROM leadgen_sections WHERE public_id=?").get(id).headline_text;
    await p.reload();
    r.panel.headline=await (await content()).inputValue();
    r.panel.corners=await (await style()).inputValue();
    check(r.store.headline===title && r.panel.headline===title && r.panel.corners==="12" && r.store.final===12 && r.save.length===2 && r.save.every((x:number)=>x===200),
      "Two saves should leave the heading and 12 pixels");
    r.canvas=await canvas(p,width,title);
    const v=look(await s.open(width,height(width)));
    await v.goto("https://one.test/lg");
    await v.getByText(title,{exact:true}).first().waitFor();
    r.visitor={screen:await read(v),corners:await v.locator('.lg-headline:visible,[data-component-type="QuestionHeadline"]:visible')
      .evaluateAll(els=>els.map(e=>(globalThis as any).getComputedStyle(e).borderTopLeftRadius))};
    look(p);
  }]);

order("T31.2","Tables with a Save of their own",
  ["Logic and pop-up rules","Choose Every time, press page Save, save Pop-ups, press page Save again and reload",async ({width,r,look,close,check})=>{
    const s=await openStage({seedOffers:false,ordinaryBrowser:true});
    close(()=>s.close());
    const q=await s.quote("Tables",[{headline:"Start",parts:[heading,next()]}]);
    const popup=await s.section("Dialog",[heading,next()],{vertical:"life",display_mode:"popup",headline_text:"Please wait"});
    const path="/dyn/l7/settings?quote="+q.id;
    await s.send("PUT",path,{rules:[{id:"sample",popup,trigger:{kind:"manual"},where:[],once:true}]});
    const p=look(await s.open(width,height(width)));
    await p.goto(admin+"/quotes/"+q.id+"/edit?funnel="+q.funnel);
    const often=p.locator('[data-l7-rule] select[aria-label="How often"]').first();
    const open=async()=>{
      await openPlace(p,"dyn-popups"); await shown(p,"[data-l7-add]:enabled").waitFor();
      await often.waitFor({state:"attached"});
    };
    const pageSave=async()=>{
      await shown(p,"#lg-variant-save").click();
      await shown(p,"#lg-variant-save:enabled").waitFor();
      return clean(await shown(p,"#lg-quote-ok,#lg-quote-error").innerText());
    };
    const once=async()=> (await s.send("GET",path)).rules[0].once;
    await open(); await studioControl(often).select("always",15000);
    r.save={page:await pageSave()};
    r.panel={pending:await often.inputValue()};
    r.store={onceAfterPage:await once()};
    check(/Unsaved changes in Pop-ups.*Save of their own/.test(r.save.page) && r.panel.pending==="always" && r.store.onceAfterPage===true,
      "Page Save should name Pop-ups and leave its draft alone");
    const [reply]=await Promise.all([p.waitForResponse(x=>x.request().method()==="PUT" && x.url().includes("/dyn/l7/settings")),
      shown(p,"[data-l7-save]").click()]);
    r.save.table=reply.status();
    await p.locator("[data-l7-status]").filter({hasText:"Saved"}).first().waitFor();
    r.save.final=await pageSave();
    const before=p.asked.length;
    await p.reload(); await open();
    r.store.onceAfterTable=await once();
    r.panel.reopened=await often.inputValue();
    r.panel.reloadQuestions=p.asked.length-before;
    check(reply.ok() && r.save.final==="Saved." && !r.panel.reloadQuestions && r.panel.reopened==="always" && r.store.onceAfterTable===false,
      "Pop-up Save should persist Every time and clear warnings");
  }]);

// T33’s local worker, connector sinks and payment doubles. Only the initial offers come from the admin API.
type Obj=Data;

const host = "shop.t33.test";
const pixel = "100000000000033";
const emailBox = '[data-lg-section]:visible input[type=email]:visible';
const add = "[data-l9-add]:visible";
const button = (id: string, label: string) => ({ type: "ContinueButton", question_id: id, props: { label } });
const plan = (appId: string, ref: string, name: string, regular: number) =>
  ({ appId, name, ref, introRef: ref + "intro", weeks: 4, price: { regular } });
const main = plan("100000000000000000000001", "price_four", "Four weeks", 2499);
const extra = plan("100000000000000000000002", "price_more", "Coaching", 999);

async function api(db: SqliteDb, method: string, path: string, body?: unknown): Promise<Obj> {
  const out = await call(db, method, "/api/admin/leadgen" + path, body);
  if (out.status >= 300) throw Error(method + " " + path + " " + out.status + " " + JSON.stringify(out.json).slice(0, 500));
  return out.json;
}

async function connect(db: SqliteDb, bindings: Env, quote: string) {
  const path = "/dyn/l11/quotes/" + quote + "/connectors";
  const now = await api(db, "GET", path);
  const choices = (["amplitude", "loops", "facebook_server"] as const).map(key =>
    ({ id: crypto.randomUUID(), preset: PRESETS[key] }));
  const connectors = choices.map(({ id, preset }) => ({
    id, name: preset.label, kind: preset.kind, preset: preset.key,
    ...(preset.facebook ? { facebook: { ...preset.facebook, pixel_ids: [pixel] } }
      : { web: { ...preset.defaults, url: "https://" + preset.key + ".example/events" } }),
  }));
  const plan = DYN_MOMENTS.map(moment => ({ moment, cells: choices.flatMap(({ id, preset }) =>
    (preset.defaultCells[moment] ?? []).map(cell => ({ ...cell, key: crypto.randomUUID(), connector_id: id }))) }))
    .filter(row => row.cells.length);
  for (const { id, preset } of choices) {
    for (const { name } of preset.keyFields) if (name !== "test_event_code") {
      await vaultPut(bindings.DB, bindings, { kind: "connector", id }, name, crypto.randomUUID());
    }
  }
  await api(db, "PUT", path, { v: 1, revision: now.revision, connectors, plan });
}

async function publish(db: SqliteDb, bindings: Env, slug: string, fromLink = false) {
  const forecast = slug === "second" ? "c2" : "c1";
  const product = (p: typeof main, key: string) => ({ key, name: p.name, kind: "subscription", addon: p === extra,
    regular_cents: p.price.regular, interval: { unit: "week", count: 4 }, period: { unit: "week", count: 4 },
    provider_ref: p.ref, app_plan_id: p.appId, labels: [], ...(p === main && { plan_type_label: "4_week" }) });
  const offers = "/dyn/l8/offers";
  const offer = await api(db, "POST", offers, {
    name: "Offer " + slug, provider: "stripe", mode: "live", status: "active", products: [product(main, "new_1"), product(extra, "new_2")],
    price_lists: [], codes: { from_link: false, items: [] }, label_settings: { static: {} },
    settings: { wallets: { apple_pay: false, google_pay: false }, currency: { code: "USD", show: "offer", rates: [] },
      labels: [], ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 } },
    payment_settings: { identity: "email", plan_source: "offer", ltv: { enabled: false }, predicted_value_var: "calc:" + forecast },
  });
  for (const prefix of ["sk", "pk"]) await vaultPut(bindings.DB, bindings, { kind: "product_offer", id: offer.id },
    prefix === "sk" ? "stripe_secret_key" : "stripe_publishable_key", [prefix, "live", "fixture"].join("_"));
  const at = offers + "/" + offer.id;
  const saved = await api(db, "GET", at);

  const screen = async (name: string, components: Obj[]) => (await api(db, "POST", "/sections", { section_name: slug + " " + name,
    activity: "quote_funnel", vertical: "life", headline_text: name, status: "active", continue_mode: "button", content_json: { components } })).id;
  const question = await screen("Goal", [{ type: "FreeTextQuestion", question_id: "q_goal", internal_field: "goal",
    question_key: "goal", answer_type: "string", required: true, props: { label: "Your goal" } }, button("go", "Next")]);
  const email = await screen("Email", [{ type: "EmailInputQuestion", question_id: "q_email", internal_field: "email",
    question_key: "email", answer_type: "string", required: true, props: { label: "Your email" } }, button("go_email", "Continue")]);
  const checkout = (part: typeof main, buy: boolean) => screen(part.name, [{ type: "Checkout", question_id: buy ? "buy" : "more",
    props: { source: { offer: offer.id }, mode: buy ? "buy" : "one_tap", show: { plans: true, summary: buy, payment: buy, guarantee: false },
      plans_look: "theme", price_shown: "total", products: [saved.products.find((p: Obj) => p.name === part.name).key] } }]);
  const sections = [email, await checkout(main, true), await checkout(extra, false),
    await screen("Thanks", [{ type: "TextBlock", question_id: "done", props: { role: "body", text: "All done" } }])];
  const q = await api(db, "POST", "/quotes", { quote_name: "Shop " + slug, activity: "quote_funnel", verticals: ["life"] });
  await markNewerEngine(db, q.funnels[0].public_id);
  await api(db, "PUT", `/funnels/${q.funnels[0].public_id}/frame`, { frame_config_json: { version: 1, template: "centered", progress: { style: "bar" },
    section_slot: { continue_placement: "below_unit" }, back: { style: "text", position: "in_card", label: "Back", history_fallback: false } } });
  await api(db, "PUT", "/variants/" + q.funnels[0].variants[0].public_id, { sections: sections.map((section_id, position) => ({ section_id, position })) });
  await api(db, "PUT", "/quotes/" + q.public_id + "/shared-page", { name: "First", sections: [{ section_id: question, position: 0 }] });
  await api(db, "PUT", "/dyn/l1/variables?quote_id=" + q.public_id, { v: 1, calcs: [{ id: forecast, label: "Forecast", tree: { num: 93 } }], timers: [], samples: {} });
  await api(db, "PUT", "/dyn/l12/flow?quote_id=" + q.public_id, { v: 1,
    ...(fromLink && { prefill: [{ param: "mail", question: "answer:email" }] }) });
  await connect(db, bindings, q.public_id);
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) SELECT 't33', id, 1, ? FROM leadgen_quotes WHERE public_id=?").run(slug, q.public_id);
}

// A complete card field. Confirmation goes to the very same card company the worker used.
const card = `
window.Stripe = () => {
  const confirm = o => window.fixturePay(o.clientSecret || o.elements.secret);
  return {
    elements: options => {
      const fields = {};
      return { secret: options?.clientSecret, getElement: name => fields[name], submit: async () => ({}), update() {},
        create(name) {
          const listeners = {};
          return fields[name] = {
            on(k, fn) { (listeners[k] ??= []).push(fn); return this; }, off() {}, destroy() {}, unmount() {}, update() {}, focus() {},
            mount(el) {
              if (name === 'payment') (typeof el === 'string' ? document.querySelector(el) : el).textContent = 'Fixture card';
              setTimeout(() => {
                listeners.ready?.forEach(fn => fn({}));
                if (name === 'payment') listeners.change?.forEach(fn => fn({complete:true, empty:false, value:{type:'card'}}));
              }, 0);
            }
          };
        }
      };
    },
    createPaymentMethod: async () => ({paymentMethod:{id:'pm_fixture',type:'card',card:{funding:'credit'}}}),
    confirmPayment: confirm, confirmSetup: confirm, confirmCardPayment: secret => window.fixturePay(secret),
    retrievePaymentIntent: secret => window.fixtureRead(secret), retrieveSetupIntent: secret => window.fixtureRead(secret)
  };
};`;

const observe = `
window.calls = [];
window.openPosts = 0;
window.documentId = Math.random();
window.wallSeen = false;
window.addEventListener("paywall_seen", () => window.wallSeen = true);
window.sent = [];
function note(url, body) {
  if (new URL(url, location.href).pathname !== '/lg/dyn/events') return;
  const wall = window.wallSeen || [...document.querySelectorAll('[data-l9-plan],.lg-dyn-pay-submit')].some(el => el.getClientRects().length);
  const entry = {wall, at: performance.now()};
  window.sent.push(entry);
  if (body instanceof Blob) body.text().then(s => entry.data = JSON.parse(s));
  else if (typeof body === "string") entry.data = JSON.parse(body);
  return true;
}
const send = window.fetch;
window.fetch = function(url, init) {
  if (!note(url.url || url, init?.body)) return send.apply(this, arguments);
  window.openPosts++;
  return send.apply(this, arguments).finally(() => window.openPosts--);
};
const beacon = navigator.sendBeacon.bind(navigator);
navigator.sendBeacon = function(url, body) { note(url, body); return beacon(url, body); };
`;
const fb = `
(() => {
const queued = window.fbq?.queue || [];
window.fbq = (...args) => window.calls.push({at:performance.now(), args});
window.fbq.callMethod = window.fbq;
for (const args of queued) window.fbq(...args);
})();
`;

function cache() {
  const store = new Map<string, string>();
  async function get(key: string, how?: string | Obj) {
    const value = store.get(key) ?? null;
    return value && (how === "json" || typeof how === "object" && how.type === "json") ? JSON.parse(value) : value;
  }
  return { get, getWithMetadata: async (k: string, o?: Obj) => ({ value: await get(k, o), metadata: null }),
    put: async (k: string, v: string) => { store.set(k, String(v)); }, delete: async (k: string) => { store.delete(k); },
    list: async ({ prefix = "" } = {}) => ({ keys: [...store.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }) };
}

async function partnerVisit(h:Hand,slug:string){
  const db = createDb();
  let browser: Browser | undefined;
  const side = new checkout.PriceSide([main, extra]);
  const outbound: Obj[] = [], inbound: Obj[] = [], errors: string[] = [];
  const pending = new Set<Promise<unknown>>();
  const bindings = { ...env(db), CACHE: cache(), LEADGEN_CONFIG_SIGNING_KEY: crypto.randomUUID() } as unknown as Env;
  vi.stubEnv("CLOUDFLARE_CF_FETCH_ENABLED", "false");
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    const row: Obj = { at: Date.now(), path: url.pathname, receiver: url.hostname, method: req.method };
    outbound.push(row);
    row.body = await req.clone().text();
    if (row.path.startsWith("/v1/") && !row.body.startsWith("{")) return side.answer(req);
    if (row.body.startsWith("{")) row.data = JSON.parse(row.body);
    return Response.json({ success: true, code: 200, events_received: 1 });
  });
  const server = createServer(async (req, res) => {
    try {
      const parts: Buffer[] = [];
      for await (const chunk of req) parts.push(chunk);
      const body = Buffer.concat(parts);
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) if (v !== undefined) headers.set(k, String(v));
      headers.set("CF-Connecting-IP", "192.0.2.33");
      const request = new Request("http://" + req.headers.host + req.url, { method: req.method, headers, ...(body.length && { body }) });
      Object.defineProperty(request, "cf", { value: { country: "US", regionCode: "NY", region: "New York" } });
      const entry: Obj = { at: Date.now(), path: new URL(request.url).pathname, body: body.toString() };
      inbound.push(entry);
      const reply = await worker.fetch(request as never, bindings as never, { passThroughOnException() {}, props: {},
        waitUntil(p: Promise<unknown>) {
          pending.add(p);
          void p.catch(e => errors.push(String(e))).finally(() => pending.delete(p));
        } } as never);
      entry.status = reply.status;
      res.writeHead(reply.status, [...reply.headers].filter(([k]) => !["strict-transport-security", "content-security-policy"].includes(k)));
      res.end(Buffer.from(await reply.arrayBuffer()));
    } catch (e) { errors.push(String(e)); res.writeHead(500).end(); }
  });
  h.close(async()=>{
    await browser?.close();
    server.closeAllConnections();
    if (server.listening) await new Promise(done => server.close(done));
    await Promise.allSettled([...pending]);
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    db.close();
  });
    addSite(db, "t33", "Shop", "health");
    db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('t33', ?, 'active')").run(host);
    await publish(db, bindings, "first", slug === "link");
    await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
    const origin = "http://" + host + ":" + (server.address() as AddressInfo).port;
    browser = await chromium.launch({ args: ["--host-resolver-rules=MAP *.t33.test 127.0.0.1",
      "--unsafely-treat-insecure-origin-as-secure=" + origin, "--no-proxy-server"] });
    const page = await browser.newPage({ viewport: { width:h.width,height:height(h.width) }, locale: "en-US",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36" });
    h.look(page);
    page.on("pageerror", e => errors.push(e.message));
    await page.exposeFunction("fixturePay", (secret: string) => side.browser("pay", secret, false));
    await page.exposeFunction("fixtureRead", (secret: string) => side.browser("read", secret, false));
    await page.addInitScript(observe);
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin === origin) return route.continue();
      if (url.pathname.endsWith("fbevents.js")) return route.fulfill({ contentType: "application/javascript", body: fb });
      if (url.hostname.startsWith("js.") && route.request().resourceType() === "script") return route.fulfill({ contentType: "application/javascript", body: card });
      return route.abort();
    });
    const mail = "buyer-" + crypto.randomUUID().slice(0, 8) + "@example.com";
    const read = async () => {
      // Drain even after the first navigation, when networkidle may already be set.
      await until(()=>page.evaluate<boolean>("window.openPosts === 0 && window.calls.some(c => c.args.includes('PageView'))"),
        "Waiting for the event posts and first page view");
      while (pending.size) await Promise.allSettled([...pending]);
      const { calls, sent } = await page.evaluate<{ calls: Obj[]; sent: Obj[] }>("({calls:window.calls, sent:window.sent})");
      return events(outbound, inbound, calls, sent);
    };
    await page.goto(origin + "/lg/" + "first" + (slug === "link" ? "?mail=" + encodeURIComponent(mail) : ""));
    await page.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" });
    await page.locator("input:visible, textarea:visible").first().fill("Learning");
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await page.locator(emailBox).waitFor();
    return {page,side,trace:read,mail,errors};
}
function events(out: Obj[], incoming: Obj[], calls: Obj[], sent: Obj[]) {
  const amp: Obj[] = out.filter(r => r.receiver === "amplitude.example").flatMap(r => r.data?.events ?? []);
  const graph: Obj[] = out.flatMap(r => r.data?.data ?? []);
  const pixelCalls = (event: string) => calls.filter(c => c.args[0] === "trackSingle" && c.args[1] === pixel && c.args[2] === event
    || c.args[0] === "track" && c.args[1] === event).map(c => c.args.slice(-2));
  return {
    loops: out.filter(r => r.receiver === "loops.example" && r.data?.eventName === "lead_captured").map(r => r.data),
    // The preset also identifies anonymous page views and quiz completion.
    started: amp.some(e => e.event_type === "page_view"),
    identifies: amp.filter(e => e.event_type === "$identify" && (e.user_properties?.$set?.email !== undefined || e.user_id?.includes("@"))),
    leads: amp.filter(e => e.event_type === "lead"),
    walls: amp.filter(e => e.event_type === "paywall_view"),
    browserLeads: pixelCalls("Lead"), serverLeads: graph.filter(e => e.event_name === "Lead"),
    browserSales: pixelCalls("Purchase"), sales: graph.filter(e => e.event_name === "Purchase"),
    sent, delivered: incoming.filter(r => r.path === "/lg/dyn/events" && r.status >= 200 && r.status < 300),
  };
}
type Trace = ReturnType<typeof events>;
function counts(t: Trace) {
  return [t.loops.length, t.identifies.length, t.leads.length, t.browserLeads.length, t.serverLeads.length];
}
async function proceed(page: Page, email?: string) {
  if (email) await page.locator(emailBox).pressSequentially(email);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await shown(page,pay).waitFor();
}

function emailStep(link:boolean):Step {
  return ["Email before checkout",link?"Open the mail link and press Continue without typing":"Type email, Continue immediately, go Back and Continue again",async h=>{
    const {page:p,trace,mail}=await partnerVisit(h,link?"link":"typed");
    if(link) h.check(await p.locator(emailBox).inputValue()===mail,"Missing email from the link");
    await proceed(p,link?undefined:mail);
    await until(()=>p.evaluate(()=>(globalThis as any).sent.some((x:Data)=>x.data?.envelope?.moment==="paywall_seen")),
      "Paywall view was not reported");
    const t=await trace();
    const given=t.sent.find(x=>x.data?.envelope?.moment==="email_given");
    const before=t.sent.findIndex(x=>x.data?.envelope?.moment==="paywall_seen");
    const view=Math.min(...t.walls.map(x=>x.time));
    const set=t.identifies.filter(x=>x.user_properties?.$set?.email===mail);
    const delivered=t.delivered.some(x=>JSON.parse(x.body).envelope?.event_id===given?.data.envelope.event_id);
    h.r.visitor={screen:await read(p),emailBeforePaywall:given?.wall===false && t.sent.indexOf(given)<before};
    h.r.store={loops:t.loops.length,emailSets:set.length,amplitudeLead:t.leads.length,facebookLead:t.browserLeads.length,
      delivered,leadTime:t.leads[0]?.time,wallTime:view};
    h.check(h.r.visitor.emailBeforePaywall && given?.data.envelope.props.email===mail && delivered &&
      t.loops[0]?.email===mail && String(counts(t))==="1,2,1,1,0" && set.length===1 && Number.isFinite(view) &&
      [...t.identifies,...t.leads].every(x=>x.time<=view),"Lead missing, duplicated or sent after paywall");
    if(!link){
      await shown(p,"[data-lg-back]").click();
      await p.locator(emailBox).waitFor();
      await proceed(p);
      h.r.store.afterBack=counts(await trace());
      h.check(String(h.r.store.afterBack)==="1,2,1,1,0","Back sent another lead");
    }
  }];
}
order("T33.1","Email before the paywall",w=>emailStep(w===1280));

order("T33.2","Facebook purchase value",
  ["Four week checkout","Enter email, Continue, pay 24.99 and add Coaching",async h=>{
    const {page:p,side,trace,mail}=await partnerVisit(h,"first");
    await proceed(p,mail);
    await p.getByText("Fixture card",{exact:true}).first().waitFor();
    await shown(p,pay).click(); await p.locator(add).waitFor();
    const t=await trace(), [params,options]=t.browserSales[0]??[], sale=t.sales[0];
    const fields=(x?:Data)=>({value:x?.value,actual:x?.actual_amount,currency:x?.currency});
    h.r.visitor={screen:await read(p),pixel:fields(params)};
    h.r.store={server:fields(sale?.custom_data),sameEvent:!!options?.eventID && sale?.event_id===options.eventID};
    h.check(t.sales.length===1 && t.browserSales.length===1 && h.r.store.sameEvent &&
      [params,sale?.custom_data].every(x=>x?.value===93 && x.actual_amount===24.99 && x.currency==="USD"),
      "Expected one matching Purchase for 93 with actual amount 24.99 USD");
    await p.locator(add).click();
    await p.getByText("All done",{exact:true}).waitFor();
    const after=await trace();
    h.r.visitor.finish=await read(p);
    h.r.store.afterExtra={charges:side.charges.map(c=>c.cents),server:after.sales.length,pixel:after.browserSales.length};
    h.check(String(h.r.store.afterExtra.charges)==="2499,999" && after.sales.length===1 && after.browserSales.length===1 &&
      after.sales[0]?.event_id===options?.eventID,"Extra charge missing or another Purchase was sent");
  }]);
function inspectAmount(_: null) {
  const w = globalThis as Obj, doc = w.document;
  const box = doc.querySelector('input[placeholder="Your amount"]');
  if (!box) return null;
  const b = box.getBoundingClientRect(), style = w.getComputedStyle(box);
  const root = box.closest(".lg-currency");
  if (!root || !b.width || !b.height || doc.fonts.status !== "loaded") return null;
  const visible = (e: Obj) => e.getClientRects().length && w.getComputedStyle(e).visibility === "visible" && +w.getComputedStyle(e).opacity > 0;
  const rect = (r: Obj) => ({
    x: Math.round(r.left - b.left), y: Math.round(r.top - b.top),
    width: Math.round(r.width), height: Math.round(r.height),
  });
  const signs = [...root.querySelectorAll(".lg-currency-prefix")].filter(visible).flatMap(el =>
    [...el.childNodes].filter(n => n.nodeType === 3 && n.textContent.trim() === "$").map(n => {
      const range = doc.createRange();
      range.selectNodeContents(n);
      return { ...rect(range.getBoundingClientRect()), color: w.getComputedStyle(el).color };
    }));
  const icons = [...root.querySelectorAll(".lg-amount-icon")].filter(visible).map(el => {
    const svg = el.querySelector("svg"), css = w.getComputedStyle(svg ?? el);
    const source = svg ?? new w.DOMParser().parseFromString(decodeURIComponent(css.maskImage.split(",").slice(1).join(",")
      .replace(/"\)$/, "")), "image/svg+xml").documentElement;
    return { ...rect((svg ?? el).getBoundingClientRect()), color: svg ? css.stroke : css.backgroundColor,
      namespace: source.namespaceURI, paths: [...source.querySelectorAll("path")].map(p => p.getAttribute("d")) };
  });
  const pen = doc.createElement("canvas").getContext("2d");
  const css = box.value ? style : w.getComputedStyle(box, "::placeholder");
  pen.font = css.fontWeight + " " + css.fontSize + " " + css.fontFamily;
  return { icons, signs, width: b.width, height: b.height, value: String(box.value),
    readableText: !!visible(box) && +css.opacity > 0 && !/transparent|, 0\)$/.test(css.color) && parseFloat(css.fontSize) > 0,
    left: parseFloat(style.paddingLeft) + box.clientLeft, right: parseFloat(style.paddingRight),
    text: pen.measureText(box.value || box.placeholder).width, scroll: box.scrollLeft };
}
type Drawing = NonNullable<ReturnType<typeof inspectAmount>>;
const amount = (home: boolean) => [{ type: "CurrencyInputQuestion", answer_type: "currency", question_id: "cash", question_key: "cash", internal_field: "cash",
  required: true, props: { currency: "$", placeholder: "Your amount", label: "Amount", ...(home && { dyn: { field_appearance: { icon: "home" } } }) } }, button("next", "Continue")];

function summaryOf(d:Drawing){
  const prefix=[...d.icons,...d.signs].sort((a,b)=>a.x-b.x);
  const paths=[...leadgenIconSvg("home",20).matchAll(/<path d="([^"]+)"/g)].map(m=>m[1]);
  const fits=d.readableText && !d.scroll && d.text<=d.width-d.left-d.right && prefix.every((x,i)=>
    x.width>0 && x.height>0 && x.x+x.width<=d.left+1 && (i===0 || x.x>=prefix[i-1]!.x+prefix[i-1]!.width-1));
  return {icons:d.icons.length,home:d.icons.length===1 && JSON.stringify(d.icons[0]!.paths)===JSON.stringify(paths),
    dollarSigns:d.signs.length,value:d.value||"Your amount",fits};
}
function iconStep(home:boolean):Step{
  return ["Amount box icon","Select "+(home?"Home":"None")+" under Box icon, Save, reopen and type 1234567",async h=>{
    const {r,width,look,close,check}=h;
    const s=await openStage({seedOffers:false,usVisitor:true,runtimeAssets:true,ordinaryBrowser:true});
    close(()=>s.close());
    const q=await s.quote("Budget",[{headline:"Your budget",parts:amount(!home)},{headline:"Done",parts:[words("Thanks for answering"),next()]}]);
    s.link("one",q.id,null);
    const id=q.sections[0]!, p=look(await s.open(width,height(width)));
    await p.goto(admin+"/sections/"+id+"/edit?quote_id="+q.id+"&funnel="+q.funnel);
    async function icon(){
      await selectPart(p,"cash"); await inspector(p,"Content");
      const row=p.locator('[data-insp-control="part-amount/content/icon-in-the-box"]').first();
      await studioControl(row).reveal();
      return row.locator("select").first();
    }
    const desired=home?"home":"";
    await studioControl(await icon()).select(desired,15000);
    await saveSection(p);
    r.save=p.sent.filter(x=>x.method==="PATCH").map(x=>x.status);
    await p.reload();
    r.panel={boxIcon:await (await icon()).inputValue()};
    r.store={icon:s.stored(id)[0]?.props.dyn?.field_appearance?.icon??""};
    check(r.panel.boxIcon===desired && r.store.icon===desired,"Saved Box icon did not reopen correctly");
    const mode=shown(p,'[data-canvas-switch="'+(width===390?"mobile":"desktop")+'"]');
    if(await mode.isVisible() && await mode.getAttribute("aria-pressed")!=="true") await mode.click();
    await p.locator("#lg-studio-canvas-frame").waitFor({state:"attached"});
    let previous="";
    await until(async()=>{
      const frame=await (await p.locator("#lg-studio-canvas-frame").elementHandle())?.contentFrame();
      const d=await frame?.evaluate(inspectAmount,null).catch(()=>null);
      if(!d){previous="";return false}
      r.canvas=summaryOf(d);
      const key=JSON.stringify(d),same=key===previous;
      previous=key;
      return same;
    },"Amount did not settle in canvas");
    const v=look(await s.open(width,height(width)));
    await v.goto("https://one.test/lg");
    await v.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({state:"attached"});
    const input=v.getByPlaceholder("Your amount");
    await input.waitFor();
    await until(async()=>{
      const d=await v.evaluate(inspectAmount,null);
      return d && d.icons.length===Number(home) && d.signs.length===1;
    },"Amount icon or dollar sign is missing");
    r.visitor={placeholder:summaryOf((await v.evaluate(inspectAmount,null))!)};
    await input.pressSequentially("1234567");
    r.visitor.typed=summaryOf((await v.evaluate(inspectAmount,null))!);
    check([r.canvas,r.visitor.placeholder,r.visitor.typed].every(d=>d.dollarSigns===1 && d.icons===Number(home) && d.home===home && d.fits)
      && r.visitor.typed.value.replaceAll(",","")==="1234567","Wrong icon, clipped digits or overlapping currency sign");
    await h.capture(v);
    await tap(v,"Continue");
    await v.getByText("Thanks for answering").first().waitFor();
    r.store.answer=await v.evaluate("window.__LG_DYN__.vars('answer:cash')");
    check(String(r.store.answer)==="1234567","Stored amount does not match the digits");
    look(p);
  }];
}
order("T33.3","Box icon and amount",iconStep(true),iconStep(false));

order("T45.1","Five Walk reviews",
  ["Customer reviews on Pay","Set Title while open to Show less, Save, reopen, expand SM and MT and close the reviews",async h=>{
    const {width,look,r,check,close}=h;
    const rows:Data[]=JSON.parse(readFileSync(PROD_CONFIG_DIR+"/leadgen_sections.json","utf8"));
    const parts:Data[]=JSON.parse(rows.find(x=>x.id===82)!.content_json).components;
    const at=parts.findIndex(x=>x.props?.text==="Customer reviews");
    const copy=parts.slice(at,at+5),fold=copy[4]!;
    const texts:string[]=[...copy.slice(1,4),...fold.children.slice(1)].map(x=>x.children[3].props.text);
    const s=await openStage({seedOffers:false,usVisitor:true,runtimeAssets:true,ordinaryBrowser:true});
    close(()=>s.close());
    const q=await s.quote("Walk reviews",[{headline:"Pay",parts:[...copy,next()]}]);
    s.link("one",q.id,null);
    const id=q.sections[0]!,p=look(await s.open(width,height(width)));
    await p.goto(admin+"/sections/"+id+"/edit?quote_id="+q.id+"&funnel="+q.funnel);
    async function title(){
      const layers=shown(p,"[data-rail-tab=layers]");
      if(await layers.isVisible() && await layers.getAttribute("aria-selected")!=="true") await layers.click();
      await shown(p,'[data-outline-qid="'+fold.question_id+'"] [data-outline-row]').click();
      const entry=shown(p,'[data-insp-entry="part-foldout"]');
      const view=shown(p,'[data-outline-view="part-foldout"]');
      await until(async()=>await entry.isVisible() || view.isVisible(),"Foldout editor is missing");
      if(!await entry.isVisible()) await view.click();
      await entry.waitFor();
      await inspector(p,"Content");
      return studioControl(entry.locator('[data-insp-control$="/title-while-open"] :is(input,textarea)').first()).reveal();
    }
    const opened="Show less",closed="Read more reviews (2+)";
    const field=await title(); await field.fill(opened); await field.press("Tab");
    await saveSection(p);
    r.save=p.sent.filter(x=>x.method==="PATCH").map(x=>x.status);
    r.store={openTitle:s.stored(id).find(x=>x.question_id===fold.question_id)?.props.dyn.show_as.open_title};
    await p.reload();
    r.panel={titleWhileOpen:await (await title()).inputValue()};
    check(r.panel.titleWhileOpen===opened && r.store.openTitle===opened,"Open title failed to persist");
    r.canvas=await canvas(p,width,"Customer reviews");
    const v=look(await s.open(width,height(width)));
    await v.goto("https://one.test/lg");
    await v.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({state:"attached"});
    const more=v.getByText(/^(?:\.\.\.\s*)?more$/).filter({visible:true});
    r.visitor=[];
    async function review(open:boolean,expanded=-1){
      const order=open?["SM","JK","DR",opened,"MT","AP"]:["SM","JK","DR",closed];
      const expected=texts.slice(0,open?5:3).map((t,i)=>t.length<=160?t:i===expanded?t+" less":t.slice(0,160).trimEnd()+"... more");
      let seen:string[]=[],matches:boolean[]=[];
      try {
        await until(async()=>{
          const text=(await read(v)).replace(/ \.\.\. more/g,"... more");
          seen=text.match(/\b(?:SM|JK|DR|MT|AP)\b|Read more reviews \(2\+\)|Show less/g)??[];
          matches=expected.map(t=>text.includes(clean(t).replace(/ \.\.\. more/g,"... more")));
          return String(seen)===String(order) && matches.every(Boolean);
        },"Review order, cut at 160, or inline expansion is wrong");
      } finally {r.visitor.push({seen,expanded,matchingText:matches})}
    }
    await review(false);
    await more.first().click(); await review(false,0);
    await tap(v,"less"); await review(false);
    await tap(v,closed); await review(true);
    await more.nth(2).click(); await review(true,3);
    await h.capture(v);
    await tap(v,opened); await review(false);
  }]);

const memberPrice={regular:1299};
const success="Payment successful!";
const goOn=(p:Page)=>p.getByRole("button",{name:"Continue",exact:true}).filter({visible:true}).first().click();
async function countPurchases(page:Page,purchases:string[],name:string){
  await page.exposeFunction("handPurchase",()=>{purchases.push(name)});
  await page.addInitScript(()=>{
    const w=globalThis as any;
    if(w.top===w) w.addEventListener("purchase",()=>w.handPurchase());
  });
}
async function welcome(p:Page){
  await p.getByText("Welcome to the shop.",{exact:true}).waitFor();
  await goOn(p);
  await p.getByText("Your membership",{exact:true}).waitFor();
}
async function paid(h:Hand,p:Page,returning=false){
  await p.getByText(success).filter({visible:true}).first().waitFor();
  if(returning) await p.getByRole("button",{name:"Continue",exact:true}).filter({visible:true}).first().waitFor();
  else await p.getByText("Your membership",{exact:true}).waitFor({state:"hidden"});
  const screen=await read(p);
  const plans=await p.locator("[data-l9-plan]:visible,.lg-dyn-pay-submit:visible").count();
  h.check(screen.split(success).length===2 && !/Thanks for your answers|find a match|Four weeks/.test(screen) && !plans,
    "Expected one payment success and no plan or Pay");
  if(returning) h.check(!/\$|Total today|Prices could not load/i.test(screen) && screen.includes("Continue"),
    "Returning buyer should see only success and Continue at Checkout");
  return screen;
}
function membership(lose:boolean,again:boolean):Step{
  return ["Final membership checkout",again?"Pay once, reload, reopen the plain link and press Continue twice":
    lose?"Pay by card and press Try again after losing the reply":"Continue from Welcome and pay by card",async h=>{
    const purchases:string[]=[];
    let submissions=0;
    const shop=await shopFor(h,{typed:memberPrice,charged:memberPrice,terminalCheckout:"single",
      async before(p){
        await countPurchases(p,purchases,"buyer");
        p.on("request",req=>{if(req.method()==="POST" && new URL(req.url()).pathname==="/lg/auction") submissions++});
      },async arrange({side}){manyBuyers(side)}});
    const {page:p,side}=shop;
    await welcome(p);
    await p.getByText("Test card",{exact:true}).waitFor();
    side.loseFinalize=lose;
    await shown(p,pay).click();
    if(lose){
      await tap(p,"Try again");
      h.check(String(side.lostFinalizeStatuses)==="200","Missing successful first finalize");
    }
    h.r.visitor={afterPay:await paid(h,p)};
    const start=side.calls.length, confirmations=side.confirmations;
    if(again){
      await p.reload();
      h.r.visitor.reloaded=await paid(h,p);
      h.check(submissions===1,"Reload submitted the same purchase again");
      await p.goto(shop.address.split("?")[0]!);
      await welcome(p);
      h.r.visitor.reopened=await paid(h,p,true);
      await h.capture(p);
      await goOn(p); h.r.visitor.continued=await paid(h,p);
      h.check(side.confirmations===confirmations && !side.calls.slice(start).some(x=>/^POST api\/v1\/(subscriptions|payment_intents|setup_intents)/.test(x)),
        "The return started another payment");
    }
    h.r.store={charges:side.charges,purchases,submissions};
    h.check(side.charges.length===1 && side.charges[0]?.cents===1299 && purchases.length===1,"Expected one $12.99 purchase");
  }];
}
order("T47.1","The end after payment",membership(true,false));
order("T47.2","A buyer returns",membership(false,true));

order("T55.1","Two open checkouts",
  ["Membership in two tabs","Enter the same email twice, pay in the first tab, switch tabs and Continue",async h=>{
    const purchases:string[]=[];
    const EMAIL="Where can we write to you?", CHECKOUT="Your membership", THANKS="All set, see you inside.";
    const identity="email",email="member@example.com";
    async function prepare(p:Page,tab:string){
      await countPurchases(p,purchases,tab);
      await p.addInitScript(()=>{delete (globalThis as any).__LG_DYN_ACCOUNT__});
    }
    const shop=await shopFor(h,{typed:memberPrice,charged:memberPrice,source:"offer",terminalCheckout:"single",
      before:p=>prepare(p,"first tab"),
      async arrange({ok,shown,quote}){
      const at = "/dyn/l8/offers/" + shown, offer = await ok("GET", at);
      await ok("PUT", at, { ...offer, name: "Shop", payment_settings: { ...offer.payment_settings, identity } });
      const saved = await ok("GET", at);
      if (saved.payment_settings?.identity !== identity || saved.payment_settings?.plan_source !== "offer") throw new Error("SET-UP: the offer didn't keep its settings: " + JSON.stringify(saved.payment_settings));
      const text = (id: string, said: string) => ({ type: "TextBlock", question_id: id, props: { role: "body", text: said } });
      const go = (id: string) => ({ type: "ContinueButton", question_id: id, props: { label: "Continue" } });
      const section = async (name: string, components: unknown[]) => (await ok("POST", "/sections", { section_name: name, activity: "quote_funnel",
        vertical: "life", headline_text: name, status: "active", continue_mode: "button", content_json: { components } })).id as number;
      const first = await section("Email", [text("t55_first", EMAIL), { type: "EmailInputQuestion", question_id: "t55_email", question_key: "email",
        internal_field: "email", answer_type: "string", required: true, props: { label: "Your email" } }, go("t55_go")]);
      const checkout = await section("Checkout", [text("t55_line", CHECKOUT), { type: "Checkout", question_id: "t55_pay", props: { source: { offer: shown }, mode: "buy",
        show: { plans: true, summary: true, payment: true, guarantee: false }, plans_look: "theme", price_shown: "total",
        picked_first: saved.products.find((row: Data) => row.name === "Four weeks").key } }, go("t55_on")]);
      const last = await section("Thanks", [text("t55_thanks", THANKS), go("t55_end")]);
      const { public_id, funnels } = quote as Data;
      await ok("PUT", "/variants/" + funnels[0].variants[0].public_id, { pages: [checkout, last].map(section_id => ({ slots: [{ kind: "fixed", section_id }] })) });
      await ok("PUT", `/quotes/${public_id}/shared-page`, { name: "First", sections: [{ section_id: first, position: 0 }] });
    },
  });
  const second = await shop.page.context().newPage();
    await shop.connect(second,{id:"000000000000000000000001",token:"fixture-buyer",email:"buyer@example.com"});
    await prepare(second,"second tab");
    const {page:first,side}=shop;
    for(const p of [first,second]){
      h.look(p);
      if(p===second) await p.goto(shop.address);
      await p.getByText(EMAIL,{exact:true}).waitFor();
      await shown(p,"input[type=email]").fill(email);
      await goOn(p);
      await p.getByText("Test card",{exact:true}).waitFor();
      await shown(p,pay+":enabled").filter({hasText:"$12.99"}).waitFor();
    }
    await first.bringToFront(); await shown(first,pay).click();
    await first.getByText(THANKS,{exact:true}).waitFor();
    h.r.visitor={payer:await read(first)};
    await second.bringToFront();
    h.r.visitor.other=await paid(h,second,true);
    await h.capture(second);
    await goOn(second);
    await second.getByText(THANKS,{exact:true}).waitFor();
    h.r.visitor.otherAfterContinue=await read(second);
    const attempts=[...(side as any).intents.values()].filter(x=>x.status==="succeeded").length;
    h.r.store={charges:side.charges,subscriptions:side.paidSubscriptions.length,attempts,purchases};
    h.check(side.charges.length===1 && side.charges[0]?.cents===1299 && side.paidSubscriptions.length===1 &&
      attempts===1 && String(purchases)==="first tab","Expected one attempt, purchase, subscription and charge across both tabs");
  }]);

const line = "Renews at {renews_at} every {period}";
function sections(renewal: boolean): NonNullable<checkout.Setup["checkout"]>["sections"] {
  return (offer, first) => {
    if (!first) throw Error("Shop did not save A");
    const screen = (name: string, ...parts: unknown[]) => [
      { type: "TextBlock", question_id: name.toLowerCase() + "_text", props: { role: "body", text: name } },
      ...parts,
      { type: "ContinueButton", question_id: name.toLowerCase() + "_next", props: { label: "Continue" } },
    ];
    return {
      welcome: screen("Welcome"), thanks: screen("Thanks"),
      checkout: [{ name: "Checkout", components: screen("Checkout", {
        type: "Checkout", question_id: "buy", props: {
          source: { offer }, picked_first: first, mode: "buy", plans_look: "theme", price_shown: "total",
          show: { plans: true, summary: true, payment: true, guarantee: false },
          ...(renewal && { plan_cards_look: { line_under_button: line } }),
        },
      }) }],
    };
  };
}


// Keep the first actionable price even if the card changes again before a press.
async function observePrices(p:Page){
  await p.addInitScript(()=>{
    const w=globalThis as any,doc=w.document;
    const all=(selector:string)=>[...doc.querySelectorAll(selector)].filter(e=>e.getClientRects().length && e.checkVisibility());
    const words=(selector:string)=>all(selector).map(e=>e.innerText.trim()).filter(Boolean);
    const frame=()=>{
      const button=all(".lg-dyn-pay-submit:enabled").find(e=>!e.closest('[inert],[aria-disabled="true"]'));
      if(!button){w.requestAnimationFrame(frame);return}
      const selected='[data-l9-plan]:is([aria-checked=true],[aria-selected=true])';
      w.firstOffer={selected:words(selected)[0],selectedBadge:words(selected+" [data-l9-badge]").length,
        selectedCrossed:all(selected+" *").some(e=>w.getComputedStyle(e).textDecorationLine.includes("line-through")),
        button:button.innerText,price:words("[data-l9-plan] [data-l9-price]"),
        total:words("[data-l9-total]"),renewal:words("[data-l9-renewal]"),
        savings:words("[data-l9-badge],[data-l9-discount],[data-l9-save]"),
        crossed:all("[data-l9-plan] *").filter(e=>w.getComputedStyle(e).textDecorationLine.includes("line-through")).map(e=>e.innerText)};
    };
    w.requestAnimationFrame(frame);
  });
}
async function firstOffer(p:Page){
  let result:Data;
  await until(async()=>result=await p.evaluate(()=>(globalThis as any).firstOffer),"No usable Pay button");
  return result!;
}
function saleStep(kind:"expired"|"used up"|"forever"|"repeating"):Step{
  const valid=kind==="forever" || kind==="repeating";
  const label=kind==="expired"?"an expired":kind==="used up"?"a fully redeemed":kind==="forever"?"a permanent":"a three-month";
  return ["Four week sale","Continue with "+label+" coupon and pay the displayed total",async h=>{
    const coupon={valid,duration:valid?kind:"once",duration_in_months:kind==="repeating"?3:null,
      percent_off:50,amount_off:null,currency:null,
      ...(kind==="expired"?{redeem_by:Math.floor(Date.now()/1000)-86400}:kind==="used up"?{times_redeemed:1,max_redemptions:1}:{})};
    const orders:URLSearchParams[]=[];
    const shop=await shopFor(h,{typed:regular,charged:regular,source:kind==="repeating"?"app_account":"offer",sale:{typed:1249,coupon,label:"SAVE {%}"},
      before:observePrices,checkout:{single:true,paypro:false,sections:sections(valid),async reply(){},opened(){},
        confirm:(side,secret)=>side.browser("pay",secret,false),
        async partner(req){
          if(req.method==="POST" && new URL(req.url).pathname==="/v1/subscriptions") orders.push(new URLSearchParams(await req.text()));
        }}});
    const {page:p,side}=shop;
    await goOn(p);
    const view=h.r.visitor=await firstOffer(p);
    const amount=valid?"$12.49":"$24.99";
    h.check(String(view.price)===amount && [view.button,...view.total].every(x=>String(x.match(/\$\d+\.\d\d/g))===amount)
      && view.total.length===1,"First payable card, total and Pay disagree with "+amount);
    h.check(!view.crossed.length && !view.savings.length,
      "Unexpected badge, saving or crossed price");
    if(valid) h.check(String(view.renewal)==="Renews at $12.49 every 4 weeks","Incorrect four week renewal line");
    await h.capture(p);
    await shown(p,pay).click();
    await p.getByText("Thanks",{exact:true}).first().waitFor();
    const form=orders[0],sent=form?.get("discounts[0][coupon]")??form?.get("coupon");
    const recurring=coupon.duration==="forever" || (coupon.duration_in_months??0)>=2;
    const day28=sent==="FIXTURE_SALE" && recurring?shop.plan.price.regular-Math.round(shop.plan.price.regular/2):shop.plan.price.regular;
    h.r.store={coupon:sent??null,charges:side.charges,subscriptions:side.paidSubscriptions.length,day28FromTerms:day28};
    h.check(orders.length===1 && (valid?sent==="FIXTURE_SALE":!orders.some(x=>x.toString().includes("FIXTURE_SALE"))) &&
      side.paidSubscriptions.length===1 && form?.get("items[0][price]")===shop.plan.ref && shop.plan.weeks===4 &&
      side.charges.length===1 && side.charges[0]?.cents===(valid?1249:2499) && day28===(valid?1249:2499),
      "Wrong subscription terms, coupon or charge");
  }];
}
order("T62.1","Expired and exhausted coupons",w=>saleStep(w===390?"expired":"used up"));
order("T62.2","Four week renewal price",w=>saleStep(w===390?"forever":"repeating"));

type Layout = "last" | "split" | "thanks" | "download";
type Checkout = NonNullable<checkout.Setup["checkout"]>;
// The worker TypeScript project has no DOM library. Only used inside Chromium.
type BrowserValue = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const wallet = (page: Page) => page.locator("[data-stand-in-wallet]:visible");
function screens(layout: Layout): Checkout["sections"] {
  return (offer, first) => {
    if (!first) throw Error("Four weeks missing from Shop");
    const screen = (name: string, ...parts: unknown[]) => {
      const id = name.toLowerCase();
      return { name, components: [
        { type: "TextBlock", question_id: id + "_line", props: { role: "body", text: name } },
        ...parts,
        { type: "ContinueButton", question_id: id + "_go", props: { label: "Continue" } },
      ] };
    };
    const checkout = (plans: boolean, payment: boolean) => ({
      type: "Checkout", question_id: plans ? "shop_plans" : "shop_pay",
      props: { source: { offer }, mode: "buy", plans_look: "theme", price_shown: "total",
        ...(plans && { picked_first: first }), show: { plans, payment, summary: payment, guarantee: false } },
    });
    const split = layout === "split";
    const pages = [screen("Checkout", checkout(true, !split), ...(split ? [checkout(false, true)] : []))];
    if (layout === "thanks" || layout === "download") pages.push(screen("Thanks"));
    if (layout === "download") pages.push(screen("Download"));
    return {
      welcome: screen("Email", { type: "EmailInputQuestion", question_id: "shop_email", question_key: "email",
        internal_field: "email", answer_type: "string", required: true, props: { label: "Email" } }).components,
      checkout: pages, thanks: false,
    };
  };
}

// Only the browser sees these events. Keep the counter outside both documents, including during reload.
async function listen(page: Page, purchases: string[], tab: string) {
  await page.exposeFunction("t71Purchase", () => { purchases.push(tab); });
  await page.addInitScript(() => {
    const w = globalThis as BrowserValue;
    if (w.top !== w) return;
    w.__standInCardInput = true;
    w.addEventListener("purchase", () => w.t71Purchase(), true);
    // Install before the funnel can register listeners. Storage itself stays shared and readable.
    w.addEventListener("storage", (event: BrowserValue) => {
      if (!w.t71Held) return;
      event.stopImmediatePropagation();
      w.t71Held.push(event);
    }, true);
  });
}
// Keep the real shared storage. Defer just its notifications to this document, and simulate
// the two browser wake signals separately (Playwright normally disables the back/forward cache).
async function sleep(page: Page) {
  await wallet(page).evaluate(element => {
    const w = globalThis as BrowserValue, doc = w.document;
    w.t71Held = [];
    let hidden = true;
    Object.defineProperties(doc, {
      hidden: { configurable: true, get: () => hidden },
      visibilityState: { configurable: true, get: () => hidden ? "hidden" : "visible" },
    });
    doc.dispatchEvent(new w.Event("visibilitychange", { bubbles: true }));
    w.t71Wake = (how: string) => {
      if (!doc.hidden) throw Error("Tab already woke");
      if (how === "notices") {
        const queue = w.t71Held;
        w.t71Held = undefined;
        for (const event of queue) w.dispatchEvent(new w.StorageEvent("storage", event));
        return queue.length;
      }
      if (how === "wallet") return (element as BrowserValue).confirmApplePay();
      hidden = false;
      if (how === "visible") doc.dispatchEvent(new w.Event("visibilitychange", { bubbles: true }));
      if (how === "memory") w.dispatchEvent(new w.PageTransitionEvent("pageshow", { persisted: true }));
    };
  });
}

async function doubleConfirm(page: Page) {
  // One real tap opens the sheet. Repeat its callback even if the first one disables the button.
  await wallet(page).evaluate(element => {
    const sheet = element as BrowserValue, w = globalThis as BrowserValue;
    const confirm = sheet.confirmApplePay;
    w.t71Times = [];
    sheet.confirmApplePay = () => {
      for (let i = 0; i < 2; i++) {
        w.t71Times.push(w.performance.now());
        confirm();
      }
    };
  });
  await wallet(page).tap();
}

async function lastShop(h:Hand,layout:Layout,slow=false){
  const purchases:string[]=[],email="shop-"+crypto.randomUUID()+"@example.com";
  let buyer!:checkout.Kit["buyer"], receipts=0;
  const shop=await shopFor(h,{typed:memberPrice,charged:memberPrice,wallet:true,source:"offer",
    checkout:{single:true,paypro:false,emailOffer:{name:"Shop",product:checkout.PLAN,ref:"price_fixture4"},
      separatePages:true,sections:screens(layout),confirm:(side,secret,apple)=>side.browser("pay",secret,apple),
      async partner(){},opened(){},async reply(path,status,body){
        if(path==="/lg/dyn/pay/stripe/finalize" && status===200 && JSON.parse(body.toString()).transactionId){
          receipts++; if(slow) await pause(2000);
        }
      }},
    async arrange(kit){buyer=kit.buyer},before:p=>listen(p,purchases,"first")});
  const {page:p,side}=shop;
  async function enter(tab:Page){
    const input=shown(tab,"input[type=email]");
    await input.fill(email); await input.press("Tab"); await goOn(tab);
    await shown(tab,pay+":enabled").filter({hasText:"$12.99"}).waitFor();
    await wallet(tab).waitFor();
  }
  await enter(p);
  async function other(){
    const tab=await p.context().newPage();
    await shop.connect(tab,buyer); h.look(tab);
    await listen(tab,purchases,"second");
    await tab.goto(shop.address,{waitUntil:"domcontentloaded"});
    await enter(tab);
    return tab;
  }
  async function byCard(){
    h.look(p); await p.bringToFront();
    await p.getByLabel("Test card",{exact:true}).fill("4242");
    await shown(p,pay).click();
  }
  function one(way="card"){
    h.r.store={charges:side.charges,subscriptions:side.paidSubscriptions.map(s=>s.price),purchases,receipts};
    h.check(side.charges.length===1 && side.charges[0]?.cents===1299 && side.charges[0]?.way===way &&
      String(h.r.store.subscriptions)==="price_fixture4" && purchases.length===1 && receipts>0,
      "Expected a single $12.99 "+way+" purchase and subscription");
  }
  return {p,byCard,one,other};
}

function historyStep(download:boolean):Step{
  return ["Browser Back after checkout",download?"Pay by card, Continue to Download, press Back twice":"Pay at the last Checkout, press Back then reload",async h=>{
    const {p,byCard,one}=await lastShop(h,download?"download":"last");
    await byCard();
    const destination=async()=>{
      await until(async()=>{
        const text=await read(p);
        return text.includes(download?"Thanks":success) && !/Email|Checkout|Wallet|Pay \$|Four weeks|Download/.test(text);
      },"Did not reach the paid destination");
      return read(p);
    };
    h.r.visitor={afterPayment:await destination()};
    if(download){
      await goOn(p); await p.getByText("Download",{exact:true}).filter({visible:true}).waitFor();
    }
    for(let i=0;i<(download?2:1);i++){
      await p.evaluate(()=>{
        const w=globalThis as any;
        w.beforePaymentSeen=false;
        const frame=()=>{
          if(/Email|Checkout|Wallet|Pay \$|Four weeks/.test(w.document.body.innerText)) w.beforePaymentSeen=true;
          w.watchBack=w.requestAnimationFrame(frame);
        };
        frame();
      });
      await p.goBack({waitUntil:"commit"});
      h.r.visitor["back"+(i+1)]=await destination();
      await pause(750);
      const wrong=await p.evaluate(()=>{
        const w=globalThis as any;
        w.cancelAnimationFrame(w.watchBack);return w.beforePaymentSeen;
      });
      h.check(!wrong && await read(p)===h.r.visitor.afterPayment,"Back exposed a screen from before payment");
    }
    if(!download){await p.reload();h.r.visitor.reload=await destination()}
    one();
  }];
}
order("T71.1","Back after the last checkout",w=>historyStep(w===1280));

order("T71.2","Apple Pay and waking tabs",
  ["Apple Pay with two tabs","Open checkout twice, tap Apple Pay and confirm twice during the delayed receipt",async h=>{
    const {other,one}=await lastShop(h,"thanks",true);
    const p=await other();
    await doubleConfirm(p);
    await p.getByText("Thanks",{exact:true}).filter({visible:true}).waitFor();
    const times:number[]=await p.evaluate(()=>(globalThis as any).t71Times);
    h.r.visitor={screen:await read(p),confirmations:times.length,apartMs:times[1]!-times[0]!};
    h.check(times.length===2 && h.r.visitor.apartMs<=200,"Wallet did not confirm twice within 200 ms");
    one("wallet");
  }],
  ["Sleeping checkout tab","Pay by card in the first tab and wake the other without reloading",async h=>{
    const {p,other,one,byCard}=await lastShop(h,"thanks");
    const idle=await other();
    await sleep(idle);
    await byCard();
    await p.getByText("Thanks",{exact:true}).filter({visible:true}).waitFor();
    h.look(idle); await idle.bringToFront();
    await idle.evaluate(()=>(globalThis as any).t71Wake("visible"));
    h.r.visitor={first:await read(p),awake:await paid(h,idle,true)};
    h.check(!await wallet(idle).count() && await idle.evaluate(()=>typeof (globalThis as any).t71Wake==="function"),
      "Wallet stayed available or the tab reloaded");
    one();
  }]);

const receiver = "https://partner-two.example/lead";
async function makeReceiver({ api }: Store) {
  const samples: { method: string; url: string; body: string }[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    if (request.url !== receiver) throw Error("Unexpected destination " + request.url);
    samples.push({ method: request.method, url: request.url, body: await request.text() });
    return Response.json({ status: "accepted" });
  });
  const { id } = await api("POST", "/offers", {
    offer_name: "Receiver", provider: "Receiver", activity: "quote_funnel", vertical: "life",
    conversion_tracking_method: "s2s_postback", placements: ["pl-receiver"], calls_provider_api: true,
    cap_enabled: false, offer_type: "cpl", bid_source: "static", static_bid_value: 5, static_bid_currency: "USD",
  });
  const path = "/offers/" + id;
  await api("PATCH", path, {
    endpoint_production: receiver, endpoint_staging: receiver, request_method: "POST",
    static_logo_url: "/media/x.png", static_headline: "Receiver",
    send_only_json: { display: "send_only", accept: { kind: "any_ok" } },
  });
  await api("POST", path + "/payload-schemas", {
    schema_json: { version: 1, root: { type: "object", children: [
      { path: "lead.email", name: "email", type: "string", required: false, source: "answer", internal_field: "email" },
    ] } },
    carrier_parse_json: { fields: { carrier_name: "Receiver" } },
  });
  await api("POST", path + "/test", { environment: "production", sample_answers: { email: "sample@example.com" } });
  const offer = await api("GET", path);
  return { id, placement: offer.placements[0].id };
}
function publishStep(score:boolean):Step{
  const on=score?"Details":"Welcome";
  return [on+" email rule","Set Auction, show Email when "+(score?"Score is 7":"Sale has ended is Yes")+", Save, reopen and try to publish Club",async h=>{
    const {width,check,look,r}=h;
    const sales=await startSales();
    h.close(()=>sales.close());
    const store = await sales.empty();
    const { api, db } = store;
    addSite(db, "club", "Club", "health");
    db.prepare("INSERT INTO domains (site_id,hostname,status) VALUES ('club','club.example','active')").run();
    const offer = await makeReceiver(store);
    const page=look(await store.windowFor(true));
    await page.setViewportSize({width,height:height(width)});
    const writes:Data[]=[];
    page.on("response",res=>{
      if(res.request().method()!=="GET" && res.url().includes("/api/admin/")) writes.push({path:new URL(res.url()).pathname.split("/").at(-2),status:res.status()});
    });
    r.save=writes;
    const slug="leads-club";
    page.on("dialog", d => d.accept());
    const op = operator(page, store.editor);
    const q = await api("POST", "/quotes", {
      quote_name: "Quote " + slug, activity: "quote_funnel", verticals: ["life"], status: "active",
    });
    const f = q.funnels[0], variant = f.variants[0];
    await markNewerEngine(db, f.public_id);
    const { id } = await api("POST", "/auctions", { auction_name: "Leads", quote_id: q.id, status: "active" });
    await api("PUT", "/auctions/" + id + "/offers", {
      offers: [{ offer_placement_id: offer.placement, static_order: 0, enabled: true }],
    });

    const question = { question_id: "q_email", question_key: "email", internal_field: "email", answer_type: "string" };
    async function screen(name: string) {
      const email = name === on;
      return api("POST", "/sections", {
        section_name: name, headline_text: name, activity: "quote_funnel", vertical: "life",
        status: "active", continue_mode: "button", content_json: { components: [
          { type: "TextBlock", question_id: "line_" + name, props: { role: "heading", text: name + " screen" } },
          ...(email ? [{ type: "EmailInputQuestion", ...question, required: false, props: { label: "Email" } }] : []),
          { type: "ContinueButton", question_id: "next_" + name, props: { label: "Continue" } },
        ] },
        selected_offers: email ? [offer.id] : [],
        answer_maps: email ? [{ ...question, offer_id: offer.id, offer_payload_field_path: "lead.email",
          provider_expected_type: "string", required_for_offer: false }] : [],
      });
    }
    const welcome = await screen("Welcome"), details = await screen("Details");
    const section = on === "Welcome" ? welcome : details;
    await api("PUT", "/quotes/" + q.public_id + "/shared-page", { sections: [{ section_id: welcome.id, position: 0 }] });
    await api("PUT", "/variants/" + variant.public_id, {
      pages: [{ name: "Details", slots: [{ kind: "fixed", section_id: details.public_id }] }],
    });
    await api("PUT", "/funnels/" + f.public_id + "/frame", { frame_config_json: {
      version: 1, template: "centered", progress: { style: "bar" }, section_slot: { continue_placement: "below_unit" },
      back: { style: "text", position: "in_card", label: "Back", history_fallback: false },
    } });
    await api("PUT", "/dyn/l1/variables?quote_id=" + q.public_id, { v: 1, samples: {},
      calcs: [{ id: "c1", label: "Score", tree: { num: 7 } }],
      timers: [{ id: "t1", label: "Sale", start: welcome.public_id, seconds: 30 }],
    });
    const state = () => db.prepare("SELECT enabled FROM leadgen_site_quotes WHERE quote_id=? AND site_id='club'")
      .get(q.id) as { enabled: number } | undefined;
    await op.board(q.public_id,f.public_id);
    await op.tab("Settings");
    const choice=shown(page,"#lg-auction-id");
    if(await choice.inputValue()!==String(id)){
      await studioControl(choice).select(String(id),15000);
      await op.sends(()=>shown(page,"[data-funnel-settings-save]").click(),/\/variants\//);
    }
    const showRule=async()=>{
      await op.screen(section.public_id,q.public_id);
      await selectPart(page,"q_email"); await op.tab("Show when");
    };
    const pick=(name:string)=>shown(page,'[data-inspector-cond="'+name+'"]');
    await showRule();
    await shown(page,"[data-rules-add-condition]").click();
    await pick("when").selectOption({label:score?"Score (calculation)":"Sale has ended"});
    await pick("op").selectOption("eq");
    if(score){await pick("value").fill("7"); await pick("value").press("Tab")}
    else await shown(page,'[data-inspector-cond="value-enum"],[data-inspector-cond="value-bool"]').selectOption({label:"Yes"});
    await saveSection(page);
    await showRule();
    r.panel={dependsOn:await pick("when").inputValue(),operator:await pick("op").inputValue(),
      value:await (score?pick("value"):shown(page,'[data-inspector-cond="value-enum"],[data-inspector-cond="value-bool"]')).inputValue()};
    const saved=db.prepare("SELECT content_json FROM leadgen_sections WHERE id=?").get(section.id) as Data;
    const email=JSON.parse(saved.content_json).components.find((x:Data)=>x.question_id==="q_email");
    const condition=email.conditional?.conditions?.[0]??email.conditional;
    r.store={condition,auction:db.prepare("SELECT auction_id FROM leadgen_funnel_variants WHERE public_id=?").get(variant.public_id),
      mapped:!!db.prepare("SELECT question_id FROM leadgen_section_answer_maps WHERE section_id=? AND offer_id=? AND mapping_status='complete' AND internal_field='email'").get(section.id,offer.id)};
    check(condition?.when===(score?"dyn:l1:calc_c1":"dyn:l1:timer_t1_ended") && condition?.op==="eq" &&
      String(condition?.value)===(score?"7":"true") && r.panel.dependsOn===condition?.when && r.panel.value===String(condition?.value) &&
      r.store.mapped && r.store.auction.auction_id===id,"Show when, lead mapping or auction lost after save");
    r.canvas=await canvas(page,width,on+" screen");
    await op.board(q.public_id,f.public_id);
    await openPlace(page,"activation"); await op.settle();
    const row=page.locator('details[data-site-id="club"]').first();
    const address=await studioControl(row.locator("[data-site-slug]")).reveal();
    if(await address.isEditable()) await address.fill(slug);
    const tick=row.locator("[data-site-enabled]");
    if(await tick.isEnabled()) await tick.check();
    const save=row.locator("[data-save-activation]");
    if(await save.isEnabled()) await save.click();
    await op.settle();
    const anyway=shown(page,"[data-publish-anyway]");
    if(await anyway.isVisible() && await anyway.isEnabled()){await anyway.click();await op.settle()}
    await op.list(q.public_id,f.public_id);
    const panel=shown(page,'#lg-preflight-panel:is([data-preflight-state="blocked"],[data-preflight-state="pass"])');
    await panel.waitFor();
    r.panel.blockers=await panel.locator(':is([data-problem-severity="error"],[data-preflight-code]) > [data-check-said]:visible').allInnerTexts();
    r.store.enabled=state()?.enabled===1;
    const reasons=r.panel.blockers.filter((x:string)=>(score?/calculation/i:/timer/i).test(x));
    check(!r.store.enabled && !await tick.isChecked() && reasons.length===1 && /lead|email|question|answer|mapped/i.test(reasons[0])
      && !/[.!?]\s+\S/.test(reasons[0]),"First publish should stay off with one clear explanation");
  }];
}
order("T77.1","Show when on a lead question",publishStep(true),publishStep(false));
