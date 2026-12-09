import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent, renderSectionComponents } from "../src/public/leadgen/components/presets";
import { toPublicComponent, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign as design } from "../src/public/leadgen/designs/default-funnel/tokens";
import * as l3 from "../src/public/leadgen/dynamic/l3";
import { __resetDynamicRegistryForTests, dynOptionGroups, registerDynamicLanes, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { parseDom } from "./helpers/leadgen-visible-paint";

beforeAll(() => registerDynamicLanes([l3]));
afterAll(__resetDynamicRegistryForTests);

const copy = "Keep <this> & save now, previously full price.";
const highlight = {
  words: ["<this>", "save", "save now"], struck: ["full price"], colours: { "save now": "brand_secondary" },
};
const ctx = {
  headline_text: `Section title — ${copy}`,
  subheadline_text: `Section subtitle — ${copy}`,
  design_overrides: { palette: { brand_secondary: "#284569" } },
};

function withDyn(node: LeadgenComponentNode, dyn: Record<string, unknown>): LeadgenComponentNode {
  return { ...node, props: { ...node.props, dyn } };
}

const cases = [
  { type: "QuestionHeadline", label: "Headline", tag: "h1", bind: "section_headline", column: ctx.headline_text },
  { type: "Subheadline", label: "Subheadline", tag: "p", bind: "section_subheadline", column: ctx.subheadline_text },
] as const;

describe.each(cases)("$label Highlight words", ({ type, label, tag, bind, column }) => {
  const unbound: LeadgenComponentNode = { type, question_id: "title", props: { text: copy } };
  const bound: LeadgenComponentNode = { type, question_id: "title", bind };

  it("saves Text's phrase settings and keeps the phrases out of the public config", () => {
    for (const node of [unbound, bound]) {
      const picked = withDyn(node, { highlight });
      expect(validateSectionContent({ components: [picked] }).errors).toEqual([]);
      expect(toPublicComponent(picked)).toEqual(toPublicComponent(node));
    }
  });

  it.each([["part text", unbound, copy], ["section column", bound, column]] as const)(
    "draws the %s with the same bold, theme-coloured and struck phrases as Text", (_source, node, text) => {
      const reference = renderSectionComponents([{
        type: "TextBlock", question_id: "reference", props: { role: "body", text, dyn: { highlight } },
      }], design, ctx);
      const inner = reference.match(/<p\b[^>]*>(.*?)<\/p>/s)![1]!;
      expect(inner).toContain("&lt;this&gt;</strong> &amp;");
      expect(inner).toContain(ctx.design_overrides.palette.brand_secondary);
      expect(inner).toContain("full price</s>");
      expect(renderSectionComponents([withDyn(node, { highlight })], design, ctx)).toContain(`>${inner}</${tag}>`);
    },
  );

  it("preserves the rendered bytes and public config for an absent or Plain look", () => {
    for (const node of [unbound, bound]) {
      for (const dyn of [{}, { text_look: {} }, { text_look: { look: "plain" } }]) {
        const plain = withDyn(node, dyn);
        expect(validateSectionContent({ components: [plain] }).errors).toEqual([]);
        expect(renderSectionComponents([plain], design, ctx)).toBe(renderSectionComponents([node], design, ctx));
        expect(toPublicComponent(plain)).toEqual(toPublicComponent(node));
      }
    }
  });

  it("keeps a missing bound column empty even with stale part text and saved phrases", () => {
    const stale = withDyn({ ...bound, props: { text: copy } }, { highlight });
    expect(renderComponent(stale, design)).toBe(renderComponent(bound, design));
    expect(renderSectionComponents([stale], design, { ...ctx, headline_text: "", subheadline_text: null }))
      .toBe(renderSectionComponents([bound], design, { ...ctx, headline_text: "", subheadline_text: null }));
  });

  it("names the component's text box when the combined phrase limit is exceeded", () => {
    const words = Array.from({ length: 20 }, (_, index) => `word ${index}`);
    const picked = withDyn(unbound, { highlight: { words, struck: ["one more"] } });
    expect(validateSectionContent({ components: [picked] }).errors).toContainEqual(expect.objectContaining({
      path: "components[0].props.dyn.highlight.words", message: expect.stringContaining(label),
    }));
  });
});

const headline: LeadgenComponentNode = { type: "QuestionHeadline", question_id: "headline", props: { text: copy } };
const subheadline: LeadgenComponentNode = { ...headline, type: "Subheadline" };

describe("Headline Look", () => {
  it("draws the full-width band in the theme colours and keeps highlights inside it", () => {
    const band = withDyn(headline, { text_look: { look: "band" }, highlight });
    const html = renderComponent(band, design);
    const [root] = parseDom(html);
    expect(root?.tag).toBe("h1");
    expect(Object.fromEntries(root!.inline)).toMatchObject({
      width: "100%", "box-sizing": "border-box", background: "var(--lg-dyn-role-brand_primary)",
      color: "var(--lg-dyn-role-button_primary_text)", padding: expect.stringContaining("var(--lg-space-"),
      "border-radius": expect.stringContaining("var(--lg-radius-"),
    });
    const highlighted = renderComponent(withDyn(headline, { highlight }), design);
    expect(html.slice(html.indexOf(">"))).toBe(highlighted.slice(highlighted.indexOf(">")));
  });

  it("saves a band and enables its theme role variables without a part pack", () => {
    const band = withDyn(headline, { text_look: { look: "band" } });
    expect(validateSectionContent({ components: [band] }).errors).toEqual([]);
    const config = { sections: [{ components: [toPublicComponent(band)] }] } as LeadgenPublicConfig;
    expect(usesDynamic(config)).toBe(true);
    expect(dynOptionGroups().find(group => group.key === "text_look")?.packs).toEqual([]);
  });

  it("accepts Strong on Subheadline and rejects looks outside each part's enum", () => {
    expect(validateSectionContent({ components: [withDyn(subheadline, { text_look: { look: "strong" } })] }).errors).toEqual([]);
    for (const [node, look] of [[headline, "strong"], [headline, "line_under"], [subheadline, "band"]] as const) {
      const invalid = withDyn(node, { text_look: { look } });
      expect(validateSectionContent({ components: [invalid] }).errors).toContainEqual(expect.objectContaining({
        path: "components[0].props.dyn.text_look.look",
      }));
      expect(renderComponent(invalid, design)).toBe(renderComponent(node, design));
    }
  });
});
