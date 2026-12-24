import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import { mintPublicId } from "../src/leadgen/ids";
import type { LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame } from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { flowArea, type L12Screen } from "../src/public/leadgen/dynamic/l12/area";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests, packsFor, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { call, createDb } from "./helpers/x06-a2-sqlite";

const classicShell = miniDocument(readFileSync(new URL("./fixtures/dyn-f-shell-golden/centered.html", import.meta.url), "utf8"));
const classicConfig: LeadgenPublicConfig = JSON.parse(classicShell.getElementById("lg-config")!.textContent);
const sections = ["welcome", "activity", "goal", "plan"].map((section_public_id, section_index) => ({
  ...classicConfig.sections[0]!, section_public_id, section_index, components: [],
}));
const overrides: L12Screen[] = [{ section: "activity", header: "hide" }, { section: "goal", logo: "hide" }];
const progressPack = LG_DYN_PACKS["l6-progress"]!;
const progressUrl = "/lg/runtime/dyn/" + progressPack.file;

beforeAll(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
});
afterAll(() => {
  vi.unstubAllGlobals();
  __resetDynamicRegistryForTests();
});

function visit(rows: L12Screen[], options: {
  template?: "header-footer" | "centered"; fallbackLogo?: boolean; savedProgress?: boolean; start?: number;
} = {}) {
  const flow = flowArea.project({ v: 1, screens: rows });
  const config = { ...classicConfig, sections, dyn: { quote: {
    flow, ...(options.savedProgress && { progress: { counter: { hide_on: [] } } }),
  } } };
  const frame = renderQuoteFrame({
    frame: effectiveFrame(options.template ?? "header-footer", {
      header: { enabled: true, tagline: "Your walking plan" }, progress: { style: "dyn_counter" },
    }).frame,
    effectiveTokens: resolveTokens(getFunnelDesign()), sectionCount: sections.length,
    siteBranding: { site_name: "Walk", logo_url: options.fallbackLogo ? null : "/media/walk.png", tagline: null,
      legal_links: [], trust_logos: null },
    sectionsHtml: "", bannersMountHtml: "", adminPreview: options.fallbackLogo === true, // the chip is drawn for the editor only
    root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 },
  });
  const { first, later } = packsFor(config);
  const packs = [...first, ...later];
  expect(packs).toContain("l12");
  expect(packs.includes("l6-progress")).toBe(!!options.savedProgress);
  const scripts = packs.map(pack => `<script src="/lg/runtime/dyn/${LG_DYN_PACKS[pack]!.file}" defer></script>`).join("");
  const doc = Object.assign(miniDocument(`<html><head>${scripts}</head><body>${frame}
    <script id="lg-config" type="application/json">${JSON.stringify(config)}</script></body></html>`), {
    readyState: "loading", referrer: "",
  });
  const band = doc.querySelector(".lg-frame-header")!;
  const logo = band.querySelector(options.fallbackLogo ? ".lg-frame-logo-fallback" : "header.lg-header")!;
  const progress = doc.querySelector('[data-frame-region="progress"]')!;
  const initialBody = doc.body!.innerHTML;
  const initialHeader = band.cloneNode(true);
  const initialProgress = progress.innerHTML;
  const initialProgressClasses = progress.children.map(child => child.getAttribute("class"));
  const window = Object.assign(new EventTarget(), { crypto, location: new URL("https://walk.example/lg/walk") });
  const context = createContext({
    window, document: doc, URL, URLSearchParams, CustomEvent, HTMLElement: MiniNode,
    matchMedia: () => ({ matches: false }), getComputedStyle: () => ({ getPropertyValue: () => "" }),
    console: { warn: (...args: unknown[]) => { throw new Error(args.join(" ")); } },
  });
  const runtime = runInContext(LG_DYN_ENGINE_JS + "\nwindow.__LG_DYN__", context) as {
    c(name: "boot" | "screenEnter", ...args: unknown[]): void;
    loadPack(url: string): Promise<void>;
  };
  const requested: string[] = [];
  runtime.loadPack = async url => { requested.push(url); };
  for (const pack of packs) {
    if (pack === "l12" || pack === "l6-progress") runInContext(LG_DYN_PACKS[pack]!.js, context);
  }
  let current = options.start ?? 0;
  runtime.c("boot", { config, current: () => current, sectionEl: () => null, answers: () => ({}) });
  // Deliver any requested script after boot, as on a slow first visit.
  for (const url of requested) {
    expect(url).toBe(progressUrl);
    runInContext(progressPack.js, context);
  }
  return {
    doc, flow, band, logo, progress, initialBody, initialHeader, initialProgress, initialProgressClasses, requested,
    enter(index: number, shown = index) {
      current = index;
      runtime.c("screenEnter", shown, sections[shown], doc.createElement("section"));
    },
  };
}

// The mini DOM has no CSS cascade. Match the actual injected rule against the rendered frame.
function expectHidden(page: ReturnType<typeof visit>, target?: MiniNode) {
  const styles = page.doc.head!.querySelectorAll("style");
  expect(styles).toHaveLength(1);
  const rule = styles[0]!.textContent.match(/^\s*([^{}]+)\{\s*display\s*:\s*none\s*!important\s*;?\s*\}\s*$/);
  expect(rule).toBeTruthy();
  const matches = page.doc.querySelectorAll(rule![1]!.trim());
  expect(matches).toHaveLength(target ? 1 : 0);
  if (target) expect(matches[0]).toBe(target);
}

describe("per-screen frame header and logo", () => {
  it.each([
    { template: "header-footer", region: "header", fallbackLogo: false },
    { template: "centered", region: "logo", fallbackLogo: true },
  ] as const)("hides and restores the right element in the $region band", options => {
    const page = visit(overrides, options);
    expect(page.flow).toEqual({ v: 1, screens: overrides, progress_pack: progressUrl });
    expect(page.requested).toEqual([progressUrl]);
    expect(page.band.getAttribute("data-frame-region")).toBe(options.region);
    expect(page.logo).toBeTruthy();
    expect(page.band.querySelector(".lg-frame-tagline")!.textContent).toBe("Your walking plan");
    expectHidden(page);
    for (const [index, target] of [[1, page.band], [2, page.logo], [3, undefined], [2, page.logo], [0, undefined]] as const) {
      page.enter(index);
      expectHidden(page, target);
      // R1-prog ruling: never an empty progress box. A Flow-only load draws the unconfigured
      // counter's default in its own host and changes nothing else in the progress region.
      const host = page.progress.querySelector('[data-lg-dyn-progress="dyn_counter"]')!;
      expect(host.querySelector("[data-lg-dyn-counter]")!.textContent).toBe(`${index + 1} / ${sections.length}`);
      expect(page.progress.children.map(child => child.getAttribute("class"))).toEqual(page.initialProgressClasses);
      expect(page.progress.hidden).toBe(false);
    }
  });

  it("uses the existing deferred pack and the engine's current screen on resume and Back", () => {
    const page = visit(overrides, { savedProgress: true, start: 2 });
    expect(page.requested).toEqual([]);
    expectHidden(page, page.logo);
    expect(page.progress.querySelector('[role="progressbar"]')!.getAttribute("aria-valuenow")).toBe("3");
    page.enter(1, 3); // A second section on the same page reports screenEnter.
    expectHidden(page, page.band);
    page.enter(0);
    expectHidden(page);
  });

  it("applies a late pack immediately when the visitor resumes on a hidden header", () => {
    const page = visit(overrides, { start: 1 });
    expectHidden(page, page.band);
    page.enter(3);
    expectHidden(page);
  });

  it.each([false, true])("preserves legacy Flow markup with a saved progress area of %s", savedProgress => {
    expect(usesDynamic(classicConfig)).toBe(false);
    expect(packsFor(classicConfig)).toEqual({ first: [], later: [] });
    const screens = [{ section: "goal", report_name: "Goal" }];
    const page = visit(screens, { savedProgress });
    expect(page.flow).toEqual({ v: 1, screens });
    expect(page.requested).toEqual([]);
    for (const index of [1, 2, 3, 0]) {
      page.enter(index);
      expect(page.doc.head!.querySelectorAll("style")).toHaveLength(0);
      expect(page.band.attrs).toEqual(page.initialHeader.attrs);
      expect(page.band.innerHTML).toBe(page.initialHeader.innerHTML);
      if (!savedProgress) expect(page.doc.body!.innerHTML).toBe(page.initialBody);
    }
  });

  it("refuses an unknown screen key on the admin save path", async () => {
    const db = createDb();
    onTestFinished(() => db.close());
    db.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json)
      VALUES (1, ?, 'Walk', 'quote_funnel', '[]')`).run(mintPublicId("quote"));
    const result = await call(db, "PUT", "/api/admin/leadgen/dyn/l12/flow?quote_id=1", {
      v: 1, screens: [{ section: "activity", header: "hide", unknown: "hide" }],
    });
    expect(result).toMatchObject({ status: 400, json: { issues: [{ path: "screens[0].unknown", code: "unknown_screen_setting" }] } });
    expect(db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = 1 AND area = 'flow'").get()).toBeUndefined();
  });
});
