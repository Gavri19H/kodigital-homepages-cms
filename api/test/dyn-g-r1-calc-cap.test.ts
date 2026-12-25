import { createContext, runInContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerL1AdminRoutes } from "../src/admin/leadgen/dynamic/l1/variables-routes";
import admin from "./helpers/variables-tab-admin";
import { mintPublicId } from "../src/leadgen/ids";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import * as foundation from "../src/public/leadgen/dynamic/f";
import { variablesArea, type L1Calc, type L1Settings } from "../src/public/leadgen/dynamic/l1/area";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { validateCalc, type CalcNode } from "../src/public/leadgen/dynamic/shared/variables";
import * as invalidation from "../src/public/leadgen/invalidate";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

// N-17: the walk funnel needs about 55 calculations (post-release plan section 6).
const MAX_SETTINGS_BYTES = 256 * 1024; // variables-routes.ts PUT body cap

// Near the largest tree the validator accepts (64 nodes, depth 12): 63 nodes,
// a balanced add of 32 leaves picking the previous calculation and answers.
function largestTree(previous: string | undefined): CalcNode {
  let level: CalcNode[] = Array.from({ length: 32 }, (_, i): CalcNode => i === 0
    ? { var: previous ? "calc:" + previous : "answer:current_weight" }
    : i % 2 ? { var: "answer:current_weight" } : { num: 0 });
  while (level.length > 1) {
    level = Array.from({ length: level.length / 2 }, (_, i): CalcNode => ({ op: "add", args: [level[2 * i]!, level[2 * i + 1]!] }));
  }
  return level[0]!;
}

function hundred(size: "chain" | "largest"): L1Calc[] {
  return Array.from({ length: 100 }, (_, i) => {
    const previous = i === 0 ? undefined : "c" + i;
    const tree: CalcNode = size === "largest" ? largestTree(previous)
      : previous ? { op: "add", args: [{ var: "calc:" + previous }, { num: 1 }] } : { var: "answer:current_weight" };
    return { id: "c" + (i + 1), label: ("Calculation " + (i + 1)).padEnd(60, "."), tree };
  });
}
const settings = (calcs: L1Calc[]): L1Settings => ({ v: 1, calcs, timers: [], samples: { "answer:current_weight": 80 } });

describe("N-17 calculation cap", () => {
  it("accepts 100 calculations and refuses the 101st", () => {
    const calcs = hundred("chain");
    expect(variablesArea.validate(settings(calcs))).toEqual([]);
    expect(variablesArea.validate(settings([...calcs, { id: "c101", label: "One more", tree: { num: 1 } }])))
      .toEqual([{ path: "calcs", code: "too_many_variables", message: "Use at most 100 calculations." }]);
  });

  it("keeps 100 of the largest allowed calculations under the 256 KB save limit", () => {
    const calcs = hundred("largest");
    for (const { tree } of calcs) expect(validateCalc(tree)).toEqual([]);
    const saved = JSON.stringify(settings(calcs));
    const projected = JSON.stringify(variablesArea.project(settings(calcs)));
    expect(saved.length).toBeLessThan(MAX_SETTINGS_BYTES);
    expect(projected.length).toBeLessThan(saved.length);
  });

  it("evaluates 100 chained calculations in the built visitor packs", async () => {
    const calcs = hundred("largest");
    const window = new EventTarget();
    const sandbox = createContext({
      window, document: miniDocument("<html><body><section></section></body></html>"), navigator: { language: "en-US", userAgent: "" },
      Date, URL, CustomEvent, TextEncoder, Element: MiniNode, HTMLElement: MiniNode, queueMicrotask, CSS: { escape: String },
      Node: { TEXT_NODE: 3 }, location: { href: "https://example.test/" }, fetch: vi.fn(), console,
    });
    const runtime = runInContext(LG_DYN_ENGINE_JS + "\nwindow.__LG_DYN__", sandbox);
    for (const name of ["l1", "l1-calc"]) runInContext(LG_DYN_PACKS[name]!.js, sandbox);
    const answers = { current_weight: 80 };
    const projected = variablesArea.project(settings(calcs)) as { calcs: unknown[] };
    const config = {
      sections: [{ section_public_id: "s0", components: [
        { type: "NumberInputQuestion", question_id: "q_current_weight", question_key: "current_weight", internal_field: "current_weight", props: {} },
      ] }],
      dyn: { quote: { variables: projected } },
    };
    runtime.c("boot", { config, answers: () => answers, current: () => 0, sectionEl: () => null });
    await Promise.resolve();
    const started = performance.now();
    // Each calculation adds 16 x 80 to the previous one: c1 = 80 + 16 x 80.
    expect(runtime.vars("calc:c100")).toBe(100 * 16 * 80 + 80);
    const cold = performance.now() - started;
    answers.current_weight = 81;
    runtime.c("answer", "current_weight", 81);
    const again = performance.now();
    expect(runtime.vars("calc:c100")).toBe(100 * 16 * 81 + 81);
    const warm = performance.now() - again;
    expect(cold).toBeLessThan(250);
    expect(warm).toBeLessThan(250);
  });
});

describe("N-17 save through the real Variables route", () => {
  let sqlite: SqliteDb;
  beforeEach(async () => {
    sqlite = createDb("0084");
    __resetDynamicRegistryForTests();
    registerDynamicLanes([foundation, { register: registerL1AdminRoutes }]);
    vi.spyOn(invalidation, "invalidateOnQuoteActivation").mockImplementation(async (_, siteId) => ({
      site_id: siteId, cache_keys_deleted: 0,
    }));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    __resetDynamicRegistryForTests();
    sqlite.close();
  });

  it("stores 100 of the largest allowed calculations in D1 and reads them back", async () => {
    const bindings = env(sqlite);
    const publicId = mintPublicId("quote");
    await bindings.DB.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (17, ?, 'Walk', 'quote_funnel', '[]')")
      .bind(publicId).run();
    const body = settings(hundred("largest"));
    const response = await admin.request("/api/admin/leadgen/dyn/l1/variables?quote_id=17", {
      method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    }, bindings, ctxCapture().ctx);
    expect(response.status).toBe(200);
    const row = await bindings.DB.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = 17 AND area = 'variables'")
      .first<{ json: string }>();
    expect(JSON.parse(row!.json).calcs).toHaveLength(100);
  });
});
