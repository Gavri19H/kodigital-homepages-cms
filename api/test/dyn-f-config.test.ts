import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mintPublicId } from "../src/leadgen/ids";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderComponent, renderSectionComponents } from "../src/public/leadgen/components/presets";
import {
  buildPublicConfig, parseSectionComponents, projectSectionComponents, toPublicComponent,
} from "../src/public/leadgen/config-dto";
import { effectiveFrame } from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import {
  __resetDynamicRegistryForTests, registerDynamicLanes, registerDynComponent,
  registerDynConfigProjector, registerDynOptionGroup, registerDynQuoteArea, registerDynSectionField,
  type DynComponentDef, type DynOptionGroupDef, type DynSectionFieldDef,
} from "../src/public/leadgen/dynamic/registry";
import {
  loadRealCandidateRowsBatched, resolveActivatedFunnel, resolveActivatedFunnelByVariant, sectionsFromPages,
} from "../src/public/leadgen/resolver";
import { renderVariantSectionsHtml } from "../src/public/leadgen/serve";
import {
  buildLeadgenEnv, createLeadgenDb, d1FromSqlite, loadDatabaseSync, makeKvStub, type SqliteDb,
} from "./helpers/leadgen-analytics-harness";
import { parseHtml } from "./helpers/mini-dom";

beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([]); // Exercise an empty registry even after feature lanes ship.
});
afterEach(() => {
  __resetDynamicRegistryForTests();
  vi.restoreAllMocks();
});

const design = getFunnelDesign("default");
const delay: DynOptionGroupDef = {
  lane: "f", key: "delay", forTypes: "*", packs: [],
  validate: value => typeof value === "number" ? [] : [
    { code: "delay_number", path: "", message: "Enter a delay in seconds." },
  ],
  project: (value, node) => typeof value === "number" ? { seconds: value, type: node.type } : undefined,
};
const visual: DynComponentDef = {
  lane: "f", type: "TestVisual", packs: [],
  catalog: { category: "content", scope: "section", produces: "", tokenSlots: [] },
  validate: node => typeof node.caption === "string" ? [] : [
    { code: "missing_caption", path: "caption", message: "Enter a caption." },
  ],
  project: node => ({ caption: node.caption }),
  renderServer: () => "<span>Ready</span>",
};
const reveal: DynSectionFieldDef = {
  lane: "f", key: "reveal", packs: [], validate: () => [],
  project: value => typeof value === "number" ? { after: value } : undefined,
};

function nodes(...components: unknown[]) {
  return parseSectionComponents(JSON.stringify({ components }));
}

describe("dynamic component validation, projection and first paint", () => {
  it("publishes only the registered option projection and preserves the authored props", () => {
    registerDynOptionGroup({ ...delay, forTypes: ["QuestionHeadline"] });
    registerDynOptionGroup({ ...delay, key: "private", validate: () => [], project: () => undefined });
    const props = { text: "Title", dyn: { delay: 0, private: "author-only" } };
    const authored = nodes({ type: "QuestionHeadline", question_id: "title", props });
    expect(validateSectionContent({ components: authored }).errors).toEqual([]);
    expect(projectSectionComponents(authored)).toEqual([{
      type: "QuestionHeadline", question_id: "title", props: { text: "Title" },
      dyn: { delay: { seconds: 0, type: "QuestionHeadline" } },
    }]);
    expect(authored[0]?.props).toEqual(props);
  });

  it("reports unknown and inapplicable groups at the option and keeps catalog validation", () => {
    registerDynOptionGroup({ ...delay, forTypes: ["ContinueButton"] });
    const authored = nodes({ type: "QuestionHeadline", question_id: "title", props: { dyn: { delay: 0, retired: true } } });
    const { errors } = validateSectionContent({ components: authored });
    expect(errors.map(({ path, code }) => [path, code])).toEqual([
      ["components[0].props.dyn.delay", "unknown_dynamic_option"],
      ["components[0].props.dyn.retired", "unknown_dynamic_option"],
      ["components[0].props.text", "missing_required_field"],
    ]);
    expect(projectSectionComponents(authored)[0]).toStrictEqual({ type: "QuestionHeadline", question_id: "title", props: {} });
  });

  it.each([{ dyn: null }, { dyn: [] }, { dyn: false }, { dyn: "delay" }])("rejects a non-object options bag (%j)", ({ dyn }) => {
    const components = nodes({ type: "ContinueButton", question_id: "next", props: { dyn } });
    expect(validateSectionContent({ components }).errors).toMatchObject([
      { code: "dynamic_options_invalid", path: "components[0].props.dyn" },
    ]);
    expect(projectSectionComponents(components)[0]).toStrictEqual({ type: "ContinueButton", question_id: "next", props: {} });
  });

  it("validates, projects and renders a registered part with escaped ids and lane-owned markup", () => {
    registerDynComponent(visual);
    registerDynOptionGroup(delay);
    const part = {
      type: visual.type, id: 'tile"&', question_id: "q_visual", question_key: "visual", caption: "Ready",
      props: { dyn: { delay: 0 }, authorOnly: true }, internal_field: "private",
    };
    const authored = nodes(part);
    expect(validateSectionContent({ components: authored })).toEqual({ ok: true, errors: [], warnings: [] });
    expect(projectSectionComponents(authored)).toStrictEqual([{
      type: visual.type, dyn_id: part.id, question_id: "q_visual", question_key: "visual", caption: "Ready",
      dyn: { delay: { seconds: 0, type: visual.type } },
    }]);
    expect(renderSectionComponents(authored, design)).toContain(
      '<div data-lg-dyn="TestVisual" data-lg-dyn-id="tile&quot;&amp;"><span>Ready</span></div>',
    );
    const withoutId = nodes({ ...part, id: undefined, question_id: 'q"<', props: {} });
    expect(renderSectionComponents(withoutId, design)).toContain('data-lg-dyn-id="q&quot;&lt;"');

    const invalid = nodes({ type: "Stack", question_id: "stack", children: [
      { type: visual.type, props: { dyn: { delay: false } } },
    ] });
    expect(validateSectionContent({ components: invalid }).errors).toEqual([
      { code: "delay_number", path: "components[0].children[0].props.dyn.delay", message: "Enter a delay in seconds." },
      { code: "missing_caption", path: "components[0].children[0].caption", message: "Enter a caption." },
    ]);
  });

  it("allows a part with no question identity, props or server renderer", () => {
    registerDynComponent({ ...visual, renderServer: undefined });
    const part = { type: visual.type, caption: "Ready" };
    expect(validateSectionContent({ components: [part] }).errors).toEqual([]);
    expect(toPublicComponent(part)).toStrictEqual({ ...part, dyn_id: "p0" });
    expect(renderComponent(part, design)).toBe('<div data-lg-dyn="TestVisual" data-lg-dyn-id="p0"></div>');
  });

  it("mounts the dynamic part and decorates the catalog question when their IDs coincide", () => {
    registerDynComponent(visual);
    registerDynOptionGroup(delay);
    const authored = nodes(
      { type: "QuestionHeadline", question_id: "shared", props: { text: "Title", dyn: { delay: 0 } } },
      { type: visual.type, id: "shared", question_id: "q_visual", caption: "Ready" },
    );
    const components = projectSectionComponents(authored);
    const section = parseHtml(renderSectionComponents(authored, design));
    const question = section.querySelector('[data-question-id="shared"]')!;
    const part = section.querySelector('[data-lg-dyn-id="shared"]')!;
    Object.assign(question, { dataset: {} });
    Object.assign(part, { dataset: { lgDyn: part.getAttribute("data-lg-dyn") } });

    const runtime = runInNewContext(LG_DYN_ENGINE_JS + "\nwindow.__LG_DYN__", { window: {}, CSS: { escape: String } });
    const render = vi.fn();
    const decorate = vi.fn();
    runtime.register("f", { renderComponent: render, decorateComponent: decorate });
    runtime.c("boot", { config: { sections: [{ components }] }, sectionEl: () => section });
    expect(render).toHaveBeenCalledExactlyOnceWith(components[1], part);
    expect(decorate).toHaveBeenCalledExactlyOnceWith(components[0], question);
  });

  it("removes unpublished options when a part projects its authored props", () => {
    registerDynComponent({ ...visual, project: node => ({ props: node.props }) });
    registerDynOptionGroup({ ...delay, project: () => undefined });
    const part = { type: visual.type, props: { text: "Title", dyn: { delay: 0, private: "author-only" } } };
    expect(toPublicComponent(part)).toStrictEqual({ type: visual.type, dyn_id: "p0", props: { text: "Title" } });
    expect(part.props.dyn.private).toBe("author-only");
  });

  it("projects each grid child once and keeps raw options out of resolved address props", () => {
    const project = vi.fn((value: unknown) => value);
    registerDynOptionGroup({ ...delay, project });
    const authored = nodes({ type: "QuestionGrid", question_id: "group", children: [
      {
        type: "AddressAutocompleteQuestion", question_id: "l1_addr", internal_field: "l1_addr",
        props: { fields: [{ field: "street" }, { field: "zip" }], maps: { fills: { zip: "pcx" } }, dyn: { delay: 0 } },
      },
      { type: "FreeTextQuestion", question_id: "q_pcx", internal_field: "pcx" },
    ] });
    const address = projectSectionComponents(authored)[0]?.children?.[0];
    expect(address).toMatchObject({ props: { maps: { fills: { zip: "l1_addr_zip" } } }, dyn: { delay: 0 } });
    expect(address?.props).not.toHaveProperty("dyn");
    expect(project).toHaveBeenCalledTimes(1);
  });

  it("keeps a layout's published option alongside its flat children", () => {
    registerDynOptionGroup(delay);
    const authored = nodes({
      type: "Stack", question_id: "layout", props: { dyn: { delay: 0 } },
      children: [{ type: "ContinueButton", question_id: "next" }],
    });
    expect(projectSectionComponents(authored)).toStrictEqual([
      { type: "Stack", question_id: "layout", props: {}, dyn: { delay: { seconds: 0, type: "Stack" } } },
      { type: "ContinueButton", question_id: "next", props: {} },
    ]);
  });
});

// The two-section buildPublicConfig input from leadgen-config-dto.test.ts,
// including its CLIENT_SAFE_SECTION_JSON probe. The fixture there is file-local.
const plainContent = JSON.stringify({ components: [{
  type: "TwoButtonYesNo", question_id: "q_homeowner", question_key: "homeowner",
  internal_field: "homeowner", answer_type: "boolean", required: true,
  conditional: { when: "age", op: "gte", value: 18 }, props: { min: 0, max: 1, defaultValue: false },
  api_token_secret_ref: "LEADGEN_PB_TOKEN_X", endpoint_production: "https://provider.example/api",
  bid_source: "response", carrier_parse_json: "{...}", schema_json: "{...}",
}] });

function seedConfigDb(sql: SqliteDb, variantId: string): void {
  for (const file of ["0055_leadgen_quote_default_template", "0058_leadgen_offer_clickout_meta",
    "0061_leadgen_routing_present_only_offer", "0084_dynfunnel_foundation"]) {
    (sql.exec as (query: string) => void)(readFileSync(new URL("../migrations/" + file + ".sql", import.meta.url), "utf8"));
  }
  sql.prepare("CREATE TABLE site_settings (site_id TEXT, key TEXT, value TEXT)").run();
  sql.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json, status)
    VALUES (5, ?, 'Auto Insurance', 'auto', '[]', 'active')`).run(mintPublicId("quote"));
  sql.prepare(`INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, settings_overrides_json)
    VALUES ('site-1', 5, 1, '{"ga4_measurement_id":"G-TEST123"}')`).run();
  sql.prepare(`INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status)
    VALUES (7, ?, 5, 'Auto Funnel A', 'active')`).run(mintPublicId("funnel"));
  sql.prepare(`INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id, variant_label, content_version)
    VALUES (9, ?, 7, 'A', 3)`).run(variantId);
  const section = sql.prepare(`INSERT INTO leadgen_sections
    (id, public_id, section_name, activity, vertical, headline_text, subheadline_text, content_json)
    VALUES (?, ?, 'Section', 'auto', 'insurance', 'How much do you drive?', ?, ?)`);
  section.run(1, mintPublicId("section"), "It only takes a minute", plainContent);
  section.run(2, mintPublicId("section"), null, plainContent);
  sql.prepare("INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position) VALUES (5, 1, 0)").run();
  sql.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position) VALUES (9, 2, 0)").run();
}

describe("resolved public config", () => {
  let sql: SqliteDb;
  let db: D1Database;
  let variantId: string;
  beforeEach(() => {
    const DatabaseSync = loadDatabaseSync();
    if (!DatabaseSync) throw new Error("Config resolution requires node:sqlite");
    sql = createLeadgenDb(DatabaseSync);
    db = d1FromSqlite(sql);
    variantId = mintPublicId("funnel_variant");
    seedConfigDb(sql, variantId);
  });
  afterEach(() => sql.close());

  async function resolve(entry: "variant" | "quote") {
    const env = buildLeadgenEnv(db, makeKvStub().kv);
    const resolved = entry === "quote"
      ? await resolveActivatedFunnel(env, { site_id: "site-1", quote_slug: null })
      : await resolveActivatedFunnelByVariant(env, "site-1", variantId);
    if (!resolved) throw new Error("Fixture did not resolve");
    return resolved;
  }

  async function config(entry: "variant" | "quote" = "variant") {
    return buildPublicConfig(await resolve(entry), design);
  }

  it.each(["variant", "quote", "variant fallback"] as const)("quote areas preserve plain %s bytes and D1 call counts", async entry => {
    if (entry === "variant fallback") sql.prepare("DROP TABLE leadgen_quote_default_template").run();
    const prepare = vi.spyOn(db, "prepare");
    const batch = vi.spyOn(db, "batch");
    async function measure() {
      prepare.mockClear();
      batch.mockClear();
      const dto = await config(entry === "quote" ? "quote" : "variant");
      return { dto, calls: { prepare: prepare.mock.calls.length, batch: batch.mock.calls.length } };
    }
    const before = await measure();
    expect(before.dto.sections).toHaveLength(2);
    expect(before.dto.sections[0]?.components[0]?.default_answer?.value).toBe(false);
    expect(before.calls.prepare).toBeGreaterThan(0);
    if (entry === "variant") expect(before.calls).toEqual({ prepare: 1, batch: 0 });
    registerDynComponent(visual);
    registerDynOptionGroup(delay);
    registerDynSectionField(reveal);
    expect(await measure()).toStrictEqual(before);
    registerDynQuoteArea({ lane: "f", area: "flow", packs: [], validate: () => [], project: value => value });
    const after = await measure();
    expect(after.calls).toEqual(before.calls);
    expect(JSON.stringify(after.dto)).toBe(JSON.stringify(before.dto));
    const keys = new Set<string>();
    JSON.stringify(after.dto, (key, value: unknown) => { keys.add(key); return value; });
    expect(["dyn", "dyn_id", "display_mode", "continue_timing"].filter(key => keys.has(key))).toEqual([]);

    sql.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, ?, ?)").run(5, "flow", "0");
    const dynamic = await measure();
    expect(dynamic.calls).toEqual(before.calls);
    expect(dynamic.dto.dyn).toStrictEqual({ quote: { flow: 0 } });
  });

  it("omits NULL dynamic columns from legacy section records in the flat list and page tree", async () => {
    const { display_mode, continue_timing_json, dyn_json, ...legacy } =
      sql.prepare("SELECT * FROM leadgen_sections WHERE id = ?").get(1) as Record<string, unknown>;
    expect([display_mode, continue_timing_json, dyn_json]).toStrictEqual([null, null, null]);

    const env = buildLeadgenEnv(db, makeKvStub().kv);
    const byVariant = await resolveActivatedFunnelByVariant(env, "site-1", variantId);
    const byQuote = await resolveActivatedFunnel(env, { site_id: "site-1", quote_slug: null });
    for (const resolved of [byVariant, byQuote]) {
      expect(resolved?.sections[0]?.section).toStrictEqual(legacy);
      expect(resolved?.pages?.[0]?.slots[0]?.candidates[0]?.section).toStrictEqual(legacy);
    }

    // Cache hits reconstruct the flat list from a previously serialized page tree.
    const cachedPages = structuredClone(byVariant!.pages!);
    const candidate = cachedPages[0]!.slots[0]!.candidates[0]!;
    Object.assign(candidate.section, { display_mode, continue_timing_json, dyn_json });
    expect(sectionsFromPages(cachedPages)[0]?.section).toStrictEqual(legacy);
    expect(candidate.section).toStrictEqual(legacy);
  });

  it("matches each projected part ID to its rendered placeholder in framed and frameless sections", async () => {
    const checkout = { ...visual, type: "TestCheckout" };
    registerDynComponent(visual);
    registerDynComponent(checkout);
    const tile = { type: visual.type, caption: "Ready" };
    const components = [
      { type: "ProgressBar", question_id: "progress" },
      { ...tile, id: 'tile"&', question_id: "q_visual", question_key: "visual" },
      { type: checkout.type, question_id: 'q"<', caption: "Checkout" },
      { type: "Stack", question_id: "stack", children: [
        { ...tile, id: "", question_id: "", question_key: "from_key" },
        { ...tile, id: 42 },
      ] },
      { type: checkout.type, caption: "Checkout" },
    ];
    sql.prepare("UPDATE leadgen_sections SET content_json = ? WHERE id = 1").run(JSON.stringify({ components }));
    const env = buildLeadgenEnv(db, makeKvStub().kv);
    const resolved = await resolveActivatedFunnelByVariant(env, "site-1", variantId);
    if (!resolved) throw new Error("Fixture did not resolve");
    const ids = buildPublicConfig(resolved, design).sections.flatMap(section => section.components)
      .filter(component => component.type === visual.type || component.type === checkout.type)
      .map(component => component.dyn_id);
    expect(ids).toEqual(['tile"&', 'q"<', "from_key", "p4", "p5"]);
    for (const frame of [null, effectiveFrame("centered").frame]) {
      const html = renderVariantSectionsHtml(resolved.sections, design, frame);
      const hosts = parseHtml(html).querySelectorAll("[data-lg-dyn]");
      expect(hosts.map(host => host.getAttribute("data-lg-dyn-id"))).toEqual(ids);
    }
  });

  it("reads popup, timing and projected fields through both quote and variant resolution", async () => {
    registerDynSectionField(reveal);
    sql.prepare("UPDATE leadgen_sections SET display_mode = ?, continue_timing_json = ?, dyn_json = ?")
      .run("popup", '{"seconds":0}', '{"reveal":0,"unregistered":"private"}');
    const expected = { display_mode: "popup", continue_timing: { seconds: 0 }, dyn: { reveal: { after: 0 } } };
    for (const entry of ["variant", "quote"] as const) {
      expect((await config(entry)).sections).toMatchObject([expected, expected]);
    }
    sql.prepare("INSERT INTO leadgen_funnel_pages (id, public_id, variant_id, position) VALUES (10, ?, 9, 0)")
      .run(mintPublicId("funnel_page"));
    sql.prepare("INSERT INTO leadgen_funnel_page_slots (id, page_id, position) VALUES (11, 10, 0)").run();
    sql.prepare("UPDATE leadgen_funnel_variant_sections SET page_id = 10, slot_id = 11 WHERE variant_id = 9").run();
    const batched = await loadRealCandidateRowsBatched(db, [9]);
    expect(batched.get(9)?.get(11)?.[0]?.section).toMatchObject({
      display_mode: "popup", continue_timing_json: '{"seconds":0}', dyn_json: '{"reveal":0,"unregistered":"private"}',
    });
    expect((await config("quote")).sections[1]).toMatchObject(expected);

    sql.prepare("INSERT INTO leadgen_funnel_pages (id, public_id, quote_id, position) VALUES (20, ?, 5, 0)")
      .run(mintPublicId("funnel_page"));
    sql.prepare("UPDATE leadgen_funnel_variant_sections SET page_id = 20 WHERE quote_id = 5").run();
    expect((await config("quote")).sections).toMatchObject([expected, expected]);
    sql.prepare("INSERT INTO leadgen_funnel_page_slots (id, page_id, position) VALUES (21, 20, 0)").run();
    sql.prepare("UPDATE leadgen_funnel_variant_sections SET slot_id = 21 WHERE quote_id = 5").run();
    expect((await config("quote")).sections).toMatchObject([expected, expected]);
  });

  it("omits malformed, null and unprojected section settings independently", async () => {
    registerDynSectionField(reveal);
    sql.prepare("UPDATE leadgen_sections SET display_mode = 'inline', continue_timing_json = ?, dyn_json = ? WHERE id = 1")
      .run("{", '{"reveal":"invalid","unknown":true}');
    sql.prepare("UPDATE leadgen_sections SET display_mode = 'popup', continue_timing_json = ?, dyn_json = ? WHERE id = 2")
      .run("null", "{");
    const sections = (await config()).sections;
    expect(sections[0]).not.toHaveProperty("display_mode");
    expect(sections[1]?.display_mode).toBe("popup");
    for (const section of sections) {
      expect(section).not.toHaveProperty("continue_timing");
      expect(section).not.toHaveProperty("dyn");
    }
  });

  it("projects quote-scoped rows and merges config projectors with the resolved ids", async () => {
    const save = sql.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, ?, ?)");
    save.run(5, "flow", '{"public":false,"private":"author-only"}');
    save.run(6, "flow", '{"public":true}');
    save.run(5, "hidden", '"author-only"');
    save.run(5, "unknown", '"author-only"');
    save.run(5, "broken", "{");
    registerDynQuoteArea({ lane: "f", area: "flow", packs: [], validate: () => [],
      project: value => value && typeof value === "object" && "public" in value ? value.public : undefined });
    const hidden = vi.fn(() => undefined);
    const broken = vi.fn(() => "unexpected");
    registerDynQuoteArea({ lane: "f", area: "hidden", packs: [], validate: () => [], project: hidden });
    registerDynQuoteArea({ lane: "f", area: "broken", packs: [], validate: () => [], project: broken });
    const project = vi.fn(async () => ({ ready: ["ready:test"] }));
    registerDynConfigProjector({ lane: "f", project });
    registerDynConfigProjector({ lane: "l1", project: async () => ({ count: 0 }) });
    for (const entry of ["quote", "variant"] as const) {
      const resolved = await resolve(entry);
      expect(JSON.stringify(resolved)).not.toContain("author-only");
      const result = buildPublicConfig(resolved, design);
      expect(result.dyn).toStrictEqual({ quote: { flow: false }, ready: ["ready:test"], count: 0 });
      expect(project).toHaveBeenCalledWith({ db, quoteId: 5, funnelId: 7, variantId: 9 });
    }
    expect(hidden).toHaveBeenCalledWith("author-only");
    expect(broken).not.toHaveBeenCalled();
  });

  it("skips quote settings for a config projector alone and omits an empty result", async () => {
    const prepare = vi.spyOn(db, "prepare");
    registerDynConfigProjector({ lane: "f", project: async () => ({}) });
    expect(await config()).not.toHaveProperty("dyn");
    expect(prepare.mock.calls.filter(([query]) => query.includes("FROM leadgen_dyn_quote_settings"))).toHaveLength(0);
  });
});
