// T138. Read-only paths. Keyboard selection stops at the first placement/creation request.
// An empty search and a search with no results are the library's empty states.
import { afterAll, beforeAll, describe, it } from "vitest";
import type { Locator, Page } from "playwright";
import { button, EDITOR, next, openStage, seen, words, type Stage, type Tab } from "./helpers/t39-stage";
import { breakIt, judge, labels, noteBreak, picture, twice, type Finding, type Region } from "./helpers/cms-design";

const long = "Family budget for next winter";
const names = ["Welcome", "Details", long, "Finish", "Extra", "Spare"];
const tabs = ["Screens", "Look", "Logic", "Data", "Launch"];
const head = ".lg-editor-head", tab = ".lg-qtabs .lg-qgroup";
const board = "[data-board]", column = "[data-shared-col],[data-funnel-col],[data-rules-rail]";
const leaf = "[data-page-card],[data-shared-page-card]", slot = "[data-sec-chip]";
const library = ".lg-board-shell .lg-board-left", listRow = "[data-lib-card]";
const menu = "[data-template-menu]", option = "button,a,[role=menuitem],[role=option]";
const pencil = '.lg-chip-edit,[title="Edit screen"]';
const white = "rgb(255, 255, 255)", navy = "rgb(27, 58, 92)", blue = "rgb(234, 240, 246)";
const faint = "rgb(138, 147, 163)", ink = "rgb(26, 31, 54)";
const visible = (root: Page | Locator, css: string) => root.locator(css).filter({ visible: true });
const exact = (root: Page | Locator, text: string | RegExp) => root.getByText(text, { exact: true }).filter({ visible: true });
const panel = (p: Page, name: string) => visible(p, column).filter({ has: exact(p, name) });
const east = (p: Page) => panel(p, "East");
const details = (p: Page) => visible(east(p), leaf).filter({ has: exact(p, "Details") });
const search = (p: Page) => visible(p, library).locator("input").filter({ visible: true });
function check(ok: unknown, want: string, got: unknown): asserts ok {
  if (!ok) throw new Error(want + " — saw " + JSON.stringify(got));
}
const equal = (got: unknown, want: unknown, what: string) =>
  check(JSON.stringify(got) === JSON.stringify(want), what + " expected " + JSON.stringify(want), got);
const settle = async (p: Page) => {
  await p.evaluate(`(async () => {
    await document.fonts.ready;
    for (const a of document.getAnimations()) if (a instanceof CSSTransition) a.finish();
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  })()`);
};

async function seed(s: Stage, split: boolean) {
  const ids: string[] = [];
  for (const [i, name] of names.entries())
    ids.push(await s.section(name, [words(name, i + 1), next(i + 1)], { activity: "Insurance", vertical: "Home" }));
  const made = await s.send("POST", "/quotes", { quote_name: "Cover", funnel_name: "East", status: "draft",
    activity: "Insurance", verticals: ["Home"] });
  const id = String(made.public_id ?? made.quote?.public_id), first = made.funnels[0];
  if (!(await s.send("GET", `/quotes/${id}/shared-page`)).shared_page) await s.send("POST", `/quotes/${id}/shared-page`, {});
  await s.send("PUT", `/quotes/${id}/shared-page`, { slots: [{ kind: "fixed", section_id: ids[0] }] });
  const put = (version: string, sections: string[]) => s.send("PUT", `/variants/${version}`, {
    pages: sections.map(section_id => ({ slots: [{ kind: "fixed", section_id }] })) });
  await put(first.variants[0].public_id, ids.slice(1, 3));
  const west = await s.send("POST", `/quotes/${id}/funnels`, { funnel_name: "West" });
  await put(west.variants[0].public_id, [ids[3]!]);
  if (split) await s.send("POST", `/variants/${first.variants[0].public_id}/fork`, { arm: { start: true, share_bp: 5000 } });
  const active = s.db.prepare(`SELECT v.traffic_allocation_bp AS share FROM leadgen_funnel_variants v
    JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE f.public_id = ? AND v.status = 'active'`);
  const shares = (funnel: string) => active.all(funnel).map((r: {share:number}) => r.share);
  equal(shares(first.public_id), split ? [5000, 5000] : [10000], "active East shares before opening");
  equal(shares(west.public_id), [10000], "active West share before opening");
  return { id, east: String(first.public_id), details: ids[1]!, url: `${EDITOR}/admin/leadgen/quotes/${id}/edit` };
}
type Cover = Awaited<ReturnType<typeof seed>>;
type Screen = "screens-funnel" | "screens-pages" | "screens-first" | "screens-library" |
  "screens-library-target" | "screens-picker" | "screens-library-search" | "screens-library-empty" |
  "screens-page-actions" | "screens-screen-actions" | "screens-first-actions" | "screens-long-actions";
type Visit = { p: Tab; cover: Cover; width: number; requests: string[]; close(): Promise<void> };

async function visit(width: number, split = false): Promise<Visit> {
  const s = await openStage({ runtimeAssets: true, seedOffers: false, hasTouch: width === 390, usVisitor: true });
  const close = async () => { try { await s.close(); } finally { s.db.close(); } };
  try {
    const cover = await seed(s, split), p = await s.open(width, width === 390 ? 844 : 900);
    p.setDefaultTimeout(4000);
    p.setDefaultNavigationTimeout(10000);
    await p.goto(cover.url);
    await waitBoard(p);
    const requests: string[] = [];
    p.on("request", r => requests.push(r.method() + " " + r.url()));
    return { p, cover, width, requests, close };
  } catch (error) { await close(); throw error; }
}
async function waitBoard(p: Page) {
  await visible(p, head).first().waitFor();
  // The inspector moves the SSR board into the selected tab when it binds.
  await visible(p, '[data-insp-entry="fn-board"] [data-funnel-col]').first().waitFor({timeout: 8000});
  await p.waitForLoadState("networkidle", {timeout:1500}).catch(() => {});
  await settle(p);
}
async function noWrites(v: Visit) {
  await settle(v.p);
  equal(v.requests.filter(r => !/^GET |\/preview\b|check-save|double-count|\/plan\b/.test(r)), [], "opening and looking writes nothing");
}
async function openLibrary(p: Page, requirePress = false) {
  // The old page opens with the library out. Still exercise its search and menu.
  if (requirePress || !await search(p).isVisible()) await button(panel(p, "Shared first page"), "Sections").click();
  await search(p).waitFor();
  await visible(p, listRow).filter({hasText:"Extra"}).first().waitFor();
  await settle(p);
}
const add = (l: Locator) => visible(l, "[data-add-section]");
async function reveal(v: Visit, item: Locator) {
  const label = item.first();
  if (v.width === 390) await label.tap();
  else await label.hover();
  await settle(v.p);
}
async function pageActions(v: Visit) {
  await reveal(v, visible(details(v.p), ".lg-page-num"));
}
async function screenActions(v: Visit) {
  await reveal(v, exact(details(v.p), "Details"));
}
async function sharedActions(v: Visit) {
  await reveal(v, visible(panel(v.p, "Shared first page"), ".lg-page-num"));
}
async function openPicker(v: Visit) {
  await pageActions(v);
  await add(details(v.p)).click();
  await visible(v.p, menu).first().waitFor();
  await settle(v.p);
}
async function openTargets(p: Page) {
  await openLibrary(p);
  await visible(visible(p, library), listRow).filter({hasText:"Details"}).click();
  await visible(p, menu).first().waitFor();
  await settle(p);
}
async function edit(v: Visit, capture = false) {
  const { p, cover } = v;
  await visible(details(p), pencil).click();
  await p.waitForURL(u => u.pathname.includes("/sections/" + cover.details + "/edit"));
  const name = visible(p, "[data-studio-topbar] #lg-section-name");
  await name.waitFor();
  equal(await name.inputValue(), "Details", "Details in editor");
  if (capture) {
    await visible(p, "[data-outline-path]").first().waitFor({timeout:8000});
    await picture(p, "screens-details");
  }
}
const framesOf = (p: Page) => [panel(p, "Shared first page"), east(p), panel(p, "West"), visible(p, "[data-add-funnel]"), panel(p, "Routing rules")];
async function boardOrder(p: Page, width: number) {
  const frames = framesOf(p);
  const boxes = [];
  for (const [i, loc] of frames.entries()) {
    equal(await loc.count(), 1, "one board item " + i);
    const r = await loc.boundingBox();
    check(r, "board item " + i, r);
    if (i !== 3) {
      const style = await loc.evaluate((e: any) => (globalThis as any).getComputedStyle(e).backgroundColor);
      equal(style, white, "white column " + i);
      if (width === 1280) check(Math.abs(r.width - [190,245,245,0,275][i]!) < 1, "column width " + i, r);
    }
    boxes.push(r);
  }
  for (let i = 1; i < boxes.length; i++) {
    const a = boxes[i-1]!, b = boxes[i]!;
    const gap = width === 390 ? b.y-a.y-a.height : b.x-a.x-a.width;
    check(gap >= 3 && gap <= 16 && (width === 390 ? Math.min(a.x+a.width,b.x+b.width) > Math.max(a.x,b.x) :
      Math.min(a.y+a.height,b.y+b.height) > Math.max(a.y,b.y)), "columns in reading order", boxes);
    if (width === 1280) check(Math.abs(gap - 10) < 1, "10 px between columns", boxes);
  }
  check(/^[+＋]\s*Funnel$/.test((await frames[3]!.innerText()).trim()), "+ Funnel", await seen(frames[3]!));
  check(await button(frames[4]!, /^\+\s*Rule$/).isVisible(), "+ Rule", await seen(frames[4]!));
}
async function singleBoard(v: Visit) {
  const { p } = v;
  equal(await visible(p, board).count(), 1, "one board");
  equal(await visible(p, library).count(), 0, "library closed");
  equal(await visible(p, "[data-funnel-col]").count(), 2, "East and West");
  for (const root of [p, visible(p, head)])
    equal(await root.getByRole("button", { name: "Save", exact: true }).filter({ visible: true }).count(), 1, "one Save in header");
  await boardOrder(p, v.width);
}
async function versions(p: Page) {
  const e = east(p);
  equal(await exact(visible(p, board), "East").count(), 1, "one East");
  const line = (await seen(e)).replace(/\s+/g, " ");
  check(/\bdefault\b/i.test(line) && await exact(e, /^A\/B\s*·\s*2$/i).count() === 1, "Default and A/B · 2", line);
  const weight = await exact(e, "East").evaluate((x: any) => (globalThis as any).getComputedStyle(x).fontWeight);
  equal(weight, "700", "bold East");
}
async function checkPages(p: Page, name: string, expected: string[]) {
  const col = panel(p, name), pages = visible(col, leaf), shared = name === "Shared first page";
  equal(await pages.count(), expected.length, name + " pages");
  for (const [i, screen] of expected.entries()) {
    const page = pages.nth(i), row = visible(page, slot), n = i + (shared ? 1 : 2);
    const caption = page.getByText(new RegExp("^page\\s+" + n + "$", "i")).filter({ visible: true });
    equal(await caption.count(), 1, name + " PAGE " + n + " in " + await seen(page));
    const grey = await caption.evaluate((e:any) => {
      const s = (globalThis as any).getComputedStyle(e);
      return [e.innerText.trim(),s.fontSize,s.fontWeight,s.color];
    });
    equal(grey, ["PAGE " + n,"9.5px","700","rgb(138, 147, 163)"], "small grey number");
    equal(await page.evaluate((e:any) => (globalThis as any).getComputedStyle(e).backgroundColor), white, "white page box");
    equal(await row.count(), 1, "one placed screen");
    const text = exact(row, screen), pen = visible(row, pencil);
    equal(await text.count(), 1, "one name on " + screen);
    equal(await pen.count(), 1, screen + " pencil");
    check(await pen.evaluate((e:any) => e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) &&
      (/[✎✏✐]/.test(e.innerText) || !!e.querySelector("svg") || /[✎✏✐]/.test((globalThis as any).getComputedStyle(e, "::before").content))),
      screen + " visible pencil", await seen(row));
    const style = await text.evaluate((e: any) => {
      const s = (globalThis as any).getComputedStyle(e);
      return { color: s.color, title: e.closest("[title]")?.title, dots: s.textOverflow,
        clipped: e.scrollWidth > e.clientWidth + 1, overflow: s.overflowX, wrap: s.whiteSpace };
    });
    equal(style.color, navy, screen);
    if (style.clipped) check(style.dots === "ellipsis" && style.wrap === "nowrap" && style.overflow !== "visible" && style.title === screen,
      "closed long name with … and full title", style);
    const r = await row.boundingBox(), t = await text.boundingBox(), a = await pen.boundingBox();
    check(r && t && a && Math.abs(r.height-23)<1 && a.x >= t.x+t.width-1 && a.x+a.width <= r.x+r.width+1 &&
      Math.abs(a.y+a.height/2-r.y-r.height/2)<3, "23px row, pencil on right", {r,t,a});
    equal(await row.evaluate((e: any) => (globalThis as any).getComputedStyle(e).backgroundColor), blue, screen + " row");
  }
  const plus = col.getByText(/^[+＋]\s*Page$/).filter({ visible: true });
  equal(await plus.count(), shared ? 0 : 1, name + " + Page");
  if (!shared) {
    const last = await pages.last().boundingBox(), link = await plus.boundingBox();
    check(last && link && link.y >= last.y+last.height-1, "+ Page below pages", { last, link });
    equal(await plus.evaluate((e: any) => (globalThis as any).getComputedStyle(e).color), navy, "navy + Page");
  }
}

// Distinguish a hidden action with a live hit area from one which cannot be pressed.
async function tools(item: Locator, kind: "page" | "screen" | "shared", open: boolean) {
  const found = await item.evaluate((root: any, opts) => {
    const w = globalThis as any, out: string[] = [];
    for (const e of root.querySelectorAll('[data-add-section],[data-add-shared-section],[data-page-grip],[data-chip-grip],[data-page-kebab],[data-chip-kebab]')) {
      if (opts.page && e.closest(opts.slot)) continue;
      const what = e.matches("[data-page-kebab],[data-chip-kebab]") ? "menu" :
        e.matches("[data-page-grip],[data-chip-grip]") ? "grip" :
        /^[+＋]\s*Section$/.test(e.innerText.trim()) ? "add" : e.innerText.trim();
      const r = e.getBoundingClientRect(), s = w.getComputedStyle(e);
      const drawn = r.height > 1 && r.width > 1 && e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
      const hit = e.contains(w.document.elementFromPoint(r.left+r.width/2, r.top+r.height/2));
      if (drawn) out.push(what);
      else if (hit && !e.disabled && s.pointerEvents !== "none") out.push(what + " (still clickable)");
    }
    return out.sort();
  }, { page: kind !== "screen", slot });
  equal(found, !open ? [] : kind === "shared" ? ["add"] : kind === "page" ? ["add","grip","menu"] : ["grip","menu"], kind + " actions");
}
async function byKey(p: Page, loc: Locator, pageOnly = false) {
  for (let i = 0; i < 60; i++) {
    await p.keyboard.press("Tab");
    if (await loc.evaluate((e: any, skip) => {
      const at = e.ownerDocument.activeElement;
      return e.contains(at) && !(skip && at.closest(skip));
    }, pageOnly ? slot : "")) { await settle(p); return; }
  }
  throw new Error("Tab did not reach " + await seen(loc));
}
async function libraryNames(p: Page, want: string[]) {
  const rows = visible(visible(p, library), listRow);
  const lines = await rows.allInnerTexts();
  equal(lines.length, want.length, "library rows " + JSON.stringify(lines));
  for (const name of want) equal(lines.filter(t => t.includes(name)).length, 1, name + " in " + JSON.stringify(lines));
}
async function libraryControls(p: Page) {
  const lib = visible(p, library), select = visible(lib, "select");
  check(await search(p).evaluate((e:any) =>
    [e.placeholder,e.getAttribute("aria-label"),e.labels?.[0]?.innerText].includes("Search sections")),
    "Search sections", await seen(lib));
  equal(await select.count(), 1, "one vertical list");
  equal(await select.evaluate((e:any) => e.selectedOptions[0]?.label), "All", "initial vertical");
  equal(await select.evaluate((e:any) => [...e.options].filter(o => !o.hidden).map(o => o.label)), ["All","Home"], "vertical list");
}
async function filterLibrary(v: Visit, value: string) {
  await openLibrary(v.p);
  await searchLibrary(v, value);
}
async function searchLibrary(v: Visit, value: string) {
  const field = search(v.p);
  const since = v.requests.length;
  await field.fill(value);
  const rows = visible(visible(v.p, library), listRow);
  await rows.filter({ hasText: "Details" }).first().waitFor({ state: "hidden" });
  await settle(v.p);
  await libraryNames(v.p, value === "extra" ? ["Extra"] : []);
  // Allow a debounced request after the browser has actually filtered the list.
  await v.p.waitForTimeout(500);
  equal(v.requests.slice(since), [], "local search");
}
async function routingGap(v: Visit) {
  const { p } = v;
  const funnels = visible(p, "[data-funnel-col]"), rail = visible(p, "[data-rules-rail]");
  const readGap = async (state: string) => {
    equal(await funnels.count(), 2, "Look " + state + " both funnels");
    equal(await rail.count(), 1, "Look " + state + " Routing rules");
    const last = await funnels.last().boundingBox(), rules = await rail.boundingBox();
    check(last && rules, "Look " + state + " last funnel and Routing rules", {last, rules});
    return {state, gap:rules.x - (last.x + last.width), last, rules};
  };
  await openLibrary(p);
  await libraryNames(p, names);
  const full = await readGap("full library");
  await searchLibrary(v, "extra");
  const one = await readGap("one match");
  await searchLibrary(v, "none here");
  await styleBreak(p, "Look", "screens-library-empty 1280 widen gap before Routing rules by 20 px",
    rail, {position:"relative", left:"20px"}, async () => {
      const gaps = [full, one, await readGap("no matches")];
      check(gaps.every(({gap}) => Math.abs(gap - 10) <= 1), "Look 10 ± 1 px from last funnel to Routing rules", gaps);
    });
}
async function refusedDrag(v: Visit) {
  const {p,width} = v, screen = "screens-library-refused", where = screen+" "+width;
  await openLibrary(p);
  const lib = visible(p,library), extra = visible(lib,listRow).filter({has:exact(p,"Extra")});
  const alerts = visible(p,"[role=alert]"), menus = visible(p,'[role=menu],'+menu);
  const placed = visible(p,slot).filter({hasText:"Extra"});
  equal(await alerts.allInnerTexts(),[],"no previous refusal");
  equal(await menus.count(),0,"no menu before dragging");
  equal(await placed.count(),0,"Extra starts unplaced");

  // Hover first so any scrolling to the card precedes measuring the drop point.
  await extra.hover();
  const ground = await visible(p,tab).filter({hasText:/^Launch$/}).evaluate((e:any) => {
    const r = e.getBoundingClientRect(), doc = e.ownerDocument;
    const x = Math.floor((r.right + Math.min(e.parentElement.getBoundingClientRect().right, doc.documentElement.clientWidth))/2);
    const y = Math.floor(r.top+r.height/2), hit = doc.elementFromPoint(x,y);
    return {x,y,right:r.right,empty:hit === e.parentElement,hit:hit?.className};
  });
  check(ground.empty && ground.x > ground.right,"empty ground right of Launch",ground);
  await p.mouse.down();
  await p.mouse.move(ground.x,ground.y,{steps:12});
  await p.mouse.up();
  await settle(p);

  await picture(p,screen);
  equal(await alerts.allInnerTexts(),["Dropped outside a funnel. Use a funnel or Shared first page."],"one refusal");
  equal(await menus.count(),0,"no menu after refused drag");
  equal(await placed.count(),0,"Extra still unplaced");
  equal(await lib.count(),1,"library stays open");
  await noWrites(v);

  const refusalLook = async () => {
    const style = await alerts.evaluate((e:any) => {
      const s = e.ownerDocument.defaultView.getComputedStyle(e);
      return {colour:s.color,size:s.fontSize,weight:s.fontWeight,height:parseFloat(s.lineHeight),
        ground:s.backgroundColor,image:s.backgroundImage,border:s.borderWidth,outline:s.outlineWidth,outlineStyle:s.outlineStyle,shadow:s.boxShadow};
    });
    check(style.colour === "rgb(192, 57, 43)" && style.size === "11.5px" && style.weight === "600" &&
      Math.abs(style.height-11.5*1.45)<0.01 && style.ground === "rgba(0, 0, 0, 0)" && style.image === "none" &&
      style.border === "0px" && (style.outlineStyle === "none" || style.outline === "0px") && style.shadow === "none","Look "+where+" refusal",style);
  };
  await styleBreak(p,"Look",where+" framed refusal",alerts,{border:"1px solid red"},refusalLook);
  await styleBreak(p,"Look",where+" outlined refusal",alerts,{outline:"1px solid red"},refusalLook);
  await styleBreak(p,"Phone and computer",where+" refusal off screen",alerts,{position:"relative",top:"150vh"},async () => {
    const view = await alerts.evaluate((e:any) => {
      const doc = e.ownerDocument, w = doc.defaultView, range = doc.createRange();
      range.selectNodeContents(e);
      const lines = [...range.getClientRects()].filter(r => r.width > 0).map(r => r.toJSON());
      const whole = lines.every(r => r.left >= 0 && r.right <= w.innerWidth && r.top >= 0 && r.bottom <= w.innerHeight &&
        [r.left+1,r.left+r.width/2,r.right-1].every(x => e.contains(doc.elementFromPoint(x,r.top+r.height/2))));
      return {lines,whole,visible:e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})};
    });
    check(view.visible && view.whole && view.lines.length === 1,"Phone and computer "+where+" whole refusal in sight",view);
  });
  const region = {root:library, fits:true, tabs, tabsAt:tab};
  equal([...await judge(p,region),...await onePlace(p,region),...await funnelFindings(p)],[],where);
  await libraryControls(p);
  await specifics(v,"screens-library",lib);
  for (const rule of rules) await prove(p,region,rule,where);

  await extra.click();
  await visible(p,menu).first().waitFor();
  await settle(p);
  equal(await menus.count(),1,"one menu after the next click");
  equal(await exact(menus,"Extra").count(),1,"Extra's menu");
  equal((await visible(menus,option).allInnerTexts()).map(t => t.trim().replace(/\s+/g," ")),
    ["Shared first page","East (default)","West"],"Extra destinations");
}
async function destinations(p: Page) {
  const m = visible(p, menu), line = (await seen(m)).replace(/\s+/g, " ");
  check(["In this funnel","Insurance","Home"].every(t => line.includes(t) && line.indexOf(t) < line.indexOf("Shared first page")),
    "usage, activity and vertical before places", line);
  const entries = await visible(m, option).allInnerTexts();
  equal(entries.map(t => t.trim().replace(/\s+/g, " ")), ["Shared first page","East (default)","West"], "three destinations");
  const first = await visible(m,option).first().boundingBox();
  const lines = await m.evaluate((e:any) => {
    const doc = e.ownerDocument, walker = doc.createTreeWalker(e,4), range = doc.createRange(), out = [];
    for (let n; (n = walker.nextNode());) {
      let owner = n.parentElement;
      while (owner && doc.defaultView.getComputedStyle(owner).display === "contents") owner = owner.parentElement;
      if (!owner?.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})) continue;
      range.selectNodeContents(n);
      if (range.getBoundingClientRect().width) out.push({text:n.data,bottom:range.getBoundingClientRect().bottom});
    }
    return out;
  });
  check(first && ["In this funnel","Insurance","Home"].every(t =>
    lines.filter(l => l.bottom <= first.y+1).map(l => l.text).join(" ").replace(/\s+/g," ").includes(t)),
    "usage above destinations", {first,lines});
}
async function choices(p: Page) {
  const m = visible(p, menu);
  equal(await m.evaluate((e: any) => (globalThis as any).getComputedStyle(e).backgroundColor), white, "white picker");
  const entries = await visible(m, option).allInnerTexts();
  check(/^\+\s*New section$/.test(entries[0]?.trim() ?? ""), "+ New section first", entries);
  equal(entries.slice(1).map(t => t.trim()).sort(), [...names].sort(), "six choices");
}

// Each extra measurement runs on the photographed state, then on just one
// changed element. A pre-existing failure is never evidence of a caught break.
async function mustNotice(rule: Rule, what: string, measure: () => Promise<void>) {
  try { await measure(); }
  catch (error) {
    if (!(error instanceof Error) || !error.message.includes(" — saw ")) throw error;
    noteBreak(rule, what, error.message);
    return;
  }
  throw new Error(rule + " missed " + what);
}
async function withFault(p: Page, target: Locator, css: Record<string,string>, run: () => Promise<void>) {
  const handle = await target.elementHandle();
  check(handle, "fault target", String(target));
  const old = await handle.evaluate((e:any, styles) => {
    const was = e.getAttribute("style");
    e.style.setProperty("transition", "none", "important");
    for (const [key,value] of Object.entries(styles)) e.style.setProperty(key,value,"important");
    return was;
  }, css);
  try { await settle(p); await run(); }
  finally {
    await handle.evaluate((e:any, was) => was == null ? e.removeAttribute("style") : e.setAttribute("style",was), old);
    await settle(p);
  }
}
async function styleBreak(p: Page, rule: Rule, what: string, target: Locator, css: Record<string,string>, measure: () => Promise<void>) {
  await measure();
  await withFault(p,target,css,() => mustNotice(rule,what,measure));
}

const actionSelector = 'button,a[href],input,select,summary,[role=button],[draggable=true],[tabindex],[data-add-section],[data-add-shared-section],[data-page-grip],[data-chip-grip],[data-page-kebab],[data-chip-kebab],[data-funnel-kebab],[data-default-chip],[data-theme-picker],[data-template-picker],[data-funnel-name]';
// Let real scrollable ancestors move, never a clip with overflow:hidden.
// Try each alignment, since a sticky header can obscure a top-aligned item.
async function inSight(frame: Locator, name: string) {
  const failures = await frame.evaluate((root:any, actions) => {
    const w = globalThis as any, doc = root.ownerDocument;
    const offsets = new Map<any,number[]>(), bad = [];
    for (const e of [root,...root.querySelectorAll(actions)]) {
      if (e !== root && !e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})) continue;
      if (e !== root && !e.getClientRects().length) continue;
      const parents = [];
      for (let a=e.parentElement; a; a=a.parentElement) {
        if (!offsets.has(a)) offsets.set(a,[a.scrollLeft,a.scrollTop]);
        parents.push(a);
      }
      let issue;
      for (const align of ["nearest","center","start","end"]) {
        e.scrollIntoView({block:align,inline:align,behavior:"instant"});
        for (const a of parents) {
          const s = w.getComputedStyle(a), start = offsets.get(a)!;
          if (a === doc.scrollingElement || !/^(auto|scroll)$/.test(s.overflowX)) a.scrollLeft = start[0];
          if (a !== doc.scrollingElement && !/^(auto|scroll)$/.test(s.overflowY)) a.scrollTop = start[1];
        }
        const r = e.getBoundingClientRect();
        let left = 0, top = 0, right = w.innerWidth, bottom = w.innerHeight;
        for (const a of parents) {
          if (a === doc.scrollingElement || !a.clientWidth) continue;
          const b = a.getBoundingClientRect(), s = w.getComputedStyle(a);
          if (s.overflowX !== "visible") {
            left = Math.max(left,b.left+a.clientLeft);
            right = Math.min(right,b.left+a.clientLeft+a.clientWidth);
          }
          if (s.overflowY !== "visible") {
            top = Math.max(top,b.top+a.clientTop);
            bottom = Math.min(bottom,b.top+a.clientTop+a.clientHeight);
          }
        }
        const x = r.left+r.width/2, y = r.top+r.height/2;
        const covered = [[x,y],[r.left+1.1,y],[r.right-1.1,y],[x,r.top+1.1],[x,r.bottom-1.1]]
          .map(([a,b]) => doc.elementFromPoint(a,b)).find(hit => !hit || !e.contains(hit));
        const clipped = e.matches("button,a,[role=button]") &&
          (e.scrollWidth > e.clientWidth+1 && w.getComputedStyle(e).overflowX !== "visible" ||
           e.scrollHeight > e.clientHeight+1 && w.getComputedStyle(e).overflowY !== "visible");
        if (!clipped && r.width > 1 && r.height > 1 && r.left >= left-1 && r.top >= top-1 && r.right <= right+1 &&
            r.bottom <= bottom+1 && covered === undefined) { issue = undefined; break; }
        issue = {element:e.outerHTML.split(">")[0],text:e.innerText,rect:r.toJSON(),left,top,right,bottom,clipped,coveredBy:covered?.outerHTML.split(">")[0]};
      }
      if (issue) bad.push(issue);
    }
    for (const [e,pos] of offsets) { e.scrollLeft = pos[0]; e.scrollTop = pos[1]; }
    return bad;
  }, actionSelector);
  equal(failures, [], "Phone and computer " + name + " and its actions can be seen whole");
}
async function boardAccess(v: Visit, where: string) {
  const {p} = v, frames = framesOf(p);
  const checkBoard = async () => {
    equal(await visible(p, library).count(), 1, "library stays open");
    const extent = await p.evaluate(() => {
      const w = globalThis as any;
      return [w.document.documentElement.scrollWidth, w.innerWidth, w.scrollX] as const;
    });
    check(extent[0] <= extent[1]+1 && !extent[2], "Phone and computer no sideways page scroll", extent);
    for (const [i,l] of frames.entries()) {
      const label = ["Shared first page","East","West","+ Funnel","Routing rules"][i]!;
      equal(await l.count(), 1, "open library keeps " + label);
      await inSight(l,label);
    }
    equal(await visible(p,"[data-funnel-col] [data-funnel-kebab]").count(),2,"both funnel menus");
    equal(await visible(p,"[data-funnel-col] [data-add-page]").count(),2,"both + Page buttons");
    equal(await visible(visible(p,slot),pencil).count(),4,"all four pencils");
    check(await button(frames[4]!, /^\+\s*Rule$/).isVisible(), "+ Rule", await seen(frames[4]!));
  };
  await styleBreak(p,"Phone and computer",where+" + Funnel beyond the left edge",frames[3]!,
    {transform:"translateX(-5000px)"},checkBoard);
  await withFault(p,visible(details(p),pencil),{transform:"translateX(-5000px)"},() =>
    mustNotice("Phone and computer",where+" Details pencil beyond the left edge",checkBoard));
  const overflow = await breakIt(p,{root:library},"Phone and computer",where+" page wider than viewport",
    `{const d=document.createElement("div"); d.id="t138-wide"; d.style.cssText="position:absolute!important;left:0!important;width:200vw!important;height:3px!important";document.documentElement.append(d)}`,
    'document.getElementById("t138-wide").remove()');
  check(overflow, "Phone and computer missed sideways page scroll",where);
  for (const [i,col] of frames.slice(0,3).entries()) {
    const pages = visible(col,leaf);
    equal(await pages.count(), i === 1 ? 2 : 1, "pages with library open");
    for (const page of await pages.all()) {
      await reveal(v,visible(page,".lg-page-num"));
      await tools(page,i === 0 ? "shared" : "page",true);
      await inSight(page,"page actions");
      const chip = visible(page,slot);
      await reveal(v,visible(chip,".lg-sc-name"));
      await tools(chip,"screen",true);
      await inSight(chip,"screen actions");
      equal(await visible(p,library).count(),1,"library open alongside actions");
    }
  }
  await noWrites(v);
}

async function wholeName(p: Page) {
  const row = visible(east(p),slot).filter({hasText:long}), name = exact(row,long);
  const got = await name.evaluate((e:any) => {
    const doc = e.ownerDocument, range = doc.createRange(), w = globalThis as any;
    range.selectNodeContents(e);
    const rects = [...range.getClientRects()].filter(r => r.width > 0), hidden = [];
    for (const r of rects) {
      for (let a=e; a; a=a.parentElement) {
        const b = a.getBoundingClientRect(), s = w.getComputedStyle(a);
        if ((s.overflowX !== "visible" && (r.left < b.left-1 || r.right > b.right+1)) ||
            (s.overflowY !== "visible" && (r.top < b.top-1 || r.bottom > b.bottom+1))) hidden.push(b.toJSON());
      }
      for (const x of [r.left+1,r.left+r.width/2,r.right-1]) {
        const hit = doc.elementFromPoint(x,r.top+r.height/2);
        if (!hit || !(e.contains(hit) || hit.contains(e))) hidden.push(hit?.outerHTML.split(">")[0] ?? "outside");
      }
    }
    return {text:e.innerText,rects:rects.map(r=>r.toJSON()),hidden,visible:e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})};
  });
  check(got.visible && got.text.replace(/\s+/g," ").trim() === long && got.rects.length && !got.hidden.length,
    "Phone and computer whole open screen name",got);
}
async function emptyMessage(p: Page) {
  const lib = visible(p,library), message = exact(lib,"No matching sections."), select = visible(lib,"select");
  const lines = await message.evaluateAll((list:any[]) => list.map(e => ({
    color:(globalThis as any).getComputedStyle(e).color, top:e.getBoundingClientRect().top,
    painted:e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})
  })));
  const field = await select.boundingBox();
  check(field && lines.length === 1 && lines[0]!.painted && lines[0]!.color === faint && lines[0]!.top >= field.y+field.height-1,
    "faint No matching sections. below Vertical",{field,lines,library:await seen(lib)});
}
const defaultMark = (p: Page) => visible(east(p),"[data-default-chip]");
async function theme(p: Page) {
  const col = visible(p,'[data-board-menu="funnel"]'), lines = await seen(col);
  const picker = visible(col,'[data-menu-action="theme"] .lg-menu-name');
  equal(await picker.count(),1,"East theme in " + lines);
  equal((await seen(picker)).trim().replace(/\s+/g," "),"Default theme","East theme in "+lines);
}
async function mark(p: Page) {
  equal(await defaultMark(p).count(),1,"one Default mark in " + await seen(east(p)));
  equal((await seen(east(p))).split("\n").filter(line => /^default$/i.test(line)).length,1,
    "Default shown once in "+await seen(east(p)));
}

async function spacing(p: Page, target: Locator, what: string, searchBox = false) {
  const parent = await target.evaluateHandle((e:any) => {
    e.parentElement.setAttribute("data-t138-spacing","");
    return e.parentElement;
  });
  const measure = async () => {
    const found = await judge(p,{root:"[data-t138-spacing]"});
    equal(found.filter(f => f.rule === "Look" && /^(?:search|button) inside |^corner /.test(f.says)),[],what);
  };
  try {
    await styleBreak(p,"Look",what,target,searchBox ? {"padding-left":"8px"} :
      {border:"1px solid #e1e6ee",padding:"6px 8px"},measure);
  } finally { await parent.evaluate((e:any)=>e.removeAttribute("data-t138-spacing")); }
}

async function pageLines(p: Page) {
  const lines = await visible(p,leaf).evaluateAll((pages:any[]) => pages.map(e => {
    const s = (globalThis as any).getComputedStyle(e);
    return [s.borderStyle,s.borderWidth,s.borderColor];
  }));
  equal(lines,Array(4).fill(["solid","1px","rgb(225, 230, 238)"]),"page box lines");
}

// Read the painted glyph (including SVG strokes), not just the surrounding button.
async function icons(p: Page, selector: string, what: string, where: string, searchSign = false) {
  const area = visible(p,selector);
  const read = async () => {
    const glyphs = await area.evaluateAll((roots:any[], searchSign) => {
      const w = globalThis as any, out = [];
      for (const root of roots) {
        const bounds = root.getBoundingClientRect(), colors = [];
        const scope = searchSign ? root.closest(".lg-board-left") : root;
        for (const el of [scope,...scope.querySelectorAll("*")]) {
          if (!el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})) continue;
          const r = el.getBoundingClientRect(), style = w.getComputedStyle(el);
          if (searchSign && (r.bottom <= bounds.top || r.top >= bounds.bottom || r.left >= bounds.left+32 || r.right <= bounds.left)) continue;
          if (searchSign && (el === root || el.contains(root))) {
            for (const ps of ["::before","::after"]) {
              const sign = w.getComputedStyle(el,ps);
              if (!["none","normal",'""'].includes(sign.content) && sign.display !== "none" && sign.visibility === "visible") colors.push(sign.color);
            }
            continue;
          }
          if (searchSign && (r.left < bounds.left-1 || r.right > bounds.left+33 || r.top < bounds.top-1 || r.bottom > bounds.bottom+1)) continue;
          if (el.matches("svg :is(path,circle,line,ellipse,rect,polyline,polygon,use)")) {
            if (style.stroke !== "none") colors.push(style.stroke);
            if (style.fill !== "none" && !el.matches("line,polyline")) colors.push(style.fill);
          } else if ([...el.childNodes].some(n => n.nodeType === 3 && n.data.trim())) colors.push(style.color);
          for (const ps of ["::before","::after"]) {
            const sign = w.getComputedStyle(el,ps);
            if (!["none","normal",'""'].includes(sign.content) && sign.display !== "none" && sign.visibility === "visible") colors.push(sign.color);
          }
        }
        if (!colors.length && !searchSign && root.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})) colors.push(w.getComputedStyle(root).color);
        if (colors.length || searchSign) out.push(colors);
      }
      return out;
    },searchSign);
    const ink = selector === "[data-funnel-kebab]" ? navy : faint; // 3c8b2c927
    check(glyphs.length && glyphs.every(colors => colors.length && colors.every(c => c === ink)),what+" in "+ink,glyphs);
  };
  await read();
  const scope = searchSign ? library : selector;
  const old = await p.evaluateHandle(selector => {
    const w = globalThis as any, before = new Map<any,string|null>();
    for (const e of w.document.querySelectorAll(`:is(${selector}),:is(${selector}) *`)) {
      if (!e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})) continue;
      before.set(e,e.getAttribute("style"));
      e.style.setProperty("transition","none","important");
      e.style.setProperty("color","magenta","important");
      if (e.matches("svg *")) {
        e.style.setProperty("fill","magenta","important");
        e.style.setProperty("stroke","magenta","important");
      }
    }
    return before;
  },scope);
  // Only generated glyphs have no inline style.
  const style = await p.addStyleTag({content:`
    body:not(#t138-x):not(#t138-y) :is(${scope},${scope} *)::before,
    body:not(#t138-x):not(#t138-y) :is(${scope},${scope} *)::after
    {transition:none!important;color:magenta!important}`});
  try { await settle(p); await mustNotice("Look",where+" magenta "+what,read); }
  finally {
    await style.evaluate((e:any)=>e.remove());
    await old.evaluate(before => {
      for (const [e,css] of before) css == null ? e.removeAttribute("style") : e.setAttribute("style",css);
    });
    await settle(p);
  }
}

async function defaultNote(v: Visit, where: string) {
  const {p} = v, badge = defaultMark(p).first();
  await badge.scrollIntoViewIfNeeded();
  // The note may be anchored in East or portalled to the document body.
  await p.evaluate(`window.__t138Before = new Set([...document.body.querySelectorAll("*")].filter(e =>
    e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.innerText?.trim()))`);
  await reveal(v,badge);
  const locate = () => badge.evaluate((badge:any) => {
    const w = globalThis as any;
    for (const e of [badge,...badge.querySelectorAll("*"),badge.parentElement]) {
      for (const pseudo of ["::before","::after"]) {
        const s = w.getComputedStyle(e,pseudo);
        if (!/^["'].*\p{L}{2}/u.test(s.content) || s.display === "none" || s.visibility !== "visible" || !Number(s.opacity)) continue;
        e.setAttribute("data-t138-note",pseudo);
        return true;
      }
    }
    for (let e of w.document.body.querySelectorAll("*")) {
      if (w.__t138Before.has(e) || !e.innerText?.trim() || !e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})) continue;
      while (e.parentElement && !w.__t138Before.has(e.parentElement) && !parseFloat(w.getComputedStyle(e).borderTopWidth)) e = e.parentElement;
      e.setAttribute("data-t138-note","");
      return true;
    }
    return false;
  });
  if (!await locate()) {
    await badge.focus();
    await settle(p);
    if (!await locate()) { await badge.click(); await settle(p); await locate(); }
  }
  const note = visible(p,"[data-t138-note]").first();
  check(await note.count(),"Default note opens",await seen(east(p)));
  await picture(p,"screens-default-note");
  const read = async () => {
    const got = await note.evaluate((e:any) => {
      const w = globalThis as any, pseudo = e.getAttribute("data-t138-note"), s = w.getComputedStyle(e,pseudo || null);
      const text = [e,...e.querySelectorAll("*")].filter(el => el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) &&
        [...el.childNodes].some(n => n.nodeType === 3 && n.data.trim()));
      return {bg:s.backgroundColor,border:s.borderColor,line:s.borderStyle,width:s.borderWidth,radius:s.borderRadius,
        words:pseudo ? [[s.content,s.color]] : text.map(el => [el.innerText,w.getComputedStyle(el).color])};
    });
    check(got.bg === white && got.border === "rgb(214, 221, 232)" && got.line === "solid" && got.width === "1px" &&
      got.radius === "8px" && got.words.length && got.words.every(pair=>pair[1]===ink),"Default note white, menu line and corners, ink words",got);
  };
  const pseudo = await note.getAttribute("data-t138-note");
  if (pseudo) {
    await read();
    const fault = await p.addStyleTag({content:`body:not(#t138-x):not(#t138-y) [data-t138-note]${pseudo}
      {transition:none!important;background-color:pink!important}`});
    try { await settle(p); await mustNotice("Look",where+" pink Default note",read); }
    finally { await fault.evaluate((e:any)=>e.remove()); }
  } else await styleBreak(p,"Look",where+" pink Default note",note,{"background-color":"pink"},read);
  await noWrites(v);
}

async function menuKeys(v: Visit, picker: boolean) {
  const {p,cover} = v, m = visible(p,menu), items = visible(m,option);
  const where = (picker ? "screens-picker" : "screens-library-target")+" "+v.width;
  const focused = (item: Locator) => item.evaluate((e:any) => e === e.ownerDocument.activeElement);
  const open = async () => {
    if (!picker) await openTargets(p);
    else {
      const plus = add(details(p));
      // Escape can leave the page's actions open. A second tap would hide them.
      if (await plus.count() && await plus.evaluate((e:any) => e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}))) {
        await plus.click();
        await m.waitFor();
        await settle(p);
      } else await openPicker(v);
    }
    if (picker) await choices(p); else await destinations(p);
    await noWrites(v);
  };
  const first = async () => {
    check(await focused(items.first()),"first choice focused",await p.evaluate(() => {
      const e = (globalThis as any).document.activeElement;
      return [e.tagName,e.innerText,e.getAttribute("aria-label")];
    }));
  };
  const escape = async () => {
    await p.keyboard.press("Escape");
    await settle(p);
    equal(await m.count(),0,"Escape closes menu");
    await noWrites(v);
  };
  // The choices can write immediately. Examine the actual request triggered by
  // Enter, stopping it at the page boundary before the stage stores anything.
  const attempts: {method:string;path:string;data:any}[] = [];
  await p.route("**/*", async route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    if (request.method() === "GET" || !/\/(?:sections|shared-page|variants\/[^/]+)$/.test(path)) return route.fallback();
    attempts.push({method:request.method(),path,data:request.postDataJSON()});
    await route.abort();
  });
  const enter = async () => {
    const picked = p.waitForRequest(r => r.method() !== "GET" && /\/(sections|shared-page)$/.test(new URL(r.url()).pathname),
      {timeout:1500}).catch(()=>{});
    await p.keyboard.press("Enter");
    await picked;
    await settle(p);
    const a = attempts[0];
    check(attempts.length === 1 && a && (picker ?
      a.method === "POST" && a.path.endsWith("/sections") && a.data.section_name === "New section" :
      a.method === "PUT" && a.path.endsWith("/quotes/"+cover.id+"/shared-page") &&
        a.data.slots?.some((s:any)=>s.section_id === cover.details)),
      "Enter picks "+(picker ? "+ New section" : "Shared first page"),attempts);
  };
  const block = async (key: string, run: () => Promise<void>) => {
    await p.evaluate(key => {
      const w = globalThis as any;
      w.__t138Stop = (e:any) => { if (e.key === key) { e.preventDefault(); e.stopImmediatePropagation(); } };
      for (const type of ["keydown","keypress","keyup"]) w.addEventListener(type,w.__t138Stop,true);
    },key);
    try { await mustNotice("Controls",where+" disabled "+key,run); }
    finally { await p.evaluate(() => {
      const w = globalThis as any;
      for (const type of ["keydown","keypress","keyup"]) w.removeEventListener(type,w.__t138Stop,true);
      delete w.__t138Stop;
    }); }
  };
  await open();
  await first();
  await items.nth(1).focus();
  await mustNotice("Controls",where+" second item focused",first);
  await items.first().focus();
  await block("Escape",escape);
  await escape();
  await open();
  await first();
  await block("Enter",enter);
  await noWrites(v);
  await first();
  await enter();
}

const rules = ["Funnel editor","One place","Words","Controls","Look","Minimal","Phone and computer"] as const;
type Rule = typeof rules[number];
async function funnelFindings(p: Page): Promise<Finding[]> {
  const top = visible(p, head), out: Finding[] = [];
  for (const [name, match] of [["Back", /back|quotes|‹/i], ["Preview", /preview|▶/i], ["Publish", /^publish$/i], ["Save", /^save$/i]] as const) {
    if (!await button(top, match).isVisible())
      out.push({ rule: "Funnel editor", says: name + " absent in " + JSON.stringify(await seen(top)) });
  }
  return out;
}
async function onePlace(p: Page, region: Region) {
  const actions = await p.getByRole("button", {name:"Save",exact:true}).filter({visible:true}).allInnerTexts();
  const controls = await labels(p, region.root);
  // Same action on different pages has different scope. A choice of destination
  // and a library row are different settings even if they share a name.
  const root = visible(p, region.root);
  const entries = await visible(root, "input,select,textarea").evaluateAll(
    (list: any[]) => list.map(e => e.getAttribute("aria-label") || e.placeholder || e.name || e.tagName));
  const result = [...twice(actions), ...twice(controls), ...twice(entries)];
  for (const selector of [listRow, "[role=menuitem]", ".lg-sc-name", "[data-add-page]", "[data-funnel-name]"])
    result.push(...twice(await visible(root, selector).allInnerTexts()));
  for (const page of await visible(root, leaf).all()) {
    const edit = await visible(page, pencil).evaluateAll((all:any[]) => all.map(x => x.getAttribute("aria-label") || x.title || "Edit"));
    result.push(...twice(edit));
  }
  return result;
}
function focus(v: Visit, screen: Screen) {
  const { p } = v;
  switch (screen) {
    case "screens-first-actions":
    case "screens-first": return panel(p, "Shared first page");
    case "screens-library-target":
    case "screens-picker": return visible(p, menu);
    case "screens-library":
    case "screens-library-empty":
    case "screens-library-search": return visible(p, library);
    default: return east(p);
  }
}
async function openBoardTab(p: Page, name: string) {
  const entry = visible(p, `[data-insp-entry="fn-board"] [data-insp-tab-btn="${name}"]`);
  await entry.click();
  await settle(p);
  equal(await entry.getAttribute("aria-selected"), "true", name + " opens");
}
async function state(v: Visit, screen: Screen) {
  switch (screen) {
    case "screens-funnel": return openBoardTab(v.p, "Funnel");
    case "screens-pages": return openBoardTab(v.p, "Pages");
    case "screens-first": return openBoardTab(v.p, "First page");
    case "screens-library": return openLibrary(v.p);
    case "screens-library-search": return filterLibrary(v, "extra");
    case "screens-library-empty": return filterLibrary(v, "none here");
    case "screens-picker": return openPicker(v);
    case "screens-library-target": return openTargets(v.p);
    case "screens-page-actions": return pageActions(v);
    case "screens-screen-actions": return screenActions(v);
    case "screens-long-actions": return reveal(v, exact(east(v.p), long));
    case "screens-first-actions": return sharedActions(v);
  }
}
async function specifics(v: Visit, screen: Screen, root: Locator) {
  const { p, width } = v;
  const style = await root.evaluate((e: any) => {
    const s = (globalThis as any).getComputedStyle(e);
    return { bg:s.backgroundColor, radius:s.borderTopLeftRadius, width:e.getBoundingClientRect().width };
  });
  equal(style.bg, white, screen + " background");
  if (screen === "screens-picker" || screen === "screens-library-target") {
    equal(style.radius, "8px", "menu radius");
    const padding = await visible(root,option).evaluateAll((list: any[]) =>
      list.map(e => (globalThis as any).getComputedStyle(e).padding));
    check(padding.length && padding.every(x => x === "4px 7px"), "menu padding", padding);
    if (screen === "screens-picker") await choices(p); else await destinations(p);
  } else if (screen.startsWith("screens-library")) {
    if (width === 1280) check(Math.abs(style.width-230)<1, "library width", style);
    const a = await root.boundingBox(), b = await panel(p, "Shared first page").boundingBox();
    check(a && b && (width === 390 ? a.y+a.height <= b.y+1 : a.x+a.width <= b.x+1), "library above or left", {a,b});
    if (screen === "screens-library") {
      await libraryNames(p, names);
      const usage = root.getByText("In this funnel", {exact:true}).filter({visible:true});
      const colours = await usage.evaluateAll((list:any[]) => list.map(e => (globalThis as any).getComputedStyle(e).color));
      check(colours.length && colours.every(c => ["rgb(107, 116, 134)","rgb(138, 147, 163)"].includes(c)), "usage in grey", colours);
    }
  } else if (screen === "screens-first") {
    await checkPages(p, "Shared first page", ["Welcome"]);
    equal(await button(root, "Sections").evaluate((e:any) => (globalThis as any).getComputedStyle(e).color), navy, "navy Sections");
  } else if (screen === "screens-funnel") {
    await boardOrder(p, width);
    await versions(p);
    equal(await visible(root, "[data-funnel-kebab]").count(), 1, "funnel menu");
  } else if (screen === "screens-pages") {
    await checkPages(p, "East", ["Details",long]);
    await checkPages(p, "West", ["Finish"]);
  } else if (screen === "screens-first-actions") await tools(visible(root, leaf), "shared", true);
  else if (screen === "screens-page-actions") await tools(details(p), "page", true);
  else if (screen === "screens-long-actions") await tools(visible(root, slot).filter({hasText:long}), "screen", true);
  else await tools(visible(details(p), slot), "screen", true);
}

// Every planted node is independent of product listeners and removed by identity.
const faults = {
  Words: ["a long label", "label", "Choose where this section should go"],
  Controls: ["a slider", "input", ""],
  Look: ["magenta text", "div", "Sample"],
  Minimal: ["a control below the window", "div", "Below"],
  "Phone and computer": ["a clipped row", "div", "Outside"],
} as const;
async function prove(p: Page, region: Region, rule: Rule, where: string) {
  if (rule === "One place") {
    const before = await onePlace(p, region);
    const local = visible(visible(p, region.root), "input, [role=menuitem], .lg-chip-edit").first();
    const source = await local.count() ? local : visible(p, head).getByRole("button", {name:"Save", exact:true}).first();
    const what = await source.evaluate((e:any) => e.getAttribute("aria-label") || e.placeholder || e.innerText);
    const clone = await source.evaluateHandle((e:any) => {
      const copy = e.cloneNode(true);
      copy.removeAttribute("id");
      return e.parentNode.insertBefore(copy, e.nextSibling);
    });
    try {
      const red = (await onePlace(p, region)).find(f => !before.some(b => b.says === f.says));
      check(red, "One place missed a second " + what, before);
      noteBreak(rule, where + " second " + what, red.says);
    } finally { await clone.evaluate((e:any) => e.remove()); }
    return;
  }
  if (rule === "Funnel editor") {
    const save = await visible(p, head).getByRole("button", {name:"Save", exact:true}).first().elementHandle();
    check(save, "Save missing before the break", await seen(visible(p,head)));
    const css = await save.evaluate((e:any) => { const old = e.style.cssText; e.style.setProperty("display","none","important"); return old; });
    try {
      const red = (await funnelFindings(p)).find(f => f.says.startsWith("Save absent"));
      check(red, "Funnel editor missed hidden Save", await seen(visible(p, head)));
      noteBreak(rule, where + " hidden Save", red.says);
    } finally { await save.evaluate((e:any, old) => { e.style.cssText = old; }, css); }
    return;
  }
  const [what, tag, text] = faults[rule];
  const css = rule === "Look" ? "color:#ff00ff" : rule === "Minimal" ? "top:150vh" :
    rule === "Phone and computer" ? "width:8px;overflow:hidden;white-space:nowrap;text-overflow:clip" : "";
  const put = `(async () => {
    const e = document.createElement("${tag}");
    e.id = "t138-fault"; e.textContent = "${text}";
    if (e.tagName === "INPUT") e.type = "range";
    for (const pair of "position:fixed;top:10px;left:10px;display:block;transition:none;width:150px;height:24px;${css}".split(";").filter(Boolean)) {
      const [k,v] = pair.split(":"); e.style.setProperty(k,v,"important");
    }
    document.querySelector('${region.root}').append(e);
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  })()`;
  const ok = await breakIt(p, region, rule, where + " " + what, put, 'document.getElementById("t138-fault").remove()');
  check(ok, rule + " missed " + what, where);
}

const screens: Screen[] = ["screens-funnel","screens-pages","screens-first","screens-library","screens-library-target",
  "screens-picker","screens-library-search","screens-library-empty","screens-page-actions","screens-screen-actions","screens-first-actions","screens-long-actions"];
function design(width: number, screen: Screen) {
  describe(screen, () => {
    let v: Visit | undefined, region: Region, problem: string | undefined;
    const findings: Finding[] = [];
    beforeAll(async () => {
      try {
        v = await visit(width, screen === "screens-funnel");
        const { p } = v;
        await state(v, screen);
        const root = focus(v, screen);
        equal(await root.count(), 1, screen);
        await root.evaluate((e:any) => {
          e.setAttribute("data-t138", "focus");
          e.scrollIntoView({ block: "nearest" });
        });
        await settle(p);
        await picture(p, screen);
        region = {root:"[data-t138=focus]", fits:true, tabs, tabsAt:tab};
        findings.push(...await judge(p, region), ...await onePlace(p, region), ...await funnelFindings(p));
        // The full board also includes West and the space for adding a funnel.
        // On a phone the columns stack, so the height limit is per column.
        if (screen === "screens-funnel" || screen === "screens-pages")
          findings.push(...await judge(p, {root:".lg-board-shell", fits:width === 1280}));
        if (screen.startsWith("screens-library") && screen !== "screens-library-target") {
          try { await libraryControls(p); }
          catch (error) { findings.push({rule:"Controls", says:String(error)}); }
        }
        try { await specifics(v, screen, root); }
        catch (error) { findings.push({ rule:"Look", says:String(error) }); }
        await noWrites(v);
      } catch (e) { problem = String(e) + (v ? " saw " + JSON.stringify(await seen(v.p)) : ""); }
    }, 25_000);
    afterAll(async () => { await v?.close(); });
    for (const rule of rules) it(`Design ${rule} ${screen} ${width}`, async () => {
      check(v && !problem, rule + " " + screen, problem);
      await prove(v.p, region, rule, screen + " " + width);
      // T138 lists saved section names verbatim. The three-word limit applies
      // to actions. choices() also verifies all six names and the first action.
      const expected: Finding[] = [];
      if (screen === "screens-picker" && rule === "Words") {
        const entry = visible(v.p, menu).getByText(long, { exact: true });
        equal(await entry.getAttribute("title"), long, "full section name in the picker");
        expected.push({ rule, says: `menu entry of 5 words: ${long}` });
      }
      equal(findings.filter(f => f.rule === rule), expected, rule + " " + screen);
    }, 10_000);
    const where = screen + " " + width;
    const extra = (rule: Rule, title: string, run: (visit: Visit) => Promise<void>) =>
      it(`Design ${rule} ${where} ${title}`,async () => {
        check(v && !problem,rule+" "+where,problem);
        await run(v);
        await noWrites(v);
      },20_000);
    if (["screens-library","screens-library-search","screens-library-empty"].includes(screen)) {
      extra("Look","search sign",({p}) => icons(p,library+" input","search sign",where,true));
      if (screen === "screens-library") {
        extra("Look","search inset",({p}) => spacing(p,search(p),where+" ordinary search padding",true));
        extra("Look","library grips",({p}) => icons(p,library+" [data-lib-grip]","library grips",where));
      }
      if (screen === "screens-library-empty") {
        extra("Words","no matches",({p}) => styleBreak(p,"Words",where+" missing empty message",
          exact(visible(p,library),"No matching sections."),{display:"none"},()=>emptyMessage(p)));
        extra("Look","empty state",({p}) => styleBreak(p,"Look",where+" navy empty message above Vertical",
          exact(visible(p,library),"No matching sections."),{color:navy,position:"relative",top:"-150px"},()=>emptyMessage(p)));
      }
      extra("Phone and computer","all board actions",v => boardAccess(v,where));
    }
    if (screen === "screens-long-actions")
      extra("Phone and computer","whole open name",({p}) => styleBreak(p,"Phone and computer",where+" clipped open name",
        exact(east(p),long),{display:"block","min-width":"0","max-width":"24px",overflow:"hidden","white-space":"nowrap","text-overflow":"ellipsis"},()=>wholeName(p)));
    if (screen === "screens-pages") {
      extra("Look","page borders",({p}) => styleBreak(p,"Look",where+" wrong page border",details(p),
        {"border-color":"#e4e8ef"},()=>pageLines(p)));
      extra("Look","Preview",({p}) => spacing(p,button(visible(p,head),/preview|▶/i),where+" box padding on Preview"));
      extra("Look","+ Funnel",({p}) => spacing(p,visible(p,"[data-add-funnel]"),where+" box padding on + Funnel"));
      extra("Look","+ Page",({p}) => spacing(p,visible(east(p),"[data-add-page]"),where+" box padding on + Page"));
      extra("Look","+ Rule",({p}) => spacing(p,button(panel(p,"Routing rules"),/^\+\s*Rule$/),where+" box padding on + Rule"));
      extra("Look","pencil weight",({p}) => styleBreak(p,"Look",where+" light pencil",visible(details(p),pencil),
        {"font-weight":"400"},async () => {
          const findings = await judge(p,region);
          equal(findings.filter(f => f.says.startsWith("pencil at ")),[],"pencil weight");
        }));
    }
    const kind = screen === "screens-page-actions" ? "page" : screen === "screens-screen-actions" ? "chip" : undefined;
    if (kind) {
      extra("Look",kind+" grip",({p}) => icons(p,`[data-${kind}-grip]`,kind+" grip",where));
      extra("Look",kind+" menu",({p}) => icons(p,`[data-${kind}-kebab]`,kind+" menu",where));
    }
    if (screen === "screens-funnel" || screen === "screens-pages") {
      extra("Words","East theme",async ({p}) => {
        // T133 puts the current theme and template in the opened funnel menu.
        await visible(east(p),"[data-funnel-kebab]").click();
        const item = visible(p,'[data-board-menu="funnel"] [data-menu-action="theme"] .lg-menu-name');
        await item.waitFor();
        try { await styleBreak(p,"Words",where+" missing Default theme",item,{display:"none"},()=>theme(p)); }
        finally { await p.keyboard.press("Escape"); }
      });
      extra("One place","Default mark",async ({p}) => {
        await mark(p);
        const copy = await defaultMark(p).evaluateHandle((e:any) => e.parentElement.appendChild(e.cloneNode(true)));
        try { await mustNotice("One place",where+" duplicate Default",()=>mark(p)); }
        finally { await copy.evaluate((e:any)=>e.remove()); }
      });
    }
    if (screen === "screens-funnel") {
      extra("Look","funnel menus",({p}) => icons(p,"[data-funnel-kebab]","funnel menus",where));
      extra("Look","Default note",v => defaultNote(v,where));
    }
  });
}
for (const width of [390,1280]) describe(width + "px", () => {
  function row(name: string, run: (v: Visit) => Promise<void>, split = false) {
    it(name, async () => {
      const v = await visit(width, split);
      try {
        await run(v);
        await noWrites(v);
      } catch (error) {
        throw new Error(name + " " + error + " saw " + JSON.stringify({ page:await seen(v.p), url:v.p.url(), requests:v.requests, errors:v.p.said }));
      } finally { await v.close(); }
    }, 25_000);
  }
  row("T138.1 row 1 one board and one header Save", async v => {
    await picture(v.p, "top-screens");
    await panel(v.p, "Routing rules").scrollIntoViewIfNeeded();
    await picture(v.p, "screens-routing");
    await singleBoard(v);
    for (const name of ["Funnel","Pages","First page","Pages"]) {
      await openBoardTab(v.p, name);
      await singleBoard(v);
    }
  });
  row("T138.1 row 2 one default East with two versions", v => versions(v.p), true);
  row("T138.1 row 3 numbering, rows and pencils", async ({p}) => {
    await checkPages(p, "Shared first page", ["Welcome"]);
    await checkPages(p, "East", ["Details",long]);
    await checkPages(p, "West", ["Finish"]);
  });
  row("T138.1 row 4 reveal page and screen actions", async v => {
    const { p } = v, d = details(p), s = visible(d, slot), first = visible(panel(p,"Shared first page"), leaf);
    await tools(d,"page",false); await tools(s,"screen",false); await tools(first,"shared",false);
    await pageActions(v); await tools(d,"page",true);
    await screenActions(v); await tools(s,"screen",true);
    await sharedActions(v); await tools(first,"shared",true);
    await p.mouse.move(1,1);
    await byKey(p, d, true); await tools(d,"page",true);
    await byKey(p, s); await tools(s,"screen",true);
  });
  row("T138.1 row 5 pencil opens Details in Cover and East", async v => {
    await edit(v, true);
    const u = new URL(v.p.url());
    check(u.searchParams.get("quote_id") === v.cover.id && u.searchParams.get("funnel") === v.cover.east, "Cover and East in address", u.href);
  });
  row("T138.1 row 6 browser Back returns to Cover", async v => {
    await edit(v);
    await v.p.goBack({ waitUntil:"load" });
    await waitBoard(v.p);
    check(new URL(v.p.url()).pathname === new URL(v.cover.url).pathname, "Cover edit address", v.p.url());
    equal(await visible(v.p, board).count(), 1, "Cover board");
    equal(await details(v.p).count(), 1, "Details in East");
    equal(await panel(v.p, "West").count(), 1, "West");
  });
  row("T138.2 row 1 Sections lists all six with usage", async ({p}) => {
    await openLibrary(p, true);
    await libraryControls(p);
    await libraryNames(p,names);
    const line = await seen(visible(visible(p,library),listRow).filter({hasText:"Details"}));
    check(line.includes("In this funnel"), "Details usage", line);
  });
  row("T138.2 row 2 local search", v => filterLibrary(v, "extra"));
  if (width === 1280) row("Design Look screens-library 1280 T138.2 row 2 Routing rules gap with six, one and no matches", routingGap);
  row("T138.2 row 3 Details offers three places", async ({p}) => { await openTargets(p); await destinations(p); });
  row("T138.2 row 4 section picker on Details' page", async v => { await openPicker(v); await choices(v.p); });
  for (const picker of [false,true]) it("T138.2 row "+(picker ? "4 picker" : "3 library")+" keyboard choices",async () => {
    const v = await visit(width);
    try { await menuKeys(v,picker); }
    catch (error) {
      throw new Error(String(error)+" saw "+JSON.stringify({page:await seen(v.p),requests:v.requests,errors:v.p.said}));
    } finally { await v.close(); }
  },25_000);
  row("T138.2 row 9 refused drag", refusedDrag);
  for (const screen of screens) design(width, screen);
});
