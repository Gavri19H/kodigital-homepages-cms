import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mintPublicId } from "../src/leadgen/ids";
import { buildPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { progressArea, type ProgressSettings } from "../src/public/leadgen/dynamic/l6/progress-area";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { resolveActivatedFunnelByVariant } from "../src/public/leadgen/resolver";
import { call, createDb, env } from "./helpers/x06-a2-sqlite";

const legacy = { counter: { hide_on: [] } };
const inHeader = {
  counter: { hide_on: [], place: "header", format: "step_words", side: "left" },
} satisfies ProgressSettings;

describe("progress counter in the header", () => {
  beforeAll(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
  afterAll(() => {
    __resetDynamicRegistryForTests();
    vi.unstubAllGlobals();
  });

  it.each([
    inHeader.counter,
    { hide_on: [], place: "header", format: "number", side: "right" },
    { hide_on: [], place: "header" },
    { hide_on: [], place: "header", format: "step_words" },
    { hide_on: [], place: "header", side: "left" },
  ])("projects just the stored choices for %j", counter => {
    const settings = { counter };
    expect(progressArea.validate(settings)).toEqual([]);
    expect(progressArea.project(settings)).toStrictEqual(settings);
  });

  it.each([
    [{ hide_on: [], format: "number" }, "counter.format", /header first/i],
    [{ hide_on: [], side: "right" }, "counter.side", /header first/i],
    [{ hide_on: [], place: "footer" }, "counter.place", /header/i],
    [{ hide_on: [], place: "header", format: "percent" }, "counter.format", /5 \/ 52.*Step 5 of 52/i],
    [{ hide_on: [], place: "header", side: "" }, "counter.side", /left.*right/i],
    [{ hide_on: [], extra: true }, "counter.extra", /remove the unrecognized setting in the counter settings/i],
    [{ place: "header" }, "counter.hide_on", /choose screens from the list/i],
    [{ hide_on: "welcome", place: "header" }, "counter.hide_on", /choose screens from the list/i],
    [{ hide_on: [""], place: "header" }, "counter.hide_on[0]", /choose a screen from the list/i],
  ] as const)("rejects %j with an explanation at %s", (counter, path, message) => {
    const settings = { counter };
    expect(progressArea.validate(settings)).toEqual([
      { path, code: "invalid_progress_setting", message: expect.stringMatching(message) },
    ]);
    expect(progressArea.project(settings)).toBeUndefined();
  });

  it("keeps the bytes of a legacy counter when normalizing its hidden screens", () => {
    const today = { counter: { hide_on: ["welcome", "plan"] } };
    const duplicate = { counter: { hide_on: ["welcome", "plan", "welcome"] } };
    const projected = progressArea.project(today);
    expect(projected).toStrictEqual(today);
    expect(progressArea.validate(today)).toEqual([]);
    expect(progressArea.validate(duplicate)).toEqual(progressArea.validate(today));
    expect(JSON.stringify(progressArea.project(duplicate))).toBe(JSON.stringify(projected));
  });

  it.each([legacy, inHeader])("round-trips %j through the admin route and the public config", async settings => {
    const db = createDb("0084");
    try {
      db.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json, status)
        VALUES (1, ?, 'Counter', 'quote_funnel', '[]', 'active')`).run(mintPublicId("quote"));
      const path = "/api/admin/leadgen/dyn/l6/progress?quote=1";
      const saved = await call(db, "PUT", path, settings);
      expect(saved.status).toBe(200);
      expect(saved.json).toStrictEqual(settings);
      const read = await call(db, "GET", path);
      expect(read.status).toBe(200);
      const bytes = JSON.stringify(progressArea.project(settings));
      expect(JSON.stringify(read.json.settings)).toBe(bytes);
      expect(db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = 1 AND area = 'progress'").get())
        .toEqual({ json: bytes });

      const variant = mintPublicId("funnel_variant");
      db.prepare(`INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status)
        VALUES (1, ?, 1, 'Counter', 'active')`).run(mintPublicId("funnel"));
      db.prepare("INSERT INTO leadgen_funnel_variants (public_id, funnel_id) VALUES (?, 1)").run(variant);
      db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES ('counter-site', 1, 1)").run();
      const resolved = await resolveActivatedFunnelByVariant(env(db), "counter-site", variant);
      expect(resolved).not.toBeNull();
      const config = buildPublicConfig(resolved!, getFunnelDesign());
      expect(config.dyn?.quote).toHaveProperty("progress", settings);
    } finally {
      db.close();
    }
  });
});
