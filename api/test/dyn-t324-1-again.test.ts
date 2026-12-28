// T324.1: an auction's Offer rules: the press after a lost answer never doubles a rule and never switches it back.
// Written from the page of the order alone, before any product code was read. Every test stands alone in a world of its own.
// The four facts: Winter, No renters, the long rule (on, off, gone), the number of copies of No renters. At first: on on off 0.
import { describe, expect, it, vi } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { LONG, inRow, inWindow, lineCount, nameBox, row, settle, until, withEvidence, world } from "./helpers/dyn-t249";
import { rest, tell } from "./helpers/dyn-t257";
import { middle } from "./helpers/dyn-t285";
import { measure, older, open, plantAll, read, top } from "./helpers/dyn-t290";
import { ONLY, REFUSED, UNSURE, answer, check, dirty, guarded, lineBox, question, second, shot, type Way } from "./helpers/dyn-t305";
import { noteBreak } from "./helpers/cms-design";
import { addTwin, calm, copies, holdAnswer, holdNext, isHeld, press, release, releaseAnswer, reload, room, sent, shown, stands, step, stored, type Case, type How } from "./helpers/dyn-t324";

const N = JSON.stringify, FROM = "[S0:OFFER-RULES-SECOND-COPY] [S0:OFFER-RULES-SWITCHED-BACK]", START = "on on off 0", RENTERS = "No renters";
vi.setConfig({ testTimeout: 60_000 }); // a case is several presses, each with its reading
async function trial(name: string, width: number, run: (c: Case) => Promise<void>) {
  const w = await world({ full: true }), wrong: string[] = []; let failed: unknown;
  try { const o = await room(w, width), c: Case = { o, w, name, width, long: LONG, add: (from, faults) => { wrong.push(...faults.map(f => `${from}: ${f}`)); } }; await withEvidence(o.p, `${name.replace(/\W+/g, "-")}-${width}`, () => run(c)); }
  catch (e) { failed = e; } finally { await w.close(); }
  if (failed) tell(`T324 | ${name} | ${width} | ENDED: ${String(failed).slice(0, 400)}`);
  expect([...wrong, ...failed ? ["ended: " + String(failed)] : []], `${name} at ${width}`).toEqual([]);
}
const on = (c: Case, what: string, name: string, how?: How) => () => press(c.o, what, name, how);

/* ---------- the lines of the page ---------- */
const line1 = (width: number) => trial("line 1", width, async c => {
  await c.o.fresh(); c.o.lose("lost", true); await step(c, "Duplicate, stored, answer and reading lost", on(c, "Duplicate", RENTERS), { sent: 1, stored: "on on off 1", shows: START, line: UNSURE });
  c.o.back(); await step(c, "back, Duplicate again", on(c, "Duplicate", RENTERS), { sent: 0, readFirst: true, stored: "on on off 1", line: "" });
  await reload(c, "on on off 1"); await step(c, "Duplicate on purpose", on(c, "Duplicate", RENTERS), { sent: 1, stored: "on on off 2", line: "", never: true });
});
const line1b = (width: number) => trial("line 1 b", width, async c => {
  await c.o.fresh(); c.o.lose("lost", true); await step(c, "Duplicate, stored, answer and reading lost", on(c, "Duplicate", RENTERS), { sent: 1, stored: "on on off 1", shows: START, line: UNSURE });
  c.o.net.way = "right"; await step(c, "again, the reading fails again", on(c, "Duplicate", RENTERS), { sent: 0, readFirst: true, stored: "on on off 1", shows: START, line: UNSURE });
  c.o.back(); await step(c, "back, the third press", on(c, "Duplicate", RENTERS), { sent: 0, readFirst: true, stored: "on on off 1", line: "" });
  await step(c, "the fourth press, on purpose, no reload between", on(c, "Duplicate", RENTERS), { sent: 1, stored: "on on off 2", line: "", never: true });
});
const line2 = (width: number) => trial("line 2", width, async c => {
  await c.o.fresh(); c.o.lose("dropped", true); await step(c, "Duplicate, not stored, reading lost", on(c, "Duplicate", RENTERS), { sent: 1, stored: START, line: UNSURE });
  c.o.back(); await step(c, "back, Duplicate again", on(c, "Duplicate", RENTERS), { sent: 1, readFirst: true, stored: "on on off 1", line: "" }); await reload(c, "on on off 1");
});
const line3 = (width: number, way: Way) => trial(way === "lost" ? "line 3" : "line 3, 500", width, async c => {
  const { o } = c, go = async (what: string, name: string, stored: string) => { await o.fresh(); o.lose(way, false); await step(c, `${what}, stored, only the answer lost`, on(c, what, name), { sent: 1, stored, line: "", never: true }); o.back(); };
  await go("Disable", "Winter", "off on off 0"); await step(c, "the button says Enable, one press", on(c, "Enable", "Winter"), { sent: 1, stored: START, line: "", never: true });
  await go("Enable", LONG, "on on on 0");
  await go("Duplicate", RENTERS, "on on on 1"); await step(c, "the copy stands there; Duplicate on purpose", on(c, "Duplicate", RENTERS), { sent: 1, stored: "on on on 2", line: "", never: true });
  await go("Delete", RENTERS, "on gone on 2"); await reload(c, "on gone on 2");
});
const line4 = (width: number) => trial("line 4", width, async c => {
  await c.o.fresh(); c.o.lose("dropped", false); await step(c, "Disable, not stored, the list readable", on(c, "Disable", "Winter"), { sent: 1, stored: START, line: UNSURE });
  c.o.back(); await step(c, "Disable again", on(c, "Disable", "Winter"), { sent: 1, stored: "off on off 0", line: "" }); await c.o.fresh();
  c.o.lose("dropped", false); await step(c, "Duplicate, not stored, the list readable", on(c, "Duplicate", RENTERS), { sent: 1, stored: "off on off 0", line: UNSURE });
  c.o.back(); await step(c, "Duplicate again", on(c, "Duplicate", RENTERS), { sent: 1, readFirst: true, stored: "off on off 1", line: "" }); await reload(c, "off on off 1");
});
/** Decision 5: Disable, Enable, Delete without an answer and without a reading. */
const line5 = (width: number, isStored: boolean) => trial(`line 5, ${isStored ? "stored" : "not stored"}`, width, async c => {
  let was = START; for (const [what, name, then] of [["Disable", "Winter", "off on off 0"], ["Enable", LONG, "off on on 0"], ["Delete", RENTERS, "off gone on 0"]] as const) {
    await c.o.fresh(); c.o.lose(isStored ? "lost" : "dropped", true); await step(c, `${what}, answer and reading lost`, on(c, what, name), { sent: 1, stored: isStored ? then : was, shows: was, line: UNSURE });
    if (!isStored && what === "Disable") await c.w.there({ priority: 2 }); // the rule's revision moves on: the press has to take the fresh one
    c.o.back(); await step(c, `back, ${what} again`, on(c, what, name, { readFirst: true, gone: isStored && what === "Delete" }), { sent: isStored ? 0 : 1, readFirst: true, stored: then, line: "" }); was = then;
  }
  await reload(c, was);
});

/* ---------- S0-0803 ---------- */
const down = (width: number) => trial("no connection", width, async c => {
  let was = START; for (const [what, name, then] of [["Disable", "Winter", "off on off 0"], ["Duplicate", RENTERS, "off on off 1"]] as const) {
    await c.o.fresh(); c.o.net.down = true; await step(c, `${what}, no connection`, on(c, what, name), { sent: 1, stored: was, line: UNSURE });
    await step(c, `${what} again, still none`, on(c, what, name), { sent: 0, readFirst: true, stored: was, line: UNSURE });
    c.o.back(); await step(c, `back, ${what}`, on(c, what, name), { sent: 1, readFirst: true, stored: then, line: "" }); was = then;
  }
});
const oneRow = (width: number) => trial("one row", width, async c => {
  const { p } = c.o; await c.o.fresh(); c.o.lose("dropped", false); await step(c, "Disable, not stored", on(c, "Disable", "Winter"), { sent: 1, stored: START, line: UNSURE });
  for (const wide of [390, 641, 768, 900, 1024, 1280]) {
    await p.setViewportSize({ width: wide, height: 900 }); await settle(p); const l = p.getByText(UNSURE, { exact: true }).filter({ visible: true }), n = await l.count(), rows = n === 1 ? await lineCount(l) : 0;
    tell(`T324 | one row | ${wide} | the line stands there ${n} times, on ${rows} rows | ${n === 1 && rows === 1 ? "ok" : "WRONG"}`); if (n !== 1 || rows !== 1) c.add(`${wide} wide`, [`the line stands there ${n} times, on ${rows} rows`]);
  }
});
/** Thirteen rules, so that the page can scroll; the pressed rule stands in the middle of them. */
async function long(c: Case) {
  const at = (c.w.s.db.prepare("SELECT v.public_id AS v FROM leadgen_funnel_rules r JOIN leadgen_funnel_variants v ON v.id = r.variant_id WHERE r.public_id = ?").get(c.w.winter) as { v: string }).v;
  for (let i = 20; i < 30; i++) await c.w.s.send("POST", `/variants/${at}/rules`, { rule_name: `Rule ${i}`, rule_type: "eligibility", priority: i, status: "active", match_mode: "all", conditions_json: { groups: [] } });
}
const pressed = async (c: Case, what: string, name: string, how: How, where: string) => { const label = `${what} by ${how.by}`; c.add(label, await press(c.o, what, name, how)); await rest(c.o.h, 4000); await stands(c, label, where, what === "Delete" ? 140 : 40); };
const keyboard = (width: number, by: "mouse" | "Space") => trial(`focus, ${by}`, width, async c => {
  await long(c); await c.o.fresh();
  await pressed(c, "Disable", "Rule 23", { by }, "Rule 23, Enable"); await pressed(c, "Enable", "Rule 23", { by }, "Rule 23, Disable");
  await pressed(c, "Duplicate", "Rule 23", { by }, "Rule 23, Duplicate"); await pressed(c, "Delete", "Rule 23", { by }, "+ New rule");
});
const keyboardLost = (width: number) => trial("focus, lost answer", width, async c => {
  const { o } = c; await long(c); await o.fresh();
  o.lose("lost", false); await pressed(c, "Disable", "Rule 23", { by: "Space" }, "Rule 23, Enable");
  o.lose("dropped", false); await pressed(c, "Disable", "Rule 24", { by: "mouse" }, "Rule 24, Disable"); o.back(); await pressed(c, "Disable", "Rule 24", { by: "mouse" }, "Rule 24, Enable");
  o.lose("lost", true); await pressed(c, "Duplicate", "Rule 25", { by: "Space" }, "Rule 25, Duplicate"); o.back(); await pressed(c, "Duplicate", "Rule 25", { by: "Space" }, "Rule 25, Duplicate");
  o.lose("lost", true); await pressed(c, "Delete", "Rule 26", { by: "mouse" }, "Rule 26, Delete"); o.back(); await pressed(c, "Delete", "Rule 26", { by: "mouse", gone: true }, "+ New rule");
  o.lose("lost", false); await pressed(c, "Delete", "Rule 27", { by: "Space" }, "+ New rule");
});
const unsaved = (width: number) => trial("unsaved auction", width, async c => {
  const { o } = c, { p } = o; await o.fresh(); const tab = (name: string) => p.locator("button, a, [role=tab]").filter({ hasText: new RegExp(`^\\s*${name}\\s*$`), visible: true }).last();
  const go = async (name: string, rules: boolean) => { await tab(name).click(); check(await until(p, () => p.locator("#lg-frr-quote").filter({ visible: true }).count(), n => !!n === rules, 6000) === (rules ? 1 : 0), `SET-UP: the tab ${name} is open`, p.url()); await rest(o.h, 3000); };
  await go("Auction", false); let value = ""; for (const group of ["", "Settings", "Offers", "Who goes where"]) { // T305's way to a real change
    if (group) { const b = p.locator(`[data-insp-tab-btn="${group}"]`).filter({ visible: true }); if (!await b.count()) continue; await b.first().click(); await settle(p); }
    const fields = p.locator("input[type=text], input[type=number], input:not([type]), textarea").filter({ visible: true }).and(p.locator(":enabled:not([readonly])"));
    for (let i = 0; !value && i < Math.min(await fields.count(), 4); i++) { const f = fields.nth(i); await f.click(); await p.keyboard.type("7"); const v = await f.inputValue(); await p.keyboard.press("Tab"); if (await until(p, () => guarded(p), x => x, 1500)) value = v; }
    if (value) break;
  }
  check(value, "SET-UP: the auction is changed and the leave guard is armed", await dirty(p));
  const still = async (label: string) => { const g = await guarded(p); tell(`T324 | unsaved auction | ${width} | ${label} | leave guard ${g}, ${N(await dirty(p))} | ${g ? "ok" : "WRONG"}`); if (!g) c.add(label, ["the auction isn't unsaved any more"]); };
  await go("Offer rules", true); if (!await inRow(p, "Winter", "Disable").count()) { await o.choose("quote", c.w.quote); await o.choose("funnel", { label: "Fresh start" }); await o.choose("variant", { label: "A" }); }
  await still("before the press"); await step(c, "Disable", on(c, "Disable", "Winter"), { sent: 1, stored: "off on off 0", line: "" }); await still("after Disable");
  o.lose("lost", true); await step(c, "Duplicate, answer and reading lost", on(c, "Duplicate", RENTERS), { sent: 1, stored: "off on off 1", shows: "off on off 0", line: UNSURE }); o.back();
  await step(c, "back, Duplicate again", on(c, "Duplicate", RENTERS), { sent: 0, readFirst: true, stored: "off on off 1", line: "" }); await still("after the lost press");
  await go("Auction", false); const there = await p.evaluate(`[...document.querySelectorAll("input, textarea")].some(e => e.value === ${N(value)})`); if (!there) c.add("the tab Auction", [`the typed ${N(value)} is lost`]); await still("the tab Auction");
});

/* ---------- copies and presses beside it ---------- */
const copyBefore = (width: number) => trial("a copy before", width, async c => {
  const { o } = c; await o.fresh(); await step(c, "a copy on purpose", on(c, "Duplicate", RENTERS), { sent: 1, stored: "on on off 1", line: "", never: true });
  o.lose("dropped", true); await step(c, "Duplicate, not stored, reading lost", on(c, "Duplicate", RENTERS), { sent: 1, stored: "on on off 1", line: UNSURE });
  o.back(); await step(c, "back, Duplicate again", on(c, "Duplicate", RENTERS), { sent: 1, readFirst: true, stored: "on on off 2", line: "" }); await reload(c, "on on off 2");
  o.lose("dropped", false); await step(c, "Duplicate, not stored, the list readable", on(c, "Duplicate", RENTERS), { sent: 1, stored: "on on off 2", line: UNSURE });
  o.back(); await step(c, "Duplicate again", on(c, "Duplicate", RENTERS), { sent: 1, readFirst: true, stored: "on on off 3", line: "" });
});
const otherRule = (width: number) => trial("another rule between", width, async c => {
  const { o } = c; await o.fresh(); o.lose("lost", true); await step(c, "Duplicate, stored, answer and reading lost", on(c, "Duplicate", RENTERS), { sent: 1, stored: "on on off 1", shows: START, line: UNSURE });
  o.back(); await step(c, "back, Disable at Winter", on(c, "Disable", "Winter"), { sent: 1, stored: "off on off 1", shows: "any", line: "any" });
  await step(c, "Duplicate at the first rule", on(c, "Duplicate", RENTERS), { sent: 0, readFirst: true, stored: "off on off 1", line: "" }); await reload(c, "off on off 1");
});
const twoCopies = (width: number) => trial("two on purpose", width, async c => {
  await c.o.fresh(); for (const n of [1, 2]) await step(c, `copy ${n}`, on(c, "Duplicate", RENTERS), { sent: 1, stored: `on on off ${n}`, line: "", never: true }); await reload(c, "on on off 2");
});
const refused = (width: number) => trial("refused", width, async c => {
  const { o } = c; let was = START; for (const [what, name, then] of [["Duplicate", RENTERS, "on on off 1"], ["Disable", "Winter", "off on off 1"]] as const) {
    await o.fresh(); o.net.status = 422; o.lose("refused", false); await step(c, `${what} refused`, on(c, what, name), { sent: 1, stored: was, line: REFUSED });
    o.back(); await step(c, `${what} again`, on(c, what, name), { sent: 1, stored: then, line: "" }); was = then;
  }
});
const double = (width: number) => trial("double click", width, async c => {
  const { o } = c, { p } = o; await o.fresh(); for (const [what, name, then] of [["Duplicate", RENTERS, "on on off 1"], ["Disable", "Winter", "off on off 1"]] as const)
    await step(c, what, async () => { o.net.way = "held"; const out = await press(o, what, name, { by: "twice" }); await until(p, () => o.net.waiting.length, n => n > 0, 4000); await p.waitForTimeout(500); o.back(); o.net.release(); return out; }, { sent: 1, stored: then, line: "", never: true });
});
const inTheWindow = (width: number) => trial("Delete in the window", width, async c => {
  const { o } = c, { p } = o; await o.fresh(); o.lose("lost", false); await step(c, "Delete in the window, stored, only the answer lost", async () => {
    await middle(inRow(p, "Winter", "Edit")); await inRow(p, "Winter", "Edit").click(); await nameBox(p).waitFor(); await until(p, () => nameBox(p).inputValue(), v => v === "Winter", 3000);
    const from = p.asked.length; await inWindow(p, "Delete").click(); const q = await question(p, "Winter", from); if (q.how !== "page") return [`Delete asks: ${q.how}`]; await answer(p, "yes").click(); return [];
  }, { sent: 1, stored: "gone on off 0", shows: "any", line: UNSURE });
  if (await inWindow(p, "Cancel").count()) await inWindow(p, "Cancel").click(); const list = await until(p, () => shown(p, LONG), x => x === "gone on off 0", 4000); if (list !== "gone on off 0") c.add("the window closed", [`the list shows ${list}`]);
});

/* ---------- repair 1: a press that waits (decision 10) ---------- */
/** The first press isn't stored, answer and reading lost; the reading of the second one is held. */
async function waiting(c: Case, what: "Disable" | "Delete") {
  const { o } = c; await o.fresh(); o.lose("dropped", true); await step(c, `${what}, not stored, answer and reading lost`, on(c, what, "Winter"), { sent: 1, stored: START, line: UNSURE });
  o.back(); holdNext(o); await step(c, `back, ${what} again, its reading is held`, async () => { const out = await press(o, what, "Winter", { only: true }); await isHeld(o); return out; }, { sent: 0, readFirst: true, stored: START, shows: "any", line: "any" });
}
/** Duplicate at No renters, answered, its reading quick. True: the waiting Disable went out with that reading already, which is right too. */
async function between(c: Case): Promise<boolean> {
  const { o } = c, n = o.h.log.length, out = await press(o, "Duplicate", RENTERS); await calm(o); const went = sent(o, n), writes = went.filter(e => !e.startsWith("read")).length, has = stored(c.w, LONG), early = writes === 2 && has === "off on off 1";
  if (!early && (writes !== 1 || has !== "on on off 1")) out.push(`${writes} requests, stored is ${has}`); if (!went.includes("read 200")) out.push("SET-UP: no quick reading came");
  tell(`T324 | ${c.name} | ${c.width} | Duplicate at another rule | ${went.join(", ")} | stored ${has}${early ? ", the waiting Disable went out with the quick reading" : ""} | ${out.length ? "WRONG: " + out.join(" || ") : "ok"}`); c.add("Duplicate at another rule", out); return early;
}
const waitingSwitched = (width: number) => trial("waiting, switched", width, async c => {
  await waiting(c, "Disable"); if (!await between(c)) await step(c, "Disable at Winter", on(c, "Disable", "Winter"), { sent: 1, stored: "off on off 1", line: "any" });
  await step(c, "Enable at Winter", on(c, "Enable", "Winter"), { sent: 1, stored: "on on off 1", line: "any" });
  await step(c, "the held reading ends", () => release(c.o), { sent: 0, stored: "on on off 1", line: "", never: true });
});
const waitingDelete = (width: number) => trial("waiting, delete", width, async c => {
  const { o } = c, { p } = o; await waiting(c, "Delete"); const asked = p.asked.length;
  await step(c, "Enable at another rule", on(c, "Enable", LONG), { sent: 1, stored: "on on on 0", shows: "any", line: "any" });
  // Decision 10: a press at another rule doesn't drop the waiting Delete, so its question may open with that quick reading. It is answered with Cancel.
  const early = p.getByText("Delete “Winter”?", { exact: true }).filter({ visible: true }); if (await early.count()) { tell(`T324 | ${c.name} | ${width} | the question opened with the quick reading: Cancel`); await question(p, "Winter", asked); await answer(p, "no").click(); await settle(p); }
  await step(c, "Disable at Winter", on(c, "Disable", "Winter"), { sent: 1, stored: "off on on 0", line: "any" }); const from = p.asked.length;
  await step(c, "the held reading ends", async () => { await release(o); const q = await question(p, "Winter", from); return q.how === "none" ? [] : [`a question opens that nobody asked for: ${q.words}`]; }, { sent: 0, stored: "off on on 0", line: "", never: true });
});
const waitingOther = (width: number) => trial("waiting, other rule", width, async c => {
  await waiting(c, "Disable"); const early = await between(c);
  await step(c, "the held reading ends", () => release(c.o), { sent: early ? 0 : 1, stored: "off on off 1", line: "" }); await reload(c, "off on off 1");
});

/* ---------- repair 1: twins (decision 11), another variant (decision 12), two lost at once ---------- */
const twins = (width: number) => trial("twins", width, async c => {
  const { o, w } = c, { p } = o, ids = [w.renters, await addTwin(w)]; await o.fresh(); const own = (twin: number) => row(p, RENTERS).nth(twin).getAttribute("data-frr-row"), first = await own(0), other = await own(1);
  tell(`T324 | twins | ${width} | the rows' own marks: ${first && first !== other ? `two, ${[first, other].filter(x => ids.includes(x!)).length} of them the rules' ids` : "none, found by place"}`);
  o.lose("dropped", true); await step(c, "Duplicate at Twin 1, not stored, answer and reading lost", on(c, "Duplicate", RENTERS, { twin: 0 }), { sent: 1, stored: "on 2 times off 0", line: UNSURE });
  o.back(); await step(c, "back, Duplicate at Twin 2", on(c, "Duplicate", RENTERS, { twin: 1 }), { sent: 1, stored: "on 2 times off 1", line: "any" });
  check(await own(0) === first, "SET-UP: Twin 1 still stands in its place", [first, await own(0)]);
  await step(c, "Duplicate at Twin 1 again", on(c, "Duplicate", RENTERS, { twin: 0 }), { sent: 1, readFirst: true, stored: "on 2 times off 2", line: "" }); await reload(c, "on 2 times off 2");
});
const otherVariant = (width: number, isStored: boolean) => trial(`other variant, ${isStored ? "stored" : "not stored"}`, width, async c => {
  const { o, w } = c, { p } = o, has = isStored ? "on on off 1" : START; await second(w); await o.fresh();
  o.lose(isStored ? "lost" : "dropped", true); await step(c, "Duplicate, answer and reading lost", on(c, "Duplicate", RENTERS), { sent: 1, stored: has, shows: START, line: UNSURE }); o.back();
  await step(c, "variant B", async () => { await o.choose("variant", { label: "B" }); check(await until(p, () => row(p, ONLY).count(), n => n === 1, 4000) === 1, "SET-UP: B's own rule stands in the list", await shown(p, LONG)); }, { sent: 0, stored: has, shows: "gone gone gone 0", line: "", never: true });
  await step(c, "back to A", () => o.choose("variant", { label: "A" }), { sent: 0, readFirst: true, stored: has, line: isStored ? "" : "any", never: isStored });
  if (isStored) await step(c, "Duplicate at once, on purpose", on(c, "Duplicate", RENTERS), { sent: 1, stored: "on on off 2", line: "", never: true });
  else await step(c, "Duplicate again", on(c, "Duplicate", RENTERS), { sent: 1, readFirst: true, stored: "on on off 1", line: "" });
});
/* ---------- repair 2: a Duplicate that waits, and one on its way, over another variant (decision 13) ---------- */
/** Only the choice: what is held isn't waited for (o.choose would wait 4 s for it), the step does the rest. */
const pick = (c: Case, label: string) => c.o.p.locator("#lg-frr-variant").selectOption({ label });
const toB = (c: Case, has: string, line: string) => step(c, "variant B", async () => { const { p } = c.o; await pick(c, "B"); check(await until(p, () => row(p, ONLY).count(), n => n === 1, 4000) === 1, "SET-UP: B's own rule stands in the list", await shown(p, LONG)); }, { sent: 0, stored: has, shows: "gone gone gone 0", line, never: !line });
const otherWaiting = (width: number, isStored: boolean) => trial(`other variant, waiting${isStored ? "" : ", not stored"}`, width, async c => {
  const { o, w } = c, has = isStored ? "on on off 1" : START; await second(w); await o.fresh();
  o.lose(isStored ? "lost" : "dropped", true); await step(c, "Duplicate, answer and reading lost", on(c, "Duplicate", RENTERS), { sent: 1, stored: has, shows: START, line: UNSURE });
  o.back(); holdNext(o); await step(c, "back, Duplicate again, its reading is held", async () => { const out = await press(o, "Duplicate", RENTERS); await isHeld(o); return out; }, { sent: 0, readFirst: true, stored: has, shows: "any", line: "any" });
  await toB(c, has, "");
  await step(c, "back to A", async () => { await pick(c, "A"); }, { sent: 0, readFirst: true, stored: has, line: isStored ? "" : "any", never: isStored });
  if (isStored) await step(c, "Duplicate on purpose, the old reading still held", on(c, "Duplicate", RENTERS), { sent: 1, stored: "on on off 2", line: "", never: true });
  await step(c, "the held reading ends", () => release(o), { sent: 0, stored: isStored ? "on on off 2" : START, line: isStored ? "" : "any", never: isStored });
  if (!isStored) await step(c, "Duplicate again", on(c, "Duplicate", RENTERS), { sent: 1, readFirst: true, stored: "on on off 1", line: "" });
});
const otherOnItsWay = (width: number) => trial("other variant, on its way", width, async c => {
  const { o, w } = c, has = "on on off 1"; await second(w); await o.fresh();
  await step(c, "Duplicate, stored, its answer is held", () => holdAnswer(o, "Duplicate", RENTERS), { sent: 1, stored: has, shows: "any", line: "any" });
  await toB(c, has, "any");
  await step(c, "back to A", async () => { await pick(c, "A"); }, { sent: 0, readFirst: true, stored: has, line: "any" });
  await step(c, "Duplicate again, the first answer still held", on(c, "Duplicate", RENTERS), { sent: 0, stored: has, line: "any" });
  await step(c, "the held answer comes", () => releaseAnswer(o), { sent: 0, stored: has, line: "" });
});
const twoLost = (width: number) => trial("two lost at once", width, async c => {
  const { o } = c; await o.fresh(); o.lose("lost", true); await step(c, "Duplicate at No renters, stored, answer and reading lost", on(c, "Duplicate", RENTERS), { sent: 1, stored: "on on off 1", shows: START, line: UNSURE });
  o.lose("dropped", true); await step(c, "Duplicate at Winter, not stored, answer and reading lost", on(c, "Duplicate", "Winter"), { sent: 1, stored: "on on off 1", shows: START, line: UNSURE });
  o.back(); await step(c, "back, Duplicate at No renters", on(c, "Duplicate", RENTERS), { sent: 0, readFirst: true, stored: "on on off 1", line: "any" }); await copies(c, "after No renters", "Winter", 0);
  await step(c, "Duplicate at Winter", on(c, "Duplicate", "Winter"), { sent: 1, readFirst: true, stored: "on on off 1", line: "" }); await copies(c, "after Winter", "Winter", 1);
  await reload(c, "on on off 1"); await copies(c, "reload", "Winter", 1);
});

/* ---------- the design ---------- */
const design = (width: number) => trial("design", width, async c => {
  let explained = false; const { o } = c, { p } = o, look = async (state: string) => { await shot(p, state); await top(p); const all = (await measure(p, "offer-rules")).filter(f => !(state === "offer-rules-line" && explained && /^Rules stands [\d.]+ above (the first card|the list) instead of /.test(f.says))); /* the red line stands between them, in its right place */ for (const f of all) tell(`T324 | design | ${width} | ${state} | ${f.rule}: ${f.says.slice(0, 200)}${older(f) ? " (older)" : ""}`); c.add(state, all.filter(f => !older(f)).map(f => `${f.rule}: ${f.says}`)); };
  await o.fresh(); await top(p); await look("offer-rules");
  o.lose("dropped", false); await step(c, "Disable, not stored", on(c, "Disable", "Winter"), { sent: 1, stored: START, line: UNSURE }); await top(p);
  const gap = async () => { const l = await lineBox(p, UNSURE), name = (await read(p, ["Rules"])).rows[0]!, list = name.under; check(list, "SET-UP: the list's box", list); const n = Math.round((list.top - l.bottom) * 10) / 10; explained = l.top >= name.bottom - 1 && n >= 3 && n <= 8; return n; }, faults = (n: number) => n < 3 || n > 8 ? [`the red line ends ${n} px above the list, 3 to 8 are right`] : [];
  const n = await gap(); tell(`T324 | design | ${width} | the red line ends ${n} px above the list | ${faults(n).length ? "WRONG" : "ok"}`); c.add("the red line", faults(n)); await look("offer-rules-line");
  const line = p.getByText(UNSURE, { exact: true }).filter({ visible: true }); await line.evaluate((e: any) => { e.style.position = "relative"; e.style.top = "-12px"; }); const far = faults(await gap()); await line.evaluate((e: any) => { e.style.position = e.style.top = ""; });
  if (far.length) noteBreak("Layout", `offer-rules-line ${width}: the red line 12 px higher`, far[0]!); else c.add("planted", ["the red line 12 px higher is not noticed"]);
  await o.fresh(); o.lose("lost", true); await step(c, "Duplicate, answer and reading lost", on(c, "Duplicate", RENTERS), { sent: 1, stored: "on on off 1", shows: START, line: UNSURE });
  o.back(); await step(c, "back, Duplicate again", on(c, "Duplicate", RENTERS), { sent: 0, readFirst: true, stored: "on on off 1", line: "" }); await top(p); await look("offer-rules-copy");
});
async function plantedFaults(width: number) {
  const w = await world({ full: true }); let missed: string[] = []; try { const { p } = await open(w, width, "offer-rules"); missed = await plantAll(p, width); } finally { await w.close(); }
  tell(`T324 | planted | ${width} | ${missed.length ? "WRONG: " + missed.join(" || ") : "ok"}`); expect(missed, `planted at ${width}`).toEqual([]);
}

describe.skipIf(!hasSqlite).each([390, 1280])("%ipx", width => {
  it(`T324.1 line 1 at ${width}: Duplicate stored, answer and reading lost: the next press reads first and makes no second copy ${FROM}`, () => line1(width));
  it(`T324.1 line 1 b at ${width}: the reading fails again: the line stays, nothing is sent ${FROM}`, () => line1b(width));
  it(`T324.1 line 2 at ${width}: nothing was stored: the next press reads the list, then sends once ${FROM}`, () => line2(width));
  it(`T324.1 line 3 at ${width}: stored, only the answer lost: the list shows it, no red line, not for a blink ${FROM}`, () => line3(width, "lost"));
  it(`T324.1 line 3, 500 at ${width}: the same with an answer of 500 ${FROM}`, () => line3(width, "broken"));
  it(`T324.1 line 4 at ${width}: not stored: the line stays, the next press stores it once ${FROM}`, () => line4(width));
  it(`T324.1 line 5, stored at ${width}: Disable, Enable, Delete without answer and reading: the next press sends nothing ${FROM}`, () => line5(width, true));
  it(`T324.1 line 5, not stored at ${width}: the next press reads, then sends once ${FROM}`, () => line5(width, false));
  it(`T324.1 another rule between at ${width}: a press at another rule forgets nothing ${FROM}`, () => otherRule(width));
  it(`T324.1 a copy before at ${width}: a copy that stood there is never taken for the lost one ${FROM}`, () => copyBefore(width));
  it(`T324.1 waiting, switched at ${width}: an old waiting Disable is dropped by a newer press at the same rule ${FROM}`, () => waitingSwitched(width));
  it(`T324.1 waiting, delete at ${width}: an old waiting Delete opens no question after a newer press ${FROM}`, () => waitingDelete(width));
  it(`T324.1 waiting, other rule at ${width}: a press at another rule drops nothing: sent exactly once ${FROM}`, () => waitingOther(width));
  it(`T324.1 twins at ${width}: an answered copy of a rule of the same name is never taken for the lost one ${FROM}`, () => twins(width));
  it(`T324.1 other variant at ${width}: stored; there and back: the next Duplicate is on purpose ${FROM}`, () => otherVariant(width, true));
  it(`T324.1 other variant, not stored at ${width}: there and back: the next Duplicate reads, then sends once ${FROM}`, () => otherVariant(width, false));
  it(`T324.1 other variant, waiting at ${width}: a Duplicate that waits is dropped, the one on purpose is sent once ${FROM}`, () => otherWaiting(width, true));
  it(`T324.1 other variant, waiting, not stored at ${width}: nothing is sent for the old one, the next reads, then sends once ${FROM}`, () => otherWaiting(width, false));
  it(`T324.1 other variant, on its way at ${width}: a Duplicate that is sent holds back the next one: one copy ${FROM}`, () => otherOnItsWay(width));
  it(`T324.1 two lost at once at ${width}: each next Duplicate reads first, one copy of each ${FROM}`, () => twoLost(width));
  it(`T324.1 no connection at ${width}: the line stays; back: one press, read first, one request [S0-0803]`, () => down(width));
  it(`T324.1 focus by mouse at ${width}: the keyboard stays at the pressed button's place [S0-0803]`, () => keyboard(width, "mouse"));
  it(`T324.1 focus by Space at ${width}: the keyboard stays at the pressed button's place [S0-0803]`, () => keyboard(width, "Space"));
  it(`T324.1 focus after a lost answer at ${width}: the same [S0-0803]`, () => keyboardLost(width));
  it(`T324.1 unsaved auction at ${width}: it stays unsaved and keeps what was typed [S0-0803]`, () => unsaved(width));
  it.runIf(width === 390)(`T324.1 one row at ${width}: the red line stands on one row at six widths [S0-0803]`, () => oneRow(width));
  it(`T324.1 leave alone at ${width}: two copies on purpose are two`, () => twoCopies(width));
  it(`T324.1 leave alone at ${width}: refused: ‘${REFUSED}’, the next press sends`, () => refused(width));
  it(`T324.1 leave alone at ${width}: a double click sends one request [ONE-PAGE 3]`, () => double(width));
  it(`T324.1 leave alone at ${width}: Delete in the rule's window keeps its line [T305]`, () => inTheWindow(width));
  it(`T324 design at ${width}: at rest, with the red line, with the copy [DESIGN.md]`, () => design(width));
  it(`T324 design planted faults at ${width}: each rule goes red on offer-rules [DESIGN.md]`, () => plantedFaults(width));
});
