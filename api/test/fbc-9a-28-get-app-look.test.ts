import { execFileSync } from "node:child_process";
import { relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { dynLibraryTiles } from "../src/admin/leadgen/dynamic/slots";
import { ADD_PART_TYPES } from "../src/admin/leadgen/studio/add-part";
import { studioCanvasDocument } from "../src/admin/leadgen/ui-section-studio";
import { validateSectionContent, type LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { FUNNEL_TOKEN_ROLES } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { renderGetApp } from "../src/public/leadgen/dynamic/get-app/model";
import { L4_EXTRA_ICONS } from "../src/public/leadgen/dynamic/l4/icons";
import { __resetDynamicRegistryForTests, dynComponents } from "../src/public/leadgen/dynamic/registry";
import { computedStyle, parseDom, rulesFor, visiblePage, type ParsedEl } from "./helpers/leadgen-visible-paint";
import { miniDocument } from "./helpers/mini-dom";

const looks = ["store_badge", "rating", "button_look"] as const;
const ratings = { app_store_rating: "4.8", google_play_rating: "4.9" };
const dyn = { button_action: { do: "link", links: { ios: "/ios", android: "/android", other: "/app" }, new_tab: true } };
const storeNames = ["App Store", "Google Play"];
const stored = (props: Record<string, unknown>) => ({ type: "GetApp", question_id: "download", props });
const part = () => dynComponents().find(def => def.type === "GetApp")!;

beforeAll(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
});
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });

it("seeds With rating only when adding the part", () => {
  const tile = dynLibraryTiles().find(item => item.defaultType === "GetApp")!;
  expect(tile.defaultProps).toStrictEqual({ badge_look: "rating" });
  expect(ADD_PART_TYPES["part-get-app"]!.defaultProps).toEqual(tile.defaultProps);
  const old = stored({ ...ratings });
  expect(part().validate(old)).toEqual([]);
  expect(toPublicComponent(old).props).toStrictEqual(ratings);
  expect(old.props).toStrictEqual(ratings);
});

it.each(["unknown", "", null, 0])("rejects badge_look %j at the authored field", value => {
  const node = stored({ ...ratings, badge_look: value });
  expect(validateSectionContent({ components: [node] }).errors).toEqual([{
    path: "components[0].props.badge_look", code: "invalid_get_app", message: "Choose Store badge, With rating or Button look.",
  }]);
  expect(part().project(node)).toEqual({ props: ratings });
});

it("matches the complete L9a-29 HTML for stored parts without Badge look", async () => {
  const api = fileURLToPath(new URL("../", import.meta.url));
  const bundle = await build({
    entryPoints: [resolve(api, "src/public/leadgen/dynamic/get-app/model.ts")],
    bundle: true, write: false, platform: "node", format: "cjs",
    plugins: [{ name: "get-app-at-475269e8", setup(builder) {
      builder.onLoad({ filter: /\.ts$/ }, ({ path }) => ({
        contents: execFileSync("git", ["show", "475269e8:api/" + relative(api, path)], { cwd: api, encoding: "utf8" }),
        loader: "ts",
      }));
    } }],
  });
  const baseline = { exports: {} as { renderGetApp: typeof renderGetApp } };
  runInNewContext(bundle.outputFiles[0]!.text, { module: baseline, URL });
  for (const props of [{}, ratings, { google_play_rating: "   ", dyn }, { ...ratings, app_store_rating: "4.8 & rising", dyn }]) {
    const node = stored(props);
    expect(part().renderServer!(node)).toBe(baseline.exports.renderGetApp(node));
  }
});

it.each(looks)("projects and renders %s with the store icons and native links", look => {
  const props = { ...ratings, badge_look: look };
  const node = stored({ ...props, dyn });
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  expect(toPublicComponent(node).props).toStrictEqual(props);
  const html = renderGetApp(node);
  expect(part().renderServer!(node)).toBe(html);
  expect(renderComponent(node, defaultFunnelDesign)).toContain(html);
  const doc = miniDocument(html);
  const badges = doc.querySelector(`[data-lg-get-app-look="${look}"]`)!.querySelectorAll("a");
  expect(badges.map(b => b.getAttribute("data-lg-get-app-store"))).toEqual(["ios", "android"]);
  expect(badges.map(b => b.getAttribute("href"))).toEqual(["/ios", "/android"]);
  for (const badge of badges) {
    expect(badge.getAttribute("target")).toBe("_blank");
    expect(badge.getAttribute("rel")).toContain("noopener");
    expect(badge.children[0]!.classList.contains("lg-get-app-icon")).toBe(true);
    expect(badge.children[0]!.getAttribute("aria-hidden")).toBe("true");
  }
  const iconPath = (svg: string) => miniDocument(svg).querySelector("path")!.getAttribute("d");
  expect(badges[0]!.children[0]!.querySelector("path")!.getAttribute("d")).toBe(iconPath(L4_EXTRA_ICONS.apple!));
  const play = badges[1]!.children[0]!.querySelectorAll("path");
  if (look === "rating") {
    // Walk controller.ts:1789, left, right, top, bottom.
    expect(play.map(p => p.getAttribute("d")!.split("L")[0])).toEqual(["M3.61 1.81", "M17.07 8.35", "M3.61 1.81", "M13.42 12"]);
    expect(play.map(p => p.getAttribute("fill"))).toEqual(["brand_primary", "accent", "success", "error"]
      .map(role => `var(--lg-role-${role},var(--lg-dyn-role-${role}))`));
    for (const [i, badge] of badges.entries()) {
      const [name, score] = badge.children[1]!.children;
      expect(name!.textContent).toBe(storeNames[i]);
      const [value, stars] = score!.children;
      expect(value!.tagName).toBe("STRONG");
      expect(value!.textContent).toBe(i === 0 ? ratings.app_store_rating : ratings.google_play_rating);
      expect(stars!.querySelectorAll("svg")).toHaveLength(5);
    }
  } else {
    expect(play.map(p => p.getAttribute("d"))).toEqual([iconPath(L4_EXTRA_ICONS["google-play"]!)]);
    expect(badges.map(b => b.textContent)).toEqual(storeNames);
    expect(doc.querySelector(".lg-get-app-stars")).toBeNull();
    expect(badges.every(b => b.classList.contains("lg-btn") && b.classList.contains("lg-continue"))).toBe(look === "button_look");
    if (look === "store_badge") expect(badges.map(b => b.getAttribute("aria-label"))).toEqual(["Download on the App Store", "Get it on Google Play"]);
  }
  const css = doc.querySelector("style")!.textContent.replace(/\n  +/g, " ");
  const declarations = rulesFor(css, "desktop").flatMap(rule => [...rule.decls]);
  const paints = declarations.filter(([key]) => /^(?:color|background|background-color|fill|stroke|border-color|--lg-btn-bg)$/.test(key));
  expect(paints.length).toBeGreaterThan(0);
  for (const [, value] of paints) {
    const match = /^var\(--lg-role-(\w+),var\(--lg-dyn-role-\1\)\)$/.exec(value);
    expect(FUNNEL_TOKEN_ROLES).toContain(match?.[1]);
  }
  for (const [key, value] of declarations.filter(([key]) => key.startsWith("--lg-dyn-role-"))) {
    expect(FUNNEL_TOKEN_ROLES).toContain(key.slice("--lg-dyn-role-".length));
    expect(value).toMatch(/^var\(--lg-(?:primary|card|accent|success|error)\)$/);
  }
});

it("shows stars only beside a nonblank rating and keeps authored rating text literal", () => {
  const doc = miniDocument(renderGetApp(stored({ badge_look: "rating", google_play_rating: "4.9 <great> & rising" })));
  const [apple, google] = doc.querySelectorAll("[data-lg-get-app-store]");
  expect(apple!.textContent).toBe("App Store");
  expect(apple!.querySelector(".lg-get-app-stars")).toBeNull();
  expect(google!.querySelector("strong")!.textContent).toBe("4.9 <great> & rising");
  expect(google!.querySelector("great")).toBeNull();
  expect(google!.querySelector(".lg-get-app-stars")!.querySelectorAll("svg")).toHaveLength(5);
  expect(doc.querySelector("a")).toBeNull();
  const blank = miniDocument(renderGetApp(stored({ badge_look: "rating", app_store_rating: "  ", google_play_rating: "" })));
  expect(blank.querySelectorAll("[data-lg-get-app-store]").map(b => b.textContent)).toEqual(storeNames);
  expect(blank.querySelector(".lg-get-app-rating")).toBeNull();
});

it("paints the new rating badges from the unframed Studio preview's own palette", () => {
  const content = { components: [stored({ ...ratings, badge_look: "rating" })] } as LeadgenSectionContent;
  const html = studioCanvasDocument(content, defaultFunnelDesign);
  const css = miniDocument(html).querySelectorAll("style")
    .map(sheet => sheet.textContent.split("\n@media")[0]!.replace(/\n  +/g, " ")).join("\n");
  const { visible } = visiblePage(css, html.replace(/<style>[\s\S]*?<\/style>/g, ""));
  const badges = visible.filter(el => el.classes.includes("lg-get-app-badge"));
  expect(badges).toHaveLength(2);
  for (const badge of badges) {
    expect(badge.style.get("background")?.value).toBe(defaultFunnelDesign.color.primary);
    expect(badge.style.get("color")?.value).toBe(defaultFunnelDesign.color.card);
  }
  const stars = visible.find(el => el.classes.includes("lg-get-app-stars"))!;
  expect(stars.style.get("color")?.value).toBe(defaultFunnelDesign.color.accent);
});

it.each(looks)("fits both %s badges in one 390px row with the theme's spacing", look => {
  const design = defaultFunnelDesign;
  const html = renderGetApp(stored({ ...ratings, app_store_rating: "4.8 ".repeat(30), badge_look: look, dyn }));
  const css = miniDocument(html).querySelector("style")!.textContent.replace(/\n  +/g, " ");
  const rules = [...rulesFor(funnelChromeCss(design), "mobile"), ...rulesFor(css, "mobile")];
  const els = parseDom(`<main data-funnel-design="default-funnel">${html}</main>`);
  const styles = els.map(el => computedStyle(rules, el, els));
  const property = (el: ParsedEl, key: string) => styles[el.index]!.get(key)?.value;
  const px = (length: string) => {
    const value = length === "var(--lg-space-sm)" ? design.spacing.sm : length;
    expect(value).toMatch(/^\d*\.?\d+(?:px|rem)?$/);
    return parseFloat(value) * (value.endsWith("rem") ? 16 : 1);
  };
  const inlinePadding = (padding: string) => px(padding.split(" ")[1] ?? padding);
  function fitBox(el: ParsedEl, available: number): number {
    const size = (value: string) => value.endsWith("%") ? available * parseFloat(value) / 100 : px(value);
    const width = property(el, "width") ?? el.attrs.get("width");
    const min = property(el, "min-width"), max = property(el, "max-width");
    const used = Math.max(min ? size(min) : 0, Math.min(width ? size(width) : available, max ? size(max) : Infinity));
    expect(used, el.tag + " " + [...el.classes].join(" ")).toBeLessThanOrEqual(available);
    return used;
  }
  const grid = els.find(el => el.classes.has("lg-get-app"))!;
  expect(property(grid, "display")).toBe("grid");
  expect(property(grid, "grid-template-columns")).toBe("repeat(2,minmax(0,1fr))");
  const cardWidth = 390 - 2 * (inlinePadding(design.questionCard.paddingMobile) + parseFloat(design.questionCard.border));
  const badges = els.filter(el => el.parent === grid.index);
  expect(badges).toHaveLength(2);
  const trackWidth = (fitBox(grid, cardWidth) - px(property(grid, "gap")!)) / 2;
  for (const badge of badges) {
    const inside = els.filter(el => el.ancestors.includes(badge.index));
    const icon = inside.find(el => el.tag === "svg")!;
    const iconWidth = px(property(icon, "width") ?? icon.attrs.get("width")!);
    expect(property(badge, "box-sizing")).toBe("border-box");
    expect(property(badge, "min-width")).toBe("0");
    const innerWidth = fitBox(badge, trackWidth) - 2 * inlinePadding(property(badge, "padding")!);
    const copyWidth = innerWidth - iconWidth - px(property(badge, "gap")!);
    const copy = inside.find(el => el.classes.has("lg-get-app-copy"))!;
    expect(property(copy, "min-width")).toBe("0");
    expect(property(copy, "overflow-wrap")).toBe("anywhere");
    expect(property(copy, "white-space")).not.toBe("nowrap");
    expect(iconWidth).toBeLessThanOrEqual(innerWidth);
    // Wrapping text needs room for one glyph. The five SVG stars share a flex line.
    expect(copyWidth).toBeGreaterThanOrEqual(16);
    const widths = new Map([[badge.index, innerWidth]]);
    for (const el of inside) {
      const available = el === copy ? copyWidth : el.index === icon.parent ? iconWidth : widths.get(el.parent!)!;
      widths.set(el.index, fitBox(el, available));
    }
    const stars = inside.find(el => el.classes.has("lg-get-app-stars"));
    if (stars) {
      expect(property(els[stars.parent!]!, "flex-wrap")).toBe("wrap");
      const svgs = inside.filter(el => el.parent === stars.index);
      const rowWidth = svgs.reduce((sum, svg) => sum + px(svg.attrs.get("width")!), 0) + (svgs.length - 1) * px(property(stars, "gap")!);
      expect(rowWidth).toBeLessThanOrEqual(copyWidth);
    }
    if (look === "button_look") {
      expect(property(badge, "border-radius")).toBe(design.primaryButton.borderRadius);
      expect(property(badge, "font-family")).toBe(design.primaryButton.fontFamily);
      expect(property(badge, "background")).toContain("var(--lg-btn-bg,");
      expect(property(badge, "--lg-btn-bg")).toBe("var(--lg-role-button_primary_bg,var(--lg-dyn-role-button_primary_bg))");
      expect(property(copy, "color")).toBe("var(--lg-role-button_primary_text,var(--lg-dyn-role-button_primary_text))");
    }
  }
});
