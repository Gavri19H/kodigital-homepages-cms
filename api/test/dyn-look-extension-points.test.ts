// Slice S2-3.9a2: the engine-side extension points for S9 (draw-api v1 §10 CR-S9-1, -3, -4, -9, -10(5)).
// - CR-S9-1: the lanes "looks-css", "header-area", "looks-move" are registered once each; as stubs they add no entry.
// - CR-S9-10(5): writeEngineMarker = exactly one write; readEngineMarker then reads true and decideEngine says "dyn"
//   (funnelRunsDynEngine: the editor's own engine answer over the stored rows). Nothing in src calls it yet (F5 is S9's).
// - CR-S9-4: renderQuoteFrame headerSlots — absent → the same bytes (three real frames of the production-config
//   fixture); present → each slot's HTML in the header row (left first, centre after the logo, right last).
// - CR-S9-9: the places helper draws all four places for a newer-engine fixture with funnel looks; the look is in each.
//   Play is assembled in a browser by check 7's drawPlace (dyn-look-check7-pages.ts).
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import * as slots from "../src/admin/leadgen/dynamic/slots";
import * as looksMove from "../src/admin/leadgen/looks-move";
import { funnelRunsDynEngine } from "../src/admin/leadgen/sections-handlers";
import { renderQuoteFrame, LG_BANNERS_MOUNT_HTML, type RenderQuoteFrameInput } from "../src/public/leadgen/designs/frame";
import { effectiveFrame, validateFrameConfig } from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import * as headerArea from "../src/public/leadgen/dynamic/header-area";
import * as looksCss from "../src/public/leadgen/dynamic/looks-css";
import * as registry from "../src/public/leadgen/dynamic/registry";
import { readEngineMarker, writeEngineMarker } from "../src/public/leadgen/look/engine";
import funnels from "./fixtures/prod-config-fixture/leadgen_funnels.json";
import themes from "./fixtures/prod-config-fixture/kv/lg-funnel-themes.json";
import { teardown } from "./helpers/dyn-look-check7-pages";
import { drawFourPlaces, lookFixture } from "./helpers/dyn-look-places";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { parseHtml, type MiniNode } from "./helpers/mini-dom";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";
import { createDb, env as makeEnv } from "./helpers/x06-a2-sqlite";

// No Chromium (CI shards install none): the browser cases skip, as test/dyn-look-s8-yesno.test.ts does.
const itWithBrowser = it.skipIf(!existsSync(chromium.executablePath()));

afterEach(() => vi.restoreAllMocks());
afterAll(() => teardown());

describe("CR-S9-1 lanes", () => {
  const S9_LANES: registry.DynLane[] = ["looks-css", "header-area", "looks-move"];
  const stubs = [looksCss, headerArea, looksMove] as const;

  // Every registry's entries, read through the exported readers of registry.ts and slots.ts.
  function registered(): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [module, name] of [[registry, "registry"], [slots, "slots"]] as const) {
      for (const [key, value] of Object.entries(module)) {
        if (/^dyn[A-Z]\w*s$/.test(key) && typeof value === "function" && value.length === 0) {
          out[`${name}.${key}`] = (value as () => readonly { lane?: unknown }[])().map(entry => JSON.stringify(entry));
        }
      }
    }
    return out;
  }

  it("each S9 lane is registered once through the dynamic index", () => {
    const calls: string[] = [];
    stubs.forEach((stub, i) => vi.spyOn(stub, "register").mockImplementation(() => { calls.push(S9_LANES[i]!); }));
    registry.__resetDynamicRegistryForTests();
    ensureDynamicRegistered();
    ensureDynamicRegistered();
    expect(calls).toEqual(S9_LANES);
  });

  it("S9 lanes add only entries tagged with their own lane (every other registry entry reads the same as without them)", () => {
    const dropS9 = (reg: Record<string, string[]>) => Object.fromEntries(Object.entries(reg).map(([k, entries]) => [k, entries.filter(entry => !S9_LANES.some(lane => entry.includes(`"lane":"${lane}"`)))]));
    registry.__resetDynamicRegistryForTests();
    ensureDynamicRegistered();
    const withStubs = registered();
    expect(Object.keys(withStubs).length).toBeGreaterThan(10);
    for (const stub of stubs) vi.spyOn(stub, "register").mockImplementation(() => {});
    registry.__resetDynamicRegistryForTests();
    ensureDynamicRegistered();
    expect(dropS9(withStubs as Record<string, string[]>)).toEqual(dropS9(registered() as Record<string, string[]>));
  });
});

describe("CR-S9-10(5) writeEngineMarker", () => {
  const UPDATE = "UPDATE leadgen_funnels SET theme_json = ?, updated_at = MAX(updated_at + 1, unixepoch()) WHERE id = ?";

  function seeded() {
    const db = createDb();
    (db.exec as (sql: string) => void)(snapshotToSql(PROD_CONFIG_DIR));
    const env = makeEnv(db);
    const { kv, store } = makeKvStub();
    store.set("lg-funnel-themes", JSON.stringify(themes));
    // Every statement prepared on the database: the writes are the ones that are not SELECTs.
    const prepared: string[] = [];
    const DB = new Proxy(env.DB, { get(target, key, receiver) {
      if (key === "prepare") return (sql: string) => { prepared.push(sql); return target.prepare(sql); };
      return Reflect.get(target, key, receiver) as unknown;
    } });
    return { db, DB, cache: kv, prepared };
  }
  type Row = { id: number; public_id: string; theme_json: string | null; updated_at: number };

  it("one write; readEngineMarker then reads true and decideEngine says dyn; other theme_json keys kept", async () => {
    const { db, DB, cache, prepared } = seeded();
    try {
      // A classic funnel, stored once with no theme_json and once with the funnel's own looks (a look never picks the
      // engine, draw-api §7), so the write is seen to keep the other keys.
      const rows = db.prepare("SELECT id, public_id FROM leadgen_funnels ORDER BY id").all() as Row[];
      let classic: Row | undefined;
      for (const row of rows) if (await funnelRunsDynEngine(DB, cache, row.public_id) === false) { classic = row; break; }
      expect(classic, "a classic funnel in the fixture").toBeDefined();
      const { id, public_id } = classic!;
      for (const stored of [null, JSON.stringify({ looks: { headline: { "text.colour": "#2A6B4C" } } })]) {
        db.prepare("UPDATE leadgen_funnels SET theme_json = ?, updated_at = 0 WHERE id = ?").run(stored, id);
        expect(readEngineMarker(stored)).toBe(false);
        expect(await funnelRunsDynEngine(DB, cache, public_id)).toBe(false);
        prepared.length = 0;
        await writeEngineMarker(DB, String(id));
        expect(prepared.filter(sql => !/^\s*SELECT\b/i.test(sql))).toEqual([UPDATE]);
        const after = db.prepare("SELECT theme_json, updated_at FROM leadgen_funnels WHERE id = ?").get(id) as Row;
        expect(readEngineMarker(after.theme_json)).toBe(true);
        expect(JSON.parse(after.theme_json!)).toEqual({ ...JSON.parse(stored ?? "{}"), engine: "dyn" });
        expect(after.updated_at).toBeGreaterThan(0);
        expect(await funnelRunsDynEngine(DB, cache, public_id)).toBe(true);
      }
    } finally { db.close(); }
  });

  it("refuses (writing nothing) a missing funnel or a theme_json that is not a JSON object", async () => {
    const { db, DB, prepared } = seeded();
    try {
      const row = db.prepare("SELECT id FROM leadgen_funnels ORDER BY id LIMIT 1").get() as { id: number };
      db.prepare("UPDATE leadgen_funnels SET theme_json = '[1]' WHERE id = ?").run(row.id);
      prepared.length = 0;
      await expect(writeEngineMarker(DB, String(row.id))).rejects.toThrow(/not a JSON object/);
      await expect(writeEngineMarker(DB, "999999999")).rejects.toThrow(/no funnel/);
      expect(prepared.filter(sql => !/^\s*SELECT\b/i.test(sql))).toEqual([]);
    } finally { db.close(); }
  });

  it("only the engine guard's keep-the-engine write calls it in src (CR-S6-6; F5 is S9's)", () => {
    const src = join(import.meta.dirname, "..", "src");
    const callers: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) walk(path);
        else if (entry.name.endsWith(".ts")) {
          const text = readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "");
          for (const m of text.matchAll(/(?<![\w$])writeEngineMarker\s*\(/g)) {
            if (!/\bfunction\s*$/.test(text.slice(Math.max(0, m.index - 12), m.index))) callers.push(path.slice(src.length + 1));
          }
        }
      }
    };
    walk(src);
    expect(callers.sort()).toEqual(["admin/leadgen/looks-move/route.ts", "public/leadgen/look/engine-guard.ts"]);
  });
});

describe("CR-S9-4 renderQuoteFrame headerSlots", () => {
  // Three real stored frames: the first three funnels (by id) of the production-config fixture that store one.
  const frames = funnels.filter(row => row.frame_config_json).sort((a, b) => a.id - b.id).slice(0, 3)
    .map(row => JSON.parse(row.frame_config_json!) as unknown);
  const SLOTS = {
    left: '<div data-test-slot="left">L</div>',
    centre: '<div data-test-slot="centre">C</div>',
    right: '<div data-test-slot="right">R</div>',
  };

  function draw(record: unknown, options: Partial<RenderQuoteFrameInput> = {}): string {
    const checked = validateFrameConfig(record);
    expect(checked.problems.filter(p => p.severity === "error")).toEqual([]);
    return renderQuoteFrame({
      root: { quoteId: "q", funnelId: "f", funnelVariantId: "v", contentVersion: 1 },
      siteBranding: { site_name: "Site name", logo_url: "/media/logo.png", tagline: null, trust_logos: null, legal_links: [] },
      frame: effectiveFrame(checked.config).frame, effectiveTokens: resolveTokens(getFunnelDesign()),
      sectionsHtml: "<section data-lg-section></section>", sectionCount: 1, bannersMountHtml: LG_BANNERS_MOUNT_HTML, ...options,
    });
  }
  const headerRow = (html: string): MiniNode | null => parseHtml(html).querySelector(".lg-frame-region.lg-frame-header");

  it("three real frames, each with a header row", () => {
    expect(frames).toHaveLength(3);
    expect(frames.filter(frame => headerRow(draw(frame)) !== null)).toHaveLength(3);
  });

  frames.forEach((frame, i) => {
    it(`frame ${i + 1}: absent, {} and empty slots draw the same bytes`, () => {
      const absent = draw(frame);
      expect(draw(frame, { headerSlots: {} })).toBe(absent);
      expect(draw(frame, { headerSlots: { left: "", centre: "", right: "" } })).toBe(absent);
      expect(draw(frame, { headerSlots: undefined })).toBe(absent);
    });

    it(`frame ${i + 1}: present → each slot in the header row (left first, centre after the logo, right last), nothing else changed`, () => {
      const absent = draw(frame);
      const present = draw(frame, { headerSlots: SLOTS });
      expect(present.replace(SLOTS.left, "").replace(SLOTS.centre, "").replace(SLOTS.right, "")).toBe(absent);
      const children = headerRow(present)!.children;
      expect(children[0]!.getAttribute("data-test-slot")).toBe("left");
      expect(children.at(-1)!.getAttribute("data-test-slot")).toBe("right");
      const centre = children.findIndex(child => child.getAttribute("data-test-slot") === "centre");
      const logo = children.findIndex(child => child.tagName === "HEADER" || /\blg-(logo|header)\b/.test(child.className));
      expect(centre).toBeGreaterThan(0);
      if (logo >= 0) expect(centre).toBeGreaterThan(logo);
    });
  });
});

describe("CR-S9-9 places helper", () => {
  const SCOPE = ":is(#lg-funnel-root,.lg-preview)";
  const rule = new RegExp(SCOPE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "[^{}]*\\{[^}]*color:#5E2B7A!important");

  itWithBrowser("draws page, canvas, preview and Play for a newer-engine fixture with funnel looks; the look is in each", async () => {
    const drawn = await drawFourPlaces(lookFixture({ engine: "dyn", funnelLooks: { headline: { "text.colour": "#5E2B7A" } } }), 390);
    expect(Object.keys(drawn).sort()).toEqual(["canvas", "page", "play", "preview"]);
    for (const [place, html] of Object.entries(drawn)) expect(rule.test(html), place).toBe(true);
  }, 300_000);
});
