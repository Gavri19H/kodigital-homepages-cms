// R5-REV-B (release-5 fresh review): Studio soft-box colours, preview-theme start from the section's only quote,
// Multi-select per-row looks, empty trust_look, Text Background help / Box shape row.
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import type { Env } from "../src/env";
import { validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { miniDocument } from "./helpers/mini-dom";
import { createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => vi.unstubAllGlobals());

const API = "/api/admin/leadgen";
const run = hasSqlite ? it : it.skip;
const id = (prefix: string, n = 1) => prefix + "_" + String(n).padStart(26, "0");

function stubEnv(): Env {
  return {
    DB: {} as D1Database, CACHE: {} as KVNamespace, MEDIA: {} as R2Bucket, APP_ENV: "test",
    ADMIN_HOST: "cms.kodigital.app", ADMIN_BASE_URL: "https://cms.kodigital.app", ADMIN_BASE_PATH: "/admin",
    DEV_BYPASS_AUTH: "true", LEADGEN_CONFIG_SIGNING_KEY: "test-only-signing-key",
  } as unknown as Env;
}
async function preview(components: unknown[], e: Env = stubEnv(), extra: Record<string, unknown> = {}) {
  const res = await admin.request(`${API}/sections/preview`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ content_json: JSON.stringify({ components }), viewport: "mobile", headline: "Pick", subheadline: "", ...extra }),
  }, e);
  expect(res.status, await res.clone().text()).toBe(200);
  return ((await res.json()) as { preview: { css: string; html: string; events_html?: string } }).preview;
}

// MAJOR 3: walk-fit's "Over 151,000 5-star ratings" Text with Soft pill (section 132, q_mxes5o8p_ktun).
const pill = {
  type: "TextBlock", question_id: "q_mxes5o8p_ktun",
  props: { role: "body", text: "Over 151,000 5-star ratings", dyn: { text_look: { background: "soft_box_theme_colour", box_shape: "pill" } } },
};
const plainText = { type: "TextBlock", question_id: "q_plain", props: { role: "body", text: "Hello" } };

describe("MAJOR 3: the Studio canvas and preview define the visitor's --lg-dyn-role-* colours", () => {
  it("a soft box part gets the 14 role variables of the theme it is drawn in", async () => {
    const roles = resolveTokens(getFunnelDesign(null)).roles;
    const shown = await preview([pill]);
    expect(shown.html).toContain("var(--lg-dyn-role-brand_primary,transparent)");
    expect(shown.css).toContain(`--lg-dyn-role-brand_primary:${roles.brand_primary}`);
    expect(shown.css).toContain(`--lg-dyn-role-card_background:${roles.card_background}`);
    // The runtime drawer document carries the same sheet.
    const runtime = await preview([pill], stubEnv(), { runtime: true });
    expect(runtime.events_html).toContain(`--lg-dyn-role-brand_primary:${roles.brand_primary}`);
  });
  it("a unit with no dynamic setting keeps its stylesheet without the role block", async () => {
    expect((await preview([plainText])).css).not.toContain("--lg-dyn-role-");
  });
});

describe("MAJOR 5 / 3: opened from the Sections list, the preview starts at the section's only funnel theme", () => {
  const SECTION = id("lgs");
  const QUOTE = id("lgq");
  let db: SqliteDb;
  let e: Env;
  beforeEach(() => {
    if (!hasSqlite) return;
    db = createDb();
    const store = new Map<string, string>();
    const kv = {
      async get(key: string, type?: string) { const v = store.get(key) ?? null; return v !== null && type === "json" ? JSON.parse(v) : v; },
      async put(key: string, value: string) { store.set(key, value); },
      async delete(key: string) { store.delete(key); },
      async list() { return { keys: [...store.keys()].map(name => ({ name })), list_complete: true, cacheStatus: null }; },
    } as unknown as KVNamespace;
    e = { ...env(db), CACHE: kv };
    db.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json, status)
      VALUES (1, ?, 'Walk', 'quote_funnel', '[]', 'active')`).run(QUOTE);
    db.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json)
      VALUES (1, ?, 'Walk-fit 08', 'quote_funnel', 'health', 'Plan', ?)`).run(SECTION, JSON.stringify({ components: [pill] }));
  });
  afterEach(() => { if (hasSqlite) db.close(); });

  async function call(path: string, method = "GET", body?: unknown) {
    const res = await admin.request(path, {
      method, headers: { "content-type": "application/json" }, ...(body !== undefined && { body: JSON.stringify(body) }),
    }, e);
    expect(res.status, path + ": " + (await res.clone().text()).slice(0, 300)).toBeLessThan(300);
    return res;
  }

  run("the start theme comes from the section's only quote; its preview pill takes that theme's colours", async () => {
    const walkFit = { name: "Walk fit", roles: { brand_primary: "#C0392B", accent: "#369FFF", page_bg: "#1A1F36", card: "#2A2F45",
      text: "#FFFFFF", success: "#2BAE8E", error: "#B23A2C" },
    typography: { headline_font: "Poppins", body_font: "Poppins", base_px: 16 },
    controls: { field_height: "medium", button_size: "m", corners: "rounded" } };
    const themeId = ((await (await call(`${API}/themes`, "POST", walkFit)).json()) as { item: { id: string } }).item.id;
    db.prepare(`INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status, frame_config_json, theme_json)
      VALUES (1, ?, 1, 'F1', 'active', ?, ?)`).run(id("lgf"), JSON.stringify({ version: 1, template: "centered" }), JSON.stringify({ theme_id: themeId }));
    db.prepare(`INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id, variant_label, traffic_allocation_bp)
      VALUES (1, ?, 1, 'A', 10000)`).run(id("lgn"));
    db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position) VALUES (1, 1, 0)").run();
    const before = JSON.stringify(db.prepare("SELECT * FROM leadgen_sections").all());
    const html = await (await call(`/admin/leadgen/sections/${SECTION}/edit?inspector=2`)).text();
    const document = miniDocument(html);
    const start = document.querySelector("script[data-preview-theme-start]")?.textContent ?? "";
    expect(start).toContain(JSON.stringify(themeId));
    // The inspector's own quote context stays that of the link that opened it (none).
    expect(html).not.toContain('"quoteId":1');
    const css = (await preview([pill], e, { theme_id: themeId })).css;
    const roles = resolveTokens(getFunnelDesign(null), { theme_id: themeId }, null,
      (await (await call(`${API}/themes/${themeId}`)).json() as { item: Parameters<typeof resolveTokens>[3] }).item).roles;
    expect(css).toContain(`--lg-dyn-role-brand_primary:${roles.brand_primary}`);
    expect(css).toContain(`--lg-dyn-role-card_background:${roles.card_background}`);
    expect(JSON.stringify(db.prepare("SELECT * FROM leadgen_sections").all())).toBe(before);
  });
});

// MAJOR 6: Multi-select Look "2 per row" / "3 per row" = Icon cards with design_overrides.columns.
type Row = Partial<Omit<StudioSectionView, "content" | "address_validation_enabled">> & { id: number; public_id: string; content_json: string };
const [row] = JSON.parse(readFileSync(new URL("./fixtures/r5a2-walk-multi.json", import.meta.url), "utf8")) as Row[];
const content = (): LeadgenSectionContent => JSON.parse(row!.content_json);
const stored = (): LeadgenComponentNode => content().components.find(node => node.internal_field === "stressSymptoms")!;
type Target = { option: string; type: string; look?: string; columns?: number };

function openStudio() {
  const view: StudioSectionView = {
    public_id: row!.public_id, section_name: row!.section_name ?? "Walk", status: row!.status ?? "active",
    activity: row!.activity ?? "Walk", vertical: row!.vertical ?? "Walk", headline_text: row!.headline_text ?? "",
    subheadline_text: row!.subheadline_text ?? null, continue_mode: row!.continue_mode ?? "button",
    address_validation_enabled: false, content: content(),
  };
  const html = renderSectionStudio(view, {
    status: "ok", publishable: true, required_fields_total: 1, required_mapped_total: 1, required_missing_total: 0,
  }, "", false, 0, false, [], { live: true, sectionPublicId: row!.public_id, quoteId: null });
  const document = miniDocument('<html><body>' + html + '<script id="lg-section-data" type="application/json">' +
    JSON.stringify(view).replace(/</g, "\\u003c") + "</script></body></html>");
  const firstPaint = SECTION_STUDIO_SCRIPT.indexOf("  // --- first paint");
  const window = { location: { search: "?inspector=2" }, addEventListener() {} } as {
    location: { search: string }; addEventListener(): void;
    __LG_INSPECTOR__?: { studio: { swapType(node: LeadgenComponentNode, target: Target): boolean } };
  };
  const island = runInNewContext(SECTION_STUDIO_SCRIPT.slice(0, firstPaint) + `
    return { select: selectComponent, selected: selectedNode };
  }());`, {
    document, window, URLSearchParams, setTimeout: vi.fn(), clearTimeout: vi.fn(), fetch: vi.fn(() => new Promise(() => {})),
  }) as { select(id: string): void; selected(): LeadgenComponentNode };
  island.select(stored().question_id!);
  return { island, swap: (target: Target) => window.__LG_INSPECTOR__!.studio.swapType(island.selected(), target) };
}

describe("MAJOR 6: Multi-select per-row looks", () => {
  // Slice P02 makes Buttons a working multi-select look (no "Not available yet" anywhere, integration brief 5).
  it("draws 2 per row, 3 per row and Buttons enabled", () => {
    const document = miniDocument(engine.renderInspectorV2({ sectionPublicId: null, quoteId: null, live: true }, { entries: ["part-multi-select"] }));
    const look = document.querySelector('[data-insp-control="part-multi-select/style/look"]')!;
    const buttons = look.querySelectorAll("[data-insp-option]");
    expect(buttons.filter(b => b.hasAttribute("disabled")).map(b => b.getAttribute("data-insp-option"))).toEqual([]);
    expect(buttons.filter(b => !b.hasAttribute("disabled")).map(b => b.getAttribute("data-insp-option")))
      .toEqual(expect.arrayContaining(["2 per row", "3 per row", "Icon cards", "Buttons"]));
  });

  it("reads a stored column count back as its per-row look", () => {
    const node = { ...stored(), design_overrides: { ...stored().design_overrides, columns: 3 } } as LeadgenComponentNode;
    const document = miniDocument(engine.renderInspectorV2({ sectionPublicId: null, quoteId: null, live: true }, { entries: ["part-multi-select"] }));
    const inspector = runInNewContext(engine.inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", { document, window: { addEventListener() {} } }) as {
      select(node: LeadgenComponentNode): void;
    };
    inspector.select(node);
    const look = document.querySelector('[data-insp-control="part-multi-select/style/look"]')!;
    expect(look.querySelectorAll('[aria-pressed="true"]').map(b => b.getAttribute("data-insp-option"))).toEqual(["3 per row"]);
  });

  it("picking 2 per row writes only design_overrides.columns; re-picking writes nothing; from a list look it becomes Icon cards", () => {
    const { island, swap } = openStudio();
    const original = JSON.stringify(island.selected());
    const base = JSON.parse(original) as LeadgenComponentNode;
    expect(swap({ option: "2 per row", type: "MultiChoiceCardGroup", columns: 2 })).toBe(true);
    const two = island.selected();
    expect(two).toEqual({ ...base, design_overrides: { ...base.design_overrides, columns: 2 } });
    expect(validateSectionContent({ components: [two] }).errors).toEqual([]);
    const now = JSON.stringify(two);
    expect(swap({ option: "2 per row", type: "MultiChoiceCardGroup", columns: 2 })).toBe(false);
    expect(JSON.stringify(island.selected())).toBe(now);
    expect(swap({ option: "3 per row", type: "MultiChoiceCardGroup", columns: 3 })).toBe(true);
    expect(island.selected()).toEqual({ ...base, design_overrides: { ...base.design_overrides, columns: 3 } });
    // From a list look, a per-row look is Icon cards again: the look goes, the column count is written.
    expect(swap({ option: "Pills", type: "MultiChoiceCardGroup", look: "pills" })).toBe(true);
    expect(swap({ option: "2 per row", type: "MultiChoiceCardGroup", columns: 2 })).toBe(true);
    expect(island.selected()).toEqual({ ...base, design_overrides: { ...base.design_overrides, columns: 2 } });
  }, 60_000);
});

describe("MINOR 2: Trust badges look Pills -> Side by side leaves no empty trust_look", () => {
  it("removes the emptied trust_look (and the dyn it leaves empty) from the saved record", () => {
    const node = {
      type: "TrustBar", question_id: "q_badges",
      props: { items: [{ icon: "🎁", text: "Limited-time offer" }], dyn: { trust_look: { badges_look: "pills" } } },
    } as unknown as LeadgenComponentNode;
    const document = miniDocument(engine.renderInspectorV2({ sectionPublicId: null, quoteId: null, live: true }, { entries: ["part-trust"] }));
    const inspector = runInNewContext(engine.inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", { document, window: { addEventListener() {} } }) as {
      select(node: LeadgenComponentNode): void;
      collect(node: LeadgenComponentNode): { changed: boolean; record: LeadgenComponentNode };
    };
    inspector.select(node);
    const looks = document.querySelector('[data-insp-control="part-trust/style/badges-look"]')!;
    looks.querySelectorAll("[data-insp-option]").find(b => b.getAttribute("data-insp-option") === "Side by side")!.click();
    const saved = inspector.collect(node);
    expect(saved.changed).toBe(true);
    expect(JSON.stringify(saved.record)).not.toContain("trust_look");
    expect((saved.record.props as Record<string, unknown>).dyn).toBeUndefined();
    expect(validateSectionContent({ components: [saved.record] }).errors).toEqual([]);
  });
});

describe("MINOR 3: Text Background help", () => {
  it("says the soft box is a Brand tint, and the Background group hides the catalogue note and the pending Box shape row", () => {
    const studio = renderSectionStudio({
      public_id: null, section_name: "T", status: "draft", activity: "a", vertical: "v", headline_text: "", subheadline_text: null,
      continue_mode: "button", address_validation_enabled: false, content: { components: [] },
      // X5: the Text Background group is the full editor's (?inspector=2); the flag-off Studio keeps its bytes.
    }, { status: "ok", publishable: true, required_fields_total: 0, required_mapped_total: 0, required_missing_total: 0 }, "", false, 0, false,
    [], { live: false, sectionPublicId: null, quoteId: null });
    expect(studio).toContain("Uses the Brand colour as a light tint over the card colour.");
    expect(studio).not.toContain("Uses the Card part\u2019s colour as a light tint (Brand outside a card).");
    expect(SECTION_STUDIO_SCRIPT).toContain("function hidePendingBoxShape(root)");
    expect(SECTION_STUDIO_SCRIPT).toContain("function hideCatalogueBoxNote(root)");
  });
});
