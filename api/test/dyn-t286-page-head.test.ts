import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { judge, noteBreak } from "./helpers/cms-design";
import { openWorld, saveButton, showPayment } from "./helpers/dyn-t244-offer";
import { byName, notWhole, settle, toTop } from "./helpers/dyn-t286-pieces";

// T286: on the newer editor's LeadGen pages no title bar stands above the page; at 390 the menu button stands first in the row of the LeadGen tabs.
const T = 120_000, N = JSON.stringify, TABS = ["Offers", "Sections", "Funnels", "Auction", "Product offers"];
const PAGES = ["offers-list", "offer-new", "lead-offer", "offer-payment"] as const;
type Name = typeof PAGES[number];
const LIST = "/admin/leadgen/dyn/l8/offers";
const LEAD = { offer_name: "Local offer", activity: "quote_funnel", vertical: "auto", conversion_tracking_method: "s2s_postback", offer_type: "cpl", cap_enabled: false, calls_provider_api: false, bid_source: "static", placements: ["main"] };

async function ready(page: Page, name: Name) {
  await page.getByRole("link", { name: "Product offers", exact: true }).filter({ visible: true }).first().waitFor();
  await page.waitForLoadState("load");
  if (name === "offer-payment") { await saveButton(page).waitFor(); await showPayment(page); }
  await settle(page);
}
/** A shop of its own, standing on one of the four pages. */
async function on(name: Name, width: 390 | 1280, run: (page: Page, url: string) => Promise<void>) {
  const w = await openWorld(width), page = w.page;
  try {
    page.setDefaultTimeout(8000);
    const origin = new URL(page.url()).origin;
    let url = page.url();
    if (name === "offers-list") url = origin + LIST;
    if (name === "offer-new") {
      await page.goto(origin + LIST);
      await page.getByText(/^\s*\+\s*New product offer\s*$/).filter({ visible: true }).first().click();
      await page.waitForURL(u => u.pathname !== LIST); url = page.url();
    }
    if (name === "lead-offer") {
      const made = await page.evaluate(async body => { const r = await fetch("/api/admin/leadgen/offers", { method: "POST", headers: { "content-type": "application/json" }, body });
        return { status: r.status, text: await r.text() }; }, N(LEAD));
      const id = /"public_id"\s*:\s*"([^"]+)"/.exec(made.text)?.[1];
      if (made.status !== 201 || !id) throw new Error("set-up: the lead offer was not made: " + N(made));
      url = `${origin}/admin/leadgen/offers/${id}/edit`;
    }
    await page.goto(url); await ready(page, name);
    await run(page, url);
  } finally { await w.close(); }
}

/** Where the side menu, the row of tabs, the page's head and everything above the row stand. Marks the row data-t286-row. */
const FRAME = `(() => { const TABS = ${N(TABS)};
  const drawn = e => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().width > 1 && e.getBoundingClientRect().height > 1;
  const own = e => [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(' ').replace(/\\s+/g, ' ').trim();
  const words = e => (e.textContent || '').replace(/\\s+/g, ' ').trim();
  const links = [...document.querySelectorAll('a')], dash = links.find(a => words(a).endsWith('Dashboard'));
  let side = dash; while (side && !(/Settings/.test(words(side)) && /Dashboard/.test(words(side)))) side = side.parentElement;
  // the whole side menu, its own brand line too: up to where it is no wider than the list of its links
  while (side?.parentElement && side.parentElement !== document.body && side.parentElement.getBoundingClientRect().width <= side.getBoundingClientRect().width + 40) side = side.parentElement;
  const tabs = links.filter(a => !side?.contains(a) && drawn(a) && TABS.includes(words(a)));
  if (tabs.length < 5) return { why: 'row of tabs not found: ' + JSON.stringify(tabs.map(words)) };
  let group = tabs[0].parentElement; while (!tabs.every(t => group.contains(t))) group = group.parentElement;
  let row = group; while (row.parentElement && row.parentElement.getBoundingClientRect().height <= 48 && !side?.contains(row.parentElement)) row = row.parentElement;
  document.querySelectorAll('[data-t286-row]').forEach(e => e.removeAttribute('data-t286-row')); row.setAttribute('data-t286-row', ''); side?.setAttribute('data-t286-side', '');
  let n = row, head = null; while (n && !head) { for (let s = n.nextElementSibling; s && !head; s = s.nextElementSibling) if (drawn(s) && !/^(SCRIPT|STYLE)$/.test(s.tagName)) head = s; n = n.parentElement; }
  const r = e => e.getBoundingClientRect(), top = r(row).top;
  if (head) { const first = [head, ...head.querySelectorAll('*')].find(e => !e.closest('svg') && drawn(e) && (own(e) || e.matches('button,input,select')));
    if (first) { head = first; while (head.parentElement && !head.parentElement.contains(row) && r(head.parentElement).height <= 130) head = head.parentElement; } }
  const above = [...document.querySelectorAll('body *')].filter(e => !side?.contains(e) && !row.contains(e) && !/^(SCRIPT|STYLE|OPTION)$/.test(e.tagName) && !e.closest('svg') && drawn(e) && (own(e) || e.matches('button,input,select')) && r(e).bottom <= top + 1 && r(e).right > 0)
    .map(e => (own(e) || e.getAttribute('aria-label') || e.tagName) + ' <' + e.tagName.toLowerCase() + '.' + e.className + '> @' + Math.round(r(e).left) + ',' + Math.round(r(e).top));
  const boxes = tabs.map(t => ({ name: words(t), left: r(t).left, right: r(t).right, top: r(t).top, bottom: r(t).bottom }));
  return { why: '', top, wideRow: r(row).width, left: r(row).left, height: r(row).height, head: head ? r(head).top : null, headIs: head ? head.tagName + '.' + head.className + ' ' + words(head).slice(0, 50) : '',
    above, tabs: boxes, sideRight: side ? r(side).right : null, sideLeft: side ? r(side).left : null,
    wide: document.documentElement.scrollWidth > innerWidth || [...document.querySelectorAll('main, [data-builder]')].some(e => e.scrollWidth > e.clientWidth + 1) ? document.documentElement.scrollWidth : 0 };
})()`;
interface Box { name: string; left: number; right: number; top: number; bottom: number }
interface Frame { why: string; top: number; left: number; wideRow: number; height: number; head: number | null; headIs: string; above: string[]; tabs: Box[]; sideRight: number | null; sideLeft: number | null; wide: number }
async function frame(page: Page): Promise<Frame> {
  await toTop(page.getByRole("link", { name: "Product offers", exact: true }).filter({ visible: true }).first());
  return page.evaluate(FRAME) as Promise<Frame>;
}
const near = (seen: number | null, want: number) => seen !== null && Math.abs(seen - want) <= 2;

/** A row's findings, printed whole and kept beside the pictures. */
function none(row: string, bad: string[]) {
  const dir = process.env.DESIGN_PICS;
  if (dir && bad.length) { mkdirSync(dir, { recursive: true }); appendFileSync(join(dir, "FOUND.md"), `${row} | ${N(bad)}\n`); }
  expect(N(bad)).toBe("[]");
}

/** Row 1: no bar, the row of tabs first, the head right under it, no sideways scrolling. */
async function head(page: Page, name: Name): Promise<string[]> {
  const width = page.viewportSize()!.width, f = await frame(page), bad: string[] = [];
  if (f.why) return [f.why];
  if (f.above.length) bad.push(`above the row of tabs stands ${N(f.above)} (a bar above the page)`);
  const top = width === 390 ? 16 : 24, [least, most] = name === "lead-offer" ? [24, 28] : [0, 2], gap = f.head === null ? null : f.head - (f.top + f.height);
  if (!near(f.top, top)) bad.push(`the upper edge of the row of tabs is at ${f.top} px instead of ${top}`);
  if (gap === null || gap < least - 0.5 || gap > most + 0.5) bad.push(`the page's own head begins ${gap} px under the row of tabs instead of ${least} to ${most} (${f.headIs})`);
  if (f.wide) bad.push(`the page scrolls sideways: ${f.wide} px in ${width}`);
  return bad;
}
const toggle = (page: Page) => page.getByRole("button", { name: "Toggle navigation", exact: true }).filter({ visible: true });

/** Row 2, the place: at 390 first in the row of tabs, 28 x 28, one row with the five tabs; at 1280 none and the side menu at the left. */
async function place(page: Page): Promise<string[]> {
  const width = page.viewportSize()!.width, f = await frame(page), bad: string[] = [], seen = await toggle(page).count();
  if (f.why) return [f.why];
  if (width === 1280) {
    if (seen) bad.push(`at 1280 ${seen} menu button(s) in sight`);
    if (f.sideLeft === null || Math.abs(f.sideLeft) > 1 || f.sideRight! < 100 || f.sideRight! > f.left) bad.push(`the side menu does not stand at the left: ${N([f.sideLeft, f.sideRight, f.left])}`);
    return bad;
  }
  if (seen !== 1) return [`${seen} menu buttons in sight at 390 instead of one`];
  const b = (await toggle(page).boundingBox())!, row = f.top + f.height;
  if (Math.abs(b.width - 28) > 1 || Math.abs(b.height - 28) > 1) bad.push(`the menu button is ${b.width} x ${b.height} instead of 28 x 28`);
  if (b.y < f.top - 1 || b.y + b.height > row + 1) bad.push(`the menu button (top ${b.y} px) is not in the row of tabs (${f.top} to ${row} px)`);
  if (f.tabs.some(t => t.left < b.x + b.width - 0.5)) bad.push(`the menu button (left ${b.x} px) is not first: tabs begin at ${Math.min(...f.tabs.map(t => t.left))} px`);
  const middles = [b.y + b.height / 2, ...f.tabs.map(t => (t.top + t.bottom) / 2)];
  if (Math.max(...middles) - Math.min(...middles) > 4) bad.push(`the button and the tabs don't fill one row: middles at ${N(middles.map(Math.round))} px`);
  if (f.tabs.some(t => t.right > Math.min(width, f.left + f.wideRow) + 0.5) || f.wide) bad.push(`the last tab does not end inside the row, or the page scrolls sideways: tabs end at ${N(f.tabs.map(t => Math.round(t.right)))}, the row at ${Math.round(f.left + f.wideRow)}`);
  return bad;
}
/** Is the side menu open: Dashboard and Settings inside the window and on top. */
const menu = (page: Page) => page.evaluate(`[...document.querySelectorAll('a')].filter(a => /(Dashboard|Settings)$/.test(a.textContent.trim())).filter(a => { const r = a.getBoundingClientRect();
  if (!a.checkVisibility({ checkVisibilityCSS: true }) || r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight) return false;
  return a.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }).map(a => a.textContent.trim().split(/\\s+/).pop()).join()`) as Promise<string>;
async function menuIs(page: Page, open: boolean, ms = 3000) {
  const want = open ? "Dashboard,Settings" : "";
  let seen = await menu(page);
  for (const end = Date.now() + ms; Date.now() < end && seen !== want;) { await page.waitForTimeout(100); seen = await menu(page); }
  return seen === want ? "" : `side menu ${open ? "not open" : "still open"}: in sight ${N(seen)}`;
}
async function presses(page: Page, name: Name, url: string): Promise<string[]> {
  const bad: string[] = [], say = (s: string) => { if (s) bad.push(s); };
  if (page.viewportSize()!.width === 1280) { say(await menuIs(page, true)); return bad; }
  if (await toggle(page).count() !== 1) return [`no one menu button to press: ${await toggle(page).count()}`];
  say(await menuIs(page, false));
  await toggle(page).click(); say(await menuIs(page, true));
  const right = await page.evaluate(`(() => { let e = [...document.querySelectorAll('a')].find(a => a.textContent.trim().endsWith('Dashboard')); while (e && !/Settings/.test(e.textContent)) e = e.parentElement; return e.getBoundingClientRect().right; })()`) as number;
  await page.mouse.click((right + 390) / 2, 500); say(await menuIs(page, false));
  await page.goto(url); await ready(page, name);
  const button = toggle(page);
  let reached = false;
  for (let i = 0; i < 80 && !reached; i++) { await page.keyboard.press("Tab"); reached = await button.evaluate((e: any) => e === e.ownerDocument.activeElement); }
  if (!reached) return [...bad, "80 presses of Tab don't reach the menu button"];
  await page.keyboard.press("Enter"); say(await menuIs(page, true));
  return bad;
}

async function shot(page: Page, screen: string) {
  const dir = process.env.DESIGN_PICS;
  if (dir) { mkdirSync(dir, { recursive: true }); await page.screenshot({ path: join(dir, `${screen}-${page.viewportSize()!.width}.png`) }); }
}
/** The button's four sides at rest, under the pointer and reached by Tab. */
async function sides(page: Page): Promise<string[]> {
  if (await toggle(page).count() !== 1) return [`Look: no one menu button to look at`];
  const bad: string[] = [], button = toggle(page);
  const read = () => button.evaluate((e: any) => { const s = (globalThis as any).getComputedStyle(e);
    return { ground: s.backgroundColor, lines: ["Top", "Right", "Bottom", "Left"].map(k => s[`border${k}Width`] + " " + s[`border${k}Color`]), corners: s.borderRadius, letters: s.color, inside: s.padding,
      ring: s.outlineStyle + " " + s.outlineWidth + " " + s.outlineColor, offset: parseFloat(s.outlineOffset), shadow: s.boxShadow }; });
  const all = (colour: string) => N(Array(4).fill("1px " + colour));
  await page.mouse.move(380, 830); await settle(page);
  const rest = await read();
  for (const [what, seen, want] of [["ground", rest.ground, "rgb(255, 255, 255)"], ["line", N(rest.lines), all("rgb(225, 230, 238)")], ["corners", rest.corners, "7px"], ["letters", rest.letters, "rgb(27, 58, 92)"], ["inside", rest.inside, "6px 8px"]])
    if (seen !== want) bad.push(`Look: at rest ${what} ${seen} instead of ${want}`);
  await button.hover(); await settle(page);
  const over = await read();
  const inner = N(over.lines) === all("rgb(145, 164, 186)") || /rgb\(145, 164, 186\) 0px 0px 0px 1px inset/.test(over.shadow) || /rgb\(145, 164, 186\)$/.test(over.ring) && over.ring.startsWith("solid 1px") && over.offset < 0;
  if (!inner || over.ground !== "rgb(255, 255, 255)") bad.push(`Look: hovered lines ${N(over.lines)}, shadow ${over.shadow}, outline ${over.ring} ${over.offset}, on ${over.ground}: no inner line of 1px rgb(145, 164, 186) on white`);
  await page.mouse.move(380, 830);
  let reached = false;
  for (let i = 0; i < 80 && !reached; i++) { await page.keyboard.press("Tab"); reached = await button.evaluate((e: any) => e === e.ownerDocument.activeElement); }
  await settle(page);
  const tabbed = await read(), ring = tabbed.ring === "solid 2px rgb(27, 58, 92)" && tabbed.offset <= -2 || /rgb\(27, 58, 92\).* 2px inset/.test(tabbed.shadow);
  if (!reached || !ring) bad.push(`Look: by Tab (reached ${reached}) no navy ring of 2 px inside: ${tabbed.ring} offset ${tabbed.offset}, shadow ${tabbed.shadow}`);
  if (reached) await button.evaluate((e: any) => e.blur());
  return bad;
}

/** The row as it is asked: at 390 the button, then the five tabs, each once, all in the first window, nothing else in the row. */
const ROW = `(() => { const TABS = ${N(TABS)};
  const drawn = e => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().width > 1 && e.getBoundingClientRect().height > 1;
  const words = e => (e.textContent || '').replace(/\\s+/g, ' ').trim();
  const row = document.querySelector('[data-t286-row]'), CONTROL = 'a,button,input,select,textarea,summary';
  const items = [...row.querySelectorAll('*')].filter(e => !e.closest('svg') && !e.parentElement.closest('a,button,select,summary') && drawn(e) && (e.matches(CONTROL) || [...e.childNodes].some(n => n.nodeType === 3 && n.data.trim())))
    .map(e => { const r = e.getBoundingClientRect(); return { kind: e.tagName.toLowerCase(), name: e.matches('select') ? 'list' : e.getAttribute('aria-label') || words(e), mid: r.top + r.height / 2, left: r.left, top: r.top, bottom: r.bottom }; })
    .sort((a, b) => Math.abs(a.mid - b.mid) > 4 ? a.mid - b.mid : a.left - b.left);
  const outside = [...document.querySelectorAll('a, button, summary, [role=tab]')].filter(e => !e.closest('[data-t286-side]') && drawn(e)).map(words);
  return { items, counts: TABS.map(t => outside.filter(w => w === t).length), window: innerHeight };
})()`;
interface Row { items: { kind: string; name: string; top: number; bottom: number }[]; counts: number[]; window: number }
/** Every design finding of the row of tabs, each as "Rule: what was seen". */
async function design(page: Page): Promise<string[]> {
  const bad = (await judge(page, { root: "[data-t286-row]", fits: true })).map(x => `${x.rule}: ${x.says}`);
  const r = await page.evaluate(ROW) as Row;
  const want = [...(page.viewportSize()!.width === 390 ? ["button Toggle navigation"] : []), ...TABS.map(t => "a " + t)], got = r.items.map(i => `${i.kind} ${i.name}`);
  if (N(got) !== N(want)) bad.push(`Controls: the row of tabs holds ${N(got)} instead of ${N(want)}`);
  TABS.forEach((t, i) => { if (r.counts[i] !== 1) bad.push(`One place: ${t} stands there ${r.counts[i]} times outside the side menu`); });
  for (const i of r.items) if (i.name.split(" ").length > 3) bad.push(`Words: a tab of ${i.name.split(" ").length} words: ${i.name}`);
  const out = r.items.filter(i => i.top < -0.5 || i.bottom > r.window + 0.5);
  if (!r.items.length || out.length) bad.push(`Minimal: outside the first window of ${r.window} px: ${N(out.map(i => `${i.name} @${Math.round(i.top)}`))}`);
  return bad;
}

for (const width of [390, 1280] as const) describe(`${width}px`, () => {
  for (const name of PAGES) {
    it(`T286.1 row 1 ${name} ${width}: no bar, the row of tabs first, the head right under it [S0:FRAME-BAR-ABOVE]`, () => on(name, width, async page => {
      none(`row 1 ${name} ${width}`, await head(page, name));
    }), T);
    it(`T286.1 row 2 ${name} ${width}: the menu button [S0:FRAME-BAR-ABOVE]`, () => on(name, width, async (page, url) => {
      const bad = await place(page);
      bad.push(...await presses(page, name, url));
      none(`row 2 ${name} ${width}`, bad);
    }), T);
    // Layout, One place, Words, Controls, Look, Minimal, Phone and computer of what this batch changes: the top of the page and the row of tabs.
    it(`T286.1 Design ${name} ${width}: the row of tabs and the menu button`, () => on(name, width, async page => {
      const bad = [...(await head(page, name)).map(s => "Layout: " + s), ...(await place(page)).map(s => "Layout, One place, Phone and computer: " + s)];
      await shot(page, name);
      const f = await frame(page);
      if (!f.why) bad.push(...await design(page)); // design() waits for nothing more: frame() has settled, so the letters are there
      if (width === 390) bad.push(...await sides(page));
      none(`Design ${name} ${width}`, bad);
    }), T);
  }
});

/** Back to the top and the planted change drawn, without marking the row anew. */
async function frameless(page: Page) {
  await toTop(page.getByRole("link", { name: "Product offers", exact: true }).filter({ visible: true }).first());
}
/** The planted fault must bring a finding that was not there before. */
function seen(missed: string[], what: string, rule: string, old: string[], now: string[]) {
  const red = now.filter(s => !old.includes(s))[0];
  console.log(`T286 | planted | ${what} | ${red ? "red: " + red : "NOT NOTICED"}`);
  if (red) noteBreak(rule, what, red); else missed.push(what);
}
/** The menu button, where it is not in the row of tabs, is moved first into it, so that a fault stands on what the row asks for. */
const INTO_ROW = `(() => { const row = document.querySelector('[data-t286-row]'), tab = [...row.querySelectorAll('a')].find(a => a.textContent.trim() === 'Offers'), b = document.querySelector('[aria-label="Toggle navigation"]');
  if (!row.contains(b)) tab.parentElement.insertBefore(b, tab); return [tab.parentElement, b]; })()`;
for (const width of [390, 1280] as const) describe(`${width}px`, () => {
  it(`T286.1 Design planted offer-payment ${width}: each fault turns rows 1 and 2 red`, () => on("offer-payment", width, async (page, url) => {
    const missed: string[] = [];
    const anew = async () => { await page.goto(url); await ready(page, "offer-payment"); await frame(page); };
    let old = await head(page, "offer-payment");
    await page.evaluate(`(() => { const row = document.querySelector('[data-t286-row]'), bar = document.createElement('div'); bar.textContent = 'LeadGen';
      bar.style.cssText = 'display:block;height:56px;font-size:19px'; row.parentElement.insertBefore(bar, row); })()`);
    seen(missed, `offer-payment ${width}, the bar put back above the page`, "Layout", old, await head(page, "offer-payment"));
    await anew(); old = await place(page);
    if (width === 1280) {
      await page.evaluate(`(() => { const b = document.querySelector('[aria-label="Toggle navigation"]'), row = document.querySelector('[data-t286-row]'); row.prepend(b);
        for (const [k, v] of [['display', 'inline-block'], ['visibility', 'visible'], ['width', '32px'], ['height', '28px']]) b.style.setProperty(k, v, 'important'); })()`);
      seen(missed, "offer-payment 1280, the menu button shown", "Layout", old, await place(page));
    } else {
      await page.evaluate(`document.querySelector('[aria-label="Toggle navigation"]').style.setProperty('display', 'none', 'important')`);
      seen(missed, "offer-payment 390, the menu button hidden", "Layout", old, await place(page));
      await anew(); await page.evaluate(INTO_ROW); old = await place(page);
      await page.evaluate(`(() => { const [box, b] = ${INTO_ROW}; box.style.setProperty('flex-wrap', 'wrap', 'important'); b.style.setProperty('width', '120px', 'important'); })()`);
      const oneRow = (all: string[]) => all.filter(s => s.includes("don't fill one row"));
      seen(missed, "offer-payment 390, the menu button so wide that a tab falls into a second row", "Phone and computer", oneRow(old), oneRow(await place(page)));
      await anew(); await page.evaluate(INTO_ROW); old = await sides(page);
      await page.evaluate(`(() => { const [, b] = ${INTO_ROW}; b.style.setProperty('transition', 'none', 'important'); b.style.setProperty('background-color', '#ff00ff', 'important'); })()`);
      seen(missed, "offer-payment 390, the menu button on a magenta ground", "Look", old, await sides(page));
    }
    const plant = async (rule: string, what: string, put: string) => {
      await anew(); if (width === 390) await page.evaluate(INTO_ROW);
      await settle(page);
      const of = async () => (await design(page)).filter(s => s.startsWith(rule + ": "));
      const before = await of();
      await page.evaluate(put); await frameless(page);
      seen(missed, `offer-payment ${width}, ${what}`, rule, before, await of());
    };
    const TAB = (name: string) => `[...document.querySelectorAll('[data-t286-row] a')].find(a => a.textContent.trim() === '${name}')`;
    if (width === 390) {
      await plant("One place", "the row of tabs a second time under the first", `(() => { const row = document.querySelector('[data-t286-row]'), two = row.cloneNode(true); two.removeAttribute('data-t286-row'); row.after(two); })()`);
      await plant("Words", "one tab with a name far too long", `${TAB("Sections")}.textContent = 'All the sections of every funnel'`);
    }
    await plant("Controls", "an open list in place of the tab Auction", `(() => { const list = document.createElement('select'); list.size = 3; list.add(new Option('Auction')); ${TAB("Auction")}.replaceWith(list); })()`);
    await plant("Minimal", "the row of tabs 900 px further down", `(() => { const row = document.querySelector('[data-t286-row]'); row.style.setProperty('position', 'relative', 'important'); row.style.setProperty('top', '900px', 'important'); })()`);
    expect(N(missed)).toBe("[]");
  }), T);
});

// ---- row 3
const opener = (page: Page, name: string) => byName(page, name, "button, summary, [role=button]");
/** The words drawn now; a list that opens brings new ones. */
const drawnWords = (page: Page) => page.evaluate(`(() => { const out = [], w = document.createTreeWalker(document.body, 4);
  for (let n; (n = w.nextNode());) { const e = n.parentElement; if (!n.data.trim() || /^(SCRIPT|STYLE|OPTION)$/.test(e.tagName) || !e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
    const r = e.getBoundingClientRect(); if (r.width > 1 && r.height > 1 && r.right > 0 && r.left < innerWidth) out.push(n.data.trim()); } return out; })()`) as Promise<string[]>;
async function press(page: Page, x: { x: number; y: number; width: number; height: number }) { await page.mouse.click(x.x + x.width / 2, x.y + x.height / 2); await settle(page); await page.waitForTimeout(300); await settle(page); }
const added = (now: string[], old: string[]) => { const left = [...old]; return now.filter(t => { const i = left.indexOf(t); if (i < 0) return true; left.splice(i, 1); return false; }); };
/** Moves the open list 60 px down: the planted fault of row 3. */
const LOWER = (words: string[]) => `(() => { const want = ${N(words)}; const e = [...document.querySelectorAll('body *')].filter(e => e.checkVisibility() && [...e.childNodes].some(n => n.nodeType === 3 && want.includes(n.data.trim())));
  for (let m of e) { while (m && getComputedStyle(m).position !== 'fixed' && getComputedStyle(m).position !== 'absolute') m = m.parentElement; if (!m) continue;
    m.style.setProperty('top', (parseFloat(getComputedStyle(m).top) + 60) + 'px', 'important'); return m.className; } return null; })()`;

describe("390px", () => {
  it("T286.1 row 3 offers-list 390: an opened list leaves its button whole; a second press closes [S0]", () => on("offers-list", 390, async page => {
    const bad: string[] = [], missed: string[] = [];
    for (const name of ["All modes", "All statuses"]) {
      const button = await opener(page, name);
      await toTop(button);
      const box = (await button.boundingBox())!, closed = await drawnWords(page);
      await press(page, box);
      const list = added(await drawnWords(page), closed);
      if (!list.length) { bad.push(`the press on ${name} opened no list`); continue; }
      const whole = await notWhole(button);
      if (whole) bad.push(`with its list open, ${name} is not whole in sight: ${whole}`);
      if (name === "All modes") {
        await shot(page, "offers-list-menu");
        const moved = await page.evaluate(LOWER(list));
        await settle(page);
        const after = await notWhole(button);
        seen(missed, `offers-list 390, the menus 60 px lower (${moved})`, "Phone and computer", [whole], [after]);
        await page.goto(page.url()); await ready(page, "offers-list");
        const again = await opener(page, name); await toTop(again);
        const at = (await again.boundingBox())!;
        await press(page, at); await press(page, at);
        const left = added(await drawnWords(page), closed);
        if (left.length) bad.push(`the second press on ${name} left the list open: ${N(left)}`);
      }
    }
    expect({ bad, missed }).toEqual({ bad: [], missed: [] });
  }), T);
});
