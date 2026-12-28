// T217: the Event plan in two windows, and its bars. The stored draft Spring (Start, Red, Blue) of every trial, the reading of the
// refusal at the pressed button and of a bar of choices. Written from the page of the task alone; the ways through the screen are those of T140, T142 and T216.
import type { Locator, Page } from "playwright";
import type { ConnectorsArea } from "../../src/public/leadgen/dynamic/l11/shared/model";
import { API, EDITOR, openStage, type Tab } from "./t39-stage";
import { openPlace } from "./quote-tabs";
import { bounds, check, dots, event, frame, grid, nameBox, plan, save, settings, shown, words } from "./t216";
import { appeared, button, news, read as readPage, same, shoot, showGrid, standing, store, there, visible, type Shot, type Which, type World } from "./dyn-t142-page";
import { noteBreak, type Finding } from "./cms-design";

export { bounds, button, check, dots, event, frame, grid, nameBox, plan, readPage, same, save, settings, shoot, showGrid, shown, standing, there, words, type Shot, type Which };
export const OTHER = "Changed in another window. Copy your change, reload, then save again.";
export const BOTH: Which[] = ["Save", "Save settings"];
export const receiptOf = (which: Which) => which === "Save" ? "Saved" : "Saved.";
const LIST = EDITOR + "/admin/leadgen/quotes";
const nothing: Shot = async () => {};
export interface Put { match: string | undefined; /** The ETag a GET gives right before it. */ now: string; status: number; body: string }
/** An answer that is lost on the way: the head and one byte arrive, then nothing. "after" = the server had stored it, "before" = it never got it. */
export type Lost = "after" | "before";
/** One answer of the browser's fetch that breaks off after its first byte (the way of helpers/t216). */
const CUT = `{ const real = window.fetch; window.fetch = async (...args) => { const r = await real(...args); if (!r.headers.has("x-t217-cut")) return r;
  const bytes = new Uint8Array(await r.arrayBuffer()); let sent = false;
  return new Response(new ReadableStream({ pull(c) { if (sent) c.error(new TypeError("network error")); else { sent = true; c.enqueue(bytes); } } }, { highWaterMark: 0 }), { status: r.status, headers: r.headers }); }; }`;
export interface Win { p: Tab; puts: Put[]; answers: never[]; /** The next write loses its answer. */ lose?: Lost; lost: string[]; /** A fault of the network put in on purpose: the If-Match that goes out instead. */ forge?: (match: string | undefined, now: string) => string | undefined }

async function settled(p: Page) { await p.evaluate("document.fonts.ready"); await frame(p); }
export const cellOf = (p: Page) => button(p, /^\s*Save cell\s*$/).locator('xpath=ancestor::*[.//input[@name="event"] or .//input[@aria-label="Event name"]][1]');
async function choose(cell: Locator, name: RegExp) {
  const bar = button(cell, name), list = visible(cell, "select").filter({ has: cell.page().locator("option").filter({ hasText: name }) });
  await there("Choice " + name, bar.or(list));
  if (await bar.count()) return bar.first().click();
  await list.first().selectOption({ index: await list.first().locator("option").filter({ hasText: name }).evaluate((e: any) => e.index) });
}
/** Presses the event, types its name, Save cell: the change stands in the page alone. */
export async function rename(p: Page, old: string, name: string) {
  await (await there("Event " + old, event(p, old))).click();
  await (await there("Event name", nameBox(p))).fill(name);
  await button(cellOf(p), /^\s*Save cell\s*$/).click();
  await nameBox(p).waitFor({ state: "hidden" });
  await there("Event " + name, event(p, name));
  await frame(p);
}
/** Saves below and waits for its "Saved": the set-up's own way. */
async function good(p: Page) {
  const [res] = await Promise.all([p.waitForResponse(r => r.request().method() === "PUT" && /\/connectors$/.test(new URL(r.url()).pathname)), save(p).click()]);
  check(res.ok(), "The set-up's Save was refused", res.status());
  await there("Saved below", shown(p, "[data-l11-status]").filter({ hasText: /^\s*Saved\.?\s*$/i }));
  await frame(p);
}
export async function connections(p: Page) {
  const tab = shown(p, '[data-insp-screen="scr-event-plan"]');
  for (let n = 0; n < 5 && !await tab.count(); n++) { await openPlace(p, "dyn-connectors"); await tab.waitFor({ timeout: 800 }).catch(() => {}); }
  if (!await shown(p, "[data-l11-add]").count()) await button(p, /^\s*(Funnel )?connections\s*$/i).first().click();
  await there("+ Connection", shown(p, "[data-l11-add]"));
  await settled(p);
}
async function addConnection(p: Page, kind: string, name: string, picture: string, shot: Shot) {
  await shown(p, "[data-l11-add]").click();
  const entry = await there(kind + " to add", button(shown(p, "[data-l11-picker]"), new RegExp("^\\s*" + kind + "\\s*$")));
  await settled(p);
  await shot("connections-add", p, "[data-l11-picker]");
  await entry.click();
  const box = shown(p, "[data-l11-editor]");
  await (await there("Name of the connection", shown(box, "input[name=name]"))).fill(name);
  if (kind === "Google Ads") await shown(box, "input[name=tag_id]").fill("AW-123456");
  await settled(p);
  await shot(picture, p, "[data-l11-editor]");
  await button(box, /^\s*Done\s*$/).click();
  await box.waitFor({ state: "hidden" });
  await good(p);
}
async function addEvent(p: Page, name: string) {
  const pine = name === "Start", table = grid(p);
  const row = shown(table, "tbody tr").filter({ has: words(p, pine ? /^Funnel started$/i : /^Purchase$/i) });
  const heads = await shown(table, "thead th").allInnerTexts(), col = heads.findIndex(t => t.toLowerCase().includes(pine ? "pine" : "shop"));
  check(col > 0 && await row.count() === 1, "The crossing for " + name + " isn't there", { heads, table: await table.innerText() });
  await button(shown(row, ":scope > :is(td,th)").nth(col), /^\s*\+\s*$/).click();
  await (await there("Event name", nameBox(p))).fill(name);
  const cell = cellOf(p);
  if (pine) await choose(cell, /^\s*Event\s*$/i);
  else {
    await button(cell, /^\s*\+?\s*Add field\s*$/i).click();
    await choose(cell, /^\s*transaction[ _]id\s*$/i);
    const more = shown(cell, "details:not([open]) > summary").filter({ hasNotText: /^Only when/i });
    if (!await shown(cell, "select[name=source_kind],button").filter({ hasText: /Fixed value/i }).count()) for (let i = 0; i < 6 && await more.count(); i++) await more.first().click();
    await choose(cell, /^\s*Fixed value\s*$/i);
    await shown(cell, "input[name=fixed]").or(cell.getByRole("textbox", { name: /^Fixed value$/i })).filter({ visible: true }).first().fill("Order1");
  }
  await button(cell, /^\s*Save cell\s*$/).click();
  await event(p, name).waitFor();
  await good(p);
}

/** The stored draft Spring with Start, Red and Blue, fresh; `shot` sees every screen on the way. */
export async function spring(width: number, shot: Shot = nothing) {
  const stage = await openStage({ runtimeAssets: true, seedOffers: false, usVisitor: true, ordinaryBrowser: true, hasTouch: width === 390 });
  try {
    const section = (name: string) => stage.section(name, [
      { type: "QuestionHeadline", question_id: "title", props: { text: name } },
      { type: "TextBlock", question_id: "line", props: { role: "body", text: name + " text" } },
      { type: "ContinueButton", question_id: "go", props: { label: "Continue" } },
    ], { vertical: "life" });
    const welcome = await section("Welcome"), details = await section("Details");
    const quote = await stage.send("POST", "/quotes", { quote_name: "Spring", activity: "quote_funnel", verticals: ["life"], status: "draft" });
    const id = String(quote.public_id), shared = "/quotes/" + id + "/shared-page", path = API + "/dyn/l11/quotes/" + id + "/connectors", edit = "/quotes/" + id + "/edit";
    if (!(await stage.send("GET", shared)).shared_page) await stage.send("POST", shared, {});
    await stage.send("PUT", shared, { slots: [{ kind: "fixed", section_id: welcome }] });
    await stage.pages(quote.funnels[0].variants[0].public_id, [details]);
    /** What a GET of the connectors address gives: the version and what is stored. */
    const stored = async () => {
      const r = await stage.ask(path, { method: "GET" }), tag = r.headers.get("etag");
      check(r.ok && tag, "The GET of the connectors needs an ETag", [r.status, tag]);
      const area = await r.json() as ConnectorsArea;
      return { tag, connectors: area.connectors, plan: area.plan, events: area.plan.flatMap(r => r.cells.map(c => c.event)) };
    };
    /** One window: the list of funnels, then Spring opened from it. Every PUT of the connectors is written down. */
    async function window(): Promise<Win> {
      const p = await stage.open(width, width === 390 ? 844 : 900), w: Win = { p, puts: [], answers: [], lost: [] };
      await p.addInitScript(CUT);
      p.setDefaultTimeout(6000);
      await p.route(u => u.pathname.startsWith(API + "/dyn/l11/") || /\/dyn\/[^/]+\/quotes\/[^/]+\/connectors\//.test(u.pathname), async route => {
        const r = route.request(), url = new URL(r.url()), own = url.pathname === path && r.method() === "PUT";
        const lose = r.method() !== "GET" && !/vault|preview|check/.test(url.pathname) ? w.lose : undefined;
        if (!own && !lose) return route.fallback();
        const headers = await r.allHeaders(), body = r.postData() ?? "", now = (await stored()).tag;
        if (own && w.forge) { const match = w.forge(headers["if-match"], now); if (match === undefined) delete headers["if-match"]; else headers["if-match"] = match; }
        const put: Put = { match: headers["if-match"], now, status: 0, body };
        if (own) w.puts.push(put);
        if (lose) { w.lose = undefined; w.lost.push(`${r.method()} ${url.pathname} If-Match ${put.match ?? "none"}`); }
        if (lose === "before") return route.fulfill({ status: 200, headers: { "content-type": "application/json", "content-length": "200", "x-t217-cut": "yes" }, body: "{" }).catch(() => {});
        const res = await stage.ask(url.pathname + url.search, { method: r.method(), headers, body }), text = await res.text();
        put.status = res.status;
        if (lose) {
          w.lost.push(w.lost.pop() + ` answered ${res.status} ${res.ok ? "" : text.slice(0, 300)}`); // a refusal shows in the set-up's own check
          return route.fulfill({ status: 200, headers: { ...Object.fromEntries(res.headers), "content-length": String(Math.max(2, Buffer.byteLength(text))), "x-t217-cut": "yes" }, body: text.slice(0, 1) || "{" }).catch(() => {});
        }
        await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: text }).catch(() => {});
      });
      return w;
    }
    async function fromList(p: Page, look: Shot = nothing) {
      if (p.url() !== LIST) await p.goto(LIST);
      const link = await there("Spring in the list", shown(p, `a[href*="${edit}"]`));
      await settled(p);
      await look("funnel-list", p, "body");
      await Promise.all([p.waitForURL(u => u.pathname.endsWith(edit), { waitUntil: "load" }), link.click()]);
      await there("The tabs of the funnel editor", shown(p, ".lg-qgroups > [role=tab]"));
      await settled(p);
    }
    const here = await window(), { p } = here;
    await fromList(p, shot);
    await shot("screens-funnel", p, "body");
    await connections(p);
    await addConnection(p, "Amplitude", "Pine", "data-amplitude", shot);
    await addConnection(p, "Google Ads", "Shop", "data-ads", shot);
    await showGrid(p);
    for (const name of ["Start", "Red", "Blue"]) await addEvent(p, name);
    const first = await stored();
    same("The set-up must store Start, Red and Blue", [...first.events].sort(), ["Blue", "Red", "Start"]);
    /** Opened from the list, the Event plan stands there, nothing sent yet. */
    async function openPlan(w: Win) {
      await fromList(w.p);
      await showGrid(w.p);
      await there("Event Start", event(w.p, "Start"));
      w.puts.length = 0; w.p.asked.length = 0;
    }
    await p.goto(LIST);
    await openPlan(here);
    return { stage, here, p, width, first, stored,
      async second() { const w = await window(); await openPlan(w); return w; },
      async close() { await stage.close(); check(!stage.partner.length, "A partner was asked", stage.partner.map(l => l.split(" ")[0])); } };
  } catch (error) { await stage.close(); throw error; }
}
export type Spring = Awaited<ReturnType<typeof spring>>;
export async function inSpring(width: number, body: (s: Spring) => Promise<void>) {
  const s = await spring(width);
  try { await body(s); } finally { await s.close(); }
}

/* ---------- a press, and what the page says after it ---------- */

export type Reading = Awaited<ReturnType<typeof readPage>>;
/** Presses this Save once; ends when its PUT is answered and the page is at rest. `line` is what is waited for (at most 4 s). */
export const press = (w: Win, which: Which, line: string) => store(w as unknown as World, which, undefined, line);
/** What the page and every scrolling box around the two Saves stand scrolled by: [] = nothing. */
export async function scrolled(p: Page): Promise<unknown[]> {
  const boxes: unknown[] = [];
  for (const at of [save(p), settings(p)]) boxes.push(...await at.evaluateAll(es => es.flatMap((e: any) => {
    const out = []; for (let x = e.parentElement; x; x = x.parentElement) if (x.scrollTop || x.scrollLeft) out.push(x.tagName + "." + x.className + " " + x.scrollLeft + "," + x.scrollTop); return out; })));
  const at = await p.evaluate("[scrollX, scrollY]") as number[];
  return at.some(Boolean) ? [at, ...boxes] : boxes;
}
const savedWords = (all: readonly string[]) => all.filter(t => /\bsaved\b/i.test(t.replace(/\b(not saved|unsaved changes)\b/gi, "")));
/** After a refusal: OTHER once in the whole page, at the pressed button, alone; it and both Saves whole in the window; the change and the dot stay. */
export async function refused(p: Page, which: Which, before: Reading, kept = "Rose"): Promise<Finding[]> {
  const out: Finding[] = [], say = (rule: string, why: string, seen: unknown) => out.push({ rule, says: why + " " + JSON.stringify(seen) }), phone = p.viewportSize()!.width < 900;
  const r = await readPage(p, which, OTHER);
  const said = news(before.texts, r.texts).filter(t => !/^Unsaved changes\.?$/.test(t) && t !== which && t !== "Save");
  if (JSON.stringify(said) !== JSON.stringify([OTHER])) say("Words", "the page must say one new thing, the line, and says", said);
  if (r.saved.length) say("Words", '"Saved" stands on the page', r.saved);
  if (r.texts.filter(t => t.includes(OTHER)).length !== 1 || r.lines.length !== 1) say("One place", "the line must stand once in the whole page", r.lines.map(l => [l.where, l.drawn, l.box]));
  const scroll = await scrolled(p);
  if (scroll.length) say("Phone and computer", "the page stands scrolled", scroll);
  for (const [name, at] of [["Save", save(p)], ["Save settings", settings(p)]] as const) {
    const seen = await bounds(at);
    if (!seen.length && name === "Save settings" && !await grid(p).count()) continue; // Funnel connections has the one Save
    if (seen.length !== 1 || !seen[0]!.whole) say("Phone and computer", name + " isn't whole in the window", seen.map(b => [b.x, b.y, b.right, b.bottom, b.blocked]));
  }
  if (await dots(p).count() !== 1) say("Controls", "the orange dot must show", await dots(p).count());
  if (kept && await grid(p).count() && await event(p, kept).count() !== 1) say("Controls", kept + " must stand in the table", await grid(p).innerText());
  const l = r.lines.find(x => x.drawn && x.nearest === "pressed") ?? r.lines.find(x => x.drawn);
  if (!l || !r.save) { say("Minimal", "no line at " + which, { lines: r.lines.length, save: r.save }); return out; }
  const s = r.save, at = { line: l.box, save: s, dx: l.dx, dy: l.dy, rows: l.rows }, clear = (n: number) => n >= 2.99 && n <= 16.01;
  const beside = l.dy === 0 && clear(l.dx) && (phone || l.box.r <= s.l), below = l.box.t >= s.b && clear(l.dy) && l.dx <= 16.01, above = phone && l.box.b <= s.t && clear(l.dy) && l.dx <= 16.01;
  if (!beside && !below && !above || l.nearest !== "pressed") say("Minimal", "the line must stand 3 to 16 px " + (phone ? "beside, above or below " : "left of or below ") + which, { ...at, nearest: l.nearest });
  if (!l.inWindow || l.coveredBy.length) say("Phone and computer", "the line isn't whole in the window", { ...at, coveredBy: l.coveredBy });
  if (l.rows > (phone ? 2 : 1)) say("Phone and computer", "the line has too many rows", at);
  if (l.near.length) say("Phone and computer", "less than 3 px from the line stand", { near: l.near, ...at });
  if (l.colour !== "rgb(192, 57, 43)" || Math.abs(parseFloat(l.size) - 11.5) > 0.05 || l.weight !== "600" || !/^["']?Inter\b/.test(l.family)) say("Look", "the line must be Inter #C0392B 11.5px/600", [l.family, l.colour, l.size, l.weight]);
  if (l.ground.some(g => !/^rgba\(\d+, \d+, \d+, 0\)$|^rgb\(255, 255, 255\)$/.test(g))) say("Look", "the line must have no ground", l.ground);
  return out;
}
/** After a good Save: its word at the pressed button (an older one at the other button is an order of its own), OTHER nowhere, not for a moment either. */
export async function receipt(p: Page, which: Which): Promise<string[]> {
  const word = receiptOf(which), r = await readPage(p, which, word), out: string[] = [], l = r.lines.find(x => x.drawn);
  if (!l || !l.inWindow || l.coveredBy.length || l.dy > 16.01) out.push(`"${word}" must stand whole at ${which}: ` + JSON.stringify({ lines: r.lines, save: r.save }));
  const said = [...r.texts, ...r.spoken, ...await appeared(p)].filter(t => t.includes(OTHER));
  if (said.length) out.push("the line of another window stood there: " + JSON.stringify(said));
  if (await dots(p).count()) out.push("the orange dot still shows");
  return out;
}
export const flashed = async (p: Page) => savedWords(await appeared(p));
/** The events a person sees in the table, of all the names this batch uses. */
export async function table(p: Page): Promise<string[]> {
  const out: string[] = [];
  for (const name of ["Start", "Begin", "Next", "Red", "Rose", "Blue"]) for (let n = await event(p, name).count(); n > 0; n--) out.push(name);
  return out;
}
/** The same names in the same order, so that two lists can be compared. */
export const inOrder = (events: readonly string[]) => ["Start", "Begin", "Next", "Red", "Rose", "Blue"].flatMap(n => events.filter(e => e === n)).concat(events.filter(e => !/^(Start|Begin|Next|Red|Rose|Blue)$/.test(e)));

export const ENDING = "@mail.test";
/** Pine opened under Funnel connections, its Test email endings typed and saved with the field's own Save, whose answer is lost; then Done. */
export async function fieldSave(w: Win, lose: Lost): Promise<void> {
  const { p } = w;
  await connections(p);
  await (await there("Pine in the list", shown(p, "[data-l11-edit]").filter({ has: words(p, "Pine") }))).click();
  const card = await there("Pine open", shown(p, "[data-l11-editor]"));
  const box = card.getByRole("textbox", { name: /ending/i }).or(card.getByLabel(/ending/i)).filter({ visible: true });
  const folds = shown(card, "details:not([open]) > summary, [aria-expanded=false]:not(select, input)");
  for (const name of [/^\s*Test\b/i, /./]) for (let i = 0; i < 6 && !await box.count() && await folds.filter({ hasText: name }).count(); i++) { await folds.filter({ hasText: name }).first().click(); await settled(p); }
  await (await there("Test email endings", box)).fill(ENDING);
  // Its own Save: the one Save in the nearest box around the field, never the connection's (that one stands with Cancel).
  const found = await box.first().evaluate((e: any) => {
    for (let x = e.parentElement; x; x = x.parentElement) {
      const all = [...x.querySelectorAll("button")].filter((b: any) => b.checkVisibility()), own = all.filter((b: any) => /^\s*Save\s*$/.test(b.innerText));
      if (own.length) { if (own.length > 1 || all.some((b: any) => /^\s*Cancel\s*$/.test(b.innerText))) return false; own[0].setAttribute("data-t217-own", ""); return true; }
    }
    return false;
  });
  check(found, "Test email endings has no Save of its own; the page reads", await standing(p));
  w.lose = lose;
  await p.locator("[data-t217-own]").click();
  for (let i = 0; i < 80 && !w.lost.length; i++) await p.waitForTimeout(100);
  check(w.lost.length === 1, "The field's own Save sent nothing; the page reads", await standing(p));
  let old = "", same = 0; // at rest: the page has made of it what it makes of it
  for (let i = 0; i < 80 && same < 8; i++) { const now = await standing(p); same = now === old && !/\b(Saving|Loading)\b/.test(now) ? same + 1 : 0; old = now; await p.waitForTimeout(100); }
  await shoot(p, "row3-field-lost-" + lose);
  const done = button(card, /^\s*Done\s*$/);
  if (await card.count()) await (await done.count() ? done : button(card, /^\s*Cancel\s*$/)).first().click();
  await shown(p, "[data-l11-editor]").waitFor({ state: "hidden" });
}

/* ---------- a bar of choices ---------- */

export interface Choice { text: string; ink: string; ground: string; size: string; weight: string; font: string; pressed: boolean; off: boolean; box: number[] }
/** The bar that holds this choice, as it is painted with the pointer away from it; [] = no such bar. */
export async function bar(area: Page | Locator, choice: RegExp): Promise<Choice[]> {
  const p = "goto" in area ? area : area.page(), one = button(area, choice);
  if (!await one.count()) return [];
  await p.mouse.move(2, 2);
  await frame(p);
  return one.first().evaluate((e: any) => {
    const w = globalThis as any, d = w.document;
    for (const a of d.getAnimations()) if (a instanceof w.CSSTransition) a.finish();
    const all = (x: any) => [...x.querySelectorAll("button, [role=radio], [role=button]")].filter((b: any) => b.checkVisibility() && b.getBoundingClientRect().width > 1);
    let group = e.parentElement; while (group.parentElement && all(group).length < 2) group = group.parentElement;
    return all(group).map((b: any) => {
      let leaf = b; while (![...leaf.childNodes].some((n: any) => n.nodeType === 3 && n.data.trim()) && leaf.firstElementChild) leaf = leaf.firstElementChild;
      let under = leaf; while (under.parentElement && /, 0\)$|^transparent$/.test(w.getComputedStyle(under).backgroundColor)) under = under.parentElement;
      const s = w.getComputedStyle(leaf), r = b.getBoundingClientRect();
      return { text: b.innerText.trim(), ink: s.color, ground: w.getComputedStyle(under).backgroundColor, size: s.fontSize, weight: s.fontWeight, font: s.fontFamily.split(",")[0],
        pressed: b.getAttribute("aria-pressed") === "true" || b.getAttribute("aria-checked") === "true", off: b.disabled === true, box: [r.left, r.top, r.width, r.height].map(n => Math.round(n * 10) / 10) };
    });
  });
}
const NAVY = "rgb(27, 58, 92)", WHITE = "rgb(255, 255, 255)", MUTED = "rgb(107, 116, 134)";
/** The choice a person takes for the picked one: marked as pressed, else the one on navy. */
export const pickedOf = (all: readonly Choice[]) => (all.find(c => c.pressed) ?? all.find(c => c.ground === NAVY))?.text ?? null;
/** Picked white on navy, all others muted on white, 10.5 px 600 in Inter. */
export function barFaults(name: string, all: readonly Choice[], picked: string | null): string[] {
  if (all.length < 2) return [`${name} is no bar: ${JSON.stringify(all)}`];
  const out: string[] = [], state = pickedOf(all);
  if (state !== picked) out.push(`${name}: picked is ${state}, not ${picked}`);
  for (const c of all) {
    const want = c.text === picked ? [WHITE, NAVY] : [MUTED, WHITE];
    if (c.ink !== want[0] || c.ground !== want[1]) out.push(`${name}, ${c.text}: ${c.ink} on ${c.ground}, not ${want.join(" on ")}`);
    if (c.size !== "10.5px" || c.weight !== "600" || !/^["']?Inter["']?$/.test(c.font)) out.push(`${name}, ${c.text}: ${c.font} ${c.size}/${c.weight}, not Inter 10.5px/600`);
  }
  return out;
}
/** The choices keep their places. */
export function moved(name: string, before: readonly Choice[], after: readonly Choice[]): string[] {
  const at = (all: readonly Choice[]) => JSON.stringify(all.map(c => [c.text, ...c.box]));
  const far = before.length !== after.length || before.some((c, i) => c.text !== after[i]!.text || c.box.some((n, k) => Math.abs(n - after[i]!.box[k]!) > 0.5));
  return far ? [`${name}: the choices moved from ${at(before)} to ${at(after)}`] : [];
}
/** Presses a choice and waits until the bar shows it as picked (at most 4 s); then the bar as it stands. */
export async function pick(area: Page | Locator, choice: RegExp): Promise<Choice[]> {
  await (await there("Choice " + choice, button(area, choice))).click();
  let all = await bar(area, choice);
  for (let i = 0; i < 40 && !choice.test(pickedOf(all) ?? ""); i++) { await frame("goto" in area ? area : area.page()); await new Promise(r => setTimeout(r, 100)); all = await bar(area, choice); }
  return all;
}
/** Start open with one new field. */
export async function openStart(p: Page): Promise<Locator> {
  await (await there("Event Start", event(p, "Start"))).click();
  const cell = await there("The open event", cellOf(p));
  await (await there("+ Add field", button(cell, /^\s*\+?\s*Add field\s*$/i))).click();
  await there("The field's name", shown(cell, "[name=field_name]").or(cell.getByRole("textbox", { name: /^Field$/i })).filter({ visible: true }));
  await settled(p);
  return cell;
}

/* ---------- faults put in on purpose ---------- */

export type Plant = { rule: string; what: string; at: Locator; css?: Record<string, string>; after?: string; text?: string; scroll?: number };
/** Puts each fault into the page as it stands and asks the same measurement again: it must say something new under that rule. Gives back what went unnoticed. */
export async function prove(p: Page, key: string, plants: Plant[], measure: () => Promise<Finding[]>): Promise<Finding[]> {
  const missed: Finding[] = [], old = (await measure()).map(f => f.rule + f.says);
  for (const plant of plants) {
    let red: Finding | undefined;
    for (let i = 0; i < 3 && !red; i++) {
      const e = await plant.at.first().elementHandle({ timeout: 3000 }).catch(() => null);
      if (!e) break;
      const was = await e.evaluate((x: any) => ({ style: x.getAttribute("style"), html: x.innerHTML })), { css, after, text, scroll } = plant;
      await e.evaluate((x: any, o: any) => {
        x.style.setProperty("transition", "none", "important");
        for (const [name, value] of Object.entries(o.css ?? {})) x.style.setProperty(name, value, "important");
        if (o.after) x.insertAdjacentHTML("afterend", o.after);
        if (o.text !== undefined) x.textContent = o.text;
        if (o.scroll) { // the page itself has nothing to scroll: it gets it, and where the window still stands the button's own box is scrolled
          const w = globalThis as any, d = x.ownerDocument, tall = '<div data-t217-fault style="position:absolute;top:0;left:0;width:1px;height:4000px"></div>';
          for (const e of [d.documentElement, d.body]) { e.setAttribute("data-t217-style", e.getAttribute("style") ?? ""); for (const [n, v] of [["overflow", "visible"], ["height", "auto"], ["max-height", "none"]]) e.style.setProperty(n, v, "important"); }
          d.body.insertAdjacentHTML("beforeend", tall); w.scrollTo(0, o.scroll);
          if (!w.scrollY) { const box = x.parentElement; box.setAttribute("data-t217-style", box.getAttribute("style") ?? ""); for (const [n, v] of [["overflow", "auto"], ["position", "relative"]]) box.style.setProperty(n, v, "important"); box.insertAdjacentHTML("beforeend", tall); box.style.setProperty("height", "20px", "important"); box.scrollTop = o.scroll; }
        }
      }, { css, after, text, scroll });
      await frame(p);
      red = (await measure()).find(f => f.rule === plant.rule && !old.includes(f.rule + f.says));
      await e.evaluate((x: any, o: any) => {
        const d = x.ownerDocument; d.querySelectorAll("[data-t217-fault]").forEach((n: any) => n.remove());
        if (o.scroll) {
          (globalThis as any).scrollTo(0, 0);
          d.querySelectorAll("[data-t217-style]").forEach((n: any) => { n.scrollTop = 0; const old = n.getAttribute("data-t217-style"); n.removeAttribute("data-t217-style"); if (old) n.setAttribute("style", old); else n.removeAttribute("style"); });
        }
        if (o.changed) x.innerHTML = o.html;
        if (o.style === null) x.removeAttribute("style"); else x.setAttribute("style", o.style);
      }, { ...was, scroll, changed: text !== undefined });
      await frame(p);
    }
    if (red) noteBreak(plant.rule, `${key}: ${plant.what}`, red.says.slice(0, 600)); else missed.push({ rule: plant.rule, says: `${key} didn't notice: ${plant.what}` });
  }
  return missed;
}
/** The faults for a refusal that stands at this Save. */
export const linePlants = (p: Page, which: Which): Plant[] => {
  const line = words(p, OTHER), pressed = which === "Save" ? save(p) : settings(p), copy = `<span data-t217-fault>${OTHER}</span>`;
  return [
    { rule: "One place", what: "the line a second time in the top bar", at: shown(p, ".lg-editor-head > *"), after: copy },
    { rule: "Words", what: "Saved beside the pressed button", at: pressed, after: "<span data-t217-fault>Saved</span>" },
    { rule: "Look", what: "the line in ink", at: line, css: { color: "#1a1f36" } },
    { rule: "Look", what: "the line on #FBF1DC", at: line, css: { "background-color": "#fbf1dc" } },
    { rule: "Minimal", what: "the line 60 px away from its button", at: line, css: { display: "inline-block", translate: "-60px -60px" } },
    { rule: "Phone and computer", what: "the line over the edge of the window", at: line, css: { display: "inline-block", translate: "1000px 0" } },
    { rule: "Phone and computer", what: "Save under the edge", at: save(p), css: { translate: "0 1000px" } },
    { rule: "Phone and computer", what: "Save settings over the edge", at: settings(p), css: { translate: "1000px 0" } },
    { rule: "Phone and computer", what: "the page scrolled by 40 px", at: pressed, scroll: 40 },
    { rule: "Controls", what: "no orange dot", at: dots(p), css: { display: "none" } },
  ];
};
/** The faults for a bar: `picked` and `other` are two of its choices. */
export const barPlants = (picked: Locator, other: Locator): Plant[] => [
  { rule: "Look", what: "the picked choice in ink", at: picked, css: { color: "#1a1f36" } },
  { rule: "Look", what: "the picked choice on light blue", at: picked, css: { "background-color": "#eaf0f6" } },
  { rule: "Look", what: "another choice in link blue", at: other, css: { color: "#2a5d94" } },
  { rule: "Look", what: "another choice on grey", at: other, css: { "background-color": "#edf0f5" } },
  { rule: "Look", what: "another choice in 12 px", at: other, css: { "font-size": "12px" } },
  { rule: "Look", what: "another choice at 400", at: other, css: { "font-weight": "400" } },
];
