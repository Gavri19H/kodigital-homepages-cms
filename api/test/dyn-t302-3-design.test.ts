// T302: the design of an offer rule's window with conditions, on its four screens and in two states, at 390 and 1280; and the faults put into the page's own elements.
// Funnel editor, Side panel and Canvas: NOT HERE. What stands on the page behind the window is old and isn't judged.
import { describe } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { picture } from "./helpers/cms-design";
import { settle } from "./helpers/dyn-t249";
import { edit, newRule, type as fill } from "./helpers/dyn-t289";
import { NAME, fillNew, lineTold, makeStored, pressSave, rest, setFold, setSwitch } from "./helpers/dyn-t301";
import { EIGHT, MORE, conditionTold, designTold, plantAll, put, quietTold, trial302, type Case302 } from "./helpers/dyn-t302";

const ONE = { groups: [{ field: "utm_source", op: "eq", value: "winter" }] };
const OPEN: Record<string, (c: Case302) => Promise<string[]>> = {
  "offer-rule-new": async ({ h }) => { await newRule(h.p); await fill(h.p, "Rule name", "Autumn"); await put(h.p, { field: "utm_source", op: "eq", values: ["winter"] }); return []; },
  "offer-rule-edit": async ({ h, w }) => { await w.make("Autumn", "eligibility", 5, "active", { conditions_json: { groups: [{ field: "utm_source", op: "eq", value: "winter", or_group: "g1" }, { field: "utm_campaign", op: "eq", value: "spring", or_group: "g1" }] } }); await h.load(); await edit(h, "Autumn"); return []; },
  "offer-rule-address": async ({ h, w }) => { await fillNew(h, w); await put(h.p, { field: "utm_source", op: "eq", values: ["winter"] }); return refused(h.p, await pressSave(h)); },
  "offer-rule-address-edit": async ({ h, w }) => { await makeStored(w, NAME, { conditions_json: ONE }); await h.load(); await edit(h, NAME); await setFold(h.p, true); await setSwitch(h.p, false); return refused(h.p, await pressSave(h)); },
};
async function refused(p: Case302["h"]["p"], sent: string[]) { return [...sent.map(s => "the press sent " + s), ...(await lineTold(p, await rest(p))).map(t => `${t.rule}: ${t.says}`)]; }
const still = async (c: Case302) => { await c.h.p.mouse.move(2, 2); await c.h.p.evaluate("document.activeElement?.blur()"); await settle(c.h.p); };
const view = async (c: Case302, screen: string) => { const bad = await OPEN[screen]!(c); await still(c); await picture(c.h.p, screen); await c.step(screen, [...bad, ...await designTold(c.h.p, screen, screen.includes("address"), c.width)]); };

for (const width of [390, 1280]) describe.skipIf(!hasSqlite)(`${width}px`, () => {
  trial302("Design new", width, c => view(c, "offer-rule-new"));
  trial302("Design edit", width, c => view(c, "offer-rule-edit"));
  trial302("Design refused", width, async c => { await view(c, "offer-rule-address"); await c.h.load(); await view(c, "offer-rule-address-edit"); });
  trial302("Design kinds", width, async c => { const { p } = c.h; await newRule(p); await fill(p, "Rule name", "Autumn");
    for (const x of [{ field: "date_et", op: "eq", values: ["2027-01-15"] }, { field: "time_et", op: "gte", values: ["09:30"] }, { field: "amount", op: "range", values: ["1250", "24999"] }, { field: "", custom: "answer_from_the_second_landing", op: "eq", values: ["yes"] }, { field: "season", op: "in", on: ["Walking in the green hills", "Late autumn rain"] }]) await put(p, x);
    await still(c); await p.locator("[aria-label=Field]:visible").last().evaluate((e: any) => e.scrollIntoView({ block: "center" })); await settle(p); await picture(p, "offer-rule-kinds"); await c.step("offer-rule-kinds", conditionTold(await c.reads(), width, 0, false)); });
  trial302("Design stored", width, async c => { const id = await c.w.make("Autumn", "eligibility", 5, "active", { conditions_json: { groups: [{ ...ONE.groups[0], note: "kept" }] } });
    c.w.s.db.prepare("UPDATE leadgen_funnel_rules SET conditions_json = ? WHERE public_id = ?").run(JSON.stringify({ groups: Array.from({ length: 12 }, (_, i) => ({ ...ONE.groups[0], value: "winter-" + "long".repeat(i * 4), note: "kept" })) }), id); await c.h.load(); await edit(c.h, "Autumn");
    if ((await c.reads()).fold === "closed") await c.h.p.locator("[data-t302-fold]").click(); await still(c); await picture(c.h.p, "offer-rule-stored"); const r = await c.reads(); await c.step("offer-rule-stored", [...conditionTold(r, width), ...quietTold(r), r.line === 1 ? "" : `the line stands ${r.line} times`, r.fold === "open" ? "" : `the fold is ${r.fold}`, r.code && r.code.wide <= 1 ? "" : `the code runs ${r.code?.wide} px out of its box`]); });
  trial302("planted faults", width, async c => { for (const screen of Object.keys(OPEN)) { c.w.s.db.prepare("DELETE FROM leadgen_funnel_rules WHERE rule_name LIKE 'Autumn%'").run(); await c.h.load(); await OPEN[screen]!(c); await still(c); const all = screen === "offer-rule-new" ? [...EIGHT, ...MORE] : EIGHT; await c.step(`${screen}: ${all.length} planted faults`, await plantAll(c.h.p, screen, width, all)); } });
});
