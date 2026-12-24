import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { compileFunction } from "node:vm";
import { transformSync } from "esbuild";
import { require as requireTypeScript } from "tsx/cjs/api";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  LeadgenSectionAnswerMapApi, LeadgenSectionApi, LeadgenSectionAvailableOfferApi,
} from "../src/admin/leadgen/db-types";
import { patchSectionHandler } from "../src/admin/leadgen/sections-handlers";
import { leadgenPublicChange } from "../src/edge/leadgen-change";
import * as presets from "../src/public/leadgen/components/presets";
import * as invalidation from "../src/public/leadgen/invalidate";
import { addSite, call, createDb, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

// The reference request uses the same registered admin route with the original
// PATCH implementation. Load that implementation from git without a checkout.
vi.mock("../src/admin/leadgen/sections-handlers", { spy: true });
vi.mock("../src/edge/leadgen-change", () => ({ leadgenPublicChange: vi.fn() }));

function baselinePatchHandler(): typeof patchSectionHandler {
  const file = new URL("../src/admin/leadgen/sections-handlers.ts", import.meta.url);
  const source = execFileSync("git", ["show", "a1019481:api/src/admin/leadgen/sections-handlers.ts"], {
    cwd: new URL(".", file), encoding: "utf8",
  });
  const { code } = transformSync(source, { loader: "ts", format: "cjs", target: "es2022" });
  const baseline = { exports: {} as typeof import("../src/admin/leadgen/sections-handlers") };
  compileFunction(code, ["module", "require"], { filename: fileURLToPath(file) })(
    baseline, (id: string) => requireTypeScript(id, file),
  );
  return baseline.exports.patchSectionHandler;
}

type Section = LeadgenSectionApi & {
  answer_maps: LeadgenSectionAnswerMapApi[];
  available_offers: LeadgenSectionAvailableOfferApi[];
  continue_timing?: Record<string, unknown>;
};

async function request<T>(db: SqliteDb, method: string, path: string, body?: unknown, status = 200): Promise<T> {
  const response = await call(db, method, "/api/admin/leadgen/" + path, body);
  expect(response.status, method + " " + path + " " + JSON.stringify(response.json)).toBe(status);
  return response.json as T;
}

const fields = ["coverage", "coverage_code"].map(name => ({
  path: "data." + name, name, type: "string", source: "answer", internal_field: "coverage", required: true,
}));
const schema = { version: 1, root: { type: "object", children: fields } };

async function seed(db: SqliteDb) {
  addSite(db, "coverage-site", "Coverage", "finance");
  const offer = await request<{ id: number }>(db, "POST", "offers", {
    offer_name: "Coverage", activity: "quote_funnel", vertical: "finance", placements: ["default"],
    offer_type: "cpl", conversion_tracking_method: "s2s_postback", calls_provider_api: false,
    bid_source: "static", cap_enabled: false,
  }, 201);
  await request(db, "POST", `offers/${offer.id}/payload-schemas`, { schema_json: schema }, 201);

  const sectionFields = { activity: "quote_funnel", vertical: "finance" };
  const section = await request<Section & { problems: unknown[] }>(db, "POST", "sections", {
    ...sectionFields, section_name: "Coverage", headline_text: "Which coverage?", subheadline_text: "Pick one",
    design_overrides: { columnsDefault: 2 }, image: { alt: "Coverage" },
    content_json: { components: [
      { type: "QuestionHeadline", question_id: "heading", bind: "section_headline" },
      { type: "ButtonAnswerGroup", question_id: "coverage_q", question_key: "coverage_key",
        internal_field: "coverage", answer_type: "enum", choices: [
          { label: "Individual", value: "one", analytics_id: "individual" },
          { label: "Family", value: "many", analytics_id: "family" },
        ] },
      { type: "ContinueButton", question_id: "continue" },
    ] },
    selected_offers: [offer.id],
    answer_maps: fields.map(field => ({
      question_id: "coverage_q", offer_id: offer.id, offer_payload_field_path: field.path,
      provider_expected_type: field.type, required_for_offer: true,
      output_value_map: { one: "I", many: "F" }, value_transform: [{ kind: "toString" }],
    })),
  }, 201);
  const entry = await request<{ id: number }>(db, "POST", "sections", {
    ...sectionFields, section_name: "Entry", headline_text: "Ready?",
    content_json: { components: [{ type: "TwoButtonYesNo", question_id: "ready_q", internal_field: "ready", answer_type: "boolean" }, { type: "ContinueButton", question_id: "continue" }] },
  }, 201);
  const quote = await request<{ id: number; funnels: { variants: { id: number; status: string }[] }[] }>(
    db, "POST", "quotes", { quote_name: "Coverage", activity: "quote_funnel", verticals: ["finance"] }, 201,
  );
  const variant = quote.funnels[0]!.variants[0]!;
  expect(variant.status).toBe("active");
  await request(db, "POST", `quotes/${quote.id}/shared-page`, { sections: [{ section_id: entry.id }] }, 201);
  await request(db, "PUT", `variants/${variant.id}`, { sections: [{ section_id: section.id }] });
  const activation = await request<{ enabled: boolean }>(db, "PUT", `quotes/${quote.id}/activation/coverage-site`, {
    enabled: true, slug: "coverage",
  });
  expect(activation.enabled).toBe(true);

  const path = `sections/${section.public_id}`;
  const detail = await request<Section>(db, "GET", path);
  expect(detail.answer_maps).toHaveLength(2);
  expect(detail.available_offers).toMatchObject([{ offer_id: offer.id, selected: true, mapping_state: "complete" }]);
  return { path, detail, variant: variant.id, problems: section.problems };
}

// collectSection in ui-section-studio.ts sends the serialized tree and the
// full mappings model, including the numeric IDs of the selected offers.
function studioBody(detail: Section) {
  return {
    section_name: detail.section_name, activity: detail.activity, vertical: detail.vertical,
    headline_text: detail.headline_text, subheadline_text: detail.subheadline_text,
    continue_mode: detail.continue_mode, address_validation_enabled: detail.address_validation_enabled,
    content_json: JSON.stringify(detail.content_json), design_overrides: detail.design_overrides_json,
    answer_maps: detail.answer_maps, selected_offers: detail.available_offers.filter(row => row.selected).map(row => row.offer_id),
    ...(detail.continue_timing && { continue_timing: detail.continue_timing }),
  };
}

function dump(db: SqliteDb) {
  const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name GLOB 'leadgen_*' ORDER BY name")
    .all() as { name: string }[];
  return Object.fromEntries(tables.map(({ name }) => [name, db.prepare(`SELECT * FROM "${name.replaceAll('"', '""')}" ORDER BY rowid`).all()]));
}

function versions(db: SqliteDb, section: number, variant: number) {
  return db.prepare(`SELECT s.content_version, s.section_mapping_version, v.content_version AS variant_version,
    (SELECT COALESCE(MAX(id), 0) FROM leadgen_section_answer_maps WHERE section_id = s.id) AS answer_mapping_version
    FROM leadgen_sections s, leadgen_funnel_variants v WHERE s.id = ? AND v.id = ?`).get(section, variant) as {
    content_version: number; section_mapping_version: number; variant_version: number; answer_mapping_version: number;
  };
}

describe.skipIf(!hasSqlite)("section PATCH on an enabled quote", () => {
  let db: SqliteDb;
  beforeEach(() => { db = createDb(); });
  afterEach(() => { vi.restoreAllMocks(); db.close(); });

  it("returns the same detail and problems with zero row writes or HTML renders for a full Studio save", async () => {
    const render = vi.spyOn(presets, "renderSectionComponents");
    const { path, detail, problems } = await seed(db);
    expect(render).toHaveBeenCalled();
    render.mockClear();
    vi.mocked(leadgenPublicChange).mockClear();
    const eviction = vi.spyOn(invalidation, "evictVariantPublishKv");
    const before = dump(db);
    const changes = db.prepare("SELECT total_changes() AS writes");
    const count = changes.get();
    const saved = await request<Section>(db, "PATCH", path, studioBody(detail));
    expect(saved).toEqual({ ...detail, problems });
    expect(changes.get()).toEqual(count);
    expect(dump(db)).toEqual(before);
    expect(render).not.toHaveBeenCalled();
    expect(eviction).not.toHaveBeenCalled();
    expect(leadgenPublicChange).not.toHaveBeenCalled();
  });

  it("keeps legacy JSON bytes when the Studio serializes the same values again", async () => {
    const { path, detail } = await seed(db);
    await markNewerEngine(db); // CR-S2-6: a pop-up screen with a timer is a newer-engine feature
    await request(db, "PATCH", path, {
      display_mode: "popup", continue_timing: { mode: "timer", seconds: 2, fill: false },
    });
    db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE id = ?")
      .run(JSON.stringify(detail.content_json, null, 2), detail.id);
    const loaded = await request<Section>(db, "GET", path);
    const before = dump(db);
    await request(db, "PATCH", path, {
      ...studioBody(loaded), dyn: {}, display_mode: "popup", continue_timing: { fill: false, seconds: 2, mode: "timer" },
      answer_maps: loaded.answer_maps.map(map => ({ ...map, output_value_map: { many: "F", one: "I" } })),
    });
    expect(dump(db)).toEqual(before);
  });

  // contract C22, L10-05b: compare the authored key before the single-field
  // repair that applies to a real edit.
  it("preserves a legacy answer key on an unchanged answer_maps PATCH", async () => {
    const { path, detail } = await seed(db);
    const first = detail.answer_maps[0]!;
    db.prepare("UPDATE leadgen_section_answer_maps SET internal_field = ? WHERE id = ?")
      .run("old_coverage_key", first.id);
    const loaded = await request<Section>(db, "GET", path);
    expect(loaded.answer_maps[0]!.internal_field).toBe("old_coverage_key");
    const before = dump(db);
    await request(db, "PATCH", path, { answer_maps: loaded.answer_maps });
    expect(dump(db)).toEqual(before);

    const repaired = await request<Section>(db, "PATCH", path, {
      answer_maps: loaded.answer_maps.map(map =>
        map.id === first.id ? { ...map, internal_field: first.internal_field } : map),
    });
    expect(repaired.answer_maps[0]!.internal_field).toBe(first.internal_field);
    expect(repaired.section_mapping_version).toBe(loaded.section_mapping_version + 1);
  });

  it("preserves an omitted, unmapped selection after its offer was archived", async () => {
    const { path, detail } = await seed(db);
    const offer = detail.available_offers[0]!.offer_id;
    await request(db, "PATCH", path, { answer_maps: [], selected_offers: [offer] });
    await request(db, "PATCH", `offers/${offer}`, { status: "archived" });
    const before = dump(db);
    const saved = await request<Section>(db, "PATCH", path, { headline_text: detail.headline_text });
    expect(saved.available_offers).toMatchObject([{ offer_id: offer, selected: true }]);
    expect(dump(db)).toEqual(before);
  });

  it("keeps an unmapped selection sent back by its public offer ID", async () => {
    const { path, detail } = await seed(db);
    const offerId = detail.available_offers[0]!.offer_id;
    const offer = await request<{ public_id: string }>(db, "GET", `offers/${offerId}`);
    await request(db, "PATCH", path, { answer_maps: [], selected_offers: [offerId] });
    const before = dump(db);
    await request(db, "PATCH", path, { selected_offers: [offer.public_id] });
    expect(dump(db)).toEqual(before);
  });

  it("keeps the stored button mode and active status when their default aliases are sent", async () => {
    const { path, detail } = await seed(db);
    expect(detail).toMatchObject({ continue_mode: "button", status: "active" });
    const before = dump(db);
    await request(db, "PATCH", path, { continue_mode: null, status: null });
    expect(dump(db)).toEqual(before);
  });

  it.each(["answer map", "Studio headline", "headline alone", "headline with an unmapped selection"] as const)(
    "matches the a1019481 save and version bumps for a changed %s", async edit => {
      const control = createDb();
      try {
        const baseline = await seed(control);
        const current = await seed(db);
        if (edit === "headline with an unmapped selection") {
          for (const [sql, fixture] of [[control, baseline], [db, current]] as const) {
            fixture.detail = await request<Section>(sql, "PATCH", fixture.path, {
              answer_maps: [], selected_offers: [fixture.detail.available_offers[0]!.offer_id],
            });
            expect(fixture.detail.available_offers).toMatchObject([{ selected: true, mapping_state: "selected" }]);
          }
        }
        const scalarOnly = edit === "headline alone" || edit === "headline with an unmapped selection";
        const beforeNoChange = dump(db);
        await request(db, "PATCH", current.path, scalarOnly ? { headline_text: current.detail.headline_text } : studioBody(current.detail));
        if (edit === "headline with an unmapped selection") {
          await request(db, "PATCH", current.path, { answer_maps: current.detail.answer_maps });
        }
        expect(dump(db)).toEqual(beforeNoChange);
        const changedHeadline = "Choose your coverage";
        function body(detail: Section) {
          if (scalarOnly) return { headline_text: changedHeadline };
          const input = studioBody(detail);
          if (edit === "Studio headline") return { ...input, headline_text: changedHeadline };
          return { ...input, answer_maps: input.answer_maps.map((map, i) =>
            i === 0 ? { ...map, output_value_map: { one: "IND", many: "F" } } : map) };
        }
        const before = versions(control, baseline.detail.id, baseline.variant);
        expect(versions(db, current.detail.id, current.variant)).toEqual(before);
        vi.mocked(patchSectionHandler).mockImplementationOnce(baselinePatchHandler());
        const original = await request<Section>(control, "PATCH", baseline.path, body(baseline.detail));
        const saved = await request<Section>(db, "PATCH", current.path, body(current.detail));
        // contract C22, L10-05c: a scalar PATCH keeps even an unmapped selection.
        expect(saved.available_offers).toEqual(edit === "headline with an unmapped selection"
          ? current.detail.available_offers : original.available_offers);
        if (edit === "answer map") expect(saved.answer_maps[0]!.output_value_map).toEqual({ one: "IND", many: "F" });
        else expect(saved.content_html).toContain(changedHeadline);
        const expected = versions(control, baseline.detail.id, baseline.variant);
        expect(expected).not.toEqual(before);
        // contract C22, L10-05c: MAX(map id) stays put when the same bindings
        // keep their positions. Section and variant bumps still match the baseline.
        expect(versions(db, current.detail.id, current.variant)).toEqual({
          ...expected, answer_mapping_version: before.answer_mapping_version,
        });
      } finally {
        control.close();
      }
    },
  );
});
