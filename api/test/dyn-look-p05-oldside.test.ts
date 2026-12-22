// P05 W01b: what a family spec says the old control stored (`old_writes`) must be what the old editor really stored.
// The captures come from test/helpers/dyn-look-p05-oldside.ts, which drives the old editor at the base sha; a spec is
// compared with them, never the other way round. P05_OLDSIDE = the capture file, for the comparison of every spec.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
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

describe("W01b: the captures of this run", () => {
  const file = process.env.P05_OLDSIDE;
  const read = () => JSON.parse(readFileSync(file!, "utf8")) as Record<string, Capture>;
  const controls = new Map<string, CatalogueControl & { options?: readonly unknown[] }>();
  const walk = (list: readonly CatalogueControl[]): void => { for (const c of list) if (c.t === "group") walk(c.items ?? []); else controls.set(c.id, c); };
  for (const entry of CATALOGUE) walk(entry.controls);
  // The binding comes from the code; a row without one is "unbound" and is captured too.
  const wanted = MAP_ROWS.filter(r => (r.binding as { kind?: string } | undefined)?.kind !== "scalar");

  it("every widget, action, unbound and read-only row is captured, with every option its control offers", ctx => {
    if (!file) { console.log("P05_OLDSIDE is not set: the captures are not compared"); return ctx.skip(); }
    const captured = read(), missing: string[] = [];
    for (const { control } of wanted) {
      const got = captured[control], c = controls.get(control);
      if (!got || !Object.keys(got).length) { missing.push(control); continue; }
      for (const o of c?.options ?? []) {
        const label = typeof o === "string" ? o : String((o as { label?: unknown }).label ?? "");
        if (!Object.hasOwn(got, label)) missing.push(`${control}: ${label}`);
      }
    }
    expect(wanted.length).toBeGreaterThan(700);
    expect(missing).toEqual([]);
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
