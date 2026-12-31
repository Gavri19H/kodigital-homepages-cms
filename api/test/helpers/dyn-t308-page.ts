// T308. T226's isolated funnels, one part in each. Geometry is in the frame's own CSS pixels.
import { byName, settle } from "./dyn-t308-pieces";
import { readFileSync, mkdirSync } from "node:fs";
import { API, editSection } from "./t39-stage";
import { editor, go_on, openStage, save, text, type Obj, type Stage, type Tab } from "./t41-stage";
import { loadFixture, type Fixture } from "./dyn-look-p05-fixture-load";
import { markOlderEngine } from "./dyn-look-engine-marker";
import { png } from "./media-browser";
if (process.env.HAND_PICTURES) process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;
export { save, type Obj, type Stage, type Tab };
export const N = JSON.stringify;
export const panel = ".studio-cell-inspector", phone = "#lg-studio-canvas-frame";
export const js = <T>(p: Tab, script: string) => p.evaluate(script) as Promise<T>;
export const frames = (p: Tab) => js(p, "new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))");
const fixture = () => JSON.parse(readFileSync(new URL("../fixtures/dyn-look-p05-allparts.json", import.meta.url), "utf8")) as Fixture;
export const PARTS = fixture().screens.map(x => x.entry).filter(e => e.startsWith("part-") && !["part-defaults","part-answers-table"].includes(e));

export interface One { entry: string; q: string; id: string; edit: string; slug: string; funnel: string }
export const beside=["part-button","part-card","part-create-account","part-email","part-picture"];
export const custom=["part-button","part-card","part-create-account","part-email","part-sticky"];
export async function world(entries: readonly string[], touch = false) {
  const s = await openStage({ seedOffers: false, usVisitor: true, runtimeAssets: true, ordinaryBrowser: true, hasTouch: touch });
  try {
    await s.env.MEDIA.put("allparts/right.webp",new Blob([new Uint8Array(png(800,240))],{type:"image/png"}),{httpMetadata:{contentType:"image/png"}});
    const sample = fixture(), of = (e: string) => (sample.screens.find(x => x.entry === e)!.section.content_json as Obj).components as Obj[];
    const qids = new Map<string,string>(), parts = new Map<string,One>(), failed=new Map<string,string>();
    // Only these sections are used. The all-parts quote's rules refer to unrelated screens
    // and otherwise make every save validate the entire catalogue again.
    sample.settings={};
    sample.screens=sample.screens.filter(x=>entries.includes(x.entry)||x.entry==="part-headline");
    // Keep Button in two funnels for the confirmation paths. Each other part has its own host below.
    for(const x of sample.screens)if(x.entry!=="part-button"&&x.entry!=="part-headline")x.placed=false;
    for (const e of entries) {
      const c = of(e); qids.set(e, c[1]!.question_id);
      const a = c[1]!;
      const settings=a.props?.dyn;
      if(settings){
        delete settings.limit;
        // With no toast settings left, Auto/Auto removes its canvas preview entirely.
        if(e==="part-answer-toast")settings.answer_toast={position:"bottom"};
        // A fixed card, minimum or picture height can mask the preset on an individual answer.
        if(settings.choice_look)for(const key of ["card_width","card_height","min_height","picture_height"])delete settings.choice_look[key];
        if(e==="part-loading-steps")delete a.props.steps_not_started; // Keep the list stable while its progress animates.
        if(e==="part-text")delete settings.text_look.box_width; // Otherwise Full hugs the words.
        if(e==="part-scratch")delete settings.scratch.size; // Otherwise the scratch card itself uses only 80%.
        if(e==="part-checkout")delete settings.checkout_width; // Remove the independent narrow desktop card cap.
        if(e==="part-legal")delete settings.stick;
        if(e==="part-email")delete settings.field_appearance;
        if(e==="part-beforeafter"){delete settings.compare.height_px; Object.assign(settings.compare,{look:"slider",caption_weight:"bold"});}
      }
      if(beside.includes(e)) c.splice(e==="part-create-account"?c.length:2,0,text("sibling","Next part"));
      if(e==="part-popup"||e==="part-exit-offer"){
        const look=(sample.screens.find(x=>x.entry===e)!.section.dyn as Obj).popup_part;
        delete look.nudge;
      }
      if(e==="part-create-account"){
        const form=(sample.screens.find(x=>x.entry===e)!.section.dyn as Obj).create_account;
        for(const k of ["enter","start","delay_s","loop","nudge","pull_up"])delete form[k];
      }
      if (a.layout) { delete a.layout.nudge_x; delete a.layout.nudge_y; }
      if (a.design_overrides?.size) delete a.design_overrides.size.width;
      if (e==="part-picture" || e==="part-beforeafter") {
        a.props.logoMediaId = a.props.logoMediaId.replace("22160%22","22800%22").replace("2248%22","22240%22");
        delete a.props.dyn.picture;
      }
      if (e==="part-card") { delete a.props.dyn.card_detail; delete a.props.dyn.pull_up; delete a.layout.align; delete a.props.width; delete a.props.dyn.limit; }
      // Let the button fill its slot even when Full needs no wrapper.
      if (e==="part-button") { delete a.props.dyn.stick; a.props.dyn.button_look={width:"full"}; }
      if (e === "part-number") { delete c[1]!.props.dyn; delete c[1]!.props.unit; }
      // The plain date field: its wheels hide the box that carries the part's id and stay in sight (S0:MOTION-WHOLE-PART).
      if (e === "part-date") delete c[1]!.props.dyn.date_look;
      if (c[1]!.props?.dyn) delete c[1]!.props.dyn.motion;
    }
    const ids = await loadFixture(async (method, path, body) => {
      const r = await s.ask(API + path, { method, headers: { "content-type": "application/json" }, body: N(body) });
      return { status: r.status, text: await r.text() };
    }, sample, id => markOlderEngine(s.db as never, id));
    for (const entry of entries) try {
      const own = ids.sections[entry]!, slug = "m-" + entry;
      const last = await s.section("Finish " + entry, [text("done", "Done"), go_on("finish")], { activity: "Sample", vertical: "Sample" });
      const made = await s.send("POST", "/quotes", { quote_name: "M " + entry, funnel_name: "M " + entry, activity: "Sample", verticals: ["Sample"], status: "active" });
      const quote = made.public_id ?? made.quote.public_id, funnel = made.funnels[0].public_id;
      const popup=/^part-(popup|exit-offer)$/.test(entry);
      const host=popup?await s.section("Start "+entry,[text("start","Start"),go_on()],{activity:"Sample",vertical:"Sample"}):own;
      await s.pages(made.funnels[0].variants[0].public_id, [host,last]);
      const engine = async () => (await s.send("GET", `/funnels/${funnel}/engine`)).dyn_engine;
      const t = await s.send("GET", `/dyn/looks-move/${funnel}/compare`).catch(() => null);
      if (t?.token) await s.send("POST", `/dyn/looks-move/${funnel}`, { token: t.token }).catch(() => {});
      if (!await engine()) throw new Error(entry + ": its funnel is not on the newer editor");
      await s.send("PUT", `/funnels/${funnel}/theme`, { theme_json: { theme_id: ids.theme } });
      if(popup)await s.send("PUT","/dyn/l7/settings?quote="+quote,{rules:[{id:entry,popup:own,once:false,trigger:{kind:"time_on_screen",seconds:1},where:[host],shape:"sheet_card",panel:"button_primary_bg"}]});
      s.link("one", quote, slug);
      parts.set(entry, { entry, q: qids.get(entry)!, id: own, edit: editSection(own, quote), slug, funnel });
    } catch(error){failed.set(entry,String(error))}
    return { s, parts, failed, close: () => s.close() };
  } catch (e) { await s.close(); throw e; }
}
export type World = Awaited<ReturnType<typeof world>>;

/* ---------- the editor ---------- */

export type Ed = Tab & { busy: Set<unknown> };

/** Let the current preview finish, including the fonts in its own document. */
export async function quiet(p: Ed) {
  for (let calm = 0, i = 0; calm < 2 && i < 80; i++) { await p.waitForTimeout(65); calm = p.busy.size ? 0 : calm + 1; }
  await js(p,`document.querySelector("${phone}").contentDocument.fonts.ready.then(()=>true)`);
  await frames(p);
}
const stands = async (p: Ed) => { await p.locator("[data-outline-current-section]").first().waitFor({ state: "attached" }); await quiet(p); };
export async function openEditor(s: Stage, one: One, width: number, before?: (p:Ed)=>Promise<void>): Promise<Ed> {
  const p = await editor(s, width) as unknown as Ed;
  p.busy = new Set(); p.setDefaultTimeout(10500); p.setDefaultNavigationTimeout(15000);
  await before?.(p);
  const mine = (r: any) => /\/admin\//.test(r.url()) && r.resourceType() !== "document";
  p.on("request", r => { if (mine(r)) p.busy.add(r); });
  p.on("requestfinished", r => { p.busy.delete(r); }); p.on("requestfailed", r => { p.busy.delete(r); });
  await p.setViewportSize({ width, height: width === 390 ? 844 : 900 });
  await p.goto(one.edit); await stands(p);
  return p;
}
export async function reload(p: Ed) { p.busy.clear(); await p.reload(); await stands(p); }
export const vis = (p: Ed, sel: string) => p.locator(`${panel} ${sel}`).filter({ visible: true });
export const words = (p: Ed) => p.locator(panel).first().innerText().then(t => t.replace(/\s+/g, " ").slice(0, 500), () => "no panel");
export async function toPanel(p: Ed) {
  await js(p, "document.fonts.ready.then(()=>true)");
  await js(p, `(()=>{const e=document.querySelector("${panel}");for(let a=e;a;a=a.parentElement)a.scrollTop=0;scrollTo(0,0);if(innerWidth===390)e.scrollIntoView({block:"start",behavior:"instant"})})()`);
  await frames(p);
}
export async function style(p: Ed, q: string, expand=true) {
  const target=q.startsWith("part-")?`[data-outline-view="${q}"]`:`[data-outline-qid="${q}"] [data-outline-row]`;
  await p.locator(target).first().evaluate((e:any)=>e.click());
  await vis(p,'[data-insp-tab-btn="Style"]').first().click();
  if(expand) await expandStyle(p);
  await settle(p);
}
export async function expandStyle(p:Ed) {
  await js(p,`(()=>{${PAGE}for(const e of root.querySelectorAll("details"))e.open=true})()`);
}
const PAGE = `
  const root=document.querySelector("${panel}"),rect=e=>e.getBoundingClientRect(),
    seen=e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&rect(e).width>1&&rect(e).height>1,
    all=(s,at=root)=>[...at.querySelectorAll(s)].filter(seen),
    clean=e=>(e.innerText??"").replace(/\\s+/g," ").trim(),
    own=e=>[...e.childNodes].filter(n=>n.nodeType===3).map(n=>n.data).join(" ").replace(/\\s+/g," ").trim(),
    hex=c=>{const m=c.match(/[\\d.]+/g);return !m||m[3]==="0"?"":"#"+m.slice(0,3).map(v=>Math.round(+v).toString(16).padStart(2,"0")).join("")},
    ink=e=>{const w=document.createTreeWalker(e,4),r=document.createRange(),o=[];for(let n;n=w.nextNode();)if(n.data.trim()&&seen(n.parentElement)){r.selectNodeContents(n);o.push(...[...r.getClientRects()].filter(b=>b.width>0))}return o},
    ground=e=>{for(let a=e;a;a=a.parentElement){const h=hex(getComputedStyle(a).backgroundColor);if(h)return h}return "#ffffff"},
    row=axis=>{
      const names=axis==="h"?["Height","Box height","Answer height"]:["Row width","Width"];
      for(const label of names){
        const candidates=[...root.querySelectorAll("[data-insp-control],[data-look-key],[data-look-preset]")].filter(e=>{
          const id=e.getAttribute("data-insp-control")||e.getAttribute("data-look-preset")||"";
          if(id.endsWith("/"+({"Height":"height","Box height":"box-height","Answer height":"answer-height","Row width":"width-in-its-row","Width":"width"})[label]))return true;
          return [...e.querySelectorAll(":scope > span,:scope > label,:scope > .form-label")].some(x=>own(x)===label&&ink(x).length);
        });
        for(const r of candidates){
          // Prefer the named steps over the exact-value selector below Box height.
          const preset=t=>/^(Auto|Small|Medium|Large|Full|Tall|Short|Extra small|Extra large|Custom.*)$/.test(t);
          const b=all("button,[role=radio]",r).filter(e=>preset(clean(e))&&!(clean(e).startsWith("Custom")&&e.disabled));
          if(b.length>1&&b.length<=5&&(axis==="h"||b.some(e=>clean(e)==="Full")))return {label,parts:b,names:b.map(clean),picked:b.filter(e=>ground(e)==="#1b3a5c").map(clean).join("+")};
          const list=all("select",r).find(e=>[...e.options].every(o=>preset(o.text.trim()))&&(label==="Box height"||[...e.options].some(o=>o.text.trim()==="Medium"))&&(axis==="h"||[...e.options].some(o=>o.text.trim()==="Full")));
          if(list)return {label,box:list,names:[...list.options].map(o=>o.text.trim()),picked:list.selectedOptions[0].text.trim()};
        }
      }
    };
`;
export interface Row { label:string; names:string[]; picked:string }
export type Axis = "h"|"w";
export async function readRow(p:Ed, axis:Axis) {
  await expandStyle(p);
  const r=await js<Row>(p,`(()=>{${PAGE}const a=row("${axis}");if(a)return {label:a.label,names:a.names,picked:a.picked}})()`);
  if(!r) throw Error("no "+axis+" in "+await js(p,`(()=>{${PAGE}return all("button,select").filter(e=>clean(e).includes("Medium")).map(e=>[e.closest("[data-insp-control]")?.getAttribute("data-insp-control"),clean(e.parentElement).slice(0,100)])})()`).then(x=>N(x)));
  return r;
}
export async function choose(p: Ed, axis:Axis, name:string) {
  const h = (await p.evaluateHandle(`(()=>{${PAGE}
    window.t308Previous=document.querySelector("${phone}").contentDocument.querySelector(".lg-question-card,[data-question-id]");
    for(const e of root.querySelectorAll("details"))e.open=true;
    const s=row("${axis}");return s?.box??s?.parts.find(e=>clean(e)===${N(name)})})()`)).asElement() as any;
  if(!h)throw Error("missing "+name+" in "+N(await readRow(p,axis)));
  if(await h.evaluate((e:any)=>e.tagName==="SELECT"))await h.selectOption({label:name});else await h.evaluate((e:any)=>e.click());
  await settle(p);
}
export type Box={width:number;height:number;dragHeight?:number;x:number;y:number;page:number;column:number;bottom:number;peer?:number[]};
const geometry = (one:One,canvas:boolean) => `(()=>{
  const d=${canvas?'document.querySelector("'+phone+'").contentDocument':'document'},w=d.defaultView;
  const find=sel=>[...d.querySelectorAll(sel)].find(e=>e.checkVisibility({checkVisibilityCSS:true})&&e.getBoundingClientRect().width);
  const part=()=>find('[data-question-id="${one.q}"],[data-lg-dyn-id="${one.q}"]');
  const entry=${N(one.entry)},account=entry==="part-create-account";
  // Follow the dialog's own content to its section even when the canvas also renders a host page.
  const el=/popup|exit-offer/.test(entry)
    ?${canvas?`part()?.closest("section")`:`find('.lg-dyn-popup-host>[data-lg-section][data-lg-section-id="${one.id}"]')`}
    :entry==="part-answer-toast"?find("[data-r6-toast-preview],[data-r6-toast],[data-l2-toast]"):part();
  if(!el)throw Error("no box for ${one.q} in "+d.body.innerText.slice(0,150));
  const overlay=/popup|exit-offer|answer-toast/.test(entry);
  // A button, label or piece of inline text can be much narrower than its row slot.
  const slot=node=>{
    const cell=node.closest(".lg-el-row > .lg-el,.lg-question-card > *");
    for(const e of [cell,node.closest("[data-account-block]"),node.closest(".lg-el"),node]){
      if(e&&e.getBoundingClientRect().width)return e;
    }
  };
  const outer=overlay?el:slot(el),rect=outer.getBoundingClientRect();
  const parent=outer.parentElement,css=w.getComputedStyle(parent);
  const column=parent.clientWidth-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight);
  // The draggable edge belongs to the individual input or answer, not the surrounding list.
  const input=/^part-(create-account|address|number|date|phone|email|name|zip|free-text|amount|car|dropdown)$/.test(entry);
  const answers=/^part-(choice|picture-answers|multi-select|yes-no|tick-box)$/.test(entry);
  const selector=input?"input:not([type=hidden]),select,textarea":answers?"[data-lg-choice]":null;
  const field=selector&&[el,...el.querySelectorAll(selector)].find(e=>e.matches(selector)&&e.checkVisibility()&&e.getBoundingClientRect().width);
  if(account&&!field)throw Error("no account box");
  // A fixed sticky bar leaves an empty placement wrapper. Only its width belongs to that wrapper.
  const height=field?field.getBoundingClientRect().height:rect.height||el.getBoundingClientRect().height;
  const sibling=find('[data-question-id="sibling"],[data-lg-dyn-id="sibling"]');
  const peer=sibling&&slot(sibling).getBoundingClientRect();
  // The Studio edge on these questions surrounds the whole part, even though
  // the named Box height steps are measured on an input inside it.
  const dragHeight=/^part-(address|name|amount)$/.test(entry)?el.getBoundingClientRect().height:undefined;
  return {width:rect.width,height,dragHeight,x:rect.x,y:rect.y,page:w.innerWidth,column,peer:peer&&[peer.left,peer.top,peer.width,peer.height],bottom:rect.bottom}
})()`;
export const measure = (p:Tab,one:One,canvas:boolean) => js<Box>(p,geometry(one,canvas));
// The bars chart grows by its tick at the moment the bar has filled: its height is read after that.
const ticks = (d: string, one: One) => one.entry==="part-bars-chart"?`!!${d}.querySelector("[data-lg-dyn-bar-tick]")&&!${d}.querySelector("[data-lg-dyn-bar-tick][hidden]")`:"true";
export async function canvas(p:Ed,one:One,mode:"Phone"|"Desktop"){
  const button=await byName(p,mode,"[data-canvas-switch]");
  await button.evaluate((e:any)=>{
    if(e.getAttribute("aria-pressed")!=="true")e.click();
    (globalThis as any).__LG_INSPECTOR__.studio.flushCanvas();
  });
  // Preview and the editor use separate requests. The previous question must actually
  // leave the frame, even if the new size will produce exactly the same rectangle.
  await p.waitForFunction(`(()=>{
    const d=document.querySelector("${phone}")?.contentDocument;
    return !window.t308Previous?.isConnected&&d?.defaultView.innerWidth===${mode==="Phone"?390:1280}&&
      !!d.querySelector("[data-question-id],[data-lg-dyn-id]")&&d.fonts.status==="loaded"
  })()`,undefined,{timeout:4000});
  // Checkout can briefly show the placeholder on a device switch while its preview is loading.
  // Wait on the frame geometry only. Unrelated background requests can stay open.
  const handle=await p.waitForFunction(`(()=>{
    const d=document.querySelector("${phone}").contentDocument;
    const box=${geometry(one,true)},key=JSON.stringify(box),t=performance.now();
    if(window.t308Key!==key||d.fonts.status!=="loaded"||!(${ticks("d",one)})){window.t308Key=key;window.t308Since=t}
    if(t-window.t308Since>=${one.entry==="part-ring-loader"?750:one.entry==="part-checkout"?500:one.entry==="part-create-account"?450:220}){delete window.t308Key;return box}
  })()`,undefined,{polling:50,timeout:3500});
  return await handle.jsonValue() as Box;
}
export async function visit(p:Tab,one:One,width:number){
    p.setDefaultTimeout(4000); p.setDefaultNavigationTimeout(7000);
    await p.goto(`https://one.test/lg/${one.slug}`,{waitUntil:"domcontentloaded"}); await p.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({state:"attached",timeout:9000});
    if(/part-(popup|exit-offer)/.test(one.entry))await p.locator(".lg-dyn-popup-host>[data-lg-section]").waitFor({timeout:4000});
    if(one.entry==="part-answer-toast"){
      await p.locator("[data-lg-choice]").first().click({timeout:2500});
      await p.locator("[data-r6-toast],[data-l2-toast]").filter({visible:true}).first().waitFor({timeout:2500});
    }
    await settle(p);
    await js(p,`(()=>{for(const a of document.getAnimations())if(a.playbackRate>0&&a.effect?.getComputedTiming().endTime<Infinity)a.finish()})()`);
    await p.waitForFunction(ticks("document",one));
    await frames(p);
    const box=await measure(p,one,false);
    if(box.page!==width)throw Error("visitor viewport "+N(box));
    return box;
}
export const picsDir = () => { const d = process.env.DESIGN_PICS; if (d) mkdirSync(d, { recursive: true }); return d; };
export { PAGE };

export const dragBox=(b:Box)=>b.dragHeight===undefined?b:{...b,height:b.dragHeight};
/** Run 52470162085: a slow page still moved when its edge was gripped. The place of the edge once it stands still. */
export async function stillBox(it:any):Promise<{x:number;y:number;width:number;height:number}|null>{
  let was="",box=await it.boundingBox();
  for(const end=Date.now()+10_000;Date.now()<end&&N(box)!==was;){was=N(box);await new Promise(r=>setTimeout(r,100));box=await it.boundingBox();}
  return box;
}
/** Measures while the mouse still holds the edge, until the part has followed or two seconds (six on GitHub) are over. */
export async function followed<T extends {height:number}>(read:()=>Promise<T>,above:number):Promise<T>{
  let now=await read();
  for(const end=Date.now()+(process.env.GITHUB_ACTIONS==="true"?6000:2000);Date.now()<end&&now.height<=above;){await new Promise(r=>setTimeout(r,100));now=await read();}
  return now;
}
export async function drag(p:Ed,one:One){
  const before=dragBox(await canvas(p,one,"Phone")),h=await readRow(p,"h");
  const name=h.names.find(x=>x.startsWith("Custom"));
  if(!name)throw Error("Custom missing "+N(h));
  await choose(p,"h",name);
  if(/part-(answer-toast|popup|exit-offer)$/.test(one.entry)){
    // These parts put the draggable control in Style, outside the canvas.
    const toast=one.entry==="part-answer-toast";
    const grip=p.locator(panel+(toast?" [data-r6-toast-drag]":' [role=slider][aria-label="Drag the edge to set the height"]')).filter({visible:true}).first();
    await grip.evaluate((e:any)=>e.scrollIntoView({block:"center",behavior:"instant"}));
    const rect=await grip.boundingBox();
    if(!rect)throw Error("no panel height grip");
    const x=rect.x+(toast?rect.width-4:rect.width*.35),y=rect.y+(toast?rect.height-4:rect.height/2);
    await p.mouse.move(x,y);await p.mouse.down();
    try{await p.mouse.move(x+(toast?0:rect.width*.3),y+(toast?55:0),{steps:6})}finally{await p.mouse.up()}
    await quiet(p);
    const height=Number(await grip.getAttribute("aria-valuenow"));
    if(!height||height===before.height)throw Error("panel drag unchanged "+height);
    return {...before,height};
  }
  const edge=p.frameLocator(phone).locator(one.entry==="part-create-account"?"[data-account-height-handle]":"[data-m04-height-handle]").filter({visible:true}).first();
  await edge.scrollIntoViewIfNeeded();
  const box=await stillBox(edge);
  if(!box)throw Error("no bottom edge");
  const x=box.x+box.width/2,y=box.y+box.height/2;
  // The edge sets an inline minimum during the drag. A preset can still hold the
  // rendered height until mouseup, so read the requested pixels before releasing it.
  const request=()=>edge.evaluate((handle:any)=>{
    const id=handle.getAttribute("data-m04-height-handle");
    const part=id&&handle.ownerDocument.querySelector('[data-question-id="'+id+'"]');
    return part?parseFloat(part.style.minHeight):0;
  });
  const initial=await request();
  await p.mouse.move(x,y);await p.mouse.down();
  let moved:Box;
  try{
    await p.mouse.move(x,y+55,{steps:6});await frames(p);
    moved=await followed(async()=>{
      const now=dragBox(await measure(p,one,true)),px=await request();
      if(px!==initial&&px>before.height+1)now.height=px;
      return now;
    },before.height+1);
  }finally{await p.mouse.up()}
  await quiet(p);
  if(moved.height<=before.height+1)throw Error("drag unchanged "+N({before,moved}));
  return moved;
}
