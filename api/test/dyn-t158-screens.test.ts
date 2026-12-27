// T158.1 — a stale Screens board. Each trial has its own router, store and browser.
import { afterAll, beforeAll, describe, it } from "vitest";
import type { Page, Locator } from "playwright";
import { API, EDITOR, button, next, openStage, seen, words, type Stage } from "./helpers/t39-stage";
import { breakIt, judge, labels, noteBreak, picture, twice, type Finding, type Region } from "./helpers/cms-design";

const line = "Changed in another window. Copy your change, reload, then save again.";
const stale = [
  "The pages changed. Reload the board and try again.",
  "The pages changed while you were saving. Please try again.",
];
const board = '[data-insp-entry="fn-board"]';
const head = ".lg-editor-head", tabsAt = ".lg-qtabs .lg-qgroup";
const tabs = ["Screens", "Look", "Logic", "Data", "Launch"];
const visible = (at: Page | Locator, selector: string) => at.locator(selector).filter({ visible: true });
const column = (p: Page, name: string) => visible(p, "[data-funnel-col]").filter({
  has: visible(p, "[data-funnel-name]").filter({ hasText: new RegExp("^" + name + "$") }),
});
const east = (p: Page) => column(p, "East");
const add = (p: Page) => visible(east(p), "[data-add-page]");
const cards = (at: Locator) => visible(at, "[data-page-card]");
const tab = (p: Page, name: string) => visible(p, board + ' [data-insp-tab-btn="' + name + '"]');
const settle = (p: Page) => p.evaluate(`(async () => {
  await document.fonts.ready;
  for (const a of document.getAnimations()) if (a instanceof CSSTransition) a.finish();
  await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
})()`);
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
function check(ok: unknown, what: string, got: unknown): asserts ok {
  if (!ok) throw new Error(what + " — saw " + JSON.stringify(got));
}

async function select(p: Page, name: string) {
  const target = tab(p, name);
  if (await target.getAttribute("aria-selected") !== "true") await target.click();
  await settle(p);
  check(await target.getAttribute("aria-selected") === "true", "Screens / " + name, await seen(visible(p, board)));
}

type Size = "usual" | "empty" | "shared-empty" | "many";
async function seed(s: Stage, size: Size) {
  const names = ["Welcome", "Details", "Family budget", "Finish", "Extra"];
  if (size === "many") {
    names[2] = "Family budget for next winter " + "and the following year ".repeat(3).trim();
  }
  const ids: string[] = [];
  for (const [i, name] of names.entries())
    ids.push(await s.section(name, [words(name, i+1), next(i+1)], { activity:"Insurance", vertical:"Home" }));
  const made = await s.send("POST", "/quotes", { quote_name:"Cover", funnel_name:"East", status:"draft",
    activity:"Insurance", verticals:["Home"] });
  const id = String(made.public_id ?? made.quote?.public_id);
  const eastId = String(made.funnels[0].variants[0].public_id);
  const fixed = (i: number) => ({ kind:"fixed", section_id:ids[i]! });
  const shared = "/quotes/" + id + "/shared-page";
  if (!(await s.send("GET", shared)).shared_page) await s.send("POST", shared, {});
  if (size !== "shared-empty") await s.send("PUT", shared, {slots:[fixed(0)]});
  // One shared first page per quote. A version PUT takes at least one page.
  const own = size === "empty" ? [{slots:[]}] : [{ slots:[fixed(1)] }, { slots:[fixed(2)] }];
  if (size === "many") while (own.length < 177) own.push({slots:[]});
  await s.send("PUT", "/variants/" + eastId, { pages:own });
  const westId = String((await s.send("POST", "/quotes/" + id + "/funnels", {funnel_name:"West"})).variants[0].public_id);
  await s.send("PUT", "/variants/" + westId, { pages:[{slots:[fixed(3)]}] });
  return {eastId, westId, fixed, names, url:EDITOR + "/admin/leadgen/quotes/" + id + "/edit"};
}

// Keep physical identities as well as placements. Even a rewrite with the same names is a write.
function stored(s: Stage, variant: string) {
  const version = s.db.prepare("SELECT content_version FROM leadgen_funnel_variants WHERE public_id=?").get(variant).content_version;
  const rows = s.db.prepare(`SELECT p.id AS page, p.public_id AS code, p.position AS pos,
    s.id AS slot, s.position AS placement, x.section_name AS name
    FROM leadgen_funnel_variants v JOIN leadgen_funnel_pages p ON p.variant_id=v.id
    LEFT JOIN leadgen_funnel_page_slots s ON s.page_id=p.id
    LEFT JOIN leadgen_funnel_variant_sections vs ON vs.slot_id=s.id AND vs.page_id=p.id
    LEFT JOIN leadgen_sections x ON x.id=vs.section_id
    WHERE v.public_id=? ORDER BY p.position, s.position`).all(variant);
  const plan = new Map<number, string[]>();
  for (const row of rows) {
    if (!plan.has(row.page)) plan.set(row.page, []);
    if (row.slot != null) plan.get(row.page)!.push(row.name);
  }
  return {version, rows, plan:[...plan.values()]};
}
const drawn = (at: Locator) => cards(at).evaluateAll((list:any[]) => list.map(card =>
  [...card.querySelectorAll("[data-sec-chip] .lg-sc-name")].filter(e => e.checkVisibility())
    .map(e => e.innerText.trim())));

type Mode = "there" | "stale1" | "stale2" | "hold" | "lost" | "save";
type Put = {
  url:string; tag:string; body:string|null; status?:number; answer?:string; error?:string;
  stored?:Record<"east"|"west", ReturnType<typeof stored>>; delivered?:boolean;
};
async function open(width: number, mode: Mode, size: Size = "usual") {
  const s = await openStage({runtimeAssets:true, seedOffers:false, hasTouch:width === 390, usVisitor:true, ordinaryBrowser:true});
  let write!: () => void, release!: () => void;
  const pending = new Promise<void>(resolve => { write = resolve; });
  const held = new Promise<void>(resolve => { release = resolve; });
  const close = async () => { write(); release(); try { await s.close(); } finally { s.db.close(); } };
  try {
    const cover = await seed(s, size);
    const p = await s.open(width, width === 390 ? 844 : 900);
    p.setDefaultTimeout(4000);
    p.setDefaultNavigationTimeout(10000);
    const response = await p.goto(cover.url);
    const data = (await response?.text())?.match(/<script[^>]*id="lg-board-data"[^>]*>([\s\S]*?)<\/script>/)?.[1];
    check(data, "board data in Cover's opening response", response?.status());
    const tag = JSON.parse(data).funnels.find((f:{active_variant_public_id:string}) =>
      f.active_variant_public_id === cover.eastId)?.pages_tag;
    await east(p).waitFor({timeout:8000});
    await select(p, "Pages");
    const read = () => ({east:stored(s,cover.eastId), west:stored(s,cover.westId)});
    const initial = read();
    const puts: Put[] = [];
    const path = "/variants/" + cover.eastId;
    await p.route(/\/variants\/[^/?]+(?:\?.*)?$/, async route => {
      const r = route.request(), url = new URL(r.url());
      if (r.method() !== "PUT" || url.origin !== EDITOR) return route.fallback();
      const put: Put = {url:r.url(), tag:r.headers()["if-match"] ?? "", body:r.postData()};
      puts.push(put);
      const first = puts.length === 1;
      try {
        if (first && mode === "hold") await pending;
        const forced = first && url.pathname === API+path && (mode === "stale1" || mode === "stale2");
        const res = forced ? Response.json({error:stale[mode === "stale1" ? 0 : 1]}, {status:409}) :
          await s.ask(url.pathname+url.search, {method:"PUT", headers:r.headers(), body:put.body});
        put.status = res.status;
        put.answer = await res.text();
        put.stored = read();
        if (first && mode === "hold") await held;
        // The real write finished. Give Chromium the 200 head and only the
        // first byte so the response cannot be parsed or retried in transit.
        if (first && mode === "lost") await route.fulfill({status:200, headers:{
          ...Object.fromEntries(res.headers), "content-length":String(Buffer.byteLength(put.answer)),
        }, body:put.answer.slice(0,1)});
        else await route.fulfill({status:res.status, headers:Object.fromEntries(res.headers), body:put.answer});
        put.delivered = true;
      } catch (error) {
        put.error = String(error);
        await route.abort().catch(() => {});
      }
    });
    return {s,p,width,cover,initial,read,tag,path,puts,write,release,close};
  } catch (e) { await close(); throw e; }
}
type Visit = Awaited<ReturnType<typeof open>>;

async function there(v: Visit) {
  const {fixed} = v.cover;
  await v.s.send("PUT", v.path, {pages:[{slots:[fixed(1),fixed(4)]}, {slots:[fixed(2)]}]});
  const stored = v.read();
  check(equal(stored.east.plan, [["Details","Extra"],["Family budget"]]) &&
    stored.east.version > v.initial.east.version, "THERE stored its change", stored);
  return stored;
}

async function waitForPut(v: Visit, step: "received" | "stored" | "delivered") {
  const done = () => step === "received" ? !!v.puts[0] : !!v.puts[0]?.[step];
  const until = Date.now()+5000;
  while (!done() && !v.puts[0]?.error && Date.now()<until) await v.p.waitForTimeout(20);
  check(done(), "East + Page PUT "+step, {puts:v.puts, board:await seen(east(v.p))});
  await settle(v.p);
}

async function firstPress(v: Visit, held = false) {
  await add(v.p).click();
  await waitForPut(v,held ? "received" : "delivered");
}

async function mark(p: Page) {
  return visible(p,head).evaluate((root:any) => {
    const w = globalThis as any;
    const title = [...root.querySelectorAll("*")].filter(e => e.checkVisibility()).flatMap(e =>
      [...e.childNodes].filter(n => n.nodeType === 3 && n.textContent.trim() === "Cover"))[0];
    const range = root.ownerDocument.createRange();
    if (title) range.selectNodeContents(title);
    const name = range.getBoundingClientRect();
    const dots = [...root.querySelectorAll(".studio-unsaved")].filter(e =>
      e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().width > 0)
      .map(e => ({...e.getBoundingClientRect().toJSON(), color:w.getComputedStyle(e).backgroundColor,
        radius:w.getComputedStyle(e).borderRadius}));
    const d = dots[0];
    return {name:name.toJSON(), dots, behind:dots.length === 1 && d.color === "rgb(196, 122, 0)" &&
      d.width === 6 && d.height === 6 && parseFloat(d.radius) > 0 && name.width > 0 &&
      d.left >= name.right-1 && d.left <= name.right+16 && d.top < name.bottom && d.bottom > name.top};
  });
}

// The title is refreshed by a separate clock. Keep the last observation on
// timeout so the assertion reports the actual colour, position and count.
async function waitForMark(p: Page, wanted: boolean) {
  const end = Date.now()+2000;
  let dot = await mark(p);
  while (wanted ? !dot.behind : dot.dots.length > 0) {
    const left = end-Date.now();
    if (left <= 0) break;
    await p.waitForTimeout(Math.min(40,left));
    dot = await mark(p);
  }
  return dot;
}

async function conflictView(p: Page, wait = false) {
  const dot = wait ? await waitForMark(p,true) : await mark(p);
  const text = (await seen(p)).replace(/\s+/g, " ");
  const card = (await seen(east(p))).replace(/\s+/g, " ");
  const red = await east(p).evaluate((root:any) => [...root.querySelectorAll("*")].filter(e =>
    e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) &&
    (globalThis as any).getComputedStyle(e).color === "rgb(192, 57, 43)")
    .flatMap(e => [...e.childNodes].filter(n => n.nodeType === 3).map(n=>n.textContent))
    .join(" ").replace(/\s+/g," ").trim());
  return {pages:await drawn(east(p)), card, count: text.split(line).length-1,
    red,
    selected:await tab(p,"Pages").getAttribute("aria-selected"),
    retry:await p.getByRole("button",{name:/^try again$/i}).filter({visible:true}).count(),
    leaks:stale.filter(t => text.includes(t)), mark:dot};
}

// Wait for the positive UI signal, including on a slow machine. Preserve the old
// editor's actual state for the assertion and picture if the signal never comes.
async function paint(p: Page, message: string) {
  const until = Date.now()+2500;
  while (Date.now()<until && !(await seen(east(p))).replace(/\s+/g, " ").includes(message))
    await p.waitForTimeout(40);
  await settle(p);
}

async function trial(width: number, mode: "there"|"stale1"|"stale2") {
  const v = await open(width,mode);
  try {
    const {p, tag, puts} = v;
    const start = [["Details"],["Family budget"]];
    const opening = await drawn(east(p));
    check(equal(opening, start) && equal(v.initial.east.plan,start), "East at opening", {opening,stored:v.initial});
    const before = mode === "there" ? await there(v) : v.initial;
    await firstPress(v);
    await paint(p,line);
    const first = await conflictView(p,true);
    const afterFirst = v.read();
    const count = puts.length;
    if (first.card.includes(line)) {
      await add(p).click();
      await settle(p);
      // Observe through an ordinary board autosave interval after the second paint.
      await p.waitForTimeout(1000);
    }
    const second = await conflictView(p,true);
    const afterSecond = v.read();
    console.log("T158.1 "+mode+" "+width+"px "+JSON.stringify({tag,before,puts,afterFirst,afterSecond}));
    const right = (view: typeof first, n:number) => view.selected === "true" && view.mark.behind &&
      view.count === 1 && view.card.includes(line) && !view.retry && !view.leaks.length &&
      equal(view.pages,[...start,...Array.from({length:n},()=>[])]);
    const put = puts[0]!;
    const sent = JSON.parse(put.body || "null")?.pages;
    const draft = Array.isArray(sent) && sent.map(page => page.slots?.map((slot:{section_id:string}) => slot.section_id));
    check(typeof tag === "string" && !!tag.trim() && tag !== "*" && put.tag === tag &&
      new URL(put.url).pathname === API+v.path && put.status === (mode === "there" ? 412 : 409) &&
      equal(draft,[[v.cover.fixed(1).section_id],[v.cover.fixed(2).section_id],[]]) &&
      count === 1 && puts.length === 1 && equal(put.stored,before) && equal(afterFirst,before) &&
      equal(afterSecond,before) && right(first,1) && right(second,2),
      "one East PUT with opening If-Match, no write, one then two local empty pages, LINE once, dot and no retry",
      {tag,before,puts,count,first,afterFirst,second,afterSecond,errors:p.said});
  } finally { await v.close(); }
}

const screens = {
  "screens-pages":"Pages", "screens-funnel":"Funnel", "screens-first":"First page", "top-screens":"Pages",
};
type Screen = keyof typeof screens;
const rules = ["Funnel editor","One place","Words","Controls","Look","Minimal","Phone and computer"] as const;
type Rule = typeof rules[number];
type State = "open"|"empty"|"shared-empty"|"many"|"pending"|"lost"|"saved"|"conflict"|"again"|"menu";
const conflict = (state: State) => state === "conflict" || state === "again" || state === "menu";
const needsDot = (state: State) => conflict(state) || state === "lost" || state === "pending";
const changesPage = (state: State) => needsDot(state) || state === "saved";
const messageAt = (p: Page) => east(p).getByText(line,{exact:true}).filter({visible:true});
const menuAt = head+" .builder-context .builder-pop";
const headActions = [["Back",/back|quotes|‹/i],["Preview",/preview|▶/i],["Publish",/^publish$/i],["Save",/^save$/i]] as const;

const warning = "Add a section to publish.";
const warningCard = (p: Page, state: State) => state === "shared-empty" ? visible(p,board+" [data-shared-col]") : east(p);
const warningAt = (card: Locator) => card.getByText(warning).filter({visible:true});
const pageBox = (state: State) => state === "shared-empty" ? "[data-shared-page-card]" : "[data-page-card]";

async function emptyWarning(p: Page, state: State): Promise<Finding[]> {
  const card = warningCard(p,state), message = warningAt(card);
  const who = state === "shared-empty" ? "Shared first page" : "East";
  const out: Finding[] = [];
  const text = (await seen(card)).replace(/\s+/g," ");
  const count = await message.count();
  if (count !== 1 || text.split(warning).length !== 2) {
    out.push({rule:"Words",says:who+" needs “"+warning+"” once. Saw "+JSON.stringify({count,text})});
    if (count !== 1) {
      for (const rule of ["Look","Phone and computer"])
        out.push({rule,says:who+" needs one warning to measure. Saw "+JSON.stringify({count,text})});
      return out;
    }
  }
  const box = await message.evaluate((e:any,{selector,warning}) => {
    const w = globalThis as any;
    const card = e.closest("[data-funnel-col], [data-shared-col]");
    const bounds = card.getBoundingClientRect();
    const painted = [...card.querySelectorAll("*")].filter(el =>
      el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && el.getBoundingClientRect().height > 0);
    const page = painted.find(el => el.matches(selector))?.getBoundingClientRect();
    const s = w.getComputedStyle(e), range = e.ownerDocument.createRange();
    const walker = e.ownerDocument.createTreeWalker(e,4); // Text, including a sign in its own span
    const rects = [];
    let sign = null, words = null;
    for (let n; (n=walker.nextNode());) {
      if (!n.data.trim() || !painted.includes(n.parentElement)) continue;
      range.selectNodeContents(n);
      rects.push(...[...range.getClientRects()].filter(r => r.width > 0));
      const from = n.data.indexOf(warning);
      if (from >= 0) {
        range.setStart(n,from);
        words = range.getClientRects()[0];
        if (n.data.slice(0,from).trim()) {
          range.setStart(n,0);
          range.setEnd(n,from);
          sign = {ink:s.color,rect:range.getBoundingClientRect().toJSON()};
        }
      }
    }
    // A separate glyph may be inside the message or immediately before its text.
    const icon = painted.find(el => (e.contains(el) && el !== e || e.previousElementSibling === el) &&
      (el.matches("svg") || /^[^\p{L}\p{N}\s]+$/u.test(el.innerText?.trim() ?? "")));
    if (icon) {
      const style = w.getComputedStyle(icon.querySelector("path") ?? icon);
      const ink = icon.matches("svg") ? (style.stroke !== "none" ? style.stroke : style.fill) : style.color;
      sign = {ink,rect:icon.getBoundingClientRect().toJSON()};
    }
    const before = w.getComputedStyle(e,"::before");
    if (!sign && !["none","normal",'""'].includes(before.content) && before.display !== "none" &&
        before.visibility === "visible" && Number(before.opacity) > 0 && words) {
      const left = e.getBoundingClientRect().left;
      sign = {ink:before.color,rect:{left,right:words.left,top:words.top,bottom:words.bottom}};
    }
    const preceding = painted.filter(el => !el.contains(e) && !(icon && (el.contains(icon) || icon.contains(el))) &&
      (el.compareDocumentPosition(e) & 4) && (el.matches("button, [role=button], a, svg") ||
      [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())));
    const bottom = Math.max(bounds.top,...preceding.map(el => el.getBoundingClientRect().bottom));
    const height = parseFloat(s.lineHeight) || e.getBoundingClientRect().height;
    const row = e.getBoundingClientRect();
    const top = words && Math.abs(row.height-height)>=1 ? (words.top+words.bottom-height)/2 : row.top;
    const mark = sign?.rect;
    const start = Math.min(top,mark?.top ?? top), end = Math.max(top+height,mark?.bottom ?? top);
    let ground = e;
    while (ground.parentElement && w.getComputedStyle(ground).backgroundColor === "rgba(0, 0, 0, 0)") ground = ground.parentElement;
    return {text:e.innerText.replace(/\s+/g," ").trim(),font:s.fontFamily,size:s.fontSize,weight:s.fontWeight,
      ink:s.color,sign,background:s.backgroundColor,image:s.backgroundImage,ground:w.getComputedStyle(ground).backgroundColor,
      single:!!words && rects.every(r => r.top < words.bottom && r.bottom > words.top),
      front:!!words && !!mark && mark.left < words.left && mark.right <= words.left+1 && mark.top < words.bottom && mark.bottom > words.top,
      inside:start >= bounds.top-1 && end <= bounds.bottom+1 && [...rects,mark].every(r => r && r.left >= bounds.left-1 && r.right <= bounds.right+1),
      above:start-bottom,below:page ? page.top-end : null, bounds:bounds.toJSON(),page:page?.toJSON()};
  },{selector:pageBox(state),warning});
  if (box.text.replace(/^[^\p{L}\p{N}]+/u,"") !== warning)
    out.push({rule:"Words",says:who+" needs only “"+warning+"” after the sign. Saw "+JSON.stringify(box.text)});
  if (!/^["']?Inter\b/.test(box.font) || box.size !== "11.5px" || box.weight !== "600" ||
      box.ink !== "rgb(138, 90, 0)" || box.sign?.ink !== box.ink || box.background !== "rgba(0, 0, 0, 0)" ||
      box.image !== "none" || box.ground !== "rgb(255, 255, 255)")
    out.push({rule:"Look",says:who+" needs Inter 11.5/600 and its sign in #8A5A00 on bare white. Saw "+JSON.stringify(box)});
  if (!box.single || !box.front || !box.inside || box.below === null ||
      [box.above,box.below].some(gap => gap < 2.5 || gap > 16.5))
    out.push({rule:"Phone and computer",says:who+" needs the sign and warning on one line inside the card, 3–16px above and below before the first page. Saw "+JSON.stringify(box)});
  return out;
}

async function refusal(p: Page): Promise<Finding[]> {
  const message = messageAt(p);
  const view = await conflictView(p);
  const out: Finding[] = [];
  if (view.count !== 1 || await message.count() !== 1 || view.leaks.length || view.retry) {
    out.push({rule:"Words",says:"Expected LINE once inside East, no server words or retry. Saw "+JSON.stringify(view)});
    if (await message.count() !== 1) return out;
  }
  if (view.red !== line) out.push({rule:"Look",says:"Only the refusal should be red in East. Saw "+JSON.stringify(view.red)});
  const box = await message.evaluate((e:any) => {
    const w = globalThis as any;
    const card = e.closest("[data-funnel-col]");
    const bounds = card.getBoundingClientRect();
    const painted = [...card.querySelectorAll("*")].filter(el =>
      el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && el.getBoundingClientRect().height > 0);
    const page = painted.find(el => el.matches("[data-page-card]"))?.getBoundingClientRect();
    const range = e.ownerDocument.createRange();
    range.selectNodeContents(e);
    const lines = [...range.getClientRects()].filter(r => r.width > 0);
    const count = new Set(lines.map(r => Math.round(r.top))).size;
    const s = w.getComputedStyle(e), message = e.getBoundingClientRect();
    const h = parseFloat(s.lineHeight);
    const first = Math.min(...lines.map(r => r.top)), last = Math.max(...lines.map(r => r.bottom));
    const mid = (first+last)/2;
    const height = Number.isFinite(h) ? count*h : message.height;
    const top = Math.abs(message.height-height)<1 ? message.top : mid-height/2;
    // The header's bottom padding is clear space. Measure from the last
    // painted control or line, even if the refusal is in a different wrapper.
    const preceding = painted.filter(el => !el.contains(e) &&
      (el.compareDocumentPosition(e) & 4) && (el.matches("button, [role=button], a, svg") ||
      [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())));
    const bottom = Math.max(bounds.top, ...preceding.map(el => el.getBoundingClientRect().bottom));
    let ground = e;
    while (ground.parentElement && w.getComputedStyle(ground).backgroundColor === "rgba(0, 0, 0, 0)") ground = ground.parentElement;
    return {count,ground:w.getComputedStyle(ground).backgroundColor,ink:s.color,font:s.fontFamily,size:s.fontSize,
      weight:s.fontWeight,above:top-bottom,
      below:page ? page.top-(top+height) : null,
      inside:lines.every(r => r.left>=bounds.left-1 && r.right<=bounds.right+1),
      bottom, message:message.toJSON(), page:page?.toJSON()};
  });
  if (!/^["']?Inter\b/.test(box.font) || box.ground !== "rgb(255, 255, 255)" ||
      box.ink !== "rgb(192, 57, 43)" || box.size !== "11.5px" || box.weight !== "600")
    out.push({rule:"Look",says:"East refusal needs Inter 11.5/600 red on white. Saw "+JSON.stringify(box)});
  if (!box.inside || box.count < 1 || box.count > 2 || box.below === null ||
      [box.above,box.below].some(gap => gap < 2.5 || gap > 16.5))
    out.push({rule:"Phone and computer",says:"East refusal needs one or two lines before page one, 3–16px clear. Saw "+JSON.stringify(box)});
  return out;
}

async function onePlace(p: Page, root: string, top: boolean) {
  const area = visible(p,root);
  const entries = await labels(p,root);
  if (top) {
    entries.push(...await visible(p,tabsAt).allInnerTexts());
    for (const [name,re] of headActions) {
      const actions = area.getByRole("button",{name:re}).or(area.getByRole("link",{name:re})).filter({visible:true});
      entries.push(...Array(await actions.count()).fill(name));
    }
  } else {
    for (const name of ["East","West"]) {
      const col = column(p,name);
      entries.push(...Array(await col.count()).fill(name));
      entries.push(...Array(await visible(col,"[data-add-page]").count()).fill(name+" add page"));
      entries.push(...(await visible(col,"[data-page-card] .lg-page-num").allInnerTexts()).map(t => name+" "+t));
    }
  }
  return twice(entries);
}

async function specifics(v: Visit, screen: Screen, state: State): Promise<Finding[]> {
  const {p,width} = v, out: Finding[] = [];
  const say = (rule: Rule, what: string, got: unknown) => out.push({rule,says:what+" — saw "+JSON.stringify(got)});
  const row = [];
  const header = visible(p,head);
  for (const [name,matcher] of headActions) {
    const action = button(header,matcher);
    if (!await action.isVisible()) say("Funnel editor",name+" missing",await seen(header));
    else row.push(await action.boundingBox());
  }
  for (const selector of ["#lg-quote-title",":scope > .badge",".builder-context > summary"]) {
    const part = visible(header,selector);
    if (await part.count() !== 1) say("Funnel editor","missing name, state or menu",await seen(header));
    else row.push(await part.boundingBox());
  }
  const mid = row.flatMap(r => r ? [r.y+r.height/2] : []);
  if (Math.max(...mid)-Math.min(...mid)>2) say("Phone and computer","actions on different lines",row);
  const sub = await visible(p,board+" [data-insp-tab-btn]").evaluateAll((items:any[]) =>
    items.map(e => ({name:e.innerText,y:e.getBoundingClientRect().top})));
  if (Math.max(...sub.map(t=>t.y))-Math.min(...sub.map(t=>t.y))>=1)
    say("Phone and computer","Screens controls in several rows",sub);
  const chosen = await visible(p,board+' [data-insp-tab-btn][aria-selected=true]').allInnerTexts();
  if (!equal(chosen.map(t => t.trim()),[screens[screen]])) say("Funnel editor",screens[screen]+" must be selected",chosen);
  const dot = await mark(p);
  if (!dot.name.width || (needsDot(state) ? !dot.behind : dot.dots.length))
    say("Look","Cover and its unsaved mark in "+state,dot);
  if (state === "saved" || state === "lost" || state === "pending") {
    const first = v.puts[0];
    if (first?.status !== 200 || !equal(first.stored?.east.plan,[["Details"],["Family budget"],[]]))
      say("Minimal","expected a stored empty page for "+state,v.puts);
    if (state === "lost" && !(await seen(east(p))).includes("Save not confirmed. Try again."))
      say("Words","unconfirmed write needs its warning",await seen(east(p)));
  }
  if (screen === "top-screens") {
    const picked = await visible(p,tabsAt+'[aria-selected=true]').allInnerTexts();
    if (!equal(picked,["Screens"])) say("Funnel editor","Screens must be selected",picked);
    if (width === 390 && !await visible(header,"summary").filter({hasText:/⋯|…/}).count())
      say("Funnel editor","missing phone menu",await seen(header));
    const sizes = await visible(p,tabsAt).evaluateAll((els:any[]) => els.map(e => {
      const s = (globalThis as any).getComputedStyle(e);
      return [s.fontSize,s.paddingTop,s.paddingLeft];
    }));
    if (sizes.some(([size,y,x]) => size !== "12px" || y !== "8px" || x !== "12px"))
      say("Look","12px tabs with 8 by 12 padding",sizes);
    return out;
  }
  const expected = state === "empty" ? [[]] : [["Details"],[v.cover.names[2]]];
  if (state === "many") while (expected.length < 177) expected.push([]);
  if (changesPage(state)) expected.push([]);
  if (state === "again") expected.push([]);
  const actual = await drawn(east(p)), west = await drawn(column(p,"West"));
  if (!equal(actual,expected) || !equal(west,[["Finish"]]))
    say("Minimal","expected "+(expected.length+1)+" own pages with their screens",{expected,actual,west});
  if (state !== "pending" && !await add(p).count()) say("Minimal","missing + Page",await seen(east(p)));
  const numbers = (await visible(east(p),"[data-page-card] .lg-page-num").allInnerTexts()).map(t=>t.trim().toLowerCase());
  if (!equal(numbers,expected.map((_,i)=>"page "+(i+2)))) say("Words","East page numbers after shared Page 1",numbers);
  if (state === "many") {
    const name = await visible(east(p),"[data-sec-chip] .lg-sc-name").nth(1).evaluate((e:any) => ({
      title:e.title,shortened:e.scrollWidth>e.clientWidth+1,overflow:(globalThis as any).getComputedStyle(e).textOverflow,
    }));
    if (name.shortened && (name.overflow !== "ellipsis" || name.title !== v.cover.names[2]))
      say("Phone and computer","long screen name needs … and full title",name);
  }
  if (screen === "screens-first") {
    const common = visible(p,board+" [data-shared-page-card]");
    const shared = await common.evaluateAll((list:any[]) => list.map(c =>
      [...c.querySelectorAll("[data-sec-chip] .lg-sc-name")].filter(e => e.checkVisibility()).map(e => e.innerText.trim())));
    const wanted = state === "shared-empty" ? [[]] : [["Welcome"]];
    if (!equal(shared,wanted)) say("Minimal","shared first page and its screens",{wanted,shared});
  }
  if (state === "empty" || state === "shared-empty") out.push(...await emptyWarning(p,state));
  if (conflict(state)) {
    out.push(...await refusal(p));
    const looks = await cards(east(p)).evaluateAll((list:any[]) => list.map(e => {
      const s = (globalThis as any).getComputedStyle(e);
      return [s.backgroundColor,s.borderColor,s.borderWidth,s.borderStyle,s.borderRadius,s.padding,e.getBoundingClientRect().width];
    }));
    if (looks.length < 3 || looks.slice(1).some(x => !equal(x,looks[0])))
      say("Look","East's empty page must match its neighbours",looks);
  }
  return out;
}

const faults = {
  Words:["a paragraph","<div>There are far too many words in this explanation of what to do next.</div>"],
  Controls:["a slider",'<input type="range">'],
  Look:["a pink label",'<div style="color:rgb(255,0,127)!important">Budget</div>'],
  Minimal:["content below the window",'<div style="position:fixed!important;top:110vh!important">More</div>'],
  "Phone and computer":["a cut label",'<div style="width:10px!important;overflow:hidden!important;white-space:nowrap!important">Budget</div>'],
} as const;
async function plant(v: Visit, screen: Screen, state: State, region: Region, rule: Rule, where: string) {
  const {p} = v;
  const own = () => rule === "One place" ? onePlace(p,region.root,screen === "top-screens") : specifics(v,screen,state);
  async function change(target: Locator, description: string, property:string, value:string, duplicate = false, read = own) {
    const prior = await read();
    const el = await target.elementHandle();
    check(el,rule+" missing break target",description);
    const old = await el.evaluate((e:any, {property,value,duplicate}) => {
      const before = e.getAttribute("style");
      if (duplicate) {
        const twin = e.cloneNode(true);
        twin.setAttribute("data-t158-twin","");
        e.after(twin);
      } else if (property === "words") {
        const walker = e.ownerDocument.createTreeWalker(e,4);
        for (let n; (n=walker.nextNode());) if (n.data.includes("publish.")) {
          e.__t158 = [n,n.data];
          n.data = n.data.replace("publish.",value);
          break;
        }
      } else {
        e.style.setProperty("transition","none","important");
        if (property === "top") e.style.setProperty("position","relative","important");
        e.style.setProperty(property,value,"important");
      }
      return before;
    },{property,value,duplicate});
    try {
      await settle(p);
      const got = await read();
      const red = got.find(f => f.rule === rule && !prior.some(x => x.says === f.says));
      check(red,rule+" missed "+description,{prior,got});
      noteBreak(rule,where+" "+description,red.says);
    } finally {
      await el.evaluate((e:any, old) => {
        e.ownerDocument.querySelector("[data-t158-twin]")?.remove();
        if (e.__t158) {
          e.__t158[0].data = e.__t158[1];
          delete e.__t158;
        }
        if (old === null) e.removeAttribute("style"); else e.setAttribute("style",old);
      },old);
      await el.dispose();
      await settle(p);
    }
  }
  if (rule === "One place") {
    await change(screen === "top-screens" ? visible(p,tabsAt).first() : cards(east(p)).first().or(
      cards(column(p,"West")).first()).first(),"duplicated a tab or numbered page","","",true);
    return;
  }
  if (rule === "Funnel editor") {
    const selector = JSON.stringify(tabsAt);
    const put = `{ const e=[...document.querySelectorAll(${selector})].find(e=>e.checkVisibility());
      window.__t158=[e,e.getAttribute("style")];e.style.setProperty("display","none","important"); }`;
    const undo = `{ const [e,style]=window.__t158; if(style===null)e.removeAttribute("style");else e.setAttribute("style",style);delete window.__t158; }`;
    check(await breakIt(p,{...region,root:head},rule,where+" hid first tab",put,undo),rule+" missed hidden tab",where);
    return;
  }
  if (rule === "Minimal" && !region.fits) {
    const target = screen === "screens-first" ? visible(p,board+" [data-shared-page-card]").first() :
      cards(state === "empty" ? column(p,"West") : east(p)).last();
    await change(target,"hid one page","display","none");
    return;
  }
  if (needsDot(state) && rule === "Look" && await visible(p,head+" .studio-unsaved").count())
    await change(visible(p,head+" .studio-unsaved").first(),"turned the unsaved dot blue","background","blue");
  if (screen !== "top-screens" && (state === "empty" || state === "shared-empty")) {
    const card = warningCard(p,state), message = warningAt(card);
    const read = () => emptyWarning(p,state);
    if (await message.count() === 1) {
      if (rule === "Words") await change(message,"changed publish to continue","words","continue.",false,read);
      if (rule === "Look") await change(message,"pink ground under the warning","background","pink",false,read);
      if (rule === "Phone and computer") {
        const page = await visible(card,pageBox(state)).first().boundingBox();
        const warning = await message.boundingBox();
        check(page && warning,"missing warning or page box",{page,warning});
        await change(message,"moved warning over first page","top",page.y-warning.y+2+"px",false,read);
      }
    }
  }
  if (conflict(state)) {
    if (screen !== "top-screens" && await messageAt(p).count() === 1) {
      if (rule === "Words") await change(messageAt(p),"doubled the refusal","","",true);
      if (rule === "Look") {
        await change(messageAt(p),"black refusal","color","black");
        await change(cards(east(p)).last(),"round empty page","border-radius","40px");
      }
      if (rule === "Phone and computer") await change(messageAt(p),"moved refusal over page","top","32px");
    }
  }
  const [description,html] = faults[rule];
  // The full 178-page list has already been judged. Plant in its first page
  // so the shared helper doesn't scroll through the entire list twice per fault.
  if (!region.fits) region = {...region,root:region.root+" [data-page-card]"};
  const put = `{const x=document.createElement("div"); x.id="t158-fault"; x.innerHTML=${JSON.stringify(html)};
    x.style.setProperty("display","block","important"); document.querySelector(${JSON.stringify(region.root)}).append(x);}`;
  check(await breakIt(p,region,rule,where+" "+description,put,'document.querySelector("#t158-fault").remove()'),
    rule+" missed "+description,where);
}

async function prepare(v: Visit, state: State, screen: Screen) {
  const {p} = v;
  if (conflict(state)) await there(v);
  if (changesPage(state)) {
    await firstPress(v,state === "pending");
    if (conflict(state)) await paint(p,line);
    if (state === "again" && await messageAt(p).count()) {
      await add(p).click();
      await settle(p);
    }
    if (state === "lost") await paint(p,"Save not confirmed. Try again.");
    if (state === "saved") {
      await visible(east(p),'[data-page-card][data-page-public-id]:not([data-page-public-id=""])').nth(2).waitFor();
      await settle(p);
    }
  }
  await select(p,screens[screen]);
  const area = screen === "top-screens" ? visible(p,head) : east(p);
  await p.evaluate("scrollTo(0,0)");
  if (screen !== "top-screens") {
    const focus = state === "shared-empty" ? visible(p,board+" [data-shared-col]") : area;
    await focus.evaluate((e:any) => e.scrollIntoView({block:"nearest",inline:"nearest"}));
  }
  if (state === "menu") {
    await visible(p,head+" .builder-context > summary").click();
    await visible(p,menuAt).waitFor();
  }
  await area.evaluate((e:any) => e.setAttribute("data-t158-region",""));
  await settle(p);
}

function design(width:number, screen:Screen, state:State) {
  const title = screen+(state === "conflict" ? "" : "-"+state), where = title+" "+width;
  describe(title, () => {
    let v: Visit | undefined, failure: string | undefined;
    const findings: Finding[] = [];
    const top = screen === "top-screens";
    const region: Region = {root:"[data-t158-region]",tabs,tabsAt,content:".lg-sc-name",fits:top || state !== "many"};
    beforeAll(async () => {
      try {
        const mode = conflict(state) ? "there" : state === "pending" ? "hold" : state === "lost" ? "lost" : "save";
        v = await open(width,mode,state === "many" || state === "empty" || state === "shared-empty" ? state : "usual");
        const {p} = v;
        await prepare(v,state,screen);
        const dot = await waitForMark(p,needsDot(state));
        if (needsDot(state) ? !dot.behind : dot.dots.length)
          findings.push({rule:"Look",says:"Expected "+(needsDot(state) ? "an orange dot behind Cover" : "no dot behind Cover")+
            " before picture in "+state+" — saw "+JSON.stringify(dot)});
        try { await picture(p,title); } catch (e) { findings.push({rule:"Look",says:String(e)}); }
        if (state === "pending") {
          // The picture is pre-write. Then keep the original stored-plan check
          // while the answer is still held and the editor is still waiting.
          const storage = v.read();
          if (!equal(storage,v.initial)) findings.push({rule:"Minimal",says:"Changed before pending PUT ran. Saw "+JSON.stringify(storage)});
          v.write();
          await waitForPut(v,"stored");
        }
        findings.push(...await judge(p,region), ...await onePlace(p,region.root,top), ...await specifics(v,screen,state));
        if (state === "menu") findings.push(...await judge(p,{root:menuAt,fits:true}));
        if (top && state !== "menu") findings.push(...await judge(p,{root:".lg-qtabs",fits:true}));
        if (!top) {
          const rest = column(p,"West");
          await rest.evaluate((e:any) => e.setAttribute("data-t158-west",""));
          findings.push(...await judge(p,{root:"[data-t158-west]",content:".lg-sc-name"}));
          if (screen === "screens-first")
            findings.push(...await judge(p,{root:board+" [data-shared-col]",content:".lg-sc-name"}));
        }
      } catch (e) {
        failure = String(e)+" "+JSON.stringify(v && {words:await seen(v.p),puts:v.puts,errors:v.p.said});
      }
    },30000);
    afterAll(async () => { await v?.close(); });
    for (const rule of rules) it("Design "+rule+" "+where,async () => {
      check(v && !failure,rule+" "+where,failure);
      const errors = findings.filter(f=>f.rule === rule || f.rule === "Clear");
      await plant(v,screen,state,region,rule,where);
      check(!errors.length,rule+" "+where,errors);
    },15000);
  });
}

for (const width of [390,1280]) describe(width+"px",() => {
  it("T158.1 row 1 THERE wins a real 412 and two local pages stay",() => trial(width,"there"),20000);
  it("T158.1 row 2 STALE reload the board",() => trial(width,"stale1"),20000);
  it("T158.1 row 2 STALE changed while saving",() => trial(width,"stale2"),20000);
  // + Page is a single automatic change. No field to type in or reject locally.
  // Pending is the unsaved edit in flight. The real 412 is the server refusal.
  for (const screen of Object.keys(screens) as Screen[]) {
    for (const state of ["conflict","again","open","empty","many","pending","lost","saved"] as const)
      design(width,screen,state);
    if (screen === "top-screens") design(width,screen,"menu");
    if (screen === "screens-first") design(width,screen,"shared-empty");
  }
});
