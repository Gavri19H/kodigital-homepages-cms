// S2-3.1b (draw-api v1 §4 decideEngine, §7): the section preview's engine override. POST /sections/preview may carry
// engine: "dyn" | "classic"; it reaches decideEngine as previewOverride at every decision the preview makes and only
// draws: the stored rows stay byte-identical. Any other value is refused with 400. Absent, the preview draws as before
// (dyn-look-preview-smoke pins those bytes against BASE).
// Owner: "the sections are, in the CMS logic, a designless card, and the theme define the design language".
// One classic-engine and one newer-engine funnel are picked at run time from the committed production-config fixture;
// no production ids, texts or hosts are written here.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import admin from "../src/admin/router";
import { funnelRunsDynEngine } from "../src/admin/leadgen/sections-handlers";
import { previewRequestBody } from "../src/admin/leadgen/studio/preview";
import type { Env } from "../src/env";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { ctxCapture, makeKvStub } from "./helpers/leadgen-analytics-harness";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";
import { createDb, env } from "./helpers/x06-a2-sqlite";

type Row = Record<string, string | number | null>;
type Reply = { status: number; json: Record<string, any> };
const db = createDb();
const { kv, store } = makeKvStub();
const bindings: Env = { ...env(db), CACHE: kv };
const DYN_ENGINE = "<script data-lg-dyn-engine>";
const CLASSIC_ENGINE = "<script data-lg-runtime-version=";
// A dynamic page wraps the answer hover in @media (hover:hover) (theme-dyn.ts touchSafeAnswerHover).
const TOUCH_SAFE = "@media (hover:hover){";

type Pick = { kind: "classic" | "newer engine"; section: Row; funnel: Row; variant: Row };
const picks: Pick[] = [];

async function preview(body: Record<string, unknown>): Promise<Reply> {
  const { ctx, promises } = ctxCapture();
  const response = await admin.request("/api/admin/leadgen/sections/preview", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  }, bindings, ctx);
  await Promise.all(promises);
  return { status: response.status, json: await response.json() as Record<string, any> };
}

const parsed = (text: unknown) => typeof text === "string" ? JSON.parse(text) as unknown : null;

// The request Play sends for one screen (studio/play.ts sectionBody + screenDocument), themed by its funnel
// (the same body as dyn-look-preview-smoke's playBody).
function playBody({ section, funnel, variant }: Pick): Record<string, unknown> {
  const content = section.content_json as string;
  const body = previewRequestBody({ content, designOverrides: parsed(section.design_overrides_json), viewport: "mobile",
    funnelPublicId: null });
  Object.assign(body, {
    ...(variant.funnel_design_id !== null && { design_id: variant.funnel_design_id }),
    section_public_id: section.public_id, headline: section.headline_text, subheadline: section.subheadline_text,
    continue_mode: section.continue_mode, address_validation_enabled: section.address_validation_enabled === 1,
    design_overrides: parsed(section.design_overrides_json), continue_timing: parsed(section.continue_timing_json),
    dyn: parsed(section.dyn_json), display_mode: section.display_mode,
    runtime: true, theme_from: { funnel_public_id: funnel.public_id, variant_public_id: variant.public_id },
  });
  if (/"(conditional|continue_visible_when|requiredWhen)"/.test(content)) body.play_screen = true;
  return body;
}

// The Studio preview of the same screen inside its funnel's frame (studio/preview.ts previewRequestBody).
function frameBody({ section, funnel, variant }: Pick): Record<string, unknown> {
  return {
    ...previewRequestBody({ content: section.content_json, designOverrides: parsed(section.design_overrides_json),
      viewport: "mobile", funnelPublicId: funnel.public_id as string, variantPublicId: variant.public_id as string }),
    section_public_id: section.public_id, headline: section.headline_text,
  };
}

// Every stored row (each table's rows hashed) and every KV entry: what a preview must never change.
function storedState(): Map<string, string> {
  const state = new Map<string, string>();
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as Row[];
  for (const { name } of tables) {
    const rows = db.prepare(`SELECT * FROM "${String(name).replace(/"/g, '""')}"`).all();
    state.set("table " + name, createHash("sha256").update(JSON.stringify(rows)).digest("hex"));
  }
  for (const [key, value] of store) state.set("kv " + key, createHash("sha256").update(value).digest("hex"));
  return state;
}
function storedDifferences(before: Map<string, string>, after: Map<string, string>): string[] {
  return [...new Set([...before.keys(), ...after.keys()])].filter(key => before.get(key) !== after.get(key));
}

beforeAll(async () => {
  (db.exec as (sql: string) => void)(snapshotToSql(PROD_CONFIG_DIR));
  store.set("lg-funnel-themes", readFileSync(PROD_CONFIG_DIR + "/kv/lg-funnel-themes.json", "utf8"));
  ensureDynamicRegistered();
  const funnels = db.prepare("SELECT * FROM leadgen_funnels ORDER BY id").all() as Row[];
  for (const kind of ["classic", "newer engine"] as const) {
    for (const funnel of funnels) {
      if (await funnelRunsDynEngine(bindings.DB, kv, funnel.public_id as string) !== (kind === "newer engine")) continue;
      const variant = db.prepare("SELECT * FROM leadgen_funnel_variants WHERE funnel_id=? ORDER BY status='active' DESC, id")
        .get(funnel.id) as Row | undefined;
      const section = variant && db.prepare(`SELECT s.* FROM leadgen_funnel_variant_sections v
        JOIN leadgen_sections s ON s.id=v.section_id WHERE v.variant_id=? ORDER BY length(s.content_json) DESC, s.id`)
        .get(variant.id) as Row | undefined;
      if (!variant || !section) continue;
      // The screen's Play document runs its funnel's engine today (the override then has something to switch).
      const today = String((await preview(playBody({ kind, section, funnel, variant }))).json.preview?.events_html);
      if (today.includes(DYN_ENGINE) !== (kind === "newer engine")) continue;
      picks.push({ kind, section, funnel, variant });
      break;
    }
  }
  if (picks.length !== 2) throw new Error(`the fixture gave ${picks.length} of 2 screens`);
}, 300_000);
afterAll(() => db.close());

describe("preview engine override", () => {
  for (const kind of ["classic", "newer engine"] as const) {
    it(`Play document of a ${kind} funnel's screen draws the engine the override names, and nothing is stored`, async () => {
      const pick = picks.find(p => p.kind === kind)!;
      const before = storedState();
      const absent = await preview(playBody(pick));
      const dyn = await preview({ ...playBody(pick), engine: "dyn" });
      const classic = await preview({ ...playBody(pick), engine: "classic" });
      expect([absent.status, dyn.status, classic.status]).toEqual([200, 200, 200]);
      const doc = (reply: Reply) => String(reply.json.preview?.events_html);
      expect(doc(absent).includes(DYN_ENGINE), "absent: the funnel's own engine").toBe(kind === "newer engine");
      expect([doc(dyn).includes(DYN_ENGINE), doc(dyn).includes(CLASSIC_ENGINE)], "engine dyn").toEqual([true, false]);
      expect([doc(classic).includes(DYN_ENGINE), doc(classic).includes(CLASSIC_ENGINE)], "engine classic")
        .toEqual([false, true]);
      expect(storedDifferences(before, storedState()), "stored rows and KV entries").toEqual([]);
    }, 120_000);

    it(`Studio preview of a ${kind} funnel's screen in its frame follows the override, and nothing is stored`, async () => {
      const pick = picks.find(p => p.kind === kind)!;
      const before = storedState();
      const absent = await preview(frameBody(pick));
      const dyn = await preview({ ...frameBody(pick), engine: "dyn" });
      const classic = await preview({ ...frameBody(pick), engine: "classic" });
      expect([absent.status, dyn.status, classic.status]).toEqual([200, 200, 200]);
      const touchSafe = (reply: Reply) => String(reply.json.preview?.css).includes(TOUCH_SAFE);
      expect([touchSafe(absent), touchSafe(dyn), touchSafe(classic)]).toEqual([kind === "newer engine", true, false]);
      expect(storedDifferences(before, storedState()), "stored rows and KV entries").toEqual([]);
    }, 120_000);
  }

  it("any other engine value is refused with 400 and nothing is stored", async () => {
    const before = storedState();
    for (const engine of ["newer", "DYN", "", 1, true, null, ["dyn"], { engine: "dyn" }]) {
      const reply = await preview({ ...playBody(picks[0]!), engine });
      expect([reply.status, reply.json.error, typeof reply.json.fields?.engine], JSON.stringify(engine))
        .toEqual([400, "Validation failed", "string"]);
    }
    expect(storedDifferences(before, storedState())).toEqual([]);
  }, 120_000);
});

describe("planted", () => {
  it("a handler that writes the override into the stored section is caught by the stored-bytes check", async () => {
    const pick = picks.find(p => p.kind === "classic")!;
    const before = storedState();
    expect((await preview({ ...playBody(pick), engine: "dyn" })).status).toBe(200);
    // The planted handler: the override lands in the section's stored content.
    const stored = db.prepare("SELECT content_json FROM leadgen_sections WHERE id = ?").get(pick.section.id) as Row;
    const planted = { ...parsed(stored.content_json) as Record<string, unknown>, engine: "dyn" };
    db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE id = ?").run(JSON.stringify(planted), pick.section.id);
    try {
      expect(storedDifferences(before, storedState())).toEqual(["table leadgen_sections"]);
    } finally {
      db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE id = ?").run(stored.content_json, pick.section.id);
    }
    expect(storedDifferences(before, storedState())).toEqual([]);
  }, 120_000);
});
