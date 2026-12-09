import { createContext, runInContext } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame } from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { progressArea, type ProgressSettings } from "../src/public/leadgen/dynamic/l6/progress-area";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const bySteps = { fills: "steps_passed" } as const;
const byScreens = { fills: "screens_passed" } as const;
const screenIds = ["welcome", "goals", "plan", "activity", "review", "done"];
const segments = [
  { label: "About you", screens: ["review", "goals", "removed", "help"] },
  { label: "Your plan", screens: ["activity", "plan"] },
];
function mapped(countCurrent = false) {
  return { sections: { segments, hide_on: [], hide_unmapped: false, count_current: countCurrent } };
}

beforeAll(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
});
afterAll(() => {
  vi.unstubAllGlobals();
  __resetDynamicRegistryForTests();
});

describe("progress fill settings", () => {
  it("projects Steps passed alongside the saved screen map", () => {
    const settings = { ...mapped(), fill: bySteps };
    expect(progressArea.validate(settings)).toEqual([]);
    expect(progressArea.project(settings)).toStrictEqual(settings);
  });

  it("omits the Screens passed default from both new and existing settings", () => {
    for (const base of [{}, { ...mapped(), counter: { hide_on: ["welcome"] } }]) {
      for (const fill of [byScreens, {}]) {
        const settings = { ...base, fill };
        expect(progressArea.validate(settings)).toEqual([]);
        expect(progressArea.project(settings)).toStrictEqual(base);
        expect(JSON.stringify(progressArea.project(settings))).toBe(JSON.stringify(progressArea.project(base)));
      }
    }
  });

  it.each([
    [{ ...bySteps, extra: true }, "fill.extra", /Remove the unrecognized setting/],
    [{ fills: "pages" }, "fill.fills", /screens passed.*steps passed/i],
    [null, "fill", /Use an object/],
  ] as const)("rejects %j at the offending path", (fill, path, message) => {
    const settings = { ...mapped(), fill };
    expect(progressArea.validate(settings)).toEqual([
      { path, code: "invalid_progress_setting", message: expect.stringMatching(message) },
    ]);
    expect(progressArea.project(settings)).toBeUndefined();
  });
});

type Style = "dyn_sections" | "dyn_counter";

function visit(style: Style, progress: ProgressSettings | undefined) {
  const sections = [
    ...screenIds.map(section_public_id => ({ section_public_id, components: [] })),
    { section_public_id: "help", display_mode: "popup", components: [] },
  ];
  const frame = renderQuoteFrame({
    frame: effectiveFrame("centered", { progress: { style } }).frame,
    effectiveTokens: resolveTokens(getFunnelDesign()), sectionCount: sections.length,
    sectionsHtml: "", bannersMountHtml: "", root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 },
  });
  const doc = miniDocument(`<html><body>${frame}</body></html>`);
  doc.readyState = "loading";
  const context = createContext({
    document: doc, window: new EventTarget(), HTMLElement: MiniNode, CustomEvent, queueMicrotask,
    matchMedia: () => ({ matches: false }), getComputedStyle: () => ({ getPropertyValue: () => "" }),
    console: { warn(_lane: string, _hook: string, error: unknown) { throw error; } },
  });
  const runtime = runInContext(LG_DYN_ENGINE_JS + "\nwindow.__LG_DYN__", context) as {
    c(hook: "boot" | "screenEnter", ...args: unknown[]): void;
  };
  for (const pack of progressArea.packs) runInContext(LG_DYN_PACKS[pack]!.js, context);
  let current = 0;
  runtime.c("boot", {
    config: { sections, dyn: { quote: { progress } } },
    current: () => current, answers: () => ({}), sectionEl: () => null,
  });
  const region = doc.querySelector('[data-frame-region="progress"]')!;
  const host = region.querySelector(`[data-lg-dyn-progress="${style}"]`)!;
  return {
    region, host,
    enter(id: string) {
      current = sections.findIndex(screen => screen.section_public_id === id);
      runtime.c("screenEnter", current, sections[current], doc.createElement("section"));
    },
    widths() {
      const cells = style === "dyn_sections" ? host.querySelectorAll("[data-lg-dyn-seg]") : [host];
      return cells.map(cell => cell.children[1]!.children[0]!.style.width);
    },
  };
}

describe("Fills by in the public progress frame", () => {
  it.each([false, true])("fills each step only at its last live screen with count_current=%s", countCurrent => {
    const page = visit("dyn_sections", { ...mapped(countCurrent), fill: bySteps });
    function check(id: string, aboutDone: boolean, planDone: boolean) {
      page.enter(id);
      expect(page.widths()).toEqual([aboutDone, planDone].map(done => done ? "100%" : "0%"));
      expect(page.host.getAttribute("aria-valuenow")).toBe(String(Number(aboutDone) + Number(planDone)));
      expect(page.host.getAttribute("aria-valuemax")).toBe("2");
    }
    check("plan", false, false);
    check("activity", false, countCurrent);
    check("review", countCurrent, true);
    check("done", true, true);
    check("plan", false, false);
  });

  it.each([false, true])("counts completed steps in the text, bar and ARIA with count_current=%s", countCurrent => {
    const page = visit("dyn_counter", progressArea.project({ ...mapped(countCurrent), fill: bySteps }));
    function check(id: string, done: number) {
      page.enter(id);
      expect(page.host.textContent).toBe(`${done} / 2`);
      expect(page.widths()).toEqual([`${done / 2 * 100}%`]);
      expect(page.host.getAttribute("aria-valuenow")).toBe(String(done));
      expect(page.host.getAttribute("aria-valuemax")).toBe("2");
    }
    check("plan", 0);
    check("activity", countCurrent ? 1 : 0);
    check("review", countCurrent ? 2 : 1);
    check("done", 2);
    check("plan", 0);
  });

  it("keeps named steps with no live screens empty", () => {
    const input = {
      fill: bySteps,
      sections: {
        ...mapped().sections,
        segments: [...segments, { label: "Retired", screens: ["archived"] }, { label: "Unassigned", screens: [] }],
      },
    };
    expect(progressArea.validate(input)).toEqual([]);
    const settings = progressArea.project(input);
    const named = visit("dyn_sections", settings);
    const counter = visit("dyn_counter", settings);
    named.enter("done");
    counter.enter("done");
    expect(named.widths()).toEqual(["100%", "100%", "0%", "0%"]);
    expect(counter.host.textContent).toBe("2 / 4");
    expect(counter.widths()).toEqual(["50%"]);
  });

  it("uses the existing screen counter when there are no named steps", () => {
    const page = visit("dyn_counter", progressArea.project({ fill: bySteps, counter: { hide_on: ["welcome"] } }));
    expect(page.region.hidden).toBe(true);
    page.enter("plan");
    expect(page.region.hidden).toBe(false);
    expect(page.host.textContent).toBe("3 / 6");
    expect(page.widths()).toEqual(["50%"]);
  });

  it.each(["dyn_sections", "dyn_counter"] as const)("draws identical %s markup and styles for Screens passed and absence", style => {
    const base = progressArea.project(mapped());
    const absent = visit(style, base);
    const explicit = visit(style, { ...base, fill: byScreens });
    for (const id of [...screenIds, "help", "activity"]) {
      absent.enter(id);
      explicit.enter(id);
      expect(explicit.region.hidden).toBe(absent.region.hidden);
      expect(explicit.region.innerHTML).toBe(absent.region.innerHTML);
      expect(explicit.region.all().map(node => node.style)).toEqual(absent.region.all().map(node => node.style));
    }
    expect(explicit.widths()).toEqual(style === "dyn_sections" ? ["50%", "50%"] : [`${4 / 6 * 100}%`]);
  });
});
