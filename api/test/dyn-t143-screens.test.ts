import * as S941 from "./helpers/s941";
// T143.1 — a refused page move must be rolled back in just its own funnel.
// Adapted from T139's five-screen fixture. Only the first version PUT is intercepted.
import { afterAll, beforeAll, describe, it } from "vitest";
import type { Locator, Page, Request } from "playwright";
import { API, EDITOR, button, next, openStage, seen, words, type Stage } from "./helpers/t39-stage";
import { breakIt, judge, labels, noteBreak, picture, twice, type Finding, type Region } from "./helpers/cms-design";

const header = ".lg-editor-head", tabsAt = ".lg-qtabs .lg-qgroup", picker = "[data-template-menu]";
const tabs = ["Screens", "Look", "Logic", "Data", "Launch"];
const names = ["Welcome", "Details", "Family budget", "Finish", "Extra"];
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
const pagesTab = (p: Page) => visible(p, '[data-insp-entry="fn-board"] [data-insp-tab-btn="Pages"]');
async function onPages(p: Page) {
  same(await pagesTab(p).getAttribute("aria-selected"),"true","Screens / Pages selected");
}
async function boardReady(p: Page, opening = false) {
  await visible(p, '[data-insp-entry="fn-board"] [data-funnel-col]').first().waitFor({timeout:8000});
  await settle(p);
  if (opening || await pagesTab(p).getAttribute("aria-selected")!=="true") {
    await pagesTab(p).click();
    await settle(p);
  }
  await onPages(p);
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
  const own = [{slots:[fixed(1)]}, {slots:[fixed(2)]}];
  if (many) while (own.length < 177) own.push({slots:[]});
  await s.send("PUT", "/variants/" + east, {pages:own.map((page,i) =>
    many && i<12 ? {...page, name:"P"+(i+1)} : page)});
  const west = String((await s.send("POST", "/quotes/" + id + "/funnels", {funnel_name:"West"})).variants[0].public_id);
  await s.send("PUT", "/variants/" + west, {pages:[{slots:[fixed(3)]}]});
  return {east, west, ids, texts, url: EDITOR + "/admin/leadgen/quotes/" + id + "/edit"};
}

function stored(s: Stage, variant: string) {
  const version = s.db.prepare("SELECT content_version FROM leadgen_funnel_variants WHERE public_id=?").get(variant).content_version;
  const rows = s.db.prepare(`SELECT p.id AS page, p.public_id AS code, p.name AS title, p.position AS pos, s.id AS slot, s.position AS placement, x.section_name AS name
    FROM leadgen_funnel_variants v JOIN leadgen_funnel_pages p ON p.variant_id=v.id
    LEFT JOIN leadgen_funnel_page_slots s ON s.page_id=p.id
    LEFT JOIN leadgen_funnel_variant_sections vs ON vs.slot_id=s.id AND vs.page_id=p.id
    LEFT JOIN leadgen_sections x ON x.id=vs.section_id
    WHERE v.public_id=? ORDER BY p.position, s.position`).all(variant);
  const plan = new Map<number, {id:number; code:string; title:string|null; pos:number; slots:{id:number; pos:number; name:string}[]}>();
  for (const r of rows) {
    if (!plan.has(r.page)) plan.set(r.page, {id:r.page,code:r.code,title:r.title,pos:r.pos,slots:[]});
    if (r.slot != null) plan.get(r.page)!.slots.push({id:r.slot, pos:r.placement, name:r.name});
  }
  const pages = [...plan.values()];
  return {version, pages, screens:pages.map(a => a.slots.map(x => x.name))};
}

const refusal = "Not saved. Try again.";
const raw = "Z".repeat(200);
const json = JSON.stringify({error:raw});
const first = {status:400, body:json, contentType:"application/json"};
const alternatives = [
  ["400 text", {...first, body:raw, contentType:"text/plain"}],
  ["400 empty", {...first, body:""}],
  ["400 truncated JSON", {...first, body:json.slice(0,105)}],
  ["422 fields", {...first, status:422, body:JSON.stringify({fields:{pages:raw}})}],
  ["404 error", {...first, status:404}]
] as const;
type Attempt = {path:string; body:string|null; status?:number; finished?:boolean};
// Just before a held answer is let go: the page gives a save up after 15 s (save-fetch.ts).
const wanted = (asked:Request|undefined) => check(asked && !asked.failure(),"the held answer was given up by the page before it was let go",asked?.failure());
async function visit(width:number, reply=first, many=false, pending=false) {
  const s = await openStage({runtimeAssets:true, seedOffers:false, hasTouch:width===390, usVisitor:true});
  let release!: () => void, held:Request|undefined;
  const gate = new Promise<void>(resolve => { release=resolve; });
  const close = async () => { release(); try { await s.close(); } finally { s.db.close(); } };
  try {
    const cover = await seed(s,many), p = await s.open(width,width===390 ? 844 : 900);
    p.setDefaultTimeout(4500);
    p.setDefaultNavigationTimeout(10000);
    await p.goto(cover.url);
    await boardReady(p,true);
    const read = () => ({east:stored(s,cover.east), west:stored(s,cover.west)});
    const initial = read(), puts:Attempt[] = [];
    const log = new Map<import("playwright").Request,Attempt>();
    p.on("response", response => {
      const attempt = log.get(response.request());
      if (attempt) attempt.status = response.status();
    });
    p.on("requestfinished", request => {
      const attempt = log.get(request);
      if (attempt) attempt.finished = true;
    });
    await p.route(/\/variants\/[^/?]+(?:\?.*)?$/, async route => {
      const request = route.request(), url = new URL(request.url());
      if (request.method() !== "PUT" || url.origin !== EDITOR) return route.fallback();
      const attempt = {path:url.pathname,body:request.postData()};
      puts.push(attempt);
      log.set(request,attempt);
      if (puts.length>1) return route.fallback();
      if (pending) S941.held("put", "t143 page PUT "+width, request);
      if (pending) { held=request; await gate; }
      await route.fulfill(reply);
    });
    return {s,p,cover,width,read,initial,puts,reply,close,release,alive:()=>wanted(held)};
  } catch (e) { await close(); throw e; }
}
type Visit = Awaited<ReturnType<typeof visit>>;
const eastCard = (p: Page, name: string) => pages(col(p,"East")).filter({
  has:visible(p,"[data-sec-chip] .lg-sc-name").filter({hasText:new RegExp("^"+name+"$")})
});
async function openPicker({p,width}: Visit) {
  const details = eastCard(p,"Details"), number = visible(details, ".lg-page-num");
  if (width === 390) await number.tap();
  else await number.hover();
  await visible(details,"[data-add-section]").click();
  await visible(p,picker).waitFor();
  await settle(p);
}
async function waitFor(v: Visit, test: () => boolean, what: string, ms = 4000) {
  const until = Date.now()+ms;
  while (!test() && Date.now()<until) await v.p.waitForTimeout(20);
  check(test(), what, v.puts);
}
async function drawn(p: Page, name: string) {
  return pages(col(p,name)).evaluateAll((cards:any[]) => cards.map(card =>
    [...card.querySelectorAll("[data-sec-chip]")].filter(e => e.checkVisibility())
      .map(e => e.querySelector(".lg-sc-name")?.innerText.trim())));
}
type DotState = "pending" | "refused" | "clear";
async function dot(p:Page, state:DotState):Promise<Finding[]> {
  // Start at the held request or the answer. Inspect every painted frame,
  // including the full second after the first clear frame.
  const mark = await p.evaluate(async ({header,state}) => {
    const win = globalThis as any, start = win.performance.now();
    let clearAt:number | undefined;
    for (;;) {
      const now:number = win.performance.now();
      const head = [...win.document.querySelectorAll(header)].find(e=>e.checkVisibility());
      const all:any[] = [...(head?.querySelectorAll("*") ?? [])];
      const title = all.filter(e=>e.checkVisibility()).flatMap(e=>[...e.childNodes])
        .find(n=>n.nodeType===3 && n.textContent.trim()==="Cover");
      const range=win.document.createRange();
      if (title) range.selectNodeContents(title);
      const dots = all.filter(e => {
        if (!e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})) return false;
        const s = win.getComputedStyle(e), b = e.getBoundingClientRect();
        return b.width>0 && b.height>0 && (e.matches(".studio-unsaved") || s.backgroundColor==="rgb(196, 122, 0)");
      }).map(e => ({...e.getBoundingClientRect().toJSON(),color:win.getComputedStyle(e).backgroundColor,
        radius:win.getComputedStyle(e).borderRadius}));
      const sample = {dots,title:title && range.getBoundingClientRect().toJSON(),
        elapsed:Math.round(now-start),returned:clearAt!=null && !!dots.length};
      if (state==="pending") {
        if (dots.length || now-start>=1000) return sample;
      } else if (!dots.length && title) {
        clearAt ??= now;
        if (state==="clear" || now-clearAt>=1000) return sample;
      } else if (clearAt!=null || now-start>=1000) return sample;
      await new Promise(resolve=>win.requestAnimationFrame(resolve));
    }
  },{header,state});
  const d=mark.dots[0], t=mark.title;
  const right=t && (state==="pending" ? mark.dots.length===1 && d.color==="rgb(196, 122, 0)" &&
    d.left>=t.right-1 && d.y+d.height/2>=t.top && d.y+d.height/2<=t.bottom : !mark.dots.length);
  return right ? [] : [{rule:"Look",says:(state==="pending" ? "expected orange dot after Cover" :
    mark.returned ? "dot returned after refusal" : "expected Cover without a dot")+" — saw "+JSON.stringify(mark)}];
}

type Side = "East" | "West";
const east = [["Details"],["Family budget"]], west = [["Finish"]];
async function answered(v:Visit, n:number) {
  await waitFor(v,()=>!!v.puts[n-1]?.finished,"version PUT "+n+" answered");
  await boardReady(v.p);
}
async function move(v:Visit, pending=false) {
  const {p,width} = v;
  const family = eastCard(p,"Family budget"), number = visible(family,".lg-page-num");
  await family.evaluate((e:any) => e.scrollIntoView({block:"center",inline:"nearest"}));
  if (width===390) await number.tap();
  else await number.hover();
  const grip = visible(family,"[data-page-grip]");
  await grip.hover();
  const target = await eastCard(p,"Details").boundingBox();
  check(target,"Details drop target",await seen(col(p,"East")));
  await p.mouse.down();
  const x=target.x+target.width/2, y=target.y+target.height/2;
  await p.mouse.move(x,y+3,{steps:16});
  await p.mouse.move(x,y);
  await p.mouse.up();
  await p.mouse.move(1,1);
  if (pending) {
    await waitFor(v,()=>v.puts.length>0,"page move sent");
    await settle(p);
  } else await answered(v,1);
}
async function addPage(v:Visit, side:Side) {
  await visible(col(v.p,side),"[data-add-page]").click();
  await answered(v,2);
  // The provisional empty card already exists before the reply. Wait for
  // the new stored page to come back on the freshly drawn board.
  const last=v.read()[side==="East" ? "east" : "west"].pages.at(-1);
  check(last,"stored page after + Page",v.read());
  await visible(col(v.p,side),'[data-page-card][data-page-public-id="'+last.code+'"]:not([data-provisional])').waitFor();
  await settle(v.p);
}
function requests(v:Visit, added?:Side, refused:Side="East") {
  const address = (id:string) => API+"/variants/"+id;
  const expected = [[address(refused==="East" ? v.cover.east : v.cover.west),v.reply.status]];
  const plans = [refused==="East" ? [...east].reverse() : [...west,[]]];
  if (added) {
    expected.push([address(added==="East" ? v.cover.east : v.cover.west),200]);
    plans.push([...(added==="East" ? east : west),[]]);
  }
  same(v.puts.map(a=>[a.path,a.status]),expected,"one version PUT per drop or press");
  for (const [i,a] of v.puts.entries()) {
    const body = JSON.parse(a.body ?? "{}");
    const sections = body.pages?.map((page:any) => page.slots?.map((slot:any) =>
      slot.kind==="fixed" ? names[v.cover.ids.indexOf(slot.section_id)] ?? slot : slot));
    same(sections,plans[i],"screens in version PUT "+(i+1));
  }
}
async function board(v:Visit, added?:Side) {
  await onPages(v.p);
  const now = v.read();
  for (const side of ["East","West"] as const) {
    const key = side==="East" ? "east" : "west";
    const plan = [...(side==="East" ? east : west)];
    if (added===side) plan.push([]);
    same(now[key].screens,plan,side+" stored");
    if (added!==side) same(now[key],v.initial[key],side+" unchanged pages, slots and revision");
    else same(now[key].version,v.initial[key].version+1,side+" stored once");
    same(await drawn(v.p,side),plan,side+" drawn");
  }
}
async function feedback(p:Page, refused:boolean, side:Side="East"): Promise<Finding[]> {
  return [...await dot(p,refused ? "refused" : "clear"),...await message(p,refused,side)];
}
async function message(p:Page, refused:boolean, side:Side): Promise<Finding[]> {
  const findings:Finding[]=[];
  const text = await seen(p), card = await seen(col(p,side));
  const lines = (s:string) => s.split("\n").filter(t => t===refusal).length;
  const count = Number(refused);
  const errors = await visible(p,"[role=alert], .form-error").allInnerTexts();
  if (lines(card)!==count || text.split(refusal).length-1!==count ||
      errors.some(t=>t.trim() && (!refused || t.trim()!==refusal)) ||
      /ZZZ|Save not confirmed|Unexpected (token|end)|Failed to fetch|[Oo]bject Object/.test(text))
    findings.push({rule:"Words",says:"expected "+count+" plain refusal in "+side+" only, saw "+JSON.stringify({text,errors})});
  if (await button(p,/^try again$/i).isVisible())
    findings.push({rule:"Controls",says:"unexpected Try again action — "+JSON.stringify(text)});
  return findings;
}
async function trial(v:Visit, added?:Side) {
  const {p} = v;
  await board(v);
  await move(v);
  // Keep following the operator even if the refusal was misplaced or the draft survived.
  const faults:string[] = [];
  const inspect = async (refused:boolean, side?:Side) => {
    for (const f of await feedback(p,refused)) faults.push(f.says);
    try { requests(v,side); } catch (e) { faults.push(String(e)); }
    try { await board(v,side); } catch (e) { faults.push(String(e)); }
  };
  await inspect(true);
  if (added) {
    await addPage(v,added);
    await inspect(added==="West",added);
    if (added==="West") {
      const saved = v.read();
      await p.reload({waitUntil:"load"});
      await boardReady(p,true);
      await inspect(false,added);
      same(v.read(),saved,"reload leaves both versions alone");
    }
  }
  same(p.asked,[],"no browser dialogs");
  same(faults,[],"refusal and recovery");
}

async function overlap(v:Visit, side:Side) {
  const {p,s,width}=v, title="screens-pages-section-"+side.toLowerCase(), where=title+" "+width;
  const findings:Finding[]=[];
  let releaseSection!:()=>void, held=false, asked:Request|undefined;
  const gate=new Promise<void>(resolve=>{releaseSection=resolve;});
  const creates=(a:{method:string;path:string})=>a.method==="POST" && a.path.split("?")[0]===API+"/sections";
  s.hook.beforeReply=async write=>{
    if (!creates(write)) return;
    held=true;
    await gate;
  };
  p.on("request",r=>{ if (creates({method:r.method(),path:new URL(r.url()).pathname})) asked=r; });
  try {
    await openPicker(v);
    await visible(p,picker).getByText(/^\+\s*New section$/i).filter({visible:true}).click();
    await waitFor(v,()=>held,"East section stored, response held");
    same(v.puts,[],"no page write before the gesture");
    if (side==="East") await move(v,true);
    else {
      await visible(col(p,"West"),"[data-add-page]").click();
      await waitFor(v,()=>v.puts.length>0,"West + Page sent");
    }
    findings.push(...await dot(p,"pending"));
    wanted(asked);
    const answer=p.waitForResponse(r=>creates({method:r.request().method(),path:new URL(r.url()).pathname}));
    releaseSection();
    const response=await answer, data=await response.json();
    check(response.ok() && data.public_id,"created section response",data);
    await settle(p);
    same(v.puts.map(a=>[a.path,a.status]),[[API+"/variants/"+(side==="East" ? v.cover.east : v.cover.west),undefined]],
      "only the gesture is waiting when the section arrives");
    same(v.read(),v.initial,"no placement written while held");
    findings.push(...await dot(p,"pending"));
    await picture(p,title+"-pending");
    await S941.slow("put"); S941.said("put");
    v.alive();
    v.release();
    await answered(v,1);
    findings.push(...await feedback(p,true,side));
    await col(p,side).evaluate((card:any)=>card.scrollIntoView({block:"start",inline:"nearest"}));
    await settle(p);
    await picture(p,title);
    findings.push(...await refusalLook(p,side));

    // A correct message in the right card must not excuse another one elsewhere.
    const other=col(p,side==="East" ? "West" : "East");
    if (!findings.some(f=>f.rule==="Words")) {
      await other.evaluate((card:any,text)=>{
        const copy=card.ownerDocument.createElement("div");
        copy.id="t143-duplicate";
        copy.textContent=text;
        card.prepend(copy);
      },refusal);
      try {
        await settle(p);
        const red=(await message(p,true,side)).find(f=>f.rule==="Words");
        check(red,"duplicate refusal missed",await seen(p));
        noteBreak(red.rule,where+" repeated the refusal in the other card",red.says);
      } finally { await p.evaluate('document.getElementById("t143-duplicate").remove()'); }
    }
    if (!findings.some(f=>f.rule==="Phone and computer")) {
      const line=await col(p,side).getByText(refusal,{exact:true}).filter({visible:true}).elementHandle();
      check(line,"refusal to displace",await seen(p));
      const old=await line.getAttribute("style");
      try {
        await line.evaluate((e:any)=>{
          e.style.setProperty("transition","none","important");
          e.style.setProperty("position","relative","important");
          e.style.setProperty("left","100%","important");
        });
        await settle(p);
        const red=(await refusalLook(p,side)).find(f=>f.rule==="Phone and computer");
        check(red,"refusal outside "+side+" missed",await seen(p));
        noteBreak(red.rule,where+" moved the refusal outside "+side,red.says);
      } finally { await line.evaluate((e:any,s)=>s==null ? e.removeAttribute("style") : e.setAttribute("style",s),old); }
    }

    // Use the stored name of the newly created record. Exclude the + New
    // section action and all chips on the board from this lookup.
    const section=s.db.prepare("SELECT section_name FROM leadgen_sections WHERE public_id=?");
    for (const phase of ["before","after"]) {
      if (phase==="after") {
        await p.reload({waitUntil:"load"});
        await boardReady(p,true);
        await board(v);
        findings.push(...await feedback(p,false,side));
      }
      const name=section.get(data.public_id)?.section_name;
      check(name && !names.includes(name),phase+" reload, stored new section",name);
      await openPicker(v);
      const choices=visible(visible(p,picker),items);
      const listed=async():Promise<Finding[]>=>{
        const texts=(await choices.allInnerTexts()).map(t=>t.trim());
        return texts.includes(name) ? [] : [{rule:"Minimal",says:phase+" reload, expected "+name+" in "+JSON.stringify(texts)}];
      };
      const missing=await listed();
      findings.push(...missing);
      if (!missing.length) {
        const index=(await choices.allInnerTexts()).findIndex(t=>t.trim()===name);
        const match=await choices.nth(index).elementHandle();
        check(match,"picker entry to hide",name);
        const old=await match.getAttribute("style");
        try {
          await match.evaluate((e:any)=>e.style.setProperty("display","none","important"));
          await settle(p);
          const red=(await listed())[0];
          check(red,"hidden section missed",await seen(p));
          noteBreak(red.rule,where+" hid the created section "+phase+" reload",red.says);
        } finally { await match.evaluate((e:any,s)=>s==null ? e.removeAttribute("style") : e.setAttribute("style",s),old); }
      }
    }
    requests(v,undefined,side);
    same(p.sent.filter(creates).length,1,"one section creation");
    same(findings,[],where+" refused placement with a successful creation");
  } finally { releaseSection(); v.release(); }
}

// The operator moves and adds whole pages. A held move is the unsaved state,
// and a successful + Page gives the empty state. There is no typing or local
// validation in either gesture. Lost answers and other windows are out of scope.
type Screen = "screens-pages" | "top-screens" | "screens-picker";
type State = "open" | "many" | "pending" | "refused" | "saved-empty" | "west" | "menu";
const rules = ["Funnel editor","One place","Words","Controls","Look","Minimal","Phone and computer"] as const;
type Rule = typeof rules[number];
const root = "[data-t143-region]";
const items = "button,a,[role=menuitem],[role=option]";
const actions = [["Back",/back|quotes|‹/i],["Preview",/preview|▶/i],["Publish",/^publish$/i],["Save",/^save$/i]] as const;
const overflow = (p:Page) => visible(visible(p,header),"summary").filter({hasText:/⋯|…/});
// A closed submenu still contributes its summary. Measure actual text ranges,
// since the heading and action boxes can have different borders or indents.
async function menuRows(p:Page) {
  return overflow(p).evaluate((trigger:any)=>{
    const win=globalThis as any, menu=trigger.parentElement, doc=menu.ownerDocument;
    const elements:any[]=[...menu.querySelectorAll("*")];
    const actions="button,a,summary,[role=button],[role=menuitem],[role=menuitemcheckbox],[role=menuitemradio]";
    const rows=new Map<any,{left:number;cut:boolean}>();
    const walker=doc.createTreeWalker(menu,4), range=doc.createRange();
    for (let node; (node=walker.nextNode());) {
      if (!node.data.trim() || trigger.contains(node)) continue;
      let owner=node.parentElement;
      while (owner && win.getComputedStyle(owner).display==="contents") owner=owner.parentElement;
      if (!owner?.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})) continue;
      const sub=owner.closest("details");
      if (sub!==menu && sub && menu.contains(sub) && !sub.querySelector(":scope > summary")?.contains(node)) continue;
      const row=owner.closest(actions) ?? owner;
      range.selectNodeContents(node);
      for (const r of range.getClientRects()) {
        if (!r.width || !r.height) continue;
        const data=rows.get(row) ?? {left:r.left,cut:false};
        data.left=Math.min(data.left,r.left);
        if (r.left<=-1 || r.top<=-1 || r.right>=win.innerWidth+1 || r.bottom>=win.innerHeight+1) data.cut=true;
        for (let el=owner;el;el=el.parentElement) {
          const s=win.getComputedStyle(el), b=el.getBoundingClientRect();
          if (s.display==="contents") continue;
          if ((el===row || s.overflowX!=="visible") && (r.left<=b.left-1 || r.right>=b.right+1)) data.cut=true;
          if ((el===row || s.overflowY!=="visible") && (r.top<=b.top-1 || r.bottom>=b.bottom+1)) data.cut=true;
        }
        rows.set(row,data);
      }
    }
    return [...rows].map(([el,data])=>{
      const s=win.getComputedStyle(el);
      return {...data,index:elements.indexOf(el),text:String(el.innerText).trim(),action:!!el.matches(actions),
        padding:[s.paddingTop,s.paddingRight,s.paddingBottom,s.paddingLeft].join(" ")};
    });
  });
}
async function menuCheck(p:Page, what:"padding"|"alignment"|"clipping"):Promise<Finding[]> {
  const rows=await menuRows(p), heading=rows.find(r=>!r.action);
  const rule=what==="clipping" ? "Phone and computer" : "Look";
  if (!heading || !rows.some(r=>r.action)) return [{rule,says:"expected a heading and rows, saw "+JSON.stringify(rows)}];
  const bad=rows.filter(r=>what==="padding" ? r.action && r.padding!=="4px 7px 4px 7px" :
    what==="alignment" ? Math.abs(r.left-heading.left)>=1 : r.cut);
  return bad.length ? [{rule,says:"menu "+what+" — saw "+JSON.stringify({heading,bad})}] : [];
}
async function menuProof(p:Page, where:string, what:"padding"|"alignment"|"clipping") {
  const initial=await menuCheck(p,what);
  const rows=await menuRows(p), row=rows.find(r=>r.action);
  check(row,"visible first-level action",rows);
  const target=await overflow(p).locator("..").locator("*").nth(row.index).elementHandle();
  check(target,"menu action to change",row);
  const old=await target.getAttribute("style");
  const fault=what==="padding" ? "padding-right:23px!important" :
    what==="alignment" ? "position:relative!important;left:9px!important" :
    "display:block!important;overflow:hidden!important;white-space:nowrap!important;min-width:0!important;max-width:12px!important";
  try {
    await target.evaluate((e:any,css)=>{e.style.cssText+=";transition:none!important;"+css;},fault);
    await settle(p);
    const red=(await menuCheck(p,what)).find(f=>!initial.some(b=>b.says===f.says));
    check(red,"menu "+what+" missed "+fault,await menuRows(p));
    noteBreak(red.rule,where+" "+row.text+" "+fault,red.says);
  } finally {
    await target.evaluate((e:any,s)=>s==null ? e.removeAttribute("style") : e.setAttribute("style",s),old);
    await settle(p);
  }
  same(initial,[],"menu "+what+" "+where);
}
async function prepare(v:Visit, screen:Screen, state:State) {
  const {p} = v;
  const found:Finding[]=[];
  if (screen==="screens-picker") await openPicker(v);
  if (state==="pending") await move(v,true);
  if (state==="refused" || state==="saved-empty" || state==="west") {
    await move(v);
    if (state!=="refused") {
      found.push(...await dot(p,"refused"));
      await addPage(v,state==="west" ? "West" : "East");
    }
  }
  if (state==="menu") await overflow(p).click();
  found.push(...(state==="pending" ? await dot(p,"pending") : await feedback(p,state==="refused" || state==="west")));
  const focus = screen==="top-screens" ? visible(p,header) : screen==="screens-picker" ? visible(p,picker) : col(p,"East");
  if (screen==="screens-pages") await focus.evaluate((e:any)=>e.scrollIntoView({block:"start",inline:"nearest"}));
  if (screen==="top-screens") await p.evaluate("scrollTo(0,0)");
  await focus.evaluate((e:any)=>e.setAttribute("data-t143-region",""));
  await settle(p);
  return found;
}
async function unique(p:Page, screen:Screen) {
  const area = visible(p,root);
  const findings = twice(await labels(p,root));
  if (screen==="screens-pages") {
    for (const side of ["East","West"]) {
      const card = col(p,side);
      for (const selector of ["[data-add-page]","[data-funnel-name]",".lg-page-num",".lg-sc-name"])
        findings.push(...twice(await visible(card,selector).allInnerTexts()));
    }
  } else {
    findings.push(...twice(await visible(area,items).allInnerTexts()));
    if (screen==="top-screens") findings.push(...twice(await visible(p,tabsAt).allInnerTexts()));
  }
  return findings;
}
async function refusalLook(p:Page, side:Side="East"):Promise<Finding[]> {
  const result = await col(p,side).evaluate((card:any, text:string) => {
    const win = globalThis as any;
    const all = [...card.querySelectorAll("*")].filter(e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}));
    const line = all.find(e=>[...e.childNodes].some(n=>n.nodeType===3 && n.data.trim()===text));
    if (!line) return {missing:card.innerText};
    const s = win.getComputedStyle(line), b = line.getBoundingClientRect(), area = card.getBoundingClientRect();
    let ground = "";
    for (let e=line;e;e=e.parentElement) {
      const color = win.getComputedStyle(e).backgroundColor;
      if (color!=="rgba(0, 0, 0, 0)") { ground=color; break; }
    }
    const range = line.ownerDocument.createRange();
    range.selectNodeContents([...line.childNodes].find(n=>n.nodeType===3 && n.data.trim()===text));
    const words = range.getBoundingClientRect();
    const height = parseFloat(s.lineHeight) || words.height;
    const top = (words.top+words.bottom-height)/2, bottom = top+height;
    let above = top-area.top, below = area.bottom-bottom;
    // Count painted neighbours, not the margins of unpainted wrappers.
    for (const e of all) {
      if (e.contains(line) || line.contains(e)) continue;
      const style=win.getComputedStyle(e), r=e.getBoundingClientRect();
      if (r.height<1 || r.width<1 || r.left>=b.right || r.right<=b.left) continue;
      if (!parseFloat(style.borderTopWidth) && style.backgroundColor==="rgba(0, 0, 0, 0)" &&
          ![...e.childNodes].some(n=>n.nodeType===3 && n.data.trim())) continue;
      if (r.top<top) above=Math.min(above,top-r.bottom);
      if (r.bottom>bottom) below=Math.min(below,r.top-bottom);
    }
    return {ground, above, below, family:s.fontFamily, weight:s.fontWeight, size:s.fontSize, color:s.color,
      lines:new Set([...range.getClientRects()].map(r=>Math.round(r.top))).size,
      inside:words.left>=area.left-1 && words.right<=area.right+1 && top>=area.top-1 && bottom<=area.bottom+1};
  },refusal);
  const out:Finding[]=[];
  if ("missing" in result || result.ground!=="rgb(255, 255, 255)" || !/^["']?Inter\b/.test(result.family) ||
      result.color!=="rgb(192, 57, 43)" || result.size!=="11.5px" || result.weight!=="600" ||
      [result.above,result.below].some(g=>Math.round(g)<3 || Math.round(g)>16))
    out.push({rule:"Look",says:side+" refusal, Inter 11.5/600 red on white with 3–16 px above and below — saw "+JSON.stringify(result)});
  if (!result.inside || result.lines!==1)
    out.push({rule:"Phone and computer",says:"one line inside "+side+" — saw "+JSON.stringify(result)});
  return out;
}


async function specifics(v:Visit, screen:Screen, state:State) {
  const {p,width} = v, out:Finding[] = [];
  const area=visible(p,root), head=visible(p,header);
  const say = (rule:Rule, what:string, got:unknown) => out.push({rule,says:what+" — saw "+JSON.stringify(got)});
  const centers:number[] = [];
  for (const [label,match] of actions) {
    const action = button(head,match);
    if (!await action.isVisible()) say("Funnel editor",label+" missing",await seen(head));
    else {
      const b=await action.boundingBox();
      if (b) centers.push(b.y+b.height/2);
    }
  }
  if (Math.max(...centers)-Math.min(...centers)>2) say("Phone and computer","top row at different heights",centers);
  if (width===390 && !await overflow(p).count()) say("Funnel editor","missing ⋯",await seen(head));
  if (screen==="top-screens") {
    const style = await visible(p,tabsAt).evaluateAll((els:any[])=>els.map(e=>{
      const s=(globalThis as any).getComputedStyle(e);
      return [s.fontSize,s.paddingTop,s.paddingLeft];
    }));
    if (style.some(([size,y,x])=>size!=="12px" || y!=="8px" || x!=="12px"))
      say("Look","12px funnel tabs, 8 by 12 padding",style);
    if (!/draft/i.test(await seen(head))) say("Minimal","draft status",await seen(head));
  } else if (screen==="screens-picker") {
    const choices=(await visible(area,items).allInnerTexts()).map(t=>t.trim());
    if (!/^\+\s*New section$/i.test(choices[0] ?? "") || JSON.stringify(choices.slice(1).sort())!==JSON.stringify([...names].sort()))
      say("Minimal","New section and five matches",choices);
  } else {
    const eastPlan = [[v.cover.texts[1]],[v.cover.texts[2]]];
    const westPlan = [["Finish"]];
    if (state==="many") while (eastPlan.length<177) eastPlan.push([]);
    if (state==="saved-empty") eastPlan.push([]);
    if (state==="west") westPlan.push([]);
    for (const side of ["East","West"] as const) {
      const card=col(p,side), plan=await drawn(p,side);
      if (state!=="pending" && JSON.stringify(plan)!==JSON.stringify(side==="East" ? eastPlan : westPlan))
        say("Minimal",side+" pages in "+state,plan);
      if (state!=="pending" && !await visible(card,"[data-add-page]").count()) say("Minimal",side+" missing + Page",await seen(card));
      const numbers=await visible(card,".lg-page-num").allInnerTexts();
      if (numbers.length!==plan.length || numbers.some((t,i)=>Number(t.match(/\d+/)?.[0])!==i+2 || /\bP\d+\b/i.test(t)))
        say("Words",side+" consecutive page numbers",numbers);
    }
    if (!await visible(p,"[data-shared-col] [data-sec-chip] .lg-sc-name").filter({hasText:/^Welcome$/}).count())
      say("Minimal","shared Welcome",await seen(p));
    if (state==="many") {
      const titles=v.initial.east.pages.map(a=>a.title).filter(Boolean);
      if (titles.length!==12 || titles.some((t,i)=>t!=="P"+(i+1))) say("Minimal","twelve stored page names",titles);
      const full = v.cover.texts[2]!;
      const name = await visible(pages(area).nth(1),".lg-sc-name").evaluateAll((els:any[])=>els.map(e=>({
        text:e.innerText.trim(),title:e.closest("[title]")?.title,
        cut:e.scrollWidth>e.clientWidth+1,overflow:(globalThis as any).getComputedStyle(e).textOverflow
      })));
      if (name[0]?.text!==full || name[0].cut && (name[0].overflow!=="ellipsis" || name[0].title!==full))
        say("Phone and computer","long name with whole title",name);
    }
    if (state==="refused" || state==="west") out.push(...await refusalLook(p));
  }
  return out;
}


// Each probe is removed before the next one. Never locate the undo by changed words.
async function prove(v:Visit, screen:Screen, state:State, region:Region, rule:Rule, where:string) {
  const {p}=v;
  const record = (what:string, red?:Finding) => {
    check(red,rule+" missed "+what+" at "+where,red ?? null);
    noteBreak(rule,where+" "+what,red.says);
  };
  if (rule==="Look" && state==="pending" && !(await dot(p,"pending")).length) {
    const mark=await visible(p,header).evaluateHandle((head:any)=>[...head.querySelectorAll("*")].find(e=>
      e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) &&
      (globalThis as any).getComputedStyle(e).backgroundColor==="rgb(196, 122, 0)"));
    const old=await mark.evaluate((e:any)=>{
      const style=e.getAttribute("style");
      e.style.setProperty("display","none","important");
      return style;
    });
    try {
      await settle(p);
      record("hid the pending dot", (await dot(p,"pending"))[0]);
    } finally {
      await mark.evaluate((e:any,s)=>s==null ? e.removeAttribute("style") : e.setAttribute("style",s),old);
      await mark.dispose();
    }
  }
  if (rule==="Look" && (state==="refused" || state==="west")) {
    if (screen==="top-screens" && !(await dot(p,"clear")).length) {
      await visible(p,header).evaluate((head:any)=>{
        const mark=head.ownerDocument.createElement("span");
        mark.style.cssText="display:block!important;background:#c47a00!important;width:6px!important;height:6px!important;border-radius:50%!important";
        mark.id="t143-dot";
        head.querySelector("#lg-quote-title").after(mark);
      });
      try {
        await settle(p);
        record("put an orange dot after Cover",(await feedback(p,true)).find(f=>f.rule===rule));
        await p.evaluate(`{
          const mark=document.getElementById("t143-dot");
          mark.style.setProperty("display","none","important");
          setTimeout(()=>mark.style.setProperty("display","block","important"),400);
        }`);
        record("brought back the dot 400ms after it disappeared",
          (await dot(p,"refused")).find(f=>f.says.startsWith("dot returned")));
      } finally { await p.evaluate('document.getElementById("t143-dot").remove()'); }
      return;
    }
    if (screen==="screens-pages" && !(await refusalLook(p)).some(f=>f.rule===rule)) {
      const line=await col(p,"East").getByText(refusal,{exact:true}).filter({visible:true}).elementHandle();
      check(line,"East refusal",await seen(col(p,"East")));
      const old=await line.getAttribute("style");
      await line.evaluate((e:any)=>{
        e.style.setProperty("transition","none","important");
        e.style.setProperty("position","relative","important");
        e.style.setProperty("top","40px","important");
      });
      try {
        await settle(p);
        record("moved the refusal down 40px",(await refusalLook(p)).find(f=>f.rule===rule));
      } finally { await line.evaluate((e:any,s)=>s==null ? e.removeAttribute("style") : e.setAttribute("style",s),old); }
      return;
    }
  }
  if (rule==="One place") {
    const area=visible(p,root);
    const original=screen==="top-screens" ? button(area,/^save$/i) :
      visible(area,screen==="screens-picker" ? items : ".lg-page-num").first();
    const old=await unique(p,screen);
    await original.evaluate((e:any)=>{
      const copy=e.cloneNode(true);
      copy.setAttribute("data-t143-copy","");
      e.after(copy);
    });
    try {
      record("duplicated "+(screen==="top-screens" ? "Save" : screen==="screens-picker" ? "New section" : "page number"),
        (await unique(p,screen)).find(f=>!old.some(b=>b.says===f.says)));
    } finally { await p.evaluate('document.querySelector("[data-t143-copy]").remove()'); }
    return;
  }
  if (rule==="Minimal" && !region.fits) {
    const add=await visible(col(p,"East"),"[data-add-page]").elementHandle();
    check(add,"East + Page",await seen(col(p,"East")));
    const original=await add.getAttribute("style");
    await add.evaluate((e:any)=>e.style.setProperty("display","none","important"));
    try {
      record("removed East + Page",(await specifics(v,screen,state)).find(f=>f.rule===rule && f.says.startsWith("East missing")));
    } finally { await add.evaluate((e:any,style)=>style==null ? e.removeAttribute("style") : e.setAttribute("style",style),original); }
    return;
  }
  if (rule==="Funnel editor") {
    const ok=await breakIt(p,region,rule,where+" hid Logic",
      '{const tab=[...document.querySelectorAll("'+tabsAt+'")].find(e=>e.checkVisibility() && e.innerText.trim()==="Logic");'+
      'tab.dataset.t143Style=tab.style.cssText;tab.style.setProperty("display","none","important")}',
      '{const tab=document.querySelector("[data-t143-style]");tab.style.cssText=tab.dataset.t143Style;delete tab.dataset.t143Style}');
    check(ok,rule+" missed missing Logic",where);
    return;
  }
  const faults = {
    "Minimal":["put a control below the window","button","Below","top:110vh!important"],
    "Words":["added a four-word label","label","Select one more page",""],
    "Controls":["added a slider","input","",""],
    "Look":["painted magenta words","div","Heading","color:#ff00ff!important"],
    "Phone and computer":["cut words off","div","These words are clipped",
      "white-space:nowrap!important;width:15px!important;overflow:hidden!important;text-overflow:clip!important"]
  };
  const [what,tag,text,style]=faults[rule];
  const put = '(() => {const e=document.createElement("'+tag+'");e.id="t143-fault";'+
    'e.textContent="'+text+'";if(e.tagName==="INPUT")e.type="range";'+
    'e.style.cssText="transition:none!important;display:block!important;position:fixed!important;left:15px!important;top:20px!important;'+style+'";'+
    'document.querySelector("'+root+'").appendChild(e);return new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))})()';
  const ok = await breakIt(p,region,rule,where+" "+what,put,'document.getElementById("t143-fault").remove()');
  check(ok,rule+" missed "+what,where);
}
function design(width:number, screen:Screen, state:State) {
  const title=screen+(state==="open" ? "" : "-"+state), where=title+" "+width;
  describe(title,()=>{
    let v:Visit;
    const found:Finding[]=[];
    const region:Region={root,tabs,tabsAt,content:".lg-sc-name",fits:screen!=="screens-pages" || state!=="many"};
    beforeAll(async()=>{
      v=await visit(width,first,state==="many",state==="pending");
      found.push(...await prepare(v,screen,state));
      const {p}=v;
      try { await picture(p,title); } catch (e) { found.push({rule:"Look",says:String(e)}); }
      found.push(...await judge(p,region),...await unique(p,screen),...await specifics(v,screen,state));
      // With Settings open the menu is in front of the tab strip. Its
      // underlying tabs are still checked by region.tabs in the header pass.
      if (screen==="top-screens" && state!=="menu") found.push(...await judge(p,{root:".lg-qtabs",fits:true}));
      if (screen==="screens-pages") {
        await visible(p,"[data-shared-col]").evaluate((e:any)=>e.scrollIntoView({block:"start",inline:"nearest"}));
        await settle(p);
        found.push(...await judge(p,{root:"[data-shared-col]",content:".lg-sc-name",fits:true}));
        await col(p,"West").evaluate((e:any)=>{e.setAttribute("data-t143-west","");e.scrollIntoView({block:"start",inline:"nearest"});});
        await settle(p);
        found.push(...await judge(p,{root:"[data-t143-west]",content:".lg-sc-name",fits:true}));
        await col(p,"East").evaluate((e:any)=>e.scrollIntoView({block:"start",inline:"nearest"}));
        await settle(p);
      }
    },30000);
    afterAll(async()=>{
      if (!v) return;
      try {
        if (state==="pending") { await S941.slow("put"); S941.said("put"); v.alive(); v.release(); await answered(v,1); }
      } finally { await v.close(); }
    },15000+Number(process.env.S941_SLOW_MS||0));
    for (const rule of rules) it("Design "+rule+" "+where,async()=>{
      await prove(v,screen,state,region,rule,where);
      const red=found.filter(f=>f.rule===rule || f.rule==="Clear");
      check(!red.length,rule+" "+where,red);
    },15000);
    if (state==="menu") for (const what of ["padding","alignment","clipping"] as const)
      it("Design "+(what==="clipping" ? "Phone and computer" : "Look")+" "+where+" "+what,
        async()=>{await menuProof(v.p,where,what);},15000);
  });
}
for (const width of [390,1280]) describe(width+"px",()=>{
  function row(name:string, reply:typeof first, added?:Side) {
    it("T143.1 row "+name,async()=>{
      const v=await visit(width,reply);
      try { await trial(v,added); }
      catch (e) {
        throw new Error(String(e)+" — "+JSON.stringify({puts:v.puts,initial:v.initial,stored:v.read(),
          board:await seen(v.p),dialogs:v.p.asked,errors:v.p.said}));
      } finally { await v.close(); }
    },30000);
  }
  row("1 refused move then East + Page",first,"East");
  for (const [name,reply] of alternatives) row("2 "+name,reply);
  row("3 refused move then West + Page and reload",first,"West");
  for (const side of ["East","West"] as const) it("T143.1 row 4 East section then refused "+side,async()=>{
    const v=await visit(width,first,false,true);
    try { await overlap(v,side); }
    catch (e) {
      throw new Error(String(e)+" — "+JSON.stringify({puts:v.puts,stored:v.read(),board:await seen(v.p),errors:v.p.said}));
    } finally { await v.close(); }
  },30000+Number(process.env.S941_SLOW_MS||0));
  for (const screen of ["screens-pages","top-screens"] as const)
    for (const state of ["open","many","pending","refused","saved-empty","west"] as const)
      design(width,screen,state);
  design(width,"top-screens","menu");
  design(width,"screens-picker","open");
});

