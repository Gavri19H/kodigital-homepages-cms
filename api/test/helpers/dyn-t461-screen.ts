import { expect } from "vitest";
import type { Page } from "playwright";
import { judge, labels, picture, twice, type Region } from "./cms-design";
import { openEditor, panel, phone, quiet, reload, visit, type Ed, type One, type World, type Obj } from "./dyn-t308-page";
import { openVisitor, save } from "./dyn-t335-same";
import { answers, settle } from "./dyn-t247-pieces";
import { confirmAll, drawn } from "./dyn-t336-waits";
import { API } from "./t39-stage";
import { openParents } from "./part-style";
import { press } from "./setting-check";
import { isDeepStrictEqual } from "node:util";

export const widths = [390,1280] as const;
export type Width = typeof widths[number];
export const clean = (x: unknown) => String(x).replace(/\s+/g, " ").slice(0,350);
export async function action(name: string, run: () => Promise<void>) {
  try { await run(); } catch (e) { expect.soft(false, name + " → " + clean(e)).toBe(true); }
}
export function see(ok: boolean, step: string, actual: unknown, want: string) {
  expect.soft(ok, step + " → " + clean(JSON.stringify(actual)) + ", expected " + want).toBe(true);
}

// T336.5 layout and canvas tests with the selected question as target.
type ColourRow = { p: Page; q: string };
async function layout(r: ColourRow): Promise<string[]> {
  return r.p.evaluate(() => {
    const w = globalThis as any, d = w.document, bad: string[] = [];
    const rect = (s: string) => [...d.querySelectorAll(s)].find(e => e.checkVisibility() && e.offsetHeight)?.getBoundingClientRect();
    const left = rect(".studio-cell-library"), mid = rect(".studio-cell-canvas"), right = rect(".studio-cell-inspector");
    if (!left || !mid || !right || (w.innerWidth === 1280
      ? left.width !== 230 || right.width !== 270 || left.right > mid.left + 1 || mid.right > right.left + 1
      : left.bottom > mid.top + 1 || mid.bottom > right.top + 1))
      bad.push("Layers, canvas, settings " + JSON.stringify([left, mid, right]));
    const bar = [".studio-back", "#lg-section-name", "[data-studio-status]", "[data-studio-validation-chip]",
      ".builder-menu > summary", "[data-preview-show]", "#lg-section-save"].map(s => rect("[data-studio-topbar] " + s));
    if (bar.some(b => !b || b.left < -1 || b.right > w.innerWidth + 1) ||
        Math.max(...bar.map(b => b.top)) >= Math.min(...bar.map(b => b.bottom))) bad.push("top bar " + JSON.stringify(bar));
    return bad;
  });
}

const canvasTarget = (r: ColourRow) => `[data-question-id="${r.q}"]`;

async function readyCanvas(r: ColourRow) {
  await drawn(r.p);
  await r.p.waitForFunction(({ phone, target }) => {
    const d = (globalThis as any).document.querySelector(phone)?.contentDocument;
    return d && [...d.querySelectorAll(target)].some(e =>
      e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().height);
  }, { phone, target: canvasTarget(r) });
}

async function canvas(r: ColourRow): Promise<string[]> {
  await readyCanvas(r);
  return r.p.locator(phone).evaluate((f: any, target) => {
    const d = f.contentDocument, bad: string[] = [];
    const seen = (e: any) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().height;
    if (!d || ![...d.querySelectorAll(target)].some(seen)) return ["part missing from phone"];
    const names = [...d.querySelectorAll("[data-canvas-name],[data-container-chip],.studio-container-chip,[data-lg-editor-only],[data-admin-preview-hint],[role=tooltip]")]
      .filter(e => seen(e) && e.innerText.trim());
    const walk = d.createTreeWalker(d.body, 4), range = d.createRange();
    for (let n; (n = walk.nextNode());) {
      if (!n.data.trim() || !seen(n.parentElement) || names.some(tag => tag.contains(n))) continue;
      range.selectNodeContents(n);
      for (const tag of names) {
        const a = tag.getBoundingClientRect();
        for (const b of range.getClientRects()) if (Math.min(a.right, b.right) - Math.max(a.left, b.left) >= 1 &&
          Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) >= 1) bad.push(tag.innerText.trim() + " covers " + n.data.trim());
      }
    }
    return bad;
  }, canvasTarget(r));
}

export async function inspect(p: Page, screen: string, region: Region, q?: string) {
  await settle(p);
  const found = [...await judge(p,region), ...twice(await labels(p,region.root))];
  if (q) {
    const row = { p,q };
    for (const says of await layout(row)) found.push({ rule:"Layout", says });
    for (const says of await canvas(row)) found.push({ rule:"Canvas", says });
    const ids = await p.locator(panel+" [data-insp-control]").filter({ visible:true }).evaluateAll((es:any[])=>es.map(e=>String(e.dataset.inspControl)));
    found.push(...twice(ids));
  }
  await picture(p,screen);
  for (const f of found) see(false,screen+" "+f.rule,f.says,"DESIGN.md");
}
export async function select(p: Ed, one: One, tab: string) {
  const target = one.q.startsWith("part-") ? '[data-outline-view="'+one.q+'"]' : '[data-outline-qid="'+one.q+'"] [data-outline-row]';
  await p.locator(target).first().evaluate((e:any)=>e.click());
  await p.locator(panel+' [data-insp-tab-btn="'+tab+'"]:visible').first().click();
  await settle(p);
}
export async function panelDesign(p: Ed, one: One, name: string, fits=false) {
  await inspect(p,name,{root:panel,panelSpacing:true,tabs:["Content","Style","Animation","Show when"],
    tabsAt:panel+" [data-insp-tab-btn]", fits},one.q);
}
export async function choose(p: Ed, one: One, path: string, pick: string, text=false) {
  const tab = path.split("/")[0]!;
  await select(p,one,tab[0]!.toUpperCase()+tab.slice(1));
  const control = p.locator(panel+' [data-insp-control="'+one.entry+'/'+path+'"]').first();
  if (!await control.count()) throw Error(path+" missing, expected "+pick);
  await openParents(control);
  if (text) {
    const box = control.locator("input:visible,textarea:visible").first();
    await box.fill(pick); await box.press("Tab");
  } else await press(control,pick);
  await quiet(p);
}
export const url = (one: One) => "/sections/"+one.edit.split("/sections/")[1]!.split("/")[0]!;
export const body = async (w:World,one:One) => (await w.s.send("GET",url(one))).content_json as Obj;
export async function seed(w:World,one:One,change:(props:Obj,components:Obj[])=>void) {
  const content_json = await body(w,one);
  change(content_json.components[1].props,content_json.components);
  await w.s.send("PATCH",url(one),{content_json});
}
export async function visitor(w:World,one:One,width:Width,before?:(p:Page)=>Promise<void>) {
  const p = await openVisitor(w,width);
  await before?.(p);
  await visit(p,one,width);
  await settle(p);
  return p;
}
export async function copies(w:World,one:One) {
  const path = url(one), current = (await body(w,one)).components[1].props;
  const original = w.s.db.prepare("SELECT v.public_id FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id=v.funnel_id WHERE f.public_id=?").get(one.funnel) as Obj;
  const b = await w.s.send("POST","/variants/"+original.public_id+"/fork",{});
  const copy = await w.s.send("POST",path+"/duplicate",{for_variant:b.public_id});
  const props = (await w.s.send("GET","/sections/"+copy.public_id)).content_json.components[1].props;
  see(copy.swapped?.placements===1 && copy.swapped.variant_public_id===b.public_id && isDeepStrictEqual(current,props),
    "Duplicate into B",[copy.swapped,props],"one placement with the saved part unchanged");
}

export type Way = "refused"|"lost"|"twice"|"other"|"offline"|"stored";
export const ways: Way[] = ["refused","lost","twice","other","offline","stored"];
export async function failure(w:World,one:One,width:Width,way:Way,change:(p: Ed,other:boolean)=>Promise<void>) {
  const mine = (method:string,path:string) => method==="PATCH" && path===API+url(one);
  let server!: Awaited<ReturnType<typeof answers>>;
  const p = await openEditor(w.s,one,width,async tab=>{ server=await answers(w.s,tab,mine); });
  const read = async () => (await body(w,one)).components[1].props;
  const old = await read();
  await change(p,false);
  if (way==="other") {
    const other = await openEditor(w.s,one,width);
    await change(other,true); await save(other);
  }
  const before = await read();
  const button=p.locator("#lg-section-save");
  const send = async () => {
    const n = server.asked.length;
    await button.click();
    await confirmAll(p.locator("[data-insp-save-all]"),async()=>server.asked.length>n);
    await quiet(p);
  };
  let offline = way==="offline" || way==="lost";
  const traffic:string[]=[];
  await p.route(u=>u.pathname===API+url(one),async route=>{
    const method=route.request().method();
    traffic.push(method);
    if(offline && (way==="offline" || method==="GET")) return route.abort();
    await route.fallback();
  });
  const saved = async () => {
    const after = await read();
    see(!isDeepStrictEqual(after,old),"Save "+way,after,"changed part");
    await reload(p);
    see(isDeepStrictEqual(after,await read()),"Reload "+way,await read(),"same stored part");
  };
  if (way==="offline") {
    await button.click();
    await confirmAll(p.locator("[data-insp-save-all]"),async()=>traffic.includes("PATCH"));
  } else {
    server.way=way==="twice"?"late":way==="stored"?"lost":way==="other"?"right":way;
    try {
      await send();
      if(way==="twice") {
        const all=p.locator("[data-insp-save-all]:visible");
        const active=await all.count()?all:button;
        const box=await active.boundingBox();
        if(box) await p.mouse.click(box.x+box.width/2,box.y+box.height/2);
        see(!!box && await active.isDisabled(),"Press twice",await active.isDisabled(),"Save locked");
      }
    } finally { server.release(); }
  }
  const status = p.getByText(way==="refused"?"Not saved. Try again.":"Save not confirmed. Try again.",{exact:true}).filter({visible:true});
  if(way==="refused" || way==="offline" || way==="lost") {
    await status.first().waitFor();
    see(!/x{100}/.test(await p.locator("body").innerText()),"Save "+way,"server details","no leaked server text");
    if(way!=="lost") see(isDeepStrictEqual(await read(),before),"Save "+way,await read(),"original intact");
    offline=false;
    traffic.length=0;
    await button.click();
    if (way!=="lost") await confirmAll(p.locator("[data-insp-save-all]"),async()=>traffic.includes("PATCH"));
    await status.first().waitFor({state:"hidden"});
    await quiet(p);
    if(way!=="refused") see(traffic[0]==="GET","Save again",traffic,"read first");
  }
  await quiet(p);
  if(way==="other") {
    see(!isDeepStrictEqual(old,before) && isDeepStrictEqual(before,await read()),"Save stale window",await read(),"other window preserved");
    return;
  }
  if(way==="stored") see(!await status.count(),"Recover committed Save",await status.count(),"no lingering warning");
  see(server.asked.filter(a=>a.status>=200 && a.status<300).length===1,"Save "+way,server.asked.map(a=>a.status),"one successful write");
  await saved();
}
