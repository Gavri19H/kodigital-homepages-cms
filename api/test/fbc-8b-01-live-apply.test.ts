import { setImmediate as nextTurn } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import admin from "../src/admin/router";
import leadgenApi from "../src/admin/leadgen/router";
import { THEME_MGR_SCRIPT } from "../src/admin/leadgen/ui-theme-manager";
import { mintPublicId } from "../src/leadgen/ids";
import { THEME_RECORD_EXTRA_ROLE_KEYS, THEME_RECORD_ROLE_KEYS, type ThemeRecord } from "../src/public/leadgen/designs/theme";
import { getThemeRecord, LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env as sqliteEnv, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

const theme: ThemeRecord = {
  id: "thm_live_apply", name: "Live apply",
  roles: {
    brand_primary: "#123456", accent: "#AbC", page_bg: "#edf1f5", card: "#fff",
    text: "#202535", success: "#107943", error: "#bd3426",
  },
  typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};
const other = { ...theme, id: "thm_other", name: "Other theme" };
const previewPath = "/api/admin/leadgen/sections/preview";
const content = JSON.stringify({ components: [
  { type: "ContinueButton", question_id: "q_continue", props: { label: 'Next & "last" </script>' } },
] });

function assignSection(db: SqliteDb) {
  const funnel = mintPublicId("funnel");
  const variant = mintPublicId("funnel_variant");
  const quote = db.prepare("INSERT INTO leadgen_quotes (public_id, quote_name, activity, verticals_json) VALUES (?, 'Quote', 'quote_funnel', '[]')")
    .run(mintPublicId("quote")).lastInsertRowid;
  const owner = db.prepare("INSERT INTO leadgen_funnels (public_id, quote_id, funnel_name, status, theme_json, frame_config_json) VALUES (?, ?, 'Auto', 'active', ?, ?)")
    .run(funnel, quote, JSON.stringify({ theme_id: theme.id }), JSON.stringify({ version: 1, template: "centered" })).lastInsertRowid;
  db.prepare("INSERT INTO leadgen_funnel_variants (public_id, funnel_id) VALUES (?, ?)").run(variant, owner);
  const section = db.prepare("INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json) VALUES (?, 'Shared', 'quote_funnel', 'auto', 'Next', ?)")
    .run(mintPublicId("section"), content).lastInsertRowid;
  db.prepare("INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position) VALUES (?, ?, 0)").run(quote, section);
  return { funnel_public_id: funnel, variant_public_id: variant };
}

async function openEditor(assigned = false) {
  const db = createDb();
  onTestFinished(() => db.close());
  const { kv } = makeKvStub();
  const env = { ...sqliteEnv(db), CACHE: kv };
  await kv.put(LEADGEN_THEMES_KV_KEY, JSON.stringify({ [other.id]: other, [theme.id]: theme }));
  const frameContext = assigned ? assignSection(db) : { default: true };
  const request = (url: string, init: RequestInit) => admin.request(url, init, env);
  const initialRequest = vi.spyOn(leadgenApi, "request");
  try {
    const page = await request("/admin/leadgen/themes?inspector=1&theme=" + theme.id, {});
    expect(page.status).toBe(200);
    const initialBody = initialRequest.mock.calls.find(([path]) => path === previewPath)?.[1]?.body;
    expect(typeof initialBody).toBe("string");
    const document = miniDocument(await page.text());
    const script = document.querySelectorAll("script").map(node => node.textContent).find(js => js.includes(THEME_MGR_SCRIPT))!;
    const start = script.indexOf(THEME_MGR_SCRIPT);
    const fetch = vi.fn(request);
    const reload = vi.fn();
    runInNewContext(script.slice(start, start + THEME_MGR_SCRIPT.length), {
      document, fetch, window: { location: { hash: "", reload } },
    });
    const frame = document.querySelector(".tm-canvas-frame")!;
    expect(frame.getAttribute("srcdoc")?.startsWith("<!doctype html>")).toBe(true);
    return { document, frame, frameContext, initialBody, fetch, request, reload, kv,
      fold: document.getElementById("tm-adv-body")!,
      picker: (role: string) => document.querySelector(`#tm-panel-colours input[type="color"][data-role="${role}"]`)!,
      exact: (role: string) => document.querySelector(`#tm-adv-body input[data-role="${role}"]`)!,
    };
  } finally {
    initialRequest.mockRestore();
  }
}

function change(input: MiniNode, value: string) {
  input.value = value;
  input.fire("change");
}

describe.skipIf(!hasSqlite)("C6 · change a theme colour in place", () => {
  it("opens all 14 pickers with their original storage bindings and keeps all 14 exact-hex rows", async () => {
    const { picker, exact, fold, fetch, kv } = await openEditor();
    expect(fold.hidden).toBe(true);
    for (const [group, roles] of [["roles", THEME_RECORD_ROLE_KEYS], ["extra_roles", THEME_RECORD_EXTRA_ROLE_KEYS]] as const) {
      for (const role of roles) {
        expect(picker(role).closest("[hidden]")).toBeNull();
        expect(picker(role).getAttribute("data-top")).toBe(group);
        expect(exact(role).getAttribute("data-top")).toBe(group);
        picker(role).fire("change");
        exact(role).fire("change");
      }
    }
    expect(picker("accent").value).toBe("#aabbcc");
    expect(exact("accent").value).toBe("#AbC");
    expect(exact("text_muted").value).toBe("");
    expect(picker("text_muted").closest("label")?.textContent).toContain("Theme default");
    await nextTurn();
    expect(fetch).not.toHaveBeenCalled();
    expect(await getThemeRecord(kv, theme.id)).toEqual(theme);
  });

  it.each([
    ["Muted text", "text_muted", false],
    ["Button", "button_primary_bg", true],
  ] as const)("saves only %s and repaints the same sandboxed frame", async (label, key, assigned) => {
    const { document, frame, frameContext, initialBody, fetch, reload, kv, fold, picker, exact } = await openEditor(assigned);
    if (assigned) document.getElementById("tm-adv-toggle")!.click();
    const before = frame.getAttribute("srcdoc");
    const colour = "#873ade";
    expect(picker(key).getAttribute("aria-label")).toBe(label);
    change(picker(key), colour);
    await vi.waitFor(() => expect(frame.getAttribute("srcdoc")?.toLowerCase().includes(colour)).toBe(true));
    expect(fetch.mock.calls.map(([url, init]) => [init.method, url])).toEqual([
      ["PATCH", "/api/admin/leadgen/themes/" + theme.id], ["POST", previewPath],
    ]);
    expect(JSON.parse(String(fetch.mock.calls[0]![1].body))).toEqual({ extra_roles: { [key]: colour } });
    expect(fetch.mock.calls[1]![1].body).toBe(initialBody);
    const body = JSON.parse(String(initialBody));
    expect(body).toMatchObject({ theme_id: theme.id, viewport: "desktop", frame_context: frameContext });
    if (assigned) expect(body.content_json).toBe(content);
    expect((await getThemeRecord(kv, theme.id))?.extra_roles).toEqual({ [key]: colour });
    expect(exact(key).value).toBe(colour);
    expect(picker(key).closest("label")?.querySelector("[data-tm-default]")?.hidden).toBe(true);
    expect(document.querySelector(".tm-canvas-frame")).toBe(frame);
    expect(frame.getAttribute("sandbox")).toBe("allow-same-origin");
    expect(frame.getAttribute("srcdoc") === before).toBe(false);
    expect(fold.hidden).toBe(!assigned);
    expect(reload).not.toHaveBeenCalled();
  });

  it("reflects an Advanced edit in its picker, brand label and only that theme's swatches", async () => {
    const { document, picker, exact, frame, fold, fetch } = await openEditor(true);
    document.getElementById("tm-adv-toggle")!.click();
    change(exact("brand_primary"), "#a4e");
    await vi.waitFor(() => expect(frame.getAttribute("srcdoc")?.toLowerCase().includes("#a4e")).toBe(true));
    expect(picker("brand_primary").value).toBe("#aa44ee");
    expect(document.querySelector("[data-tm-brand-code]")?.textContent).toBe("brand #a4e");
    const swatches = (id: string) => document.querySelectorAll(`[data-tm-swatch="brand_primary"][data-theme-id="${id}"]`);
    expect(swatches(theme.id).map(node => node.style.backgroundColor)).toEqual(Array(4).fill("#a4e"));
    expect(swatches(other.id)[0]!.style.backgroundColor).toBeUndefined();
    expect(JSON.parse(String(fetch.mock.calls[0]![1].body))).toEqual({ roles: { brand_primary: "#a4e" } });
    expect(fold.hidden).toBe(false);
  });

  it("shows the saved theme's cache refresh warning in #tm-error and keeps the preview", async () => {
    const { document, frame, fetch, request, reload, picker } = await openEditor();
    const before = frame.getAttribute("srcdoc");
    const warning = "Theme saved, but refreshing the live funnels that use it did not complete (cache unavailable).";
    fetch.mockImplementationOnce(async (url, init) => {
      const response = await request(url, init);
      expect(response.status).toBe(200);
      const data = await response.json() as { item: ThemeRecord; items: ThemeRecord[] };
      return Response.json({ ...data, cache_refresh_warning: warning });
    });
    change(picker("text_muted"), "#7155ae");
    const error = document.getElementById("tm-error")!;
    await vi.waitFor(() => expect(error.hidden).toBe(false));
    expect(error.textContent).toBe(warning);
    expect(error.style.display).toBe("block");
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(frame.getAttribute("srcdoc") === before).toBe(true);
    expect(reload).not.toHaveBeenCalled();
  });

  it("distinguishes a failed save from a failed preview and recovers on the next edit", async () => {
    const { document, frame, fetch, request, picker, exact, kv, reload } = await openEditor();
    const before = frame.getAttribute("srcdoc");
    change(exact("text"), "invalid");
    const error = document.getElementById("tm-error")!;
    await vi.waitFor(() => expect(error.textContent).toBe("Validation failed"));
    expect(fetch).toHaveBeenCalledTimes(1);
    fetch.mockImplementationOnce(request).mockResolvedValueOnce(new Response(null, { status: 503 }));
    change(picker("button_primary_bg"), "#783ca9");
    const previewError = document.querySelector(".lg-theme-canvas-error")!;
    await vi.waitFor(() => expect(previewError.hidden).toBe(false));
    expect(frame.getAttribute("srcdoc") === before).toBe(true);
    expect((await getThemeRecord(kv, theme.id))?.extra_roles?.button_primary_bg).toBe("#783ca9");
    change(picker("button_primary_bg"), "#783cad");
    await vi.waitFor(() => expect(previewError.hidden).toBe(true));
    expect(frame.getAttribute("srcdoc")?.includes("#783cad")).toBe(true);
    expect(error.hidden).toBe(true);
    expect(reload).not.toHaveBeenCalled();
  });

  it("saves rapid edits in order and discards a late preview response", async () => {
    const { frame, fetch, request, picker, exact, kv, reload } = await openEditor();
    let releaseSave!: () => void;
    let releasePreview!: () => void;
    const firstSave = new Promise<void>(resolve => { releaseSave = resolve; });
    const firstPreview = new Promise<void>(resolve => { releasePreview = resolve; });
    fetch.mockImplementationOnce(async (url, init) => {
      await firstSave;
      return request(url, init);
    }).mockImplementationOnce(async (url, init) => {
      const response = await request(url, init);
      await firstPreview;
      return response;
    });
    change(picker("text_muted"), "#467289");
    change(picker("button_primary_bg"), "#7432ae");
    exact("text_muted").value = "#def";
    await nextTurn();
    expect(fetch).toHaveBeenCalledTimes(1);
    releaseSave();
    await vi.waitFor(() => expect(frame.getAttribute("srcdoc")?.includes("#7432ae")).toBe(true));
    const latest = frame.getAttribute("srcdoc");
    expect(latest?.includes("#467289")).toBe(true);
    expect((await getThemeRecord(kv, theme.id))?.extra_roles).toEqual({ text_muted: "#467289", button_primary_bg: "#7432ae" });
    expect(exact("text_muted").value).toBe("#def");
    releasePreview();
    await nextTurn();
    expect(frame.getAttribute("srcdoc") === latest).toBe(true);
    expect(fetch.mock.calls.map(([, init]) => init.method)).toEqual(["PATCH", "POST", "PATCH", "POST"]);
    expect(reload).not.toHaveBeenCalled();
  });
});
