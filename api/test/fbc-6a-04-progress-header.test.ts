import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame } from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { progressArea, type ProgressSettings } from "../src/public/leadgen/dynamic/l6/progress-area";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests, packsFor, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const classicShell = miniDocument(readFileSync(new URL("./fixtures/dyn-f-shell-golden/centered.html", import.meta.url), "utf8"));
const classicConfig: LeadgenPublicConfig = JSON.parse(classicShell.getElementById("lg-config")!.textContent);
const names = ["ABOUT YOU", "YOUR BODY", "YOUR PLAN"];
const steps = [
  { label: names[0]!, screens: ["motivation", "activity"] },
  { label: names[1]!, screens: ["height", "weight"] },
  { label: names[2]!, screens: ["goal", "summary"] },
];
const regionSelector = '[data-frame-region="progress"]';

beforeAll(() => {
  // Only dyn-*.test.ts opts in to the production registrations automatically.
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
});
afterAll(() => {
  vi.unstubAllGlobals();
  __resetDynamicRegistryForTests();
});

function frameHtml(config: LeadgenPublicConfig, style: "dyn_sections" | "bar") {
  return renderQuoteFrame({
    frame: effectiveFrame("centered", { progress: { style } }).frame,
    effectiveTokens: resolveTokens(getFunnelDesign()), sectionCount: config.sections.length,
    sectionsHtml: "", bannersMountHtml: "",
    root: { quoteId: config.quote_id, funnelId: config.funnel_id, funnelVariantId: config.funnel_variant_id, contentVersion: config.content_version },
  });
}

function visit(ids: string[], settings: NonNullable<ProgressSettings["sections"]>) {
  const progress = progressArea.project({ sections: settings });
  expect(progress?.sections).toBeDefined();
  const config = {
    ...classicConfig,
    sections: ids.map((id, i) => ({ ...classicConfig.sections[0]!, section_public_id: id, section_index: i, components: [] })),
    dyn: { quote: { progress } },
  };
  const doc = miniDocument(`<html><body>${frameHtml(config, "dyn_sections")}</body></html>`);
  doc.readyState = "loading";
  const context = createContext({
    document: doc, window: new EventTarget(), HTMLElement: MiniNode, CustomEvent, queueMicrotask,
    matchMedia: () => ({ matches: false }), getComputedStyle: () => ({ getPropertyValue: () => "" }),
    console: { warn(_lane: string, _hook: string, error: unknown) { throw error; } },
  });
  const runtime = runInContext(LG_DYN_ENGINE_JS + "\nwindow.__LG_DYN__", context) as {
    c(hook: "boot" | "screenEnter", ...args: unknown[]): void;
  };
  const { first } = packsFor(config);
  expect(first).toContain("l6-progress");
  for (const pack of first) runInContext(LG_DYN_PACKS[pack]!.js, context);
  let index = 0;
  runtime.c("boot", { config, current: () => index, sectionEl: () => null, answers: () => ({}) });
  const region = doc.querySelector(regionSelector)!;
  return {
    region,
    enter(nextIndex: number) {
      index = nextIndex;
      runtime.c("screenEnter", index, config.sections[index], doc.createElement("section"));
    },
  };
}

function expectSteps(region: MiniNode, active: string | null, weights: string[], widths: string[]) {
  expect(region.hidden).toBe(false);
  const host = region.querySelector('[role="progressbar"]')!;
  expect(host.getAttribute("aria-label")).toBe(active ?? "Progress");
  const cells = host.querySelectorAll("[data-lg-dyn-seg]");
  expect(cells.map(cell => cell.textContent)).toEqual(names);
  expect(cells.map(cell => cell.children[0]!.style.fontWeight)).toEqual(weights);
  expect(cells.map(cell => cell.children[1]!.children[0]!.style.width)).toEqual(widths);
}

describe("Named steps in the public progress header", () => {
  it("draws all saved names at boot and counts passed screens on each screenEnter, including Back", () => {
    const page = visit(steps.flatMap(step => step.screens), { segments: steps, hide_on: [], hide_unmapped: true });
    const about = ["700", "500", "500"];
    const body = ["600", "700", "500"];
    const plan = ["600", "600", "700"];
    expectSteps(page.region, "ABOUT YOU", about, ["0%", "0%", "0%"]);
    page.enter(1);
    expectSteps(page.region, "ABOUT YOU", about, ["50%", "0%", "0%"]);
    page.enter(2);
    expectSteps(page.region, "YOUR BODY", body, ["100%", "0%", "0%"]);
    page.enter(3);
    expectSteps(page.region, "YOUR BODY", body, ["100%", "50%", "0%"]);
    page.enter(4);
    expectSteps(page.region, "YOUR PLAN", plan, ["100%", "100%", "0%"]);
    page.enter(5);
    expectSteps(page.region, "YOUR PLAN", plan, ["100%", "100%", "50%"]);
    page.enter(3);
    expectSteps(page.region, "YOUR BODY", body, ["100%", "50%", "0%"]);
  });

  it("keeps a step with stale screen IDs named and unfilled when another step is current", () => {
    const page = visit(["height", "break", "summary"], { segments: steps, hide_on: [], hide_unmapped: true });
    expectSteps(page.region, "YOUR BODY", ["500", "700", "500"], ["0%", "0%", "0%"]);
    page.enter(1);
    expect(page.region.hidden).toBe(true);
    page.enter(2);
    expectSteps(page.region, "YOUR PLAN", ["500", "600", "700"], ["0%", "100%", "0%"]);
  });

  it("shows the saved names with empty bars if every assigned screen ID is stale", () => {
    const page = visit(["replacement", "receipt"], { segments: steps, hide_on: ["receipt"], hide_unmapped: true });
    expectSteps(page.region, null, ["500", "500", "500"], ["0%", "0%", "0%"]);
    page.enter(1);
    expect(page.region.hidden).toBe(true);
    page.enter(0);
    expectSteps(page.region, null, ["500", "500", "500"], ["0%", "0%", "0%"]);
  });

  it("honours hide_unmapped when the operator leaves every screen list empty", () => {
    const segments = names.map(label => ({ label, screens: [] }));
    const page = visit(["welcome"], { segments, hide_on: [], hide_unmapped: true });
    expect(page.region.hidden).toBe(true);
  });

  it("keeps the classic frame markup and selects no packs for a quote with no dynamic settings", () => {
    const frame = miniDocument(frameHtml(classicConfig, "bar"));
    expect(usesDynamic(classicConfig)).toBe(false);
    expect(packsFor(classicConfig)).toEqual({ first: [], later: [] });
    expect(frame.querySelector(regionSelector)!.innerHTML).toBe(classicShell.querySelector(regionSelector)!.innerHTML);
  });

  it("selecting Named steps alone leaves the empty frame host and does not load l6-progress", () => {
    const config = { ...classicConfig, dyn: { quote: { flow: { v: 1 } } } };
    expect(frameHtml(config, "dyn_sections")).toContain('<div class="lg-progress" data-lg-dyn-progress="dyn_sections"></div>');
    const { first, later } = packsFor(config);
    expect([...first, ...later]).not.toContain("l6-progress");
  });
});
