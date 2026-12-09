import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import {
  parseSectionComponents, projectSectionComponents, type LeadgenPublicConfig, type PublicSectionComponent,
} from "../src/public/leadgen/config-dto";
import { DEFAULT_FUNNEL_SCOPE, funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { LG_BANNERS_MOUNT_HTML, renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame } from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { FUNNEL_TOKEN_ROLES, resolveTokens } from "../src/public/leadgen/designs/theme";
import * as l3 from "../src/public/leadgen/dynamic/l3";
import { __resetDynamicRegistryForTests, packsFor, registerDynamicLanes, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { renderVariantSectionsHtml } from "../src/public/leadgen/serve";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { parseDom, visiblePage } from "./helpers/leadgen-visible-paint";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const design = getFunnelDesign();
let l3Pack: string;
beforeAll(async () => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l3]);
  l3Pack = (await buildDynamicRuntime()).packs.l3!.js;
});
afterAll(__resetDynamicRegistryForTests);

function save(...components: LeadgenComponentNode[]) {
  expect(validateSectionContent({ components }).errors).toEqual([]);
  return parseSectionComponents(JSON.stringify({ components }));
}

function config(nodes: LeadgenComponentNode[]) {
  return { sections: [{ components: projectSectionComponents(nodes) }] } as LeadgenPublicConfig;
}

function layout(type: "Columns" | "Stack", props: Record<string, unknown>): LeadgenComponentNode {
  return { type, question_id: "layout", props, children: [
    { type: "TextBlock", question_id: "left", props: { text: "Left" } },
    { type: "TextBlock", question_id: "right", props: { text: "Right" } },
  ] };
}

describe("Columns alignment and spacing", () => {
  it.each([
    ["start", "xs"], ["center", "s"], ["end", "m"], ["stretch", "l"], ["center", "xl"],
  ])("aligns grid items at %s and uses Group's %s gap", (align, gap) => {
    const columns = save(layout("Columns", { align, gap }))[0]!;
    const group = save(layout("Stack", { align, gap }))[0]!;
    const grid = parseDom(renderComponent(columns, design))[0]!;
    const groupGap = parseDom(renderComponent(group, design))[0]!.inline.get("gap");
    expect(grid.inline.get("align-items")).toBe(align);
    expect(groupGap).toBeDefined();
    expect(grid.inline.get("gap")).toBe(groupGap);
    expect(usesDynamic(config([columns]))).toBe(false);
  });

  it.each([
    ["align", "end", "align-items", "end"],
    ["gap", "m", "gap", design.stack.gapM],
  ])("applies only the stored %s inside the existing full-width desktop rule", (key, pick, property, value) => {
    const nodes = save(layout("Columns", { [key]: pick }));
    const tokens = resolveTokens(design, { palette: { page_background: "#1C1F2F" } });
    const frame = effectiveFrame("centered").frame;
    const { sections } = makeResolved([{ public_id: "lgs_columns", content_version: 1 }]);
    sections[0]!.section.content_json = JSON.stringify({ components: nodes });
    const html = renderQuoteFrame({
      frame, effectiveTokens: tokens, bannersMountHtml: LG_BANNERS_MOUNT_HTML, sectionCount: 1,
      root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 },
      sectionsHtml: renderVariantSectionsHtml(sections, tokens.design, frame, tokens.theme_controls),
    });
    const grid = miniDocument(html).querySelector(".lg-frame-slot--w-m .lg-question-card .lg-columns")!;
    expect(grid.parentNode!.classList.contains("lg-question-card")).toBe(true);
    expect(grid.getAttribute("style")).toBe(property + ":" + value);
    expect(packsFor(config(nodes))).toEqual({ first: [], later: [] });
    const css = funnelChromeCss(tokens.design, DEFAULT_FUNNEL_SCOPE, { frameRegions: true });
    const breakpoint = tokens.design.breakpoints.desktopMin;
    const desktop = css.split("\n").find(line => line.startsWith(`@container lg-page (min-width: ${breakpoint})`));
    expect(Number.parseInt(breakpoint)).toBeLessThanOrEqual(1280);
    expect(desktop).toContain(".lg-columns");
    expect(desktop).toContain("width:100cqi");
  });

  it("preserves the complete class-driven Columns markup when both settings are absent", () => {
    const node = save(layout("Columns", { ratio: "60/40", mobile: "keep" }))[0]!;
    const children = node.children!.map(child => renderComponent(child, design)).join("");
    expect(renderComponent(node, design)).toBe(
      '<div class="lg-columns" data-component-type="Columns" data-question-id="layout" data-ratio="60/40" data-mobile="keep">' +
      children + "</div>",
    );
  });

  it.each([
    ["align", "middle", "Start, Center, End or Stretch to fill"],
    ["gap", "huge", "Extra small, Small, Medium, Large or Extra large"],
  ])("names the allowed choices for an invalid %s", (key, value, choices) => {
    const { errors } = validateSectionContent({ components: [layout("Columns", { [key]: value })] });
    expect(errors).toEqual([expect.objectContaining({ path: "components[0].props." + key, message: expect.stringContaining(choices) })]);
  });
});

function divider(question_id: string, line_colour?: unknown, variant = "line"): LeadgenComponentNode {
  return { type: "Spacer", question_id, props: {
    variant, ...(line_colour !== undefined && { dyn: { divider_look: { line_colour } } }),
  } };
}

function decorate(nodes: LeadgenComponentNode[]) {
  const html = nodes.map(node => renderComponent(node, design)).join("");
  const document = miniDocument(`<html><head></head><body><section>${html}</section></body></html>`);
  const section = document.querySelector("section")!;
  type Hooks = { decorateComponent?(component: PublicSectionComponent, el: MiniNode): void };
  const register = vi.fn<(lane: string, hooks: Hooks) => void>();
  runInNewContext(l3Pack, { window: { __LG_DYN__: { register } }, document });
  for (const component of projectSectionComponents(nodes)) {
    if (!component.dyn) continue;
    const root = section.querySelector(`[data-question-id="${component.question_id}"]`)!;
    for (const [, hooks] of register.mock.calls) hooks.decorateComponent?.(component, root);
  }
  return { css: document.head!.textContent, html: section.innerHTML };
}

describe("Divider line colour", () => {
  it("draws each picked theme role on its own line and preserves an adjacent uncoloured divider", () => {
    const nodes = save(...FUNNEL_TOKEN_ROLES.map(role => divider("line_" + role, role)), divider("plain"));
    expect(packsFor(config(nodes)).first).toContain("l3");
    const { css, html } = decorate(nodes);
    // The preset puts a border-top shorthand inline, so the pack's colour must take priority.
    expect(css).toMatch(/border-top-color:[^;}]+!important/);
    const spans = visiblePage(css, html).visible.filter(el => el.tag === "span");
    expect(spans).toHaveLength(nodes.length);
    for (const [index, role] of FUNNEL_TOKEN_ROLES.entries()) {
      expect(spans[index]!.style.get("border-top-color")?.value).toBe(`var(--lg-dyn-role-${role})`);
    }
    expect(spans.at(-1)!.style.has("border-top-color")).toBe(false);
    expect(spans.at(-1)!.style.get("border-top")?.value).toBe(design.cardPanel.border);
  });

  it("keeps the original divider and empty spacer when no colour is picked", () => {
    const nodes = save(divider("plain"), divider("space", undefined, "gap"));
    expect(usesDynamic(config(nodes))).toBe(false);
    const { html, css } = decorate(nodes);
    expect(css).toBe("");
    expect(html).toBe(
      '<div class="lg-spacer lg-spacer-line" data-component-type="Spacer" data-question-id="plain"' +
      ` style="height:${design.spacer.sizeM};display:flex;align-items:center" aria-hidden="true"><span style="width:100%;border-top:${design.cardPanel.border}"></span></div>` +
      `<div class="lg-spacer" data-component-type="Spacer" data-question-id="space" style="height:${design.spacer.sizeM}" aria-hidden="true"></div>`,
    );
  });

  it.each([
    ["line", "#cc0044", /theme colour/i], ["gap", "accent", /divider line/i],
  ] as const)("rejects %s with colour %s at the stored field and omits it from the visitor page", (variant, colour, message) => {
    const node = divider("invalid", colour, variant);
    expect(validateSectionContent({ components: [node] }).errors).toEqual([expect.objectContaining({
      path: "components[0].props.dyn.divider_look.line_colour", message: expect.stringMatching(message),
    })]);
    expect(usesDynamic(config([node]))).toBe(false);
    expect(renderComponent(node, design)).toBe(renderComponent(divider("invalid", undefined, variant), design));
  });
});
