// LeadGen v2.5 Phase B (slice B2) — the 04 §4.1 Quote Builder FRAME STUDIO
// over the REAL admin shell router + REAL migrations 0036–0041 (node:sqlite
// harness). Covers:
//
//   * every §4.1 panel SSRs: left structure panel · center canvas mount
//     (srcdoc iframe + toolbar: template picker / theme editor / viewport /
//     preview modes / site selector / variant mirror) · right region
//     inspectors · publish chip (14 §14.2 count copy);
//   * §4.4 region inspectors control-by-control (spot asserts per region) +
//     the EXACT C2 compat consequence sentence + the C7 "funnel-wide" labels;
//   * theme editor (09 §9.3): 14-role swatch grid w/ "Used by" + inheritance
//     source, typography/scales/button/card controls, custom hex ONLY inside
//     the collapsed "Advanced token administration" w/ the exact warning;
//   * site selector (10 §10.5): ALL CMS sites + Active / Activation off /
//     Not activated yet badges + the "CMS fallback branding" entry;
//   * §2.4 vocabulary: the auction marker says "slide";
//   * inline scripts are strict ES5 + parse standalone (node --check);
//     JSON data blobs are `<`-escaped;
//   * NO raw-JSON conditions textarea on the normal Rules surface (the B3
//     builder mount replaces it; the legacy textarea lives BEHIND an
//     Advanced disclosure) and NO hex color text outside Advanced-marked
//     containers in normal-mode SSR (the first no-raw-json/no-hex lint leg);
//   * GET /funnels/:id/frame?switch_to=<id> — the read-only C5 template-
//     switch leg: {merged, confirmations}, nothing persisted;
//   * DEV-60 Phase C polish: (a) media-picker affordances replace the raw
//     media-path inputs + the benefit-bar icon is a curated closed dropdown,
//     (b) quote-name inline edit, (c) drag handles beside the ↑/↓ buttons,
//     (d) §9.3 harmony steps (labels, not hex) + the preset-backed
//     mini-preview mount wired to the real preview endpoint.

import { describe, expect, it } from "vitest";
import { dialogs } from "./helpers/answer-dialog";
import { execFileSync } from "node:child_process";
import { runInNewContext } from "node:vm";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import { mintPublicId } from "../src/leadgen/ids";
import { BENEFIT_BAR_ICONS } from "../src/admin/leadgen/ui-quotes";
import { QUOTE_EDITOR_SCRIPT } from "../src/admin/leadgen/quotes-tabs/funnel";
import { launchCheckScript } from "../src/admin/leadgen/quotes-tabs/check-list";
import { miniDocument } from "./helpers/mini-dom";

// --- node:sqlite harness (repo pattern) --------------------------------------

type SqliteStatement = { run(...p: unknown[]): unknown; get(...p: unknown[]): unknown; all(...p: unknown[]): unknown[] };
type SqliteDb = { prepare(sql: string): SqliteStatement; close(): void; [m: string]: unknown };
type DatabaseSyncCtor = new (path: string) => SqliteDb;

function loadDatabaseSync(): DatabaseSyncCtor | null {
  try {
    const { createRequire } = require("node:module") as typeof import("node:module");
    const nodeRequire = createRequire(import.meta.url);
    return (nodeRequire("node:sqlite") as { DatabaseSync: DatabaseSyncCtor }).DatabaseSync;
  } catch {
    try {
      const getBuiltin = (process as unknown as { getBuiltinModule?: (n: string) => unknown }).getBuiltinModule;
      if (typeof getBuiltin === "function") return (getBuiltin("node:sqlite") as { DatabaseSync: DatabaseSyncCtor }).DatabaseSync;
    } catch {
      /* fall through */
    }
    return null;
  }
}

function runSql(sdb: SqliteDb, sql: string): void {
  (sdb["exec"] as (s: string) => void)(sql);
}

function d1FromSqlite(sdb: SqliteDb): D1Database {
  return {
    prepare(sql: string) {
      let binds: unknown[] = [];
      const stmt = {
        bind(...a: unknown[]) { binds = a; return stmt; },
        async first<T = unknown>(): Promise<T | null> { return (sdb.prepare(sql).get(...binds) ?? null) as T | null; },
        async all<T = unknown>() { return { results: sdb.prepare(sql).all(...binds) as T[], success: true, meta: {} }; },
        async run() {
          const r = sdb.prepare(sql).run(...binds) as { changes?: number; lastInsertRowid?: number | bigint };
          return { success: true, meta: { changes: Number(r?.changes ?? 0), last_row_id: Number(r?.lastInsertRowid ?? 0) } };
        },
      };
      return stmt;
    },
    async batch(statements: Array<{ run(): Promise<unknown> }>) {
      runSql(sdb, "BEGIN");
      try {
        const out: unknown[] = [];
        for (const s of statements) out.push(await s.run());
        runSql(sdb, "COMMIT");
        return out;
      } catch (e) {
        runSql(sdb, "ROLLBACK");
        throw e;
      }
    },
  } as unknown as D1Database;
}

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
// Rework P1 coherence sweep (conductor-consolidated round): brought
// current through 0053 (was stale) so this harness's D1 schema matches
// the real Wave-1 shape (handlers now write M1/M2/M4/M5 columns/tables
// this file's schema never had).
const LEADGEN_MIGRATIONS = [
  "0036_leadgen_core.sql",
  "0037_leadgen_analytics_mirror.sql",
  "0038_leadgen_revenue_infra.sql",
  "0039_leadgen_conversion_dedupe.sql",
  "0040_leadgen_runtime_context.sql",
  "0041_leadgen_frame_theme.sql",
  "0042_leadgen_pages.sql",
  "0043_leadgen_routing_rules.sql",
  "0044_leadgen_redirect_pct.sql",
  "0045_leadgen_persona_quota.sql",
  "0046_leadgen_rework_m1_variants.sql",
  "0047_leadgen_rework_m2_shared_pages.sql",
  "0048_leadgen_rework_m3_routing.sql",
  "0049_leadgen_rework_m4_m5_defaults_templates.sql",
  "0050_leadgen_rework_m6_grid_expansion.sql",
  "0051_leadgen_rework_m7_slider_collapse.sql",
  "0052_leadgen_rework_m9_address_fields.sql",
  "0053_leadgen_rework_m12_othergroup_retirement.sql",
] as const;

function createLeadgenDb(DatabaseSync: DatabaseSyncCtor): SqliteDb {
  const sdb = new DatabaseSync(":memory:");
  runSql(
    sdb,
    "CREATE TABLE sites (id TEXT PRIMARY KEY, name TEXT, domain TEXT);" +
      "CREATE TABLE media (id INTEGER PRIMARY KEY AUTOINCREMENT, site_id TEXT);" +
      "CREATE TABLE site_settings (site_id TEXT, key TEXT, value TEXT);" +
      "INSERT INTO sites (id, name, domain) VALUES ('site-1','Site One','one.example.com');" +
      "INSERT INTO sites (id, name, domain) VALUES ('site-2','Site Two','two.example.com');" +
      "INSERT INTO site_settings (site_id, key, value) VALUES ('site-1','site_name','Site One Brand');",
  );
  for (const file of LEADGEN_MIGRATIONS) runSql(sdb, readFileSync(join(TEST_DIR, "../migrations", file), "utf8"));
  return sdb;
}

function buildEnv(db: D1Database): Env {
  return {
    DB: db, CACHE: {} as KVNamespace, MEDIA: {} as R2Bucket, APP_ENV: "test",
    ADMIN_HOST: "localhost", ADMIN_BASE_URL: "http://localhost:8787", ADMIN_BASE_PATH: "/admin",
    CACHE_API_ENABLED: "false", HTML_CACHE_TTL_SECONDS: "60", OPENAI_TEXT_MODEL: "gpt-test",
    OPENAI_IMAGE_MODEL: "img-test", SITE_PROVISIONING_DRY_RUN: "true",
    SITE_PROVISIONING_ALLOW_ROUTE_MUTATION: "false", DEV_BYPASS_AUTH: "true",
  } as Env;
}

const DatabaseSync = loadDatabaseSync();
const describeDb = DatabaseSync === null ? describe.skip : describe;

const API = "/api/admin/leadgen";

function jsonInit(method: string, body: unknown): RequestInit {
  return { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) };
}

function seedSection(sdb: SqliteDb, opts: { activity: string; vertical: string; name: string }): { id: number; public_id: string } {
  const publicId = mintPublicId("section");
  const content = JSON.stringify({ components: [{ type: "TwoButtonYesNo", question_id: "q1", question_key: "k", internal_field: "insured", answer_type: "boolean" }] });
  sdb
    .prepare("INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json, continue_mode, status) VALUES (?, ?, ?, ?, ?, ?, 'button', 'active')")
    .run(publicId, opts.name, opts.activity, opts.vertical, "Headline", content);
  const row = sdb.prepare("SELECT id FROM leadgen_sections WHERE public_id = ?").get(publicId) as { id: number };
  return { id: row.id, public_id: publicId };
}

interface QuoteDetail {
  id: number;
  public_id: string;
  funnels: Array<{ public_id: string; variants: Array<{ public_id: string }> }>;
}

// Rework M2 (§4.3-1, §4.3-15): activation now also requires the quote's
// shared first page (leadgen_funnel_pages, quote_id-owned) to carry ≥1
// section — a section distinct from the funnel/variant's own (§4.3-13
// uniqueness). Route wiring for POST/PUT /quotes/:id/shared-page is
// mid-flight in another round, so this seeds the SQL shape directly
// (mirrors leadgen-rework-handlers.test.ts / leadgen-rework-routing.test.ts).
function seedSharedPageSection(sdb: SqliteDb, quoteId: number): void {
  const sectionPublicId = mintPublicId("section");
  const content = JSON.stringify({ components: [{ type: "TwoButtonYesNo", question_id: "q1", question_key: "k", internal_field: "f", answer_type: "boolean" }] });
  sdb
    .prepare(
      "INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json, continue_mode, status) VALUES (?, ?, 'quote_funnel', 'life', 'Shared', ?, 'button', 'active')",
    )
    .run(sectionPublicId, `Shared ${sectionPublicId.slice(-4)}`, content);
  const sectionId = (sdb.prepare("SELECT id FROM leadgen_sections WHERE public_id = ?").get(sectionPublicId) as { id: number }).id;
  const pagePublicId = mintPublicId("funnel_page");
  sdb.prepare("INSERT INTO leadgen_funnel_pages (public_id, quote_id, position, name) VALUES (?, ?, 0, NULL)").run(pagePublicId, quoteId);
  sdb
    .prepare(
      `INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position, page_id)
       VALUES (?, ?, 0, (SELECT id FROM leadgen_funnel_pages WHERE public_id = ?))`,
    )
    .run(quoteId, sectionId, pagePublicId);
}

interface Harness {
  sdb: SqliteDb;
  env: Env;
  quotePublicId: string;
  funnelPublicId: string;
  variantId: string;
  html: string;
}

// One editor page with 2 ordered sections + 1 rule + an activation row on
// site-1 (enabled) — site-2 stays "Not activated yet" for the §10.5 badges.
async function studioHarness(): Promise<Harness> {
  const sdb = createLeadgenDb(DatabaseSync as DatabaseSyncCtor);
  const env = buildEnv(d1FromSqlite(sdb));
  const create = await admin.request(
    `${API}/quotes`,
    jsonInit("POST", { quote_name: "Studio Quote", activity: "quote_funnel", verticals: ["life"] }),
    env,
  );
  expect(create.status, `create quote: ${await create.clone().text()}`).toBe(201);
  const q = (await create.json()) as QuoteDetail;
  const variantId = q.funnels[0]!.variants[0]!.public_id;
  const funnelPublicId = q.funnels[0]!.public_id;
  const s1 = seedSection(sdb, { activity: "quote_funnel", vertical: "life", name: "First slide" });
  const s2 = seedSection(sdb, { activity: "quote_funnel", vertical: "life", name: "Second slide" });
  const put = await admin.request(
    `${API}/variants/${variantId}`,
    jsonInit("PUT", { sections: [{ section_id: s1.id }, { section_id: s2.id }], rules: [{ rule_type: "eligibility" }] }),
    env,
  );
  expect(put.status, `seed variant: ${await put.clone().text()}`).toBe(200);
  seedSharedPageSection(sdb, q.id);
  const activate = await admin.request(
    `${API}/quotes/${q.public_id}/activation/site-1`,
    jsonInit("PUT", { enabled: true, slug: "studio" }),
    env,
  );
  expect(activate.status, `activate: ${await activate.clone().text()}`).toBe(200);
  const page = await admin.request(`/admin/leadgen/quotes/${q.public_id}/edit?inspector=1`, {}, env);
  expect(page.status).toBe(200);
  return { sdb, env, quotePublicId: q.public_id, funnelPublicId, variantId, html: await page.text() };
}

let cached: Harness | null = null;
async function harness(): Promise<Harness> {
  if (cached === null) cached = await studioHarness();
  return cached;
}

// ===========================================================================
// §4.1 — every studio panel SSRs
// ===========================================================================

describeDb("Quote Builder frame studio — §4.1 panels", () => {
  // LEADGEN-REWORK-03 P3b RETIREMENT (§8.2/§10): the ENTIRE §4.1 studio grid
  // (structure panel / canvas mount / inspector column, `lg-studio` 260/1fr/320
  // three-column layout) is REPLACED by the §8.2 board's OWN three-column
  // anatomy (292px library / fluid board / 344px rules rail — a DIFFERENT
  // right column with a DIFFERENT purpose). Replacement coverage:
  // test/leadgen-rework-board.test.ts ("renders the 3-panel board shell") +
  // test-ui/leadgen-rework-p3b-board.gesture.spec.ts.
  it("renders the §8.2 board's 3-panel shell (library / board / rules rail) — the OLD studio grid is gone", async () => {
    const { html } = await harness();
    expect(html).not.toContain('id="lg-frame-studio"');
    expect(html).not.toContain('id="lg-structure-panel"');
    expect(html).not.toContain('id="lg-canvas-toolbar"');
    expect(html).not.toContain('id="lg-preview-iframe"');
    expect(html).not.toContain('id="lg-inspector-column"');
    expect(html).toContain('class="lg-board-shell"');
    expect(html).toContain('class="lg-board-left"');
    expect(html).toContain("data-board");
    expect(html).toContain('id="lg-qr-rail"');
  });

  // LEADGEN-REWORK-03 P3b RETIREMENT (§8.2/§10): the OLD flat structure panel
  // (id="lg-section-list"/"lg-add-section", data-select-slide/-move-up/-down/
  // -remove-section) is REPLACED by the board's library + per-page section
  // chips (data-sec-chip, with per-chip kebab {Move up, Move down, Remove} —
  // the a11y menu-equivalent of the chip-reorder drag). The auction-entry SSR
  // hint and the "Rules for this variant" goto-link are contract-silent
  // GAPS/removals — see test/leadgen-quotes-ui.test.ts's own retirements for
  // the detailed disposition of each (auction-entry hint = cosmetic-only gap;
  // "Rules for this variant" link = §10-sanctioned removal, superseded by the
  // §8.2 RIGHT rail). data-goto-tab="ab" no longer exists as a structure-panel
  // link — the board's own A/B badge (data-ab-badge) is the replacement,
  // proven by test-ui/leadgen-rework-p3b-board.gesture.spec.ts's "A/B badge
  // navigates to the A/B tab".
  it("§8.2 board: section chips (with menu-equivalent reorder) replace the old flat structure-panel rows", async () => {
    const { html } = await harness();
    expect(html).not.toContain('id="lg-section-list"');
    expect(html).not.toContain('id="lg-add-section"');
    // NOTE: a bare "data-select-slide" substring check is NOT used here — the
    // shared island still carries a dead el.getAttribute('data-select-slide')
    // JS reference (P5 orphan-scan territory, unreachable since the row
    // markup that carried this attribute is deleted), which would
    // false-positive a bare substring check the same way data-move-up/-down
    // did above.
    expect(html).not.toContain('data-goto-tab="rules"');
    expect(html).toContain("data-sec-chip");
    expect(html).toContain('data-menu-action="chip-up"');
    expect(html).toContain('data-menu-action="chip-down"');
    expect(html).toContain("data-ab-badge");
    // DEV-59: the dot still shows REAL per-section mapping status (now on the
    // board's chips) — these sections have no linked Offers → "none".
    expect(html).not.toContain('data-mapping-status="unknown"');
    expect(html).toMatch(/lg-map-dot" data-mapping-status="none" title="No Offers selected yet"/);
  });

  it("DEV-59: the mapping dot decodes the section's REAL Offer-mapping verdict (complete/incomplete/none) end-to-end from the DB aggregates", async () => {
    // fresh harness (never the cached one — this seeds offer rows)
    const h = await studioHarness();
    const rows = h.sdb
      .prepare("SELECT s.id, s.public_id, s.section_name FROM leadgen_sections s ORDER BY s.id ASC")
      .all() as Array<{ id: number; public_id: string; section_name: string }>;
    const [s1, s2] = [rows[0]!, rows[1]!];
    // seed one COMPLETE offer link on s1 and one SELECTED/not-started on s2
    h.sdb
      .prepare(
        "INSERT INTO leadgen_offers (public_id, offer_name, provider, activity, vertical, conversion_tracking_method, offer_type, status) VALUES ('lgo_dotcomplete0000000000000000', 'Dot Offer A', 'p', 'quote_funnel', 'life', 's2s_postback', 'cpc', 'active')",
      )
      .run();
    h.sdb
      .prepare(
        "INSERT INTO leadgen_offers (public_id, offer_name, provider, activity, vertical, conversion_tracking_method, offer_type, status) VALUES ('lgo_dotselected0000000000000000', 'Dot Offer B', 'p', 'quote_funnel', 'life', 's2s_postback', 'cpc', 'active')",
      )
      .run();
    const offerA = (h.sdb.prepare("SELECT id FROM leadgen_offers WHERE public_id = 'lgo_dotcomplete0000000000000000'").get() as { id: number }).id;
    const offerB = (h.sdb.prepare("SELECT id FROM leadgen_offers WHERE public_id = 'lgo_dotselected0000000000000000'").get() as { id: number }).id;
    h.sdb
      .prepare("INSERT INTO leadgen_section_available_offers (section_id, offer_id, selected, mapping_state, required_fields_total, required_fields_mapped) VALUES (?, ?, 1, 'complete', 1, 1)")
      .run(s1.id, offerA);
    h.sdb
      .prepare("INSERT INTO leadgen_section_available_offers (section_id, offer_id, selected, mapping_state) VALUES (?, ?, 1, 'selected')")
      .run(s2.id, offerB);

    // the structure API projects the DEV-59 verdicts…
    const structure = await admin.request(`${API}/quotes/${h.quotePublicId}/structure`, {}, h.env);
    expect(structure.status).toBe(200);
    const body = (await structure.json()) as {
      funnels: Array<{
        variants: Array<{ sections: Array<{ section_id: number; mapping_status: string }> }>;
        // §10/S5.3: the board's OWN data source — quoteStructureHandler's
        // attachMappingStatusToPages attaches this per candidate (asserted below).
        active_variant_pages?: Array<{ slots: Array<{ candidates: Array<{ section_id: string; mapping_status?: string }> }> }>;
      }>;
    };
    const sections = body.funnels[0]!.variants[0]!.sections;
    expect(sections.find((s) => s.section_id === s1.id)!.mapping_status).toBe("complete");
    expect(sections.find((s) => s.section_id === s2.id)!.mapping_status).toBe("incomplete");

    // …and the §8.2 board paints them (green/amber via the status attribute;
    // titles in operator words) on its per-page section CHIP. P3b follow-up
    // FIX (not a retirement — the underlying data wiring IS correct,
    // quotes-handlers.ts attachMappingStatusToPages): a section's public id
    // now appears TWICE in the rendered page (once on the LEFT library card,
    // which carries no mapping-status dot at all, and once on its board
    // CHIP, which does) — data-section-public-id="X" alone is no longer a
    // unique locator the way it was in the OLD flat structure panel, so this
    // targets the chip specifically via its data-chip-scope="funnel" sibling
    // attribute (renderSectionChip's exact attribute order).
    const page = await admin.request(`/admin/leadgen/quotes/${h.quotePublicId}/edit`, {}, h.env);
    const html = await page.text();
    const rowOf = (publicId: string): string => {
      const at = html.indexOf(`data-chip-scope="funnel" data-section-public-id="${publicId}"`);
      expect(at, `board chip for ${publicId}`).toBeGreaterThan(-1);
      return html.slice(at, html.indexOf("</div>", at));
    };
    expect(rowOf(s1.public_id)).toContain('data-mapping-status="complete" title="Offer mapping complete"');
    expect(rowOf(s2.public_id)).toContain('data-mapping-status="incomplete" title="Offer mapping incomplete"');
    // an edge on a section makes non-complete edges count too (mappingSummaryOf
    // parity): flip s1's edge set to carry one orphaned edge → incomplete
    h.sdb
      .prepare(
        "INSERT INTO leadgen_offer_payload_schemas (public_id, offer_id, version, schema_json, source) VALUES ('lgp_dotschema000000000000000000', ?, 1, '{\"version\":1,\"root\":{\"type\":\"object\",\"children\":[]}}', 'manual')",
      )
      .run(offerA);
    const schemaId = (h.sdb.prepare("SELECT id FROM leadgen_offer_payload_schemas WHERE public_id = 'lgp_dotschema000000000000000000'").get() as { id: number }).id;
    h.sdb
      .prepare(
        "INSERT INTO leadgen_section_answer_maps (public_id, section_id, offer_id, payload_schema_id, payload_schema_public_id, question_id, question_key, internal_field, answer_type, offer_payload_field_path, provider_expected_type, required_for_offer, mapping_status) VALUES ('lgm_dotorphan000000000000000000', ?, ?, ?, 'lgp_dotschema000000000000000000', 'q1', 'k', 'insured', 'boolean', 'data.gone', 'boolean', 1, 'orphaned')",
      )
      .run(s1.id, offerA, schemaId);
    const structure2 = await admin.request(`${API}/quotes/${h.quotePublicId}/structure`, {}, h.env);
    const body2 = (await structure2.json()) as {
      funnels: Array<{ variants: Array<{ sections: Array<{ section_id: number; mapping_status: string }> }> }>;
    };
    expect(body2.funnels[0]!.variants[0]!.sections.find((s) => s.section_id === s1.id)!.mapping_status).toBe("incomplete");

    // LEADGEN-REWORK-03 P3b RETIREMENT (§8.2/§10) — UPDATED §10/S5.3: the OLD
    // <select id="lg-add-section-select"> add-picker DOM was already gone since
    // P3b (the board's "+ section" is a plain-list popover, openPopoverList,
    // with no mapping-status shown at add-time), but its per-<option> live dot-
    // copy JS (fixedSlotFromOption, reading opt.getAttribute('data-mapping-
    // status') off the vanished <option> and painting it onto a freshly cloned
    // row) survived as UNREACHABLE dead code until S5.3 deleted it (the §10/§8.9
    // orphan-scan sweep) — this test's substring assertions on that dead JS are
    // what broke, not the guarantee itself. There is no separate client-side
    // add-time decode step to assert any more: every board mutation (add/move/
    // remove) round-trips a PUT then reloadPage(), so a chip's dot is ALWAYS
    // freshly server-rendered, never client-painted.
    //
    // The end-to-end mechanism is now asserted directly at its two REAL
    // server-side layers, both already exercised by REAL admin.request() calls
    // above (never injected markup, never a bare unit call on MAPPING_DOT_TITLES
    // alone): (1) "the board blob" — quoteStructureHandler's
    // attachMappingStatusToPages attaches the SAME per-section verdict onto
    // EACH board-page candidate in the /structure response
    // (funnels[].active_variant_pages[].slots[].candidates[].mapping_status —
    // what renderBoardPageCard's chips are actually built from); (2)
    // renderSectionChip + MAPPING_DOT_TITLES (quotes-tabs/funnel.ts) paint that
    // SAME verdict into the chip's data-mapping-status/title at SSR time —
    // proven above (lines 356-362) against the REAL rendered admin HTML.
    const candidatesFor = (publicId: string): Array<{ section_id: string; mapping_status?: string }> =>
      (body.funnels[0]!.active_variant_pages ?? []).flatMap((p) => p.slots).flatMap((s) => s.candidates).filter((c) => c.section_id === publicId);
    expect(candidatesFor(s1.public_id)[0]?.mapping_status, "board-blob candidate for s1").toBe("complete");
    expect(candidatesFor(s2.public_id)[0]?.mapping_status, "board-blob candidate for s2").toBe("incomplete");
  });

  it("DEV-59 corner: a SELECTED Offer with ZERO required fields keeps the Sections-list amber (dot == list badge) while the §12.11 publish gate passes it", async () => {
    const h = await studioHarness();
    const rows = h.sdb
      .prepare("SELECT s.id, s.public_id FROM leadgen_sections s ORDER BY s.id ASC")
      .all() as Array<{ id: number; public_id: string }>;
    const s1 = rows[0]!;
    h.sdb
      .prepare(
        "INSERT INTO leadgen_offers (public_id, offer_name, provider, activity, vertical, conversion_tracking_method, offer_type, status) VALUES ('lgo_dotzeroreq00000000000000000', 'Dot Offer Zero Required', 'p', 'quote_funnel', 'life', 's2s_postback', 'cpc', 'active')",
      )
      .run();
    const offerId = (
      h.sdb.prepare("SELECT id FROM leadgen_offers WHERE public_id = 'lgo_dotzeroreq00000000000000000'").get() as {
        id: number;
      }
    ).id;
    // the corner EXPLICITLY: mapping not started ('selected', no edges) with
    // required_fields_total = 0 — publishable per sectionValidationStatus
    // ("an Offer with 0 required fields + no errors is publishable even if
    // nothing is mapped").
    h.sdb
      .prepare(
        "INSERT INTO leadgen_section_available_offers (section_id, offer_id, selected, mapping_state, required_fields_total, required_fields_mapped) VALUES (?, ?, 1, 'selected', 0, 0)",
      )
      .run(s1.id, offerId);

    // the DOT decodes the not-started amber…
    const structure = await admin.request(`${API}/quotes/${h.quotePublicId}/structure`, {}, h.env);
    expect(structure.status).toBe(200);
    const body = (await structure.json()) as {
      funnels: Array<{ variants: Array<{ sections: Array<{ section_id: number; mapping_status: string }> }> }>;
    };
    expect(
      body.funnels[0]!.variants[0]!.sections.find((s) => s.section_id === s1.id)!.mapping_status,
      "the dot keeps the not-started amber for the zero-required corner",
    ).toBe("incomplete");

    // …in PARITY with the Sections-list badge (ONE color per section across
    // both admin surfaces — the variantSectionMappingStatus contract)…
    const list = await admin.request(`${API}/sections`, {}, h.env);
    expect(list.status).toBe(200);
    const items = ((await list.json()) as { items: Array<{ id: number; completeness: string }> }).items;
    expect(
      items.find((i) => i.id === s1.id)!.completeness,
      "the Sections-list badge shows the SAME amber",
    ).toBe("incomplete");

    // …while the §12.11 publish gate PASSES the same corner: the activation
    // PUT (the REAL sectionValidationStatus preflight) stays 200 — the dot's
    // amber is a workflow nudge, never an activation block.
    const activate = await admin.request(
      `${API}/quotes/${h.quotePublicId}/activation/site-1`,
      jsonInit("PUT", { enabled: true, slug: "dot-corner" }),
      h.env,
    );
    expect(activate.status, await activate.clone().text()).toBe(200);
  });

  // LEADGEN-REWORK-03 P3b RETIREMENT (§8.2/§10): "canvas + all controllers
  // (Template/Theme/Desktop/Mobile/Current-slide/Step-through)" is EXPLICITLY
  // named in the contract's REMOVED list — the entire canvas toolbar
  // (viewport toggle, preview-mode toggle, stepper, site/variant mirrors) is
  // gone with no replacement in the funnel-builder tab (the board has its own
  // per-funnel Preview action instead — data-pin="8.2-preview", proven in
  // test/leadgen-quotes-ui.test.ts + the gesture spec).
  it("the OLD canvas toolbar is gone (§8.2/§10: canvas + ALL controllers explicitly removed)", async () => {
    const { html } = await harness();
    expect(html).not.toContain('id="lg-canvas-toolbar"');
    expect(html).not.toContain('id="lg-template-btn"');
    expect(html).not.toContain('id="lg-theme-btn"');
    expect(html).not.toContain('data-viewport-btn="desktop"');
    expect(html).not.toContain('id="lg-canvas-site-select"');
    expect(html).not.toContain('id="lg-canvas-variant-select"');
  });

  // LEADGEN-REWORK-03 P3b RETIREMENT (§10 explicit): "canvas template picker"
  // is named VERBATIM in the removal inventory. M5's SAVED templates
  // (leadgen_frame_templates) replace the old hardcoded 6-arrangement
  // registry this test pinned; the board's own per-funnel template pickchip
  // (data-template-picker) opens a popover of the quote's SAVED templates —
  // a different control entirely, proven by the board gesture spec (no
  // dedicated SSR test needed: the popover is populated client-side from the
  // #lg-board-data blob, not server-rendered per-template markup).
  it("the OLD canvas-embedded template picker is gone (§10: 'canvas template picker' explicitly removed)", async () => {
    const { html } = await harness();
    expect(html).not.toContain('id="lg-template-picker"');
    expect(html).not.toContain('data-template-pick="centered"');
    expect(html).not.toContain('id="lg-template-confirm"');
  });

  // LEADGEN-REWORK-03 P3b RETIREMENT (§8.2/§10): the slot-interior banner was
  // canvas-only chrome (the click-to-select region model no longer exists
  // without the canvas) — gone with the canvas.
  it("the OLD section-slot interior banner is gone (canvas-only chrome, §8.2/§10)", async () => {
    const { html } = await harness();
    expect(html).not.toContain('id="lg-slot-banner"');
  });

  // RETIRED (P7 D2 fallout / R2, commit 87f64f0). This pinned two SOURCE LINES
  // of onCanvasClick — the click delegation the island wired onto the frame
  // studio's #lg-preview-iframe. The P3b board rewrite (§8.2/§10) had already
  // deleted that canvas DOM, so the walk could never run; 87f64f0 deleted the
  // orphaned island code, so the pinned strings no longer exist and the claim
  // ("a bare canvas click reaches the §4.4 Background inspector") has no
  // surface left to be true or false on — there is no canvas to click.
  // WHAT COVERS THE SURVIVING BEHAVIOUR: the §4.4 Background inspector is now
  // opened by the Templates tab's element box picker
  // (data-tplbox-pick="background" -> data-tplbox-panel="background"), pinned
  // in test/leadgen-element-j-r2.test.ts ("the footer tile is lettered J, sits
  // LAST, and neither A–F nor I·Progress moved" — it asserts the exact
  // "A:Background" tile) and driven behaviourally in
  // test/leadgen-quote-builder-seam.test.ts's E4 retirement block. The sibling
  // absence-proofs directly above ("the OLD canvas toolbar is gone", "the OLD
  // section-slot interior banner is gone") already hold this file's end of it;
  // this case adds the click-walk's own removal to them.
  it("the OLD canvas click-walk is gone (§8.2/§10 + P7 D2: no canvas, no delegation)", async () => {
    const { html } = await harness();
    const island = html.match(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)!.join("\n");
    expect(island).not.toContain("if (region === null && !interior) { region = 'background'; }");
    expect(island).not.toContain("if (region === 'section_slot' && interior) { showSlotBanner(); return; }");
    expect(island).not.toContain("function onCanvasClick(");
    expect(island).not.toContain("function showSlotBanner(");
    expect(html).not.toContain('id="lg-preview-iframe"');
  });

  it("top bar: publish chip (14 §14.2 count copy), activity chip, site selector chip, one Save", async () => {
    const { html } = await harness();
    expect(html).toContain('id="lg-publish-badge"');
    expect(html).toMatch(/data-publish-verdict="(ok|blocked)"[^>]*>(Ready|Blocked \(\d+ errors?\))/);
    expect(html).toContain("data-quote-activity");
    expect(html).toContain('id="lg-site-select"');
    expect(html).toContain('id="lg-variant-save"');
    expect(html).toContain('data-goto-tab="activation"');
  });

  it("preview site selector (10 §10.5): ALL CMS sites with status badges + the CMS-fallback entry", async () => {
    const { html } = await harness();
    // site-1 has an ENABLED activation row; site-2 has none.
    expect(html).toContain("Site One — Active");
    expect(html).toContain("Site Two — Not activated yet");
    expect(html).toContain(">CMS fallback branding</option>");
    expect(html).toContain('data-badge="Active"');
    expect(html).toContain('data-badge="Not activated yet"');
  });

  it("§10.5 'Activation off' badge renders for a disabled activation row", async () => {
    const h = await studioHarness();
    const off = await admin.request(
      `${API}/quotes/${h.quotePublicId}/activation/site-2`,
      jsonInit("PUT", { enabled: false, slug: "off-slug" }),
      h.env,
    );
    expect(off.status, await off.clone().text()).toBe(200);
    const html = await (await admin.request(`/admin/leadgen/quotes/${h.quotePublicId}/edit`, {}, h.env)).text();
    expect(html).toContain("Site Two — Activation off");
  });
});

// A minimal, balanced slice of the Templates tab panel (from
// `data-panel="templates"` to its matching closing </div>), so a Progress-
// control assertion can never accidentally match a same-named string from a
// sibling tab panel. Test-file-local (this codebase's own convention — no
// shared export exists for it); the identical pattern lives in
// test/leadgen-rework-templates-ui.test.ts (P4/S4.1's own SSR coverage).
function templatesPanelSlice(html: string): string {
  const start = html.indexOf('data-panel="templates"');
  expect(start, "templates panel present").toBeGreaterThan(-1);
  const openTagStart = html.lastIndexOf("<div", start);
  const rest = html.slice(openTagStart);
  const tagRe = /<div\b|<\/div>/g;
  let depth = 0;
  let end = -1;
  for (const match of rest.matchAll(tagRe)) {
    if (match[0] === "<div") depth++;
    else depth--;
    if (depth === 0) { end = openTagStart + (match.index ?? 0) + match[0].length; break; }
  }
  expect(end, "templates panel has a balanced closing </div>").toBeGreaterThan(-1);
  return html.slice(openTagStart, end);
}

// ===========================================================================
// §4.4 — region inspectors, control-by-control (spot asserts)
// ===========================================================================

describeDb("Quote Builder frame studio — §4.4 region inspectors [RETIRED: §8.2/§10; PARTIALLY replaced in Templates tab]", () => {
  // LEADGEN-REWORK-03 P3b RETIREMENT — ALL NINE region-inspector SHELLS below
  // (Header/Progress/Back/Disclosure/Footer/TrustStrip/BenefitBar/Background/
  // SectionSlot + Compatibility) are gone from the funnel-builder tab.
  // Disposition, verified precisely by CALL-SITE grep against
  // quotes-tabs/templates.ts (frameSelect/frameCheck/mediaPickerControl/
  // renderRoleStrip/renderFrameList argument literals — NOT a rendered-
  // attribute-text grep, which under-counts since these are constructed via
  // shared helper functions):
  //   (1) STRUCTURALLY SANCTIONED by §8.2/§10: the funnel-builder tab's right
  //       column is REPURPOSED from "region-settings editor" to "routing
  //       rules" (§8.2 RIGHT) — the click-a-canvas-region-to-edit-it model
  //       this whole panel family depended on cannot exist without the canvas
  //       ("canvas + ALL controllers", §10, explicitly removed).
  //   (2) REPLACEMENT STATUS IN THE TEMPLATES TAB (§8.3), VERIFIED PER GROUP
  //       (grep -oE '"(header|progress|back|disclosure|footer|trust_strip|
  //       benefit_bar|background|section_slot|compat)\.[a-z_.]*"'
  //       quotes-tabs/templates.ts):
  //         Background — FULLY landed: role/image_media_id/style all present
  //           (asserted as a PRESENT replacement below, not a gap).
  //         Header — the Logo box offers header visibility, logo settings,
  //           and header extras including the call button.
  //         Disclosure — a DIFFERENT, redesigned shape is present
  //           (disclosure.entries) — the OLD flat keys this test pinned
  //           (disclosure.enabled/location/link_label/text) are genuinely
  //           gone (not merely renamed 1:1), so their absence-check stands.
  //         Footer — PARTIALLY landed (R2 P3 tail CONDUCTOR RULING,
  //           element-J UI gap fix): footer.enabled now has a current
  //           control (box G, Footer, quotes-tabs/templates.ts
  //           renderTplBoxFooter's frameCheck — the blocker round's fix for
  //           "the operator could author a complete element-J footer here
  //           and still have it render NOTHING") — asserted as a PRESENT
  //           replacement below, not a gap, exactly mirroring the Progress
  //           conversion precedent just below. footer.show_on/
  //           footer.links_source remain absent (that file's own SCOPE
  //           NOTE: only footer.enabled was added; the saved template's own
  //           arrangement family supplies show_on) — this test's pin
  //           NARROWED to the new reality rather than being deleted.
  //         Progress — FULLY landed (P4/S4.1, contract §8.3, merged into this
  //           tree at the P3b union): the Templates tab's NEW box I·Progress
  //           carries all six §8.3 controls (position/align/thickness/width/
  //           color_role/show_label) over the SAME progress.* frame keys,
  //           plus a 5-real-style thumbnail picker (style:'hidden' is a
  //           "Show progress bar" toggle, not a 6th visible style) — asserted
  //           as a PRESENT replacement below, not a gap. This falsified the
  //           P3b-authored "no current admin surface" gap-pin that predated
  //           S4.1 landing in this tree; re-pinned to the new truth here.
  //         Back / TrustStrip / BenefitBar / SectionSlot / Compatibility —
  //           ZERO presence anywhere; a REAL, program-level gap (P4's "after
  //           P3a's split" sequencing has not reached these groups yet).
  //           Flagged prominently in the phase report.
  // Each test below is retained (not deleted) as a verified-absence OR
  // verified-replacement guard so a future P4 landing has a precise,
  // per-group starting point instead of a blanket "everything's missing."
  it("the OLD per-region inspector shells are gone (§8.2/§10 structural — replacement status is per-group, see below)", async () => {
    const { html } = await harness();
    for (const region of ["header", "progress", "back", "disclosure", "footer", "trust_strip", "benefit_bar", "background", "section_slot"]) {
      expect(html, `panel ${region} absent`).not.toContain(`data-region-panel="${region}"`);
    }
  });

  it("offers header visibility and logo controls in the Templates tab", async () => {
    const { html } = await harness();
    const panel = templatesPanelSlice(html);
    // contract theme-header#A5, L8b-INT6-1
    const callButton = miniDocument(panel).querySelector('input[type="checkbox"][data-frame-key="header.cta.enabled"]');
    expect(callButton?.closest("label")?.textContent.trim()).toBe("Header call button");
    // landed replacement (Templates tab, quotes-tabs/templates.ts frameSelect calls;
    // gap-fix G row 2 adds the "Show header" switch, header.enabled, to B - Logo)
    // contract theme-header#A1, L8b-12
    for (const key of ["header.enabled", "header.logo_source", "header.logo_size", "header.logo_align", "header.logo_media_id"]) {
      expect(panel, `header control ${key} landed in Templates tab`).toContain(`data-frame-key="${key}"`);
    }
  });

  it("Progress: landed in the Templates tab's box I (contract §8.3, S4.1 coverage — see describe-block citation), all six controls + the 5-real-style picker via the real rendered panel", async () => {
    const { html } = await harness();
    const panel = templatesPanelSlice(html);
    expect(panel).toContain('data-tplbox-panel="progress"');
    // the 5 real styles (thumbnail radios) + the "hidden" proxy the Show-
    // progress-bar toggle drives (never rendered as a 6th visible thumbnail)
    for (const style of ["bar", "dots", "numbered", "percent", "icon_on_track"]) {
      expect(panel, `progress style option ${style} present`).toContain(`value="${style}" data-frame-key="progress.style"`);
    }
    expect(panel).toContain('id="lg-tpl-progress-hidden-radio"');
    expect(panel).toContain('id="lg-tpl-progress-show-checkbox"');
    // ALL SIX §8.3 controls: Position/Alignment/Thickness/Width/Color/Show label
    for (const key of ["progress.position", "progress.align", "progress.thickness", "progress.width", "progress.show_label"]) {
      expect(panel, `progress control ${key} present`).toContain(`data-frame-key="${key}"`);
    }
    expect(panel).toContain('data-role-strip="progress.color_role"');
  });

  // Gap-fix G row 1: the back button's three stored settings now have a
  // surface, the Templates tab's "H - Back button" card.
  it("Back controls have LANDED in the Templates tab's H - Back button card (gap-fix G row 1)", async () => {
    const { html } = await harness();
    const panel = templatesPanelSlice(html);
    expect(panel).toContain('data-tplbox-panel="back"');
    for (const key of ["back.style", "back.position", "back.label"]) {
      expect(panel, `back control ${key} landed`).toContain(`data-frame-key="${key}"`);
    }
  });

  // OWNER 2026-08-23: "The 'Advertising disclosure' menu on the header should
  // open a pop-up with text on it — right now it's not working, also, Disclosure
  // should be applied only if activated (right now no option to activation/
  // deactivation)." This test used to pin the gap he hit: panel D offered ONLY
  // the v2 `disclosure.entries` list, so the legacy link his funnel actually
  // paints had no on/off switch and no text field anywhere in the admin. All
  // four keys have landed in the Templates tab — same shape as the
  // footer.enabled leg directly below, which recorded the same kind of fix.
  it("Disclosure region-inspector controls have LANDED in the Templates tab (owner 2026-08-23)", async () => {
    const { html } = await harness();
    for (const key of ["disclosure.enabled", "disclosure.location", "disclosure.link_label", "disclosure.text"]) {
      expect(html, `disclosure control ${key} landed`).toContain(`data-frame-key="${key}"`);
    }
    // the text is a PARAGRAPH field, not a one-line box (it is a legal notice)
    expect(html).toMatch(/<textarea[^>]*data-frame-key="disclosure\.text"/);
  });

  it("Footer: footer.enabled is landed in the Templates tab (R2 P3 tail conductor ruling, element-J UI gap fix); footer.show_on/footer.links_source have no current admin surface (see describe-block citation)", async () => {
    const { html } = await harness();
    // landed replacement (Templates tab box G, Footer, quotes-tabs/templates.ts renderTplBoxFooter's frameCheck)
    expect(html, "footer control footer.enabled landed in Templates tab").toContain('data-frame-key="footer.enabled"');
    // still-missing keys (verified absent everywhere — that file's own SCOPE NOTE: only footer.enabled was added)
    for (const key of ["footer.show_on", "footer.links_source"]) {
      expect(html, `footer control ${key} absent`).not.toContain(`data-frame-key="${key}"`);
    }
    expect(html).not.toContain('data-frame-list="footer.links"');
  });

  it("Trust-strip region-inspector controls have no current admin surface (see describe-block citation)", async () => {
    const { html } = await harness();
    for (const key of ["trust_strip.enabled", "trust_strip.source", "trust_strip.placement", "trust_strip.mobile"]) {
      expect(html, `trust control ${key} absent`).not.toContain(`data-frame-key="${key}"`);
    }
    expect(html).not.toContain('data-frame-list="trust_strip.logos"');
  });

  it("offers the benefit bar and its items in the Templates tab", async () => {
    const { html } = await harness();
    // contract theme-frame#N7, L8b-12
    expect(html).toContain('data-frame-key="benefit_bar.enabled"');
    expect(html).toContain('data-frame-list="benefit_bar.items"');
    expect(html).not.toContain('data-frame-key="benefit_bar.placement"');
  });

  // CORRECTION: Background is the ONE group FULLY landed in the Templates
  // tab already (the contract's §10 text explicitly named ONLY "funnel-layout
  // Background inspector" for removal — consistent with Background's
  // replacement having landed in the SAME coordinated effort). This is a
  // verified PRESENT-elsewhere proof, not a gap.
  it("Background: role/image/style controls are FULLY landed in the Templates tab (§10's one explicitly-named region, not a gap)", async () => {
    const { html } = await harness();
    expect(html).toContain('data-role-strip="background.role"');
    expect(html).toContain('data-frame-key="background.image_media_id"');
    expect(html).toContain('data-frame-key="background.style"');
  });

  it("offers the question card in the Templates tab", async () => {
    const { html } = await harness();
    // contract theme-frame#N3, L8b-12
    expect(html).toContain('data-frame-key="section_slot.card"');
    for (const key of ["section_slot.max_width", "section_slot.continue_placement"]) {
      expect(html, `slot control ${key} absent`).not.toContain(`data-frame-key="${key}"`);
    }
  });

  it("Compatibility (C2) region-inspector controls have no current admin surface (see describe-block citation)", async () => {
    const { html } = await harness();
    expect(html).not.toContain("data-region-panel-compat");
    expect(html).not.toContain('data-frame-key="compat.allow_section_chrome"');
  });
});

// ===========================================================================
// 09 §9.3 — theme editor
// ===========================================================================

describeDb("Quote Builder frame studio — theme editor (09 §9.3)", () => {
  it("renders all 14 role rows: swatch + label + 'Used by' + inheritance source + reset", async () => {
    const { html } = await harness();
    const roles = [
      "brand_primary", "brand_secondary", "accent", "success", "error", "page_background",
      "card_background", "surface_wash", "border", "text_primary", "text_muted",
      "button_primary_bg", "button_primary_text", "button_secondary_bg",
    ];
    for (const role of roles) {
      expect(html, `theme role ${role}`).toContain(`data-theme-role="${role}"`);
      expect(html, `reset ${role}`).toContain(`data-role-reset="${role}"`);
    }
    expect((html.match(/data-theme-role="/g) ?? []).length).toBe(14);
    // R2 P8-3 M2/S3.11 RE-MINT. THE OLD PIN WAS ENCODING A DEFECT, not
    // describing behaviour: brand_primary writes exactly ONE token,
    // `color.primary` (designs/theme.ts:90 ROLE_TO_BASE_TOKEN), so three of the
    // four phrases it advertised never moved when the operator authored the
    // role — `progress.fillColor` is the frozen literal
    // "linear-gradient(90deg,#1B3A5C,#2A5080)", `iconCard.selectedBorderColor`
    // and `header.logoColor` are frozen "#1B3A5C" literals that merely share
    // color.primary's default hex by coincidence (designs/default-funnel/
    // tokens.ts). Contract §4 R3 corollary: "a control that cannot be honoured
    // must not be offered" — a role whose own help text names surfaces it does
    // not paint is offering exactly that. The two surviving phrases are the two
    // real, direct `color.primary` reads, both proven to move A->B through the
    // REAL resolveTokens+funnelChromeCss pair in
    // test/leadgen-p8-m2-role-usedby.test.ts (the stepper button's rest colour
    // and the card/answer-button focus ring). This HARD-CODED pin is deliberately
    // kept rather than deferred to that file's I3 leg, which reads the same
    // ROLE_META array it asserts against; this one is the independent copy.
    //
    // R2 P8-3 FIX ROUND F7 (review MINOR-4) — "progress fill" restored. The
    // paragraph above over-counted: `progress.fillColor` (the JS token) is
    // still frozen, but default-funnel/styles.ts:2553-2558 paints
    // `.lg-frame-progress--role-brand_primary .lg-progress-fill{background:
    // …!important}` directly from the role, bypassing that frozen token — so
    // the rendered fill DOES move with brand_primary (F3's sweep; pinned at
    // test/leadgen-p8-m2-role-usedby.test.ts's I2 leg). Three phrases survive
    // now, not two — only "selected borders"/"logo text" stay out, measured
    // frozen.
    //
    // R2 P8-3 FIX ROUND F11 (review-p8-3b MINOR-3) — the bare noun "buttons"
    // is gone: "stepper buttons". F10 drove palette.brand_primary = #FF00AA
    // and the Continue button stayed rgb(27,58,92) while the progress fill
    // moved, so the word promised the operator the opposite of what the swatch
    // does; F11's exhaustive sentinel sweep of the REAL generated stylesheet
    // (15 moving declarations) confirms `.lg-range-stepper-btn` is the only
    // button-shaped consumer this role has. NOT WEAKENED — the pin is the same
    // full-line literal, one word longer.
    // R2 P8-3 FIX ROUND F13 (review-p8-3c MINOR-4) — the same class of
    // correction, one round on: review #3's sweep through the real PUT route
    // found THREE more unconditional painted declarations this line did not
    // name (`.lg-frame-trustrow-icon`, and the check glyph of both `--check`
    // frame lists), so the words were still describing LESS than the control
    // does. THE SUBSTRING TRAP AGAIN: the old literal still matches inside the
    // new one, so this pin carries the FULL new line — a `toContain` left at
    // the old text would pass either way and pin nothing.
    expect(html).toContain("Used by: stepper buttons, progress fill, focus ring, trust-row icons, list check marks");
    // F11, the SAME class on a second role: `border` said "card/input
    // borders", and "card" reads as the QUESTION card in this very rail (see
    // card_background's own row). Driven, `.lg-question-card` stayed
    // rgb(233,237,243) while the answer-card and input borders moved; the
    // sweep's unconditional movers are `.lg-card`, `.lg-btn.lg-btn-answer` and
    // `.lg-input`. This is a NEW independent hard-coded pin (the rail's border
    // line had none before F11), the sibling of the brand_primary line above:
    // test/leadgen-p8-m2-role-usedby.test.ts's I3 leg reads the same ROLE_META
    // it asserts against, so a hard copy is what makes a silent revert fail.
    // F13 (review-p8-3c MINOR-5), same treatment on this role: the numbered
    // progress step's 2px ring and the percent track's inset ring both move
    // with `border` and were unnamed. FULL new line, same substring reason.
    expect(html).toContain("Used by: answer card/input borders, progress steps, progress track");
    expect(html).toContain("data-role-source");
    expect(html).toContain(">Base design</span>");
  });

  it("typography, scales, button + card default controls (curated closed sets)", async () => {
    const { html } = await harness();
    for (const key of [
      "typography.display", "typography.body", "typography.size",
      "scales.spacing", "scales.radius", "scales.shadow",
      "button_defaults.radius", "button_defaults.min_height", "button_defaults.casing",
      "card_defaults.radius", "card_defaults.shadow",
    ]) {
      expect(html, `theme control ${key}`).toContain(`data-theme-key="${key}"`);
    }
    for (const strip of [
      "theme:button_defaults.background_role", "theme:button_defaults.text_role",
      "theme:card_defaults.background_role", "theme:card_defaults.border_role",
    ]) {
      expect(html, `theme strip ${strip}`).toContain(`data-role-strip="${strip}"`);
    }
    // THE CLAIM THIS LEG MAKES (unchanged): every curated closed set renders a
    // HUMAN label, never its raw enum id. R2 P8-3 N20 RE-MINT of the font case
    // only: `literata` still renders a human label. FIX ROUND F2: that label
    // was "Literata (legacy)" — engineering vocabulary printed to a marketer,
    // which jargon-scan.mjs's gate correctly rejected on the identical wording
    // in the sibling Themes manager (owner verbatim: "the rules you build are
    // using jargon" / "theme is only design language!!!! colors, fonts,
    // sizes") — re-minted to "Literata (shows as default font)", a
    // plain-English OUTCOME label (no vendored @font-face, so an operator's
    // device without that exact family paints the generic fallback stack
    // instead). THE PRODUCT IS RIGHT HERE, not the old pin —
    // literata/sora/system are the three ids the renderer does NOT vendor a
    // @font-face for (designs/fonts.generated.ts
    // LEADGEN_SELF_HOSTED_FONT_FAMILIES is exactly the OTHER 8: Poppins, Space
    // Grotesk, Fraunces, Playfair Display, Manrope, DM Sans, Work Sans,
    // Lexend), so a fresh pick of one does not reliably paint as chosen. N20
    // labels them rather than removing them (their enum VALUES are untouched,
    // so a funnel already storing one still round-trips byte-identically) —
    // §1's no-hardening boundary: a label, not a gate; the option stays
    // selectable. The full new behaviour (8 fresh ids sorted before all 3
    // legacy ids, every id still a selectable value, a stored legacy id still
    // rendered SELECTED) is covered by test/leadgen-p8-n-theme-ui.test.ts:287
    // and :445 — this leg keeps only its own "human label, not the raw id"
    // claim, and the added negative below is what makes that claim explicit.
    expect(html).toContain(">Literata (shows as default font)</option>");
    expect(html).not.toContain(">literata</option>");
    expect(html).toContain(">Roomy</option>");
    expect(html).toContain(">Round</option>");
  });

  it("custom hex ONLY inside the collapsed 'Advanced token administration' with the exact warning copy; the removed mini-preview strip stays gone — the tab's ONE canvas replaced it (R2 P2 S2b)", async () => {
    const { html } = await harness();
    expect(html).toContain('id="lg-theme-advanced"');
    expect(html).toContain("Advanced token administration");
    expect(html).toContain("Custom colors skip the design system &#8212; check contrast.");
    expect(html).toContain('id="lg-theme-hex-role"');
    expect(html).toContain('id="lg-theme-hex-value"');
    // R2 P2 S2b Themes-tab rebuild: the OLD mini-preview strip that used to
    // sit inside this rail is GONE for good — the tab now carries exactly
    // ONE canvas (the sticky center pane), not a second preview nested in
    // the Advanced disclosure.
    expect(html).not.toContain('id="lg-theme-minipreview"');
    expect(html).toContain("data-lg-themes-tab");
    expect(html).toContain('id="lg-theme-canvas-pane"');
    // the hex input sits INSIDE the Advanced details element
    const advanced = html.slice(html.indexOf('id="lg-theme-advanced"'));
    expect(advanced.slice(0, advanced.indexOf("</details>"))).toContain('id="lg-theme-hex-value"');
  });
});

// ===========================================================================
// §4.5 variant overrides + Rules surface + blob/hex/ES5 lints
// ===========================================================================

describeDb("Quote Builder frame studio — overrides, Rules mount, lint legs", () => {
  it("control arm: no override switches; forked arm: 'Same as funnel / Override for this variant' per region group + A/B tab per-arm listing", async () => {
    const h = await studioHarness();
    // control variant page (default) → no SSR'd switches (the ="…" attribute
    // form is SSR-only; the island script references the bare selector name)
    expect(h.html).not.toContain('data-override-switch="');
    expect(h.html).not.toContain('data-override-group="');
    expect(h.html).toContain("data-arm-overrides");
    expect(h.html).toContain("Same layout as funnel (no overrides)");

    // fork → non-control arm with stored overrides. Rework M1 (§4.3-10):
    // forkVariantHandler now unconditionally refuses a 2nd active variant —
    // archiving the source first is the minimal way to still exercise the
    // real fork endpoint (this test's point is the FORKED page's rendering,
    // not fork's own guard).
    h.sdb.prepare("UPDATE leadgen_funnel_variants SET status = 'archived' WHERE public_id = ?").run(h.variantId);
    const fork = await admin.request(`${API}/variants/${h.variantId}/fork`, { method: "POST" }, h.env);
    expect(fork.status, await fork.clone().text()).toBe(201);
    const forked = (await fork.json()) as { public_id: string };
    const put = await admin.request(
      `${API}/variants/${forked.public_id}`,
      jsonInit("PUT", { frame_overrides_json: { progress: { style: "dots" } } }),
      h.env,
    );
    expect(put.status, await put.clone().text()).toBe(200);
    const html2 = await (
      await admin.request(`/admin/leadgen/quotes/${h.quotePublicId}/edit?variant=${forked.public_id}`, {}, h.env)
    ).text();
    // LEADGEN-REWORK-03 P3b RETIREMENT (§8.2/§10 + P4 sequencing, same
    // disposition as the §4.4 region-inspectors describe block above): the
    // PROGRESS region's override switch (renderOverrideSwitch("progress",…),
    // called from the now-deleted renderProgressInspector) has no current
    // admin surface. The GENERIC "Same as funnel (default)"/"Override for
    // this variant" copy and the switch mechanism itself are UNCHANGED and
    // still verified below via the THEME group (themes.ts still calls
    // renderOverrideSwitch("theme", …), untouched by this rebuild).
    expect(html2).not.toContain('data-override-switch="progress"');
    // theme override switch in the theme editor still renders (untouched)
    expect(html2).toContain('data-override-switch="theme"');
    const themeSwitch = html2.slice(html2.indexOf('data-override-switch="theme"')).split("</label>", 2);
    expect(themeSwitch[0]).toContain("Same as funnel");
    expect(themeSwitch[1]).toContain("Override");
    // the canvas override badge shell is gone with the canvas (§8.2/§10)
    expect(html2).not.toContain('id="lg-override-badge"');
    // A/B tab's overridden-group label (ab.ts overriddenGroupLabels) reads
    // frame_overrides_json DIRECTLY — set via the API PUT above, independent
    // of any funnel-tab UI — so the ORIGINAL, stronger assertion still holds
    // unchanged: ab.ts is untouched by this rebuild.
    expect(html2).toMatch(/data-arm-overrides="[^"]+">Funnel-layout overrides: Progress</);
  });

  // LEADGEN-REWORK-03 M3/§13-D5 RETIREMENT: the LEGACY persistent B3
  // condition-cluster builder mount (id="lg-rules-builder-root", a
  // PERSISTENT always-in-DOM root the OLD renderRulesPanel embedded via
  // renderRulesBuilderPanel) is gone — the §8.2 RIGHT rail's NEW rule modal
  // (S3b.2, ui-rules-builder.ts renderQuoteRulesRail) mounts window.
  // lgRulesBuilder DYNAMICALLY, scoped per-rule, only while its modal is
  // open (no persistent root at all). RULES_BUILDER_SCRIPT (the
  // window.lgRulesBuilder library itself) is STILL bundled — it is a
  // documented REQUIRED dependency of the new rail's modal, per
  // renderQuoteRulesRail's own doc comment. Replacement coverage:
  // test/leadgen-rework-rules-ui.test.ts (S3b.2's own SSR/ES5 proofs) +
  // test-ui/leadgen-rework-p3b-rules.gesture.spec.ts.
  it("the OLD persistent B3 rules-builder mount is gone (M3/§13-D5: the §8.2 rail mounts it dynamically instead)", async () => {
    const { html } = await harness();
    expect(html).not.toContain('id="lg-rules-builder-root"');
    expect(html).not.toContain('data-target-input="lg-rule-conditions"');
    expect(html).toContain('id="lg-qr-rail"');
  });

  it("JSON data blobs are `<`-escaped (quote data + the §8.2 rail's data)", async () => {
    const h = await studioHarness();
    // hostile name flows into the quote blob
    const hostile = await admin.request(
      `${API}/quotes`,
      jsonInit("POST", { quote_name: "</script><img src=x>", activity: "quote_funnel", verticals: ["life"] }),
      h.env,
    );
    expect(hostile.status).toBe(201);
    const hq = (await hostile.json()) as QuoteDetail;
    const html = await (await admin.request(`/admin/leadgen/quotes/${hq.public_id}/edit`, {}, h.env)).text();
    // P3b RETIREMENT: id="lg-rules-builder-data" was the OLD persistent B3
    // mount's own blob (gone with it, see the test above); id="lg-qr-data"
    // is the §8.2 rail's own JSON blob (renderQuoteRulesRail) — the SAME
    // `<`-escaping guarantee, proven against its real replacement.
    for (const blobId of ["lg-quote-data", "lg-qr-data"]) {
      const at = html.indexOf(`id="${blobId}"`);
      expect(at, `${blobId} present`).toBeGreaterThan(-1);
      const body = html.slice(html.indexOf(">", at) + 1, html.indexOf("</script>", at));
      expect(body, `${blobId} < escaped`).not.toContain("<");
      expect(JSON.parse(body), `${blobId} parses`).toBeTruthy();
    }
  });

  it("no hex color TEXT outside Advanced-marked containers in normal-mode SSR (09 §9.6 first leg)", async () => {
    const { html } = await harness();
    // strip non-normal surfaces: scripts (incl. JSON blobs), styles, and
    // Advanced-marked <details class="lg-advanced"> containers; then strip
    // all remaining tags and scan the visible TEXT for hex literals.
    const withoutScripts = html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<details class="lg-advanced"[\s\S]*?<\/details>/gi, " ");
    const text = withoutScripts.replace(/<[^>]*>/g, " ");
    // (?<!&) — numeric character references (&#8212; …) are not hex colors
    expect(text).not.toMatch(/(?<!&)#[0-9a-fA-F]{3,8}\b/);
  });
});

// ===========================================================================
// DEV-60 Phase C polish — media pickers · icon dropdown · inline rename ·
// drag handles · §9.3 harmonies + preset-backed mini preview
// ===========================================================================

describeDb("Quote Builder studio — DEV-60 Phase C polish", () => {
  // LEADGEN-REWORK-03 P3b RETIREMENT + CORRECTION (§8.2/§10 + P4 sequencing,
  // same disposition as the §4.4 region-inspectors describe block):
  // The manual-logo picker now lives in the Templates tab's Logo box.
  // background.image_media_id is NOT checked here — it IS present, via the
  // Templates tab (see the "Background: … FULLY landed" test above).
  // The bare data-list-field="media_id" attribute is ALSO NOT checked here:
  // it is a GENERIC marker mediaFieldMarkup emits for EVERY media-kind list
  // field, and templates.ts's OWN "Brand logos"/"Images" boxes use the
  // IDENTICAL attribute for an unrelated feature (verified via grep) — so a
  // bare substring check can't isolate "the trust-strip's copy" from "some
  // other box's copy" one way or the other; asserting either presence or
  // absence here would be a false claim. The shared media-picker MECHANISM
  // itself (the modal, data-media-choose/-thumb/-clear affordance shell) is
  // UNTOUCHED and still SSRs once — proven by the very next test ("the
  // shared Media-library chooser SSRs once…", unaffected, still passing).
  it("the header logo uses the shared Media library picker", async () => {
    const { html } = await harness();
    // contract theme-header#A1, L8b-12
    expect(html).toContain('<input type="hidden" data-frame-key="header.logo_media_id"');
  });

  it("(a) the shared Media-library chooser SSRs once; the island reuses the EXISTING media endpoints (list + upload) — no new API surface", async () => {
    const { html } = await harness();
    expect((html.match(/id="lg-media-picker"/g) ?? []).length).toBe(1);
    expect(html).toContain('id="lg-media-picker-grid"');
    expect(html).toContain('id="lg-media-upload-file"');
    expect(html).toContain('id="lg-media-upload-btn"');
    expect(html).toContain('id="lg-media-picker-close"');
    const script = extractScripts(html).join("\n");
    expect(script).toContain("'/api/admin/media'");
    expect(script).toContain("'/api/admin/media/upload'");
  });

  // LEADGEN-REWORK-03 P3b RETIREMENT (§8.2/§10 + P4 sequencing): the
  // benefit-bar icon dropdown lived INSIDE the now-deleted Benefit-bar region
  // inspector (see the §4.4 describe-block citation above). BENEFIT_BAR_ICONS
  // itself (the curated closed vocabulary) is UNCHANGED and still exported.
  it("offers the curated benefit icons in the Templates tab", async () => {
    const { html } = await harness();
    // contract theme-frame#N7, L8b-12
    expect(html).toMatch(/<select class="form-select" data-list-field="icon"/);
    expect(BENEFIT_BAR_ICONS.length).toBeGreaterThan(0);
  });

  it("(b) quote-name inline edit: pencil affordance beside the title + editor controls; the island saves via the real rename PATCH", async () => {
    const { html } = await harness();
    expect(html).toMatch(/<h2 class="lg-editor-title" id="lg-quote-title">Studio Quote<\/h2>/);
    expect(html).toContain('id="lg-quote-rename"');
    // contract C28, L10-02
    expect(html).toContain('aria-label="Rename this funnel"');
    expect(html).toContain('id="lg-quote-rename-input"');
    expect(html).toContain('id="lg-quote-rename-save"');
    expect(html).toContain('id="lg-quote-rename-cancel"');
    const script = extractScripts(html).join("\n");
    expect(script).toContain("method: 'PATCH'");
    expect(script).toContain("quote_name: name");
  });

  // LEADGEN-REWORK-03 P3b RETIREMENT (§8.2/§9 DELIBERATE mechanism change,
  // not a gap): the OLD structure panel's per-row native-HTML5-DnD drag
  // handles (draggable="true" + dragstart/dragover/drop/dragend) are GONE
  // along with the structure panel itself — replaced by the board's in-house
  // MOUSE-EVENT drag engine (§9: "in-house engine over SortableJS", the SAME
  // U13/studio pointer-drag pattern this rebuild reuses, NOT native HTML5
  // DnD). The board's chip/page menus (data-menu-action="chip-up"/"chip-
  // down"/"page-up"/"page-down") are the keyboard-accessible a11y path,
  // proven by test/leadgen-rework-board.test.ts ("menus present…") + the
  // gesture spec's real mouse-drag journeys.
  it("the OLD native-HTML5-DnD drag handles are gone (§8.2/§9: replaced by the in-house mouse engine, not native DnD)", async () => {
    const { html } = await harness();
    // NOTE: bare "data-move-up"/"data-move-down" substrings are NOT checked
    // here — the shared island still carries dead
    // el.hasAttribute('data-move-up') JS references (P5 orphan-scan territory,
    // unreachable since the rendering that created those attributes is
    // gone), which would false-positive a bare substring check. The rendered
    // TAG form (renderSectionRow's own markup) is fully deleted, so there is
    // no rendered form left to search for either way.
    expect(html).not.toContain('data-drag-handle draggable="true"');
    expect(html).toContain('data-menu-action="chip-up"');
    expect(html).toContain('data-menu-action="chip-down"');
  });

  it("(d) §9.3 harmonies: every role edit offers base/wash/darker/lighter steps as LABELS (chips painted client-side; base writes the ROLE alias, derived steps route through the Advanced hex path)", async () => {
    const { html } = await harness();
    const roleCount = 14;
    expect((html.match(/data-harmony-row="/g) ?? []).length).toBe(roleCount);
    for (const step of ["base", "wash", "darker", "lighter"]) {
      expect((html.match(new RegExp(`data-harmony-step="${step}"`, "g")) ?? []).length, `step ${step}`).toBe(roleCount);
    }
    expect(html).toContain(">Base</button>");
    expect(html).toContain("Soft wash</button>");
    expect(html).toContain("Darker</button>");
    expect(html).toContain("Lighter</button>");
    // the island derives from the BASE design's tokens (SSR blob carries them)
    const blobAt = html.indexOf('id="lg-quote-data"');
    const blob = JSON.parse(html.slice(html.indexOf(">", blobAt) + 1, html.indexOf("</script>", blobAt))) as {
      base_tokens?: Record<string, string>;
    };
    expect(Object.keys(blob.base_tokens ?? {}).length).toBe(roleCount);
    const script = extractScripts(html).join("\n");
    expect(script).toContain("applyPaletteValue(role, role)"); // base = the role-VALUE alias
    expect(script).toContain("applyAdvancedHex()"); // derived = the Advanced custom-color path
  });

  it("(d) R2 P2 S2b rebuilt this away: the iframe-mini-preview mechanism is GONE — the themes tab carries ONE canvas (the sticky center pane); hand-rolled spans stay gone too", async () => {
    const { html } = await harness();
    // the OLD mini-preview mount/iframe/mode attribute never render now —
    // superseded by the tab's own single sticky canvas (renderThemeCanvasPane).
    expect(html).not.toContain('id="lg-theme-minipreview"');
    expect(html).not.toContain('id="lg-theme-minipreview-frame"');
    expect(html).not.toContain('data-mini-preview-mode="frame"');
    expect(html).toContain("data-lg-themes-tab");
    expect(html).toContain('id="lg-theme-canvas-pane"');
    expect(html).toContain('id="lg-theme-canvas-frame"');
    expect(html).not.toContain("data-mini-button");
    expect(html).not.toContain("data-mini-card");
    expect(html).not.toContain("data-mini-input");
    expect(html).not.toContain("data-mini-progress");
  });
});

// ===========================================================================
// ES5-only inline scripts (token scan + node --check) — the studio island
// ===========================================================================

const SCRIPT_RE = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;

function extractScripts(html: string): string[] {
  const blocks: string[] = [];
  for (const match of html.matchAll(SCRIPT_RE)) {
    if ((match[0] ?? "").includes('type="application/json"')) continue; // data blob, not a script
    blocks.push(match[1] ?? "");
  }
  return blocks;
}

const scratchDir = mkdtempSync(join(tmpdir(), "leadgen-quote-builder-parse-"));
let fileSeq = 0;

function parseError(label: string, source: string): string | null {
  const file = join(scratchDir, `${++fileSeq}-${label.replace(/[^\w-]/g, "_")}.js`);
  writeFileSync(file, source, "utf-8");
  try {
    execFileSync(process.execPath, ["--check", file], { stdio: "pipe" });
    return null;
  } catch (err) {
    const stderr = (err as { stderr?: Buffer }).stderr?.toString() ?? String(err);
    return `${label}: ${stderr.split("\n").slice(0, 5).join("\n")}`;
  }
}

describeDb("Quote Builder studio — ES5-only inline scripts", () => {
  it("every inline <script> is ES5 (no arrow/const/let/async/await/backtick) and parses standalone", async () => {
    const { html } = await harness();
    const scripts = extractScripts(html);
    expect(scripts.length, "studio page must ship inline scripts").toBeGreaterThan(0);
    const errors: string[] = [];
    scripts.forEach((script, i) => {
      expect(script, `script ${i + 1} arrow`).not.toMatch(/=>/);
      expect(script, `script ${i + 1} const`).not.toMatch(/\bconst\b/);
      expect(script, `script ${i + 1} let`).not.toMatch(/\blet\b/);
      expect(script, `script ${i + 1} async`).not.toMatch(/\basync\b/);
      expect(script, `script ${i + 1} await`).not.toMatch(/\bawait\b/);
      expect(script, `script ${i + 1} backtick`).not.toContain("`");
      const err = parseError(`studio-script${i + 1}`, script);
      if (err) errors.push(err);
    });
    expect(errors, errors.join("\n\n")).toEqual([]);
  });
});

// ===========================================================================
// GET /funnels/:id/frame?switch_to=<id> — the read-only C5 switch leg
// ===========================================================================

describeDb("GET /funnels/:id/frame?switch_to (04 §4.3, C5)", () => {
  it("returns {merged, confirmations} for a content-rich stored config and persists NOTHING", async () => {
    const h = await studioHarness();
    // store a frame with content the switch classes act on
    const stored = {
      version: 1,
      template: "centered",
      header: { tagline: "Trusted", logo_align: "left" },
      trust_strip: {
        enabled: true,
        logos: [
          { media_id: "logos/a.png", alt: "A" },
          { media_id: "logos/b.png", alt: "B" },
        ],
      },
    };
    const putRes = await admin.request(
      `${API}/funnels/${h.funnelPublicId}/frame`,
      jsonInit("PUT", { frame_config_json: stored }),
      h.env,
    );
    expect(putRes.status, await putRes.clone().text()).toBe(200);

    const res = await admin.request(`${API}/funnels/${h.funnelPublicId}/frame?switch_to=minimal`, {}, h.env);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { merged: Record<string, unknown>; confirmations: string[] };
    // merged: operator content preserved, layout dropped, target template set
    expect(body.merged["template"]).toBe("minimal");
    expect((body.merged["header"] as Record<string, unknown>)["tagline"]).toBe("Trusted");
    expect((body.merged["header"] as Record<string, unknown>)["logo_align"]).toBeUndefined();
    // trust strip unsupported on minimal → enabled dropped, logos kept inert
    const trust = body.merged["trust_strip"] as Record<string, unknown>;
    expect(trust["enabled"]).toBeUndefined();
    expect((trust["logos"] as unknown[]).length).toBe(2);
    // confirmations name what stops rendering (§4.3 a-class line)
    expect(body.confirmations.join(" ")).toContain("Trust strip isn't part of 'minimal'");
    expect(body.confirmations.join(" ")).toContain("logos are kept but won't show");

    // READ-ONLY: the stored column is untouched
    const after = await admin.request(`${API}/funnels/${h.funnelPublicId}/frame`, {}, h.env);
    const afterBody = (await after.json()) as { frame_config: Record<string, unknown> };
    expect(afterBody.frame_config["template"]).toBe("centered");
    expect((afterBody.frame_config["trust_strip"] as Record<string, unknown>)["enabled"]).toBe(true);
  });

  it("unknown switch_to falls back to 'centered' with an explanatory confirmation; empty switch_to takes the normal GET", async () => {
    const h = await studioHarness();
    const res = await admin.request(`${API}/funnels/${h.funnelPublicId}/frame?switch_to=nope`, {}, h.env);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { merged: Record<string, unknown>; confirmations: string[] };
    expect(body.merged["template"]).toBe("centered");
    expect(body.confirmations.join(" ")).toContain("isn't available any more");

    const plain = await admin.request(`${API}/funnels/${h.funnelPublicId}/frame?switch_to=`, {}, h.env);
    const plainBody = (await plain.json()) as Record<string, unknown>;
    expect(plainBody["effective_frame"]).toBeDefined();
    expect(plainBody["merged"]).toBeUndefined();
  });
});

// ===========================================================================
// 14 §14.2 (C2 LIVE, Phase D) — the Activation tab surfaces problems[] grouped
// by scope with severity chips + fix_url deep links; blocked ⇔ the activation
// PUT would 409 (blocks OR any error-severity problem). SSR legs here; the
// EXECUTED island legs (activation 409 → grouped re-render) live in
// leadgen-quote-builder-seam.test.ts.
// ===========================================================================

describeDb("Activation tab problems[] surfacing (14 §14.2, C2 LIVE)", () => {
  // A section carrying a frame-scope node (StepIndicator) — the C2 offender.
  function seedChromeSection(sdb: SqliteDb, name: string): { id: number; public_id: string } {
    const publicId = mintPublicId("section");
    const content = JSON.stringify({
      components: [
        { type: "StepIndicator", question_id: "si1", props: { steps: 3, current: 1 } },
        { type: "QuestionHeadline", question_id: "h1", props: { text: "Where?" } },
        { type: "TwoButtonYesNo", question_id: "q1", question_key: "k", internal_field: "f1", answer_type: "boolean" },
      ],
    });
    sdb
      .prepare("INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json, continue_mode, status) VALUES (?, ?, 'quote_funnel', 'life', ?, ?, 'button', 'active')")
      .run(publicId, name, "Headline", content);
    const row = sdb.prepare("SELECT id FROM leadgen_sections WHERE public_id = ?").get(publicId) as { id: number };
    return { id: row.id, public_id: publicId };
  }

  async function chromeHarness(compatOn: boolean): Promise<{ html: string; chromePublicId: string }> {
    const sdb = createLeadgenDb(DatabaseSync as DatabaseSyncCtor);
    const env = buildEnv(d1FromSqlite(sdb));
    const create = await admin.request(
      `${API}/quotes`,
      jsonInit("POST", { quote_name: "Chrome Quote", activity: "quote_funnel", verticals: ["life"] }),
      env,
    );
    expect(create.status, `create quote: ${await create.clone().text()}`).toBe(201);
    const q = (await create.json()) as QuoteDetail;
    const variantId = q.funnels[0]!.variants[0]!.public_id;
    const funnelPublicId = q.funnels[0]!.public_id;
    const chrome = seedChromeSection(sdb, "Chrome slide");
    const put = await admin.request(
      `${API}/variants/${variantId}`,
      jsonInit("PUT", { sections: [{ section_id: chrome.id }] }),
      env,
    );
    expect(put.status, `seed variant: ${await put.clone().text()}`).toBe(200);
    seedSharedPageSection(sdb, q.id);
    // Configure the frame through the REAL PUT (compat defaults OFF).
    const frame = await admin.request(
      `${API}/funnels/${funnelPublicId}/frame`,
      jsonInit("PUT", {
        frame_config_json: compatOn
          ? { version: 1, template: "centered", compat: { allow_section_chrome: true } }
          : { version: 1, template: "centered" },
      }),
      env,
    );
    expect(frame.status, `frame put: ${await frame.clone().text()}`).toBe(200);
    const page = await admin.request(`/admin/leadgen/quotes/${q.public_id}/edit`, {}, env);
    expect(page.status).toBe(200);
    return { html: await page.text(), chromePublicId: chrome.public_id };
  }

  // T272 serves the verdict and preflight data, then mounts the shared Check
  // list. Exercise its shipped renderer against that very same reply.
  function mountedCheck(html: string, id: string, severity: "error" | "warning") {
    const document = miniDocument(html);
    const panel = document.querySelector("#lg-preflight-panel[data-check-list]")!;
    const byId = (id: string) => document.getElementById(id);
    const data = JSON.parse(byId("lg-quote-data")!.textContent);
    const path = `section.${id}.content`;
    expect(data.preflight.problems).toContainEqual(expect.objectContaining({ scope: "section", path, severity }));
    const overlap = html.match(/var OVERLAP_PATH = [^;]+;\s*function overlapFixTarget\(path\) \{[\s\S]*?\n  \}/)![0];
    expect(html).toContain(launchCheckScript);
    runInNewContext(overlap + launchCheckScript + "\ndrawLaunchCheck(panel, preflight);", {
      document, window: { addEventListener() {} }, panel, preflight: data.preflight, byId,
      quotePublicId: byId("lg-quote-editor")!.getAttribute("data-quote-public-id"),
      clearChildren(el: typeof panel) { while (el.firstChild) el.removeChild(el.firstChild); },
    });
    const rows = panel.querySelector('[data-check-rows][aria-label="Findings"]')!;
    const row = rows.querySelector(`[data-problem-path="${path}"]`)!;
    expect(row.getAttribute("data-problem-severity")).toBe(severity);
    expect(row.getAttribute("data-level")).toBe(severity === "error" ? "block" : "warning");
    expect(row.querySelector("[data-check-icon]")!.getAttribute("aria-label")).toBe(severity === "error" ? "Error" : "Warning");
    const fix = row.querySelector("a[data-check-fix]")!;
    expect(fix.textContent).toBe("Fix ›");
    expect(fix.getAttribute("href")).toBe(`/admin/leadgen/sections/${id}/edit`);
    return { panel, rows, words: row.querySelector("[data-check-said]")!.textContent };
  }

  it("compat OFF: Check blocks on section chrome and links to the section", async () => {
    const { html, chromePublicId } = await chromeHarness(false);
    expect(html).toContain('data-preflight-state="blocked"');
    const { panel, rows, words } = mountedCheck(html, chromePublicId, "error");
    expect(panel.getAttribute("data-preflight-state")).toBe("blocked");
    expect(rows.querySelector('[data-check-key="passed"]')).toBeNull();
    expect(words).toContain("contains funnel-layout elements");
    expect(words).toContain("render twice");
    expect(words).toContain("[Move to funnel layout] in the Section Builder");
    expect(html).toMatch(/data-publish-verdict="blocked"[^>]*>Blocked \(\d+ errors?\)/);
  });

  it("compat ON: Check passes with a warning for the same section and Ready shows the count", async () => {
    const { html, chromePublicId } = await chromeHarness(true);
    expect(html).toContain('data-preflight-state="pass"');
    const { panel, rows, words } = mountedCheck(html, chromePublicId, "warning");
    expect(panel.getAttribute("data-preflight-state")).toBe("pass");
    expect(rows.querySelector('[data-check-key="passed"]')).not.toBeNull();
    expect(words).toContain("Legacy override is ON");
    expect(panel.querySelector('[data-problem-severity="error"]')).toBeNull();
    expect(html.replace(/<script\b[\s\S]*?<\/script>/g, "")).not.toContain('data-problem-severity="error"');
    expect(html).toMatch(/data-publish-verdict="ok"[^>]*>Ready \(\d+ warnings?\)/);
  });

  it("clean quote: no problems wrap at all — the v2.4 pass panel is byte-unchanged", async () => {
    const { html } = await harness(); // the clean cached harness
    expect(html).toContain('data-preflight-state="pass"');
    expect(html).not.toContain('id="lg-preflight-problems"');
  });
});

// ===========================================================================
// DEV-66 routing (Phase D) — the Quote-Builder canvas mobile toggle drives a
// REAL iframe: SSR ships the canvas as <iframe id="lg-preview-iframe"> (srcdoc
// island contract) + both viewport buttons; the EXECUTED 375px-width +
// media-query legs live in leadgen-quote-builder-seam.test.ts.
// ===========================================================================

// LEADGEN-REWORK-03 P3b RETIREMENT (§8.2/§10): "canvas + ALL controllers
// (Template/Theme/Desktop/Mobile/Current-slide/Step-through)" is the
// contract's own verbatim removal text — the entire DEV-66 mobile-canvas
// mechanism (the srcdoc iframe + its 1280/375 viewport toggle) is gone with
// it. The board's OWN 1280/375 responsive proof is a DIFFERENT mechanism
// (the admin page itself, not a canvas iframe) — pinned by
// test-ui/leadgen-rework-p3b-board.gesture.spec.ts's "board renders library /
// board / rules-mount + responsive screenshots (1280 & 375)" test (both
// widths, no page-body horizontal scroll).
describeDb("Quote Builder canvas mobile = real 375 iframe [RETIRED: §8.2/§10, canvas removed]", () => {
  it("the OLD canvas iframe + viewport toggle are gone (§8.2/§10)", async () => {
    const { html } = await harness();
    expect(html).not.toMatch(/<iframe id="lg-preview-iframe"/);
    expect(html).not.toContain('data-viewport-btn="mobile"');
  });
});

// ===========================================================================
// P8-6 N8 — the confirmation that SURVIVES window.location.reload()
// ===========================================================================
//
// Six controls on this page finish by reloading the page. Painting a message
// and then reloading throws the message away, so each one PARKS its outcome in
// sessionStorage (flashAfterReload) and the island's LAST boot statement
// (drainFlash) paints it into #lg-quote-ok / #lg-quote-error on the page that
// comes back. The three properties that make that a mechanism rather than a
// hope, and which nothing else in the suite exercised:
//
//   (1) the parked marker SURVIVES the reload and paints on the NEXT boot
//       (the message is NOT painted on the outgoing page);
//   (2) it is ONE-SHOT — a plain refresh after that paints nothing;
//   (3) a non-2xx response does NOT reload, parks nothing, paints the server's
//       own reason, and RE-ENABLES the control that was disabled on click.
//
// The rig below runs the REAL served QUOTE_EDITOR_SCRIPT in a VM against a
// minimal fake DOM. A "reload" = a fresh document + fresh window booting the
// same script against the SAME sessionStorage backing store, which is exactly
// what the browser does. The interactive gestures themselves live in the
// Playwright specs; what is pinned here is the storage-crossing state machine,
// which no browser test can observe across a real navigation without this
// same marker.

type Listener = (ev: unknown) => void;

interface FakeEl {
  id: string;
  tagName: string;
  hidden: boolean;
  disabled: boolean;
  checked: boolean;
  value: string;
  textContent: string;
  parentNode: FakeEl | null;
  attrs: Map<string, string>;
  listeners: Map<string, Listener[]>;
  children: FakeEl[];
  style: Record<string, string>;
  getAttribute(k: string): string | null;
  setAttribute(k: string, v: string): void;
  hasAttribute(k: string): boolean;
  removeAttribute(k: string): void;
  addEventListener(t: string, fn: Listener): void;
  removeEventListener(t: string, fn: Listener): void;
  appendChild(c: FakeEl): FakeEl;
  removeChild(c: FakeEl): FakeEl;
  querySelector(sel: string): FakeEl | null;
  querySelectorAll(sel: string): FakeEl[];
  fire(type: string, ev?: Record<string, unknown>): void;
}

function el(tag: string, id?: string): FakeEl {
  const attrs = new Map<string, string>();
  const listeners = new Map<string, Listener[]>();
  const children: FakeEl[] = [];
  const node: FakeEl = {
    id: id ?? "",
    tagName: tag.toUpperCase(),
    hidden: false,
    disabled: false,
    checked: false,
    value: "",
    textContent: "",
    parentNode: null,
    attrs,
    listeners,
    children,
    style: {},
    getAttribute: (k) => (attrs.has(k) ? attrs.get(k)! : null),
    setAttribute: (k, v) => void attrs.set(k, String(v)),
    hasAttribute: (k) => attrs.has(k),
    removeAttribute: (k) => void attrs.delete(k),
    addEventListener: (t, fn) => void listeners.set(t, [...(listeners.get(t) ?? []), fn]),
    removeEventListener: (t, fn) => void listeners.set(t, (listeners.get(t) ?? []).filter((f) => f !== fn)),
    appendChild(c) {
      c.parentNode = node;
      children.push(c);
      return c;
    },
    removeChild(c) {
      const i = children.indexOf(c);
      if (i !== -1) children.splice(i, 1);
      return c;
    },
    querySelector(sel) {
      const attr = sel.replace(/^\[|\]$/g, "");
      for (const c of children) if (c.attrs.has(attr)) return c;
      return null;
    },
    querySelectorAll() {
      return [];
    },
    fire(type, ev) {
      for (const fn of listeners.get(type) ?? []) fn({ target: node, preventDefault() {}, stopPropagation() {}, ...ev });
    },
  };
  return node;
}

interface FetchCall {
  url: string;
  method: string;
}
interface FakeResponse {
  ok: boolean;
  status: number;
  body: unknown;
  reject?: boolean;
}

// One page load of the REAL island: fresh DOM + fresh window, the storage
// object handed in (so a "reload" reuses it, exactly like the browser tab).
interface Boot {
  ok: FakeEl;
  err: FakeEl;
  createBtn: FakeEl;
  presetBtn: FakeEl;
  activationList: FakeEl;
  siteRow: FakeEl;
  deactivateBtn: FakeEl;
  answer: (yes: boolean) => Promise<string[]>;
  reloads: () => number;
  hrefs: () => string[];
  calls: () => FetchCall[];
  reply: (r: FakeResponse) => void;
  docClick: (target: FakeEl) => void;
  flush: () => Promise<void>;
}

// P8-6 Q6: `siteName` models activation.ts's REAL row shape — every real row
// renders a `<label class="lg-check">…SITE NAME</label>` beside the checkbox
// (renderActivationPanel, quotes-tabs/activation.ts) — so the default fixture
// carries one. Pass `siteName: null` to build the (defensive-only, never
// real) labelless row the id-fallback test needs.
function bootQuoteEditor(store: Record<string, string>, opts?: { siteName?: string | null }): Boot {
  const root = el("div", "lg-quote-editor");
  root.setAttribute("data-quote-public-id", "lgq_flash");
  root.setAttribute("data-funnel-public-id", "lgf_flash");
  root.setAttribute("data-variant-public-id", "lgv_flash");
  const ok = el("div", "lg-quote-ok");
  ok.hidden = true;
  const err = el("div", "lg-quote-error");
  err.hidden = true;
  const createBtn = el("button", "lg-create-experiment");
  const presetBtn = el("button", "lg-theme-preset-apply");
  const presetSel = el("select", "lg-theme-preset-select");
  presetSel.value = "thm_sunrise";
  const activationList = el("div", "lg-activation-list");
  const siteRow = el("div");
  siteRow.setAttribute("data-site-id", "site-1");
  // The real name-bearing label (activation.ts: `<label class="lg-check">`,
  // rendered BEFORE the row's action buttons) — the fake DOM's querySelector
  // matches a selector string against a child's OWN attribute keys (see
  // el()'s querySelector above), so ".lg-check" is set as a literal attribute
  // name, mirroring how "[data-site-enabled]"/"[data-site-slug]" are matched
  // elsewhere in this same rig.
  const siteName = opts && "siteName" in opts ? opts.siteName : "Site One";
  if (siteName !== null && siteName !== undefined) {
    const nameLabel = el("label");
    nameLabel.setAttribute(".lg-check", "");
    nameLabel.textContent = siteName;
    siteRow.appendChild(nameLabel);
  }
  const deactivateBtn = el("button");
  deactivateBtn.setAttribute("data-deactivate", "");
  siteRow.appendChild(deactivateBtn);
  activationList.appendChild(siteRow);

  const registry: Record<string, FakeEl> = {
    "lg-quote-editor": root,
    "lg-quote-ok": ok,
    "lg-quote-error": err,
    "lg-create-experiment": createBtn,
    "lg-theme-preset-apply": presetBtn,
    "lg-theme-preset-select": presetSel,
    "lg-activation-list": activationList,
  };

  const docListeners = new Map<string, Listener[]>();
  const calls: FetchCall[] = [];
  const hrefs: string[] = [];
  let reloads = 0;
  let next: FakeResponse = { ok: true, status: 200, body: {} };

  const doc = {
    readyState: "complete",
    getElementById: (id: string): FakeEl | null => registry[id] ?? null,
    querySelector: (): null => null,
    querySelectorAll: (): FakeEl[] => [],
    createElement: (tag: string): FakeEl => el(tag),
    createTextNode: (t: string): FakeEl => {
      const n = el("#text");
      n.textContent = String(t);
      return n;
    },
    addEventListener: (t: string, fn: Listener): void => void docListeners.set(t, [...(docListeners.get(t) ?? []), fn]),
    removeEventListener: (): void => {},
    dispatchEvent: (): boolean => true,
  };
  const asked = dialogs(doc);

  const win = {
    sessionStorage: {
      getItem: (k: string): string | null => (Object.prototype.hasOwnProperty.call(store, k) ? store[k]! : null),
      setItem: (k: string, v: string): void => void (store[k] = String(v)),
      removeItem: (k: string): void => void delete store[k],
    },
    localStorage: { getItem: (): null => null, setItem: (): void => {}, removeItem: (): void => {} },
    location: {
      get href(): string {
        return "/admin/leadgen/quotes/lgq_flash/edit";
      },
      set href(v: string) {
        hrefs.push(v);
      },
      search: "",
      pathname: "/admin/leadgen/quotes/lgq_flash/edit",
      reload: (): void => void (reloads += 1),
    },
    history: { replaceState: (): void => {} },
    addEventListener: (): void => {},
    removeEventListener: (): void => {},
    dispatchEvent: (): boolean => true,
  };

  const fetchStub = (url: string, init?: { method?: string }): Promise<unknown> => {
    calls.push({ url: String(url), method: init?.method ?? "GET" });
    const r = next;
    if (r.reject === true) return Promise.reject(new Error("Failed to fetch"));
    return Promise.resolve({
      ok: r.ok,
      status: r.status,
      json: (): Promise<unknown> =>
        r.body === undefined ? Promise.reject(new Error("not json")) : Promise.resolve(r.body),
      text: (): Promise<string> => Promise.resolve(JSON.stringify(r.body ?? null)),
    });
  };

  const sandbox: Record<string, unknown> = {
    window: win,
    document: doc,
    fetch: fetchStub,
    console: { log() {}, warn() {}, error() {} },
    FormData: class {
      append(): void {}
    },
    CustomEvent: class {
      type: string;
      detail: unknown;
      constructor(type: string, init?: { detail?: unknown }) {
        this.type = type;
        this.detail = init?.detail;
      }
    },
  };
  sandbox["globalThis"] = sandbox;
  // PARSES then RUNS the REAL served island — a boot throw fails the test.
  runInNewContext(QUOTE_EDITOR_SCRIPT, sandbox);

  return {
    ok,
    err,
    createBtn,
    presetBtn,
    activationList,
    siteRow,
    deactivateBtn,
    answer: asked.answer,
    reloads: () => reloads,
    hrefs: () => hrefs,
    calls: () => calls,
    reply: (r) => void (next = r),
    docClick: (target) => {
      for (const fn of docListeners.get("click") ?? []) fn({ target, preventDefault() {}, stopPropagation() {} });
    },
    // drain the promise chains the handlers build (no timers are involved)
    flush: async () => {
      for (let i = 0; i < 12; i += 1) await Promise.resolve();
    },
  };
}

const FLASH_KEY = "lg-quote-flash";
const CREATED_MSG = "A/B test created. It is not running yet - press Start A/B test.";

describeDb("P8-6 N8 — the create-confirmation survives the reload, once", () => {
  // The rig above addresses three ids. They are the SERVED page's own — pinned
  // here so a rename in ui-quotes.ts cannot leave the rig passing against a
  // dialect nothing renders (drainFlash would then paint into nothing).
  it("the rig's slots are the real editor page's slots", async () => {
    const { html } = await harness();
    expect(html).toContain('id="lg-quote-editor"');
    expect(html).toContain('id="lg-quote-ok"');
    expect(html).toContain('id="lg-quote-error"');
    // …and drainFlash only ever writes into those two slot ids
    expect(QUOTE_EDITOR_SCRIPT).toContain(
      "if (slot !== 'lg-quote-ok' && slot !== 'lg-quote-error') { return; }",
    );
  });

  it("SUCCESS: the outcome is PARKED (not painted here), the page reloads, and the NEXT boot paints it", async () => {
    const store: Record<string, string> = {};
    const b1 = bootQuoteEditor(store);
    // a clean first load says nothing
    expect(b1.ok.hidden).toBe(true);
    expect(b1.ok.textContent).toBe("");

    b1.reply({ ok: true, status: 201, body: { public_id: "lge_1" } });
    b1.createBtn.fire("click");
    expect(b1.createBtn.disabled, "disabled on click").toBe(true);
    await b1.flush();

    // (the island also issues read-only GETs at boot — the click's own write)
    expect(b1.calls().filter((c) => c.method !== "GET")).toEqual([
      { method: "POST", url: expect.stringMatching(/\/api\/admin\/leadgen\/funnels\/lgf_flash\/experiments$/) },
    ]);
    expect(b1.reloads(), "the page reloads on success").toBe(1);
    // the message is PARKED, not painted onto the page that is going away
    expect(store[FLASH_KEY]).toBe("lg-quote-ok|" + CREATED_MSG);
    expect(b1.ok.hidden, "not painted on the outgoing page").toBe(true);
    expect(b1.ok.textContent).toBe("");

    // …the reload: a NEW document + NEW window, the SAME tab storage
    const b2 = bootQuoteEditor(store);
    expect(b2.ok.hidden, "painted after the reload").toBe(false);
    expect(b2.ok.textContent).toBe(CREATED_MSG);
    expect(b2.err.hidden).toBe(true);
  });

  it("ONE-SHOT: a plain refresh after the confirmation shows nothing (the marker is drained, not re-read)", async () => {
    const store: Record<string, string> = {};
    const b1 = bootQuoteEditor(store);
    b1.reply({ ok: true, status: 201, body: { public_id: "lge_1" } });
    b1.createBtn.fire("click");
    await b1.flush();

    const b2 = bootQuoteEditor(store);
    expect(b2.ok.textContent).toBe(CREATED_MSG);
    expect(Object.prototype.hasOwnProperty.call(store, FLASH_KEY), "marker consumed").toBe(false);

    const b3 = bootQuoteEditor(store); // a plain F5
    expect(b3.ok.hidden, "silent on the next refresh").toBe(true);
    expect(b3.ok.textContent).toBe("");
    expect(b3.err.hidden).toBe(true);
  });

  it("FAILURE: a 409 does NOT reload, parks nothing, shows the server's reason, and RE-ENABLES the button", async () => {
    const store: Record<string, string> = {};
    const b = bootQuoteEditor(store);
    b.reply({ ok: false, status: 409, body: { error: "An A/B test already exists for this Quote." } });
    b.createBtn.fire("click");
    expect(b.createBtn.disabled).toBe(true);
    await b.flush();

    expect(b.reloads(), "no reload on refusal").toBe(0);
    expect(store[FLASH_KEY], "nothing parked").toBeUndefined();
    expect(b.err.hidden).toBe(false);
    expect(b.err.textContent).toBe("An A/B test already exists for this Quote.");
    expect(b.ok.hidden, "no success line").toBe(true);
    expect(b.createBtn.disabled, "retryable").toBe(false);

    // …and the refusal really is one-shot too: the next boot says nothing.
    const after = bootQuoteEditor(store);
    expect(after.ok.hidden).toBe(true);
    expect(after.err.hidden).toBe(true);
  });

  it("FAILURE with a non-JSON body (a 500 error page) still reads as the refusal it is", async () => {
    const store: Record<string, string> = {};
    const b = bootQuoteEditor(store);
    b.reply({ ok: false, status: 500, body: undefined });
    b.createBtn.fire("click");
    await b.flush();
    expect(b.reloads()).toBe(0);
    expect(b.err.hidden).toBe(false);
    expect(b.err.textContent).toBe("Could not create the A/B test. Nothing was changed - try again.");
    expect(b.createBtn.disabled).toBe(false);
  });

  it("NETWORK ERROR: the .catch re-enables the button instead of leaving it dead", async () => {
    const store: Record<string, string> = {};
    const b = bootQuoteEditor(store);
    b.reply({ ok: false, status: 0, body: null, reject: true });
    b.createBtn.fire("click");
    await b.flush();
    expect(b.reloads()).toBe(0);
    expect(store[FLASH_KEY]).toBeUndefined();
    expect(b.err.hidden).toBe(false);
    expect(b.err.textContent).toBe("Failed to fetch");
    expect(b.createBtn.disabled, "retryable after a network error").toBe(false);
  });
});

describeDb("P8-6 N8 class sweep — the five siblings park a confirmation too", () => {
  // Each row: the control, the success message it parks, and the refusal copy.
  it("START / STOP park their own line and paint it on the next boot; a refusal re-enables the control", async () => {
    const rows = [
      { attr: "data-start-experiment", id: "lge_1", msg: "A/B test started.", refusal: "Start failed" },
      {
        attr: "data-stop-experiment",
        id: "lge_1",
        msg: "A/B test stopped.",
        refusal: "Could not stop the A/B test - it is still running.",
      },
    ];
    for (const row of rows) {
      const store: Record<string, string> = {};
      const b = bootQuoteEditor(store);
      const btn = el("button");
      btn.setAttribute(row.attr, row.id);
      b.reply({ ok: true, status: 200, body: {} });
      b.docClick(btn);
      await b.flush();
      expect(b.reloads(), row.attr).toBe(1);
      expect(store[FLASH_KEY], row.attr).toBe("lg-quote-ok|" + row.msg);
      const after = bootQuoteEditor(store);
      expect(after.ok.textContent, row.attr).toBe(row.msg);
      expect(after.ok.hidden, row.attr).toBe(false);

      // refusal leg: no reload, nothing parked, the control comes back
      const store2: Record<string, string> = {};
      const b2 = bootQuoteEditor(store2);
      const btn2 = el("button");
      btn2.setAttribute(row.attr, row.id);
      b2.reply({ ok: false, status: 409, body: {} });
      b2.docClick(btn2);
      await b2.flush();
      expect(b2.reloads(), row.attr + " refusal").toBe(0);
      expect(store2[FLASH_KEY], row.attr + " refusal").toBeUndefined();
      expect(b2.err.textContent, row.attr + " refusal").toBe(row.refusal);
      expect(btn2.disabled, row.attr + " refusal re-enables").toBe(false);
    }
  });

  it("FORK: success navigates to the new variant (the destination IS the confirmation); a refusal SPEAKS", async () => {
    const store: Record<string, string> = {};
    const b = bootQuoteEditor(store);
    const btn = el("button");
    btn.setAttribute("data-fork-variant", "lgv_flash");
    b.reply({ ok: true, status: 201, body: { public_id: "lgv_new" } });
    b.docClick(btn);
    await b.flush();
    expect(b.hrefs()).toEqual(["/admin/leadgen/quotes/lgq_flash/edit?variant=lgv_new"]);
    expect(b.reloads()).toBe(0);

    const b2 = bootQuoteEditor({});
    const btn2 = el("button");
    btn2.setAttribute("data-fork-variant", "lgv_flash");
    b2.reply({ ok: false, status: 422, body: { error: "This variant cannot be duplicated." } });
    b2.docClick(btn2);
    await b2.flush();
    expect(b2.hrefs(), "a refused fork must not navigate").toEqual([]);
    expect(b2.err.hidden).toBe(false);
    expect(b2.err.textContent).toBe("This variant cannot be duplicated.");
  });

  it("APPLY PRESET parks \"Preset applied.\"; a refusal re-enables the Apply button", async () => {
    const store: Record<string, string> = {};
    const b = bootQuoteEditor(store);
    b.reply({ ok: true, status: 200, body: {} });
    b.presetBtn.fire("click");
    await b.flush();
    expect(b.reloads()).toBe(1);
    expect(store[FLASH_KEY]).toBe("lg-quote-ok|Preset applied.");
    const after = bootQuoteEditor(store);
    expect(after.ok.textContent).toBe("Preset applied.");

    const b2 = bootQuoteEditor({});
    b2.reply({ ok: false, status: 400, body: { error: "That preset no longer exists." } });
    b2.presetBtn.fire("click");
    await b2.flush();
    expect(b2.reloads()).toBe(0);
    expect(b2.err.textContent).toBe("That preset no longer exists.");
    expect(b2.presetBtn.disabled, "retryable").toBe(false);
  });

  it("DEACTIVATE SITE (the money path) parks its own line NAMING THE SITE (from the row's real lg-check label, not its raw id); a refusal does NOT look like a success", async () => {
    const store: Record<string, string> = {};
    const b = bootQuoteEditor(store);
    b.reply({ ok: true, status: 204, body: undefined }); // a 204 has no JSON body
    b.deactivateBtn.parentNode!.parentNode!.fire("click", { target: b.deactivateBtn });
    await b.answer(true);
    await b.flush();
    expect(b.calls().filter((c) => c.method !== "GET")).toEqual([
      { method: "DELETE", url: "/api/admin/leadgen/quotes/lgq_flash/activation/site-1" },
    ]);
    expect(b.reloads()).toBe(1);
    // P8-6 Q6: pins the NAME, resolved from the row's real lg-check label —
    // this is the site the operator recognizes, never the raw site_id they
    // never see. A dedicated case right below pins the id-fallback instead.
    expect(store[FLASH_KEY]).toBe("lg-quote-ok|Deactivated for Site One.");
    const after = bootQuoteEditor(store);
    expect(after.ok.textContent).toBe("Deactivated for Site One.");

    const b2 = bootQuoteEditor({});
    b2.reply({ ok: false, status: 409, body: { error: "This site is still serving the Quote." } });
    b2.deactivateBtn.parentNode!.parentNode!.fire("click", { target: b2.deactivateBtn });
    await b2.answer(true);
    await b2.flush();
    expect(b2.reloads(), "a refused deactivation must NOT reload").toBe(0);
    expect(b2.err.textContent).toBe("This site is still serving the Quote.");
    expect(b2.deactivateBtn.disabled, "retryable").toBe(false);
  });

  // P8-6 Q6: the previous test's fixture had NO name-bearing label at all, so
  // its "Deactivated for site-1." assertion was passing by exercising the
  // DEFENSIVE id-fallback (siteRowName(row) || siteId in funnel.ts), not the
  // name resolution the fix is meant to cover — real rows always render a
  // label (activation.ts), so that fallback is never hit in production. This
  // case builds that (otherwise-unreachable) labelless row ON PURPOSE to pin
  // the fallback deliberately, so its passing means something different from
  // the case above: "the id-fallback still degrades gracefully if a row ever
  // carries no label," not "names resolve correctly."
  it("DEACTIVATE SITE: a row with no name label at all falls back to the raw site id (defensive only — activation.ts always renders a label)", async () => {
    const store: Record<string, string> = {};
    const b = bootQuoteEditor(store, { siteName: null });
    b.reply({ ok: true, status: 204, body: undefined });
    b.deactivateBtn.parentNode!.parentNode!.fire("click", { target: b.deactivateBtn });
    await b.answer(true);
    await b.flush();
    expect(store[FLASH_KEY]).toBe("lg-quote-ok|Deactivated for site-1.");
    const after = bootQuoteEditor(store, { siteName: null });
    expect(after.ok.textContent).toBe("Deactivated for site-1.");
  });

  it("a storage-denied browser degrades to silence instead of throwing (both halves wrapped)", async () => {
    // sessionStorage that throws on every access — the studio precedent's
    // degradation contract: no confirmation, but no broken page either.
    const store = {} as Record<string, string>;
    Object.defineProperty(store, FLASH_KEY, {
      get() {
        throw new Error("denied");
      },
      set() {
        throw new Error("denied");
      },
      enumerable: true,
      configurable: true,
    });
    const b = bootQuoteEditor(store);
    b.reply({ ok: true, status: 201, body: {} });
    b.createBtn.fire("click");
    await b.flush();
    expect(b.reloads(), "the reload still happens").toBe(1);
    const after = bootQuoteEditor(store);
    expect(after.ok.hidden, "silent, not broken").toBe(true);
  });
});
