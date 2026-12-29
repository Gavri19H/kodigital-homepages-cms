// T118 Lake fixture and its measurements, isolated from the original test registrations.



import type { Page } from "playwright";
import { picture, twice, type Finding } from "./cms-design";
import { editSection, openStage, type Stage, type Obj } from "./t39-stage";
import { go_on, save, text, type Tab } from "./t41-stage";


import { type GlyphReader, withInk, groups, head, tools } from "./t118-repair";
const cardName = "Morning walks beside the lake before the first train arrives";
const above = "Read every word above the card";
const screens = ["section-layers", "canvas-phone", "add-parts"] as const;
type Screen = typeof screens[number];
type Width = 390 | 1280;
function check(ok: unknown, rule: string, saw: unknown): asserts ok {
  if (!ok) throw new Error(rule + " — " + JSON.stringify(saw));
}
async function layout({page, width}: Lake) {
  const rects = await Promise.all([selectors.bar,selectors.list,selectors.canvas,selectors.settings].map(s => page.locator(s).first().boundingBox()));
  const [b,l,c,r] = rects;
  check(b && l && c && r && b.y + b.height <= l.y + 1 && (width === 390
    ? l.y + l.height <= c.y + 1 && c.y + c.height <= r.y + 1
    : l.x + l.width <= c.x + 1 && c.x + c.width <= r.x + 1 && l.width === 230 && r.width === 270
      && [l,c,r].every(a => Math.abs(a.y - l.y) <= 1)), "Layout", rects);
  const choice = await phoneChoice(page);
  check(choice === "Phone", "Layout", {choice});
  const items = await page.locator(selectors.bar).locator(
    '.studio-back,#lg-section-name,[data-studio-status],[data-studio-validation-chip],.builder-context>summary,[data-preview-show],#lg-section-save'
  ).filter({visible:true}).evaluateAll((els:any[])=>els.map(e=>{
    const r=e.getBoundingClientRect();
    return {name:e.value || e.innerText,x:r.x,right:r.right,y:r.y+r.height/2};
  }).sort((a,b)=>a.x-b.x));
  check(items.length===7 && items.every((m,i)=>m.x>=0 && m.right<=width && Math.abs(m.y-items[0]!.y)<=2 &&
    (!i || m.x>=items[i-1]!.right-0.5)),"Layout top row",items);
}
async function unique(lake: Lake, screen: Screen) {
  const controls = await actionNames(lake, screen);
  const wrong = twice(controls);
  if (screen==="add-parts" && await quickAdd(lake.page)) wrong.push({rule:"One place",says:"Quick add is visible"});
  check(controls.length > 1 && !wrong.length, "One place", {controls, wrong});
}
type Box = {x:number; y:number; width:number; height:number};
type Mark = Box & {text:string; paint?:string; clipped?:boolean};
async function names(lake: Lake, expected: string[]) {
  const {tags, tagObstacles, bounds, scale} = await marks(lake);
  const covers = (a: Box,b: Box) => Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x)>=scale
    && Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y)>=scale;
  const faults = tags.map((a,i) => ({
    box:a, outside:a.x < bounds.x || a.y < bounds.y || a.x+a.width > bounds.x+bounds.width || a.y+a.height > bounds.y+bounds.height,
    covers:[...tagObstacles,...tags.slice(i+1)].filter(b => covers(a,b))
  }));
  check(JSON.stringify(tags.map(t=>t.text).sort()) === JSON.stringify([...expected].sort())
    && faults.every(f => !f.outside && !f.box.clipped && !f.covers.length), "Canvas", {expected, bounds, faults});
}
async function compareVisitor(lake: Lake) {
  const visitor = await visitorDrawing(lake);
  const canvas = await drawing(lake);
  compare("Canvas", visitor, canvas);
}
function compare(rule:string, a:Mark[], b:Mark[]) {
  check(a.length > 4 && a.length === b.length && a.every((v,i) => {
    const w = b[i]!;
    return v.text === w.text && v.paint === w.paint &&
      (["x","y","width","height"] as const).every(k => Math.abs(v[k]-w[k]) <= 1);
  }), rule, {expected:a, actual:b});
}
const selectors = {
  bar: "[data-studio-topbar]",
  list: ".studio-cell-library",
  canvas: ".builder-desk",
  settings: ".studio-cell-inspector",
  tabs: ".studio-rail-tabs",
  phone: ".studio-cell-canvas",
  frame: "#lg-studio-canvas-frame",
  sizes: ".studio-canvas-switch",
  section: "[data-outline-current-section]",
  card: '[data-outline-qid="card"] > [data-outline-row]',
  more: "[data-studio-topbar] .builder-context > summary",
  menu: "[data-studio-topbar] .builder-context > .builder-pop",
  tiles: "#lg-add-parts-panel [data-part-id]",
};
type Lake = { sun:string; page:Tab; width:Width; stage:Stage; id:string; choice:string; close:()=>Promise<void>; prior?:string[] };
async function upload(page: Page, stage: Stage) {
  const data = await page.evaluate(`(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 640; canvas.height = 2560;
    const pen = canvas.getContext("2d");
    pen.fillStyle = "#c3e5ff"; pen.fillRect(0,0,canvas.width,canvas.height);
    pen.scale(5,5);
    pen.translate(60,70); pen.fillStyle = "#ffb800";
    pen.beginPath(); pen.arc(0,0,30,0,2*Math.PI); pen.fill();
    for (let i=0;i<12;i++) { pen.rotate(Math.PI/6); pen.fillRect(-2,36,4,14) }
    return canvas.toDataURL().split(",")[1];
  })()`) as string;
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(Buffer.from(data, "base64"))], {type:"image/png"}), "sun.png");
  const reply = await stage.ask("/api/admin/media/upload", {method:"POST", body:form});
  const saved = await reply.json() as Obj;
  check(reply.status === 201 && saved.item?.storage_key, "Sun upload", saved);
  return String(saved.item.storage_key);
}
async function openLake(width: Width): Promise<Lake> {
  const stage = await openStage({seedOffers:false, usVisitor:true, runtimeAssets:true, ordinaryBrowser:true});
  try {
    const page = await stage.open(width, width === 390 ? 844 : 900);
    const sun = await upload(page, stage);
    // No bound headline part means the Section's Title switch is off.
    const id = await stage.section("Lake", [
      {type:"Stack",question_id:"group",props:{gap_px:2},children:[
        text("above", above),
        {type:"CardPanel",question_id:"card",props:{padding:"m",dyn:{name:cardName}},children:[text("inside","Inside")]},
        {type:"Columns",question_id:"columns",props:{ratio:"50/50",mobile:"keep"},children:[
          {type:"ImageBlock",question_id:"picture",props:{source:"media",logoMediaId:sun,alt:"Sun"}},
          text("right","Right")
        ]}
      ]},
      {type:"FreeTextQuestion",question_id:"town",question_key:"town",internal_field:"town",answer_type:"string",props:{label:"Town"}},
      {...text("local","Local"),conditional:{when:"town",op:"eq",value:"Bath"}},
      go_on("next")
    ], {activity:"Sample",vertical:"Sample"});
    const choice = await stage.section("Trail", [{
      type:"ButtonAnswerGroup",question_id:"route",question_key:"route",internal_field:"route",
      answer_type:"enum",required:true,props:{label:"Pick a trail",auto_advance:true},
      choices:["Hill","Pond","Wood"].map(label=>({label,value:label.toLowerCase(),analytics_id:"route_"+label.toLowerCase()}))
    },text("trail_end","End of trail")],{activity:"Sample",vertical:"Sample",continue_mode:"auto_advance"});
    const quote = await stage.send("POST","/quotes",{
      quote_name:"Lake walk",funnel_name:"Lake walk",activity:"Sample",verticals:["Sample"],status:"active"
    });
    const quoteId = quote.public_id ?? quote.quote.public_id;
    const shared = await stage.send("GET","/quotes/"+quoteId+"/shared-page");
    check(!shared.shared_page,"Lake must have no shared page",shared);
    const first = quote.funnels[0];
    await stage.pages(first.variants[0].public_id, [id,choice]);
    const move = "/dyn/looks-move/" + first.public_id;
    const {token} = await stage.send("GET",move + "/compare");
    await stage.send("POST",move,{token});
    stage.link("one", quoteId, "lake");
    await page.goto(editSection(id));
    await waitForUsage(page);
    const lake = {page,width,stage,id,choice,sun,close:stage.close};
    await ready(lake);
    await section(lake);
    return lake;
  } catch (e) { await stage.close(); throw e; }
}
const stable = `(async () => {
  await document.fonts.ready;
  const frame = document.querySelector("#lg-studio-canvas-frame");
  for (const doc of [document, frame?.contentDocument]) if (doc) {
    for (const a of doc.getAnimations()) if (a instanceof doc.defaultView.CSSTransition) a.finish();
  }
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
})()`;
async function ready({page}: Lake) {
  await page.waitForFunction(`(() => {
    const doc = document.querySelector("#lg-studio-canvas-frame")?.contentDocument;
    const img = doc?.querySelector('img[alt="Sun"]');
    return img?.complete && img.naturalWidth > 0 && Math.abs(img.naturalHeight/img.naturalWidth-4)<0.2 &&
      img.getBoundingClientRect().width > 0 &&
      doc.fonts.status === "loaded" && doc.querySelector('[data-question-id="inside"]');
  })()`, undefined, {timeout:8000});
  await page.evaluate(stable);
}
async function outside(lake:Lake) {
  await lake.page.mouse.move(2,2);
  await lake.page.evaluate(stable);
}
async function frameScreen(lake:Lake, screen:Screen) {
  const {page}=lake;
  await page.locator(screen === "canvas-phone" ? selectors.canvas : selectors.bar)
    .evaluate((el:any)=>el.scrollIntoView({block:"start"}));
  await outside(lake);
}
async function pick(lake: Lake, selector: string) {
  const {page} = lake;
  const layers = page.locator('[data-rail-tab="layers"]');
  if (await layers.getAttribute("aria-selected") !== "true") await layers.click();
  await page.locator(selector).click();
  await page.locator(selector+'[aria-pressed="true"]').waitFor();
  await page.locator(selectors.phone).evaluate((e:any,reset:boolean) => {
    if (reset) e.scrollTop = 0;
    e.scrollIntoView({block:"center"});
  },selector===selectors.section);
  await outside(lake);
  await ready(lake);
}
const pickCard = (lake:Lake) => pick(lake, selectors.card);
const section = (lake:Lake) => pick(lake, selectors.section);
async function phoneChoice(page:Page) {
  return (await page.locator('[data-canvas-switch][aria-pressed="true"]').allInnerTexts()).join();
}
function inspect({editor, selectors:s, tagSelector}: {editor:boolean;selectors:typeof selectors;tagSelector:string}, glyphReader:GlyphReader) {
  const outer = globalThis as Obj;
  const root = outer.document;
  const frame = editor && root.querySelector(s.frame);
  const phone = editor && root.querySelector(s.phone);
  const doc = editor ? frame.contentDocument : root;
  const win = doc.defaultView;
  const visible = (el:any) => el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) &&
    el.getBoundingClientRect().width>0 && el.getBoundingClientRect().height>0;
  const box = (r:any,text:string):Mark => ({x:r.x,y:r.y,width:r.width,height:r.height,text});
  const f = frame && frame.getBoundingClientRect();
  const scale = editor ? f.width/frame.offsetWidth : 1;
  const screen = (m:Mark) => editor ? {...m,
    x:f.x+(frame.clientLeft+m.x)*scale,y:f.y+(frame.clientTop+m.y)*scale,
    width:m.width*scale,height:m.height*scale,text:m.text
  } : m;
  const tagNodes = new Set<any>();
  const readTags = (scope:any) => {
    const found = new Set<any>(scope.querySelectorAll(tagSelector));
    // Also notice a plain text label placed beside the frame, or a leaf
    // whose name is painted by a different widget than the container's.
    for (const el of scope.querySelectorAll("span,b,div,button,label")) {
      if (!el.closest(tagSelector) && !el.children.length &&
          /^(Group|Card|Text|Columns|Picture|Button|Free text)$/.test(el.textContent.trim())) found.add(el);
    }
    return [...found].filter(visible).flatMap(el=>{
      tagNodes.add(el);
      const view=el.ownerDocument.defaultView, r=el.getBoundingClientRect();
      if (r.right<=0 || r.bottom<=0 || r.x>=view.innerWidth || r.y>=view.innerHeight) return [];
      const after=view.getComputedStyle(el,"::after");
      const paints = (style:any)=>style.display!=="none" && style.visibility==="visible" && Number(style.opacity)>0 &&
        parseFloat(style.fontSize)>0 && style.color!=="rgba(0, 0, 0, 0)" && style.clipPath!=="inset(50%)";
      const generated = paints(after) && (after.content.startsWith('"') ? after.content.slice(1,-1).trim()
        : after.content.includes("attr(aria-label") && el.getAttribute("aria-label")?.trim());
      const name=(paints(view.getComputedStyle(el)) && el.innerText?.trim()) || generated;
      if (!name) return [];
      let clipped = r.x<0 || r.y<0 || r.right>view.innerWidth+0.1 || r.bottom>view.innerHeight+0.1;
      for (let p=el;p;p=p.parentElement) {
        const b=p.getBoundingClientRect(), style=view.getComputedStyle(p);
        if (p===el) {
          clipped ||= style.overflowX!=="visible" && el.scrollWidth>el.clientWidth+1 ||
            style.overflowY!=="visible" && el.scrollHeight>el.clientHeight+1;
        } else {
          if (style.overflowX!=="visible" && (r.right<=b.left || r.left>=b.right) ||
              style.overflowY!=="visible" && (r.bottom<=b.top || r.top>=b.bottom)) return [];
          clipped ||= style.overflowX!=="visible" && (r.x<b.x-0.1 || r.right>b.right+0.1) ||
            style.overflowY!=="visible" && (r.y<b.y-0.1 || r.bottom>b.bottom+0.1);
        }
      }
      return [{...box(r,name),clipped}];
    });
  };
  const tags:Mark[] = editor ? [...readTags(doc).map(screen),...readTags(root.querySelector(s.canvas))] : [];
  const ink:Mark[] = [], drawing:Mark[] = [], glyphs=glyphReader(doc);
  const tagObstacles:Mark[]=[], lines=glyphReader(doc,true);
  const byId = (id:string) => doc.querySelector('[data-question-id="'+id+'"]');
  const add = (m:Mark, visitor:boolean, textRange=false) => {
    if (!m.width || !m.height) return;
    if (!textRange) { ink.push(screen(m)); tagObstacles.push(screen(m)); }
    if (visitor) drawing.push(m);
  };
  for (const el of doc.body.querySelectorAll("*")) {
    if (!visible(el) || tagNodes.has(el) || el.closest(tagSelector) || el.matches("script,style,option,template")) continue;
    const css=win.getComputedStyle(el);
    if (el.matches(".lg-card-panel,.lg-stack,.lg-columns")) {
      drawing.push({...box(el.getBoundingClientRect(),el.matches(".lg-card-panel")?"Card":el.matches(".lg-stack")?"Group":"Columns"),
        paint:[css.backgroundColor,css.borderRadius,css.padding,css.gap].join(" ")});
    }
    if (el.matches("img,input,button,textarea,select,[role=button],a[href],video")) {
      const label = el.matches("img") ? el.alt : el.matches("input") ? "input" : el.innerText.trim();
      add({...box(el.getBoundingClientRect(),label),paint:[css.backgroundColor,css.borderRadius,css.objectFit].join(" ")},
        ["Sun","Continue","input"].includes(label));
    }
    for (const n of el.childNodes) {
      if (n.nodeType!==3 || !n.data.trim()) continue;
      const t = n.data.trim();
      const range = doc.createRange(); range.selectNodeContents(n);
      if (editor) for (const r of lines(n))
        tagObstacles.push(screen({x:r.left,y:r.top,width:r.right-r.left,height:r.bottom-r.top,text:t}));
      if (editor) for (const r of glyphs(n))
        ink.push(screen({x:r.left,y:r.top,width:r.right-r.left,height:r.bottom-r.top,text:t}));
      const paint=[css.fontFamily,css.fontSize,css.fontWeight,css.color].join(" ");
      for (const r of range.getClientRects()) add({...box(r,t),paint},!!el.closest("[data-question-id]") ||
        ["Inside","Local","Town","Right","Read every word above the card","Continue"].includes(t),true);
    }
  }
  const top = drawing.find(m=>m.text==="Read every word above the card")?.y;
  // The visitor's surrounding page frame is outside this section.
  for (const m of drawing) if (top!==undefined) m.y-=top;
  if (!editor) return {drawing, width:win.innerWidth};
  const positions:Record<string,Mark> = {};
  for (const id of ["above","group","card","inside","columns","picture","right","next"]) {
    const node = byId(id);
    if (node) positions[id] = screen(box(node.getBoundingClientRect(),id));
  }
  const p = phone.getBoundingClientRect();
  const pane = {x:p.x+phone.clientLeft,y:p.y+phone.clientTop,width:phone.clientWidth,height:phone.clientHeight};
  // Lake has no choice question. Check where the contextual tools are mounted
  // even when dormant, and catch tools outside the pane that paint over it.
  const tools:Mark[]=[];
  for (const scope of [root,doc]) {
    for (const el of scope.querySelectorAll('[data-toolbar-cluster="choice"],[data-toolbar-cluster="structure"],[data-choice-act],[data-choice-value-chip],[data-studio-act="move-up"],[data-studio-act="move-down"]')) {
      const m=box(el.getBoundingClientRect(),el.getAttribute("aria-label") || el.innerText.trim() || el.getAttribute("data-toolbar-cluster"));
      const rect=scope===doc ? screen(m) : m;
      if (scope===doc || phone.contains(el) || (visible(el) && rect.x<p.right && rect.y<p.bottom &&
          rect.x+rect.width>p.left && rect.y+rect.height>p.top)) tools.push(rect);
    }
  }
  const left = Math.max(0,p.x+phone.clientLeft), y = Math.max(0,p.y+phone.clientTop);
  const bounds = {x:left,y,width:Math.min(outer.innerWidth,p.x+phone.clientLeft+phone.clientWidth)-left,
    height:Math.min(outer.innerHeight,p.y+phone.clientTop+phone.clientHeight)-y};
  const desk=box(root.querySelector(s.canvas).getBoundingClientRect(),"Canvas");
  return {tags,ink,tagObstacles,bounds,pane,desk,tools,drawing,positions,width:win.innerWidth,scale};
}
const tagSelector = "[data-canvas-name],[data-container-chip],.studio-container-chip,[data-part-tag],[data-canvas-tag],[data-part-chip]";
type Snapshot = {tags:Mark[];ink:Mark[];tagObstacles:Mark[];bounds:Box;pane:Box;desk:Box;tools:Mark[];drawing:Mark[];positions:Record<string,Mark>;width:number;scale:number};
async function marks(lake: Lake):Promise<Snapshot> {
  return await withInk(lake.page,inspect,{editor:true,selectors,tagSelector}) as Snapshot;
}
async function drawing(lake:Lake) {
  const result = await marks(lake);
  check(result.width===390 && result.scale>0 && result.scale<=1,"Canvas",result);
  return result.drawing;
}
async function visitorDrawing({stage}:Lake) {
  const visitor = await stage.open(390,844);
  try {
    await visitor.goto("https://one.test/lg/lake");
    await visitor.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({state:"attached"});
    await visitor.waitForFunction(`[...document.querySelectorAll('img[alt="Sun"]')].some(e=>e.complete && e.naturalWidth>0 && Math.abs(e.naturalHeight/e.naturalWidth-4)<0.2 && e.getBoundingClientRect().width>0)`);
    await visitor.evaluate(stable);
    const {drawing} = await withInk(visitor,inspect,{editor:false,selectors,tagSelector});
    check([above,"Inside","Right","Sun","input","Continue"].every(t=>drawing.some(m=>m.text===t))
      && !drawing.some(m=>m.text==="Local"), "Visitor", drawing);
    return drawing;
  } finally { await visitor.context().close(); }
}
const blue="rgb(234, 240, 246)", navy="rgb(27, 58, 92)", white="rgb(255, 255, 255)";
async function rail(page:Page, selected:"Layers"|"Add") {
  const tabs = await page.locator(selectors.tabs+" [role=tab]").evaluateAll((els:any[])=>els.map(el=>{
    const r=el.getBoundingClientRect(),s=el.ownerDocument.defaultView.getComputedStyle(el);
    return {name:el.innerText,top:r.top,height:r.height,x:r.x,end:r.right,bg:s.backgroundColor,selected:el.getAttribute("aria-selected")};
  }));
  const [left,right]=tabs;
  check(tabs.length===2 && left?.name==="Layers" && right?.name==="Add" && left.end<=right.x &&
    left.top===right.top && left.height===right.height && tabs.every(t=>(t.name===selected)===(t.bg===blue && t.selected==="true")),
    "Side panel",tabs);
}
async function quickAdd(page:Page) {
  return /\bQuick\s+add\b/i.test(await page.locator(selectors.list).innerText());
}
function action(screen:Screen) {
  if (screen==="canvas-phone") return "[data-canvas-switch]";
  if (screen==="add-parts") return selectors.tiles;
  return "[data-studio-topbar] [data-studio-validation-chip], [data-studio-topbar] [data-preview-show], [data-studio-topbar] .studio-btn-save, [data-studio-topbar] #lg-section-save";
}
async function actionNames({page}:Lake,screen:Screen) {
  if (screen==="add-parts") return (await page.locator(selectors.tiles).filter({visible:true}).allInnerTexts()).map(t=>t.replace(/\s+/g," ").trim());
  return page.locator(action(screen)).filter({visible:true}).evaluateAll((els:any[])=>els.map(el=>
    el.getAttribute("aria-label") || el.innerText.replace(/[✓▶\d]/g,"").trim()));
}
async function borderFindings(page:Page, root:string):Promise<Finding[]> {
  return page.locator(root).evaluate((region:any, navy:string)=>{
    const fields='input:not([type=checkbox],[type=radio],[type=hidden],[type=button],[type=submit]),textarea,select';
    const controls='button,.btn,.builder-context,[data-part-id],.studio-back,'+fields;
    const wrong:Finding[]=[];
    for (const e of [region,...region.querySelectorAll(controls)]) {
      if (!e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) || !e.offsetWidth || !e.offsetHeight) continue;
      if (!e.matches(controls+',.studio-canvas-switch,[data-studio-topbar]')) continue;
      const s=e.ownerDocument.defaultView.getComputedStyle(e);
      const main=e.matches("button,.btn") && s.backgroundColor===navy;
      const expected=e.matches(fields) ? "rgb(225, 230, 238)" : main ? navy : "rgb(228, 232, 239)";
      const required=e.matches('#lg-section-save,[data-part-id],.studio-canvas-switch,[data-studio-validation-chip],[data-preview-show]');
      const edges:Record<string,string>={};
      for (const side of ["Top","Right","Bottom","Left"]) {
        const color=s["border"+side+"Color"];
        const drawn=parseFloat(s["border"+side+"Width"])>0 && color!=="rgba(0, 0, 0, 0)";
        if (drawn ? color!==expected : required) edges[side]=drawn ? color : "missing";
      }
      if (Object.keys(edges).length) wrong.push({rule:"Look",says:JSON.stringify({
        control:e.getAttribute("aria-label") || e.id || e.innerText.trim(),expected,edges
      })});
    }
    return wrong;
  },navy);
}
async function lines({page}:Lake,screen:Screen) {
  const roots = screen==="canvas-phone" ? [selectors.sizes] : screen==="add-parts"
    ? [selectors.list] : [selectors.bar,selectors.list];
  const wrong = (await Promise.all(roots.map(root=>borderFindings(page,root)))).flat();
  check(!wrong.length,"Look lines",wrong);
}
async function openAdd(page:Page) {
  const add=page.locator('[data-rail-tab="add"]');
  if (await add.getAttribute("aria-selected")!=="true") await add.click();
  await page.evaluate(stable);
  await rail(page,"Add");
}
async function groupStates(page:Page) {
  return page.locator(head).evaluateAll((heads:any[])=>heads.filter(h=>h.checkVisibility()).map(h=>({
    name:h.innerText.trim(),open:h.parentElement.open,
    tiles:[...h.parentElement.querySelectorAll("[data-part-id]")].filter(e=>e.checkVisibility())
      .map(e=>({id:e.dataset.partId,name:e.innerText.trim()}))
  })));
}
async function flipGroup(page:Page,index:number,open:boolean) {
  const before=await groupStates(page);
  await page.locator(head).filter({visible:true}).nth(index).click();
  await page.evaluate(stable);
  const after=await groupStates(page);
  const group=after[index];
  check(group && group.name===before[index]?.name && group.open===open && !!group.tiles.length===open,
    "Controls group press",{index,open,before,after});
}
async function waitForUsage(page:Page) {
  await page.waitForFunction(`[...document.querySelectorAll("[data-studio-usage]")].some(e=>
    /used in \\d+|not used|no (?:quote|funnel)/i.test(e.textContent))`,undefined,{timeout:5000});
}
async function findTile(page:Page,name:string,group?:string) {
  await openAdd(page);
  const states=await groupStates(page);
  const where=page.locator(groups).filter({visible:true});
  const index=group ? states.findIndex(g=>g.name.toLowerCase()===group.toLowerCase()) :
    await where.evaluateAll((els:any[],name)=>els.findIndex(e=>[...e.querySelectorAll("[data-part-id]")]
      .some(t=>t.textContent.trim()===name)),name);
  check(index>=0,"Add group",{name,group,states});
  if (!states[index]!.open) await flipGroup(page,index,true);
  const tiles=where.nth(index).locator("[data-part-id]").filter({visible:true});
  const labels=(await tiles.allInnerTexts()).map(t=>t.trim());
  check(labels.filter(t=>t===name).length===1,"Add tile",{group,name,labels});
  return tiles.nth(labels.indexOf(name));
}
export { openLake, layout, compareVisitor, pickCard, findTile, section, selectors, ready, unique, names, frameScreen };
