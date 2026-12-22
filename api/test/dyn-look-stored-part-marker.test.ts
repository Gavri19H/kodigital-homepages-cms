import { Hono } from "hono";
import { expect, it } from "vitest";
import { locatePart } from "../src/admin/leadgen/looks-copy/save-plan";
import { renderComposedVariantPreview } from "../src/admin/leadgen/quotes-handlers";
import type { Env } from "../src/env";
import type { DynamicComponentNode, LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents, renderSectionComponentsVisible } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { frameSourceOf, renderVariantSectionsHtml, resolveFrameComposition, serveFunnelShell } from "../src/public/leadgen/serve";
import type { PublicSiteVariables } from "../src/public/middleware";
import { withPlainMediaUrls } from "../src/public/templates/responsive-img";
import { buildEnv, makeFakeDb } from "./helpers/admin-test-kit";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { parseHtml, type MiniNode } from "./helpers/mini-dom";

const design = getFunnelDesign();
const baseCtx = { headline_text: "Title", subheadline_text: null };
const ctx = { ...baseCtx, dynamicVisitor: true };
const hidden = { dyn: { hidden: true } };
const condition = { when: "choice", op: "eq" as const, value: true };
const brand = { site_name: "Example", logo_url: "/media/logo.svg", tagline: null, legal_links: [], trust_logos: null };
const text = (question_id: string): LeadgenComponentNode =>
  ({ type: "TextBlock", question_id, props: { role: "body", text: question_id } });

// Check the actual root and its identity in the save path, including indices skipped in the DOM.
function checkParts(root: MiniNode, components: DynamicComponentNode[], expected: string[]) {
  const parts = root.querySelectorAll("[data-lg-part]");
  expect(parts.map(p => p.getAttribute("data-lg-part"))).toEqual(expected);
  for (const part of parts) {
    const [type, index] = part.getAttribute("data-lg-part")!.split(":");
    const stored = locatePart({ content_json: { components } }, type!, Number(index))?.node as DynamicComponentNode;
    expect(stored.type).toBe(part.getAttribute("data-component-type") ?? part.getAttribute("data-lg-dyn"));
    expect(part.getAttribute("data-question-id")).toBe(stored.question_id ?? null);
  }
}

// Drive both callers with the same in-memory rows, with no database or network reads.
async function pages(trees: DynamicComponentNode[][], options: { classic?: boolean; frame?: boolean } = {}) {
  const resolved = makeResolved(trees.map((_, i) => ({ public_id: "lgs_" + String(i).padStart(26, "0"), content_version: 1 })));
  const { quote, funnel, variant } = resolved;
  quote.public_id = "lgq_" + "0".repeat(26);
  funnel.public_id = "lgf_" + "0".repeat(26);
  variant.public_id = "lgn_" + "0".repeat(26);
  if (!options.classic) funnel.theme_json = JSON.stringify({ engine: "dyn" });
  if (options.frame) funnel.frame_config_json = JSON.stringify({ version: 1, template: "header-footer" });
  resolved.site_branding = brand;
  const sections = resolved.sections.map(({ section }, i) => {
    section.headline_text = ctx.headline_text;
    section.continue_mode = "button";
    section.content_json = JSON.stringify({ components: trees[i] });
    return section;
  });
  const app = new Hono<{ Bindings: Env; Variables: PublicSiteVariables }>();
  app.get("/lg", c => {
    c.set("siteContext", { siteId: "site-1", site_id: "site-1", hostname: "example.invalid", status: "active",
      vertical_slug: "health", content_version: 1, settings_version: 1 });
    return serveFunnelShell(c, null, { resolved, shell: { answerMapVersions: {}, themeRecord: null, clickEvents: false } });
  });
  const response = await app.request("/lg", {}, buildEnv(makeFakeDb().db));
  expect(response.status).toBe(200);
  const preview = renderComposedVariantPreview({ quote, funnel, variant, sections, siteBranding: brand, mode: "section" });
  expect(sections.map(s => s.content_json)).toEqual(trees.map(components => JSON.stringify({ components })));
  const frame = resolveFrameComposition(frameSourceOf(resolved), design);
  const unmarked = renderVariantSectionsHtml(resolved.sections, frame?.effectiveTokens.design ?? design,
    frame?.frame ?? null, frame?.effectiveTokens.theme_controls, null, options.classic ? undefined : brand);
  expect(unmarked).not.toContain("data-lg-part=");
  expect(preview!.html!).not.toContain("data-lg-part=");
  function readSections(html: string) {
    expect(html.replace(/ data-lg-part="[^"]+"/g, "")).toContain(unmarked);
    const drawn = parseHtml(html).querySelectorAll("section[data-lg-section]");
    expect(drawn).toHaveLength(trees.length);
    return drawn;
  }
  return [readSections(await response.text()), readSections(preview!.html!)] as const;
}

it("marks full and filtered visitor roots, including grid children and deferred controls, and leaves Studio and Play unmarked", () => {
  const nodes: LeadgenComponentNode[] = [
    { type: "Stack", question_id: "group", children: [
      { type: "QuestionGrid", question_id: "grid", children: [
        { type: "FreeTextQuestion", question_id: "first", conditional: condition },
        { type: "FreeTextQuestion", question_id: "last", props: { label: "Value" } },
      ] },
      { type: "Spacer", question_id: "space" },
      { type: "Spacer", question_id: "hidden", props: hidden },
      { type: "ContinueButton", question_id: "next" },
      text("after"),
    ] },
  ];
  const settings = { ...ctx, continue_placement: "below_unit" as const };
  const ids = new Set(["last", "space", "after", "next"]);
  const tail = ["FreeTextQuestion:1", "Spacer:0", "TextBlock:0", "ContinueButton:0"];
  for (const [draw, expected] of [
    [renderSectionComponents(nodes, design, settings), ["Stack:0", "QuestionGrid:0", "FreeTextQuestion:0", ...tail]],
    [renderSectionComponentsVisible(nodes, design, ids, settings), ["Stack:0", "QuestionGrid:0", ...tail]],
  ] as const) {
    const root = parseHtml(draw);
    checkParts(root, nodes, [...expected]);
    expect(root.querySelector('.lg-qgrid-q input[data-lg-part="FreeTextQuestion:1"]')).toBeTruthy();
    expect(root.querySelector('.lg-continue-slot button[data-lg-part="ContinueButton:0"]')).toBeTruthy();
  }
  const fallback = parseHtml(renderSectionComponentsVisible(nodes, design, new Set(), { ...ctx, continue_placement: "below_unit" }));
  checkParts(fallback, nodes, ["Stack:0", "QuestionGrid:0"]);
  expect(fallback.querySelector("[data-lg-continue]")?.hasAttribute("data-lg-part")).toBe(false);
  const studio = { ...baseCtx, picture_branding: brand, studio_hidden_buttons: true, preview: { studio: true, runtime: false } };
  const canvas = withPlainMediaUrls(() => renderSectionComponentsVisible(nodes, design, ids, studio));
  expect(canvas).toContain("data-lg-studio-hidden");
  expect(canvas).not.toContain("data-lg-part=");
  const play = withPlainMediaUrls(() =>
    renderSectionComponents(nodes, design, { ...baseCtx, picture_branding: brand, preview: { studio: true, runtime: true } }));
  expect(play).toContain('data-question-id="first"');
  expect(play).not.toContain("data-lg-part=");
});

it("counts mixed types in stored pre-order before frame filtering and preserves dynamic IDs and looks", async () => {
  const nodes = [
    { type: "BackgroundPanel", question_id: "frame", children: [text("omitted")] },
    { type: "Stack", question_id: "outer", children: [
      text("one"), { type: "Stack", question_id: "inner", children: [
        { type: "BigNumber", props: { number: { num: 7 } } },
        { type: "TextBlock", question_id: "two", look: { headline: { "text.size": 24 } },
          props: { dyn: { spacing: { space_above_below: "none" } } } },
      ] },
    ] },
    text("three"),
  ];
  const [[root]] = await pages([nodes], { frame: true });
  checkParts(root!, nodes, ["Stack:0", "TextBlock:1", "Stack:1", "BigNumber:0", "TextBlock:2", "TextBlock:3"]);
  expect(root!.querySelector('[data-lg-part="BigNumber:0"]')?.getAttribute("data-lg-dyn-id")).toBe("p2");
  expect(root!.querySelector('[data-lg-part="TextBlock:2"]')?.getAttribute("data-lg-look")).toMatch(/^[a-f0-9]{12}$/);
  expect(root!.querySelector('[data-lg-part="TextBlock:2"]')?.getAttribute("data-lg-part-space")).toBe("0px");
});

it("keeps later positions when an earlier conditional branch disappears and a hidden group is skipped", () => {
  const nodes: LeadgenComponentNode[] = [
    { type: "Stack", question_id: "hidden", props: hidden, children: [text("skipped")] },
    { type: "Stack", question_id: "shown", children: [{ ...text("early"), conditional: condition }, text("late")] },
  ];
  const before = JSON.stringify(nodes);
  for (const [ids, expected] of [
    [["early", "late"], ["Stack:1", "TextBlock:1", "TextBlock:2"]],
    [["late"], ["Stack:1", "TextBlock:2"]],
  ] as const) {
    const html = renderSectionComponentsVisible(nodes, design, new Set(ids), ctx);
    checkParts(parseHtml(html), nodes, [...expected]);
  }
  expect(JSON.stringify(nodes)).toBe(before);
});

it("restarts each type in every section of the visitor shell and keeps the composed preview unmarked", async () => {
  const first = [text("one"), text("two")], second = [text("three")];
  const [[a, b]] = await pages([first, second]);
  checkParts(a!, first, ["TextBlock:0", "TextBlock:1"]);
  checkParts(b!, second, ["TextBlock:0"]);
});

it("marks the branded picture root at its original position without changing its image", async () => {
  const nodes: LeadgenComponentNode[] = [
    { type: "ImageBlock", question_id: "hidden", props: hidden },
    { type: "ImageBlock", question_id: "logo", props: { source: "auto_logo" } },
  ];
  const [[root]] = await pages([nodes]);
  checkParts(root!, nodes, ["ImageBlock:1"]);
  expect(root!.querySelector('[data-lg-part="ImageBlock:1"] img')?.getAttribute("alt")).toBe(brand.site_name);
  const branded = renderSectionComponents(nodes, design, { ...baseCtx, picture_branding: brand });
  expect(branded).not.toContain("data-lg-part=");
});

it("keeps classic section bytes unchanged and never selects the engine from a look", async () => {
  const nodes = [text("plain")];
  const original = '<div class="lg-question-card"><p class="lg-text-body" data-component-type="TextBlock" data-question-id="plain">plain</p></div>';
  for (const [root] of await pages([nodes], { classic: true })) expect(root!.innerHTML).toBe(original);
  const styled = [{ type: "QuestionHeadline", question_id: "title", look: { headline: { "text.size": 24 } } }];
  for (const [root] of await pages([styled], { classic: true })) {
    expect(root!.querySelector("[data-lg-look]")).toBeTruthy();
    expect(root!.querySelector("[data-lg-part]")).toBeNull();
  }
});
