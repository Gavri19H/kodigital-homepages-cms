import { existsSync, readFileSync } from "node:fs";
import { setImmediate as nextTurn } from "node:timers/promises";
import { Script } from "node:vm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { checkConformance } from "../src/admin/leadgen/inspector/conformance";
import { allControlsOf, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { spec, themeScreenClientScript } from "../src/admin/leadgen/inspector/spec/screens-theme";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { QUOTE_EDITOR_SCRIPT } from "../src/admin/leadgen/quotes-tabs/funnel";
import { renderMediaPickerModal } from "../src/admin/leadgen/quotes-tabs/shared";
import { effectiveFrame, validateFrameConfig, type StoredFrameConfig } from "../src/public/leadgen/designs/frames";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { progressArea, type ProgressSettings } from "../src/public/leadgen/dynamic/l6/progress-area";
import { visualsThemeGroup, VISUAL_PALETTE } from "../src/public/leadgen/dynamic/l6/theme-visuals";
import frameFixtures from "./fixtures/fbc-8a-live-themes.json";
import { MiniNode, miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => vi.unstubAllGlobals());

const screens = ["theme-header", "theme-progress"] as const;
type Screen = (typeof screens)[number];
type Owner = "frame" | "quote-area:progress" | "theme";
interface Inspector {
  records(name: Owner, provider: { read(): object; write(record: object, paths: string[]): void }): void;
  populate(screen: Screen, record: object, target: { owner: Owner }): void;
  collect<T extends object>(original: T): { changed: boolean; record: T };
  collectOwners(): { owner: Owner; record: object; paths: string[] }[];
  saveOwners(): Promise<{ saved: string[]; failed: unknown[] }>;
  changes(): { path: string }[];
}
const header = "theme-header/header/";
const extras = "theme-header/extras/";
const style = "theme-progress/style/";
const look = "theme-progress/look/";
const counter = header + "screen-counter-today-s-progress-counter-shown-in-the-header";
const side = header + "counter-side";
const toggle = extras + "tagline-under-the-logo";
const source = extras + "tagline-text";
const own = extras + "own-tagline";
const hide = style + "hide-on-screens-that-are-in-no-step";
const count = style + "count-the-current-screen-as-done";
const track = look + "track-same-colour-as-chart-colours-track";
const styleChoices: Record<string, string> = {
  hidden: "Off", bar: "Thin bar", dyn_counter: "Counter + bar", dyn_sections: "Named steps", numbered: "Numbered",
  dots: "Dots", percent: "Percent", icon_on_track: "Icon on track",
};
const sections = {
  segments: [{ label: "About you", screens: ["one"] }, { label: "Your plan", screens: ["two", "three"] }],
  hide_on: ["four"], hide_unmapped: true,
};
const copied = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/leadgen_funnels.json", import.meta.url);
const frames: { id: number; frame_config_json: string | null }[] =
  existsSync(copied) ? JSON.parse(readFileSync(copied, "utf8")) : frameFixtures;

// The CMS picker notifies the frame widget by updating its thumbnail after a pick.
class ThumbnailObserver {
  private restore?: () => void;
  constructor(private readonly notify: () => void) {}
  observe(node: MiniNode) {
    const set = node.setAttribute;
    node.setAttribute = (name, value) => {
      set.call(node, name, value);
      if (name === "src") queueMicrotask(() => { if (this.restore) this.notify(); });
    };
    this.restore = () => { node.setAttribute = set; };
  }
  disconnect() { this.restore?.(); this.restore = undefined; }
}

function inspector(settings: ProgressSettings = {}, theme: object = {}, media?: typeof fetch) {
  const document = miniDocument('<html><head></head><body><div id="lg-quote-editor">' + renderMediaPickerModal(false) + renderInspectorV2(
      { live: true, sectionPublicId: null, quoteId: 1 }, { entries: screens },
    ) + "</div></body></html>");
  const window = { location: { hash: "" }, addEventListener() {}, setTimeout: () => 1, clearTimeout() {} };
  const context = { document, window, Event, FormData, fetch: media, setTimeout: window.setTimeout, MutationObserver: ThumbnailObserver };
  if (media) new Script(QUOTE_EDITOR_SCRIPT).runInNewContext(context);
  new Script(themeScreenClientScript("theme")).runInNewContext(context);
  const client = (window as typeof window & { __LG_INSPECTOR__: Inspector }).__LG_INSPECTOR__;
  const writeProgress = vi.fn();
  const writeTheme = vi.fn();
  client.records("quote-area:progress", { read: () => settings, write: writeProgress });
  client.records("theme", { read: () => theme, write: writeTheme });
  function field(id: string) { return document.querySelector(`[data-insp-control="${id}"]`)!; }
  function pick(id: string, label: string) {
    const option = field(id).querySelectorAll("[data-insp-option]").find(node => node.getAttribute("data-insp-option") === label);
    expect(option, id + " / " + label).toBeDefined();
    expect(option!.disabled).toBe(false);
    option!.click();
  }
  function input(id: string) { return field(id).querySelector("[data-insp-input]")!; }
  function check(id: string, value: boolean) {
    const box = input(id);
    expect(box.disabled, id).toBe(false);
    box.checked = value;
    box.fire("change");
  }
  return {
    document, client, field, pick, input, check, writeProgress, writeTheme,
    selected(id: string) {
      const selected = field(id).querySelector('[aria-pressed="true"]');
      return selected?.getAttribute("data-insp-option") ?? selected?.textContent;
    },
    open: (screen: Screen, record: StoredFrameConfig = {}) => client.populate(screen, record, { owner: "frame" }),
  };
}

it("accounts for every catalogue control and gives each remaining dependency a local reason", () => {
  const ids = allControlsOf(screens);
  const owned = (id: string) => ids.includes(id);
  const bindings = Object.fromEntries(Object.entries(spec.bindings).filter(([id]) => owned(id)));
  const pending = spec.pending.filter(owned);
  const pendingReasons = Object.fromEntries(Object.entries(spec.pendingReasons!).filter(([id]) => owned(id)));
  // K5 adds Brand name, Header row height, Counter total and Start offset. K1 adds two progress label colours.
  expect(ids.filter(id => id.startsWith("theme-header/"))).toHaveLength(21);
  expect(ids.filter(id => id.startsWith("theme-progress/"))).toHaveLength(26);
  // contract theme-progress Step names, L8b-42: bound to the sections.segments list (conductor ruling round 44).
  // P15 (integrator H2/H3/H4): Logo (incl. No logo) and the logo's screen-reader description have storage now.
  expect(pending).toEqual([]);
  expect(Object.keys(pendingReasons).sort()).toEqual([...pending].sort());
  for (const reason of Object.values(pendingReasons)) expect(reason).toMatch(/^NEEDS: /);
  expect(checkConformance({
    catalogue: CATALOGUE.filter(entry => screens.some(id => entry.id === id)), keys: ALL_KEYS,
    specs: [{ lane: "8b", entries: screens, bindings, pending, pendingReasons }],
    widgets: inspectorWidgets(), liveSections: [],
  })).toEqual([]);
  for (const record of [{ header: { logo_source: "none" } }, { header: { logo_alt: "Own description" } }]) {
    expect(validateFrameConfig(record).problems.filter(issue => issue.severity === "error")).toEqual([]);
  }
});

it.each(screens)("opens every copied frame on %s with zero edits or owner writes", async screen => {
  const settings = { sections, counter: { hide_on: ["four"] } };
  const ui = inspector(settings, { dyn: { visuals: { track: "#AAbbCC" } } });
  const records = frames.flatMap(row => row.frame_config_json ? [row.frame_config_json] : []);
  expect(records.length).toBeGreaterThan(0);
  for (const json of [...records, "{}"]) {
    const frame: StoredFrameConfig = JSON.parse(json);
    ui.open(screen, frame);
    if (screen === "theme-header") {
      const shown = effectiveFrame(frame).frame.header;
      expect(ui.input(header + "show-the-header").checked).toBe(shown.enabled);
      expect(ui.input(header + "header-stays-on-top-while-scrolling").checked).toBe(shown.sticky);
      expect(ui.selected(counter)).toBe("Off");
    } else {
      const shownStyle = effectiveFrame(frame).frame.progress.style;
      expect(ui.selected(style + "style")).toBe(styleChoices[shownStyle] ?? shownStyle);
      expect(ui.input(hide).checked).toBe(true);
      expect(ui.input(count).checked).toBe(false);
    }
    const result = ui.client.collect(frame);
    expect(result.changed).toBe(false);
    expect(JSON.stringify(result.record)).toBe(json);
    expect(JSON.stringify(frame)).toBe(json);
    expect(ui.client.changes()).toEqual([]);
    expect(ui.client.collectOwners()).toEqual([]);
    expect(await ui.client.saveOwners()).toEqual({ saved: [], failed: [] });
  }
  expect(ui.writeProgress).not.toHaveBeenCalled();
  expect(ui.writeTheme).not.toHaveBeenCalled();
});

it("saves sticky row dimensions independently, accepts zero spacing and removes cleared overrides", () => {
  const frame = { progress: { sticky: true } };
  const rows = [["sticky-row-minimum-height", "73"], ["space-above-sticky-row", "0"], ["sticky-row-vertical-padding", "6"]] as const;
  const ui = inspector();
  ui.open("theme-progress", frame);
  expect(ui.client.collect(frame)).toMatchObject({ changed: false, record: frame });
  for (const [key, value] of rows) {
    const field = ui.input(look + key);
    expect(field.value).toBe("");
    field.value = value;
    field.fire("input");
  }
  const saved = ui.client.collect(frame).record;
  expect(saved).toEqual({ progress: { sticky: true, row_height_px: 73, row_margin_top_px: 0, row_padding_px: 6 } });
  expect(validateFrameConfig(saved).config).toEqual(saved);
  const again = inspector();
  again.open("theme-progress", saved);
  expect(again.client.collect(saved).changed).toBe(false);
  for (const [key, value] of rows) {
    const field = again.input(look + key);
    expect(field.value).toBe(value);
    field.value = "";
    field.fire("input");
  }
  expect(again.client.collect(saved).record).toEqual(frame);
  for (const progress of [{ row_height_px: 0 }, { row_margin_top_px: -1 }, { row_padding_px: 0.5 }]) {
    expect(validateFrameConfig({ progress }).problems.some(p => p.severity === "error")).toBe(true);
  }
});

describe("header counter", () => {
  it("K5 saves and reloads explicit header settings and removes cleared numbers", async () => {
    const frame = { header: { brand_name: "Walking" } };
    const ui = inspector();
    ui.open("theme-header", frame);
    expect(ui.selected(header + "brand-name")).toBe("Show");
    expect(ui.input(header + "counter-total").disabled).toBe(true);
    ui.pick(header + "brand-name", "None");
    ui.pick(counter, "5 / 52");
    for (const [key, value] of [["counter-total", "52"], ["start-offset", "3"], ["header-row-height", "48"]] as const) {
      const box = ui.input(header + key);
      expect(box.disabled).toBe(false);
      box.value = value;
      box.fire("input");
    }
    const saved = ui.client.collect(frame).record;
    expect(saved).toEqual({ header: { brand_name: "Walking", brand_name_mode: "none", row_height_px: 48 } });
    const progress = ui.client.collectOwners().find(row => row.owner === "quote-area:progress")!.record;
    expect(progress).toEqual({ counter: { place: "header", format: "number", hide_on: [], start_offset: 3, total: 52 } });
    expect(progressArea.validate(progress)).toEqual([]);
    const reloaded = inspector(progress);
    reloaded.open("theme-header", saved);
    expect(reloaded.selected(header + "brand-name")).toBe("None");
    expect(reloaded.input(header + "counter-total").value).toBe("52");
    expect(reloaded.input(header + "start-offset").value).toBe("3");
    expect(reloaded.input(header + "header-row-height").value).toBe("48");
    expect(await reloaded.client.saveOwners()).toEqual({ saved: [], failed: [] });
    for (const id of ["counter-total", "start-offset", "header-row-height"]) {
      reloaded.input(header + id).value = "";
      reloaded.input(header + id).fire("change");
    }
    expect(reloaded.client.collect(saved).record.header).not.toHaveProperty("row_height_px");
    expect(reloaded.client.collectOwners().find(row => row.owner === "quote-area:progress")!.record)
      .toEqual({ counter: { place: "header", format: "number", hide_on: [] } });
  });

  it("changes only format or side and keeps hidden screens and named steps when switched off", async () => {
    const saved = { counter: { hide_on: ["three"], place: "header", format: "number", side: "left" }, sections } satisfies ProgressSettings;
    const ui = inspector(saved);
    const frame = { header: { enabled: true }, progress: { show_label: false } };
    ui.open("theme-header", frame);
    expect(ui.selected(counter)).toBe("5 / 52");
    expect(ui.selected(side)).toBe("Left");
    ui.pick(counter, "Step 5 of 52");
    expect(ui.client.collectOwners()).toEqual([{
      owner: "quote-area:progress", changed: true, paths: ["counter.format"],
      record: { ...saved, counter: { ...saved.counter, format: "step_words" } },
    }]);
    ui.pick(counter, "5 / 52");
    expect(ui.client.collectOwners()).toEqual([]);
    ui.pick(side, "Right");
    expect(ui.client.collectOwners()[0]?.paths).toEqual(["counter.side"]);
    ui.pick(counter, "Off");
    const off = { sections, counter: { hide_on: ["three"] } };
    expect(progressArea.validate(off)).toEqual([]);
    expect(await ui.client.saveOwners()).toEqual({ saved: ["quote-area:progress"], failed: [] });
    expect(ui.writeProgress).toHaveBeenCalledExactlyOnceWith(off, ["counter.format", "counter.place", "counter.side"]);
    expect(ui.field(side).querySelector("button")!.disabled).toBe(true);
    expect(ui.client.collect(frame)).toEqual({ changed: false, record: frame });
  });

  it("creates the required counter fields only on a pick and can undo that first pick", () => {
    const ui = inspector();
    ui.open("theme-header");
    expect(ui.client.collectOwners()).toEqual([]);
    ui.pick(counter, "5 / 52");
    const record = ui.client.collectOwners()[0]!.record;
    expect(record).toEqual({ counter: { hide_on: [], place: "header", format: "number" } });
    expect(progressArea.validate(record)).toEqual([]);
    ui.pick(counter, "Off");
    expect(ui.client.collectOwners()).toEqual([]);
  });

  it("shows an incomplete legacy counter as Off until the operator selects a format", () => {
    const saved = { counter: { hide_on: ["welcome"], place: "header", side: "left" } } satisfies ProgressSettings;
    const ui = inspector(saved);
    ui.open("theme-header");
    expect(ui.selected(counter)).toBe("Off");
    expect(ui.client.collectOwners()).toEqual([]);
    ui.pick(counter, "5 / 52");
    const edit = ui.client.collectOwners()[0]!;
    expect(edit.paths).toEqual(["counter.format"]);
    expect(progressArea.project(edit.record)).toEqual({ counter: { ...saved.counter, format: "number" } });
    ui.pick(counter, "Off");
    expect(ui.client.collectOwners()).toEqual([]);
  });
});

it("keeps legacy own copy, switches its source, and turns off a site tagline", () => {
  const ui = inspector();
  const frame = { header: { tagline: "Original copy", logo_source: "cms_fallback" } } satisfies StoredFrameConfig;
  ui.open("theme-header", frame);
  // Catalogue theme-header note: today's "CMS fallback" logo choice opens as "Site logo, with fallback".
  expect(ui.selected(header + "logo")).toBe("Site logo, with fallback");
  expect(ui.input(toggle).checked).toBe(true);
  expect(ui.selected(source)).toBe("Own tagline for this funnel");
  expect(ui.input(own).value).toBe("Original copy");
  ui.pick(source, "Own tagline for this funnel");
  expect(ui.client.collect(frame).changed).toBe(false);
  ui.pick(source, "Site tagline (from site settings)");
  expect(ui.client.collect(frame).record.header).toEqual({ ...frame.header, tagline_source: "site" });
  const site = { header: { ...frame.header, tagline_source: "site" } } satisfies StoredFrameConfig;
  ui.open("theme-header", site);
  ui.check(toggle, false);
  const off = ui.client.collect(site).record;
  expect(off.header).toEqual({ ...site.header, tagline: null, tagline_source: "own" });
  expect(validateFrameConfig(off).config).toEqual(off);
  ui.check(toggle, true);
  expect(ui.input(own).value).toBe("Original copy");
  ui.input(own).value = "Edited copy";
  ui.input(own).fire("input");
  expect(ui.client.collect(site).record.header).toEqual({ ...frame.header, tagline_source: "own", tagline: "Edited copy" });
});

it("saves only the frame leaf edited on a standalone theme screen", async () => {
  const frame = { template: "header-footer", header: { logo_align: "right", brand_name: "Club" } } satisfies StoredFrameConfig;
  const ui = inspector({ sections });
  const write = vi.fn();
  ui.client.records("frame", { read: () => frame, write });
  const theme = { id: "saved-theme" };
  for (const screen of screens) {
    ui.client.populate(screen, theme, { owner: "theme" });
    expect(await ui.client.saveOwners()).toEqual({ saved: [], failed: [] });
  }
  ui.client.populate("theme-header", theme, { owner: "theme" });
  expect(ui.input(header + "brand-name-from-site-settings-override-here").value).toBe("Club");
  expect(ui.selected(header + "alignment")).toBe("Right");
  expect(ui.input(extras + "secure-badge").checked).toBe(true);
  ui.check(extras + "secure-badge", false);
  expect(await ui.client.saveOwners()).toEqual({ saved: ["frame"], failed: [] });
  expect(write).toHaveBeenCalledExactlyOnceWith({
    ...frame, header: { ...frame.header, secure_badge: { enabled: false } },
  }, ["header.secure_badge.enabled"]);
  expect(ui.writeProgress).not.toHaveBeenCalled();
});

it("writes the selected header and progress layout choices to their own frame fields", () => {
  const ui = inspector();
  const original = { mobile: { logo_size: "l" }, footer: { enabled: false } } satisfies StoredFrameConfig;
  ui.open("theme-header", original);
  ui.pick(header + "logo-size-on-phones", "Same");
  ui.pick(header + "logo-size", "Medium");
  ui.pick(header + "alignment", "Centre");
  ui.input(header + "header-background").value = "surface_wash";
  ui.input(header + "header-background").fire("change");
  expect(ui.client.collect(original).record).toEqual({
    ...original, mobile: {}, header: { logo_size: "m", logo_align: "center", background_role: "surface_wash" },
  });
  const progress = { progress: { style: "icon_on_track" } };
  ui.open("theme-progress", progress);
  ui.pick(style + "marker-icon-on-track", "My image");
  ui.pick(look + "position", "Above the question");
  ui.pick(look + "position-on-phones", "Under the header");
  ui.pick(look + "alignment", "Right");
  ui.pick(look + "thickness", "Thick");
  ui.pick(look + "width", "Full width");
  ui.check(look + "show-the-label-e-g-step-2-of-5", true);
  ui.check(look + "stays-on-top-while-scrolling", true);
  ui.input(look + "colour").value = "button_primary_bg";
  ui.input(look + "colour").fire("change");
  const saved = ui.client.collect(progress).record;
  expect(saved).toEqual({ progress: { style: "icon_on_track", icon: "custom", position: "above_unit",
    align: "right", thickness: "l", width: "full", show_label: true, sticky: true, color_role: "button_primary_bg" },
    mobile: { progress_position: "under_header" } });
  expect(validateFrameConfig(saved).config).toEqual(saved);
});

it("shows saved template settings on both screens and overrides only the chosen field", () => {
  const ui = inspector();
  const frame = { template: "full-background" } satisfies StoredFrameConfig;
  const effective = effectiveFrame(frame).frame;
  effective.header.logo_size = "l";
  effective.progress.show_label = true;
  const boot = ui.document.createElement("script");
  boot.setAttribute("id", "lg-quote-data");
  boot.textContent = JSON.stringify({ frame: { frame_config: frame, effective_frame: effective } });
  ui.document.body!.appendChild(boot);
  ui.open("theme-header", frame);
  expect(ui.selected(header + "logo-size")).toBe("Large");
  expect(ui.selected(header + "logo-size-on-phones")).toBe("Same");
  expect(ui.client.collect(frame).changed).toBe(false);
  ui.open("theme-progress", frame);
  expect(ui.selected(style + "style")).toBe("Dots");
  expect(ui.selected(look + "position")).toBe("Above the question");
  expect(ui.input(look + "show-the-label-e-g-step-2-of-5").checked).toBe(true);
  expect(ui.client.collect(frame).changed).toBe(false);
  ui.check(look + "show-the-label-e-g-step-2-of-5", false);
  expect(ui.client.collect(frame).record).toEqual({ ...frame, progress: { show_label: false } });
});

it("says a setting follows the template only while the funnel stores no value of its own", () => {
  const looks = { unmatched_presets: [look + "thickness"] };
  for (const [progress, own, pressed] of [[{}, {}, ["Thick", "Follow the template"]], [{ thickness: "l" }, {}, ["Thick"]], [{}, looks, []]] as const) {
    const ui = inspector();
    const frame = { template: "centered", progress } as StoredFrameConfig;
    const effective = effectiveFrame(frame).frame;
    effective.progress.thickness = "l";
    const boot = ui.document.createElement("script");
    boot.setAttribute("id", "lg-quote-data");
    boot.textContent = JSON.stringify({ frame: { frame_config: frame, effective_frame: effective, ...own } });
    ui.document.body!.appendChild(boot);
    ui.open("theme-progress", frame);
    const row = ui.document.querySelector(`[data-insp-control="${look}thickness"]`)!;
    expect([...row.querySelectorAll('[aria-pressed="true"]')].map(button => button.getAttribute("data-insp-option"))).toEqual(pressed);
  }
});

it("under Width, says which fixed width is in force until the person picks a choice; the number for the computer stands below it", () => {
  const ui = inspector(), id = look + "width", text = "In force: 430px on desktop. Content width on other screens.";
  const frame = { template: "centered", progress: { style: "bar", width_desktop_px: 430 } } as StoredFrameConfig;
  const boot = ui.document.createElement("script");
  boot.setAttribute("id", "lg-quote-data");
  boot.textContent = JSON.stringify({ frame: { frame_config: frame, effective_frame: effectiveFrame(frame).frame, unmatched_presets: [id], unmatched_notes: { [id]: text } } });
  ui.document.body!.appendChild(boot);
  ui.open("theme-progress", frame);
  const row = ui.document.querySelector(`[data-insp-control="${id}"]`)!, line = row.querySelector("[data-insp-in-force]")!;
  expect(row.querySelectorAll('[aria-pressed="true"]')).toHaveLength(0);
  expect([line.textContent, line.hidden]).toEqual([text, false]);
  expect(ui.input(look + "width-on-desktop").value).toBe("430");
  row.querySelector('[data-insp-option="Content width"]')!.click();
  expect(line.hidden).toBe(true);
  expect((ui.client.collect(frame).record as StoredFrameConfig).progress).toMatchObject({ width: "content" });
});

it("one save, the last pick counts: Content or Full empties the number typed before it, a number typed after it stays", () => {
  const ui = inspector(), frame = { template: "centered", progress: { style: "bar" } } as StoredFrameConfig;
  const number = () => ui.input(look + "width-on-desktop"), pick = (option: string) =>
    ui.document.querySelector(`[data-insp-control="${look}width"] [data-insp-option="${option}"]`)!.click();
  const type = (value: string) => { const box = number(); box.value = value; box.fire("input"); };
  const progress = () => (ui.client.collect(frame).record as StoredFrameConfig).progress;
  ui.open("theme-progress", frame);
  type("500"); pick("Content width");
  expect.soft(number().value).toBe("");
  expect.soft(progress()).toEqual({ style: "bar", width: "content" });
  type("500");
  expect.soft(progress()).toEqual({ style: "bar", width: "content", width_desktop_px: 500 });
  pick("Full width");
  expect.soft(progress()).toEqual({ style: "bar", width: "full" });
});

it("a click beside the choices leaves the line about the width in force", () => {
  const ui = inspector(), id = look + "width";
  const frame = { template: "centered", progress: { style: "bar", width_desktop_px: 430 } } as StoredFrameConfig;
  const boot = ui.document.createElement("script");
  boot.setAttribute("id", "lg-quote-data");
  boot.textContent = JSON.stringify({ frame: { frame_config: frame, effective_frame: effectiveFrame(frame).frame, unmatched_presets: [id], unmatched_notes: { [id]: "In force" } } });
  ui.document.body!.appendChild(boot);
  ui.open("theme-progress", frame);
  const row = ui.document.querySelector(`[data-insp-control="${id}"]`)!;
  row.click();
  expect(row.querySelector("[data-insp-in-force]")!.hidden).toBe(false);
});

it("sends null for a setting put back to the theme, and shows the theme's own colour as the theme", async () => {
  const id = header + "header-background";
  const ui = inspector(), frame = { template: "centered", header: { background_role: "success" } } as StoredFrameConfig, write = vi.fn();
  ui.client.records("frame", { read: () => frame, write });
  ui.client.populate("theme-header", { id: "saved-theme" }, { owner: "theme" });
  ui.input(id).value = "Theme: Page";
  ui.input(id).fire("change");
  expect(await ui.client.saveOwners()).toEqual({ saved: ["frame"], failed: [] });
  expect(write.mock.calls[0]![0]).toEqual({ template: "centered", header: { background_role: null } });
  for (const [role, shown] of [["page_background", "Theme: Page"], ["success", "success"]] as const) {
    const ui = inspector(), frame = { template: "centered" } satisfies StoredFrameConfig, effective = effectiveFrame(frame).frame;
    effective.header.background_role = role;
    const boot = ui.document.createElement("script");
    boot.setAttribute("id", "lg-quote-data");
    boot.textContent = JSON.stringify({ frame: { frame_config: frame, effective_frame: effective } });
    ui.document.body!.appendChild(boot);
    ui.open("theme-header", frame);
    expect(ui.input(id).value).toBe(shown);
  }
});

it("maps every progress picture, preserves an older style and removes only the phone override on Same", () => {
  const ui = inspector();
  const unlisted = { progress: { style: "legacy_progress" } } as unknown as StoredFrameConfig;
  ui.open("theme-progress", unlisted);
  expect(ui.selected(style + "style")).toBe("legacy_progress");
  expect(ui.client.collect(unlisted).changed).toBe(false);
  for (const [stored, label] of Object.entries(styleChoices)) {
    const frame = { progress: { style: "dyn_counter", width: "content" }, mobile: { logo_size: "m" } } satisfies StoredFrameConfig;
    ui.open("theme-progress", frame);
    expect(ui.selected(style + "style")).toBe("Counter + bar");
    expect(ui.client.collect(frame).changed).toBe(false);
    ui.pick(style + "style", label);
    const edit = ui.client.collect(frame).record;
    expect(edit).toEqual({ ...frame, progress: { ...frame.progress, style: stored } });
    expect(validateFrameConfig(edit).config).toEqual(edit);
  }
  const frame = { mobile: { logo_size: "l", progress_position: "in_card" } } satisfies StoredFrameConfig;
  ui.open("theme-progress", frame);
  expect(ui.selected(look + "position-on-phones")).toBe("Custom (kept)");
  ui.pick(look + "position-on-phones", "Same");
  expect(ui.client.collect(frame).record).toEqual({ mobile: { logo_size: "l" } });
});

it("edits named-step flags and fill in the progress area without creating an incomplete sections group", async () => {
  const ui = inspector({ sections });
  ui.open("theme-progress");
  ui.check(hide, false);
  expect(ui.client.collectOwners()[0]).toMatchObject({
    paths: ["sections.hide_unmapped"], record: { sections: { ...sections, hide_unmapped: false } },
  });
  ui.check(count, true);
  ui.pick(style + "fills-by", "Steps passed");
  const edit = ui.client.collectOwners()[0]!;
  expect(edit.record).toEqual({ sections: { ...sections, hide_unmapped: false, count_current: true }, fill: { fills: "steps_passed" } });
  expect(progressArea.validate(edit.record)).toEqual([]);
  expect(await ui.client.saveOwners()).toEqual({ saved: ["quote-area:progress"], failed: [] });
  const empty = inspector();
  empty.open("theme-progress");
  expect(empty.input(hide).disabled).toBe(true);
  expect(empty.input(count).disabled).toBe(true);
  expect(empty.client.collectOwners()).toEqual([]);
});

it("edits the shared chart track on the saved theme using only accepted Visuals choices", async () => {
  const theme = { dyn: { visuals: { track: "#AAbbCC", line: "primary-dark" } } };
  const ui = inspector({}, theme);
  ui.open("theme-progress");
  const select = ui.input(track);
  expect(select.querySelector('[data-insp-picked]')!.textContent).toBe("Off theme · #AABBCC");
  expect(select.value).toBe("#AAbbCC");
  const custom = ui.field(track).querySelector('input[type="color"]')!;
  expect(custom.value.toLowerCase()).toBe("#aabbcc");
  const options = select.querySelectorAll("option").filter(option => !option.disabled && !option.hasAttribute("data-insp-absent"));
  const additional = ["brand_secondary", "page_background", "text_muted", "button_primary_bg", "button_primary_text", "button_secondary_bg"];
  expect(options.map(o => o.getAttribute("data-track-role") ?? o.value)).toEqual([...VISUAL_PALETTE, ...additional, "#AAbbCC"]);
  expect(options.slice(VISUAL_PALETTE.length).every(o => /^#[0-9a-f]{6}$/i.test(o.value))).toBe(true);
  for (const option of options) expect(visualsThemeGroup.validate({ track: option.value })).toEqual([]);
  select.value = "primary-wash";
  select.fire("change");
  expect(await ui.client.saveOwners()).toEqual({ saved: ["theme"], failed: [] });
  expect(ui.writeTheme).toHaveBeenCalledExactlyOnceWith({ dyn: { visuals: { line: "primary-dark", track: "primary-wash" } } }, ["dyn.visuals.track"]);
  custom.value = "#123456";
  custom.fire("change");
  expect(ui.client.collectOwners()[0]).toMatchObject({
    owner: "theme", paths: ["dyn.visuals.track"], record: { dyn: { visuals: { line: "primary-dark", track: "#123456" } } },
  });
  expect(visualsThemeGroup.validate({ track: custom.value })).toEqual([]);
  expect(ui.writeProgress).not.toHaveBeenCalled();
});

it("opens only the requested frame media field and keeps a cancelled choice out of the save", () => {
  const frame = { header: { logo_source: "manual", logo_media_id: "media/logo.png", brand_name: "Club" },
    progress: { icon: "custom", icon_media_id: "media/marker.png" } } satisfies StoredFrameConfig;
  const ui = inspector();
  ui.open("theme-header", frame);
  const logo = ui.field(header + "logo-file-cms-media-library");
  expect(logo.querySelector('[data-frame-key="header.logo_media_id"]')!.value).toBe("media/logo.png");
  expect(logo.querySelector("details")).toBeNull();
  expect(logo.textContent).toContain("Upload to the Media library");
  logo.querySelector("[data-media-choose]")!.click();
  expect(ui.client.collect(frame).changed).toBe(false);
  logo.querySelector("[data-media-clear]")!.click();
  expect(ui.client.collect(frame).record.header).toEqual({ ...frame.header, logo_source: "site", logo_media_id: null });
  const other = structuredClone(frame);
  ui.open("theme-progress", other);
  const marker = ui.field(style + "marker-image");
  expect(marker.querySelector('[data-frame-key="progress.icon_media_id"]')!.value).toBe("media/marker.png");
  expect(marker.querySelector("details")).toBeNull();
  marker.querySelector("[data-media-clear]")!.click();
  expect(ui.client.collect(other).record).toEqual({ ...other, progress: { icon: "custom", icon_media_id: null } });
});

it.each([
  ["theme-header", header + "logo-file-cms-media-library"],
  ["theme-progress", style + "marker-image"],
] as const)("accepts the confirmed CMS library pick on %s", async (screen, id) => {
  const media = vi.fn<typeof fetch>(async url => {
    if (url === "/api/admin/leadgen/frame-template-records") return Response.json({ items: [] });
    expect(url).toBe("/api/admin/media");
    return Response.json({ media: [{ filename: "Mark", storage_key: "logos/club.png" }] });
  });
  const ui = inspector({}, {}, media);
  const frame = { header: { logo_source: "site" }, progress: { icon: "custom" } } satisfies StoredFrameConfig;
  ui.open(screen, frame);
  ui.field(id).querySelector("[data-media-choose]")!.click();
  await nextTurn();
  ui.document.querySelector('[data-media-pick="logos/club.png"]')!.click();
  await nextTurn();
  expect(media.mock.calls.map(([url, init]) => [url, init?.method ?? "GET"])).toEqual([
    ["/api/admin/leadgen/frame-template-records", "GET"], ["/api/admin/media", "GET"],
  ]);
  const expected = screen === "theme-header" ? { ...frame, header: { logo_source: "manual", logo_media_id: "logos/club.png" } }
    : { ...frame, progress: { icon: "custom", icon_media_id: "logos/club.png" } };
  const saved = ui.client.collect(frame);
  expect(saved).toEqual({ changed: true, record: expected });
  expect(validateFrameConfig(saved.record).config).toEqual(expected);
  if (screen === "theme-header") expect(ui.selected(header + "logo")).toBe("Another image from the Media library");
});

it("uses the CMS upload result for a funnel logo only after the operator confirms", async () => {
  const media = vi.fn<typeof fetch>(async (url, init) => {
    if (url === "/api/admin/leadgen/frame-template-records") return Response.json({ items: [] });
    if (url === "/api/admin/media") return Response.json({ media: [] });
    expect(url).toBe("/api/admin/media/upload");
    expect(init?.method).toBe("POST");
    expect(((init?.body as FormData).get("file") as File).name).toBe("logo.png");
    return Response.json({ item: { storage_key: "uploads/logo.png" } }, { status: 201 });
  });
  const ui = inspector({}, {}, media);
  const frame = { header: { logo_source: "cms_fallback", logo_size: "s" } } satisfies StoredFrameConfig;
  ui.open("theme-header", frame);
  const file = ui.document.getElementById("lg-media-upload-file")!;
  const openFile = vi.spyOn(file, "click");
  const upload = ui.field(header + "logo-file-cms-media-library").querySelectorAll("button")
    .find(button => button.textContent === "Upload to the Media library")!;
  upload.click();
  expect(openFile).toHaveBeenCalledTimes(1);
  Object.assign(file, { files: [new File(["image"], "logo.png", { type: "image/png" })] });
  expect(ui.client.collect(frame).changed).toBe(false);
  ui.document.getElementById("lg-media-upload-btn")!.click();
  await nextTurn();
  expect(ui.client.collect(frame).record).toEqual({
    header: { ...frame.header, logo_source: "manual", logo_media_id: "uploads/logo.png" },
  });
});
