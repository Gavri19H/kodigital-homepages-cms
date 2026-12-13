import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import admin from "../src/admin/router";
import { renderThemesTabPanel } from "../src/admin/leadgen/quotes-tabs/themes";
import { listSavedFunnels, THEME_MGR_SCRIPT } from "../src/admin/leadgen/ui-theme-manager";
import { mintPublicId } from "../src/leadgen/ids";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens, type ThemeJson, type ThemeRecord } from "../src/public/leadgen/designs/theme";
import { LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import liveFunnels from "./fixtures/fbc-8a-live-themes.json";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { miniDocument, type MiniDocument } from "./helpers/mini-dom";
import { createDb, env, hasSqlite } from "./helpers/x06-a2-sqlite";

const themesPath = "/api/admin/leadgen/themes";
const manager = "/admin/leadgen/themes";
const f12Json = liveFunnels.find(row => row.id === 12)!.theme_json!;
const source: Omit<ThemeRecord, "id"> = {
  name: "Orchard",
  roles: { brand_primary: "#281C45", accent: "#de5", page_bg: "#ECEBEA", card: "#fff", text: "#111", success: "#080", error: "#900" },
  extra_roles: { brand_secondary: "#ccd", surface_wash: "#eec", border: "#aba", text_muted: "#444",
    button_primary_bg: "#710f63", button_primary_text: "#fef", button_secondary_bg: "#ded" },
  typography: { headline_font: "Fraunces", body_font: "Work Sans", base_px: 18, display_size: "xl", headline_px: 26, headline_weight: 700 },
  controls: { field_height: "large", button_size: "s", corners: "pill" },
  spacing: "roomy", button_style: { fill: "soft", layout: "card", selected: "mark" },
  dyn: { motion: { speed: "quick", selected: "tick" }, popups: { toast_seconds: 7 } },
};

// The v3.1 real SQLite/D1, KV and admin.request harness, using the shared
// adapters so all migrations and the production preview handler are exercised.
function harness() {
  const db = createDb();
  onTestFinished(() => db.close());
  const { kv } = makeKvStub();
  const bindings = { ...env(db), CACHE: kv };
  const request = (path: string, init?: RequestInit) => admin.request(path, init ?? {}, bindings);
  async function page(path: string) {
    const response = await request(path);
    expect(response.status).toBe(200);
    return miniDocument(await response.text());
  }
  async function records(): Promise<ThemeRecord[]> {
    return ((await (await request(themesPath)).json()) as { items: ThemeRecord[] }).items;
  }
  async function seedTheme() {
    const response = await request(themesPath, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(source) });
    expect(response.status).toBe(201);
    return (await response.json() as { item: ThemeRecord }).item;
  }
  function seedFunnel(name: string, json: string | null, status = "draft", quoteName = "Insurance") {
    const quotePublicId = mintPublicId("quote"), publicId = mintPublicId("funnel");
    const quote = db.prepare("INSERT INTO leadgen_quotes (public_id, quote_name, activity, verticals_json) VALUES (?, ?, 'quote_funnel', '[]')")
      .run(quotePublicId, quoteName).lastInsertRowid;
    const id = db.prepare("INSERT INTO leadgen_funnels (public_id, quote_id, funnel_name, status, theme_json, frame_config_json) VALUES (?, ?, ?, ?, ?, ?)")
      .run(publicId, quote, name, status, json, '{"version":1,"template":"centered"}').lastInsertRowid;
    return { id, publicId, quotePublicId, row: () => db.prepare("SELECT * FROM leadgen_funnels WHERE id=?").get(id) };
  }
  function drive(doc: MiniDocument, path: string, script = THEME_MGR_SCRIPT) {
    const fetch = vi.fn(request);
    const location = { href: path, search: path.split("?")[1] ? "?" + path.split("?")[1] : "", hash: "" };
    const prompt = vi.fn((_message: string, initial: string) => initial);
    const confirm = vi.fn((_message: string) => true);
    runInNewContext(script, { document: doc, fetch, window: { location, prompt, confirm, setTimeout: vi.fn() } });
    return { location, prompt, confirm, fetch };
  }
  return { db, bindings, request, page, records, seedTheme, seedFunnel, drive };
}

describe.skipIf(!hasSqlite)("theme-library A1–A3", () => {
  beforeAll(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
  afterAll(() => { vi.unstubAllGlobals(); });

  it("copies every accepted field through POST and renames only the new record", async () => {
    const h = harness();
    const original = await h.seedTheme();
    const path = manager + "?inspector=1&theme=" + original.id;
    const doc = await h.page(path);
    const copy = h.drive(doc, path);
    expect(copy.fetch).not.toHaveBeenCalled();
    doc.querySelector("[data-tm-copy]")!.click();
    await vi.waitFor(() => expect(copy.location.href).not.toBe(path));
    const [, duplicate] = await h.records();
    expect(duplicate!.id).not.toBe(original.id);
    expect(duplicate).toEqual({ ...original, id: duplicate!.id, name: "Orchard (copy)" });
    expect(copy.fetch.mock.calls.map(([url, init]) => [url, init?.method])).toEqual([
      [themesPath + "/" + original.id, "GET"], [themesPath, "POST"],
    ]);
    const library = await h.page(copy.location.href + "&inspector=1");
    const rename = h.drive(library, copy.location.href);
    const input = library.querySelector("#tm-theme-name")!;
    Object.assign(input, { select: vi.fn() });
    library.querySelector("[data-tm-rename]")!.click();
    expect(input.focused).toBe(true);
    input.fire("change");
    expect(rename.fetch).not.toHaveBeenCalled();
    input.value = "Summer";
    input.fire("change");
    await vi.waitFor(() => expect(input.getAttribute("value")).toBe("Summer"));
    expect(JSON.parse(String(rename.fetch.mock.calls[0]![1]!.body))).toEqual({ name: "Summer" });
    expect(await h.records()).toEqual([original, { ...duplicate, name: "Summer" }]);
  });

  it("saves F12's real inline aliases, fonts and button style into the empty library and preserves the entire funnel row", async () => {
    const h = harness();
    const f12 = h.seedFunnel("F12", f12Json, "active");
    const before = f12.row();
    const path = manager + "?tab=this-funnel&funnel=" + f12.publicId;
    const doc = await h.page(path);
    const ui = h.drive(doc, path);
    expect(await h.records()).toEqual([]);
    doc.querySelector("[data-tm-save-funnel]")!.click();
    await vi.waitFor(() => expect(ui.location.href).not.toBe(path));
    const [saved] = await h.records();
    const design = getFunnelDesign();
    const inline = JSON.parse(f12Json) as ThemeJson;
    const original = resolveTokens(design, inline);
    const next = resolveTokens(design, { theme_id: saved!.id }, null, saved);
    expect(next.roles).toEqual(original.roles);
    expect(next.design.page.fontFamily).toBe(original.design.page.fontFamily);
    expect(saved).toMatchObject({ name: "F12", typography: { headline_font: "Poppins", body_font: "Poppins" }, button_style: { fill: "fill" } });
    expect(ui.fetch.mock.calls.map(([url, init]) => [url, init?.method])).toEqual([
      ["/api/admin/leadgen/funnels/" + f12.publicId + "/theme", "GET"], [themesPath, "POST"],
    ]);
    expect(f12.row()).toEqual(before);
  });

  it("lists active, draft, archived and variantless funnels and previews a different funnel's first section at both widths without a write", async () => {
    const h = harness();
    const theme = await h.seedTheme();
    const assigned = h.seedFunnel("Same name", JSON.stringify({ theme_id: theme.id }), "active");
    const target = h.seedFunnel("Same name", f12Json, "draft", "Home & garden");
    const empty = h.seedFunnel("<Archive>", null, "archived");
    const variantPublicId = mintPublicId("funnel_variant");
    const variant = h.db.prepare("INSERT INTO leadgen_funnel_variants (public_id, funnel_id) VALUES (?, ?)").run(variantPublicId, target.id).lastInsertRowid;
    for (const [position, headline] of [[2, "Later section"], [1, "First saved section"]] as const) {
      const id = h.db.prepare(`INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json)
        VALUES (?, 'Question', 'quote_funnel', 'home', ?, ?)`).run(mintPublicId("section"), headline,
        JSON.stringify({ components: [{ type: "ContinueButton", question_id: "next", props: { label: headline } }] })).lastInsertRowid;
      h.db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position) VALUES (?, ?, ?)").run(variant, id, position);
    }
    const changes = () => h.db.prepare("SELECT total_changes() AS n").get();
    const before = changes();
    const put = vi.spyOn(h.bindings.CACHE, "put");
    const library = await h.page(manager + "?theme=" + theme.id);
    const previewLink = library.querySelectorAll(".tm-library-nav a").find(a => a.textContent === "Preview")!;
    const doc = await h.page(previewLink.getAttribute("href")!);
    const list = await listSavedFunnels(h.bindings.DB);
    expect(list).toEqual(expect.arrayContaining([
      expect.objectContaining({ funnelPublicId: assigned.publicId, quotePublicId: assigned.quotePublicId, themeId: theme.id, hasInlineTheme: false }),
      expect.objectContaining({ funnelPublicId: target.publicId, quoteName: "Home & garden", themeId: null, hasInlineTheme: true }),
      expect.objectContaining({ funnelPublicId: empty.publicId, themeId: null, hasInlineTheme: false }),
    ]));
    const options = doc.querySelectorAll("[data-tm-funnel-picker] option").filter(o => o.value);
    expect(options.map(o => o.value).sort()).toEqual([assigned.publicId, target.publicId, empty.publicId].sort());
    expect(doc.querySelectorAll(".tm-library-funnels li a").map(a => a.textContent)).toEqual(options.map(o => o.textContent));
    const targetOption = options.find(o => o.value === target.publicId)!;
    const phone = await h.page(targetOption.getAttribute("data-href")!);
    const desktopLink = phone.querySelectorAll(".tm-device a").find(a => a.textContent === "Desktop")!;
    for (const [view, width, viewport] of [[phone, 390, "mobile"], [await h.page(desktopLink.getAttribute("href")!), 1280, "desktop"]] as const) {
      expect(view.querySelector(".tm-library-page h2")!.textContent).toBe("Preview with " + theme.name);
      expect(view.querySelector("[data-tm-device]")!.getAttribute("style")).toContain("width:" + width + "px");
      const frame = view.querySelector(".tm-canvas-frame")!;
      expect(JSON.parse(frame.getAttribute("data-tm-preview-body")!)).toMatchObject({
        viewport, theme_id: theme.id, frame_context: { funnel_public_id: target.publicId, variant_public_id: variantPublicId },
      });
      const srcdoc = frame.getAttribute("srcdoc")!;
      expect(srcdoc).toContain("First saved section");
      expect(srcdoc).not.toContain("Later section");
      expect(srcdoc).toContain(theme.extra_roles!.button_primary_bg);
    }
    expect(put).not.toHaveBeenCalled();
    expect(changes()).toEqual(before);
  });

  it("renders a frameless funnel's shared first section in the picked theme even when the funnel has no variant", async () => {
    const h = harness();
    const theme = await h.seedTheme();
    const f = h.seedFunnel("Unstyled", null);
    h.db.prepare("UPDATE leadgen_funnels SET frame_config_json = NULL WHERE id = ?").run(f.id);
    const section = h.db.prepare(`INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json)
      VALUES (?, 'Shared', 'quote_funnel', 'home', 'Shared headline', ?)`).run(mintPublicId("section"),
      JSON.stringify({ components: [{ type: "ContinueButton", question_id: "next", props: { label: "Shared first" } }] })).lastInsertRowid;
    h.db.prepare("INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position) SELECT quote_id, ?, 1 FROM leadgen_funnels WHERE id = ?")
      .run(section, f.id);
    const before = f.row();
    const doc = await h.page(manager + "?tab=preview&theme=" + theme.id + "&funnel=" + f.publicId);
    const frame = doc.querySelector(".tm-canvas-frame")!;
    expect(frame.getAttribute("srcdoc")).toContain("Shared headline");
    expect(frame.getAttribute("srcdoc")).toContain(theme.extra_roles!.button_primary_bg);
    expect(f.row()).toEqual(before);
  });

  it("saves a funnel's referenced library record with its dynamic groups intact", async () => {
    const h = harness();
    const original = await h.seedTheme();
    const f = h.seedFunnel("Funnel palette", JSON.stringify({ theme_id: original.id }));
    const before = f.row();
    const path = manager + "?tab=this-funnel&funnel=" + f.publicId;
    const doc = await h.page(path);
    const ui = h.drive(doc, path);
    doc.querySelector("[data-tm-save-funnel]")!.click();
    await vi.waitFor(() => expect(ui.location.href).not.toBe(path));
    const [sourceRecord, saved] = await h.records();
    expect(sourceRecord).toEqual(original);
    expect(saved).toEqual({ ...original, id: saved!.id, name: "Funnel palette" });
    expect(f.row()).toEqual(before);
  });

  it("names unrepresentable rail settings before creation, honors Cancel and reads the rail's chosen funnel", async () => {
    const h = harness();
    const other = h.seedFunnel("Editor default", null);
    const inline = { typography: { display: "sora", body: "poppins", size: "l" }, scales: { radius: "round", spacing: "roomy", shadow: "high" },
      button_defaults: { radius_px: 11, min_height: "s" }, card_defaults: { padding_px: 10 }, field_defaults: { min_height: "large" } };
    const f = h.seedFunnel("Rail target", JSON.stringify(inline));
    const before = f.row();
    const board = [{ public_id: f.publicId, name: "Rail target" }];
    const doc = miniDocument(`<div id="lg-quote-editor" data-funnel-public-id="${other.publicId}"></div>
      <script id="lg-board-data" type="application/json">${JSON.stringify({ funnels: board })}</script>${renderThemesTabPanel(true)}`);
    const script = doc.querySelectorAll("script").at(-1)!.textContent;
    const ui = h.drive(doc, manager, script);
    ui.location.hash = "#tab=themes&funnel=" + f.publicId;
    ui.confirm.mockReturnValue(false);
    const button = doc.querySelector("#lg-theme-save-new")!;
    button.click();
    await vi.waitFor(() => expect(button.disabled).toBe(false));
    const confirmText = ui.confirm.mock.calls[0]![0];
    for (const field of ["Display font (sora)", "Shadows (high)", "Spacing (roomy)", "Button corner radius (11 px)", "Card padding (10 px)"]) {
      expect(confirmText).toContain(field);
    }
    expect(await h.records()).toEqual([]);
    ui.confirm.mockReturnValue(true);
    button.click();
    await vi.waitFor(() => expect(button.disabled).toBe(false));
    expect(await h.records()).toMatchObject([{ name: "Rail target", spacing: "roomy", typography: { body_font: "Poppins", base_px: 17.6 },
      controls: { field_height: "large", button_size: "s", corners: "pill" } }]);
    expect(f.row()).toEqual(before);
    expect(ui.fetch.mock.calls.some(([, init]) => init?.method === "PUT" || init?.method === "PATCH")).toBe(false);
  });

  it("preserves unfamiliar stored fields on rename and refuses a copy the create validator would truncate", async () => {
    const h = harness();
    const original = await h.seedTheme();
    const stored = { ...original, controls: { ...original.controls, historical_setting: "custom" } };
    await h.bindings.CACHE.put(LEADGEN_THEMES_KV_KEY, JSON.stringify({ [original.id]: stored }));
    const rename = await h.request(themesPath + "/" + original.id, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: '{"name":"Renamed"}' });
    expect(rename.status).toBe(200);
    const copy = await h.request(themesPath, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...stored, name: "Another" }) });
    expect(copy.status).toBe(400);
    expect(await copy.text()).toContain("controls.historical_setting");
    expect(await h.records()).toEqual([{ ...stored, name: "Renamed" }]);
  });
});
