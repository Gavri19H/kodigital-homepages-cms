import { createHash } from "node:crypto";
import { beforeAll, expect, it } from "vitest";
import { flattenComponents, type LeadgenComponentNode as Part } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { parseSectionComponents, parseSectionDesignOverrides, projectSectionComponents } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign as base } from "../src/public/leadgen/designs/default-funnel/tokens";
import { resolveTokens, type ThemeRecord } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { PICTURE_LOOKS } from "../src/public/leadgen/dynamic/r6-p01/answer-style-css";
import themes from "./fixtures/prod-config-fixture/kv/lg-funnel-themes.json";
import funnels from "./fixtures/prod-config-fixture/leadgen_funnels.json";
import links from "./fixtures/prod-config-fixture/leadgen_funnel_variant_sections.json";
import variants from "./fixtures/prod-config-fixture/leadgen_funnel_variants.json";
import sections from "./fixtures/prod-config-fixture/leadgen_sections.json";
import { walkFit } from "./fixtures/prod-config-fixture/r7-render.json";

beforeAll(ensureDynamicRegistered);

const grids = ["ButtonAnswerGroup", "TwoButtonYesNo", "IconCardAnswerGrid", "ImageCardAnswerGrid", "MultiChoiceCardGroup"];
function answers(row: typeof sections[number]) {
  return flattenComponents(parseSectionComponents(row.content_json!)).filter(part => grids.includes(part.type));
}

// SHA-256 of the answer grids' entire HTML and public data, rendered on 77286fd3.
// Include the quote's first screen and every variant, counting shared sections once.
it.each([
  [16, 15, "db3c27b3137c1217d5ca85053aa1e166cfc9b7229f07ee5286fbb61f6195cdd4"],
  [17, 5, "d871eafab471faddf64a7657e6115f3eb5025dc34f3604992b168a0d6f22b6ce"],
  ["classic", 5, "29324ae534b6074577d75a3e32faa8c4217afff2d32d3fb25256cd449c368110"],
] as const)("%s matches the pre-LIVEFIX-3 answer renders with no gap setting", (quote, count, expected) => {
  const funnel = funnels.find(f => f.quote_id === quote);
  const ref = quote === "classic" ? null : JSON.parse(funnel!.theme_json!);
  const theme = ref && themes[ref.theme_id as keyof typeof themes];
  const tokens = resolveTokens(base, ref, null, theme);
  const ids = variants.filter(v => v.funnel_id === funnel?.id).map(v => v.id);
  const selected = quote === "classic" ? [3, 4, 6, 22, 40] : links
    .filter(link => link.quote_id === quote || (link.variant_id !== null && ids.includes(link.variant_id)))
    .map(link => link.section_id);
  const rendered = sections.filter(row => selected.includes(row.id)).flatMap(row => {
    const ctx = {
      headline_text: row.headline_text, subheadline_text: row.subheadline_text,
      theme_controls: tokens.theme_controls, design_overrides: parseSectionDesignOverrides(row.design_overrides_json),
      ...(quote !== "classic" && { picture_branding: null }),
    };
    return answers(row).map(part => {
      // Classic section 40 stores an explicit 2rem. Exercise its unset state.
      if (part.design_overrides) delete part.design_overrides.gridGap;
      expect(ctx.design_overrides?.gapDefault).toBeUndefined();
      return [renderSectionComponents([part], tokens.design as typeof base, ctx), projectSectionComponents([part], true)];
    });
  });
  expect(rendered).toHaveLength(count);
  expect(createHash("sha256").update(JSON.stringify(rendered)).digest("hex")).toBe(expected);
});

// Exercise every picture and multi-select layout under each saved theme and
// the classic renderer. Keep the original content, including nested media.
function layouts(part: Part): Part[] {
  const dyn = part.props?.dyn as Record<string, unknown> | undefined;
  const withDyn = (patch: object) => ({ ...part, props: { ...part.props, dyn: { ...dyn, ...patch } } });
  const choice = (look: string) => withDyn({ choice_look: { ...dyn?.choice_look as object, look } });
  const common = [part, choice("picture_right"), choice("list_circles"), choice("pills")];
  if (part.type === "ImageCardAnswerGrid") {
    return [...common, ...PICTURE_LOOKS.map(look => withDyn({ answer_style: { look } }))];
  }
  return [...common, choice("list_ticks"), withDyn({ multi_style: { buttons: true } }),
    ...[2, 3].map(columns => ({ ...part, design_overrides: { ...part.design_overrides, columns } }))];
}

// Each pin covers the absent renders and public data for all layouts on 77286fd3.
it.each([
  ["classic", "c657a911b210cce74ea44dd5851aae65278f75cba59fc8ed948a617f562c0290"],
  ["thm_new-theme", "7d2c5df70701ee7480fb99596f9b12ee9bd595adfa45c3379640e181b103cf94"],
  ["thm_new-theme-2", "1fca4e853bf93bae6bbadc86e8c5f0b739d675cd713e0cafb51c195af02c7482"],
  ["thm_new-theme-3", "463284bf732da88d837721ebb589e66158eae4104251727774e89b28fd1c9078"],
] as const)("%s keeps the 77286fd3 gap unless the section or part sets it", (id, expected) => {
  const theme = id === "classic" ? undefined : themes[id] as ThemeRecord;
  const tokens = resolveTokens(base, theme && { theme_id: id }, null, theme);
  const ctx = { headline_text: "", subheadline_text: null, theme_controls: tokens.theme_controls,
    ...(theme && { picture_branding: null }) };
  const cards = (part: Part) => part.type === "MultiChoiceCardGroup" ||
    (part.type === "ImageCardAnswerGrid" && part.props?.choice_source !== "vehicle");
  const parts = sections.flatMap(answers).filter(cards).flatMap(layouts);
  parts.push(...(Object.values(walkFit.answers) as Part[]).filter(cards));
  const hash = createHash("sha256");
  for (const original of parts) {
    const part = structuredClone(original);
    if (part.design_overrides) delete part.design_overrides.gridGap;
    const draw = (gridGap?: string, gapDefault?: string) => {
      const node = gridGap === undefined ? part : { ...part, design_overrides: { ...part.design_overrides, gridGap } };
      return renderSectionComponents([node], tokens.design as typeof base,
        { ...ctx, design_overrides: gapDefault ? { gapDefault } : null });
    };
    const dyn = part.props?.dyn as Record<string, unknown> | undefined;
    const label = JSON.stringify([part.question_id, dyn?.choice_look, dyn?.answer_style, dyn?.multi_style, part.design_overrides?.columns]);
    const absent = draw();
    hash.update(JSON.stringify([absent, projectSectionComponents([part], true)]));
    expect(absent, label).toContain("gap:0.5rem");
    expect(absent, label).toBe(draw("0.5rem"));
    expect(draw(undefined, "1.25rem"), label).toBe(absent.replace("gap:0.5rem", "gap:1.25rem"));
    expect(draw("0px", "1.25rem"), label).toBe(absent.replace("gap:0.5rem", "gap:0px"));
  }
  expect(hash.digest("hex")).toBe(expected);
});
