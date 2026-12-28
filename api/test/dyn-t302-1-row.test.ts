// T302.1: a condition of an offer rule stands in one short row, in one light box; at 390 and 1280. From the page of the order and its rulings alone.
// Every case has its own world, prints one line a step and is judged at its end. Every WANTED text is what the version before stores for the same presses.
import { describe } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { edit, newRule, pick, type as fill } from "./helpers/dyn-t289";
import { conditionTold, conditionsOf, flip, put, removeAt, savedAndBack, trial302, type Case302 } from "./helpers/dyn-t302";

const WANTED = {
  one: `{"groups":[{"field":"utm_source","op":"eq","value":"winter"}]}`,
  // five, three, two and oddOff: NOT YET SEEN on the version before (the local run ended earlier); its first full run says whether they are its texts
  five: `{"groups":[{"field":"amount","op":"range","from":1250,"to":24999},{"field":"date_et","op":"eq","value":20270115},{"field":"time_et","op":"gte","value":930},{"field":"answer_from_the_second_landing","op":"eq","value":"yes please"},{"field":"season","op":"in","values":["hills"]}]}`,
  list: `{"groups":[{"field":"season","op":"in","values":["hills","rain"]},{"field":"month","op":"not_in","values":["august"]},{"field":"state","op":"in","values":["CA","NY"]}]}`,
  oddOff: `{"groups":[{"field":"season","op":"in","values":["hills"]}]}`,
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
      rows[3]?.kind ? "" : "the custom field lost its kind of value", rows[3]?.custom?.text === LONG_FIELD ? "" : "the custom name doesn't stand there"]);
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
