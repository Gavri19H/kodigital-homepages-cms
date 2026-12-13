import { setImmediate as nextTurn } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/adapter";
import { WIDGET_ID } from "../src/admin/leadgen/inspector/widgets/frame";
import { renderTemplatesTabPanel } from "../src/admin/leadgen/quotes-tabs/templates";
import { THEME_MGR_SCRIPT } from "../src/admin/leadgen/ui-theme-manager";
import admin from "../src/admin/router";
import { LG_BANNERS_MOUNT_HTML, renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame, validateFrameConfig, type EffectiveFrameConfig, type StoredFrameConfig } from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens, type ThemeRecord } from "../src/public/leadgen/designs/theme";
import { getThemeRecord, LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import liveFrames from "./fixtures/fbc-8a-live-themes.json";
import { buildEnv, makeFakeDb } from "./helpers/admin-test-kit";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { miniDocument, type MiniDocument, type MiniNode } from "./helpers/mini-dom";

const theme: ThemeRecord = {
  id: "thm_size_scale", name: "Reading sizes",
  roles: { brand_primary: "#234567", accent: "#e65a32", page_bg: "#f7f7f7", card: "#fff",
    text: "#1c2432", success: "#157a44", error: "#ad273a" },
  typography: { body_font: "Inter", headline_font: "Newsreader", base_px: 17.5, display_size: "l" },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};

beforeAll(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

async function openSizes() {
  const { kv } = makeKvStub();
  const env = buildEnv(makeFakeDb().db, kv);
  await kv.put(LEADGEN_THEMES_KV_KEY, JSON.stringify({ [theme.id]: theme }));
  const write = vi.spyOn(kv, "put");
  const page = await admin.request("/admin/leadgen/themes?inspector=1&theme=" + theme.id, {}, env);
  expect(page.status).toBe(200);
  const html = await page.text();
  expect(html).toContain(THEME_MGR_SCRIPT);
  const document = miniDocument(html);
  const request = async (url: string, init?: RequestInit) => admin.request(url, init, env);
  const fetch = vi.fn(request);
  runInNewContext(THEME_MGR_SCRIPT, { document, fetch, window: { location: { hash: "" } } });
  document.getElementById("tm-type-sizes-tab")!.click();
  const patches = () => fetch.mock.calls.filter(([, init]) => init?.method === "PATCH").map(([url, init]) => {
    expect(url).toBe("/api/admin/leadgen/themes/" + theme.id);
    return JSON.parse(String(init!.body));
  });
  function change(selector: string, value: string) {
    const control = document.querySelector(selector)!;
    control.value = value;
    control.fire("change");
  }
  return { document, fetch, request, change, write, patches, stored: () => getThemeRecord(kv, theme.id) };
}

// Discover the scaled slots in the public resolver output independently of the
// editor's row definitions. A new size or an omitted mobile slot must be visible.
function expectResolvedScale(document: MiniDocument, record: ThemeRecord) {
  const { design, theme_typography } = resolveTokens(getFunnelDesign(), { theme_id: record.id }, null, record);
  const sizes = new Map([["theme_typography.base_px", theme_typography!.base_px]]);
  for (const [group, values] of Object.entries(design)) {
    if (typeof values !== "object" || values === null) continue;
    for (const [key, value] of Object.entries(values)) {
      if (!/fontSize/i.test(key)) continue;
      const css = String(value);
      expect(css).toMatch(/^\d+(?:\.\d+)?(?:rem|px)$/);
      sizes.set(group + "." + key, parseFloat(css) * (css.endsWith("rem") ? 16 : 1));
    }
  }
  const table = document.getElementById("tm-size-scale")!;
  expect(table.tagName).toBe("TABLE");
  expect(table.closest("#tm-type-sizes")).toBe(document.getElementById("tm-type-sizes"));
  expect(table.closest("[hidden]")).toBeNull();
  expect(table.querySelector("caption")?.textContent).toBe("Size scale (phone · desktop)");
  const header = table.querySelector("thead")!;
  expect(header.querySelectorAll("th").map(node => node.textContent)).toEqual(["Text", "Phone", "Desktop"]);
  expect(table.querySelector("input,select,textarea,button")).toBeNull();

  const rows = table.querySelector("tbody")!.querySelectorAll("tr");
  // Only the headline has separate phone and desktop tokens in this design.
  expect(rows).toHaveLength(sizes.size - 1);
  const seen = new Set<string>();
  for (const row of rows) {
    const cells = row.querySelectorAll("td");
    expect(cells).toHaveLength(2);
    for (const cell of cells) {
      const path = cell.getAttribute("data-size-token")!;
      seen.add(path);
      expect(sizes.has(path), path).toBe(true);
      expect(cell.textContent.trim(), path).toMatch(/^\d+(?:\.\d+)?\s*px$/);
      expect(parseFloat(cell.textContent), path).toBeCloseTo(sizes.get(path)!, 3);
    }
  }
  expect([...seen].sort()).toEqual([...sizes.keys()].sort());
  expect(rows.slice(0, 5).map(row => [
    row.querySelector("th")?.textContent,
    ...row.querySelectorAll("td").map(cell => cell.getAttribute("data-size-token")),
  ])).toEqual([
    ["Big heading", "headline.fontSizeMobile", "headline.fontSizeDesktop"],
    ["Heading", "successState.headingFontSize", "successState.headingFontSize"],
    ["Body", "theme_typography.base_px", "theme_typography.base_px"],
    ["Small", "subheadline.fontSize", "subheadline.fontSize"],
    ["Labels in capitals", "categoryLabel.fontSize", "categoryLabel.fontSize"],
  ]);
}

describe("Fonts › Sizes", () => {
  it("opens a fractional saved scale with every resolved phone and desktop size, without writing", async () => {
    const ui = await openSizes();
    expectResolvedScale(ui.document, theme);
    await nextTurn();
    expect(ui.write).not.toHaveBeenCalled();
    expect(ui.patches()).toEqual([]);
    expect(await ui.stored()).toEqual(theme);
  });

  it("updates the table after each body, display and exact heading change and sends only the chosen setting", async () => {
    const ui = await openSizes();
    const smaller = { ...theme, typography: { ...theme.typography, base_px: 12.5 } };
    const huge = { ...smaller, typography: { ...smaller.typography, display_size: "xxl" as const } };
    const exact = { ...huge, typography: { ...huge.typography, headline_px: 44 as const } };
    ui.change("#tm-body-px", "12.5");
    await vi.waitFor(() => expectResolvedScale(ui.document, smaller));
    ui.document.querySelector('[data-tm-seg][data-group="display_size"][data-value="xxl"]')!.click();
    await vi.waitFor(() => expectResolvedScale(ui.document, huge));
    ui.change("#tm-headline-px", "44");
    await vi.waitFor(() => expectResolvedScale(ui.document, exact));
    ui.change("#tm-headline-px", "");
    await vi.waitFor(() => expectResolvedScale(ui.document, huge));
    expect(ui.patches()).toEqual([
      { typography: { base_px: 12.5 } }, { typography: { display_size: "xxl" } },
      { typography: { headline_px: 44 } }, { typography: { headline_px: null } },
    ]);
    expect(await ui.stored()).toEqual(huge);
  });

  it("keeps the latest saved sizes when the previous table response arrives last", async () => {
    const ui = await openSizes();
    let release!: () => void;
    const paused = new Promise<void>(resume => { release = resume; });
    let held = false;
    ui.fetch.mockImplementation(async (url, init) => {
      const response = await ui.request(url, init);
      if (!held && url.startsWith("/admin/leadgen/themes?") && init?.method === "GET") {
        held = true;
        await paused;
      }
      return response;
    });
    const latest = { ...theme, typography: { ...theme.typography, base_px: 21 } };
    try {
      ui.change("#tm-body-px", "14");
      await vi.waitFor(() => expect(held).toBe(true));
      ui.change("#tm-body-px", "21");
      await vi.waitFor(() => expectResolvedScale(ui.document, latest));
    } finally {
      release();
    }
    await nextTurn();
    expectResolvedScale(ui.document, latest);
    expect(ui.patches()).toEqual([{ typography: { base_px: 14 } }, { typography: { base_px: 21 } }]);
  });

  it("retries a failed size read without showing stale numbers or saving the theme again", async () => {
    const ui = await openSizes();
    let failed = false;
    ui.fetch.mockImplementation(async (url, init) => {
      if (!failed && url.startsWith("/admin/leadgen/themes?") && init?.method === "GET") {
        failed = true;
        return new Response("", { status: 503 });
      }
      return ui.request(url, init);
    });
    ui.change("#tm-body-px", "20");
    const latest = { ...theme, typography: { ...theme.typography, base_px: 20 } };
    const error = ui.document.getElementById("tm-size-scale-error")!;
    await vi.waitFor(() => expect(error.hidden).toBe(false));
    expect(ui.document.querySelector("#tm-size-scale")?.closest("[hidden]")).toBeTruthy();
    expect(await ui.stored()).toEqual(latest);
    ui.document.getElementById("tm-size-scale-retry")!.click();
    await vi.waitFor(() => expectResolvedScale(ui.document, latest));
    expect(error.hidden).toBe(true);
    expect(ui.patches()).toEqual([{ typography: { base_px: 20 } }]);
  });
});

const backKey = 'input[type="checkbox"][data-frame-key="back.history_fallback"]';
const backLabel = "On the first screen, go back to the previous page";
const frameDef = inspectorWidgets().find(def => def.id === WIDGET_ID)!;
if (frameDef.source.kind !== "script") throw new Error("Missing frame widget script");
const frameSource = frameDef.source;
interface FrameWidget {
  mount(slot: MiniNode): void;
  populate(record: StoredFrameConfig, slot: MiniNode, ctx: { config?: { effective_frame: EffectiveFrameConfig } }): void;
  collect(scratch: StoredFrameConfig, slot: MiniNode): void;
}

function openFrame(markup: string) {
  const document = miniDocument('<div data-insp-widget-slot="frame">' + markup + "</div>");
  const slot = document.querySelector('[data-insp-widget-slot="frame"]')!;
  let widget!: FrameWidget;
  runInNewContext(frameSource.script, { document, window: { __LG_INSPECTOR__: {
    widget(id: string, impl: FrameWidget) { expect(id).toBe(WIDGET_ID); widget = impl; },
  } } });
  widget.mount(slot);
  const toggle = slot.querySelector(backKey)!;
  return {
    slot, toggle,
    open(record: StoredFrameConfig, effective?: EffectiveFrameConfig) {
      widget.populate(record, slot, effective ? { config: { effective_frame: effective } } : {});
      return () => {
        const scratch = structuredClone(record);
        widget.collect(scratch, slot);
        return scratch;
      };
    },
    change(checked: boolean) { toggle.checked = checked; toggle.fire("change"); },
  };
}

describe("Back button › first screen", () => {
  it("exposes the switch in the real Back box and carries just its edit through validation into public markup", () => {
    const ui = openFrame(renderTemplatesTabPanel(true, []));
    const panel = ui.slot.querySelector('[data-tplbox-panel="back"]')!;
    expect(panel.querySelectorAll(backKey)).toHaveLength(1);
    expect(panel.querySelector(backKey)).toBe(ui.toggle);
    expect(ui.toggle.closest("label")?.textContent).toContain(backLabel);
    expect(panel.textContent).not.toContain("It is hidden on the first screen.");
    expect(panel.textContent).toMatch(/another page on (?:this|the same) site/i);
    expect(panel.textContent).toMatch(/off[^.]*hidden|hidden[^.]*off/i);
    const record: StoredFrameConfig = { template: "centered", version: 1, back: { label: "Previous" } };
    const collect = ui.open(record, effectiveFrame(record).frame);
    expect(ui.toggle.checked).toBe(true);
    expect(collect()).toEqual(record);
    ui.change(false);
    const edited = collect();
    expect(edited).toEqual({ ...record, back: { label: "Previous", history_fallback: false } });
    const validation = validateFrameConfig(edited);
    expect(validation.problems.filter(problem => problem.severity === "error")).toEqual([]);
    expect(validation.config).toEqual(edited);
    const html = renderQuoteFrame({
      frame: effectiveFrame(validation.config).frame,
      effectiveTokens: resolveTokens(getFunnelDesign()),
      root: { funnelId: "lgf_test", funnelVariantId: "lgn_test", quoteId: "lgq_test", contentVersion: 1 },
      sectionsHtml: "", sectionCount: 2, bannersMountHtml: LG_BANNERS_MOUNT_HTML,
    });
    expect(miniDocument(html).querySelector('[data-frame-region="back"]')?.getAttribute("data-history-fallback")).toBe("false");
    ui.change(true);
    expect(collect()).toEqual(record);
  });

  it("uses the standalone widget default on an empty frame and respects a saved or inherited off value", () => {
    const ui = openFrame(frameSource.html());
    expect(ui.toggle.closest("label")?.textContent).toContain(backLabel);
    const collectEmpty = ui.open({});
    expect(ui.toggle.checked).toBe(true);
    expect(collectEmpty()).toEqual({});
    const off = { back: { history_fallback: false } };
    ui.change(false);
    expect(collectEmpty()).toEqual(off);
    ui.change(true);
    expect(collectEmpty()).toEqual({});
    const collectOff = ui.open(off);
    expect(ui.toggle.checked).toBe(false);
    expect(collectOff()).toEqual(off);
    const collectInherited = ui.open({}, effectiveFrame(off).frame);
    expect(ui.toggle.checked).toBe(false);
    expect(collectInherited()).toEqual({});
  });

  it("preserves every live frame fixture byte for byte when the Back box opens and saves untouched", () => {
    const ui = openFrame(renderTemplatesTabPanel(true, []));
    for (const live of liveFrames) {
      const raw = live.frame_config_json!;
      const record: StoredFrameConfig = JSON.parse(raw);
      const collect = ui.open(record, effectiveFrame(record).frame);
      expect(ui.toggle.checked, "F" + live.id).toBe(true);
      expect(JSON.stringify(collect()), "F" + live.id).toBe(raw);
    }
  });
});
