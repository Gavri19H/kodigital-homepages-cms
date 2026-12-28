// T150.1. The section picker has no draft fields. Creating is immediate.
// Observe creation separately from the subsequent placement.
const line = "Save not confirmed. Try again.";
const screens = ["screens-pages","screens-funnel","screens-first","screens-picker","top-screens"] as const;
type Screen = typeof screens[number];
const tabs = ["Screens", "Look", "Logic", "Data", "Launch"];
const faults = {
  "Funnel editor": "Hide Launch",
  "One place": "Duplicate a visible action",
  "Words": "Insert a paragraph",
  "Controls": "Add a range slider",
  "Look": "Paint a button green",
  "Minimal": "Hide a common action",
  "Phone and computer": "Clip the words Section cut in a 10 px box",
};
type Rule = keyof typeof faults;
const rules = Object.keys(faults) as Rule[];
const modes = ["lost","silence","503","empty object","201 Extra","200 Extra","lost then 400"] as const;
type Mode = typeof modes[number] | "unstored" | "hold";

import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { beforeAll, afterAll, describe, it } from "vitest";
import type { Request as BrowserRequest } from "playwright";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { API, openStage, next, words, button, seen, type Stage, type Page, type Locator } from "./helpers/t39-stage";
import { breakIt, judge, labels, noteBreak, picture, twice, type Finding, type Region } from "./helpers/cms-design";

const header = ".lg-editor-head", tabsAt = ".lg-qtabs .lg-qgroup", picker = "[data-template-menu]";
const board = '[data-insp-entry="fn-board"]';
const names = ["Welcome", "Details", "Family budget", "Finish", "Extra"];
const serverWords = "Unexpected_response_".repeat(10);
type Side = "East" | "West";
const sides = ["East", "West"] as const;
const visible = (root: Locator | Page, css: string) => root.locator(css).filter({ visible: true });
const col = (p: Page, name: string) => visible(p, "[data-funnel-col]").filter({
  has: visible(p, "[data-funnel-name]").filter({ hasText: new RegExp("^" + name + "$") })
});
const pages = (l: Locator) => visible(l, "[data-page-card]");
const settle = (p: Page) => p.evaluate(`(async () => {
  await document.fonts.ready;
  for (const a of document.getAnimations()) if (a instanceof CSSTransition) a.finish();
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
})()`);
function check(ok: unknown, what: string, got: unknown): asserts ok {
  if (!ok) throw new Error(what + " — saw " + JSON.stringify(got));
}
function same(got: unknown, want: unknown, what: string) {
  check(JSON.stringify(got) === JSON.stringify(want), what + " expected " + JSON.stringify(want), got);
}

const subTab = (p: Page, tab: string) => visible(p, board + ' [data-insp-tab-btn="'+tab+'"]')
  .or(visible(p, board + ' [data-insp-tab-btn]').filter({hasText:new RegExp("^\\s*"+tab+"\\s*$","i")}));
async function selectTab(p: Page, tab: string) {
  const item = subTab(p, tab);
  if (await item.getAttribute("aria-selected") !== "true") await item.click();
  await settle(p);
}
async function ready(p: Page) {
  await visible(p, board+" [data-funnel-col]").first().waitFor({timeout:8000});
  await settle(p);
  await selectTab(p, "Pages");
  same(await subTab(p, "Pages").getAttribute("aria-selected"), "true", "Screens / Pages");
  await col(p,"East").waitFor();
}
async function seed(s: Stage, many: boolean) {
  const ids: string[] = [];
  const texts = names.slice();
  if (many) texts[2] = "Family budget for next winter " + "and the following year ".repeat(3).trim();
  for (const [i, name] of texts.entries())
    ids.push(await s.section(name, [words(name, i+1), next(i+1)], {activity:"Insurance", vertical:"Home"}));
  const made = await s.send("POST", "/quotes", { quote_name:"Cover", funnel_name:"East", status:"draft",
    activity:"Insurance", verticals:["Home"] });
  const id = String(made.public_id ?? made.quote?.public_id);
  const east = String(made.funnels[0].variants[0].public_id);
  if (!(await s.send("GET", "/quotes/" + id + "/shared-page")).shared_page)
    await s.send("POST", "/quotes/" + id + "/shared-page", {});
  const fixed = (i: number) => ({kind:"fixed", section_id:ids[i]});
  await s.send("PUT", "/quotes/" + id + "/shared-page", {slots:[fixed(0)]});
  const own: {name?:string; slots:ReturnType<typeof fixed>[]}[] = [{slots:[fixed(1)]}, {slots:[fixed(2)]}];
  if (many) {
    while (own.length < 177) own.push({slots:[]});
    for (let i=0; i<12; i++) own[i]!.name = "Stored " + (i+2);
  }
  await s.send("PUT", "/variants/" + east, {pages:own});
  const west = String((await s.send("POST", "/quotes/" + id + "/funnels", {funnel_name:"West"})).variants[0].public_id);
  await s.send("PUT", "/variants/" + west, {pages:[{slots:[fixed(3)]}]});
  return {east, west, ids, texts, url: "/admin/leadgen/quotes/" + id + "/edit"};
}

type Cover = Awaited<ReturnType<typeof seed>>;
type Write = {path:string; body:string; status?:number; reply?:string; sent?:number|string};
type Section = {id:string; name:string};
function sections(s:Stage): Section[] {
  return s.db.prepare("SELECT public_id AS id, section_name AS name FROM leadgen_sections ORDER BY id").all();
}
function stored(s:Stage, variant:string) {
  const rows = s.db.prepare(`SELECT p.id AS page, t.id AS slot, x.public_id AS section
    FROM leadgen_funnel_variants v JOIN leadgen_funnel_pages p ON p.variant_id=v.id
    LEFT JOIN leadgen_funnel_page_slots t ON t.page_id=p.id
    LEFT JOIN leadgen_funnel_variant_sections vs ON vs.slot_id=t.id AND vs.page_id=p.id
    LEFT JOIN leadgen_sections x ON x.id=vs.section_id
    WHERE v.public_id=? ORDER BY p.position, t.position`).all(variant);
  const byPage = new Map<number,string[]>();
  for (const r of rows) {
    if (!byPage.has(r.page)) byPage.set(r.page, []);
    if (r.slot != null) byPage.get(r.page)!.push(r.section);
  }
  return [...byPage.values()];
}

const creates = (method:string,path:string) => method==="POST" && path===API+"/sections";
const places = (method:string,path:string) => method==="PUT" && path.startsWith(API+"/variants/") &&
  !path.slice((API+"/variants/").length).includes("/");

// Keep the editor and its writes same-origin. A cut happens on the actual wire,
// after the router and all of its work have finished.
async function serve(s:Stage, cover:Cover, mode:Mode) {
  const posts:Write[] = [], puts:Write[] = [], errors:string[] = [];
  const held = new Set<ServerResponse>();
  let releaseFirst:(()=>void)|undefined;
  const server = createServer(async (req,out) => {
    try {
      const url = new URL(req.url!, "http://"+req.headers.host);
      const method = req.method!, path=url.pathname;
      const chunks:Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = Buffer.concat(chunks).toString();
      const headers = new Headers();
      for (const [key,value] of Object.entries(req.headers)) if (value!==undefined) headers.set(key,String(value));
      headers.set("cf-connecting-ip","192.0.2.17");
      const write:Write = {path,body};
      const post = creates(method,path);
      if (post) posts.push(write);
      if (places(method,path)) puts.push(write);
      const hold=()=>{
        held.add(out);
        out.once("close",()=>held.delete(out));
        write.sent="held";
      };
      // Drop before routing. The ordinary silence trial holds the response
      // only after the same handler that serves the retry has stored the row.
      if (post && write===posts[0] && mode==="unstored") return hold();
      const refuse = (status:number) => {
        write.sent = status;
        out.writeHead(status, {"content-type":"application/json"}).end(JSON.stringify({error:"unknown",message:serverWords}));
      };
      // A forced refusal doesn't call a second creation handler.
      if (post && posts.length===2 && mode==="lost then 400") return refuse(400);
      const res = path.startsWith("/lg/runtime/") ?
        await leadgenPublicRouter.request(url.href, {headers}, {...s.env,EDGE_INNER:"1"}) :
        path.includes("double-count-check") ? Response.json({warnings:[]}) :
        await s.ask(path+url.search,{method,headers:Object.fromEntries(headers),body:body || null});
      const bytes = Buffer.from(await res.arrayBuffer());
      write.status=res.status;
      if (post || places(method,path)) write.reply = bytes.toString();
      const deliver=()=>{
        write.sent=res.status;
        out.writeHead(res.status,[...res.headers].filter(([k])=>!["strict-transport-security","content-security-policy"].includes(k)));
        out.end(bytes);
      };
      if (post && write===posts[0] && res.ok) {
        if (mode==="hold" || mode==="silence") {
          if (mode==="hold") releaseFirst=()=>{
            check(held.has(out) && !out.destroyed,"first answer still pending",write);
            deliver();
          };
          return hold();
        }
        if (mode==="lost" || mode==="lost then 400") {
          check(bytes.length>1,"LOST requires more than one byte",write);
          write.sent="cut";
          out.writeHead(200, {"content-type":"application/json","content-length":bytes.length});
          out.write(bytes.subarray(0,1),()=>setTimeout(()=>req.socket.destroy(),50));
          return;
        }
        if (mode==="503") return refuse(503);
        write.sent = mode==="200 Extra" ? 200 : 201;
        const answer = mode==="empty object" ? {} : {...JSON.parse(write.reply!),public_id:cover.ids[4]};
        out.writeHead(write.sent,{"content-type":"application/json"}).end(JSON.stringify(answer));
        return;
      }
      deliver();
    } catch (e) {
      errors.push(String(e));
      if (!out.headersSent) out.writeHead(500);
      out.end();
    }
  });
  await new Promise<void>((resolve,reject)=>{
    server.once("error",reject);
    server.listen(0,"127.0.0.1",resolve);
  });
  const origin = "http://127.0.0.1:"+(server.address() as AddressInfo).port;
  async function stop() {
    for (const out of held) out.destroy();
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
  }
  function release() {
    check(releaseFirst,"missing held response",posts);
    releaseFirst();
    releaseFirst=undefined;
  }
  return {origin,posts,puts,errors,stop,release};
}

async function visit(width:number, mode:Mode, many=false) {
  const s=await openStage({runtimeAssets:true,seedOffers:false,usVisitor:true,ordinaryBrowser:true,hasTouch:width===390});
  let server:Awaited<ReturnType<typeof serve>>|undefined;
  const close=async()=>{
    try { await s.close(); } finally { await server?.stop(); s.db.close(); }
  };
  try {
    const cover=await seed(s,many), initial=sections(s);
    server=await serve(s,cover,mode);
    const {origin,posts,puts,errors}=server;
    const p=await s.open(width,width===390 ? 844 : 900);
    p.setDefaultTimeout(4000);
    p.setDefaultNavigationTimeout(10000);
    await p.route("**/*", route=>{
      const url=new URL(route.request().url());
      if (url.origin!==origin || !/^\/(?:admin\/|api\/admin\/|lg\/runtime\/)/.test(url.pathname)) return route.abort();
      return route.continue();
    });
    const started:{method:string; at:number}[]=[], done:{method:string; path:string; at:number; failure?:string}[]=[];
    p.on("request",r=>{
      const method=r.method(), path=new URL(r.url()).pathname;
      if (creates(method,path) || places(method,path)) started.push({method,at:performance.now()});
    });
    const finish=(r:BrowserRequest)=>{
      const method=r.method(), path=new URL(r.url()).pathname;
      if (creates(method,path) || places(method,path)) done.push({method,path,at:performance.now(),failure:r.failure()?.errorText});
    };
    p.on("requestfinished",finish);
    p.on("requestfailed",finish);
    await p.goto(origin+cover.url);
    await ready(p);
    same({posts,puts,errors},{posts:[],puts:[],errors:[]},"before the first press");
    return {p,s,mode,width,cover,posts,puts,errors,started,done,close,release:server.release,
      added:()=>sections(s).filter(x=>!initial.some(y=>x.id===y.id))};
  } catch (e) { await close(); throw e; }
}
type Visit=Awaited<ReturnType<typeof visit>>;
const target=(p:Page,side:Side)=>pages(col(p,side)).filter({
  has:visible(p,"[data-sec-chip] .lg-sc-name").filter({hasText:side==="East" ? /^Details$/ : /^Finish$/})
});
async function openPicker({p,width}:Visit,side:Side) {
  const card=target(p,side), number=visible(card,".lg-page-num");
  if (width===390) await number.tap();
  else await number.hover();
  await visible(card,"[data-add-section]").click();
  await visible(p,picker).waitFor();
  await settle(p);
}
const newSection=(p:Page)=>visible(p,picker).getByText(/^\+\s*New section$/i).filter({visible:true});
async function pressWhileHeld({p,width}:Visit) {
  const card=target(p,"East"), number=visible(card,".lg-page-num");
  same(await number.count(),1,"East page above Details during creation");
  // A disabled trigger, a closed picker and an unpressable entry are all
  // valid guards. Allow actionability timeouts only on this second gesture.
  const options={timeout:1200};
  try {
    if (!await newSection(p).isVisible()) {
      if (width===390) await number.tap(options);
      else await number.hover(options);
      await visible(card,"[data-add-section]").click(options);
    }
    await newSection(p).click(options);
  } catch (e) {
    if (!(e instanceof Error && e.name==="TimeoutError")) throw e;
  }
  await settle(p);
}
async function wait(v:Visit, test:()=>boolean, what:string, ms=4000) {
  const until=Date.now()+ms;
  while (!test() && !v.errors.length && Date.now()<until) await v.p.waitForTimeout(20);
  if (!test() || v.errors.length)
    check(false,what,{posts:v.posts,puts:v.puts,done:v.done,errors:v.errors,screen:await seen(v.p)});
}
async function pressNew(v:Visit,side:Side,beforePress?:()=>Promise<void>) {
  const n=v.posts.length;
  await openPicker(v,side);
  await beforePress?.();
  await newSection(v.p).click();
  await wait(v,()=>v.posts[n]?.sent!=null,side+" creation handler");
  if (v.mode!=="hold") {
    await wait(v,()=>v.done.filter(x=>x.method==="POST").length>n,side+" creation response",
      v.posts[n]!.sent==="held" ? 18000 : 4000);
  }
  await settle(v.p);
}
async function drawn(p: Page, name: string) {
  return pages(col(p,name)).evaluateAll((cards:any[]) => cards.map(card =>
    [...card.querySelectorAll("[data-sec-chip]")].filter(e => e.checkVisibility())
      .map(e => e.querySelector(".lg-sc-name")?.innerText.trim())));
}

async function noDot(p:Page) {
  return visible(p,header).evaluate((head:any)=>{
    const dots=[...head.querySelectorAll(".studio-unsaved")].filter(e=>{
      const r=e.getBoundingClientRect();
      return e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && r.width>0 && r.height>0 &&
        (globalThis as any).getComputedStyle(e).backgroundColor!=="rgba(0, 0, 0, 0)";
    });
    return {cover:head.innerText.includes("Cover"),dots:dots.length};
  });
}

const notice=(p:Page|Locator)=>p.getByText(line,{exact:true}).filter({visible:true});
async function messages(p:Page) {
  const text=await seen(p);
  return {total:text.split(line).length-1,east:await notice(col(p,"East")).count(),
    retry:await button(p,/^try again$/i).count(),
    server:text.includes("Unexpected_response_"), alerts:(await visible(p,"[role=alert]").allInnerTexts())
      .map(t=>t.trim()).filter(t=>t && t!==line)};
}
const expectedMessages=(lost:boolean)=>({total:+lost,east:+lost,retry:0,server:false,alerts:[]});
const replyId=(a:Write)=>JSON.parse(a.reply!).public_id as string;

async function trial(width:number,mode:Mode,both=false) {
  const v=await visit(width,mode);
  const {p,s,cover,posts,puts,done}=v;
  const problems:string[]=[];
  // Keep going after a wrong line, so the same trial can expose the duplicate.
  const compare=(what:string,got:unknown,want:unknown)=>{
    if (JSON.stringify(got)!==JSON.stringify(want))
      problems.push(what+" expected "+JSON.stringify(want)+" saw "+JSON.stringify(got));
  };
  const placements:Side[]=[], order:string[]=[];
  const east:string[]=[], west:string[]=[];
  async function stillUnsure() {
    compare("East while picker is open",await messages(p),expectedMessages(true));
  }
  async function checkpoint(where:string,lost:boolean,phase:"held"|"unstored"|"normal"="normal") {
    const added=v.added();
    compare(where+" stored ids",added.map(x=>x.id).sort(),phase==="unstored"?[]:[...new Set(order)].sort());
    compare(where+" creation count",posts.length,order.length);
    compare(where+" browser writes",v.started.map(w=>w.method).sort(),
      [...order.map(()=>"POST"),...placements.map(()=>"PUT")]);
    compare(where+" placements",puts.map(a=>[a.path,a.status]),
      placements.map(side=>[API+"/variants/"+(side==="East" ? cover.east : cover.west),200]));
    compare(where+" writes finished",done.length,phase==="held"?0:order.length+placements.length);
    const expected = {East:[[cover.ids[1],...east],[cover.ids[2]]],West:[[cover.ids[3],...west]]};
    const records = [...cover.ids.map((id,i)=>({id,name:names[i]})),...added];
    for (const side of sides) {
      compare(where+" "+side+" stored", stored(s,side==="East"?cover.east:cover.west),expected[side]);
      compare(where+" "+side+" on screen",await drawn(p,side),
        expected[side].map(page=>page.map(id=>records.find(x=>x.id===id)?.name)));
    }
    const found=await messages(p);
    if (JSON.stringify(found)!==JSON.stringify(expectedMessages(lost)))
      problems.push(where+" expected "+JSON.stringify(expectedMessages(lost))+" saw "+JSON.stringify({found,text:await seen(p)}));
    compare(where+" Cover",await noDot(p),{cover:true,dots:0});
    compare(where+" dialogs",p.asked,[]);
    compare(where+" server",v.errors,[]);
  }
  async function placed(side:Side,id:string) {
    placements.push(side);
    (side==="East" ? east : west).push(id);
    await wait(v,()=>done.filter(x=>x.method==="PUT").length>=placements.length,side+" placement");
    await settle(p);
    await visible(target(p,side),"[data-sec-chip]").nth(side==="East"?east.length:west.length).waitFor();
    await settle(p);
    await checkpoint(side+" press "+order.length,both && order.length===2);
  }
  async function good(side:Side,repeat:boolean) {
    const index=posts.length;
    await pressNew(v,side,repeat || side==="West" ? stillUnsure : undefined);
    const a=posts[index]!;
    check(a.status===200 || a.status===201,side+" creation success",a);
    const id=replyId(a);
    if (mode==="unstored") compare("real creation on retry",[a.status,a.sent],[201,201]);
    if (repeat) {
      compare("identical retry body",a.body,posts[0]!.body);
      compare("retry returns East's original section",id,order[0]);
    } else compare(side+" fresh public_id",order.includes(id),false);
    order.push(id);
    await placed(side,id);
  }
  try {
    await pressNew(v,"East");
    const first=posts[0]!;
    const sentId=JSON.parse(first.body).public_id;
    if (mode==="unstored") compare("first request never routed",first.status,undefined);
    else check(first.status===201 || first.status===200,"real creation before damaged answer",first);
    const id=mode==="unstored"?(typeof sentId==="string"?sentId:""):replyId(first);
    if (mode==="unstored") {
      // Keep trying even on an old editor that omitted the id altogether.
      if (!id || cover.ids.includes(id))
        problems.push("expected fresh public_id before routing, saw "+first.body);
    } else check(typeof id==="string" && id && !cover.ids.includes(id),"real fresh section",first);
    order.push(id);
    compare("public_id sent with first request",sentId,id);
    compare("first response",first.sent,({
      lost:"cut",silence:"held",unstored:"held",hold:"held","503":503,"empty object":201,"201 Extra":201,"200 Extra":200,"lost then 400":"cut"
    })[mode]);
    if (mode==="hold") {
      await checkpoint("first answer held",false,"held");
      await pressWhileHeld(v);
      await checkpoint("second press while held",false,"held");
      const elapsed=performance.now()-v.started[0]!.at;
      check(elapsed<10000,"second press well before timeout (ms)",elapsed);
      v.release();
      await wait(v,()=>done.some(w=>w.method==="POST"),"held creation delivered");
      compare("real answer released",[first.sent,done[0]?.failure],[first.status,undefined]);
      await placed("East",id);
    } else {
      compare("incomplete delivery",!!done[0]?.failure,first.sent==="cut" || first.sent==="held");
      if (first.sent==="held") {
        // Time from the browser request event, allowing dispatch skew.
        const elapsed=done[0]!.at-v.started[0]!.at;
        if (elapsed<14500) problems.push("expected 15 s of silence, browser stopped after "+elapsed+" ms");
      }
      await checkpoint("uncertain",true,mode==="unstored"?"unstored":"normal");
      if (mode==="lost then 400") {
        await pressNew(v,"East",stillUnsure);
        order.push(id);
        compare("refused retry",[posts[1]?.sent,posts[1]?.body],[400,first.body]);
        await checkpoint("refused repeat",true);
      }
      if (both) await good("West",false);
      await good("East",true);
      if (both) await good("East",false);
    }
    compare("distinct stored sections",v.added().length,both?3:1);
    await p.reload();
    await ready(p);
    await checkpoint("reloaded",false);
  } catch (e) {
    problems.push(String(e));
  } finally {
    await v.close();
  }
  check(problems.length===0,"T150.1 row "+(both?2:1)+" "+mode,{problems,posts,puts,done});
}


// Many only. The first two own pages contain the chips, later pages cover
// empty cards. There are no input fields, local validation, draft edits or
// revision conflicts on the New section action. Placement has its own tests.
// The picker closes on selection, so it can be seen open and reopened after
// loss. Pending, refused retry and placed states belong to the board and bar.
type State = "open" | "lost" | "refused" | "pending" | "saved" | "menu";
const isBoard=(screen:Screen)=>screen.startsWith("screens-") && screen!=="screens-picker";
const selection=(screen:Screen)=>screen==="screens-first"?"First page":screen==="screens-funnel"?"Funnel":"Pages";
const isLost=(state:State)=>state==="lost" || state==="refused";
const root="[data-t150]";
const ownName="[data-t150-stored]", popup="[data-t150-popup]";
const items="button,a,[role=menuitem],[role=option]";
const more=(p:Page)=>visible(visible(p,header),"summary").filter({hasText:/⋯|…/});
const actions = [["Back",/back|quotes|‹/i],["Preview",/preview|▶/i],["Publish",/^publish$/i],["Save",/^save$/i]] as const;

async function savedEast(v:Visit) {
  const {p}=v;
  let previous!:Awaited<ReturnType<Locator["elementHandle"]>>;
  await pressNew(v,"East",async()=>{
    previous=await col(p,"East").elementHandle();
  });
  // Delivery alone can precede the redraw. Require both changes in the same frame.
  await Promise.all([
    wait(v,()=>v.done.some(x=>x.method==="PUT"),"placement delivered"),
    p.waitForFunction((old:any)=>{
      if (old.isConnected) return false;
      const visibility={checkOpacity:true,checkVisibilityCSS:true};
      const east=[...old.ownerDocument.querySelectorAll("[data-funnel-name]")]
        .find(e=>e.checkVisibility(visibility) && e.innerText.trim()==="East")?.closest("[data-funnel-col]");
      if (!east) return false;
      const page=[...east.querySelectorAll("[data-page-card]")].find(e=>e.checkVisibility(visibility));
      if (!page) return false;
      const chips=[...page.querySelectorAll("[data-sec-chip] .lg-sc-name")].filter(e=>e.checkVisibility(visibility));
      return chips[0]?.innerText.trim()==="Details" && chips[1]?.innerText.trim()==="New section";
    },previous,{timeout:8000})
  ]);
  await settle(p);
}

// Also run inside breakIt's plant, between its two calls to judge.
function savedMarks(screen:Screen) {
  return `(() => {
    const visible=css=>[...document.querySelectorAll(css)].filter(e=>
      e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}));
    const card=name=>visible("[data-funnel-name]").filter(e=>e.innerText.trim()===name)
      .map(e=>e.closest("[data-funnel-col]"));
    const mark=(nodes,key)=>{
      if (nodes.length!==1 || !nodes[0]) throw Error(key+" expected one visible target, saw "+nodes.length);
      for (const old of document.querySelectorAll("["+key+"]")) old.removeAttribute(key);
      nodes[0].setAttribute(key,"");
    };
    ${screen==="top-screens" ? `mark(visible("${header}"),"data-t150");` :
      'mark(card("East"),"data-t150"); mark(card("West"),"data-t150-west");'}
  })();`;
}

async function prepare(v:Visit,screen:Screen,state:State) {
  const {p}=v;
  if (isBoard(screen)) await selectTab(p,selection(screen));
  if (state!=="open" && state!=="menu") {
    await pressNew(v,"East");
    if (state==="refused") await pressNew(v,"East");
    if (state==="saved") await savedEast(v);
  }
  if (screen==="screens-picker") {
    await openPicker(v,"East");
    await visible(visible(p,picker),items).evaluateAll((entries:any[],names:string[])=>{
      for (const e of entries) if (names.includes(e.innerText.trim())) e.setAttribute("data-t150-stored","");
    },v.cover.texts);
  }
  const head=visible(p,header);
  if (state==="menu") {
    const trigger=more(p);
    await trigger.click();
    await settle(p);
    await visible(trigger.locator(".."),":scope > :not(summary)").evaluateAll((els:any[])=>{
      for (const e of els) e.setAttribute("data-t150-popup","");
    });
  }
  const focus=screen==="screens-picker"?visible(p,picker):screen==="top-screens"?head:col(p,"East");
  if (screen==="top-screens" && state!=="menu") await p.evaluate("scrollTo(0,0)");
  await focus.evaluate((e:any)=>e.setAttribute("data-t150",""));
  await settle(p);
}

async function onePlace(p:Page,screen:Screen,state:State):Promise<Finding[]> {
  const area=visible(p,root);
  const groups=[await labels(p,root)];
  if (screen==="screens-picker") groups.push(await visible(area,items).allInnerTexts());
  else if (screen==="top-screens") {
    if (state!=="menu") groups.push(await visible(p,tabsAt).allInnerTexts());
    groups.push(await visible(area, "button,a,summary").evaluateAll((els:any[])=>els.map(e=>
      e.getAttribute("aria-label") || e.innerText.trim())));
  } else {
    for (const side of sides) {
      const card=col(p,side);
      groups.push(await visible(card,".lg-page-num").allInnerTexts());
      groups.push(await visible(card,"[data-add-page]").allInnerTexts());
      groups.push(await visible(card,"[data-funnel-name]").allInnerTexts());
    }
  }
  return groups.flatMap(twice);
}

// Read before judge (which may scroll a long card while checking for cover).
async function noticePosition(p:Page):Promise<Finding[]> {
  const east=col(p,"East"), alert=notice(east);
  const rule="Phone and computer";
  const count=await alert.count();
  if (count!==1) return [{rule,says:"expected one visible line above East Page 2, saw "+count}];
  const first=await pages(east).first().boundingBox();
  const got=await alert.evaluate((el:any)=>{
    const win=globalThis as any, range=el.ownerDocument.createRange();
    range.selectNodeContents(el);
    const rects=[el.getBoundingClientRect(),range.getBoundingClientRect()];
    let left=0,top=0,right=win.innerWidth,bottom=win.innerHeight;
    for (let a=el.parentElement;a;a=a.parentElement) {
      const s=win.getComputedStyle(a), b=a.getBoundingClientRect();
      if (s.overflowX!=="visible") { left=Math.max(left,b.left); right=Math.min(right,b.right); }
      if (s.overflowY!=="visible") { top=Math.max(top,b.top); bottom=Math.min(bottom,b.bottom); }
    }
    return {left:Math.min(...rects.map(b=>b.left)),right:Math.max(...rects.map(b=>b.right)),
      top:Math.min(...rects.map(b=>b.top)),bottom:Math.max(...rects.map(b=>b.bottom)),
      window:{width:win.innerWidth,height:win.innerHeight},visible:{left,right,top,bottom}};
  });
  const box=got.visible;
  if (!first || got.bottom>first.y || got.left<box.left || got.right>box.right ||
      got.top<box.top || got.bottom>box.bottom)
    return [{rule,says:"East refusal must be in sight above Page 2, saw "+JSON.stringify({line:got,first})}];
  return [];
}

// T223 allows a picker name to end in an ellipsis with its full title.
async function menuFit(p:Page,screen:Screen):Promise<Finding[]> {
  const top=screen==="top-screens";
  const targets=visible(p,top?popup:ownName);
  const rule="Phone and computer";
  const findings:Finding[]=[];
  if (!await targets.count()) return [{rule,says:top?"no open top menu":"no stored names in the picker"}];
  if (top) {
    const head=await visible(p,header).boundingBox(), view=p.viewportSize()!;
    if (!head || head.x<0 || head.y<0 || head.x+head.width>view.width || head.y+head.height>view.height)
      findings.push({rule,says:"head outside window "+JSON.stringify({head,view})});
  }
  const cuts=await targets.evaluateAll((els:any[])=>{
    const win=globalThis as any;
    const bad:string[]=[];
    for (const entry of els) {
      const doc=entry.ownerDocument, walker=doc.createTreeWalker(entry,win.NodeFilter.SHOW_TEXT);
      const range=doc.createRange(), outer=entry.getBoundingClientRect();
      const view={left:0,top:0,right:win.innerWidth,bottom:win.innerHeight};
      if (outer.left<=-1 || outer.right>=view.right+1 || outer.top<=-1 || outer.bottom>=view.bottom+1)
        bad.push("outside window "+JSON.stringify({text:entry.innerText,outer,view}));
      for (let node; (node=walker.nextNode());) {
        if (!node.data.trim()) continue;
        let parent=node.parentElement;
        while (parent && win.getComputedStyle(parent).display==="contents") parent=parent.parentElement;
        if (!parent?.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})) continue;
        range.selectNodeContents(node);
        const bounds={left:outer.left,right:outer.right,top:outer.top,bottom:outer.bottom};
        for (let a=parent;a;a=a.parentElement) {
          const s=win.getComputedStyle(a), b=a.getBoundingClientRect();
          if (s.overflowX!=="visible") { bounds.left=Math.max(bounds.left,b.left); bounds.right=Math.min(bounds.right,b.right); }
          if (s.overflowY!=="visible") { bounds.top=Math.max(bounds.top,b.top); bounds.bottom=Math.min(bounds.bottom,b.bottom); }
        }
        const css=win.getComputedStyle(entry);
        const titled=entry.hasAttribute("data-t150-stored") && entry.title===entry.innerText.trim() &&
          css.textOverflow==="ellipsis" && css.overflowX==="hidden" && css.whiteSpace==="nowrap" &&
          outer.right<=bounds.right+1;
        for (const r of range.getClientRects()) if (r.width && (r.left<=bounds.left-1 || (!titled && r.right>=bounds.right+1) ||
            r.top<=bounds.top-1 || r.bottom>=bounds.bottom+1))
          bad.push("cut text "+JSON.stringify({text:node.data,rect:r,bounds}));
      }
    }
    return bad;
  });
  return findings.concat(cuts.map(says=>({rule,says})));
}

// Measure the line boxes and visible neighbouring paint, including a card
// border if nothing else stands between the line and that edge.
async function lineLook(p:Page,width:number):Promise<Finding[]> {
  const alert=notice(col(p,"East"));
  if (await alert.count()!==1) return [];
  const measured=await alert.evaluate((el:any)=>{
    const win=globalThis as any;
    const card=el.closest("[data-funnel-col]");
    const transparent="rgba(0, 0, 0, 0)";
    const s=win.getComputedStyle(el), r=el.getBoundingClientRect(), c=card.getBoundingClientRect();
    const range=el.ownerDocument.createRange();
    range.selectNodeContents(el);
    const lines=new Set([...range.getClientRects()].filter(a=>a.width>1).map(a=>Math.round(a.top))).size;
    const lineHeight=parseFloat(s.lineHeight) || r.height/lines;
    const centre=(r.top+r.bottom)/2;
    const top=centre-lines*lineHeight/2, bottom=centre+lines*lineHeight/2;
    let above=top-c.top-parseFloat(win.getComputedStyle(card).borderTopWidth);
    let below=c.bottom-parseFloat(win.getComputedStyle(card).borderBottomWidth)-bottom;
    let ground=transparent;
    for (let a=el;a && ground===transparent;a=a.parentElement) ground=win.getComputedStyle(a).backgroundColor;
    for (const e of card.querySelectorAll("*")) {
      if (el.contains(e) || e.contains(el) || e.closest("[data-template-menu],[role=menu]") ||
          !e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})) continue;
      const b=e.getBoundingClientRect(), css=win.getComputedStyle(e);
      if (b.width<1 || b.height<1 || b.right<=r.left || b.left>=r.right) continue;
      const ink=[...e.childNodes].some(n=>n.nodeType===3 && n.data.trim());
      if (!ink && css.backgroundColor===transparent && !parseFloat(css.borderTopWidth) && !parseFloat(css.borderBottomWidth)
          && !e.matches("input,select,button,svg,img")) continue;
      if (b.top<top) above=Math.min(above,top-b.bottom);
      else below=Math.min(below,b.top-bottom);
    }
    return {above,below,lines,ground,font:s.fontFamily,size:s.fontSize,weight:s.fontWeight,ink:s.color,
      left:r.left-c.left,right:c.right-r.right};
  });
  const got=JSON.stringify(measured), findings:Finding[]=[];
  if (measured.ground!=="rgb(255, 255, 255)" || !/^["']?Inter\b/.test(measured.font) ||
      measured.size!=="11.5px" || measured.weight!=="600" || measured.ink!=="rgb(192, 57, 43)")
    findings.push({rule:"Look",says:"East refusal style "+got});
  if ([measured.above,measured.below].some(gap=>gap<3 || gap>16))
    findings.push({rule:"Look",says:"East refusal needs 3–16 px above and below "+got});
  if (!measured.lines || measured.lines>(width===390?2:1) || measured.left<=-1 || measured.right<=-1)
    findings.push({rule:"Phone and computer",says:"East refusal outside its card or too many lines "+got});
  return findings;
}

async function details(v:Visit,screen:Screen,state:State):Promise<Finding[]> {
  const {p,width}=v, head=visible(p,header), area=visible(p,root);
  const out:Finding[]=[];
  const say=(rule:Rule,what:string,got:unknown)=>out.push({rule,says:what+" saw "+JSON.stringify(got)});
  const row=[];
  for (const [name,match] of actions) {
    const b=button(head,match);
    if (!await b.isVisible()) say("Funnel editor","missing "+name,await seen(head));
    else row.push(await b.boundingBox());
  }
  const mid=row.flatMap(b=>b?[b.y+b.height/2]:[]);
  if (Math.max(...mid)-Math.min(...mid)>2) say("Phone and computer","top actions on different lines",row);
  const mark=await noDot(p);
  if (!mark.cover || mark.dots) say("Look","Cover without an unsaved dot",mark);
  const found=await messages(p);
  if (JSON.stringify(found)!==JSON.stringify(expectedMessages(isLost(state))))
    say("Words",isLost(state)?"one unconfirmed line in East":"no refusal",{found,text:await seen(p)});
  if (isLost(state)) out.push(...await lineLook(p,width));
  if (screen==="top-screens") {
    if (width===390 && !await more(p).count())
      say("Funnel editor","missing phone menu",await seen(head));
    if (state!=="menu") {
      const sizes=await visible(p,tabsAt).evaluateAll((els:any[])=>els.map(e=>{
        const s=(globalThis as any).getComputedStyle(e);
        return [s.fontSize,s.paddingTop,s.paddingRight,s.paddingBottom,s.paddingLeft];
      }));
      if (sizes.some(s=>s.join()!=="12px,8px,12px,8px,12px")) say("Look","funnel tab sizes",sizes);
    }
    if (!await button(head,/^save$/i).isVisible()) say("Minimal","missing Save",await seen(head));
  } else if (screen==="screens-picker") {
    const entries=(await visible(area,items).allInnerTexts()).map(t=>t.trim());
    if (!/^\+\s*New section$/i.test(entries[0]??"") ||
        JSON.stringify(entries.slice(1).sort())!==JSON.stringify([...v.cover.texts].sort()))
      say("Minimal","New section and matching screens",entries);
  } else {
    const tab=subTab(p,selection(screen));
    if (await tab.getAttribute("aria-selected")!=="true") say("Funnel editor","expected "+selection(screen),await seen(tab));
    for (const side of sides) {
      const cards=pages(col(p,side));
      const numbers=await cards.evaluateAll((els:any[])=>els.map(card=>[...card.querySelectorAll(".lg-page-num")]
        .filter(e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})).map(e=>e.innerText.trim())));
      if (numbers.length!==(side==="East"?177:1) || numbers.some((n,i)=>n.length!==1 ||
          !new RegExp("^(?:page\\s*)?"+(i+2)+"$","i").test(n[0]!)))
        say("Minimal",side+" own cards numbered from 2",numbers);
    }
    const long=await visible(area,".lg-sc-name").evaluateAll((els:any[])=>els.map(e=>({
      text:e.innerText.trim(),title:e.closest("[title]")?.title,clipped:e.scrollWidth>e.clientWidth+1,
      overflow:(globalThis as any).getComputedStyle(e).textOverflow
    })));
    const entry=long.find(x=>x.text===v.cover.texts[2]);
    if (!entry || entry.clipped && (entry.overflow!=="ellipsis" || entry.title!==entry.text))
      say("Phone and computer","long screen name with whole title",long);
  }
  return out;
}

// The full card is judged once. Re-run the identical shared measurements
// around the first page box for the planted faults on the 177-page board.
async function prove(v:Visit,screen:Screen,state:State,where:string,rule:Rule,region:Region) {
  const {p}=v, area=visible(p,root);
  const sample=isBoard(screen)?{...region,root:root+" [data-page-card]"}:region;
  const what=where+" "+faults[rule];
  const renew=state==="saved"?savedMarks(screen):"";
  if (renew) await p.evaluate(renew);
  const hideLaunch=rule==="Funnel editor" && state==="saved";
  if (rule==="One place" || rule==="Minimal" || rule==="Funnel editor" && state==="menu" || hideLaunch) {
    const selected=hideLaunch?visible(p,tabsAt).filter({hasText:/^\s*Launch\s*$/}):
      rule==="Funnel editor"?button(area,/^publish$/i):
      screen==="top-screens"?button(area,/^save$/i):
      screen==="screens-picker"?newSection(p).locator("xpath=ancestor-or-self::*[self::a or self::button or @role='menuitem' or @role='option'][1]"):
      visible(area,".lg-page-num").first();
    const read=()=>hideLaunch?judge(p,sample):rule==="One place"?onePlace(p,screen,state):details(v,screen,state);
    let handle=renew?null:await selected.elementHandle();
    const before=await read();
    if (renew) {
      await p.evaluate(renew);
      handle=await selected.elementHandle();
    }
    check(handle,rule+" missing target",where);
    const style=await handle.getAttribute("style");
    try {
      await handle.evaluate((e:any,duplicate:boolean)=>{
        if (duplicate) {
          const copy=e.cloneNode(true);
          copy.setAttribute("data-t150-copy","");
          e.after(copy);
        } else e.style.setProperty("display","none","important");
      },rule==="One place");
      await settle(p);
      if (renew) await p.evaluate(renew);
      const found=await read();
      const red=found.find(f=>f.rule===rule && !before.some(b=>b.says===f.says));
      check(red,rule+" missed "+what,{before,found});
      noteBreak(rule,rule==="Funnel editor" && !hideLaunch?where+" Hide Publish":what,red.says);
    } finally {
      await handle.evaluate((e:any,old:string|null)=>{
        e.ownerDocument.querySelector("[data-t150-copy]")?.remove();
        if (old==null) e.removeAttribute("style"); else e.setAttribute("style",old);
      },style);
      await settle(p);
    }
    return;
  }
  if (rule==="Funnel editor") {
    const launch=await visible(p,tabsAt).filter({hasText:/^\s*Launch\s*$/}).elementHandle();
    check(launch,"Funnel editor missing Launch",where);
    const old=await launch.getAttribute("style");
    await launch.evaluate((el:any)=>el.setAttribute("data-t150-launch",""));
    try {
      const caught=await breakIt(p,sample,rule,what,
        'document.querySelector("[data-t150-launch]").style.setProperty("display","none","important")',
        'document.querySelector("[data-t150-launch]").style.removeProperty("display")');
      check(caught,rule+" missed "+what,await visible(p,tabsAt).allInnerTexts());
    } finally {
      await launch.evaluate((e:any,style:string|null)=>{
        e.removeAttribute("data-t150-launch");
        if (style==null) e.removeAttribute("style"); else e.setAttribute("style",style);
      },old);
    }
    return;
  }
  const plant={
    Words:'e.innerText="This paragraph has far too many words for a short hint inside the editor."',
    Controls:'e.type="range"',
    Look:'e.innerText="Wrong colour"; set("color","#00ff00")',
    "Phone and computer":'e.innerText="Section cut"; set("width","10px"); set("max-width","10px"); set("overflow","hidden"); set("text-overflow","clip"); set("white-space","nowrap")'
  }[rule];
  const tag=rule==="Controls"?"input":rule==="Look"?"button":"div";
  const caught=await breakIt(p,sample,rule,what,`(async()=>{
    ${renew}
    const e=document.createElement("${tag}"), set=(k,v)=>e.style.setProperty(k,v,"important");
    e.setAttribute("data-t150-fault","");
    set("transition","none"); set("display","block"); set("position","relative"); set("opacity","1");
    ${plant};
    document.querySelector(${JSON.stringify(sample.root)}).append(e);
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    ${renew}
  })()`,'document.querySelector("[data-t150-fault]").remove()');
  check(caught,rule+" missed "+what,plant);
}

async function provePosition(v:Visit,screen:Screen,where:string) {
  const {p}=v, boardLine=isBoard(screen), top=screen==="top-screens";
  const east=col(p,"East");
  const target=boardLine?notice(east):top?visible(p,popup).first():
    visible(p,ownName).filter({hasText:v.cover.texts[2]!});
  if (await target.count()!==1) return; // missing line, menu or long name already reported
  const handle=await target.elementHandle();
  const rule="Phone and computer";
  const what=where+(boardLine?" move East refusal below the last page box":
    top?" move the open menu outside the window":" clip the long stored name in the picker");
  check(handle,rule+" missing target",what);
  const read=()=>boardLine?noticePosition(p):menuFit(p,screen);
  const before=await read(), old=await handle.getAttribute("style");
  try {
    const last=boardLine?await pages(east).last().boundingBox():null;
    if (boardLine) check(last,"missing last East page",where);
    await handle.evaluate((e:any,{top,last})=>{
      const styles:Record<string,string>={transition:"none"};
      if (last) {
        styles.position="relative";
        styles.top=last.y+last.height+32-e.getBoundingClientRect().top+"px";
      } else if (top) styles.translate="110vw 0";
      else Object.assign(styles,{display:"block",width:"16px","min-width":"0","max-width":"16px",
        "white-space":"nowrap",overflow:"hidden","text-overflow":"clip"});
      for (const [key,value] of Object.entries(styles)) e.style.setProperty(key,value,"important");
    },{top,last});
    await settle(p);
    const found=await read();
    const red=found.find(f=>!before.some(b=>b.says===f.says));
    check(red,rule+" missed "+what,{before,found});
    noteBreak(rule,what,red.says);
  } finally {
    await handle.evaluate((e:any,style:string|null)=>{
      if (style==null) e.removeAttribute("style"); else e.setAttribute("style",style);
    },old);
    await settle(p);
  }
}

async function proveNotice(v:Visit,where:string) {
  const {p,width}=v, alert=notice(col(p,"East"));
  if (await alert.count()!==1) return; // already a Words finding
  const handle=await alert.elementHandle();
  check(handle,"Look missing East refusal",where);
  const old=await handle.getAttribute("style");
  for (const [property,value,description,match] of [
    ["color","#00ff00","green refusal","refusal style"],
    ["top","22px","move refusal against its neighbour","3–16 px"]
  ] as const) {
    const before=await lineLook(p,width);
    try {
      await handle.evaluate((el:any,args:string[])=>{
        el.style.setProperty("transition","none","important");
        el.style.setProperty("position","relative","important");
        el.style.setProperty(args[0],args[1],"important");
      },[property,value]);
      await settle(p);
      const found=await lineLook(p,width);
      const red=found.find(f=>f.says.includes(match) && !before.some(b=>b.says===f.says));
      check(red,"Look missed "+description,{before,found});
      noteBreak("Look",where+" "+description,red.says);
    } finally {
      await handle.evaluate((e:any,style:string|null)=>{
        if (style==null) e.removeAttribute("style"); else e.setAttribute("style",style);
      },old);
      await settle(p);
    }
  }
}

// A second refusal and a dirty quote would both be faults even if their
// typography were perfect. Prove the checks on the real header and cards.
async function proveStatus(v:Visit,screen:Screen,state:State,where:string,rule:"Look"|"Words") {
  const dot=rule==="Look";
  const host=dot?visible(v.p,header):col(v.p,"West");
  const before=await details(v,screen,state);
  const what=where+(dot?" add an unsaved dot to Cover":" put a second refusal in West");
  await host.evaluate((e:any,text:string)=>{
    const fault=e.ownerDocument.createElement("div");
    fault.setAttribute("data-t150-status","");
    fault.style.setProperty("display","block","important");
    fault.style.setProperty("transition","none","important");
    if (text) fault.innerText=text;
    else {
      fault.className="studio-unsaved";
      for (const [k,val] of Object.entries({width:"6px",height:"6px",background:"#c47a00","border-radius":"50%",opacity:"1"}))
        fault.style.setProperty(k,val,"important");
    }
    e.append(fault);
  },dot?"":line);
  try {
    await settle(v.p);
    const found=await details(v,screen,state);
    const red=found.find(f=>f.rule===rule && f.says.startsWith(dot?"Cover without":"one unconfirmed") &&
      !before.some(b=>b.says===f.says));
    check(red,rule+" missed "+what,{before,found});
    noteBreak(rule,what,red.says);
  } finally {
    await v.p.locator("[data-t150-status]").evaluate((e:any)=>e.remove());
    await settle(v.p);
  }
}

function design(width:number,screen:Screen,state:State) {
  const primary=screen==="screens-picker"?"open":"lost";
  const title=screen+(state===primary?"":"-"+state), where=title+" "+width;
  const region:Region={root,...(state==="menu"?{}:{tabs,tabsAt}),
    content:screen==="screens-picker"?ownName:".lg-sc-name",fits:!isBoard(screen)};
  describe(title,()=>{
    let v:Visit;
    let noDesktopMenu=false;
    const findings:Finding[]=[];
    beforeAll(async()=>{
      v=await visit(width,state==="refused"?"lost then 400":state==="pending"?"hold":"lost",true);
      const {p}=v;
      // The compact overflow trigger is required only at 390.
      noDesktopMenu=state==="menu" && width===1280 && !await more(p).count();
      if (noDesktopMenu) return;
      await prepare(v,screen,state);
      if (isBoard(screen) && isLost(state)) findings.push(...await noticePosition(p));
      if (screen==="screens-picker" || state==="menu") findings.push(...await menuFit(p,screen));
      const renew=state==="saved"?savedMarks(screen):"";
      if (renew) await p.evaluate(renew);
      await picture(p,title).catch(e=>findings.push({rule:"Look",says:String(e)}));
      if (renew) await p.evaluate(renew);
      findings.push(...await judge(p,region));
      if (renew) await p.evaluate(renew);
      findings.push(...await onePlace(p,screen,state));
      if (renew) await p.evaluate(renew);
      findings.push(...await details(v,screen,state));
      if (renew) await p.evaluate(renew);
      if (screen==="top-screens" && state!=="menu") findings.push(...await judge(p,{root:".lg-qtabs",fits:true}));
      if (state==="menu") findings.push(...await judge(p,{root:popup,fits:true}));
      if (isBoard(screen)) {
        if (!renew) await col(p,"West").evaluate((e:any)=>e.setAttribute("data-t150-west",""));
        findings.push(...await judge(p,{root:"[data-t150-west]",content:".lg-sc-name"}));
      }
    },30000);
    afterAll(async()=>{await v?.close();});
    for (const rule of rules) it("Design "+rule+" "+where,async ctx=>{
      if (noDesktopMenu) ctx.skip("The desktop header has no overflow menu");
      await prove(v,screen,state,where,rule,region);
      if (rule==="Phone and computer" && (isBoard(screen) && isLost(state) || screen==="screens-picker" || state==="menu"))
        await provePosition(v,screen,where);
      if (rule==="Look" && isBoard(screen) && isLost(state)) await proveNotice(v,where);
      if (rule==="Look" && screen==="top-screens" && state!=="saved" ||
          rule==="Words" && isBoard(screen) && isLost(state)) await proveStatus(v,screen,state,where,rule);
      const bad=findings.filter(f=>f.rule===rule || f.rule==="Clear");
      check(!bad.length,"Design "+rule+" "+where,bad);
    },10000);
  });
}

for (const width of [390,1280]) describe(width+"px",()=>{
  for (const mode of modes) it("T150.1 row 1 "+mode+" then normal repeat",()=>trial(width,mode),40000);
  it("T150.1 row 1 silence, nothing stored, then normal repeat",()=>trial(width,"unstored"),40000);
  it("T150.1 row 1 pressed again while the answer is out",()=>trial(width,"hold"),30000);
  it("T150.1 row 2 East lost, West, East repeat, fresh East",()=>trial(width,"lost",true),30000);
  for (const screen of screens) {
    design(width,screen,"open");
    design(width,screen,"lost");
    if (screen!=="screens-picker") {
      design(width,screen,"pending");
      design(width,screen,"refused");
      design(width,screen,"saved");
    }
    if (screen==="top-screens") design(width,screen,"menu");
  }
});
