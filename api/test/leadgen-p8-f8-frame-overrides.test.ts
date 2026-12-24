// P8-1 F8 — the per-arm theme override must survive the product's OWN readers.
//
// v3.1 §10.1 (owner text): "A funnel variant overrides it for A/B via
// leadgen_funnel_variants.frame_overrides_json.theme_id." §11.1 lists that
// column as holding "A/B frame + theme_id overrides".
//
// The defect (P8 contract §4 R1 — "Two sides of one feature are written to
// different contracts"): the WRITER (PUT /variants/:id) destructures
// `theme_id` out and validates it itself, so the value stores fine — but the
// READERS pass the whole document to validateFrameConfig, which only knew the
// FRAME key set. Live, before this fix, on the running fixture:
//
//   PUT  /api/admin/leadgen/variants/lgn_01KZ279RW7WYQ9361MMFF0D2SW
//        {"frame_overrides_json":{"theme_id":"thm_p8-repro"}}      -> 200
//        stored column: {"theme_id": "thm_p8-repro"}
//   GET  /api/admin/leadgen/quotes/lgq_01KZ271383Y0MPV4BM2WKKCC4W/activation
//        -> [error] frame.theme_id :: Variant 'A': 'theme_id' isn't a
//           recognised frame setting.              <- FALSE publish blocker
//   POST /api/admin/leadgen/variants/<id>/preview
//        {"draft_frame_overrides":{"theme_id":"thm_p8-repro"}}     -> 400
//
// and the SILENT twin: the serve resolver got `config === null` from the same
// rejection and dropped the ENTIRE overrides patch at render time.
//
// E10/E11 — the producer side of this boundary is REAL: the override key and
// its payload shape come from the shipped admin editor source (the "A/B this
// theme" / apply-with-override requests) and from what the real admin routes
// store for them, never hand-typed here. The consumer side is the real validator plus the real serve-side frame
// resolver.

import { afterAll, beforeAll, describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import admin from "../src/admin/router";
import { validateFrameConfig } from "../src/public/leadgen/designs/frames";
import { resolveEffectiveFrameOnly } from "../src/public/leadgen/resolver";
import { winningThemeId } from "../src/public/leadgen/designs/theme";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { addSite, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const HERE = dirname(fileURLToPath(import.meta.url));
const PRODUCER_SRC = join(HERE, "..", "src", "admin", "leadgen", "quotes-tabs", "funnel.ts");
const VERSION_SRC = join(HERE, "..", "src", "admin", "leadgen", "quotes-tabs", "theme-preset-resolve.ts");

// The REAL producers, both of them. "A/B this theme" names a theme in its one
// request and the SERVER writes the new version's column (forkVariant); applying
// a theme to one version sends the column's content itself. The key each request
// uses is READ OUT of the shipped editor source, the request goes through the
// real admin route, and what is judged below is what the database then holds.
const THEME = {
  name: "Harbour theme",
  roles: { brand_primary: "#B00020", accent: "#B00020", page_bg: "#FDE8E8", card: "#EEEEEE", text: "#222222", success: "#4ADE80", error: "#E8604A" },
  typography: { headline_font: "Poppins", body_font: "Poppins", base_px: 16 },
  controls: { field_height: "large", button_size: "l", corners: "rounded" },
};
let db: SqliteDb;
let themeId: string;
let stored: { arm: string | null; version: string | null; source: string | null };

function onlyKey(file: string, pattern: RegExp): string {
  const keys = [...readFileSync(file, "utf8").matchAll(pattern)].map((m) => m[1] as string);
  expect(keys, String(pattern)).toHaveLength(1);
  return keys[0] as string;
}

beforeAll(async () => {
  db = createDb();
  const { kv, store } = makeKvStub();
  kv.list = async ({ prefix } = {}) => ({ keys: [...store.keys()].filter((n) => n.startsWith(prefix ?? "")).map((name) => ({ name })), list_complete: true, cacheStatus: null });
  const bindings = { ...env(db), CACHE: kv };
  const send = async (method: string, path: string, body: unknown): Promise<any> => {
    const later: Promise<unknown>[] = [];
    const res = await admin.request("/api/admin/leadgen" + path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, bindings, {
      waitUntil: (p: Promise<unknown>) => { later.push(p); }, passThroughOnException() {}, props: {},
      exports: { PublicPage: { purgeTags: async () => ({ success: true, errors: [] }) } },
    } as never);
    await Promise.all(later);
    const text = await res.text();
    expect(res.ok, `${method} ${path}: ${res.status} ${text.slice(0, 300)}`).toBe(true);
    return JSON.parse(text);
  };
  const column = (publicId: string) => (db.prepare("SELECT frame_overrides_json AS doc FROM leadgen_funnel_variants WHERE public_id = ?").get(publicId) as { doc: string | null }).doc;

  addSite(db, "main", "Main", "finance");
  themeId = (await send("POST", "/themes", THEME)).item.id;
  const quote = await send("POST", "/quotes", { quote_name: "Harbour quote", funnel_name: "Harbour funnel", activity: "quote_funnel", verticals: ["finance"], status: "active" });
  const source = quote.funnels[0].variants[0].public_id as string;

  const armKey = onlyKey(PRODUCER_SRC, /addArm\(saveTargetVariantPublicId\(\), \{ share_bp: split, start: true, ([a-z_]+): themeId \}\)/g);
  await send("POST", `/variants/${source}/fork`, { arm: { share_bp: 5000, start: true, [armKey]: themeId } });
  const made = db.prepare("SELECT public_id AS id FROM leadgen_funnel_variants WHERE public_id <> ?").all(source) as { id: string }[];
  expect(made).toHaveLength(1);
  const arm = column(made[0]!.id);
  const untouched = column(source);

  // Applying to one version keeps what the version already has beside the theme.
  expect(readFileSync(VERSION_SRC, "utf8")).toContain("function versionSave(overrides) { return { frame_overrides_json: overrides }; }");
  const versionKey = onlyKey(VERSION_SRC, /versionSave\(Object\.assign\(\{\}, before, \{ ([a-z_]+): /g);
  await send("PUT", `/variants/${source}`, { frame_overrides_json: { [versionKey]: themeId } });
  stored = { arm, version: column(source), source: untouched };
});
afterAll(() => db?.close());

// The stored column exactly as the product wrote it, with `extra` riding along.
function producedOverridesColumn(extra: Record<string, unknown> = {}): string {
  return JSON.stringify({ ...(JSON.parse(stored.arm!) as Record<string, unknown>), ...extra });
}

const UNRECOGNISED = /isn't a recognised frame setting/;

describe("P8-1 F8 — frame_overrides_json.theme_id (v3.1 §10.1) is one contract, not two", () => {
  it("both real writes store the per-arm theme override as frame_overrides_json.theme_id", () => {
    expect(stored.source).toBeNull(); // the new version's theme is not its source's
    expect(JSON.parse(stored.arm!)).toEqual({ theme_id: themeId });
    expect(JSON.parse(stored.version!)).toEqual({ theme_id: themeId });
  });

  it("the reader split the preflight/resolver use accepts what the product stored — no problem, no false blocker", () => {
    // Byte-for-byte the readers' own transformation: parse the column, lift
    // the `theme` palette part out, hand the rest to validateFrameConfig.
    const parsed = JSON.parse(producedOverridesColumn()) as Record<string, unknown>;
    const { theme: _theme, ...frameParts } = parsed;
    const { config, problems } = validateFrameConfig(frameParts);

    expect(problems).toEqual([]);
    expect(config).not.toBeNull();
    // The exact operator-facing string the activation preflight raised.
    expect(problems.map((p) => p.message).filter((m) => UNRECOGNISED.test(m))).toEqual([]);
    expect(JSON.stringify(problems)).not.toContain("'theme_id' isn't a recognised frame setting");
  });

  it("validation is NOT blunted: a genuinely unknown top-level key is still reported", () => {
    const { config, problems } = validateFrameConfig({ not_a_frame_key: 1 });
    expect(problems).toEqual([
      {
        path: "frame.not_a_frame_key",
        scope: "frame",
        severity: "error",
        message: "'not_a_frame_key' isn't a recognised frame setting.",
      },
    ]);
    expect(config).toBeNull();
    // …and still reported when it rides ALONGSIDE the legitimate theme_id, so
    // the new branch cannot be used as a way in.
    const mixed = validateFrameConfig({ theme_id: "thm_p8-repro", not_a_frame_key: 1 });
    expect(mixed.config).toBeNull();
    expect(mixed.problems.map((p) => p.path)).toEqual(["frame.not_a_frame_key"]);
  });

  it("a malformed theme_id is still an error (recognised is not the same as unchecked)", () => {
    for (const bad of [42, "", "   ", null, { theme_id: "thm_x" }]) {
      const { config, problems } = validateFrameConfig({ theme_id: bad });
      expect(config, `theme_id=${JSON.stringify(bad)}`).toBeNull();
      expect(problems.map((p) => p.path)).toEqual(["frame.theme_id"]);
      // Never the "unrecognised key" wording — the key IS recognised.
      expect(UNRECOGNISED.test(problems[0]?.message ?? "")).toBe(false);
    }
  });

  it("the SILENT twin: the serve resolver no longer drops the whole overrides patch", () => {
    // The same document the editor writes, plus one ordinary frame override
    // riding with it. Before the fix validateFrameConfig returned config=null
    // for this patch, so resolveEffectiveFrameOnly discarded ALL of it and
    // the arm rendered with the funnel's baseline chrome.
    const frame = resolveEffectiveFrameOnly({
      frame_config_json: JSON.stringify({ version: 1, template: "centered", header: { sticky: false } }),
      theme_json: null,
      frame_overrides_json: producedOverridesColumn({ header: { sticky: true } }),
    });
    expect(frame).not.toBeNull();
    expect(frame?.header?.sticky).toBe(true);
  });

  it("the theme layer still resolves the stored reference (the feature actually runs)", () => {
    const parsed = JSON.parse(producedOverridesColumn()) as Record<string, unknown>;
    expect(winningThemeId({ theme_id: "thm_funnel_default" }, parsed)).toBe(themeId);
  });
});
