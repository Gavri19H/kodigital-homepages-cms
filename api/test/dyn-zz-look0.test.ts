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
  const v2=async()=>{ const f=db.prepare("SELECT f.public_id AS fp, q.public_id AS qp FROM leadgen_funnels f JOIN leadgen_quotes q ON q.id=f.quote_id WHERE f.id=41").get() as any, v=(db.prepare("SELECT public_id FROM leadgen_funnel_variants WHERE id=44").get() as any).public_id;
    db.prepare("UPDATE leadgen_funnels SET theme_json=? WHERE id=41").run(JSON.stringify({palette:{accent:"#a05234",page_background:"#eef4ff"},engine:"dyn"})); db.prepare("UPDATE leadgen_funnel_variants SET frame_overrides_json=? WHERE id=44").run(JSON.stringify({theme:{palette:{page_background:"#ffeedd",border:"success"}}}));
    await page.goto("https://studio.test/admin/leadgen/quotes/"+f.qp+"/edit?variant="+v+"#tab=themes"); await page.waitForTimeout(3000); };
  const middle=async(n:string)=>console.log("SEE",n,JSON.stringify(await page.evaluate((n:string)=>{ const D:any=document,l=[...D.querySelectorAll(".lg-themes .form-label")].find((e:any)=>e.checkVisibility()&&e.textContent.trim()===n),b=l.parentElement.querySelector("summary"),r=D.querySelector(".lg-theme-rail"),y=()=>b.getBoundingClientRect().top; D.body.scrollTop=9e5; r.scrollTop+=y()-430; D.body.scrollTop+=y()-430; return {boxTop:Math.round(y())}; },n)));
  const open=async(n:string)=>{ await page.locator(".lg-themes .form-label:visible").filter({hasText:new RegExp("^\\s*"+n+"\\s*$")}).first().locator("xpath=following::summary[1]").click({timeout:2500}).catch(()=>console.log("SEE no menu for",n)); await page.waitForTimeout(500);
    console.log("SEE",n,JSON.stringify(await page.evaluate(()=>{ const p=(document as any).querySelector(".lg-pick[open]"); if(!p) return "no menu open"; const b=p.firstElementChild.getBoundingClientRect(),m=p.querySelector(".lg-pick-menu").getBoundingClientRect(),o=Math.min(b.bottom,m.bottom)-Math.max(b.top,m.top)>.5&&Math.min(b.right,m.right)-Math.max(b.left,m.left)>.5; return {box:[Math.round(b.top),Math.round(b.bottom)],menu:[Math.round(m.top),Math.round(m.bottom)],overItsBox:o}; }))); };
  for(const w of [1280,390]) it("themes "+w,async()=>{ await size(w); await v2(); await middle("Accent"); await open("Accent"); await shot("themes-accent"); await page.keyboard.press("Escape"); await middle("Page"); await open("Page"); await shot("themes-page"); await page.keyboard.press("Escape");
    await press("More colours"); await press("Buttons"); await middle("Soft fill"); await open("Soft fill"); await shot("themes-colour"); },60000);
  const ALL=["Brand","Second brand","Accent","Success","Error","Page","Card","Soft fill","Border","Text","Muted text","Button","Button text","Second button"];
  // Everything that must stay or stand right, read at once.
  const state=async()=>await page.evaluate(()=>{ const D:any=document,G:any=globalThis,r=D.querySelector(".lg-theme-rail"),b=D.querySelector("[data-look-box]"),q=b.getBoundingClientRect(),f=r.getBoundingClientRect(),p=b.parentElement,o:any={page:D.body.scrollTop,col:r.scrollTop,box:[Math.round(q.top*10)/10,Math.round(q.bottom*10)/10]};
    const hit=[[q.left+3,q.top+3],[q.right-3,q.top+3],[q.left+3,q.bottom-3],[q.right-3,q.bottom-3]].every(([x,y])=>b.contains(D.elementFromPoint(x,y))); o.whole=hit&&q.top>=f.top&&q.bottom<=f.bottom&&q.bottom<=G.innerHeight;
    if(p.open){ const m=p.querySelector(".lg-pick-menu"),n=m.getBoundingClientRect(),s=G.getComputedStyle(b); o.menu=[Math.round(n.top*10)/10,Math.round(n.bottom*10)/10]; o.inner=[m.scrollTop,m.scrollHeight-m.clientHeight]; o.over=Math.min(q.bottom,n.bottom)-Math.max(q.top,n.top)>0&&Math.min(q.right,n.right)-Math.max(q.left,n.left)>0; o.inWin=n.top>=0&&n.bottom<=G.innerHeight&&n.left>=0&&n.right<=G.innerWidth; o.navy=["Top","Right","Bottom","Left"].every(k=>s["border"+k+"Color"]==="rgb(27, 58, 92)"); }
    o.focus=D.activeElement===b; return o; });
  // Marks the box of a name and brings its top to y (column first or page first); returns where it really stands.
  const bring=async(n:string,y:number,first="col",folds=true)=>{ await page.evaluate(([n,y,first,folds]:any)=>{ const D:any=document,l=[...D.querySelectorAll(".lg-themes .lg-theme-rail [data-theme-role] .form-label")].find((e:any)=>e.textContent.trim()===n)as any; D.querySelector("[data-look-box]")?.removeAttribute("data-look-box");
      const b=l.closest("[data-theme-role]").querySelector(".lg-pick>summary"),r=D.querySelector(".lg-theme-rail"); b.setAttribute("data-look-box",""); for(let e=l.parentElement;e&&folds;e=e.parentElement) if(e.tagName==="DETAILS"&&!e.classList.contains("lg-pick")) e.open=true;
      const t=()=>b.getBoundingClientRect().top; for(let i=0;i<3;i++) for(const s of first==="col"?[r,D.body]:[D.body,r]) s.scrollTop+=t()-y; for(let i=0;i<3;i++){ const f=r.getBoundingClientRect(),up=f.top+3-t(),dn=t()+32-f.bottom,d=up>0?-up:dn>0?dn:0; r.scrollTop+=d; D.body.scrollTop-=d; D.body.scrollTop+=t()-y; } },[n,y,first,folds]as any); await page.waitForTimeout(150); return state(); };
  const click=async()=>{ const b=(await state()).box,h=await page.evaluate(()=>{ const q=(document as any).querySelector("[data-look-box]").getBoundingClientRect(); return q.left+q.width/2 }); await page.mouse.click(h,(b[0]+b[1])/2); await page.waitForTimeout(500); };
  const same=(a:any,b:any)=>a.page===b.page&&a.col===b.col&&a.box[0]===b.box[0];
  const say=(...a:any[])=>console.log("SEE",...a.map(x=>typeof x==="string"?x:JSON.stringify(x).replace(/"/g,"")));
  const folds=async()=>{ await press("More colours"); await press("Buttons"); };
  const beside=async()=>{ const p=await page.evaluate(()=>{ const D:any=document,m=D.querySelector(".lg-pick[open] .lg-pick-menu")?.getBoundingClientRect(); if(!m) return null; for(let y=20;y<innerHeight-10;y+=12) for(const x of [4,384,60]){ const e=D.elementFromPoint(x,y); if(e&&!e.closest(".lg-pick,button,a,summary,select,input,iframe,label")&&!(x>=m.left&&x<=m.right&&y>=m.top&&y<=m.bottom)) return [x,y] } return null }); if(!p){ say("no free place beside"); return } await page.mouse.click(p[0]!,p[1]!); await page.waitForTimeout(300); };
  for(const [at,y] of [["low",745],["middle",430]] as const) it("places "+at,async()=>{ await size(390); await v2(); await folds();
    for(const n of ALL){ const a=await bring(n,y); await click(); const b:any=await state(); await page.keyboard.press("Escape"); await page.waitForTimeout(200); const c=await state(); await click(); const d=await state(); await beside(); const e=await state();
      const ok=b.menu&&!b.over&&b.inWin&&b.whole&&b.navy&&b.inner[1]<=0&&same(b,c)&&same(b,d)&&same(b,e)&&c.focus;
      say(at,n,ok?"RIGHT":"WRONG",{before:[a.page,a.col,...a.box],open:[b.page,b.col,...b.box],menu:b.menu,esc:[c.page,c.col,...c.box],beside:[e.page,e.col,...e.box]},ok?"":{b,c,d,e}); } },120000);
  // Wheel over the settings, 40 px a step: each step with the whole box in sight is judged.
  const wheel=async(label:string,x:number,y:number,steps:number,dy:number)=>{ await page.mouse.move(x,y); const bad:any[]=[]; let seen=0,shut=0,last:any; for(let i=0;i<steps;i++){ await page.mouse.wheel(0,dy); await page.waitForTimeout(70); const s:any=last=await state(); if(!s.menu){ shut++; continue } if(!s.inWin) bad.push(s); if(s.whole||!s.over) seen+=s.whole?1:0; if(s.over) bad.push(s); } say(label,bad.length||shut?"WRONG":"RIGHT",{steps,seen,shut,bad:bad.length},"last",{p:last.page,c:last.col,box:last.box,menu:last.menu,inner:last.inner},bad[0]??""); };
  const nameAt=async()=>await page.evaluate(()=>{ const D:any=document; for(let y=innerHeight-20;y>20;y-=8) for(const x of [16,20,40]){ const e=D.elementFromPoint(x,y); if(e?.closest(".lg-theme-rail")&&!e.closest(".lg-pick-menu")) return [x,y] } return [16,innerHeight-30] });
  it("wheel",async()=>{ await size(390); await v2(); say("closed low",await bring("Accent",745,"page")); await click(); say("open",await state()); let p=await nameAt(); await wheel("closed down",p[0]!,p[1]!,30,40); await shot("wheel-end");
    let m:any=await state(); await wheel("menu down at end",200,(m.menu[0]+m.menu[1])/2,14,40); await wheel("menu up at end",200,(m.menu[0]+m.menu[1])/2,14,-40); p=await nameAt(); await wheel("closed up",p[0]!,p[1]!,30,-40);
    await v2(); await folds(); say("folds low",await bring("Soft fill",745)); await click(); say("open",await state()); p=await nameAt(); await wheel("folds down",p[0]!,p[1]!,40,40); p=await nameAt(); await wheel("folds up",p[0]!,p[1]!,50,-40); },120000);
  for(const [w,h] of [[390,480],[390,600],[844,390]] as const) it("low window "+w+"x"+h,async()=>{ await page.setViewportSize({width:w,height:h}); await v2(); for(const y of h===390?[120,220]:[120,300,h-60]){ const a=await bring("Accent",y,"page",false); await click(); const b:any=await state(); say(w+"x"+h,same(a,b)&&!b.over&&b.inWin?"RIGHT":"WRONG",{a,b});
      if(b.menu){ await wheel("inner down",(await page.evaluate(()=>{ const r=(document as any).querySelector(".lg-pick[open] .lg-pick-menu").getBoundingClientRect(); return r.left+r.width/2 })),(b.menu[0]+b.menu[1])/2,Math.ceil(b.inner[1]/40)+1,40); if(y===300||y===220) await shot("low-"+h); await wheel("inner up",(await page.evaluate(()=>{ const r=(document as any).querySelector(".lg-pick[open] .lg-pick-menu").getBoundingClientRect(); return r.left+r.width/2 })),(b.menu[0]+b.menu[1])/2,Math.ceil(b.inner[1]/40)+1,-40); }
      await page.keyboard.press("Escape"); await page.waitForTimeout(150); } },120000);
  it("keys and turns",async()=>{ await size(390); await v2(); await folds();
    // Scrolled out of sight, then Escape: nothing moves.
    await bring("Border",430); await click(); const p=await nameAt(); await page.mouse.move(p[0]!,p[1]!); await page.mouse.wheel(0,500); await page.waitForTimeout(400); const a=await state(); await page.keyboard.press("Escape"); await page.waitForTimeout(200); const b=await state(); say("escape out of sight",same(a,b)?"RIGHT":"WRONG",{a,b});
    await bring("Border",430); await click(); const t0:any=await state(); for(let i=0;i<20;i++) await page.keyboard.press("Tab"); const t1:any=await state(); for(let i=0;i<5;i++) await page.keyboard.press("ArrowDown"); const t2:any=await state(); say("tab and arrows",same(t0,t1)&&same(t0,t2)?"RIGHT":"WRONG",{t1,t2});
    for(const [w,h] of [[844,390],[390,480],[390,844]] as const){ await page.setViewportSize({width:w,height:h}); await page.waitForTimeout(250); const s:any=await state(); say("turned "+w+"x"+h,!s.menu||(!s.over&&s.inWin)?"RIGHT":"WRONG",s); }
    // A second box pressed while the first menu is open, then a colour chosen, then Reset.
    await page.keyboard.press("Escape"); await bring("Border",430); await click(); await page.evaluate(()=>{ const D:any=document,m=D.querySelector(".lg-pick[open] .lg-pick-menu").getBoundingClientRect(); D.querySelector("[data-look-box]").removeAttribute("data-look-box"); const x=[...D.querySelectorAll(".lg-theme-rail [data-theme-role] .lg-pick:not([open])>summary")].find((e:any)=>{ const q=e.getBoundingClientRect(); return e.checkVisibility()&&(q.top>m.bottom||q.bottom<m.top)&&e.contains(D.elementFromPoint(q.left+q.width/2,q.top+9)) })as any; (x??D.querySelector(".lg-pick[open]>summary")).setAttribute("data-look-box",""); }); await click(); const o:any=await state(); say("another box",o.menu&&!o.over&&o.inWin&&o.whole?"RIGHT":"WRONG",o);
    if(o.menu){ await page.locator(".lg-pick[open] [data-role-pick]").nth(4).click(); await page.waitForTimeout(300); const c:any=await state(); say("chosen",same(o,c)&&!c.menu?"RIGHT":"WRONG",c); await click(); const r0=await state(); await page.locator(".lg-pick[open] [data-role-reset]").click({timeout:1500}).catch(()=>say("reset not to press")); await page.waitForTimeout(300); const r1=await state(); say("reset",same(r0,r1)?"RIGHT":"WRONG",r1); } },90000);
  // Every other user of place(), and everything at 1280: where it stands, to hold against the base.
  for(const w of [1280,390]) it("others "+w,async()=>{ await size(w); await v2(); await folds(); const n=await page.locator(".lg-themes .lg-pick>summary").count(); for(let i=0;i<n;i++){ const s=page.locator(".lg-themes .lg-pick>summary").nth(i); if(!await s.isVisible()) continue; const role=await s.evaluate((e:any)=>!!e.closest("[data-theme-role]")); if(w===390&&role) continue; await s.scrollIntoViewIfNeeded(); await s.click({timeout:2000}).catch(()=>{}); await page.waitForTimeout(250);
      say("PLACE",String(w),await page.evaluate((i:number)=>{ const p=(document as any).querySelectorAll(".lg-themes .lg-pick")[i],z=(e:any)=>{ const r=e.getBoundingClientRect(); return [r.left,r.top,r.right,r.bottom].map(Math.round).join() }; return p.firstElementChild.getAttribute("aria-label")+" box "+z(p.firstElementChild)+" menu "+(p.open?z(p.querySelector(".lg-pick-menu")):"shut") },i)); await page.keyboard.press("Escape"); await page.waitForTimeout(100); } },90000);
  it("edges",async()=>{ await size(390); await v2(); await folds(); for(const [n,ys] of [["Accent",[815,812,808,800,528,527,287,286]],["Muted text",[815,808,528,287,60,20,4,1]]] as const) for(const y of ys){ const a=await bring(n,y); await click(); const b:any=await state(),fits=a.whole&&(y>=528||y<=287); say("edge "+n+" "+y,b.menu&&!b.over&&b.inWin&&b.whole&&b.inner[1]<=0&&(!fits||same(a,b))?"RIGHT":"WRONG",{fits,before:[a.page,a.col,...a.box],open:[b.page,b.col,...b.box],menu:b.menu}); await page.keyboard.press("Escape"); await page.waitForTimeout(150); }
    say("names",await page.evaluate(()=>[...(document as any).querySelectorAll(".lg-themes .form-label")].filter((e:any)=>e.checkVisibility()&&/text/i.test(e.textContent)).map((e:any)=>e.textContent.trim()).join(" / "))); await page.evaluate(()=>{ const l=[...(document as any).querySelectorAll(".lg-themes .form-label")].find((e:any)=>e.textContent.trim()==="Text colour")as any; l.scrollIntoView({block:"center"}); }); await shot("buttons-fold"); await size(1280); await page.waitForTimeout(400); await shot("buttons-fold"); },120000);
});
