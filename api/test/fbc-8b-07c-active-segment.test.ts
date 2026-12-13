import { setImmediate as nextTurn } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { expect, it, onTestFinished, vi } from "vitest";
import { THEME_MGR_SCRIPT } from "../src/admin/leadgen/ui-theme-manager";
import admin from "../src/admin/router";
import type { ThemeRecord } from "../src/public/leadgen/designs/theme";
import { getThemeRecord, LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { miniDocument } from "./helpers/mini-dom";
import { createDb, env as sqliteEnv } from "./helpers/x06-a2-sqlite";

const theme: ThemeRecord = {
  id: "thm_segments", name: "Segment choices",
  roles: {
    brand_primary: "#193A57", accent: "#F5C518", page_bg: "#F4F6F9", card: "#FFFFFF",
    text: "#1A1F36", success: "#0E7C3A", error: "#B23A2C",
  },
  typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
  controls: { field_height: "large", button_size: "s", corners: "pill" },
};

async function openEditor() {
  const db = createDb();
  onTestFinished(() => db.close());
  const { kv } = makeKvStub();
  const env = { ...sqliteEnv(db), CACHE: kv };
  await kv.put(LEADGEN_THEMES_KV_KEY, JSON.stringify({ [theme.id]: theme }));
  const page = await admin.request("/admin/leadgen/themes?inspector=1&theme=" + theme.id, {}, env);
  expect(page.status).toBe(200);
  const document = miniDocument(await page.text());
  const fetch = vi.fn((url: string, init: RequestInit) => admin.request(url, init, env));
  runInNewContext(THEME_MGR_SCRIPT, { document, fetch, window: { location: { hash: "" } } });
  const segment = (group: string, value: string) =>
    document.querySelector(`[data-tm-seg][data-group="${group}"][data-value="${value}"]`)!;
  return { segment, fetch, kv };
}

it("sends no request for initially active segments and leaves implicit defaults absent", async () => {
  const { segment, fetch, kv } = await openEditor();
  for (const [group, value] of [
    ["display_size", "m"], ["fill", "fill"], ["layout", "grid"], ["selected", "wash"],
    ["field_height", "large"], ["button_size", "s"], ["corners", "pill"],
  ] as const) {
    segment(group, value).click();
    await nextTurn();
    expect(fetch, group).not.toHaveBeenCalled();
  }
  expect(await getThemeRecord(kv, theme.id)).toEqual(theme);
});

it("ignores the newly active segment after a save and allows switching back", async () => {
  const { segment, fetch, kv } = await openEditor();
  const solid = segment("fill", "fill");
  const outline = segment("fill", "outline");
  const activeStyle = solid.getAttribute("style");

  outline.click();
  await vi.waitFor(() => expect(outline.getAttribute("style")).toBe(activeStyle));
  expect(await getThemeRecord(kv, theme.id)).toEqual({ ...theme, button_style: { fill: "outline" } });

  fetch.mockClear();
  outline.click();
  await nextTurn();
  expect(fetch).not.toHaveBeenCalled();

  solid.click();
  await vi.waitFor(() => expect(solid.getAttribute("style")).toBe(activeStyle));
  expect(await getThemeRecord(kv, theme.id)).toEqual({ ...theme, button_style: { fill: "fill" } });
});
