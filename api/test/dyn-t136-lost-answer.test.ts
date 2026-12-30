import { judgeStudioMenu } from "./helpers/dyn-t115-136-menu";
import { describe, expect, it } from "vitest";
import { API, button, editSection, go, openStage, seen, type Obj, type Page, type Stage, type Locator } from "./helpers/t39-stage";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { judge, picture, twice, noteBreak, breakIt, type Region, type Finding } from "./helpers/cms-design";

const LOST = "Save not confirmed. Try again.";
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
async function line(p: Page, want: string) {
  const read = async () => ({ words: await seen(p), unsaved: await dirty(p) });
  if (want === SAVED) {
    await p.locator("[data-insp-save-status]").filter({ visible: true, hasText: /^Saved\.$/ }).first().waitFor({ timeout: 10000 });
    await p.waitForLoadState("load");
    await at(p, "[data-outline-current-section]").waitFor();
  }
  const got = await until(want, read, x => x.words.split("\n").includes(want) && x.unsaved === (want !== SAVED));
  same("other messages", [LINE, SAVED, LOST].filter(t => t !== want && got.words.includes(t)), []);
  noLeak(got.words);
  await frames(p);
}
function noLeak(words: string) {
  if (/zebra|unexpected token|failed to fetch|networkerror|connectionreset|unexpected end|bad_request/i.test(words)) throw Error(N(words));
}

// Only first-window section writes enter this log. Forward the complete URL to the
// admin handler. After a lost answer the next press first reads what is stored: each reading
// is logged once it is answered, with the number of PATCHes at its request and at its answer.
type Patch = { url: string; body: string; match: string; status: number; tag: string; reply?: string; lost?: boolean };
type Read = { url: string; status: number; from: number; to: number };
type Gate = { reached: boolean; wait: Promise<void>; release: () => void };
function gate(): Gate {
  let release!: () => void;
  const wait = new Promise<void>(r => { release = r });
  return { reached: false, wait, release };
}
type Wire = { patches: Patch[]; reads: Read[]; feedback: string[]; lose?: boolean; hold?: Gate; refuse?: number; body?: string; plans: Obj[]; block?: boolean; errors: string[] };
async function intercept(s: Stage, p: Page, id: string) {
  const w: Wire = { patches: [], reads: [], feedback: [], plans: [], errors: [] };
  // The editor embeds the opening revision in its HTML. Read the same view
  // independently now, before any edits or the lost-answer read guard.
  const opening = await s.ask(API + "/sections/" + id + "?look_view=1", { method: "GET" });
  const tag = opening.headers.get("etag");
  if (!opening.ok || !tag || tag === "*") throw Error("opening section ETag " + N({ status: opening.status, tag }));
  same("revision at open", await js(p, 'JSON.parse(document.querySelector("#lg-section-data").textContent).revision'), tag);
  // Keep even a transient refusal that a later reload would erase.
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
  await p.route("**/*", async route => {
    const r = route.request(), u = new URL(r.url()), path = u.pathname + u.search, method = r.method(), body = r.postData();
    const section = u.pathname === API + "/sections/" + id;
    const plan = u.pathname.endsWith("/looks/plan") && method === "POST";
    const reading = section && method === "GET" && w.patches.at(-1)?.lost, from = w.patches.length;
    if (!(section && method === "PATCH") && !plan && !reading) return route.fallback();
    try {
      const headers = await r.allHeaders();
      if (reading) {
        const { hold } = w;
        w.hold = undefined;
        const res = await s.ask(path, { method, headers }), bytes = Buffer.from(await res.arrayBuffer());
        if (hold) {
          hold.reached = true;
          await hold.wait
        }
        w.reads.push({ url: path, status: res.status, from, to: w.patches.length });
        return await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: bytes });
      }
      if (plan) {
        const data = JSON.parse(body!);
        if (!titleChanges(data)) return route.fallback();
        w.plans.push(data);
        if (w.block) return await route.fulfill({ status: 422, json: { code: "unknown", error: "zebra".repeat(40) } });
        return route.fallback();
      }
      const patch: Patch = { url: path, body: body!, match: headers["if-match"] ?? "", status: 0, tag: "" };
      if (!w.patches.length && patch.match !== tag)
        w.errors.push("first PATCH If-Match expected opening ETag " + N(tag) + " saw " + N(patch));
      w.patches.push(patch);
      const { hold, lose, refuse } = w;
      w.hold = undefined;
      w.lose = false;
      w.refuse = undefined;
      const res = refuse ? new Response(w.body ?? N({ error: "zebra".repeat(40), code: "unknown" }), { status: refuse, headers: { "content-type": "application/json" } }) :
        await s.ask(path, { method, headers, body });
      patch.status = res.status;
      patch.tag = res.headers.get("etag") ?? "";
      const bytes = Buffer.from(await res.arrayBuffer());
      if (!res.ok) patch.reply = bytes.toString();
      if (hold) {
        hold.reached = true;
        await hold.wait
      }
      if (lose) {
        patch.lost = true;
        return await route.abort("connectionreset")
      }
      await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: bytes });
    } catch (e) {
      w.errors.push(String(e));
      await route.abort().catch(() => { });
    }
  });
  return w;
}
function good(w: Wire, i: number, keys?: string[]) {
  const x = w.patches[i];
  if (!x || x.status !== 200 || !x.match || x.match === "*" || !x.tag) throw Error("expected tagged PATCH and 200 " + N(w));
  if (keys) same("PATCH " + i + " " + x.body, Object.keys(JSON.parse(x.body)).sort(), keys.sort());
  return x;
}
// The press after lost PATCH i reads what is stored, then sends only what isn't stored yet:
// `extra` = one PATCH with these keys and 200; `conflict` = the lost request again and 412; neither = no PATCH.
function replay(w: Wire, i: number, extra?: string[], conflict = false) {
  const lost = good(w, i), again = w.patches[i + 1];
  same("the lost PATCH " + N(w), lost.lost, true);
  same("PATCH codes " + N(w), w.patches.map(x => x.status), [...Array(i + 1).fill(200), ...(extra ? [200] : conflict ? [412] : [])]);
  if (!w.reads.some(x => x.status === 200 && x.from === i + 1 && x.to === i + 1))
    throw Error("expected a GET answered 200 after the lost PATCH and before the next one " + N(w));
  if (conflict) same("same request " + N(w), [again?.url.split("?")[0], again?.body, again?.match], [lost.url.split("?")[0], lost.body, lost.match]);
  if (extra) {
    same("If-Match of follow-up " + N(w), good(w, i + 1, extra).match, lost.tag);
    const before = JSON.parse(lost.body), now = JSON.parse(again!.body);
    same("already stored but sent again " + N(w), Object.keys(now).filter(key => key in before && N(now[key]) === N(before[key])), []);
    same("no conflict while working alone", w.feedback.filter(t => t.includes(LINE)), []);
  }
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
    const put = `(()=>{const e=document.createElement("div");e.id="t136";e.style.cssText="position:fixed!important;left:0!important;top:0!important;width:210px!important;z-index:99999!important";e.innerHTML=${N(html)};document.querySelector(${N(target)}).append(e)})()`;
    same(title + " missed " + rule + " " + what, await breakIt(p, region, rule, title + " " + what, put, "document.querySelector('#t136')?.remove()"), true);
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
    `(()=>{const e=document.querySelector("#lg-section-save");window.t136style=e.style.cssText;e.style.setProperty("display","none","important")})()`,
    'document.querySelector("#lg-section-save").style.cssText=window.t136style');
  await own("One place", "two Lake labels", () => places(p, region.root),
    `document.querySelector(${N(region.root)}).insertAdjacentHTML("beforeend","<div id=t136><label>Lake duplicate</label><label>Lake duplicate</label></div>")`,
    "document.querySelector('#t136').remove()");
  if (region.root === top) {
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
  const undo = "document.querySelector('#t136')?.remove()";
  const label = "<div style='height:24px!important;line-height:24px!important'>Clipped row</div>";
  for (const [rule, what, fault] of [
    ["Minimal", "unreachable row", "position:fixed!important;top:110vh!important"],
    ["Phone and computer", "half a row", "height:12px!important;overflow:clip!important"]
  ] as const) {
    try {
      await p.evaluate(insert(`<div id="t136" style="${fault}">${label}</div>`));
      await frames(p);
      const got = await reachable(p, region.root);
      const red = got.find(x => x.rule === rule && x.says.includes("Clipped row"));
      if (!red) throw Error(title + " missed " + what + " saw " + N(got));
      noteBreak(rule, title + " " + what, red.says);
    } finally { await p.evaluate(undo) }
  }
  const cover = "<div id=t136 style='position:relative!important'><div>Under cover</div><div style='position:absolute!important;inset:0!important;background:white!important;z-index:9999!important'>Cover</div></div>";
  try {
    await p.evaluate(insert(cover));
    await p.locator("#t136").scrollIntoViewIfNeeded();
    await frames(p);
    const got = await judge(p, region);
    const red = got.find(x => x.rule === "Phone and computer" && x.says.includes("covered by Cover: Under cover"));
    if (!red) throw Error(title + " missed covered row saw " + N(got));
    noteBreak(red.rule, title + " covered row", red.says);
  } finally { await p.evaluate(undo) }
}

async function duplicateTitle(p: Page, title: string) {
  const row = at(p, panel + " .studio-title-row");
  await row.evaluate((e: any) => {
    const second = e.cloneNode(true);
    second.id = "t136";
    e.after(second);
  });
  try {
    await frames(p);
    const got = await places(p, panel);
    const red = got.find(x => x.says === "title show stands there 2 times");
    if (!red) throw Error(title + " missed duplicate Title Show saw " + N(got));
    noteBreak("One place", title + " two Title rows with Show", red.says);
  } finally { await p.evaluate("document.querySelector('#t136')?.remove()") }
}

async function design(p: Page, screen: string, prove = false, extra?: Region) {
  const timing = screen.startsWith("timing"), width = p.viewportSize()!.width;
  const title = screen + " " + width, found: Finding[] = [];
  const section: Region = { root: panel, tabs, tabsAt: panel + " [data-insp-tab-btn]", fits: screen === "timing-open", panelSpacing: true };
  const menu = extra?.root === menuRoot;
  const bar: Region = { root: top, fits: true, content: "#lg-section-name,[data-full-section-name]" };
  const rail: Region = { root: layers, content: "[data-outline-words]", tabs: ["Layers", "Add"], tabsAt: ".studio-rail-tabs [role=tab]" };
  await p.mouse.move(0, 0);
  if (menu) await at(p, menuRoot).waitFor();
  else await expect.poll(() => p.evaluate(`document.querySelector("${phone}")?.contentDocument?.body?.innerText.includes("Lake")`), { timeout: 7000 }).toBe(true);
  await js(p, `document.querySelector("${timing || extra?.root === panel ? panel : top}").scrollIntoView({block:"start"})`);
  if (timing && await button(p, "Retry").isVisible()) await button(p, "Retry").scrollIntoViewIfNeeded();
  await frames(p);
  await picture(p, screen);
  if (!menu) found.push(...await layout(p, screen === "save-bar-add"), ...await canvasIssues(p));
  const regions: Region[] = menu ? [] : [bar, rail, { root: "[data-section-feedback]" }];
  if (timing) regions.push(section);
  if (extra) regions.push(extra);
  for (const r of regions) {
    if (r.fits || r.root === panel) await js(p, `document.querySelector(${N(r.root)}).scrollIntoView({block:"start"})`);
    found.push(...await (menu ? judgeStudioMenu : judge)(p, r), ...await places(p, r.root));
    if ((r.root === panel && !r.fits) || menu) found.push(...await reachable(p, r.root));
  }
  if (screen === "section-content") await duplicateTitle(p, title);
  if (screen === "timing-open") await breaks(p, section, title, true);
  if (screen === "timing-refused") await reachBreaks(p, section, title);
  if (screen === "save-bar-menu" && extra) await reachBreaks(p, extra, title);
  if (timing) {
    const words = await seen(p.locator(panel));
    const common = screen === "timing-open" ? ["Move on", "Parts appear"] : ["Move on", "Parts appear", "Starts", "Wait"];
    for (const label of common) if (!words.toLowerCase().includes(label.toLowerCase()))
      found.push(finding("Minimal", label + " absent from " + words));
  }
  if (prove) {
    await breaks(p, timing ? section : bar, title);
    if (!timing) {
      const [what, html] = probes["Side panel"]!;
      same("Side panel rail tabs", await breakIt(p, rail, "Side panel", title + " " + what,
        `document.querySelector('.studio-rail-tabs').insertAdjacentHTML("beforeend",${N(html)})`,
        "document.querySelector('.studio-rail-tabs [data-insp-tab-btn=Extra]').remove()"), true);
    }
  }
  for (const rule of new Set([...rules, ...found.map(x => x.rule)]))
    expect.soft(found.filter(x => x.rule === rule), "Design " + rule + " " + title + " " + N(found.filter(x => x.rule === rule))).toEqual([]);
}

type State = { name?: string; text?: string; car?: string; key?: string; state?: boolean; beta?: boolean };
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
async function lake(width: number, run: (l: Lake) => Promise<void>, many = false) {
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
      ...Array.from({ length: many ? 14 : 0 }, (_, i) => ({
        type: "TextBlock", question_id: "extra_" + i, props: { role: "body", text: "Extra line " + (i + 1) }
      })),
      { type: "ContinueButton", question_id: "next", props: { label: "Continue" } }
    ]);
    const q = await s.send("POST", "/quotes", { quote_name: "Lake", funnel_name: "Lake", activity: "quote_funnel", verticals: ["finance"], status: "active" });
    const f = q.funnels[0];
    await s.pages(f.variants[0].public_id, [id]);
    await markNewerEngine(s.db as never, f.public_id);
    const url = editSection(id, q.public_id ?? q.quote.public_id), p = await open(s, url, width);
    try {
      await map(p, "City", "Alpha", "city");
      await save(p);
      await line(p, SAVED);
    } catch (error) {
      throw Error("Home City picker and Save " + N({ words: await seen(p), sent: p.sent.filter(x => x.method === "PATCH"), errors: p.said }), { cause: error });
    }
    await go(p, url);
    await at(p, "[data-outline-current-section]").waitFor();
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
  choice.choices[1].label = "Train";
  choice.internal_field = v.key ?? "travel";
  expected.offers = v.beta ? [l.alpha, l.beta] : [l.alpha];
  const alpha = expected.maps[0];
  expected.maps = [{ ...alpha, question_id: "address", question_key: "home", internal_field: v.state ? "home_state" : "home_city", offer_id: l.alpha, offer_payload_field_path: "data.city" }];
  if (v.beta) expected.maps.push({
    ...alpha, question_id: "choice", question_key: "travel", internal_field: v.key ?? "travel",
    offer_id: l.beta, offer_payload_field_path: "data.travel", provider_expected_type: "string", answer_type: "enum"
  });
  same("stored section", JSON.parse(N(actual)), expected);
  same("Text spacing", body.props.dyn?.spacing, undefined);
  same("above and below", [body.look?.body_text?.["place.above"], body.look?.body_text?.["place.below"]], ["md", "md"]);
}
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
async function lost(l: Lake, v: State, keys?: string[]) {
  const { w, p } = l, i = w.patches.length;
  w.lose = true;
  if (i === 0) checkStore(l, {});
  await save(p);
  await line(p, LOST);
  good(w, i, keys);
  checkStore(l, v);
  same("one press before replay", w.patches.length, i + 1);
  if (v.name) same("name after LOST", await name(p).inputValue(), v.name);
  if (v.text) same("Text after LOST", await textField(p).inputValue(), v.text);
  if (v.key) same("Saves to after LOST", await savesBox(p).inputValue(), v.key);
}
async function conflict(l: Lake, v: State) {
  await frames(l.p);
  await line(l.p, LINE);
  // On a second press the line can still be the first one's: leave time for a late PATCH before the count.
  await l.p.waitForTimeout(1000);
  await line(l.p, LINE);
  checkStore(l, v);
}
// Holds the next answer of the server: the reading after a lost PATCH, else the PATCH itself.
async function hold(l: Lake, edit: () => Promise<void>) {
  const h = l.w.hold = gate();
  try {
    await save(l.p);
    await until("server answered", async () => ({ reached: h.reached, patches: l.w.patches }), x => x.reached);
    await edit();
  } finally { h.release() }
}
const nameOnly = ["section_name"];
const waitChanges = { "motion.in.start": "delay", "motion.in.delay_ms": 1400 };
for (const width of [390, 1280]) describe(width + "px", () => {
  const row = (title: string, fn: (l: Lake) => Promise<void>, many = false, longPhone = false) => it(title, () => lake(width, fn, many), longPhone && width === 390 ? 240_000 : 120_000);
  row("T136.1 row 1 one press saves the second name", async l => {
    const { p, w } = l;
    await name(p).fill("Pond");
    await lost(l, { name: "Pond" }, nameOnly);
    await name(p).fill("Brook");
    checkStore(l, { name: "Pond" });
    await save(p);
    await line(p, SAVED);
    replay(w, 0, nameOnly);
    checkStore(l, { name: "Brook" });
    same("editor", await name(p).inputValue(), "Brook");
  });
  row("T136.1 row 2 a competing change to Alpha blocks the new mapping twice", async l => {
    const { p, w } = l, v = { text: "River" };
    await part(p, "body");
    await textField(p).fill(v.text);
    await p.keyboard.press("Tab");
    await frames(p);
    await lost(l, v, ["content_json"]);
    const stored = { ...v, state: true };
    await other(l, o => map(o, "State", "Alpha", "city"), stored);
    await map(p, "Travel", "Beta", "travel");
    checkStore(l, stored);
    for (let n = 0; n < 2; n++) {
      await save(p);
      await conflict(l, stored);
      await mappedTravel(p);
      replay(w, 0);
    }
  });
  row("T136.1 row 3 Tram typed during replay survives Bus in the other window", async l => {
    const { p, w } = l, v = { name: "Pond" }, stored = { ...v, car: "Bus" };
    await name(p).fill(v.name);
    await lost(l, v, nameOnly);
    await other(l, o => answer(o, "Car", "Bus"), stored);
    await hold(l, async () => {
      same("the reading is held, nothing sent " + N(w), w.patches.length, 1);
      checkStore(l, stored);
      await answer(p, "Train", "Tram");
      same("typed before release", await answerBox(p, 1).inputValue(), "Tram");
    });
    for (let n = 0; n < 2; n++) {
      if (n) await save(p);
      await conflict(l, stored);
      replay(w, 0);
      same("Tram still typed", await answerBox(p, 1).inputValue(), "Tram");
    }
  });
  row("T136.1 row 4 only the name changes across a slow save and a lost one", async l => {
    const { p, w } = l;
    const opened = await p.evaluate("performance.timeOrigin");
    await name(p).fill("Pond");
    await hold(l, async () => {
      checkStore(l, { name: "Pond" });
      await name(p).fill("Brook")
    });
    await released(p);
    same("same document", await p.evaluate("performance.timeOrigin"), opened);
    same("still editing", await name(p).inputValue(), "Brook");
    same("second draft", await dirty(p), true);
    checkStore(l, { name: "Pond" });
    good(w, 0, nameOnly);
    await medium(p);
    checkStore(l, { name: "Pond" });
    await lost(l, { name: "Brook" }, nameOnly);
    same("second If-Match", w.patches[1]!.match, w.patches[0]!.tag);
    await name(p).fill("River");
    checkStore(l, { name: "Brook" });
    await save(p);
    await line(p, SAVED);
    replay(w, 1, nameOnly);
    checkStore(l, { name: "River" });
    await medium(p);
  });
  row("T136.1 row 5 the new answer name reaches Beta", async l => {
    const { p, w } = l, v = { key: "journey" };
    await part(p, "choice");
    await savesTo(p, v.key);
    await lost(l, v);
    await map(p, "Travel", "Beta", "travel");
    checkStore(l, v);
    await save(p);
    await line(p, SAVED);
    replay(w, 0, ["answer_maps", "selected_offers"]);
    checkStore(l, { ...v, beta: true });
    await mappedTravel(p);
  });
  row("T136.1 row 6 a competing name returns 412", async l => {
    const { p, w } = l;
    await name(p).fill("Pond");
    await lost(l, { name: "Pond" }, nameOnly);
    await other(l, o => name(o).fill("Creek").then(() => { }), { name: "Creek" });
    await save(p);
    await conflict(l, { name: "Creek" });
    replay(w, 0, undefined, true);
    same("own name", await name(p).inputValue(), "Pond");
    await design(p, "save-bar-conflict");
  });
  for (const n of [1, 2, 3]) row("T136.2 row " + n + " " + ["", "Starts refusal", "Wait refusal", "Retry then Save"][n], async l => {
    const { p, w } = l;
    await timingSetup(l);
    w.block = true;
    if (n === 1) await scrollStart(p); else await waitValue(p, "1.4");
    await button(p, "Retry").waitFor();
    const edit = w.plans.at(-1)?.changes;
    if (n === 1) same("Starts sent", edit?.["motion.in.start"], "scroll");
    else same("Wait sent", edit, waitChanges);
    same("no section Save for a refused plan", w.patches.length, 1);
    if (n !== 3) {
      await design(p, n === 1 ? "timing-refused" : "timing-refused-wait", n === 1);
      const where = n === 1 ? "Starts" : "Wait";
      await refusal(p, where);
      const alert = await p.locator("[role=alert]").filter({ visible: true, hasText: REFUSED }).elementHandle();
      if (!alert) throw Error("Look refusal disappeared before placement probe");
      const css = await alert.evaluate((e: any) => {
        const old = e.style.cssText;
        e.style.setProperty("transition", "none", "important");
        e.style.setProperty("position", "relative", "important");
        e.style.setProperty("top", "52px", "important");
        return old;
      });
      try {
        await frames(p);
        const red = await refusal(p, where).then(() => "", String);
        if (!red.includes("Look refusal directly under")) throw Error("Look missed displaced " + where + " refusal " + red);
        noteBreak("Look", "timing-refused " + width + " moved " + where + " refusal 52px below box", red);
      } finally { await alert.evaluate((e: any, old: string) => { e.style.cssText = old }, css) }
      return;
    }
    await retryWait(l);
    await design(p, "timing-accepted");
    await save(p);
    await line(p, SAVED);
    same("stored Wait", readStore(l.s, l.id).content.components[0].look?.headline?.["motion.in.delay_ms"], 1400);
    await design(p, "save-bar-timing-saved");
    if (!await waitBox(p).isVisible()) await timing(p);
    await design(p, "timing-saved");
    await p.reload({ waitUntil: "load" });
    await at(p, "[data-outline-current-section]").waitFor();
    await timing(p);
    same("reloaded Wait", await waitBox(p).inputValue(), "1.4");
  }, false, n === 3);
  row("T136.2 row 2 decision 7 Phone Wait refusal stays with Phone", async l => {
    const { p, w } = l;
    await timingSetup(l);
    w.block = true;
    await waitValue(p, "1.4");
    await button(p, "Retry").waitFor();
    await refusal(p, "Wait");
    const count = w.plans.length;
    same("refused Phone Wait", w.plans.at(-1)?.changes, waitChanges);
    const device = at(titleTiming(p), "[data-timing-desktop]");
    for (const desktop of [true, false]) {
      await device.click();
      await frames(p);
      same("Desktop picked", await device.getAttribute("aria-pressed"), String(desktop));
      await at(titleTiming(p), `[data-look-editing="motion.in.delay_ms${desktop ? "@desktop" : ""}"] input`).waitFor();
      await design(p, desktop ? "timing-desktop" : "timing-phone-return");
      if (desktop) {
        const words = await seen(p);
        noLeak(words);
        same("Desktop has no Phone error " + N(words), [words.includes(REFUSED), await button(p, "Retry").isVisible()], [false, false]);
      } else await refusal(p, "Wait");
      same("switching device sent no changes " + N(w.plans), w.plans.length, count);
    }
    await retryWait(l);
  }, false, true);
  row("Design One place timing-refused " + width, async l => {
    const { p } = l;
    await at(p, "[data-outline-current-section]").click();
    const ids: string[] = [];
    for (const label of tabs) {
      await tab(p, label);
      const selected = at(entry(p), '[data-insp-tab="' + label + '"]');
      const fields = await selected.locator("select,input,textarea,button,summary").filter({ visible: true }).count();
      if (!fields) throw Error("Design Side panel empty " + label + " " + await seen(entry(p)));
      await design(p, "section-" + label.toLowerCase().replace(" ", "-"), false, { root: panel, tabs, tabsAt: panel + " [data-insp-tab-btn]" });
      // Folds are opened after the common settings have been measured.
      for (let i = 0; i < 20; i++) {
        const next = at(selected, "details:not([open]) > summary");
        if (!await next.isVisible()) break;
        await next.click();
        await frames(p);
      }
      ids.push(...await selected.locator("[data-insp-control],[data-look-editing]").filter({ visible: true })
        .evaluateAll((els: any[]) => els.map(e => e.dataset.inspControl || e.dataset.lookEditing)));
    }
    same("Design One place timing-refused " + width, twice(ids), []);
  });
  row("Design Minimal timing-refused " + width, async l => {
    await timingSetup(l);
    const { p, w } = l;
    // The section owns Save in Timing too. Exercise its pending and lost states without entering invalid times.
    await longName(p);
    await design(p, "timing-long");
    const menu = at(p.locator(top), ".builder-context > summary");
    await menu.click();
    await design(p, "save-bar-timing-menu", false, { root: menuRoot, content: "[data-full-section-name]" });
    await menu.click();
    await name(p).fill("");
    await save(p);
    await localRefusal(p);
    await design(p, "timing-local");
    await name(p).fill("Coast");
    await hold(l, async () => {
      await name(p).fill("Valley");
      await design(p, "timing-sending");
    });
    await released(p);
    w.lose = true;
    await save(p);
    await line(p, LOST);
    same("name stored before lost reply", readStore(l.s, l.id).name, "Valley");
    await design(p, "timing-lost");
    const otherPage = await open(l.s, l.url, width);
    try {
      await name(otherPage).fill("Creek");
      await save(otherPage);
      await line(otherPage, SAVED);
    } finally { await otherPage.context().close() }
    await save(p);
    await line(p, LINE);
    await design(p, "timing-conflict");
  }, true);
  row("Design Layout save-bar " + width, async l => {
    const { p, w } = l;
    await design(p, "save-bar", true);
    await at(p, '[data-rail-tab="add"]').click();
    await design(p, "save-bar-add");
    await at(p, '[data-rail-tab="layers"]').click();
    await name(p).fill("");
    await design(p, "save-bar-empty");
    await save(p);
    await localRefusal(p);
    await design(p, "save-bar-local");
    await name(p).fill("Pond");
    await design(p, "save-bar-draft");
    w.refuse = 422;
    await save(p);
    await serverRefusal(p);
    await design(p, "save-bar-refused");
    await hold(l, async () => {
      await name(p).fill("Brook");
      await design(p, "save-bar-sending")
    });
    await released(p);
    await lost(l, { name: "Brook" });
    await design(p, "save-bar-lost");
    await save(p);
    await line(p, SAVED);
    await design(p, "save-bar-saved");
    await name(p).fill("Stream");
    await frames(p);
    same("Saved clears", (await seen(p)).includes(SAVED), false);
  });
  row("Design Canvas save-bar " + width, async ({ p }) => {
    await at(p, "[data-outline-current-section]").click();
    await p.mouse.move(0, 0);
    const title = p.frameLocator(phone).locator('[data-question-id="title"],[data-lg-dyn-id="title"],h1.lg-headline')
      .filter({ visible: true }).first();
    await title.waitFor();
    await frames(p);
    same("Canvas neutral", await canvasIssues(p), []);
    await title.scrollIntoViewIfNeeded();
    const visible = await title.boundingBox();
    if (!visible) throw Error("Canvas Title disappeared");
    await p.mouse.move(visible.x + visible.width / 2, visible.y + visible.height / 2);
    await frames(p);
    same("Canvas pointed at Title", await canvasIssues(p), []);
    await part(p, "title");
    await design(p, "save-bar-picked", false, { root: panel, tabs: ["Content", "Style", "Animation", "Show when"], tabsAt: panel + " [data-insp-tab-btn]" });
  });
  row("Design Controls save-bar " + width, async l => {
    await medium(l.p);
    checkStore(l, {});
  });
  row("Design Words save-bar " + width, async l => {
    const { p, w } = l;
    for (const [i, body] of ["zebra".repeat(40), "", '{"error":"zebra'].entries()) {
      const draft = "Lake " + i;
      await name(p).fill(draft);
      w.refuse = 422;
      w.body = body;
      await save(p);
      await serverRefusal(p);
      same("refusal count", w.patches.length, i + 1);
      same("kept after refusal", await name(p).inputValue(), draft);
      checkStore(l, {});
    }
    w.refuse = 503;
    w.body = "zebra".repeat(40);
    await save(p);
    await line(p, LOST);
    checkStore(l, {});
    await save(p);
    await line(p, SAVED);
    checkStore(l, { name: "Lake 2" });
    same("repeated after 503", w.patches.slice(3).map(x => [x.body, x.match, x.status]), [
      [w.patches[3]!.body, w.patches[3]!.match, 503], [w.patches[3]!.body, w.patches[3]!.match, 200]]);
  });
  row("Design Phone and computer save-bar menu " + width, async l => {
    const { p } = l;
    await longName(p);
    await design(p, "save-bar-long");
    await at(p.locator(top), ".builder-context > summary").click();
    await design(p, "save-bar-menu", false, { root: menuRoot, content: "[data-full-section-name]" });
    const full = await name(p).inputValue();
    same("full name in menu", await at(p, "[data-full-section-name]").innerText(), full);
    same("full name in title", await name(p).getAttribute("title"), full);
  }, true);
  row("Design Side panel timing-refused " + width, async l => {
    await timingSetup(l, true);
    const { p, w } = l;
    await waitValue(p, "1.4");
    await until("Wait plan", async () => w.plans, list => list.length > 0);
    await design(p, "timing-draft");
  });
});

async function retryWait({ p, w }: Lake) {
  const previous = w.plans.at(-1), count = w.plans.length;
  same("before Retry", await waitBox(p).inputValue(), "1.4");
  w.block = false;
  await button(p, "Retry").click();
  await until("Retry plan", async () => w.plans, x => x.length > count);
  same("changes retried", w.plans[count]?.changes, previous?.changes);
  await button(p, "Retry").waitFor({ state: "hidden" });
  same("cleared before Save", (await seen(p)).includes(REFUSED), false);
  same("accepted Wait", await waitBox(p).inputValue(), "1.4");
  same("Retry only planned the change", w.patches.length, 1);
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
const savesBox = (p: Page) => at(entry(p), '[data-insp-control$="/save-the-answer-as"] input');
async function savesTo(p: Page, to: string) {
  await show(p, entry(p).locator('[data-insp-control$="/save-the-answer-as"] input'));
  const box = savesBox(p);
  same("old Saves to", await box.inputValue(), "travel");
  await box.fill(to);
  await p.keyboard.press("Tab");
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
async function mappedTravel(p: Page) {
  if (!await at(p, panel + ' [data-insp-entry="part-choice"]').isVisible()) await part(p, "choice");
  await mapped(await picker(p, "Travel", "Beta"), "travel");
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
async function released(p: Page) {
  await at(p, "#lg-section-save:enabled").waitFor();
  await frames(p);
  same("no Saved for newer typing", (await seen(p)).includes(SAVED), false);
  same("still open after release", await dirty(p), true);
}
async function longName(p: Page) {
  await name(p).fill("Mountain ".repeat(12).trim());
  await name(p).blur()
}
async function localRefusal(p: Page) { await line(p, "Section name missing. Enter a name.") }
async function serverRefusal(p: Page) { await line(p, "Not saved. Try again.") }
function titleChanges(data: Obj) { return data.part?.questionId === "title" && Object.keys(data.changes ?? {}).length > 0 }
async function timingSetup(l: Lake, inspect = false) {
  const { p, w } = l;
  await at(p, "[data-outline-current-section]").click();
  await tab(p, "Timing");
  if (inspect) await design(p, "timing-open");
  await button(entry(p), "One after another").click();
  await save(p);
  await line(p, SAVED);
  await timing(p);
  same("One after another saved", await button(entry(p), "One after another").getAttribute("aria-pressed"), "true");
  same("initial Starts", await starts(p).locator('button[aria-pressed="true"]:visible, option:checked').innerText(), "With screen");
  same("initial Wait", Number(await waitBox(p).inputValue()), 0);
  if (inspect) await design(p, "timing-empty");
  w.plans.length = 0;
}
const titleTiming = (p: Page) => at(p, panel + ' [data-part-start="title"]');
const waitBox = (p: Page) => at(titleTiming(p), "[data-timing-wait] input");
const starts = (p: Page) => at(titleTiming(p), "select[data-timing-starts], [data-timing-starts] + [data-choice-bar]");
async function timing(p: Page) {
  await part(p, "title");
  await tab(p, "Animation");
  await at(entry(p), "[data-part-timing]").click();
  await at(titleTiming(p), "[data-timing-desktop]:enabled").waitFor();
  same("Phone", await at(titleTiming(p), "[data-timing-desktop]").getAttribute("aria-pressed"), "false");
  await waitBox(p).waitFor();
  await frames(p);
}
async function scrollStart(p: Page) {
  if (p.viewportSize()?.width === 1280) await starts(p).selectOption({ label: "On scroll" });
  else await starts(p).getByRole("button", { name: "On scroll", exact: true }).click();
}
async function waitValue(p: Page, value: string) {
  await waitBox(p).fill(value);
  await p.keyboard.press("Tab")
}

