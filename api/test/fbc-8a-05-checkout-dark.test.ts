import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mintPublicId } from "../src/leadgen/ids";
import { renderCardPanel } from "../src/public/leadgen/components/presets";
import { buildPublicConfig } from "../src/public/leadgen/config-dto";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { contrastRatioAA, followTheme, FUNNEL_TOKEN_ROLES, resolveTokens, type ThemeRecord } from "../src/public/leadgen/designs/theme";
import { dynThemeCss, dynThemeCssVars, type ThemeRecordDyn } from "../src/public/leadgen/designs/theme-dyn";
import { __resetDynamicRegistryForTests, dynThemeGroups, packsFor } from "../src/public/leadgen/dynamic/registry";
import liveThemes from "./fixtures/fbc-8a-live-themes.json";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { miniDocument, parseHtml } from "./helpers/mini-dom";

const base = getFunnelDesign();
// The two saved palettes from AUDIT/A1/A1-report.md and its C checkout probe.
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
  roles: { ...dark.roles, page_bg: "#FFFFFF", card: "#FFFFFF", text: "#1A1F36",
    brand_primary: "#1B5FD6", accent: "#E86A10" },
  extra_roles: {},
};

type Declarations = Record<string, string>;
function declarations(text: string): Declarations {
  return Object.fromEntries(text.split(";").filter(Boolean).map(pair => {
    const colon = pair.indexOf(":");
    return [pair.slice(0, colon).trim(), pair.slice(colon + 1).trim()];
  }));
}

// Read the actual emitted declarations. Keep commas inside :is(...) in a single selector.
function rule(css: string, selector: string): Declarations {
  const result: Declarations = {};
  for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (selectors!.trim().split(/,(?![^()]*\))/).some(part => part.trim() === selector)) {
      Object.assign(result, declarations(body!));
    }
  }
  return result;
}

function colour(value: string, vars: Declarations, inherited = ""): string {
  if (value === "inherit" || value === "currentColor") return inherited;
  const ref = /^var\((--[\w-]+)(?:,\s*(.*))?\)$/.exec(value);
  if (!ref) return value;
  const expression = vars[ref[1]!] ?? ref[2];
  if (!expression) throw new Error(`Unresolved checkout colour ${value}`);
  return colour(expression, vars, inherited);
}

let layout: string;
beforeAll(async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  const doc = miniDocument("<html><head></head><body></body></html>");
  vi.stubGlobal("document", doc);
  // The browser module is type-checked by tsconfig.runtime.json.
  const client = "../src/public/leadgen/dynamic/l9/client/style";
  const styles = await vi.importActual<{ installCheckoutLayout(): void; installOneTapStyle(): void }>(client);
  styles.installCheckoutLayout();
  styles.installOneTapStyle();
  layout = doc.head!.textContent;
});
afterAll(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

function checkout(record: (ThemeRecord & ThemeRecordDyn) | null, framed: boolean) {
  const { roles, design } = resolveTokens(base, record && { theme_id: record.id }, null, record);
  const css = dynThemeCss(record, roles);
  const scope = rule(funnelChromeCss(design, ".checkout-test", { frameRegions: framed }), ".checkout-test");
  const vars = { ...rule(css, ":root"), ...scope, ...rule(css, '[data-lg-dyn="Checkout"]') };
  expect(scope["--lg-role-card_background"]).toBe(framed ? design.color.card : undefined);
  const roleBytes = FUNNEL_TOKEN_ROLES.map(role => `--lg-dyn-role-${role}:${roles[role]}`).join(";");
  expect(css).toContain(`:root{${roleBytes}}`);
  return { vars, roles, design, page: scope["background-color"]!, text: scope.color! };
}

const plan = "[data-l9-plan]";
const filled = "[data-l9-selected=filled] [data-l9-plan]:is([aria-checked=true],[aria-selected=true])";
const mutedStrike = "[data-l9-crossed-look=strike_muted] [data-l9-crossed]";
const colourStrike = "[data-l9-crossed-look=strike_colour] [data-l9-crossed]";
const price = ".l9-info [data-l9-crossed] ~ [data-l9-price]";
const discount = "[data-l9-discount] [data-l9-amount]";
const daily = "[data-l9-daily]";
const badge = "[data-l9-badge]";
const popular = ".l9-list [data-l9-popular]";
const addonRibbon = "[data-l9-mode=one_tap] .l9-ribbons > [data-l9-popular]";

function expectAA(label: string, text: string, surface: string) {
  expect(contrastRatioAA(text, surface), `${label}: ${text} on ${surface}`).toMatchObject({ passes: true });
}

function panelBackground(design: ReturnType<typeof resolveTokens>["design"]): string {
  const html = renderCardPanel({ type: "CardPanel", question_id: "sheet" }, design as typeof base);
  return declarations(parseHtml(html).querySelector(".lg-card-panel")!.getAttribute("style")!).background!;
}

it("traces the inherited white line items to the enclosing CardPanel, and the filled plan to the secondary surface", () => {
  const { vars, design, text } = checkout(dark, true);
  // a1019481: presets.ts:5431/5289 read cardPanel.backgroundCard (tokens.ts:168).
  // It was independent of color.card, so inherited page.textColor was white on white.
  const oldPanel = panelBackground(base);
  expect([oldPanel, text]).toEqual(["#FFFFFF", "#FFFFFF"]);
  expect(contrastRatioAA(text, oldPanel)?.ratio).toBe(1);
  expect(panelBackground(design)).toBe("#383A4B");
  expect(colour(rule(layout, plan).background!, vars)).toBe("#383A4B");
  // style.ts:23/59 use button_secondary_bg (color.primaryGhost) even on A1 Dark.
  for (const selector of [filled, daily]) {
    const background = colour(rule(layout, selector).background!, vars);
    expect(background).toBe("#F2F6FA");
    expect(contrastRatioAA(text, background)?.ratio).toBe(1.09);
    expectAA(selector, colour(rule(layout, selector).color ?? "inherit", vars, text), background);
  }
});

describe.each([dark, light])("$name checkout", record => {
  describe.each([{ framed: true, path: "frame" }, { framed: false, path: "dynamic" }])("$path roles", ({ framed }) => {
    it.each([plan, filled, ".l9-panel"])("reads the plan, both strike styles, sale price, note and unit on %s", selector => {
      const { vars, roles, text } = checkout(record, framed);
      const card = selector === filled ? { ...rule(layout, plan), ...rule(layout, filled) } : rule(layout, selector);
      const scope = { ...vars, ...card };
      const surface = colour(card.background!, scope);
      const ink = colour(card.color!, scope, text);
      expectAA(selector, ink, surface);
      for (const [part, preferred] of [
        [mutedStrike, roles.text_muted], [colourStrike, roles.error], [price, roles.success],
        [".l9-info > [data-l9-note]", roles.text_muted], ["[data-l9-unit] > small", roles.text_muted],
      ] as const) {
        const value = colour(rule(layout, part).color!, scope, ink);
        expectAA(part, value, surface);
        if (contrastRatioAA(preferred, surface)?.passes) expect(value).toBe(preferred);
      }
    });

    it("reads charges, totals, discounts, savings, guarantees and the skip link on the page and in the sheet", () => {
      const { vars, roles, design, page, text } = checkout(record, framed);
      const summary = colour(rule(layout, "[data-l9-summary]").color ?? "inherit", vars, text);
      for (const surface of [page, panelBackground(design)]) {
        for (const selector of ["[data-l9-line]", "[data-l9-total]", discount, "[data-l9-save]", "[data-l9-guarantee]", "[data-l9-skip]"]) {
          const value = colour(rule(layout, selector).color ?? "inherit", vars, summary);
          expectAA(selector, value, surface);
          if (record === light && (selector === discount || selector === "[data-l9-save]")) expect(value).toBe(roles.error);
        }
      }
      const day = rule(layout, daily);
      expectAA(daily, colour(day.color ?? "inherit", vars, summary), colour(day.background!, vars));
    });

    it("reads the badge and both popular ribbons on their own fills", () => {
      const { vars } = checkout(record, framed);
      for (const selector of [badge, popular, ".l9-panel > [data-l9-popular]", addonRibbon]) {
        const styles = rule(layout, selector);
        expectAA(selector, colour(styles.color!, vars), colour(styles.background!, vars));
      }
    });
  });
});

it("respects the selected badge role and a readable authored crossed price", () => {
  for (const role of FUNNEL_TOKEN_ROLES) {
    const { vars, roles } = checkout({ ...dark, dyn: { checkout: { badge: role, crossed_colour: "text_primary" } } }, false);
    const styles = rule(layout, badge);
    expect(colour(styles.background!, vars)).toBe(roles[role]);
    expectAA(role, colour(styles.color!, vars), roles[role]);
    const card = rule(layout, plan);
    expect(colour(rule(layout, colourStrike).color!, { ...vars, ...card }, roles.text_primary)).toBe(roles.text_primary);
  }
});

it("keeps the original checkout fallbacks without theme inks", () => {
  const { vars, roles, text } = checkout(null, true);
  const card = rule(layout, plan);
  const scope = { ...vars, ...card };
  for (const [selector, expected] of [
    [plan, text], [filled, text], [daily, text], [mutedStrike, roles.text_muted], [colourStrike, roles.error],
    [price, roles.success], [discount, roles.error], [badge, roles.button_primary_text], [popular, roles.button_primary_text],
  ] as const) {
    expect(colour(rule(layout, selector).color ?? "inherit", scope, text)).toBe(expected);
  }
});

it("scopes extra inks to the checkout host and loads no checkout pack for a different themed component", () => {
  const css = dynThemeCss(dark);
  expect(Object.keys(rule(css, ":root")).some(key => key.startsWith("--lg-dyn-ink-checkout-"))).toBe(false);
  expect(rule(css, '[data-lg-dyn="Checkout"]')).toHaveProperty("--lg-dyn-ink-checkout-card-price");
  const resolved = makeResolved([{ public_id: mintPublicId("section"), content_version: 1 }]);
  resolved.funnel.public_id = mintPublicId("funnel");
  resolved.variant.public_id = mintPublicId("funnel_variant");
  resolved.quote.public_id = mintPublicId("quote");
  resolved.sections[0]!.section.content_json = JSON.stringify({ components: [
    { type: "Rating", question_id: "stars", props: { stars: 5 } },
  ] });
  const config = buildPublicConfig(resolved, base);
  const { first, later } = packsFor(config);
  expect([...first, ...later]).toContain("l6-rating");
  expect([...first, ...later].some(pack => pack === "l9" || pack.startsWith("l9-"))).toBe(false);
});

it("keeps the entire ungated dynamic stylesheet for the eight live funnels", () => {
  expect(liveThemes).toHaveLength(8);
  const groups = dynThemeCssVars(null);
  const defaults = Object.keys(groups).sort().map(key => `${key}:${groups[key]}`).join(";");
  const rules = dynThemeGroups().map(group => group.css?.(group.defaults) ?? "").join("");
  for (const row of liveThemes) {
    const tokens = resolveTokens(base, row.theme_json && JSON.parse(row.theme_json));
    expect(followTheme(tokens)).toBe(false);
    const palette = FUNNEL_TOKEN_ROLES.map(role => `--lg-dyn-role-${role}:${tokens.roles[role]}`).join(";");
    expect(dynThemeCss(null, tokens.roles)).toBe(`:root{${defaults}}${rules}:root{${palette}}`);
  }
});
