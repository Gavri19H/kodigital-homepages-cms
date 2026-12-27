import { API, EDITOR, openStage, type Tab } from "./t39-stage";
import { openPlace } from "./quote-tabs";
import type { Locator, Page } from "playwright";
import { picture } from "./cms-design";

function check(ok: unknown, message: string, seen: unknown): asserts ok {
  if (!ok) throw new Error(message + " — " + JSON.stringify(seen));
}
async function once(item: Locator, what: string) {
  const count = await item.count();
  check(count === 1, "Expected one visible " + what, {count, texts: await item.allInnerTexts()});
}
const shown = (area: Page | Locator, css: string) => area.locator(css).filter({visible:true});
const words = (area: Page | Locator, text: string | RegExp) => area.getByText(text, {exact:true}).filter({visible:true});
const button = (area: Page | Locator, text: string | RegExp) =>
  shown(area, "button, a, [role=button], summary, [role=tab]").filter({
    hasText:typeof text==="string"?new RegExp("^\\s*"+text.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")+"\\s*$"):text,
  });
const frame = (p: Page) => p.evaluate("new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))");
const list = EDITOR + "/admin/leadgen/quotes";
const connectors = /\/dyn\/l11\/quotes\/[^/]+\/connectors$/;
const areaSelector = '.lg-qpanel[data-panel="dyn-connectors"]';
const plan = (p: Page) => shown(p, areaSelector);
const momentTable=(p:Page)=>shown(plan(p),"table,[role=table]").filter({
  has:shown(p,"thead th,th[scope=col],[role=columnheader]").filter({hasText:/^\s*Moment\b/i})
});
const save = (p: Page) => shown(p, "[data-l11-save]");
const status = (p: Page) => shown(p, "[data-l11-status]");
const grid = (p:Page) => shown(plan(p), "table,[role=table]").filter({has:p.locator("tbody tr > *:nth-child(2), [role=row] > [role=cell]:nth-child(2)")});
const event = (p:Page, name:string) => button(grid(p), name);
const editor = (p:Page) => button(p,"Save cell").locator(
  'xpath=ancestor::*[.//input[@name="event"] or .//input[@aria-label="Event name"] or .//label[contains(.,"Event name")]][1]');
const nameBox = (p:Page) => shown(p, 'input[name=event]').or(p.getByRole("textbox",{name:/^Event name$/i})).filter({visible:true});
const fieldNames = (cell: Locator) => shown(cell,'[name=field_name]').or(cell.getByRole("textbox",{name:/^Field$/i})).filter({visible:true});
const saved = (p:Page) => status(p).filter({hasText:/^\s*Saved\.?\s*$/i});
const putReply = (p:Page) => p.waitForResponse(r=>connectors.test(new URL(r.url()).pathname) && r.request().method()==="PUT",{timeout:10_000});
async function data(p:Page) {
  const tab = shown(p,'[data-insp-screen="scr-event-plan"]');
  await openPlace(p,"dyn-connectors");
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
  await saved(p).waitFor();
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

// Short fixed choices may be either a bar or a visible list. Never pick through the hidden select.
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
  const table=grid(p);
  const row=shown(table,"tbody tr").filter({has:words(p,pine?/^Funnel started$/i:/^Purchase$/i)});
  const heads=await shown(table,"thead th").allInnerTexts();
  const col=heads.findIndex(t=>t.toLowerCase().includes(pine?"pine":"shop"));
  check(col>0 && await row.count()===1,"Missing event crossing",{heads,rows:await table.innerText()});
  await button(shown(row,":scope > :is(td,th)").nth(col),"+").click();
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

type Plan = {moment:string; cells: {event:string;fields:{name:string;source:{const?:string}}[];op?:string;connector_id:string}[]}[];
async function openFieldOptions(cell:Locator) {
  const more=shown(cell,"details:not([open]) > summary").filter({hasNotText:/^Only when/i});
  for(let i=0;i<6 && await more.count();i++) await more.first().click();
}

export { check, shown, words, button, frame, plan, grid, save, event, nameBox, data, reload, list };
export const settings = (p:Page) => p.getByRole("button",{name:/\bSave settings\b/i})
  .or(button(p,/^\s*Save settings\b/i)).or(shown(p,'[title="Save settings" i]')).filter({visible:true});
export const dots = (p:Page) => shown(p,".lg-editor-head .studio-unsaved");
export const LINE="Save not confirmed. Try again.";
export const LONG="Changed in another window. Copy your change, reload, then save again.";
export const refused="Check the funnel.";
export type Answer="lost"|"half"|"503"|"404"|"ok";
export type Trial=Awaited<ReturnType<typeof fresh>>;

export async function fresh(width:number, empty=false) {
  const stage = await openStage({runtimeAssets:true,seedOffers:false,usVisitor:true,ordinaryBrowser:true});
  const open=()=>stage.open(width,width===390?844:900);
  try {
    const section=(name:string)=>stage.section(name,[
      {type:"QuestionHeadline", question_id:"title",props:{text:name}},
      {type:"TextBlock",question_id:"line",props:{role:"body",text:name+" text"}},
      {type:"ContinueButton",question_id:"go",props:{label:"Continue"}},
    ],{vertical:"life"});
    const welcome=await section("Welcome"), details=await section("Details");
    const quote=await stage.send("POST","/quotes",{quote_name:"Spring",activity:"quote_funnel",verticals:["life"],status:"draft"});
    const id=quote.public_id, variant=quote.funnels[0].variants[0].public_id;
    const shared="/quotes/"+id+"/shared-page";
    if(!(await stage.send("GET",shared)).shared_page) await stage.send("POST",shared,{});
    await stage.send("PUT",shared,{slots:[{kind:"fixed",section_id:welcome}]});
    await stage.pages(variant,[details]);
    const edit=list+"/"+id+"/edit";
    const path=API+"/dyn/l11/quotes/"+id+"/connectors";
    async function read() {
      const r=await stage.ask(path,{method:"GET"});
      const tag=r.headers.get("etag");
      check(r.ok && tag,"GET connectors needs an ETag",[r.status,tag]);
      return {tag,plan:(await r.json() as {plan:Plan}).plan};
    }
    const p=await open();
    p.setDefaultTimeout(4500);
    if(!empty) {
      await p.goto(edit);
      await data(p);
      await addConnection(p,"Amplitude","Pine");
      await addConnection(p,"Google Ads","Shop");
      await showGrid(p);
      for(const name of ["Start","Red","Blue"]) await addEvent(p,name);
    }
    await p.goto(list);
    const link=shown(p,'a[href="'+new URL(edit).pathname+'"]');
    await link.waitFor();
    const before=empty?{tag:"",plan:[] as Plan}:await read();
    const puts:{body:string;match:string|undefined;status:number;answer:string;changes:number}[]=[];
    // Count real writes, even an UPDATE that sets the same value.
    stage.db.exec(`CREATE TEMP TABLE t216_writes(n INTEGER);
      CREATE TEMP TRIGGER t216_update AFTER UPDATE ON leadgen_dyn_quote_settings
        WHEN NEW.area='connectors' BEGIN INSERT INTO t216_writes VALUES(1); END;
      CREATE TEMP TRIGGER t216_insert AFTER INSERT ON leadgen_dyn_quote_settings
        WHEN NEW.area='connectors' BEGIN INSERT INTO t216_writes VALUES(1); END;`);
    const changes=()=>Number((stage.db.prepare("SELECT count(*) AS n FROM t216_writes").get() as {n:number}).n);
    const next:{answer:Answer}={answer:"ok"};
    // Playwright buffers fulfill(). Expose the interrupted body as an errored
    // browser stream after the one byte, even if Chromium ignores Content-Length.
    await p.addInitScript(`{
      const fetchReal=window.fetch;
      window.fetch=async (...args)=>{
        const r=await fetchReal(...args);
        if(!r.headers.has('x-t216-cut'))return r;
        const bytes=await r.arrayBuffer();
        let sent=false;
        return new Response(new ReadableStream({pull(c){
          if(sent)c.error(new TypeError('network error'));
          else {sent=true;c.enqueue(new Uint8Array(bytes))}
        }},{highWaterMark:0}),{status:r.status,headers:r.headers});
      }
    }`);
    await p.route(u=>u.pathname===path,async route=>{
      const r=route.request();
      if(r.method()!=="PUT")return route.fallback();
      const how=next.answer;
      next.answer="ok";
      const headers=await r.allHeaders(), body=r.postData()??"";
      const put={body,match:headers["if-match"],status:0,answer:"",changes:0};
      puts.push(put);
      const count=changes();
      const reply=how==="404"||how==="503" ? new Response("x".repeat(200),{status:Number(how)}) :
        await stage.ask(path,{method:"PUT",headers,body});
      put.changes=changes()-count;
      put.status=reply.status;
      put.answer=await reply.text();

      const h=Object.fromEntries(reply.headers);
      let payload=put.answer;
      if(how==="lost"){
        h["content-length"]=String(Buffer.byteLength(payload));
        h["x-t216-cut"]="yes";
        payload=payload.slice(0,1);
      } else if(how==="half"){
        payload=payload.slice(0,Math.floor(payload.length/2));
        h["content-length"]=String(Buffer.byteLength(payload));
      }
      await route.fulfill({status:put.status,headers:h,body:payload});
    });
    async function enter() {
      await Promise.all([p.waitForURL(u=>u.pathname===new URL(edit).pathname,{waitUntil:"load"}),link.click()]);
      await p.evaluate("document.fonts.ready");
      await frame(p);
    }
    async function openPlan() {
      await enter();
      await data(p);
      await showGrid(p);
      p.sent.length=0;
    }
    async function rename(old:string,name:string){
      await event(p,old).click();
      await nameBox(p).fill(name);
      await button(p,"Save cell").click();
      await event(p,name).waitFor();
      await frame(p);
    }
    async function press(top:boolean,answer:Answer) {
      next.answer=answer;
      const target=top?settings(p):save(p);
      const onPlan=top || await momentTable(p).count()>0;
      const n=puts.length;
      check(await target.count()===1 && await target.isEnabled(),"Save unavailable",{top,seen:await p.locator("body").innerText()});
      const [res]=await Promise.all([putReply(p),target.click()]);
      await res.finished();
      check(puts[n]?.status,"No connectors reply",puts.map(w=>w.status));
      // Save settings can finish updating its line after the PUT has ended.
      const deadline=Date.now()+5000;
      const ready=async (action:Locator)=>await action.count()===1 && await action.isEnabled();
      const receipt=words(target.locator(top?"../..":".."),top?"Saved.":"Saved");
      const failure=answer==="404"?words(p,refused):p.getByText(LINE).filter({visible:true});
      do {
        const body=await p.locator("body").innerText();
        if(answer==="ok"){
          if(await receipt.count()===1 && !body.includes(LINE) && !body.includes(refused) && !await dots(p).count())return;
        } else if((answer==="404" ? await failure.count()===1 && body.split(refused).length===2 : await failure.count()>0)
          && await ready(save(p)) && (!onPlan || await ready(settings(p))))return;
        await new Promise(resolve=>setTimeout(resolve,40));
      } while(Date.now()<deadline);
      check(false,"Save result not visible within 5 seconds",{top,answer,body:await p.locator("body").innerText(),puts});
    }
    async function close() {
      await stage.close();
      check(!stage.partner.length,"Unexpected partner request",stage.partner.length);
    }
    return {stage,p,enter,openPlan,read,before,puts,rename,press,close,id};
  } catch(e){await stage.close();throw e;}
}

export async function trial(width:number,screen:string,run:(s:Trial)=>Promise<void>) {
  const s=await fresh(width);
  try {
    await s.openPlan();
    await run(s);
  } catch(e) {
    await picture(s.p,screen+"-red");
    throw e;
  } finally {await s.close();}
}

export function changed(s:Trial,old:string,name:string){
  const plan=structuredClone(s.before.plan);
  const matches=plan.flatMap(r=>r.cells).filter(c=>c.event===old);
  check(matches.length===1,"Expected one "+old,plan);
  matches[0]!.event=name;
  return plan;
}

// Measure actual painted bounds, including clipped ancestors and occlusion.
export async function bounds(item:Locator){
  return item.evaluateAll(es=>es.map((e:any)=>{
    const w=globalThis as any,d=w.document,s=w.getComputedStyle(e);
    const b=e.getBoundingClientRect(),r=d.createRange();
    r.selectNodeContents(e);
    const lines=[...r.getClientRects()].filter((q:any)=>q.width>0);
    const blocked:string[]=[];
    for(const x of [b.left+4,b.left+b.width/2,b.right-4])for(const y of [b.top+3,b.top+b.height/2,b.bottom-3]){
      const hit=d.elementFromPoint(x,y);
      if(!hit||(!e.contains(hit)&&!hit.contains(e)))blocked.push(hit?.tagName??"outside");
    }
    return {text:e.innerText,x:b.left,y:b.top,right:b.right,bottom:b.bottom,height:b.height,
      ink:s.color,weight:s.fontWeight,font:s.fontFamily,size:s.fontSize,ground:s.backgroundColor,
      lines:new Set(lines.map((q:any)=>Math.round(q.top))).size,blocked,
      whole:b.left> -1 && b.top> -1 && b.right<w.innerWidth+1 && b.bottom<w.innerHeight+1 &&
        e.scrollWidth<=e.clientWidth+1 && !blocked.length && e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})};
  }));
}
export async function sight(p:Page,top:boolean,message:string) {
  const [upper,lower,line,scroll]=await Promise.all([bounds(settings(p)),bounds(save(p)),bounds(words(p,message)),
    p.evaluate("([scrollX,scrollY])") as Promise<number[]>]);
  const a=(top?upper:lower)[0],b=line[0],mobile=p.viewportSize()!.width===390;
  const beside=a && b && b.right<=a.x && b.bottom>a.y && b.y<a.bottom;
  const below=a && b && b.y>=a.bottom;
  const above=a && b && message===LONG && b.lines===2 && b.bottom<=a.y;
  const gap=a && b && (beside?a.x-b.right:below?b.y-a.bottom:a.y-b.bottom);
  const near=!!(b && b.lines<=(mobile?2:1) && (mobile?(top?below:beside||below||above):beside) && gap!==undefined && gap>=3 && gap<=16);
  const whole=[upper,lower,line].every(box=>box.length===1 && box[0]!.whole) && scroll.every(n=>n===0);
  return {upper,lower,line,scroll,whole,near,gap};
}
