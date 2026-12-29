// T268.1: an auction's Offer rules, a list that can't be read says so in red and the rules seen before stay (S0:RULES-LIST-500-EMPTY).
// Written from the page of the order alone, before any product code was read. The design (390 and 1280) stands in the second half.
import { exactWait } from "./helpers/page-ready";
import { describe, expect, it } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { LONG, answers, check, here, inRow, lineCount, look, nameBox, picture, planted, row, settle, until, withEvidence, world, type Here, type Page } from "./helpers/dyn-t249";
import { list, newButton, newRule, note, postFaults, rest, tell } from "./helpers/dyn-t257";
import { asked, cancel, kept, lostSave, open, saveRule, stored, unwatch, windowGone, type Open } from "./helpers/dyn-t262";
import { LINE, TOP, added, facts, firstFaults, judge, laterFaults, lists, pick, standIn, stood, wellFaults, where, type Facts, type Lists, type Way } from "./helpers/dyn-t268";

// T342.1 distinguishes a refused press from an edit that can be copied.
const CHANGED = "Changed in another window. Reload, then try again.";
const N = JSON.stringify, BOTH = { Winter: 1, "No renters": 1 };
type Want = Record<string, number>;
const FIRST: Record<string, Way> = { "a": "unread", "a server words": "server words", "b": "html", "c": "cut", "d {}": "{}", "d items {}": "items {}", "e": "never" };
const STATUS: Record<Way, number> = { well: 200, unread: 500, "server words": 500, html: 500, cut: 200, "{}": 200, "items {}": 200, never: 0 };

/** One trial: prints a line for each step and keeps every fault to the end. */
function book(place: string, width: number, h: Here, l: Lists) {
  const { p, w } = h, all: string[] = []; let from = 0, wrote = 0;
  return { all, async step(name: string, before: string[], names: string[], say: (f: Facts, got: Want) => string[], more: () => string[] = () => []) {
    const { f, faults } = await judge(p, before, names, say); faults.push(...more());
    const reads = l.given.length - from, writes = h.writes().slice(wrote);
    tell(`T268 | ${place} | ${width} | ${name} | list: ${l.said(from)} | reads ${reads} | writes ${writes.map(e => `${e.method} ${e.status || "no answer"}`).join(", ") || "none"} | rows: ${f.texts.map(t => t.slice(0, 45)).join(" / ") || "none"} | LINE ${where(f)} | other red: ${N(f.others)} | stored: ${stored(w)} | ${faults.length ? "WRONG: " + faults.join(" || ") : "ok"}`);
    if (faults.length) await picture(p, `red-${place.replace(/\W+/g, "-")}-${name.replace(/\W+/g, "-").slice(0, 30)}`);
    all.push(...faults.map(x => `${name}: ${x}`)); from = l.given.length; wrote = h.writes().length; return f;
  } };
}
/** The list's GET came and got the answer of this trial. */
async function given(h: Here, l: Lists, way: Way, from: number) {
  await until(h.p, () => l.given.slice(from), g => g.length > 0 && g.every(x => x.way === "never" || x.status), 6000); const got = l.given.slice(from);
  check(got.length && got.every(g => g.way === way && g.status === STATUS[way]), `SET-UP: the list's GET was asked and got the answer "${way}"`, [got, h.log.slice(-6).map(e => `${e.method} ${e.path} ${e.status}`)]);
  if (way === "never") await exactWait(h.p, Math.max(0, got[0]!.at + 16_000 - Date.now())); else await rest(h, 4000);
}

async function first(place: string, width: number) {
  const w = await world(), way = FIRST[place]!; let l!: Lists;
  try {
    const h = await here(w, width, async p => { await answers(w.s, p, () => false); l = await lists(w, p, way); }), { p } = h;
    await withEvidence(p, `place-${place.replace(/\W+/g, "-")}`, async () => {
      const b = book(place, width, h, l); check(N(kept(w).map(r => r.rule_name)) === N(["Winter", "No renters"]), "SET-UP: Winter and No renters are stored", stored(w));
      const before = await pick(h); await given(h, l, way, 0); await b.step("first reading", before, [], firstFaults);
      if (way === "unread" || way === "server words") {
        l.way = "well"; const from = l.given.length; await pick(h); await given(h, l, "well", from);
        const f = await b.step("reload, read well", before, Object.keys(BOTH), (f, got) => wellFaults(f, got, BOTH));
        check(!f.rows || f.tables + f.heads > 0 && f.add === 1, "SET-UP: on the good list the test sees a table and + New rule", f);
      }
      expect(b.all, `T268.1 row 1 (${place}) at ${width}`).toEqual([]);
    });
  } finally { await w.close(); }
}

/** Both rules stand, read well; from here on the list's GET is answered as the trial says. */
async function later(place: string, width: number, run: (o: Open, l: Lists, b: ReturnType<typeof book>, before: string[]) => Promise<void>) {
  const w = await world();
  try {
    const o = await open(w, width), { p, h } = o; await unwatch(p); p.on("dialog", d => { void d.accept().catch(() => {}); }); const l = await lists(w, p);
    await withEvidence(p, `place-${place}`, async () => {
      const before = (await facts(p, [])).others, was = await facts(p, before), got = await list(p, Object.keys(BOTH));
      check(!wellFaults(was, got, BOTH).length && !was.count, "SET-UP: Winter and No renters both stand in the list, no LINE", [was, got]);
      const b = book(place, width, h, l); await run(o, l, b, before); expect(b.all, `T268.1 (${place}) at ${width}`).toEqual([]);
    });
  } finally { await w.close(); }
}
/** The rows are gone, a fault that is in the book already: the list is read well once more, so that the next step is tried too. */
async function again(o: Open, l: Lists, name: string, b: { all: string[] }) {
  if (await row(o.p, name).count() === 1 && await newButton(o.p).count() === 1) return; check(b.all.length, `SET-UP: ${name} stands in the list`, (await facts(o.p, [])).texts);
  const way = l.way; l.way = "well"; await pick(o.h); await until(o.p, () => row(o.p, name).count(), Boolean, 6000); await rest(o.h, 3000); l.way = way; tell(`T268 | the rows were gone: page loaded again, ${name} stands there ${await row(o.p, name).count()} times`);
}
/** `press`, then every write has its answer and the list was asked with this trial's answer. */
// T305.2 asks for confirmation before sending the DELETE.
async function deleteRenters(p: Page) {
  await inRow(p, "No renters", "Delete").click();
  await p.getByRole("dialog", { name: "Delete “No renters”?" }).getByRole("button", { name: "Delete", exact: true }).click();
}

async function press(o: Open, l: Lists, act: () => Promise<unknown>) {
  const from = l.given.length, sent = o.h.writes().length; await act();
  await until(o.p, () => o.h.writes().slice(sent), x => x.length > 0 && x.every(e => e.status), 6000); check(o.h.writes().length > sent && o.h.writes().slice(sent).every(e => e.status), "SET-UP: the press was sent and answered", asked(o.h)); await given(o.h, l, l.way, from);
}
const says = (f: Facts, name: string, word: "active" | "disabled") => { const t = f.texts.find(t => t.startsWith(name + " ")) ?? f.texts.find(t => t.includes(name)) ?? "", is = /\bdisabled\b/i.test(t) ? "disabled" : /\bactive\b/i.test(t) ? "active" : "neither"; return is === word ? [] : [`${name}'s row says ${is}, not ${word}: ${t.slice(0, 120)}`]; };

const PLACES: Record<string, (width: number) => Promise<void>> = {
  f: width => later("f", width, async (o, l, b, before) => {
    const { p, h, w, c } = o, names = [...Object.keys(BOTH), "Autumn"], both: Want = { ...BOTH, Autumn: 0 }, patches = () => h.writes().filter(e => e.method === "PATCH"); l.way = "unread";
    await press(o, l, () => inRow(p, "Winter", "Disable").click());
    await b.step("Disable", before, names, (f, got) => [...laterFaults(f, got, both), ...says(f, "Winter", "disabled")], () => w.one(w.winter)!.status === "disabled" ? [] : [`stored: Winter is ${w.one(w.winter)!.status}`]);
    await again(o, l, "Winter", b);
    // both clicks at the same spot while the first one's request is held
    const at = inRow(p, "Winter", "Enable"); await at.scrollIntoViewIfNeeded(); await settle(p); const q = (await at.boundingBox())!, x = q.x + q.width / 2, y = q.y + q.height / 2;
    await press(o, l, async () => { c.hold = true; c.held = false; await p.mouse.click(x, y); await until(p, () => c.held, Boolean, 6000); check(c.held, "SET-UP: Enable's request is held", asked(h));
      await p.mouse.click(x, y); await p.waitForTimeout(400); check(w.one(w.winter)!.status === "disabled", "SET-UP: both clicks came before the first answer", stored(w)); c.go(); });
    await b.step("Enable twice", before, names, (f, got) => [...laterFaults(f, got, both), ...says(f, "Winter", "active")], () => [...w.one(w.winter)!.status === "active" ? [] : [`stored: Winter is ${w.one(w.winter)!.status}`],
      ...patches().length === 2 && patches().every(e => e.status < 300) ? [] : [`two good PATCHes in all wanted, saw ${asked(h)}`]]);
    await again(o, l, "Winter", b);
    let shut = false; await newRule(p); await nameBox(p).fill("Autumn"); await press(o, l, async () => { await saveRule(p); }); shut = await windowGone(p);
    await b.step("New rule Autumn", before, names, (f, got) => laterFaults(f, got, both), () => [...postFaults(h, "Autumn"), ...kept(w).filter(r => r.rule_name === "Autumn").length === 1 ? [] : [`stored: Autumn once wanted, saw ${stored(w)}`], ...shut ? [] : ["the window stays open after Save rule"]]);
    if (!shut) await cancel(o); await again(o, l, "No renters", b);
    l.way = "well"; await press(o, l, () => inRow(p, "No renters", "Duplicate").click());
    const want: Want = {}; for (const r of kept(w)) want[r.rule_name] = (want[r.rule_name] ?? 0) + 1;
    await b.step("read well, Duplicate No renters", before, Object.keys(want), (f, got) => wellFaults(f, got, want), () => kept(w).length === 4 ? [] : [`stored: four rules wanted, saw ${stored(w)}`]);
  }),
  g: width => later("g", width, async (o, l, b, before) => {
    const { p, h, w } = o; await h.edit("Winter"); await nameBox(p).fill("Winter two"); l.way = "never"; await press(o, l, () => saveRule(p));
    check(h.writes().length === 1 && h.writes()[0]!.status < 300, "SET-UP: the Save itself is answered well", asked(h)); const want = { "Winter two": 1, "No renters": 1, Winter: 0 };
    await b.step("Save answered, the list never, 16 s", before, Object.keys(want), (f, got) => laterFaults(f, got, want), () => w.one(w.winter)!.rule_name === "Winter two" && kept(w).length === 2 ? [] : [`stored: Winter two and No renters wanted, saw ${stored(w)}`]);
  }),
  h: width => later("h", width, async (o, l, b, before) => {
    const { p, h, w } = o; l.way = "unread"; await press(o, l, () => deleteRenters(p)); const gone = () => stored(w) === "Winter, eligibility, 1, active" ? [] : [`stored: only Winter wanted, saw ${stored(w)}`];
    await b.step("Delete No renters", before, Object.keys(BOTH), (f, got) => laterFaults(f, got, BOTH), gone);
    l.way = "well"; const from = l.given.length, want = { Winter: 1, "No renters": 0 }; await pick(h); await given(h, l, "well", from);
    await b.step("reload, read well", before, Object.keys(want), (f, got) => wellFaults(f, got, want), gone);
  }),
  i: width => later("i", width, async (o, l, b, before) => {
    const { p, h, w } = o; await newRule(p); await nameBox(p).fill("Spring"); await lostSave(o, false); const from = l.given.length; l.way = "unread"; await cancel(o); await given(h, l, "unread", from); const want = { ...BOTH, Spring: 0 };
    await b.step("Spring's Save lost, Cancel", before, Object.keys(want), (f, got) => laterFaults(f, got, want), () => kept(w).filter(r => r.rule_name === "Spring").length === 1 ? [] : [`stored: Spring once wanted, saw ${stored(w)}`]);
  }),
  j: width => later("j", width, async (o, l, b, before) => {
    const { p, h, w } = o; await h.edit("Winter"); await nameBox(p).fill("Winter two"); await lostSave(o, false); let from = l.given.length; l.way = "unread"; await cancel(o); await given(h, l, "unread", from);
    const old = { ...BOTH, "Winter two": 0 }, now = { "Winter two": 1, "No renters": 1, Winter: 0 }, names = Object.keys(now);
    await b.step("Winter two's Save lost, Cancel", before, Object.keys(old), (f, got) => laterFaults(f, got, old), () => w.one(w.winter)!.rule_name === "Winter two" ? [] : [`stored: ${stored(w)}`]);
    if (await row(p, "Winter").count() !== 1) { b.all.push("Edit in Winter's row can't be tried: the row isn't there"); tell(`T268 | j | ${width} | first Edit | WRONG: Winter's row isn't there to press`); return; }
    l.way = "well"; from = l.given.length; await inRow(p, "Winter", "Edit").click(); await until(p, () => l.given.length, n => n > from, 3000); await rest(h, 4000);
    const read = l.given.length - from; let f = await b.step("first Edit", before, names, (f, got) => [...wellFaults(f, got, now), ...f.open ? ["the first Edit opened the window"] : []], () => read ? [] : ["the first Edit didn't read the list"]);
    if (f.open) await cancel(o); if (await row(p, "Winter two").count() !== 1) { b.all.push("the second Edit can't be tried: no row Winter two"); return; }
    await inRow(p, "Winter two", "Edit").click(); const name = await until(p, async () => await nameBox(p).isVisible() ? await nameBox(p).inputValue() : "no window", v => v === "Winter two", 4000);
    await b.step("second Edit", before, [], f => f.count ? [`LINE stands there ${f.count} times`] : [], () => name === "Winter two" ? [] : [`Rule name says "${name}", not Winter two`]);
  }),
  // LINE stands as long as the list hasn't been read well, also after a press that is refused
  k: width => later("k", width, async (o, l, b, before) => {
    const { p, h, w, a } = o, names = [...Object.keys(BOTH), "Autumn", "Other", "Spring"], both: Want = { ...BOTH, Autumn: 0, Other: 0, Spring: 0 }; l.way = "unread";
    const once = (name: string, n: number) => kept(w).filter(r => r.rule_name === name).length === n ? [] : [`stored: ${name} ${n} times wanted, saw ${stored(w)}`];
    const save = async (name: string) => { await newRule(p); await nameBox(p).fill(name); await press(o, l, () => saveRule(p)); const shut = await windowGone(p); if (!shut) await cancel(o); return shut ? [] : ["the window stays open after Save rule"]; };
    /** One press that is refused with `status`; `then`, and no reading may follow. */
    const refused = async (status: number, act: () => Promise<unknown>, then: () => Promise<unknown> = async () => {}) => {
      const sent = h.writes().length, from = l.given.length; await act(); const now = () => h.writes().slice(sent); await until(p, now, x => x.length > 0 && x.every(e => e.status), 6000);
      check(now().length === 1 && now()[0]!.status === status, `SET-UP: one press, refused with ${status}`, asked(h)); await then(); await rest(h, 3000);
      return l.given.length === from ? [] : [`${l.given.length - from} readings of the list after the ${status}, none wanted`]; };
    const other = async () => { await newRule(p); await nameBox(p).fill("Other"); a.way = "refused"; return refused(422, () => saveRule(p), () => cancel(o)); };

    const shut = await save("Autumn"); await b.step("k1 New rule Autumn", before, names, (f, got) => laterFaults(f, got, both), () => [...postFaults(h, "Autumn"), ...once("Autumn", 1), ...shut]);
    await again(o, l, "Winter", b);
    const quiet = await other(); await b.step("k2 Other refused with 422, Cancel", before, names, (f, got) => laterFaults(f, got, both), () => [...once("Other", 0), ...quiet]);
    await again(o, l, "Winter", b);
    // the other window: Winter's Priority 5 is stored there, so the server itself refuses this page's older Winter
    await w.there({ priority: 5 }); const still = await refused(412, () => inRow(p, "Winter", "Disable").click()), theirs = await until(p, () => look(p, CHANGED), v => v.count === 1 && v.hits === 1 && v.under, 2500);
    await b.step("k3 Disable Winter refused with 412", [...before, CHANGED], names, (f, got) => laterFaults(f, got, both), () => [...still, ...theirs.count === 1 && theirs.hits === 1 && theirs.under && !theirs.between.length && theirs.gap <= 24 && theirs.colour === "#c0392b" ? [] : [`Winter's own line "${CHANGED}" once, red, under Winter wanted, saw ${N({ count: theirs.count, gap: theirs.gap, between: theirs.between, colour: theirs.colour })}`],
      ...w.one(w.winter)!.status === "active" ? [] : [`stored: Winter is ${w.one(w.winter)!.status}`]]);
    await again(o, l, "No renters", b);
    // whether Winter's own line stays or goes from here on isn't said: it may stand there
    await press(o, l, () => deleteRenters(p)); await b.step("k4 Delete No renters", [...before, CHANGED], names, (f, got) => laterFaults(f, got, both), () => once("No renters", 0));
    await again(o, l, "Winter", b);
    const mute = await other(); await b.step("k4 Other refused with 422, Cancel", [...before, CHANGED], names, (f, got) => laterFaults(f, got, both), () => [...once("Other", 0), ...mute]);
    l.way = "well"; const gone = await save("Spring"), want: Want = {}; for (const n of names) want[n] = kept(w).filter(r => r.rule_name === n).length;
    await b.step("k5 read well, New rule Spring", before, names, (f, got) => wellFaults(f, got, want), () => [...postFaults(h, "Spring"), ...["Winter", "Autumn", "Spring"].flatMap(n => once(n, 1)), ...kept(w).length === 3 ? [] : [`stored: three rules wanted, saw ${stored(w)}`], ...gone]);
  }),
};

/* ---------- the design: offer-rules, offer-rules-not-loaded, offer-rules-none ---------- */
type Rule = "Layout" | "One place" | "Words" | "Controls" | "Look" | "Minimal" | "Clear" | "Phone and computer"; type Findings = [Rule, string][]; type Break = [Rule, string, string];
interface Spots { rows: { x: number; y: number; w: number; h: number; text: string; buttons: string }[]; add: number }
/** Every row by its place under Variant, with its words and buttons. */
const spots = (p: Page) => p.evaluate(`(() => { const zero = document.querySelector("#lg-frr-variant").getBoundingClientRect().bottom, clean = t => t.replace(/\\s+/g, " ").trim(), see = e => e.checkVisibility();
  for (const r of document.querySelectorAll("[data-frr-row]")) for (let x = r; x; x = x.parentElement) x.scrollLeft = 0;
  const add = [...document.querySelectorAll("button, a")].find(e => see(e) && /^\\s*\\+\\s*New rule\\s*$/i.test(e.innerText));
  return { add: add ? add.getBoundingClientRect().left : -1, rows: [...document.querySelectorAll("[data-frr-row]")].filter(see).map(r => { const b = r.getBoundingClientRect(); return { x: b.left, y: b.top - zero, w: b.width, h: b.height, text: clean(r.innerText), buttons: [...r.querySelectorAll("button, a, input, select")].filter(see).map(e => clean(e.innerText || e.type || "")).join(", ") }; }) }; })()`) as Promise<Spots>;
async function lineRules(p: Page, width: number, before: string[]): Promise<{ f: Facts; out: Findings; say: (r: Rule, ok: unknown, words: string) => void }> {
  const f = await facts(p, before), out: Findings = [], say = (r: Rule, ok: unknown, words: string) => { if (!ok) out.push([r, words]); };
  const o = await look(p, LINE, true); say("Layout", o.top.join() === TOP, `on top stand only: ${o.top.join(", ") || "none"}`);
  say("One place", f.count === 1, `LINE stands there ${f.count} times`); say("Words", !f.others.length, `other red words: ${N(f.others)}`); say("Words", f.hits > 0, "no element says exactly LINE");
  if (!f.hits) return { f, out, say };
  say("Layout", f.under, "LINE doesn't stand under the pickers"); say("Clear", f.hits !== 1 || !f.hidden, `LINE isn't whole in sight: ${f.hidden}`);
  const at = p.locator("[data-t268-line]"), n = await lineCount(at), [r, frame] = await at.evaluate((e: any) => { const b = e.getBoundingClientRect(), s = (globalThis as any).getComputedStyle(e); return [{ height: b.height }, [parseFloat(s.borderTopWidth) + parseFloat(s.borderLeftWidth) + parseFloat(s.borderBottomWidth) ? "a border" : "", s.boxShadow !== "none" ? "a shadow" : ""].filter(Boolean).join(", ")]; }) as [{ height: number }, string];
  say("Look", o.colour === "#c0392b" && Math.abs(o.size - 11.5) <= 0.1 && o.weight === "600" && /^["']?Inter\b/.test(o.font), `LINE is ${o.colour} ${o.size}px/${o.weight} ${o.font.slice(0, 30)}, not #c0392b Inter 11.5px/600`);
  say("Look", !f.grounds.length && !frame, `LINE has a ground or a box: ${[...f.grounds, frame].join(", ")}`);
  const inside = await at.locator("button, a, input, select, textarea").count(); say("Controls", !inside, `${inside} controls inside LINE`);
  say("Minimal", r.height <= 40, `LINE takes ${r.height} px of height`);
  say("Phone and computer", n === 1 && f.span!.left >= -0.5 && f.span!.right <= width + 0.5, `LINE takes ${n} rows, from ${f.span!.left} to ${f.span!.right} in a window of ${width}`); return { f, out, say };
}
/** `old`: the words between the pickers and the list on the good list. */
async function noneRules(p: Page, width: number, before: string[], old: string[]): Promise<Findings> {
  const { f, out, say } = await lineRules(p, width, before), more = added(f, old);
  say("Minimal", !f.below.length, `words under LINE: ${N(f.below.slice(0, 12))}`); say("Minimal", !more.length, `new words between the pickers and LINE: ${N(more.slice(0, 12))}`); say("Words", !f.pick, "'Pick a quote ...' stands there"); say("Controls", !f.add, "+ New rule stands there"); return out;
}
async function stayRules(p: Page, width: number, before: string[], was: Spots): Promise<Findings> {
  const { f, out, say } = await lineRules(p, width, before), now = await spots(p); say("Layout", !f.hits || f.above, "LINE doesn't stand above the list");
  say("Controls", f.add === 1 && Math.abs(now.add - was.add) <= 1, `+ New rule stands there ${f.add} times, at x ${now.add}, before ${was.add}`);
  say("Clear", N(now.rows.map(r => r.text)) === N(was.rows.map(r => r.text)), `the rows say ${N(now.rows.map(r => r.text.slice(0, 40)))}, before ${N(was.rows.map(r => r.text.slice(0, 40)))}`);
  if (now.rows.length !== was.rows.length) return out;
  say("Controls", now.rows.every((r, i) => r.buttons === was.rows[i]!.buttons), `the rows' buttons: ${N(now.rows.map(r => r.buttons))}`);
  const down = now.rows.map((r, i) => Math.round((r.y - was.rows[i]!.y) * 10) / 10); say("Minimal", down.every(d => d >= -0.5 && d <= 40), `the rows moved down by ${down.join(", ")} px, more than one line`);
  say("Layout", now.rows.every((r, i) => { const o = was.rows[i]!; return Math.abs(r.x - o.x) <= 1 && Math.abs(r.w - o.w) <= 1 && Math.abs(r.h - o.h) <= 1; }) && Math.max(...down) - Math.min(...down) <= 1, `the rows don't stand where they were: ${N(now.rows.map(r => [r.x, r.w, r.h]))}, before ${N(was.rows.map(r => [r.x, r.w, r.h]))}, down ${down.join(", ")}`);
  return out;
}
const RED2 = `'<p style="color:#c0392b">Network error saving the rule.</p>'`, ROWS = `[...document.querySelectorAll("[data-frr-row]")].filter(r => r.checkVisibility())`;
const ANY: Break[] = [
  ["Layout", "Back hidden", `for (const e of document.querySelectorAll("a, button")) if (/^(\\W*Back\\b|‹ ?Auctions$)/.test(e.innerText.trim())) style(e, "display: none")`],
  ["One place", "LINE twice", `add(line.parentElement, '<p style="color:#c0392b">' + line.innerText + "</p>")`],
  ["Words", "other words", `words(line, "Something went wrong here")`], ["Words", "a second red line", `add(line.parentElement, ${RED2})`],
  ["Controls", "a file box in LINE", `add(line, '<input type="file" style="width:20px">')`],
  ["Look", "LINE in pink", `style(line, "color: #ff69b4")`], ["Look", "LINE in 17 px", `style(line, "font-size: 17px")`], ["Look", "a ground", `style(line, "background-color: #fde8e8")`], ["Look", "a box", `style(line, "border: 1px solid #c0392b")`],
  ["Look", "a ground on a wrapper around LINE", `const d = document.createElement("div"); d.style.backgroundColor = "#fde8e8"; line.before(d); d.append(line); back.push(() => { d.before(line); d.remove(); })`],
  ["Minimal", "LINE 90 px high", `style(line, "min-height: 90px; display: block")`],
  ["Clear", "LINE covered", `const c = add(document.body, "<div></div>"); style(c, "position: fixed; z-index: 2147483647; background: #ffffff; left: 0; top: 0; width: 100vw; height: 100vh")`],
  ["Phone and computer", "LINE in two rows", `style(line, "width: 90px; display: block; white-space: normal")`], ["Phone and computer", "LINE past the window", `style(line, "position: relative; left: 1300px")`],
];
const NONE: Break[] = [["Minimal", "words under LINE", `const r = line.getBoundingClientRect(); style(add(document.body, "<p>No rules yet</p>"), "position: fixed; margin: 0; left: " + r.left + "px; top: " + (r.bottom + 8) + "px")`],
  ["Minimal", "new words between the pickers and LINE", `const n = document.createElement("p"); n.textContent = "Rules are on their way"; line.before(n); back.push(() => n.remove())`], ["Controls", "+ New rule", `add(line.parentElement, "<button>+ New rule</button>")`], ["Words", "Pick a quote", `add(line.parentElement, "<p>Pick a quote, funnel and variant</p>")`]];
const STAY: Break[] = [["Clear", "a rule gone", `style(${ROWS}[1], "display: none")`], ["Layout", "a row 30 px higher than before", `for (const c of ${ROWS}[0].children) style(c, "height: 130px")`], ["Minimal", "the list 90 px lower", `style(line, "margin-bottom: 90px")`],
  ["Controls", "+ New rule gone", `for (const b of document.querySelectorAll("button, a")) if (/^\\s*\\+\\s*New rule\\s*$/i.test(b.innerText)) style(b, "display: none")`]];
/** Each planted fault: the rule says something it didn't say before, and afterwards the page reads as before. */
async function plants(p: Page, screen: string, find: () => Promise<Findings>, breaks: Break[]): Promise<string[]> {
  const missed: string[] = [];
  for (const [rule, what, code] of breaks) { const was = await find(); let red = ""; await planted(p, code, async () => { await settle(p); red = (await find()).filter(x => x[0] === rule && !was.some(y => y[1] === x[1])).map(x => x[1]).join("; "); return ""; });
    const now = await find(); if (N(now) !== N(was)) missed.push(`${rule}: ${what}: the page doesn't read as before: ${N(now)}`); if (red) note(rule, `${screen}: ${what}`, red); else missed.push(`${rule}: ${what}`); }
  tell(`T268 | plants ${screen} | ${breaks.length} planted, not seen: ${missed.join(" || ") || "none"}`); return missed;
}
async function fourRules(o: Open) { await newRule(o.p); await nameBox(o.p).fill("Autumn"); await saveRule(o.p); await until(o.p, () => row(o.p, "Autumn").count(), Boolean, 6000); await rest(o.h, 4000); await o.p.mouse.move(1, 1); await settle(o.p);
  check(await windowGone(o.p) && await row(o.p, LONG).count() === 1 && (await facts(o.p, [])).rows === 4, "SET-UP: four rules in the list, one of them long", stored(o.w)); }

async function design(width: number) {
  const w = await world({ full: true });
  try {
    const o = await open(w, width), { p, h } = o; await unwatch(p); const l = await lists(w, p);
    await withEvidence(p, "design", async () => {
      const wrong: string[] = [], put = (screen: string, f: Findings) => { tell(`T268 | design ${screen} | ${width} | ${f.length ? "WRONG: " + f.map(x => x.join(": ")).join(" || ") : "ok"}`); wrong.push(...f.map(x => `${screen}: ${x.join(": ")}`)); };
      // at 390 the list begins below the window: Variant goes to the top there, so that LINE and the rules are in the picture
      const calm = async (toList = false) => { await p.mouse.move(1, 1); await p.evaluate("document.activeElement && document.activeElement.blur(); window.scrollTo(0, 0)"); if (toList && width === 390) await p.locator("#lg-frr-variant").evaluate((e: any) => { e.scrollIntoView({ block: "start" }); });
        await p.evaluate(`for (const e of document.querySelectorAll("*")) if (e.scrollLeft) e.scrollLeft = 0`); await settle(p); }; // a press on a button far right leaves the table scrolled sideways
      await fourRules(o); await calm(); const before = (await facts(p, [])).others, was = await spots(p); await calm(true); await picture(p, "offer-rules");
      const good = await facts(p, before), top = (await look(p, LINE)).top.join(), fine: Findings = []; if (good.count || good.others.length) fine.push(["Words", `LINE ${good.count} times, red words ${N(good.others)}`]); if (good.add !== 1) fine.push(["Controls", `+ New rule ${good.add} times`]); if (top !== TOP) fine.push(["Layout", `on top stand only: ${top}`]); put("offer-rules", fine);
      const old = stood(good); tell(`T268 | design offer-rules | ${width} | between the pickers and the list: ${N(old)}`);

      l.way = "unread"; await press(o, l, () => inRow(p, "Winter", "Disable").click());
      if (await row(p, "Winter").count()) await press(o, l, () => inRow(p, "Winter", "Enable").click()); else wrong.push("offer-rules-not-loaded: the rows are gone after Disable");
      await until(p, () => facts(p, before), f => f.count > 0, 2500); await calm(true); await picture(p, "offer-rules-not-loaded"); const stay = () => stayRules(p, width, before, was); put("offer-rules-not-loaded", await stay());
      if ((await facts(p, before)).hits === 1) wrong.push(...(await plants(p, `offer-rules-not-loaded ${width}`, stay, [...ANY, ...STAY])).map(x => "a planted fault passes: " + x)); else tell(`T268 | plants offer-rules-not-loaded | ${width} | not run, LINE isn't there`);

      const from = l.given.length; await pick(h); await given(h, l, "unread", from); await until(p, () => facts(p, before), f => f.count > 0, 2500); await calm(); await picture(p, "offer-rules-none"); const none = () => noneRules(p, width, before, old); put("offer-rules-none", await none());
      if ((await facts(p, before)).hits === 1) wrong.push(...(await plants(p, `offer-rules-none ${width}`, none, [...ANY, ...NONE])).map(x => "a planted fault passes: " + x)); else tell(`T268 | plants offer-rules-none | ${width} | not run, LINE isn't there`);
      expect(wrong, `T268.1 design at ${width}`).toEqual([]);
    });
  } finally { await w.close(); }
}

/** The faults planted in the test itself, on a right page made by hand from the good list: green on every version. */
async function own(width: number) {
  const w = await world();
  try {
    const o = await open(w, width), { p, h } = o; await unwatch(p);
    await withEvidence(p, "planted", async () => {
      const missed: string[] = [], good = await facts(p, []), before = good.others, old = stood(good), was = await spots(p); tell(`T268 | planted | ${width} | between the pickers and the list: ${N(old)}`);
      const BAD: [string, string, RegExp][] = [["LINE missing", `style(line, "display: none")`, /LINE stands there 0 times/], ["LINE twice", `add(line.parentElement, '<p style="color:#c0392b">' + line.innerText + "</p>")`, /LINE stands there 2 times/],
        ["other words", `words(line, "Could not load this variant’s rules.")`, /LINE stands there 0 times/], ["another red line beside LINE", `add(line.parentElement, ${RED2})`, /other red words/], ["LINE in black", `style(line, "color: #1a1f36")`, /isn't red/]];
      const run = async (kind: string, read: () => Promise<string[]>, bad: typeof BAD) => { const start = await read(); check(!start.length, `SET-UP: the page made by hand (${kind}) is right`, start);
        for (const [what, code, wanted] of bad) { let red: string[] = []; await planted(p, code, async () => { red = (await read()).filter(x => wanted.test(x)); return ""; }); const end = await read();
          if (!red.length) missed.push(`${kind}: ${what}`); else note("T268.1", `${kind} ${width}: ${what}`, red.join("; ")); if (end.length) missed.push(`${kind}: ${what}: not as before: ${N(end)}`); }
        tell(`T268 | planted ${kind} | ${width} | ${bad.length} planted, not seen: ${missed.join(" || ") || "none"}`); };
      await standIn(p, "later"); await run("a later reading", async () => laterFaults(await facts(p, before), await list(p, Object.keys(BOTH)), BOTH), [...BAD, ["the rows gone", `for (const r of ${ROWS}) style(r, "display: none")`, /^rows/], ["one row gone", `style(${ROWS}[0], "display: none")`, /^rows/]]);
      missed.push(...await plants(p, `by hand, later ${width}`, () => stayRules(p, width, before, was), [...ANY, ...STAY]));
      await h.load(); await standIn(p, "first"); await run("a first reading", async () => firstFaults(await facts(p, before)), [...BAD, ["+ New rule", `add(line.parentElement, "<button>+ New rule</button>")`, /New rule/], ["Pick a quote", `add(line.parentElement, "<p>Pick a quote, funnel and variant to see its rules.</p>")`, /Pick a quote/],
        ["an empty table", `add(line.parentElement, "<table><thead><tr><th>Rule</th></tr></thead></table>")`, /a table stands there/]]);
      missed.push(...await plants(p, `by hand, first ${width}`, () => noneRules(p, width, before, old), [...ANY, ...NONE]));
      expect(missed, `planted faults at ${width}`).toEqual([]);
    });
  } finally { await w.close(); }
}

for (const width of [1280, 390]) describe.skipIf(!hasSqlite)(`T268.1 the list can't be read, ${width}px`, () => {
  for (const place of width === 1280 ? Object.keys(FIRST) : ["a"]) it(`T268.1 row 1 place ${place} at ${width}`, () => first(place, width), 90_000);
  for (const place of width === 1280 ? ["f", "g", "h", "i", "j", "k"] : ["f", "k"]) it(`T268.1 row ${place === "i" || place === "j" ? 3 : 2} place ${place} at ${width}`, () => PLACES[place]!(width), 115_000);
  it(`T268.1 Design offer-rules at ${width}`, () => design(width), 115_000);
  it(`T268.1 planted faults at ${width}`, () => own(width), 115_000);
});
