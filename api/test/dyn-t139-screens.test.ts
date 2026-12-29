// T139.1 — Screens / Pages. Chromium and the stage's in-memory admin router.
// Row 4 exercises the router directly, with no browser.
import { exactWait } from "./helpers/page-ready";
import { afterAll, beforeAll, describe, it } from "vitest";
import type { Locator, Page } from "playwright";
import { API, EDITOR, button, next, openStage, seen, words, type Stage } from "./helpers/t39-stage";
import { breakIt, judge, labels, noteBreak, picture, twice, type Finding, type Region } from "./helpers/cms-design";

const header = ".lg-editor-head", tabsAt = ".lg-qtabs .lg-qgroup", picker = "[data-template-menu]";
const tabs = ["Screens", "Look", "Logic", "Data", "Launch"];
const names = ["Welcome", "Details", "Family budget", "Finish", "Extra"];
const message = "Save not confirmed. Try again.";
const conflict = "Changed in another window. Copy your change, reload, then save again.";
const serverWords = "Unexpected_response_".repeat(10);
const visible = (root: Locator | Page, css: string) => root.locator(css).filter({ visible: true });
const col = (p: Page, name: string) => visible(p, "[data-funnel-col]").filter({
  has: visible(p, "[data-funnel-name]").filter({ hasText: new RegExp("^" + name + "$") })
});
const pages = (l: Locator) => visible(l, "[data-page-card]");
const retry = (where: Page | Locator) => where.getByRole("button", { name: "Try again", exact: true }).filter({visible:true});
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
  await p.waitForLoadState("networkidle", {timeout:1500}).catch(() => {});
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
  await s.send("PUT", "/variants/" + east, {pages:own});
  const west = String((await s.send("POST", "/quotes/" + id + "/funnels", {funnel_name:"West"})).variants[0].public_id);
  await s.send("PUT", "/variants/" + west, {pages:[{slots:[fixed(3)]}]});
  return {east, west, ids, texts, url: EDITOR + "/admin/leadgen/quotes/" + id + "/edit"};
}

function stored(s: Stage, variant: string) {
  const version = s.db.prepare("SELECT content_version FROM leadgen_funnel_variants WHERE public_id=?").get(variant).content_version;
  const rows = s.db.prepare(`SELECT p.id AS page, p.public_id AS code, p.position AS pos, s.id AS slot, s.position AS placement, x.section_name AS name
    FROM leadgen_funnel_variants v JOIN leadgen_funnel_pages p ON p.variant_id=v.id
    LEFT JOIN leadgen_funnel_page_slots s ON s.page_id=p.id
    LEFT JOIN leadgen_funnel_variant_sections vs ON vs.slot_id=s.id AND vs.page_id=p.id
    LEFT JOIN leadgen_sections x ON x.id=vs.section_id
    WHERE v.public_id=? ORDER BY p.position, s.position`).all(variant);
  const plan = new Map<number, {id:number; code:string; pos:number; slots:{id:number; pos:number; name:string}[]}>();
  for (const r of rows) {
    if (!plan.has(r.page)) plan.set(r.page, {id:r.page,code:r.code,pos:r.pos,slots:[]});
    if (r.slot != null) plan.get(r.page)!.slots.push({id:r.slot, pos:r.placement, name:r.name});
  }
  const pages = [...plan.values()];
  return {version, pages, screens:pages.map(a => a.slots.map(x => x.name))};
}

// Time in the renderer, from the actual fetch to the first painted message.
// An aborted fetch can end before Playwright gets a chance to deliver a late reply.
const clock = `(() => {
  const fetch = window.fetch;
  window.fetch = function(input, init) {
    if ((init?.method || input?.method || "GET").toUpperCase() === "PUT" &&
        /\\/variants\\/[^/?]+$/.test(new URL(input.url || input, location.href).pathname))
      window.sentAt ??= performance.now();
    return fetch.apply(this, arguments);
  };
  new MutationObserver(() => {
    if (window.sentAt == null || window.elapsed != null) return;
    if (document.body?.innerText.includes(${JSON.stringify(message)})) window.elapsed = performance.now() - window.sentAt;
  }).observe(document, {subtree:true, childList:true, characterData:true, attributes:true});
})()`;
type Reply = "hold" | "lost" | "late" | "broken" | "empty" | "{}" | "503" | "refused" | "conflict" |
  "offline" | "refusePages" | "move" | "holdWrite" | "west503" | "west422";
type Attempt = { url:string; body:string|null; tag:string; status?:number; delivered?:boolean; error?:string };
async function visit(width: number, mode: Reply, many = false) {
  const s = await openStage({runtimeAssets:true, seedOffers:false, hasTouch:width===390, usVisitor:true});
  let release!: () => void;
  const held = new Promise<void>(r => { release = r; });
  const close = async () => { release(); try { await s.close(); } finally { s.db.close(); } };
  try {
    const cover = await seed(s, many), p = await s.open(width, width===390 ? 844 : 900);
    p.setDefaultTimeout(4000);
    p.setDefaultNavigationTimeout(10000);
    if (mode === "late") await p.addInitScript(clock);
    await p.goto(cover.url);
    await boardReady(p,true);
    const read = () => ({east:stored(s, cover.east), west:stored(s, cover.west)});
    const initial = read(), puts: Attempt[] = [];
    await p.route(/\/variants\/[^/?]+(?:\?.*)?$/, async route => {
      const req = route.request(), url = new URL(req.url());
      if (req.method() !== "PUT" || url.origin !== EDITOR) return route.fallback();
      const a: Attempt = {url:req.url(), body:req.postData(), tag:req.headers()["if-match"] ?? ""};
      puts.push(a);
      const first = puts.length === 1;
      try {
        if (first && mode === "offline") return await route.abort("connectionreset");
        const westFailure = mode==="west503" || mode==="west422";
        const forced = westFailure && puts.length===3 && url.pathname===API+"/variants/"+cover.west ?
          (mode==="west503" ? 503 : 422) : mode==="refusePages" ? [503,undefined,422,422][puts.length-1] :
          first && mode==="503" ? 503 : first && mode==="refused" ? 422 : undefined;
        if (forced) {
          a.status = forced;
          await route.fulfill({status:a.status, json:{error:"unknown", message:serverWords}});
          a.delivered = true;
          return;
        }
        if (first && mode==="holdWrite") await held;
        const response = await s.ask(url.pathname + url.search, {method:"PUT", headers:req.headers(), body:a.body});
        const body = Buffer.from(await response.arrayBuffer());
        a.status = response.status;
        if (first && (mode === "lost" || westFailure)) return await route.abort("connectionreset");
        if (first && (mode === "broken" || mode === "empty" || mode === "{}")) {
          const headers = Object.fromEntries(response.headers);
          delete headers["content-length"];
          return await route.fulfill({status:200, headers,
            body:mode === "empty" ? "" : mode === "{}" ? "{}" : '{"error":"' + serverWords});
        }
        if (first && (mode === "hold" || mode === "late")) await held;
        await route.fulfill({status:a.status, headers:Object.fromEntries(response.headers), body});
        a.delivered = true;
      } catch (error) {
        // Chromium may have cancelled the route at its 15 second deadline.
        a.error = String(error);
        await route.abort().catch(() => {});
      }
    });
    return {s, p, width, cover, puts, read, initial, held, release, close};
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
async function extra(v: Visit) {
  await openPicker(v);
  await visible(v.p,picker).getByText("Extra", {exact:true}).filter({visible:true}).click();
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
const eastStart = [["Details"],["Family budget"]], eastExtra = [["Details","Extra"],["Family budget"]];
const westStart = [["Finish"]], westAdded = [["Finish"],[]];
function storage(v: Visit, change: "East" | "West" | "neither") {
  const now = v.read();
  for (const side of ["east","west"] as const) {
    const updated = change.toLowerCase() === side;
    same(now[side].screens, side==="east" ? updated ? eastExtra : eastStart : updated ? westAdded : westStart, side+" stored plan");
    same(now[side].version, v.initial[side].version + Number(updated), side+" content_version");
    if (!updated) same(now[side],v.initial[side],side+" unchanged ids");
  }
  return now;
}
function requests(v: Visit, side: "east"|"west", statuses: (number|undefined)[]) {
  same(v.puts.map(a => a.status), statuses, "variant PUT count and handler answers");
  for (const put of v.puts) same(new URL(put.url).pathname, API+"/variants/"+v.cover[side], "variant PUT address");
}
async function dot(p: Page) {
  return visible(p,header).evaluate((head:any) => {
    const win = globalThis as any;
    const title = [...head.querySelectorAll("*")].find(e => e.checkVisibility() &&
      [...e.childNodes].some(n => n.nodeType===3 && n.textContent.trim()==="Cover"));
    const range = head.ownerDocument.createRange();
    if (title) range.selectNodeContents([...title.childNodes].find(n => n.nodeType===3 && n.textContent.trim()==="Cover"));
    const name = range.getBoundingClientRect();
    const dots = [...head.querySelectorAll(".studio-unsaved")].filter(e => {
      if (!e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})) return false;
      const s = win.getComputedStyle(e), b = e.getBoundingClientRect();
      return b.width>0 && b.height>0 && s.backgroundColor!=="rgba(0, 0, 0, 0)";
    }).map(e => ({...e.getBoundingClientRect().toJSON(),color:win.getComputedStyle(e).backgroundColor,
      radius:win.getComputedStyle(e).borderRadius}));
    return {dots, title:!!title, behind:dots.length===1 && dots[0].color==="rgb(196, 122, 0)" &&
      dots[0].width===6 && dots[0].height===6 && parseFloat(dots[0].radius)>0 && name.width>0 && dots[0].left>=name.right-1 &&
      dots[0].left<=name.right+16 && dots[0].top<name.bottom && dots[0].bottom>name.top};
  });
}
async function waitDot(p: Page, wanted: boolean) {
  const until = Date.now()+1000;
  let mark = await dot(p);
  while ((wanted ? !mark.behind : mark.dots.length>0) && Date.now()<until) {
    await p.waitForTimeout(Math.max(0,Math.min(20,until-Date.now())));
    mark = await dot(p);
  }
  return mark;
}
async function uncertain(v: Visit) {
  const {p} = v, east = col(p,"East");
  await retry(east).waitFor();
  await settle(p);
  const text = await seen(p);
  same(text.split(message).length-1,1,"one message in the editor");
  check((await seen(east)).includes(message), "message at East", text);
  same(await retry(p).count(),1,"one Try again");
  same(await drawn(p,"East"),eastExtra,"unconfirmed board");
  const change = await waitDot(p,true);
  check(change.behind,"orange dot behind Cover",change);
  check(!text.includes("Unexpected_response") && !/failed to fetch|aborterror|syntaxerror|networkerror/i.test(text),"plain message",text);
}
async function clean(v: Visit, side: "East"|"West") {
  const {p} = v;
  await settle(p);
  same(await drawn(p,"East"),side==="East" ? eastExtra : eastStart,"East drawn");
  same(await drawn(p,"West"),side==="West" ? westAdded : westStart,"West drawn");
  same((await waitDot(p,false)).dots,[],"no unsaved dot");
  same(await retry(p).count(),0,"retry gone");
  const text = await seen(p);
  check(!text.includes(message) && !text.includes("Changed in another window") && !text.includes("Unexpected_response"),"clean board",text);
}
async function reload(v: Visit, side: "East"|"West") {
  await v.p.reload({waitUntil:"load"});
  await boardReady(v.p,true);
  await clean(v,side);
}
async function secondPage(v: Visit) {
  const {p} = v;
  const add = visible(col(p,"West"),"[data-add-page]");
  await add.click();
  await waitFor(v, () => !!v.puts[0]?.status,"first West handler finished");
  const start = Date.now();
  try {
    // A locator click would wait until the button re-enables and issue a third, unrelated press.
    await visiblyDisabled(add,"+ Page during the write");
    await add.scrollIntoViewIfNeeded();
    const box = await add.boundingBox();
    check(box,"+ Page target",await seen(col(p,"West")));
    const x = box.x + box.width/2, y = box.y + box.height/2;
    if (v.width===390) await p.touchscreen.tap(x,y);
    else await p.mouse.click(x,y);
    await settle(p);
    const held = await drawn(p,"West");
    same(held,westAdded,"exactly one new empty page while West's answer is held");
    requests(v,"west",[200]);
    await exactWait(p, Math.max(0,3000-(Date.now()-start)));
    same(await drawn(p,"West"),westAdded,"one new page before releasing West's answer");
    requests(v,"west",[200]);
  } finally {
    v.release();
  }
  await waitFor(v,()=>!!v.puts[0]?.delivered,"held West reply delivered");
  await boardReady(p);
  await clean(v,"West");
  const after = storage(v,"West");
  await reload(v,"West");
  same(storage(v,"West"),after,"West ids after reload");
  requests(v,"west",[200]);
}
async function addSection(v: Visit, mode: Reply, again: boolean) {
  const {p} = v;
  await extra(v);
  await waitFor(v,()=>!!v.puts.length && (mode==="offline" || !!v.puts[0]?.status),"first East PUT");
  const start = Date.now();
  const first = mode==="503" ? 503 : mode==="offline" ? undefined : 200;
  const before = storage(v,first===200 ? "East" : "neither");
  requests(v,"east",[first]);
  if (mode==="late") {
    try {
      await retry(col(p,"East")).waitFor({timeout:16500});
      const elapsed = await p.evaluate("window.elapsed");
      check(typeof elapsed==="number" && elapsed>=15000 && elapsed<=16000,"message at 15000–16000 ms after fetch",elapsed);
      await uncertain(v);
    } finally {
      await exactWait(p, Math.max(0,17000-(Date.now()-start)));
      v.release();
    }
    await waitFor(v,()=>!!v.puts[0]?.delivered || !!v.puts[0]?.error,"late delivery attempted");
    await settle(p);
  }
  await uncertain(v);
  same(v.read(),before,"no further write before retry");
  requests(v,"east",[first]);
  if (!again) return;
  const after = await retryExtra(v,first,before);
  await reload(v,"East");
  same(storage(v,"East"),after,"ids after reload");
  requests(v,"east",[first,200]);
}
async function retryExtra(v: Visit, first: number|undefined, before: ReturnType<Visit["read"]>) {
  const {p} = v;
  await retry(col(p,"East")).click();
  await waitFor(v,()=>!!v.puts[1]?.delivered,"retry answer delivered");
  await retry(p).waitFor({state:"hidden"});
  await boardReady(p);
  requests(v,"east",[first,200]);
  const sent = v.puts.map(({url,body,tag}) => ({url,body,tag}));
  check(sent[0]?.body && sent[0].tag.trim() && sent[0].tag.trim() !== "*","body and If-Match",sent);
  same(sent[1],sent[0],"identical retry");
  await clean(v,"East");
  const after = storage(v,"East");
  if (first===200) same(after,before,"replay keeps all page and slot ids");
  return after;
}

it("T139.1 row 4 only an identical board retry may use the old If-Match", async () => {
  const s = await openStage({seedOffers:false,usVisitor:true});
  try {
    const {url,east,west,ids} = await seed(s,false);
    const path = API+"/variants/"+east;
    // Use the board's own precondition. The placement list has a different tag.
    const opened = await s.ask(new URL(url).pathname,{method:"GET"});
    const data = (await opened.text()).match(/<script[^>]*id="lg-board-data"[^>]*>([\s\S]*?)<\/script>/)?.[1];
    check(data,"board data in the editor response",opened.status);
    const board = JSON.parse(data);
    const tag = board.funnels.find((f:{active_variant_public_id:string})=>f.active_variant_public_id===east)?.pages_tag;
    check(typeof tag==="string" && tag.trim() && tag!=="*","East pages tag",board.funnels);
    const fixed = (i:number) => ({kind:"fixed",section_id:ids[i]!});
    const details = {name:"Details page",slots:[fixed(1),fixed(4)]};
    const budget = {name:"Budget page",slots:[fixed(2)]};
    const plan = [details,budget];
    const put = (pages:typeof plan,retry:boolean) => s.ask(path,{method:"PUT",
      headers:{"content-type":"application/json","If-Match":tag,...(retry ? {"X-Board-Retry":"1"} : {})},
      body:JSON.stringify({pages})});
    const snapshot = () => ({
      east:stored(s,east), west:stored(s,west),
      pages:s.db.prepare("SELECT * FROM leadgen_funnel_pages ORDER BY id").all(),
      slots:s.db.prepare("SELECT * FROM leadgen_funnel_page_slots ORDER BY id").all(),
      sections:s.db.prepare("SELECT * FROM leadgen_funnel_variant_sections ORDER BY id").all()
    });
    const initial = snapshot();
    const first = await put(plan,false);
    check(first.status===200,"initial write",{status:first.status,body:await first.text()});
    const after = snapshot();
    same(after.east.screens,eastExtra,"stored plan");
    same(after.east.version,initial.east.version+1,"one initial write");
    same(after.west,initial.west,"West unchanged");
    const faults = [];
    for (const [what,pages,retry,status] of [
      ["identical replay",plan,true,200],
      ["no retry header",plan,false,412],
      ["changed name",[{...details,name:"Other page"},budget],true,412],
      ["changed order",[budget,details],true,412],
      ["changed screen",[{...details,slots:[fixed(1),fixed(3)]},budget],true,412]
    ] satisfies [string,typeof plan,boolean,number][]) {
      const answer = await put(pages,retry);
      const now = snapshot();
      if (answer.status!==status) faults.push({what,expected:status,status:answer.status,body:await answer.text()});
      if (JSON.stringify(after)!==JSON.stringify(now)) faults.push({what,after,now});
    }
    check(!faults.length,"only the identical retry succeeds, no stale request writes",faults);
  } finally {
    try { await s.close(); } finally { s.db.close(); }
  }
});

async function topSaveAndBack(v: Visit) {
  const {p} = v, head = visible(p,header);
  const save = button(head,/^save$/i), saved = p.getByText("Saved.",{exact:true}).filter({visible:true});
  await addSection(v,"lost",false);
  const before = storage(v,"East");
  // Record a short-lived success or loss of the warning between the endpoint checks.
  await p.evaluate(`{
    const visible = e => e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().width>0;
    const watch = () => {
      if (window.t139Fault) return;
      const text = document.body.innerText;
      const dot = [...document.querySelectorAll("${header} .studio-unsaved")].some(visible);
      const retry = [...document.querySelectorAll("[data-funnel-col] :is(button,[role=button])")]
        .some(e => visible(e) && (e.getAttribute("aria-label") || e.innerText).trim()==="Try again");
      if (/\\bSaved\\./.test(text) || !text.includes(${JSON.stringify(message)}) || !dot || !retry)
        window.t139Fault = {text,dot,retry};
    };
    window.t139Fault = null;
    window.t139Watch = new MutationObserver(watch);
    window.t139Watch.observe(document.body,{subtree:true,attributes:true,childList:true,characterData:true});
    watch();
  }`);
  await save.click();
  await exactWait(p, 2000);
  same(await p.evaluate("window.t139Watch.disconnect(); window.t139Fault"),null,
    "message, Try again and dot stay without Saved. for two seconds after Save");
  await uncertain(v);
  requests(v,"east",[200]);
  same(v.read(),before,"top Save did not rewrite the board");

  // The stage normally accepts every prompt. Stay in the editor for either a
  // navigation prompt or an in-page confirmation.
  const address = p.url(), prompts: string[] = [];
  const stay = button(p,/^(stay|stay here|keep editing|cancel)$/i);
  check(!await stay.isVisible(),"no question before Back",await seen(p));
  p.removeAllListeners("dialog");
  p.on("dialog",async d => {
    p.asked.push(d.message());
    if (d.type()==="beforeunload" || d.type()==="confirm") prompts.push(d.type());
    await d.dismiss();
  });
  await button(head,/back|quotes|‹/i).click({noWaitAfter:true});
  const until = Date.now()+4000;
  while (!prompts.length && !await stay.isVisible() && Date.now()<until && p.url()===address)
    await p.waitForTimeout(20);
  if (!prompts.length) {
    check(await stay.isVisible(),"Back asks before leaving",await seen(p));
    await stay.click();
    await stay.waitFor({state:"hidden"});
  }
  await settle(p);
  same(p.url(),address,"stayed on Cover");
  await onPages(p);
  await uncertain(v);
  requests(v,"east",[200]);
  await retryExtra(v,200,before);
  same(await saved.count(),0,"no success before the next Save");
  await save.click();
  await saved.first().waitFor();
  await clean(v,"East");
  same(v.read(),before,"top Save after retry kept the stored plan");
  requests(v,"east",[200,200]);
}

function finalPlan(v: Visit, east: string[][], eastChanges: number, westChanges = 0) {
  const now = v.read();
  same(now.east.screens,east,"East stored pages and slots");
  same(now.east.version,v.initial.east.version+eastChanges,"East content_version");
  if (westChanges) {
    same(now.west.screens,westAdded,"West stored pages and slots");
    same(now.west.version,v.initial.west.version+westChanges,"West content_version");
  } else same(now.west,v.initial.west,"West unchanged");
}

async function keepStored(v: Visit) {
  const {p} = v;
  await extra(v);
  await waitFor(v,()=>!!v.puts[0]?.delivered,"503 delivered");
  await boardReady(p);
  requests(v,"east",[503]);
  storage(v,"neither");
  const add = visible(col(p,"East"),"[data-add-page]");
  for (const count of [3,4,5]) {
    await onPages(p);
    await add.click();
    await waitFor(v,()=>!!v.puts[count-1]?.delivered,"+ Page answer "+count);
    await boardReady(p);
    requests(v,"east",[503,200,422,422,200].slice(0,count));
    if (count<5) storage(v,"East");
  }
  const expected = [...eastExtra,[]];
  finalPlan(v,expected,2);
  same(await drawn(p,"East"),expected,"two refusals keep Extra and the final page");
  same(await drawn(p,"West"),westStart,"West drawn");
}

async function visiblyDisabled(control: Locator, label: string) {
  const disabled = await control.isDisabled();
  const opacity = await control.evaluate((e:any) => Number(e.ownerDocument.defaultView.getComputedStyle(e).opacity));
  check(disabled && opacity>0 && opacity<1,label+" is disabled and dimmed",{disabled,opacity});
}

async function lockedDuringRead({p,width}: Visit) {
  const card = eastCard(p,"Details"), chip = visible(card,".lg-sc-name");
  if (width===390) await chip.tap();
  else await chip.hover();
  await visiblyDisabled(visible(card,"[data-add-section]"),"Add section during the read");
  await visiblyDisabled(visible(card,"[data-page-kebab]"),"Move or delete page");
  await visiblyDisabled(visible(card,"[data-chip-kebab]"),"Move or remove section");
  await visiblyDisabled(visible(col(p,"West"),"[data-add-page]"),"Add page in another funnel");
  await visiblyDisabled(visible(col(p,"East"),"[data-funnel-name]"),"Rename");
}

async function rightPage(v: Visit, status: 200|500) {
  const {p,cover} = v, editor = new URL(cover.url);
  let reading = false, delivered = false;
  await p.route(u=>u.origin===editor.origin && u.pathname===editor.pathname,async route => {
    const req = route.request();
    if (req.method()!=="GET" || req.isNavigationRequest() || !v.puts[0]?.status || reading)
      return route.fallback();
    // Take the snapshot now, before the operator tries the next placement.
    const url = new URL(req.url());
    const response = await v.s.ask(url.pathname+url.search,{method:"GET",headers:req.headers()});
    const body = Buffer.from(await response.arrayBuffer());
    reading = true;
    await v.held;
    if (status===500) await route.fulfill({status,body:serverWords});
    else await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body});
    delivered = status===500 || response.status===200;
  });
  const family = eastCard(p,"Family budget"), number = visible(family,".lg-page-num");
  if (v.width===390) await number.tap();
  else await number.hover();
  await visible(family,"[data-page-kebab]").click();
  await p.getByText("Move up",{exact:true}).filter({visible:true}).click();
  await waitFor(v,()=>reading,"board read after moving Family budget");
  requests(v,"east",[200]);
  finalPlan(v,[["Family budget"],["Details"]],1);
  await onPages(p);
  await lockedDuringRead(v);
  v.release();
  await waitFor(v,()=>delivered,"board read answered "+status);
  await boardReady(p);
  await extra(v);
  await waitFor(v,()=>!!v.puts[1]?.delivered,"Extra after the move");
  await boardReady(p);
  requests(v,"east",[200,200]);
  finalPlan(v,[["Family budget"],["Details","Extra"]],2);
}

async function newWhileSaving(v: Visit) {
  const {p,cover} = v;
  let sendCreation!: () => void, storedCreation = false;
  const creationHeld = new Promise<void>(resolve => { sendCreation = resolve; });
  v.s.hook.beforeReply = async write => {
    if (write.method!=="POST" || write.path.split("?")[0]!==API+"/sections") return;
    storedCreation = true;
    await creationHeld;
  };
  let answer;
  try {
    await openPicker(v);
    await visible(p,picker).getByText(/^\+\s*New section$/i).filter({visible:true}).click();
    await waitFor(v,()=>storedCreation,"creation handler finished");
    requests(v,"east",[]);
    await visible(col(p,"West"),"[data-add-page]").click();
    await waitFor(v,()=>!!v.puts.length,"West PUT held before the handler");
    requests(v,"west",[undefined]);
    storage(v,"neither");
    answer = p.waitForResponse(r=>r.request().method()==="POST" && new URL(r.url()).pathname===API+"/sections");
  } finally {
    sendCreation();
  }
  const creation = await answer;
  const created = await creation.json();
  check(creation.ok() && created.public_id,"section created before West's reply",created);
  await p.waitForTimeout(500);
  await settle(p);
  requests(v,"west",[undefined]);
  storage(v,"neither");
  same(v.read().west,v.initial.west,"section created while West is still waiting");
  v.release();
  await waitFor(v,()=>!!v.puts[0]?.delivered && !!v.puts[1]?.delivered,"West and East answered");
  await boardReady(p);
  same(v.puts.map(a=>[new URL(a.url).pathname,a.status]),[cover.west,cover.east].map(id=>[API+"/variants/"+id,200]),
    "one West and one East PUT");
  same(p.sent.filter(a=>a.method==="POST" && a.path.split("?")[0]===API+"/sections").length,1,"one creation");
  finalPlan(v,[["Details","New section"],["Family budget"]],1,1);
  same(await drawn(p,"East"),[["Details","New section"],["Family budget"]],"created section drawn after Details");
  same(await drawn(p,"West"),westAdded,"West's page drawn once");
  const placement = v.s.db.prepare(`SELECT x.public_id FROM leadgen_funnel_variant_sections vs
    JOIN leadgen_sections x ON x.id=vs.section_id WHERE vs.slot_id=?`).all(v.read().east.pages[0]!.slots[1]!.id);
  same(placement,[{public_id:created.public_id}],"the created section follows Details");
}

async function eastConfirmed(v: Visit, status: 503|422) {
  const {p,cover,puts} = v, west = col(p,"West");
  await addSection(v,"lost",false);
  const before = storage(v,"East");
  const eastPath = API+"/variants/"+cover.east, westPath = API+"/variants/"+cover.west;
  const sequence = () => puts.map(a=>[new URL(a.url).pathname,a.status]);
  const expected = [[eastPath,200],[eastPath,200],[westPath,status]];
  const identical = (index: number) => {
    const pair = puts.slice(index,index+2).map(({url,body,tag})=>({url,body,tag}));
    check(pair[0]?.body && pair[0].tag.trim() && pair[0].tag.trim()!=="*","body and If-Match",pair);
    same(pair[1],pair[0],"identical retry");
  };
  const order: string[] = [];
  p.on("response",r=>{
    if (r.request().method()==="PUT" && new URL(r.url()).pathname===eastPath) order.push("East "+r.status());
  });
  p.on("request",r=>{
    if (r.method()==="PUT" && new URL(r.url()).pathname===westPath) order.push("West PUT");
  });
  await visible(west,"[data-add-page]").click();
  await waitFor(v,()=>!!puts[2]?.delivered,"West failure after East replay");
  same(order,["East 200","West PUT"],"East confirmed before West sent");
  same(sequence(),expected,"East replay then West failure");
  identical(0);
  same(v.read(),before,"replay preserved East ids and West wrote nothing");
  if (status===503) {
    await retry(west).waitFor();
    await settle(p);
    const notice = await seen(p);
    same(notice.split(message).length-1,1,"one unconfirmed save");
    check(!notice.includes("Unexpected_response"),"plain West message",notice);
    check((await seen(west)).includes(message),"message at West",await seen(p));
    same(await retry(p).count(),1,"only West offers retry");
    same(await drawn(p,"West"),westAdded,"unconfirmed West page");
    const mark = await waitDot(p,true);
    check(mark.behind,"West still unsaved",mark);
    await retry(west).click();
    await waitFor(v,()=>!!puts[3]?.delivered,"West retry answered");
    await retry(p).waitFor({state:"hidden"});
    expected.push([westPath,200]);
    identical(2);
    await p.waitForLoadState("networkidle",{timeout:1500}).catch(()=>{});
  } else {
    await p.getByText("Not saved. Try again.",{exact:true}).filter({visible:true}).first().waitFor();
  }
  await settle(p);
  await onPages(p);
  same(sequence(),expected,"no further replay of confirmed East");
  same(v.read().east,before.east,"East unchanged through West's answer");
  const added = status===503, westPlan = added ? westAdded : westStart;
  finalPlan(v,eastExtra,1,Number(added));
  same(await drawn(p,"East"),eastExtra,"Extra still follows Details");
  same(await drawn(p,"West"),westPlan,"West after retry or refusal");
  same(await retry(p).count(),0,"no pending retry");
  same((await waitDot(p,false)).dots,[],"no pending save");
  const text = await seen(p);
  check(!text.includes(message) && !text.includes("Unexpected_response"),"plain board after West answer",text);

  // Drag by the visible grip, dropping below the last section on the target page.
  const chip = visible(eastCard(p,"Details"),"[data-sec-chip]").filter({
    has:visible(p,".lg-sc-name").filter({hasText:/^Extra$/})
  });
  await chip.hover();
  await visible(chip,"[data-chip-grip]").hover();
  const target = await eastCard(p,"Family budget").boundingBox();
  check(target,"Family budget drop target",await seen(col(p,"East")));
  await p.mouse.down();
  await p.mouse.move(target.x+target.width/2,target.y+target.height-3,{steps:16});
  await p.mouse.up();
  expected.push([eastPath,200]);
  await waitFor(v,()=>!!puts[expected.length-1]?.delivered,"East drag answered");
  await boardReady(p);
  same(sequence(),expected,"one fresh East PUT for the drag");
  const moved = [["Details"],["Family budget","Extra"]];
  finalPlan(v,moved,2,Number(added));
  same(await drawn(p,"East"),moved,"Extra follows Family budget");
  same(await drawn(p,"West"),westPlan,"West after East drag");
}

async function unansweredRead(v: Visit, withoutTimeout = false) {
  const {p,cover} = v, editor = new URL(cover.url);
  if (withoutTimeout) await p.evaluate(() => {
    Object.defineProperty((globalThis as any).AbortSignal, "timeout", { value: undefined });
  });
  let started = 0, snapshot = 0, released = false, failure = "";
  await p.route(u=>u.origin===editor.origin && u.pathname===editor.pathname,async route=>{
    const req = route.request();
    if (req.method()!=="GET" || req.isNavigationRequest() || v.puts[0]?.status!==200 || started)
      return route.fallback();
    started = performance.now();
    try {
      const url = new URL(req.url());
      const res = await v.s.ask(url.pathname+url.search,{method:"GET",headers:req.headers()});
      const body = Buffer.from(await res.arrayBuffer());
      snapshot = res.status;
      await v.held;
      await route.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body});
    } catch (e) {
      // The board may have aborted the stale request at its deadline.
      if (req.failure()?.errorText!=="net::ERR_ABORTED") failure = String(e);
    } finally { released = true; }
  });
  await visible(col(p,"East"),"[data-add-page]").click();
  await waitFor(v,()=>!!snapshot || released,"board read after East + Page");
  same(snapshot,200,"captured the pre-Extra board");
  requests(v,"east",[200]);
  finalPlan(v,[...eastStart,[]],1);
  await onPages(p);

  await lockedDuringRead(v);
  if (withoutTimeout) {
    const busy = "The board is still loading. Try again in a moment.";
    const west = col(p,"West"), east = col(p,"East");
    await visible(west,"[data-add-page]").press("Enter");
    await west.getByRole("alert").filter({hasText:busy}).waitFor();
    const name = visible(east,"[data-funnel-name]");
    await name.scrollIntoViewIfNeeded();
    const box = await name.boundingBox();
    check(box,"East name target",await seen(east));
    await p.mouse.click(box.x + box.width/2, box.y + box.height/2);
    await east.getByRole("alert").filter({hasText:busy}).waitFor();
    same(await name.getAttribute("data-editing"),null,"rename stayed closed");
    await visible(east,"[data-funnel-kebab]").click();
    const menu = visible(p,'[data-board-menu="funnel"]');
    await menu.locator('[data-menu-action="rename"]').press("Enter");
    await menu.getByRole("alert").filter({hasText:busy}).waitFor();
    await p.keyboard.press("Escape");
    await visible(p,"[data-toggle-library]").click();
    const library = visible(p,"#lg-screen-library");
    await visible(library,"[data-lib-card]").first().press("Space");
    await library.getByRole("alert").filter({hasText:busy}).waitFor();
    same(await p.getByRole("alert").filter({hasText:busy}).count(),1,"one busy explanation");
    same(await visible(p,picker).count(),0,"picker stayed closed");
    await visible(p,"[data-toggle-library]").click();
    requests(v,"east",[200]);
  }
  // Wait for the existing fallback, then press once on the redrawn card.
  await p.getByRole("alert").filter({hasText:"Board not refreshed"}).waitFor({
    timeout:Math.max(1,17000-(performance.now()-started))
  });
  same(await p.getByText("The board is still loading. Try again in a moment.",{exact:true}).count(),0,"loading line cleared");
  await openPicker(v);
  const choice = visible(p,picker).getByText("Extra",{exact:true}).filter({visible:true});
  const elapsed = performance.now()-started;
  check(elapsed<=17000 && await choice.isVisible() && await choice.isEnabled(),
    "Extra available within 17 seconds of the held read",{elapsed,board:await seen(p)});
  // The first GET deliberately remains outstanding, so networkidle cannot
  // identify the second save's in-place board replacement (refreshBoard).
  const refreshed = p.waitForResponse(response => {
    const url = new URL(response.url());
    return v.puts[1]?.status === 200 && response.request().method() === "GET" &&
      !response.request().isNavigationRequest() && url.origin === editor.origin && url.pathname === editor.pathname;
  }, { timeout: 8000 });
  await choice.click();
  await waitFor(v,()=>!!v.puts[1]?.delivered,"Extra saved before releasing the old read");
  const fresh = await refreshed;
  same(fresh.status(),200,"second board read succeeded");
  await fresh.finished();
  await visible(col(p,"East"),"[data-sec-chip]").first().waitFor({timeout:8000});
  await settle(p);
  const expected = [...eastExtra,[]];
  const verify = async () => {
    await onPages(p);
    requests(v,"east",[200,200]);
    finalPlan(v,expected,2);
    same(await drawn(p,"East"),expected,"Extra follows Details and last page stays empty");
    same(await drawn(p,"West"),westStart,"West drawn unchanged");
    same(await retry(p).count(),0,"no retry after confirmed writes");
    same((await waitDot(p,false)).dots,[],"no unsaved changes after confirmed writes");
  };
  await verify();
  const saved = v.read();
  same(released,false,"first read still held");
  v.release();
  await waitFor(v,()=>released,"late board reply attempted");
  same(failure,"","late reply delivered or cancelled by the board");
  await p.waitForLoadState("networkidle",{timeout:1500}).catch(()=>{});
  await settle(p);
  await verify();
  same(v.read(),saved,"late read preserves stored ids and versions");
}

type Screen = "screens-pages" | "screens-picker" | "top-screens";
type State = "open" | "empty" | "many" | "pending" | "lost" | "refused" | "conflict" | "saved";
const rules = ["Funnel editor","One place","Words","Controls","Look","Minimal","Phone and computer"] as const;
type Rule = typeof rules[number];
const menuItems = "button,a,[role=menuitem],[role=option]";
const headActions = [["Back",/back|quotes|‹/i],["Preview",/preview|▶/i],["Publish",/^publish$/i],["Save",/^save$/i]] as const;

async function onePlace(p: Page, screen: Screen, root: string) {
  const area = visible(p,root);
  const problems = twice(await labels(p,root));
  const unique = screen==="screens-picker" ? [menuItems] : screen==="top-screens" ? ["button,a"] :
    ["[data-add-page]","[data-funnel-name]","[data-page-card] .lg-page-num"];
  for (const selector of unique) problems.push(...twice(await visible(area, selector).allInnerTexts()));
  const perPage = await pages(area).evaluateAll((cards:any[]) => cards.map(card =>
    ["[data-sec-chip] .lg-sc-name","[data-add-section]"].map(css =>
      [...card.querySelectorAll(css)].filter(e => e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})).map(e => e.innerText))));
  for (const group of perPage.flat()) problems.push(...twice(group));
  if (await retry(area).count()>1) problems.push({rule:"One place",says:"multiple retry actions at the same funnel"});
  return problems;
}

async function specifics(v: Visit, screen: Screen, state: State, root: string): Promise<Finding[]> {
  const {p,width} = v, area = visible(p,root), out: Finding[] = [];
  const say = (rule: Rule, what: string, got: unknown) => out.push({rule, says:what+" — saw "+JSON.stringify(got)});
  const head = visible(p,header), row = [];
  for (const [name,match] of headActions) {
    const action = button(head,match);
    if (!await action.isVisible()) say("Funnel editor",name+" missing",await seen(head));
    else row.push(await action.boundingBox());
  }
  const mid = row.flatMap(b => b ? [b.y+b.height/2] : []);
  if (Math.max(...mid)-Math.min(...mid)>2) say("Phone and computer","top actions on different lines",row);
  if (screen==="top-screens") {
    const mark = await dot(p);
    if (!mark.title || (state==="lost" || state==="conflict" ? !mark.behind : state!=="pending" && mark.dots.length))
      say("Look","Cover and unsaved mark in "+state,mark);
    if (width===390 && !await visible(head,"summary").filter({hasText:/⋯|…/}).count())
      say("Funnel editor","missing phone menu",await seen(head));
    const items = await visible(p,tabsAt).evaluateAll((els:any[]) => els.map(e => {
      const s = (globalThis as any).getComputedStyle(e);
      return [s.fontSize,s.paddingTop,s.paddingLeft];
    }));
    if (items.some(([size,y,x]) => size!=="12px" || y!=="8px" || x!=="12px"))
      say("Look","12px tabs with 8 by 12 padding",items);
  } else if (screen==="screens-picker") {
    const items = (await visible(area,menuItems).allInnerTexts()).map(s => s.trim());
    if (!/^\+\s*New section$/i.test(items[0] ?? "") || JSON.stringify(items.slice(1).sort())!==JSON.stringify([...names].sort()))
      say("Minimal","New section and all matching screens",items);
  } else {
    if (state!=="pending" && !await visible(area,"[data-add-page]").count()) say("Minimal","missing + Page",await seen(area));
    if (state==="many") {
      const cards = pages(area), full = v.cover.texts[2]!;
      const entry = visible(cards.nth(1),".lg-sc-name");
      if (await cards.count()!==177 || await pages(col(p,"West")).count()!==1)
        say("Minimal","178 own pages",await cards.count());
      if (await entry.count()) {
        const name = await entry.evaluate((e:any) => ({text:e.innerText.trim(),title:e.closest("[title]")?.title,
          clipped:e.scrollWidth>e.clientWidth+1,overflow:(globalThis as any).getComputedStyle(e).textOverflow}));
        if (name.text!==full || name.clipped && (name.overflow!=="ellipsis" || name.title!==full))
          say("Phone and computer","long name and whole title",name);
      } else say("Minimal","missing long screen",await seen(cards.nth(1)));
    }
    if (state==="lost") {
      const text = await seen(p), action = retry(area);
      if (text.split(message).length!==2 || !(await seen(area)).includes(message) || await retry(p).count()!==1 || !await action.count())
        say("Words","one unconfirmed message and Try again at East",text);
      if (await action.count()===1) {
        const style = await action.evaluate((e:any) => {
          const s = (globalThis as any).getComputedStyle(e);
          return [s.backgroundColor,s.borderTopWidth,s.borderRadius,s.fontSize,s.fontWeight,s.paddingTop,s.paddingLeft];
        });
        if (style.join("|")!=="rgb(255, 255, 255)|1px|7px|11.5px|600|5px|12px")
          say("Controls","ordinary Try again button",style);
        const layout = await area.evaluate((e:any, msg) => {
          const walker = e.ownerDocument.createTreeWalker(e,4), range = e.ownerDocument.createRange();
          for (let n; (n=walker.nextNode());) {
            if (!n.data.includes(msg) || !n.parentElement.checkVisibility()) continue;
            const start = n.data.indexOf(msg);
            range.setStart(n,start); range.setEnd(n,start+msg.length);
            const rect = range.getBoundingClientRect(), s = (globalThis as any).getComputedStyle(n.parentElement);
            const extra = Math.max(0, (parseFloat(s.lineHeight)-rect.height)/2) || 0;
            return {lines:[...range.getClientRects()].map(r => r.toJSON()),
              box:{right:rect.right,top:rect.top-extra,bottom:rect.bottom+extra},color:s.color};
          }
        },message);
        const b = await action.boundingBox(), t = layout?.box;
        if (layout?.color!=="rgb(192, 57, 43)") say("Look","red unconfirmed message",layout);
        if (!layout || !t || layout.lines.length!==1 || !b || !(b.y>=t.bottom+2.5 && b.y<=t.bottom+16.5 ||
            b.x>=t.right+2.5 && b.x<=t.right+16.5 && b.y<t.bottom && b.y+b.height>t.top))
          say("Phone and computer","one red line with retry beside or below",{layout,b});
      }
    }
    if (state==="refused" || state==="conflict") {
      const text = await seen(p), expected = state==="refused" ? "Not saved. Try again." : conflict;
      if (!text.includes(expected) || text.includes("Unexpected_response")) say("Words","plain refusal "+expected,text);
      if (state==="conflict" && ![409,412].includes(v.puts[0]?.status ?? 0))
        say("Words","no conflict from the stale write",v.puts);
    }
  }
  return out;
}
const faults = {
  Words:["a four word label","<label>Four words on label</label>"],
  Look:["pink text","<div style='color:rgb(255, 0, 175)!important'>Wrong ink</div>"],
  Controls:["a range slider","<input type='range'>"],
  Minimal:["an action below the window","<div style='position:fixed!important;top:110vh!important'>Hidden action</div>"],
  "Phone and computer":["cut off words","<div style='width:8px!important;white-space:nowrap!important;overflow:hidden!important;text-overflow:clip!important'>Clipped words</div>"],
} as const;
// Exercise the placement-specific measurements too. Keep the handle even when
// the fault makes the control disappear from a visible-only locator.
async function breakRetry(v: Visit, screen: Screen, root: string, rule: Rule, where: string) {
  const name = screen==="top-screens";
  const fault = name && rule==="Look" ? {what:"blue unsaved dot",css:{"background-color":"blue"}} :
    !name && rule==="Controls" ? {what:"filled retry",css:{"background-color":"#1B3A5C"}} :
    !name && rule==="Words" ? {what:"missing retry",css:{display:"none"}} :
    !name && rule==="Phone and computer" ? {what:"retry far below message",css:{position:"relative",top:"120px"}} :
    null;
  if (!fault) return;
  const target = name ? visible(v.p,header+" .studio-unsaved") : retry(visible(v.p,root));
  if (await target.count()!==1) return; // absent on the old board, already a finding
  const handle = await target.elementHandle();
  check(handle,where+" missing target",fault);
  const old = await handle.getAttribute("style");
  const prior = await specifics(v,screen,"lost",root);
  try {
    await handle.evaluate((e:any,css) => {
      e.style.setProperty("transition","none","important");
      for (const [k,value] of Object.entries(css)) e.style.setProperty(k,value,"important");
    },fault.css);
    await settle(v.p);
    const red = (await specifics(v,screen,"lost",root)).find(f=>f.rule===rule && !prior.some(x=>x.says===f.says));
    check(red,where+" missed "+fault.what,prior);
    noteBreak(rule,where+" "+fault.what,red.says);
  } finally {
    await handle.evaluate((e:any,s) => s===null ? e.removeAttribute("style") : e.setAttribute("style",s),old);
    await settle(v.p);
  }
}
async function prove(v: Visit, region: Region, screen: Screen, rule: Rule, where: string) {
  const {p} = v;
  if (rule==="One place") {
    const prior = await onePlace(p,screen,region.root);
    const area = visible(p,region.root);
    const target = screen==="screens-picker" ? visible(area,menuItems).first() :
      screen==="top-screens" ? button(area,/^save$/i) : visible(area,"[data-page-card] .lg-page-num").first();
    const handle = await target.elementHandle();
    check(handle, where+" missing control to duplicate", await seen(area));
    await handle.evaluate((e:any) => {
      const copy = e.cloneNode(true);
      copy.dataset.t139Copy = "yes";
      copy.style.setProperty("display","inline-block","important");
      e.after(copy);
    });
    try {
      const red = (await onePlace(p,screen,region.root)).find(x => !prior.some(y => y.says===x.says));
      check(red,where+" failed to detect duplicate",await seen(area));
      noteBreak(rule,where+" duplicated "+await handle.innerText(),red.says);
    } finally { await p.evaluate('document.querySelector("[data-t139-copy]").remove()'); }
    return;
  }
  if (rule==="Funnel editor") {
    const put = `{ const t=[...document.querySelectorAll(${JSON.stringify(tabsAt)})].find(e=>e.checkVisibility());
      t.dataset.t139Old=t.style.cssText; t.style.setProperty("display","none","important"); }`;
    const undo = `{ const t=document.querySelector("[data-t139-old]");t.style.cssText=t.dataset.t139Old;delete t.dataset.t139Old; }`;
    check(await breakIt(p,region,rule,where+" hid first tab",put,undo),where+" missed missing tab",tabs);
    return;
  }
  if (rule==="Minimal" && !region.fits) {
    // A collection of 178 pages must be reachable, not simultaneously above the fold.
    const last = await pages(col(p,"East")).last().elementHandle();
    check(last,where+" missing last page",await drawn(p,"East"));
    const style = await last.getAttribute("style");
    try {
      await last.evaluate((e:any) => e.style.setProperty("display","none","important"));
      const red = (await specifics(v,screen,"many",region.root)).find(f=>f.rule===rule && f.says.includes("178 own pages"));
      check(red,where+" missed a hidden page",await drawn(p,"East"));
      noteBreak(rule,where+" hid the last East page",red.says);
    } finally {
      await last.evaluate((e:any,s) => s===null ? e.removeAttribute("style") : e.setAttribute("style",s),style);
    }
    return;
  }
  const [what,html] = faults[rule];
  const put = `{ const x=document.createElement("div"); x.id="t139-fault"; x.innerHTML=${JSON.stringify(html)};
    x.style.setProperty("display","block","important"); document.querySelector(${JSON.stringify(region.root)}).append(x); }`;
  check(await breakIt(p,region,rule,where+" "+what,put,'document.querySelector("#t139-fault").remove()'),where+" missed "+what,html);
}

// A placement saves immediately. There is no text field, separate client validation,
// or explicit "Saved." step here. Pending and lost are the editable board's dirty
// states. The empty case is the newly created page. The picker itself never saves.
async function prepare(v: Visit, state: State, screen: Screen) {
  const {p} = v;
  if (screen==="screens-picker") await openPicker(v);
  if (state==="pending" || state==="empty") {
    await visible(col(p,"West"),"[data-add-page]").click();
    await waitFor(v,()=>!!v.puts[0]?.status,"West handler");
    if (state==="empty") {
      v.release();
      await waitFor(v,()=>!!v.puts[0]?.delivered,"empty page delivered");
      await boardReady(p);
    }
  }
  if (state==="conflict") {
    // Another operator adds a page to the same version after the board opened.
    const {ids,east} = v.cover;
    await v.s.send("PUT","/variants/"+east,{pages:[1,2].map(i=>({slots:[{kind:"fixed", section_id:ids[i]}]})).concat({slots:[]})});
  }
  if (["refused","conflict","lost","saved"].includes(state)) {
    await extra(v);
    await waitFor(v,()=>!!v.puts[0]?.status,"East handler");
    // On the unrepaired editor the action can be entirely absent. Capture that
    // state too so the named checks, rather than suite setup, report the failure.
    const action = retry(col(p,"East"));
    if (state==="saved" || state==="lost") await action.waitFor({timeout:2000}).catch(()=>{});
    else await p.getByText(state==="conflict" ? conflict : "Not saved. Try again.").first().waitFor({timeout:2000}).catch(()=>{});
    if (state==="saved" && await action.isVisible()) {
      await action.click();
      await waitFor(v,()=>!!v.puts[1]?.status,"retry reply");
      await action.waitFor({state:"hidden"}).catch(()=>{});
      await boardReady(p);
    }
  }
  await settle(p);
  const focus = screen==="screens-picker" ? visible(p,picker) : screen==="top-screens" ? visible(p,header) :
    col(p,state==="empty" || state==="pending" ? "West":"East");
  if (screen==="screens-pages") await focus.evaluate((e:any) => e.scrollIntoView({block:"start",inline:"nearest"}));
  else if (screen==="top-screens") await p.evaluate("scrollTo(0,0)");
  await focus.evaluate((e:any) => e.setAttribute("data-t139-region",""));
  await settle(p);
}
function design(width: number, screen: Screen, state: State) {
  const suffix = state==="open" ? "" : "-"+state;
  const title = screen+suffix, where = title+" "+width;
  describe(title, () => {
    let v: Visit;
    let findings: Finding[] = [];
    const region: Region = {root:"[data-t139-region]",tabs,tabsAt,fits:screen!=="screens-pages" || state!=="many",
      content:".lg-sc-name"};
    beforeAll(async () => {
      const mode = state==="saved" ? "lost" : state==="refused" || state==="conflict" || state==="lost" ? state : "hold";
      v = await visit(width,mode,state==="many");
      await prepare(v,state,screen);
      const {p} = v;
      await onPages(p);
      if (state!=="pending") {
        const mark = await waitDot(p,state==="lost" || state==="conflict");
        if (state==="lost" || state==="conflict" ? !mark.behind : mark.dots.length)
          findings.push({rule:"Look",says:"unsaved dot before picture in "+state+" — saw "+JSON.stringify(mark)});
      }
      await picture(p,title).catch(e => findings.push({rule:"Look",says:String(e)}));
      findings.push(...await judge(p,region), ...await onePlace(p,screen,region.root), ...await specifics(v,screen,state,region.root));
      if (screen==="top-screens") findings.push(...await judge(p,{root:".lg-qtabs",fits:true}));
      if (state==="saved") {
        if (v.puts.length!==2 || v.puts[1]?.status!==200 || await retry(p).count() ||
            JSON.stringify(await drawn(p,"East"))!==JSON.stringify(eastExtra))
          findings.push({rule:"Words",says:"retry not resolved "+JSON.stringify({puts:v.puts,text:await seen(p)})});
      }
    },30000);
    afterAll(async () => { await v?.close(); });
    for (const rule of rules) it("Design "+rule+" "+where, async () => {
      await prove(v,region,screen,rule,where);
      const red = findings.filter(f => f.rule===rule || f.rule==="Clear");
      check(!red.length,rule+" "+where,red);
      if (state==="lost") await breakRetry(v,screen,region.root,rule,where);
    },15000);
  });
}
for (const width of [390,1280]) describe(width+"px", () => {
  function row(name: string, mode: Reply, run: (v: Visit) => Promise<void>) {
    it("T139.1 row "+name, async () => {
      const v = await visit(width,mode);
      try {
        storage(v,"neither");
        await run(v);
        await onPages(v.p);
      } catch (e) {
        throw new Error(String(e)+" — "+JSON.stringify({puts:v.puts,initial:v.initial,stored:v.read(),
          board:await seen(v.p).catch(String),dialogs:v.p.asked,errors:v.p.said}));
      } finally { await v.close(); }
    },40000);
  }
  row("1 press + Page twice during a three-second answer","hold",secondPage);
  for (const mode of ["lost","late","broken","empty","{}"] as const)
    row("2 Extra, "+mode+" answer",mode,v => addSection(v,mode,false));
  for (const mode of ["lost","503","offline"] as const)
    row("3 retry after "+mode,mode,v => addSection(v,mode,true));
  row("5 top Save and Back after a lost answer","lost",topSaveAndBack);
  if (width===1280)
    row("6 two refused page additions keep the stored Extra","refusePages",keepStored);
  for (const status of [200,500] as const)
    row("7 target Details across a delayed board read, "+status,"move",v=>rightPage(v,status));
  if (width===1280) {
    row("8 new section on East while West saves","holdWrite",newWhileSaving);
    for (const status of [503,422] as const)
      row("9 East confirmed before West "+status+", then drag Extra",status===503 ? "west503" : "west422",
        v=>eastConfirmed(v,status));
  }
  row("10 unanswered board read after + Page on East","move",unansweredRead);
  row("11 dimmed presses without AbortSignal.timeout","move",v=>unansweredRead(v,true));
  row("12 unanswered shared New section releases the open picker","move",async v => {
    const {p} = v, bodies: string[] = [];
    const shared = visible(p,"[data-shared-col]");
    const add = shared.locator("[data-add-shared-section]");
    const create = visible(p,picker).getByText(/^\+\s*New section$/i);
    // The card's own actions show when a person points at it (on a phone: taps it).
    const press = async () => {
      const spot = visible(p,"[data-shared-page-card] .lg-page-num").first();
      if (p.viewportSize()!.width === 390) await spot.tap(); else await spot.hover();
      await add.click();
    };
    await p.route("**/api/admin/leadgen/sections", async route => {
      if (route.request().method() !== "POST") return route.fallback();
      bodies.push(route.request().postData()!);
      if (bodies.length > 1) return route.fallback();
      await v.held;
      await route.abort().catch(() => {});
    });
    await press();
    const sent = p.waitForRequest(r => r.method() === "POST" && new URL(r.url()).pathname === API + "/sections");
    await create.click();
    await sent;
    await press();
    same(await create.getAttribute("aria-disabled"), "true", "only creation waits");
    same(await visible(p,picker).getByText("Extra",{exact:true}).isEnabled(),true,"existing section available");
    await shared.getByRole("alert").filter({hasText:message}).waitFor({timeout:17000});
    same(await add.getAttribute("aria-busy"),null,"shared creation finished");
    same(await create.getAttribute("aria-disabled"),null,"picker available again");
    await create.click();
    await shared.locator("[data-sec-chip]").filter({hasText:"New section"}).waitFor({timeout:8000});
    same(bodies.length,2,"one retry");
    check(JSON.parse(bodies[0]!).public_id && bodies[0] === bodies[1],"retry keeps the same section",bodies);
  });
  for (const screen of ["screens-pages","top-screens"] as const)
    for (const state of ["open","empty","many","pending","lost","refused","conflict","saved"] as const)
      design(width,screen,state);
  design(width,"screens-picker","open");
});
