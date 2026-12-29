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
describe("piece 6", () => {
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

  it("T479.1-17 P05:ST-184 catalogue", () => {
    expect(CONTROLS.filter(c => labels(c).length < 2)).toEqual([]);
    expect(new Set(CONTROLS).size).toBe(CONTROLS.length);
  });

  it("T479.1-17 P05:ST-184 every offered option including Choice and whole-map leaks",async()=>{
    const wrong:Wrong={};
    for(const c of mapped){
      const problems=faults(c,await model(entryOf(c),rowOf(c).role));
      if(problems.length) wrong[c]=problems;
    }
    expect.soft(wrong,"select each part → foreign or missing options").toEqual({});
    const leaks: Wrong = {}, all: Wrong = {};
    const places = new Set(CONTROLS.filter(c => Object.hasOwn(ADD_PART_TYPES, entryOf(c)) && rowOf(c).role).map(c => `${entryOf(c)} ${rowOf(c).role}`));
    for (const place of places) {
      const [entry, role] = place.split(" ") as [string, string], found = strangers(entry, await model(entry, role));
      if (found.length) leaks[place] = found;
      const whole = strangers(entry, lookPanelRole(role as Parameters<typeof lookPanelRole>[0], MAP_ROWS, "part"));
      if (whole.length) all[place] = whole;
    }
    expect(leaks).toEqual({});
  });
  it("T479.1-15 P05:CP-P03 one manual owner per shortcut value",async()=>{
    const bad:string[]=[];
    for(const c of mapped){
      const role=rowOf(c).role;
      const m=await model(entryOf(c),role);
      const keys=m.tabs.flatMap(t=>t.keys.map(k=>k.key));
      const shortcuts=chips(m).filter(p=>p.control===c);
      if(shortcuts.length!==1) bad.push(c+" chips "+shortcuts.length);
      for(const p of shortcuts) for(const option of p.options){
        const manual:Record<string,unknown>={};
        for(const [key,value] of Object.entries(option.values)){
          const n=keys.filter(k=>k===key).length;
          if(n!==1)bad.push(c+" "+key+" owners "+n);
          else manual[key]=value;
        }
        if(!isDeepStrictEqual(manual,option.values))bad.push(c+" "+option.label+" differs");
      }
    }
    expect(bad,"apply each shortcut → expected only the same manual keys").toEqual([]);
  });
});
