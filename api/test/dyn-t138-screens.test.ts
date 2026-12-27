// T138. Read-only paths. There is no board edit, save, refusal, or creation here.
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
  if (split) await s.send("POST", `/variants/${first.variants[0].public_id}/fork`, { arm: { share_bp: 5000 } });
  return { id, east: String(first.public_id), details: ids[1]!, url: `${EDITOR}/admin/leadgen/quotes/${id}/edit` };
}
type Cover = Awaited<ReturnType<typeof seed>>;
type Screen = "screens-funnel" | "screens-pages" | "screens-first" | "screens-library" |
  "screens-library-target" | "screens-picker" | "screens-library-search" | "screens-library-empty" |
  "screens-page-actions" | "screens-screen-actions" | "screens-first-actions";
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
async function boardOrder(p: Page, width: number) {
  const frames = [panel(p, "Shared first page"), east(p), panel(p, "West"), visible(p, "[data-add-funnel]"), panel(p, "Routing rules")];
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
  "screens-picker","screens-library-search","screens-library-empty","screens-page-actions","screens-screen-actions","screens-first-actions"];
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
      equal(findings.filter(f => f.rule === rule), [], rule + " " + screen);
    }, 10_000);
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
  row("T138.2 row 3 Details offers three places", async ({p}) => { await openTargets(p); await destinations(p); });
  row("T138.2 row 4 section picker on Details' page", async v => { await openPicker(v); await choices(v.p); });
  for (const screen of screens) design(width, screen);
});
