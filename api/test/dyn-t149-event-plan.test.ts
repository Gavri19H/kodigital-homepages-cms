import { afterAll, beforeAll, describe, it } from "vitest";
import { isDeepStrictEqual } from "node:util";
import type { Locator, Page } from "playwright";
import type { ConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/model";
import { EDITOR, openStage, type Tab } from "./helpers/t39-stage";
import { openPlace } from "./helpers/quote-tabs";
import { breakIt, judge, noteBreak, picture, twice, type Finding, type Region } from "./helpers/cms-design";

const visible = (parent: Page | Locator, selector: string) => parent.locator(selector).filter({visible: true});
const button = (parent: Page | Locator, text: RegExp) =>
  visible(parent, "button, [role=button], summary, a, [role=tab]").filter({hasText: text});
const plan = (p: Page) => visible(p, '.lg-qpanel[data-panel="dyn-connectors"]');
const heads = "thead th, th[scope=col], [role=columnheader]";
const momentTable = (p: Page) => visible(plan(p), "table, [role=table]").filter({
  has: visible(p, heads).filter({hasText: /^\s*Moment\b/i}),
});
const grid = (p: Page) => momentTable(p).filter({
  has: visible(p,"tbody tr > *:nth-child(2), [role=row] > [role=cell]:nth-child(2)"),
});
const event = (p: Page, name: string) => button(grid(p),new RegExp("^\\s*"+name+"\\s*$"));
const writesIn = (p: Tab) => p.sent.filter(w=>!/preview|\/plan\b|check-save|double-count|compare/.test(w.path));
const frame = (p: Page) => p.evaluate("new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))");
// The following measurement must still run on a missing mark or stuck menu,
// so it can report what was drawn and take the design picture.
async function waitForPaint(target: Locator, state: "visible"|"hidden"="visible") {
  try { await target.first().waitFor({state}); }
  catch (error) {
    if (!(error instanceof Error && error.name==="TimeoutError")) throw error;
  }
  await frame(target.page());
}
function check(ok: unknown, why: string, seen: unknown): asserts ok {
  if (!ok) throw new Error(why + " — " + JSON.stringify(seen));
}

// T140's first world. Set up through the same editor, once per width. Each
// visit below starts with a real reload, including after a failed assertion.
async function data(p: Page) {
  const tab = visible(p, '[data-insp-screen="scr-event-plan"]');
  for (let n=0; n<4 && !await tab.count(); n++) {
    await openPlace(p, "dyn-connectors");
    await tab.waitFor({timeout:600}).catch(()=>{});
  }
  await tab.waitFor();
  await p.evaluate("document.fonts.ready");
  await frame(p);
  return tab;
}
async function showGrid(p: Page, tab: Locator) {
  if (!await momentTable(p).count()) await tab.click();
  await momentTable(p).waitFor();
  await grid(p).waitFor();
  await frame(p);
}

// As in T140, read the painted label, skipping the ⋯ and menu text. Keep the
// index among all visible rows (including the header and inline editors).
async function readTable(p: Page, ...moments: string[]) {
  const table = grid(p);
  await table.waitFor();
  for (const name of ["Pine","Shop"])
    await visible(table,heads).filter({hasText:new RegExp(name,"i")}).waitFor();
  for (const name of moments)
    await visible(table,"tbody tr > :first-child, [role=row] > :first-child")
      .filter({hasText:new RegExp(name,"i")}).first().waitFor();
  return table.evaluate((table:any)=>{
    const all=(e:any,s:string):any[]=>[...e.querySelectorAll(s)].filter(el=>
      el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && el.getBoundingClientRect().width>1);
    const cells=(r:any)=>all(r,":scope > :is(th,td,[role=columnheader],[role=rowheader],[role=cell])");
    const rows=all(table,"tr,[role=row]");
    const head=rows.find(r=>r.closest("thead") || r.querySelector("[role=columnheader]")) ?? rows[0];
    const label=(e:any)=>{
      const walker=e.ownerDocument.createTreeWalker(e,4);
      for (let t;t=walker.nextNode();) {
        const owner=t.parentElement;
        if (!owner.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) || owner.getBoundingClientRect().width<=1 ||
            owner.closest("input,select,svg,[role=switch]")) continue;
        const text=t.textContent.trim();
        if (/[\p{L}\p{N}]/u.test(text) && !/^(Row|Column) (on|off)$/i.test(text)) return String(text);
      }
      return "";
    };
    const heads=cells(head).map(e=>label(e).toLowerCase());
    const moments=rows.flatMap((r,index)=>{
      const entries=cells(r);
      if (r===head || entries.length<2 || entries[0].colSpan>1) return [];
      const events=entries.slice(1).map(td=>all(td,"button,a,[role=button]")
        .filter(e=>!e.closest("[role=menu]")).map(e=>String(e.innerText).trim())
        .filter(t=>/^(Start|Red|Blue)$/.test(t)));
      const caption=label(entries[0]);
      return [{index,name:caption.toLowerCase(),caption,events}];
    });
    return {heads,rows:moments};
  });
}
type Table = Awaited<ReturnType<typeof readTable>>;
function rowAt(table: Table, name: string) {
  const rows=table.rows.filter(r=>r.name===name.toLowerCase());
  check(rows.length===1,"Expected one moment "+name,table);
  return rows[0]!;
}
function columnAt(table: Table, name: string) {
  const i=table.heads.indexOf(name.toLowerCase());
  check(i>0 && i===table.heads.lastIndexOf(name.toLowerCase()),"Expected one column "+name,table);
  return i;
}
const crossing = (p: Page, row: Table["rows"][number], col: number) =>
  visible(grid(p),"tr,[role=row]").nth(row.index)
    .locator(":scope > :is(th,td,[role=cell],[role=rowheader])").filter({visible:true}).nth(col);

async function saveSetup(p: Tab, start: number) {
  await frame(p);
  check(writesIn(p).length===start,"Done or Save cell wrote before Save",writesIn(p));
  const [res] = await Promise.all([
    p.waitForResponse(r => r.request().method()==="PUT" && /\/dyn\/l11\/quotes\/[^/]+\/connectors$/.test(new URL(r.url()).pathname),{timeout:10_000}),
    visible(p,"[data-l11-save]").click(),
  ]);
  check(res.ok(),"Spring setup Save failed", [res.status(),await res.text()]);
  await visible(p,"[data-l11-status]").filter({hasText:/^\s*Saved\.?\s*$/i}).waitFor();
  await frame(p);
  check(writesIn(p).length===start+1,"Expected one setup Save",writesIn(p));
}
const nameBox = (p: Page) => visible(p,"input[name=event]").or(p.getByRole("textbox",{name:/^Event name$/i})).filter({visible:true});
const cellEditor = (p: Page) => button(p,/^\s*Save cell\s*$/).locator(
  'xpath=ancestor::*[.//input[@name="event"] or .//input[@aria-label="Event name"] or .//label[contains(.,"Event name")]][1]');
async function openCell(p: Page, action: Locator) {
  await action.click();
  await nameBox(p).waitFor();
  const cell=cellEditor(p);
  await cell.waitFor();
  return cell;
}
async function saveCell(p: Page, cell: Locator) {
  await button(cell,/^\s*Save cell\s*$/).click();
  await nameBox(p).waitFor({state:"hidden"});
  await cell.waitFor({state:"hidden"});
}
function choices(cell: Locator, pattern: RegExp) {
  const bar = button(cell, pattern);
  const list = visible(cell,"select").filter({has:cell.page().locator("option").filter({hasText:pattern})});
  return {bar,list};
}
async function choose(cell: Locator, pattern: RegExp) {
  const {bar,list}=choices(cell,pattern);
  await bar.or(list).first().waitFor();
  if (await bar.count()) return bar.click();
  const index = await list.locator("option").filter({hasText:pattern}).evaluate((e:any)=>e.index);
  await list.selectOption({index});
}
const fixture = [
  {event:"Start", moment:"quote_started", row:"Funnel started", column:"Pine"},
  {event:"Red", moment:"purchase", row:"Purchase", column:"Shop"},
  {event:"Blue", moment:"purchase", row:"Purchase", column:"Shop"},
] as const;
async function addEvent(p: Tab, target: typeof fixture[number]) {
  const n=writesIn(p).length, start=target.event==="Start";
  const table=await readTable(p,target.row);
  const at=crossing(p,rowAt(table,target.row),columnAt(table,target.column));
  const cell=await openCell(p,button(at,/^\s*\+\s*$/));
  await nameBox(p).fill(target.event);
  if (start) await choose(cell,/^Event$/i);
  await button(cell,/^\+?\s*Add field$/i).click();
  if (start) await visible(cell,"[name=field_name]").or(cell.getByRole("textbox",{name:/^Field$/i})).filter({visible:true}).fill("Colour");
  else await choose(cell,/^transaction[ _]id$/i);
  const fixed=/^Fixed value$/i;
  const {bar,list}=choices(cell,fixed);
  const source=bar.or(list);
  const more=visible(cell,"details:not([open]) > summary").filter({hasNotText:/^Only when/i});
  await source.or(more).first().waitFor();
  if (!await source.count()) {
    for (let i=0;i<6 && await more.count();i++) await more.first().click();
  }
  await choose(cell,fixed);
  await visible(cell,"input[name=fixed]").or(cell.getByRole("textbox",{name:/^Fixed value$/i})).filter({visible:true}).fill(start?"Gold":"Order1");
  await saveCell(p,cell);
  await event(p,target.event).waitFor();
  await saveSetup(p,n);
}

// Check both sides independently. A correct list of names alone would miss
// a swapped connection or the right event in the wrong moment.
function checkStored({connectors,plan}: ConnectorsArea) {
  const cells=plan.flatMap(r=>r.cells.map(cell=>({moment:r.moment,cell})));
  check(connectors.length===2 && new Set(connectors.map(c=>c.id)).size===2 && cells.length===fixture.length,
    "Unexpected Spring fixture",{connections:connectors.map(c=>c.name),plan});
  for (const target of fixture) {
    const connection=connectors.find(c=>c.name===target.column);
    const matches=cells.filter(({moment,cell})=>moment===target.moment &&
      cell.connector_id===connection?.id && cell.event===target.event);
    const cell=matches[0]?.cell, field=cell?.fields[0];
    const start=target.event==="Start";
    check(connection && matches.length===1 && cell && cell.fields.length===1 && field &&
      (!start || cell.op==="event") && field.name===(start?"Colour":"transaction_id") &&
      "const" in field.source && field.source.const===(start?"Gold":"Order1"),
      "Wrong stored event "+target.event,{target,connection:connection?.id,plan});
  }
}
async function checkShown(p: Page) {
  for (const target of fixture) await event(p,target.event).waitFor();
  await p.evaluate("document.fonts.ready");
  await frame(p);
  const table=await readTable(p,"Funnel started","Purchase");
  for (const target of fixture) {
    const row=rowAt(table,target.row), column=columnAt(table,target.column);
    check(row.events[column-1]?.includes(target.event),"Wrong crossing for "+target.event,{target,table});
  }
  const shown=table.rows.flatMap(row=>row.events.flat()).sort();
  check(isDeepStrictEqual(shown,fixture.map(t=>t.event).sort()),"Unexpected events after reload",table);
}
async function spring(width: number) {
  const stage = await openStage({runtimeAssets:true,seedOffers:false,usVisitor:true,ordinaryBrowser:true});
  try {
    const section = (name:string) => stage.section(name,[
      {type:"QuestionHeadline",question_id:"title",props:{text:name}},
      {type:"TextBlock",question_id:"line",props:{role:"body",text:name+" text"}},
      {type:"ContinueButton",question_id:"go",props:{label:"Continue"}},
    ],{vertical:"life"});
    const welcome = await section("Welcome"), details = await section("Details");
    const quote = await stage.send("POST","/quotes",{quote_name:"Spring",activity:"quote_funnel",verticals:["life"],status:"draft"});
    const id = quote.public_id, shared = "/quotes/"+id+"/shared-page";
    if (!(await stage.send("GET",shared)).shared_page) await stage.send("POST",shared,{});
    await stage.send("PUT",shared,{slots:[{kind:"fixed",section_id:welcome}]});
    await stage.pages(quote.funnels[0].variants[0].public_id,[details]);
    const read = async () => await stage.send("GET","/dyn/l11/quotes/"+id+"/connectors") as ConnectorsArea;
    const p = await stage.open(width,width===390?844:900);
    p.setDefaultTimeout(5000);
    await p.goto(EDITOR+"/admin/leadgen/quotes/"+id+"/edit");
    const tab = await data(p);
    for (const [kind,name] of [["Amplitude","Pine"],["Google Ads","Shop"]] as const) {
      const n=writesIn(p).length;
      await visible(p,"[data-l11-add]").click();
      await button(visible(p,"[data-l11-picker]"),new RegExp("^\\s*"+kind+"\\s*$")).click();
      const editor = visible(p,"[data-l11-editor]");
      await visible(editor,"input[name=name]").fill(name);
      if (name==="Shop") await visible(editor,"input[name=tag_id]").fill("AW-123456");
      await button(editor,/^\s*Done\s*$/).click();
      await editor.waitFor({state:"hidden"});
      await saveSetup(p,n);
    }
    await showGrid(p,tab);
    const empty=await read();
    check(!empty.plan.some(r=>r.cells.length),"Unexpected default events",empty.plan);
    for (const target of fixture) await addEvent(p,target);
    const stored = await read();
    checkStored(stored);
    return {p, async visit() {
      p.sent.length=0;
      await p.reload({waitUntil:"load"});
      await showGrid(p,await data(p));
      await checkShown(p);
      checkStored(await read());
      return p;
    }, async unchanged() {
      await frame(p);
      const actual = await read();
      const writes = writesIn(p);
      check(!writes.length && isDeepStrictEqual(stored,actual),"Event plan written",{writes,stored,actual});
    }, async close() {
      await stage.close();
      check(!stage.partner.length,"Unexpected partner requests",stage.partner.map(line=>line.split(" ")[0]));
    }};
  } catch (error) { await stage.close(); throw error; }
}

const last = "Scratch card revealed";
type Place = "Pine" | "Shop" | "Funnel started" | typeof last;
async function dots(p: Page, place: Place) {
  const column=place==="Pine" || place==="Shop";
  const table=await readTable(p,...(column?[]:[place]));
  const at=column ? visible(grid(p),heads).nth(columnAt(table,place)) : crossing(p,rowAt(table,place),0);
  const controls = visible(at,"summary, button, [role=button], input[type=button]")
    .filter({hasNotText:/^\s*(Row|Column) (on|off)\s*$/i})
    .and(p.locator(':not([role=menuitem], .builder-pop *, [role=menu] *, input[value^="Column "], input[value^="Row "])'));
  const named = controls.filter({hasText:/^\s*(?:⋯|…|\.{3})\s*$/});
  await controls.first().waitFor();
  const trigger = await named.count() ? named : controls;
  check(await trigger.count()===1,"Expected one ⋯ at "+place,await at.evaluateAll(es=>es.map((e:any)=>e.outerHTML)));
  return trigger;
}
async function scrollLast(p: Page) {
  const all = visible(plan(p),'[data-l11-show="all"]');
  const label=/^All(?: moments)?$/i;
  const {bar,list}=choices(plan(p),label);
  await all.or(bar).or(list).first().waitFor();
  if (await all.count()) await all.click();
  else await choose(plan(p),label);
  const table=await readTable(p,last);
  const at=crossing(p,rowAt(table,last),0);
  await at.evaluate((e:any)=>e.scrollIntoView({block:"end",inline:"nearest",behavior:"instant"}));
  await frame(p);
}
async function condition(p: Page) {
  const cell = await openCell(p,event(p,"Start"));
  await visible(cell,"summary,button,[aria-expanded]").filter({hasText:/^Only when\b/i}).click();
  const first = visible(cell,"[name=first_purchase_only]").or(cell.getByRole("switch",{name:"First purchase only"})).filter({visible:true});
  const label=cell.getByText("First purchase only",{exact:true}).filter({visible:true});
  await first.or(label).first().waitFor();
  if (await first.count()) await first.click();
  else await label.click();
  await saveCell(p,cell);
  for (const {event:name} of fixture)
    await button(grid(p),new RegExp("^\\s*"+name+"(?:\\s*when)?\\s*$","i")).first().waitFor();
  await waitForPaint(grid(p).getByText(/^when$/i).filter({visible:true}));
}

const root = "[data-t149-root]", item = "[data-t149-item]";
type Rule = "Funnel editor" | "One place" | "Words" | "Controls" | "Look" | "Minimal" | "Phone and computer";

// Take the whole reading in one pass. Locator.focus(), click(), screenshots
// and even judge() can scroll an incorrectly positioned menu into view.
async function menu(trigger: Locator, place: Place, closed = false, restoreFocus = false): Promise<Finding[]> {
  const expected = place==="Pine" || place==="Shop" ? "Column off" : place===last ? "Row on" : "Row off";
  const read = await trigger.evaluate((anchor:any,{expected,closed,restoreFocus})=>{
    const w = globalThis as any, d = w.document;
    const box = (e:any)=>e.getBoundingClientRect().toJSON();
    const style = (e:any)=>w.getComputedStyle(e);
    const seen = (e:any)=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && box(e).width>1 && box(e).height>1;
    const all = (e:any,s:string):any[]=>[...e.querySelectorAll(s)].filter(seen);
    const text = (e:any)=>String(e.matches("input")?e.value:e.innerText).trim().replace(/\s+/g," ");
    const actions = 'input[type=button], input[type=submit], button, a, [role=menuitem], [role=button]';
    const pop = '.builder-pop, [role=menu], .menu, :popover-open';
    const menus = new Set<any>(all(d,pop).filter(e=>all(e,actions).length));
    for (const e of all(d,actions)) if (/^(Row|Column) (on|off)$/i.test(text(e)))
      menus.add(e.closest(pop) ?? e.closest("details[open] > :not(summary)") ?? e.parentElement);
    const boxes = [...menus].filter(e=>![...menus].some(m=>m!==e && e.contains(m)));
    const found: Finding[] = [];
    const say = (rule:Rule, why:string, seen:unknown)=>found.push({rule,says:why+" "+JSON.stringify(seen)});
    const names = boxes.map(m=>all(m,actions).map(text));
    if (closed) {
      if (boxes.length) say("Controls","menu still open",names);
      if (restoreFocus && d.activeElement!==anchor) say("Controls","Escape focused",d.activeElement?.outerHTML);
      return {found,names:[] as string[]};
    }
    const switches = names.flat().filter(t=>/^(Row|Column) (on|off)$/i.test(t));
    if (boxes.length!==1 || switches.length!==1 || switches[0]!==expected)
      say("Controls","expected only "+expected,names);
    const m = boxes.find(e=>all(e,actions).some(a=>text(a)===expected)) ?? boxes[0];
    if (!m) return {found,names:[] as string[]};
    const entries = all(m,actions);
    for (const e of d.querySelectorAll("[data-t149-root],[data-t149-item]")) {
      e.removeAttribute("data-t149-root"); e.removeAttribute("data-t149-item");
    }
    m.setAttribute("data-t149-root","");
    (entries.find(e=>text(e)===expected) ?? entries[0])?.setAttribute("data-t149-item","");
    const b = box(m), a = box(anchor), s = style(m);
    const dimensions = {menu:b,button:a,width:w.innerWidth,height:w.innerHeight};
    const sides = ["Top","Right","Bottom","Left"];
    const borders = sides.map(side=>s["border"+side]);
    const ink = {borders,radius:s.borderRadius,background:s.backgroundColor,shadow:s.boxShadow};
    if (s.backgroundColor!=="rgb(255, 255, 255)" || s.borderRadius!=="8px" || s.boxShadow==="none" ||
        sides.some(side=>s["border"+side+"Width"]!=="1px" || s["border"+side+"Color"]!=="rgb(214, 221, 232)" ||
          s["border"+side+"Style"]!=="solid")) say("Look","menu surface",ink);
    const inside = (r:any)=>r.left>=-0.5 && r.right<=w.innerWidth+0.5 && r.top>=-0.5 && r.bottom<=w.innerHeight+0.5;
    const below = b.top-a.bottom, above = a.top-b.bottom;
    const over = Math.min(b.right,a.right)-Math.max(b.left,a.left);
    const gap = (n:number)=>n>=2.99 && n<=8.01;
    let limit = w.innerHeight;
    // A menu rendered in the scrolling table may have less room below it
    // than the window. A fixed or top-layer menu escapes that clip.
    if (s.position!=="fixed" && !m.matches(":popover-open")) {
      for (let e=m.parentElement;e;e=e.parentElement) {
        if (/auto|scroll|clip|hidden/.test(style(e).overflowY)) limit=Math.min(limit,box(e).top+e.clientTop+e.clientHeight);
      }
    }
    if (!inside(b) || over<=0 || !(gap(below) || gap(above) && a.bottom+3+b.height>limit))
      say("Minimal","menu must fit at its ⋯",{...dimensions,over,below,above,limit});
    const tabs = all(d,".lg-qtabs, .lg-qgroups > [role=tab], .lg-qrow [role=tab]");
    for (const tab of tabs) {
      const t = box(tab);
      if (Math.min(t.right,b.right)-Math.max(t.left,b.left)>=1 && Math.min(t.bottom,b.bottom)-Math.max(t.top,b.top)>=1)
        say("Phone and computer","menu over tabs",{...dimensions,tab:t});
    }
    // Test the hit surface as painted, including both ends. Stay off the
    // transparent corners of the menu and the entry.
    const hits = (e:any,what:string)=>{
      const r=box(e), midX=r.left+r.width/2, midY=r.top+r.height/2;
      for (const [x,y] of [[r.left+1.5,midY],[midX,midY],[r.right-1.5,midY],[midX,r.top+1.5],[midX,r.bottom-1.5]]) {
        const top = d.elementFromPoint(x,y);
        if (!top || !e.contains(top)) say("Phone and computer",what+" clipped or covered",{x,y,r,by:top?.tagName,words:top && text(top)});
      }
    };
    hits(m,"menu");
    hits(anchor,"⋯");
    const inset = (s:any)=>["paddingLeft","paddingRight","borderLeftWidth","borderRightWidth"]
      .reduce((sum,prop)=>sum+parseFloat(s[prop]),0);
    const widths = entries.map(e=>{
      const t=text(e), css=style(e), r=box(e);
      if (!t || t.split(/\s+/).length>3) say("Words","menu label",t);
      if (e.disabled || e.getAttribute("aria-disabled")==="true") say("Controls","disabled action",t);
      const ctx = d.createElement("canvas").getContext("2d");
      ctx.font = css.fontWeight+" "+css.fontSize+" "+css.fontFamily;
      if (css.letterSpacing!=="normal") ctx.letterSpacing=css.letterSpacing;
      const natural = ctx.measureText(t).width+inset(css);
      if (!inside(r) || r.width+1<natural || r.left<b.left-0.5 || r.right>b.right+0.5 || r.top<b.top-0.5 || r.bottom>b.bottom+0.5)
        say("Phone and computer","entry not whole",{entry:r,natural,...dimensions});
      hits(e,t);
      return natural;
    });
    const fit = Math.max(...widths)+inset(s);
    if (Math.abs(fit-b.width)>1) say("Look","menu width must fit longest entry",{fit,width:b.width,widths});
    return {found,names:entries.map(text)};
  },{expected,closed,restoreFocus});
  return [...read.found,...twice(read.names)].map(f=>({...f,says:place+" — "+f.says}));
}

async function openAt(p: Page, place: Place) {
  const trigger = await dots(p,place);
  await trigger.click();
  // Wait only for an action to render. Never wait for good geometry, focus
  // the action, or scroll it into view before taking the first reading.
  const action=visible(p,'input:is([type=button],[type=submit]):is([value^="Column " i],[value^="Row " i])')
    .or(visible(p,"button,a,[role=button],[role=menuitem]").filter({hasText:/^\s*(Row|Column) (on|off)\s*$/i}));
  await waitForPaint(action);
  return {trigger, found:await menu(trigger,place)};
}

async function afterClose(trigger: Locator, place: Place, escape=false) {
  await waitForPaint(visible(trigger.page(),item),"hidden");
  return menu(trigger,place,true,escape);
}

async function tabOutside(p: Page, trigger: Locator, place: Place) {
  const offsets = () => grid(p).evaluate((table:any)=>{
    const scroll=[];
    for (let e=table;e;e=e.parentElement) scroll.push([e.scrollLeft,e.scrollTop]);
    return scroll;
  });
  const before=await offsets(), steps=[];
  while (steps.length<6) {
    await p.keyboard.press("Tab");
    await frame(p);
    const focus=await trigger.evaluate((anchor:any,{root,item})=>{
      const d=anchor.ownerDocument, active=d.activeElement;
      const popup=d.querySelector(root), entry=d.querySelector(item);
      return {
        open:!!popup?.checkVisibility() && !!entry?.checkVisibility() && popup.contains(entry),
        outside:!!active && active!==d.body && active!==d.documentElement &&
          !anchor.contains(active) && !popup?.contains(active) && !entry?.contains(active),
        active:active?.outerHTML,
      };
    },{root,item});
    steps.push(focus);
    const after=await offsets();
    check(focus.open && isDeepStrictEqual(before,after),"Tab closed "+place+" or scrolled the table",{focus,before,after});
    if (focus.outside) return;
  }
  throw new Error("Tab did not leave "+place+" menu and button — "+JSON.stringify(steps));
}

async function when(p: Page): Promise<Finding[]> {
  const result = await grid(p).evaluate((table:any)=>{
    const w=globalThis as any, d=w.document;
    const box=(e:any)=>e.getBoundingClientRect().toJSON();
    const seen=(e:any)=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && box(e).width>1 && box(e).height>1;
    const all=[...table.querySelectorAll("*")].filter(seen);
    const text=(e:any)=>String(e.innerText??"").trim();
    const marks=all.filter(e=>/^when$/i.test(text(e)) && ![...e.children].some((c:any)=>seen(c) && /^when$/i.test(text(c))));
    const actions=all.filter(e=>e.matches("button,a,[role=button]") && /^(Start|Red|Blue)$/.test(text(e).replace(/\s*when$/i,"")));
    const names=actions.map(e=>text(e).replace(/\s*when$/i,""));
    const start=actions[names.indexOf("Start")], mark=marks[0];
    const found:Finding[]=[];
    const say=(rule:Rule,why:string,seen:unknown)=>found.push({rule,says:why+" "+JSON.stringify(seen)});
    const cell=start?.closest("td,[role=cell]");
    if (cell) {
      cell.setAttribute("data-t149-root","");
      start.setAttribute("data-t149-name","");
    }
    if (!cell || !["Start","Red","Blue"].every(n=>names.includes(n)) || marks.length!==1 ||
        actions.some(e=>e!==start && /when$/i.test(text(e))) ||
        !cell.contains(mark) || text(mark)!=="when" || start.title!=="Start · First only")
      say("Controls","Start alone needs when and its own title",{actions:actions.map(text),title:start?.title,marks:marks.map(e=>e.outerHTML)});
    if (mark && cell) {
      mark.setAttribute("data-t149-item","");
      const css=w.getComputedStyle(mark);
      if (css.color!=="rgb(91, 63, 214)" || css.backgroundColor!=="rgb(239, 234, 255)")
        say("Look","when needs #5B3FD6 on #EFEAFF",[css.color,css.backgroundColor]);
      const walker=d.createTreeWalker(start,4), range=d.createRange();
      let label;
      for (let node;node=walker.nextNode();) if (node.data.trim()==="Start" && seen(node.parentElement)) {
        range.selectNodeContents(node);
        label=range.getBoundingClientRect().toJSON();
        break;
      }
      const a=box(start), b=box(mark), c=box(cell);
      const group={label,button:a,when:b,column:c};
      const buttonStyle=w.getComputedStyle(start);
      const painted=buttonStyle.backgroundColor!=="rgba(0, 0, 0, 0)" || parseFloat(buttonStyle.borderRightWidth)>0;
      const gap=label && b.left-(painted && !start.contains(mark)?a.right:label.right);
      if (!label || gap<3 || gap>16 || Math.min(label.bottom,b.bottom)-Math.max(label.top,b.top)<1)
        say("Minimal","when must stand to the right on Start's line",group);
      for (const [e,r] of [[start,a],[mark,b],[start,label]]) {
        if (!r) continue;
        if (r.left<c.left-0.5 || r.right>c.right+0.5 || r.top<c.top-0.5 || r.bottom>c.bottom+0.5 ||
            r.left<0 || r.right>w.innerWidth || r.top<0 || r.bottom>w.innerHeight)
          say("Phone and computer","Start or when outside the column or window",group);
        for (const x of [r.left+1.5,r.left+r.width/2,r.right-1.5]) {
          const top=d.elementFromPoint(x,r.top+r.height/2);
          if (!top || !(e.contains(top)||top.contains(e))) say("Phone and computer","Start or when covered",{...group,x,by:top?.tagName});
        }
      }
    }
    return {found,names,marks:marks.map(text)};
  });
  return [...result.found,...twice(result.names),...twice(result.marks)];
}

const rules = ["Funnel editor","One place","Words","Controls","Look","Minimal","Phone and computer"] as const;
const screens = ["t149-column","t149-moment","t149-when"] as const;
type Screen = typeof screens[number];
const tabs = ["Screens","Look","Logic","Data","Launch"];
const tabsAt = ".lg-qgroups > [role=tab]";

// All moments are laid out, including the rows above the scrolled viewport.
function momentWords(table: Table): Finding[] {
  return table.rows.flatMap(({index,caption})=>{
    const count=caption.split(/\s+/).filter(word=>/[\p{L}\p{N}]/u.test(word)).length;
    return count>=1 && count<=3 ? [] : [{
      rule:"Words",says:"Moment name needs 1 to 3 words — "+JSON.stringify({index,caption,count}),
    }];
  });
}

async function checkMomentWords(p: Page, key: string, found: Finding[]) {
  const table=await readTable(p);
  found.push(...momentWords(table));
  const captions=table.rows.map(r=>r.caption);
  if (!captions.includes("Payment form failed"))
    found.push({rule:"Words",says:"Expected Payment form failed among "+JSON.stringify(captions)});

  // Change just the name, keeping its ⋯ and the open menu intact. A long
  // name elsewhere in the real table cannot satisfy this break.
  const row=rowAt(table,"Funnel started");
  const text=await crossing(p,row,0).evaluateHandle((cell:any,caption)=>{
    const walker=cell.ownerDocument.createTreeWalker(cell,4);
    for (let t;t=walker.nextNode();) {
      if (t.data.trim()===caption && t.parentElement.checkVisibility()) return t;
    }
    throw new Error("Missing moment text "+caption);
  },row.caption);
  const original=await text.evaluate((t:any)=>String(t.data));
  const plant="A four word moment";
  try {
    await text.evaluate((t:any,value)=>{t.data=value;},plant);
    await frame(p);
    const red=momentWords(await readTable(p)).find(f=>f.says.includes(plant));
    if (red) noteBreak("Words",key+" moment name “"+plant+"”",red.says);
    else found.push({rule:"Words",says:key+" missed planted moment name "+plant});
  } finally {
    await text.evaluate((t:any,value)=>{t.data=value;},original);
    await text.dispose();
    await frame(p);
  }
}

async function top(p: Page) {
  const found = await judge(p,{root:".lg-qtabs",tabs,tabsAt});
  found.push(...await judge(p,{root:".lg-editor-head"}));
  const buttons = await visible(p,".lg-editor-head :is(button,a,[role=button],summary)").evaluateAll(es=>es.map((e:any)=>{
    const b=e.getBoundingClientRect();
    return {name:[e.innerText,e.getAttribute("aria-label"),e.title].filter(Boolean).join(" "),y:b.top+b.height/2};
  }));
  for (const name of [/Back|‹|Quotes|Funnels/i,/Preview/i,/Publish/i,/Save/i])
    if (!buttons.some(b=>name.test(b.name))) found.push({rule:"Funnel editor",says:"missing "+name+" "+JSON.stringify(buttons)});
  const y = buttons.map(b=>b.y);
  if (Math.max(...y)-Math.min(...y)>4) found.push({rule:"Phone and computer",says:"bar split "+JSON.stringify(buttons)});
  return found;
}

// An open menu has no fields or Save. The mark is a read-only rendering
// after Save cell (a local draft). Neither has an empty form, typing, a
// server response, conflict or in-flight state. The underlying table is T140's.
async function design(p: Page, screen: Screen, found: Finding[]) {
  const key = screen+" "+p.viewportSize()!.width;
  const isMenu = screen!=="t149-when";
  const region:Region = {root,menu:isMenu,fits:true,content:"[data-t149-name]:not(:has([data-t149-item]))"};
  let measure:()=>Promise<Finding[]>;
  if (screen==="t149-column") await picture(p,"data-grid");
  if (isMenu) {
    const place = screen==="t149-column" ? "Pine" : last;
    if (place===last) await scrollLast(p);
    const opening = await openAt(p,place);
    found.push(...opening.found);
    measure = ()=>menu(opening.trigger,place);
  } else {
    await condition(p);
    measure = ()=>when(p);
    found.push(...await measure());
  }
  await picture(p,screen);
  found.push(...await top(p));
  if (!await visible(p,root).count() || !await visible(p,item).count()) {
    for (const rule of rules) found.push({rule,says:"cannot measure "+key+" — "+JSON.stringify(await plan(p).innerText())});
    return;
  }
  found.push(...await judge(p,region));

  const missed = (rule:Rule,what:string)=>found.push({rule,says:key+" missed planted fault — "+what});
  const insert = (html:string)=>`document.querySelector('${root}').insertAdjacentHTML('beforeend',${JSON.stringify(html)})`;
  const undo = "document.querySelector('[data-t149-fault]').remove()";
  for (const [rule,what,put] of [
    ["Funnel editor","sixth tab",`document.querySelector('${tabsAt}').insertAdjacentHTML('afterend','<div data-t149-fault role=tab>Extra</div>')`],
    ["Words","long label",insert("<div data-t149-fault><label>A label with five words</label></div>")],
    ["Controls","range slider",insert("<div data-t149-fault><input type=range></div>")],
  ] as const) {
    const area = rule==="Funnel editor"?{root:".lg-qtabs",tabs,tabsAt}:region;
    if (!await breakIt(p,area,rule,key+" "+what,put,undo)) missed(rule,what);
  }

  // Run the same geometry and uniqueness checks on the actual entry/mark.
  // Keep its handle even when the plant changes its words or position.
  const target = await visible(p,item).elementHandle();
  check(target,"Missing "+key+" target",await visible(p,root).allInnerTexts());
  const before = await target.getAttribute("style");
  const prove = async (rule:Rule,what:string,css:Record<string,string>|null,node=target)=>{
    const base = await measure();
    const oldStyle = await node.getAttribute("style");
    try {
      await node.evaluate((e:any,css)=>{
        if (css===null) {
          const copy=e.cloneNode(true);
          copy.removeAttribute("data-t149-item");
          copy.setAttribute("data-t149-fault","");
          e.after(copy);
        } else {
          e.style.setProperty("transition","none","important");
          for (const [name,value] of Object.entries(css)) e.style.setProperty(name,value,"important");
        }
      },css);
      await frame(p);
      const red=(await measure()).find(f=>f.rule===rule && !base.some(b=>b.rule===rule && b.says===f.says));
      if (red) noteBreak(rule,key+" "+what,red.says);
      else missed(rule,what);
    } finally {
      if (css===null) await p.evaluate(undo);
      else await node.evaluate((e:any,old)=>old===null?e.removeAttribute("style"):e.setAttribute("style",old),oldStyle);
      await frame(p);
    }
  };
  try {
    await prove("One place",isMenu?"duplicate action":"duplicate when",null);
    if (isMenu) {
      // In particular, input[type=button] has no text node. Its value must
      // still be measured and 400 (valid for a text box) must go red.
      const weight = await target.evaluate((e:any)=>(globalThis as any).getComputedStyle(e).fontWeight==="400"?"700":"400");
      const put = `document.querySelector('${item}').style.setProperty('transition','none','important');
        document.querySelector('${item}').style.setProperty('font-weight','${weight}','important')`;
      const restore = before===null ? `document.querySelector('${item}').removeAttribute('style')` :
        `document.querySelector('${item}').setAttribute('style',${JSON.stringify(before)})`;
      if (!await breakIt(p,region,"Look",key+" entry weight "+weight,put,restore)) missed("Look","entry weight "+weight);
      const popup = await visible(p,root).elementHandle();
      check(popup,"Missing menu",key);
      try {
        await prove("Minimal","menu 24px away from its position",{transform:"translateY(24px)"},popup);
        await prove("Look","menu wider than its entry",{"min-width":"220px"},popup);
      } finally { await popup.dispose(); }
    } else {
      await prove("Look","magenta when",{color:"#ff00ff"});
      await prove("Look","wrong when ground",{"background-color":"#00ffff"});
      await prove("Minimal","when on another line",{position:"relative",top:"50px"});
    }
    await prove("Phone and computer",isMenu?"entry outside menu":"when outside column",{position:"relative",left:"200vw"});
  } finally { await target.dispose(); }
  if (screen==="t149-moment") await checkMomentWords(p,key,found);
}

for (const width of [390,1280]) describe(width+"px",()=>{
  let world:Awaited<ReturnType<typeof spring>>;
  beforeAll(async()=>{world=await spring(width);},60_000);
  afterAll(async()=>{await world?.close();},15_000);

  it("T149.1 row 1 — switch menus, Escape to each ⋯, toggle Pine closed",async()=>{
    const p=await world.visit();
    const found:Finding[]=[];
    const press = async (place:Place,escape=false)=>{
      const {trigger,found:issues}=await openAt(p,place);
      found.push(...issues);
      if (!issues.length && (place==="Shop" || place==="Funnel started"))
        found.push(...await judge(p,{root,menu:true,fits:true}));
      if (!escape) return;
      const entry=visible(p,item);
      check(await entry.count()===1,"Cannot focus "+place+" action",found);
      const focused=await entry.evaluate((e:any)=>{e.focus();return e===e.ownerDocument.activeElement;});
      check(focused,"Action did not take focus",{place,found});
      await p.keyboard.press("Escape");
      found.push(...await afterClose(trigger,place,true));
    };
    await press("Pine");
    await press("Shop");
    await press("Funnel started",true);
    await press("Pine",true);
    await press("Shop",true);
    await press("Pine");
    const pine=await dots(p,"Pine");
    await pine.click();
    found.push(...await afterClose(pine,"Pine"));
    await world.unchanged();
    check(!found.length,"Menu sequence",found);
  },30_000);

  for (const place of ["Pine","Funnel started"] as const)
    it("T149.1 row 1 — Escape outside the open menu returns focus to "+place+" ⋯",async()=>{
      const p=await world.visit();
      const {trigger,found}=await openAt(p,place);
      check(!found.length,"Opening "+place,found);
      await tabOutside(p,trigger,place);
      const open=await menu(trigger,place);
      check(!open.length,"Expected "+place+" menu still open before Escape",open);
      await p.keyboard.press("Escape");
      const closed=await afterClose(trigger,place,true);
      await world.unchanged();
      check(!closed.length,"Escape from outside "+place,closed);
    },20_000);

  it("T149.1 row 2 — Row on at Scratch card revealed, then close on press",async()=>{
    const p=await world.visit();
    await scrollLast(p);
    const {trigger,found}=await openAt(p,last);
    // A locator click could rescue a menu by scrolling it first.
    const entry=visible(p,item);
    check(await entry.count()===1,"Expected one Row on",found);
    const b=await entry.boundingBox();
    check(b,"Missing Row on",found);
    await p.mouse.click(b.x+b.width/2,b.y+b.height/2);
    found.push(...await afterClose(trigger,last));
    await world.unchanged();
    check(!found.length,"Last moment menu",found);
  },20_000);

  it("T149.1 row 3 — one purple when beside Start · First only",async()=>{
    const p=await world.visit();
    await condition(p);
    const found=await when(p);
    await world.unchanged();
    check(!found.length,"Start after Save cell",found);
  },20_000);

  for (const screen of screens) describe(screen,()=>{
    const found:Finding[]=[];
    beforeAll(async()=>{
      try { await design(await world.visit(),screen,found); }
      catch (error) {
        for (const rule of rules) found.push({rule,says:screen+" could not finish — "+String(error)});
      }
    },30_000);
    for (const rule of rules) it("Design "+rule+" "+screen+" "+width,()=>{
      const issues=found.filter(f=>f.rule===rule || f.rule==="Clear");
      check(!issues.length,rule+" "+screen+" "+width,issues);
    });
  });
});
