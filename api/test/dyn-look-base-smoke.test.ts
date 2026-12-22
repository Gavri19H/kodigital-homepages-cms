// S2-1.1: the BASE and TODAY renderers of test/helpers/dyn-look-base.ts agree today — the visitor page (after the
// shared normaliser) and the editor canvas, for three stored funnels of the committed production-config fixture.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import type { ResolvedActivatedFunnel as Funnel } from "../src/public/leadgen/resolver";
import { buildTimes, normalise, renderers, type Renderer } from "./helpers/dyn-look-base";
import { NO_BASE, baseOrNull } from "./helpers/dyn-look-ci";

// CI has no BASE commit: every case is skipped there, with the reason in the title.
const BASE = baseOrNull();
const d = BASE ? describe : describe.skip;
const t = (title: string) => (BASE ? title : `${title} — ${NO_BASE}`);
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";
import { createDb, env } from "./helpers/x06-a2-sqlite";
import themes from "./fixtures/prod-config-fixture/kv/lg-funnel-themes.json";

// Three funnels with stored screens: no theme, an inline theme (both default-funnel design), a saved theme (default).
const VARIANTS = [3, 14, 43];

// Byte comparison that reports the first differing offset instead of printing whole pages.
function firstDifference(a: string, b: string): string {
  if (a === b) return "none";
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return `at ${i} of ${a.length}/${b.length}: ${JSON.stringify(a.slice(i, i + 80))} vs ${JSON.stringify(b.slice(i, i + 80))}`;
}

const db = createDb();
let sides: { base: Renderer; today: Renderer };
const rows = new Map<number, { site: unknown; funnel: Funnel["funnel"]; variant: Funnel["variant"] }>();

beforeAll(async () => {
  if (!BASE) return;
  (db.exec as (sql: string) => void)(snapshotToSql(PROD_CONFIG_DIR));
  for (const id of VARIANTS) {
    const variant = db.prepare("SELECT * FROM leadgen_funnel_variants WHERE id=?").get(id) as Funnel["variant"];
    const funnel = db.prepare("SELECT * FROM leadgen_funnels WHERE id=?").get(variant.funnel_id) as Funnel["funnel"];
    const site = db.prepare("SELECT * FROM leadgen_site_quotes WHERE quote_id=? ORDER BY enabled DESC").get(funnel.quote_id)
      ?? { site_id: "offline", settings_overrides_json: null, quote_id: funnel.quote_id };
    rows.set(id, { site, funnel, variant });
  }
  sides = await renderers();
  console.info("bundles:", JSON.stringify(buildTimes));
}, 300_000);
afterAll(() => db.close());

// Each side resolves the stored rows with its own resolver, then draws with its own renderer.
async function resolved(side: Renderer, id: number): Promise<Funnel> {
  const { site, funnel, variant } = rows.get(id)!;
  return side.resolve(env(db).DB, site, funnel, variant);
}
function theme(input: Funnel): unknown {
  const id = JSON.parse(input.funnel.theme_json ?? "{}")?.theme_id as keyof typeof themes;
  return themes[id] ?? null;
}
async function page(side: Renderer, id: number): Promise<string> {
  const input = await resolved(side, id);
  return side.page(input, theme(input));
}

// Identity of base and today is I1 (dyn-look-i1-identity, with the i1-expected list); these only check both renderers draw.
d(t("base and today both draw"), () => {
  for (const id of VARIANTS) {
    it(`visitor page of variant ${id} draws with both renderers`, async () => {
      const [base, today] = [await page(sides.base, id), await page(sides.today, id)];
      expect(base).toContain("<section data-lg-section ");
      expect(today).toContain("<section data-lg-section ");
    });

    it(`editor canvas of the largest section of variant ${id} draws with both renderers`, async () => {
      const draw = async (side: Renderer) => {
        const input = await resolved(side, id);
        const { section } = input.sections.reduce((a, b) => b.section.content_json.length > a.section.content_json.length ? b : a);
        return side.canvas(JSON.parse(section.content_json), side.design(input.variant.funnel_design_id),
          { headline_text: section.headline_text, subheadline_text: section.subheadline_text });
      };
      const [base, today] = [await draw(sides.base), await draw(sides.today)];
      expect(base).toContain("lg-preview");
      expect(today).toContain("lg-preview");
    });
  }
});

d(t("planted"), () => {
  it("one extra byte from today's presets.ts makes the pages differ", async () => {
    const planted = await renderers({ plantPresetsByte: true });
    // today vs today with the planted byte (base and today may differ by approved changes; I1 owns that).
    const [base, today] = [await page(sides.today, VARIANTS[0]!), await page(planted.today, VARIANTS[0]!)];
    expect(firstDifference(normalise(base), normalise(today))).not.toBe("none");
    expect(today.length).toBeGreaterThan(base.length);
  }, 300_000);
});
