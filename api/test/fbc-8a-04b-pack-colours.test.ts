import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { renderCardPanel } from "../src/public/leadgen/components/presets";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { contrastRatioAA, FUNNEL_TOKEN_ROLES, resolveTokens, type ThemeRecord } from "../src/public/leadgen/designs/theme";
import { dynThemeCss } from "../src/public/leadgen/designs/theme-dyn";
import { VISUAL_PALETTE } from "../src/public/leadgen/dynamic/l6/theme-visuals";
import { defaultVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, MiniNode, parseHtml } from "./helpers/mini-dom";

const base = getFunnelDesign();
// AUDIT/A1/A1-report.md, "What was built". Both records leave the wash and border at their defaults.
const dark: ThemeRecord = {
  id: "thm_a1_dark", name: "A1 Dark",
  roles: { page_bg: "#1C1F2F", card: "#383A4B", text: "#FFFFFF", brand_primary: "#A00101",
    accent: "#389150", success: "#0E7C3A", error: "#B23A2C" },
  extra_roles: { text_muted: "#8696A6", button_primary_bg: "#A00101" },
  typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};
const light: ThemeRecord = {
  ...dark, id: "thm_a1_light", name: "A1 Light",
  roles: { ...dark.roles, page_bg: "#FFFFFF", card: "#FFFFFF", text: "#1A1F36", brand_primary: "#1B5FD6", accent: "#E86A10" },
  extra_roles: {},
};

type Declarations = Record<string, string>;
function declarations(body: string): Declarations {
  return Object.fromEntries(body.split(";").filter(Boolean).map(pair => {
    const colon = pair.indexOf(":");
    return [pair.slice(0, colon).trim(), pair.slice(colon + 1).trim()];
  }));
}

function rule(css: string, selector: string): Declarations {
  const properties: Declarations = {};
  for (const [, head, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (head!.trim() === selector) Object.assign(properties, declarations(body!));
  }
  return properties;
}

function resolve(value: string, vars: Declarations, inherited = ""): string {
  if (value === "currentColor" || value === "inherit") return inherited;
  const ref = /^var\((--[\w-]+)(?:,\s*(.*))?\)$/.exec(value);
  if (!ref) return value;
  const replacement = vars[ref[1]!] ?? ref[2];
  if (replacement === undefined) throw new Error(`Unresolved colour ${value}`);
  return resolve(replacement, vars, inherited);
}

function ratio(ink: string, fill: string) {
  const verdict = contrastRatioAA(ink, fill);
  if (!verdict) throw new Error(`Expected hex colours, got ${ink} on ${fill}`);
  return verdict.ratio;
}

// These are the original declarations, including each nested frame/Studio fallback.
const original = {
  unitTrack: "var(--lg-dyn-role-surface_wash,var(--lg-primary-wash))",
  unitText: "inherit", pressedText: "var(--lg-dyn-role-button_primary_text,var(--lg-role-button_primary_text,var(--lg-card)))",
  pressedFill: "var(--lg-dyn-role-button_primary_bg,var(--lg-role-button_primary_bg,var(--lg-primary)))",
  tabTrack: "var(--lg-dyn-role-card_background,var(--lg-card))", tabBorder: "var(--lg-dyn-role-border,var(--lg-border))",
  tabText: "inherit", selectedText: "var(--lg-dyn-role-button_primary_text, #fff)",
  selectedFill: "var(--lg-dyn-role-brand_primary, #1b3a5c)", dot: "var(--lg-dyn-role-border, #d8dde6)",
  current: "var(--lg-dyn-role-brand_primary, #1b3a5c)", arrow: "var(--lg-dyn-role-brand_primary, #1b3a5c)",
  toggle: "inherit", divider: "var(--lg-dyn-role-border, #d8dde6)", backdrop: "var(--lg-dyn-role-text_primary, #000)",
};
let installed: typeof original;
let drawPill: (rootVars: Declarations) => { ink: string; fill: string; labels: string };

beforeAll(async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  const doc = miniDocument('<html><head></head><body><section data-lg-section-id="notice"></section></body></html>');
  // The slide hook writes dataset and style.id. The pop-up moves its section to a dialog.
  doc.createElement = tag => {
    const el = new MiniNode(tag);
    Object.defineProperty(el, "id", { get: () => el.getAttribute("id"), set: id => el.setAttribute("id", id) });
    return Object.assign(el, { dataset: {}, toggleAttribute: (key: string, on: boolean) =>
      on ? el.setAttribute(key, "") : el.removeAttribute(key) });
  };
  Object.assign(doc, { createElementNS: (_ns: string, tag: string) => doc.createElement(tag),
    createComment: () => new MiniNode("#comment", 8) });
  Object.assign(doc.body!, { replaceChild(next: MiniNode, old: MiniNode) {
    doc.body!.removeChild(old);
    doc.body!.appendChild(next);
  } });
  const runtime = { vars: vi.fn(), c: vi.fn(), emit: vi.fn() };
  const getComputedStyle = (el: MiniNode) => ({ direction: "ltr",
    getPropertyValue: (key: string) => resolve(el.style[key] ?? "", el.style) });
  const matchMedia = () => ({ matches: false });
  vi.stubGlobal("document", doc);
  vi.stubGlobal("window", { __LG_DYN__: runtime, getComputedStyle, matchMedia });
  vi.stubGlobal("getComputedStyle", getComputedStyle);
  vi.stubGlobal("matchMedia", matchMedia);

  // Import the visitor sources under the DOM stub, outside the Worker's DOM-free typecheck.
  const client = "../src/public/leadgen/dynamic/";
  const { css: units } = await vi.importActual<{ css: string }>(client + "l2/client/units");
  type Decorator = { decorateComponent(comp: object, host: MiniNode): void };
  const { slidesHooks } = await vi.importActual<{ slidesHooks: Decorator }>(client + "l3/client/slides");
  const { collapsibleHooks } = await vi.importActual<{ collapsibleHooks: Decorator }>(client + "l3/client/collapsible");
  slidesHooks.decorateComponent({ dyn: { show_as: { mode: "slides" } } }, doc.createElement("div"));
  const fold = doc.createElement("div");
  fold.innerHTML = '<article><p data-component-type="TextBlock">Question</p><p>Answer</p></article>';
  collapsibleHooks.decorateComponent({ dyn: { show_as: { mode: "collapsible", first_open: true } } }, fold);
  expect(fold.querySelector("[data-lg-fold-toggle]")!.getAttribute("aria-expanded")).toBe("true");
  expect(fold.querySelector("[data-lg-fold-body]")!.hidden).toBe(false);
  const slides = doc.getElementById("lg-l3-slides")!.textContent;
  const folds = doc.getElementById("lg-l3-fold")!.textContent;

  const popup = await vi.importActual<{ popupHooks: { boot(api: object): void }; open(id: string, source: string): boolean }>(client + "l7/client/popup");
  const section = { section_public_id: "notice", display_mode: "popup", components: [] };
  popup.popupHooks.boot({ config: { sections: [section] }, sectionEl: () => doc.querySelector("section"),
    answers: () => ({}), current: () => 0 });
  expect(popup.open("notice", "button")).toBe(true);
  const mix = doc.querySelector(".lg-dyn-popup-backdrop")!.style.backgroundColor!;
  const backdrop = /^color-mix\(in srgb, (.+) 60%, transparent\)$/.exec(mix);
  expect(backdrop, mix).toBeTruthy();

  const unit = rule(units, "[data-l2-unit]");
  const pressed = rule(units, "[data-l2-unit][aria-pressed=true]");
  const track = rule(slides, '[data-lg-slide-nav="tabs"]');
  const selected = rule(slides, "[data-lg-slide-nav=tabs] [aria-selected=true]");
  const toggle = rule(folds, "[data-lg-fold-toggle]");
  expect(unit.background).toBe("none");
  expect(toggle.background).toBe("transparent");
  installed = {
    unitTrack: rule(units, "[data-l2-units]").background!, unitText: unit.color!,
    pressedText: pressed.color!, pressedFill: pressed.background!,
    tabTrack: track.background!, tabBorder: track.border!.replace(/^1px solid /, ""),
    tabText: rule(slides, "[data-lg-slide-nav=tabs] button").color!, selectedText: selected.color!, selectedFill: selected.background!,
    dot: rule(slides, "[data-lg-slide-dot]::after").background!,
    current: rule(slides, "[data-lg-slide-dot][aria-current=true]::after").background!,
    arrow: rule(slides, "[data-lg-slide-nav=arrows] button").color!, toggle: toggle.color!,
    divider: rule(folds, '[data-lg-show-as="collapsible"]>*+*>[data-lg-fold-toggle]')["border-block-start"]!.replace(/^1px solid /, ""),
    backdrop: backdrop![1]!,
  };

  await vi.importActual(client + "l6/client/pack-text");
  await vi.importActual(client + "l6/client/scale");
  const { visualHooks } = await vi.importActual<{ visualHooks(rt: object): { renderComponent(comp: object, el: MiniNode): boolean } }>(client + "l6/client/core");
  const visual = visualHooks(runtime);
  drawPill = rootVars => {
    doc.documentElement.style = rootVars;
    const el = doc.createElement("div");
    Object.assign(el.style, { getPropertyValue: (key: string) => el.style[key] ?? "" });
    expect(visual.renderComponent({ type: "Visual", question_id: "scale", props: defaultVisualProps("scale") }, el)).toBe(true);
    const pill = el.querySelector("[data-lg-dyn-scale-pill]")!;
    expect(pill.textContent).toBe("You 50");
    return { ink: pill.style.color!, fill: pill.style.backgroundColor!, labels: pill.parentNode!.style.color! };
  };
});
afterAll(() => {
  vi.unstubAllGlobals();
  __resetDynamicRegistryForTests();
});

const fills = ["default", ...VISUAL_PALETTE, "#738196"] as const;
describe.each([dark, light])("$name", record => {
  const { design, roles } = resolveTokens(base, { theme_id: record.id }, null, record);
  const scope = rule(funnelChromeCss(design, ".scope", { frameRegions: true }), ".scope");

  it("paints readable unit and tab labels, slide controls, open fold-out and backdrop", () => {
    const vars = { ...scope, ...rule(dynThemeCss(record, roles), ":root") };
    const colour = (key: keyof typeof installed) => resolve(installed[key], vars, scope.color);
    for (const [text, fill] of [["unitText", "unitTrack"], ["pressedText", "pressedFill"], ["tabText", "tabTrack"], ["selectedText", "selectedFill"]] as const) {
      expect(ratio(colour(text), colour(fill)), text).toBeGreaterThanOrEqual(4.5);
    }
    const page = vars["--lg-dyn-role-page_background"]!;
    const card = renderCardPanel({ type: "CardPanel", question_id: "fold" }, design as typeof base);
    const cardFill = declarations(parseHtml(card).querySelector(".lg-card-panel")!.getAttribute("style")!).background!;
    expect(cardFill).toBe(roles.card_background);
    for (const surface of [cardFill, page]) {
      expect(ratio(colour("toggle"), surface)).toBeGreaterThanOrEqual(4.5);
      for (const key of ["dot", "current", "arrow", "divider"] as const) {
        expect(ratio(colour(key), surface), key).toBeGreaterThanOrEqual(3);
      }
    }
    expect(ratio(colour("backdrop"), "#000")).toBeLessThan(ratio(page, "#000"));
  });

  it.each(fills)("paints the scale pill on its %s fill with a readable ink", fill => {
    const theme = fill === "default" ? record : { ...record, dyn: { visuals: { fill } } };
    const root = rule(dynThemeCss(theme, roles), ":root");
    const vars = { ...scope, ...root };
    const pill = drawPill(root);
    const ink = resolve(pill.ink, vars, resolve(pill.labels, vars, scope.color));
    const surface = resolve(pill.fill, vars, ink);
    const expectedFill = fill === "default" ? root["--lg-dyn-ink-wash"] : fill === "text" ? scope.color
      : fill.startsWith("#") ? fill : scope[`--lg-${fill}`];
    expect(surface).toBe(expectedFill);
    const bestRole = Math.max(...Object.values(roles).map(colour => ratio(colour, surface)));
    if (bestRole >= 4.5) {
      expect(Object.values(roles)).toContain(ink);
      expect(ratio(ink, surface)).toBe(bestRole);
    } else {
      expect(ink).toBe(ratio("#000000", surface) >= ratio("#FFFFFF", surface) ? "#000000" : "#FFFFFF");
    }
    expect(ratio(ink, surface)).toBeGreaterThanOrEqual(4.5);
    if (fill === "default") expect(root["--lg-dyn-ink-on-scale-fill"]).toBe("var(--lg-dyn-ink-on-wash)");
    if (fill === "primary-dark") expect(root["--lg-dyn-ink-on-scale-fill"]).toBe("var(--lg-dyn-ink-on-primary-dark)");
  });
});

it("uses pure white for a dark fill when every theme role misses AA", () => {
  const roles = { ...resolveTokens(base).roles };
  for (const role of FUNNEL_TOKEN_ROLES) roles[role] = "#666666";
  const root = rule(dynThemeCss({ ...dark, dyn: { visuals: { fill: "#555555" } } }, roles), ":root");
  const pill = drawPill(root);
  expect(resolve(pill.ink, root)).toBe("#FFFFFF");
  expect(ratio(resolve(pill.ink, root), resolve(pill.fill, root))).toBeGreaterThanOrEqual(4.5);
});

it.each(["light inline page", "Studio"])("keeps the original colour fallbacks on the %s", context => {
  const { design, roles } = resolveTokens(base, { palette: {
    page_background: "#fafafa", brand_primary: "#554422", card_background: "#eeffee", surface_wash: "#ffeedd",
  } });
  const studio = context === "Studio";
  const scope = rule(funnelChromeCss(design, ".scope", { frameRegions: !studio }), ".scope");
  const root = studio ? {} : rule(dynThemeCss(null, roles), ":root");
  expect(Object.keys(root).some(key => key.startsWith("--lg-dyn-ink-"))).toBe(false);
  const vars = { ...scope, ...root };
  for (const key of Object.keys(original) as (keyof typeof original)[]) {
    const value = installed[key];
    const legacy = original[key];
    expect(value === legacy || value.endsWith(`,${legacy})`), key).toBe(true);
    expect(resolve(value, vars, scope.color), key).toBe(resolve(legacy, vars, scope.color));
  }
  for (const fill of fills) {
    const labels = "#314259";
    const pill = drawPill({ ...root, "--lg-dyn-visuals-labels": labels,
      ...(fill !== "default" && { "--lg-dyn-visuals-fill": fill }) });
    const inherited = resolve(pill.labels, vars, scope.color);
    expect(resolve(pill.ink, vars, inherited)).toBe(labels);
    const legacy = fill === "default" ? "var(--lg-primary-wash)" : fill === "text" ? "currentColor"
      : fill.startsWith("#") ? fill : `var(--lg-${fill})`;
    expect(pill.fill).toBe(`var(--lg-dyn-ink-scale-fill,${legacy})`);
    expect(resolve(pill.fill, vars, inherited)).toBe(resolve(legacy, vars, labels));
  }
});
