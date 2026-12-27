import { afterAll, beforeAll, describe, it } from "vitest";
import { isDeepStrictEqual } from "node:util";
import type { Locator, Page } from "playwright";
import { EDITOR, openStage, type Tab } from "./helpers/t39-stage";
import { openPlace } from "./helpers/quote-tabs";
import { breakIt, judge, noteBreak, picture, twice, type Finding, type Region } from "./helpers/cms-design";

const visible = (parent: Page | Locator, selector: string) => parent.locator(selector).filter({visible: true});
const button = (parent: Page | Locator, text: RegExp) =>
  visible(parent, "button, [role=button], summary, a").filter({hasText: text});
const plan = (p: Page) => visible(p, '.lg-qpanel[data-panel="dyn-connectors"]');
const heads = "thead th, th[scope=col], [role=columnheader]";
const grid = (p: Page) => visible(plan(p), "table, [role=table]").filter({
  has: visible(p, heads).filter({hasText: /^\s*Moment\b/i}),
});
const moment = (p: Page, name: string) =>
  visible(grid(p), "tr > :first-child, [role=row] > :first-child").filter({hasText:new RegExp("^\\s*"+name.replaceAll(" ","\\s+")+"\\b","i")});
const connection = (p: Page, name: string) => visible(grid(p), heads).filter({hasText: new RegExp("^\\s*" + name + "\\b","i")});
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
  if (!await grid(p).count()) await tab.click();
  await grid(p).waitFor();
  await frame(p);
}
async function saveSetup(p: Tab) {
  const [res] = await Promise.all([
    p.waitForResponse(r => r.request().method()==="PUT" && /\/dyn\/l11\/quotes\/[^/]+\/connectors$/.test(new URL(r.url()).pathname)),
    visible(p,"[data-l11-save]").click(),
  ]);
  check(res.ok(),"Spring setup Save failed", [res.status(),await res.text()]);
  await visible(p,"[data-l11-status]").filter({hasText:/^\s*Saved\.?\s*$/i}).waitFor();
  await frame(p);
}
const cellEditor = (p: Page) => button(p,/^Save cell$/).locator(
  'xpath=ancestor::*[.//input[@name="event"] or .//input[@aria-label="Event name"] or .//label[contains(.,"Event name")]][1]');
async function choose(cell: Locator, pattern: RegExp) {
  const bar = button(cell, pattern);
  if (await bar.count()) return bar.click();
  const list = visible(cell,"select").filter({has:cell.page().locator("option").filter({hasText:pattern})});
  const index = await list.locator("option").filter({hasText:pattern}).evaluate((e:any)=>e.index);
  await list.selectOption({index});
}
async function addEvent(p: Tab, name: string) {
  const start = name==="Start";
  const index = await connection(p,start?"Pine":"Shop").evaluate((e:any)=>[...e.parentElement.children].indexOf(e));
  const candidates = moment(p,start?"Funnel started":"Purchase");
  // A longer moment may also start with Purchase. Read the first painted
  // name, leaving out the ⋯ and its action.
  const names = await candidates.evaluateAll(es=>es.map((e:any)=>{
    const walker=e.ownerDocument.createTreeWalker(e,4);
    for (let node;node=walker.nextNode();) {
      if (node.parentElement.checkVisibility() && /[a-z]/i.test(node.data)) return node.data.trim().toLowerCase();
    }
    return "";
  }));
  const which=names.indexOf(start?"funnel started":"purchase");
  check(which>=0,"Missing moment for "+name,names);
  const row = candidates.nth(which).locator("..");
  await button(visible(row,":scope > *").nth(index),/^\+$/).click();
  const cell = cellEditor(p);
  await visible(cell,"input[name=event]").or(cell.getByRole("textbox",{name:/^Event name$/i})).filter({visible:true}).fill(name);
  if (start) await choose(cell,/^Event$/i);
  await button(cell,/^\+?\s*Add field$/i).click();
  if (start) await visible(cell,"[name=field_name]").or(cell.getByRole("textbox",{name:/^Field$/i})).filter({visible:true}).fill("Colour");
  else await choose(cell,/^transaction[ _]id$/i);
  if (!await visible(cell,"select[name=source_kind],button").filter({hasText:/Fixed value/i}).count()) {
    const more = visible(cell,"details:not([open]) > summary").filter({hasNotText:/^Only when/i});
    for (let i=0;i<6 && await more.count();i++) await more.first().click();
  }
  await choose(cell,/^Fixed value$/i);
  await visible(cell,"input[name=fixed]").or(cell.getByRole("textbox",{name:/^Fixed value$/i})).filter({visible:true}).fill(start?"Gold":"Order1");
  await button(cell,/^Save cell$/).click();
  await button(grid(p),new RegExp("^"+name+"$")).waitFor();
  await saveSetup(p);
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
    const read = async () => (await stage.send("GET","/dyn/l11/quotes/"+id+"/connectors")).plan;
    const p = await stage.open(width,width===390?844:900);
    p.setDefaultTimeout(5000);
    await p.goto(EDITOR+"/admin/leadgen/quotes/"+id+"/edit");
    const tab = await data(p);
    for (const [kind,name] of [["Amplitude","Pine"],["Google Ads","Shop"]] as const) {
      await visible(p,"[data-l11-add]").click();
      await button(visible(p,"[data-l11-picker]"),new RegExp("^"+kind+"$")).click();
      const editor = visible(p,"[data-l11-editor]");
      await editor.locator("input[name=name]").fill(name);
      if (name==="Shop") await editor.locator("input[name=tag_id]").fill("AW-123456");
      await button(editor,/^Done$/).click();
      await editor.waitFor({state:"hidden"});
      await saveSetup(p);
    }
    await showGrid(p,tab);
    for (const name of ["Start","Red","Blue"]) await addEvent(p,name);
    const stored = await read();
    return {p, async visit() {
      p.sent.length=0;
      await p.reload({waitUntil:"load"});
      await showGrid(p,await data(p));
      await button(grid(p),/^Start$/).waitFor();
      await p.evaluate("document.fonts.ready");
      return p;
    }, async unchanged() {
      await frame(p);
      const actual = await read();
      const writes = p.sent.filter(w=>!/preview|\/plan\b|check-save|double-count|compare/.test(w.path));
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
  const at = place==="Pine" || place==="Shop" ? connection(p,place) : moment(p,place);
  const controls = visible(at,"summary, button, [role=button], input[type=button]")
    .filter({hasNotText:/^\s*(Row|Column) (on|off)\s*$/i})
    .and(p.locator(':not([role=menuitem], .builder-pop *, [role=menu] *, input[value^="Column "], input[value^="Row "])'));
  const named = controls.filter({hasText:/^\s*(?:⋯|…|\.{3})\s*$/});
  const trigger = await named.count() ? named : controls;
  check(await trigger.count()===1,"Expected one ⋯ at "+place,await at.evaluateAll(es=>es.map((e:any)=>e.outerHTML)));
  return trigger;
}
async function scrollLast(p: Page) {
  const all = visible(plan(p),'[data-l11-show="all"]');
  if (await all.count()) await all.click();
  else if (await button(plan(p),/^All moments$/i).count() || !await moment(p,last).count())
    await choose(plan(p),/^All(?: moments)?$/i);
  await moment(p,last).waitFor();
  await moment(p,last).evaluate((e:any)=>e.scrollIntoView({block:"end",inline:"nearest",behavior:"instant"}));
  await frame(p);
}
async function condition(p: Page) {
  await button(grid(p),/^Start$/).click();
  const cell = cellEditor(p);
  await visible(cell,"summary,button,[aria-expanded]").filter({hasText:/^Only when\b/i}).click();
  const first = visible(cell,"[name=first_purchase_only]").or(cell.getByRole("switch",{name:"First purchase only"})).filter({visible:true});
  if (await first.count()) await first.click();
  else await cell.getByText("First purchase only",{exact:true}).filter({visible:true}).click();
  await button(cell,/^Save cell$/).click();
  await frame(p);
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
  await frame(p);
  return {trigger, found:await menu(trigger,place)};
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
      await frame(p);
      found.push(...await menu(trigger,place,true,true));
    };
    await press("Pine");
    await press("Shop");
    await press("Funnel started",true);
    await press("Pine",true);
    await press("Shop",true);
    await press("Pine");
    const pine=await dots(p,"Pine");
    await pine.click();
    await frame(p);
    found.push(...await menu(pine,"Pine",true));
    await world.unchanged();
    check(!found.length,"Menu sequence",found);
  },30_000);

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
    await frame(p);
    found.push(...await menu(trigger,last,true));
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
