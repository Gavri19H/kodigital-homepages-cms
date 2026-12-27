process.env.PART='1';process.env.PARTS='2';process.env.PEEK=process.env.HAND_PICTURES;
// HEAD of every picture run (tools/eyes.sh): the real editor with the redacted fixture. A batch adds cards/<Txx>-look.ts: it(...) blocks that press and call shot(name).
import { readFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { chromium, type Browser, type Page } from "playwright";
import { browserArgs } from "./helpers/browser-args";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import admin from "../src/admin/router";
import { ctxCapture, makeKvStub } from "./helpers/leadgen-analytics-harness";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

// Run the whole served editor (including the palette disclosure and cached widgets).
// Every browser request stays local, using the redacted CMS fixture and the actual routes.
describe("S0PROBE", () => {
  let db: SqliteDb & Pick<DatabaseSync, "exec">;
  let bindings: ReturnType<typeof env>;
  const errors: string[] = [];
  const { kv, store } = makeKvStub();
  const writes: string[] = [];
  let browser: Browser, page: Page;
  function id(table: "sections" | "quotes" | "dyn_product_offers", n: number) {
    const row = db.prepare("SELECT public_id FROM leadgen_" + table + " WHERE id=?").get(n) as { public_id: string };
    return row.public_id;
  }
  beforeEach(() => {
    db = createDb() as typeof db;
    db.exec(snapshotToSql(PROD_CONFIG_DIR));
    store.clear();
    store.set("lg-funnel-themes", readFileSync(PROD_CONFIG_DIR + "/kv/lg-funnel-themes.json", "utf8"));
    bindings = { ...env(db), CACHE: kv };
    writes.length = 0;
  });
  beforeAll(async () => {
    // A live theme save evicts per-site cache prefixes. Keep the theme record outside those sweeps.
    kv.list = async ({ prefix } = {}) => ({
      keys: [...store.keys()].filter(name => name.startsWith(prefix ?? "")).map(name => ({ name })),
      list_complete: true, cacheStatus: null,
    });
    browser = await chromium.launch({ args: browserArgs });
    page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    page.setDefaultTimeout(5000);
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/*", async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin === "https://studio.test" && url.pathname.startsWith("/lg/runtime/")) { // the CMS's own fonts
        const { ctx, promises } = ctxCapture(), reply = await leadgenPublicRouter.request(req.url(), undefined, { ...bindings, EDGE_INNER: "1" }, ctx); await Promise.all(promises);
        return route.fulfill({ status: reply.status, headers: Object.fromEntries(reply.headers), body: Buffer.from(await reply.arrayBuffer()) }); }
      if (url.origin !== "https://studio.test" || !url.pathname.includes("/admin/leadgen/")) return route.abort();
      if (["PATCH", "PUT", "DELETE"].includes(req.method())) writes.push(url.pathname);
      const background: Promise<unknown>[] = [];
      const response = await admin.request(url.pathname + url.search, {
        method: req.method(), headers: req.headers(), body: req.postData() ?? undefined,
      }, bindings, {
        waitUntil: promise => { background.push(promise); }, passThroughOnException() {}, props: {},
        exports: { PublicPage: { purgeTags: async () => ({ success: true, errors: [] }) } },
      });
      await Promise.all(background);
      await route.fulfill({ status: response.status, contentType: response.headers.get("content-type") ?? "text/plain",
        body: Buffer.from(await response.arrayBuffer()) });
    });
  });
  afterEach(async () => {
    await page.goto("about:blank");
    db.close();
    expect(errors.splice(0)).toEqual([]);
  });
  afterAll(async () => { await browser?.close(); });
  const row = (index: number, child?: number) => {
    const path = `components[${index}]` + (child === undefined ? "" : `.children[${child}]`);
    return page.locator(`[data-outline-path="${path}"]:visible`).first();
  };
  const size=async(w:number)=>{ await page.setViewportSize({width:w,height:w===390?844:900}) };
  const press=async(t:string|RegExp)=>{ const r=typeof t==="string"?new RegExp("^\\s*"+t.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")+"\\s*$"):t;
    await page.locator("button:visible,a:visible,summary:visible,[role=tab]:visible").filter({hasText:r}).first().click({timeout:2500}).catch(()=>console.log("SEE not there to press:",String(t))); await page.waitForTimeout(600) };
  const funnel=async(n=16)=>{ await page.goto("https://studio.test/admin/leadgen/quotes/"+id("quotes",n)+"/edit"); await page.waitForTimeout(1200) };
  // A picture, and what can be measured on any screen: sideways scroll, words cut without "…", buttons on two lines, controls over each other.
  const shot=async(n:string)=>{ const w=page.viewportSize()!.width; await page.screenshot({path:process.env.PEEK+"/"+n+"-"+w+".png"});
    // 27 Dec, cycle 37: all five design faults of its two batches stood there before and no order named them. Each picture of today now says which of the eleven rules the screen breaks already.
    { const J:any=await import("./helpers/cms-design").catch(()=>null), root=await page.evaluate(()=>["#lg-quote-editor","[data-builder-studio]","[data-l8-offer]","main"].find(c=>{ const e:any=(globalThis as any).document.querySelector(c); return e&&e.checkVisibility()&&e.getBoundingClientRect().height>40 })??"body");
      if(J) for(const f of await J.judge(page,{root,panelSpacing:false}).catch((e:any)=>[{rule:"NOT MEASURED",says:String(e).slice(0,200)}])) console.log("SEE OLD FAULT "+n+"-"+w+" "+f.rule+": "+f.says.slice(0,220));
      for(const t of await page.evaluate((r:string)=>[...(globalThis as any).document.querySelectorAll(r+" button,"+r+" a,"+r+" summary")].filter((e:any)=>e.checkVisibility()&&(e.innerText||"").trim().length>2&&e.getAttribute("aria-label")&&!e.getAttribute("aria-label").toLowerCase().includes(e.innerText.trim().toLowerCase())).map((e:any)=>e.innerText.trim().slice(0,40)+" is called "+e.getAttribute("aria-label")).concat([...(globalThis as any).document.querySelectorAll(r+" *")].filter((e:any)=>e.checkVisibility()&&[...e.childNodes].some((c:any)=>c.nodeType===3&&c.data.trim().length>3)&&(globalThis as any).getComputedStyle(e).textTransform==="uppercase"&&parseFloat((globalThis as any).getComputedStyle(e).fontSize)>10).map((e:any)=>"capitals: "+e.textContent.trim().slice(0,40))),root)) console.log("SEE OLD FAULT "+n+"-"+w+" Words: "+t); }
    const bad=await page.evaluate(()=>{ const o:string[]=[],D:any=document,name=(e:any)=>(e.innerText||e.getAttribute("aria-label")||e.title||e.id||e.tagName).trim().replace(/\s+/g," ").slice(0,40);
      const W=(globalThis as any).innerWidth,over=D.scrollingElement.scrollWidth-W; if(over>0) o.push("page scrolls sideways by "+over+" px");
      const seen=(e:any)=>{ if(!e.checkVisibility({opacityProperty:true,visibilityProperty:true,contentVisibilityAuto:true})) return false; for(let p=e.parentElement;p;p=p.parentElement) if(p.tagName==="DETAILS"&&!p.open&&!(e.closest("summary")&&e.closest("summary").parentElement===p)) return false; const r=e.getBoundingClientRect(); if(r.width<2||r.height<2||r.bottom<0||r.top>(globalThis as any).innerHeight) return false; const x=D.elementFromPoint(Math.min(W-1,Math.max(0,r.left+r.width/2)),Math.max(0,r.top+r.height/2)); return !!x&&(e.contains(x)||x.contains(e)) };
      // 27 Dec: S0 opened thirty pictures and missed a refusal 7 px beside its box. Now it is measured.
      for(const e of [...D.querySelectorAll("[role=alert],[role=status],.alert,.form-error")].filter(seen)){ if(!(e.innerText||"").trim()) continue; const s=(globalThis as any).getComputedStyle(e); if(!/^rgba\(0, 0, 0, 0\)$|^transparent$|^rgb\(255, 255, 255\)$/.test(s.backgroundColor)||s.textAlign==="right"||s.textAlign==="center"||s.position==="fixed") continue;
        let b=e.previousElementSibling; while(b&&(!b.checkVisibility()||b.getBoundingClientRect().height<2)) b=b.previousElementSibling; if(!b) continue; const f=b.matches("input,select,textarea")?b:b.querySelector("input:not([type=hidden]):not([type=checkbox]):not([type=radio]),select,textarea"); if(!f||!f.checkVisibility()) continue;
        const g=D.createRange(); g.selectNodeContents(e); const off=Math.round(g.getBoundingClientRect().left-f.getBoundingClientRect().left); if(off&&Math.abs(off)<16) o.push("message starts "+off+" px beside its box: "+name(e)) }
      const L=[...D.querySelectorAll("button,a,select,input:not([type=hidden]),summary,[role=tab]")].filter(seen);
      for(const e of L){ const s=(globalThis as any).getComputedStyle(e),t=(e.innerText||"").trim(); if(!t) continue;
        if(e.scrollWidth>e.clientWidth+1&&e.clientWidth>0&&s.overflow!=="visible"&&s.textOverflow!=="ellipsis") o.push("words cut without …: "+name(e));
        if(e.tagName==="BUTTON"&&!e.children.length){ const lh=parseFloat(s.lineHeight)||parseFloat(s.fontSize)*1.3,h=e.clientHeight-parseFloat(s.paddingTop)-parseFloat(s.paddingBottom),g=D.createRange(); g.selectNodeContents(e); const y=new Set([...g.getClientRects()].map((r:any)=>Math.round(r.top/4))); if(y.size>1&&h>lh*1.6) o.push("button on two lines: "+name(e)) } }
      const G=globalThis as any, clip=(e:any)=>{ let r:any=e.getBoundingClientRect(); r={l:r.left,t:r.top,r:r.right,b:r.bottom}; for(let p=e.parentElement;p;p=p.parentElement){ const s=G.getComputedStyle(p); if(s.overflowX!=="visible"||s.overflowY!=="visible"){ const q=p.getBoundingClientRect(); r={l:Math.max(r.l,q.left),t:Math.max(r.t,q.top),r:Math.min(r.r,q.right),b:Math.min(r.b,q.bottom)} } } return r };
      const layer=(e:any)=>{ for(let p=e;p;p=p.parentElement){ const s=G.getComputedStyle(p); if((s.position==="fixed"||s.position==="absolute"||s.position==="sticky")&&p.getBoundingClientRect().height>0) return p } return null };
      const C=L.map(e=>({e,r:clip(e),y:layer(e)}));
      for(let i=0;i<C.length;i++) for(let j=i+1;j<C.length;j++){ const a=C[i],b=C[j]; if(a.y!==b.y||a.e.contains(b.e)||b.e.contains(a.e)) continue; const l=Math.max(a.r.l,b.r.l),r=Math.min(a.r.r,b.r.r),t=Math.max(a.r.t,b.r.t),u=Math.min(a.r.b,b.r.b); if(r-l>3&&u-t>3) o.push("one over the other: "+name(a.e)+" / "+name(b.e)+" at "+Math.round(l)+","+Math.round(t)) }
      // Faults S0 found by eye on 26 Dec (T115): cut at an edge, two controls touching, a setting without its name, a small action filled like a choice.
      for(const {e,r} of C){ const q=e.getBoundingClientRect(); if(q.width<400&&r.r>r.l&&(q.right-r.r>3||r.l-q.left>3)) o.push("cut at the edge: "+name(e)) }
      // The approved page's two numbers in the side panel: 3 px under a name, 9 px above the first name of an open fold or group (27 Dec). The first five places of each, with the count.
      const near:string[]=[],high:string[]=[];
      for(const l of D.querySelectorAll("[data-insp-root] .form-label")){ if(!l.checkVisibility({visibilityProperty:true})||l.getBoundingClientRect().height<2) continue; const r=l.getBoundingClientRect(); let b=l.nextElementSibling; while(b&&(!b.checkVisibility()||b.getBoundingClientRect().height<2)) b=b.nextElementSibling;
        if(b&&b.matches("input,textarea,select,[data-insp-form=joined],[role=radiogroup]")){ const q=b.getBoundingClientRect(); if(q.top>r.top&&q.left<r.right&&Math.abs(q.top-r.bottom-3)>.6) near.push(name(l)+" "+Math.round((q.top-r.bottom)*10)/10) } }
      for(const s of D.querySelectorAll("[data-insp-root] details[open]>summary")){ if(!s.checkVisibility()) continue; let b=s.nextElementSibling; while(b&&(!b.checkVisibility()||b.getBoundingClientRect().height<2)) b=b.nextElementSibling; const l=b&&(b.matches(".form-label")?b:[...b.querySelectorAll(".form-label")].find((x:any)=>x.checkVisibility()&&x.getBoundingClientRect().height>1)); if(!l) continue; const g=l.getBoundingClientRect().top-s.getBoundingClientRect().bottom; if(b.getBoundingClientRect().top-s.getBoundingClientRect().bottom<40&&Math.abs(g-9)>.6&&g<60) high.push(name(s)+" / "+name(l)+" "+Math.round(g*10)/10) }
      if(near.length) o.push("a name isn't 3 px above its box or bar, "+near.length+" places: "+near.slice(0,5).join("; ")); if(high.length) o.push("the first name isn't 9 px under its fold's title, "+high.length+" places: "+high.slice(0,5).join("; "));
      // A box or button on the line of the fold under it (27 Dec, T115: Action / After).
      for(const f of D.querySelectorAll("details,summary,[data-part-fold],hr")){ if(!parseFloat(G.getComputedStyle(f).borderTopWidth)||!f.checkVisibility()) continue; const q=f.getBoundingClientRect(); if(q.width<60) continue;
        for(const {e,r} of C){ if(f.contains(e)||e.contains(f)||e.tagName==="SUMMARY"||!parseFloat(G.getComputedStyle(e).borderBottomWidth)) continue; const v=q.top-r.b; if(v>-3&&v<3&&Math.min(r.r,q.right)-Math.max(r.l,q.left)>8) o.push("touches the line under it: "+name(e)+" / "+name(f)) } }
      for(let i=0;i<C.length;i++) for(let j=i+1;j<C.length;j++){ const a=C[i],b=C[j]; if(a.y!==b.y||a.e.parentElement===b.e.parentElement||a.e.contains(b.e)||b.e.contains(a.e)||[a.e,b.e].some((e:any)=>e.closest("[role=radiogroup],[role=tablist],table,label")||e.tagName==="SUMMARY"||!parseFloat(G.getComputedStyle(e).borderTopWidth))) continue;
        const h=Math.min(a.r.r,b.r.r)-Math.max(a.r.l,b.r.l),v=Math.min(a.r.b,b.r.b)-Math.max(a.r.t,b.r.t); if(h>8&&v>-3&&v<=0||v>8&&h>-3&&h<=0) o.push("touch each other: "+name(a.e)+" / "+name(b.e)) }
      const T:any[]=[],w=D.createTreeWalker(D.body,4),g=D.createRange(); for(let t:any;(t=w.nextNode());){ if(!t.data.trim()||t.parentElement.closest("button,select,option,textarea,script,style")) continue; g.selectNodeContents(t); for(const r of g.getClientRects()) if(r.width>2&&r.height>4) T.push(r) }
      for(const e of D.querySelectorAll("select,textarea,input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=color]):not([type=file]),[role=radiogroup]")){ if(!seen(e)||e.placeholder||e.getAttribute("aria-label")==="Insert a value"||e.closest("[data-studio-topbar],table")) continue; const r=e.getBoundingClientRect(),up=(q:any)=>q.right>r.left&&q.left<r.right&&r.top-q.bottom<14&&q.bottom-r.top<6,side=(q:any)=>q.right<=r.left+2&&r.left-q.right<120&&q.top<r.bottom&&q.bottom>r.top;
        if(!T.some(q=>up(q)||side(q))&&!C.some(c=>c.e!==e&&!e.contains(c.e)&&c.e.matches("select,input,button,textarea")&&(up(c.e.getBoundingClientRect())||side(c.e.getBoundingClientRect())))) o.push("a setting without its name: "+(e.getAttribute("aria-label")||e.id||name(e))) }
      for(const e of L){ const s=G.getComputedStyle(e); if(e.tagName==="BUTTON"&&(e.innerText||"").trim().length<3&&s.backgroundColor==="rgb(27, 58, 92)"&&!["aria-pressed","aria-checked","aria-selected","aria-current"].some(k=>e.getAttribute(k)&&e.getAttribute(k)!=="false")) o.push("an action filled like a choice: "+name(e)) }
      // The canvas draws what a visitor sees (27 Dec, T118: "No logo — set it in Site settings." stood there through 17 reviews). Only the frame, handles and part names are the editor's.
      for(const f of D.querySelectorAll("iframe")){ let d:any=null; try{ d=f.contentDocument }catch{} if(!d||!f.checkVisibility()) continue;
        for(const e of d.querySelectorAll("[data-lg-editor-only],[data-admin-preview-hint],.lg-frame-logo-fallback")) if(e.checkVisibility({opacityProperty:true,visibilityProperty:true})&&e.getBoundingClientRect().height>1&&(e.innerText||"").trim()) o.push("the canvas shows words a visitor never sees: "+name(e)) }
      if(!D.fonts.check("12px Inter")||![...D.fonts].some((x:any)=>/Inter/.test(x.family)&&x.status==="loaded")) o.push("the page isn't drawn in Inter: a font is missing in this run");
      return [...new Set(o)].slice(0,12) });
    console.log("SEE",n+"-"+w+".png",bad.length?bad.join(" | "):"nothing measured wrong") };
// parts: 2
  // One section of the quote, stored in the local copy with these parts before it is opened.
  const put=async(w:number,name:string,parts:any[],before?:()=>Promise<void>)=>{ await size(w); const s=db.prepare("SELECT id, public_id FROM leadgen_sections WHERE section_name LIKE 'Walk %' AND COALESCE(display_mode,'')<>'popup' AND content_json LIKE '%ContinueButton%' ORDER BY id").get() as any;
    await page.goto("https://studio.test/admin/leadgen/sections"); await before?.(); db.prepare("UPDATE leadgen_sections SET section_name=?, headline_text=?, subheadline_text=NULL, content_json=? WHERE id=?").run(name,name,JSON.stringify({components:parts}),s.id);
    await page.goto("https://studio.test/admin/leadgen/sections/"+s.public_id+"/edit?quote_id="+id("quotes",16)); await row(0).waitFor(); await page.waitForTimeout(3000) };
  const api=(method:string,path:string,body?:any)=>page.evaluate(async([m,p,b])=>{ const r=await fetch("/api/admin/leadgen"+p,{method:m,headers:{"content-type":"application/json"},body:b}); return {status:r.status,json:await r.json().catch(()=>null)} as any },[method,path,body?JSON.stringify(body):undefined] as any) as Promise<any>;
  const words=(id:string,text:string,dyn?:any)=>({type:"TextBlock",question_id:id,props:{role:"body",text,...(dyn?{dyn}:{})}}), go={type:"ContinueButton",question_id:"b_go",props:{label:"Continue"}};
  const share=(n:number)=>Number(process.env.PARTS??1)<2||Number(process.env.PART)===n;
  const section=async()=>{ await page.locator("[data-outline-row]:visible").filter({hasText:/^\s*Section/}).first().click({timeout:2500}).catch(()=>console.log("SEE no Section row")); await page.waitForTimeout(500) };
  let offer="";
  const plan=(key:string,name:string,weeks:number,cents:number,ref:string,into?:string)=>({key,name,kind:"subscription",addon:false,regular_cents:cents,interval:{unit:"week",count:weeks},period:{unit:"week",count:weeks},provider_ref:ref,labels:[],...(into?{renews_into:into}:{})});
  const shop=async()=>{ const r=await api("POST","/dyn/l8/offers",{name:"Club",provider:"stripe",mode:"test",status:"active",products:[plan("new_1","4-Week",4,2999,"price_four"),plan("new_2","1-Week",1,1599,"price_one","new_1"),plan("new_3","12-Week",12,7799,"price_twelve","new_1")],price_lists:[],codes:{from_link:false,items:[]},
      settings:{wallets:{apple_pay:false,google_pay:false,paypal:false},currency:{code:"USD",show:"offer",rates:[]},labels:[],ltv:{enabled:false,cache_seconds:0,timeout_ms:2000}},label_settings:{static:{origin:"fixture"}},payment_settings:{identity:"email",plan_source:"offer",ltv:{enabled:false}}}); offer=r.json?.id; const got=await api("GET","/dyn/l8/offers/"+offer); keys=got.json.products.map((p:any)=>p.key); console.log("SEE offer",r.status,keys.join()) };
  let keys:string[]=[];
  const pay=(look:string)=>[words("p_words","Pick a plan."),{type:"Checkout",question_id:"p_checkout",props:{mode:"buy",source:{offer},products:[keys[1],keys[0],keys[2]],picked_first:keys[0],show:{plans:true,summary:false,payment:false,guarantee:false},plans_look:look,price_shown:"total"}},go];
  // The plans of every page drawn on the screen, in that page's own pixels: the canvas is measured without its scale.
  const plans=async(what:string)=>{ for(const f of page.frames()){ const got=await f.evaluate(()=>{ const D:any=(globalThis as any).document,W=(globalThis as any).innerWidth,G=(globalThis as any).getComputedStyle; const P=[...D.querySelectorAll("[data-l9-plan]")].filter((e:any)=>e.checkVisibility()&&e.getBoundingClientRect().width>2); if(!P.length) return null; const g=P[0].parentElement,o=g.getBoundingClientRect(),n=(v:number)=>Math.round(v*10)/10,at=(e:any,p=o)=>{ if(!e) return "-"; const r=e.getBoundingClientRect(); return [n(r.left-p.left),n(r.top-p.top),n(r.width),n(r.height)].join(",") };
      return "page "+W+" group x"+n(o.left)+" w"+n(o.width)+" h"+n(o.height)+" "+g.getAttribute("role")+"/"+g.getAttribute("aria-label")+" tabstops "+[...g.querySelectorAll("*")].filter((e:any)=>e.tabIndex>=0).length+" :: "+P.map((e:any)=>{ const s=G(e),q=(c:string)=>e.querySelector(c),pr=q(".l9-amount b")||q("[data-l9-price]"),ps=pr&&G(pr); return [e.dataset.l9Plan,e.getAttribute("aria-checked"),at(e),"name "+at(q("[data-l9-name]"),e.getBoundingClientRect()),"price "+at(pr,e.getBoundingClientRect())+" "+(ps?ps.fontSize+"/"+ps.fontWeight:""),"dot "+at(q(".l9-dot"),e.getBoundingClientRect()),"badge "+at(q("[data-l9-badge]"),e.getBoundingClientRect()),"ribbon "+at(q("[data-l9-popular]"),e.getBoundingClientRect()),s.borderTopWidth+" "+s.borderTopColor+" r"+s.borderTopLeftRadius,s.backgroundColor,s.color,s.boxShadow.slice(0,45),(e.innerText||"").replace(/\s+/g," ")].join(" ; ") }).join(" || ") }).catch(()=>null); if(got) for(let k=0;k<got.length;k+=440) console.log("SEE PLANS "+what+(k?" +":"")+" "+got.slice(k,k+440)) } };
  const visitor=async(what:string)=>{ await page.locator("[data-preview-show]").click(); await page.waitForTimeout(3500); await plans(what+" PREVIEW"); await shot(what+"-preview"); await page.locator("[data-overlay-close]").click(); await page.waitForTimeout(400) };
  const rich=(look:string,cards:any,more:any={})=>{ const p=pay(look) as any[]; Object.assign(p[1].props,{plan_cards_look:cards,most_popular:keys[0],items:{[keys[0]]:{name:"4-Week <Plan> & \"more\" with a long name",badge:"Best value",note:"Most people pick this"},[keys[2]]:{heading:"Longest"}}},more); return p };
  const number=(key:string,label:string,units:any)=>({type:"NumberInputQuestion",question_id:"q_"+key,question_key:key,internal_field:key,answer_type:"number",required:false,props:{label,dyn:{units}}});
  [1280,390].forEach((w,n)=>{ if(!share(n)) return;
    it("cards "+w,async()=>{ await put(w,"Pay",[go],shop); await put(w,"Pay",pay("cards")); await plans("cards phone"); await shot("pay-phone"); await row(2).click(); await page.locator("[data-outline-row]:visible").filter({hasText:/Checkout/}).first().click({timeout:2500}).catch(()=>console.log("SEE no Checkout row")); await page.waitForTimeout(700); await shot("pay-picked-phone"); await press("Desktop"); await page.waitForTimeout(1200); await plans("cards desktop"); await shot("pay-picked-desktop"); await section(); await shot("pay-desktop"); await press("Phone"); await section(); await press("Content"); await shot("panel-section-content"); await press("Timing"); await shot("pay-timing");
      await page.locator("[data-preview-show]").click(); await page.waitForTimeout(3500); await plans("cards PREVIEW"); await shot("pay-preview"); await page.locator("[data-overlay-close]").click();
      await page.locator("[data-timing-open]:visible").first().click({timeout:2500}).catch(()=>console.log("SEE no full timing")); await page.waitForTimeout(800); await plans("cards full timing"); await shot("pay-full-timing"); await page.locator("[data-timing-play]").click({timeout:2500}).catch(()=>console.log("SEE no Play")); await page.waitForTimeout(3000); await plans("cards PLAY"); await shot("pay-play"); },60000);
    it("list "+w,async()=>{ await put(w,"Pay",[go],shop); await put(w,"Pay",pay("list")); await press("Phone"); await plans("list phone"); await shot("pay-list-phone"); await visitor("list"); },60000);
    it("theme "+w,async()=>{ await put(w,"Pay",[go],shop); let n=0; for(const t of db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as any[]) for(const c of db.prepare("PRAGMA table_info(\""+t.name+"\")").all() as any[]) for(const r of db.prepare("SELECT rowid AS r,\""+c.name+"\" AS v FROM \""+t.name+"\" WHERE typeof(\""+c.name+"\")='text' AND \""+c.name+"\" LIKE '%\"plans\":\"list\"%\"'").all() as any[]){ db.prepare("UPDATE \""+t.name+"\" SET \""+c.name+"\"=? WHERE rowid=?").run(r.v.replaceAll('"plans":"list"','"plans":"cards"'),r.r); n++; console.log("SEE theme cards in "+t.name+"."+c.name) }
      const two=pay("theme") as any[]; two.splice(2,0,{type:"Checkout",question_id:"p_two",props:{mode:"buy",picked_first:"later",show:{plans:true,summary:true,payment:false,guarantee:false},plans_look:"cards"}}); await put(w,"Pay",pay("theme")); await press("Phone"); await page.waitForTimeout(900); await plans("theme-cards phone"); await shot("theme-cards-phone"); await visitor("theme-cards"); await put(w,"Pay",pay("cards")); await press("Phone"); await page.waitForTimeout(900); await plans("own-cards phone"); await visitor("own-cards"); for(const kind of ["tick","filled"]){ await put(w,"Pay",rich("cards",{selected:kind,ribbon_look:"corner_tag",unpicked_badge_colour:"grey"})); await press("Phone"); await page.waitForTimeout(900); await plans(kind+" phone"); await shot(kind+"-phone"); await visitor(kind) } await section(); await press("Content"); for(const f of await page.locator("[data-insp-root] summary:visible").all()) await f.click({timeout:1500}).catch(()=>0); await page.waitForTimeout(500); await shot("content-open"); await page.locator("[data-insp-root] summary:visible").last().scrollIntoViewIfNeeded().catch(()=>0); await shot("content-open-end"); await put(w,"Pay",two); await press("Phone"); await page.waitForTimeout(900); await plans("beside-skeleton phone"); await shot("beside-skeleton-phone") },150000);
    it("looks "+w,async()=>{ await put(w,"Pay",[go],shop); for(const [n,p] of [["side",rich("cards",{columns_desktop:"side_side",selected:"circle_left",size:"large",ribbon_look:"band_above_card"},{price_shown:"per_day"})],["listrich",rich("list",{selected:"filled",price_look:"big_digits_small_cents",badge_look:"square_tag"},{price_shown:"per_week"})]] as [string,any[]][]){ await put(w,"Pay",p); await press("Phone"); await page.waitForTimeout(900); await plans(n+" phone"); await shot(n+"-phone"); if(n==="side"){ await press("Desktop"); await page.waitForTimeout(1200); await plans(n+" desktop"); await shot(n+"-desktop"); await press("Phone"); await page.waitForTimeout(900) } await visitor(n) } },90000); });
});
