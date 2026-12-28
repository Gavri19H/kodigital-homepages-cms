// T302.2 and T302.3: nothing repeats the conditions; a rule whose conditions can't be edited here keeps them as stored. And how the window saves. At 390 and 1280.
// From the page of the order and its rulings alone. Every case has its own world, prints one line a step and is judged at its end.
import { describe } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { inWindow, until } from "./helpers/dyn-t249";
import { cancel, edit, newRule, saveRule, type as fill } from "./helpers/dyn-t289";
import { conditionsOf, put, quietTold, read, removeAt, same, savedAndBack, trial302, type Case302, type Read } from "./helpers/dyn-t302";

const NOTE = { groups: [{ field: "utm_source", op: "eq", value: "winter", note: "kept" }] }, LONG_CODE = JSON.stringify({ groups: [...Array.from({ length: 14 }, (_, i) => ({ field: "utm_source", op: "eq", value: "winter " + i, note: "kept" })), { field: "utm_campaign", op: "eq", value: "w".repeat(600), note: "kept" }] });
const TWO = `{"groups":[{"field":"utm_source","op":"eq","value":"winter"},{"field":"utm_medium","op":"eq","value":"cpc"}]}`, NOTHING = `{"groups":[]}`;
const repeats = (r: Read) => [...r.sentences.map(s => `a sentence stands there: ${s}`), r.advanced ? `"Advanced" stands ${r.advanced} times` : ""];
const single = (r: Read, want: number) => [r.none === want ? "" : `"No conditions — this rule always applies." stands ${r.none} times, not ${want}`, ...repeats(r), r.adds === 1 ? "" : `"+ Add condition" stands ${r.adds} times`];
const stays = (r: Read) => [r.line === 1 ? "" : `"These conditions can’t be edited here. They stay as stored." stands ${r.line} times, not once`, r.advanced ? `"Advanced" stands ${r.advanced} times` : "", r.adds ? "+ Add condition stands there" : "", r.none ? "the line about no conditions stands there" : "", r.boxes.length ? "conditions stand there to edit" : "", r.bar ? "" : "Match all, Match any is gone", ...r.sentences, ...r.out];
const openFold = async (c: Case302, open: boolean) => { const r = await c.reads(); if (r.fold !== "none" && (r.fold === "open") !== open) await c.h.p.locator("[data-t302-fold]").click(); return c.reads(); };

for (const width of [390, 1280]) describe.skipIf(!hasSqlite)(`${width}px`, () => {
  trial302("T302.2 row 1", width, async c => {
    await c.w.make("Autumn", "eligibility", 5, "active", { conditions_json: { groups: [{ field: "utm_source", op: "eq", value: "winter" }] } }); await c.h.load(); await edit(c.h, "Autumn"); const r = await c.reads();
    await c.step("Edit", [...repeats(r), r.none ? "the line about no conditions stands beside a condition" : "", r.shape === "[UTM Source]" ? "" : `the conditions stand as ${r.shape}`, r.between.length ? `between Match all and the box stands: ${r.between.join(" / ")}` : "", r.bar ? "" : "Match all, Match any is gone"]);
  });
  trial302("T302.2 row 2", width, async c => {
    await c.w.make("Autumn", "eligibility", 5); await c.h.load(); await edit(c.h, "Autumn"); await c.step("Edit without conditions", single(await c.reads(), 1));
    await inWindow(c.h.p, "\\+ Add condition").last().click(); const r = await c.reads(); await c.step("+ Add condition", [...single(r, 0), r.boxes.length === 1 ? "" : `${r.boxes.length} boxes, not 1`]); await removeAt(c.h.p, 0); await c.step("Remove", single(await c.reads(), 1));
  });
  trial302("T302.2 row 4", width, async c => {
    await newRule(c.h.p); await fill(c.h.p, "Rule name", "Autumn"); await c.step("New rule", single(await c.reads(), 1)); await put(c.h.p, { field: "utm_source", op: "eq", values: ["winter"] }); await removeAt(c.h.p, 0);
    await savedAndBack(c, NOTHING); await c.step("Edit", single(await c.reads(), 1));
  });
  trial302("T302.3 row 1", width, async c => {
    await c.w.make("Autumn", "eligibility", 5, "active", { conditions_json: NOTE }); await c.h.load(); await edit(c.h, "Autumn"); const r = await c.reads(); await c.step("Edit", [...stays(r), ...quietTold(r), r.fold === "closed" ? "" : `the fold Stored conditions is ${r.fold}, not closed`, r.code?.seen ? "the stored code is in sight" : ""]);
  });
  trial302("T302.3 row 2", width, async c => {
    const id = await c.w.make("Autumn", "eligibility", 5, "active", { conditions_json: NOTE }); c.w.s.db.prepare("UPDATE leadgen_funnel_rules SET conditions_json = ? WHERE public_id = ?").run(LONG_CODE, id); await c.h.load(); await edit(c.h, "Autumn"); const r = await openFold(c, true), k = r.code;
    const text = (k?.text ?? "").replace(/\s/g, ""), whole = text.includes("w".repeat(600)) && text.includes("winter13") && text.split('"note"').length === 16;
    await c.step("the fold opened", [r.fold === "open" ? "" : `the fold Stored conditions is ${r.fold}`, !k?.seen ? "no stored code is in sight" : "", ...(k ? [k.editable ? "the stored code can be typed into" : "", k.wide > 1 ? `the code runs ${k.wide} px out of its box` : "", whole ? "" : `the code isn't whole: ${k.text.slice(0, 80)}`, k.h > 260 ? `the code is ${Math.round(k.h)} px high and doesn't scroll inside` : "", k.scrolls ? "" : "the long code has no scrolling of its own"] : []), ...r.out]);
    await cancel(c.h.p); await c.step("Cancel", same(c.w, "Autumn", LONG_CODE));
  });
  trial302("T302.3 row 3", width, async c => {
    await c.w.make("Autumn", "eligibility", 5, "active", { conditions_json: NOTE }); const was = conditionsOf(c.w, "Autumn"), row = () => JSON.stringify(c.w.rules()), all = row(); await c.h.load(); await edit(c.h, "Autumn"); await fill(c.h.p, "Rule name", "Autumn late");
    c.ask.way = "refused"; await inWindow(c.h.p, "Save rule").click(); await c.h.p.waitForTimeout(600); const r = await c.reads(); await c.step("Save rule, refused", [row() === all ? "" : "the table changed", r.open ? "" : "the window is closed", ...(r.open ? stays(r) : [])]);
    await saveRule(c.h); await c.step("only the name changed, Save rule", same(c.w, "Autumn late", was)); await c.h.load(); await edit(c.h, "Autumn late"); await c.step("reload, Edit", [...stays(await c.reads()), ...same(c.w, "Autumn late", was)]);
  });
  trial302("T302 saving", width, async c => {
    const { p } = c.h, seen = (r: Read) => JSON.stringify([r.shape, r.boxes.flatMap(b => b.rows).map(x => x.values.map(v => v.text))]), press = () => inWindow(p, "Save rule").click(), stored = () => c.w.rules().filter(r => r.rule_name === "Autumn").length;
    await newRule(p); await fill(p, "Rule name", "Autumn"); await put(p, { field: "utm_source", op: "eq", values: ["winter"] }); await put(p, { field: "utm_medium", op: "eq", values: ["cpc"] }); const before = seen(await c.reads());
    const kept = async (name: string, count: number) => { const r = await until(p, () => read(p), x => !x.open || !!x.said.length, 4000); await c.step(name, [r.open ? "" : "the window is closed", seen(r) === before ? "" : `the conditions stand as ${seen(r)}, before ${before}`, r.said.length ? "" : "no line says that it isn't saved", stored() === count ? "" : `Autumn is stored ${stored()} times, not ${count}`], "said " + JSON.stringify(r.said).slice(0, 160)); };
    c.ask.way = "refused"; await press(); await kept("Save rule, refused", 0); c.ask.way = "lost"; await press(); await kept("Save rule, the answer lost", 1);
    await press(); await until(p, () => read(p), r => !r.open, 4000); await c.step("Save rule again", [stored() === 1 ? "" : `Autumn is stored ${stored()} times, not once`, ...same(c.w, "Autumn", TWO)]);
    await c.h.load(); await edit(c.h, "Autumn"); await c.step("reload, Edit", [seen(await c.reads()) === before ? "" : `the conditions stand as ${seen(await c.reads())}`]);
    await put(p, { field: "utm_campaign", op: "eq", values: ["spring"] }); const from = c.h.log.length; c.ask.way = "late"; await press(); await until(p, async () => c.h.writes(from).length, n => n > 0, 3000); await inWindow(p, "(Save rule|Saving.*)").first().click({ force: true, timeout: 1500 }).catch(() => {}); await p.waitForTimeout(600);
    const sent = c.h.writes(from).length; c.ask.release(); await p.waitForTimeout(600); const total = c.h.writes(from).length; await c.step("a second press while it saves", [sent === 1 && total === 1 ? "" : `sent ${total} times, not once`, conditionsOf(c.w, "Autumn").includes("spring") ? "" : "the third condition isn't stored"]);
  });
});
