import { describe, it } from "vitest";
import { API } from "./helpers/t02-nothing-lost";
import { EDITOR, next, openStage, words, type Page } from "./helpers/t39-stage";
import { EYES, WINTER, js, until } from "./helpers/dyn-t128-page";
import { LINE, check, requests, withEvidence } from "./helpers/dyn-t228";
import { answers, settle, writes } from "./helpers/dyn-t255-pieces";

const trial = { timeout: 110_000 };
const UNSURE = "Save not confirmed. Try again.";
const board = '[data-insp-entry="fn-board"]';
const sections = ["Welcome", "Details", "Family budget", "Finish"];
const visible = (p: Page, css: string) => p.locator(css).filter({visible:true});

// East is the default and has two pages, West has one, one routing rule stands beside them.
async function stage(width: number) {
  const s = await openStage({runtimeAssets:true, seedOffers:false, hasTouch:width===390, usVisitor:true});
  const close = async () => { try { await s.close(); } finally { s.db.close(); } };
  try {
    const ids: Record<string,string> = {};
    for (const [i, name] of sections.entries())
      ids[name] = await s.section(name, [words(name,i+1), next(i+1)], {activity:"Insurance", vertical:"Home"});
    const q = await s.send("POST", "/quotes", {quote_name:"Cover", funnel_name:"East", status:"draft", activity:"Insurance", verticals:["Home"]});
    const base = "/quotes/" + q.public_id, path = base + "/shared-page";
    if (!(await s.send("GET", path)).shared_page) await s.send("POST", path, {});
    await s.send("PUT", path, {slots:[{kind:"fixed", section_id:ids.Welcome}]});
    await s.pages(q.funnels[0].variants[0].public_id, [ids.Details!, ids["Family budget"]!]);
    const made = await s.send("POST", base + "/funnels", {funnel_name:"West"});
    await s.pages(made.variants[0].public_id, [ids.Finish!]);
    await s.send("POST", base + "/routing-rules", {rule_name:WINTER, priority:1, feed_name:"winter",
      conditions_json:{groups:[{field:"utm_source", op:"eq", value:"facebook"}]}});
    const east = String(q.funnels[0].public_id), west = String(made.public_id);
    const p = await s.open(width, width===390 ? 844 : 900);
    await p.addInitScript(EYES);
    p.setDefaultTimeout(5000);
    p.setDefaultNavigationTimeout(12000);
    // T228's counter, hearing only this funnel's PATCH: no read, no other write.
    const patches = (id: string) => requests({
      on: (what: "request", hear: (x: unknown) => void) => p.on(what, (x: any) => {
        const r = (what as string) === "request" ? x : x.request();
        if (r.method() === "PATCH" && new URL(r.url()).pathname === API + "/funnels/" + id) hear(x);
      }), waitForTimeout: (ms: number) => p.waitForTimeout(ms) } as unknown as Page);
    const load = async () => {
      if (p.url() === "about:blank") await p.goto(EDITOR + "/admin/leadgen" + base + "/edit");
      else await p.reload();
      const tab = visible(p, board + " [data-insp-tab-btn]").filter({hasText:/^\s*Funnel\s*$/});
      await tab.waitFor({timeout:10000});
      await tab.click();
      await visible(p, board + " [data-funnel-col]").first().waitFor({timeout:10000});
      await p.getByText(WINTER, {exact:false}).filter({visible:true}).first().waitFor();
      await settle(p);
    };
    const row = (id: string) => s.db.prepare("SELECT * FROM leadgen_funnels WHERE public_id = ?").get(id) as Record<string,unknown>;
    const there = () => s.send("PATCH", "/funnels/" + west, {funnel_name:"Snow"});
    return { s, p, width, east, west, here:patches(west), hereEast:patches(east), row, there, load, close };
  } catch (e) { await close(); throw e; }
}
type Visit = Awaited<ReturnType<typeof stage>>;

// What stands on the board now. A column is found by its funnel's id, never by its name.
interface Column { place:number[]; words:string; cards:[number[],string][] }
interface Look { lines:number; unsure:number; inWest:boolean; between:boolean; red:string[]; west:Column; east:Column;
  shown:{west:string;east:string}; open:{west:boolean;east:boolean}; box:unknown }
const eyes = (v: Pick<Visit,"east"|"west">) => `
  const t=T128, root=document.querySelector('${board}'), LINE=${JSON.stringify(LINE)}, UNSURE=${JSON.stringify(UNSURE)};
  const col=id=>{const hit=t.q("[data-funnel-col]").filter(c=>c.outerHTML.includes(id));
    if(hit.length!==1) throw new Error("one column of "+id+", saw "+hit.length);return hit[0]};
  const W=col("${v.west}"), E=col("${v.east}");
  const nameOf=c=>{const a=document.activeElement, open=c.contains(a) && (a.isContentEditable || a.matches("input,textarea"));
    const e=open?a:c.querySelector("[data-funnel-name]")||c.querySelector("input");
    return {e,open,shown:e?(e.value??e.textContent).trim():""}};
  // Places count from the board's corner, whatever is scrolled.
  const at=e=>{const b=t.box(e),r=t.box(root);let x=b.left-r.left,y=b.top-r.top;
    for(let p=e.parentElement;p;p=p.parentElement){x+=p.scrollLeft;y+=p.scrollTop;if(p===root)break}
    return [x,y,b.width,b.height].map(Math.round)};
  const said=e=>e.innerText.replace(/\\s+/g," ").trim();
  const column=c=>({place:at(c),words:said(c),cards:t.q("[data-page-card]",c).map(k=>[at(k),said(k)])});
  const between=e=>{const n=nameOf(W).e,head=n&&(n.closest(".lg-col-title-row")||n),card=t.q("[data-page-card]",W)[0];
    return !!head && !!card && W.contains(e) && t.box(e).top>=t.box(head).bottom-1 && t.box(e).bottom<=t.box(card).top+1};
`;
const look = (v: Visit) => js<Look>(v.p, `(() => { ${eyes(v)}
  const all=document.body.innerText.replace(/\\s+/g," "), hits=[...t.at(LINE),...t.at(UNSURE)], w=nameOf(W), e=nameOf(E);
  return {lines:all.split(LINE).length-1, unsure:all.split(UNSURE).length-1,
    inWest:hits.length>0 && hits.every(h=>W.contains(h)), between:hits.length>0 && hits.every(between),
    red:t.q("body *").filter(x=>!x.closest("option,script,style") && t.own(x) && t.rgb(getComputedStyle(x).color)==="#c0392b").map(t.own),
    west:column(W), east:column(E), shown:{west:w.shown,east:e.shown}, open:{west:w.open,east:e.open}, box:hits.map(at)};
})()`);
// On a computer the columns of a row are stretched to one height: there only the height may grow.
function same(a: Column, b: Column, stretch: boolean) {
  const near = (x: number[], y: number[], n: number) => x.slice(0,n).every((k,i) => Math.abs(k-y[i]!) <= 1);
  return a.words === b.words && near(a.place,b.place,3) && (stretch ? b.place[3]! >= a.place[3]!-1 : near(a.place,b.place,4)) &&
    a.cards.length === b.cards.length && a.cards.every(([at,text],i) => text === b.cards[i]![1] && near(at,b.cards[i]![0],4));
}
interface Want { shown:string; stored:string; line?:string; before:Look; westRow?:string; eastRow:string; east?:"open"|"any" }
async function problems(v: Visit, want: Want) {
  const saw = await look(v), out: string[] = [], line = want.line, count = line === UNSURE ? saw.unsure : saw.lines;
  if (line) {
    if (count !== 1) out.push(`the line stands ${count} times, not once`);
    else if (!saw.inWest) out.push("the line isn't in West's column");
    else if (!saw.between) out.push("the line isn't between West's head and its pages");
  } else if (saw.lines || saw.unsure) out.push("a refusal line stands there");
  if (saw.lines + saw.unsure > (line ? count : 0)) out.push("the other refusal line stands there too");
  const red = saw.red.filter(x => x !== line && !want.before.red.includes(x));
  if (red.length) out.push("other red words: " + red.join(" | "));
  if (saw.shown.west !== want.shown) out.push(`West's column shows ${saw.shown.west}, not ${want.shown}`);
  if (want.east === undefined && !same(want.before.east,saw.east,v.width===1280)) out.push("East's column changed");
  const west = v.row(v.west), east = v.row(v.east);
  if (west.funnel_name !== want.stored) out.push(`the store says ${west.funnel_name}, not ${want.stored}`);
  else if (want.westRow && JSON.stringify(west) !== want.westRow) out.push("West's stored row changed");
  if (JSON.stringify(east) !== want.eastRow) out.push("East's stored row changed");
  return {out, saw};
}
async function stand(v: Visit, what: string, want: Want) {
  await until(v.p, () => problems(v,want), x => !x.out.length, 2500);
  await v.p.waitForTimeout(400);
  const {out,saw} = await problems(v,want);
  check(!out.length, what + ": " + out.join("; "), saw);
}

// The hands: click a name, type over it, Enter, Escape or the grey ground.
async function openName(v: Visit, who: "west"|"east") {
  await js(v.p, `(() => { ${eyes(v)}
    document.querySelectorAll("[data-t255-name]").forEach(e=>e.removeAttribute("data-t255-name"));
    nameOf(${who==="west"?"W":"E"}).e.setAttribute("data-t255-name","");
  })()`);
  await v.p.locator("[data-t255-name]").click();
  const saw = await until(v.p, () => look(v), l => l.open[who], 2000);
  check(saw.open[who], who + "'s name opens on a click", saw);
}
async function typeOver(v: Visit, who: "west"|"east", text: string) {
  await openName(v,who);
  await v.p.keyboard.press("ControlOrMeta+A");
  await v.p.keyboard.type(text);
  const saw = await look(v);
  check(saw.shown[who] === text, who + "'s open name reads " + text, saw.shown);
}
async function ground(v: Visit) {
  const at = await js<{x:number;y:number}|null>(v.p, `(() => { const t=T128, root=document.querySelector('${board}');
    const grey=(x,y)=>{const hit=document.elementFromPoint(x,y);
      if(!hit || !root.contains(hit) || t.own(hit) || hit.closest("[data-funnel-col],[data-shared-col],.lg-board-right,button,a,input,select,textarea,label,summary,[role=button],[role=menu],[role=tab],[draggable=true],[contenteditable]")) return false;
      let e=hit;while(e && !t.rgb(getComputedStyle(e).backgroundColor)) e=e.parentElement;
      const c=e?getComputedStyle(e).backgroundColor.match(/[\\d.]+/g).map(Number).slice(0,3):[255,255,255];
      return Math.min(...c)>=200 && Math.min(...c)<255 && Math.max(...c)-Math.min(...c)<=14};
    for(let y=6;y<innerHeight-6;y+=5) for(let x=6;x<innerWidth-6;x+=5)
      if([[0,0],[4,0],[-4,0],[0,4],[0,-4]].every(([a,b])=>grey(x+a,y+b))) return {x,y};
    return null;
  })()`);
  check(at, "grey ground of the board in sight", await v.p.evaluate("[scrollY,innerWidth,innerHeight]"));
  await v.p.mouse.click(at.x,at.y);
}
type End = "Enter"|"ground";
async function rename(v: Visit, text: string, end: End = "Enter") {
  await typeOver(v,"west",text);
  if (end === "Enter") await v.p.keyboard.press("Enter"); else await ground(v);
}

type Timing = "FIRST"|"MEANWHILE";
// Up to the first refusal: there has stored Snow, here is told.
async function firstRefusal(v: Visit, end: End, timing: Timing, name = "Autumn") {
  const {s,here} = v;
  await v.load();
  const before = await look(v), eastRow = JSON.stringify(v.row(v.east));
  check(before.shown.west === "West" && before.shown.east === "East" && !before.lines, "the board as opened", before);
  let westRow = "", failure: unknown;
  const there = async () => {
    await v.there();
    check(v.row(v.west).funnel_name === "Snow", "there stored Snow", v.row(v.west));
    westRow = JSON.stringify(v.row(v.west));
  };
  if (timing === "FIRST") await there();
  else {
    const trace: string[] = [];
    s.hook.gate = async ({method,path,sql}) => {
      if (method !== "PATCH" || !path.includes("/funnels/" + v.west)) return;
      trace.push(sql);
      if (!/^\s*UPDATE\b/i.test(sql)) return;
      s.hook.gate = null; // the stage's own send must run to completion before this statement
      try { await there(); } catch (e) { failure = e; throw e; }
    };
    try { await here.send(() => rename(v,name,end), true); }
    finally {
      s.hook.gate = null;
      if (failure) throw failure;
      check(westRow, "MEANWHILE did not intercept here", trace);
    }
  }
  if (timing === "FIRST") await here.send(() => rename(v,name,end), true);
  const want: Want = {shown:name, stored:"Snow", line:LINE, before, westRow, eastRow};
  await stand(v,"first refusal",want);
  here.quiet();
  return want;
}
async function race(v: Visit, end: End, timing: Timing) {
  const {p,here} = v, want = await firstRefusal(v,end,timing), {before,eastRow} = want;
  await openName(v,"west");
  await ground(v);
  await p.waitForTimeout(500);
  here.quiet();
  await stand(v,"name clicked, then the grey ground",want);
  await here.send(async () => { await openName(v,"west"); await p.keyboard.press("Enter"); }, true);
  await stand(v,"name clicked, then Enter",want);
  await openName(v,"west");
  await p.keyboard.press("Escape");
  await p.waitForTimeout(500);
  here.quiet();
  await stand(v,"name clicked, then Escape",{...want, shown:"West", line:undefined});
  const after = await look(v);
  check(same(before.west,after.west,false) && !after.open.west, "West as opened after Escape", {before:before.west,after:after.west});
  here.resume();
  await v.load();
  await stand(v,"after the reload",{...want, shown:"Snow", line:undefined});
  await here.send(() => rename(v,"Autumn",end));
  await stand(v,"renamed after the reload",{shown:"Autumn", stored:"Autumn", before, eastRow});
  const other = writes(p).filter(w => w.method !== "PATCH" || !w.path.includes("/funnels/" + v.west));
  check(!other.length, "no other write was sent", other);
}
const run = async (width: number, name: string, body: (v: Visit) => Promise<void>) => {
  const v = await stage(width);
  try { await withEvidence(v.p, "name-" + name, () => body(v)); } finally { await v.close(); }
};
const mine = (v: Visit) => (method: string, path: string) => method === "PATCH" && path === API + "/funnels/" + v.west;

// Each fault is planted in the refused state, seen by the reader of row 1, taken out, and the page reads as before.
async function planted(v: Visit) {
  const {p,s,here} = v, want = await firstRefusal(v,"Enter","FIRST");
  const plant = async (what: string, message: RegExp, put: () => unknown, undo: () => unknown) => {
    const before = JSON.stringify((await problems(v,want)).saw);
    await put();
    try {
      const got = (await problems(v,want)).out;
      check(got.some(x => message.test(x)), "planted " + what + " wasn't seen", got);
    } finally { await undo(); }
    const now = await problems(v,want);
    check(!now.out.length && JSON.stringify(now.saw) === before, "the page reads as before after " + what, now);
  };
  await plant("Snow overwritten", /the store says Autumn/,
    () => { s.db.exec("SAVEPOINT t255"); s.db.prepare("UPDATE leadgen_funnels SET funnel_name = 'Autumn' WHERE public_id = ?").run(v.west); },
    () => s.db.exec("ROLLBACK TO t255; RELEASE t255"));
  const page = (code: string) => () => js(p, `(() => { ${eyes(v)} const line=t.at(LINE)[0]; ${code} })()`);
  const undo = () => js(p, "window.__t255undo()");
  await plant("LINE twice", /stands 2 times/, page(`const c=line.cloneNode(true);line.after(c);window.__t255undo=()=>c.remove();`), undo);
  await plant("LINE in East's column", /isn't in West's column/, page(`const home=document.createComment("t255");line.before(home);
    t.q("[data-page-card]",E)[0].before(line);window.__t255undo=()=>home.replaceWith(line);`), undo);
  await plant("the name put back", /shows West, not Autumn/, page(`const n=nameOf(W).e, box="value" in n, old=box?n.value:n.textContent;
    const set=x=>{if(box)n.value=x;else n.textContent=x};set("West");window.__t255undo=()=>set(old);`), undo);
  // Last: the counter keeps what it has heard.
  const url = "**" + API + "/funnels/" + v.west;
  await p.route(url, r => r.fulfill({status:412, json:{}}));
  await openName(v,"west");
  await ground(v);
  await p.evaluate(`fetch(${JSON.stringify(API + "/funnels/" + v.west)},{method:"PATCH",body:"{}"}).then(r=>r.status)`);
  let heard = "";
  try { here.quiet(); } catch (e) { heard = String(e); }
  check(/request after 412/.test(heard), "planted second request on the grey ground wasn't seen", heard);
}

for (const width of [390,1280]) describe(width + "px", () => {
  const at = "T255.1 row ";
  for (const [label,end] of [["(a)","Enter"],["(b)","ground"]] as const) for (const timing of ["FIRST","MEANWHILE"] as const)
    it(`${at}1 ${width} ${label} ${timing}: ${end === "Enter" ? "Enter" : "the grey ground"} over Snow`, trial,
      () => run(width, label[1] + "-" + timing, v => race(v,end,timing)));
  it(`${at}1 ${width} planted faults`, trial, () => run(width, "planted", planted));

  it(`${at}2 ${width} (c) Autumn then Winter in one window`, trial, () => run(width, "c", async v => {
    await v.load();
    const before = await look(v), eastRow = JSON.stringify(v.row(v.east));
    for (const name of ["Autumn","Winter"]) {
      await v.here.send(() => rename(v,name));
      await stand(v,name + " stored here",{shown:name, stored:name, before, eastRow});
    }
  }));
  it(`${at}2 ${width} (c) fresh: Autumn here, Snow there, Winter here`, trial, () => run(width, "c-snow", async v => {
    await v.load();
    const before = await look(v), eastRow = JSON.stringify(v.row(v.east));
    await v.here.send(() => rename(v,"Autumn"));
    await stand(v,"Autumn stored here",{shown:"Autumn", stored:"Autumn", before, eastRow});
    await v.there();
    const westRow = JSON.stringify(v.row(v.west));
    await v.here.send(() => rename(v,"Winter"), true);
    await stand(v,"Winter refused",{shown:"Winter", stored:"Snow", line:LINE, before, westRow, eastRow});
    v.here.quiet();
  }));
  it(`${at}2 ${width} (d) the answer is lost, then Winter`, trial, () => run(width, "d", async v => {
    const a = await answers(v.s,v.p,mine(v));
    await v.load();
    const before = await look(v), eastRow = JSON.stringify(v.row(v.east));
    a.way = "lost";
    await rename(v,"Autumn");
    await stand(v,"after the lost answer",{shown:"Autumn", stored:"Autumn", line:UNSURE, before, eastRow});
    check(a.asked.length === 1, "one request before the next press", a.asked);
    await rename(v,"Winter");
    await until(v.p, () => a.asked, x => x.length >= 3 && x[2]!.status, 8000);
    await v.p.waitForTimeout(800);
    const [first,again,then] = a.asked;
    check(a.asked.length === 3 && again!.body === first!.body && again!.path === first!.path && again!.match === first!.match &&
      JSON.parse(then!.body).funnel_name === "Winter", "the identical first request, then Winter", a.asked);
    await stand(v,"Winter after the lost answer",{shown:"Winter", stored:"Winter", before, eastRow});
  }));
  for (const [end,moment] of [["Enter","before the answer"],["Escape","while the board is read again"]] as const)
    it(`${at}2 ${width} (e) East opened ${moment}, then ${end}`, trial, () => run(width, "e-" + end, async v => {
      const {p} = v, a = await answers(v.s,p,mine(v)), held: (() => void)[] = [];
      let hold = false;
      await p.route(u => u.origin === EDITOR && u.pathname.startsWith(API) && !/\/preview\b/.test(u.pathname), async route => {
        if (hold && route.request().method() === "GET") await new Promise<void>(done => held.push(done));
        await route.fallback();
      });
      await v.load();
      const before = await look(v), eastRow = JSON.stringify(v.row(v.east));
      const heard = p.waitForResponse(r => mine(v)(r.request().method(), new URL(r.url()).pathname), {timeout:20000});
      if (end === "Enter") a.way = "late"; else hold = true;
      await rename(v,"Autumn");
      if (end === "Enter") {
        await until(p, () => a.asked, x => x[0]?.status, 5000);
        await typeOver(v,"east","Spring");
        a.release();
        await heard;
      } else {
        await heard;
        await until(p, () => held, x => x.length, 3000); // a page that reads nothing again simply goes on
        await typeOver(v,"east","Spring");
        hold = false;
        held.splice(0).forEach(done => done());
      }
      await p.waitForTimeout(1200);
      await settle(p);
      const saw = await look(v);
      check(saw.open.east && saw.shown.east === "Spring", "Spring stays open as typed", saw);
      await stand(v,"West after the good answer",{shown:"Autumn", stored:"Autumn", before, eastRow, east:"open"});
      check(a.asked.length === 1 && a.asked[0]!.status === 200, "Autumn was sent once", a.asked);
      if (end === "Enter") {
        await v.hereEast.send(() => p.keyboard.press("Enter"));
        await stand(v,"East after Enter",{shown:"Autumn", stored:"Autumn", before, eastRow:JSON.stringify(v.row(v.east)), east:"any"});
        const now = await look(v);
        check(v.row(v.east).funnel_name === "Spring" && now.shown.east === "Spring", "Spring is stored and shown", [v.row(v.east).funnel_name,now.shown]);
      } else {
        await p.keyboard.press("Escape");
        await stand(v,"East as opened after Escape",{shown:"Autumn", stored:"Autumn", before, eastRow});
        await rename(v,"Winter");
        await stand(v,"Winter after Escape",{shown:"Winter", stored:"Winter", before, eastRow});
        check(a.asked.length === 2, "one request for Winter", a.asked);
      }
      const east = writes(p).filter(w => w.path.includes("/funnels/" + v.east));
      check(east.length === (end === "Enter" ? 1 : 0), "East's own requests", east);
    }));
});
