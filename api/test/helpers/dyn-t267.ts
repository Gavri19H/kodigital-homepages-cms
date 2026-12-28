// T267: a version being stored (HELD), the ways (a), (b), (d) into it, SAVE read and pressed at its place, the browser's QUESTION counted.
// Written blind, from the order. The world, LINE and the page's words are T253's; how a page is left is T254's.
import type { Page } from "playwright";
import { click } from "./dyn-t03-rows";
import { heard, look, notWhole, PRESS, settle, type Here, type Stored, type World } from "./dyn-t253";

export type Way = "a" | "b" | "d";
export const WAYS: readonly Way[] = ["a", "b", "d"];
export const WAY: Record<Way, string> = { a: "SAVE, SAVE again", b: "Save the reading, then SAVE twice", d: "There stores first, then SAVE twice" };
export const SAVE = PRESS.b, READ = "#lg-parse-save", LONGEST = 19_000;
const N = JSON.stringify, nap = (ms: number) => new Promise<void>(done => setTimeout(done, ms));

/* ---------- the QUESTION ---------- */
/** The kit's page accepts every dialog by itself: that listener goes, each question is counted and answered STAY. */
export function questions(p: Page): string[] {
  const asked: string[] = []; p.removeAllListeners("dialog");
  p.on("dialog", d => { asked.push(d.type()); d.dismiss().catch(() => {}); });
  return asked;
}
let serial = 0;
/** One reload, STAY to every question. It never finishes after STAY: started, not waited for, its error caught. */
export async function reloadStay(p: Page, asked: string[]): Promise<{ asked: string[]; gone: boolean }> {
  const from = asked.length, mark = `t267-${++serial}`; await p.evaluate(`window.__t267mark = ${N(mark)}`);
  const stands = async () => { try { return await p.evaluate("window.__t267mark") === mark; } catch { return true; } }; // between two pages: look again
  p.reload({ waitUntil: "commit", timeout: 8000 }).catch(() => {});
  let gone = false;
  for (const end = Date.now() + 8000; Date.now() < end && !gone && asked.length === from;) { gone = !await stands(); await nap(40); }
  if (!gone) { await nap(700); gone = !await stands(); }
  if (gone) await p.waitForLoadState("load").catch(() => {});
  return { asked: asked.slice(from), gone };
}

/* ---------- the version's POSTs, and the first one with Here held in the browser ---------- */
type Obj = Record<string, any>;
const parsed = (v: unknown): Obj => { try { return (typeof v === "string" ? JSON.parse(v) : v) ?? {}; } catch { return {}; } };
const zipIn = (schema: unknown) => String((parsed(schema).root?.children as Obj[] | undefined)?.find(k => k.name === "zip")?.label ?? "");
const keyIn = (reading: unknown) => String(parsed(reading).fields?.provider_id ?? "");
export interface Post { zip: string; key: string; status: number; url: string; body: string }
export interface Hold { posts: Post[]; story: string[]; held: () => boolean; late: () => boolean; release: () => void }
export async function hold(p: Page): Promise<Hold> {
  const posts: Post[] = [], story: string[] = [], of = new Map<unknown, Post>(); let held = false, late = false, since = 0, open = () => {};
  const isVersion = (method: string, url: string) => method === "POST" && /\/payload-schemas$/.test(new URL(url).pathname);
  p.on("request", r => { if (!isVersion(r.method(), r.url())) return; const body = r.postData() ?? "", b = parsed(body);
    const e = { zip: zipIn(b.schema_json), key: keyIn(b.carrier_parse_json), status: 0, url: r.url(), body }; posts.push(e); of.set(r, e); });
  p.on("response", r => { const e = of.get(r.request()); if (e) { e.status = r.status(); story.push(`answered ${e.status}`); } });
  await p.route(u => /\/payload-schemas$/.test(u.pathname), async route => {
    const r = route.request();
    if (!held && isVersion(r.method(), r.url()) && zipIn(parsed(r.postData()).schema_json) === "Here") {
      held = true; since = Date.now(); story.push("held");
      await new Promise<void>(done => { const t = setTimeout(() => { late = true; done(); }, LONGEST); open = () => { clearTimeout(t); done(); }; });
      story.push(`let go after ${Date.now() - since} ms`);
    }
    await route.fallback().catch(() => {});
  });
  return { posts, story, held: () => held, late: () => late, release: () => open() };
}

/* ---------- SAVE at its place ---------- */
export interface Button { there: boolean; off: boolean; hit: boolean; x: number; y: number; box: number[]; whole: string }
/** SAVE scrolled to the middle: off or on, itself at its middle point, size, and place against the window's left edge and Copy as code. */
export async function button(p: Page): Promise<Button> {
  const it = p.locator(SAVE).filter({ visible: true });
  if (await it.count().catch(() => 0) !== 1) return { there: false, off: false, hit: false, x: 0, y: 0, box: [], whole: "SAVE isn't there" };
  await it.evaluate((e: any) => e.scrollIntoView({ block: "center", behavior: "instant" })); await settle(p);
  const read = await it.evaluate((e: any) => { const d = e.ownerDocument, r = e.getBoundingClientRect(), one = (n: number) => Math.round(n * 2) / 2, x = r.left + r.width / 2, y = r.top + r.height / 2, at = d.elementFromPoint(x, y);
    const copy = [...d.querySelectorAll("button, a")].find((b: any) => b.checkVisibility() && b.innerText.trim() === "Copy as code"), c = copy?.getBoundingClientRect();
    return { off: e.matches(":disabled") || e.getAttribute("aria-disabled") === "true", hit: !!at && e.contains(at), x, y, box: [r.width, r.height, r.left, c ? c.left - r.left : -1, c ? c.top - r.top : -1].map(one) }; });
  return { there: true, ...read, whole: await notWhole(it) };
}
/** One press with the mouse at SAVE's middle, also when it is off. */
export async function pressAt(p: Page, story: string[]): Promise<Button> {
  const b = await button(p); if (!b.there || !b.hit) { story.push(`not pressed: ${b.there ? "something else lies at SAVE's middle" : "SAVE isn't there"}`); return b; }
  await p.mouse.click(b.x, b.y); story.push(`pressed at (${Math.round(b.x)}, ${Math.round(b.y)}), ${b.off ? "off" : "on"}`); await nap(400); return b;
}

/* ---------- the ways ---------- */
/** Every stored version by its number: zip's label, Partner key, in use. */
export const versions = (w: World) => (w.kit.database.prepare("SELECT s.version AS v, s.schema_json AS j, s.carrier_parse_json AS r, s.id = o.active_payload_schema_id AS used FROM leadgen_offer_payload_schemas s JOIN leadgen_offers o ON o.id = s.offer_id WHERE o.public_id = ? ORDER BY s.version").all(w.id) as Obj[])
  .map(r => ({ v: Number(r.v), zip: zipIn(r.j), key: keyIn(r.r), used: !!r.used }));
export interface State { way: Way; hold: Hold; asked: string[]; url: string; theirs: Stored; said: string[]; box: number[]; last: number }
/** Types Partner key on Reading the reply, as in T253's row 2. */
export async function partnerKey(p: Page, words: string) {
  const key = p.locator('[data-parse-field="provider_id"] [data-parse-input]').first(), tab = await key.locator("xpath=ancestor::*[@data-insp-tab][1]").getAttribute("data-insp-tab").catch(() => null);
  if (tab) await click(p, `[data-insp-tab-btn="${tab}"]`);
  for (const d of await key.locator("xpath=ancestor::details").all()) if (await d.getAttribute("open") === null) await d.locator(":scope > summary").click();
  await key.fill(words); await key.blur();
}
const until = async (good: () => boolean, ms: number) => { for (const end = Date.now() + ms; Date.now() < end && !good();) await nap(30); return good(); };
/**
 * Types Here, goes the way's own steps and presses until a POST with Here is HELD; stands on What it sends with zip open then.
 * `presses` = how often SAVE is still to be pressed for the row. Stops by name when nothing was held. Always end with `state.hold.release()`.
 */
export async function intoHeld(w: World, h: Here, way: Way): Promise<{ state: State; presses: number }> {
  const asked = questions(h.p), held = await hold(h.p); await h.type("Here");
  const theirs = way === "d" ? await w.there() : w.stored(), first = await button(h.p);
  if (!first.there || first.off || !first.hit || first.whole) throw new Error(`set-up: SAVE before the first press ${N(first)}`);
  const state: State = { way, hold: held, asked, url: h.p.url(), theirs, said: (await look(h.p)).said, box: first.box, last: versions(w).at(-1)!.v };
  let presses = 2;
  if (way === "b") {
    await partnerKey(h.p, "result.b"); await h.p.locator(READ).filter({ visible: true }).first().click(); held.story.push("Save the reading pressed");
    if (!await until(() => held.held() || !!held.posts.at(-1)?.status, 6000)) throw new Error("Nothing was held: Save the reading sent no version");
    await h.zip();
  }
  if (!held.held()) { await pressAt(h.p, held.story); presses--; }
  if (!await until(held.held, 6000)) throw new Error(`Nothing was held: ${held.story.join(", ")}`);
  return { state, presses };
}
const posts = (s: State) => s.hold.posts.filter(e => e.zip === "Here");
const common = async (h: Here, s: State): Promise<string[]> => { const bad: string[] = [], kept = await h.kept(), at = h.p.url();
  if (s.asked.length) bad.push(`QUESTION ${s.asked.length} times`);
  if (at !== s.url) bad.push(`the address is ${at}, not ${s.url}`);
  if (kept !== "Here") bad.push(`zip's Field label: ${kept}`);
  if (posts(s).length !== 1) bad.push(`${posts(s).length} POSTs with Here: ${N(posts(s).map(e => e.status))}`);
  return bad; };
/** While HELD: what is not as the page asks. */
export async function whileHeld(h: Here, s: State): Promise<string[]> {
  const b = await button(h.p), bad = await common(h, s), fresh = (await look(h.p)).said.filter(t => !s.said.includes(t));
  if (!s.hold.held() || s.hold.late() || posts(s)[0]?.status) bad.push("no longer held");
  if (!b.there) bad.push("SAVE isn't there"); else {
    if (!b.off) bad.push("SAVE is on");
    if (b.whole) bad.push(`SAVE isn't whole: ${b.whole}`);
    if (N(b.box) !== N(s.box)) bad.push(`SAVE's size and place ${N(b.box)}, not ${N(s.box)}`);
  }
  if (fresh.length) bad.push(`new words: ${N(fresh)}`);
  return bad;
}
/** Lets go and waits for the answer, the page at rest and SAVE on again (or 3 s). */
export async function letGo(h: Here, s: State) {
  s.hold.release(); await until(() => !!posts(s)[0]?.status, 8000);
  if (s.way === "d") for (const end = Date.now() + 1500; Date.now() < end && !(await look(h.p)).count;) await nap(50);
  await nap(700); for (const end = Date.now() + 3000; Date.now() < end;) { const b = await button(h.p); if (b.there && !b.off) break; await nap(100); }
}
/** After the answer: what is not as the page asks. A version POST without Here (the reading's own) is allowed its own version. */
export async function afterwards(w: World, h: Here, s: State): Promise<string[]> {
  const bad = await common(h, s), b = await button(h.p), l = await look(h.p), mine = versions(w).filter(v => v.v > s.last), here = mine.filter(v => v.zip === "Here");
  const own = s.hold.posts.length - posts(s).length, want = s.way === "d" ? 412 : 201;
  if (!b.there || b.off) bad.push(b.there ? "SAVE is still off" : "SAVE isn't there");
  if (posts(s)[0]?.status !== want) bad.push(`the answer ${posts(s)[0]?.status}, not ${want}`);
  if (own > (s.way === "b" ? 1 : 0)) bad.push(`${own} version POSTs without Here`);
  if (s.way === "d") { if (mine.length) bad.push(`new versions ${N(mine)}`); bad.push(...heard(l, "b", s.said)); }
  else {
    if (here.length !== 1 || mine.length !== 1 + own) bad.push(`new versions ${N(mine)}, not one with Here`);
    if (!here.at(-1)?.used || here.at(-1) !== mine.at(-1)) bad.push(`the version with Here isn't the newest and in use: ${N(mine)}`);
    if (s.way === "b" && here.at(-1)?.key !== "result.b") bad.push(`Partner key stored with Here: ${here.at(-1)?.key}`);
    if (l.count) bad.push(`LINE stands ${l.count} times`);
  }
  return bad;
}

/* ---------- planted ---------- */
// T254's: a later listener can't stop the page's own, so the two ways to ask are taken away.
export const SWALLOW = `(() => { const no = Event.prototype.preventDefault;
  Event.prototype.preventDefault = function () { if (this.type !== 'beforeunload') no.call(this); };
  Object.defineProperty(BeforeUnloadEvent.prototype, 'returnValue', { configurable: true, get() { return ''; }, set() {} }); })()`;
export const ALWAYS = "window.addEventListener('beforeunload', e => { e.preventDefault(); e.returnValue = 'x'; })";
/** SAVE put off or on by the test; what it was is kept in the page under the test's own name. */
export const turn = (p: Page, to: "off" | "on" | "back") => p.locator(SAVE).filter({ visible: true }).evaluate((e: any, to: string) => { const w = globalThis as any;
  if (to !== "back") w.__t267was = [e.disabled, e.getAttribute("aria-disabled")];
  const [off, aria] = to === "back" ? w.__t267was : [to === "off", null]; e.disabled = off; if (aria === null) e.removeAttribute("aria-disabled"); else e.setAttribute("aria-disabled", aria); }, to);
