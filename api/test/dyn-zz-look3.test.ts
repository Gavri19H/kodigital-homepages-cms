process.env.PART='3';process.env.PARTS='4';process.env.PEEK=process.env.HAND_PICTURES;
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
// parts: 4
  // When a part starts. Parts 0, 1: the pictures at 1280 and 390. Part 2: what is stored for each choice, read from the database after Save.
  { const P=Number(process.env.PART??0), w=[1280,390,1280,1280][P]!; const NAMES=["part-card","part-amount","part-table","part-name","part-slider","part-choice"];
    const fixture=JSON.parse(readFileSync(new URL("./fixtures/dyn-look-p05-allparts.json",import.meta.url),"utf8"));
    const ids:Record<string,string>={}; let sec="";
    const setup=()=>{ const s=db.prepare("SELECT id,public_id,content_json FROM leadgen_sections WHERE section_name='Walk 03 goals_intro'").get() as any; sec=s.public_id;
      const c=JSON.parse(s.content_json); const b=c.components.find((n:any)=>n.type==="ContinueButton"); ids["part-button"]=b.question_id;
      for(const e of NAMES){ const n=structuredClone(fixture.screens.find((x:any)=>x.entry===e).section.content_json.components[1]); if(n.props?.dyn) delete n.props.dyn.motion; ids[e]=n.question_id; c.components.splice(c.components.indexOf(b),0,n); }
      db.prepare("UPDATE leadgen_sections SET content_json=? WHERE id=?").run(JSON.stringify(c),s.id); };
    const top=async()=>{ if(w===390) await page.locator(".studio-cell-inspector").evaluate((e:any)=>e.scrollIntoView({block:"start"})); };
    const open=async()=>{ await page.goto("https://studio.test/admin/leadgen/sections/"+sec+"/edit"); await page.waitForTimeout(1500); };
    const A=".studio-cell-inspector ", vis=(x:string)=>page.locator(A+x).filter({visible:true});
    const anim=async(e:string)=>{ await page.locator(`[data-outline-qid="${ids[e]}"] [data-outline-row]`).first().evaluate((x:any)=>x.click()); await page.waitForTimeout(600); await vis('[data-insp-tab-btn="Animation"]').first().click(); await page.waitForTimeout(500); await top(); return (await vis("[data-part-timing]").allInnerTexts()).join("|"); };
    const timing=async()=>{ await vis("[data-part-timing]").first().click(); await page.waitForTimeout(1300); await top(); };
    const says=()=>page.evaluate("(()=>{const e=document.querySelector('[data-part-start]');if(!e)return 'no box';const s=e.querySelector('[data-timing-starts]'),b=[...e.querySelectorAll('[data-choice-bar] button')].filter(x=>x.checkVisibility());return (b.length?'bar('+b.map(x=>x.textContent).join(',')+') ':'list('+[...s.options].map(x=>x.textContent).join(',')+') ')+s.selectedOptions[0]?.textContent+', '+e.querySelector('[data-timing-wait] label').textContent+' '+e.querySelector('[data-timing-wait] input').value+', dots '+e.querySelectorAll('[data-here-dot]').length+', alerts '+e.querySelectorAll('[role=alert]').length})()");
    const pick=async(label:string)=>{ const bar=vis("[data-part-start] [data-choice-bar] button").filter({hasText:label}); if(await bar.count()) await bar.first().click(); else await vis("[data-timing-starts]").first().selectOption({label}); await page.waitForTimeout(500); };
    const wait=async(v:string)=>{ const f=vis("[data-timing-wait] input").first(); await f.fill(v); await f.press("Tab"); await page.waitForTimeout(900); };
    const stored=(e:string)=>{ const n=JSON.parse((db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id=?").get(sec) as any).content_json).components.find((x:any)=>x.question_id===ids[e]); return JSON.stringify({look:n.look,motion:n.props?.dyn?.motion,dyn:n.props?.dyn&&Object.keys(n.props.dyn)}); };
    const saveIt=async()=>{ await page.locator("button:visible").filter({hasText:/^\s*Save\s*$/}).first().click(); await page.waitForTimeout(1800); };
    if(P<2) it("pictures "+w,async()=>{ await size(w); setup(); await open(); await shot("save-bar");
      console.log("SEE",w,"line",await anim("part-button")); await shot("panel-animation"); await timing(); await shot("panel-timing-starts"); console.log("SEE",w,"first",await says());
      for(const c of ["After previous","At time","On scroll","With screen"]){ await pick(c); console.log("SEE",w,c,"->",await says()); if(c==="At time") await wait("2"); await shot("starts-"+c.toLowerCase().replace(/ /g,"-")); }
      await pick("After previous"); await wait("1.5"); await vis('[data-insp-tab-btn="Timing"]').first().click(); await anim("part-button"); await timing(); await shot("dot-and-reset"); console.log("SEE",w,"dots",await says());
      await vis("[data-part-start] [data-timing-heading] [data-look-reset]").first().click({timeout:3000}).catch(()=>console.log("SEE no Reset beside Starts")); await page.waitForTimeout(900); console.log("SEE",w,"Starts reset ->",await says());
      await page.locator("[data-timing-part]:visible>[role=button]").filter({hasText:"We'll build"}).first().click(); await page.waitForTimeout(1200); await shot("long-name");
      await vis("summary").filter({hasText:/^\s*Parts\s*$/}).first().click({timeout:3000}).catch(()=>console.log("SEE no fold Parts")); await page.waitForTimeout(500); await shot("fold-parts");
      await anim("part-card"); await timing(); await pick("At time"); await wait("2"); await shot("card-at-time"); console.log("SEE",w,"card",await says());
      for(const v of ["-3","99",""]){ await wait(v); console.log("SEE",w,"typed",JSON.stringify(v),"->",await says()); }
      console.log("SEE",w,"timeline",await page.evaluate("[...document.querySelectorAll('[data-timing-part]>[role=button]')].map(x=>x.textContent).join(' / ')"));
      console.log("SEE",w,"parts",await page.evaluate("[...document.querySelectorAll('[data-outline-qid] [data-outline-row]')].map(x=>x.innerText.replace(/\\s+/g,' ')).join(' / ')"));
      await page.locator("[data-timing-open]:visible").first().click({timeout:2500}).catch(()=>console.log("SEE no full view button")); await page.waitForTimeout(900); await shot("timing-full"); },150000);
    else it("stored "+P,async()=>{ const orig=page;
      const H=(await import("./helpers/t41-stage")) as any, {API,editSection}=(await import("./helpers/t39-stage")) as any, {loadFixture}=(await import("./helpers/dyn-look-p05-fixture-load")) as any, {markOlderEngine}=(await import("./helpers/dyn-look-engine-marker")) as any;
      const mine=P===2?["part-button","part-card","part-choice","part-email"]:["part-amount","part-table","part-name","part-slider","part-iconlist"], q:any={}, quote:any={};
      const st=await H.openStage({seedOffers:false,usVisitor:true,runtimeAssets:true,ordinaryBrowser:true});
      try{ for(const x of fixture.screens){ const c=x.section.content_json.components; if(!mine.includes(x.entry)) continue; q[x.entry]=c[1].question_id; if(c[0].type!=="ContinueButton") ((c[0].props??={}).dyn??={}).motion={enter:"fade_up"}; if(c[1].props?.dyn) delete c[1].props.dyn.motion; }
        const got=await loadFixture(async(method:string,path:string,body:any)=>{ const r=await st.ask(API+path,{method,headers:{"content-type":"application/json"},body:JSON.stringify(body)}); return {status:r.status,text:await r.text()}; },fixture,(i:any)=>markOlderEngine(st.db,i));
        for(const e of mine){ const last=await st.section("Finish "+e,[H.text("done","Done"),H.go_on("finish")],{activity:"Sample",vertical:"Sample"});
          const m=await st.send("POST","/quotes",{quote_name:"M "+e,funnel_name:"M "+e,activity:"Sample",verticals:["Sample"],status:"active"}); quote[e]=m.public_id??m.quote.public_id; const f=m.funnels[0].public_id;
          await st.pages(m.funnels[0].variants[0].public_id,[got.sections[e],last]);
          const t=await st.send("GET",`/dyn/looks-move/${f}/compare`).catch(()=>null); if(t?.token) await st.send("POST",`/dyn/looks-move/${f}`,{token:t.token}).catch(()=>{});
          await st.send("PUT",`/funnels/${f}/theme`,{theme_json:{theme_id:got.theme}}); st.link("one",quote[e],"m-"+e); }
        const raw=(e:string)=>JSON.parse(st.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id=?").get(got.sections[e]).content_json);
        const node=(e:string)=>raw(e).components.find((x:any)=>x.question_id===q[e]);
        const kept=(e:string)=>{ const n=node(e), look:any={}; for(const [r,v] of Object.entries(n.look??{}) as any) for(const k of Object.keys(v)) if(k.startsWith("motion.")) (look[r]??={})[k]=v[k]; return JSON.stringify({look,motion:n.props?.dyn?.motion??null}); };
        const visit=async(e:string)=>{ const p=await st.open(390,844); await p.context().addInitScript("(()=>{window.__m=[];new MutationObserver(l=>{for(const r of l)window.__m.push([performance.now(),r.target.getAttribute('data-question-id')||r.target.getAttribute('data-lg-dyn-id')||r.target.tagName,r.target.getAttribute('data-lg-motion')])}).observe(document,{subtree:true,attributes:true,attributeFilter:['data-lg-motion']})})()");
          try{ await p.goto("https://one.test/lg/m-"+e); await p.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({state:"attached"}); await p.waitForTimeout(3600);
            return JSON.stringify(await p.evaluate("(()=>{const q='"+q[e]+"',m=window.__m,a=m.filter(x=>x[1]===q&&x[2]==='in')[0],b=m.filter(x=>x[1]!==q&&x[2]==='in')[0],d=document.querySelector('[data-question-id=\"'+q+'\"],[data-lg-dyn-id=\"'+q+'\"]');return {after:a&&b?Math.round((a[0]-b[0])/10)/100:null,state:d?.getAttribute('data-lg-motion')??null}})()")); } finally{ await p.context().close(); } };
        for(const e of mine) try{ page=await H.editor(st,1280); page.setDefaultTimeout(9000); await page.setViewportSize({width:1280,height:900}); ids[e]=q[e];
          const go=async()=>{ await page.goto(editSection(got.sections[e],quote[e])); await page.locator("[data-outline-current-section]").first().waitFor({state:"attached"}); await page.waitForTimeout(1500); };
          const read=async()=>{ const l=await anim(e); await timing(); return l+" | "+String(await says()).replace(/^.*?\) /,""); };
          const start=raw(e), first=JSON.stringify(node(e)); console.log("SEE",e,"before",kept(e),await visit(e));
          for(const [c,v] of [["After previous","1.5"],["On scroll","0"],["At time","2"],["With screen","0"]] as const){ await go(); await read(); await pick(c); await wait(v); await H.save(page); await go(); console.log("SEE",e,c,v,"=",kept(e),"|",await read(),"| visitor",c==="On scroll"?"-":await visit(e)); }
          console.log("SEE",e,"part as before the first choice, letter for letter:",JSON.stringify(node(e))===first);
          // Sections stored before this batch.
          const role=({"part-button":"button","part-card":"info_card","part-choice":"answer_list","part-email":"input","part-amount":"input","part-table":"body_text","part-name":"input","part-slider":"input","part-iconlist":"body_text"} as any)[e];
          for(const old of [{"motion.in.start":"after_prev","motion.in.delay_ms":1500},{"motion.in.delay_ms":1500},{"motion.in.start":"show","motion.in.delay_ms":1500}] as any[]){ const c=structuredClone(start), n=c.components.find((x:any)=>x.question_id===q[e]); n.look={...n.look,[role]:{...n.look?.[role],...old}}; st.db.prepare("UPDATE leadgen_sections SET content_json=? WHERE public_id=?").run(JSON.stringify(c),got.sections[e]); await go(); console.log("SEE old",e,Object.values(old).join(" "),"|",await read(),"| visitor",await visit(e)); }
          if(["part-button","part-email"].includes(e)) for(const [view,which] of [["phone","Starts"],["Desktop","Starts"],["phone","Wait"]] as const){ const c=structuredClone(start), n=c.components.find((x:any)=>x.question_id===q[e]); n.look={...n.look,[role]:{...n.look?.[role],"motion.in.start":"after_prev","motion.in.delay_ms":1500,"motion.in.start@desktop":"scroll","motion.in.delay_ms@desktop":3000}}; st.db.prepare("UPDATE leadgen_sections SET content_json=? WHERE public_id=?").run(JSON.stringify(c),got.sections[e]);
            await go(); const was=await read(); if(view==="Desktop"){ await vis("[data-timing-desktop]").first().click(); await page.waitForTimeout(400); } const seen=await says();
            await vis(which==="Starts"?"[data-timing-heading] [data-look-reset]":"[data-timing-wait] [data-look-reset]").first().click(); await page.waitForTimeout(1200); const now=await says(); await H.save(page); await go(); console.log("SEE reset",which,"on",view,e,"|",was,"| view:",String(seen).replace(/^.*?\) /,""),"| after:",String(now).replace(/^.*?\) /,""),"| stored",kept(e),"| reopened",await read()); }
          await page.context().close(); } catch(x){ console.log("SEE STOPPED",e,String(x).split("\n").slice(0,2).join(" ").slice(0,300)); }
      } finally{ page=orig; await st.close(); } },900000); }
});
