// P05 W01b: what a family spec says the old control stored (`old_writes`) must be what the old editor really stored.
// The captures come from test/helpers/dyn-look-p05-oldside.ts, which drives the old editor at the base sha; a spec is
// compared with them, never the other way round. P05_OLDSIDE = the capture file, for the comparison of every spec.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { describe, expect, it } from "vitest";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import type { CatalogueControl } from "../src/admin/leadgen/inspector/types";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";

type OldWrites = Record<string, Record<string, unknown>>;
type Capture = Record<string, { owner: string; path: string; value: unknown }[]>;
type Faults = (control: string, oldWrites: OldWrites, capture: Capture) => string[];
const API = join(import.meta.dirname, ".."), HELPER = join(API, "test/helpers/dyn-look-p05-oldside.ts"), FAMILIES = join(API, "scripts/dyn-look/map-gen/families");
const faultsOf = async (): Promise<Faults> => {
  if (!existsSync(HELPER)) throw new Error("the old side is not built: test/helpers/dyn-look-p05-oldside.ts");
  return ((await import(HELPER)) as { oldWritesFaults: Faults }).oldWritesFaults;
};

describe("W01b: a spec's old_writes against the captured save", () => {
  const CONTROL = "part-x/style/look";
  const capture: Capture = {
    Rounded: [{ owner: "part", path: "props.dyn.x.corners", value: 1 }, { owner: "part", path: "props.dyn.x.box", value: { a: 1, b: "two" } }],
    None: [{ owner: "part", path: "props.dyn.x.corners", value: null }],
  };
  const right: OldWrites = { Rounded: { "props.dyn.x.corners": 1, "props.dyn.x.box": { b: "two", a: 1 } }, None: { "props.dyn.x.corners": null } };
  const changed = (option: string, path: string, value: unknown): OldWrites => ({ ...right, [option]: { ...right[option], [path]: value } });
  const without = (o: Record<string, unknown>, key: string) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== key));

  it("the same values, in any order of keys → no fault", async () => { expect((await faultsOf())(CONTROL, right, capture)).toEqual([]); });

  it.each<[string, OldWrites, Capture, string, string]>([
    ["a wrong stored value", changed("Rounded", "props.dyn.x.corners", 2), capture, "Rounded", "props.dyn.x.corners"],
    ["a number written as text", changed("Rounded", "props.dyn.x.corners", "1"), capture, "Rounded", "props.dyn.x.corners"],
    ["a wrong value inside an object", changed("Rounded", "props.dyn.x.box", { a: 1, b: "three" }), capture, "Rounded", "props.dyn.x.box"],
    ["a removed field written as a value", changed("None", "props.dyn.x.corners", 0), capture, "None", "props.dyn.x.corners"],
    ["a field the save did not write", changed("None", "props.dyn.x.shadow", 1), capture, "None", "props.dyn.x.shadow"],
    ["a field the spec leaves out", { ...right, Rounded: without(right.Rounded!, "props.dyn.x.box") as Record<string, unknown> }, capture, "Rounded", "props.dyn.x.box"],
    ["an option the spec leaves out", without(right, "None") as OldWrites, capture, "None", ""],
    ["an option that was never captured", right, without(capture, "None") as Capture, "None", ""],
  ])("planted: %s → refused, by control, option and field", async (_, oldWrites, captured, option, path) => {
    const faults = (await faultsOf())(CONTROL, oldWrites, captured);
    expect(faults).toHaveLength(1);
    for (const text of [CONTROL, option, path]) expect(faults[0]).toContain(text);
  });
});

/** What the old editor cannot store, or what was not tried because it may not be pressed here, so no capture can exist: a whole row (null) or one option,
 *  with the reason, each read in the old code. Nothing else may be missing; a line whose capture does turn up must leave this list. */
const DRAG = "Custom (drag the edge)", CARD_ONLY = "the editor offers it on a Card only (dynamic/l3/container.ts:985)";
const NOT_OFFERED: readonly (readonly [control: string, option: string | null, why: string])[] = [
  ["part-group/style/card-colour", null, CARD_ONLY],
  ["part-group/style/strength", null, CARD_ONLY],
  ["part-group/style/text-colour-on-the-card", null, CARD_ONLY],
  ["part-exit-offer/style/look-for-the-whole-funnel", null, "always hidden (inspector/studio-records.ts:910)"],
  ...["part-checkout", "part-get-app", "part-create-account", "part-plan-cards"].map(part => [`${part}/style/more-placement/height`, DRAG,
    "the canvas has no drag handle for this part (SIZE_CONSUMING_TYPES, ui-section-studio.ts:9541)"] as const),
  // Tried in the browser by P05-OLD (REPORT-P05-w1-p07-shell.md), not seen in the code.
  ...["part-number/style/more-style/height", "part-tick-box/style/more-placement/height"].map(control => [control, DRAG,
    "the handle measures a field that is not drawn, so dragging it stores nothing"] as const),
  ["theme-frame/logos/images/btns-6", null, "not tried, although the old editor offers it: Generate asks an outside service for a picture and nothing may leave this Mac; the row itself stores no look (inspector/spec/screens-theme.ts:2067)"],
];
/** A read-only row stores nothing, whatever options it shows: its one proof is that the record is unchanged after a save (PLAN-P05 W01b). */
const READ_ONLY = "read-only";
/** The rows and options without a capture that are not on the list, and the lines of the list that are wrong. */
function captureFaults(wanted: ReadonlyMap<string, readonly string[]>, captured: Record<string, Capture>, problems: readonly { control: string; option?: string }[],
  list: typeof NOT_OFFERED = NOT_OFFERED): string[] {
  const faults: string[] = [], listed = (control: string, option: string | null) => list.some(([c, o]) => c === control && (o === null || o === option));
  for (const [control, options] of wanted) {
    const got = captured[control] ?? {};
    if (!Object.keys(got).length) { if (!listed(control, null)) faults.push(control); continue; }
    if (options[0] === READ_ONLY && !isDeepStrictEqual(got, { [READ_ONLY]: [] })) faults.push(`${control}: a read-only row, but its capture is not one "${READ_ONLY}" entry with nothing stored`);
    else for (const option of options) if (!Object.hasOwn(got, option) && !listed(control, option)) faults.push(`${control}: ${option}`);
  }
  for (const [control, option] of list) {
    const name = option === null ? control : `${control}: ${option}`, got = captured[control] ?? {};
    if (!wanted.has(control) || (option !== null && !wanted.get(control)!.includes(option))) faults.push(`${name} is on the list, but no row asks for it`);
    if (option === null ? Object.keys(got).length : Object.hasOwn(got, option)) faults.push(`${name} is on the list, but it was captured`);
    else if (!problems.some(p => p.control === control && (option === null || p.option === undefined || p.option === option))) faults.push(`${name} is on the list, but the run did not report it`);
  }
  return faults;
}

describe("W01b: the list of what the old editor does not offer", () => {
  const wanted = new Map([["a", ["One", "Two"]], ["b", ["One"]], ["c", [READ_ONLY]]]), one = [{ owner: "part", path: "p", value: 1 }], still = { [READ_ONLY]: [] };
  const list = [["a", "Two", "why"], ["b", null, "why"]] as const, told = [{ control: "a", option: "Two" }, { control: "b" }];
  it.each<[string, Record<string, Capture>, typeof told, string[]]>([
    ["only listed things missing, each reported by the run → no fault", { a: { One: one }, c: still }, told, []],
    ["an option missing that is not listed", { a: { Three: one }, c: still }, told, ["a: One"]],
    ["a row missing that is not listed", { c: still }, told, ["a"]],
    ["a listed option that was captured", { a: { One: one, Two: one }, c: still }, told, ["a: Two is on the list, but it was captured"]],
    ["a listed row that was captured", { a: { One: one }, b: { One: one }, c: still }, told, ["b is on the list, but it was captured"]],
    ["a listed option the run never tried", { a: { One: one }, c: still }, [told[1]!], ["a: Two is on the list, but the run did not report it"]],
    ["a read-only row that was not captured", { a: { One: one } }, told, ["c"]],
    ["a read-only row that stored something", { a: { One: one }, c: { [READ_ONLY]: one } }, told, ['c: a read-only row, but its capture is not one "read-only" entry with nothing stored']],
    ["a read-only row captured by its options", { a: { One: one }, c: { Left: [] } }, told, ['c: a read-only row, but its capture is not one "read-only" entry with nothing stored']],
  ])("planted: %s", (_, captured, problems, faults) => { expect(captureFaults(wanted, captured, problems, list)).toEqual(faults); });
});

describe("W01b: the captures of this run", () => {
  const file = process.env.P05_OLDSIDE;
  const read = () => JSON.parse(readFileSync(file!, "utf8")) as Record<string, Capture>;
  const controls = new Map<string, CatalogueControl & { options?: readonly unknown[] }>();
  const walk = (list: readonly CatalogueControl[]): void => { for (const c of list) if (c.t === "group") walk(c.items ?? []); else controls.set(c.id, c); };
  for (const entry of CATALOGUE) walk(entry.controls);
  // The binding comes from the code; a row without one is "unbound" and is captured too.
  const wanted = MAP_ROWS.filter(r => (r.binding as { kind?: string } | undefined)?.kind !== "scalar");

  const asked = new Map(wanted.map(({ control, binding }) => [control, (binding as { kind?: string } | undefined)?.kind === "readonly" ? [READ_ONLY] : (controls.get(control)?.options ?? [])
    .map(o => typeof o === "string" ? o : String((o as { label?: unknown }).label ?? ""))] as const));

  it("every line of the list names a row and an option of today's catalogue", () => {
    expect(NOT_OFFERED.filter(([control, option]) => !asked.has(control) || (option !== null && !asked.get(control)!.includes(option)))).toEqual([]);
  });

  it("every widget, action, unbound and read-only row is captured, with every option its control offers", ctx => {
    if (!file) { console.log("P05_OLDSIDE is not set: the captures are not compared"); return ctx.skip(); }
    const problems = JSON.parse(readFileSync(file.replace(/\.json$/, "-problems.json"), "utf8")) as { control: string; option?: string }[];
    expect(wanted.length).toBeGreaterThan(700);
    expect(captureFaults(asked, read(), problems)).toEqual([]);
  });

  it("every spec's old_writes is what the old editor stored", async ctx => {
    if (!file) return ctx.skip();
    const faultsIn = await faultsOf(), captured = read(), faults: string[] = [];
    for (const name of readdirSync(FAMILIES).filter(n => n.endsWith(".json"))) {
      const { rules } = JSON.parse(readFileSync(join(FAMILIES, name), "utf8")) as { rules: { match: { control: string }; old_writes?: OldWrites }[] };
      for (const rule of rules) if (rule.old_writes) {
        for (const { control } of MAP_ROWS.filter(r => new RegExp(rule.match.control).test(r.control)))
          faults.push(...faultsIn(control, rule.old_writes, captured[control] ?? {}).map(f => `${name} ${f}`));
      }
    }
    expect(faults).toEqual([]);
  });
});
