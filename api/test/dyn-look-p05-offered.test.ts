// P05 W10 · ST-184 (PLAN-P05 §5.1 W10; REQUESTS lines 356, 874, 1488): on a part, the look panel offers exactly the
// options that part's old control has. Not fewer because its map row holds fewer, and never another part's.
//
// The panel gets its model from POST looks/plan, which names the part; that reply is what is read here. The expected
// options are the old controls' own, from the editor's catalogue, never from the map files. A control whose row is not
// mapped yet has no chips to compare: it is printed, and at P05's final gate (P05_FINAL=1) none may be left.
import { isDeepStrictEqual } from "node:util";
import { beforeAll, describe, expect, it } from "vitest";
import "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { lookPanelRole, type LookPanelRole } from "../src/admin/leadgen/look-panel/model";
import { ADD_PART_TYPES } from "../src/admin/leadgen/studio/add-part";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { adminCall } from "./helpers/dyn-look-b3";
import { makePart } from "./helpers/dyn-look-check7-inputs";
import { SEC, seed } from "./helpers/dyn-look-s6-apply";
import { OPTION_CONTROLS as CONTROLS } from "./helpers/dyn-look-p05-draw";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { env, hasSqlite } from "./helpers/x06-a2-sqlite";

type Control = { id: string; tab: string; options?: { label: string }[] };
const catalogue = new Map<string, Control>();
(function walk(v: unknown): void {
  if (!v || typeof v !== "object") return;
  const o = v as Partial<Control>;
  if (typeof o.id === "string" && typeof o.tab === "string" && o.id.includes("/")) catalogue.set(o.id, o as Control);
  Object.values(v).forEach(walk);
})(CATALOGUE);
const labels = (control: string) => (catalogue.get(control)?.options ?? []).map(o => o.label);
const entryOf = (control: string) => control.split("/")[0]!;
const rowOf = (control: string) => MAP_ROWS.find(r => r.control === control)!;
const mapped = CONTROLS.filter(c => rowOf(c).kind === "look");

const chips = (model: LookPanelRole) => model.tabs.flatMap(t => t.presets);
const variants = (model: LookPanelRole) => model.tabs.flatMap(t => t.keys).filter(k => k.key === "place.variant")
  .flatMap(k => k.control.kind === "select" ? k.control.options.map(String) : []);

/** What is wrong with the panel's offer for one control on its own part. */
function faults(control: string, model: LookPanelRole): string[] {
  const row = chips(model).find(p => p.control === control);
  const offered = row?.options.map(o => o.label) ?? [], out: string[] = [];
  // CRB-006: an option that turns the part into another type is a setting in the Content tab, not a Style chip.
  const content = new Set([...catalogue.values()].filter(c => c.tab === "Content" && entryOf(c.id) === entryOf(control)).flatMap(c => labels(c.id)));
  for (const label of labels(control)) if (!offered.includes(label) && !content.has(label)) out.push(`not offered: ${label}`);
  for (const label of offered) if (!labels(control).includes(label)) out.push(`not the control's: ${label}`);
  if (new Set(offered).size !== offered.length) out.push("offered twice");
  return out;
}
/** Chips and variant values that belong to another part. */
function strangers(entry: string, model: LookPanelRole): string[] {
  const own = chips(model).filter(p => entryOf(p.control) === entry);
  const values = new Set(own.flatMap(p => p.options.map(o => String(o.values["place.variant"]))));
  return [...chips(model).filter(p => entryOf(p.control) !== entry).map(p => p.control),
    ...variants(model).filter(v => !values.has(v)).map(v => `place.variant ${v}`)];
}

type Wrong = Record<string, string[]>;
/** S0 line 2023: held until the panel asks for the part's own rows (w10-panel.patch, P07 M2). Until then it offers what the
 *  whole map gives, place for place. Any other list is another fault, or the patch is in, and the case is judged.
 *  P05_RUN_HELD=1 and P05_FINAL=1 hold nothing. */
const HOLDS = process.env.P05_RUN_HELD !== "1" && process.env.P05_FINAL !== "1";
const wholeMap = (wrong: Wrong, all: Wrong) => Object.keys(wrong).length > 0 && isDeepStrictEqual(wrong, all);

/** S0 line 2046: held only while exactly these two are missing. They turn Choice into another part type, so they become its
 *  Answer type setting in the Content tab (CRB-006). */
const answerType = (control: string, wrong: string[]) => control === "part-choice/style/look"
  && isDeepStrictEqual([...wrong].sort(), ["not offered: Buttons", "not offered: Icon cards"]);

describe.skipIf(!hasSqlite)("ST-184: the panel offers each part its old control's options", () => {
  let model: (entry: string, role: string) => Promise<LookPanelRole>;
  beforeAll(() => {
    const db = seed(), environment = { ...env(db), CACHE: makeKvStub().kv };
    model = async (entry, role) => {
      const node = makePart(entry, 1);
      db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify({ components: [node] }), SEC.a);
      const { status, text } = await adminCall(environment, "POST", "/looks/plan",
        { scope: "part", targetId: SEC.a, part: { partType: node.type, partIndex: 0 }, role });
      expect(status, text.slice(0, 300)).toBe(200);
      return JSON.parse(text).model;
    };
    return () => db.close();
  });

  it("every control of the design has its options in the catalogue", () => {
    expect(CONTROLS.filter(c => labels(c).length < 2)).toEqual([]);
    expect(new Set(CONTROLS).size).toBe(CONTROLS.length);
  });

  it.for(mapped)("%s: exactly its own options", async (control, ctx) => {
    const wrong = faults(control, await model(entryOf(control), rowOf(control).role));
    if (HOLDS && answerType(control, wrong)) ctx.skip(`HELD line 742 (S0 line 2046), waits for CRB-006 (P07 M3): ${wrong.join(", ")}`);
    expect(wrong).toEqual([]);
  });

  it("no part is offered another part's options", async ctx => {
    const wrong: Wrong = {}, all: Wrong = {};
    const places = new Set(CONTROLS.filter(c => Object.hasOwn(ADD_PART_TYPES, entryOf(c)) && rowOf(c).role).map(c => `${entryOf(c)} ${rowOf(c).role}`));
    for (const place of places) {
      const [entry, role] = place.split(" ") as [string, string], found = strangers(entry, await model(entry, role));
      if (found.length) wrong[place] = found;
      const whole = strangers(entry, lookPanelRole(role as Parameters<typeof lookPanelRole>[0], MAP_ROWS, "part"));
      if (whole.length) all[place] = whole;
    }
    if (HOLDS && wholeMap(wrong, all)) ctx.skip(`HELD line 2023, waits for w10-panel.patch (P07 M2): ${Object.keys(wrong).length} places`);
    expect(wrong).toEqual({});
  });

  it("planted: the Choice Look case is held for its two options only", () => {
    const two = ["not offered: Icon cards", "not offered: Buttons"], look = "part-choice/style/look";
    expect(answerType(look, two)).toBe(true);
    for (const other of [[], two.slice(1), [...two, "not offered: Pills"], [...two, "not the control's: Pills"]]) expect(answerType(look, other)).toBe(false);
    expect(answerType("part-yes-no/style/look", two)).toBe(false);
  });

  it("controls still waiting for their row are named, and none waits at the final gate", () => {
    const waiting = CONTROLS.filter(c => !mapped.includes(c));
    console.log(`offered_json ${JSON.stringify({ controls: CONTROLS.length, mapped: mapped.length, waiting })}`);
    if (process.env.P05_FINAL === "1") expect(waiting).toEqual([]);
  });

  it("planted: the hold ends when a place is repaired or another fault appears", () => {
    const all = { a: ["x"], b: ["y"] };
    expect([wholeMap(all, all), wholeMap({ a: ["x"] }, all), wholeMap({ ...all, b: ["y", "z"] }, all), wholeMap({}, {})]).toEqual([true, false, false, false]);
  });

  it("planted: an option dropped, added or taken from another part is caught", () => {
    const control = "part-button/style/look", option = (label: string, value: string) => ({ label, values: { "place.variant": value } });
    const panel = (options: ReturnType<typeof option>[], more: string[] = [], other: string[] = []) => ({ role: "button", label: "", states: [], tabs: [{
      group: "place", label: "", presets: [{ control, label: "Look", options }, ...other.map(c => ({ control: c, label: "Look", options: [] }))],
      keys: [{ key: "place.variant", label: "", control: { kind: "select", options: [...options.map(o => o.values["place.variant"]), ...more] } }],
    }] }) as unknown as LookPanelRole;
    const all = [option("Filled", "a"), option("Outline", "b"), option("Soft", "c"), option("Text link", "d")];
    expect(faults(control, panel(all))).toEqual([]);
    expect(faults(control, panel(all.slice(1)))).toEqual(["not offered: Filled"]);
    expect(faults(control, panel([...all, option("Dial", "e")]))).toEqual(["not the control's: Dial"]);
    expect(strangers("part-button", panel(all))).toEqual([]);
    expect(strangers("part-button", panel(all, ["pills"], ["part-choice/style/look"]))).toEqual(["part-choice/style/look", "place.variant pills"]);
  });
});
