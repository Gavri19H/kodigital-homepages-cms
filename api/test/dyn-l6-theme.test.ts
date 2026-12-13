import { setImmediate as nextTurn } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { visualsThemeTab } from "../src/admin/leadgen/dynamic/l6/theme-tab";
import { dynThemeTabs } from "../src/admin/leadgen/dynamic/slots";
import type { ThemeRecord } from "../src/public/leadgen/designs/theme";
import { dynThemeCss, dynThemeCssVars } from "../src/public/leadgen/designs/theme-dyn";
import { getThemeRecord } from "../src/public/leadgen/designs/theme-store";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { VISUAL_PALETTE, VISUAL_TOKENS, visualsThemeGroup } from "../src/public/leadgen/dynamic/l6/theme-visuals";
import { dynThemeGroups } from "../src/public/leadgen/dynamic/registry";
import { buildEnv, makeFakeDb } from "./helpers/admin-test-kit";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { miniDocument } from "./helpers/mini-dom";

const defaults = {
  line: "primary", fill: "primary-wash", good: "success", mid: "accent",
  bad: "error", labels: "text", track: "border", highlight: "accent",
};
const paletteLabels = {
  primary: "Main colour", "primary-dark": "Main colour dark", accent: "Accent", card: "Card",
  border: "Border", success: "Success", error: "Error", "primary-wash": "Main colour light", text: "Text",
};
const theme: ThemeRecord = {
  id: "thm_visuals", name: "Visuals",
  roles: { brand_primary: "#345", accent: "#dd9944", page_bg: "#ffffff", card: "#eeeeee",
    text: "#161616", success: "#337755", error: "#aa4433" },
  extra_roles: { surface_wash: "#def", border: "#c4c4c4" },
  typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};

it("registers the Visuals group and tab and accepts every palette name or a six-digit hex", () => {
  ensureDynamicRegistered();
  expect(dynThemeGroups().find(group => group.key === "visuals")).toBe(visualsThemeGroup);
  expect(dynThemeTabs().find(tab => tab.key === "visuals")).toBe(visualsThemeTab);
  expect(VISUAL_PALETTE).toEqual(Object.keys(paletteLabels));
  expect(VISUAL_TOKENS).toEqual(Object.keys(defaults));
  expect(visualsThemeGroup.defaults).toEqual(defaults);
  expect(visualsThemeGroup.validate({})).toEqual([]);
  expect(visualsThemeGroup.validate(defaults)).toEqual([]);
  for (const colour of [...VISUAL_PALETTE, "#aBcDeF", "#000000"]) {
    expect(visualsThemeGroup.validate({ line: colour }), colour).toEqual([]);
  }
});

it("reports unknown settings and invalid colours at their own fields", () => {
  for (const value of [null, [], "primary"]) {
    expect(visualsThemeGroup.validate(value)).toMatchObject([{ path: "", message: expect.stringMatching(/group/i) }]);
  }
  for (const colour of ["blue", "#123", "#112233ff", "123456", "var(--lg-accent)", "#123456;", null, 0, {}]) {
    expect(visualsThemeGroup.validate({ line: colour, extra: "text" })).toMatchObject([
      { path: "line", message: expect.stringMatching(/palette colour.*six-digit hex/i) },
      { path: "extra", message: expect.stringContaining("Visuals") },
    ]);
  }
  expect(visualsThemeGroup.validate({ constructor: "accent" })).toMatchObject([{ path: "constructor" }]);
});

const defaultVars = Object.fromEntries(Object.entries(defaults).map(([key, value]) => [`--lg-dyn-visuals-${key}`, value]));

it("emits exactly eight raw CSS variables, preserving hex case and palette names", () => {
  expect(visualsThemeGroup.cssVars({ line: "#aBcDeF", good: "primary-dark", other: "#000000" })).toEqual({
    ...defaultVars, "--lg-dyn-visuals-line": "#aBcDeF", "--lg-dyn-visuals-good": "primary-dark",
  });
});

it("emits all eight defaults in dynamic CSS for a theme without Visuals settings", () => {
  const css = dynThemeCss(theme);
  // theme roles on charts (contract A1/G-23, L8a-04a)
  const pageDefaults = { ...defaultVars, "--lg-dyn-visuals-fill": "var(--lg-dyn-ink-wash,primary-wash)" };
  const declarations = Object.entries(pageDefaults).map(([key, value]) => `${key}:${value}`);
  expect(css.match(/--lg-dyn-visuals-[^;}]+/g)?.sort()).toEqual(declarations.sort());
});

it("labels all eight selects and shows swatches from the selected theme", () => {
  const doc = miniDocument(visualsThemeTab.render(theme));
  const rows = doc.querySelectorAll("[data-l6-visual-row]");
  expect(rows.map(row => row.querySelector("label")!.textContent))
    .toEqual(["Line", "Fill under a line", "Good", "Middle", "Bad", "Labels", "Track", "Highlight"]);
  expect(doc.querySelectorAll("[name]").map(field => field.getAttribute("name"))).toEqual(VISUAL_TOKENS);
  const swatches = ["#334455", "#ddeeff", "#337755", "#dd9944", "#aa4433", "#161616", "#c4c4c4", "#dd9944"];
  rows.forEach((row, index) => {
    const select = row.querySelector("select")!;
    expect(row.querySelector("label")!.getAttribute("for")).toBe(select.id);
    expect(select.value).toBe(defaults[VISUAL_TOKENS[index]!]);
    expect(select.querySelectorAll("option").map(option => [option.value, option.textContent]))
      .toEqual([...Object.entries(paletteLabels), ["custom", "Custom colour…"]]);
    expect(row.querySelector("[data-l6-swatch]")!.getAttribute("style")).toContain(`background-color:${swatches[index]}`);
    const picker = row.querySelector('input[type="color"]')!;
    expect(picker.hidden).toBe(true);
    expect(picker.value).toBe(swatches[index]);
  });
});

async function createTestTheme() {
  const { kv } = makeKvStub();
  const env = buildEnv(makeFakeDb().db, kv);
  const request = (url: string, init?: RequestInit) => admin.request(url, init, env);
  const api = "/api/admin/leadgen/themes";
  const create = await request(api, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(theme),
  });
  expect(create.status).toBe(201);
  async function editor() {
    const response = await request("/admin/leadgen/themes?inspector=1&theme=" + theme.id);
    expect(response.status).toBe(200);
    return miniDocument(await response.text());
  }
  return { request, kv, url: api + "/" + theme.id, editor };
}

it("round-trips a line-only PATCH and opens the Visuals tab with the stored hex selected", async () => {
  const { request, kv, url, editor } = await createTestTheme();
  const dyn = { visuals: { line: "#123456" } };
  const patch = await request(url, {
    method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ dyn }),
  });
  expect(patch.status).toBe(200);
  const stored = await getThemeRecord(kv, theme.id);
  expect(stored).toEqual({ ...theme, dyn });
  expect(await (await request(url)).json()).toEqual({ item: stored });
  expect(dynThemeCssVars(stored)).toMatchObject({ ...defaultVars, "--lg-dyn-visuals-line": "#123456" });
  const doc = await editor();
  expect(doc.getElementById("tm-tab-visuals")!.textContent).toBe("Visuals");
  const form = doc.querySelector('#tm-panel-visuals form[data-tm-dyn="visuals"]')!;
  expect(form.querySelectorAll('[type="submit"]')).toHaveLength(1);
  const line = form.querySelector('select[name="line"]')!;
  expect(line.querySelector("option[selected]")!.value).toBe("#123456");
  expect(line.value).toBe("#123456");
  expect(form.querySelector('select[name="fill"]')!.value).toBe("primary-wash");
});

it("rejects a mixed-validity PATCH without storing any of its colours", async () => {
  const { request, kv, url } = await createTestTheme();
  const response = await request(url, {
    method: "PATCH", headers: { "content-type": "application/json" },
    body: JSON.stringify({ dyn: { visuals: { line: "#123456", fill: "#abc", shade: "accent" } } }),
  });
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ fields: {
    "dyn.visuals.fill": expect.stringMatching(/six-digit hex/i),
    "dyn.visuals.shade": expect.stringContaining("shade"),
  } });
  expect(await getThemeRecord(kv, theme.id)).toEqual(theme);
});

it("saves a custom colour through the existing form and switches back to a palette colour", async () => {
  const { request, kv, editor } = await createTestTheme();
  const document = await editor();
  const reload = vi.fn();
  const script = document.querySelectorAll("script").find(el => el.textContent.includes(visualsThemeTab.script!))!;
  runInNewContext(script.textContent, { document, window: { location: { hash: "", reload } }, fetch: request });
  document.getElementById("tm-tab-visuals")!.click();
  const form = document.querySelector('#tm-panel-visuals form[data-tm-dyn="visuals"]')!;
  const select = form.querySelector('select[name="fill"]')!;
  const row = select.closest("[data-l6-visual-row]")!;
  const picker = row.querySelector('input[type="color"]')!;
  const swatch = row.querySelector("[data-l6-swatch]")!;
  select.value = "custom";
  select.fire("change");
  expect(picker.hidden).toBe(false);
  expect(select.value).toBe("primary-wash");
  for (const hex of ["#abcdef", "#020305"]) {
    picker.value = hex;
    picker.fire("change");
    expect(select.value).toBe(hex);
    expect(select.querySelectorAll("[data-l6-hex]").map(option => option.textContent)).toEqual([hex]);
    expect(swatch.style.backgroundColor).toBe(hex);
  }
  form.fire("submit");
  await vi.waitFor(() => expect(JSON.parse(form.getAttribute("data-dyn-values")!).fill).toBe("#020305"));
  expect(reload).not.toHaveBeenCalled(); // L8b-01: no reload after theme save (contract C6, L8b-23)
  const stored = await getThemeRecord(kv, theme.id);
  // contract red line 8, L4-40; contract C6 changed-only save, L8b-07 (L8b-INT3-1)
  expect(stored).toStrictEqual({ ...theme, dyn: { visuals: { fill: "#020305" } } });
  expect(visualsThemeGroup.cssVars(stored!.dyn!.visuals!))
    .toEqual(visualsThemeGroup.cssVars({ ...defaults, fill: "#020305" }));
  select.value = "text";
  select.fire("change");
  expect(picker.hidden).toBe(true);
  expect(swatch.style.backgroundColor).toBe(theme.roles.text);
  form.fire("submit");
  await vi.waitFor(() => expect(JSON.parse(form.getAttribute("data-dyn-values")!).fill).toBe("text"));
  expect(reload).not.toHaveBeenCalled(); // L8b-01: no reload after theme save (contract C6, L8b-23)
  // contract red line 8, L4-40; contract C6 changed-only save, L8b-07 (L8b-INT3-1)
  expect(await getThemeRecord(kv, theme.id)).toStrictEqual({ ...theme, dyn: { visuals: { fill: "text" } } });
});

it("submits the untouched Visuals form without a request and preserves the stored theme", async () => {
  const { request, kv, editor } = await createTestTheme();
  const before = await getThemeRecord(kv, theme.id);
  const document = await editor();
  const fetch = vi.fn(request);
  const script = document.querySelectorAll("script").find(el => el.textContent.includes(visualsThemeTab.script!))!;
  runInNewContext(script.textContent, { document, window: { location: { hash: "" } }, fetch });
  document.getElementById("tm-tab-visuals")!.click();
  const form = document.querySelector('#tm-panel-visuals form[data-tm-dyn="visuals"]')!;
  expect(form.fire("submit").defaultPrevented).toBe(true);
  await nextTurn();
  expect(fetch).not.toHaveBeenCalled();
  expect(await getThemeRecord(kv, theme.id)).toEqual(before);
});
