import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { dynLibraryTiles } from "../src/admin/leadgen/dynamic/slots";
import { ADD_PART_TYPES } from "../src/admin/leadgen/studio/add-part";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { toPublicComponent, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { L4_EXTRA_ICONS } from "../src/public/leadgen/dynamic/l4/icons";
import type { ButtonAction } from "../src/public/leadgen/dynamic/l4/shared/types";
import { __resetDynamicRegistryForTests, dynComponents, packsFor, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { visiblePage } from "./helpers/leadgen-visible-paint";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const links = { ios: "https://example.test/ios?lang=en&region=us", android: "/store/android", other: "/download" };
const ratings = { app_store_rating: "4.8", google_play_rating: "4.9" };
const link: ButtonAction = { do: "link", links, new_tab: true };
let packs: Awaited<ReturnType<typeof buildDynamicRuntime>>["packs"];

beforeAll(async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
  packs = (await buildDynamicRuntime()).packs;
});
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });

function stored(props: Record<string, unknown> = {}) {
  return { type: "GetApp", question_id: "download", props };
}

function part() {
  return dynComponents().find(def => def.type === "GetApp")!;
}

describe("Get the app authoring and first paint", () => {
  it("adds one registered part from the Studio tile without storing ratings or destinations", () => {
    const tiles = dynLibraryTiles().filter(tile => tile.defaultType === "GetApp");
    expect(tiles).toHaveLength(1);
    expect(tiles[0]!.label).toBe("Get the app");
    const seed = ADD_PART_TYPES["part-get-app"]!;
    const node = { type: seed.type, question_id: "download", props: seed.defaultProps };
    expect(node.props).toEqual(tiles[0]!.defaultProps);
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    const projected = toPublicComponent(node);
    expect(projected).toMatchObject({ type: "GetApp", question_id: "download", dyn_id: "download" });
    expect(projected).not.toHaveProperty("dyn.button_action");
    expect(projected.props).not.toHaveProperty("app_store_rating");
    expect(projected.props).not.toHaveProperty("google_play_rating");
    expect(part().project(stored())).toStrictEqual({ props: {} });

    const html = renderComponent(node, defaultFunnelDesign);
    const doc = miniDocument(html);
    expect(doc.querySelectorAll("[data-lg-get-app-store]")).toHaveLength(2);
    expect(doc.querySelector("a")).toBeNull();
    expect(doc.querySelector(".lg-get-app-rating")).toBeNull();
    expect(doc.querySelector(".lg-get-app-hint")?.textContent).toBe("Add a link");
    expect(doc.querySelector(".lg-get-app-hint")?.hidden).toBe(true);
    const css = "[hidden]{display:none}\n" + doc.querySelector("style")!.textContent;
    const showsHint = (markup: string) => visiblePage(css, markup).visible.some(el => el.classes.includes("lg-get-app-hint"));
    expect(showsHint(html)).toBe(false);
    expect(showsHint(`<div class="studio-canvas-render">${html}</div>`)).toBe(true);
  });

  it("projects only authored ratings and the show-when rule, with the link in its registered option group", () => {
    const conditional = { when: "goal", op: "eq", value: "install" };
    const node = { ...stored({ app_store_rating: "4.8", dyn: { button_action: link } }), conditional };
    const original = structuredClone(node);
    expect(part().validate(node)).toEqual([]);
    expect(part().project(node)).toStrictEqual({ props: { app_store_rating: "4.8" }, conditional });
    expect(toPublicComponent(node)).toStrictEqual({
      type: "GetApp", question_id: "download", dyn_id: "download", conditional,
      props: { app_store_rating: "4.8" }, dyn: { button_action: link },
    });
    expect(node).toStrictEqual(original);
  });

  it.each(["app_store_rating", "google_play_rating"])("rejects a non-text %s at the stored field", key => {
    const node = stored({ [key]: 4.8 });
    expect(validateSectionContent({ components: [node] }).errors).toEqual([{
      path: "components[0].props." + key, code: "invalid_get_app", message: "Enter the store rating as text.",
    }]);
    expect(part().project(node)).toStrictEqual({ props: {} });
  });

  it("keeps unregistered settings out of the public part", () => {
    const node = stored({ ...ratings, arrange: "stack", open_the_app_link_text: "Open it" });
    expect(part().validate(node).map(issue => issue.path)).toEqual(["props.arrange", "props.open_the_app_link_text"]);
    expect(part().project(node)).toStrictEqual({ props: ratings });
    expect(part().validate({ props: null }).map(issue => issue.path)).toEqual(["props"]);
  });

  it.each([
    ["ios", "http://example.test/app"], ["android", "//example.test/app"], ["other", ""],
  ])("returns the Button validator's message for an invalid %s link and renders no unsafe fallback", (key, value) => {
    const props = { dyn: { button_action: { ...link, links: { ...links, [key]: value } } } };
    const node = stored(props);
    const issues = (component: object) => validateSectionContent({ components: [component] }).errors;
    const button = { type: "ContinueButton", question_id: "next", props: { label: "Download", ...props } };
    expect(issues(node)).toStrictEqual(issues(button));
    expect(issues(node)).toEqual([{ code: "invalid_button_action", path: "components[0].props.dyn.button_action.links." + key,
      message: "Enter an HTTPS address or a site path starting with a single slash." }]);
    expect(toPublicComponent(node)).not.toHaveProperty("dyn");
    expect(miniDocument(part().renderServer!(node)).querySelector("a")).toBeNull();
  });

  it("renders both store destinations, native tab targets, icons and five stars per supplied rating before JavaScript", () => {
    const node = stored({ ...ratings, dyn: { button_action: link } });
    const html = part().renderServer!(node);
    expect(renderComponent(node, defaultFunnelDesign)).toContain(html);
    const doc = miniDocument(html);
    const badges = doc.querySelectorAll("a");
    expect(badges.map(badge => badge.getAttribute("href"))).toEqual([links.ios, links.android]);
    expect(badges.map(badge => badge.querySelector(".lg-get-app-name")?.textContent)).toEqual(["App Store", "Google Play"]);
    expect(badges.map(badge => badge.querySelector("strong")?.textContent)).toEqual(["4.8", "4.9"]);
    for (const badge of badges) {
      expect(badge.getAttribute("target")).toBe("_blank");
      expect(badge.getAttribute("rel")?.split(" ")).toContain("noopener");
      expect(badge.querySelector(".lg-get-app-stars")!.querySelectorAll("svg")).toHaveLength(5);
    }
    expect(html).toContain(L4_EXTRA_ICONS.apple);
    expect(html).toContain(L4_EXTRA_ICONS["google-play"]);
    expect(html).toContain("lang=en&amp;region=us");
    expect(doc.querySelector(".lg-get-app-hint")).toBeNull();
  });

  it("uses Other before hydration for missing store links and renders a single authored rating as plain text", () => {
    const node = stored({ google_play_rating: "4.9 <excellent> & rising", dyn: { button_action: { do: "link", links: { other: links.other } } } });
    const [apple, google] = miniDocument(part().renderServer!(node)).querySelectorAll("a");
    for (const badge of [apple!, google!]) {
      expect(badge.getAttribute("href")).toBe(links.other);
      expect(badge.getAttribute("target")).toBeNull();
    }
    expect(apple!.querySelector(".lg-get-app-rating")).toBeNull();
    expect(google!.querySelector("strong")?.textContent).toBe("4.9 <excellent> & rising");
    expect(google!.querySelector("excellent")).toBeNull();
  });

  it("leaves the legacy funnel on the classic engine and selects GetApp only on its own screen", () => {
    const fixture = new URL("./fixtures/leadgen-legacy-pin/legacy-variant-preview.json", import.meta.url);
    const { config } = JSON.parse(readFileSync(fixture, "utf8")) as { config: LeadgenPublicConfig };
    expect(usesDynamic(config)).toBe(false);
    expect(packsFor(config)).toEqual({ first: [], later: [] });
    const added = { ...config.sections[0]!, components: [stored()] };
    const next = { ...config, sections: [...config.sections, added] };
    expect(usesDynamic(next)).toBe(true);
    expect(packsFor(next).first).not.toContain("get-app");
    expect(packsFor(next).later).toContain("get-app");
  });
});

interface Hooks {
  renderComponent?(part: unknown, host: MiniNode): boolean;
  decorateComponent?(part: unknown, host: MiniNode): void;
}

function visit(userAgent: string, action?: ButtonAction, platform = "", maxTouchPoints = 0) {
  const node = stored(action ? { dyn: { button_action: action } } : {});
  const projected = toPublicComponent(node);
  const document = miniDocument(`<html><head></head><body>${renderComponent(node, defaultFunnelDesign)}</body></html>`);
  const host = document.querySelector('[data-lg-dyn="GetApp"]')!;
  const register = vi.fn<(name: string, hooks: Hooks) => void>();
  const emit = vi.fn(), open = vi.fn(), assign = vi.fn();
  const browser = { document, navigator: { userAgent, platform, maxTouchPoints }, location: { assign },
    window: { __LG_DYN__: { register, emit }, open } };
  for (const name of ["l4", "get-app"]) runInNewContext(packs[name]!.js, browser);
  function hydrate() {
    for (const [, hooks] of register.mock.calls) {
      hooks.renderComponent?.(projected, host);
      if (projected.dyn) hooks.decorateComponent?.(projected, host);
    }
  }
  hydrate();
  return { host, emit, open, assign, hydrate };
}

describe("built GetApp and Button packs on the server-rendered part", () => {
  it.each([
    { ua: "Mozilla/5.0 (iPhone)", platform: "ios", badge: "android", url: links.ios, newTab: true },
    { ua: "Mozilla/5.0 (Linux; Android 14)", platform: "android", badge: "ios", url: links.android, newTab: false },
    { ua: "Mozilla/5.0 (X11; Linux x86_64)", platform: "other", badge: "android", url: links.other, newTab: false },
  ])("emits exactly one $platform moment before opening the selected URL (new tab $newTab)", ({ ua, platform, badge, url, newTab }) => {
    const view = visit(ua, { ...link, new_tab: newTab });
    view.hydrate();
    expect(view.host.querySelectorAll("a").map(anchor => anchor.getAttribute("href"))).toEqual([url, url]);
    const anchor = view.host.querySelector(`[data-lg-get-app-store="${badge}"]`)!;
    const tap = anchor.querySelector(".lg-get-app-name")!.click();
    expect(tap.defaultPrevented).toBe(true);
    expect(view.emit.mock.calls).toEqual([["app_link_opened", { platform, url }]]);
    expect(view.open.mock.calls).toEqual(newTab ? [[url, "_blank", "noopener"]] : []);
    expect(view.assign.mock.calls).toEqual(newTab ? [] : [[url]]);
    const navigation = newTab ? view.open : view.assign;
    expect(view.emit.mock.invocationCallOrder[0]!).toBeLessThan(navigation.mock.invocationCallOrder[0]!);
  });

  it("uses Other on a touch-screen iPad with no iOS URL while keeping the iOS event platform", () => {
    const view = visit("Mozilla/5.0 (Macintosh)", { do: "link", links: { other: links.other } }, "MacIntel", 5);
    view.host.querySelector("a")!.click();
    expect(view.emit.mock.calls).toEqual([["app_link_opened", { platform: "ios", url: links.other }]]);
    expect(view.assign).toHaveBeenCalledExactlyOnceWith(links.other);
  });

  it("keeps native modified clicks on the device URL without opening a second tab from the handler", () => {
    const view = visit("Android", link);
    const apple = view.host.querySelector('[data-lg-get-app-store="ios"]')!;
    const gesture = { type: "click", ctrlKey: true };
    expect(apple.fire("click", gesture).defaultPrevented).toBe(false);
    expect(apple.getAttribute("href")).toBe(links.android);
    expect(view.emit.mock.calls).toEqual([["app_link_opened", { platform: "android", url: links.android }]]);
    expect(view.open).not.toHaveBeenCalled();
    expect(view.assign).not.toHaveBeenCalled();
  });

  it("leaves the neutral part inert", () => {
    const view = visit("Android");
    for (const badge of view.host.querySelectorAll("[data-lg-get-app-store]")) badge.click();
    expect(view.emit).not.toHaveBeenCalled();
    expect(view.assign).not.toHaveBeenCalled();
    expect(view.open).not.toHaveBeenCalled();
  });
});
