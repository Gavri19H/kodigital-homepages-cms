process.env.PART='0';process.env.PARTS='2';process.env.PEEK=process.env.HAND_PICTURES;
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
// parts: 2
// The builder's eyes, also used once on the base for the inventory. Yours to change.
  for(const w of (process.env.PART==="1"?[390]:[1280])) it("T133r "+w,async()=>{ await size(w);
    page.on("pageerror",(e:any)=>console.log("SEE pageerror "+e.message));
    const js=async(f:any,a?:any)=>{ try{ return await page.evaluate(f,a);}catch(e:any){ console.log("SEE js "+e.message.slice(0,300)); } };
    // every control of a place: words, kind, choices, whether it is seen
    const list=async(n:string,s:string)=>{ console.log("SEE LIST "+n+" "+JSON.stringify(await js((s:string)=>[...document.querySelectorAll(s)].filter((r:any)=>r.checkVisibility()).flatMap(r=>[...r.querySelectorAll("input,select,textarea,button,a[href],summary,[role=button],[role=menuitem],[role=switch]")].map((e:any)=>({k:e.tagName.toLowerCase()+(e.type?":"+e.type:""),w:(e.labels&&e.labels[0]?e.labels[0].innerText:e.getAttribute("aria-label")||e.innerText||e.id||"").replace(/\s+/g," ").trim().slice(0,70),id:e.id||"",o:e.options?[...e.options].map((o:any)=>o.text.trim()).slice(0,12):undefined,seen:e.checkVisibility()}))),s)).slice(0,6000)); };
    const wait=(n:number)=>page.waitForTimeout(n);
    const col=(i:number)=>page.locator("[data-funnel-col]:visible").nth(i);
    const menu=async(i:number)=>{ await col(i).locator("[data-funnel-kebab]").click({timeout:4000}).catch((e:any)=>console.log("SEE no kebab "+i+" "+e.message.slice(0,150))); await wait(300); };
    const item=async(a:string,t=1200)=>{ await page.locator('[data-board-menu="funnel"] [data-menu-action="'+a+'"]').click({timeout:3000}).catch((e:any)=>console.log("SEE no item "+a+" "+e.message.slice(0,150))); await wait(t); };
    const say=async(n:string,s:string)=>console.log("SEE "+n+" "+JSON.stringify(await js((s:string)=>[...document.querySelectorAll(s)].filter((e:any)=>e.checkVisibility()).map((e:any)=>e.innerText.replace(/\s+/g," ")),s)));
    const open=async()=>{ await funnel(); await press("Screens"); await wait(400); };
    const fill=async(s:string,v:string)=>{ await page.locator(s).fill(v,{timeout:3000}).catch((e:any)=>console.log("SEE no fill "+s+" "+e.message.slice(0,150))); };
    const click=async(s:string,t=900)=>{ await page.locator(s).first().click({timeout:3000}).catch((e:any)=>console.log("SEE no click "+s+" "+e.message.slice(0,150))); await wait(t); };
    page.on("request",(r:any)=>{ if(r.method()!=="GET"&&!/preview/.test(r.url())) console.log("SEE sent "+r.method()+" "+new URL(r.url()).pathname+" "+(r.postData()||"").slice(0,200)); });
    const svg=(c:string)=>'<svg xmlns="http://www.w3.org/2000/svg" width="300" height="120"><rect width="300" height="120" fill="'+c+'"/></svg>';
    await page.route("**/media/*.webp",(r:any)=>r.fulfill({contentType:"image/svg+xml",body:svg(/east/.test(r.request().url())?"#c66":/west/.test(r.request().url())?"#69c":"#6b6")}));
    await page.route("**/api/admin/media",(r:any)=>r.fulfill({json:{media:[{storage_key:"hero.webp",filename:"hero.webp",mime_type:"image/webp",alt_text:""}]}}));
    const D='[data-board-guard]',P='[data-funnel-settings]';
    const pics=async(n:string)=>console.log("SEE "+n+" stored "+JSON.stringify(cols.map(v=>(db.prepare("SELECT lander_hero_media_url u FROM leadgen_funnel_variants WHERE public_id=?").get(v) as any)?.u))+" shown "+await js(()=>document.querySelector("[data-fs-picture] img.lg-media-thumb")?.getAttribute("src"))+" head "+await js(()=>document.getElementById("lg-funnel-settings-title")?.textContent)+" unsaved "+await js(()=>(window as any).__lgSettingsUnsaved()));
    const west=async()=>{ await menu(1); await item("funnel-settings"); await click('[data-fs-fold="lander"]>summary',300); };
    const pick=async()=>{ await click('[data-fs-picture] button:has-text("Library")',600); await click("[data-fs-picture] .lg-media-item",600); };
    await open(); await page.evaluate("document.fonts.ready.then(()=>1)"); await menu(0); await item("duplicate",2500);
    const cols=[await col(0).getAttribute("data-funnel-active-variant"),await col(1).getAttribute("data-funnel-active-variant")] as string[];
    cols.forEach((v,i)=>db.prepare("UPDATE leadgen_funnel_variants SET lander_hero_media_url=? WHERE public_id=?").run(["/media/east.webp","/media/west.webp"][i]!,v));
    await open(); console.log("SEE address "+await js(()=>document.getElementById("lg-quote-editor")!.getAttribute("data-variant-public-id"))+" cols "+cols);
    await west(); await pics("opened"); await pick(); await pics("picked"); await say("mark","[data-fs-set]"); await shot("r-picked");
    await click(P+" [data-funnel-settings-close]"); await pics("cancelled"); await pick(); await click("[data-funnel-settings-save]",3000); await pics("saved");
    await open(); await west(); await pics("reloaded west"); await shot("r-west"); await press("Funnel"); await menu(0); await item("funnel-settings"); await pics("east"); await click('[data-fs-fold="tracking"]>summary',100); await page.keyboard.press("Tab"); await page.keyboard.press("Shift+Tab"); await wait(200); await shot("r-ring");
    const long="An auction with a very long name of its own for the visitors of the west coast"; db.prepare("UPDATE leadgen_auctions SET auction_name=?").run(long); await open(); await menu(1); await item("funnel-settings"); await js(()=>{ const a=document.getElementById("lg-auction-id") as any; a.selectedIndex=1; a.dispatchEvent(new Event("change",{bubbles:true})); }); await shot("r-long-auction");
    // a lost answer, then Cancel; and once more, then Settings of the other funnel
    await click('[data-fs-fold="lander"]>summary',200); await click(P+" [data-funnel-settings-close]"); await fill("#lg-lander-headline","Hello");
    await page.route("**/api/admin/leadgen/variants/*",async(r:any)=>{ if(r.request().method()!=="PUT") return r.fallback(); await admin.request(new URL(r.request().url()).pathname,{method:"PUT",headers:r.request().headers(),body:r.request().postData()},bindings,ctxCapture().ctx); await r.abort(); });
    await click("[data-funnel-settings-save]",1500); await say("lost","[data-fs-error]"); await page.unroute("**/api/admin/leadgen/variants/*");
    await click(P+" [data-funnel-settings-close]",2500); console.log("SEE after cancel headline "+await js(()=>(document.getElementById("lg-lander-headline") as any).value));
    await page.route("**/api/admin/leadgen/variants/*",(r:any)=>r.request().method()==="PUT"?r.fulfill({status:500,json:{error:"Update failed"}}):r.fallback()); await fill("#lg-lander-headline","Other"); await click("[data-funnel-settings-save]",1200); await say("500","[data-fs-error]"); await page.unroute("**/api/admin/leadgen/variants/*");
    // Name
    await open(); await press("Name"); await wait(700); await list("name",'[data-insp-entry="fn-board"] [data-insp-tab="Name"]'); await shot("r-name");
    // the delete question: many pages, unread, gone, theme
    await open(); await page.route("**/structure?all_pages=1",async(r:any)=>{ const f=await js(()=>[...document.querySelectorAll("[data-funnel-col]")].map((e:any)=>e.dataset.funnelPublicId)) as any; await r.fulfill({json:{funnels:f.map((public_id:string)=>({public_id,variants:[1,2],all_pages:["Winter","A page with a long name of its own for the winter season","M".repeat(70),"Four","Five",null].map((name,i)=>({name,screens:["s"+i]}))}))}}); });
    await page.route("**/routing-rules",async(r:any)=>{ const id=await js(()=>JSON.parse(document.getElementById("lg-board-data")!.textContent!).funnels.map((f:any)=>f.id)) as any; await r.fulfill({json:{items:[7,3,5,1,2,4,6].map(n=>({rule_name:"Rule number "+n,priority:n,status:"disabled",target_funnel_id:id[1]}))}}); });
    await menu(1); await item("delete",1500); await say("delete many",D); await say("focus","button:focus"); await shot("r-delete-many"); await page.keyboard.press("Escape"); await page.unroute("**/structure?all_pages=1"); await page.unroute("**/routing-rules");
    await page.route("**/structure?all_pages=1",(r:any)=>r.fulfill({status:500,json:{error:"zebra"}})); await menu(1); await item("delete",1200); await say("unread",D); await list("unread",D); await shot("r-delete-unread"); await page.unroute("**/structure?all_pages=1"); await click("[data-board-guard-delete]",1500); await say("read again",D);
    await page.route("**/api/admin/leadgen/funnels/*",async(r:any)=>{ if(r.request().method()!=="DELETE") return r.fallback(); await admin.request(new URL(r.request().url()).pathname,{method:"DELETE",headers:r.request().headers()},bindings,ctxCapture().ctx); await r.abort(); });
    await click("[data-board-guard-delete]",1500); await say("delete lost",".lg-board-inline-err"); await page.unroute("**/api/admin/leadgen/funnels/*"); await menu(1); await item("delete",2500); await say("gone, columns","[data-funnel-col] .lg-col-title-row"); await say("gone, words",".lg-board-inline-err,"+D);
    db.prepare("UPDATE leadgen_funnels SET theme_json=? WHERE public_id=?").run('{"look":"x","colors":{"primary":"javascript:1"},"palette":5}',await col(0).getAttribute("data-funnel-public-id")); page.on("response",async(r:any)=>{ if(r.status()>=400&&/admin\/leadgen/.test(r.url())) console.log("SEE answer "+r.status()+" "+new URL(r.url()).pathname+" "+(await r.text().catch(()=>"")).slice(0,300)); });
    await menu(0); await item("duplicate",1500); await say("duplicate",".lg-board-inline-err"); await shot("r-duplicate");
    // the real 409 of an older funnel
    const other=db.prepare("SELECT q.id q, f.public_id f FROM leadgen_funnels f JOIN leadgen_quotes q ON q.id=f.quote_id WHERE f.theme_json IS NULL OR f.theme_json NOT LIKE '%dyn%' ORDER BY f.id").all() as any[]; let hit:any;
    for(const o of other){ const a=await js(async(f:any)=>{ const r=await fetch("/api/admin/leadgen/funnels/"+f,{method:"PATCH",headers:{"content-type":"application/json"},body:'{"show_prior_answers":true}'}); return r.status; },o.f); if(a===409){ hit=o; break; } }
    console.log("SEE older "+JSON.stringify(hit)); if(hit){ await funnel(hit.q); await press("Screens"); const i=await js((f:any)=>[...document.querySelectorAll("[data-funnel-col]")].findIndex((e:any)=>e.dataset.funnelPublicId===f),hit.f) as any; await menu(i); await item("funnel-settings"); await click('[data-fs-fold="tracking"]>summary',200); await click("#lg-show-prior-answers",200); await click("[data-funnel-settings-save]",1500); await say("older","[data-fs-error]"); await shot("r-older"); }
  },200000);
});
