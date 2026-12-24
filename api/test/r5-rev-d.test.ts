// R5-REV-D (release-5 re-review): Edit on canvas draws the saved soft box on its first paint in the funnel theme and
// redraws a pick waiting to save; Icon cards keeps a stored "Answers per row".
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, describe, expect, it, vi } from "vitest";
import {
  buildSectionStudioScript, renderSectionStudio, SECTION_STUDIO_SCRIPT, studioCanvasFrameSrcdoc, type StudioSectionView,
} from "../src/admin/leadgen/ui-section-studio";
import type { LeadgenComponentNode, LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => vi.unstubAllGlobals());

const design = getFunnelDesign(null);
const pill: LeadgenSectionContent = { components: [{
  type: "TextBlock", question_id: "q_pill", props: { role: "body", text: "Over 151,000 ratings",
    dyn: { text_look: { background: "soft_box_theme_colour", box_shape: "pill" } } },
} as LeadgenComponentNode] };
const classic: LeadgenSectionContent = { components: [{
  type: "TextBlock", question_id: "q_plain", props: { role: "body", text: "Plain" },
} as LeadgenComponentNode] };

describe("M-1: the canvas first paint", () => {
  ensureDynamicRegistered();
  it("defines the colour roles a saved soft box paints with (default theme)", () => {
    const doc = studioCanvasFrameSrcdoc(pill, design);
    expect(doc).toContain(`--lg-dyn-role-brand_primary:${resolveTokens(design).roles.brand_primary}`);
    expect(doc).toContain("border-radius:var(--lg-radius-full)");
  });
  it("draws the funnel theme's roles when the Preview theme is known", () => {
    const tokens = resolveTokens(design);
    const theme = { design: tokens.design, roles: { ...tokens.roles, brand_primary: "#A00101" } };
    expect(studioCanvasFrameSrcdoc(pill, design, undefined, theme)).toContain("--lg-dyn-role-brand_primary:#A00101");
  });
  it("leaves a section with no dynamic setting byte-identical", () => {
    expect(studioCanvasFrameSrcdoc(classic, design)).not.toContain("--lg-dyn-role-");
  });
});

describe("M-1: the canvas re-render in the V2 inspector", () => {
  type Ctx = Parameters<typeof renderSectionStudio>[7];
  const script = (inspector?: Ctx) => buildSectionStudioScript(true, undefined, false, false, true, inspector, true);
  it("sends the inspector's draft and the Preview theme; the classic Studio keeps its request", () => {
    const v2 = script({ live: true, sectionPublicId: null, quoteId: null, themeId: "thm_walk" });
    expect(v2).toContain("var draft = canvasDraftSection()");
    expect(v2).toContain("previewBody.content_json = JSON.stringify(draft.content)");
    expect(v2).toContain("previewBody.design_overrides = draft.design_overrides || null");
    expect(v2).toContain("previewBody.theme_id = previewTheme");
    expect(v2).toContain('var canvasStartTheme = "thm_walk"');
    expect(v2).toContain("inspectorApi.on('changes', redrawCanvasDraft)");
    const classicScript = script();
    expect(classicScript).not.toContain("canvasDraftJson");
    expect(classicScript).not.toContain("canvasDraftSection");
    expect(classicScript).toContain("previewBody.studio_hidden_buttons = true");
  });
  it("the wrapper rewrites only the canvas request", () => {
    const v2 = script({ live: true, sectionPublicId: null, quoteId: null });
    const start = v2.indexOf("  function fetch(url, init) {");
    const end = v2.indexOf("\n  }", start) + 4;
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
    const run = runInNewContext(v2.slice(start, end) + "\nfetch", {
      canvasDraftSection: () => ({ content: { components: ["draft"] }, design_overrides: { verticalAlign: "center" } }),
      canvasThemeId: () => "thm_walk",
      // FULL-FI (P05 branding): the canvas request also names the section and asks for the picture editor's branding.
      state: { public_id: "lgs_walk_multi" },
      document: { getElementById: () => null }, // WI-14a: the request also asks Preview's theme picker; no theme is picked here.
      globalThis: { fetch: (url: string, init: { body: string }) => calls.push({ url, body: JSON.parse(init.body) }) },
      JSON, Object,
    }) as (url: string, init: { body: string }) => void;
    run("/api/admin/leadgen/sections/preview", { body: JSON.stringify({ content_json: "{}", viewport: "desktop" }) });
    run("/api/admin/leadgen/sections/preview", { body: JSON.stringify({ content_json: "{}", runtime: true }) });
    expect(calls[0]!.body).toEqual({ content_json: JSON.stringify({ components: ["draft"] }), viewport: "desktop",
      design_overrides: { verticalAlign: "center" }, look_read_back: true, studio_hidden_buttons: true, theme_id: "thm_walk",
      picture_editor: true, picture_quote: expect.any(Number),
      headline: "", subheadline: "", // the draft's title and subtitle, as they are typed (ec447891a); this draft has none
      section_public_id: "lgs_walk_multi" });
    expect(calls[1]!.body).toEqual({ content_json: "{}", runtime: true });
  });
});

// m-1: the same stored Walk Multi-select and island harness as r5-rev-b.test.ts (MAJOR 6).
type Row = Partial<Omit<StudioSectionView, "content" | "address_validation_enabled">> & { id: number; public_id: string; content_json: string };
const [row] = JSON.parse(readFileSync(new URL("./fixtures/r5a2-walk-multi.json", import.meta.url), "utf8")) as Row[];
const content = (): LeadgenSectionContent => JSON.parse(row!.content_json);
const stored = (): LeadgenComponentNode => content().components.find(node => node.internal_field === "stressSymptoms")!;
type Target = { option: string; type: string; look?: string; columns?: number };
function openStudio() {
  const view: StudioSectionView = {
    public_id: row!.public_id, section_name: row!.section_name ?? "Walk", status: row!.status ?? "active",
    activity: row!.activity ?? "Walk", vertical: row!.vertical ?? "Walk", headline_text: row!.headline_text ?? "",
    subheadline_text: row!.subheadline_text ?? null, continue_mode: row!.continue_mode ?? "button",
    address_validation_enabled: false, content: content(),
  };
  const html = renderSectionStudio(view, {
    status: "ok", publishable: true, required_fields_total: 1, required_mapped_total: 1, required_missing_total: 0,
  }, "", false, 0, false, [], { live: true, sectionPublicId: row!.public_id, quoteId: null });
  const document = miniDocument('<html><body>' + html + '<script id="lg-section-data" type="application/json">' +
    JSON.stringify(view).replace(/</g, "\\u003c") + "</script></body></html>");
  const firstPaint = SECTION_STUDIO_SCRIPT.indexOf("  // --- first paint");
  const window = { location: { search: "?inspector=2" }, addEventListener() {} } as {
    location: { search: string }; addEventListener(): void;
    __LG_INSPECTOR__?: { studio: { swapType(node: LeadgenComponentNode, target: Target): boolean } };
  };
  const island = runInNewContext(SECTION_STUDIO_SCRIPT.slice(0, firstPaint) + `
    return { select: selectComponent, selected: selectedNode };
  }());`, {
    document, window, URLSearchParams, setTimeout: vi.fn(), clearTimeout: vi.fn(), fetch: vi.fn(() => new Promise(() => {})),
  }) as { select(id: string): void; selected(): LeadgenComponentNode };
  island.select(stored().question_id!);
  return { island, swap: (target: Target) => window.__LG_INSPECTOR__!.studio.swapType(island.selected(), target) };
}

describe("m-1: Icon cards keeps Answers per row", () => {
  it("2 per row -> List with circles -> Icon cards keeps design_overrides.columns and drops only the look", () => {
    const { island, swap } = openStudio();
    const base = island.selected();
    expect(swap({ option: "2 per row", type: "MultiChoiceCardGroup", columns: 2 })).toBe(true);
    expect(swap({ option: "List with circles", type: "MultiChoiceCardGroup", look: "list_circles" })).toBe(true);
    expect(island.selected().design_overrides?.columns).toBe(2);
    expect(swap({ option: "Icon cards", type: "MultiChoiceCardGroup" })).toBe(true);
    expect(island.selected()).toEqual({ ...base, design_overrides: { ...base.design_overrides, columns: 2 } });
    // Already Icon cards: nothing to write.
    expect(swap({ option: "Icon cards", type: "MultiChoiceCardGroup" })).toBe(false);
  }, 60_000);
});
