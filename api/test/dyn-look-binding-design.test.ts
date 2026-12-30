// S2-3.9c (draw-api §10, CR-S8-4): the inspector engine calls bindingsForDesign with the design the Studio canvas draws
// with (CanvasTheme.design, else the default design) before spec bindings become panel markup or the browser's
// data.bindings JSON. A planted spec binding whose absent label comes from a design field shows each design's label;
// the served page's markup cache never gives one design's label to another; the served page's chunk file (one file for
// every page) carries the default design's labels and a page whose design labels otherwise carries its own.
import { createContext, Script } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { lazyWidgetChunkFile, lazyWidgetChunkUrl } from "../src/admin/leadgen/inspector/adapter";
import {
  inspectorBootstrapJson, inspectorClientScriptLazy, renderInspectorV2, type InspectorDesignOptions,
} from "../src/admin/leadgen/inspector/engine";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";
import type { Binding, DesignBinding, EffectiveDesign, ScalarBinding, SpecFile } from "../src/admin/leadgen/inspector/types";
import {
  renderSectionStudio, SECTION_STUDIO_SCRIPT, STUDIO_INSPECTOR_ENTRIES, type CanvasTheme, type StudioSectionView,
} from "../src/admin/leadgen/ui-section-studio";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { miniDocument } from "./helpers/mini-dom";

ensureDynamicRegistered();
const ctx = { sectionPublicId: "lgs_by_design", quoteId: null, live: false };
const ENTRY = "part-yes-no";
const ID = "part-yes-no/content/help-line";
const BOOT = /<script type="application\/json" id="lg-inspector-bootstrap">([\s\S]*?)<\/script>/;
const DESIGN = /<script type="application\/json" id="lg-inspector-design">([\s\S]*?)<\/script>/;
const bootBindings = (html: string) => (JSON.parse(html.match(BOOT)![1]!) as { bindings: Record<string, ScalarBinding> }).bindings;
const pageDesignBindings = (html: string) => {
  const match = html.match(DESIGN);
  return match ? JSON.parse(match[1]!) as Record<string, ScalarBinding> : undefined;
};
const shownValue = (html: string) => miniDocument(html).querySelector(`[data-insp-control="${ID}"] input`)!.getAttribute("value");

// Two canvas designs that differ in one design field; the planted absent label reads that field.
const plain = getFunnelDesign(null) as EffectiveDesign;
const tokens = resolveTokens(getFunnelDesign(null));
const themed = { ...tokens.design, color: { ...tokens.design.color, primary: "#7C2D12" } } as EffectiveDesign;
const label = (design: EffectiveDesign) => "Like the theme · " + design.color.primary;
const PLAIN = label(plain), THEMED = label(themed);

const original = Object.assign({}, ...SPEC_FILES.map(file => file.bindings))[ID] as ScalarBinding;
const byDesign = vi.fn(label);
const designBinding: DesignBinding = { ...original, absentOption: { byDesign } };
// As a spec file may now write it (SpecFile.bindings stays Binding, so the spec casts).
const planted: SpecFile = { lane: "6a", entries: [], bindings: { [ID]: designBinding as Binding }, pending: [] };
const specFiles = SPEC_FILES as SpecFile[];

it("adds nothing to a page whose design gives every byDesign binding the default label", () => {
  expect(original).toMatchObject({ kind: "scalar", path: "props.helper", absentOption: "" });
  for (const design of [plain, themed]) {
    const served = renderInspectorV2(ctx, { entries: STUDIO_INSPECTOR_ENTRIES, served: true, design } as InspectorDesignOptions);
    const inline = renderInspectorV2(ctx, { entries: [ENTRY], design } as InspectorDesignOptions);
    expect(served).not.toContain("lg-inspector-design");
    expect(served).toBe(renderInspectorV2(ctx, { entries: STUDIO_INSPECTOR_ENTRIES, served: true }));
    expect(inline).toBe(renderInspectorV2(ctx, { entries: [ENTRY] }));
    expect(shownValue(inline)).toBe("");
  }
  // The Yes / No arrangement is drawn by the design (CRA-015), so the script always looks for a page's own labels.
  expect(inspectorClientScriptLazy("/x.js")).toContain("lg-inspector-design");
});

describe("a planted spec binding with absentOption { byDesign }", () => {
  beforeAll(() => { specFiles.push(planted); });
  afterAll(() => { specFiles.splice(specFiles.indexOf(planted), 1); });

  it("shows each canvas design's label in the panel markup and in data.bindings (inline bootstrap)", () => {
    for (const [design, expected, other] of [[plain, PLAIN, THEMED], [themed, THEMED, PLAIN]] as const) {
      const html = renderInspectorV2(ctx, { entries: [ENTRY], design } as InspectorDesignOptions);
      expect(shownValue(html)).toBe(expected);
      expect(bootBindings(html)[ID]).toEqual({ ...original, absentOption: expected });
      expect(html).not.toContain(other);
      expect(byDesign).toHaveBeenCalledWith(design);
    }
    // No design given: the design the Studio canvas draws with no Preview theme.
    expect(shownValue(renderInspectorV2(ctx, { entries: [ENTRY] }))).toBe(PLAIN);
    expect(bootBindings(renderInspectorV2(ctx, { entries: [ENTRY] }))[ID]!.absentOption).toBe(PLAIN);
    // The spec's own binding keeps its function.
    expect(designBinding.absentOption).toEqual({ byDesign });
  });

  it("never serves one design's label to another from the served markup cache; the page carries its own labels", () => {
    const served = (design: EffectiveDesign) =>
      renderInspectorV2(ctx, { entries: STUDIO_INSPECTOR_ENTRIES, served: true, design } as InspectorDesignOptions);
    const first = served(plain), other = served(themed), again = served(plain), otherAgain = served(themed);
    expect([first, other, again, otherAgain].map(shownValue)).toEqual([PLAIN, THEMED, PLAIN, THEMED]);
    expect(again).toBe(first);
    expect(otherAgain).toBe(other);
    expect(other).not.toContain(PLAIN);
    // The chunk file's JSON is the default design's (one file for every page): the default page needs nothing more.
    expect((JSON.parse(inspectorBootstrapJson()) as { bindings: Record<string, ScalarBinding> }).bindings[ID]!.absentOption).toBe(PLAIN);
    expect(pageDesignBindings(first)).toBeUndefined();
    expect(pageDesignBindings(other)).toEqual({ [ID]: { ...original, absentOption: THEMED } });
    for (const html of [first, other]) expect(html.match(BOOT)![1]).toBe("");
  }, 60_000);

  it("gives the served Studio script data.bindings with the page's own label", () => {
    const chunk = lazyWidgetChunkFile(), client = inspectorClientScriptLazy(lazyWidgetChunkUrl());
    expect(client).toContain("lg-inspector-design");
    for (const [design, expected] of [[plain, PLAIN], [themed, THEMED]] as const) {
      const document = miniDocument(renderInspectorV2(ctx, { entries: [ENTRY], served: true, design } as InspectorDesignOptions));
      const window = { addEventListener() {}, location: { search: "" } } as Record<string, any>;
      const fetch = vi.fn(async (_url: string) => Response.json({ funnels: [] }));
      const context = createContext({ document, window, location: window.location, URLSearchParams, fetch, setTimeout, console });
      new Script(chunk).runInContext(context);
      // The chunk file fills the default design's bindings on every page.
      expect(bootBindings(`<script type="application/json" id="lg-inspector-bootstrap">${document.getElementById("lg-inspector-bootstrap")!.textContent}</script>`)[ID]!.absentOption).toBe(PLAIN);
      new Script(client).runInContext(context);
      window.__LG_INSPECTOR__.populate(ENTRY, { type: "TwoButtonYesNo", question_id: "q_yn", props: { label: "Own a car?" } });
      const input = document.querySelector(`[data-insp-control="${ID}"] input`) as unknown as { value: string };
      // An absent help line shows the design's label, and that label is "no change" for the binder.
      expect(input.value).toBe(expected);
      expect(window.__LG_INSPECTOR__.changes()).toEqual([]);
    }
  });

  it("the Studio page resolves with its canvas theme's design (served and inline)", () => {
    const view: StudioSectionView = {
      public_id: "lgs_by_design", section_name: "By design", status: "active", activity: "auto", vertical: "auto",
      headline_text: "Own a car?", subheadline_text: null, continue_mode: "button", address_validation_enabled: false,
      content: { components: [
        { type: "TwoButtonYesNo", question_id: "q_yn", internal_field: "q_yn", answer_type: "boolean", props: { label: "Own a car?" } },
        { type: "ContinueButton", question_id: "c1", props: { label: "Next" } },
      ] } as unknown as StudioSectionView["content"],
    };
    const summary = { publishable: true, status: "ok" as const, required_missing_total: 0, required_mapped_total: 0, required_fields_total: 0 };
    const canvasTheme: CanvasTheme = { design: themed as CanvasTheme["design"], roles: tokens.roles };
    const studio = (lazyWidgets: boolean, theme?: CanvasTheme) =>
      renderSectionStudio(view, summary, "<span>Active</span>", false, 0, false, [], { ...ctx, lazyWidgets }, theme);
    expect(shownValue(studio(true))).toBe(PLAIN);
    expect(pageDesignBindings(studio(true))).toBeUndefined();
    const themedServed = studio(true, canvasTheme);
    expect(shownValue(themedServed)).toBe(THEMED);
    expect(pageDesignBindings(themedServed)).toEqual({ [ID]: { ...original, absentOption: THEMED } });
    expect(SECTION_STUDIO_SCRIPT).toContain("lg-inspector-design");
    const themedInline = studio(false, canvasTheme);
    expect(shownValue(themedInline)).toBe(THEMED);
    expect(bootBindings(themedInline)[ID]!.absentOption).toBe(THEMED);
    expect(bootBindings(studio(false))[ID]!.absentOption).toBe(PLAIN);
  }, 60_000);
});
