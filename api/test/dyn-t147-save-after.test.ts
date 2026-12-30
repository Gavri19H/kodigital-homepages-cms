import { describe, expect, it } from "vitest";
import { API, button, editSection, go, openStage, seen, type Obj, type Page, type Stage, type Locator } from "./helpers/t39-stage";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { judge, picture, twice, noteBreak, breakIt, type Region, type Finding } from "./helpers/cms-design";

const LINE = "Changed in another window. Copy your change, reload, then save again.";
const SAVED = "Saved.", REFUSED = "Not changed. Try again.";
const top = "[data-studio-topbar]", layers = ".studio-cell-library", panel = ".studio-cell-inspector";
const phone = "#lg-studio-canvas-frame", canvas = ".studio-cell-canvas";
const menuRoot = ".builder-context .builder-pop";
const N = JSON.stringify;
const at = (p: Page | Locator, selector: string) => p.locator(selector).filter({ visible: true }).first();
const name = (p: Page) => at(p, "#lg-section-name");
const save = (p: Page) => at(p, "#lg-section-save").click();
const dirty = (p: Page) => at(p, top + " .studio-unsaved").isVisible();
const frames = (p: Page) => p.evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))");
const js = <T>(p: Page, script: string) => p.evaluate(script) as Promise<T>;
function same(what: string, got: unknown, want: unknown) {
  expect(got, what + " expected " + N(want) + " saw " + N(got)).toEqual(want);
}
async function until<T>(what: string, read: () => Promise<T>, ok: (x: T) => boolean, timeout = 5000) {
  let last: T;
  await expect.poll(async () => {
    last = await read();
    return ok(last) ? "yes" : what + " saw " + N(last);
  }, { timeout, interval: 80 }).toBe("yes");
  return last!;
}
async function line(p: Page, want: string, wait = 5000) {
  const read = async () => ({ words: await seen(p), unsaved: await dirty(p) });
  if (want === SAVED) {
    await p.locator("[data-insp-save-status]").filter({ visible: true, hasText: /^Saved\.$/ }).first().waitFor({ timeout: 10000 });
    await p.waitForLoadState("load");
    await at(p, "[data-outline-current-section]").waitFor();
  }
  const got = await until(want, read, x => x.words.split("\n").includes(want) && x.unsaved === (want !== SAVED), wait);
  same("other messages", [LINE, SAVED].filter(t => t !== want && got.words.includes(t)), []);
  noLeak(got.words);
  await frames(p);
}
function noLeak(words: string) {
  if (/zebra|unexpected token|failed to fetch|networkerror|connectionreset|unexpected end|bad_request/i.test(words)) throw Error(N(words));
}

// Only first-window section writes and looks/plan requests enter this log. Each
// PATCH goes whole and unchanged to the real handler, only its answer may wait.
type Patch = { body: string; match: string; status: number; tag: string; reply?: string };
type Gate = { reached: boolean; wait: Promise<void>; release: () => void };
function gate(): Gate {
  let release!: () => void;
  const wait = new Promise<void>(r => { release = r });
  return { reached: false, wait, release };
}
// asks: every looks/plan request, "read" = it holds no changes. done: its answer reached the page.
type Ask = { part: string; changes: Obj; done: boolean };
type Wire = { patches: Patch[]; asks: Ask[]; feedback: string[]; hold?: Gate; refuse?: number; block?: boolean; errors: string[]; tag: string };
const edits = (w: Wire) => w.asks.filter(a => Object.keys(a.changes).length);
async function intercept(s: Stage, p: Page, id: string) {
  const opening = await s.ask(API + "/sections/" + id + "?look_view=1", { method: "GET" });
  const tag = opening.headers.get("etag");
  if (!opening.ok || !tag || tag === "*") throw Error("opening section ETag " + N({ status: opening.status, tag }));
  same("revision at open", await js(p, 'JSON.parse(document.querySelector("#lg-section-data").textContent).revision'), tag);
  const w: Wire = { patches: [], asks: [], feedback: [], errors: [], tag };
  // Keep even a line that a later step would erase.
  await p.exposeFunction("recordSectionLine", (line: string) => { w.feedback.push(line) });
  await p.evaluate(`(()=>{
    const root=document.querySelector("[data-section-feedback]");
    let last="";
    new MutationObserver(()=>{
      const text=root.innerText.trim();
      if(text && text!==last)window.recordSectionLine(text);
      last=text;
    }).observe(root,{attributes:true,childList:true,subtree:true,characterData:true});
  })()`);
  const waiting = new Map<unknown, Ask>();
  p.on("requestfinished", (r: unknown) => { const a = waiting.get(r); if (a) a.done = true });
  await p.route("**/*", async route => {
    const r = route.request(), u = new URL(r.url()), path = u.pathname + u.search, method = r.method(), body = r.postData();
    const plan = u.pathname.endsWith("/looks/plan") && method === "POST";
    if (!(u.pathname === API + "/sections/" + id && method === "PATCH") && !plan) return route.fallback();
    try {
      if (plan) {
        const data = JSON.parse(body!), one: Ask = { part: String(data.part?.questionId ?? ""), changes: data.changes ?? {}, done: false };
        w.asks.push(one);
        waiting.set(r, one);
        if (w.block && one.part === "title" && Object.keys(one.changes).length)
          return await route.fulfill({ status: 422, json: { code: "unknown", error: "zebra".repeat(40) } });
        return route.fallback();
      }
      const headers = await r.allHeaders();
      const patch: Patch = { body: body!, match: headers["if-match"] ?? "", status: 0, tag: "" };
      w.patches.push(patch);
      const { hold, refuse } = w;
      w.hold = undefined;
      w.refuse = undefined;
      const res = refuse ? new Response(N({ error: "zebra".repeat(40), code: "unknown" }), { status: refuse, headers: { "content-type": "application/json" } }) :
        await s.ask(path, { method, headers, body });
      patch.status = res.status;
      patch.tag = res.headers.get("etag") ?? "";
      const bytes = Buffer.from(await res.arrayBuffer());
      if (!res.ok) patch.reply = bytes.toString();
      if (hold) {
        hold.reached = true;
        await hold.wait
      }
      await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: bytes });
    } catch (e) {
      w.errors.push(String(e));
      await route.abort().catch(() => { });
    }
  });
  return w;
}

const tabs = ["Content", "Timing", "Show when"];
const barControls = [".studio-back", "#lg-section-name", "[data-studio-status]", "[data-studio-validation-chip]", ".builder-context > summary", "[data-preview-show]", "#lg-section-save"];
const rules = ["Layout", "Side panel", "One place", "Words", "Controls", "Look", "Canvas", "Minimal", "Phone and computer"];
const finding = (rule: string, says: string) => ({ rule, says });
async function layout(p: Page, addOpen = false) {
  const boxes = await Promise.all([layers, canvas, panel].map(sel => at(p, sel).boundingBox({ timeout: 5000 }).catch(() => null)));
  const narrow = p.viewportSize()!.width === 390;
  const out: Finding[] = [];
  if (boxes.some(b => !b) || boxes.some((b, i) => !b || i > 0 && (narrow ? b.y < boxes[i - 1]!.y + boxes[i - 1]!.height - 1 : b.x < boxes[i - 1]!.x + boxes[i - 1]!.width - 1)) ||
    !narrow && (Math.abs(boxes[0]!.width - 230) > 1 || Math.abs(boxes[2]!.width - 270) > 1))
    out.push(finding("Layout", "Layers, canvas, inspector " + N(boxes)));
  const row = await Promise.all(barControls.map(selector => at(p.locator(top), selector).boundingBox({ timeout: 5000 }).catch(() => null)));
  if (row.some(b => !b)) out.push(finding("Layout", "missing bar item " + N({ barControls, row })));
  else if (Math.max(...row.map(b => b!.y + b!.height / 2)) - Math.min(...row.map(b => b!.y + b!.height / 2)) > 4)
    out.push(finding("Phone and computer", "bar in several rows " + N(row)));
  const labels = await p.locator(top).evaluate((el: any, selectors) => selectors.map(sel => {
    const e = el.querySelector(sel);
    return e?.getAttribute("aria-label") || e?.innerText?.trim() || "";
  }), barControls);
  if (![/Sections|Back/i, /name/i, /active/i, /Checks/i, /⋯|More/, /Preview/i, /Save/].every((pattern, i) => pattern.test(labels[i])))
    out.push(finding("Layout", "top bar names " + N(labels)));
  if (row.some((b, i) => b && (b.x < -1 || b.x + b.width > p.viewportSize()!.width + 1 ||
    i > 0 && row[i - 1] && b.x < row[i - 1]!.x + row[i - 1]!.width + 2)))
    out.push(finding("Phone and computer", "top bar overlap, gap below 3px or cut edge " + N(row)));
  const device = await p.locator('[data-canvas-switch][aria-pressed=true]').filter({ visible: true }).evaluateAll((els: any[]) => els.map(e => e.dataset.canvasSwitch));
  if (N(device) !== '["mobile"]') out.push(finding("Layout", "expected Phone, saw " + N(device)));
  if (addOpen) {
    if (!await at(p, layers + ' [data-rail-tab="add"][aria-selected=true]').isVisible() ||
        !await at(p, layers + " [data-part-palette][open]").isVisible())
      out.push(finding("Layout", "Add tab or its palette missing"));
  } else if (!await at(p, layers + " [data-outline-current-section]").isVisible())
    out.push(finding("Layout", "section missing from Layers"));
  return out;
}
async function canvasIssues(p: Page, plant = false): Promise<Finding[]> {
  return js(p, `(()=>{
    const frame=document.querySelector("${phone}"),d=frame?.contentDocument,out=[];
    if (!d?.body?.innerText.trim()) return [{rule:"Canvas",says:"empty canvas"}];
    const visible=e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().height>0;
    const tags="[data-part-name],[data-canvas-label],.studio-part-name,[data-canvas-name],[data-part-tag],[data-canvas-tag],[data-part-chip],[data-container-chip],.studio-container-chip";
    const rect=e=>e.getBoundingClientRect(), overlaps=(a,b)=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>=1 && Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>=1;
    const walker=d.createTreeWalker(d.body,4),words=[],range=d.createRange();
    for(let n;(n=walker.nextNode());){
      if(!n.data.trim()||n.parentElement.closest(tags+",script,style,option")||!visible(n.parentElement))continue;
      range.selectNodeContents(n);for(const r of range.getClientRects())if(r.width>1)words.push([r,n.data]);
    }
    // Plant and hit-test in one pass. The preview replaces its names (and
    // sometimes the whole document) on the next animation frame.
    let planted;
    if (${plant}) {
      const f=rect(frame), sx=f.width/frame.offsetWidth, sy=f.height/frame.offsetHeight;
      const target=words.find(([r,t])=>{
        const x=r.left+r.width/2, y=r.top+r.height/2;
        return t.includes("Lake") && document.elementFromPoint(f.left+(frame.clientLeft+x)*sx,f.top+(frame.clientTop+y)*sy)===frame
          && d.elementFromPoint(x,y)?.textContent.includes("Lake");
      });
      if (!target) throw Error("Canvas no Lake in sight "+JSON.stringify({frame:f,words}));
      const [r]=target, x=r.left+r.width/2, y=r.top+r.height/2;
      planted=d.createElement("div");
      planted.setAttribute("data-canvas-name","");
      planted.textContent="Cover";
      planted.style.cssText="position:fixed!important;transition:none!important;display:block!important;visibility:visible!important;opacity:1!important;pointer-events:auto!important;z-index:2147483647!important;background:navy!important;color:white!important;left:"+(x-12)+"px!important;top:"+(y-7)+"px!important";
      d.body.append(planted);
      if(!visible(planted)||!overlaps(rect(planted),r)||d.elementFromPoint(x,y)!==planted){
        const saw={target,plant:rect(planted),top:d.elementFromPoint(x,y)?.outerHTML};
        planted.remove();
        throw Error("Canvas plant not over Lake "+JSON.stringify(saw));
      }
    }
    for(const e of d.querySelectorAll("input,button,textarea,select"))if(visible(e)&&!e.closest(tags))words.push([rect(e),e.tagName]);
    for(const tag of d.querySelectorAll(tags))if(visible(tag)){
      const hit=words.find(([r])=>overlaps(rect(tag),r));
      if(hit||!document.querySelector("[data-outline-qid][data-outline-selected]")&&!d.querySelector("[data-question-id]:hover,[data-lg-dyn-id]:hover"))
        out.push({rule:"Canvas",says:tag.innerText+" over "+JSON.stringify(hit||"unselected part")});
    }
    planted?.remove();
    for(const e of d.querySelectorAll("[data-choice-ghost],[data-choice-x],[data-toolbar-cluster],[data-add-ghost-row]"))if(visible(e))out.push({rule:"Canvas",says:"editor control "+e.outerHTML});
    return out;
  })()`);
}
async function places(p: Page, root: string) {
  return twice(await js<string[]>(p, `(()=>{
    const all=[...document.querySelectorAll('${root} :is(label,legend,.form-label,[data-design=label], [data-insp-control])')];
    const words=e=>[...e.childNodes].filter(n=>n.nodeType===3).map(n=>n.data).join(" ").trim();
    return all.filter(e=>e.checkVisibility() && !e.closest('[data-timing-part]')).map(e=>{
      const head=e.closest(".studio-title-row")?.querySelector("label[for]");
      const label=e.getAttribute("data-insp-control")||words(e);
      return head && e!==head && label ? words(head)+" "+label : label;
    }).filter(Boolean);
  })()`));
}
// judge checks text and covers. Also require the whole painted item to fit
// inside every clipping ancestor after a vertical scroll a person can make.
async function reachable(p: Page, root: string) {
  return js<Finding[]>(p, `(()=>{
    const region=document.querySelector(${N(root)}), out=[], saved=new Map(), range=document.createRange();
    const rect=e=>e.getBoundingClientRect();
    const visible=e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true});
    const box="input,select,textarea,button,a,summary,[role=button],[role=switch],[role=tab],[data-timing-track]";
    const items=[...region.querySelectorAll("*")];
    for(const e of items){
      if(e.closest("option,script,style,svg"))continue;
      const text=[...e.childNodes].filter(n=>n.nodeType===3&&n.data.trim());
      if(!text.length&&!e.matches(box))continue;
      let owner=e;
      while(owner&&getComputedStyle(owner).display==="contents")owner=owner.parentElement;
      if(!owner||!visible(owner)||rect(owner).height<1||rect(owner).width<1)continue;
      const parents=[];
      for(let a=owner;a;a=a.parentElement)parents.push(a);
      if(parents.some(a=>["inset(50%)","inset(100%)"].includes(getComputedStyle(a).clipPath)||getComputedStyle(a).clip==="rect(0px, 0px, 0px, 0px)"))continue;
      // A fixed menu is outside the bar's scroll and clipping contexts.
      const fixed=parents.findIndex(a=>getComputedStyle(a).position==="fixed");
      if(fixed>=0)parents.length=fixed+1;
      const field=e.matches(box);
      const bounds=()=>{
        if(field)return [rect(e)];
        return text.flatMap(n=>{range.selectNodeContents(n);return [...range.getClientRects()].filter(r=>r.width>1)});
      };
      const label=text.map(n=>n.data.trim()).join(" ")||e.getAttribute("aria-label")||e.outerHTML;
      for(const a of parents.slice(1)){
        if(a!==document.scrollingElement&&!/auto|scroll/.test(getComputedStyle(a).overflowY))continue;
        if(a.scrollHeight<=a.clientHeight+1)continue;
        const top=a===document.scrollingElement?0:rect(a).top+a.clientTop;
        const r=bounds();
        if(!r.length)continue;
        const start=r[0].top-top, end=r.at(-1).bottom-top;
        if(start>=0&&end<=a.clientHeight)continue;
        if(!saved.has(a))saved.set(a,a.scrollTop);
        a.scrollBy({top:(start+end-a.clientHeight)/2,behavior:"instant"});
      }
      let left=0,right=innerWidth,top=0,bottom=innerHeight;
      for(const a of parents){
        const s=getComputedStyle(a), r=rect(a);
        if(a===document.scrollingElement||s.display==="contents"||s.display==="inline"||(a===e&&field))continue;
        if(s.overflowY!=="visible"||a===region){top=Math.max(top,r.top+a.clientTop);bottom=Math.min(bottom,r.top+a.clientTop+a.clientHeight)}
        if(s.overflowX!=="visible"||a===region){left=Math.max(left,r.left+a.clientLeft);right=Math.min(right,r.left+a.clientLeft+a.clientWidth)}
      }
      const cut=bounds().find(r=>r.top<=top-1||r.bottom>=bottom+1||r.left<=left-1||r.right>=right+1);
      if(cut){
        const away=cut.bottom<=top||cut.top>=bottom;
        out.push({rule:away?"Minimal":"Phone and computer",says:(away?"unreachable: ":"cut: ")+label+" "+JSON.stringify({cut,left,right,top,bottom})});
      }
    }
    for(const [a,y] of saved)a.scrollTo({top:y,behavior:"instant"});
    return out;
  })()`);
}
const probes: Record<string, [string, string]> = {
  Words: ["a five word label", "<label>Choose another name right here</label>"],
  Controls: ["range slider", "<input type=range>"],
  Look: ["magenta type", "<div style='color:#ff00ff!important'>Lake</div>"],
  Minimal: ["below viewport", "<div style='position:fixed!important;top:110vh!important'>Below</div>"],
  "Phone and computer": ["buttons in two rows", "<div><button aria-pressed='false' style='display:block!important'>Up</button><button aria-pressed='true' style='display:block!important'>Down</button></div>"],
  "Side panel": ["an extra tab", "<button role=tab data-insp-tab-btn='Extra'>Extra</button>"]
};
async function breaks(p: Page, region: Region, title: string, onlyFits = false) {
  for (const [rule, [what, html]] of Object.entries(probes)) {
    if (rule === "Minimal" ? !region.fits : onlyFits) continue;
    if (rule === "Side panel" && !region.tabs) continue;
    const target = region.root;
    const put = `(()=>{const e=document.createElement("div");e.id="t147";e.style.cssText="position:fixed!important;left:0!important;top:0!important;width:210px!important;z-index:99999!important";e.innerHTML=${N(html)};document.querySelector(${N(target)}).append(e)})()`;
    same(title + " missed " + rule + " " + what, await breakIt(p, region, rule, title + " " + what, put, "document.querySelector('#t147')?.remove()"), true);
  }
  if (onlyFits) return;
  const own = async (rule: string, what: string, read: () => Promise<Finding[]>, put: string, undo: string) => {
    const old = await read();
    try {
      await p.evaluate(put);
      await frames(p);
      const got = await read(), red = got.find(x => x.rule === rule && !old.some(y => x.says === y.says));
      if (!red) throw Error(title + " missed " + rule + " " + what + " saw " + N(got));
      noteBreak(rule, title + " " + what, red.says);
    } finally {
      await p.evaluate(undo);
      await frames(p)
    }
  };
  await own("Layout", "missing Save", () => layout(p),
    `(()=>{const e=document.querySelector("#lg-section-save");window.t147style=e.style.cssText;e.style.setProperty("display","none","important")})()`,
    'document.querySelector("#lg-section-save").style.cssText=window.t147style');
  await own("One place", "two Lake labels", () => places(p, region.root),
    `document.querySelector(${N(region.root)}).insertAdjacentHTML("beforeend","<div id=t147><label>Lake duplicate</label><label>Lake duplicate</label></div>")`,
    "document.querySelector('#t147').remove()");
  {
    await js(p, `document.querySelector("${canvas}").scrollIntoView({block:"center",behavior:"instant"})`);
    const titlePart = p.frameLocator(phone).getByText("Lake", { exact: true }).filter({ visible: true }).first();
    await titlePart.scrollIntoViewIfNeeded();
    await frames(p);
    const got = await canvasIssues(p, true);
    const red = got.find(x => x.rule === "Canvas" && x.says.startsWith("Cover over ") && x.says.includes("Lake"));
    if (!red) throw Error(title + " missed Canvas part name over Lake saw " + N(got));
    noteBreak("Canvas", title + " part name over Lake", red.says);
  }
}

async function reachBreaks(p: Page, region: Region, title: string) {
  const insert = (html: string) => `document.querySelector(${N(region.root)}).insertAdjacentHTML("afterbegin",${N(html)})`;
  const undo = "document.querySelector('#t147')?.remove()";
  const label = "<div style='height:24px!important;line-height:24px!important'>Clipped row</div>";
  for (const [rule, what, fault] of [
    ["Minimal", "unreachable row", "position:fixed!important;top:110vh!important"],
    ["Phone and computer", "half a row", "height:12px!important;overflow:clip!important"]
  ] as const) {
    try {
      await p.evaluate(insert(`<div id="t147" style="${fault}">${label}</div>`));
      await frames(p);
      const got = await reachable(p, region.root);
      const red = got.find(x => x.rule === rule && x.says.includes("Clipped row"));
      if (!red) throw Error(title + " missed " + what + " saw " + N(got));
      noteBreak(rule, title + " " + what, red.says);
    } finally { await p.evaluate(undo) }
  }
  const cover = "<div id=t147 style='position:relative!important'><div>Under cover</div><div style='position:absolute!important;inset:0!important;background:white!important;z-index:9999!important'>Cover</div></div>";
  try {
    await p.evaluate(insert(cover));
    await p.locator("#t147").scrollIntoViewIfNeeded();
    await frames(p);
    const got = await judge(p, region);
    const red = got.find(x => x.rule === "Phone and computer" && x.says.includes("covered by Cover: Under cover"));
    if (!red) throw Error(title + " missed covered row saw " + N(got));
    noteBreak(red.rule, title + " covered row", red.says);
  } finally { await p.evaluate(undo) }
}

type Look = { prove?: boolean; extra?: Region; fits?: boolean; quiet?: boolean };
async function design(p: Page, screen: string, { prove, extra, fits = false, quiet }: Look = {}) {
  const timing = screen.startsWith("timing"), width = p.viewportSize()!.width;
  const title = screen + " " + width, found: Finding[] = [];
  const section: Region = { root: panel, tabs, tabsAt: panel + " [data-insp-tab-btn]", fits, panelSpacing: true };
  const menu = extra?.root === menuRoot;
  const bar: Region = { root: top, fits: true, content: "#lg-section-name,[data-full-section-name]" };
  const rail: Region = { root: layers, content: "[data-outline-words]", tabs: ["Layers", "Add"], tabsAt: ".studio-rail-tabs [role=tab]" };
  await p.mouse.move(0, 0);
  if (menu) await at(p, menuRoot).waitFor();
  else await p.waitForFunction(`document.querySelector("${phone}")?.contentDocument?.body?.innerText.includes("Lake")`, undefined, { timeout: 7000 });
  await js(p, `document.querySelector("${timing ? panel : top}").scrollIntoView({block:"start"})`);
  if (timing && await button(p, "Retry").isVisible()) await button(p, "Retry").scrollIntoViewIfNeeded();
  await frames(p);
  if (!quiet) await picture(p, screen);
  if (!menu && !quiet) found.push(...await layout(p), ...await canvasIssues(p));
  // The bar and Layers are judged in every state of save-bar, and once beside the refused Timing.
  const regions: Region[] = menu ? [] : timing && !prove ? [{ root: "[data-section-feedback]" }] : [bar, rail, { root: "[data-section-feedback]" }];
  if (timing) regions.push(section);
  if (extra) regions.push(extra);
  for (const r of regions) {
    if (r.fits || r.root === panel) await js(p, `document.querySelector(${N(r.root)}).scrollIntoView({block:"start"})`);
    const judged = await judge(p, r);
    if (r.root === menuRoot) {
      // T118 places a joined tool switch inside the menu. Only those three
      // buttons use the switch font. Keep every other menu measurement.
      const tools = await p.locator(menuRoot + " [data-studio-tools] > button:visible").evaluateAll(buttons =>
        buttons.map((b: any) => {
          const css = b.ownerDocument.defaultView.getComputedStyle(b);
          return [b.textContent, css.fontSize, css.fontWeight, css.padding, css.borderRadius, b.getBoundingClientRect().top];
        }));
      const labels = ["Part settings", "Library", "Preview settings"];
      same("tool switch", tools, labels.map(label => [label, "10.5px", "600", "4px 7px", "0px", tools[0]?.[5]]));
      for (const label of labels) {
        const index = judged.findIndex(f => f.rule === "Look" &&
          f.says === "menu entry in 10.5px/600 instead of 11.5px/600: " + label);
        if (index >= 0) judged.splice(index, 1);
      }
    }
    found.push(...judged, ...await places(p, r.root));
    if ((r.root === panel && !r.fits) || menu) found.push(...await reachable(p, r.root));
  }
  if (timing && !quiet) {
    const words = await seen(p.locator(panel));
    const common = fits ? ["Move on", "Parts appear"] : ["Move on", "Parts appear", "Starts", "Wait"];
    for (const label of common) if (!words.toLowerCase().includes(label.toLowerCase()))
      found.push(finding("Minimal", label + " absent from " + words));
  }
  if (fits) await breaks(p, section, title, true);
  if (prove) {
    await breaks(p, timing ? section : bar, title);
    if (timing) await reachBreaks(p, section, title);
    else {
      const [what, html] = probes["Side panel"]!;
      same("Side panel rail tabs", await breakIt(p, rail, "Side panel", title + " " + what,
        `document.querySelector('.studio-rail-tabs').insertAdjacentHTML("beforeend",${N(html)})`,
        "document.querySelector('.studio-rail-tabs [data-insp-tab-btn=Extra]').remove()"), true);
    }
  }
  for (const rule of new Set([...rules, ...found.map(x => x.rule)]))
    expect.soft(found.filter(x => x.rule === rule), "Design " + rule + " " + title + " " + N(found.filter(x => x.rule === rule))).toEqual([]);
}

// The hint of the empty name box: its words, drawn in the hint's own letters, against the room inside the box.
async function hintFault(p: Page): Promise<Obj> {
  const got = await js<Obj>(p, `(()=>{
    const e=document.querySelector("#lg-section-name"), s=getComputedStyle(e), h=getComputedStyle(e,"::placeholder");
    const t=document.createElement("span");
    t.textContent=e.placeholder;
    t.style.cssText="position:fixed!important;left:0!important;top:0!important;white-space:pre!important;visibility:hidden!important;padding:0!important;border:0!important;width:auto!important;max-width:none!important";
    for(const k of ["fontFamily","fontSize","fontWeight","fontStyle","fontStretch","letterSpacing","wordSpacing","textTransform"])t.style[k]=h[k]||s[k];
    document.body.append(t);
    const words=t.getBoundingClientRect().width;
    t.remove();
    return {value:e.value,hint:e.placeholder,words,room:e.clientWidth-parseFloat(s.paddingLeft)-parseFloat(s.paddingRight)-parseFloat(h.textIndent||0)};
  })()`);
  const fault = got.value !== "" || !got.hint.trim() || got.words > got.room + 0.5;
  return { ...got, fault };
}
async function hint(p: Page, when: string) {
  await frames(p);
  const got = await hintFault(p);
  expect.soft(got.fault, "hint of the empty name " + when + ": words wider than the room " + N(got)).toBe(false);
}
// The hint's colour as it is drawn: its own colour and opacity over the box's ground, against DESIGN.md's second and faint text.
const hintColours = { "#8A93A3": [138, 147, 163], "#6B7486": [107, 116, 134] };
async function hintInk(p: Page): Promise<Obj> {
  const got = await js<Obj>(p, `(()=>{
    const e=document.querySelector("#lg-section-name"), h=getComputedStyle(e,"::placeholder");
    const c=document.createElement("canvas").getContext("2d",{willReadFrequently:true});
    const rgba=x=>{c.clearRect(0,0,1,1);c.fillStyle=x;c.fillRect(0,0,1,1);const d=c.getImageData(0,0,1,1).data;return [d[0],d[1],d[2],d[3]/255]};
    let seen=+h.opacity, ground=[255,255,255];
    const under=[];
    for(let a=e;a;a=a.parentElement){const s=getComputedStyle(a);seen*=+s.opacity;under.unshift(rgba(s.backgroundColor))}
    for(const b of under)ground=ground.map((g,i)=>g+(b[i]-g)*b[3]);
    const ink=rgba(h.color);
    return {value:e.value,hint:e.placeholder,colour:h.color,opacity:h.opacity,ground,drawn:ground.map((g,i)=>Math.round(g+(ink[i]-g)*ink[3]*seen))};
  })()`);
  const right = Object.values(hintColours).some(want => want.every((x, i) => Math.abs(x - got.drawn[i]) <= 1));
  return { ...got, fault: got.value !== "" || !got.hint.trim() || !right };
}
// A long name in the closed box: cut with an ellipsis, from its first letter, whole in the title.
async function longFault(p: Page, full: string): Promise<Obj> {
  const got = await js<Obj>(p, `(()=>{
    const e=document.querySelector("#lg-section-name"), s=getComputedStyle(e);
    return {value:e.value,title:e.title,end:s.textOverflow,overflow:s.overflowX,words:e.scrollWidth,room:e.clientWidth,from:e.scrollLeft,typing:document.activeElement===e};
  })()`);
  return { ...got, fault: got.value !== full || got.title !== full || got.end !== "ellipsis" || got.words <= got.room || got.from !== 0 || got.typing };
}

type State = { name?: string; text?: string; car?: string; train?: string };
type Lake = { s: Stage; p: Page; w: Wire; id: string; url: string; alpha: number; beta: number; initial: Obj };
async function makeOffer(s: Stage, label: string, key: string) {
  const offer = await s.send("POST", "/offers", {
    offer_name: label, activity: "quote_funnel", vertical: "finance",
    conversion_tracking_method: "s2s_postback", offer_type: "cpl", placements: ["default"], calls_provider_api: false,
    bid_source: "static", cap_enabled: false
  });
  await s.send("POST", "/offers/" + offer.id + "/payload-schemas", {
    schema_json: { version: 1, root: { type: "object", children: [{ path: "data." + key, name: key, type: "string", required: false, source: "answer", internal_field: key }] } },
  });
  const active = s.db.prepare("SELECT status,active_payload_schema_id FROM leadgen_offers WHERE id=?").get(offer.id);
  if (active.status !== "active" || !active.active_payload_schema_id) throw Error(label + " schema " + N(active));
  return Number(offer.id);
}
async function open(s: Stage, url: string, width: number) {
  const p = await s.open(width, width === 390 ? 844 : 900);
  p.setDefaultTimeout(6000);
  p.setDefaultNavigationTimeout(15000);
  await go(p, url);
  await name(p).waitFor();
  await at(p, "[data-outline-current-section]").waitFor();
  return p;
}
// Lake's own Save goes through the screen once in a run; later rows store the very same request.
let ownSave: string | undefined;
async function storeAgain(s: Stage, id: string) {
  const path = API + "/sections/" + id, now = await s.ask(path + "?look_view=1", { method: "GET" });
  const res = await s.ask(path, { method: "PATCH", headers: { "content-type": "application/json", "if-match": now.headers.get("etag") ?? "" }, body: ownSave! });
  if (res.status !== 200) throw Error("Lake's own set-up " + res.status + " " + await res.text());
}
// Rows 3 and 4: a card with a part inside, stored in the operator's two steps: the card, then its Shadow. The second
// Save is letter for letter, in its order too, what the editor sends once Style, Shadow, Medium has been pressed on
// the card; there the server takes the old word out of props. Stored in one step the word stays.
const card: Obj = {
  type: "CardPanel", question_id: "card",
  children: [{ type: "TextBlock", question_id: "inner", props: { role: "body", text: "Meadow" } }]
};
const shadowCard: Obj = {
  ...card,
  look: { info_card: { "box.shadow.x": 0, "box.shadow.y": 4, "box.shadow.blur": 8, "box.shadow.spread": 0, "box.shadow.colour": "#1B3A5C0F" } },
  props: { shadow: "md" }
};
async function storeCard(s: Stage, id: string) {
  const path = API + "/sections/" + id, content = readStore(s, id).content;
  content.components.splice(-1, 0, card);
  for (const [sent, stored] of [[card, card], [shadowCard, { ...shadowCard, props: {} }]]) {
    const now = await s.ask(path + "?look_view=1", { method: "GET" });
    content.components.splice(-2, 1, sent);
    const res = await s.ask(path, { method: "PATCH", headers: { "content-type": "application/json", "if-match": now.headers.get("etag") ?? "" }, body: N({ content_json: content }) });
    if (res.status !== 200) throw Error("the card's set-up " + res.status + " " + await res.text());
    same("the card as stored", readStore(s, id).content.components.at(-2), stored);
  }
}
async function lake(width: number, run: (l: Lake) => Promise<void>, withCard = false) {
  const s = await openStage({ runtimeAssets: true, seedOffers: false, usVisitor: true, ordinaryBrowser: true });
  try {
    const alpha = await makeOffer(s, "Alpha", "city"), beta = await makeOffer(s, "Beta", "travel");
    const id = await s.section("Lake", [
      { type: "QuestionHeadline", question_id: "title", bind: "section_headline" },
      { type: "TextBlock", question_id: "body", props: { role: "body", text: "Water" }, look: { body_text: { "place.above": "md", "place.below": "md" } } },
      { type: "AddressAutocompleteQuestion", question_id: "address", question_key: "home", internal_field: "home", answer_type: "object", required: false, props: { label: "Home", fields: [{ field: "city", mode: "manual" }, { field: "state", mode: "manual" }] } },
      {
        type: "ButtonAnswerGroup", question_id: "choice", question_key: "travel", internal_field: "travel", answer_type: "enum", required: false, props: { label: "Travel" },
        choices: ["Car", "Train"].map(label => ({ label, value: label.toLowerCase(), analytics_id: label.toLowerCase() }))
      },
      { type: "ContinueButton", question_id: "next", props: { label: "Continue" } }
    ]);
    const q = await s.send("POST", "/quotes", { quote_name: "Lake", funnel_name: "Lake", activity: "quote_funnel", verticals: ["finance"], status: "active" });
    const f = q.funnels[0];
    await s.pages(f.variants[0].public_id, [id]);
    await markNewerEngine(s.db as never, f.public_id);
    const url = editSection(id, q.public_id ?? q.quote.public_id);
    if (ownSave) {
      await storeAgain(s, id);
      if (withCard) await storeCard(s, id);
    }
    const p = await open(s, url, width);
    if (!ownSave) {
      try {
        await map(p, "City", "Alpha", "city");
        await save(p);
        await line(p, SAVED);
      } catch (error) {
        throw Error("Home City picker and Save " + N({ words: await seen(p), sent: p.sent.filter(x => x.method === "PATCH"), errors: p.said }), { cause: error });
      }
      const sent = p.sent.filter(x => x.method === "PATCH" && x.path.split("?")[0] === API + "/sections/" + id);
      same("one own Save " + N(sent), sent.map(x => x.status), [200]);
      ownSave = sent[0]!.body;
      if (ownSave.includes(id)) throw Error("Lake's own Save names its section " + ownSave);
      if (withCard) await storeCard(s, id);
      await go(p, url);
      await at(p, "[data-outline-current-section]").waitFor();
    }
    const w = await intercept(s, p, id);
    const initial = readStore(s, id);
    const l = { s, p, id, url, w, alpha, beta, initial };
    checkStore(l, {});
    try { await run(l) } catch (e) { throw new Error(String(e) + "\n" + N({ w, words: await seen(p).catch(() => ""), errors: p.said, asked: p.asked, store: readStore(s, id) }), { cause: e }) }
    same("intercept errors", w.errors, []);
    noLeak(w.feedback.join(" "));
  } finally { await s.close() }
}
function readStore(s: Stage, id: string) {
  const row = s.db.prepare("SELECT * FROM leadgen_sections WHERE public_id=?").get(id);
  const maps = s.db.prepare("SELECT * FROM leadgen_section_answer_maps WHERE section_id=? ORDER BY offer_id")
    .all(row.id).map((m: Obj) => Object.fromEntries([
      "question_id", "question_key", "internal_field", "answer_type", "offer_id", "offer_payload_field_path",
      "provider_expected_type", "required_for_offer", "output_value_map_json", "transform_json", "default_value",
      "fallback_value", "send_as"
    ].filter(key => key in m).map(key => [key, m[key]])));
  const offers = s.db.prepare("SELECT offer_id FROM leadgen_section_available_offers WHERE section_id=? AND selected=1 ORDER BY offer_id").all(row.id).map((x: Obj) => x.offer_id);
  const settings = Object.fromEntries(["activity", "vertical", "continue_mode", "subheadline_text",
    "address_validation_enabled", "design_overrides_json", "dyn_json", "continue_timing_json", "display_mode"]
    .filter(key => key in row).map(key => [key, row[key]]));
  return { name: row.section_name, headline: row.headline_text, status: row.status, settings, content: JSON.parse(row.content_json), maps, offers };
}
function checkStore(l: Lake, v: State) {
  const actual = readStore(l.s, l.id), expected = structuredClone(l.initial);
  expected.name = v.name ?? "Lake";
  expected.headline = "Lake";
  expected.status = "active";
  const [headline, body, home, choice] = expected.content.components;
  same("bound Title", [headline.bind, headline.props?.text], ["section_headline", undefined]);
  same("Home fields", [home.internal_field, home.props.label, home.props.fields, home.props.maps?.fills],
    ["home", "Home", [{ field: "city", mode: "manual" }, { field: "state", mode: "manual" }], undefined]);
  same("Travel answers", choice.choices.map((c: Obj) => [c.value, c.analytics_id]), [["car", "car"], ["train", "train"]]);
  body.props.text = v.text ?? "Water";
  choice.choices[0].label = v.car ?? "Car";
  choice.choices[1].label = v.train ?? "Train";
  expected.offers = [l.alpha];
  expected.maps = [{ ...expected.maps[0], question_id: "address", question_key: "home", internal_field: "home_city", offer_id: l.alpha, offer_payload_field_path: "data.city" }];
  same("stored section", JSON.parse(N(actual)), JSON.parse(N(expected)));
  same("above and below", [body.look?.body_text?.["place.above"], body.look?.body_text?.["place.below"]], ["md", "md"]);
}
// The second window: opened, changes, saves, waits for Saved.
async function other(l: Lake, edit: (p: Page) => Promise<void>, stored: State) {
  const p = await open(l.s, l.url, l.p.viewportSize()!.width);
  try {
    await edit(p);
    await save(p);
    await line(p, SAVED);
    checkStore(l, stored)
  }
  finally { await p.context().close() }
}
// HELD: Pond is saved with one press; its real answer waits until the next change stands typed.
async function held(l: Lake, stored: State, next: () => Promise<void>) {
  const { p, w } = l, i = w.patches.length, h = w.hold = gate();
  let from = 0;
  await name(p).fill("Pond");
  try {
    await save(p);
    await until("server stored Pond", async () => ({ reached: h.reached, patches: w.patches }), x => x.reached);
    from = Date.now();
    const x = w.patches[i]!;
    same("HELD request " + N(x), [w.patches.length, JSON.parse(x.body), x.match, x.status], [i + 1, { section_name: "Pond" }, w.tag, 200]);
    checkStore(l, { ...stored, name: "Pond" });
    await next();
    checkStore(l, { ...stored, name: "Pond" });
  } finally { h.release() }
  if (Date.now() - from > 10000) throw Error("SET-UP: the machine held the answer longer than ten seconds, " + (Date.now() - from) + " ms");
  await at(p, "#lg-section-save:enabled").waitFor();
  await quiet(p);
}
// A press has been worked off when Save can be pressed again and nothing follows.
async function quiet(p: Page) {
  await p.waitForTimeout(500);
  await at(p, "#lg-section-save:enabled").waitFor();
  await frames(p);
}
async function tram(p: Page) {
  if (!await answerBox(p, 1).isVisible()) await part(p, "choice");
  await show(p, entry(p).locator('[data-choice-field="label"]'));
  same("the answer typed", await answerBox(p, 1).inputValue(), "Tram");
}
async function river(p: Page) {
  await part(p, "body");
  await textField(p).fill("River");
  await frames(p);
}
// What the bar says about the section: its line, the unsaved dot, and whether Save can be pressed.
async function bar(p: Page) {
  const words = await seen(p);
  return { saved: words.split("\n").includes(SAVED), line: words.includes(LINE), unsaved: await dirty(p), lit: await at(p, "#lg-section-save").isEnabled() };
}
async function quietBar(p: Page) {
  await p.waitForTimeout(500);
  await frames(p);
}
const inLayers = (p: Page) => until("River in Layers", () => at(p, '[data-outline-qid="body"] > [data-outline-row]').innerText(), x => /River/.test(x) && !/Water/.test(x));
// After a reload: nothing unsaved, before and after the parts have been looked at.
async function reloaded(l: Lake, stored: State, answers: string[]) {
  const { p } = l, clean = { saved: false, line: false, unsaved: false, lit: false };
  same("reloaded bar", await bar(p), clean);
  same("reloaded name", await name(p).inputValue(), stored.name);
  await inLayers(p);
  same("reloaded card and its inner part in Layers", await p.locator('[data-outline-qid="card"],[data-outline-qid="inner"]').filter({ visible: true }).count(), 2);
  await at(p, '[data-outline-qid="card"] > [data-outline-row]').click();
  await at(p, panel + ' [data-insp-entry="part-card"]').waitFor();
  await tab(p, "Style");
  const shadow = entry(p).locator('[data-look-preset="part-card/style/shadow"]');
  await show(p, shadow);
  const list = at(shadow, "select");
  if (await list.isVisible()) same("reloaded Shadow", await list.locator("option:checked").innerText(), "Medium");
  else same("reloaded Shadow Medium", await button(shadow, "Medium").getAttribute("aria-pressed"), "true");
  await part(p, "body");
  same("reloaded Text", await textField(p).inputValue(), stored.text);
  await part(p, "choice");
  await show(p, entry(p).locator('[data-choice-field="label"]'));
  same("reloaded answers", [await answerBox(p, 0).inputValue(), await answerBox(p, 1).inputValue()], answers);
  same("still nothing unsaved", await bar(p), clean);
  checkStore(l, stored);
}
const desktopWait = { "motion.in.start@desktop": "delay", "motion.in.delay_ms@desktop": 1400 };
const mountain = "Mountain ".repeat(12).trim();
for (const width of [390, 1280]) describe(width + "px", () => {
  const row = (title: string, fn: (l: Lake) => Promise<void>, withCard = false) => it(title, () => lake(width, fn, withCard), 120000);
  row("T147.1 row 1 Bus of the other window stays, the typed Tram asks", async l => {
    const { p, w } = l, stored = { name: "Pond", car: "Bus" };
    await other(l, o => answer(o, "Car", "Bus"), { car: "Bus" });
    await held(l, { car: "Bus" }, async () => {
      await answer(p, "Train", "Tram");
      same("typed before the answer", await answerBox(p, 1).inputValue(), "Tram");
    });
    const g = gather();
    for (const when of ["with the answer", "after one more press", "after two more presses"]) {
      if (when !== "with the answer") {
        if (!await at(p, "#lg-section-save").isEnabled()) {
          await g.see(when, async () => { throw Error("Save can't be pressed, it says nothing is unsaved") });
          break;
        }
        await save(p);
        await p.waitForTimeout(500);
        // Grey for good = the press stored something: the checks below say what.
        await at(p, "#lg-section-save:enabled").waitFor({ timeout: 3000 }).catch(() => { });
        await frames(p);
      }
      await g.see(when + ", stored", async () => checkStore(l, stored));
      await g.see(when + ", PATCHes", async () => same("one PATCH " + N(w.patches), w.patches.length, 1));
      await g.see(when + ", LINE", () => line(p, LINE, 2500));
      await g.see(when + ", Tram", () => tram(p));
      await g.see(when + ", no Saved.", async () => same("lines so far " + N(w.feedback), w.feedback.some(t => t.includes(SAVED)), false));
    }
    g.end();
    await design(p, "save-bar-held-conflict");
  });
  row("T147.1 row 2 River of the other window joins, Tram is saved with one press", async l => {
    const { p, w } = l, stored = { name: "Pond", text: "River" };
    await other(l, async o => {
      await part(o, "body");
      await textField(o).fill("River");
      await frames(o);
    }, { text: "River" });
    await held(l, { text: "River" }, async () => {
      await answer(p, "Train", "Tram");
      same("typed before the answer", await answerBox(p, 1).inputValue(), "Tram");
    });
    checkStore(l, stored);
    same("PATCHes with the answer " + N(w.patches), w.patches.length, 1);
    const words = await seen(p);
    same("with the answer no LINE, no Saved., still unsaved " + N({ words, feedback: w.feedback }),
      [words.includes(LINE), words.includes(SAVED), w.feedback.some(t => t.includes(LINE) || t.includes(SAVED)), await dirty(p)], [false, false, false, true]);
    await tram(p);
    await until("River in Layers", () => at(p, '[data-outline-qid="body"] > [data-outline-row]').innerText(), x => /River/.test(x) && !/Water/.test(x));
    await design(p, "save-bar-held-typed");
    await save(p);
    await line(p, SAVED);
    same("PATCHes after the one more Save " + N(w.patches), w.patches.length, 2);
    const [first, second] = w.patches;
    same("the second PATCH " + N(w.patches), [Object.keys(JSON.parse(second!.body)), second!.match, second!.status], [["content_json"], first!.tag, 200]);
    checkStore(l, { ...stored, train: "Tram" });
    await go(p, l.url);
    await at(p, "[data-outline-current-section]").waitFor();
    same("reloaded name", await name(p).inputValue(), "Pond");
    await part(p, "choice");
    await show(p, entry(p).locator('[data-choice-field="label"]'));
    same("reloaded answers", [await answerBox(p, 0).inputValue(), await answerBox(p, 1).inputValue()], ["Car", "Tram"]);
    await medium(p);
    await tab(p, "Content");
    same("reloaded Text", await textField(p).inputValue(), "River");
    checkStore(l, { ...stored, train: "Tram" });
  });
  row("T147.1 row 3 River joins beside a card with Shadow, the name alone is saved with one press", async l => {
    const { p, w } = l, stored = { name: "Pond", text: "River" };
    await other(l, river, { text: "River" });
    await name(p).fill("Pond");
    await save(p);
    await until("the answer to the one press", async () => w.patches, x => x.length > 0 && x[0]!.status > 0);
    const g = gather();
    await g.see("Saved.", async () => {
      await until("Saved.", () => bar(p), x => x.saved && !x.unsaved && !x.lit, 10000).catch(() => { }); // what stood there is said below
      await quietBar(p);
      same("Saved. stands, no unsaved dot, Save grey, lines so far " + N(w.feedback), await bar(p), { saved: true, line: false, unsaved: false, lit: false });
    });
    await g.see("River in Layers", () => inLayers(p));
    await g.see("one PATCH", async () => same("PATCHes " + N(w.patches), w.patches.map(x => [JSON.parse(x.body), x.status]), [[{ section_name: "Pond" }, 200]]));
    await g.see("stored", async () => checkStore(l, stored));
    await go(p, l.url);
    await at(p, "[data-outline-current-section]").waitFor();
    await quietBar(p);
    await g.see("after a reload", () => reloaded(l, stored, ["Car", "Train"]));
    await g.see("one PATCH after the reload", async () => same("PATCHes " + N(w.patches), w.patches.length, 1));
    g.end();
  }, true);
  row("T147.1 row 4 beside a card with Shadow River joins, the typed Tram is saved with one press", async l => {
    const { p, w } = l, stored = { name: "Pond", text: "River" };
    await other(l, river, { text: "River" });
    await held(l, { text: "River" }, async () => {
      await answer(p, "Train", "Tram");
      same("typed before the answer", await answerBox(p, 1).inputValue(), "Tram");
    });
    checkStore(l, stored);
    same("PATCHes with the answer " + N(w.patches), w.patches.length, 1);
    same("with the answer no LINE, no Saved., still unsaved " + N(w.feedback), await bar(p), { saved: false, line: false, unsaved: true, lit: true });
    same("lines so far " + N(w.feedback), w.feedback.filter(t => t.includes(LINE) || t.includes(SAVED)), []);
    await tram(p);
    await inLayers(p);
    await save(p);
    await line(p, SAVED);
    same("PATCHes after the one Save " + N(w.patches), w.patches.map(x => x.status), [200, 200]);
    checkStore(l, { ...stored, train: "Tram" });
    await go(p, l.url);
    await at(p, "[data-outline-current-section]").waitFor();
    await quietBar(p);
    await reloaded(l, { ...stored, train: "Tram" }, ["Car", "Tram"]);
  }, true);
  row("T147.2 row 1 the Desktop refusal is found again under Wait", async l => {
    const { p, w } = l;
    await timingSetup(l);
    const stored = readStore(l.s, l.id);
    await refusedWait(l);
    await look(l, "next");
    await look(l, "title");
    await toTiming(p);
    const g = gather(), count = edits(w).length;
    await g.see("before anything is touched, Desktop", async () => same("Desktop on", await desktop(p), "true"));
    await g.see("before anything is touched, Wait", async () => same("Wait", await waitBox(p).inputValue(), "1.4"));
    await g.see("before anything is touched, refusal", () => refusal(p, "Wait"));
    await design(p, "timing-refused-back");
    for (const on of [false, true]) {
      if (await desktop(p) !== String(on)) await at(titleTiming(p), "[data-timing-desktop]").click();
      await frames(p);
      await at(titleTiming(p), "[data-timing-desktop]:enabled").waitFor();
      const when = "Desktop then " + (on ? "on" : "off");
      await g.see(when, async () => same("the switch", await desktop(p), String(on)));
      await g.see(when + ", Wait", async () => same("Wait", await waitBox(p).inputValue(), on ? "1.4" : "0"));
      await g.see(when + ", refusal", async () => {
        if (on) return refusal(p, "Wait");
        const words = await seen(p);
        same("the phone has no refusal " + N(words), [words.includes(REFUSED), await button(p, "Retry").isVisible()], [false, false]);
      });
    }
    g.end();
    same("switching sent no change " + N(edits(w)), edits(w).length, count);
    same("no section PATCH after the set-up " + N(w.patches), w.patches.length, 1);
    same("stored as after the set-up", readStore(l.s, l.id), stored);
  });
  row("T147.2 row 2 the hint is read whole, the long name ends in …", async l => {
    const { p, w } = l;
    await name(p).fill("");
    await hint(p, "before Save");
    await save(p);
    await quiet(p);
    await hint(p, "after Save");
    same("no PATCH " + N(w.patches), w.patches.length, 0);
    await name(p).fill(mountain);
    await p.keyboard.press("Tab");
    await frames(p);
    const got = await longFault(p, mountain);
    expect.soft(got.fault, "long name cut with … and whole in the title " + N(got)).toBe(false);
    await at(p.locator(top), ".builder-context > summary").click();
    same("whole name in ⋯", await at(p, "[data-full-section-name]").innerText(), mountain);
    same("no PATCH " + N(w.patches), w.patches.length, 0);
    checkStore(l, {});
  });

  row("Design Layout save-bar " + width, async l => {
    const { p, w } = l;
    await design(p, "save-bar", { prove: true });
    await name(p).fill("Pond");
    await design(p, "save-bar-typed");
    await name(p).fill("");
    await design(p, "save-bar-empty");
    await hint(p, "Design Phone and computer save-bar " + width);
    await plantHint(p, "save-bar-empty " + width);
    const ink = await hintInk(p);
    expect.soft(ink.fault, "Design Look save-bar " + width + ": the hint of the empty name is drawn in " + Object.keys(hintColours).join(" or ") + " " + N(ink)).toBe(false);
    await plantInk(p, "save-bar-empty " + width, "a hint in magenta", "#ff00ff", 1);
    await plantInk(p, "save-bar-empty " + width, "a hint in #6B7486 at half opacity", "#6B7486", 0.5);
    await save(p);
    await line(p, "Section name missing. Enter a name.");
    await design(p, "save-bar-empty-pressed");
    await name(p).fill("Pond");
    w.refuse = 422;
    await save(p);
    await line(p, "Not saved. Try again.");
    await design(p, "save-bar-refused");
    await save(p);
    await line(p, SAVED);
    checkStore(l, { name: "Pond" });
    await design(p, "save-bar-saved");
    await other(l, o => name(o).fill("Creek"), { name: "Creek" });
    await name(p).fill("Brook");
    await save(p);
    await line(p, LINE);
    await design(p, "save-bar-conflict");
    await name(p).fill(mountain);
    await p.keyboard.press("Tab");
    await design(p, "save-bar-long");
    await plantLong(p, "save-bar-long " + width);
    await at(p.locator(top), ".builder-context > summary").click();
    // Section usage (§2.4) is a count. Check the whole sentence separately.
    const usage = width <= 900 ? menuRoot : top;
    same("section usage", await at(p, usage + " > [data-studio-usage]").innerText(), "Used in 1 funnel");
    await design(p, "save-bar-menu", { extra: { root: menuRoot, content: "[data-full-section-name],[data-studio-usage]" } });
  });
  row("Design Look timing-refused " + width, async l => {
    const { p, w } = l;
    await at(p, "[data-outline-current-section]").click();
    const ids: string[] = [];
    for (const label of tabs) {
      await tab(p, label);
      const selected = at(entry(p), '[data-insp-tab="' + label + '"]');
      const fields = await selected.locator("select,input,textarea,button,summary").filter({ visible: true }).count();
      if (!fields) throw Error("Design Side panel empty " + label + " " + await seen(entry(p)));
      if (label === "Timing") await design(p, "timing-refused-empty", { fits: true });
      else await design(p, "timing-refused tab " + label, { quiet: true });
      for (let i = 0; i < 20; i++) { // folds are opened after the common settings have been measured
        const next = at(selected, "details:not([open]) > summary");
        if (!await next.isVisible()) break;
        await next.click();
        await frames(p);
      }
      ids.push(...await selected.locator("[data-insp-control],[data-look-editing]").filter({ visible: true })
        .evaluateAll((els: any[]) => els.map(e => e.dataset.inspControl || e.dataset.lookEditing)));
    }
    expect.soft(twice(ids), "Design One place timing-refused " + width + " " + N(twice(ids))).toEqual([]);
    await timingSetup(l);
    await refusedWait(l);
    await refusal(p, "Wait");
    await design(p, "timing-refused", { prove: true });
    await plantMoved(p, "timing-refused " + width);
    await at(titleTiming(p), "[data-timing-desktop]").click();
    await at(titleTiming(p), '[data-look-editing="motion.in.delay_ms"] input').waitFor();
    await design(p, "timing-refused-phone");
    await at(titleTiming(p), "[data-timing-desktop]").click();
    await button(p, "Retry").waitFor();
    w.block = false;
    await button(p, "Retry").click();
    await button(p, "Retry").waitFor({ state: "hidden" });
    await design(p, "timing-refused-typed");
    await save(p);
    await line(p, SAVED);
    if (!await waitBox(p).isVisible()) await toTimingFromTitle(p);
    await design(p, "timing-refused-saved");
  });
});

function gather() {
  const all: string[] = [];
  return {
    async see(step: string, check: () => Promise<unknown>) { try { await check() } catch (e) { all.push(step + ": " + String(e)) } },
    end() { if (all.length) throw Error(all.length + " wrong\n" + all.join("\n")) }
  };
}
async function planted(p: Page, title: string, rule: string, what: string, put: string, undo: string, read: () => Promise<string>) {
  let red = "";
  try {
    await p.evaluate(put);
    await frames(p);
    red = await read();
  } finally {
    await p.evaluate(undo);
    await frames(p);
  }
  if (!red) throw Error(title + " missed " + rule + " " + what);
  noteBreak(rule, title + " " + what, red);
}
const nameBox = 'document.querySelector("#lg-section-name")';
const plantHint = (p: Page, title: string) => planted(p, title, "Phone and computer", "a hint wider than its box",
  `window.t147hint=${nameBox}.placeholder;${nameBox}.placeholder=${N(mountain + " " + mountain)}`, `${nameBox}.placeholder=window.t147hint`,
  async () => { const x = await hintFault(p); return x.fault && x.hint.startsWith("Mountain") ? "hint wider than the room " + N(x) : "" });
const plantInk = (p: Page, title: string, what: string, colour: string, opacity: number) => planted(p, title, "Look", what,
  `document.head.insertAdjacentHTML("beforeend","<style id=t147ink>#lg-section-name#lg-section-name#lg-section-name::placeholder{color:${colour}!important;opacity:${opacity}!important;transition:none!important}</style>")`,
  `document.querySelector("#t147ink")?.remove()`,
  async () => { const x = await hintInk(p); return x.fault && Number(x.opacity) === opacity && x.hint.trim() ? "hint of the empty name in another colour " + N(x) : "" });
const plantLong = (p: Page, title: string) => planted(p, title, "Phone and computer", "a long name cut without …",
  `window.t147css=${nameBox}.style.cssText;${nameBox}.style.setProperty("text-overflow","clip","important")`, `${nameBox}.style.cssText=window.t147css`,
  async () => { const x = await longFault(p, mountain); return x.fault && x.end === "clip" ? "long name without … " + N(x) : "" });
async function plantMoved(p: Page, title: string) {
  const alert = await p.locator("[role=alert]").filter({ visible: true, hasText: REFUSED }).elementHandle();
  if (!alert) throw Error("the refusal went before the placement break");
  const css = await alert.evaluate((e: any) => {
    const old = e.style.cssText;
    for (const [k, v] of [["transition", "none"], ["position", "relative"], ["top", "52px"]]) e.style.setProperty(k, v, "important");
    return old;
  });
  let red: string;
  try {
    await frames(p);
    red = await refusal(p, "Wait").then(() => "", String);
  } finally { await alert.evaluate((e: any, old: string) => { e.style.cssText = old }, css) }
  if (!red.includes("directly under")) throw Error(title + " missed the moved refusal " + red);
  noteBreak("Look", title + " refusal moved 52 px below Wait", red);
}
const desktop = (p: Page) => at(titleTiming(p), "[data-timing-desktop]").getAttribute("aria-pressed");
// Desktop on, Wait 1.4 in one go, Tab, refused.
async function refusedWait({ p, w }: Lake) {
  await at(titleTiming(p), "[data-timing-desktop]").click();
  await at(titleTiming(p), '[data-look-editing="motion.in.delay_ms@desktop"] input').waitFor();
  same("Desktop on", await desktop(p), "true");
  same("nothing changed by the switch " + N(edits(w)), edits(w).length, 0);
  w.block = true;
  await waitValue(p, "1.4");
  await button(p, "Retry").waitFor();
  same("the refused request " + N(edits(w)), edits(w).map(a => [a.part, a.changes]), [["title", desktopWait]]);
}
// Pick a part in Layers and wait until its look is read and drawn.
async function look({ p, w }: Lake, id: string) {
  const from = w.asks.length;
  await at(p, '[data-outline-qid="' + id + '"] > [data-outline-row]').click();
  await until("look of " + id + " read", async () => w.asks.slice(from), l => l.some(a => a.part === id && a.done && !Object.keys(a.changes).length));
  await until("panel of " + id, async () => p.locator(panel + " [data-insp-entry]").filter({ visible: true }).evaluateAll((l: any[]) => l.map(e => e.dataset.inspEntry)),
    l => l.length === 1 && l[0].startsWith("part-") && (id === "title") === (l[0] === "part-headline"));
  await frames(p);
}
async function toTimingFromTitle(p: Page) { await part(p, "title"); await toTiming(p) }
async function toTiming(p: Page) {
  await tab(p, "Animation");
  await at(entry(p), "[data-part-timing]").click();
  await at(titleTiming(p), "[data-timing-desktop]:enabled").waitFor();
  await waitBox(p).waitFor();
  await frames(p);
}
async function refusal(p: Page, where: string) {
  const retry = button(p, "Retry"), message = p.locator("[role=alert]").filter({ visible: true, hasText: REFUSED });
  noLeak(await seen(p));
  same("one refusal", await message.count(), 1);
  same("refusal text", (await message.innerText()).replace(/\s*Retry\s*$/, "").trim(), REFUSED);
  same("one copy in editor", (await seen(p)).split(REFUSED).length - 1, 1);
  same("one Retry", await p.getByRole("button", { name: "Retry", exact: true }).count(), 1);
  const pos = async (e: Locator) => e.evaluate((el: any) => {
    const r = el.getBoundingClientRect(), s = el.ownerDocument.defaultView.getComputedStyle(el);
    return { x: r.left, y: r.top, end: r.bottom, right: r.right, color: s.color };
  });
  await retry.scrollIntoViewIfNeeded();
  await frames(p);
  const a = await pos(starts(p)), b = await pos(waitBox(p)), line = await pos(message), action = await pos(retry);
  const ink = await message.evaluate((e: any) => {
    const w = e.ownerDocument.defaultView;
    const text = e.ownerDocument.createTreeWalker(e, 4).nextNode();
    return w.getComputedStyle(text.parentElement).color;
  });
  const own = where === "Starts" ? a : b;
  if (ink !== "rgb(192, 57, 43)" || line.y - own.end < -1 || line.y - own.end > 16 || Math.abs(line.x - own.x) > 1 ||
    action.y > line.end || action.end < line.y || where === "Starts" && line.end > b.y + 1)
    throw Error("Look refusal directly under " + where + " saw " + N({ a, b, line, action, ink }));
}
const entry = (p: Page) => at(p, panel + " [data-insp-entry]");
const tab = async (p: Page, label: string) => {
  const t = at(p, panel + ' [data-insp-tab-btn="' + label + '"]');
  if (await t.getAttribute("aria-selected") !== "true") await t.click();
  await frames(p);
};
async function part(p: Page, id: "body" | "title" | "address" | "choice") {
  const kind = { body: "text", title: "headline", address: "address", choice: "choice" }[id];
  await at(p, '[data-outline-qid="' + id + '"] > [data-outline-row]').click();
  await at(p, panel + ' [data-insp-entry="part-' + kind + '"]').waitFor();
  await tab(p, "Content");
}
// Open only folds on the path to this control. An ancestor may itself be folded.
async function show(p: Page, target: Locator) {
  await target.first().waitFor({ state: "attached" });
  await expand(target, p);
  await target.filter({ visible: true }).first().waitFor();
}
async function expand(target: Locator, p: Page) {
  for (let i = 0; i < 6; i++) {
    const fold = target.first().locator("xpath=ancestor::details[not(@open)]/summary").filter({ visible: true }).first();
    if (!await fold.isVisible()) break;
    await fold.click();
    await frames(p);
  }
}
const textField = (p: Page) => at(entry(p), '[data-insp-control="part-text/content/text"] :is(textarea,input,[contenteditable=true])');
const answerBox = (p: Page, i: number) => entry(p).locator('[data-choice-field="label"]').filter({ visible: true }).nth(i);
async function answer(p: Page, from: string, to: string) {
  await part(p, "choice");
  await show(p, entry(p).locator('[data-choice-field="label"]'));
  const box = answerBox(p, from === "Car" ? 0 : 1);
  same("answer to change", await box.inputValue(), from);
  await box.fill(to);
  await frames(p);
}
async function picker(p: Page, label: string, offer: string) {
  const key = label === "Travel" ? "" : '[data-inspector-map-key="home_' + label.toLowerCase() + '"]';
  const group = entry(p).locator('[data-insp-control$="/where-the-answer-goes"]');
  if (await group.count()) await expand(group.first(), p);
  const row = entry(p).locator("[data-inspector-map-offer]" + key).filter({ has: p.locator("span").filter({ hasText: new RegExp("^" + offer + "$") }) });
  await show(p, row);
  return row.filter({ visible: true }).first();
}
async function map(p: Page, label: string, offer: string, path: string) {
  if (label !== "Travel" || !await at(p, panel + ' [data-insp-entry="part-choice"]').isVisible()) await part(p, label === "Travel" ? "choice" : "address");
  const row = await picker(p, label, offer);
  const choices = at(row, "select[data-inspector-quickmap]");
  if (await choices.isVisible()) await choices.selectOption({ value: "data." + path });
  else await button(row, new RegExp(path, "i")).click();
  await frames(p);
  await mapped(row, path);
}
async function mapped(row: Locator, path: string) {
  const list = at(row, "select[data-inspector-quickmap]");
  if (await list.isVisible()) same("picked field", await list.inputValue(), "data." + path);
  else same("picked field in choice bar", await button(row, new RegExp(path, "i")).getAttribute("aria-pressed"), "true");
}
async function medium(p: Page) {
  await part(p, "body");
  await tab(p, "Style");
  const suffix = "/space-above-and-below-overrides-the-section-gap";
  const preset = entry(p).locator('[data-look-preset$="' + suffix + '"]');
  await preset.first().waitFor({ state: "attached" });
  const row = preset.first();
  await show(p, row);
  const list = at(row, "select");
  if (await list.isVisible()) same("Vertical space", await list.evaluate((e: any) => e.selectedOptions[0].text.trim()), "Medium");
  else same("Vertical space", await button(row, "Medium").getAttribute("aria-pressed"), "true");
}
async function timingSetup(l: Lake) {
  const { p, w } = l;
  await at(p, "[data-outline-current-section]").click();
  await tab(p, "Timing");
  await button(entry(p), "One after another").click();
  await save(p);
  await line(p, SAVED);
  await toTimingFromTitle(p);
  same("One after another saved", await button(entry(p), "One after another").getAttribute("aria-pressed"), "true");
  same("initial Starts", await starts(p).evaluate((e: any) => e.matches("select") ? e.selectedOptions[0].text : e.querySelector('[aria-pressed="true"]').textContent.trim()), "With screen");
  same("initial Wait", Number(await waitBox(p).inputValue()), 0);
  w.asks.length = 0;
}
const titleTiming = (p: Page) => at(p, panel + ' [data-part-start="title"]');
const waitBox = (p: Page) => at(titleTiming(p), "[data-timing-wait] input");
// T115: the installed select supplies either the list or its compact bar.
const starts = (p: Page) => at(titleTiming(p), "select[data-timing-starts], [data-timing-starts] + [data-choice-bar]");
async function waitValue(p: Page, value: string) {
  await waitBox(p).fill(value);
  await p.keyboard.press("Tab")
}
