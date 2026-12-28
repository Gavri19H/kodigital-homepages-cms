// T305.1: an auction's Offer rules: every line short, true and about the version that is picked (S0:OFFER-RULES-WORDS-OLD).
// Written from the page of the order alone, before any product code was read. Every test stands alone in a world of its own.
import { describe, expect, it } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { LINE, LONG, inRow, inWindow, lineCount, nameBox, notWhole, reds, row, said, short, until, withEvidence, world, type Page, type World } from "./helpers/dyn-t249";
import { rest, tell } from "./helpers/dyn-t257";
import { kept } from "./helpers/dyn-t262";
import { FOURTH, middle, redirect, seen } from "./helpers/dyn-t285";
import { NAMES, SETTINGS, TOOLS, measure, older, open, plantAll, read, top, type State } from "./helpers/dyn-t290";
import { HINTS, addWinter, EVENING, NEVER, ONLY, REFUSED, UNREAD, UNSURE, answer, check, dirty, foreign, hintFaults, measureNone, page, question, redLine, second, shot, spots, topFaults, type Open, type Way } from "./helpers/dyn-t305";

const N = JSON.stringify, FROM = "[S0:OFFER-RULES-WORDS-OLD]";
async function inWorld(name: string, width: number, run: (w: World, add: (from: string, faults: string[]) => void) => Promise<Page>) {
  const w = await world({ full: true }), wrong: string[] = []; let failed: unknown;
  try { await run(w, (from, faults) => { wrong.push(...faults.map(f => `${from}: ${f}`)); }).catch(e => { failed = e; }); } finally { await w.close(); }
  tell(`T305 | ${name} | ${width} | ${wrong.length ? "WRONG: " + wrong.join(" || ") : "ok"}${failed ? " | ENDED: " + String(failed).slice(0, 400) : ""}`);
  expect([...wrong, ...failed ? ["ended: " + String(failed)] : []], `${name} at ${width}`).toEqual([]);
}
type Add = (from: string, faults: string[]) => void;
const trial = (name: string, width: number, run: (o: Open, w: World, add: Add) => Promise<void>, before?: (w: World) => Promise<unknown>) => inWorld(name, width, async (w, add) => {
  await before?.(w); const o = await page(w, width); await withEvidence(o.p, `${name}-${width}`, () => run(o, w, add)); return o.p; });

/* ---------- T305.1 ---------- */
const onlyQuote = (width: number) => trial("1-line-1", width, async (o, w, add) => {
  await o.visit(); if (await o.p.locator("#lg-frr-quote").inputValue() !== w.quote) await o.choose("quote", w.quote);
  add("only the Quote", [...await hintFaults(o.p, HINTS.one), ...await dirty(o.p)]);
}, second);
const hints = (width: number) => trial("1-line-2", width, async (o, w, add) => {
  await o.visit(); await o.choose("quote", w.quote); await o.choose("funnel", { label: "Fresh start" }); add("Quote and Funnel", await hintFaults(o.p, HINTS.two));
  await o.choose("quote", ""); add("the Quote emptied", await hintFaults(o.p, HINTS.none));
}, second);
const picked = (width: number) => inWorld("1-line-3", width, async (w, add) => {
  const v = await second(w), o = await page(w, width), { p } = o; await withEvidence(p, `1-line-3-${width}`, async () => {
    await o.byHand("B"); add("B by hand", await topFaults(p, w.quote, v.b, EVENING)); tell(`T305 | gets | ${width} | ${o.net.gets.join(" ")}`);
    await o.choose("variant", { label: "A" }); add("then A by hand", await topFaults(p, w.quote, v.a, "No split selected"));
    await o.choose("variant", { label: "B" }); add("B again", await topFaults(p, w.quote, v.b, EVENING));
    for (const [id, label, split] of [[v.b, "B", EVENING], [v.a, "A", "No split selected"]] as const) {
      await o.visit(`&quote=${w.quote}&version=${id}`); const is = await p.locator("#lg-frr-variant").inputValue(); if (is !== id) add(`${label} by a link`, [`the list Variant holds ${N(is)}`]);
      add(`${label} by a link`, [...await topFaults(p, w.quote, id, split), ...await dirty(p)]); }
  }); return p;
});
const toRules = (width: number) => trial("1-line-4", width, async (o, w, add) => {
  const { p } = o; await o.byHand("B"); check(await row(p, ONLY).count() === 1, "SET-UP: B's own rule stands in the list", await row(p, ONLY).count());
  const link = p.getByRole("link", { name: TOOLS, exact: true }).filter({ visible: true }); if (await link.count() !== 1) { add("the link", [`stands there ${await link.count()} times`]); return; }
  await middle(link); await link.click(); await p.waitForLoadState("domcontentloaded"); await rest(o.h, 4000);
  const at = new URL(p.url()), own = await until(p, () => spots(p, ONLY), l => l.length > 0, 4000), other = await spots(p, "Winter"); tell(`T305 | opened | ${width} | ${at.pathname}${at.search}`);
  if (!at.pathname.endsWith("/dyn/r6-p16/scr-funnel-offer-rules")) add("pressed", [`opens ${at.pathname}${at.search}, not Funnel rules`]);
  if (!own.length || other.length) add("the page that opens", [`shows B's rule ${own.length} times, A's rule ${other.length} times`]);
}, second);

/* ---------- T305.2 ---------- */
const rowsOf = (w: World) => kept(w).map(r => `${r.rule_name} ${r.priority} ${r.status === "active" ? "Active" : "Disabled"}`).sort().join(" / ");
/** The list on the page holds the store's rules, each with its state. */
async function listIs(p: Page, w: World): Promise<string[]> {
  const now = async () => (await seen(p)).map(s => `${s.title || s.name} ${/\d+/.exec(s.priority)?.[0] ?? "?"} ${s.label}`).sort().join(" / "), l = await until(p, now, x => x === rowsOf(w), 4000);
  return l === rowsOf(w) ? [] : [`the list shows ${l}, stored is ${rowsOf(w)}`];
}
const PRESSES = [["Disable", "Winter"], ["Enable", LONG], ["Duplicate", "No renters"], ["Delete", "No renters"], ["Delete in the window", "Winter"]] as const;
async function press(o: Open, what: string, name: string, twice = false): Promise<string[]> {
  const { p } = o, from = p.asked.length, out: string[] = [];
  if (what.endsWith("window")) { await middle(inRow(p, name, "Edit")); await inRow(p, name, "Edit").click(); await nameBox(p).waitFor(); await until(p, () => nameBox(p).inputValue(), v => v === name, 3000); await inWindow(p, "Delete").click(); }
  else { const b = inRow(p, name, what); await middle(b); if (twice && what !== "Delete") await b.dblclick(); else await b.click(); }
  if (what.startsWith("Delete")) { const q = await question(p, name, from); if (q.how !== "page") out.push(`Delete asks in the ${q.how === "browser" ? "browser's own window: " + N(q.words) : "page nothing"}`);
    if (q.how === "page") { if (twice) await answer(p, "yes").dblclick(); else await answer(p, "yes").click(); } }
  return out;
}
const asks = (width: number) => trial("2-line-1", width, async (o, w, add) => {
  const { p } = o, before = rowsOf(w); await o.byHand();
  for (const where of ["row", "window"] as const) {
    const from = p.asked.length;
    if (where === "row") { await middle(inRow(p, "Winter", "Delete")); await inRow(p, "Winter", "Delete").click(); }
    else { if (!await row(p, "Winter").count()) { await addWinter(w); await o.quick(); }
      await inRow(p, "Winter", "Edit").click(); await nameBox(p).waitFor(); await until(p, () => nameBox(p).inputValue(), v => v === "Winter", 3000); await inWindow(p, "Delete").click(); }
    const q = await question(p, "Winter", from); if (q.how !== "page") { add(where, [`Delete asks in the ${q.how === "browser" ? "browser's own window: " + N(q.words) : "page nothing"}`]); await rest(o.h, 2000); continue; }
    if (!q.words.includes("Delete “Winter”?")) add(where, [`the question reads ${N(q.words)}`]); if (where === "row") await shot(p, "question");
    await answer(p, "no").click(); await rest(o.h, 2000); if ((await spots(p, "Delete “Winter”?")).length) add(where, ["the question still stands there after Cancel"]);
    if (o.h.writes().length) add(where, [`Cancel sends ${o.h.writes().length} requests`]); if (rowsOf(w) !== before) add(where, [`stored after Cancel: ${rowsOf(w)}`]);
    if (where === "window" && await inWindow(p, "Cancel").count()) await inWindow(p, "Cancel").click(); add(where + ", after Cancel", await listIs(p, w));
  }
});
const works = (width: number) => trial("2-line-2", width, async (o, w, add) => {
  const { p } = o; await o.byHand(); add("Disable", await press(o, "Disable", "Winter")); await rest(o.h, 4000); add("Delete", await press(o, "Delete", "No renters")); await rest(o.h, 4000);
  add("before the reload", await listIs(p, w)); await o.byHand(); add("after the reload", await listIs(p, w));
  if (w.one(w.winter)?.status !== "disabled") add("the store", [short(w.one(w.winter))]); if (kept(w).some(r => r.public_id === w.renters)) add("the store", ["No renters is still there"]);
  if (await row(p, "No renters").count()) add("after the reload", ["No renters stands in the list"]); add("both", await foreign(p));
});
const refusals = (width: number) => trial("2-line-3", width, async (o, w, add) => {
  const { p } = o, was = rowsOf(w); for (const [i, [what, name]] of PRESSES.entries()) {
    o.net.way = "right"; await o.quick(); o.net.way = "refused"; o.net.status = [422, 400, 404, 422, 400][i]!; const n = o.h.writes().length;
    add(what, await press(o, what, name)); add(`${what} refused with ${o.net.status}`, await redLine(p, REFUSED, 2500)); await rest(o.h, 1500); if (what === "Disable") { await top(p); const l = p.getByText(REFUSED, { exact: true }).filter({ visible: true }).first(); if (await l.count() && ((await l.boundingBox())?.y ?? 0) > (width === 390 ? 800 : 860)) await middle(l); await shot(p, "refused"); }
    if (o.h.writes().length !== n + 1) add(what, [`${o.h.writes().length - n} requests`]); if (rowsOf(w) !== was) add(what, [`stored: ${rowsOf(w)}`]);
    if (what.endsWith("window") && await inWindow(p, "Cancel").count()) await inWindow(p, "Cancel").click(); add(what, await listIs(p, w));
  }
});
const lost = (width: number, way: Way) => trial("2-line-4-" + way, width, async (o, w, add) => {
  const { p } = o; for (const [what, name] of PRESSES) {
    o.net.way = "right"; await o.quick(); const was = rowsOf(w), label = `${what}, ${way === "lost" ? "stored" : "not stored"}`; o.net.way = way;
    add(label, await press(o, what, name)); add(label, await redLine(p, UNSURE, 2500)); await rest(o.h, 1500);
    if ((rowsOf(w) === was) !== (way === "dropped")) add(label, [`SET-UP: stored is ${rowsOf(w)}`]);
    if (what.endsWith("window") && await inWindow(p, "Cancel").count()) await inWindow(p, "Cancel").click(); add(label, await listIs(p, w));
  }
});
const twice = (width: number) => trial("2-twice", width, async (o, w, add) => {
  await o.byHand(); for (const [what, name] of [["Disable", "Winter"], ["Delete", "No renters"]] as const) {
    const n = o.h.writes().length; o.net.way = "held"; add(what, await press(o, what, name, true)); await until(o.p, () => o.net.waiting.length, x => x > 0, 4000); await o.p.waitForTimeout(500);
    o.net.way = "right"; o.net.release(); await rest(o.h, 4000); if (o.h.writes().length !== n + 1) add(what, [`two quick presses send ${o.h.writes().length - n} requests`]); add(what, await listIs(o.p, w)); }
  if (w.one(w.winter)?.status !== "disabled") add("Disable", [`stored: ${short(w.one(w.winter))}`]);
});
const elsewhere = (width: number) => trial("2-elsewhere", width, async (o, w, add) => {
  await o.byHand(); const before = await reds(o.p); await w.there({ priority: 2 }); await middle(inRow(o.p, "Winter", "Disable")); await inRow(o.p, "Winter", "Disable").click();
  const no = await said(o.p, LINE, "row", before); if (no) add("changed in another window", [no]); if (w.one(w.winter)?.status !== "active") add("the store", [short(w.one(w.winter))]);
});

/* ---------- T305.3 ---------- */
const BANK = "Straight to the bank", rowWith = (p: Page, name: string) => p.locator("[data-frr-row]").filter({ hasText: name, visible: true }); // its note may stand in the name's element
async function withLink(w: World) { // a redirect that can redirect: it carries no note
  await redirect(w); const at = w.s.db.prepare("SELECT v.public_id AS id FROM leadgen_funnel_rules r JOIN leadgen_funnel_variants v ON v.id = r.variant_id WHERE r.public_id = ?").get(w.winter) as { id: string };
  const offer = await w.s.send("POST", "/offers", { offer_name: "Bank loan", activity: "quote_funnel", vertical: "finance", placements: ["default"], offer_type: "cpl", conversion_tracking_method: "s2s_postback", calls_provider_api: false,
    bid_source: "static", static_bid_value: 5, cap_enabled: false, banner_url_template: "https://bank.example/go", status: "active" });
  w.s.db.prepare("UPDATE leadgen_offers SET banner_url_template = 'https://bank.example/go' WHERE offer_name = 'Bank loan'").run();
  await w.s.send("POST", `/variants/${at.id}/rules`, { rule_name: BANK, rule_type: "redirect_direct_offer", priority: 11, status: "active", match_mode: "all", conditions_json: { groups: [] }, target_offer_id: offer.id, redirect_pct: 100 });
}
const never = (width: number) => trial("3-line-1", width, async (o, w, add) => {
  const { p } = o; await o.byHand(); check(await rowWith(p, FOURTH).count() === 1 && await rowWith(p, BANK).count() === 1, "SET-UP: the two redirects stand in the list", rowsOf(w));
  const it = rowWith(p, FOURTH).getByText(NEVER, { exact: true }).filter({ visible: true }), n = await it.count(), rows = (await p.locator("[data-frr-row]").filter({ visible: true }).allInnerTexts()).filter(t => /never redirects/i.test(t));
  await middle(rowWith(p, FOURTH)); if (n !== 1) add("its row", [`the note stands there ${n} times; the row reads ${N((await rowWith(p, FOURTH).innerText()).replace(/\s+/g, " "))}`]);
  else { const cut = await notWhole(it), lines = await lineCount(it); if (cut) add("the note", [`not whole: ${cut}`]); if (lines !== 1) add("the note", [`on ${lines} lines`]); }
  if (rows.length !== 1) add("the list", [`${rows.length} rows carry a note`]); if (await rowWith(p, FOURTH).locator("button").filter({ hasText: /^\s*Disable\s*$/, visible: true }).count() !== 1) add("its row", ["no button Disable"]);
  await shot(p, "never-redirects");
}, withLink);

/** ‘Not loaded.’ with Retry beside it, once, between the lists and the rules; no Split, no In the funnel; the rules stay. */
async function unread(p: Page): Promise<string[]> {
  const out = await redLine(p, UNREAD, 5000), s = await spots(p, UNREAD), b = await spots(p, "Retry"), box = async (css: string) => await p.locator(css).filter({ visible: true }).first().boundingBox();
  if (b.length !== 1) out.push(`Retry stands there ${b.length} times`); else if (s[0] && (Math.abs((s[0].top + s[0].bottom) / 2 - (b[0]!.top + b[0]!.bottom) / 2) > 6 || b[0]!.left <= s[0].left)) out.push(`Retry isn't beside the line: ${N([s[0], b[0]])}`);
  const above = await box("#lg-frr-variant"), below = await box("[data-frr-row]"); if (s[0] && above && below && (s[0].top < above.y + above.height - 1 || s[0].bottom > below.y + 1)) out.push("the line isn't between Variant and the rules");
  for (const n of ["Split", "In the funnel", SETTINGS, TOOLS]) if ((await spots(p, n)).length) out.push(`${N(n)} still stands there`);
  const rows = await p.locator("[data-frr-row]").filter({ visible: true }).count(); if (rows !== 3) out.push(`${rows} rules in the list instead of 3`); return out;
}
async function notLoaded(o: Open, by: "server" | "browser") { o.net.top = by; await o.byHand(); check(o.net.failed.length, "SET-UP: the request of Split and In the funnel failed", o.net.gets); await top(o.p); }
const retry = async (o: Open, add: Add) => { const b = o.p.locator("button").filter({ hasText: /^\s*Retry\s*$/, visible: true }), n = o.net.failed.length + o.net.gets.length; if (await b.count() !== 1) { add("Retry", [`the button stands there ${await b.count()} times`]); return false; }
  await b.click(); await until(o.p, () => o.net.failed.length + o.net.gets.length, x => x > n, 3000); await rest(o.h, 3000); if (o.net.failed.length + o.net.gets.length === n) add("Retry", ["asks for nothing"]); return true; };
const links = (width: number) => trial("3-line-2", width, async (o, _w, add) => { await notLoaded(o, "server"); add("the server's error", await unread(o.p)); await shot(o.p, "links-not-loaded"); await notLoaded(o, "browser"); add("no answer", await unread(o.p)); });
const again = (width: number) => trial("3-line-3", width, async (o, _w, add) => { await notLoaded(o, "server"); add("at first", await unread(o.p)); for (const by of ["browser", "server"] as const) { o.net.top = by; if (await retry(o, add)) add(`Retry, ${by}`, await unread(o.p)); } });
const comes = (width: number) => trial("3-line-4", width, async (o, w, add) => { const { p } = o; await notLoaded(o, "server"); add("at first", await unread(p)); o.net.top = ""; if (!await retry(o, add)) return;
  const t = await read(p, NAMES); for (const i of [3, 4]) if (t.rows[i]!.copies !== 1) add("Retry", [`the name ${NAMES[i]} stands there ${t.rows[i]!.copies} times`]);
  if (t.links[0]!.words !== SETTINGS || t.links[1]!.words !== TOOLS) add("Retry", [`the links: ${N(t.links)}`]); for (const s of [UNREAD, "Retry"]) if ((await spots(p, s)).length) add("Retry", [`${N(s)} still stands there`]); add("Retry", [...await foreign(p), ...await listIs(p, w)]); });

/* ---------- the design ---------- */
const design = (state: State, width: number) => inWorld(`design-${state}`, width, async (w, add) => { const { p } = await open(w, width, state); await shot(p, state);
  const all = state === "offer-rules-none" ? await measureNone(p) : await measure(p, state); for (const f of all.filter(older)) tell(`T305 | OLDER | ${state} ${width} | ${f.rule}: ${f.says.slice(0, 160)}`); add("design", all.filter(f => !older(f)).map(f => `${f.rule}: ${f.says}`)); return p; });

describe.skipIf(!hasSqlite).each([390, 1280])("%ipx", width => {
  it(`T305.1 line 1: only the Quote picked: ‘${HINTS.one}’, no Split, no In the funnel ${FROM}`, () => onlyQuote(width));
  it(`T305.1 line 2: the funnel picked: ‘${HINTS.two}’; the Quote emptied: ‘${HINTS.none}’ ${FROM}`, () => hints(width));
  it(`T305.1 line 3: Split and both links belong to the picked version, by hand and by a link ${FROM}`, () => picked(width));
  it(`T305.1 line 4: with a split the link opens the Funnel rules of that version ${FROM}`, () => toRules(width));
  it(`T305.2 line 1: Delete asks ‘Delete “Winter”?’ in the row and in the rule's window, Cancel keeps the rule ${FROM}`, () => asks(width));
  it(`T305.2 line 2: Disable and Delete, reload: one is Disabled, the other gone ${FROM}`, () => works(width));
  it(`T305.2 line 3: each press refused: ‘${REFUSED}’, no word of the server ${FROM}`, () => refusals(width));
  it(`T305.2 line 4: each press without an answer, nothing stored: ‘${UNSURE}’, the list shows what is stored ${FROM}`, () => lost(width, "dropped"));
  it(`T305.2 line 4: each press without an answer, but stored: ‘${UNSURE}’, the list shows what is stored ${FROM}`, () => lost(width, "lost"));
  it("T305.2 two quick presses on Disable and on the question's Delete send one request [ONE-PAGE 3]", () => twice(width));
  it("T305.2 leave alone: ‘Changed in another window. …’ under the rule's row [T249]", () => elsewhere(width));
  it(`T305.3 line 1: ‘${NEVER}’ whole on one line in its row, Disable stays, no other note ${FROM}`, () => never(width));
  it(`T305.3 line 2: ‘${UNREAD}’ with Retry once in the place of Split and In the funnel, the rules stay ${FROM}`, () => links(width));
  it(`T305.3 line 3: Retry fails again: the same line, once ${FROM}`, () => again(width));
  it(`T305.3 line 4: Retry works: Split and In the funnel stand there, the red line is gone ${FROM}`, () => comes(width));
  for (const state of ["offer-rules", "offer-rules-none", "offer-rules-not-loaded"] as const) it(`T305 design ${state}: the measured rules [DESIGN.md]`, () => design(state, width));
  it("T305 design planted faults: each of the eight rules goes red on offer-rules [DESIGN.md]", () => inWorld("planted", width, async (w, add) => { const { p } = await open(w, width, "offer-rules"); add("planted", await plantAll(p, width)); return p; }));
});
