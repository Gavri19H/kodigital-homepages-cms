import { afterEach, expect, it, vi } from "vitest";
import { renderComposedVariantPreview, type ComposedVariantPreviewInput } from "../src/admin/leadgen/quotes-handlers";
import { effectiveFrame, FRAME_PROGRESS_POSITIONS } from "../src/public/leadgen/designs/frames";
import * as registry from "../src/public/leadgen/dynamic/registry";
import * as engine from "../src/public/leadgen/look/engine";
import type { MapRow } from "../src/public/leadgen/look/map/index";
import * as reader from "../src/public/leadgen/look/reader";
import type { Looks } from "../src/public/leadgen/look/shape";
import * as serve from "../src/public/leadgen/serve";
import { makeResolved } from "./helpers/leadgen-analytics-harness";

// CR-S2-41/F, c2d191f1 theme-progress.json lines 2, 11, 15, 16. Keep the catalogue's
// scalar bindings and roles. Only supply the four presets until S5 installs them.
vi.mock(import("../src/public/leadgen/look/map/index"), async original => {
  const catalogue = await original();
  const keys: Record<string, string> = {
    "progress.style": "place.variant", "progress.show_label": "place.variant",
    "progress.position": "place.region", "mobile.progress_position": "place.region@phone",
  };
  return { ...catalogue, MAP_ROWS: catalogue.MAP_ROWS.map((row): MapRow => {
    if (row.entry !== "theme-progress" || row.kind) return row;
    const key = keys[row.binding.path];
    if (!key) return row;
    const label = row.binding.path === "progress.show_label";
    const binding = label ? { ...row.binding, valueMap: [{ option: "Show", stored: true }, { option: "Hide", stored: false }] }
      : row.binding;
    const options = label ? { true: { [key]: "label" }, false: { [key]: "no_label" } }
      : Object.fromEntries(binding.valueMap.map(({ stored }) => [String(stored), { [key]: String(stored) }]));
    return { ...row, binding, kind: "look", look_kind: "preset", look: [key], options, why: "", owner: "S5" };
  }) };
});

afterEach(() => { vi.restoreAllMocks(); });

const destinations = [
  { role: "progress_row", key: "place.region", path: "progress.position", values: FRAME_PROGRESS_POSITIONS,
    field: (position: string) => ({ progress: { position } }) },
  { role: "progress_row", key: "place.region@phone", path: "mobile.progress_position", values: ["top", "under_header"],
    field: (progress_position: string) => ({ mobile: { progress_position } }) },
  { role: "progress_label", key: "place.variant", path: "progress.show_label", values: ["label", "no_label"],
    field: (value: string) => ({ progress: { style: "percent", show_label: value === "label" } }) },
];

type Options = Pick<ComposedVariantPreviewInput, "mode" | "savedTemplateDefaults" | "draftTheme" | "draftFrameConfig" |
  "draftFrameOverrides"> & { saved?: Looks; own?: Looks; variant?: object; marker?: boolean; headerParts?: boolean };

function draw(frame: object | null, { saved, own, variant, marker = true, headerParts, ...options }: Options = {}) {
  const { quote, funnel, variant: arm, sections } = makeResolved(["1", "2"].map(n =>
    ({ public_id: "lgs_" + n.repeat(26), content_version: 1 })));
  quote.public_id = "lgq_" + "0".repeat(26);
  funnel.public_id = "lgf_" + "0".repeat(26);
  arm.public_id = "lgn_" + "0".repeat(26);
  funnel.frame_config_json = frame && JSON.stringify({ template: "minimal", ...frame });
  funnel.theme_json = JSON.stringify({ theme_id: "sample", engine: marker ? "dyn" : undefined, looks: own });
  arm.frame_overrides_json = variant ? JSON.stringify(variant) : null;
  const rows = sections.map(({ section }) => ({ ...section, headline_text: "Question" }));
  const header = { ...rows[0]!, public_id: "lgs_header", content_json: JSON.stringify({
    components: [{ type: "TextBlock", question_id: "title", props: { text: "Title" } }],
  }) };
  const input: ComposedVariantPreviewInput = {
    quote, funnel, variant: arm, sections: rows, mode: "frame", adminPreview: true, ...options,
    ...(headerParts && { header: [{ section: header, position: 0 }],
      quoteDyn: { quote: { header: { section: header.public_id, slots: ["left"] } } } }),
    themeRecord: { id: "sample", name: "Sample", looks: saved,
      roles: { brand_primary: "#111111", accent: "#333333", page_bg: "#ffffff", card: "#ffffff",
        text: "#222222", success: "#117733", error: "#bb2222" },
      typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
      controls: { field_height: "medium", button_size: "m", corners: "rounded" } },
  };
  const before = JSON.stringify(input);
  const result = renderComposedVariantPreview(input)!;
  expect(JSON.stringify(input)).toBe(before);
  return result;
}

it("draws every progress choice like its legacy field in Play and on each composed step without custom header parts", () => {
  for (const { role, key, values, field, path } of destinations) {
    const drawings = new Set<string>();
    const base = path === "progress.show_label" ? { progress: { style: "percent" } } : {};
    for (const [i, value] of values.entries()) {
      const own = { [role]: { [key]: value } };
      const other = values[(i + 1) % values.length]!;
      const stale = field(other);
      const legacy = draw(field(value)).html!;
      drawings.add(legacy);
      const play = draw(stale, { own });
      expect(play.html, path + " " + value).toBe(legacy);
      expect(play.playHeader, path).toBeDefined();
      expect(draw(stale, { own, mode: "all" }).pages, path).toEqual(draw(field(value), { mode: "all" }).pages);
      expect(draw(base, { saved: own }).html, path).toBe(legacy);
      // A choice stored only as a look still needs a Play mount when it equals the template default.
      expect(draw(base, { saved: own }).playHeader, path + " " + value).toBeDefined();
      expect(draw(base, { saved: { [role]: { [key]: other } }, own }).html, path).toBe(legacy);
      expect(draw(stale, { saved: own }).html, path).toBe(draw(stale).html);
      expect(draw(base, { own, variant: stale }).html, path).toBe(draw(stale).html);
    }
    expect(drawings.size, path).toBe(values.length);
  }
});

it("keeps template fallback, draft precedence, colour and strip recovery and the PHONE movement limits", () => {
  const saved = { progress_row: { "place.region": "top" } };
  const progress = { position: "top" };
  // Without an assigned theme or template, the look alone cannot create a frame.
  expect(draw(null, { draftTheme: { looks: saved } })).toEqual(draw(null, { draftTheme: {} }));
  const themed = draw(null, { saved });
  expect(themed.html).toBe(draw({ header: { enabled: false }, progress }).html);
  expect(themed.html).not.toContain('data-frame-region="logo"');
  const savedTemplateDefaults = effectiveFrame("header-footer").frame;
  expect(draw(null, { saved, savedTemplateDefaults }).html).toBe(draw({ progress }, { savedTemplateDefaults }).html);

  const brand_logos = { enabled: true, items: [{ url: "/logo.svg", alt: "Sample" }] };
  const draftTheme = { theme_id: "sample", looks: { progress_row: { "place.region": "above_unit" },
    progress_label: { "state.picked.text_colour": "#123456" }, brand_strip: { "place.variant": "grid" } } };
  const draftFrameConfig = { template: "minimal", brand_logos, progress: { style: "dyn_sections", label_upcoming: "own_334455" } };
  const draft = draw({}, { saved, draftTheme, draftFrameConfig, variant: { progress: { style: "hidden" } },
    draftFrameOverrides: { progress: { position: "in_card" } }, mode: "section" });
  expect(draft.html).toBe(draw({ brand_logos: { ...brand_logos, layout: "grid" }, progress: { style: "dyn_sections",
    position: "in_card", label_active: "own_123456", label_upcoming: "own_334455" } }, { mode: "section" }).html);
  expect(draft.html).toContain("lg-frame-brand-logos--grid");
  expect(draft.html).toContain("lg-frame-progress--active-own_123456");
  for (const phone of ["top", "under_header", "above_unit", "in_card"]) {
    const own = { progress_row: { "place.region@phone": phone } };
    expect(draw({ progress: { position: "in_card" } }, { own }).html).not.toContain("lg-frame--m-progress-");
    if (phone === "above_unit" || phone === "in_card") expect(draw({}, { own })).toEqual(draw({}));
    const html = draw({ progress: { position: "above_unit" } }, { own }).html!;
    expect(html.includes("lg-frame--m-progress-" + phone)).toBe(phone === "top" || phone === "under_header");
  }
});

it("resolves only after the page decision and preserves engine inputs, requested packs, config and classic bytes", () => {
  const decisions = vi.spyOn(engine, "decideEngine"), packs = vi.spyOn(registry, "packsFor");
  const sheets = vi.spyOn(serve, "dynamicPageCss"), reads = vi.spyOn(reader, "markupRecord");
  function capture(style: string, marker: boolean, own?: Looks) {
    vi.clearAllMocks();
    const result = draw({ progress: { style } }, { marker, own, headerParts: true });
    const page = decisions.mock.calls.findIndex(([input]) => "framePacks" in input);
    expect(page).toBeGreaterThanOrEqual(0);
    expect(!!result.dynEngine).toBe(marker || style === "dyn_counter");
    if (result.dynEngine) {
      expect(packs).toHaveBeenCalled();
      expect(sheets).toHaveBeenCalledTimes(1);
      expect(!!sheets.mock.calls[0]![3]?.length).toBe(style === "dyn_counter");
      if (own) expect(reads.mock.invocationCallOrder[0]).toBeGreaterThan(decisions.mock.invocationCallOrder[page]!);
    } else expect(reads).not.toHaveBeenCalled();
    const bare = draw({ progress: { style } }, { marker, own });
    // RQ-P04-33: a stored look also chooses packs. Every request gets exactly the stored one, in this place only.
    const packCalls = packs.mock.calls.map(([config, dyn, parts, marked, looks, ...rest]) => {
      expect(looks, "the look the packs are asked for with").toEqual(own ?? {});
      return [config, dyn, parts, marked, ...rest];
    });
    return JSON.stringify({ inputs: decisions.mock.calls, decisions: decisions.mock.results, packs: packCalls,
      requested: packs.mock.results, framePacks: sheets.mock.calls.map(args => args[3]),
      config: [result.config, bare.config], engine: [result.dynEngine, bare.dynEngine],
      classic: result.dynEngine ? undefined : [result, bare] });
  }
  for (const [style, marker] of [["bar", false], ["bar", true], ["dyn_counter", false]] as const) {
    const plain = capture(style, marker);
    for (const { role, key, values } of destinations) for (const value of values) {
      expect(capture(style, marker, { [role]: { [key]: value } }), key + " " + value).toBe(plain);
    }
  }
});

it("detects each planted omission from the frame inverse against the legacy drawing", () => {
  const original = reader.markupRecord;
  const inverse = vi.spyOn(reader, "markupRecord");
  for (const { role, key, path, values, field } of destinations) {
    const own = { [role]: { [key]: values[0]! } }, stale = field(values[1]!);
    const expected = draw(field(values[0]!)).html;
    inverse.mockImplementation(original);
    expect(draw(stale, { own }).html, path).toBe(expected);
    inverse.mockImplementation((record, looks, rows) => original(record, looks, rows.filter(r => r.binding.path !== path)));
    expect(draw(stale, { own }).html, path).not.toBe(expected);
  }
});
