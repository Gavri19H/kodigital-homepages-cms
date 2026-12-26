process.env.PART='0';process.env.PARTS='2';process.env.PEEK=process.env.HAND_PICTURES;
// HEAD of every picture run (tools/eyes.sh): the real editor with the redacted fixture. A batch adds cards/<Txx>-look.ts: it(...) blocks that press and call shot(name).
import { readFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { chromium, type Browser, type Page } from "playwright";
import { browserArgs } from "./helpers/browser-args";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import admin from "../src/admin/router";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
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
      const L=[...D.querySelectorAll("button,a,select,input:not([type=hidden]),summary,[role=tab]")].filter(seen);
      for(const e of L){ const s=(globalThis as any).getComputedStyle(e),t=(e.innerText||"").trim(); if(!t) continue;
        if(e.scrollWidth>e.clientWidth+1&&e.clientWidth>0&&s.overflow!=="visible"&&s.textOverflow!=="ellipsis") o.push("words cut without …: "+name(e));
        if(e.tagName==="BUTTON"&&!e.children.length){ const lh=parseFloat(s.lineHeight)||parseFloat(s.fontSize)*1.3,h=e.clientHeight-parseFloat(s.paddingTop)-parseFloat(s.paddingBottom),g=D.createRange(); g.selectNodeContents(e); const y=new Set([...g.getClientRects()].map((r:any)=>Math.round(r.top/4))); if(y.size>1&&h>lh*1.6) o.push("button on two lines: "+name(e)) } }
      const G=globalThis as any, clip=(e:any)=>{ let r:any=e.getBoundingClientRect(); r={l:r.left,t:r.top,r:r.right,b:r.bottom}; for(let p=e.parentElement;p;p=p.parentElement){ const s=G.getComputedStyle(p); if(s.overflowX!=="visible"||s.overflowY!=="visible"){ const q=p.getBoundingClientRect(); r={l:Math.max(r.l,q.left),t:Math.max(r.t,q.top),r:Math.min(r.r,q.right),b:Math.min(r.b,q.bottom)} } } return r };
      const layer=(e:any)=>{ for(let p=e;p;p=p.parentElement){ const s=G.getComputedStyle(p); if((s.position==="fixed"||s.position==="absolute"||s.position==="sticky")&&p.getBoundingClientRect().height>0) return p } return null };
      const C=L.map(e=>({e,r:clip(e),y:layer(e)}));
      for(let i=0;i<C.length;i++) for(let j=i+1;j<C.length;j++){ const a=C[i],b=C[j]; if(a.y!==b.y||a.e.contains(b.e)||b.e.contains(a.e)) continue; const l=Math.max(a.r.l,b.r.l),r=Math.min(a.r.r,b.r.r),t=Math.max(a.r.t,b.r.t),u=Math.min(a.r.b,b.r.b); if(r-l>3&&u-t>3) o.push("one over the other: "+name(a.e)+" / "+name(b.e)+" at "+Math.round(l)+","+Math.round(t)) }
      return [...new Set(o)].slice(0,8) });
    console.log("SEE",n+"-"+w+".png",bad.length?bad.join(" | "):"nothing measured wrong") };
  const chip=()=>page.locator("[data-studio-validation-chip]"), menu=()=>page.locator("[data-studio-drawer]");
  const say=async(n:string)=>console.log("SEE",n,JSON.stringify({chip:await chip().textContent(),tip:await chip().getAttribute("title"),status:await page.locator("[data-check-status]").textContent(),
    rows:await page.locator("[data-check-rows]>li").evaluateAll((l:any[])=>l.map(e=>e.querySelector("summary")?"> "+e.querySelector("summary").textContent:e.textContent)),
    box:await menu().evaluate((e:any)=>{const r=e.getBoundingClientRect(),l=e.querySelector("[data-check-rows]");return [r.left,r.top,r.width,r.bottom,l.scrollHeight,l.clientHeight].map(Math.round)}),
    line:await page.locator("#lg-section-error").textContent()}));
  for(const w of [1280,390]) for(const n of ["03","38"].filter((_,i)=>i%Number(process.env.PARTS)===Number(process.env.PART))) it("checks "+n+" "+w,async()=>{ await size(w);
    const r=db.prepare("SELECT public_id,section_name FROM leadgen_sections WHERE section_name LIKE ? ORDER BY id").all("Walk "+n+"%") as any[];
    await page.goto("https://studio.test/admin/leadgen/sections/"+r[0].public_id+"/edit?quote_id="+id("quotes",16)); await row(0).waitFor(); await page.waitForTimeout(2500);
    await page.locator("[data-studio-topbar] button:visible,[data-studio-topbar] summary:visible").filter({hasText:/Checks/}).first().click(); await page.waitForTimeout(900); await shot("checks-"+n);
  if(n==="38"){await say("38");for(const s of await page.locator("[data-check-rows] summary").all()) if(await s.isVisible()) await s.click(); await shot("open-38");}
  },60000);
  for(const w of [1280,390]) for(const n of ["03","38"].filter((_,i)=>i%2===Number(process.env.PART))) it("name "+n+w,async()=>{ await size(w); const r=db.prepare("SELECT public_id FROM leadgen_sections WHERE section_name LIKE ? ORDER BY id").all("Walk "+n+"%") as any[];
    await page.route(/\/admin\/leadgen\/sections\/[^/]+$/,x=>x.request().method()==="PATCH"&&n==="38"?x.fulfill({status:412,json:{error:"y".repeat(200)}}):x.fallback());
    await page.goto("https://studio.test/admin/leadgen/sections/"+r[0].public_id+"/edit?quote_id="+id("quotes",16)); await row(0).waitFor(); await page.waitForTimeout(2500);
    if(n==="38"){ await chip().click(); await page.locator("[data-check-fold] summary").last().click(); console.log("SEE ok",JSON.stringify(await page.locator("[data-level=ok] [data-check-said]").evaluateAll((l:any[])=>l.map(e=>[e.textContent,e.title])))); await page.locator("[data-close-work]").click(); }
    await page.locator("#lg-section-name").fill(n==="03"?"":"Walk 38 other"); await page.locator("#lg-section-save").click(); await page.waitForTimeout(2500); await page.locator("button:visible").filter({hasText:/Save for all/}).first().click({timeout:2000}).catch(()=>{}); await page.waitForTimeout(1500);
    await shot("said-"+n); const b=async(q:string)=>{const x=await page.locator(q).first().boundingBox();return x&&[x.x,x.y,x.width,x.height].map(Math.round)}; console.log("SEE",n,w,await page.locator("#lg-section-error").textContent(),JSON.stringify([await b("#lg-section-error"),await b("[data-studio-topbar]"),await b(".builder-grid")])); await chip().click({timeout:2500}); await page.unroute(/\/admin\/leadgen\/sections\/[^/]+$/);
  },60000);
});
