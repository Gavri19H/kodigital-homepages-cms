import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { buildDynamicPacks } from "../scripts/build-leadgen-runtime";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent, renderContinueButton, renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents, type LeadgenPublicConfig, type PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { resolveTokens, type ThemeButtonStyle, type ThemeJson } from "../src/public/leadgen/designs/theme";
import * as l3 from "../src/public/leadgen/dynamic/l3";
import * as l4 from "../src/public/leadgen/dynamic/l4";
import { __resetDynamicRegistryForTests, dynOptionGroups, packsFor, registerDynamicLanes, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { visiblePage } from "./helpers/leadgen-visible-paint";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const scope = '[data-funnel-design="default-funnel"]';
const fixture = new URL("./fixtures/leadgen-legacy-pin/legacy-variant-preview.json", import.meta.url);
const { config: legacy } = JSON.parse(readFileSync(fixture, "utf8")) as { config: LeadgenPublicConfig };
let packs: Awaited<ReturnType<typeof buildDynamicPacks>>;

beforeAll(async () => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l3, l4]);
  const root = fileURLToPath(new URL("../src/public/leadgen/dynamic", import.meta.url));
  packs = await buildDynamicPacks(root);
});
afterAll(__resetDynamicRegistryForTests);

function button(dyn?: Record<string, unknown>): LeadgenComponentNode {
  return { type: "ContinueButton", question_id: "next", props: {
    label: "Continue", loadingLabel: "Please wait", ...(dyn && { dyn }),
  } };
}

function configFor(node: LeadgenComponentNode): LeadgenPublicConfig {
  return { ...legacy, sections: [{ ...legacy.sections[0]!, components: projectSectionComponents([node]) }] };
}

function group() {
  const found = dynOptionGroups().find(def => def.key === "button_look");
  expect(found, "registered button_look option").toBeDefined();
  return found!;
}

type Hooks = { decorateComponent(part: PublicSectionComponent, el: MiniNode): void };

// Run the current pack on the real below-unit Continue. The paint helper resolves
// its stylesheet against the theme rules and the preset's inline label colour.
function mount(node: LeadgenComponentNode, theme: ThemeJson = {}, roleVars = "") {
  const design = resolveTokens(defaultFunnelDesign, theme).design as typeof defaultFunnelDesign;
  const markup = renderSectionComponents([node], design, {
    headline_text: "", subheadline_text: null, continue_placement: "below_unit",
  });
  const document = miniDocument(`<html><head></head><body><main data-funnel-design="default-funnel" style="${roleVars}">${markup}</main></body></html>`);
  const el = document.querySelector("button")!;
  const part = projectSectionComponents([node])[0]!;
  const register = vi.fn<(lane: string, hooks: Hooks) => void>();
  // Keep the desktop theme rules in source order before the late-loaded pack.
  const chrome = funnelChromeCss(design, scope).split("\n@media")[0]!;
  const paint = () => {
    const sheet = document.head!.textContent.replace(/\s+/g, " ").replace(/}/g, "}\n");
    return visiblePage([chrome, sheet].join("\n"), document.body!.innerHTML).visible;
  };
  runInNewContext(packs.l4!.js, { window: { __LG_DYN__: { register } }, document,
    getComputedStyle: () => ({ minHeight: design.primaryButton.minHeight }) });
  const decorate = () => register.mock.calls[0]![1].decorateComponent(part, el);
  return { document, el, part, decorate, paint };
}

it("opens an untouched Continue with the same bytes and the classic engine", () => {
  for (const fill of ["fill", "outline", "soft"] as const) {
    const design = resolveTokens(defaultFunnelDesign, { button_defaults: { fill } }).design as typeof defaultFunnelDesign;
    for (const dyn of [undefined, {}, { button_look: {} }]) {
      const node = button(dyn);
      expect(renderComponent(node, design)).toBe(renderContinueButton(button(), design));
      const config = configFor(node);
      expect(config.sections[0]!.components[0]).not.toHaveProperty("dyn");
      expect(usesDynamic(config)).toBe(false);
      expect(packsFor(config)).toEqual({ first: [], later: [] });
    }
  }
});

it("leaves a button and its stylesheet alone when l4 loads for an existing action", () => {
  const node = button({ button_action: { do: "go_to", screen: "summary" } });
  const view = mount(node);
  expect(packsFor(configFor(node)).first).toContain("l4");
  const content = view.el.innerHTML;
  view.decorate();
  expect(view.el.innerHTML).toBe(content);
  expect(view.el.hasAttribute("data-l4-look")).toBe(false);
  expect(view.document.head!.textContent).not.toContain("data-l4-look");
});

it("registers just ContinueButton and publishes only authored fields", () => {
  const option = group();
  expect(option).toMatchObject({ lane: "l4", forTypes: ["ContinueButton"], packs: ["l4"] });
  const sub_line = "a".repeat(60);
  for (const value of [{ look: "fill" }, { sub_line }, { look: "text_link", sub_line }]) {
    const node = button({ button_look: value });
    expect(option.validate(value, node)).toEqual([]);
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    expect(option.project(value, node)).toEqual(value);
    expect(option.serverAttrs!(value, node)).toEqual(value.look ? { "data-l4-look": value.look } : {});
    const config = configFor(node);
    expect(config.sections[0]!.components[0]?.dyn).toEqual({ button_look: value });
    expect(packsFor(config).first).toContain("l4");
  }
  for (const value of [undefined, {}, { sub_line: "" }]) {
    expect(option.project(value, button())).toBeUndefined();
    expect(option.serverAttrs!(value, button())).toEqual({});
  }
});

it.each([
  [null, ""], [[], ""], [{ look: "filled" }, "look"], [{ look: null }, "look"],
  [{ sub_line: 7 }, "sub_line"], [{ sub_line: "a".repeat(61) }, "sub_line"],
  [{ look: "outline", color: "red" }, "color"],
] as const)("rejects invalid stored settings %j at their field", (value, path) => {
  const node = button({ button_look: value });
  const option = group();
  expect(option.validate(value, node)).toContainEqual(expect.objectContaining({ path, message: expect.stringMatching(/\S/) }));
  expect(option.project(value, node)).toBeUndefined();
  expect(option.serverAttrs!(value, node)).toEqual({});
  expect(configFor(node).sections[0]!.components[0]).not.toHaveProperty("dyn");
  expect(renderComponent(node, defaultFunnelDesign)).toBe(renderContinueButton(button(), defaultFunnelDesign));
});

const darkRoles = "--lg-dyn-role-button_primary_bg:#91cfff;--lg-dyn-role-button_primary_text:#111722;" +
  "--lg-dyn-role-brand_primary:#a0d9ff;--lg-dyn-role-surface_wash:#293746;--lg-dyn-role-text_primary:#f0f5ff";

it.each([
  ["fill", "outline"], ["outline", "fill"], ["outline", "soft"], ["soft", "text_link"],
] as const)("paints a %s theme's Continue with its own %s look", (themeLook: ThemeButtonStyle, look) => {
  const node = button({ button_look: { look } });
  expect(group().validate({ look }, node)).toEqual([]);
  const view = mount(node, { button_defaults: { fill: themeLook } }, darkRoles);
  expect(view.el.getAttribute("data-btn-fill")).toBe(themeLook === "fill" ? null : themeLook);
  expect(view.el.getAttribute("data-l4-look")).toBe(look);
  view.decorate();
  const painted = view.paint();
  const style = painted.find(part => part.tag === "button")!.style;
  const background = style.get("background")?.value;
  if (look === "outline") {
    expect(background).toBe("transparent");
    expect(style.get("border")?.value).toMatch(/solid/);
    expect(style.get("color")?.value).toBe("#a0d9ff");
  } else if (look === "fill") {
    expect(background).toBe("#91cfff");
    expect(style.get("color")?.value).toBe("#111722");
    expect(style.get("border")?.value).toMatch(/^(0|none)$/);
  } else if (look === "soft") {
    expect(background).toBe("#293746");
    expect(style.get("color")?.value).toBe("#f0f5ff");
    expect(style.get("border")?.value).toMatch(/^(0|none)$/);
  } else {
    expect(background).toBe("transparent");
    expect(style.get("border")?.value).toMatch(/^(0|none)$/);
    expect(style.get("box-shadow")?.value ?? "none").toBe("none");
    expect(painted.find(part => part.classes.includes("lg-btn-label"))!.style.get("text-decoration")?.value).toContain("underline");
  }
  expect(view.el.hasAttribute("data-lg-continue")).toBe(true);
});

it("uses the dark theme palette when dynamic colour roles are absent", () => {
  const theme: ThemeJson = { palette: { page_background: "#151c24", card_background: "#1c2530",
    brand_primary: "#a0d9ff", surface_wash: "#293746", text_primary: "#f0f5ff" } };
  const view = mount(button({ button_look: { look: "outline" } }), theme);
  view.decorate();
  expect(view.paint().find(part => part.tag === "button")!.style.get("color")?.value).toBe("#a0d9ff");
  const soft = mount(button({ button_look: { look: "soft" } }), theme);
  soft.decorate();
  expect(soft.paint().find(part => part.tag === "button")!.style.get("background")?.value).toBe("#293746");
});

it.each([24, 64])("keeps a text link tappable at a theme height of %i px", height => {
  const view = mount(button({ button_look: { look: "text_link" } }), { button_defaults: { min_height_px: height } });
  view.decorate();
  const style = view.paint().find(part => part.tag === "button")!.style;
  expect(parseFloat(style.get("min-height")!.value)).toBeGreaterThanOrEqual(Math.max(height, 44));
});

it("adds one small plain-text line and keeps it visible through the loading label swap", () => {
  const sub_line = 'Takes <b>2</b> minutes & "one tap"';
  const view = mount(button({ button_look: { sub_line } }), { button_defaults: { fill: "outline" } });
  view.decorate();
  const label = view.el.querySelector(".lg-btn-label")!;
  expect(label.textContent).toBe("Continue");
  const line = view.el.all().find(part => part.textContent === sub_line);
  expect(line).toBeDefined();
  expect(view.el.innerHTML).toContain("&lt;b&gt;2&lt;/b&gt; minutes &amp;");
  expect(view.el.querySelector("b")).toBeNull();
  expect(view.el.hasAttribute("data-l4-look")).toBe(false);
  expect(view.el.getAttribute("data-btn-fill")).toBe("outline");
  view.el.setAttribute("data-loading", "true");
  label.textContent = view.el.getAttribute("data-loading-label")!;
  view.decorate();
  expect(label.textContent).toBe("Please wait");
  expect(view.el.all().filter(part => part.textContent === sub_line)).toEqual([line]);
  expect(view.document.head!.querySelectorAll("style")).toHaveLength(1);
  const painted = view.paint();
  expect(painted.find(part => part.tag === "button")!.style.get("flex-wrap")?.value).toBe("wrap");
  const paint = painted.find(part => part.text === sub_line);
  expect(paint).toBeDefined();
  expect(paint!.style.get("flex-basis")?.value).toBe("100%");
  expect(parseFloat(paint!.style.get("font-size")!.value)).toBeLessThan(1); // relative to the label (em)
  expect(Number(paint!.style.get("opacity")!.value)).toBeGreaterThan(0);
  expect(Number(paint!.style.get("opacity")!.value)).toBeLessThan(1);
  expect(paint!.style.get("color")?.value ?? "inherit").toBe("inherit");
  expect(view.el.all().indexOf(line!)).toBeGreaterThan(view.el.all().indexOf(label));
});

it("keeps the bottom stick positioning and click target when styling the same button", () => {
  for (const look of ["text_link", "fill"]) {
    const node = button({ stick: { to: "bottom" }, button_look: { look, sub_line: "Two minutes" } });
    const view = mount(node, { button_defaults: { fill: "outline" } }, darkRoles);
    const register = vi.fn<(lane: string, hooks: Hooks) => void>();
    runInNewContext(packs["l3-stick"]!.js, { window: { __LG_DYN__: { register } }, document: view.document });
    Object.assign(view.el, { dataset: {} });
    register.mock.calls[0]![1].decorateComponent(view.part, view.el);
    // L3 can measure the transparent theme outline before l4 decorates the button.
    view.el.setAttribute("data-lg-stick-active", "bottom");
    view.el.setAttribute("data-lg-stick-fixed", "bottom");
    view.el.setAttribute("data-lg-stick-surface", "");
    view.decorate();
    const painted = view.paint();
    const style = painted.find(part => part.tag === "button")!.style;
    expect(style.get("position")?.value).toBe("fixed");
    if (look === "fill") expect((style.get("background-color") ?? style.get("background"))?.value).toBe("#91cfff");
    expect(painted.find(part => part.text === "Two minutes")).toBeDefined();
    expect(view.el.getAttribute("type")).toBe("submit");
    expect(view.el.click().defaultPrevented).toBe(false);
  }
});
