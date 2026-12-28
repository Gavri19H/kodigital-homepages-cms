// T327: old and late Saves of a lead offer and a product offer. Two real windows, the moment between read and write, one line per check.
// Written from the order alone.
import type { Page } from "playwright";
import { LINE, LOST, PLACES, SAVED, openTwo, planA, setPriceA, showPlans, standing, saveButton, toTop, until, type Two, type Whole } from "./dyn-t278";
import { field } from "./dyn-t242-offer";
import { atDesk, box, fill, hear, offer, placement, press, type Desk } from "./dyn-t312";
import { look, PRESS, type Here, type World } from "./dyn-t253";
import type { Obj } from "./t02-nothing-lost";

export { LINE, LOST, SAVED };
export type Width = 390 | 1280;
export const WIDTHS: readonly Width[] = [390, 1280], T = 80_000;
const N = JSON.stringify, nap = (ms: number) => new Promise<void>(done => setTimeout(done, ms));
export const REFUSED = "Not saved. Try again.";
export const EITHER = "stored, or refused with LINE and what was typed kept";

/* ---------- one line per check; the case fails after all of them ---------- */
export interface Book { that(what: string, wanted: string, saw: unknown, ok: boolean): void; notHere(why: string): void }
export async function trial(name: string, width: Width, body: (b: Book) => Promise<void>) {
  const bad: string[] = [], out = (s: string) => { process.stdout.write(`T327 | ${name} | ${s}\n`); };
  const b: Book = {
    that(what, wanted, saw, ok) {
      const s = `${what} ${width} | wanted ${wanted} | saw ${(typeof saw === "string" ? saw : N(saw) ?? "nothing").replace(/\s+/g, " ").slice(0, 420)}`;
      out(ok ? `${s} | ok` : `WRONG: ${s}`); if (!ok) bad.push(s);
    },
    notHere(why) { out(`NOT HERE: ${why} ${width}`); },
  };
  try { await body(b); } catch (e) { b.that("the trial runs to its end", "no stop", String((e as Error).message).split("\n")[0], false); }
  if (bad.length) throw new Error(bad.join("\n"));
}

/* ---------- between a read and its write: the test's own database wrapper asks this gate before every statement ---------- */
export interface Held { reached(): Promise<void>; release(): void }
/** The first statement like this waits until release(); every later one goes through. */
export function hold(like: RegExp): Held {
  let open!: () => void, came!: () => void, seen = false;
  const gate = new Promise<void>(done => { open = done; }), here = new Promise<void>(done => { came = done; }), all = globalThis as Obj;
  all.__t327gate = async (sql: string) => { if (!like.test(sql)) return; all.__t327gate = null; seen = true; came(); await gate; };
  return {
    async reached() { await Promise.race([here, nap(15_000)]); if (!seen) { all.__t327gate = null; open(); throw new Error("SET-UP: the first Save never came to its write"); } },
    release() { all.__t327gate = null; open(); },
  };
}
export const PAYLOAD_WRITE = /INSERT\s+INTO\s+leadgen_offer_payload_schemas/i;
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
  list: from("d", "Sale's Badge text Here", "Badge text", o => N(o.price_lists).includes('"Here"')),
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
    for (const e of [first, second]) if (e.stored(saw)) { const now = await e.box(one).catch(() => "no box"); b.that(`after a reload: ${e.what}`, e.typed, now, now === e.typed); }
  } finally { await two.close(); }
}

/* ---------- lead offer: the whole form ---------- */
export { atDesk, box, fill, press, offer, placement, type Desk };
export const lead = (d: Desk) => `/offers/${d.w.id}`;
export const headline = (d: Desk) => String(offer(d.w).static_headline ?? "");
export async function storeHeadline(d: Desk, words = "There") {
  await d.w.kit.send("PATCH", lead(d), { static_headline: words });
  if (headline(d) !== words) throw new Error("SET-UP: the other window's Headline is not stored");
}
/** The other window's whole form: every placement as stored, only the label changed. */
export async function storeLabel(d: Desk, words = "There") {
  const got = await d.w.kit.send("GET", lead(d)), rows = (got.placements ?? got.offer?.placements) as Obj[] | undefined;
  if (!rows?.length) throw new Error("SET-UP: the offer hands out no placements: " + Object.keys(got).join(","));
  await d.w.kit.send("PATCH", lead(d), { placements: rows.map(r => ({ ...r, label: words })) });
  if (placement(d.w) !== words) throw new Error("SET-UP: the other window's Placement label is not stored");
}
export const lines = async (d: Desk, words: string) => (await hear(d, words, "Save")).hits.length;
export async function leadFair(b: Book, d: Desk, what: string, sent: string[], stored: boolean, typed: string, mustRefuse = false) {
  const line = await lines(d, LINE), kept = stored ? typed : await (await box(d, "Placement label")).inputValue().catch(() => "no box");
  b.that(what, mustRefuse ? "refused with LINE, what was typed kept" : EITHER, { sent, stored, line, box: kept, says: (await hear(d, "", "Save")).said },
    stored ? !mustRefuse && !line : line === 1 && kept === typed);
}

/* ---------- lead offer: the payload in two real windows ---------- */
export const label = (p: Page) => p.locator('[data-pb-field="label"]').filter({ visible: true }).first();
export async function typeField(h: Here, name: "zip" | "city", words: string) {
  if (name === "zip") return h.type(words);
  await h.p.locator('[data-pb-select="city"]').filter({ visible: true }).first().click(); await h.p.waitForTimeout(250);
  await label(h.p).fill(words); await label(h.p).blur(); await h.p.waitForTimeout(250);
}
export async function payloadMoment(b: Book, w: World, one: Here, other: Here, first: "zip" | "city", place: "a" | "b") {
  const second = first === "zip" ? "city" : "zip";
  await typeField(one, first, "Here"); await typeField(other, second, "There");
  const sent = (h: Here, n: number) => h.log.slice(n).filter(e => e.method === "POST" && /\/payload-schemas$/.test(e.path)), a = one.log.length, z = other.log.length, held = hold(PAYLOAD_WRITE);
  try {
    await one.p.locator(PRESS[place]).filter({ visible: true }).first().click(); await held.reached();
    await other.press(PRESS.b);
    b.that(`the payload in between: ${second} There`, "stored", w.stored(), w.stored()[second] === "There");
  } finally { held.release(); }
  for (const end = Date.now() + 9000; Date.now() < end && !sent(one, a).some(e => e.status);) await nap(50);
  await nap(2500);
  const saw = w.stored();
  for (const [h, name, words, n] of [[one, first, "Here", a], [other, second, "There", z]] as const) {
    const l = await look(h.p), stored = saw[name] === words, box = stored ? words : await label(h.p).inputValue().catch(() => "no box");
    b.that(`${h === one ? "the held payload" : "the payload in between, at the end"}: ${name} ${words}`, EITHER, { status: sent(h, n).map(e => e.status), stored, line: l.count, box, said: l.said },
      stored ? !l.count : l.count === 1 && box === words);
  }
  b.that("the version in use", "the newest", saw, saw.inUse === saw.newest);
}
