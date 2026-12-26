// T91.1: a copied screen keeps its settings from the moment it replaces the original. Written from the page alone
// (tasks/T91-tester.md; X132), before any product code was read. A real browser on the real section editor and the real
// visitor page. The stand-in sends every write on at once; it holds the ANSWER of the first write after which funnel A no
// longer shows the original, whichever request that is. What is stored is read from the store, by section ID.
// Readings: "loses the reply" = the answer breaks off in the middle of its body, through a real socket on this machine.
// "Logo left" = the logo's middle stands in the left third of the window (Start, with Centre, is the comparison).
import { mkdirSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { Page, Route } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { VISITOR, type Obj } from "./helpers/t02-nothing-lost";
import { API, choose, chosen, control, parts, picture, rows, settings, startKit, stores, tap, type, until, type Kit } from "./helpers/dyn-t91-hands";

const LOOK = "screen-settings/look/", FLOW = "screen-settings/flow/name-in-reports";
const ALL = { counter: 7, logo: "left", progress: "hidden", report: "Roof survey" };
const AS_BEFORE = { screen: "Roof", counter: "Step 7 of 9", logo: "left", bar: false };
const T = 240_000;
let kit: Kit, server: Server, editor = "";
let half: { status: number; headers: Array<[string, string]>; body: Buffer } | null = null;
let cuts = 0;

beforeAll(async () => {
  if (process.env.HAND_PICTURES) mkdirSync(process.env.HAND_PICTURES, { recursive: true });
  kit = await startKit();
  // Only the answer that is to break off goes through this server: half its body, then the line is dead.
  server = createServer((_, res) => {
    if (!half) { res.writeHead(599); return void res.end(); }
    cuts++;
    res.writeHead(half.status, Object.fromEntries([...half.headers.filter(([k]) => !/^(content-length|transfer-encoding)$/i.test(k)), ["content-length", String(half.body.length)]]));
    res.write(half.body.subarray(0, Math.floor(half.body.length / 2)), () => setTimeout(() => res.destroy(), 100));
  });
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
  editor = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}, 60_000);
afterAll(async () => { await kit?.close(); server?.closeAllConnections(); await new Promise(done => server ? server.close(done) : done(0)); }, 30_000);

/* ---------- the store ---------- */

interface Place { quote: string; A: Obj; B: Obj; original: string; last: number }
/** The section that stands on the funnel's second page now. */
function roofOf(funnel: Obj): string {
  const v = rows(kit, "SELECT * FROM leadgen_funnel_variants WHERE public_id = ?", funnel.variants[0].public_id)[0]!;
  const found = rows(kit, "SELECT name FROM sqlite_master WHERE type='table'").map(t => String(t.name)).filter(t => t !== "leadgen_funnel_variants").flatMap(t => {
    const names = rows(kit, `PRAGMA table_info("${t}")`).map(c => String(c.name));
    return names.includes("variant_id") && names.includes("section_id") ? rows(kit, `SELECT * FROM "${t}" WHERE variant_id = ?`, v.id) : [];
  });
  const ids = found.map(r => Number(r.section_id)), all = rows(kit, "SELECT id, public_id, headline_text FROM leadgen_sections").filter(s => ids.includes(Number(s.id)) && s.headline_text === "Roof");
  if (all.length !== 1) throw new Error("set-up: not one Roof in the funnel: " + JSON.stringify({ all, found }).slice(0, 900));
  return String(all[0]!.public_id);
}
const area = (at: Place, name: string): Obj => {
  const r = rows(kit, "SELECT s.json FROM leadgen_dyn_quote_settings s JOIN leadgen_quotes q ON q.id = s.quote_id WHERE q.public_id = ? AND s.area = ?", at.quote, name)[0];
  return r ? JSON.parse(r.json) : {};
};
/** The four settings the store holds for a section. */
function four(at: Place, section: string) {
  const screen = (area(at, "flow").screens ?? []).find((s: Obj) => s.section === section) ?? {};
  const progress = area(at, "progress"), hidden = [progress.counter?.bar_hide_on, progress.sections?.hide_on].some(list => (list ?? []).includes(section));
  return { counter: screen.counter_number ?? null, logo: screen.logo_align ?? null, progress: hidden ? "hidden" : "as the funnel", report: screen.report_name ?? null };
}
const copies = (at: Place) => rows(kit, "SELECT public_id FROM leadgen_sections WHERE id > ?", at.last).map(r => String(r.public_id));
function stored(at: Place) {
  const a = roofOf(at.A), b = roofOf(at.B);
  return { copies: copies(at).length, aShows: a === at.original ? "the original" : copies(at).includes(a) ? "the copy" : "something else", bShows: b === at.original ? "the original" : "something else", A: four(at, a), B: four(at, b) };
}
const SHOWN = { ...ALL, logo: expect.stringMatching(/^(left|not offered)$/) };
const KEPT = { copies: 1, aShows: "the copy", bShows: "the original", A: ALL, B: ALL };

/* ---------- the set-up, by hand ---------- */

let made = 0;
async function place(): Promise<{ at: Place; page: Page }> {
  const n = ++made, section = async (name: string, headline_text: string) => String((await kit.send("POST", "/sections", { section_name: `${name} ${n}`, headline_text, activity: "quote_funnel", vertical: "life",
    status: "active", continue_mode: "button", content_json: { components: parts(`A line on ${name}.`) } })).public_id);
  const original = await section("Roof", "Roof");
  const q = await kit.send("POST", "/quotes", { quote_name: `Hills ${n}`, funnel_name: `North ${n}`, activity: "quote_funnel", verticals: ["life"], status: "active" });
  const A = q.funnels[0], B = await kit.send("POST", `/quotes/${q.public_id}/funnels`, { funnel_name: `South ${n}` });
  for (const [f, w] of [[A, "A"], [B, "B"]] as const) {
    const pages = [await section(`Start ${w}`, `Start ${w}`), original, await section(`End ${w}`, `End ${w}`)];
    await kit.send("PUT", `/variants/${f.variants[0].public_id}`, { pages: pages.map((section_id, i) => ({ name: `Page ${i + 1}`, slots: [{ kind: "fixed", section_id }] })) });
    const { token } = await kit.send("GET", `/dyn/looks-move/${f.public_id}/compare`);
    await kit.send("POST", `/dyn/looks-move/${f.public_id}`, { token });
    // A Back button is where a person presses in the picture to come to Screen settings.
    await kit.send("PUT", `/funnels/${f.public_id}/frame`, { frame_config_json: { version: 1, template: "centered", section_slot: { continue_placement: "below_unit" }, back: { style: "text", position: "in_card", label: "Back", history_fallback: false } } });
  }
  kit.live({ id: q.public_id });
  kit.database.prepare("INSERT OR IGNORE INTO site_settings (site_id, key, value) VALUES ('sample', 'site_logo_url', '/media/hero.webp')").run();
  const page = await kit.open(1280, 1000, editor);
  page.setDefaultTimeout(12_000);
  // Roof first: once a funnel's header is saved, Screen settings no longer offers Logo alignment ("the Looks panel holds
  // them for this funnel (Header row)", seen on 4087f787b). What is stored is the same.
  const at: Place = { quote: String(q.public_id), A, B, original, last: 0 };
  await openRoof(page, at, original);
  await screenSettings(page, "Look");
  await type(page, LOOK + "counter-number", "7"); 
  await screenSettings(page, "Look", LOOK + "logo-alignment"); await choose(page, LOOK + "logo-alignment", "Left");
  await screenSettings(page, "Look", LOOK + "progress"); await choose(page, LOOK + "progress", "Hide on this screen");
  await screenSettings(page, "Flow"); await type(page, FLOW, "Roof survey");
  await page.locator("#lg-section-save").click();
  await page.locator("[data-insp-save-all]:visible").click();
  await expect.poll(() => JSON.stringify(four(at, original)), { timeout: 12_000, message: "set-up: the four settings of the original" }).toBe(JSON.stringify(ALL)).catch(e => { console.log("flow", JSON.stringify(area(at, "flow")), "progress", JSON.stringify(area(at, "progress"))); throw e; });
  await page.waitForTimeout(1500);
  for (const f of [A, B]) {
    await page.goto(`${editor}/admin/leadgen/quotes/${q.public_id}/edit?funnel=${f.public_id}`);
    const H = "theme-header/header/";
    await settings(page, "theme-header", "Header", H + "show-the-header"); // the others only stand there while it is on
    const on = control(page, H + "show-the-header").locator("input");
    if (!await on.isChecked()) await control(page, H + "show-the-header").locator("label, input").first().click();
    await page.waitForTimeout(1000);
    // Once the first funnel is saved, the second one hides these ("the Looks panel holds them for this funnel (Header row)"):
    // seen on 4087f787b. What the second funnel offers is set there too; its visitors are in no row.
    const row = await control(page, H + "counter-total").isVisible();
    if (f === A && !row) throw new Error("set-up: funnel A offers no Counter total");
    await choose(page, H + "alignment", "Centre");
    if (row) { await choose(page, H + "logo", "Site logo (default)"); await choose(page, H + "screen-counter-today-s-progress-counter-shown-in-the-header", "Step 5 of 52"); await type(page, H + "counter-total", "9"); }
    if (n === 1) console.log("T91.1 visitor set-up", f === A ? "A" : "B", "counter offered:", row);
    await settings(page, "theme-progress", "Style", "theme-progress/style/style");
    await choose(page, "theme-progress/style/style", "Counter + bar");
    await settings(page, "theme-progress", "Look", "theme-progress/look/show-the-label-e-g-step-2-of-5");
    const label = control(page, "theme-progress/look/show-the-label-e-g-step-2-of-5");
    if (await label.locator("input").isChecked()) await label.locator("input").click({ force: true });
    if (await label.locator("input").isChecked()) throw new Error("set-up: the label stays on");
    const sent = page.waitForResponse(r => stores(r.request().method(), new URL(r.url()).pathname));
    await tap(page, "button", /^\s*Save settings\s*$/);
    if (!(await sent.catch(async e => { await picture(page, "1-setup-stopped"); throw e; })).ok()) throw new Error("set-up: the theme was refused: " + await (await sent).text());
    await page.waitForTimeout(800);
  }
  at.last = Number(rows(kit, "SELECT MAX(id) AS n FROM leadgen_sections")[0]!.n);
  await openRoof(page, at, original);
  return { at, page };
}
async function openRoof(page: Page, at: Place, section: string) {
  await page.goto(`${editor}/admin/leadgen/sections/${section}/edit?quote_id=${at.quote}&funnel=${at.A.public_id}`);
  await ready(page);
}
async function ready(page: Page) { await page.locator("[data-outline-row=part]").first().waitFor(); await page.waitForTimeout(1500); }
async function screenSettings(page: Page, tab: "Look" | "Flow", there = tab === "Look" ? LOOK + "counter-number" : FLOW) {
  await until(page, control(page, there), async () => {
    const b = page.locator(`[data-insp-entry="screen-settings"] [data-insp-tab-btn="${tab}"]:visible`).first();
    if (await b.count()) return b.click({ timeout: 2000 });
    await page.frameLocator("#lg-studio-canvas-frame").locator("[data-lg-back]").first().click({ timeout: 2000 });
  }).catch(async e => { await picture(page, "1-setup-stopped"); throw e; });
}
/** The four settings as the editor shows them; Logo alignment isn't offered beside a saved header, then the store alone tells. */
async function shown(page: Page) {
  await screenSettings(page, "Look");
  const counter = await control(page, LOOK + "counter-number").locator("input:not([type=hidden])").first().inputValue();
  const offered = await control(page, LOOK + "logo-alignment").isVisible();
  const logo = offered && await chosen(page, LOOK + "logo-alignment", "Left"), hide = await chosen(page, LOOK + "progress", "Hide on this screen");
  await screenSettings(page, "Flow");
  return { counter: Number(counter), logo: !offered ? "not offered" : logo ? "left" : "not left", progress: hide ? "hidden" : "as the funnel", report: await control(page, FLOW).locator("input").first().inputValue() };
}

/* ---------- the copy ---------- */

interface Write { method: string; path: string; status: number }
/** Presses 'Edit a copy' and A's position; the answer of the write that replaces the original is held. */
async function copyForA(page: Page, at: Place, presses: 1 | 2 = 1) {
  const writes: Write[] = [];
  let came!: () => void, letGo!: (how: "whole" | "cut") => void, held = false;
  const arrived = new Promise<void>(r => { came = r; }), gate = new Promise<"whole" | "cut">(r => { letGo = r; });
  await page.route("**/*", async (route: Route) => {
    const r = route.request(), u = new URL(r.url());
    if (!u.pathname.startsWith(API) || !stores(r.method(), u.pathname)) return route.fallback();
    const w: Write = { method: r.method(), path: u.pathname.slice(API.length), status: 0 };
    writes.push(w);
    const res = await kit.ask(u.pathname + u.search, { method: r.method(), headers: r.headers(), body: r.postData() });
    const body = Buffer.from(await res.arrayBuffer()); w.status = res.status;
    if (!held && roofOf(at.A) !== at.original) {
      held = true; came();
      if (await gate === "cut") { half = { status: res.status, headers: [...res.headers], body }; return route.continue().catch(() => {}); }
    }
    await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body }).catch(() => {});
  });
  const a = page.locator("[data-insp-copy-variants] button").filter({ hasText: `North ${made}` }).first();
  await until(page, a, () => tap(page, "[data-insp-edit-copy]"));
  await a.scrollIntoViewIfNeeded(); await page.waitForTimeout(300);
  await page.evaluate(() => { const g = globalThis as any; g.__presses = []; g.addEventListener("pointerdown", (e: any) => g.__presses.push(e.timeStamp), true); });
  const box = (await a.boundingBox())!, x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.click(x, y);
  if (presses === 2) await page.mouse.click(x, y);
  const times = await page.evaluate(() => (globalThis as any).__presses as number[]);
  let clock!: ReturnType<typeof setTimeout>;
  await Promise.race([arrived, new Promise((_, no) => { clock = setTimeout(() => no(new Error("no write put a copy into A; writes: " + JSON.stringify(writes))), 20_000); })]).finally(() => clearTimeout(clock));
  return { writes, letGo, gap: times.length === 2 ? times[1]! - times[0]! : null };
}

/* ---------- a visitor ---------- */

/** A new private window: Start, Continue, and what stands on Roof. */
async function visit(name: string, width = 390) {
  const page = await kit.open(width, 800);
  try {
    await page.goto(VISITOR + "/lg");
    const see = () => page.evaluate(() => {
      const D = (globalThis as any).document, on = [...D.querySelectorAll("body *")].filter((e: any) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getClientRects().length);
      const own = (e: any): string => [...e.childNodes].filter((n: any) => n.nodeType === 3).map((n: any) => n.data).join(" ").trim();
      const img: any = on.find((e: any) => e.tagName === "IMG" && /hero/.test(e.currentSrc || e.src)), b = img?.getBoundingClientRect(), mid = b ? (b.left + b.width / 2) / (globalThis as any).innerWidth : -1;
      const bars = on.filter((e: any) => !e.textContent.trim() && /progress/i.test(`${e.getAttribute("role")} ${e.className} ${e.getAttributeNames().join(" ")}`) && e.getBoundingClientRect().height > 0 && e.getBoundingClientRect().width > 20);
      return { screen: on.map(own).find((t: string) => /^(Start|End) [AB]$|^Roof$/.test(t)) ?? "", counter: (D.body.innerText.match(/Step\s+\d+\s+of\s+\d+/i) ?? [""])[0].replace(/\s+/g, " "),
        logo: mid < 0 ? "none" : mid < 1 / 3 ? "left" : mid > 2 / 3 ? "right" : "centre", bar: bars.length > 0, bars: bars.map((e: any) => `${e.tagName}.${e.className}[${e.getAttributeNames().join(",")}]${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`) };
    });
    await expect.poll(async () => (await see()).screen, { timeout: 12_000 }).toBe("Start A");
    const start = await see();
    await page.getByRole("button", { name: "Continue" }).filter({ visible: true }).first().click();
    await expect.poll(async () => (await see()).screen, { timeout: 12_000 }).toBe("Roof");
    await page.waitForTimeout(700);
    const { bars, ...roof } = await see();
    await picture(page, `1-${name}-${width}`);
    console.log("T91.1 visitor", name, width, JSON.stringify({ start, roof, bars }));
    return { start, roof };
  } finally { await page.context().close(); }
}

describe("T91.1 Edit a copy for A", () => {
  const tell = (row: string, what: unknown) => console.log("T91.1", row, JSON.stringify(what));
  async function scene(presses: 1 | 2, run: (page: Page, at: Place, c: Awaited<ReturnType<typeof copyForA>>) => Promise<void>) {
    const { at, page } = await place();
    try {
      expect(stored(at), "set-up: before copying").toEqual({ copies: 0, aShows: "the original", bShows: "the original", A: ALL, B: ALL });
      const before = await visit("before"); await visit("before", 1280);
      expect([before.start.bar, before.start.logo, before.roof], "set-up: the visitor before copying").toEqual([true, "centre", AS_BEFORE]);
      const c = await copyForA(page, at, presses);
      try { await run(page, at, c); } finally { c.letGo("whole"); }
    } finally { await page.context().close(); }
  }

  it("row 1: during the hold A uses one copy with all four settings, B keeps the original with all four", () => scene(1, async (_, at, c) => {
    tell("row 1", { stored: stored(at), writes: c.writes });
    expect(stored(at)).toEqual(KEPT);
  }), T);

  it("row 2: a visitor of A during the hold sees Roof as before copying", () => scene(1, async (_, at) => {
    expect(stored(at).aShows).toBe("the copy");
    const { roof } = await visit("during-the-hold");
    if (process.env.HAND_PICTURES) await visit("during-the-hold", 1280);
    expect(roof).toEqual(AS_BEFORE);
  }), T);

  it("row 3: the held reply is cut halfway through; on reopening both have all four settings", () => scene(1, async (page, at, c) => {
    const was = cuts;
    c.letGo("cut");
    await expect.poll(() => cuts, { message: "set-up: the reply was cut" }).toBeGreaterThan(was);
    await page.waitForTimeout(2500);
    await picture(page, "1-editor-after-the-cut-1280");
    console.log("T91.1 row 3, the page after the cut:", page.url(), ((await page.locator("body").innerText()) as string).split("\n").filter(l => /copy|fail|wrong|again|lost|saved|error|could/i.test(l)).slice(0, 12).join(" / "));
    const a = roofOf(at.A);
    await openRoof(page, at, a);
    const seen = await shown(page), now = stored(at);
    tell("row 3", { seen, now, writes: c.writes });
    expect({ now, seen }).toEqual({ now: KEPT, seen: SHOWN });
  }), T);

  it("rows 4 and 5: two clicks within 300 ms, the reply released: one copy with all four, after a reload too; then a new visitor", () => scene(2, async (page, at, c) => {
    expect(c.gap, "set-up: two clicks").not.toBeNull();
    expect(c.gap!).toBeLessThan(300);
    c.letGo("whole");
    await expect.poll(() => copies(at).some(id => page.url().includes(id)), { timeout: 20_000, message: "row 4: the copy opens" }).toBe(true);
    await ready(page);
    const opened = await shown(page);
    await picture(page, "1-editor-after-the-reply-1280");
    await page.setViewportSize({ width: 390, height: 800 }); await page.waitForTimeout(1200); await picture(page, "1-editor-after-the-reply-390"); await page.setViewportSize({ width: 1280, height: 1000 });
    await page.reload(); await ready(page);
    const again = await shown(page), now = stored(at);
    tell("row 4", { gap: c.gap, opened, again, now, writes: c.writes });
    const { roof } = await visit("after-row-4");
    expect.soft({ opened, again, now }, "row 4").toEqual({ opened: SHOWN, again: SHOWN, now: KEPT });
    expect.soft(roof, "row 5").toEqual(AS_BEFORE);
  }), T);
});
