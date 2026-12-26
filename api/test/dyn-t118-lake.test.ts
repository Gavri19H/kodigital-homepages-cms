import { afterAll, beforeAll, describe, it } from "vitest";
import type { Page } from "playwright";
import { breakIt, judge, noteBreak, picture, twice, type Finding, type Region } from "./helpers/cms-design";
import { editSection, openStage, type Stage, type Obj } from "./helpers/t39-stage";
import { go_on, text } from "./helpers/t41-stage";

const cardName = "Morning walks beside the lake before the first train arrives";
const above = "Read every word above the card";
const screens = ["section-layers", "canvas-phone", "add-parts"] as const;
type Screen = typeof screens[number];
type Width = 390 | 1280;
function check(ok: unknown, rule: string, saw: unknown): asserts ok {
  if (!ok) throw new Error(rule + " — " + JSON.stringify(saw));
}

for (const width of [390, 1280] as const) describe(width + "px", () => {
  let lake: Lake;
  beforeAll(async () => { lake = await openLake(width); }, 120_000);
  afterAll(async () => { await lake?.close(); }, 60_000);

  it("T118.2 row 1 Lake opens on Phone with the complete single bar", async () => {
    await frameScreen(lake, "section-layers");
    const faults:string[]=[];
    await layout(lake).catch(e=>faults.push(String(e)));
    await bar(lake).catch(e=>faults.push(String(e)));
    check(!faults.length,"Layout",faults);
  }, 30_000);

  it("T118.1 row 1 no names at rest and the same drawing as a 390 visitor", async () => {
    await section(lake);
    const faults:string[] = [];
    await names(lake, []).catch(e=>faults.push(String(e)));
    await compareVisitor(lake).catch(e=>faults.push(String(e)));
    check(!faults.length,"Canvas",faults);
  }, 30_000);

  it("T118.1 row 2 only the precise target is named, without covering or moving anything", async () => {
    await section(lake);
    const still = await marks(lake);
    const faults = [];
    for (const target of ["Group", "Card", "Columns", "Inside"] as const) {
      try {
        await outside(lake);
        await point(lake, target);
        await names(lake, [target === "Inside" ? "Text" : target]);
        await unchanged(lake, still);
      } catch (e) { faults.push([target, String(e)]); }
    }
    check(!faults.length, "Canvas", faults);
  }, 30_000);

  it("T118.1 row 3 Tab to Card without activation leaves the canvas unnamed", async () => {
    await section(lake);
    await tabToCard(lake);
    await names(lake, []);
  }, 20_000);

  it("T118.1 row 4 press the name from Card padding and leave", async () => {
    await pressName(lake);
    await names(lake, ["Card"]);
  }, 20_000);

  it("T118.1 row 5 selected name clears the inside top edge on scroll", async () => {
    await pressName(lake);
    await scrollCard(lake);
    await names(lake, ["Card"]);
  }, 20_000);

  it("T118.1 row 6 pick Section to clear Card", async () => {
    await pressName(lake);
    await names(lake, ["Card"]);
    await section(lake);
    await names(lake, []);
  }, 20_000);

  it("T118.1 row 7 pointing inside the picked Card shows exactly two clear names", async () => {
    await pressName(lake);
    await point(lake, "Inside");
    await names(lake, ["Card", "Text"]);
  }, 20_000);

  it("T118.2 row 2 Layers selection, icons, descriptions, condition and ellipsis", async () => {
    await pickCard(lake);
    await rows(lake);
  }, 20_000);

  it("T118.2 row 3 the hover title includes arrives", async () => {
    await pickCard(lake);
    await title(lake);
  }, 20_000);

  for (const screen of screens) describe(screen, () => {
    const add = screen === "add-parts";
    const canvas = screen === "canvas-phone";
    const findings: Finding[] = [];
    beforeAll(async () => {
      if (canvas) await section(lake);
      else await pickCard(lake);
      if (add) await openParts(lake);
      await frameScreen(lake, screen);
      await picture(lake.page, screen);
      for (const region of areas(screen)) findings.push(...await judge(lake.page, region));
      if (screen === "section-layers") {
        try { findings.push(...(await menu(lake)).findings); }
        catch (e) { findings.push({rule:"Controls",says:"More menu "+String(e)}); }
      }
    }, 30_000);

    if (add) it("T118.2 row 4 pressing Add twice leaves Parts open without adding a part", async () => {
      await parts(lake);
    }, 20_000);

    const design = (rule: string, run: () => Promise<void>) => it(`Design ${rule} ${screen} ${width}`, run, 30_000);
    const where = (fault: string) => `${screen} ${width} ${fault}`;
    design("Layout", async () => {
      await challenge(lake, "Layout", where("settings displaced across the phone"),
        selectors.settings, "transform:translate(-180px,-180px)!important", () => layout(lake));
    });
    design("One place", async () => {
      await challenge(lake, "One place", where("duplicate visible action"),
        action(screen), "duplicate", () => unique(lake, screen));
    });
    design("Canvas", async () => {
      await challenge(lake, "Canvas", where("permanent name on the first text"),
        selectors.canvas, "tag", () => names(lake, canvas ? [] : ["Card"]));
    });
    const probes = {
      "Side panel": ["a third list tab", '<button role="tab">Extra</button>'],
      Words: ["a five word label", "<label>Choose a different part here</label>"],
      Controls: ["a slider", '<input type="range">'],
      Look: ["a bright pink label", '<label style="color:#ff0099!important">Wrong ink</label>'],
      Minimal: ["common control below fold", '<div style="padding-top:12000px"><button>Save</button></div>'],
      "Phone and computer": ["a tab on another line", ""],
    };
    for (const [rule, [fault, html]] of Object.entries(probes)) design(rule, async () => {
      const regions = areas(screen);
      const tabs = rule === "Side panel" || rule === "Phone and computer";
      const region = regions.find(r => tabs ? r.tabs : r.fits)!;
      const put = html
        ? `document.querySelector(${JSON.stringify(tabs ? selectors.tabs : region.root)}).insertAdjacentHTML("beforeend", '<div id="lakeFault" style="position:absolute;top:0;left:0;z-index:10000">${html}</div>')`
        : `document.head.insertAdjacentHTML("beforeend", '<style id="lakeFault">${selectors.tabs} [role=tab]:last-of-type{transform:translateY(24px)!important}</style>')`;
      const caught = await breakIt(lake.page, region, rule, where(fault!), put, 'document.getElementById("lakeFault")?.remove()');
      check(caught, rule + " missed break", fault);
      const wrong = findings.filter(f => f.rule === rule || f.rule === "Clear");
      if (rule==="Side panel") await inspectTabs(lake,canvas);
      if (rule==="Look") await appearance(lake,screen);
      check(!wrong.length, rule, wrong);
    });
  });
});

async function challenge(lake: Lake, rule: string, fault: string, selector: string, change: string, test: () => Promise<void>) {
  const before = await test().then(() => "", String);
  await lake.page.evaluate(`{
    const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find(e=>e.checkVisibility() && e.offsetWidth);
    if (!el) throw Error("missing " + ${JSON.stringify(selector)});
    const mode = ${JSON.stringify(change)};
    if (mode === "duplicate") {
      const clone = el.cloneNode(true); clone.id = "lakeFault"; el.after(clone);
    } else if (mode === "tag") {
      const doc = document.querySelector("#lg-studio-canvas-frame").contentDocument;
      const word = doc.querySelector('[data-question-id="above"]').getBoundingClientRect();
      const name = doc.createElement("span");
      name.id = "lakeFault";
      name.setAttribute("data-container-chip", "above");
      name.textContent = "Text";
      name.style.cssText = "position:fixed;top:"+word.y+"px;left:"+word.x+"px;background:white;z-index:10000";
      doc.body.appendChild(name);
    } else {
      const s = document.head.appendChild(document.createElement("style"));
      s.id = "lakeFault"; s.textContent = ${JSON.stringify(selector)} + "{" + mode + "}";
    }
  }`);
  let after: string;
  try { after = await test().then(() => "", String); }
  finally { await lake.page.evaluate(`{
    document.getElementById("lakeFault")?.remove();
    document.querySelector("#lg-studio-canvas-frame").contentDocument.getElementById("lakeFault")?.remove();
  }`); }
  check(after.includes(rule) && after !== before, rule + " missed break", {fault, before, after});
  noteBreak(rule, fault, after);
  if (before) throw Error(before);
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
  const fields = await lake.page.locator(selectors.settings+" [data-insp-entry]:not([hidden]) [data-insp-control]")
    .evaluateAll((els:any[])=>els.map(e=>({
      id:e.getAttribute("data-insp-control"),
      label:e.querySelector(":scope > .form-label")?.textContent.trim(),
    })));
  const wrong = [...twice(controls), ...twice(fields.map(f=>f.id))];
  check(controls.length > 1 && !wrong.length, "One place", {controls, wrong});
}

type Box = {x:number; y:number; width:number; height:number};
type Mark = Box & {text:string; paint?:string; clipped?:boolean};
async function names(lake: Lake, expected: string[]) {
  const {tags, ink, bounds} = await marks(lake);
  const covers = (a: Box,b: Box) => Math.min(a.x+a.width,b.x+b.width) > Math.max(a.x,b.x)+0.1
    && Math.min(a.y+a.height,b.y+b.height) > Math.max(a.y,b.y)+0.1;
  const faults = tags.map((a,i) => ({
    box:a, outside:a.x < bounds.x || a.y < bounds.y || a.x+a.width > bounds.x+bounds.width || a.y+a.height > bounds.y+bounds.height,
    covers:[...ink,...tags.slice(i+1)].filter(b => covers(a,b))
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

async function unchanged(lake: Lake, initial: Snapshot) {
  const now=await marks(lake);
  compare("Canvas", initial.ink, now.ink);
  compare("Canvas", Object.values(initial.positions), Object.values(now.positions));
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
type Lake = { page:Page; width:Width; stage:Stage; close:()=>Promise<void>; prior?:string[] };

async function upload(page: Page, stage: Stage) {
  const data = await page.evaluate(`(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 120; canvas.height = 960;
    const pen = canvas.getContext("2d");
    pen.fillStyle = "#c3e5ff"; pen.fillRect(0,0,120,960);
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
    const quote = await stage.send("POST","/quotes",{
      quote_name:"Lake walk",funnel_name:"Lake walk",activity:"Sample",verticals:["Sample"],status:"active"
    });
    const quoteId = quote.public_id ?? quote.quote.public_id;
    const shared = await stage.send("GET","/quotes/"+quoteId+"/shared-page");
    check(!shared.shared_page,"Lake must have no shared page",shared);
    const first = quote.funnels[0];
    await stage.pages(first.variants[0].public_id, [id]);
    const move = "/dyn/looks-move/" + first.public_id;
    const {token} = await stage.send("GET",move + "/compare");
    await stage.send("POST",move,{token});
    stage.link("one", quoteId, "lake");
    await page.goto(editSection(id));
    await page.waitForFunction(`[...document.querySelectorAll("[data-studio-usage]")].some(e => /used in 1 quote/i.test(e.textContent))`);
    const lake = {page,width,stage,close:stage.close};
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

// srcset may change the density-adjusted natural size. Check the aspect ratio
// of the 120 by 960 upload on both hosts.
async function ready({page}: Lake) {
  await page.waitForFunction(`(() => {
    const doc = document.querySelector("#lg-studio-canvas-frame")?.contentDocument;
    const img = doc?.querySelector('img[alt="Sun"]');
    return img?.complete && img.naturalWidth > 0 && Math.abs(img.naturalHeight/img.naturalWidth-8)<0.2 &&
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
  await page.locator(selectors.phone).evaluate((e:any) => {e.scrollTop = 0; e.scrollIntoView({block:"center"});});
  await outside(lake);
  await ready(lake);
}
const pickCard = (lake:Lake) => pick(lake, selectors.card);
const section = (lake:Lake) => pick(lake, selectors.section);

async function tabToCard({page}: Lake) {
  const route = [];
  for (let i=0;i<40;i++) {
    await page.keyboard.press("Tab");
    const at = await page.evaluate(`({
      card: !!document.activeElement.closest('${selectors.card}'),
      label: document.activeElement.getAttribute("aria-label") || document.activeElement.innerText
    })`) as {card:boolean;label:string};
    route.push(at.label);
    if (at.card) { await page.evaluate(stable); return; }
  }
  check(false,"Tab never reached Card",route);
}

async function selectedCard({page}:Lake) {
  const picked = await page.locator("[data-outline-qid][data-outline-selected], [data-outline-qid]:has(> [data-outline-selected])")
    .evaluateAll((els:any[])=>els.map(el=>el.getAttribute("data-outline-qid")));
  check(picked.length===1 && picked[0]==="card","Card selection",picked);
}

async function phoneChoice(page:Page) {
  return (await page.locator('[data-canvas-switch][aria-pressed="true"]').allInnerTexts()).join();
}

// Work in the frame's CSS pixels for comparison, and the editor's viewport pixels for the
// mouse and clipping. Reading all the rectangles in one frame avoids a mixed scroll state.
function inspect({editor, selectors:s, tagSelector}: {editor:boolean;selectors:typeof selectors;tagSelector:string}) {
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
    return [...found].filter(visible).map(el=>{
      tagNodes.add(el);
      const view=el.ownerDocument.defaultView, r=el.getBoundingClientRect();
      const after=view.getComputedStyle(el,"::after").content;
      const name=el.innerText?.trim() || (after.startsWith('"') ? after.slice(1,-1) : el.getAttribute("aria-label"));
      let clipped = r.x<0 || r.y<0 || r.right>view.innerWidth+0.1 || r.bottom>view.innerHeight+0.1;
      for (let p=el;p;p=p.parentElement) {
        const b=p.getBoundingClientRect(), style=view.getComputedStyle(p);
        if (p===el) {
          clipped ||= style.overflowX!=="visible" && el.scrollWidth>el.clientWidth+1 ||
            style.overflowY!=="visible" && el.scrollHeight>el.clientHeight+1;
        } else {
          clipped ||= style.overflowX!=="visible" && (r.x<b.x-0.1 || r.right>b.right+0.1) ||
            style.overflowY!=="visible" && (r.y<b.y-0.1 || r.bottom>b.bottom+0.1);
        }
      }
      return {...box(r,name),clipped};
    });
  };
  const tags:Mark[] = editor ? [...readTags(doc).map(screen),...readTags(root.querySelector(s.canvas))] : [];
  const ink:Mark[] = [], drawing:Mark[] = [];
  const byId = (id:string) => doc.querySelector('[data-question-id="'+id+'"]');
  const add = (m:Mark, visitor:boolean) => {
    if (!m.width || !m.height) return;
    ink.push(screen(m));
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
      const paint=[css.fontFamily,css.fontSize,css.fontWeight,css.color].join(" ");
      for (const r of range.getClientRects()) add({...box(r,t),paint},!!el.closest("[data-question-id]") ||
        ["Inside","Local","Town","Right","Read every word above the card","Continue"].includes(t));
    }
  }
  const top = drawing.find(m=>m.text==="Read every word above the card")?.y;
  // The visitor's surrounding page frame is outside this section.
  for (const m of drawing) if (top!==undefined) m.y-=top;
  if (!editor) return {drawing, width:win.innerWidth};
  const positions:Record<string,Mark> = {};
  for (const id of ["above","group","card","inside","columns","picture","right"]) {
    const node = byId(id);
    if (node) positions[id] = screen(box(node.getBoundingClientRect(),id));
  }
  const p = phone.getBoundingClientRect();
  const left = Math.max(0,p.x+phone.clientLeft), y = Math.max(0,p.y+phone.clientTop);
  const bounds = {x:left,y,width:Math.min(outer.innerWidth,p.x+phone.clientLeft+phone.clientWidth)-left,
    height:Math.min(outer.innerHeight,p.y+phone.clientTop+phone.clientHeight)-y};
  return {tags,ink,bounds,drawing,positions,width:win.innerWidth,scale};
}
const tagSelector = "[data-container-chip],.studio-container-chip,[data-part-tag],[data-canvas-tag],[data-part-chip]";
type Snapshot = {tags:Mark[];ink:Mark[];bounds:Box;drawing:Mark[];positions:Record<string,Mark>;width:number;scale:number};
async function marks(lake: Lake):Promise<Snapshot> {
  return await lake.page.evaluate(inspect,{editor:true,selectors,tagSelector}) as Snapshot;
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
    await visitor.waitForFunction(`[...document.querySelectorAll('img[alt="Sun"]')].some(e=>e.complete && e.naturalWidth>0 && Math.abs(e.naturalHeight/e.naturalWidth-8)<0.2 && e.getBoundingClientRect().width>0)`);
    await visitor.evaluate(stable);
    const {drawing} = await visitor.evaluate(inspect,{editor:false,selectors,tagSelector});
    check([above,"Inside","Right","Sun","input","Continue"].every(t=>drawing.some(m=>m.text===t))
      && !drawing.some(m=>m.text==="Local"), "Visitor", drawing);
    return drawing;
  } finally { await visitor.context().close(); }
}

async function point(lake:Lake, target:"Group"|"Card"|"Columns"|"Inside") {
  const {page}=lake;
  const {positions,ink,bounds}=await marks(lake);
  const {above:a,card:c,inside:i,picture:p,right:r,columns:k}=positions;
  const words = ink.find(m=>m.text==="Inside");
  check(a&&c&&i&&p&&r&&k&&words,"Canvas",{positions,ink});
  const [x,y] = target==="Group" ? [c.x+c.width/2,(a.y+a.height+c.y)/2]
    : target==="Card" ? [c.x+c.width/2,(c.y+i.y)/2]
    : target==="Columns" ? [(p.x+p.width+r.x)/2,k.y+12]
    : [words.x+words.width/2,words.y+words.height/2];
  check(x>bounds.x && x<bounds.x+bounds.width && y>bounds.y && y<bounds.y+bounds.height &&
    (target!=="Group" || c.y>a.y+a.height) && (target!=="Columns" || r.x>p.x+p.width),
    "Canvas pointer",{target,x,y,positions,bounds});
  await page.mouse.move(x,y);
  await page.evaluate(stable);
}

async function pressName(lake:Lake) {
  await section(lake);
  await point(lake,"Card");
  const {tags}=await marks(lake);
  const card = tags.find(t=>t.text==="Card");
  check(card,"Canvas Card name",tags);
  const x=card.x+card.width/2,y=card.y+card.height/2;
  await lake.page.mouse.move(x,y,{steps:12});
  await lake.page.evaluate(stable);
  const there = (await marks(lake)).tags;
  check(there.some(m=>m.text==="Card" && x>=m.x && y>=m.y && x<=m.x+m.width && y<=m.y+m.height),
    "Canvas name under pointer",there);
  await lake.page.mouse.click(x,y);
  await outside(lake);
  await ready(lake);
  await selectedCard(lake);
}

async function scrollCard(lake:Lake) {
  const snap = await marks(lake);
  const delta=snap.positions.card!.y-snap.bounds.y;
  await lake.page.locator(selectors.phone).evaluate((el:any,dy:number)=>{el.scrollTop+=dy;},delta);
  await lake.page.evaluate(stable);
  const now = await marks(lake);
  check(delta>1 && Math.abs(now.positions.card!.y-now.bounds.y)<=1,"Canvas at top",{delta,bounds:now.bounds,card:now.positions.card});
}

// Read what is painted, including the value in a one-line name field. Inner text
// ignores words hidden by the compact version of the bar.
async function bar({page,width}:Lake) {
  const narrow = width===390;
  const header = page.locator(selectors.bar);
  const seen = await header.evaluate((root:any)=>{
    const win = root.ownerDocument.defaultView;
    return [...root.querySelectorAll('a,button,summary,input,[data-studio-status],[role=button]')]
      .filter(e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.offsetWidth>1 && e.offsetHeight>1)
      .map(e=>{
        const r=e.getBoundingClientRect(), s=win.getComputedStyle(e);
        const words = (e.value || e.innerText).trim().replace(/\s+/g," ");
        return {words, x:r.x,end:r.right, y:r.y+r.height/2, top:r.top,bottom:r.bottom,
          cut:e.scrollWidth>e.clientWidth+1 || e.scrollHeight>e.clientHeight+1,overflow:s.textOverflow,
          color:s.color,bg:s.backgroundColor,weight:s.fontWeight,size:s.fontSize};
      }).sort((a,b)=>a.x-b.x);
  });
  const usage=/^used in 1 quote$/i;
  const expected = [narrow?/^‹$/:/^‹ Sections$/, /^Lake$/, /^Active$/, ...narrow?[]:[usage],
    /^Checks\b/, /^⋯$/, narrow?/^▶$/:/^(▶ )?Preview$/, /^Save$/];
  const truncated = !!seen[1]?.cut || seen[1]?.words.endsWith("…");
  const spoken = await Promise.all(["Sections","Preview"].map(name=>header.getByRole("link",{name,exact:true})
    .or(header.getByRole("button",{name,exact:true})).count()));
  const details = await menu({page});
  const correct = seen.length===expected.length && seen.every((m,i)=>
    (i===1 && truncated ? (m.overflow==="ellipsis" || /^L(?:a|ak)?…$/.test(m.words)) : expected[i]!.test(m.words) && !m.cut)
    && m.x>=0 && m.end<=width && m.top>=0 && Math.abs(m.y-seen[0]!.y)<=2 &&
    (!i || m.x>=seen[i-1]!.end-0.5));
  check(correct && (!narrow || spoken.every(n=>n===1) && /used in 1 quote/i.test(details.content))
    && (!truncated || /\bLake\b/.test(details.content)), "Layout section bar", {seen,spoken,menu:details.content});
}

async function menu({page}:Pick<Lake,"page">) {
  const pop = page.locator(selectors.menu);
  const trigger=page.locator(selectors.more);
  await trigger.click();
  try {
    await pop.waitFor();
    const content = await pop.innerText();
    const findings = await judge(page,{root:selectors.menu});
    return {content,findings};
  } finally {
    if (await pop.isVisible()) await trigger.click();
    await page.mouse.move(2,2);
  }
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

async function rows(lake:Lake) {
  const {page}=lake;
  await rail(page,"Layers");
  await selectedCard(lake);
  const result = await page.locator("[data-outline-qid]").filter({visible:true}).evaluateAll((lines:any[])=>lines.map(line=>{
    const style=(el:any)=>line.ownerDocument.defaultView.getComputedStyle(el);
    const label=line.querySelector("[data-outline-row]"), icon=line.querySelector("[data-outline-handle]");
    const kind=label.querySelector("b"), words=line.querySelector("[data-outline-words]");
    const badge=line.querySelector("[data-outline-badge]");
    const r=line.getBoundingClientRect(),s=style(line);
    const cut = [words,label].some(e=>e && e.scrollWidth>e.clientWidth+1 && style(e).textOverflow==="ellipsis" &&
      ["hidden","clip"].includes(style(e).overflowX));
    const middle=(el:any)=>el.getBoundingClientRect().y + el.getBoundingClientRect().height/2;
    return {id:line.getAttribute("data-outline-qid"),kind:kind.innerText,words:words?.innerText,
      bg:s.backgroundColor,ink:style(kind).color,description:words&&style(words).color,cut,
      icon:icon?.innerText || icon?.querySelector("svg")?.tagName,
      leads:icon && icon.offsetWidth>0 && icon.getBoundingClientRect().right<=kind.getBoundingClientRect().left,
      radius:s.borderRadius, padding:[s.paddingTop,s.paddingRight,s.paddingBottom,s.paddingLeft],
      aligned:[icon,kind,words,badge].filter(Boolean).every(el=>Math.abs(middle(el)-middle(line))<=2 && el.getClientRects().length===1),
      y:r.top,end:r.bottom,badge:badge && [badge.innerText,style(badge).color,style(badge).backgroundColor]};
  }));
  const card=result.find(r=>r.id==="card"), local=result.find(r=>r.id==="local");
  check(card?.kind==="Card" && card.words===cardName && card.bg===navy && card.ink===white &&
    card.description==="rgb(207, 224, 242)" && card.cut && local?.words==="Local" &&
    JSON.stringify(local.badge)===JSON.stringify(["when","rgb(91, 63, 214)","rgb(239, 234, 255)"]),
    "Look Card and when",result);
  check(["group","above","card","inside","columns","town","local","next"].every(id=>result.filter(t=>t.id===id).length===1)
    && result.every((r,i)=>r.icon && r.leads && r.aligned && r.radius==="6px" &&
      r.padding.join(" ")==="3px 5px 3px 5px" &&
      (!i || r.y>=result[i-1]!.end)), "Look Layers rows",result);
}

async function title({page}:Lake) {
  const name=page.locator(selectors.card+" [data-outline-words]");
  await page.locator(selectors.card).scrollIntoViewIfNeeded();
  const hit=await name.evaluate((el:any)=>{
    const r=el.getBoundingClientRect();
    return {x:r.x+4,y:r.y+r.height/2};
  });
  await page.mouse.move(hit.x,hit.y);
  const full=await name.evaluate((el:any)=>el.matches(":hover") && el.closest("[title]")?.title);
  check(typeof full==="string" && full.includes(cardName),"Card hover title",{full,hit});
}

async function outline(page:Page) {
  return page.locator("[data-outline-parts] [data-outline-row=part]").allTextContents();
}
async function openParts(lake:Lake) {
  const {page}=lake;
  lake.prior=await outline(page);
  const add=page.locator('[data-rail-tab="add"]');
  await add.click();
  await page.locator("#lg-add-parts-panel").waitFor();
  await add.click();
  await page.evaluate(stable);
}

async function parts(lake:Lake) {
  const {page}=lake;
  await rail(page,"Add");
  const after=await outline(page);
  check(lake.prior?.length && JSON.stringify(lake.prior)===JSON.stringify(after),"Nothing added",{before:lake.prior,after});
  check(await page.getByRole("tab",{name:"Parts",exact:true,selected:true}).isVisible() &&
    await page.locator("#lg-add-parts-panel").isVisible(),"Parts open",await page.locator(selectors.list).innerText());
  const placement = await page.locator("[data-part-where]").filter({visible:true}).evaluateAll((els:any[])=>els.map(el=>{
    const win=el.ownerDocument.defaultView, p=el.parentElement, r=el.getBoundingClientRect();
    return {name:el.innerText,top:r.y,x:r.x,end:r.right,shared:p===els[0].parentElement,
      line:win.getComputedStyle(p).borderTopWidth,radius:win.getComputedStyle(p).borderRadius,
      bg:win.getComputedStyle(el).backgroundColor,ink:win.getComputedStyle(el).color};
  }));
  const joined = placement.length>=2 && placement.length<=5 && placement.filter(m=>m.bg===navy && m.ink===white).length===1 &&
    placement.every((m,i)=>m.shared && parseFloat(m.line)>0 && m.radius==="7px" && m.top===placement[0]!.top &&
      (!i || Math.abs(m.x-placement[i-1]!.end)<=1));
  const tiles = await page.locator(selectors.tiles).filter({visible:true}).evaluateAll((els:any[])=>els.map(el=>{
    const box=el.getBoundingClientRect(),p=el.parentElement;
    const group=els.filter(e=>e.parentElement===p);
    const peers=group.filter(e=>Math.abs(e.getBoundingClientRect().top-box.top)<1);
    return {name:el.innerText, radius:el.ownerDocument.defaultView.getComputedStyle(el).borderRadius,
      count:peers.length,expected:group.length%2 && group.at(-1)===el ? 1 : 2,
      clear:peers.length===1 || peers[0].getBoundingClientRect().right<=peers[1].getBoundingClientRect().left};
  }));
  check(joined && tiles.some(t=>t.count===2) && tiles.every(t=>t.count===t.expected && t.radius==="7px" && t.clear),
    "Controls placement bar and two tiles across",{placement,tiles});
}

function action(screen:Screen) {
  if (screen==="canvas-phone") return "[data-canvas-switch]";
  if (screen==="add-parts") return "[data-part-where]";
  return "[data-studio-topbar] [data-studio-validation-chip], [data-studio-topbar] [data-preview-show], [data-studio-topbar] .studio-btn-save, [data-studio-topbar] #lg-section-save";
}
async function actionNames({page}:Lake,screen:Screen) {
  return page.locator(action(screen)).filter({visible:true}).evaluateAll((els:any[])=>els.map(el=>
    el.getAttribute("aria-label") || el.innerText.replace(/[✓▶\d]/g,"").trim()));
}

function areas(screen:Screen):Region[] {
  const rail = {root:selectors.tabs,tabs:["Layers","Add"]};
  if (screen==="canvas-phone") return [{root:selectors.sizes,fits:true},rail];
  const list = {root:selectors.list,content:"[data-outline-words]",fits:true};
  if (screen==="add-parts") return [list,rail,{root:".studio-add-tabs",tabs:["Parts","Recent","From the library"]}];
  return [{root:selectors.bar,content:"#lg-section-name",fits:true},list,rail];
}

// The inspector beside the named surface is the Section's at rest and the Card's
// after selecting its row. Inspect actual tab contents, including folded settings.
async function inspectTabs(lake:Lake, isSection:boolean) {
  const {page}=lake;
  const panel = selectors.settings+' [data-insp-entry="'+(isSection?"section-settings":"part-card")+'"]';
  const root = panel+" > .studio-tabs";
  const tabs = isSection ? ["Content","Timing","Show when"] : ["Content","Style","Animation","Show when"];
  const found = await judge(page,{root,tabs});
  const wrong = found.filter(f=>f.rule==="Side panel" || f.rule==="Phone and computer" || f.rule==="Clear");
  check(!wrong.length,"Side panel",wrong);
  const active = page.locator(root+' [aria-selected="true"]');
  const start = await active.innerText();
  const empty = [];
  try {
    for (const name of tabs) {
      await page.locator(root).getByRole("tab",{name,exact:true}).click();
      const body = page.locator(panel+' > [data-insp-tab="'+name+'"]');
      await body.waitFor();
      const settings = body.locator("input:not([type=hidden]),textarea,button,select,[role=switch],[role=radio],[contenteditable=true],summary");
      if (!await settings.filter({visible:true}).count()) empty.push({name,text:await body.innerText()});
    }
  } finally {
    await page.locator(root).getByRole("tab",{name:start,exact:true}).click();
    await frameScreen(lake,isSection?"canvas-phone":"section-layers");
  }
  check(!empty.length,"Side panel empty tabs",empty);
}

async function appearance({page}:Lake, screen:Screen) {
  const style = (selector:string) => page.locator(selector).first().evaluate((el:any)=>{
    const s=el.ownerDocument.defaultView.getComputedStyle(el);
    return {bg:s.backgroundColor, color:s.color, weight:s.fontWeight, size:s.fontSize,
      padding:s.padding, radius:s.borderRadius, gap:s.columnGap, image:s.backgroundImage, grid:s.backgroundSize};
  });
  if (screen==="canvas-phone") {
    const desk=await style(selectors.canvas);
    const phone=await style('[data-canvas-switch="mobile"]');
    check(desk.bg==="rgb(237, 240, 244)" && desk.image.includes("rgb(212, 218, 228)") &&
      desk.grid==="14px 14px" && phone.bg===navy && phone.color===white,"Look canvas",{desk,phone});
    return;
  }
  const tab=await style('[data-rail-tab][aria-selected="true"]');
  check(tab.size==="11px" && tab.weight==="600" && tab.padding==="3px 8px" && tab.radius==="6px" && tab.bg===blue,
    "Look tabs",tab);
  if (screen==="add-parts") return;
  const top=await style(selectors.bar), name=await style("#lg-section-name"), status=await style("[data-studio-status]");
  const save=await style("#lg-section-save");
  check(top.bg===white && top.padding==="8px 12px" && top.gap==="8px" && name.weight==="700" && name.size==="13px" &&
    status.color==="rgb(31, 138, 91)" && status.bg==="rgb(227, 244, 236)" && status.radius==="999px" &&
    save.bg===navy && save.color===white && save.radius==="7px", "Look top bar",{top,name,status,save});
}
