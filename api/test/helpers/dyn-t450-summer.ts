// T145 Spring/Summer fixture and painted window reader, local to that test.
import { isDeepStrictEqual as equal } from "node:util";
import { EDITOR, openStage, type Stage, type Tab } from "./t39-stage";
import { openPlace } from "./quote-tabs";
import type { Locator, Page } from "playwright";
const LONG = "W".repeat(60);


function check(ok: unknown, message: string, seen: unknown): asserts ok {
  if (!ok) throw new Error(message + " — " + JSON.stringify(seen));
}
async function once(item: Locator, what: string) {
  const count = await item.count();
  check(count === 1, "Expected one visible " + what, {count, texts: await item.allInnerTexts()});
}
const shown = (area: Page | Locator, css: string) => area.locator(css).filter({visible:true});
const button = (area: Page | Locator, text: string | RegExp) =>
  shown(area, "button, a, [role=button], summary, [role=tab]").filter({
    hasText:typeof text==="string"?new RegExp("^\\s*"+text.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")+"\\s*$"):text,
  });
const frame = (p: Page) => p.evaluate("new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))");
const pause = (ms: number) => new Promise(r => setTimeout(r, ms));
type Box = {left: number; right: number; top: number; bottom: number; width: number; height: number};
type Text = {n: number; t: string; title: string; box: Box; ink: Box; size: number; weight: string; colour: string; caps: boolean;
  spacing: number; cut: boolean; dots: boolean; inTable: boolean; inButton: boolean};
type Cell = Text & {inner: number; seen: Box; padding: string; line: string; lineWidth: number};
type Win = {root: Box; ground: string; line: string; lineWidth: number; corner: string; view: {w: number; h: number};
  texts: Text[]; lists: {n: number; box: Box; picked: string; options: string[]}[];
  buttons: {n: number; t: string; box: Box; off: boolean; ground: string; opacity: string}[];
  saves: {off: boolean; ground: string; opacity: string}[]; // under the table, on the page behind the window
  tables: {box: Box; heads: Cell[]; rows: Cell[][]; scroller: null | {n: number; box: Box; inner: number; outer: number}}[]};

const is = (t: Text, text: string) => t.t.toLowerCase() === text.toLowerCase() || t.title === text;
const plain = (w: Win) => w.texts.filter(t => !t.inTable && !t.inButton);
const one = (w: Win, text: string) => { const all = w.buttons.filter(b => b.t === text); return all.length === 1 ? all[0] : undefined; };
const nameOf = (w: Win, text: string) => { const all = plain(w).filter(t => is(t, text)); return all.length === 1 ? all[0] : undefined; };
const middle = (b: Box) => (b.top + b.bottom) / 2;
const beside = (w: Win, t: Text) => w.lists.filter(l => l.box.top < middle(t.ink) && l.box.bottom > middle(t.ink));
const at = (n: number) => '[data-t145-n="' + n + '"]';
const brief = (w: Win) => ({texts: plain(w).map(t => t.t), lists: w.lists.map(l => ({picked: l.picked, options: l.options})),
  tables: w.tables.map(t => ({heads: t.heads.map(c => c.t), rows: t.rows.slice(0, 6).map(r => r.map(c => c.t))})),
  buttons: w.buttons.map(b => b.t + (b.off ? " (off)" : ""))});

/** Reads the open window once: everything painted in it, numbered so that a fault can be put into exactly that element. */
async function look(p: Page): Promise<Win | null> {
  return p.evaluate<Win | null>(String.raw`(() => {
    for(const a of document.getAnimations()) if(a instanceof CSSTransition) a.finish(); // as the common measure: never read in the middle of a fade
    const visible = e => e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().width>1 && e.getBoundingClientRect().height>1;
    const all = (r,s) => [...r.querySelectorAll(s)].filter(visible);
    const css = e => getComputedStyle(e), box = e => e.getBoundingClientRect().toJSON();
    const text = e => (e.innerText||'').trim().replace(/\s+/g,' ');
    // Its own words without what a list in it offers: a name and its list may share one label.
    const pieces = e => { const w=document.createTreeWalker(e,4), out=[]; for(let t;t=w.nextNode();) if(!t.parentElement.closest('select,textarea,svg,script,style')) out.push(t); return out; };
    const words = e => pieces(e).map(t=>t.data).join('').trim().replace(/\s+/g,' ');
    // What can be seen of a text ends sideways at each box in the window that cuts it; with "…" that is where the words may stand, without it the box's inner edge.
    // The window itself is left out: a text it cuts is a fault and keeps its whole length.
    const seenOf = (t,r) => { let left=r.left, right=r.right;
      for(let a=t.parentElement;a && a!==root && root.contains(a);a=a.parentElement) { const s=css(a);
        if(s.display==='inline'||s.display==='contents'||!/hidden|clip/.test(s.overflowX)) continue;
        const b=a.getBoundingClientRect(), dots=s.textOverflow==='ellipsis';
        left=Math.max(left,b.left+parseFloat(s.borderLeftWidth)+(dots?parseFloat(s.paddingLeft):0));
        right=Math.min(right,b.right-parseFloat(s.borderRightWidth)-(dots?parseFloat(s.paddingRight):0)); }
      return {left,right,top:r.top,bottom:r.bottom}; };
    const inkOf = e => { const range=document.createRange(), rects=pieces(e).filter(t=>t.data.trim()).flatMap(t=>{ range.selectNodeContents(t);
        return [...range.getClientRects()].map(r=>seenOf(t,r)).filter(r=>r.right>r.left); });
      if(!rects.length) return box(e);
      const left=Math.min(...rects.map(r=>r.left)), right=Math.max(...rects.map(r=>r.right)), top=Math.min(...rects.map(r=>r.top)), bottom=Math.max(...rects.map(r=>r.bottom));
      return {left,right,top,bottom,width:right-left,height:bottom-top}; };
    document.querySelectorAll('[data-t145-n],[data-t145-root],[data-t145-own]').forEach(e=>{
      e.removeAttribute('data-t145-n'); e.removeAttribute('data-t145-root'); e.removeAttribute('data-t145-own'); });
    const about = e => /Copy plan|Saved funnel|Copy/i.test(words(e));
    let root = all(document,'dialog,[role=dialog],[role=alertdialog],[aria-modal=true],[data-l11-copy]').filter(e=>!e.matches('button,a') && about(e))[0];
    if(!root) {
      const label = all(document,'*').find(e=>/^Saved funnel$/i.test(words(e)));
      for(let e=label;e && e!==document.body;e=e.parentElement) if(all(e,'button').some(b=>/^Cancel$/.test(text(b)))) { root=e; break; }
    }
    if(!root) return null;
    // A see-through cover around the window is not the window: take the painted box that holds all the buttons.
    const count = all(root,'button').length;
    const painted = [root,...all(root,'*')].find(e=>css(e).backgroundColor==='rgb(255, 255, 255)' && all(e,'button').length===count &&
      about(e) && !(box(e).width>=innerWidth && box(e).height>=innerHeight));
    root = painted || root;
    root.setAttribute('data-t145-root','');
    let n=0; const mark = e => { if(!e.hasAttribute('data-t145-n')) e.setAttribute('data-t145-n',String(n++)); return Number(e.getAttribute('data-t145-n')); };
    const paint = e => {
      const s=css(e), own=words(e);
      return {n:mark(e),t:own,title:(e.closest('[title]') && root.contains(e.closest('[title]')) ? e.closest('[title]').title : '').trim(),box:box(e),
        ink:inkOf(e),size:parseFloat(s.fontSize),weight:s.fontWeight,colour:s.color,
        caps:s.textTransform==='uppercase'||(own===own.toUpperCase()&&/[A-Z]{3}/.test(own)&&!/^W+$/.test(own)),spacing:parseFloat(s.letterSpacing)||0,
        cut:[e,e.parentElement].some(a=>root.contains(a)&&css(a).overflowX!=='visible'&&a.scrollWidth>a.clientWidth+1),
        dots:[e,e.parentElement].some(a=>css(a).textOverflow==='ellipsis'&&css(a).overflowX!=='visible'&&css(a).whiteSpace.includes('nowrap')),
        inTable:!!e.closest('thead,tbody,tr,[role=row]'),inButton:!!e.closest('button,a,[role=button],[role=combobox]')};
    };
    const texts = all(root,'*').filter(e=>!e.closest('svg,select,option,script,style') &&
      [...e.childNodes].some(c=>c.nodeType===3 && /[\p{L}\p{N}]/u.test(c.data))).map(paint);
    const cell = e => { const inner=[e,...all(e,'*')].find(x=>[...x.childNodes].some(c=>c.nodeType===3&&c.data.trim())) || e, s=css(e), r=css(e.parentElement);
      const a=paint(inner), own=parseFloat(s.borderBottomWidth)>0;
      return {...a,t:words(e),n:mark(e),box:box(e),inner:a.n,seen:inkOf(e),padding:s.padding,line:own?s.borderBottomColor:r.borderBottomColor,
        lineWidth:own?parseFloat(s.borderBottomWidth):parseFloat(r.borderBottomWidth)||0,
        cut:a.cut||css(e).overflowX!=='visible'&&e.scrollWidth>e.clientWidth+1,
        dots:a.dots||css(e).textOverflow==='ellipsis'&&css(e).overflowX!=='visible'}; };
    const tables = all(root,'table,[role=table]').map(t=>{
      const rows=all(t,'tr,[role=row]'), head=rows.filter(r=>r.closest('thead')||r.querySelector('th[scope=col],[role=columnheader]'))[0];
      const cells=r=>all(r,':scope > :is(th,td,[role=cell],[role=rowheader],[role=columnheader])');
      let scroller=null;
      for(let e=t;e && root.contains(e);e=e.parentElement) if(/auto|scroll/.test(css(e).overflowY) && e.scrollHeight>e.clientHeight+1) {
        scroller={n:mark(e),box:box(e),inner:e.scrollHeight,outer:e.clientHeight,root:e===root}; break; }
      return {box:box(t),heads:head?cells(head).map(cell):[],rows:rows.filter(r=>r!==head).map(r=>cells(r).map(cell)),scroller};
    });
    const off = e => e.disabled===true || e.getAttribute('aria-disabled')==='true';
    const s=css(root);
    for(const t of texts) if(/^(W{60}|V{60}|Shop|Address|Start|Red|Blue|Visit \d+)$/.test(t.t)) root.querySelector('[data-t145-n="'+t.n+'"]').setAttribute('data-t145-own','');
    return {root:box(root),ground:s.backgroundColor,line:s.borderTopColor,lineWidth:parseFloat(s.borderTopWidth),corner:s.borderTopLeftRadius,
      view:{w:innerWidth,h:innerHeight},texts,tables,
      lists:all(root,'select,[role=combobox],button[aria-haspopup=listbox]').map(e=>({n:mark(e),box:box(e),
        picked:e.matches('select')?(e.selectedOptions[0]?.text||'').trim():text(e),
        options:e.matches('select')?[...e.options].filter(o=>!o.hidden).map(o=>o.text.trim()):[]})),
      buttons:all(root,'button,[role=button]').filter(e=>e.getAttribute('aria-haspopup')!=='listbox').map(e=>({n:mark(e),t:text(e),box:box(e),off:off(e),ground:css(e).backgroundColor,opacity:css(e).opacity})),
      saves:all(document,'${areaSelector} [data-l11-save]').filter(e=>!root.contains(e)).map(e=>({off:off(e),ground:css(e).backgroundColor,opacity:css(e).opacity}))};
  })()`);
}
async function win(p: Page): Promise<Win> {
  const w = await look(p);
  check(w, "The window Copy plan is not open", (await p.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 300));
  return w;
}
/** Waits until the window is as wanted, at most `ms`. What stands there then is judged by the case itself. */
async function until(p: Page, want: (w: Win | null) => boolean, ms = 8000) {
  const end = Date.now() + ms;
  while (!want(await look(p)) && Date.now() < end) await pause(100);
  await frame(p);
}
async function openCopy(p: Page) {
  await once(button(plan(p), "Copy plan"), "Copy plan button");
  await button(plan(p), "Copy plan").click();
  await until(p, w => !!w && w.lists.some(l => l.options.some(o => /^Summer\b/.test(o))));
}
async function choose(p: Page, n: number, option: RegExp) {
  const list = p.locator(at(n));
  if (await list.evaluate((e: any) => e.matches("select"))) {
    const index = await list.evaluate((e: any, source) => [...e.options].findIndex((o: any) => new RegExp(source).test(o.text.trim())), option.source);
    check(index >= 0, "The list offers no " + option, await list.locator("option").allTextContents());
    await list.selectOption({index});
  } else {
    await list.click();
    await shown(p, "[role=option]").filter({hasText: option}).first().click();
  }
  await frame(p);
}
async function pickFunnel(p: Page) {
  const w = await win(p), list = w.lists.find(l => l.options.some(o => /^Summer\b/.test(o))) ?? w.lists[0];
  check(list, "No list of saved funnels in the window", brief(w));
  await choose(p, list.n, /^Summer\b/);
  await until(p, x => !!x && x.lists.length >= 4 && x.tables.some(t => t.rows.length > 0));
}
async function matchAll(p: Page, ready = true) {
  for (const [from, to] of [[LONG, /^Pine\b/], ["Shop", /^Shop\b/], ["Address", /^Details\b/]] as const) {
    const w = await win(p), name = nameOf(w, from), lists = name ? beside(w, name) : [];
    check(name && lists.length === 1, "No single list beside " + from, brief(w));
    await choose(p, lists[0]!.n, to);
  }
  if (ready) await until(p, w => !!w && one(w, "Copy")?.off === false);
}
async function closed(p: Page) {
  await until(p, w => w === null, 5000);
  const w = await look(p);
  check(!w, "The window must close after Copy", w && brief(w));
}
type Session = {
  stage: Stage; p: Tab; edit: string; summer: string; stored: Plan; read(): Promise<Plan>; readSummer(): Promise<Plan>; readonly writes: string[];
  close(): Promise<void>;
};
async function fresh(width: number, removed = false): Promise<Session> {
  const stage = await openStage({runtimeAssets: true, seedOffers: false, usVisitor: true, ordinaryBrowser: true});
  const open = () => stage.open(width, width === 390 ? 844 : 900);
  try {
    const section = (name: string) => stage.section(name, [
      {type: "QuestionHeadline", question_id: "title", props: {text: name}},
      {type: "TextBlock", question_id: "line", props: {role: "body", text: name + " text"}},
      {type: "ContinueButton", question_id: "go", props: {label: "Continue"}},
    ], {vertical: "life"});
    const make = async (name: string, first: string, own: string) => {
      const quote = await stage.send("POST", "/quotes", {quote_name: name, activity: "quote_funnel", verticals: ["life"], status: "draft"});
      const id = String(quote.public_id), shared = "/quotes/" + id + "/shared-page";
      if (!(await stage.send("GET", shared)).shared_page) await stage.send("POST", shared, {});
      await stage.send("PUT", shared, {slots: [{kind: "fixed", section_id: await section(first)}]});
      const ownId = await section(own);
      await stage.pages(quote.funnels[0].variants[0].public_id, [ownId]);
      return {id, variant: quote.funnels[0].variants[0].public_id, own: ownId, path: "/dyn/l11/quotes/" + id + "/connectors"};
    };
    const spring = await make("Spring", "Welcome", "Details"), summer = await make("Summer", "Hello", "Address");
    const edit = list + "/" + spring.id + "/edit";
    const read = async (): Promise<Plan> => (await stage.send("GET", spring.path)).plan;
    const readSummer = async (): Promise<Plan> => (await stage.send("GET", summer.path)).plan;
    const p = await open();
    await p.goto(edit);
    await data(p);
    await addConnection(p, "Amplitude", "Pine");
    await addConnection(p, "Google Ads", "Shop");
    await showGrid(p);
    check(!(await read()).some(r => r.cells.length), "Unexpected default events", await read());
    for (const name of ["Start", "Red", "Blue"]) await addEvent(p, name);
    const stored = await read(), cells = stored.flatMap(r => r.cells);
    check(cells.length === 3 && ["Start", "Red", "Blue"].every(e => cells.filter(c => c.event === e).length === 1), "Unexpected stored fixture", stored);

    // Summer: what the editor itself sent for Spring, with ids of its own.
    const sent = writesIn(p).filter(w => w.method === "PUT" && connectors.test(w.path)).map(w => JSON.parse(w.body) as Record<string, unknown>);
    const theirs = await stage.send("GET", summer.path) as Record<string, unknown>;
    let text = JSON.stringify(Object.assign({}, ...sent, {plan: stored}));
    for (const id of new Set(cells.map(c => c.connector_id))) {
      check(sent.some(b => JSON.stringify({...b, plan: null}).includes(id)), "Set-up: connection id not among what was sent", {id, sent});
      text = text.replaceAll(id, crypto.randomUUID());
    }
    const body = JSON.parse(text.replaceAll('"Pine"', JSON.stringify(LONG))) as Record<string, unknown> & {plan: Plan};
    for (const k of Object.keys(body)) if (typeof body[k] !== "object" && k in theirs) body[k] = theirs[k];
    const start = body.plan.flatMap(r => r.cells).find(c => c.event === "Start")!;
    start.rules = {...start.rules, screens: [summer.own]};
    const extra = removed ? await section("Second address") : null;
    if (extra) {
      await stage.pages(summer.variant, [summer.own, extra]);
      start.rules.screens = [summer.own, extra];
    }
    await stage.send("PUT", summer.path, body);
    if (extra) await stage.pages(summer.variant, [await section("Replacement")]);
    const now = await stage.send("GET", summer.path);
    const got = (now.plan as Plan).flatMap(r => r.cells);
    check(got.length === 3 && JSON.stringify(now).includes(LONG) && equal(got.find(c => c.event === "Start")?.rules?.screens, start.rules.screens) &&
      !got.some(c => cells.some(o => o.connector_id === c.connector_id)), "Set-up: Summer is not stored as wanted", {now, body});

    p.sent.length = 0;
    await reload(p);
    const everything = button(plan(p), /^\s*All moments\s*$/i);
    if (await everything.count()) await everything.first().click();
    await frame(p);
    return {stage, p, edit, summer: summer.id, stored, read, readSummer,
      get writes() { return writesIn(p).map(w => w.method + " " + w.path + " " + w.body.slice(0, 300)); },
      async close() {
        await stage.close();
        check(!stage.partner.length, "Unexpected partner request", stage.partner.map(line => line.split(" ")[0]));
      }
    };
  } catch (e) { await stage.close(); throw e; }
}

const list = EDITOR + "/admin/leadgen/quotes";
const connectors = /\/dyn\/l11\/quotes\/[^/]+\/connectors$/;
const areaSelector = '.lg-qpanel[data-panel="dyn-connectors"]';
const plan = (p: Page) => shown(p, areaSelector);
const momentTable=(p:Page)=>shown(plan(p),"table,[role=table]").filter({
  has:shown(p,"thead th,th[scope=col],[role=columnheader]").filter({hasText:/^\s*Moment\b/i})
});
const save = (p: Page) => shown(p, "[data-l11-save]").or(button(p, /^Save (?:plan|event plan|connections)$/i)).first();
const status = (p: Page) => shown(p, "[data-l11-status]");
const grid = (p:Page) => shown(plan(p), "table,[role=table]").filter({has:p.locator("tbody tr > *:nth-child(2), [role=row] > [role=cell]:nth-child(2)")});
const event = (p:Page, name:string) => button(grid(p), name);
const editor = (p:Page) => button(p,"Save cell").locator(
  'xpath=ancestor::*[.//input[@name="event"] or .//input[@aria-label="Event name"] or .//label[contains(.,"Event name")]][1]');
const nameBox = (p:Page) => shown(p, 'input[name=event]').or(p.getByRole("textbox",{name:/^Event name$/i})).filter({visible:true});
const onlyWhen = (cell: Locator) => shown(cell,"summary,button,[aria-expanded]").filter({hasText:/^Only when\b/i});
const fieldNames = (cell: Locator) => shown(cell,'[name=field_name]').or(cell.getByRole("textbox",{name:/^Field$/i})).filter({visible:true});
const saved = (p:Page) => status(p).filter({hasText:/^\s*Saved\.?\s*$/i});
const putReply = (p:Page) => p.waitForResponse(r=>connectors.test(new URL(r.url()).pathname) && r.request().method()==="PUT",{timeout:10_000});
async function data(p:Page) {
  const tab = shown(p,'[data-insp-screen="scr-event-plan"]');
  for(let i=0;i<4 && !await tab.count();i++) {
    await openPlace(p,"dyn-connectors");
    await tab.waitFor({timeout:600}).catch(()=>{});
  }
  await tab.waitFor();
  await p.evaluate("document.fonts.ready");
  await frame(p);
}
async function showGrid(p:Page) {
  // A two-column list on the Connections screen isn't the Moment table.
  if (!await momentTable(p).count()) await shown(p,'[data-insp-screen="scr-event-plan"]').click();
  await momentTable(p).waitFor();
  await grid(p).waitFor();
  await frame(p);
}
async function reload(p:Page) {
  await p.reload({waitUntil:"load"});
  await data(p);
  await showGrid(p);
}
function writesIn(p:Tab) {
  return p.sent.filter(w=>!/preview|\/plan\b|check-save|double-count|compare/.test(w.path));
}
async function commitPlan(p:Tab, start:number) {
  await frame(p);
  check(writesIn(p).length===start, "Done or Save cell wrote before Save", writesIn(p));
  const [answer] = await Promise.all([putReply(p),save(p).click()]);
  check(answer.ok(), "Connectors Save failed", [answer.status(),await answer.text()]);
  await shown(p, "[data-l11-status], [role=status], .lg-editor-head").filter({hasText:/Saved\b/i}).first().waitFor();
  await frame(p);
  check(writesIn(p).length===start+1, "Expected just one Save", writesIn(p));
}
async function addConnection(p:Tab, kind:string, name:string) {
  const n = writesIn(p).length;
  await shown(p,"[data-l11-add]").click();
  await button(shown(p,"[data-l11-picker]"),kind).click();
  const settings = shown(p,"[data-l11-editor]");
  await settings.locator("input[name=name]").fill(name);
  if (kind==="Google Ads") await settings.locator("input[name=tag_id]").fill("AW-123456");
  await button(settings,"Done").click();
  await settings.waitFor({state:"hidden"});
  await commitPlan(p,n);
}
async function choice(cell:Locator, name:RegExp) {
  const pick = button(cell,name);
  if (await pick.count()) return pick.click();
  const opts = shown(cell,"select").filter({has:cell.page().locator("option").filter({hasText:name})});
  await once(opts,"list offering "+name);
  const opt = opts.locator("option").filter({hasText:name});
  await opts.selectOption({index:await opt.evaluate((e:any)=>e.index)});
}
async function addEvent(p:Tab, name:string) {
  const n = writesIn(p).length, pine = name==="Start";
  const table=await readTable(p);
  const row=table.rows.find(r=>isMoment(r,pine?"Funnel started":"Purchase"));
  const column=table.heads.indexOf(pine?"pine":"shop");
  check(row && column>0,"Set-up crossing missing",table);
  await button(crossing(p,row,column),"+").click();
  const cell=editor(p);
  await nameBox(p).fill(name);
  if(pine) await choice(cell,/^Event$/i);
  await button(cell,/^\+?\s*Add field$/i).click();
  if(pine) await fieldNames(cell).fill("Colour");
  else await choice(cell,/^transaction[ _]id$/i);
  if (!await shown(cell,'select[name=source_kind],button').filter({hasText:/Fixed value/i}).count())
    await openFieldOptions(cell);
  await choice(cell,/^Fixed value$/i);
  await shown(cell,"input[name=fixed]").or(cell.getByRole("textbox",{name:/^Fixed value$/i})).fill(pine?"Gold":"Order1");
  await button(cell,"Save cell").click();
  await event(p,name).waitFor();
  await commitPlan(p,n);
}
async function openFieldOptions(cell:Locator) {
  const more=shown(cell,"details:not([open]) > summary").filter({hasNotText:/^Only when/i});
  for(let i=0;i<6 && await more.count();i++) await more.first().click();
}
type Plan = {moment:string; cells: {event:string;rules?:{screens?:string[]};fields:{name:string;source:{const?:string}}[];op?:string;connector_id:string}[]}[];
type Moment = {id:string;name:string;index:number;cells:{events:string[];plus:number}[]};
type Matrix = {heads:string[];rows:Moment[];white:boolean;wide:number;blocked:string[]};
const isMoment = (r:Moment, label:string) => r.name.toLowerCase()===label.toLowerCase();
const crossing=(p:Page,row:Moment,col:number)=>shown(grid(p),"tr,[role=row]").nth(row.index)
  .locator(":scope > :is(th,td,[role=cell],[role=rowheader])").filter({visible:true}).nth(col);
async function readTable(p:Page, reach=false):Promise<Matrix> {
  return grid(p).evaluate((table:any,probe)=>{
    const win=globalThis as any, doc=win.document;
    const visible=(e:any)=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().width>1;
    const all=(e:any,s:string):any[]=>[...e.querySelectorAll(s)].filter(visible);
    const cells=(r:any)=>all(r,":scope > :is(th,td,[role=columnheader],[role=rowheader],[role=cell])");
    const rows=all(table,"tr,[role=row]");
    const head=rows.find(r=>r.closest("thead") || r.querySelector("[role=columnheader]")) ?? rows[0];
    const label=(e:any)=>{
      const walker=doc.createTreeWalker(e,4), texts:string[]=[];
      for(let t;t=walker.nextNode();) {
        if(!visible(t.parentElement)||t.parentElement.closest("input,select,svg,[role=switch]")) continue;
        const v=t.textContent.trim();
        if (/[\p{L}\p{N}]/u.test(v) && !/^(Row|Column) (on|off)$/i.test(v)) texts.push(v);
      }
      return texts[0]??"";
    };
    const blocked:string[]=[];
    const test=(e:any,where:string)=>{
      if(!probe)return;
      e.scrollIntoView({block:"center",inline:"center",behavior:"instant"});
      const b=e.getBoundingClientRect(), x=b.left+b.width/2, y=b.top+b.height/2;
      const top=doc.elementFromPoint(x,y);
      if(!e.contains(top)||e.disabled||e.getAttribute("aria-disabled")==="true")
        blocked.push(where+" covered or disabled: "+(top?.outerHTML??"outside").slice(0,140));
    };
    const heads=cells(head).map(e=>{test(e,label(e));return label(e).toLowerCase();});
    const moments:Moment[]=[];
    rows.forEach((r,index)=>{
      const entries=cells(r);
      if(r===head || entries.length<2 || entries[0].colSpan>1)return;
      const name=label(entries[0]);
      test(entries[0],name);
      moments.push({index,name,id:r.getAttribute("data-l11-moment")||r.getAttribute("data-moment")||"",
        cells:entries.slice(1).map((td,i)=>{
          const buttons=all(td,"button,a,[role=button]").filter(e=>!e.closest("[role=menu]"));
          const names=buttons.map(e=>String(e.innerText).trim().replace(/\s*when$/i,""));
          buttons.forEach((e,j)=>test(e,[name,heads[i+1],names[j]].join(" / ")));
          return {plus:names.filter(x=>x==="+").length,events:names.filter(t=>/^(Start|Red|Blue)$/.test(t))};
        })});
    });
    let white=false;
    for(let e=table;e;e=e.parentElement){
      const bg=win.getComputedStyle(e).backgroundColor;
      if(bg!=="rgba(0, 0, 0, 0)") {white=bg==="rgb(255, 255, 255)";break;}
    }
    return {heads,rows:moments,white,wide:doc.documentElement.scrollWidth-win.innerWidth,blocked};
  },reach);
}

export { fresh, button, frame, shown, win, openCopy, pickFunnel, matchAll, closed, showGrid, grid, plan, reload };
export { choice, openFieldOptions };
