process.env.PART='0';process.env.PARTS='1';process.env.PEEK=process.env.HAND_PICTURES;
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
  // Four answers, three of them set something. Pictures at both widths, then every way of removing (stored content printed).
  const P="[data-insp-entry=part-choice]",CV="#lg-studio-canvas-frame";
  let sec="";
  beforeEach(async()=>{ await page.route("https://studio.test/**/admin/leadgen/**",async r=>{ const q=r.request(),u=new URL(q.url()),b:Promise<unknown>[]=[]; const a=await admin.request(u.pathname+u.search,{method:q.method(),headers:q.headers(),body:q.postData()??undefined},bindings,{waitUntil:(x:any)=>{ b.push(x) },passThroughOnException(){},props:{},exports:{PublicPage:{purgeTags:async()=>({success:true,errors:[]})}}} as any); await Promise.all(b); await r.fulfill({status:a.status,headers:Object.fromEntries(a.headers),body:Buffer.from(await a.arrayBuffer())}) }) });
  const place=async(sets:any=null,ids=["red","green","blue","grey"],go=true)=>{
    const s=db.prepare("SELECT public_id,content_json FROM leadgen_sections WHERE content_json LIKE '%ButtonAnswerGroup%' ORDER BY id LIMIT 1").get() as any; sec=s.public_id; const to=db.prepare("SELECT public_id FROM leadgen_sections WHERE public_id<>? ORDER BY id LIMIT 2").all(sec) as any[];
    db.prepare("DELETE FROM leadgen_section_answer_maps").run(); const dyn:any={after_answer:{then:"go_to",go_to:{["val_"+ids[0]]:to[0].public_id,["val_"+ids[1]]:to[1].public_id}}}; if(!go) delete dyn.after_answer; if(sets) dyn.answer_sets=sets;
    const L=["Red one","Green one","Blue one","Grey one"];
    const c={components:[{type:"ButtonAnswerGroup",question_id:"q_one",question_key:"one",internal_field:"one",answer_type:"enum",required:true,props:{label:"Which one suits you",auto_advance:false,dyn},choices:ids.map((v,i)=>({label:L[i],value:"val_"+v,analytics_id:"id_"+v}))},{type:"ContinueButton",question_id:"b",props:{label:"Continue"}}]};
    db.prepare("UPDATE leadgen_sections SET content_json=? WHERE public_id=?").run(JSON.stringify(c),sec); await openIt() };
  const openIt=async()=>{ await page.goto("https://studio.test/admin/leadgen/sections/"+sec+"/edit"); await page.locator("[data-outline-row=part]").first().waitFor(); await page.waitForTimeout(900); await page.locator("[data-outline-row=part]").filter({hasText:/Choice/}).first().click(); await page.waitForTimeout(600) };
  const SETS=()=>({val_red:[{var:"ready:price_country",value:"GB"}],val_green:[{var:"ready:price_country",value:"DE"},{var:"ready:answer_label",value:"Leaf"}],val_grey:[{var:"ready:price_currency",value:"EUR"}]});
  const fold=async(t:string,n=0)=>{ const s=page.locator(P+" summary:visible").filter({hasText:new RegExp("^\\s*"+t+"\\s*$")}); const e=n<0?s.last():s.nth(n); await e.click().catch(()=>console.log("SEE no fold",t,n)); await page.waitForTimeout(300) };
  const labels=()=>page.locator(P+" [data-choice-field=label]").evaluateAll((l:any[])=>l.map(e=>e.value as string));
  const remove=async(t:string)=>{ const i=(await labels()).indexOf(t),b=page.locator(P+" [data-choice-remove]").nth(i); if(!await b.isVisible()) await fold("More",i); await b.click().catch(()=>console.log("SEE no Remove",t)); await page.waitForTimeout(500) };
  const box=(v:string,r:string)=>page.locator(P+` [data-l2=sets-value][data-value="${v}"][data-var="ready:${r}"]`);
  const type=async(v:string,r:string,t:string)=>{ const b=box(v,r); if(!await b.isVisible()) await fold("More",-1); await b.fill(t).catch(()=>console.log("SEE no box",v,r)); await b.blur(); await page.waitForTimeout(300) };
  const choice=async()=>{ if(!await page.locator(P+" [data-choice-field=label]").count()){ await page.locator("[data-outline-row=part]").filter({hasText:/Choice/}).first().click().catch(()=>console.log("SEE no Choice row")); await page.waitForTimeout(700) } };
  const m=async(n:string)=>console.log("SEE M",n,JSON.stringify(await page.evaluate(()=>{ const r=(e:any)=>{ const b=e.getBoundingClientRect(); return [b.left,b.top,b.right,b.bottom].map(x=>Math.round(x*10)/10) },ink=(e:any)=>{ const g=(document as any).createRange(); g.selectNodeContents(e.firstElementChild&&e.tagName!=="SPAN"?(e.querySelector("span")??e.firstChild):e.tagName==="LABEL"?e.firstChild:e); const b=g.getBoundingClientRect(); return [b.left,b.top,b.right,b.bottom].map((x:number)=>Math.round(x*10)/10) },o:any={}; const vis=(q:string)=>[...document.querySelectorAll(q)].filter((e:any)=>e.checkVisibility()&&e.offsetHeight) as any[];
    const f=(e:any)=>{ const c=getComputedStyle(e); return c.fontSize+"/"+c.fontWeight+" "+c.color };
    for(const e of vis("label[data-insp-funnel-pick]")) o.funnel=[ink(e),f(e),r(e.querySelector("select")),f(e.querySelector("select"))];
    o.rows=vis("[data-insp-root] table[data-m06-table] tr").slice(0,3).map(e=>[r(e),...[...e.children].map((c:any)=>[ink(c),f(c)]),e.querySelector("select")&&r(e.querySelector("select"))]);
    o.dest=vis("[data-insp-root] .studio-map-row").map(e=>[ink(e.firstElementChild),f(e.firstElementChild),r(e.querySelector("select")),e.querySelector("select").selectedOptions[0]?.label,e.innerText.length]);
    o.note=vis("[data-insp-root] [data-m06-note]").map(e=>[e.textContent,e.offsetHeight]);
    o.sets=vis("[data-insp-root] [data-l2=sets-rows]>fieldset").slice(0,2).map(e=>[r(e),"head",ink(e.querySelector("legend")),f(e.querySelector("legend")),...[...e.querySelectorAll("label")].filter((_:any,i:number)=>i<2||i===4).map((l:any)=>[ink(l.querySelector("span")),r(l.querySelector("input"))])]);
    return o })).replace(/(.{430})/g,"$1\nSEE M .."));
  const save=async(n:string,pic="")=>{ await page.evaluate(()=>{ (globalThis as any).__old=1 }); const r=page.waitForResponse(x=>x.request().method()==="PATCH"&&x.url().endsWith("/sections/"+sec),{timeout:6000}).catch(()=>null); await page.locator("#lg-section-save").click().catch(()=>console.log("SEE no Save")); const a=await r; const st=a?a.status()+(a.ok()?" etag "+(a.headers()["etag"]??"none"):" "+(await a.text().catch(()=>"?")).slice(0,200)):"nothing sent";
    let again="no reload"; if(a&&a.ok()) for(let i=0;i<40;i++){ const old=await page.evaluate(()=>(globalThis as any).__old).catch(()=>1); if(!old){ again="reloaded"; break } await page.waitForTimeout(150) }
    if(again==="reloaded"){ await page.waitForLoadState("load"); await page.locator("[data-outline-row=part]").first().waitFor() } await page.waitForTimeout(700);
    const alerts=JSON.stringify(await page.locator("[role=alert]:visible").allTextContents()),checks=await page.getByText(/^\s*Checks/).filter({visible:true}).first().textContent().catch(()=>"-"); if(pic){ await page.evaluate(()=>{ (globalThis as any).scrollTo(0,0) }); await shot(pic) }
    const q=JSON.parse((db.prepare("SELECT content_json c FROM leadgen_sections WHERE public_id=?").get(sec) as any).c).components[0];
    console.log("SEE ROW",n,st,again,JSON.stringify([q.choices.map((c:any)=>c.label),q.props.dyn??null]),"alerts",alerts,"checks",checks,"groups",JSON.stringify(await page.locator(P+" [data-l2=sets-rows] legend").allTextContents())) };
  const pick=async(v:string)=>{ await page.frameLocator(CV).locator(`[data-lg-choice="${v}"]`).first().click({timeout:3000}).catch(()=>console.log("SEE no answer on the canvas")); await page.waitForTimeout(500) };
  for(const w of [1280,390]) it.skip("pictures "+w,async()=>{ await size(w); await place(SETS());
    await fold("More",0); await page.locator(P+" [data-choice-remove]:visible").first().scrollIntoViewIfNeeded(); await m("funnel "+w); await shot("panel-content");
    await fold("After"); await page.locator(P+" summary:visible").filter({hasText:/^\s*After\s*$/}).first().evaluate((e:any)=>e.scrollIntoView({block:"start"})).catch(()=>console.log("SEE not there")); await m("after "+w); await shot("panel-after");
    await openIt(); await fold("More",-1); await page.locator(P+' [data-insp-control$="/pre-picked-answer"]').first().evaluate((e:any)=>e.scrollIntoView({block:"center"})).catch(()=>console.log("SEE no pre-picked")); console.log("SEE 7",w,JSON.stringify(await page.evaluate(()=>["/pre-picked-answer","/only-after-these-answers"].map(x=>{ const c=document.querySelector('[data-insp-root] [data-insp-control$="'+x+'"]') as any; return c&&[x,[...c.querySelectorAll("select")].map((e:any)=>[e.checkVisibility(),e.offsetHeight,e.hasAttribute("data-entry-list"),[...e.options].map((o:any)=>o.label)]),[...c.querySelectorAll("button")].map((b:any)=>[b.textContent,b.getAttribute("role"),b.offsetHeight]),c.querySelectorAll("[data-choice-bar],[data-insp-form]").length] })))); await shot("panel-prepicked"); await openIt(); await remove("Green one"); await fold("More",-1); await page.getByText("When picked, set").filter({visible:true}).first().evaluate((e:any)=>e.scrollIntoView({block:"start"})).catch(()=>console.log("SEE not there")); await m("picked "+w); await shot("panel-picked");
    await save("pictures "+w,"save-bar"); await choice();
    await page.getByText(/Full answers table/).filter({visible:true}).first().click().catch(()=>console.log("SEE no full table")); await page.waitForTimeout(700); await m("table "+w); await shot("panel-answers"); await page.locator("[data-insp-entry=part-answers-table] summary:visible").filter({hasText:/^\s*More\s*$/}).first().click().catch(()=>console.log("SEE no More in the table")); await page.waitForTimeout(300); await shot("table-more");
    await place(SETS()); await pick("val_green"); await shot("canvas-picked"); await page.keyboard.press("Delete"); await page.waitForTimeout(500); await shot("canvas-phone"); },120000);
  it.skip("every way of removing",async()=>{ await size(1280);
    await place(SETS()); await remove("Red one"); await remove("Grey one"); await remove("Green one"); await save("1b three gone");
    await place(SETS()); await pick("val_green"); await page.keyboard.press("Delete"); await page.waitForTimeout(500); await save("2a canvas key");
    await place(SETS()); await page.getByText(/Full answers table/).filter({visible:true}).first().click(); await page.waitForTimeout(700);
    const T="[data-insp-entry=part-answers-table]"; console.log("SEE table buttons",JSON.stringify(await page.locator(T+" button:visible, "+T+" summary:visible").allTextContents()));
    const i=1,rm=page.locator(T+" [data-choice-remove]"); console.log("SEE table removes",await rm.count(),await page.locator(T+" button").filter({hasText:/^\s*Remove\s*$/}).count());
    if(await rm.count()){ if(!await rm.nth(i).isVisible()) await page.locator(T+" summary:visible").filter({hasText:/^\s*More\s*$/}).nth(i).click().catch(()=>{}); await rm.nth(i).click().catch(()=>console.log("SEE table remove not pressed")); } await page.waitForTimeout(500); const back=async(n:string)=>{ await page.locator(T+" button").filter({hasText:/Back/}).first().click({timeout:4000}).catch(()=>console.log("SEE no Back",n)); await page.waitForTimeout(700); console.log("SEE after Back",n,"in the panel",JSON.stringify(await labels()),"table still open",await page.locator(T).filter({visible:true}).count()) };
    await save("2b full table"); console.log("SEE 2b table open after Save",await page.locator(T).filter({visible:true}).count()); await back("saved"); await shot("back-saved"); await choice(); console.log("SEE 2b panel, Choice picked",JSON.stringify(await labels()));
    await place(SETS()); await page.getByText(/Full answers table/).filter({visible:true}).first().click(); await page.waitForTimeout(700); if(!await rm.nth(i).isVisible()) await page.locator(T+" summary:visible").filter({hasText:/^\s*More\s*$/}).nth(i).click().catch(()=>{}); await rm.nth(i).click().catch(()=>console.log("SEE table remove not pressed")); await page.waitForTimeout(500); await back("not saved"); await save("2b Back, then Save");
    await place(); await type("val_green","price_country","DE"); await type("val_blue","price_country","FR"); await remove("Green one"); await save("3 typed, panel"); await openIt(); console.log("SEE after a reload",JSON.stringify(await page.locator(P+" [data-l2=sets-value]").evaluateAll((l:any[])=>l.filter(e=>e.value).map(e=>e.getAttribute("data-value")+"="+e.value))));
    await place(); await type("val_green","price_country","DE"); await type("val_blue","price_country","FR"); await pick("val_green"); await page.keyboard.press("Delete"); await page.waitForTimeout(500); await save("3 typed, canvas");
    await place(); await type("val_green","price_country","DE"); await type("val_blue","price_country","FR"); await pick("val_green"); await page.keyboard.press("Delete"); await page.waitForTimeout(400); await press("Undo"); await save("3 typed, canvas, undo");
    await place(); await type("val_green","price_country","DE"); await remove("Green one"); await save("3 only the removed typed");
    await place(SETS()); await pick("val_green"); await page.keyboard.press("Delete"); await page.waitForTimeout(400); await press("Undo"); await page.locator("[data-outline-row=part]").filter({hasText:/Choice/}).first().click(); await page.waitForTimeout(500); await page.locator(P+" [data-choice-field=label]").nth(2).fill("Blue two").catch(()=>console.log("SEE no label")); await page.waitForTimeout(300); await save("4 undo then edit");
    await place({val_green:SETS().val_green},undefined,false); await remove("Green one"); await save("5 nothing else set: no empty dyn, panel");
    await place({val_green:SETS().val_green},undefined,false); await type("val_green","price_country",""); await type("val_green","answer_label",""); await save("5 boxes emptied by hand");
    await place(SETS(),["red","green","green","grey"]); await remove("Green one"); await save("same value twice (a refusal of the double is right)");
  },240000);
  // Repair 2: the current row, and the hints in the states without a list.
  let engine="",noList=false;
  const hints=async(n:string)=>console.log("SEE H",n,JSON.stringify(await page.evaluate(()=>[...document.querySelectorAll("[data-insp-root] [data-m06-note],[data-insp-root] [data-l2=sets-note]")].filter((e:any)=>e.checkVisibility()&&e.offsetHeight).map((e:any)=>{ const g=(document as any).createRange(); g.selectNodeContents(e); const c=getComputedStyle(e); return [e.textContent,"ink",Math.round(g.getBoundingClientRect().width*10)/10,"room",e.clientWidth,"lines",g.getClientRects().length,"h",e.offsetHeight,c.fontSize+" "+c.fontFamily.slice(0,12)] }))));
  const top=async(t:string)=>{ await page.getByText(t).filter({visible:true}).first().evaluate((e:any)=>e.scrollIntoView({block:"center"})).catch(()=>console.log("SEE not there",t)); await page.waitForTimeout(300) };
  for(const w of [1280,390]) it("repair 2 at "+w,async()=>{ await size(w); engine="";noList=false;
    await page.route(/\/funnels\/[^/]+\/engine/,r=>engine==="old"?r.fulfill({json:{dyn_engine:false}}):engine==="fail"?r.fulfill({status:500,json:{}}):r.fallback()); await page.route(/\/dyn\/screens\?/,r=>noList?r.fulfill({status:500,json:{}}):r.fallback());
    await place(SETS()); await page.getByText(/Full answers table/).filter({visible:true}).first().click(); await page.waitForTimeout(700);
    console.log("SEE ROWS",w,JSON.stringify(await page.evaluate(()=>[...document.querySelectorAll(".lg-choice-row")].filter((e:any)=>e.checkVisibility()&&e.offsetHeight).map((e:any)=>{ const c=getComputedStyle(e),b=e.getBoundingClientRect(),f=(x:number)=>Math.round(x*10)/10; return [e.classList.contains("studio-choice-row-current"),c.borderRadius,c.outlineStyle,c.borderBottomWidth,c.borderTopWidth,c.boxShadow.slice(0,40),[b.left,b.top,b.right,b.bottom].map(f),[...e.querySelectorAll("button")].filter((x:any)=>x.checkVisibility()).map((x:any)=>{ const q=x.getBoundingClientRect(); return [x.textContent.trim(),f(q.left-b.left),f(q.top-b.top),f(b.right-q.right),f(b.bottom-q.bottom)] })] })))); await shot("r2-table");
    noList=true; await place(SETS()); await fold("After"); await top("choice kept"); await hints("no list "+w); await shot("r2-not-loaded"); noList=false;
    for(const e of ["old","fail"]){ engine=e; await place(SETS()); await fold("More",-1); await top(e==="old"?"Off while":"Could not check"); await hints("engine "+e+" "+w); await shot("r2-engine-"+e) } engine="";
    // The same section, copied under a new id: no funnel uses it.
    await place(SETS()); const cols=(db.prepare("PRAGMA table_info(leadgen_sections)").all() as any[]).map(c=>c.name).filter(c=>c!=="id"&&c!=="public_id").join(",");
    db.exec(`INSERT INTO leadgen_sections (public_id,${cols}) SELECT '${sec.slice(0,-3)}000',${cols} FROM leadgen_sections WHERE public_id='${sec}'`); sec=sec.slice(0,-3)+"000"; await openIt();
    await fold("After"); await top("Add this section"); await hints("no funnel "+w); console.log("SEE old words left",await page.getByText("not in a funnel yet").count()); await shot("r2-no-funnel");
  },120000);
});
