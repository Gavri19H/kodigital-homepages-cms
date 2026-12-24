import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerL1AdminRoutes } from "../src/admin/leadgen/dynamic/l1/variables-routes";
import admin from "../src/admin/router";
import { mintPublicId } from "../src/leadgen/ids";
import * as foundation from "../src/public/leadgen/dynamic/f";
import type { L1Settings } from "../src/public/leadgen/dynamic/l1/area";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import * as invalidation from "../src/public/leadgen/invalidate";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const endpoint = "/api/admin/leadgen/dyn/l1/variables";
const quoteId = 17;
const publicId = mintPublicId("quote");
const header = "X-L1-Revision";
// contract C28, L10-02
const stale = "Someone else saved this funnel. Reload to see their changes.";
const empty: L1Settings = { v: 1, calcs: [], timers: [], samples: {} };
const withCalc = (label: string): L1Settings => ({
  ...empty, calcs: [{ id: "c1", label, tree: { op: "add", args: [{ num: 1 }, { num: 2 }] } }],
});

describe("two editors saving Variables", () => {
  let sqlite: SqliteDb;
  let bindings: ReturnType<typeof env>;
  let ctx: ExecutionContext;

  beforeEach(async () => {
    sqlite = createDb("0084");
    bindings = env(sqlite);
    ctx = ctxCapture().ctx;
    __resetDynamicRegistryForTests();
    registerDynamicLanes([foundation, { register: registerL1AdminRoutes }]);
    vi.spyOn(invalidation, "invalidateOnQuoteActivation").mockImplementation(async (_, siteId) => ({
      site_id: siteId, cache_keys_deleted: 0,
    }));
    await bindings.DB.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (?, ?, 'Walk', 'quote_funnel', '[]')")
      .bind(quoteId, publicId).run();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    __resetDynamicRegistryForTests();
    sqlite.close();
  });

  async function load(): Promise<string> {
    const res = await admin.request(`${endpoint}?quote_id=${publicId}`, {}, bindings, ctx);
    expect(res.status).toBe(200);
    expect(Object.keys(await res.json() as object)).not.toContain("revision");
    const revision = res.headers.get(header);
    expect(revision).toMatch(/^[0-9a-f]{16}$/);
    return revision!;
  }
  function save(settings: L1Settings, revision?: string) {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (revision !== undefined) headers[header] = revision;
    return admin.request(`${endpoint}?quote_id=${publicId}`, { method: "PUT", headers, body: JSON.stringify(settings) }, bindings, ctx);
  }
  async function storedLabel() {
    const row = await bindings.DB.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = 'variables'")
      .bind(quoteId).first<{ json: string }>();
    return (JSON.parse(row!.json) as L1Settings).calcs[0]?.label;
  }

  it("refuses the second editor's save over the first editor's newer save", async () => {
    const first = await load();
    const second = await load();
    expect(second).toBe(first);
    const saved = await save(withCalc("Weight to lose"), first);
    expect(saved.status).toBe(200);
    expect(await saved.json()).toEqual({ settings: withCalc("Weight to lose") });
    const next = saved.headers.get(header)!;
    const refused = await save(withCalc("Old copy"), second);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ error: stale });
    expect(await storedLabel()).toBe("Weight to lose");
    // The first editor keeps saving with the revision its save returned, and a reload sees it.
    expect(next).toBe(await load());
    expect((await save(withCalc("Weight to lose (kg)"), next)).status).toBe(200);
    expect(await storedLabel()).toBe("Weight to lose (kg)");
  });

  // Item 15 (WORK-24DEC), S0's ruling (REQUESTS 1581): a save that doesn't say which version it was made from is refused.
  it.each([["nothing stored yet", false], ["a stored version", true]])("refuses a save without a revision, and keeps %s", async (_name, stored) => {
    if (stored) expect((await save(withCalc("A"), await load())).status).toBe(200);
    const bytes = () => JSON.stringify(sqlite.prepare("SELECT * FROM leadgen_dyn_quote_settings").all());
    const before = bytes();
    for (const revision of [undefined, ""]) {
      const refused = await save(withCalc("B"), revision);
      expect(refused.status).toBe(428);
      expect(await refused.json()).toEqual({ error: "This page changed, reload to see the latest" });
      expect(bytes()).toBe(before);
    }
    // The same save goes through once the page is loaded.
    expect((await save(withCalc("B"), await load())).status).toBe(200);
    expect(await storedLabel()).toBe("B");
  });
});
