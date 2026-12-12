import { afterEach, describe, expect, it, vi } from "vitest";
import "../src/admin/leadgen/inspector/engine";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { spec as theme } from "../src/admin/leadgen/inspector/spec/screens-theme";
import { spec as editor } from "../src/admin/leadgen/inspector/spec/screens-editor";
import { renderQuoteFrame, LG_BANNERS_MOUNT_HTML, type RenderQuoteFrameInput } from "../src/public/leadgen/designs/frame";
import { effectiveFrame, validateFrameConfig } from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { progressArea } from "../src/public/leadgen/dynamic/l6/progress-area";
import { dynProgressPreview } from "../src/public/leadgen/dynamic/l6/progress-preview";
import { flowArea, type L12Settings } from "../src/public/leadgen/dynamic/l12/area";
import funnels from "./fixtures/prod-config-fixture/leadgen_funnels.json";
import areas from "./fixtures/prod-config-fixture/leadgen_dyn_quote_settings.json";
import { miniDocument, MiniNode, parseHtml } from "./helpers/mini-dom";

ensureDynamicRegistered();
const frameFor = (quote: number) => JSON.parse(funnels.find(row => row.quote_id === quote)!.frame_config_json!);
const flow: L12Settings = JSON.parse(areas.find(row => row.quote_id === 17 && row.area === "flow")!.json);
const screens = flow.screens!.map(row => row.section);
const walkFit = frameFor(17);
const header = "theme-header/header/";
const back = "theme-frame/background/back-button/";
const counter = { hide_on: [screens[0]!], place: "header", side: "right", format: "number" } as const;
const custom = { ...counter, hide_on: [...counter.hide_on], total: 52, start_offset: 3 };
const brand = { site_name: "Site name", logo_url: "/media/logo.png", tagline: null, trust_logos: null, legal_links: [] };

function edit(record: object, changes: Record<string, unknown>) {
  const state = load(record, { live: true });
  for (const id of Object.keys(changes)) touch(state, id);
  return collect(state, theme.bindings, id => changes[id], () => { throw Error("Unexpected widget"); });
}

function draw(record: unknown, options: Partial<RenderQuoteFrameInput> = {}) {
  const checked = validateFrameConfig(record);
  expect(checked.problems.filter(p => p.severity === "error")).toEqual([]);
  return renderQuoteFrame({
    root: { quoteId: "q", funnelId: "f", funnelVariantId: "v", contentVersion: 1 },
    siteBranding: brand, frame: effectiveFrame(checked.config).frame, effectiveTokens: resolveTokens(getFunnelDesign()),
    sectionsHtml: screens.map((id, i) => `<section data-lg-section data-lg-section-id="${id}"${i ? " hidden" : ""}></section>`).join(""),
    sectionCount: screens.length, bannersMountHtml: LG_BANNERS_MOUNT_HTML, ...options,
  });
}

afterEach(() => vi.unstubAllGlobals());

describe("R7 K5 · stored walk and walk-fit headers", () => {
  it("A18 hides the extra brand without losing the image, its alt or the saved name", () => {
    const frame = { ...walkFit, header: { ...walkFit.header, brand_name: "", logo_alt: "Walking" } };
    expect(parseHtml(draw(frame)).querySelector(".lg-frame-brand-name")?.textContent).toBe(brand.site_name);
    const hidden = edit(frame, { [header + "brand-name"]: "None" });
    const doc = parseHtml(draw(hidden.record));
    expect(doc.querySelector(".lg-frame-brand-name")).toBeNull();
    expect(doc.querySelector(".lg-logo-img")?.getAttribute("alt")).toBe("Walking");
    expect(hidden.record).toMatchObject({ header: { brand_name: "", brand_name_mode: "none" } });
    const shown = edit(hidden.record as object, { [header + "brand-name"]: "Show" });
    expect(parseHtml(draw(shown.record)).querySelector(".lg-frame-brand-name")?.textContent).toBe(brand.site_name);
  });

  it.each([16, 17])("A19 gives quote %i one accessible arrow without visible Back text", quote => {
    const record = frameFor(quote);
    const changed = edit(record, { [back + "look"]: "Arrow only" });
    const button = parseHtml(draw(changed.record)).querySelector("[data-lg-back]")!;
    expect(button.textContent).not.toContain("Back");
    expect(button.getAttribute("aria-label")).toBe("Back");
    expect(button.querySelector('[aria-hidden="true"]')).not.toBeNull();
    expect(changed.record).toMatchObject({ back: { style: "arrow_only", position: record.back.position } });
  });

  it("A19 keeps a deliberately cleared inherited Label after save and reload", () => {
    const frame = { ...walkFit, back: { style: "icon_text", position: "in_header" } };
    const saved = edit(frame, { [back + "label"]: "" });
    expect(saved.paths).toEqual(["back.label"]);
    const reloaded = JSON.parse(JSON.stringify(saved.record));
    expect(effectiveFrame(reloaded).frame.back.label).toBe("");
    const button = parseHtml(draw(reloaded)).querySelector("[data-lg-back]")!;
    expect(button.textContent).not.toContain("Back");
    expect(button.getAttribute("aria-label")).toBe("Back");
  });

  it("A20 starts the header and its 6px bar on the same offset and fixed total", () => {
    const edited = edit({ counter }, { [header + "counter-total"]: 52, [header + "start-offset"]: 3 });
    expect(edited.record).toEqual({ counter: custom });
    const settings = progressArea.project(edited.record);
    expect(settings?.counter).toEqual(custom);
    const doc = parseHtml(draw(walkFit, { progressCounter: settings!.counter }));
    expect(doc.querySelector(".lg-frame-header-counter")?.getAttribute("aria-valuetext")).toBe("Step 4 of 52");
    const bar = dynProgressPreview("dyn_counter", settings, screens, screens[1]!);
    expect(bar.attrs).toMatchObject({ "aria-valuenow": "5", "aria-valuemax": "52" });
    expect(bar.inner).toContain(`width:${5 / 52 * 100}%`);
    expect(edit(edited.record as object, { [header + "counter-total"]: "", [header + "start-offset"]: "" }).record)
      .toEqual({ counter });
  });

  it.each(["number", "step_words"] as const)("A20 keeps %s stable through a conditional screen and Back", async format => {
    const settings = { counter: { ...custom, format } };
    const doc = miniDocument("<html><head></head><body>" + draw(walkFit, { progressCounter: settings.counter }) + "</body></html>");
    const browser = new EventTarget() as EventTarget & { __LG_DYN__: { c(name: string, ...args: unknown[]): void } };
    vi.stubGlobal("window", browser);
    vi.stubGlobal("document", doc);
    vi.stubGlobal("HTMLElement", MiniNode);
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "" }));
    vi.stubGlobal("__LG_DYN__", true);
    const registry = "../src/public/leadgen/dynamic/client/registry";
    const pack = "../src/public/leadgen/dynamic/l6/client/pack-progress";
    const render = "../src/public/leadgen/runtime/render";
    vi.resetModules();
    await import(/* @vite-ignore */ registry);
    await import(/* @vite-ignore */ pack);
    const { updateProgress } = await import(/* @vite-ignore */ render);
    const rows = [{ section: screens[6], counter_number: 20, logo_align: "center" },
      { section: screens[7], counter_number: 21 }, { section: screens[8], logo_align: "left" }];
    const config = { sections: screens.map(section_public_id => ({ section_public_id, components: [] })),
      dyn: { quote: { progress: settings, flow: { screens: rows } } } };
    let index = 0;
    browser.__LG_DYN__.c("boot", { config, current: () => index, sectionEl: () => null });
    const label = doc.querySelector(".lg-frame-header-counter")!;
    for (const [step, count, expected] of [[2, 12, 5], [7, 12, 20], [8, 13, 21], [7, 12, 20]] as const) {
      index = step - 1;
      browser.__LG_DYN__.c("screenEnter", index, config.sections[index]);
      updateProgress(doc.root, step, count);
      expect(doc.querySelector(".lg-frame-header")?.getAttribute("data-lg-logo-align")).toBe(step === 7 ? "center" : null);
      expect(label.getAttribute("aria-valuetext")).toBe(`Step ${expected} of 52`);
      expect(label.getAttribute("data-lg-progress-total")).toBe("52");
      expect(label.getAttribute("data-lg-progress-current")).toBe(String(expected));
      if (format === "step_words") expect(label.textContent).toBe(`Step ${expected} of 52`);
      expect(doc.querySelector("[data-lg-dyn-counter]")?.textContent).toBe(`${expected} / 52`);
    }
  });

  it("A22 keeps the screen alignment and counter number with the selected screen only", () => {
    const rows = structuredClone(flow);
    Object.assign(rows.screens![1]!, { logo_align: "center", counter_number: 5 });
    expect(flowArea.validate(rows)).toEqual([]);
    expect(flowArea.project(rows)).toMatchObject({ screens: rows.screens });
    expect(editor.bindings["screen-settings/look/logo-alignment"]).toMatchObject({ config: { field: "logo_align" } });
    expect(editor.bindings["screen-settings/look/counter-number"]).toMatchObject({ config: { field: "counter_number" } });
    const doc = parseHtml(draw({ ...walkFit, header: { ...walkFit.header, logo_align: "left" } }, {
      progressCounter: custom, headerScreen: { ...rows.screens![1]!, step: 2 },
    }));
    expect(doc.querySelector(".lg-frame-header")?.getAttribute("data-lg-logo-align")).toBe("center");
    expect(doc.querySelector(".lg-frame-header-counter")?.getAttribute("aria-valuetext")).toBe("Step 5 of 52");
  });

  it("A42 lets a 48px row meet the bar directly where Logo size Small alone leaves a gap", () => {
    const small = { ...walkFit, header: { ...walkFit.header, logo_size: "s", background_role: "page_background" },
      progress: { ...walkFit.progress, position: "under_header" }, back: { style: "icon_text", position: "in_header" } };
    const before = draw(small, { progressCounter: custom });
    const after = draw(edit(small, { [header + "header-row-height"]: 48 }).record, { progressCounter: custom });
    expect(after).not.toBe(before);
    expect(after).toContain("min-height:48px");
    expect(after).toContain("padding-block:0");
    expect(after).toContain(".lg-frame-header+.lg-frame-progress{margin-top:0;padding-top:0");
    expect(after).toContain("box-shadow:none");
  });

  it("leaves untouched sparse frame and progress records byte-identical", () => {
    for (const record of [walkFit, frameFor(16), { counter }, {}]) {
      const result = edit(record, {});
      expect(result).toEqual({ record, changed: false, paths: [] });
      expect(JSON.stringify(result.record)).toBe(JSON.stringify(record));
    }
  });
});

it.each([32, 40])("X2 A42 Walk-fit accepts a %ipx header including its in-header back button", height => {
  const frame = { ...walkFit, back: { style: "arrow_only", position: "in_header" } };
  const saved = edit(frame, { [header + "header-row-height"]: height });
  expect(saved.record).toMatchObject({ header: { row_height_px: height } });
  const html = draw(saved.record, { progressCounter: custom });
  expect(html).toContain("min-height:" + height + "px");
  expect(html).toContain(".lg-frame-back .lg-back{min-height:" + height + "px");
  expect(html).toContain("padding-block:0");
  expect(edit(saved.record as object, { [header + "header-row-height"]: "" }).record).toEqual(frame);
});

it.each(["right", "left"] as const)("X2 Walk-fit aligns the header counter to the %s edge of its column", side => {
  const html = draw(walkFit, { progressCounter: { ...custom, side } });
  expect(html).toContain("lg-frame-header--counter-" + side);
  expect(html).toContain("justify-self:" + (side === "left" ? "start" : "end"));
  expect(html).toMatch(/\.lg-frame-header--counter-(?:left|right)\{[^}]*max-width:/);
});

it("X2 A42 compact Walk-fit rows cap larger logos and round Back without overriding the first-screen preview hide rule", () => {
  const frame = { ...walkFit, header: { ...walkFit.header, logo_size: "l", row_height_px: 32 },
    back: { ...walkFit.back, position: "in_header" } };
  const html = draw(frame, { headerScreen: { step: 1, section: screens[0]!, staticPreview: true } });
  expect(html).toContain(".lg-logo-img{max-height:32px!important}");
  expect(html).toContain(".lg-frame-back--round_icon .lg-back{max-width:32px}");
  expect(html).toContain("#lg-funnel-root .lg-frame-back{display:none}");
  expect(html).not.toContain("#lg-funnel-root .lg-frame-header>.lg-frame-back{display:flex");
});

it("X4 A19 Walk 39 can use the bare arrow and return to the theme circle on Back", async () => {
  const rows = (await import("./fixtures/prod-config-fixture/leadgen_sections.json")).default;
  const id = rows.find(row => row.id === 89)!.public_id;
  const before = rows.find(row => row.id === 82)!.public_id;
  const flow = { v: 1, screens: [{ section: id, back_button: "arrow_only" }] };
  expect(flowArea.validate(flow)).toEqual([]);
  const config = { sections: [before, id].map(section_public_id => ({ section_public_id, components: [] })),
    dyn: { quote: { flow: flowArea.project(flow) } } };
  const { headerScreenFor } = await import("../src/public/leadgen/dynamic/l6/progress-types");
  const frame = frameFor(16);
  const canvas = parseHtml(draw(frame, { headerScreen: headerScreenFor(config, id) }));
  expect(canvas.querySelector(".lg-frame-back--arrow_only [data-lg-back] svg")).not.toBeNull();
  const doc = miniDocument("<html><head></head><body>" + draw(frame) + "</body></html>");
  const button = doc.querySelector("[data-lg-back]")!;
  const original = button.innerHTML;
  vi.stubGlobal("document", doc);
  vi.stubGlobal("window", Object.assign(new EventTarget(), { __LG_DYN__: {} }));
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "" }));
  const module = "../src/public/leadgen/dynamic/l6/client/progress";
  const { progressHooks } = await import(/* @vite-ignore */ module);
  const hooks = progressHooks();
  let current = 0;
  hooks.boot!({ config, current: () => current } as never);
  for (current of [1, 0, 1]) {
    hooks.screenEnter!(current, config.sections[current] as never, doc.root as never);
    expect(button.getAttribute("aria-label")).toBe("Back");
    if (current) {
      expect(doc.querySelector(".lg-frame-back--arrow_only [data-lg-back] svg")).not.toBeNull();
      expect(button.textContent).not.toContain("Back");
    } else {
      expect(doc.querySelector(".lg-frame-back--round_icon [data-lg-back]")).toBe(button);
      expect(button.innerHTML).toBe(original);
    }
  }
});
