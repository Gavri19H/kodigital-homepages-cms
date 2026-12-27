// Batch T247's set-up and readers: the funnel Pay with its offers, auctions and eight sections (one table, SECTIONS), the
// Checkout's side panel opened by hand, the offer's answers held back or spoilt, and the rows read by what is drawn.
import type { Locator, Page } from "playwright";
import { vaultPut } from "../../src/leadgen/dyn-vault";
import { EDITOR, emailQuestion, FOUR_PLAN, go, GUIDE, startShop, text, wait, type Obj, type Operator, type Shop } from "./dyn-t74-shop";
import { settle } from "./dyn-t247-pieces";

/* ---------- what is wanted, from the page of the order alone ---------- */
export const LONG_NAME = "The Move Together Club membership with everything in it";
const six = (...values: string[]) => ["Card", "Apple Pay", "Google Pay", "PayPal", "PayPro", "Layout"].map((name, i) => `${name}: ${values[i]}`);
const CLUB_ROWS = six("Always", "Off", "Off", "Off", "Not this offer", "Shown together");
const LONG_ROWS = six("Always", "On", "Off", "On · check Stripe", "Not this offer", "As a choice");
export type Offer = "CLUB" | "LONG" | "PAYPRO" | "GOOGLE";
export type Name = "BUY" | "LONGBUY" | "PROBUY" | "MAIN" | "SPARE" | "BARE" | "TWO" | "GOOGLEBUY";
/** `rows`: what the first Checkout's panel says; six rows, or the one row there is. `second`: the second Checkout's. */
export const SECTIONS: Record<Name, { from: Offer[] | "Main" | "Spare" | "nothing"; rows: string[]; second?: string[] }> = {
  BUY: { from: ["CLUB"], rows: CLUB_ROWS },
  LONGBUY: { from: ["LONG"], rows: LONG_ROWS },
  PROBUY: { from: ["PAYPRO"], rows: six("Always", "Off", "Off", "Off", "Own checkout", "Shown together") },
  MAIN: { from: "Main", rows: ["Set by the auction"] },
  SPARE: { from: "Spare", rows: ["Set by the auction"] },
  BARE: { from: "nothing", rows: ["No offer yet"] },
  TWO: { from: ["CLUB", "LONG"], rows: CLUB_ROWS, second: LONG_ROWS },
  GOOGLEBUY: { from: ["GOOGLE"], rows: six("Always", "Off", "On", "Off", "Not this offer", "Shown together") },
};
export const LOADING = ["Loading…"], LOST = ["Offer not loaded Try again"], FAILS = ["If payment fails: Stays, shows why"];
export const INK = "rgb(26, 31, 54)", GREY = "rgb(107, 116, 134)", RULE = "rgb(238, 241, 246)", AMBER = "rgb(138, 90, 0)", WHITE = "rgb(255, 255, 255)";

/* ---------- the shop: no browser yet ---------- */
const checkout = (id: string, source: Obj): Obj => ({ type: "Checkout", question_id: id,
  props: { mode: "buy", source, show: { plans: true, summary: true, payment: true, guarantee: true }, plans_look: "theme", price_shown: "total" } });
type Screen = Awaited<ReturnType<Shop["screen"]>>;

export async function makePay() {
  const shop = await startShop();
  const quote = await shop.quote("Pay");
  const sent = async (name: string, wallets: Obj, more: Obj = {}, products: Obj[] = [FOUR_PLAN, GUIDE]) => {
    const { id } = await shop.send("POST", "/dyn/l8/offers", { name, provider: "stripe", mode: "test", status: "active", products, price_lists: [], codes: { from_link: false, items: [] },
      settings: { wallets: { apple_pay: false, google_pay: false, paypal: false, ...wallets }, currency: { code: "USD", show: "offer", rates: [] }, labels: [], ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 } },
      label_settings: { static: { origin: "fixture" } }, payment_settings: { identity: "email", plan_source: "offer", ltv: { enabled: false } }, ...more });
    if (more.provider !== "paypro") for (const [slot, kind] of [["stripe_secret_key", "sk"], ["stripe_publishable_key", "pk"]] as const)
      await vaultPut(shop.env.DB, shop.env, { kind: "product_offer", id }, slot, [kind, "test", "fixture"].join("_"));
    return String(id);
  };
  const offers: Record<Offer, string> = {
    CLUB: String((await shop.offer("Club", [FOUR_PLAN, GUIDE])).id),
    LONG: await sent(LONG_NAME, { apple_pay: true, paypal: true, layout: "choice" }),
    PAYPRO: await sent("Paypro", {}, { provider: "paypro", payment_settings: { identity: "email", plan_source: "offer", app_api_base: "https://account.example.com", ltv: { enabled: false }, paypro: { delivery: "iframe" } } },
      [{ ...FOUR_PLAN, provider_ref: "1001" }]),
    GOOGLE: await sent("Google", { google_pay: true }),
  };
  const names: Record<Offer, string> = { CLUB: "Club", LONG: LONG_NAME, PAYPRO: "Paypro", GOOGLE: "Google" };
  const main = await shop.auction("Main", quote, offers.LONG);
  // The helper's auction always adds an offer; Spare has none.
  const spare = String((await shop.send("POST", "/auctions", { auction_name: "Spare", quote_id: quote.num, status: "active" })).public_id);
  const store = (one: Screen, change: (parts: Obj[]) => void) => { const parts = shop.stored(one); change(parts);
    shop.db.prepare("UPDATE leadgen_sections SET content_json = json_set(content_json, '$.components', json(?)) WHERE id = ?").run(JSON.stringify(parts), one.id); };
  const sections = {} as Record<Name, Screen>;
  let twoBy = "the save";
  for (const [name, { from }] of Object.entries(SECTIONS) as [Name, (typeof SECTIONS)[Name]][]) {
    const words = text(name + "_words", "Pick a plan."), id = name + "_checkout";
    const sources = from === "Main" ? [{ auction: main }] : from === "Spare" ? [{ auction: spare }] : from === "nothing" ? [{ offer: offers.CLUB }] : from.map(one => ({ offer: offers[one] }));
    const parts = sources.map((source, i) => checkout(id + (i ? "_2" : ""), source));
    sections[name] = await shop.screen(name, [words, ...parts]).catch(async (error: Error) => {
      if (parts.length < 2) throw error;
      twoBy = "the database, the save said " + error.message.slice(0, 200);
      const one = await shop.screen(name, [words, parts[0]!]);
      store(one, all => { all.push(parts[1]!); });
      return one;
    });
  }
  const start = await shop.screen("Start", [emailQuestion, go("start_go")]);
  await shop.lay(quote, start, Object.values(sections));
  store(sections.BARE, all => { delete all.find(one => one.type === "Checkout")!.props.source; });
  return { shop, quote, offers, names, auctions: { main, spare }, sections, twoBy };
}

/* ---------- the window, with the offers' answers in our hand ---------- */
/** Before the page's own scripts: `fetch` wrapped, each request for an offer noted by the page's own clock, how it ended, and
 *  each moment "Offer not loaded" came to stand in the side panel or went, looked at in every frame. */
const CLOCK = `{ const real = window.fetch, T = window.__t247Clock = { reads: [], line: [] };
  window.fetch = function (input, init) {
    const id = /\\/dyn\\/l8\\/offers\\/([^/?#]+)$/.exec(new URL(typeof input === "string" || input instanceof URL ? input : input.url, EDITOR_AT).pathname)?.[1], method = init?.method ?? input?.method ?? "GET";
    const note = id && method === "GET" && { id, signal: !!init?.signal, from: performance.now(), to: null, end: "no answer yet" };
    if (note) T.reads.push(note);
    const gone = real.apply(this, arguments);
    if (note) gone.then(res => { note.to = performance.now(); note.end = String(res.status); }, error => { note.to = performance.now(); note.end = String(error?.name ?? error); });
    return gone; };
  const drawn = e => e.textContent.includes("Offer not loaded") && [e, ...e.querySelectorAll("*")].some(x => x.checkVisibility() && x.getBoundingClientRect().height > 0 && [...x.childNodes].some(n => n.nodeType === 3 && n.data.includes("Offer not loaded")));
  const look = () => { const on = [...document.querySelectorAll('[data-insp-control$="/from-the-offer"], [data-insp-control$="/layout"]')].some(drawn);
    if (on !== (T.line.at(-1)?.on ?? false)) T.line.push({ on, at: performance.now() }); requestAnimationFrame(look); };
  requestAnimationFrame(look); }`.replace("EDITOR_AT", JSON.stringify(EDITOR));
export type Read = { signal: boolean; from: number; to: number | null; end: string };
/** The page's own clock since it was opened: this offer's requests, and when the line first stood. */
export async function pageClock(w: Pay, offer: Offer) {
  const all = await w.page.evaluate("window.__t247Clock") as { reads: (Read & { id: string })[]; line: { on: boolean; at: number }[] };
  const reads: Read[] = all.reads.filter(one => one.id === w.offers[offer]).map(({ signal, from, to, end }) => ({ signal, from: Math.round(from), to: to === null ? null : Math.round(to), end }));
  const line = all.line.find(one => one.on), at = line ? Math.round(line.at) : null;
  // The request that failed: the last one that ended before the line; if the page let none end, the last one begun before it.
  const before = at === null ? [] : reads.filter(one => one.from <= at), ended = before.filter(one => one.to !== null && one.to <= at! + 1).sort((a, b) => a.to! - b.to!);
  const failed = ended.at(-1) ?? before.at(-1);
  return { reads, line: at, turns: all.line.map(one => `${one.on ? "on" : "off"} ${Math.round(one.at)}`), failed, took: failed && at !== null ? at - failed.from : null };
}
/** Not given up early, nor late: from the start of the request that failed to the line. */
export const clockWrong = (took: number | null, least = 14_500, most = 16_000) => took === null ? "no request or no line seen by the page's clock" : took < least ? `early: ${took} ms` : took > most ? `late: ${took} ms` : "";

/* Two kinds of request go to the same address: the rows' own, which carries a signal and ends itself after 15 seconds, and the
   record's, which the panel has always read when another part is picked, without a signal. They are counted apart. */
export type Mark = { at: number; rig: number };
/** This moment, by the page's clock and by the rig's count: `kinds` counts from here. */
export const mark = async (w: Pay, offer: Offer): Promise<Mark> => ({ at: Number(await w.page.evaluate("performance.now()")), rig: asked(w, offer) });
export type Kinds = { own: Read[]; record: Read[]; rig: number; told: boolean };
export async function kinds(w: Pay, offer: Offer, since: Mark): Promise<Kinds> {
  const { reads } = await pageClock(w, offer), now = reads.filter(one => one.from >= Math.floor(since.at));
  return { own: now.filter(one => one.signal), record: now.filter(one => !one.signal), rig: asked(w, offer) - since.rig, told: reads.some(one => one.signal) };
}
/** Exactly `own` requests of the rows, at most `record` of the record, and none the page's clock missed. Nothing wrong: []. */
export function kindsWrong(read: Kinds, own: number, record = 0): string[] {
  const out: string[] = [];
  if (!read.told) out.push("the two kinds can't be told apart: no request carries a signal");
  if (read.own.length !== own) out.push(`the rows' own requests ${read.own.length} instead of ${own}`);
  if (read.record.length > record) out.push(`the record's requests ${read.record.length}, at most ${record}`);
  if (read.rig !== read.own.length + read.record.length) out.push(`the rig saw ${read.rig} requests, the page's clock ${read.own.length + read.record.length}`);
  return out;
}

type Way = { way: "ok" | "hold" | "500" | "never" | "late"; ms: number; free?: Promise<void>; let?: () => void };
export async function startPay(width: number) {
  const made = await makePay();
  const op: Operator = await made.shop.editor(width, { height: width === 390 ? 844 : 900 });
  const page: Page = op.page, ways = {} as Record<Offer, Way>, asks: { offer: Offer; at: number; url: string }[] = [], answered: { offer: Offer; at: number }[] = [];
  await page.addInitScript(CLOCK);
  for (const offer of Object.keys(made.offers) as Offer[]) {
    ways[offer] = { way: "ok", ms: 0 };
    // On top of the helper's own route: `fallback` hands the request on to the real server.
    await page.route(url => url.pathname.endsWith("/dyn/l8/offers/" + made.offers[offer]), async route => {
      if (route.request().method() !== "GET") return route.fallback();
      asks.push({ offer, at: Date.now(), url: route.request().url() });
      const now = ways[offer];
      if (now.way === "never") return;
      if (now.way === "hold") await now.free;
      if (now.way === "late") await wait(now.ms);
      if (now.way === "500") await route.fulfill({ status: 500, json: { error: "Fixture: no answer" } }).catch(() => {});
      else await route.fallback().catch(() => {});
      answered.push({ offer, at: Date.now() });
    });
  }
  return { ...made, op, page, width, ways, asks, answered, close: () => made.shop.close() };
}
export type Pay = Awaited<ReturnType<typeof startPay>>;

/** From now on this offer's answers wait until `release`. */
export function hold(w: Pay, offer: Offer) { let go = () => {}; const free = new Promise<void>(done => { go = done; }); w.ways[offer] = { way: "hold", ms: 0, free, let: go }; }
/** Lets every held answer through; what is asked from now on is answered at once. */
export function release(w: Pay, offer: Offer) { const was = w.ways[offer]; w.ways[offer] = { way: "ok", ms: 0 }; was.let?.(); }
export function fail(w: Pay, offer: Offer, how: "500" | "never") { w.ways[offer] = { way: how, ms: 0 }; }
/** Answered rightly, `ms` later. */
export function later(w: Pay, offer: Offer, ms: number) { w.ways[offer] = { way: "late", ms }; }
/** How many times the page has asked for this offer since the window opened. */
export const asked = (w: Pay, offer: Offer) => w.asks.filter(one => one.offer === offer).length;

/* ---------- opening and picking ---------- */
/** Opens the section anew. An answer held back keeps the network busy, so that wait is short. */
export async function openSection(w: Pay, name: Name) {
  await w.page.goto("about:blank");
  await w.page.goto(w.op.path(w.sections[name].ref, w.quote.ref));
  await w.page.locator("[data-outline-row]").filter({ hasText: "Checkout" }).first().waitFor({ state: "attached" });
  await w.page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
  await w.page.waitForTimeout(400);
}
/** The part's side panel. */
export const panel = (w: Pay): Locator => w.page.locator("[data-insp-entry]:visible").first();
/** Presses the n-th Checkout in Layers (at 390 behind its own tab) and opens the tab Content. */
export async function pickCheckout(w: Pay, n = 1) {
  const row = w.page.locator("[data-outline-row]").filter({ hasText: "Checkout" }).nth(n - 1);
  await row.waitFor({ state: "attached" });
  for (let i = 0; i < 20 && !await row.isVisible(); i++) { await w.page.locator('[data-rail-tab="layers"]').click(); await w.page.waitForTimeout(200); }
  await row.click();
  await panel(w).waitFor();
  await w.op.tab("Content");
}
const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
const field = (w: Pay, name: string) => panel(w).locator(`[data-insp-control$="/${slug(name)}"]`).first();
/** Opens every closed fold around these rows, whichever fold holds them. */
export async function openFolds(w: Pay, names: string[] = ["From the offer", "Layout"]) {
  let found = 0;
  for (const name of names) {
    const one = field(w, name);
    if (!await one.count()) continue;
    found++;
    for (let i = 0; i < 6; i++) {
      const shut = one.locator("xpath=ancestor::details[not(@open)]/summary").filter({ visible: true }).first();
      if (!await shut.count()) break;
      await shut.click(); await w.page.waitForTimeout(250);
    }
  }
  if (!found) throw new Error(`none of ${names.join(", ")} in the panel: ${(await panel(w).innerText()).slice(0, 700)}`);
}
/** Offer from: picks the offer by its id or its whole name; the drawn name may be cut. */
export async function offerFrom(w: Pay, offer: Offer) {
  const list = w.page.locator("#l9-source:visible"), id = w.offers[offer], name = w.names[offer];
  await list.waitFor();
  const all = await list.locator("option").evaluateAll((es: any[]) => es.map(e => ({ value: String(e.value), words: String(e.textContent).trim(), title: String(e.title) })));
  const mine = all.filter(one => one.value.includes(id) || one.words === name || one.title === name);
  if (mine.length !== 1) throw new Error(`one "${name}" in Offer from — saw ${JSON.stringify(all)}`);
  await list.selectOption(mine[0]!.value);
}

/* ---------- the rows, by what is drawn ---------- */
export interface Row { words: string; name: string; value: string; lines: number; left: number; nameRight: number; valueLeft: number; right: number; top: number; bottom: number;
  edge: number; nameFont: string; valueFont: string; nameColour: string; valueColour: string; faded: boolean; cut: boolean; title: string; box: string; button: string; between: string[] }
/** Puts `__t247(controls)` into the page: it answers the rows and keeps their elements in `__t247Rows` for the planted faults. */
const READER = `window.__t247 = controls => {
  controls = controls.filter(c => !controls.some(o => o !== c && o.contains(c)));
  const seen = e => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().width > 1;
  const clear = c => c === "transparent" || /, 0\\)$/.test(c) && c.startsWith("rgba"), items = [];
  const put = (words, e, rects) => { const lines = [];
    for (const r of rects) if (!lines.some(l => Math.min(l.bottom, r.bottom) - Math.max(l.top, r.top) >= 1)) lines.push(r);
    items.push({ words, e, lines: lines.length, top: rects[0].top, bottom: rects[0].bottom, left: Math.min(...rects.map(r => r.left)), right: Math.max(...rects.map(r => r.right)) }); };
  for (const c of controls) {
    const walker = document.createTreeWalker(c, 4);
    for (let n; (n = walker.nextNode());) { const words = n.data.replace(/\\s+/g, " ").trim(), e = n.parentElement;
      if (!words || e.closest("svg, option, textarea, [aria-hidden=true]") || !seen(e)) continue;
      const range = document.createRange(); range.selectNodeContents(n);
      const rects = [...range.getClientRects()].filter(r => r.width > 0 && r.height > 0); if (rects.length) put(words, e, rects); }
    for (const e of c.querySelectorAll("input, select, textarea")) if (seen(e))
      put(e.matches("select") ? e.selectedOptions[0]?.textContent.trim() ?? "" : /checkbox|radio/.test(e.type) ? "[" + e.type + (e.checked ? " on]" : " off]") : e.value, e, [e.getBoundingClientRect()]);
  }
  const rows = [];
  // The heading and the way to the offer aren't rows.
  for (const it of items.filter(i => i.words !== "From the offer" && !i.words.startsWith("Edit on the offer")).sort((a, b) => a.top - b.top)) {
    const row = rows.find(r => Math.min(r[0].bottom, it.bottom) - Math.max(r[0].top, it.top) >= Math.min(r[0].bottom - r[0].top, it.bottom - it.top) / 2);
    if (row) row.push(it); else rows.push([it]); }
  let shared = controls[0]; while (shared && !controls.every(c => shared.contains(c))) shared = shared.parentElement;
  const all = shared ? [shared, ...shared.querySelectorAll("*")].filter(seen) : [];
  const font = e => { const c = getComputedStyle(e); return c.fontSize + " " + c.fontWeight; };
  window.__t247Rows = [];
  return rows.map((row, i) => { row.sort((a, b) => a.left - b.left);
    const first = row[0], rest = row.slice(1), last = row[row.length - 1], right = Math.max(...row.map(x => x.right)), next = rows[i + 1], between = [], rules = [];
    if (next) { const from = (first.top + first.bottom) / 2, to = (next[0].top + next[0].bottom) / 2, wide = (right - first.left) * 0.8;
      for (const e of all) { const r = e.getBoundingClientRect(), c = getComputedStyle(e), at = (y, colour) => { if (y > from && y < to && !clear(colour)) { between.push(colour); if (!rules.includes(e)) rules.push(e); } };
        if (r.width < wide) continue;
        if (r.height <= 2 && r.height > 0 && !clear(c.backgroundColor)) at(r.top, c.backgroundColor);
        if (parseFloat(c.borderTopWidth) > 0 && c.borderTopStyle !== "none") at(r.top, c.borderTopColor);
        if (parseFloat(c.borderBottomWidth) > 0 && c.borderBottomStyle !== "none") at(r.bottom, c.borderBottomColor);
        const shade = /^(rgba?\\([^)]*\\)) 0px (-?1)px 0px 0px( inset)?$/.exec(c.boxShadow); if (shade) at((shade[2] === "1") === !shade[3] ? r.bottom : r.top, shade[1]); } }
    window.__t247Rows.push({ name: first.e, value: last === first ? null : last.e, rules });
    let faded = false, box = "", title = "", cut = false;
    for (const it of row) for (let e = it.e; e && !controls.includes(e.parentElement) && e !== document.body; e = e.parentElement) if (Number(getComputedStyle(e).opacity) < 1) faded = true;
    for (const it of rest) for (let e = it.e, up = 0; e && !controls.includes(e) && up < 6; e = e.parentElement, up++) { const c = getComputedStyle(e);
      if (e.contains(first.e)) break;
      if (e.scrollWidth > e.clientWidth + 1 && e.clientWidth && c.overflowX !== "visible") cut = true;
      title ||= e.title;
      if (e.matches("input, select, textarea") || ["Top", "Right", "Bottom", "Left"].every(s => parseFloat(c["border" + s + "Width"]) > 0 && !clear(c["border" + s + "Color"])) || !clear(c.backgroundColor) && c.backgroundColor !== "rgb(255, 255, 255)")
        box ||= e.tagName.toLowerCase() + " " + c.borderTopWidth + " " + c.borderTopColor + " on " + c.backgroundColor; }
    const button = last.e.closest("button"), px = n => Math.round(n * 10) / 10;
    return { words: row.map(x => x.words).join(" "), name: first.words, value: rest.map(x => x.words).join(" "), lines: Math.max(...row.map(x => x.lines)),
      left: px(first.left), nameRight: px(first.right), valueLeft: px(rest[0]?.left ?? 0), right: px(right), top: px(first.top), bottom: px(first.bottom), edge: px(Math.max(...controls.map(c => c.getBoundingClientRect().right))),
      nameFont: font(first.e), valueFont: rest.length ? [...new Set(rest.map(x => font(x.e)))].join(" + ") : "", nameColour: getComputedStyle(first.e).color,
      valueColour: rest.length ? [...new Set(rest.map(x => getComputedStyle(x.e).color))].join(" + ") : "", faded, cut, title, box, button: button ? getComputedStyle(button).backgroundColor : "", between: [...new Set(between)] }; });
}`;
/** Reads the rows inside these controls of an area, folds as they stand. */
export async function readIn(area: Locator, names: string[]): Promise<Row[]> {
  await area.page().evaluate(READER);
  return area.evaluate((e: any, ends: string[]) => (globalThis as any).__t247(ends.flatMap(end => [...e.querySelectorAll(`[data-insp-control$="/${end}"]`)])), names.map(slug));
}
/** Every drawn row of From the offer and Layout (or of the controls named), folds opened. */
export async function rows(w: Pay, names: string[] = ["From the offer", "Layout"]): Promise<Row[]> { await openFolds(w, names); await settle(w.page); return readIn(panel(w), names); }
/** Rows as the table writes them: "name: value"; a row with a button, or alone, by its words. */
export const said = (read: Row[]) => read.map(one => one.value && !one.button ? `${one.name}: ${one.value}` : one.words);
/** Reads until these words stand, then once more half a second later: that last reading is the one to judge. */
export async function rowsWhen(w: Pay, wanted: string[], ms = 12_000, names?: string[]): Promise<Row[]> {
  for (const end = Date.now() + ms; Date.now() < end && said(await rows(w, names)).join("|") !== wanted.join("|");) await wait(150);
  await wait(500);
  return rows(w, names);
}
/** What is wrong with the rows read: words, one line each, letters, colours, places, the line between. Nothing: []. */
export function faults(read: Row[], wanted: string[]): string[] {
  const out: string[] = [], got = said(read);
  if (got.join("|") !== wanted.join("|")) out.push(`rows: ${JSON.stringify(got)} instead of ${JSON.stringify(wanted)}`);
  read.forEach((one, i) => {
    const bad = (what: string, saw: unknown) => out.push(`${one.name}: ${what} ${JSON.stringify(saw)}`), alone = !one.value || !!one.button;
    if (one.lines !== 1) bad("lines", one.lines);
    if (one.nameFont !== "11.5px 400") bad("letters of the name", one.nameFont);
    if (one.faded) bad("faded", true);
    if (one.cut && !one.title) bad("cut without its title", one.value);
    if (!alone) {
      if (one.valueFont !== "11.5px 400") bad("letters of the value", one.valueFont);
      if (one.nameColour !== INK) bad("colour of the name", one.nameColour);
      if (one.valueColour !== GREY) bad("colour of the value", one.valueColour);
      if (one.valueLeft < one.nameRight) bad("value on the name", [one.nameRight, one.valueLeft]);
      if (one.edge - one.right > 16 || one.right > one.edge + 1) bad("value not at the right", [one.right, one.edge]);
      if (Math.abs(one.left - read[0]!.left) > 1) bad("name's left edge", [one.left, read[0]!.left]);
      if (Math.abs(one.right - read[0]!.right) > 1) bad("value's right edge", [one.right, read[0]!.right]);
    }
    if (i < read.length - 1 && one.between.join() !== RULE) bad("line below", one.between);
  });
  return out;
}
