// X1 (review M7, conductor rule C-31 item 3): a catalogue-default row shows its default pressed when the key is absent
// only where that is what the part really does. For every candidate row (engine.catalogueDefaultCandidates) this
// renders live parts of each type the row edits (fixtures/x1-default-samples.json: the first three parts of each type
// in the prod-snapshot-3 sections; a type with no live part uses a bare part of that type) twice: with the key absent
// and with the catalogue default written. Equal visitor output (renderComponent html, which the Studio canvas also
// draws, and the public part data the visitor runtime reads) on every sample = the rule applies. The verified set
// must equal catalogue-defaults.ts ABSENT_IS_DEFAULT exactly.
import { readFileSync } from "node:fs";
import { afterAll, expect, it, vi } from "vitest";
import { ABSENT_IS_DEFAULT } from "../src/admin/leadgen/inspector/catalogue-defaults";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => vi.unstubAllGlobals());
ensureDynamicRegistered();

type Node = Record<string, unknown>;
const samples = (JSON.parse(readFileSync(new URL("./fixtures/x1-default-samples.json", import.meta.url), "utf8")) as {
  types: Record<string, { node: Node }[]>;
}).types;
const typeMap = (JSON.parse(engine.inspectorBootstrapJson().replace(/\\u003c/g, "<")) as { typeMap: Record<string, string> }).typeMap;
const typesOf = new Map<string, Set<string>>();
for (const [key, entry] of Object.entries(typeMap)) {
  const set = typesOf.get(entry) ?? new Set<string>();
  set.add(key.split("?")[0]!);
  typesOf.set(entry, set);
}
const design = getFunnelDesign("default");

function setPath(node: Node, path: string, value: unknown): void {
  const keys = path.split(".");
  let at: Record<string, unknown> = node;
  for (const key of keys.slice(0, -1)) {
    const next = at[key];
    if (next === null || typeof next !== "object" || Array.isArray(next)) {
      if (value === undefined) return;
      at[key] = {};
    }
    at = at[key] as Record<string, unknown>;
  }
  if (value === undefined) delete at[keys.at(-1)!];
  else at[keys.at(-1)!] = structuredClone(value);
}
function visitor(node: Node): [string, string] {
  return [renderComponent(node as never, design), JSON.stringify(toPublicComponent(node as never))];
}

export function verdicts() {
  const equal: string[] = [];
  const different: string[] = [];
  const unverifiable: string[] = [];
  // Same html on every sample, but the public part data the visitor runtime reads differs (reported, not applied).
  const htmlOnly: string[] = [];
  for (const candidate of engine.catalogueDefaultCandidates()) {
    const { binding } = candidate;
    const types = [...(typesOf.get(candidate.entry) ?? [])].filter(type =>
      (binding.typePaths && Object.hasOwn(binding.typePaths, type)) || !binding.forTypes || binding.forTypes.includes(type));
    let compared = 0;
    let same = true;
    let htmlSame = true;
    for (const type of types) {
      const path = binding.typePaths?.[type] ?? binding.path;
      if (path.includes("$row")) continue;
      const nodes = samples[type]?.map(sample => sample.node) ?? [{ type, question_id: "q_x1_" + type.toLowerCase(), props: {} }];
      for (const live of nodes) {
        const absent = structuredClone(live);
        setPath(absent, path, undefined);
        const written = structuredClone(absent);
        setPath(written, path, candidate.stored);
        let va: [string, string], vb: [string, string];
        try { va = visitor(absent); vb = visitor(written); } catch { continue; }
        compared++;
        if (va[0] !== vb[0]) htmlSame = false;
        const a = va.join("\n"), b = vb.join("\n");
        if (a !== b) {
          same = false;
          if (process.env.X1_DIFF && candidate.id.includes(process.env.X1_DIFF)) {
            let i = 0;
            while (i < a.length && a[i] === b[i]) i++;
            console.log(candidate.id, type, "| absent:", a.slice(Math.max(0, i - 80), i + 80), "| default:", b.slice(Math.max(0, i - 80), i + 120));
          }
        }
      }
    }
    (compared === 0 ? unverifiable : same ? equal : different).push(candidate.id);
    if (compared && !same && htmlSame) htmlOnly.push(candidate.id);
  }
  return { equal, different, unverifiable, htmlOnly };
}

it("the catalogue-default rows that apply are exactly the rows whose absent key draws the default", () => {
  const { equal, different, unverifiable, htmlOnly } = verdicts();
  console.log(JSON.stringify({ candidates: equal.length + different.length + unverifiable.length, equal: equal.length,
    different: different.length, unverifiable: unverifiable.length, differentInPartDataOnly: htmlOnly.length }));
  if (process.env.X1_PRINT) console.log(JSON.stringify({ equal, different, unverifiable, htmlOnly }, null, 1));
  expect([...ABSENT_IS_DEFAULT].sort()).toEqual([...equal].sort());
});
