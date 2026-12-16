import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/screens-theme";
import { studioRecordsScript } from "../src/admin/leadgen/inspector/studio-records";
import { THEME_SHAPE_RADIUS_VAR, type ThemeRecord } from "../src/public/leadgen/designs/theme";
import { dynThemeCssVars } from "../src/public/leadgen/designs/theme-dyn";
import { getThemeRecord, LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { makeFakeDb, buildEnv } from "./helpers/admin-test-kit";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { miniDocument } from "./helpers/mini-dom";

const entry = "part-defaults";
const corners = "part-defaults/shapes/corners";
const exact = "part-defaults/shapes/corners-exact-the-same-stored-corner-as-corners-above-in-px";
const borders = "part-defaults/shapes/borders";
const theme: ThemeRecord = {
  id: "thm_shapes", name: "Shapes",
  roles: { brand_primary: "#193A57", accent: "#F5C518", page_bg: "#F4F6F9", card: "#FFFFFF",
    text: "#1A1F36", success: "#0E7C3A", error: "#B23A2C" },
  typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "sharp" },
};

beforeAll(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => vi.unstubAllGlobals());

async function openShapes(dyn?: Record<string, Record<string, unknown>>) {
  const { kv } = makeKvStub();
  const env = buildEnv(makeFakeDb().db, kv);
  const record = dyn ? { ...theme, dyn } : theme;
  const original = JSON.stringify({ [theme.id]: record });
  await kv.put(LEADGEN_THEMES_KV_KEY, original);
  const put = vi.spyOn(kv, "put");
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/admin/leadgen/quotes/1/funnels") {
      return Response.json({ items: [{ public_id: "lgf_shapes", quote_id: 1, theme_json: { theme_id: theme.id } }] });
    }
    return admin.request(url, init, env);
  });
  const document = miniDocument(renderInspectorV2({ sectionPublicId: null, quoteId: 1, live: true }, { entries: [entry] }));
  const window = {} as { __LG_INSPECTOR__: {
    populate(entry: string, record: object): void;
    changes(): { path: string }[];
    saveOwners(): Promise<{ saved: string[]; failed: object[] }>;
  } };
  runInNewContext(inspectorClientScript() + studioRecordsScript(), { document, window, fetch });
  const client = window.__LG_INSPECTOR__;
  client.populate(entry, {});
  document.querySelector('[data-insp-tab-btn="Shapes"]')!.click();
  const field = (id: string) => document.querySelector(`[data-insp-control="${id}"]`)!;
  const option = (id: string, label: string) => field(id).querySelector(`[data-insp-option="${label}"]`)!;
  await vi.waitFor(() => expect(option(corners, "Soft").disabled).toBe(false));
  const radiusInput = () => {
    if (!field(corners).querySelector('[data-inline-key="corners"]')) field(corners).querySelector("[data-exact-custom]")!.click();
    const radius = field(corners).querySelector('[data-inline-key="corners"]')!;
    expect(radius.disabled).toBe(false);
    return radius;
  };
  function setRadius(value: number) {
    const radius = radiusInput();
    radius.value = String(value);
    radius.fire("input");
  }
  return { client, field, option, get radius() { return radiusInput(); }, setRadius, kv, put, fetch, original, saved: () => getThemeRecord(kv, theme.id) };
}

it("binds all three Shapes controls to the saved theme key", () => {
  for (const id of [corners, exact, borders]) {
    expect(spec.bindings[id]).toMatchObject({ kind: "scalar", owner: "theme", key: "K8a-20" });
    expect(spec.pending).not.toContain(id);
    expect(spec.pendingReasons?.[id]).toBeUndefined();
  }
});

it.each([
  { name: "absent Shapes", dyn: undefined },
  { name: "stored Shapes", dyn: { shape: { corners: "round", radius_px: 0, border: "thin" } } },
  { name: "unrecognised choices", dyn: { shape: { corners: "bevel", border: "hairline" } } },
])("opens and saves $name without a request or a KV write", async ({ dyn }) => {
  const ui = await openShapes(dyn);
  if (dyn?.shape.corners === "bevel") {
    for (const id of [corners, borders]) {
      const saved = ui.field(id).querySelector("[data-insp-custom-kept]")!;
      expect(saved.getAttribute("title")).toBe(id === corners ? "bevel" : "hairline");
      expect(saved.disabled).toBe(true);
      expect(saved.textContent).toBe(id === corners ? "bevel" : "Custom (kept)");
      expect(ui.field(id).querySelectorAll("button").filter(b => b.textContent.startsWith("Custom"))).toHaveLength(1);
    }
  }
  expect(ui.radius.value).toBe(dyn?.shape.radius_px === 0 ? "0" : "");
  ui.fetch.mockClear();
  expect(ui.client.changes()).toEqual([]);
  expect(await ui.client.saveOwners()).toEqual({ saved: [], failed: [] });
  expect(ui.fetch).not.toHaveBeenCalled();
  expect(ui.put).not.toHaveBeenCalled();
  expect(await ui.kv.get(LEADGEN_THEMES_KV_KEY)).toBe(ui.original);
});

it.each([
  [corners, "Square", { corners: "square" }], [corners, "Soft", { corners: "soft" }],
  [corners, "Rounded", { corners: "rounded" }], [corners, "Round", { corners: "round" }],
  [corners, "Pill", { corners: "pill" }],
  [borders, "None", { border: "none" }], [borders, "Thin", { border: "thin" }],
  [borders, "Medium", { border: "medium" }], [borders, "Thick", { border: "thick" }],
] as const)("saves %s / %s as the only shape field", async (id, label, shape) => {
  const ui = await openShapes();
  ui.option(id, label).click();
  expect(await ui.client.saveOwners()).toEqual({ saved: ["theme"], failed: [] });
  expect(await ui.saved()).toEqual({ ...theme, dyn: { shape } });
  expect(ui.option(id, label).getAttribute("aria-pressed")).toBe("true");
  expect(await ui.client.saveOwners()).toEqual({ saved: [], failed: [] });
  expect(ui.put).toHaveBeenCalledTimes(1);
});

it.each([0, 12.5, 48])("switches from a picture to %s px and back without changing the border", async px => {
  const motion = { speed: "calm" };
  const shape = { corners: "pill", border: "medium" };
  const ui = await openShapes({ shape, motion });
  expect(ui.option(corners, "Pill").getAttribute("aria-pressed")).toBe("true");
  ui.setRadius(px);
  expect(ui.client.changes().map(change => change.path)).toEqual(["dyn.shape.radius_px"]);
  expect(await ui.client.saveOwners()).toEqual({ saved: ["theme"], failed: [] });
  const measured = await ui.saved();
  expect(measured).toEqual({ ...theme, dyn: { shape: { ...shape, radius_px: px }, motion } });
  expect(dynThemeCssVars(measured)[THEME_SHAPE_RADIUS_VAR]).toBe(px + "px");
  ui.option(corners, "Soft").click();
  expect(await ui.client.saveOwners()).toEqual({ saved: ["theme"], failed: [] });
  const pictured = await ui.saved();
  expect(pictured).toEqual({ ...theme, dyn: { shape: { corners: "soft", border: "medium" }, motion } });
  expect(dynThemeCssVars(pictured)[THEME_SHAPE_RADIUS_VAR]).toBe("4px");
  expect(ui.radius.value).toBe("");
});

it.each([-1, 49])("rejects %s px without changing the saved theme", async px => {
  const ui = await openShapes();
  ui.setRadius(px);
  expect(await ui.client.saveOwners()).toMatchObject({ saved: [], failed: [{ owner: "theme" }] });
  expect(ui.put).not.toHaveBeenCalled();
  expect(await ui.kv.get(LEADGEN_THEMES_KV_KEY)).toBe(ui.original);
});
