// T327: old and late Saves of a lead offer and a product offer. Two real windows, the moment between read and write, one line per check.
// Written from the order alone.
import type { Page } from "playwright";
import { LINE, LOST, PLACES, SAVED, openPrices, openTwo, planA, setPriceA, showPlans, standing, saveButton, toTop, until, type Two, type Whole } from "./dyn-t278";
import { field } from "./dyn-t242-offer";
import { atDesk, box, fill, hear, offer, own as ownBox, placement, press, type Desk } from "./dyn-t312";
import { look, PRESS, type Here, type World } from "./dyn-t253";
import type { Obj } from "./t02-nothing-lost";

export { LINE, LOST, SAVED };
export type Width = 390 | 1280;
export const WIDTHS: readonly Width[] = [390, 1280], T = 80_000;
const N = JSON.stringify, nap = (ms: number) => new Promise<void>(done => setTimeout(done, ms));
export const REFUSED = "Not saved. Try again.";
export const EITHER = "stored, or refused with LINE and what was typed kept";

/* ---------- one line per check; the case fails after all of them ---------- */
export interface Book { that(what: string, wanted: string, saw: unknown, ok: boolean): void; notHere(why: string): void; old(what: string): void }
export async function trial(name: string, width: Width, body: (b: Book) => Promise<void>) {
  const bad: string[] = [], out = (s: string) => { process.stdout.write(`T327 | ${name} | ${s}\n`); };
  const b: Book = {
    that(what, wanted, saw, ok) {
      const s = `${what} ${width} | wanted ${wanted} | saw ${(typeof saw === "string" ? saw : N(saw) ?? "nothing").replace(/\s+/g, " ").slice(0, 420)}`;
      out(ok ? `${s} | ok` : `WRONG: ${s}`); if (!ok) bad.push(s);
    },
    notHere(why) { out(`NOT HERE: ${why} ${width}`); },
    old(what) { out(`OLD: ${what} ${width}`); },
  };
  try { await body(b); } catch (e) { b.that("the trial runs to its end", "no stop", String((e as Error).message).split("\n")[0], false); }
  if (bad.length) throw new Error(bad.join("\n"));
}

/* ---------- between a read and its write: the test's own database wrapper asks this gate before every statement ---------- */
export interface Held { reached(): Promise<void>; release(): void; order: string[] }
/** The first statement like this waits until release(); every later one goes through. `order` = what the two Saves did, each step once, as the database met it:
    before the hold and after the release it is the first Save, in between it is the second (the first one stands still). */
export function hold(like: RegExp, steps: readonly (readonly [string, RegExp])[] = []): Held {
  let open!: () => void, came!: () => void, seen = false;
  const gate = new Promise<void>(done => { open = done; }), here = new Promise<void>(done => { came = done; }), all = globalThis as Obj;
  const order: string[] = []; let who = "first";
  const step = (words: string) => { const s = `${who} ${words}`; if (!order.includes(s)) order.push(s); }, note = (sql: string) => { for (const [words, re] of steps) if (re.test(sql)) step(words); };
  all.__t327gate = async (sql: string) => {
    if (seen || !like.test(sql)) return note(sql);
    seen = true; step("waits"); who = "second"; came(); await gate; note(sql);
  };
  return { order,
    async reached() { await Promise.race([here, nap(15_000)]); if (!seen) { all.__t327gate = null; open(); throw new Error("SET-UP: the first Save never came to its write"); } },
    release() { who = "first"; step("goes on"); open(); }, // the gate itself is taken away after the test
  };
}
export const PAYLOAD_WRITE = /INSERT\s+INTO\s+leadgen_offer_payload_schemas/i;
/** Between the look at the version in use and the next number: whoever waits here reads its number after the other one has stored (case 6). A build without that read waits at its write. */
export const PAYLOAD_NUMBER = /MAX\(version\)|INSERT\s+INTO\s+leadgen_offer_payload_schemas/i;
const STEPS = [["reads", /FROM\s+leadgen_offers\b[\s\S]*WHERE/i], ["reads the number", /SELECT[\s\S]*MAX\(version\)/i], ["writes", PAYLOAD_WRITE]] as const;
export const PRODUCT_WRITE = /(INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+leadgen_dyn_(product_offers|products|price_lists)\b/i;

/* ---------- product offer: two editor pages, both typed in ---------- */
export interface Edit { what: string; type(p: Page): Promise<void>; box(p: Page): Promise<string>; typed: string; stored(o: Whole): boolean }
const from = (key: "b" | "c" | "d", what: string, name: string, stored: (o: Whole) => boolean): Edit => {
  const place = PLACES.find(p => p.key === key)!;
  return { what, stored, typed: place.want[name]!, type: p => place.type(p), box: async p => String((await place.typed(p))[name]) };
};
export const EDITS = {
  name: from("b", "Offer name Here", "Offer name", o => o.name === "Here"),
  price: { what: "Plan A's Regular price 19.99", type: p => setPriceA(p, "19.99"), typed: "19.99", stored: o => (o.products as Whole[]).some(x => x.regular_cents === 1999),
    box: async p => { await showPlans(p); return field(planA(p), "Regular price").inputValue(); } } as Edit,
  plan: from("c", "a new plan Plan Here", "Product name", o => (o.products as Whole[]).some(x => x.name === "Plan Here")),
  // After a reload the list Sale is closed: it is opened as an operator does, then read.
  list: { ...from("d", "Sale's Badge text Here", "Badge text", o => N(o.price_lists).includes('"Here"')), box: async p => {
    const it = field(p, "Badge text").filter({ visible: true }).first(); if (!await it.count()) await openPrices(p);
    return it.inputValue({ timeout: 5000 });
  } } as Edit,
};
/** Both windows show the same stored offer. */
export async function openBoth(width: Width): Promise<Two> {
  const two = await openTwo(width);
  two.there.on("dialog", q => { void q.accept().catch(() => {}); });
  await two.there.reload(); await saveButton(two.there).waitFor(); await showPlans(two.there);
  return two;
}
const click = async (p: Page) => { await toTop(p); await saveButton(p).first().click(); };
async function rest(two: Two, p: Page, at: number) {
  await until(p, async () => two.asked[at]?.status ?? 0, Boolean, 12_000);
  await until(p, async () => (await standing(p)).saving, s => !s, 5_000); await nap(700);
  return standing(p);
}
export async function saveProduct(two: Two, p: Page) { const at = two.asked.length; await click(p); return rest(two, p, at); }
async function fair(b: Book, who: string, p: Page, edit: Edit, saw: Whole, status: number) {
  const s = await standing(p), stored = edit.stored(saw), box = await edit.box(p).catch(e => "no box: " + String(e).slice(0, 60));
  b.that(`${who}: ${edit.what}`, EITHER, { status, stored, line: s.count, saved: s.saved, box, says: s.says.slice(0, 120) },
    stored ? !s.count && !s.lost : s.count === 1 && !s.saved && box === edit.typed);
  return stored;
}
/** `first` has read and waits before its write; `second` reads and stores; then `first` writes. */
export async function sameMoment(b: Book, width: Width, first: Edit, second: Edit) {
  const two = await openBoth(width), one = two.page, other = two.there;
  try {
    await first.type(one); await second.type(other);
    const at = two.asked.length, held = hold(PRODUCT_WRITE);
    try {
      await click(one); await held.reached();
      const s = await saveProduct(two, other);
      b.that(`the Save in between: ${second.what}`, "stored", { status: two.asked[at + 1]?.status, says: s.says }, second.stored(await two.stored()));
    } finally { held.release(); }
    await rest(two, one, at);
    const saw = await two.stored();
    await fair(b, "the held Save", one, first, saw, two.asked[at]?.status ?? 0);
    await fair(b, "the Save in between, at the end", other, second, saw, two.asked[at + 1]?.status ?? 0);
    b.that("nothing else is lost", "Plan A and the list Sale", { plans: saw.products.map((x: Whole) => x.name), lists: saw.price_lists.map((x: Whole) => x.name) },
      saw.products.some((x: Whole) => x.name === "Plan A") && saw.price_lists.some((x: Whole) => x.name === "Sale"));
    await two.reload();
    for (const e of [first, second]) if (e.stored(saw)) { const now = await e.box(one).catch(x => `the box can't be reached: ${String((x as Error).message).split("\n")[0]!.slice(0, 160)}`); b.that(`after a reload: ${e.what}`, e.typed, now, now === e.typed); }
  } finally { await two.close(); }
}

/* ---------- lead offer: the whole form ---------- */
export { atDesk, box, fill, press, offer, placement, type Desk };
export const lead = (d: Desk) => `/offers/${d.w.id}`;
export const headline = (d: Desk) => String(offer(d.w).static_headline ?? "");
/** The other window: a second page of the browser on the same offer, opened and pressed like the first. */
export async function second(d: Desk): Promise<Desk> {
  const { p } = await d.w.here(d.width), log: Desk["log"] = [], of = new Map<unknown, Desk["log"][number]>(); let loads = 0;
  p.removeAllListeners("dialog"); p.on("dialog", q => { void q.accept().catch(() => {}); }); p.on("load", () => { loads++; });
  p.on("request", r => { const u = new URL(r.url()); if (!u.pathname.includes("/offers") || r.method() === "GET" || r.resourceType() === "document" || /preview|sample-answers/.test(u.pathname)) return;
    const e = { method: r.method(), path: u.pathname, status: 0, done: false }; log.push(e); of.set(r, e); });
  p.on("response", r => { const e = of.get(r.request()); if (e) { e.status = r.status(); e.done = true; } }); p.on("requestfailed", r => { const e = of.get(r); if (e) e.done = true; });
  return { ...d, p, log, loads: () => loads, async go() { await p.reload(); await p.waitForTimeout(900); } };
}
/** A tab as an operator reaches it: in the row, or on a phone in the menu 'Offer' of the head, where the tabs without room stand. */
async function toTab(p: Page, name: string) {
  const words = new RegExp(`^\\s*${name}\\s*$`), row = p.locator("[data-insp-tab-btn]").filter({ hasText: words, visible: true }).first();
  if (await row.count()) await row.click({ timeout: 4000 });
  else {
    const menu = p.locator(".offer-head .builder-menu"), entry = menu.locator(".builder-pop button").filter({ hasText: words, visible: true }).first();
    if (!await entry.isVisible()) await menu.locator("summary").first().click({ timeout: 4000 });
    await entry.click({ timeout: 4000 });
  }
  await p.waitForTimeout(250);
}
/** The first one in sight, after its tab and, one by one, the closed folds of that tab are pressed open. */
async function reveal(p: Page, css: string, name: string) {
  const it = p.locator(css).filter({ visible: true }).first(); let why = "";
  await toTab(p, name).catch(e => { why = String((e as Error).message).split("\n")[0]!; });
  const fold = p.locator("[data-insp-tab] details:not([open]) > summary").filter({ visible: true });
  for (let i = 0; i < 12 && !await it.count() && await fold.count(); i++) { await fold.first().click({ timeout: 4000 }); await p.waitForTimeout(200); }
  if (await it.count()) return it;
  const tabs = await p.locator("[data-insp-tab-btn]").filter({ visible: true }).allInnerTexts();
  throw new Error(`SET-UP: no ${css} on the tab ${name} ${why}; tabs in sight: ${tabs.join(", ")}`);
}
export async function storeHeadline(d: Desk, words = "There") {
  const o = await second(d), it = await reveal(o.p, '[data-insp-control$="/headline"] input', "Card");
  await it.fill(words); await it.blur(); await press(o, "Save");
  if (headline(d) !== words) throw new Error("SET-UP: the other window's Headline is not stored");
}
/** The other window's whole form. */
export async function storeLabel(d: Desk, words = "There") {
  const o = await second(d); await fill(o, "Placement label", words); await press(o, "Save");
  if (placement(d.w) !== words) throw new Error("SET-UP: the other window's Placement label is not stored");
}
export const lines = async (d: Desk, words: string) => (await hear(d, words, "Save")).hits.length;
export async function leadFair(b: Book, d: Desk, what: string, sent: string[], stored: boolean, typed: string, mustRefuse = false) {
  const line = await lines(d, LINE), kept = stored ? typed : await (await box(d, "Placement label")).inputValue().catch(() => "no box");
  b.that(what, mustRefuse ? "refused with LINE, what was typed kept" : EITHER, { sent, stored, line, box: kept, says: (await hear(d, "", "Save")).said },
    stored ? !mustRefuse && !line : line === 1 && kept === typed);
}

/** A header and a region rule: added in a window, listed as it shows them, listed as stored. */
export interface Part { here: string; there: string; add(d: Desk, words: string): Promise<void>; shown(p: Page): Promise<string>; stored(d: Desk): string }
const rows = (d: Desk, table: string, col: string) => N((d.w.kit.database.prepare(`SELECT ${col} AS v FROM ${table} WHERE offer_id = ? ORDER BY id`).all(offer(d.w).id) as Obj[]).map(r => r.v));
const values = (p: Page, css: string) => p.evaluate(`JSON.stringify([...document.querySelectorAll(${N(css)})].map(e => e.value))`) as Promise<string>;
export const PARTS: Record<"header" | "region rule", Part> = {
  header: { here: "x-here", there: "x-there", stored: d => rows(d, "leadgen_offer_headers", "header_name"), shown: p => values(p, '#lg-headers-rows [data-header-field="header_name"]'),
    async add({ p }, words) {
      await (await reveal(p, "#lg-header-add", "Request")).click();
      const row = p.locator("#lg-headers-rows .lg-header-row").last(), kind = row.locator('[data-header-field="value_kind"]');
      await row.locator('[data-header-field="header_name"]').fill(words);
      const plain = await kind.evaluate((e: any) => [...e.options].map((o: any) => String(o.value)).find(v => /static|literal|fixed|text|plain/i.test(v)) ?? ""); if (plain) await kind.selectOption(plain);
      const box = row.locator('[data-header-field="value_text"]'); if (await box.isEditable()) await box.fill("one");
    } },
  "region rule": { here: "NY", there: "TX", stored: d => rows(d, "leadgen_offer_region_rules", "values_json"), shown: p => values(p, '#lg-region-rows .lg-rule-row [data-rule-field="values"]'),
    async add({ p }, words) {
      await (await reveal(p, "#lg-region-add", "Who gets it")).click(); const row = p.locator('#lg-region-rows .lg-rule-row').last();
      await row.locator('[data-rule-field="dimension"]').selectOption("state");
      const act = row.locator('[data-rule-field="action"]'); await act.selectOption(await act.evaluate((e: any) => [...e.options].map((o: any) => String(o.value)).find(Boolean)!));
      await row.locator('[data-region-input="state"]').selectOption(words); const go = row.locator("[data-region-add]"); if (await go.isVisible()) await go.click();
      if (!(await PARTS["region rule"].shown(p)).includes(words)) throw new Error(`SET-UP: the region rule doesn't take ${words}`);
    } },
};
/** The other window stores one, this older window another one through the whole form. */
export async function partFair(b: Book, d: Desk, name: keyof typeof PARTS) {
  const part = PARTS[name], o = await second(d); await part.add(o, part.there); const theirs = await press(o, "Save");
  if (!part.stored(d).includes(part.there)) throw new Error(`SET-UP: the other window's ${name} is not stored: ${N(theirs)} ${(await hear(o, "", "Save")).said.join(" / ").slice(0, 200)}`);
  await part.add(d, part.here); const sent = await press(d, "Save"), saw = part.stored(d), mine = saw.includes(part.here), line = await lines(d, LINE), shown = await part.shown(d.p);
  b.that(`the other window's ${name}`, `${part.there} still stored`, saw, saw.includes(part.there));
  b.that(`this window's ${name}`, EITHER, { sent, saw, line, shown, says: (await hear(d, "", "Save")).said }, mine ? !line : line === 1 && shown.includes(part.here));
  if (mine) { await d.go(); const now = await part.shown(d.p); b.that("after a reload", "both", now, now.includes(part.here) && now.includes(part.there)); }
}
/** The other window's payload: city's Field label There, typed and saved in a second page. */
export async function storeCity(w: World, width: Width) {
  const o = await w.here(width); await typeField(o, "city", "There"); await o.press(PRESS.b);
  if (w.stored().city !== "There") throw new Error("SET-UP: the other window's payload is not stored"); return w.stored();
}

/* ---------- lead offer: the payload in two real windows ---------- */
export const label = (p: Page) => p.locator('[data-pb-field="label"]').filter({ visible: true }).first();
export async function typeField(h: Here, name: "zip" | "city", words: string) {
  if (name === "zip") return h.type(words);
  await h.p.locator('[data-pb-select="city"]').filter({ visible: true }).first().click(); await h.p.waitForTimeout(250);
  await label(h.p).fill(words); await label(h.p).blur(); await h.p.waitForTimeout(250);
}
export async function payloadMoment(b: Book, w: World, one: Here, other: Here, first: "zip" | "city", place: "a" | "b", at = PAYLOAD_WRITE) {
  const second = first === "zip" ? "city" : "zip";
  await typeField(one, first, "Here"); await typeField(other, second, "There");
  const sent = (h: Here, n: number) => h.log.slice(n).filter(e => e.method === "POST" && /\/payload-schemas$/.test(e.path)), a = one.log.length, z = other.log.length, held = hold(at, STEPS);
  try {
    await one.p.locator(PRESS[place]).filter({ visible: true }).first().click(); await held.reached();
    await other.press(PRESS.b);
    b.that(`the payload in between: ${second} There`, "stored", w.stored(), w.stored()[second] === "There");
  } finally { held.release(); }
  for (const end = Date.now() + 9000; Date.now() < end && !sent(one, a).some(e => e.status);) await nap(50);
  await nap(2500);
  const o = held.order, i = (s: string) => o.indexOf(s), row = ["first reads", "first waits", "second reads", "second writes", "first goes on"].map(i);
  b.that("the two Saves overlap", "first reads / second reads / second writes / first goes on to its write", o.join(" / "), row.every((n, k) => n >= 0 && (!k || n > row[k - 1]!)));
  const saw = w.stored();
  for (const [h, name, words, n] of [[one, first, "Here", a], [other, second, "There", z]] as const) {
    const l = await look(h.p), stored = saw[name] === words, box = stored ? words : await label(h.p).inputValue().catch(() => "no box");
    b.that(`${h === one ? "the held payload" : "the payload in between, at the end"}: ${name} ${words}`, EITHER, { status: sent(h, n).map(e => e.status), stored, line: l.count, box, said: l.said },
      stored ? !l.count : l.count === 1 && box === words);
  }
  b.that("the version in use", "the newest", saw, saw.inUse === saw.newest);
}
