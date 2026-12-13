import { setImmediate as nextTurn } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { THEME_MGR_SCRIPT } from "../src/admin/leadgen/ui-theme-manager";
import admin from "../src/admin/router";
import { contrastRatioAA, type ThemeRecord } from "../src/public/leadgen/designs/theme";
import { getThemeRecord, LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { buildEnv, makeFakeDb } from "./helpers/admin-test-kit";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { miniDocument } from "./helpers/mini-dom";

const theme: ThemeRecord = {
  id: "thm_readable_links", name: "Readable links",
  roles: { brand_primary: "#660000", accent: "#222222", page_bg: "#000", card: "#242424",
    text: "#ffffff", success: "#339944", error: "#cc2244" },
  extra_roles: { button_primary_bg: "#660000", button_primary_text: "#ffffff" },
  typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};
const linkPair = "brand_primary-page_background";
const linksOnly = "Use it for links only";

beforeAll(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

async function openEditor(record: ThemeRecord) {
  const { kv } = makeKvStub();
  const env = buildEnv(makeFakeDb().db, kv);
  await kv.put(LEADGEN_THEMES_KV_KEY, JSON.stringify({ [record.id]: record }));
  const put = vi.spyOn(kv, "put");
  const page = await admin.request("/admin/leadgen/themes?inspector=1&theme=" + record.id, {}, env);
  expect(page.status).toBe(200);
  const document = miniDocument(await page.text());
  const fetch = vi.fn((url: string, init: RequestInit) => admin.request(url, init, env));
  class DOMParser {
    parseFromString(html: string) { return miniDocument(html); }
  }
  runInNewContext(THEME_MGR_SCRIPT, { document, fetch, DOMParser, window: { location: { hash: "" } } });
  document.getElementById("tm-colours-readable-tab")!.click();
  const row = () => document.querySelector(`[data-tm-read-pair="${linkPair}"]`)!;
  const suggestion = () => document.querySelector(`[data-tm-suggestion-for="${linkPair}"]`);
  const button = (label: string) => suggestion()!.querySelectorAll("button").find(node => node.textContent === label)!;
  const patches = () => fetch.mock.calls.filter(([, init]) => init.method === "PATCH").map(([url, init]) => {
    expect(url).toBe("/api/admin/leadgen/themes/" + record.id);
    return JSON.parse(String(init.body));
  });
  return { document, row, suggestion, button, patches, fetch, put, stored: () => getThemeRecord(kv, record.id) };
}

it("applies the displayed suggestion once to links and refreshes their readability", async () => {
  const record = { ...theme, dyn: { shape: { corners: "soft" as const } } };
  const ui = await openEditor(record);
  expect(ui.row().textContent).toContain("Brand (as link text)");
  expect(ui.row().textContent).toContain("Hard to read");
  const suggestion = ui.suggestion()!;
  expect(suggestion.closest("[hidden]")).toBeNull();
  expect(suggestion.querySelectorAll("button").map(node => node.textContent)).toEqual(["Use it", linksOnly, "Ignore for this funnel"]);
  const colour = suggestion.querySelector("strong")!.textContent;
  const verdict = contrastRatioAA(colour, record.roles.page_bg)!;
  expect(verdict.passes).toBe(true);
  const fix = ui.button(linksOnly);
  fix.click();
  fix.click();
  await vi.waitFor(() => expect(ui.row().getAttribute("data-fg-colour")).toBe(colour));
  expect(ui.row().textContent).toContain("Link text");
  expect(ui.row().textContent).toContain("Readable");
  expect(Number(ui.row().getAttribute("data-ratio"))).toBe(verdict.ratio);
  expect(ui.suggestion()).toBeNull();
  expect(ui.patches()).toEqual([{ dyn: { links: { colour } } }]);
  expect(ui.put).toHaveBeenCalledTimes(1);
  expect(await ui.stored()).toEqual({ ...record, dyn: { ...record.dyn, links: { colour } } });
});

it.each([
  { setting: "absent", record: theme, ink: theme.roles.brand_primary },
  { setting: "a role", record: { ...theme, dyn: { links: { colour: "text_primary" } } }, ink: theme.roles.text },
  { setting: "a hex", record: { ...theme, dyn: { links: { colour: "#FfF" } } }, ink: "#ffffff" },
])("opens and saves untouched with the link setting $setting without a request or KV write", async ({ record, ink }) => {
  const ui = await openEditor(record);
  expect(ui.row().getAttribute("data-fg-colour")).toBe(ink);
  if (contrastRatioAA(ink, record.roles.page_bg)!.passes) expect(ui.suggestion()).toBeNull();
  const forms = ui.document.querySelectorAll("form[data-tm-dyn]");
  expect(forms.length).toBeGreaterThan(0);
  for (const form of forms) form.fire("submit");
  await nextTurn();
  expect(ui.fetch).not.toHaveBeenCalled();
  expect(ui.put).not.toHaveBeenCalled();
  expect(await ui.stored()).toEqual(record);
});

it.each(["Use it", linksOnly])("applies '%s' to the selected target when links follow Accent", async choice => {
  const record = { ...theme, dyn: { links: { colour: "accent" } } };
  const ui = await openEditor(record);
  expect(ui.row().textContent).toContain("Accent (as link text)");
  expect(ui.row().getAttribute("data-fg-colour")).toBe(record.roles.accent);
  const colour = ui.suggestion()!.querySelector("strong")!.textContent;
  ui.button(choice).click();
  await vi.waitFor(() => expect(ui.suggestion()).toBeNull());
  if (choice === linksOnly) {
    expect(ui.patches()).toEqual([{ dyn: { links: { colour } } }]);
    expect(await ui.stored()).toEqual({ ...record, dyn: { links: { colour } } });
  } else {
    expect(ui.patches()).toEqual([{ roles: { accent: colour } }]);
    expect(await ui.stored()).toEqual({ ...record, roles: { ...record.roles, accent: colour } });
  }
});

it("checks a translucent link against the page and lets the operator retry a failed save", async () => {
  const record = { ...theme, dyn: { links: { colour: "#fff1" } } };
  const ui = await openEditor(record);
  expect(ui.row().getAttribute("data-fg-colour")).toBe("#111111");
  const colour = ui.suggestion()!.querySelector("strong")!.textContent;
  ui.fetch.mockResolvedValueOnce(Response.json({ error: "Could not save" }, { status: 503 }));
  ui.button(linksOnly).click();
  await vi.waitFor(() => expect(ui.document.getElementById("tm-error")!.textContent).toBe("Could not save"));
  expect(ui.put).not.toHaveBeenCalled();
  expect(await ui.stored()).toEqual(record);
  expect(ui.button(linksOnly).disabled).toBe(false);
  ui.button(linksOnly).click();
  await vi.waitFor(() => expect(ui.suggestion()).toBeNull());
  expect(ui.put).toHaveBeenCalledTimes(1);
  expect(await ui.stored()).toEqual({ ...record, dyn: { links: { colour } } });
});
