import { afterAll, beforeAll, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import type { DynamicComponentNode } from "../src/public/leadgen/components/content-schema";
import { DEFAULT_FUNNEL_SCOPE, funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { LG_BANNERS_MOUNT_HTML, renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { frameSourceOf, renderVariantSectionsHtml, resolveFrameComposition } from "../src/public/leadgen/serve";
import { buildEnv, makeFakeDb } from "./helpers/admin-test-kit";
import { makeResolved } from "./helpers/leadgen-analytics-harness";

const design = getFunnelDesign();
const accent = "#34755C";
const parts: DynamicComponentNode[] = [
  { type: "FooterBar", question_id: "section_footer" },
  { type: "QuestionHeadline", question_id: "heading", bind: "section_headline", design_overrides: { featureColor: "accent" } },
  { type: "Stack", question_id: "group", children: [{ type: "FooterBar", question_id: "nested_footer" }] },
  { type: "StepIndicator", question_id: "section_steps" },
  { type: "TwoButtonYesNo", question_id: "insured", internal_field: "insured", answer_type: "boolean" },
  { type: "UnknownImportedPart", question_id: "imported" },
];

beforeAll(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

function fixture(framed: boolean, components = parts) {
  const resolved = makeResolved([{ public_id: "lgs_coverage", content_version: 1 }]);
  const { funnel, variant, quote, sections } = resolved;
  const section = sections[0]!.section;
  section.headline_text = "Coverage & cost";
  section.continue_mode = "button";
  section.content_json = JSON.stringify({ components });
  if (framed) {
    funnel.frame_config_json = JSON.stringify({ version: 1, template: "header-footer" });
    funnel.theme_json = JSON.stringify({ version: 1, palette: { accent } });
  }
  const { db } = makeFakeDb([
    { match: "FROM leadgen_funnels WHERE public_id", row: funnel },
    { match: "FROM leadgen_funnel_variants WHERE public_id", row: variant },
    { match: "FROM leadgen_quotes WHERE id", row: quote },
  ]);
  const composition = resolveFrameComposition(frameSourceOf(resolved), design);
  const live = renderVariantSectionsHtml(sections, composition?.effectiveTokens.design ?? design,
    composition?.frame ?? null, composition?.effectiveTokens.theme_controls);

  async function preview(extra: Record<string, unknown> = {}) {
    const response = await admin.request("/api/admin/leadgen/sections/preview", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        section_public_id: section.public_id, headline: section.headline_text,
        content_json: section.content_json, continue_mode: section.continue_mode,
        frame_context: { funnel_public_id: funnel.public_id, variant_public_id: variant.public_id },
        ...extra,
      }),
    }, buildEnv(db));
    const bytes = await response.text();
    expect(response.status, response.ok ? undefined : bytes).toBe(200);
    return bytes;
  }
  return { resolved, composition, live, preview };
}

function expectLiveSection(response: string, live: string) {
  const { preview } = JSON.parse(response) as { preview: { desktop: string; mobile: string } };
  // Take the original section bytes, including its wrapper, from each viewport.
  for (const html of [preview.desktop, preview.mobile]) {
    expect(html.match(/<section data-lg-section\b[\s\S]*?<\/section>/)?.[0]).toBe(live);
  }
}

it.each(["default", "dependency"])("matches the themed live section in the %s preview", async state => {
  const { live, preview } = fixture(true);
  expect(live).toContain(`color:${accent}`);
  expect(live).toContain('data-question-id="nested_footer"');
  expect(live).toContain('data-question-id="imported"');
  expect(live).not.toContain('data-question-id="section_footer"');
  expect(live).not.toContain('data-question-id="section_steps"');
  expectLiveSection(await preview({ match_live: true, sim: { state } }), live);
});

it("keeps the section's own frame parts when the funnel has no frame", async () => {
  const { composition, live, preview } = fixture(false);
  expect(composition).toBeNull();
  expect(live).toContain('data-question-id="section_footer"');
  expect(live).toContain('data-question-id="section_steps"');
  const matched = await preview({ match_live: true });
  expectLiveSection(matched, live);
  expect(matched).toBe(await preview());
});

it.each(["string", "object"])("preserves a dynamic part's positional ID in a %s draft", async shape => {
  const components = [parts[0]!, { type: "BigNumber", props: { number: { num: 42 } } }];
  const { live, preview } = fixture(true, components);
  expect(live).toContain('data-lg-dyn-id="p1"');
  const draft = shape === "object" ? { content: { components }, content_json: undefined } : {};
  expectLiveSection(await preview({ ...draft, match_live: true }), live);
});

it("returns the complete legacy Studio response unless match_live is the boolean true", async () => {
  const { composition, resolved, preview } = fixture(true);
  const { frame, effectiveTokens } = composition!;
  const { sections, funnel, variant, quote } = resolved;
  // This frame places Continue inside the unit. Rendering the unfiltered
  // section under its theme reproduces the existing Studio composition.
  const unfiltered = renderVariantSectionsHtml(sections, effectiveTokens.design, null, effectiveTokens.theme_controls);
  const html = renderQuoteFrame({
    frame, effectiveTokens, sectionsHtml: unfiltered, sectionCount: 1,
    bannersMountHtml: LG_BANNERS_MOUNT_HTML, adminPreview: true,
    root: { funnelId: funnel.public_id, funnelVariantId: variant.public_id, quoteId: quote.public_id, contentVersion: variant.content_version },
  });
  const legacy = JSON.stringify({ preview: {
    css: funnelChromeCss(effectiveTokens.design, DEFAULT_FUNNEL_SCOPE, { frameRegions: true }),
    desktop: html, mobile: html, component_count: parts.length, design_id: design.id, sim_state: "default",
  } });
  expect(await preview()).toBe(legacy);
  expect(await preview({ match_live: false })).toBe(legacy);
  expect(await preview({ match_live: "true" })).toBe(legacy);
});

it("keeps the standalone Studio response when no frame context is supplied", async () => {
  const { preview } = fixture(true);
  const standalone = await preview({ frame_context: undefined });
  expect(await preview({ frame_context: undefined, match_live: true })).toBe(standalone);
});
