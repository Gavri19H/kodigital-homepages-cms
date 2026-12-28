// T302.1: a condition of an offer rule stands in one short row, in one light box; at 390 and 1280. From the page of the order and its rulings alone.
// Every case has its own world, prints one line a step and is judged at its end. Every WANTED text is what the version before stores for the same presses.
import { describe } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { inWindow } from "./helpers/dyn-t249";
import { edit, newRule, pick, saveRule, type as fill } from "./helpers/dyn-t289";
import { answer, conditionTold, conditionsOf, entryLine, flip, keyboardLost, pressRow, put, removeAt, same, savedAndBack, tabTo, trial302, type Case302 } from "./helpers/dyn-t302";

const WANTED = {
  one: `{"groups":[{"field":"utm_source","op":"eq","value":"winter"}]}`,
  // five, three, two and oddOff: NOT YET SEEN on the version before (the local run ended earlier); its first full run says whether they are its texts
  five: `{"groups":[{"field":"amount","op":"range","from":1250,"to":24999},{"field":"date_et","op":"eq","value":20270115},{"field":"time_et","op":"gte","value":930},{"field":"answer_from_the_second_landing","op":"eq","value":"yes please"},{"field":"season","op":"in","values":["hills"]}]}`,
  list: `{"groups":[{"field":"season","op":"in","values":["hills","rain"]},{"field":"month","op":"not_in","values":["august"]},{"field":"state","op":"in","values":["CA","NY"]}]}`,
  oddOff: `{"groups":[{"field":"season","op":"in","values":["hills"]}]}`,
  keys: `{"groups":[{"field":"season","op":"in","values":["rain","hills","spring"]}]}`,
  keysOff: `{"groups":[{"field":"season","op":"in","values":["hills","spring"]}]}`,
  fiveText: `{"groups":[{"field":"utm_source","op":"eq","value":"5"}]}`,
  three: `{"groups":[{"field":"utm_source","op":"eq","value":"winter","or_group":"g1"},{"field":"utm_campaign","op":"eq","value":"spring","or_group":"g1"},{"field":"utm_medium","op":"eq","value":"cpc"}]}`,
  two: `{"groups":[{"field":"utm_source","op":"eq","value":"winter"},{"field":"utm_medium","op":"eq","value":"cpc"}]}`,
};
const fresh = async ({ h }: Case302) => { await newRule(h.p); await fill(h.p, "Rule name", "Autumn"); };
const LONG_FIELD = "answer_from_the_second_landing";
const three = async (c: Case302) => { const { p } = c.h; await put(p, { field: "utm_source", op: "eq", values: ["winter"] }); await put(p, { field: "utm_campaign", op: "eq", values: ["spring"], or: true }); await put(p, { field: "utm_medium", op: "eq", values: ["cpc"] }); };
const shape = (got: string, want: string) => got === want ? "" : `the conditions stand as ${got}, not ${want}`;

for (const width of [390, 1280]) describe.skipIf(!hasSqlite)(`${width}px`, () => {
  trial302("T302.1 row 1", width, async c => {
    await fresh(c); await put(c.h.p, { field: "utm_source", op: "eq", values: ["winter"] }); const r = await c.reads(), row = r.boxes[0]?.rows[0];
    await c.step("UTM Source is winter", [...conditionTold(r, width), shape(r.shape, "[UTM Source]"), row?.op?.text === "is" ? "" : `the comparison reads "${row?.op?.text}"`, row?.values[0]?.text === "winter" ? "" : "the value isn't winter"]);
    await savedAndBack(c, WANTED.one);
  });
  trial302("T302.1 row 2", width, async c => {
    await fresh(c); const { p } = c.h; await put(p, { field: "amount", op: "range", values: ["1250", "24999"] }); await put(p, { field: "date_et", op: "eq", values: ["2027-01-15"] }); await put(p, { field: "time_et", op: "gte", values: ["09:30"] });
    await put(p, { field: "", custom: LONG_FIELD, op: "eq", values: ["yes please"] }); await put(p, { field: "season", op: "in", on: ["Walking in the green hills"] });
    const r = await c.reads(), rows = r.boxes.flatMap(b => b.rows); await c.step("two numbers, a date, a time, a custom field, a list", [...conditionTold(r, width, 0, false), rows.length === 5 ? "" : `${rows.length} conditions, not 5`, N2(rows[0]?.values.map(v => v.text)) === N2(["1250", "24999"]) ? "" : "the two numbers don't stand there",
      rows[3]?.kind ? "" : "the custom field lost its kind of value", [rows[3]?.field, rows[3]?.custom].some(k => k?.text.includes(LONG_FIELD) || k?.title.includes(LONG_FIELD)) ? "" : `the custom name doesn't stand there: the field reads "${rows[3]?.field.text}"`]);
    await savedAndBack(c, WANTED.five);
  });
  trial302("T302.1 row 2 list", width, async c => {
    await fresh(c); const { p } = c.h; await put(p, { field: "season", op: "in", on: ["Walking in the green hills", "Late autumn rain"] }); await put(p, { field: "month", op: "not_in", on: ["August"] }); await put(p, { field: "state", op: "in", on: ["CA", "NY"] });
    const r = await c.reads(), [a, b, s] = r.boxes.flatMap(x => x.rows), on = (x: typeof a) => x?.switches.map(s => (s.on ? "+" : "-") + s.text).join(", ");
    await c.step("three lists", [...conditionTold(r, width, 0, false), on(a) === "+Walking in the green hills, -Early spring mornings, +Late autumn rain" ? "" : `the answers of Season stand as switch rows: ${on(a) || "none"}`, b?.switches.length === 8 && b.switches.filter(s => s.on).map(s => s.text).join() === "August" ? "" : `the answers of Month stand as switch rows: ${on(b) || "none"}`, s?.marks.join() === "CA,NY" && !s.switches.length ? "" : `State has no answers: its values are no small marks: ${s?.marks.join() || "none"}`]);
    await savedAndBack(c, WANTED.list);
    await c.w.make("Autumn odd", "eligibility", 5, "active", { conditions_json: { groups: [{ field: "season", op: "in", values: ["hills", "zebra"] }] } }); const was = conditionsOf(c.w, "Autumn odd"); await c.h.load(); await edit(c.h, "Autumn odd");
    const o = (await c.reads()).boxes[0]?.rows[0]; await c.step("a stored value that is no answer", [o?.switches.some(s => s.on && s.text.includes("zebra")) ? "" : `zebra is no switch row that is on: ${on(o) || "none"}`]); await savedAndBack(c, was, "Autumn odd");
    if (await flip(p, "zebra")) await savedAndBack(c, WANTED.oddOff, "Autumn odd").catch(e => c.step("zebra off", [String(e).slice(0, 300)]));
  });
  trial302("T302.1 row 2 keys", width, async c => {
    const { p } = c.h, last = async () => (await c.reads()).boxes.flatMap(b => b.rows).at(-1), isOn = async (t: string) => !!(await last())?.switches.find(s => s.text.includes(t))?.on, rest = () => p.waitForTimeout(400), faults: string[] = [], rows: string[] = [], RAIN = "Late autumn rain";
    // (a) three answers, three ways to press; the version before has no switch rows, there the same answers go in by Add answer
    await fresh(c); await put(p, { field: "season", op: "in" });
    for (const [text, how] of [[RAIN, "Space"], ["Walking in the green hills", "words"], ["Early spring mornings", "switch"]] as const) { const missing = await pressRow(p, text, how); if (missing) { faults.push(missing); await answer(p, text); continue; } rows.push(text);
      if (!await isOn(text)) faults.push(`"${text}" isn't on right away (${how})`); await rest(); for (const t of rows) if (!await isOn(t)) faults.push(`"${t}" doesn't stay on (after ${how} on "${text}")`); }
    await c.step("(a) Space, a press on the words, a press on the switch", faults); await savedAndBack(c, WANTED.keys);
    const missing = await pressRow(p, RAIN, "Space"); await rest(); await c.step("(a) Space again", [missing || (await isOn(RAIN) ? `"${RAIN}" is still on` : "")]); if (!missing) await savedAndBack(c, WANTED.keysOff);
    // (b) the name of a custom field, left by Tab
    await c.h.load(); await fresh(c); await inWindow(p, "\\+ Add condition").last().click(); await p.locator("[aria-label=Field]:visible").last().selectOption("__lgcustom__"); await p.locator('[aria-label="Custom field name"]:visible').last().focus(); await p.keyboard.type(LONG_FIELD); await p.keyboard.press("Tab"); await rest();
    await c.step("(b) a custom name, then Tab", [await keyboardLost(p, 0, "Tab")]);
    // (c) the kind of a stored number, changed by the keyboard
    await c.w.make("Autumn five", "eligibility", 5, "active", { conditions_json: { groups: [{ field: "utm_source", op: "eq", value: 5 }] } }); await c.h.load(); await edit(c.h, "Autumn five"); const was = await last();
    await p.locator("[aria-label=Condition]:visible").last().focus(); const kind = await tabTo(p, `a.matches("[data-t302-kind]")`, 5); if (kind) { await p.keyboard.press("t"); await rest(); if ((await last())?.kind?.text === "Number") { await p.locator("[data-t302-kind]").selectOption({ label: "Text" }); await rest(); } }
    const now = await last(); await c.step("(c) Number changed to Text", [was?.kind?.text === "Number" ? "" : `the kind of the stored 5 reads "${was?.kind?.text ?? "nothing"}"`, kind ? await keyboardLost(p, 0, "the change of the kind") : "Tab doesn't reach the kind of value", now?.kind?.text === "Number" ? "the kind is still Number" : "", now?.values[0]?.text === "5" ? "" : `the value is "${now?.values[0]?.text}", not 5`]);
    await saveRule(c.h); await c.step("(c) Save rule", same(c.w, "Autumn five", WANTED.fiveText));
    // (d) a list at a field without answers
    await c.h.load(); await fresh(c); await put(p, { field: "utm_source", op: "in" }); const line = [await entryLine(p)];
    for (const v of ["winter", "spring"]) { await p.locator('[aria-label="New value"]:visible').last().focus(); await p.keyboard.type(v); if (await tabTo(p, `a.matches("button") && clean(a.innerText) === "Add"`, 4)) await p.keyboard.press("Enter"); else line.push("Tab doesn't reach Add"); await rest(); }
    const marks = (await last())?.marks.join(); await c.step("(d) a list at UTM Source, two values", [...line, await entryLine(p), marks === "winter,spring" ? "" : `the marks are ${marks || "none"}`]);
  });
  trial302("T302.1 row 3", width, async c => {
    await fresh(c); await three(c); const r = await c.reads(); await c.step("+ or, + Add condition", [...conditionTold(r, width, 0, false), shape(r.shape, "[UTM Source or UTM Campaign] and [UTM Medium]")]);
    await pick(c.h.p, "Match", "Match any"); await c.step("Match any", [shape((await c.reads()).shape, "[UTM Source or UTM Campaign] or [UTM Medium]")]); await savedAndBack(c, WANTED.three);
    await c.step("Edit, Match any", [shape((await c.reads()).shape, "[UTM Source or UTM Campaign] or [UTM Medium]")]);
  });
  trial302("T302.1 row 4", width, async c => {
    await fresh(c); await three(c); await removeAt(c.h.p, 1); const r = await c.reads(); await c.step("the middle one removed", [shape(r.shape, "[UTM Source] and [UTM Medium]")]);
    await savedAndBack(c, WANTED.two); const s = (await c.reads()).boxes.flatMap(b => b.rows.map(x => x.values[0]?.text)).join(); await c.step("their values", [s === "winter,cpc" ? "" : `the values are ${s}`]);
  });
});
function N2(x: unknown) { return JSON.stringify(x); }
