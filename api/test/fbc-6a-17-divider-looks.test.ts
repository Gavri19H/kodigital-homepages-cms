import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { projectSectionComponents, toPublicComponent, type LeadgenPublicConfig, type PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import * as l3 from "../src/public/leadgen/dynamic/l3";
import { __resetDynamicRegistryForTests, packsFor, registerDynamicLanes, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { visiblePage } from "./helpers/leadgen-visible-paint";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const design = getFunnelDesign();
let pack: string;
beforeAll(async () => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l3]);
  pack = (await buildDynamicRuntime()).packs.l3!.js;
});
afterAll(__resetDynamicRegistryForTests);

function spacer(look?: Record<string, unknown>, variant = "line", id = "divider"): LeadgenComponentNode {
  return { type: "Spacer", question_id: id, props: { variant, ...(look && { dyn: { divider_look: look } }) } };
}

function visit(...nodes: LeadgenComponentNode[]) {
  const components = projectSectionComponents(nodes);
  const config = { sections: [{ components }] } as LeadgenPublicConfig;
  const html = nodes.map(node => renderComponent(node, design)).join("");
  const document = miniDocument(`<html><head></head><body><section>${html}</section></body></html>`);
  const section = document.querySelector("section")!;
  type Hooks = { decorateComponent?(component: PublicSectionComponent, root: MiniNode): void };
  const register = vi.fn<(lane: string, hooks: Hooks) => void>();
  runInNewContext(pack, { document, window: { __LG_DYN__: { register } } });
  function decorate() {
    for (const component of components) {
      if (!component.dyn) continue;
      const root = section.querySelector(`[data-question-id="${component.question_id}"]`)!;
      for (const [, hooks] of register.mock.calls) hooks.decorateComponent?.(component, root);
    }
  }
  decorate();
  const css = document.head!.textContent;
  return { config, html, section, css, decorate, painted: visiblePage(css, section.innerHTML).visible };
}

describe("Divider line settings", () => {
  it("centres the trimmed word between equal strokes and exposes it as literal, muted text", () => {
    const word = '<b>or</b> & "then"';
    const node = spacer({ word_middle_line: "  " + word + "  " });
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    expect(toPublicComponent(node).dyn?.divider_look).toEqual({ word_middle_line: word });
    const { config, html, section, painted, decorate } = visit(node);
    expect(packsFor(config).first).toContain("l3");
    expect(html).not.toContain(word);
    const root = section.children[0]!;
    expect(root.hasAttribute("aria-hidden")).toBe(false);
    expect(root.textContent).toBe(word);
    expect(root.querySelector("b")).toBeNull();
    expect(root.innerHTML).toContain("&lt;b&gt;or&lt;/b&gt; &amp;");
    const row = root.children[0]!;
    expect(row.children.map(child => child.textContent)).toEqual(["", word, ""]);
    const [, track, left, label, right] = painted;
    expect(track!.style.get("display")?.value).toBe("flex");
    for (const stroke of [left!, right!]) {
      expect(stroke.style.get("flex")?.value).toMatch(/^1( |$)/);
      expect(stroke.style.get("border-top")?.value).toBe(design.cardPanel.border);
    }
    expect(label!.style.get("color")?.value).toContain("text_muted");
    const firstVisit = section.innerHTML;
    decorate();
    expect(section.innerHTML).toBe(firstVisit);
  });

  it.each([
    ["thin", "1px", "solid"], ["thick", "3px", "solid"], ["dashed", "1px", "dashed"],
  ])("applies the %s stroke without a word", (line, width, style) => {
    const node = spacer({ line });
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    const { section, painted } = visit(node);
    expect(section.children[0]!.getAttribute("aria-hidden")).toBe("true");
    expect(painted).toHaveLength(2);
    const stroke = painted[1]!.style;
    expect(stroke.get("border-top-width")?.value).toBe(width);
    expect(stroke.get("border-top-style")?.value).toBe(style);
    expect(stroke.get("border-top-color")?.value).toContain("role-border");
  });

  it.each([["full", "100%"], ["short_centred", "50%"]])("applies %s width to an unlabelled line", (line_width, width) => {
    const node = spacer({ line_width });
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    const stroke = visit(node).painted[1]!.style;
    expect(stroke.get("width")?.value).toBe(width);
    if (line_width === "short_centred") expect(stroke.get("margin-inline")?.value).toBe("auto");
  });

  it("centres the whole short divider and keeps the picked line colour on both dashed strokes", () => {
    const look = { word_middle_line: "or", line: "dashed", line_width: "short_centred", line_colour: "accent" };
    const node = spacer(look);
    const plain = spacer(undefined, "line", "next");
    expect(validateSectionContent({ components: [node, plain] }).errors).toEqual([]);
    expect(toPublicComponent(node).dyn?.divider_look).toEqual(look);
    const { painted, section } = visit(node, plain);
    const [, track, left, label, right, , nextStroke] = painted;
    expect(track!.style.get("width")?.value).toBe("50%");
    expect(track!.style.get("margin-inline")?.value).toBe("auto");
    for (const stroke of [left!, right!]) {
      expect(stroke.style.get("border-top-style")?.value).toBe("dashed");
      expect(stroke.style.get("border-top-color")?.value).toBe("var(--lg-dyn-role-accent)");
    }
    expect(label!.style.get("color")?.value).toContain("text_muted");
    expect(section.children[1]!.getAttribute("aria-hidden")).toBe("true");
    expect(nextStroke!.style.get("border-top")?.value).toBe(design.cardPanel.border);
    expect(nextStroke!.style.has("border-top-color")).toBe(false);
  });

  it("preserves the original strings and classic pack selection for an absent or empty look", () => {
    const originalLine = '<div class="lg-spacer lg-spacer-line" data-component-type="Spacer" data-question-id="divider"' +
      ` style="height:${design.spacer.sizeM};display:flex;align-items:center" aria-hidden="true"><span style="width:100%;border-top:${design.cardPanel.border}"></span></div>`;
    const originalGap = '<div class="lg-spacer" data-component-type="Spacer" data-question-id="gap"' +
      ` style="height:${design.spacer.sizeM}" aria-hidden="true"></div>`;
    for (const look of [undefined, {}, { word_middle_line: "   " }]) {
      const nodes = [spacer(look), spacer(undefined, "gap", "gap")];
      expect(validateSectionContent({ components: nodes }).errors).toEqual([]);
      const { config, html, section, css } = visit(...nodes);
      expect(html).toBe(originalLine + originalGap);
      expect(section.innerHTML).toBe(html);
      expect(css).toBe("");
      expect(usesDynamic(config)).toBe(false);
      expect(packsFor(config)).toEqual({ first: [], later: [] });
    }
  });

  it("accepts 40 Unicode characters after trimming", () => {
    const word = "🍊".repeat(40);
    const node = spacer({ word_middle_line: " " + word + " " });
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    expect(visit(node).section.textContent).toBe(word);
  });

  it.each([
    ["word_middle_line", 3, "Word in the middle of the line"],
    ["word_middle_line", "🍊".repeat(41), "40"],
    ["line", "double", "Line"], ["line_width", "narrow", "Line width"],
  ])("rejects an invalid %s and keeps a valid sibling setting", (key, value, message) => {
    const node = spacer({ [key]: value, line_colour: "accent" });
    expect(validateSectionContent({ components: [node] }).errors).toEqual([expect.objectContaining({
      path: `components[0].props.dyn.divider_look.${key}`, message: expect.stringContaining(String(message)),
    })]);
    expect(toPublicComponent(node).dyn?.divider_look).toEqual({ line_colour: "accent" });
  });

  it("names each unavailable control on Empty space and never draws a line there", () => {
    const gap = spacer({ word_middle_line: "or", line: "thick", line_width: "short_centred", line_colour: "accent" }, "gap");
    const { errors } = validateSectionContent({ components: [gap] });
    for (const [key, label] of Object.entries({
      word_middle_line: "Word in the middle of the line", line: "Line", line_width: "Line width", line_colour: "Line colour",
    })) {
      const issue = errors.find(item => item.path === `components[0].props.dyn.divider_look.${key}`);
      expect(issue?.message).toContain(label);
      expect(issue?.message).toMatch(/divider line/i);
    }
    expect(toPublicComponent(gap).dyn).toBeUndefined();
    const { config, section, css } = visit(gap);
    expect(section.innerHTML).toBe(renderComponent(spacer(undefined, "gap"), design));
    expect(section.querySelector("span")).toBeNull();
    expect(usesDynamic(config)).toBe(false);
    expect(css).toBe("");
  });
});
