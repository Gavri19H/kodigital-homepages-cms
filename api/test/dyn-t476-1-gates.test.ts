import { describe, expect, it } from "vitest";
import * as variables from "../src/public/leadgen/dynamic/shared/variables";
import { evaluateTree } from "../src/public/leadgen/dynamic/l1/calc";

describe("piece 1", () => {
  it("T476.1-5 P10:R7-411 shared calculations are removed or evaluate operations like L1", () => {
    const evaluate = Reflect.get(variables, "evaluateCalc");
    if (!("evaluateCalc" in variables)) return;
    const scope = (ref: string) => ref === "answer:age" ? 20 : undefined;
    const node: variables.CalcNode = { op: "mul", args: [
      { op: "add", args: [{ var: "answer:age" }, { num: 1 }] }, { num: 2 },
    ] };
    const expected = evaluateTree(node, scope, { now: 0 });
    expect(expected).toBe(42);
    const seen = evaluate(node, scope);
    expect(seen, `Called shared evaluateCalc((age + 1) × 2), saw ${seen}, expected L1 result ${expected}`).toBe(expected);
  });
});

import { readFileSync } from "node:fs";
import { beforeAll, vi } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import { mapUniverse } from "../scripts/dyn-look/map-list";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { packsFor, dynAlwaysPacks } from "../src/public/leadgen/dynamic/registry";
import { funnelEngines } from "../src/public/leadgen/look/engine-guard";
import * as engine from "../src/public/leadgen/look/engine";
import { MAP_ROWS } from "../src/public/leadgen/look/map";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";
import { createDb, env } from "./helpers/x06-a2-sqlite";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";

const read = (file: string) => readFileSync(PROD_CONFIG_DIR + "/" + file + ".json", "utf8");

describe("piece 2", () => {
  // engine-guard projects every version with its real sections, marker and frame.
  async function inventory() {
    ensureDynamicRegistered();
    const db = createDb();
    (db.exec as (sql: string) => void)(snapshotToSql(PROD_CONFIG_DIR));
    const { kv, store } = makeKvStub();
    store.set("lg-funnel-themes", read("kv/lg-funnel-themes"));
    const decisions = vi.spyOn(engine, "decideEngine");
    const pages: { id: number; input: engine.EngineInput }[] = [];
    try {
      for (const { id } of JSON.parse(read("leadgen_funnels"))) {
        decisions.mockClear();
        await funnelEngines(env(db).DB, { CACHE: kv }, [id]);
        for (const [input] of decisions.mock.calls) if ("framePacks" in input) pages.push({ id, input });
      }
    } finally { decisions.mockRestore(); db.close(); }
    return pages;
  }
  let result: ReturnType<typeof inventory>;
  const pages = () => result ??= inventory();

  it("T476.1-1 P10:R5-14 release gate excludes l1-inputs on Walk screen one", async () => {
    const walk = (await pages()).filter(p => p.id === 41);
    expect(walk.length, "Read Walk 41, expected both variants").toBe(2);
    for (const { input: { config, themeDyn, marker } } of walk) {
      const { first } = packsFor(config, themeDyn, undefined, marker);
      expect(first.length).toBeGreaterThan(0);
      expect.soft(first, `Opened Walk ${config.sections[0]?.section_public_id}, first=${first}, expected no l1-inputs`).not.toContain("l1-inputs");

    }
  });

  it("T476.1-2 P10:TR-096 count frame-only versions and missing always packs for owner ruling", async () => {
    const all = await pages();
    const only = all.filter(({ input }) => engine.decideEngine(input) === "dyn" &&
      engine.decideEngine({ ...input, framePacks: 0 }) === "classic");
    const affected = only.filter(({ input: i }) => {
      const { first } = packsFor(i.config, i.themeDyn, undefined, i.marker);
      return dynAlwaysPacks().some(({ pack }) => !first.includes(pack));
    });
    console.log(`Corpus versions=${all.length} frame only=${only.length} missing always packs=${affected.length} funnels=${affected.map(p => p.id)}`);
    expect(all.length, "Counted corpus, expected all 25 saved versions").toBe(25);
  });
});

describe("piece 3", () => {
  let i5: typeof import("./dyn-look-i5-parity.test");
  beforeAll(async () => { i5 = await import("./dyn-look-i5-parity.test"); });
  it("T476.1-15 P10:OM-07 all approved controls have working bindings at release", async () => {
    const { checkParity, loadLook, strictProblems } = i5;
    const pinned = JSON.parse(readFileSync(new URL("./fixtures/dyn-look-map-list.json", import.meta.url), "utf8")).controls as string[];
    const current = mapUniverse();
    const approved = new Set([...pinned, ...current.map(r => r.control)]);
    const { rows, shapeKeys } = loadLook();
    const parity = checkParity([...approved].map(control => ({ control })), rows, shapeKeys, "G2");
    const problems = [...parity.problems, ...pinned.filter(id => !current.some(r => r.control === id)),
      ...MAP_ROWS.flatMap(row => strictProblems(row).map(p => p.control + " " + p.detail))];
    expect(problems.length || approved.size - parity.mapped,
      `Checked release bindings, saw ${parity.mapped}/${approved.size}, expected 100% and no errors. ${problems.slice(0,3).join(", ")}`).toBe(0);
  });
});
