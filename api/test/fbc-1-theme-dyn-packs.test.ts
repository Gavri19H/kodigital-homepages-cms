import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { Hono } from "hono";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type {
  LeadgenFunnelRow, LeadgenFunnelVariantRow, LeadgenFunnelVariantSectionRow, LeadgenQuoteRow, LeadgenSectionRow,
} from "../src/admin/leadgen/db-types";
import type { Env } from "../src/env";
import { mintPublicId } from "../src/leadgen/ids";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { buildPublicConfig, type LeadgenPublicConfig, type PublicSectionConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { winningThemeId, type ThemeRecord } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import {
  __resetDynamicRegistryForTests, packsFor, registerDynOptionGroup, registerDynThemeGroup, usesDynamic,
} from "../src/public/leadgen/dynamic/registry";
import { serveFunnelShell } from "../src/public/leadgen/serve";
import type { PublicSiteVariables } from "../src/public/middleware";
import { buildEnv, makeFakeDb } from "./helpers/admin-test-kit";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { visiblePage } from "./helpers/leadgen-visible-paint";
import { parseHtml, type MiniNode } from "./helpers/mini-dom";
import { withoutFirstMoment } from "./helpers/recorded-page";

const number: LeadgenComponentNode = {
  type: "NumberInputQuestion", question_id: "age", internal_field: "age", answer_type: "number",
};
const text: LeadgenComponentNode = { type: "TextBlock", question_id: "title", props: { text: "Age" } };
const big = { number_look: { look: "big" } };

beforeEach(() => {
  __resetDynamicRegistryForTests();
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
});
afterEach(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });

function page(...screens: LeadgenComponentNode[][]) {
  const resolved = makeResolved(screens.map(() => ({ public_id: mintPublicId("section"), content_version: 1 })));
  resolved.funnel.public_id = mintPublicId("funnel");
  resolved.variant.public_id = mintPublicId("funnel_variant");
  resolved.quote.public_id = mintPublicId("quote");
  screens.forEach((components, i) => { resolved.sections[i]!.section.content_json = JSON.stringify({ components }); });
  return resolved;
}
const config = (...screens: LeadgenComponentNode[][]) => buildPublicConfig(page(...screens), getFunnelDesign());

it("serves l2-units and paints a lone plain number in the saved Big number style", async () => {
  const theme: ThemeRecord = {
    id: "thm_number", name: "Number", dyn: big,
    roles: { brand_primary: "#163453", accent: "#389AFF", page_bg: "#F4F6F9", card: "#FFFFFF",
      text: "#242424", success: "#0E7C3A", error: "#B23A2C" },
    typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
    controls: { field_height: "medium", button_size: "m", corners: "rounded" },
  };
  const resolved = page([number]);
  resolved.funnel.theme_json = JSON.stringify({ theme_id: theme.id });
  resolved.funnel.frame_config_json = '{"template":"centered"}';
  const app = new Hono<{ Bindings: Env; Variables: PublicSiteVariables }>();
  app.get("/lg", c => {
    c.set("siteContext", { siteId: "site-1", site_id: "site-1", hostname: "number.example", status: "active",
      vertical_slug: "health", content_version: 1, settings_version: 1 });
    return serveFunnelShell(c, null, { resolved, shell: { answerMapVersions: {}, themeRecord: theme, clickEvents: false } });
  });
  const response = await app.request("/lg", {}, buildEnv(makeFakeDb().db));
  expect(response.status).toBe(200);
  // T455.2-10 put a line right behind Back, before the screens. Exactly that piece is out from the start: the frame below ends at the first script,
  // and it has to come from the document the pack works on (a page read anew has none of the pack's marks, and so none of its styles).
  const doc = parseHtml(withoutFirstMoment(await response.text()));
  const cfg: LeadgenPublicConfig = JSON.parse(doc.querySelector("#lg-config")!.textContent);
  expect(cfg.sections[0]!.components.map(part => [part.type, part.dyn])).toEqual([["NumberInputQuestion", undefined]]);
  const pack = LG_DYN_PACKS["l2-units"]!;
  expect(doc.querySelectorAll(`script[src="/lg/runtime/dyn/${pack.file}"][defer]`)).toHaveLength(1);

  const section = doc.querySelector("[data-lg-section]")!;
  const select = section.querySelectorAll.bind(section);
  // mini-dom handles the positive selector. Apply the pack's :not() to those same nodes.
  section.querySelectorAll = selector => {
    const negation = /^(.+):not\(([^()]+)\)$/.exec(selector);
    return negation ? select(negation[1]!).filter(node => node.closest(negation[2]!) !== node) : select(selector);
  };
  const rootVars = doc.querySelector("#lg-dyn-theme")!.textContent.match(/:root\{([^}]+)\}/)![1]!;
  const sheets: string[] = [];
  type Hooks = { screenEnter(index: number, screen: PublicSectionConfig, el: MiniNode): void };
  runInNewContext(pack.js, {
    document: { createElement: () => ({}), head: { append: (style: { textContent: string }) => sheets.push(style.textContent) } },
    getComputedStyle: () => ({ getPropertyValue: (name: string) => rootVars.match(new RegExp(name + ":([^;]+)"))?.[1] ?? "" }),
    window: { __LG_DYN__: { register(_name: string, hooks: Hooks) { hooks.screenEnter(0, cfg.sections[0]!, section); } } },
  });
  expect(section.querySelector("[data-lg-input]")!.getAttribute("data-l2-look")).toBe("big");
  // The paint helper accepts quoted attribute values and a tag selector for the document root.
  const css = sheets.join("\n").replace(/(\[[\w-]+=)([\w-]+)\]/g, '$1"$2"]');
  const chrome = doc.querySelectorAll("head style").find(sheet => !sheet.id)!.textContent.split("\n@media")[0]!;
  const frame = doc.querySelector("body")!.innerHTML.split("<script")[0]!;
  const painted = visiblePage(["html{" + rootVars + "}", chrome, css].join("\n"), "<html>" + frame + "</html>");
  const input = painted.visible.find(({ el }) => el.attrs.has("data-lg-input"))!;
  expect(["font-size", "font-weight", "text-align"].map(key => input.style.get(key)?.value)).toEqual(["48px", "700", "center"]);
});

it("schedules the pack once on the first screen with a matching type, including grid children", () => {
  const grid: LeadgenComponentNode = { type: "QuestionGrid", question_id: "grid", children: [number] };
  const look = "l2-units";
  for (const screens of [[], [[text]]]) {
    const { first, later } = packsFor(config(...screens), big);
    expect([...first, ...later]).not.toContain(look);
  }
  const later = packsFor(config([text], [grid]), big);
  expect(later.first).not.toContain(look);
  expect(later.later.filter(pack => pack === look)).toEqual([look]);
  const first = packsFor(config([grid], [number]), big);
  expect(first.first.filter(pack => pack === look)).toEqual([look]);
  expect(first.later).not.toContain(look);
  for (const unused of [undefined, {}, Object.create(big), { units: {} }]) {
    expect(packsFor(config([number]), unused)).toEqual({ first: [], later: [] });
  }
});

it("collects value-specific dependencies from both the theme and an explicit part setting", () => {
  registerDynThemeGroup({ lane: "f", key: "test_look", defaults: {}, validate: () => [], cssVars: () => ({}) });
  registerDynOptionGroup({
    lane: "f", key: "test_look", forTypes: "*", validate: () => [], project: value => value,
    packs: ["look"], valuePacks: value => value && typeof value === "object" && "style" in value ? [String(value.style)] : [],
  });
  const part = { ...text, props: { ...text.props, dyn: { test_look: { style: "part-style" } } } };
  const { first, later } = packsFor(config([part], [number]), { test_look: { style: "theme-style" } });
  for (const name of ["theme-style", "part-style", "look"]) {
    expect(first.filter(pack => pack === name)).toEqual([name]);
    expect(later).not.toContain(name);
  }
});

const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/", import.meta.url);
it.skipIf(!existsSync(liveCopy) && process.env.REQUIRE_LIVE_COPY !== "1")("keeps both W0 pack lists empty for every variant", () => {
  const rows = <T>(file: string): T[] => JSON.parse(readFileSync(new URL(file + ".json", liveCopy), "utf8"));
  const sections = new Map(rows<LeadgenSectionRow>("sections").map(row => [row.id, row]));
  const quotes = rows<LeadgenQuoteRow>("quotes");
  const funnels = rows<LeadgenFunnelRow>("funnels");
  const variants = rows<LeadgenFunnelVariantRow>("funnel_variants");
  const links = rows<LeadgenFunnelVariantSectionRow>("funnel_variant_sections");
  expect(variants.length).toBeGreaterThan(0);
  expect(links.length).toBeGreaterThan(0);
  for (const variant of variants) {
    const funnel = funnels.find(row => row.id === variant.funnel_id)!;
    const quote = quotes.find(row => row.id === funnel.quote_id)!;
    const theme = JSON.parse(funnel.theme_json ?? "null");
    expect(winningThemeId(theme, JSON.parse(variant.frame_overrides_json ?? "null"))).toBeNull();
    expect(theme?.dyn).toBeUndefined();
    // Include every candidate for both the shared first page and this variant.
    const candidates = links.filter(link => link.quote_id === quote.id || link.variant_id === variant.id);
    const cfg = buildPublicConfig({ ...makeResolved(), quote, funnel, variant,
      sections: candidates.map(link => ({ position: link.position, section: sections.get(link.section_id)! })),
    }, getFunnelDesign(variant.funnel_design_id));
    expect(usesDynamic(cfg, theme?.dyn), variant.public_id).toBe(false);
    expect(packsFor(cfg, theme?.dyn), variant.public_id).toEqual({ first: [], later: [] });
  }
});
