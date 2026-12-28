import { mkdirSync } from "node:fs";
import { isDeepStrictEqual as same } from "node:util";
import { it } from "vitest";
import type { Page, Locator, Frame } from "playwright";
import "../src/admin/leadgen/inspector/binder";
import "./helpers/dyn-look-p05-draw"; // register the all-parts fixture theme groups
import { openKit, EDITOR, VISITOR, type Obj } from "./helpers/t02-nothing-lost";
import { saveSection } from "./helpers/dyn-look-section-save";
import offers from "./fixtures/prod-config-fixture/leadgen_dyn_product_offers.json";

type Width = 390 | 1280;
type Kit = Awaited<ReturnType<typeof openKit>>;
type Reading = {save:any; panel:any; store:any; canvas:any; visitor:any; ERROR?:string};
type Walk = {
  width: Width; r: Reading;
  check: (ok:unknown, why:string) => void;
  use: <T extends Page>(page:T) => T;
  close: (fn:()=>Promise<unknown>) => void;
};
const clean = (v:unknown) => String(v instanceof Error ? v.message : v).replace(/\|/g,"/").replace(/\s+/g," ").trim();
const pause = (ms:number) => new Promise<void>(resolve => setTimeout(resolve,ms));
async function until(test:()=>Promise<unknown>, why:string) {
  for (const end=Date.now()+15000; ; ) {
    if (await test()) return;
    if (Date.now()>=end) throw Error(why);
    await pause(130);
  }
}

// One independent visit per width. Keep all the readings even on a failed check.
function hand(task:string, screen:string, press:string, act:(w:Walk)=>Promise<void>) {
  for (const width of [390,1280] as const) it(task+" "+width+" "+screen, async () => {
    const r:Reading={save:null,panel:null,store:null,canvas:null,visitor:null};
    const errors:string[]=[], cleanup:(()=>Promise<unknown>)[]=[];
    let window:Page|undefined;
    const check=(ok:unknown, why:string)=>{ if(!ok) errors.push(clean(why)); };
    try {
      await act({r,width,check,close:fn=>cleanup.push(fn),use:p=>{
        p.setDefaultTimeout(15000);
        window=p;
        return p;
      }});
    } catch(e) { check(false, clean(e)); }
    try {
      const folder=process.env.DESIGN_PICS;
      if(folder && window && !window.isClosed()) {
        mkdirSync(folder,{recursive:true});
        await window.screenshot({path:folder+"/"+task+"-"+width+".png"});
      }
    } catch(e) { check(false,"Picture failed "+clean(e)); }
    for(const fn of cleanup.reverse()) try {await fn();} catch(e){check(false,clean(e));}
    if(errors.length) r.ERROR=("Step failed because "+errors.join(", ")).slice(0,550);
    const prefix=["HAND",task,screen,width,press].join("|")+"|";
    const json=()=>JSON.stringify(r,null,1).replace(/\n */g," ").replaceAll("|","\\u007c");
    if(prefix.length+json().length>2900) {
      for(const key of ["panel","store","canvas","visitor","save"] as const) {
        const raw=JSON.stringify(r[key]??null);
        if(raw.length>320) r[key]=clean(raw).slice(0,310)+"…";
      }
    }
    if(prefix.length+json().length>2900) {
      for(const key of ["save","panel","store","canvas","visitor","ERROR"] as const) {
        if(r[key]!=null) r[key]=clean(typeof r[key]==="string"?r[key]:JSON.stringify(r[key])).replace(/[\u0000-\u001f]/g," ").slice(0,195);
      }
    }
    process.stdout.write(prefix+json()+"\n");
    if(r.ERROR) throw Error(task+" "+r.ERROR);
  },150000);
}
async function kitFor(w:Walk, opts:Parameters<typeof openKit>[0]={}) {
  const k=await openKit(opts);
  w.close(()=>k.close());
  return k;
}
const studio=(id:string,q:string)=>EDITOR+"/admin/leadgen/sections/"+id+"/edit?quote_id="+q;
const visible=(l:Locator)=>l.filter({visible:true}).first();
const button=(p:Page|Locator,name:string)=>visible(p.getByRole("button",{name,exact:true}));
const pickText=(p:Page|Locator,name:string)=>visible(p.getByText(name,{exact:true})).click();
async function reveal(l:Locator) {
  await l.waitFor({state:"attached"});
  if(await l.isVisible()) return l;
  const tab=l.locator("xpath=ancestor::*[@data-insp-tab][1]");
  if(await tab.count()) {
    const name=await tab.getAttribute("data-insp-tab");
    const b=visible(l.page().locator('[data-insp-tab-btn="'+name+'"]'));
    if(await b.getAttribute("aria-selected")!=="true") await b.click();
  }
  for(const group of await l.locator("xpath=ancestor::details").all())
    if(await group.getAttribute("open")===null) await group.locator(":scope > summary").click();
  await l.waitFor({state:"visible"});
  return l;
}
async function type(l:Locator,value:string) { await l.fill(value); await l.press("Tab"); }
async function save(p:Page,r:Reading) {
  r.save="Pressed section Save";
  const record=(res:import("playwright").Response)=>{if(res.request().method()==="PATCH") r.save=res.status();};
  p.on("response",record);
  try { await saveSection(p); } finally { p.off("response",record); }
  await p.reload();
  await p.locator("#lg-section-save").waitFor();
}
async function canvas(p:Page,width:Width,needle:string, read?:(f:Frame)=>Promise<unknown>) {
  const toggle=p.locator('[data-canvas-switch="'+(width===390?"mobile":"desktop")+'"]:visible').first();
  if(await toggle.isVisible() && await toggle.getAttribute("aria-pressed")!=="true") await toggle.click();
  let last="",result:any;
  await until(async()=>{
    const f=await (await p.$("#lg-studio-canvas-frame"))?.contentFrame();
    if(!f) return false;
    try {
      const text=await f.evaluate(()=> (globalThis as any).document.body.innerText.replace(/\s+/g," ").trim());
      if(!text || !text.includes(needle)) { last=""; return false; }
      result=read ? await read(f) : text.slice(0,350);
      const next=JSON.stringify([text,result]);
      if(result && next===last) return true;
      last=next;
    } catch { last=""; }
    return false;
  },"Canvas did not settle on "+needle);
  return result;
}
const headline={type:"QuestionHeadline",question_id:"title",bind:"section_headline"};
const next={type:"ContinueButton",question_id:"next",props:{label:"Continue"}};
const badge=(doc:Page|Frame)=>doc.evaluate(()=>{
  const g=globalThis as any, el=g.document.querySelector("[data-l9-badge]");
  if(!el?.getBoundingClientRect().width) return null;
  const css=g.getComputedStyle(el);
  return {text:el.innerText,ink:css.color,fill:css.backgroundColor};
});
hand("T02.1","Unchanged plan badge","Edit the Button label and save the other parts untouched",async w=>{
  const {r,width,check,use}=w, k=await kitFor(w);
  const q=await k.quote("Keep every value",[{headline:"Your plan",parts:[headline,
    {type:"Checkout",question_id:"plans",props:{mode:"buy",show:{plans:true,summary:false,payment:false,guarantee:false},
      plans_look:"cards",source:{offer:offers[0]!.public_id},most_popular:"12_week",
      plan_cards_look:{badge_look:"square_tag",badge_colour:"success",badge_text_colour:"brand_primary",size:"regular"}}},next]}]);
  k.live(q);
  const id=q.sections[0]!, before=k.stored(id);
  const visit=use(await k.open(width));
  await visit.goto(VISITOR+"/lg");
  await visit.locator("[data-l9-badge]").first().waitFor();
  const oldInk=await badge(visit);
  const p=use(await k.open(width));
  await p.goto(studio(id,q.id));
  const label=async()=>{
    await part(p,"next");
    await p.locator('[data-insp-tab-btn="Content"]:visible').click();
    return visible(p.locator('[data-insp-control="part-button/content/label"]:visible').locator("input,textarea,[contenteditable=true]"));
  };
  const original=await canvas(p,width,"Your plan",badge);
  check(before.find(part=>part.question_id==="plans")?.props.plan_cards_look?.badge_text_colour==="brand_primary","Starting badge lacks its text colour");
  await type(await label(),"Continue my plan");
  await save(p,r);
  const after=k.stored(id);
  before.find(part=>part.question_id==="next")!.props.label="Continue my plan";
  r.store={onlyLabelChanged:same(before,after),badge:after.find(part=>part.question_id==="plans")?.props.plan_cards_look};
  check(r.store.onlyLabelChanged && r.store.badge?.badge_text_colour==="brand_primary","Save changed an untouched value");
  r.panel=await (await label()).evaluate((el:any)=>el.value??el.innerText);
  check(r.panel==="Continue my plan","Button label lost after reload");
  r.canvas=await canvas(p,width,"Continue my plan",badge);
  use(visit);
  await visit.reload();
  await visit.getByText("Continue my plan",{exact:true}).first().waitFor();
  await visit.locator("[data-l9-badge]").first().waitFor();
  r.visitor=await badge(visit);
  check(same(original,r.canvas)&&oldInk&&same(oldInk,r.visitor),"Plan badge changed colour or vanished");
});

import { startEditor } from "./helpers/dyn-look-p05-editor";
async function layers(p:Page) {
  await p.locator("[data-outline-row]").first().waitFor({state:"attached"});
  if(!await p.locator("[data-outline-row]:visible").count()) await visible(p.locator('[data-rail-tab="layers"]')).click();
}
async function part(p:Page,id:string) {
  await layers(p);
  await visible(p.locator('[data-outline-qid="'+id+'"] [data-outline-row]')).click();
}
hand("T09.1","Floating button opens scratch card","Choose Open scratch card, save and tap once during the float",async w=>{
  const {r,width,check,use}=w, e=await startEditor();
  w.close(()=>e.stop());
  const p=use(e.page), id=e.ids.sections["part-button"]!;
  await p.setViewportSize({width,height:900});
  await p.goto("https://studio.test/admin/leadgen/sections/"+id+"/edit?quote_id="+e.ids.quote);
  const action=async()=>{
    await part(p,"q_allparts_1");
    await e.tab("Content");
    return reveal(p.locator('[data-insp-control="part-button/action/on-tap"] select').first());
  };
  await (await action()).selectOption({label:"Open scratch card"});
  await visible(p.locator("[data-l4-new-popup]",{hasText:"Scratch card made"})).waitFor();
  await save(p,r);
  r.store=e.part("part-button").props.dyn.button_action;
  check(r.store?.do==="popup_open"&&r.store.popup,"No stored pop-up target");
  const selected=(await action()).locator("option:checked");
  await until(async()=>/Scratch card/i.test(await selected.innerText()),"Menu lost Scratch card");
  r.panel=await selected.innerText();
  r.canvas=await canvas(p,width,"Continue");
  // Same saved funnel and pop-ups as the studio's visitor player.
  const html=await p.evaluate(opts=>(globalThis as any).__LG_INSPECTOR__.visitorPage({...opts,signal:new AbortController().signal}),
    {funnel:e.ids.funnel,variant:e.ids.variant,device:width===390?"mobile":"desktop"});
  const v=use(await p.context().browser()!.newPage({viewport:{width,height:900}}));
  await v.route("**/*",route=>new URL(route.request().url()).pathname==="/"?route.fulfill({contentType:"text/html",body:html}):route.abort());
  await v.goto("https://visitor.test/");
  const target=v.locator('[data-question-id="q_allparts_1"]').first();
  await target.waitFor();
  let top:number|undefined;
  await until(async()=>{
    const at=await target.evaluate((el:any)=>{
      if(el.dataset.lgMotion!=="done"||!el.getAnimations().some((a:any)=>a.animationName==="lg-dyn-float"&&a.playState==="running")) return null;
      const b=el.getBoundingClientRect(),x=b.left+b.width/2,y=b.top+b.height/2;
      return {x,y,hit:el.contains(el.ownerDocument.elementFromPoint(x,y))};
    });
    if(!at) return false;
    const moved=top!==undefined&&top!==at.y;
    top=at.y;
    if(!moved) return false;
    if(!at.hit) throw Error("Floating button missed at centre");
    await v.mouse.click(at.x,at.y);
    r.visitor={moving:true,...at};
    return true;
  },"Button never floated after entry");
  const sheet=v.getByRole("dialog");
  await sheet.waitFor();
  r.visitor.open=await sheet.isVisible();
  r.visitor.words=clean(await sheet.innerText()).slice(0,160);
});

// Let the real router store the first press. Delay only its response.
async function holdReply(k:Kit,p:Page,match:(method:string,path:string)=>boolean) {
  let release!:()=>void, held=false;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  const statuses:number[]=[];
  await p.route("**/*",async route=>{
    const req=route.request(),url=new URL(req.url()),method=req.method();
    if(held||!match(method,url.pathname)) return route.fallback();
    held=true;
    const res=await k.ask(url.pathname+url.search,{method,headers:req.headers(),body:req.postData()});
    const body=Buffer.from(await res.arrayBuffer());
    statuses.push(res.status);
    await gate;
    await route.fulfill({body,status:res.status,headers:Object.fromEntries(res.headers)}).catch(()=>{});
  });
  return {release,statuses,waiting:()=>until(async()=>statuses.length,"First save never reached server")};
}
const words=(id:string,text:string)=>({type:"TextBlock",question_id:id,props:{role:"body",text}});
hand("T13.1","Typing during section save","Save for all, type on, press disabled Save and save again after the reply",async w=>{
  const {use,width,r,check}=w,k=await kitFor(w);
  const q=await k.quote("Save in progress",[{headline:"First page",parts:[words("body","Original text here"),next]}]);
  k.live(q);
  const id=q.sections[0]!,p=use(await k.open(width)),saveButton=p.locator("#lg-section-save");
  await p.goto(studio(id,q.id)+"&funnel="+q.funnel);
  const field=async()=>{
    await part(p,"body");
    await visible(p.locator('[data-insp-tab-btn="Content"]')).click();
    return reveal(p.locator('[data-insp-control="part-text/content/text"] textarea').first());
  };
  const first="At first press",later="After first press",box=await field();
  await type(box,first);
  const isWrite=(method:string,path:string)=>method==="PATCH"&&path.endsWith("/sections/"+id);
  let writes=0;
  p.on("request",req=>{if(isWrite(req.method(),new URL(req.url()).pathname)) writes++;});
  const h=await holdReply(k,p,isWrite);
  r.save={first:h.statuses};
  try {
    await saveButton.click();
    await visible(p.locator("[data-insp-save-all]")).click();
    await h.waiting();
    await type(box,later);
    r.panel={off:await saveButton.isDisabled()};
    check(r.panel.off,"Save enabled while waiting");
    await saveButton.scrollIntoViewIfNeeded();
    const b=await saveButton.boundingBox();
    if(!b) throw Error("Save button disappeared while saving");
    await p.mouse.click(b.x+b.width/2,b.y+b.height/2);
  } finally { h.release(); }
  await until(async()=>await saveButton.isEnabled()&&/unsaved changes/i.test(await p.locator("body").innerText()),"No unsaved notice or enabled Save after reply");
  await pause(10000); // the order's no-automatic-save interval
  r.panel.draft=await box.inputValue();
  const shown=await p.locator("body").innerText();
  r.panel.notice=shown.match(/unsaved changes/i)?.[0];
  check(!/^saved\.?$/im.test(shown)&&await saveButton.isEnabled(),"Editor reported Saved or left Save disabled");
  r.store={first:k.stored(id)[0]!.props.text,writes};
  check(writes===1&&r.store.first===first&&r.panel.draft===later&&r.panel.notice,"Later text lost or saved without a press");
  const status=r.save;
  await save(p,r);
  r.save={...status,second:r.save};
  r.store.final=k.stored(id)[0]!.props.text;
  r.panel.reload=await (await field()).inputValue();
  check(r.store.final===later&&r.panel.reload===later,"Second save lost later text");
  r.canvas=await canvas(p,width,later);
  const v=use(await k.open(width));
  await v.goto(VISITOR+"/lg");
  await v.getByText(later,{exact:true}).first().waitFor();
  r.visitor=clean(await v.locator("body").innerText()).slice(0,200);
});

import { openPlace } from "./helpers/quote-tabs";
const quoteUrl=(q:{id:string;funnel:string})=>EDITOR+"/admin/leadgen/quotes/"+q.id+"/edit?funnel="+q.funnel;
const backFrame={version:1,template:"centered",section_slot:{continue_placement:"below_unit"},
  back:{style:"text",position:"in_card",label:"Back",history_fallback:false}};
hand("T19.1","Name and Back label","Save Name, change Back label in Templates while waiting, then save again",async w=>{
  const {use,width,r,check}=w,k=await kitFor(w);
  const q=await k.quote("Walk home",["Start here","Second page"].map(headlineText=>({headline:headlineText,parts:[headline,next]})));
  await k.send("PUT","/funnels/"+q.funnel+"/frame",{frame_config_json:backFrame});
  k.live(q);
  const stored=()=>{
    const row=k.database.prepare("SELECT quote_name,frame_config_json FROM leadgen_quotes q JOIN leadgen_funnels f ON f.quote_id=q.id WHERE f.public_id=?").get(q.funnel) as Obj;
    return {name:row.quote_name,label:JSON.parse(row.frame_config_json).back.label};
  };
  const p=use(await k.open(width));
  await p.goto(quoteUrl(q));
  const name=async()=>{
    await openPlace(p,"builder");
    await visible(p.locator('[data-insp-tab-btn="Name"]')).click();
    return reveal(p.locator('[data-insp-control="fn-board/name/name"] input'));
  };
  const label=async()=>{
    await openPlace(p,"templates");
    await visible(p.locator("[data-template-view=layout]")).click();
    await visible(p.locator("[data-tplbox-pick=back]")).click();
    return reveal(p.locator('[data-frame-key="back.label"]'));
  };
  const save=p.locator("#lg-variant-save"),later="Go back now",title="A longer walk";
  await type(await name(),title);
  const h=await holdReply(k,p,(m,path)=>m!=="GET"&&path.startsWith("/api/admin/leadgen/")&&!/preview|check-save|double-count|\/plan\b|\/compare\b/.test(path));
  const frames:number[]=[];
  p.on("response",res=>{if(res.request().method()==="PUT"&&res.url().endsWith("/frame")) frames.push(res.status());});
  r.save={first:h.statuses,frames};
  try {
    await save.click();
    await h.waiting();
    await type(await label(),later);
  } finally {h.release();}
  const notice=async()=>(await p.locator("body").innerText()).split("\n").find(line=>/unsaved|changed/i.test(line)&&/Templates/i.test(line));
  await until(async()=>await save.isEnabled()&&await notice(),"Changed Templates layout was not named unsaved");
  r.panel={notice:await notice(),draft:await p.locator('[data-frame-key="back.label"]').inputValue()};
  r.store={first:stored()};
  check(r.store.first.name===title&&r.store.first.label==="Back"&&!frames.length&&r.panel.draft===later,"First Save included a later change or lost the draft");
  await save.click();
  await until(async()=>frames.length&&stored().label===later&&await save.isEnabled(),"Second press did not store Back label");
  r.store.second=stored();
  await p.reload();
  r.panel.name=await (await name()).inputValue();
  r.panel.label=await (await label()).inputValue();
  check(r.panel.name===title&&r.panel.label===later,"Name or Label changed on reload");
  const preview=use(await k.open(width));
  await preview.goto(studio(q.sections[1]!,q.id)+"&funnel="+q.funnel);
  r.canvas=await canvas(preview,width,"Second page");
  const v=use(await k.open(width));
  await v.goto(VISITOR+"/lg");
  await pickText(v,"Continue");
  await visible(v.getByText(later,{exact:true})).waitFor();
  r.visitor=clean(await v.locator("body").innerText()).slice(0,220);
});

import { openShop as memberShop, GO, PRICE } from "./helpers/t26-member";
import { closeBrowser } from "./helpers/t07-checkout";
hand("T26.1","Already a member","Pay by card, return as a member, press Pay and Continue",async w=>{
  const {r,width,check,use}=w;
  w.close(closeBrowser);
  const shop=await memberShop({width,after:["create account","extra offer","get the app","last"]});
  w.close(()=>shop.close());
  const p=use(shop.page),pay=visible(p.getByRole("button",{name:/\b(pay|buy|subscribe|purchase|paypal)\b/i}));
  const money=()=>({payments:shop.side.charges.map(x=>x.cents),reports:shop.partner.filter(x=>x.moment==="purchase").length});
  const checkout=async(url:string)=>{
    await shop.empty();
    await p.goto(url);
    await button(p,GO).click();
    await pay.click();
  };
  await checkout(shop.cards);
  await until(async()=>money().reports===1&&shop.painted.at(-1)?.screens.includes("create account"),"First purchase did not reach Create account");
  r.store={before:money()};
  check(same(r.store.before.payments,[PRICE]),"Incorrect initial charge");
  await checkout(shop.address);
  const sentence="You already have an active membership. Open Account to manage your plan instead of checking out again.";
  await until(async()=>shop.painted.at(-1)?.text.includes(sentence)||money().payments.length>1,"Membership sentence never appeared");
  r.visitor={notice:shop.painted.at(-1)?.text.slice(-350),pay:await pay.isVisible()};
  check(!r.visitor.pay&&shop.painted.at(-1)?.text.includes(sentence),"Pay remains or membership message missing");
  const from=shop.painted.length;
  await button(p,"Continue").click();
  await until(async()=>shop.painted.at(-1)?.screens.includes("get the app"),"Continue never reached Get the app");
  r.visitor.path=[...new Set(shop.painted.slice(from).flatMap(x=>x.screens))];
  check(!r.visitor.path.some((s:string)=>["create account","extra offer","last"].includes(s)),"Continue showed an intervening screen");
  await p.reload();
  await until(async()=>/put it on your phone|get the app/i.test(await p.locator("body").innerText()),"Get the app lost on reload");
  r.store.after=money();
  check(same(r.store.before,r.store.after),"Repeat purchase charged or reported");
});

function luminance(rgb: string) {
  const [r, g, b] = rgb.match(/\d+/g)!.map(n => Number(n) / 255).map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
  return .2126 * r! + .7152 * g! + .0722 * b!;
}

// Decode Chromium's screenshot locally. The most common colour is the flat
// backdrop. A computed text colour alone can't rule out invisible letters.
async function pixels(page: Page, png: Buffer) {
  return page.locator("body").evaluate(async (el, data) => {
    const doc = el.ownerDocument, win = doc.defaultView!;
    const bytes = Uint8Array.from(win.atob(data) as string, c => c.charCodeAt(0));
    const bitmap = await win.createImageBitmap(new win.Blob([bytes], { type: "image/png" }));
    const canvas = doc.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const colours = new Map<string, number>();
    for (let i = 0; i < rgba.length; i += 4) {
      const colour = `rgb(${rgba[i]}, ${rgba[i + 1]}, ${rgba[i + 2]})`;
      colours.set(colour, (colours.get(colour) ?? 0) + 1);
    }
    return Array.from(colours).sort((a, b) => b[1] - a[1]);
  }, png.toString("base64"));
}


async function walkPaywall(w:Walk) {
  const k=await kitFor(w,{seedOffers:false,ordinaryBrowser:true,usVisitor:true,hasTouch:true});
  const offer = await k.send("POST", "/dyn/l8/offers", {
    name: "Walk", provider: "stripe", mode: "test", status: "active",
    products: ["Short", "Long"].map((name, i) => ({
      key: "new_" + (i + 1), name, kind: "subscription", addon: false, regular_cents: i ? 2999 : 2499,
      interval: { unit: "week", count: 4 }, period: { unit: "week", count: 4 }, provider_ref: "price_" + name.toLowerCase(), labels: [],
    })),
    price_lists: [], codes: { from_link: false, items: [] },
    settings: { wallets: { apple_pay: false, google_pay: false, paypal: false }, currency: { code: "USD", show: "offer", rates: [] }, labels: [], ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 } },
    payment_settings: { identity: "email", plan_source: "offer" },
  });

  const theme = await k.send("POST", "/themes", {
    name: "Walk at night",
    roles: { brand_primary: "#3157AB", accent: "#DD6611", page_bg: "#1C1F2F",
      card: "#263543", text: "#FFFFFF", success: "#007733", error: "#AA3322" },
    typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
    controls: { field_height: "medium", button_size: "m", corners: "rounded" },
  });

  const q=await k.quote("Night walk",[
    {headline:"Destination",parts:[{type:"FreeTextQuestion",question_id:"destination",question_key:"destination",internal_field:"destination",
      answer_type:"string",required:true,props:{label:"Where to?"}},next]},
    {headline:"Choose a plan",parts:[{type:"ImageBlock",question_id:"walk_logo",props:{source:"auto_logo"}},
      {type:"Checkout",question_id:"walk_checkout",props:{source:{offer:offer.id},mode:"buy",
        show:{plans:true,summary:true,payment:false,guarantee:false},plans_look:"cards",price_shown:"total",plan_cards_look:{tap_action:"picks"}}}]},
    {headline:"Done",parts:[words("finish","Enjoy the walk.")]}]);
  await k.send("PUT","/funnels/"+q.funnel+"/theme",{theme_json:{theme_id:theme.item.id}});
  await k.send("PUT","/funnels/"+q.funnel+"/frame",{frame_config_json:{version:1,template:"centered",header:{enabled:false},
    background:{role:"page_background",style:"flat",image_media_id:null},section_slot:{card:"bare"},back:{position:"below_card"}}});
  k.live(q);
  k.database.prepare("INSERT OR REPLACE INTO site_settings(site_id,key,value) VALUES ('sample','site_name','North Walk')").run();
  const p=w.use(await k.open(w.width));
  await p.goto(VISITOR+"/lg");
  await type(visible(p.getByRole("textbox")),"Mountain trail");
  await button(p,"Continue").click();
  await p.locator("[data-l9-plan]:visible").nth(1).waitFor();
  return p;
}
hand("T36.1","Dark paywall site name","Enter a destination, press Continue and reload the paywall",async w=>{
  const p=await walkPaywall(w);
  const name=visible(p.locator('.lg-image-block[data-source="auto_logo"]').getByText("North Walk",{exact:true}));
  const read=async()=>{
    await name.waitFor();
    const colours=await pixels(p,await name.screenshot({animations:"disabled"}));
    const ink=await name.evaluate((el:any)=>el.ownerDocument.defaultView.getComputedStyle(el).color);
    const background=colours[0]![0],b=luminance(background);
    const ratio=(colour:string)=>(Math.max(luminance(colour),b)+.05)/(Math.min(luminance(colour),b)+.05);
    w.check(background==="rgb(28, 31, 47)"&&ratio(ink)>=4.5&&colours.some(([c])=>ratio(c)>=4.5),"Low contrast or unexpected paywall background");
    return {name:await name.innerText(),ink,background,contrast:ratio(ink).toFixed(2)};
  };
  w.r.visitor={initial:await read()};
  await p.reload();
  w.r.visitor.reload=await read();
});
hand("T36.2","Space above order summary","Press Continue and switch from Short to Long",async w=>{
  const p=await walkPaywall(w);
  const gap=async(plan:string)=>{
    const row=p.locator("[data-l9-summary]:visible > *:visible").first().filter({hasText:plan});
    await row.scrollIntoViewIfNeeded();
    const result=await row.evaluate((el:any)=>{
      const cards=[...el.closest('[data-lg-dyn="Checkout"]').querySelectorAll("[data-l9-plan]")];
      return {row:el.innerText,gap:el.getBoundingClientRect().top-Math.max(...cards.map(c=>c.getBoundingClientRect().bottom))};
    });
    w.check(result.gap>0&&await p.locator("[data-l9-summary]:visible").count()===1,"Missing gap or duplicate summary above "+plan);
    return result;
  };
  w.r.visitor={initial:await gap("Short")};
  await p.locator("[data-l9-plan]:visible").filter({hasText:"Long"}).tap();
  w.r.visitor.selected=await gap("Long");
});

import { yesNo } from "./helpers/t39-stage";
import { defaultVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
const ready=(value:boolean)=>({when:"ready",op:"eq",value});
async function showWhen(p:Page,id:string) {
  await part(p,id);
  await visible(p.locator('[data-insp-tab-btn="Show when"]')).click();
  return visible(p.locator('[data-insp-tab="Show when"]'));
}
hand("T46.1","Hidden parts in Layers","Open the second hidden Stars, read Show when and save four stars",async w=>{
  const {use,r,check,width}=w,k=await kitFor(w);
  const texts=["this morning","this evening","on the weekend"].map((s,i)=>words("words"+i,"Your plan is ready and waiting for you "+s));
  const pair=(type:string,props:Obj)=>[1,2].map(i=>({type,props,question_id:type.toLowerCase()+i}));
  const hidden=[...pair("Visual",defaultVisualProps("bars")),...pair("Rating",{stars:5,colour:"accent",show:"stars"}),...texts]
    .map((row,i)=>({...row,conditional:ready(i%2===0)}));
  const q=await k.quote("Different hidden names",[{headline:"Ready",parts:[yesNo("Ready?","ready"),...hidden,next]}]);
  k.live(q);
  const id=q.sections[0]!,p=use(await k.open(width));
  await p.goto(studio(id,q.id));
  const names=async()=>{
    await layers(p);
    const list=p.locator(".studio-outline-line").filter({has:p.locator("[data-outline-badge]:visible",{hasText:/^when$/})}).locator("[data-outline-row=part]:visible");
    await list.nth(6).waitFor();
    return (await list.allTextContents()).map(s=>clean(s).replace(/^[^\p{L}\p{N}]+/u,"").replace(/\s*\bwhen$/i,"").trim());
  };
  const before=await names();
  r.panel={before};
  check(new Set(before).size===7&&before[1]===before[0]+" · no. 2"&&same(before.slice(2,4),["Stars 5","Stars 5 · no. 2"]),"Hidden parts lack distinct names");
  const tab=await showWhen(p,"rating2");
  r.panel.rule=await visible(tab.locator("[data-insp-rule-summary]")).innerText();
  r.panel.title=await p.locator('[data-insp-entry="part-rating"]:visible > .builder-group > b').innerText();
  check(/Ready\? is No/.test(r.panel.rule)&&/no\. 2$/.test(r.panel.title),"Wrong hidden Stars opened");
  await visible(p.locator('[data-insp-tab-btn="Content"]')).click();
  await (await reveal(p.locator('[data-insp-control="part-rating/content/stars"] select[data-insp-input]').first())).selectOption({label:"4"});
  await save(p,r);
  r.panel.after=(await names()).slice(2,4);
  r.store=k.stored(id).filter(x=>x.type==="Rating").map(x=>[x.props.stars,x.conditional]);
  check(same(r.panel.after,["Stars 5","Stars 4"])&&same(r.store,[[5,ready(true)],[4,ready(false)]]),"Renumbering or saved Stars incorrect");
  r.canvas=await canvas(p,width,"Ready?");
});

import { openShop as trialShop, closeBrowser as closeTrials, TRIAL_DAYS } from "./helpers/dyn-t48-shop";
hand("T48.1","Free trial renewal price","Pick Starter then Morning and press Pay for the free trial",async w=>{
  w.close(closeTrials);
  const s=await trialShop({plans:["T","E"],width:w.width});
  w.close(()=>s.close());
  const p=w.use(s.page),lines:string[]=[];
  const price=(key:string)=>"Renews at "+(key==="T"?"$29.99":"$34.99")+" every 4 weeks";
  w.r.visitor={lines};
  for(const key of ["T","E","T"] as const) {
    const from=lines.length?await s.pick(key):0;
    await until(async()=>s.moments.length>from&&s.moments.at(-1)?.payable&&s.moments.at(-1)?.picked===key,"Pay not enabled for "+key);
    lines.push(s.moments.at(-1)!.line);
    w.check(lines.at(-1)===price(key),"Wrong renewal after picking "+key);
  }
  await visible(p.locator(".lg-dyn-pay-submit")).click();
  await until(async()=>s.moments.at(-1)?.bought,"Trial purchase never completed");
  w.r.visitor.after=s.moments.at(-1)?.text;
  w.r.visitor.wrong=s.moments.filter(x=>x.payable&&x.line!==price(x.picked)).map(x=>x.line).slice(0,4);
  w.r.store={days:s.side.trialDays(),later:s.side.later(),charges:s.side.charges};
  w.check(!w.r.visitor.wrong.length&&s.side.trialDays().includes(TRIAL_DAYS)&&!s.side.charges.length&&
    same(s.side.later(),{cents:2999,currency:"usd",weeks:4}),"Pay allowed a wrong renewal or trial charge");
});

import { setUp } from "./helpers/t37-set-up";
import { addFromSearch } from "./helpers/dyn-look-add-part";
import { addSite } from "./helpers/x06-a2-sqlite";
import { DEFAULT_OFFER_SETTINGS } from "../src/public/leadgen/dynamic/l8/model";
const email={type:"EmailInputQuestion",question_id:"q_email",question_key:"email",internal_field:"email",answer_type:"string",required:true,props:{label:"Email"}};
async function stage(w:Walk) {
  const t=await setUp();
  w.close(()=>t.close());
  await w.use(t.page).setViewportSize({width:w.width,height:900});
  return t;
}
hand("T48.2","Split without payment keys","Save Checkout with Plans split, open check and try turning North on",async w=>{
  const {r,check}=w,t=await stage(w),k=t.kit,p=t.page;
  addSite(k.database as never,"north","North","finance");
  k.database.prepare("INSERT INTO domains (site_id,hostname,status) VALUES ('north','north.example','active')").run();
  const plans=await t.plain("Plans");
  const q=await t.funnel("Split shop",await t.plain("Welcome"),[await t.screen("Email",[email,next]),plans,await t.plain("Thanks")]);
  const club=await k.send("POST","/dyn/l8/offers",{name:"Club",provider:"stripe",mode:"test",status:"active",settings:DEFAULT_OFFER_SETTINGS,
    products:[{name:"Four weeks",kind:"subscription",addon:false,regular_cents:900,interval:{unit:"week",count:4},app_plan_id:"four_weeks",provider_ref:"price_club",labels:[]}],
    price_lists:[],codes:{from_link:false,items:[]}});
  const split=(await k.send("POST","/auctions",{auction_name:"Plans split",quote_id:q.num,status:"active"})).public_id;
  await k.send("PUT","/dyn/l8/auctions/"+split+"/members",{members:[{offer:club.id,share:100}]});
  await t.op.screen(plans.public_id,q.id);
  await addFromSearch(p,"part-checkout");
  await visible(p.locator("#l9-source")).selectOption({label:"Auction · Plans split"});
  await t.op.more("After");
  await visible(p.getByLabel("After payment go to")).selectOption({label:"Thanks"});
  await save(p,r);
  r.store={source:k.stored(plans.public_id).find(x=>x.type==="Checkout")?.props.source};
  check(JSON.stringify(r.store).includes(split),"Split was not stored");
  const findings=await t.list(q);
  r.panel={keys:findings.filter(x=>/Club/.test(x.text)&&/keys?|cannot pay/i.test(x.text))};
  check(r.panel.keys.some((x:Obj)=>x.kind!=="warning"),"No blocking payment key finding for Club");
  const site=async()=>{
    await t.op.board(q.id,q.funnel);
    await openPlace(p,"activation");
    const row=p.locator('[data-site-id="north"]').first();
    const tick=await reveal(row.locator("[data-site-enabled]"));
    return {row,tick};
  };
  const {row,tick}=await site();
  await type(row.locator("[data-site-slug]"),"plans-split");
  const send=row.locator("[data-save-activation]");
  const start=k.sent.length;
  if(await tick.isEnabled()) await tick.check();
  if(await send.isEnabled()) {
    await send.click();
    const anyway=visible(p.locator("[data-publish-anyway]"));
    await until(async()=>await anyway.isVisible()||k.sent.slice(start).some(x=>x.path.includes("/activation/"))||
      /Club.*keys|keys.*Club/i.test(await p.locator("body").innerText()),"No activation response");
    if(await anyway.isVisible()&&await anyway.isEnabled()) await anyway.click();
    await t.op.settle();
  }
  r.save={section:r.save,activation:k.sent.slice(start).filter(x=>x.path.includes("/activation/")).map(x=>x.status)};
  r.panel.refusal=(await p.locator("body").innerText()).split("\n").find(s=>/Club/i.test(s)&&/key|cannot pay/i.test(s));
  r.panel.onAfterReload=await (await site()).tick.isChecked();
  r.store.enabled=k.database.prepare("SELECT enabled FROM leadgen_site_quotes WHERE site_id='north' AND quote_id=?").get(q.num)?.enabled??0;
  check(!r.store.enabled&&!r.panel.onAfterReload&&r.panel.refusal,"Activation not refused with Club named");
});

hand("T58.1","Show when on four text parts","Add four Ready conditions, save, reopen and choose Yes twice then No",async w=>{
  const {r,width,check}=w,t=await stage(w),p=t.page;
  const lines=[
    words("t_body","BODY"),{type:"CategoryLabel",question_id:"t_start",props:{text:"START"}},
    {type:"HelperText",question_id:"t_wait",props:{text:"WAIT"}},{type:"LegalNote",question_id:"t_terms",props:{html:"TERMS"}}
  ];
  const parts=[words("t_ask","Ask"),yesNo("Ready?","ready"),...lines,next];
  const ask=await t.screen("Ask",parts,{continue_timing:null});
  const q=await t.funnel("Rules",await t.plain("Welcome"),[ask]);
  t.kit.live(q);
  await t.op.screen(ask.public_id,q.id);
  const choices=(i:number)=>[["Depends on field","Ready?"],["Condition operator","is"],["Boolean value",i<2?"Yes":"No"]] as const;
  for(const [i,line] of lines.entries()) {
    const tab=await showWhen(p,line.question_id);
    await visible(tab.getByRole("button",{name:/^\+ (Condition|Add a show\/hide rule)$/})).click();
    for(const [name,label] of choices(i)) await visible(tab.getByLabel(name,{exact:true})).selectOption({label});
  }
  await save(p,r);
  const saved=t.kit.stored(ask.public_id);
  const identity=(x:Obj)=>[x.question_id,x.type,x.props?.text??x.props?.html??x.props?.label];
  r.store=saved.slice(2,6).map(x=>[...identity(x),x.conditional]);
  check(same(parts.map(identity),saved.map(identity))&&lines.every((_,i)=>same(saved[i+2]?.conditional,ready(i<2))),"Rules changed words, ids, order or Boolean values");
  r.panel={};
  for(const [i,line] of lines.entries()) {
    const tab=await showWhen(p,line.question_id),values=[];
    for(const [name] of choices(i)) values.push(await visible(tab.getByLabel(name,{exact:true})).locator("option:checked").textContent());
    r.panel[line.question_id]=values;
    check(same(values,choices(i).map(x=>x[1])),"Reopened wrong condition for "+line.question_id);
  }
  r.canvas=await canvas(p,width,"Ready?");
  const v=w.use(await t.kit.open(width,900));
  await v.goto(VISITOR+"/lg");
  await v.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({state:"attached"});
  await visible(v.locator("[data-lg-continue]")).click();
  const screen=v.locator('[data-lg-section]:visible:has([data-lg-question="q_ready"])');
  await screen.waitFor();
  const read=async()=> (await screen.innerText()).match(/\b(BODY|START|WAIT|TERMS)\b/g)?.sort()??[];
  r.visitor=[await read()];
  check(!r.visitor[0].length,"Conditional words visible before an answer");
  for(const name of ["Yes","Yes","No"]) {
    await screen.getByRole("radio",{name,exact:true}).click();
    const want=name==="Yes"?["BODY","START"]:["TERMS","WAIT"];
    await until(async()=>same(await read(),want),"Wrong lines after "+name);
    r.visitor.push(await read());
  }
});

import { openShop, PriceSide, type Setup } from "./helpers/t07-checkout";
type Plan="A"|"B"|"C";
type Run={shown:Plan[];first:Plan;line?:boolean;beside?:boolean};
const line="Renews at {renews_at} every {period}";
function product(name: Plan, weeks: number, regular: number, first?: number) {
  return { name, appId: name, weeks, ref: "price_" + name, introRef: "price_intro_" + name, price: { regular, first } };
}
function layout(run: Run): NonNullable<Setup["checkout"]>["sections"] {
  return (offer, A, B, C) => {
    if (!A || !B || !C) throw Error("Club needs all three saved products");
    const keys = { A, B, C };
    const section = (name: string, part?: unknown) => ({ name, components: [
      { type: "TextBlock", question_id: name + "_title", props: { role: "body", text: name } },
      ...(part ? [part] : []),
      { type: "ContinueButton", question_id: name + "_go", props: { label: "Continue" } },
    ] });
    const checkout = (plans: boolean, payment: boolean) => ({
      type: "Checkout", question_id: plans ? "club_plans" : "club_payment", props: {
        source: { offer }, mode: "buy", show: { plans, payment, summary: false, guarantee: false },
        plans_look: "cards", price_shown: "total",
        ...(plans && { products: run.shown.map(p => keys[p]), picked_first: keys[run.first],
          plan_cards_look: { tap_action: "picks", line_under_button: run.line ? line : "" } }),
      },
    });
    return {
      welcome: section("Welcome", { type: "EmailInputQuestion", question_id: "club_email", question_key: "email",
        internal_field: "email", answer_type: "string", required: true, props: { label: "Email" } }).components,
      checkout: [section("Plans", checkout(true, !!run.beside)), ...(run.beside ? [] : [section("Payment", checkout(false, true))])],
      thanks: section("Thanks").components,
    };
  };
}

interface Card { name: Plan; selected: boolean; crossed: string[]; plain: string[] }
interface View { lines: string[]; cards: Card[] }
// Runs before the visitor script, including on reload. Keep distinct states, even if a
// second render replaces the first before a Playwright assertion could see it.
function watch() {
  const w = globalThis as any, doc = w.document; // eslint-disable-line @typescript-eslint/no-explicit-any
  if (w.top !== w) return;
  type Element = typeof doc.body;
  const visible = (e: Element) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && e.getClientRects().length;
  const views: View[] = [];
  let previous = "";
  function sample() {
    if (!doc.body) return;
    const lines = [...doc.querySelectorAll("[data-l9-renewal]")].filter(visible)
      .map(e => String(e.innerText).replace(/\s+/g, " ").trim()).filter(Boolean);
    const cards = [...doc.querySelectorAll("[data-l9-plan]")].filter(visible).map((e: Element) => {
      const name = e.querySelector("[data-l9-name]")?.innerText.trim() as Plan;
      const selected = e.getAttribute("aria-checked") === "true" || e.getAttribute("aria-selected") === "true";
      const crossed: string[] = [], plain: string[] = [];
      for (const part of [e, ...e.querySelectorAll("*")]) {
        if (!visible(part)) continue;
        let strike = false;
        for (let parent = part; parent; parent = parent.parentElement) {
          if (w.getComputedStyle(parent).textDecorationLine.includes("line-through")) strike = true;
        }
        for (const node of part.childNodes) {
          if (node.nodeType !== 3) continue;
          const text = node.textContent.trim();
          if (strike && text) crossed.push(text);
          else plain.push(...(text.match(/\$[\d,.]+/g) ?? []));
        }
      }
      return { name, selected, crossed, plain };
    });
    const key = JSON.stringify({ lines, cards });
    if (key !== previous) { views.push({ lines, cards }); previous = key; }
  }
  new w.MutationObserver(sample).observe(doc, { subtree: true, childList: true, characterData: true, attributes: true });
  function frame() { sample(); w.requestAnimationFrame(frame); }
  frame();
  w.readClub = () => { sample(); return views; };
}

async function read(page: Page): Promise<View[]> {
  return page.evaluate(() => (globalThis as unknown as { readClub(): View[] }).readClub());
}

async function club(w:Walk,run:Run) {
  const side=new PriceSide([product("B",4,3499,1599),product("A",4,2999,1299),product("C",1,699)]);
  const products=["A","B","C"].map((name,i)=>{
    const item=side.plans.find(x=>x.name===name)!,period={unit:"week",count:item.weeks};
    return {name,key:"new_"+(i+1),kind:"subscription",addon:false,period,interval:period,
      regular_cents:[2499,3999,699][i],first_cents:item.price.first,provider_ref:item.ref,labels:[],
      ...(name==="C"?{renews_into:"new_2"}:{})};
  });
  w.close(closeBrowser);
  const s=await openShop({typed:{regular:2499,first:1299},charged:{regular:2999,first:1299},width:w.width,
    checkout:{single:false,paypro:false,separatePages:true,sections:layout(run),
      emailOffer:{name:"Club",product:"A",ref:"price_A",catalogue:{side,products,app:false}},
      async partner(){},async reply(){},opened(){},confirm(){return {};}},
    async arrange({ok,quote}){await ok("PUT","/funnels/"+(quote.funnels as {public_id:string}[])[0]!.public_id+"/frame",{frame_config_json:backFrame});},
    async before(p){await p.addInitScript(watch);}
  });
  w.close(()=>s.close());
  const p=w.use(s.page);
  await visible(p.locator("input[type=email]")).fill("visitor@example.com");
  await button(p,"Continue").tap();
  await p.locator("[data-l9-plan]:visible").nth(1).waitFor();
  return p;
}
hand("T63.1","Renewal before Payment","Open Plans and tap C which renews into hidden B",async w=>{
  const p=await club(w,{shown:["A","C"],first:"A",line:true});
  const lines=async(price:string)=>{
    const expected=["Renews at $"+price+" every 4 weeks"];
    await until(async()=>{
      w.r.visitor.current=(await read(p)).at(-1);
      return same(w.r.visitor.current?.lines,expected);
    },"Missing or wrong renewal for "+price);
    return (await read(p)).at(-1)?.lines;
  };
  w.r.visitor={};
  w.r.visitor.initial=await lines("29.99");
  await visible(p.locator("[data-l9-name]",{hasText:/^C$/})).tap();
  w.r.visitor.after=await lines("34.99");
  const views=await read(p);
  w.check(views.at(-1)?.cards.some(c=>c.name==="C"&&c.selected)&&!views.some(x=>x.lines.some(s=>/24\.99|39\.99/.test(s))),"Wrong selection or typed renewal appeared");
});
hand("T63.2","Crossed prices on both plans","Open Plans and switch from A to B beside Payment",async w=>{
  const p=await club(w,{shown:["A","B"],first:"A",beside:true});
  const cards=async(key:Plan)=>{
    await until(async()=>{
      const view=(await read(p)).at(-1);
      w.r.visitor.current=view;
      return view?.cards.length===2&&view.cards.some(c=>c.name===key&&c.selected)&&view.cards.every(c=>c.crossed.length);
    },"Both crossed prices not shown with "+key+" picked");
    const all=(await read(p)).at(-1)!.cards;
    for(const c of all) w.check(same(c.crossed,[c.name==="A"?"$29.99":"$34.99"])&&c.plain.includes(c.name==="A"?"$12.99":"$15.99"),"Wrong introductory or crossed price for "+c.name);
    return all;
  };
  w.r.visitor={};
  w.r.visitor.initial=await cards("A");
  await visible(p.locator("[data-l9-name]",{hasText:/^B$/})).tap();
  w.r.visitor.after=await cards("B");
  w.r.visitor.words=clean(await p.locator("body").innerText()).slice(0,160);
});

import { THEME, openStage, editor, visitor, files, tapNext } from "./helpers/t41-stage";
import { png } from "./helpers/media-browser";
import { sectionControl } from "./dyn-section-control";
async function answerBoxes(doc:Frame|Page,pictures:boolean) {
  return doc.evaluate((pictures:boolean)=>{
    const g=globalThis as any,d=g.document,boxes=[];
    for(const value of pictures?["one","moon"]:["false","true"]) {
      const el=[...d.querySelectorAll('button[data-lg-choice="'+value+'"]')].find(x=>x.checkVisibility()&&x.getBoundingClientRect().width);
      if(!el) return null;
      const rect=el.getBoundingClientRect(),css=g.getComputedStyle(el);
      const label=el.innerText.trim();
      if(!pictures) { boxes.push({label,left:rect.left,top:rect.top,right:rect.right,bottom:rect.bottom}); continue; }
      const img=el.querySelector("img");
      if(!img?.naturalWidth) return null;
      const walker=d.createTreeWalker(el,g.NodeFilter.SHOW_TEXT);
      let n;
      while((n=walker.nextNode())&&n.data.trim()!==img.alt) {}
      if(!n) return null;
      const range=d.createRange();
      range.selectNodeContents(n);
      let pill=n.parentElement;
      while(pill!==el&&g.getComputedStyle(pill).backgroundColor==="rgba(0, 0, 0, 0)"&&g.getComputedStyle(pill).backgroundImage==="none") pill=pill.parentElement;
      const box=pill.getBoundingClientRect(),right=rect.right-parseFloat(css.borderRightWidth),left=rect.left+parseFloat(css.borderLeftWidth);
      boxes.push({label,pill:box.width,card:right-left,word:range.getBoundingClientRect().width,
        rightGap:right-box.right,centre:(box.left+box.right-left-right)/2});
    }
    return boxes;
  },pictures);
}
async function answerLayout(w:Walk,pictures:boolean) {
  const {r,width,check,use}=w,s=await openStage({seedOffers:false,usVisitor:true,runtimeAssets:true});
  w.close(()=>s.close());
  const name=pictures?"pictures":"ready";
  const theme=await s.send("POST","/themes",{name,...THEME,button_style:{fill:"fill",layout:pictures?"grid":"list"},
    ...(pictures&&{dyn:{card_look:{label:"pill",picture:"square"}}})},{"X-Look-Version":"1"});
  const choices=[];
  if(pictures) for(const [label,value,colour] of [["I","one",70],["Moon","moon",180]] as const) {
    const key=value+".png",bytes=png(300,300,colour);
    files.set(key,Buffer.from(bytes));
    await s.env.MEDIA.put(key,new Blob([new Uint8Array(bytes)]),{httpMetadata:{contentType:"image/png"}});
    s.db.prepare("INSERT INTO media (filename,storage_key,mime_type,size_bytes,width,height) VALUES (?,?,'image/png',?,300,300)").run(key,key,bytes.length);
    choices.push({label,value,analytics_id:"pic_"+value,image_alt:label,imageMediaId:key});
  }
  const q=pictures?{type:"ImageCardAnswerGrid",question_id:"q_pic",question_key:"picture",internal_field:"picture",required:true,
    answer_type:"enum",props:{dyn:{answer_media:{tile_size:"fill_row"}}},choices}:
    {...yesNo("Ready?","ready"),props:{label:"Ready?",yesLabel:"Yes",noLabel:"No",dyn:{choice_look:{order:"no_first"}}}};
  const sec=await s.section("Question",[words("ask","Question"),q,next]);
  const f=await s.funnel(name,await s.section("Welcome",[words("hello","Welcome"),next]),[sec]);
  await s.send("PUT","/funnels/"+f.funnel+"/theme",{theme_json:{theme_id:theme.item.id}});
  s.link("one",f.id,name);
  const p=use(await editor(s,width)),key=pictures?"part-picture-answers/style/answer-text":"part-yes-no/style/look";
  await p.goto(studio(sec,f.id)+"&funnel="+f.funnel);
  const field=async()=>{
    await part(p,q.question_id!);
    await visible(p.locator('[data-insp-tab-btn="Style"]')).click();
    return reveal(p.locator('[data-insp-control="'+key+'"]').first());
  };
  const selected=async(row:Locator)=>row.evaluate((el:any)=>el.querySelector("select[data-insp-list]")?.selectedOptions[0]?.label??
    el.querySelector('[data-insp-option][aria-pressed=true]')?.getAttribute("data-insp-option"));
  const row=await field(),target=pictures?"Right":"Side by side";
  r.panel={before:await selected(row)};
  const measure=()=>canvas(p,width,"Question",f=>answerBoxes(f,pictures));
  r.canvas={before:await measure()};
  const [a,b]=r.canvas.before;
  check(pictures?[a,b].every(x=>Math.abs(x.centre)<1&&x.pill<x.card):r.panel.before==="Stacked"&&a.bottom<=b.top,"Initial pills or stacked List drawn incorrectly");
  await sectionControl(row,target);
  await save(p,r);
  const props=s.stored(sec).find(x=>x.question_id===q.question_id)!.props;
  r.store=pictures?props.choice_text:props.dyn?.choice_look;
  r.panel.after=await selected(await field());
  check(r.panel.after===target&&(pictures?r.store?.align==="right":r.store?.look==="side_by_side"),"Reopened answer layout differs from selection");
  r.canvas.after=await measure();
  const v=use(await visitor(s,name,width));
  await tapNext(v);
  let last="";
  await until(async()=>{
    r.visitor=await answerBoxes(v,pictures);
    const stable=r.visitor&&JSON.stringify(r.visitor)===last;
    last=JSON.stringify(r.visitor);
    return stable;
  },"Visitor answer boxes did not settle");
  for(const pair of [r.canvas.after,r.visitor]) {
    const [x,y]=pair;
    if(pictures) {
      check(pair.every((b:Obj)=>Math.abs(b.rightGap)<=1&&b.pill<b.card)&&Math.abs(x.pill-y.pill-x.word+y.word)<=1,"Pills fail to hug words at right edge");
      check(Math.abs(a.pill-x.pill)<=1&&Math.abs(b.pill-y.pill)<=1,"Pill widths changed with alignment");
    } else check(x.right<=y.left&&Math.abs(x.top-y.top)<=1,"No and Yes did not share one row");
  }
}
hand("T72.1","Picture answer pills","Set Answer text to Right and save",w=>answerLayout(w,true));
hand("T72.2","Yes and No on List","Change Stacked to Side by side and save",w=>answerLayout(w,false));

import { startShop, closeBrowser as closeShop, go, nickname, FOUR_PLAN, GUIDE, plansOnly, EARLY, EXIT } from "./helpers/dyn-t74-shop";
async function merchant(w:Walk,name:string) {
  w.close(closeShop);
  const shop=await startShop();
  w.close(()=>shop.close());
  const quote=await shop.quote(name);
  const first=await shop.screen("Email",[words("e_words","Your address."),email,...(name==="Leave"?[nickname]:[]),go("e_go")]);
  const pay=await shop.screen("Pay",[words("p_words","Pick a plan."),go("p_go")]);
  const thanks=await shop.screen("Thanks",[words("t_words","Thank you."),go("t_go")]);
  const op=await shop.editor(w.width);
  const p=w.use(op.page);
  return {shop,quote,first,pay,thanks,op,p};
}
const buy=(offer:string,more:Obj={})=>({type:"Checkout",question_id:"p_checkout",
  props:{mode:"buy",source:{offer},show:plansOnly,plans_look:"theme",price_shown:"total",...more}});
hand("T74.1","One-tap add-on auction","Save Add guide on Main then pick Spare and save",async w=>{
  const {shop,quote,first,pay,thanks,op,p}=await merchant(w,"Addons");
  const {r,width,check}=w;
  const club=await shop.offer("Club",[FOUR_PLAN,GUIDE]),lake=await shop.offer("Lake",[FOUR_PLAN,GUIDE]);
  const main=await shop.auction("Main",quote,club.id),spare=await shop.auction("Spare",quote,lake.id);
  const addon=await shop.screen("Section 41",[words("a_words","One more thing."),
    {type:"Checkout",question_id:"a_addon",props:{mode:"one_tap",source:{auction:main},show:plansOnly,plans_look:"theme",price_shown:"total"}},go("a_go")]);
  await shop.send("PATCH","/sections/"+pay.id,{content_json:{components:[words("p_words","Pick a plan."),buy(club.id),go("p_go")]}});
  await shop.lay(quote,first,[pay,addon,thanks]);
  await op.open(addon.ref,quote.ref);
  const select=visible(p.locator("#l9-source"));
  const text=()=>op.control("Button text").locator("input, textarea").first();
  const inspect=async(name:string)=>{
    await op.layer(/Add-on offer/);
    await op.tab("Content");
    await until(async()=>clean(await select.locator("option:checked").textContent())==="Auction · "+name,"Auction selection did not load "+name);
    const mode=await button(p.locator("[data-checkout-mode]:visible"),"One-tap add-on").getAttribute("aria-pressed");
    await op.unfold(/^\s*After\s*$/);
    return {mode,auction:await select.locator("option:checked").textContent(),text:await text().inputValue()};
  };
  r.panel=[await inspect("Main")];
  await type(text(),"Add guide");
  const statuses:number[]=[],stored:Obj[]=[];
  r.store=stored;
  for(const [name,id] of [["Main",main],["Spare",spare]] as const) {
    if(name==="Spare") await select.selectOption({label:"Auction · Spare"});
    await save(p,r);
    statuses.push(r.save);
    const props=shop.stored(addon).find(x=>x.type==="Checkout")!.props;
    stored.push({source:props.source,button:props.texts?.button});
    check(same(props.source,{auction:id})&&props.texts?.button==="Add guide","Stored add-on lost auction or text");
    const panel=await inspect(name);
    r.panel.push(panel);
    check(panel.mode==="true"&&panel.text==="Add guide","Reopened add-on changed mode or button");
  }
  r.save=statuses;
  r.canvas=await canvas(p,width,"One more thing");
});

async function currentPrices(p:Page) {
  return p.evaluate(()=>{
    const g=globalThis as any,price=(e:any)=>/^\$\d+\.\d\d$/.test(String(e.innerText??"").trim());
    return [...g.document.body.querySelectorAll("*")].filter(e=>{
      if(!price(e)||[...e.children].some(price)||!e.checkVisibility({opacityProperty:true,visibilityProperty:true})) return false;
      for(let at=e;at;at=at.parentElement) if(g.getComputedStyle(at).textDecorationLine.includes("line-through")) return false;
      return true;
    }).map(e=>e.innerText.trim());
  });
}
hand("T74.2","Exit offer through the top","Save Text link, leave through the top, claim and reload",async w=>{
  const {shop,quote,first,pay,thanks,op,p}=await merchant(w,"Leave");
  const {width,r,check}=w;
  const club=await shop.offer("Club",[FOUR_PLAN],[EARLY,EXIT]);
  const popup=await shop.screen("Exit pop-up",[headline,
    go("x_claim","Claim",{do:"price_list",list:shop.listKey(club,"Exit"),close_popup:true}),go("x_no","No thanks",{do:"popup_close"})],
    {headline_text:"Wait, {{v:s1}}",display_mode:"popup",dyn:{vars_section:{spans:{s1:{var:"answer:nick"}}}}});
  await shop.lay(quote,first,[pay,thanks]);
  await shop.timers(quote,[{id:"t1",label:"Sale",start:pay.ref,seconds:600}]);
  await shop.send("PATCH","/sections/"+pay.id,{content_json:{components:[words("p_words","Pick a plan."),
    buy(club.id,{timed_list:{list:shop.listKey(club,"Early"),timer:"t1"}}),go("p_go")]}});
  await shop.popupRules(quote,[{id:"leaving",popup:popup.ref,trigger:{kind:"leave_pointer"},where:[pay.ref],once:true,shape:"sheet"}]);
  shop.live(quote);
  await op.open(popup.ref,quote.ref);
  const decline=async()=>{
    await op.layer(/Exit offer/);
    await op.tab("Style");
    return reveal(p.locator('[data-insp-control="part-exit-offer/style/decline-as"]').first());
  };
  await decline();
  await op.choose("Decline","Text link");
  await save(p,r);
  r.store=shop.stored(popup).find(x=>x.question_id==="x_no")?.props.dyn?.button_look;
  r.panel=await (await decline()).evaluate((el:any)=>el.querySelector("select")?.selectedOptions[0]?.label??
    el.querySelector('[aria-pressed=true],label:has(input:checked)')?.innerText);
  check(r.store?.look==="text_link"&&clean(r.panel)==="Text link","Decline style did not persist");
  r.canvas=await canvas(p,width,"No thanks");
  const v=await shop.visitor(quote,width),page=w.use(v.page);
  await v.typeInto("q_email",v.email);
  await v.typeInto("q_nick","Jo");
  await page.mouse.move(width/2,450);
  await v.press("Continue");
  const price=async(value:string)=>{
    await until(async()=>same(await currentPrices(page),[value]),"Expected a single current price of "+value);
    return currentPrices(page);
  };
  r.visitor={before:await price("$19.99")};
  await page.mouse.move(width/2,2,{steps:8});
  await page.mouse.move(width/2,-10);
  const dialog=page.getByRole("dialog");
  await dialog.waitFor();
  const claim=v.named("Claim");
  await claim.waitFor();
  await until(async()=>await claim.evaluate((el:any)=>{
    const h=el.ownerDocument.defaultView.innerHeight;
    while(el.parentElement&&el.parentElement.getBoundingClientRect().height<h-1) el=el.parentElement;
    return Math.round(el.getBoundingClientRect().bottom)===h;
  }),"Offer did not reach the bottom edge");
  r.visitor.sheet=clean(await dialog.innerText());
  r.visitor.underline=await v.named("No thanks").evaluate((el:any)=>[el,...el.querySelectorAll("*")].some(n=>
    n.ownerDocument.defaultView.getComputedStyle(n).textDecorationLine.includes("underline")));
  check(r.visitor.sheet.includes("Wait, Jo")&&r.visitor.underline,"Missing nickname or underlined decline");
  await claim.click();
  await dialog.waitFor({state:"hidden"});
  r.visitor.after=await price("$12.49");
  await page.reload();
  r.visitor.reload=await price("$12.49");
});

function watchBar() {
  const w = globalThis as any, seen: Obj = w.__seen = { pay: 0, bar: 0, special: 0, digits: 0, early: [], clock: "", paint: "" };
  const at = (id: string): Obj | null => {
    const special = w.document.querySelector('[data-question-id="s_special"]'), bar = special?.closest('[data-lg-stick], [data-component-type="Stack"]') ?? null;
    if (id === "s_bar") return bar;
    if (id !== "s_timer") return w.document.querySelector(`[data-question-id="${id}"]`);
    return bar ? (bar as Obj).querySelector("[data-lg-timer-digits]") : null;
  };
  w.__t74at = at;
  const visible = (e: Obj | null) => {
    if (!e?.isConnected || !e.checkVisibility({ visibilityProperty: true })) return false;
    let clear = 1; for (let one: Obj | null = e; one; one = one.parentElement) clear *= Number(w.getComputedStyle(one).opacity);
    const box = e.getBoundingClientRect();
    return clear > 0.01 && box.width > 0 && box.height > 0 && box.bottom > 0 && box.top < w.innerHeight && box.right > 0 && box.left < w.innerWidth;
  };
  const frame = (now: number) => {
    const words = at("p_words");
    if (!seen.pay && words?.checkVisibility()) seen.pay = now;
    if (seen.pay) {
      for (const [name, id] of [["bar", "s_bar"], ["special", "s_special"], ["digits", "s_timer"]] as const) if (!seen[name] && visible(at(id))) {
        seen[name] = now;
        if (name === "digits") seen.clock = at(id)!.innerText.replace(/\s+/g, "");
        if (name === "bar") seen.paint = w.getComputedStyle(at(id)).backgroundColor;
      }
    }
    w.requestAnimationFrame(frame);
  };
  w.requestAnimationFrame(frame);
}

hand("T74.3","Delayed sticky timer bar","Set entrance to None, save an 11.4 second wait and scroll",async w=>{
  const {shop,quote,first,pay,thanks,op,p}=await merchant(w,"Bar");
  const {width,r,check}=w,club=await shop.offer("Club",[FOUR_PLAN]);
  await shop.lay(quote,first,[pay,thanks]);
  await shop.timers(quote,[{id:"t1",label:"Sale",start:pay.ref,seconds:600}]);
  await shop.send("PATCH","/sections/"+pay.id,{content_json:{components:[
    {type:"Stack",question_id:"s_bar",props:{dyn:{stick:{to:"top"}}},children:[words("s_special","Special"),{type:"Timer",question_id:"s_timer",props:{timer_id:"t1"}}]},
    words("p_words","Pick a plan."),buy(club.id),
    ...Array.from({length:12},(_,i)=>words("p_long"+i,"What the plan holds, week by week, and what to expect. ".repeat(width<768?12:28))),go("p_go")]}});
  shop.live(quote);
  await op.open(pay.ref,quote.ref);
  const animation=p.locator('[data-insp-entry="part-sticky"] [data-insp-tab="Animation"]:visible');
  const timing=p.locator('[data-part-start="s_bar"]:visible'),wait=timing.locator("[data-timing-wait] input:enabled");
  const entrance=animation.locator('[data-look-key="motion.in.type"] select:visible');
  const open=async()=>{
    await op.layer(/Sticky bar/);
    await op.tab("Animation");
    await entrance.waitFor();
  };
  await open();
  await entrance.selectOption({label:"None"});
  await animation.locator("[data-part-timing]").click();
  await type(wait,"11.4");
  await save(p,r);
  const savedBar=shop.stored(pay).find(x=>x.question_id==="s_bar");
  r.store={motion:savedBar?.props.dyn?.motion,look:savedBar?.look,stick:savedBar?.props.dyn?.stick};
  check(JSON.stringify(r.store).includes("11.4"),"Wait missing from stored bar");
  await open();
  r.panel={entrance:await entrance.locator("option:checked").textContent()};
  r.canvas=await canvas(p,width,"Pick a plan");
  await animation.locator("[data-part-timing]").click();
  r.panel.wait=await wait.inputValue();
  r.panel.starts=await timing.locator('select[data-timing-starts]:visible,[data-timing-starts] + [data-choice-bar] button[aria-pressed=true]:visible')
    .evaluate((el:any)=>el.selectedOptions?el.selectedOptions[0].text:el.innerText.trim());
  check(r.panel.entrance==="None"&&r.panel.wait==="11.4"&&r.panel.starts==="At time","Timing changed on reload");
  const visit=await shop.visitor(quote,width,page=>page.addInitScript(watchBar)),v=w.use(visit.page);
  await visit.typeInto("q_email",visit.email);
  await visit.press("Continue");
  await v.locator('[data-question-id="p_words"]').waitFor();
  await until(async()=>{
    const seen=await v.evaluate(()=>(globalThis as any).__seen);
    r.visitor=seen;
    return seen.bar&&seen.special&&seen.digits;
  },"Bar, Special or digits never appeared");
  const seen=r.visitor;
  for(const key of ["bar","special","digits"]) {
    seen[key]-=seen.pay;
    check(Math.abs(seen[key]-11400)<50,key+" appeared at "+seen[key]+" ms");
  }
  const seconds=(clock:string)=>{
    const [,m,s]=/(\d+)\D+(\d{2})/.exec(clock)??[];
    return Number(m)*60+Number(s);
  };
  check(Math.abs(seconds(seen.clock)-589)<=1,"Timer started at wrong remaining time");
  await v.mouse.move(width/2,600);
  await v.mouse.wheel(0,900);
  await until(async()=>await v.evaluate(()=>(globalThis as any).scrollY)>850,"Page did not scroll");
  await until(async()=>{
    seen.later=await v.evaluate(()=>String((globalThis as any).__t74at("s_timer")?.innerText??"").replace(/\s+/g,""));
    return seconds(seen.later)<seconds(seen.clock);
  },"Timer did not count down");
  seen.top=await v.evaluate(()=>(globalThis as any).__t74at("s_bar").getBoundingClientRect().top);
  check(Math.round(seen.top)===0,"Sticky bar scrolled away");
});

import { markOlderEngine } from "./helpers/dyn-look-engine-marker";
const bar={type:"ProgressBar",question_id:"q_progress",props:{mode:"percent",percent:40}};

async function seed(kit: Kit) {
  const { send, database } = kit;
  const section = (name: string, id: string, extra: Obj[]) => send("POST", "/sections", {
    section_name: name, headline_text: name, activity: "quote_funnel", vertical: "life", status: "active", continue_mode: "button",
    content_json: { components: [
      { type: "QuestionHeadline", question_id: id + "_title", bind: "section_headline" },
      { type: "TextBlock", question_id: id + "_line", props: { role: "body", text: "A line of text" } },
      ...extra, { type: "ContinueButton", question_id: id + "_go", props: { label: "Continue" } },
    ] },
  });
  const welcome = await section("Welcome", "q_w", []), next = await section("Next", "q_n", [bar]);
  const quote = await send("POST", "/quotes", { quote_name: "Shore", funnel_name: "Bay",
    activity: "quote_funnel", verticals: ["life"], status: "active" });
  const q = quote.public_id, f = quote.funnels[0], funnel = f.public_id;
  await markOlderEngine(database as Parameters<typeof markOlderEngine>[0], funnel);
  const shared = `/quotes/${q}/shared-page`;
  await send((await send("GET", shared)).shared_page ? "PUT" : "POST", shared,
    { name: "Welcome", sections: [{ section_id: welcome.id, position: 0 }] });
  await send("PUT", `/variants/${f.variants[0].public_id}`, { pages: [
    { name: "Next", slots: [{ kind: "fixed", section_id: next.public_id }] },
  ] });
  const frame = `/funnels/${funnel}/frame`;
  await send("PUT", frame, { frame_config_json: { version: 1, template: "centered",
    section_slot: { continue_placement: "below_unit" }, back: { style: "text", position: "in_card", label: "Back", history_fallback: false },
    progress: { style: "bar" }, header: { enabled: true, tagline_source: "own", tagline: "Old" },
  } });

  return {id:q,funnel,frame,section:next.public_id as string};
}
hand("T78.1","Two windows move progress","Confirm Move there in Next while saving a new tagline in Bay",async w=>{
  const {r,check,width,use}=w,k=await kitFor(w,{seedOffers:false}),q=await seed(k);
  const a=use(await k.open(width)),b=use(await a.context().newPage());
  const layout=async()=>{
    await openPlace(a,"templates");
    await visible(a.locator('[data-template-view="layout"]')).click();
    await visible(a.locator('[data-tplbox-pick="progress"]')).click();
    const style=await visible(a.locator('[data-progress-place] [data-insp-control="theme-progress/style/style"] select[data-progress-list]')).inputValue();
    await visible(a.locator('[data-tplbox-pick="logo"]')).click();
    const tag=await reveal(a.locator('[data-tplbox-panel="logo"] [data-frame-key="header.tagline"]'));
    return {style,tag};
  };
  const stored=async()=>{
    const cfg=(await k.send("GET",q.frame)).frame_config;
    return {tagline:cfg.header.tagline,style:cfg.progress.style,bar:k.stored(q.section).some(x=>x.type==="ProgressBar")};
  };
  const frame="/api/admin/leadgen"+q.frame,section="/api/admin/leadgen/sections/"+q.section;
  let release!:()=>void,held=false,layoutOK=false;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  const writes:string[]=[];
  r.save=writes;
  for(const [side,page] of [["Bay",a],["Next",b]] as const) page.on("response",res=>{
    const path=new URL(res.url()).pathname;
    if(res.request().method()==="GET"||![frame,section].includes(path)) return;
    writes.push(side+" "+(path===frame?"layout":"section")+" "+res.status());
    if(page===b&&path===frame&&res.ok()) layoutOK=true;
  });
  await b.route("**/*",async route=>{
    const req=route.request(),path=new URL(req.url()).pathname;
    if(req.method()!=="GET"&&path===frame) { held=true; await gate; }
    if(req.method()!=="GET"&&path===section) check(layoutOK,"Next was written before layout success");
    await route.fallback();
  });
  try {
    await Promise.all([a.goto(quoteUrl(q)),b.goto(studio(q.section,q.id))]);
    const {tag,style}=await layout();
    r.panel={initial:[await tag.inputValue(),style]};
    await type(tag,"New");
    await part(b,"q_progress");
    await (await reveal(b.locator('[data-insp-root] [data-frame-move="q_progress"]').first())).click();
    const question=b.getByRole("dialog",{name:/Move to the page frame of .*Bay/});
    await button(question,"Move there").click();
    await until(async()=>held,"Move never requested the layout");
    await a.locator("#lg-variant-save").click();
    await until(async()=>writes.some(s=>/^Bay layout 2/.test(s))&&await a.locator("#lg-variant-save").isEnabled(),"Bay did not save its tagline");
    r.store={first:await stored()};
    check(same(r.store.first,{tagline:"New",style:"bar",bar:true}),"Held Move affected the first Save");
  } finally {release();}
  const error=b.locator("#lg-section-error");
  await until(async()=>writes.some(s=>/^Next layout /.test(s))&&(writes.some(s=>/^Next section /.test(s))||await error.isVisible()),"Move neither finished nor reported a conflict");
  r.store.final=await stored();
  const kept=r.store.final.bar;
  if(await error.isVisible()) r.panel.refusal=clean(await error.innerText());
  check(r.store.final.tagline==="New","Stale move overwrote the new tagline");
  check(kept?r.store.final.style==="bar"&&writes.includes("Next layout 412")&&!writes.some(s=>s.startsWith("Next section"))&&
    r.panel.refusal==="Not moved. Try again.":layoutOK&&r.store.final.style==="percent","Layout and section disagree after move");
  await a.reload();
  const final=await layout();
  r.panel.reload=[await final.tag.inputValue(),final.style];
  check(same(r.panel.reload,["New",kept?"Thin bar":"Percent"]),"Reopened Bay lost the tagline or progress style");
  await b.goto(studio(q.section,q.id));
  r.canvas=await canvas(b,width,"A line of text",f=>f.evaluate(()=>{
    const d=(globalThis as any).document;
    return {words:d.body.innerText.slice(0,160),bars:d.querySelectorAll('[data-component-type="ProgressBar"]').length};
  }));
  check(r.canvas.bars===Number(kept),"Next canvas disagrees with saved bar count");
});
