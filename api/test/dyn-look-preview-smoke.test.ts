// S2-1.2: the BASE and TODAY admin renderers of test/helpers/dyn-look-preview.ts agree today — the Studio preview and
// Play, through each side's own previewSectionHandler on one sqlite seeded with the committed production-config
// fixture, for the largest stored screen of one classic-engine funnel and of two newer-engine funnels.
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import { funnelRunsDynEngine } from "../src/admin/leadgen/sections-handlers";
import { previewRequestBody } from "../src/admin/leadgen/studio/preview";
import type { Env } from "../src/env";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { normalise } from "./helpers/dyn-look-base";
import { adminBuildTimes, adminRenderers, type AdminRenderer } from "./helpers/dyn-look-preview";
import { NO_BASE, baseOrNull } from "./helpers/dyn-look-ci";

// CI has no BASE commit: every case is skipped there, with the reason in the title.
const BASE = baseOrNull();
const d = BASE ? describe : describe.skip;
const t = (title: string) => (BASE ? title : `${title} — ${NO_BASE}`);
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";
import { createDb, env } from "./helpers/x06-a2-sqlite";

// Byte comparison that reports the first differing offset instead of printing whole replies.
function firstDifference(a: string, b: string): string {
  if (a === b) return "none";
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return `at ${i} of ${a.length}/${b.length}: ${JSON.stringify(a.slice(i, i + 80))} vs ${JSON.stringify(b.slice(i, i + 80))}`;
}

type Row = Record<string, string | number | null>;
const db = createDb();
const { kv, store } = makeKvStub();
const bindings: Env = { ...env(db), CACHE: kv };
let sides: { base: AdminRenderer; today: AdminRenderer };
// One classic-engine funnel, then two newer-engine funnels (today's answer), each with its largest stored screen.
const PICKS = [{ engine: "classic", dyn: false }, { engine: "newer", dyn: true }, { engine: "newer", dyn: true }];
const bodies: Record<string, unknown>[] = [];

// The request Play sends for one screen (studio/play.ts sectionBody + screenDocument), themed by its funnel.
function playBody(section: Row, funnel: Row, variant: Row): Record<string, unknown> {
  const parsed = (text: unknown) => typeof text === "string" ? JSON.parse(text) as unknown : null;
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

beforeAll(async () => {
  if (!BASE) return;
  (db.exec as (sql: string) => void)(snapshotToSql(PROD_CONFIG_DIR));
  store.set("lg-funnel-themes", readFileSync(PROD_CONFIG_DIR + "/kv/lg-funnel-themes.json", "utf8"));
  ensureDynamicRegistered();
  const used = new Set<unknown>();
  const funnels = db.prepare("SELECT * FROM leadgen_funnels ORDER BY id").all() as Row[];
  for (const pick of PICKS) {
    for (const funnel of funnels) {
      if (used.has(funnel.id) || await funnelRunsDynEngine(bindings.DB, kv, funnel.public_id as string) !== pick.dyn) continue;
      const variant = db.prepare("SELECT * FROM leadgen_funnel_variants WHERE funnel_id=? ORDER BY status='active' DESC, id")
        .get(funnel.id) as Row | undefined;
      const section = variant && db.prepare(`SELECT s.* FROM leadgen_funnel_variant_sections v
        JOIN leadgen_sections s ON s.id=v.section_id WHERE v.variant_id=? ORDER BY length(s.content_json) DESC, s.id`)
        .all(variant.id).find(row => !used.has((row as Row).public_id)) as Row | undefined;
      if (!variant || !section) continue;
      used.add(funnel.id).add(section.public_id);
      bodies.push(playBody(section, funnel, variant));
      break;
    }
  }
  if (bodies.length !== PICKS.length) throw new Error(`the fixture gave ${bodies.length} of ${PICKS.length} screens`);
  sides = await adminRenderers();
  console.info("bundles:", JSON.stringify(adminBuildTimes));
}, 300_000);
afterAll(() => db.close());

// Identity of base and today is I1 (dyn-look-i1-identity, with the i1-expected list); these only check both renderers draw.
d(t("base and today both draw"), () => {
  PICKS.forEach(({ engine, dyn }, i) => {
    for (const place of ["preview", "play"] as const) {
      it(`${place} of screen ${i + 1} (${engine}-engine funnel) draws with both renderers and the same engine`, async () => {
        const body = bodies[i]!;
        const [base, today] = [await sides.base[place](bindings.DB, bindings, body),
          await sides.today[place](bindings.DB, bindings, body)];
        // The screen's events document runs the engine its funnel runs.
        expect(base.includes("<script data-lg-dyn-engine>")).toBe(dyn);
        expect(base.includes("<script data-lg-runtime-version=")).toBe(!dyn);
        expect(today.includes("<script data-lg-dyn-engine>")).toBe(dyn);
        expect(today.includes("<script data-lg-runtime-version=")).toBe(!dyn);
      });
    }
  });
});

d(t("planted"), () => {
  it("one extra byte from today's presets.ts makes the preview differ", async () => {
    const planted = await adminRenderers({ plantPresetsByte: true });
    const body = bodies[0]!;
    // today vs today with the planted byte (base and today may differ by approved changes; I1 owns that).
    const [base, today] = [await sides.today.preview(bindings.DB, bindings, body),
      await planted.today.preview(bindings.DB, bindings, body)];
    expect(firstDifference(normalise(base), normalise(today))).not.toBe("none");
    expect(today.length).toBeGreaterThan(base.length);
  }, 300_000);
});
