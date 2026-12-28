// T276, the design: Lead offer, Test, Reading the reply, two texts with commas typed. Nothing new is to be seen.
// Written blind, from the order; the design parts are T271's (ready, news, plants, spoil, its rules), adapted. READ = Save the reading.
import type { Page } from "playwright";
import { afterEach, describe, it, vi } from "vitest";
import { noteBreak, picture, type Finding } from "./helpers/cms-design";
import { run, typeOver } from "./helpers/dyn-t03-rows";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { inWorld, notWhole, settle, T, WIDTHS, type Here, type World } from "./helpers/dyn-t253";
import { READ } from "./helpers/dyn-t267";
import { lastOf, newer, openReply, wait } from "./helpers/dyn-t271";
import { fresh, old, PLANT, read as readAll, readTop as readAllTop, REMEMBER, RULES, toMiddle, UNDO, type Rule } from "./helpers/dyn-t271-design";

process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;
type Case = Parameters<Parameters<typeof run>[1]>[0];
const N = JSON.stringify, FIELDS = ["headline", "subheadline"] as const, TEXT = "Based on your answers, the best for you is:";
const TYPED = { headline: TEXT, subheadline: "{response:a.b}, Fundera, Inc.", tracking_id: "{response:a.b}, {response:c.d}" };
const row = (field: string) => `[data-parse-field="${field}"]`, box = (field: string) => `${row(field)} [data-parse-input]`;
const shown = (p: Page, css: string) => p.locator(css).filter({ visible: true });
/** The names this test leaves in the page are its own. */
const mine = (code: string) => code.replaceAll("t267d", "t276d");

/** READING in the store, bid_source static, reload. SEAM: the rows' session writes it (helpers/dyn-t276.ts); joined when its commit stands. */
const setUp: (w: World, h: Here) => Promise<unknown> = async () => { throw new Error("SET-UP: the rows' helper dyn-t276 isn't joined yet"); };

/* ---------- the measures ---------- */
/** The shared reader calls a box by its label for machines, else by what is typed in it. Typed texts aren't words of the page: every box of the reading gets one name, and the same look of several boxes is said once. */
async function named(p: Page, found: Finding[]): Promise<Finding[]> {
  const names = await p.evaluate(`[...document.querySelectorAll("[data-parse-input]")].map(e => (e.getAttribute("aria-label") || e.getAttribute("placeholder") || e.value || "").slice(0, 40).replace(/\\s+/g, " ")).filter(Boolean)`) as string[], said = new Set<string>(), out: Finding[] = [];
  for (const f of found) { const name = f.rule === "Look" ? names.find(n => f.says.endsWith(`: ${n}`)) : undefined; if (name === undefined) { out.push(f); continue; }
    const says = `${f.says.slice(0, -name.length)}a box of the reading`; if (!said.has(says)) { said.add(says); out.push({ rule: f.rule, says }); } }
  return out;
}
const read = async (p: Page) => named(p, await readAll(p)), head = async (p: Page) => named(p, await readAllTop(p));
/** One screen read twice: as it is scrolled, and from the top of the page. Each is compared with its own reading before the first typing. */
interface Both { mid: Finding[]; head: Finding[] }
const both = async (p: Page): Promise<Both> => ({ mid: await read(p), head: await head(p) });
/** How far the page reaches under the window is judged from its top alone. */
const news = (before: Both, now: Partial<Both>): string[] => [...new Set([...fresh(before.mid, (now.mid ?? []).filter(f => !f.says.endsWith("under the window"))), ...fresh(before.head, now.head ?? [])])];
const rest = async (p: Page) => { await p.evaluate("document.activeElement?.blur?.()"); await p.mouse.move(2, 2); await settle(p); };
/** Headline in the middle of the window; when Subheadline doesn't stand whole then, Subheadline. */
async function place(p: Page) { await toMiddle(p, box("headline")); await rest(p); if (await notWhole(shown(p, box("subheadline")).first())) { await toMiddle(p, box("subheadline")); await rest(p); } }
/** The page's message in the corner goes by itself: noted, waited for, then the page is measured. */
async function quiet(c: Case, p: Page, comes = 0) { const all = shown(p, "#toast-container > *"); if (!await wait(async () => await all.count() > 0, comes)) return;
  c.note(`message in the corner: ${N(await all.allInnerTexts())}`); c.ok("the message in the corner still stands after 10 seconds", await wait(async () => !await all.count(), 10_000)); await settle(p); }

/** READING stands, every fold above Reading the reply open, both screens measured, nothing typed. */
async function ready(w: World, h: Here, say: string[], what: string): Promise<Both> {
  await setUp(w, h); await openReply(h.p); await place(h.p); const before = await both(h.p); old(say, what, [...before.mid, ...before.head]); await place(h.p); return before;
}
async function typeAll(p: Page) { for (const [field, words] of Object.entries(TYPED)) { const it = shown(p, box(field)).first(); await typeOver(p, it, words); await it.blur(); } await place(p); }
/** The two boxes as the page is scrolled now: once each, what is typed in them, whole and uncovered. */
async function hear(p: Page): Promise<string[]> {
  const bad: string[] = [];
  for (const field of FIELDS) { const rows = await shown(p, row(field)).count(), it = shown(p, box(field)); if (rows !== 1) bad.push(`${field} stands ${rows} times`); if (!await it.count()) { bad.push(`${field} has no box`); continue; }
    const says = await it.first().inputValue(), cut = await notWhole(it.first()); if (says !== TYPED[field]) bad.push(`${field} shows ${N(says)}`); if (cut) bad.push(`${field} isn't whole: ${cut}`); }
  return bad;
}
/** Whether a text is longer than its box, and whether the box then shows its beginning. */
const room = (p: Page) => p.evaluate(`[...document.querySelectorAll("[data-parse-input]")].filter(e => e.checkVisibility() && e.value).map(e => e.closest("[data-parse-field]")?.dataset.parseField + ": " + JSON.stringify(e.value) + " needs " + e.scrollWidth + " of " + e.clientWidth + " px, scrolled " + Math.round(e.scrollLeft)).join("; ")`) as Promise<string>;

/* ---------- each rule broken once, each box spoiled ---------- */
const OWN: Record<Rule, RegExp> = { "Layout": /no Save on the page/, "Minimal": /under the window/, "One place": /^One place . t276d twice stands there 2 times/, "Words": /This is a planted/, "Controls": /not an approved control: file/, "Look": /#ff69b4|17 ?px/, "Clear": /Save starts at/, "Phone and computer": /scrolls sideways|past the edge: wide/ };
const PUT_IN = `document.querySelectorAll("[data-t276d]").length + window.__t276dSaves.filter(([e, s]) => e.getAttribute("style") !== s).length`;
/** Each rule broken in the loaded page; red is only what is new against the page before the first typing. */
async function plants(c: Case, p: Page, what: string, before: Both, say: string[]) {
  const clean = news(before, { head: await head(p) }); if (clean.length) c.note(`${what}: new beside the plants: ${N(clean)}`); await p.evaluate(mine(REMEMBER));
  for (const rule of RULES) { let red: string | undefined, all: string[] = [], put = 0, why = "";
    try { await p.evaluate(mine(PLANT[rule])); put = await p.evaluate(PUT_IN) as number; all = news(before, { head: await head(p) }).filter(s => s.startsWith(`${rule} | `) && !clean.includes(s)); red = all.find(s => OWN[rule].test(s)); }
    catch (e) { why = String(e).slice(0, 150); } finally { await p.evaluate(mine(UNDO)); }
    say.push(`PLANT ${rule} | ${what} | ${(red ?? `NOT HEARD; heard instead ${N(all)} ${why}`).slice(0, 170)}`);
    c.ok(`${what}: ${rule}: the fault couldn't be put in`, put > 0, why); c.ok(`${what}: ${rule} broken isn't heard with its own message`, !!red, all); if (red) noteBreak(rule, `PLANTED on ${what}`, red.slice(rule.length + 3));
    c.is(`${what}: ${rule} taken out, the page reads as before`, news(before, { head: await head(p) }), clean);
  }
}
/** Headline spoiled three ways, at its place in the loaded page. */
async function spoil(c: Case, p: Page, what: string, say: string[]) {
  c.is(`${what}: the two boxes, nothing planted`, await hear(p), []);
  const ways: [Rule, string, string, RegExp][] = [
    ["One place", "Headline twice", `{ const two = e.cloneNode(true); two.dataset.t276d = "x"; e.after(two); }`, /^headline stands 2 times/],
    ["Clear", "Headline covered", `{ const r = i.getBoundingClientRect(); document.body.insertAdjacentHTML("beforeend", '<div data-t276d="x" style="position:fixed;z-index:99999;background:#fff;left:' + r.left + 'px;top:' + r.top + 'px;width:' + r.width + 'px;height:' + r.height + 'px"></div>'); }`, /^headline isn't whole: .*covered by/],
    ["Words", "Headline cut at its comma", `{ i.value = i.value.split(",")[0]; }`, /^headline shows "Based on your answers"$/]];
  for (const [rule, name, put, want] of ways) { let heard: string[] = [], why = "";
    const on = (await shown(p, row("headline")).first().elementHandle())!; await on.evaluate((e: any) => { (globalThis as any).__t276dWas = e.querySelector("[data-parse-input]").value; });
    try { await on.evaluate((e: any, code: string) => { new Function("e", "i", code)(e, e.querySelector("[data-parse-input]")); }, put); heard = await hear(p); } catch (e) { why = String(e).slice(0, 150); }
    finally { await p.evaluate(`document.querySelectorAll('[data-t276d="x"]').forEach(e => e.remove())`); await on.evaluate((e: any) => { const i = e.querySelector("[data-parse-input]"), was = (globalThis as any).__t276dWas; if (i.value !== was) i.value = was; }); }
    const red = heard.find(s => want.test(s)); say.push(`PLANT ${name} | ${what} | ${(red ?? `NOT HEARD; heard instead ${N(heard)} ${why}`).slice(0, 170)}`);
    c.ok(`${what}: ${name} isn't heard`, !!red, why || heard); if (red) noteBreak(rule, `PLANTED on ${what}, ${name}`, red.slice(0, 200));
    c.is(`${what}: ${name} taken out`, await hear(p), []);
  }
}

for (const width of WIDTHS) describe.skipIf(!hasSqlite)(`${width}px`, () => {
  afterEach(() => { vi.restoreAllMocks(); });
  const design = (name: string, body: (c: Case, say: string[]) => Promise<void>) => it(`T276 design ${name} ${width}`, async () => {
    const say: string[] = []; try { await run(`T276 design ${name} ${width}`, c => body(c, say)); } finally { if (say.length) console.log(say.map(s => `T276 ${s}`).join("\n")); } }, T);

  design("lead-offer-reply-text", (c, say) => inWorld(width, async (w, h) => {
    const p = h.p, before = await ready(w, h, say, `before typing ${width}`); await typeAll(p); await quiet(c, p); await place(p);
    const mid = await read(p); c.is("Headline and Subheadline, both whole on one picture", await hear(p), []); c.note(await room(p)); await picture(p, "lead-offer-reply-text");
    c.is("lead-offer-reply-text: new after typing", news(before, { mid, head: await head(p) }), []);
  }));

  design("reply-text-stored", (c, say) => inWorld(width, async (w, h) => {
    const p = h.p, before = await ready(w, h, say, `before typing ${width}`); await typeAll(p); const last = lastOf(w);
    await shown(p, READ).first().click({ timeout: 5000 }); c.ok("set-up: READ stored one new version", await wait(() => newer(w, last).length > 0, 10_000) && newer(w, last).length === 1, newer(w, last));
    await quiet(c, p, 2000); c.note(`said on the page after READ: ${N(await shown(p, "[role=status], [role=alert]").allInnerTexts())}`); await openReply(p); await place(p);
    const mid = await read(p); c.is("Headline and Subheadline after READ, both whole on one picture", await hear(p), []); c.note(await room(p)); await picture(p, "reply-text-stored");
    c.is("reply-text-stored: new after READ", news(before, { mid, head: await head(p) }), []);
  }));

  design("reply-untouched", (c, say) => inWorld(width, async (w, h) => { await ready(w, h, say, `untouched ${width}`); c.note(await room(h.p)); await picture(h.p, "reply-untouched"); }));

  // Its own world: no picture is taken after a fault was planted.
  design("lead-offer-reply-text, planted faults,", (c, say) => inWorld(width, async (w, h) => {
    const p = h.p, what = `lead-offer-reply-text ${width}`, before = await ready(w, h, [], what); await typeAll(p); await quiet(c, p); await place(p);
    await spoil(c, p, what, say); await plants(c, p, what, before, say);
  }));
});
