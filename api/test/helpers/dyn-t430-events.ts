// Spring event plan setup from T149, through the first saved events.
import type { Locator, Page } from "playwright";
import { EDITOR, openStage, type Tab } from "./t39-stage";
import { openPlace } from "./quote-tabs";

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

export async function spring(width: number) {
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
    for (const target of fixture) await addEvent(p,target);
    return {p, grid: grid(p), close: () => stage.close()};
  } catch (error) { await stage.close(); throw error; }
}
