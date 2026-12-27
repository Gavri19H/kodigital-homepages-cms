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
      await route.fulfill({ status: response.status, headers: { "content-type": response.headers.get("content-type") ?? "text/plain", ...(response.headers.get("etag") ? { etag: response.headers.get("etag")! } : {}) },  // without the ETag the page says "Save not confirmed" after a good Save (27 Dec, T225)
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
    // 27 Dec, cycle 42: T152's two repairs were for a fold and a {+} menu that no picture had opened. oldfaults.sh sets OPEN_MENUS: each closed menu, list and fold of the screen is opened once, judged, pictured and closed again.
    if(process.env.OPEN_MENUS){ const G:any=globalThis as any; G.__opened??=new Set<string>(); const J:any=await import("./helpers/cms-design").catch(()=>null),says=async()=>J?(await J.judge(page,{root:"body",panelSpacing:false}).catch(()=>[])).map((f:any)=>f.rule+": "+f.says.slice(0,220)) as string[]:[];
      const L=await page.evaluate(()=>[...(globalThis as any).document.querySelectorAll("[aria-haspopup],summary")].map((e:any,i:number)=>{ e.setAttribute("data-zz-open",i); const r=e.getBoundingClientRect(); return {i,fold:e.tagName==="SUMMARY",ok:e.checkVisibility({visibilityProperty:true})&&r.width>2&&!e.disabled&&e.getAttribute("aria-expanded")!=="true"&&!(e.tagName==="SUMMARY"&&e.parentElement.open),name:(e.innerText||e.getAttribute("aria-label")||"menu").trim().replace(/\s+/g," ").slice(0,30)} }).filter((x:any)=>x.ok));
      let k=0; const before=L.length?await says():[]; for(const x of L){ const key=w+" "+x.name; if(G.__opened.has(key)||k>=5) continue; G.__opened.add(key); k++; const at=page.locator('[data-zz-open="'+x.i+'"]').first();
        if(x.fold) await at.evaluate((e:any)=>{ e.parentElement.open=true }).catch(()=>{}); else await at.click({timeout:1500}).catch(()=>console.log("SEE menu not opened: "+x.name)); await page.waitForTimeout(350);
        const kinds=new Map<string,string[]>(); for(const f of await says()) if(!before.includes(f)&&!/covered by/.test(f)){ const c=f.lastIndexOf(": "),a=f.slice(0,c),v=f.slice(c+2); kinds.set(a,[...(kinds.get(a)??[]),v]) } for(const [a,v] of kinds) console.log("SEE OLD FAULT "+n+"-"+w+" OPEN "+x.name+" "+a+": "+v[0]+(v.length>1?" (and "+(v.length-1)+" more)":"")); await page.screenshot({path:process.env.PEEK+"/"+n+"-open"+k+"-"+w+".png"});
        if(x.fold) await at.evaluate((e:any)=>{ e.parentElement.open=false }).catch(()=>{}); else { await at.click({timeout:1000}).catch(()=>{}); if(await at.getAttribute("aria-expanded",{timeout:500}).catch(()=>null)==="true") await page.keyboard.press("Escape") } await page.waitForTimeout(150) } }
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
  // The connections, each kind open, the nine tiles; the Event plan, an event open, a short and a long refusal at Save settings.
  for(const w of [1280,390].filter((_,i)=>i%Number(process.env.PARTS||1)===Number(process.env.PART||0))) it("the one table "+w,async()=>{ await size(w);
    await funnel(); await page.waitForLoadState("networkidle").catch(()=>{}); await page.waitForTimeout(2000); await press("Data"); await page.waitForTimeout(800); await shot("data-connections");
    const see=async(t:string,f:string)=>console.log("SEE",w,t,JSON.stringify(await page.evaluate(f)));
    await see("rects",`(()=>{const r=s=>{const e=[...document.querySelectorAll(s)].find(e=>e.offsetParent);if(!e)return 0;const b=e.getBoundingClientRect();return [b.left,b.top,b.width,b.height].map(x=>Math.round(x*100)/100)};return {panel:r(".lg-qpanel.active"),card:r(".l11-rows"),row:r("[data-l11-card]"),edit:r("[data-l11-edit]"),heads:[...document.querySelectorAll("[data-l11-list] thead th")].map(e=>e.getBoundingClientRect().left),save:r("[data-l11-save]"),site:r("[data-l11-site]"),sideways:document.documentElement.scrollWidth-innerWidth}})()`);
    const row=page.locator("[data-l11-card]").nth(1); const spots:any[]=[["name","[data-l11-name]"],["kind","[data-l11-kind]"],["state","[data-l11-state]"],["arrow",".one-arrow"]];
    for(const [n,s] of [...spots,["free",""]]) { if(s==="[data-l11-kind]"||!s){ const b=(await row.locator(s||"td:last-child").first().boundingBox())!; await page.mouse.click(b.x+b.width/(s?2:1.7),b.y+b.height/2) } else await row.locator(s).first().click({timeout:3000}).catch(()=>console.log("SEE no press "+n));
      await page.waitForTimeout(250); await see("press "+n,`[document.querySelectorAll("[data-l11-edit][aria-expanded=true]").length,document.activeElement.hasAttribute("data-l11-edit"),[...document.querySelectorAll(".one-arrow")].map(e=>e.textContent).join("")]`); await press("Cancel"); await page.waitForTimeout(150); }
    await row.locator("[data-l11-edit]").focus(); for(const k of ["Enter","Space"]) { await page.keyboard.press(k); await page.waitForTimeout(200); await see("key "+k,`document.querySelectorAll("[data-l11-edit][aria-expanded=true]").length`); await page.keyboard.press(k); await page.waitForTimeout(200); await see("again "+k,`[document.querySelectorAll("[data-l11-edit][aria-expanded=true]").length,document.activeElement.hasAttribute("data-l11-edit")]`); }
    for(const [n,f] of [["Amplitude","amplitude"],["Facebook","facebook"],["Google Analytics","google"],["Google Ads","ads"],["AppLovin","applovin"],["App account","account"]]) { await page.locator("[data-l11-edit]:visible").filter({hasText:n}).first().click({timeout:3000}).catch(()=>console.log("SEE no "+n)); await page.waitForTimeout(500); await shot("data-"+f); await press("Cancel"); await page.waitForTimeout(250); }
    for(const [n,f] of [["","connections-add"],["Pixel","data-pixel"],["Web address","data-web"],["Loops","data-loops"]]) { await press("+ Connection"); await page.waitForTimeout(400); if(n) await page.locator("[data-l11-picker] button:visible").filter({hasText:n}).first().click({timeout:3000}).catch(()=>console.log("SEE no "+n)); await page.waitForTimeout(500); await shot(f); await press("Cancel"); await page.waitForTimeout(250); }
    await page.evaluate(`(()=>{const a=window["__acc"]=1})()`); await press("+ Connection"); await see("new App account",`(()=>{[...document.querySelectorAll("[data-l11-choice]")].find(e=>e.textContent==="App account").click();return [...document.querySelectorAll("[data-l11-state]")].pop().textContent})()`); await press("Cancel");
    const area=async(f:string)=>page.evaluate(`(()=>{const a=window["__L11_AREA__"];const v=JSON.parse(JSON.stringify(a.get()));(${f})(v);a.set(v)})()`);
    await press("+ Connection"); await page.locator("[data-l11-picker] button:visible").filter({hasText:"Loops"}).first().click(); await see("new state",`[...document.querySelectorAll("[data-l11-state]")].map(e=>e.textContent)`); await press("Cancel"); const kept=await page.evaluate(`JSON.stringify(window["__L11_AREA__"].get())`);
    await area(`v=>{const l=v.connectors.find(c=>/AppLovin/.test(c.name));l.name="W".repeat(60);const f=v.connectors.find(c=>c.kind==="facebook");f.facebook.browser=f.facebook.server=false;v.connectors.forEach((c,i)=>{if(i===2)c.name="My analytics"})}`); await page.waitForTimeout(300); await shot("data-long");
    await see("long",`(()=>{const e=[...document.querySelectorAll("[data-l11-name]")].find(e=>/WW/.test(e.textContent));return [e.scrollWidth,e.clientWidth,e.parentNode.title.length,document.documentElement.scrollWidth-innerWidth]})()`);
    await page.locator("[data-l11-name]").filter({hasText:"WWW"}).click(); await page.waitForTimeout(300); await shot("data-long-open"); await press("Cancel");
    await area("v=>{v.connectors=[];v.plan.forEach(r=>r.cells=[])}"); await page.waitForTimeout(200); await shot("data-none"); await press("Event plan"); await page.waitForTimeout(400); await shot("grid-none"); await press("Sending only"); await page.waitForTimeout(200); await shot("grid-nothing"); await press("All moments"); await press("Funnel connections"); await page.waitForTimeout(300);
    await page.evaluate(`window["__L11_AREA__"].set(JSON.parse(${JSON.stringify(kept)}))`); await page.waitForTimeout(300);
    await press("Event plan"); await page.waitForTimeout(600); await shot("data-grid");
    const end=async(n:string)=>{ for(const f of [0,0.2,0.35,0.5,0.65,0.8]) for(const m of [0,0.33,0.67]) { await page.evaluate(`(e=>{e.style.marginTop="${m}px";e.style.maxHeight="calc(100dvh - ${292+f}px)";e.scrollTop=99999})(document.querySelector(".event-plan .table-wrapper"))`); await page.waitForTimeout(80); const b=(await page.locator(".event-plan .table-wrapper").first().boundingBox())!; const w=page.viewportSize()!.width; await page.screenshot({path:process.env.PEEK+"/end-"+n+"-"+f+"-"+m+"-"+w+".png",clip:{x:25,y:Math.round(b.y+b.height)-14,width:w-50,height:18}}); } await page.evaluate(`document.querySelector(".event-plan .table-wrapper").removeAttribute("style")`); };
    const roll=async(n:string)=>{ for(const s of [200,500,99999]) { await page.evaluate(`document.querySelector(".event-plan .table-wrapper").scrollTop=${s}`); await page.waitForTimeout(200); await shot(n+"-"+s); } };
    await roll("grid"); await end("grid"); await see("group",`(()=>{const w=document.querySelector(".event-plan .table-wrapper"),g=document.querySelector("#l11-popup-moments"),m=document.querySelector(".event-plan tbody th");w.scrollLeft=9999;const r=[w.scrollLeft,w.getBoundingClientRect().left,g.getBoundingClientRect().right,m.getBoundingClientRect().left];w.scrollLeft=0;return r})()`); await page.evaluate(`document.querySelector(".event-plan .table-wrapper").scrollLeft=9999`); await page.waitForTimeout(200); await shot("grid-right"); await page.evaluate(`(e=>{e.scrollTop=0;e.scrollLeft=0})(document.querySelector(".event-plan .table-wrapper"))`);
    await see("plan",`(()=>{const r=s=>{const e=document.querySelector(s).getBoundingClientRect();return [e.left,e.top,e.width,e.height].map(x=>Math.round(x*100)/100)};return {panel:r(".lg-qpanel.active"),card:r(".event-plan"),area:r(".event-plan .table-wrapper"),rows:[...document.querySelectorAll(".event-plan .tbl tbody tr:not([hidden])")].slice(0,6).map(e=>e.getBoundingClientRect().height)}})()`);
    const open=async()=>{ await page.locator("[data-l11-cell-key]:visible").first().click({timeout:2500}).catch(()=>console.log("SEE no event to open")); await page.waitForTimeout(500) }; await open(); await shot("data-cell");
    await press("Cancel"); await page.waitForTimeout(300); await shot("cell-closed");
    await press("Funnel connections"); await page.waitForTimeout(300); await page.locator("[data-l11-edit]:visible").first().click(); await page.locator("[data-l11-editor] input[name=name]").fill("Typed here"); await press("Event plan"); await page.waitForTimeout(400); await shot("grid-while-open"); await open(); await page.locator("input[name=event]:visible").fill("Begun"); await press("Save cell"); await page.waitForTimeout(300); await see("after cell save",`[!!document.querySelector("[data-l11-cell][open]"),document.querySelector("[data-l11-foot] [data-l11-save]")?"save in foot":"save elsewhere"]`);
    await press("Funnel connections"); await page.waitForTimeout(300); await see("left open",`[document.querySelectorAll("[data-l11-edit][aria-expanded=true]").length,document.querySelector("[data-l11-editor] input[name=name]")?.value,!!document.querySelector("[data-l11-last] [data-l11-save]"),document.querySelector("[data-l11-list]").getAttribute("role"),document.querySelectorAll("[data-l11-list] > tbody > tr").length]`); await shot("left-open"); await press("Cancel"); await press("Event plan"); await page.waitForTimeout(400); await open();
    await roll("cell"); await end("cell");
    // The table's last line, for the pixel script: the picture and where the table ends in it.
    const line=async(n:string,s:string)=>{ await page.waitForTimeout(150); await shot("line-"+n); await see("line "+n,`(()=>{const t=document.querySelector("${s}"),b=t.getBoundingClientRect(),q=(t.closest(".table-wrapper")||t).getBoundingClientRect();return {x0:Math.max(b.left,q.left),x1:Math.min(b.right,q.right),y:b.bottom-parseFloat(getComputedStyle(t).borderBottomWidth),area:q.height}})()`); };
    const T=".event-plan .tbl",roomy=page.viewportSize()!.height; const far=(l:number)=>page.evaluate(`(e=>{e.scrollTop=99999;e.scrollLeft=${l}})(document.querySelector(".event-plan .table-wrapper"))`);
    for(const h of [900,901,903]) { await page.setViewportSize({width:w,height:h}); await page.waitForTimeout(200); for(const l of [0,9999]) { await far(l); await line("open-"+h+"-"+(l?"right":"left"),T); } }
    // The sticky foot of an opened event taller than the area; "pad" is how it stood with the area's padding.
    for(const h of [roomy,600]) { await page.setViewportSize({width:w,height:h}); await page.waitForTimeout(200); for(const k of ["now","pad"]) { await page.evaluate(`(e=>{e.style.padding="${k==="pad"?"0 0 2px":""}";e.firstElementChild.style.borderBottom="${k==="pad"?"0":""}";e.scrollTop=0;e.scrollLeft=0})(document.querySelector(".event-plan .table-wrapper"))`); await page.waitForTimeout(150); await shot("foot-"+h+"-"+k); await see("foot "+h+"-"+k,`(()=>{const e=document.querySelector(".event-plan .table-wrapper"),f=document.querySelector("[data-l11-cell-body]>.table-actions").getBoundingClientRect(),b=e.getBoundingClientRect();return {area:b.bottom,foot:f.bottom,top:f.top,x:f.left,x1:f.right,height:b.height,all:e.scrollHeight}})()`); } await page.evaluate(`(e=>{e.style.padding="";e.firstElementChild.style.borderBottom=""})(document.querySelector(".event-plan .table-wrapper"))`); }
    await page.setViewportSize({width:w,height:roomy}); await far(0); await press("Cancel"); await page.waitForTimeout(200); await press("Sending only"); await page.waitForTimeout(200); await far(0); await line("sending",T);
    await page.locator("[data-l11-cell-key]:visible").last().click({timeout:2500}).catch(()=>console.log("SEE no last event")); await page.waitForTimeout(500); for(const l of [0,9999]) { await far(l); await line("last-open-"+(l?"right":"left"),T); } await press("Cancel"); await press("All moments");
    await press("Funnel connections"); await page.waitForTimeout(300); await page.locator("[data-l11-list]").evaluate((e:any)=>e.scrollIntoView({block:"end"})); await line("list","[data-l11-list]");
    await page.locator("[data-l11-edit]:visible").last().click(); await page.waitForTimeout(400); await page.locator("[data-l11-list]").evaluate((e:any)=>e.scrollIntoView({block:"end"})); await line("list-open","[data-l11-list]"); await press("Cancel"); await press("Event plan"); await page.waitForTimeout(400); await open();
    const at=(u:URL)=>/\/connectors$/.test(u.pathname); await page.route(at,r=>r.request().method()==="PUT"?r.fulfill({status:404,contentType:"application/json",body:"{}"}):r.fallback());
    const n=page.locator("input[name=event]:visible"); if(await n.count()) await n.fill("Begin"); await press("Save cell"); await press("Save settings"); await page.waitForTimeout(1500); await shot("data-plan-settings"); await roll("short");
    console.log("SEE",w,"line:",await page.evaluate(()=>{ const e=(globalThis as any).document.querySelector("[data-insp-host-status] [data-l11-refused]"); if(!e) return "none"; const t=e.textContent; e.textContent="Changed in another window. Copy your change, reload, then save again."; return t })); await shot("data-plan-settings-long"); await roll("long"); await end("long"); await page.unroute(at);
  },420000);
});
