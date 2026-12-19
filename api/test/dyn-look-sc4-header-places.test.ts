import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mintPublicId } from "../src/leadgen/ids";
import type { LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import * as frame from "../src/public/leadgen/designs/frame";
import * as headerArea from "../src/public/leadgen/dynamic/header-area/render";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { parseHtml } from "./helpers/mini-dom";
import { addSite, call, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const site = "header-preview";
const funnel = mintPublicId("funnel", 1);
const variant = mintPublicId("funnel_variant", 1);
const screen = "lgs_screen";
const popup = "lgs_popup";
const header = { section: "lgs_header", slots: ["right", "left", "centre"] };
const parts = [
  { type: "ContinueButton", question_id: "info", props: { label: "Details", dyn: { button_action: { do: "popup_open", popup } } } },
  { type: "ImageBlock", question_id: "logo", props: { source: "auto_logo" }, look: { picture: { "box.corners.all": 12 } } },
  { type: "InPageProgress", props: { look: "bar", current_step_from: "screens" } },
];
let db: SqliteDb;

beforeEach(() => {
  db = createDb();
  addSite(db, site, "Example", "home");
  db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES (?, ?, 'active')").run(site, site + ".example");
  db.prepare("INSERT INTO site_settings (site_id, key, value) VALUES (?, 'site_name', 'Example site')").run(site);
  db.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json, status)
    VALUES (1, ?, 'Test', 'quote_funnel', '[]', 'active')`).run(mintPublicId("quote", 1));
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES (?, 1, 1)").run(site);
  db.prepare(`INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status, frame_config_json)
    VALUES (1, ?, 1, 'Test', 'active', '{"version":1,"template":"centered","progress":{"style":"numbered"}}')`).run(funnel);
  db.prepare("INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id) VALUES (1, ?, 1)").run(variant);
  const insert = db.prepare(`INSERT INTO leadgen_sections
    (public_id, section_name, activity, vertical, headline_text, content_json, display_mode, status)
    VALUES (?, 'Test', 'quote_funnel', 'home', 'Test', ?, ?, 'active')`);
  const id = insert.run(screen, '{"components":[]}', null).lastInsertRowid;
  db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position) VALUES (1, ?, 0)").run(id);
  insert.run(header.section, JSON.stringify({ components: parts }), "header");
  insert.run(popup, '{"components":[]}', "popup");
});

afterEach(() => {
  vi.restoreAllMocks();
  db.close();
});

function save(area: string, value: unknown) {
  db.prepare(`INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (1, ?, ?)
    ON CONFLICT (quote_id, area) DO UPDATE SET json = excluded.json`).run(area, JSON.stringify(value));
}

async function visitor() {
  const response = await leadgenPublicRouter.request("https://" + site + ".example/lg", { headers: { Cookie: "ko_sid=test" } },
    { ...env(db), CACHE: makeKvStub().kv, EDGE_INNER: "1" });
  expect(response.status).toBe(200);
  const html = await response.text();
  const doc = parseHtml(html);
  const config: LeadgenPublicConfig = JSON.parse(doc.querySelector("#lg-config")!.textContent);
  return { html, css: doc.querySelector("#lg-dyn-theme")?.textContent ?? "", config };
}

async function variantPreview() {
  const response = await call(db, "POST", "/api/admin/leadgen/variants/" + variant + "/preview",
    { site_id: site, mode: "frame", play_header: true });
  expect(response.status).toBe(200);
  return { ...response.json.preview as { html: string; css: string }, config: response.json.config as LeadgenPublicConfig,
    play: response.json.play_header, dynamic: response.json.dyn_engine };
}

async function sectionPreview(draft: Record<string, unknown> = {}) {
  const response = await call(db, "POST", "/api/admin/leadgen/sections/preview", {
    frame_context: { site_id: site, funnel_public_id: funnel, variant_public_id: variant },
    viewport: "mobile", match_live: true, section_public_id: screen, content_json: { components: [] }, ...draft,
  });
  expect(response.status).toBe(200);
  return response.json.preview as { html: string; css: string };
}

const writers = { "serve.ts": visitor, "quotes-handlers.ts": variantPreview, "sections-handlers.ts": sectionPreview };

it("passes the same rendered parts through the slot helper to all three frame writers", async () => {
  await markNewerEngine(db);
  save("header", header);
  const render = vi.spyOn(frame, "renderQuoteFrame");
  const distribute = vi.spyOn(headerArea, "renderHeaderSlots");
  let visitorSlots: frame.RenderQuoteFrameInput["headerSlots"];
  for (const [name, write] of Object.entries(writers)) {
    render.mockClear();
    distribute.mockClear();
    const { html, css } = await write();
    expect(distribute, name).toHaveBeenCalledExactlyOnceWith(expect.any(Array), header.slots);
    expect(render, name).toHaveBeenCalledTimes(1);
    const input = render.mock.calls[0]![0];
    expect(input.headerSlots, name).toStrictEqual(distribute.mock.results[0]!.value);
    visitorSlots ??= input.headerSlots;
    expect(input.headerSlots, name).toStrictEqual(visitorSlots);
    expect(input.sectionCount, name).toBe(1);
    const row = parseHtml(html).querySelector(".lg-frame-header")!;
    expect(row.querySelectorAll("[data-lg-header-slot]"), name).toHaveLength(3);
    const logo = row.querySelector('[data-lg-header-slot="left"] [data-question-id="logo"]')!;
    expect(logo.textContent, name).toBe("Example site");
    expect(css, name).toContain(logo.getAttribute("data-lg-look"));
    expect(row.querySelector('[data-lg-header-slot="centre"] [data-lg-dyn="InPageProgress"]')?.getAttribute("data-lg-dyn-id"), name).toBe("p2");
    expect(row.querySelector('[data-lg-header-slot="right"] button')?.textContent, name).toBe("Details");
  }
  const preview = await variantPreview();
  expect(preview.play).toBeDefined();
  expect(preview.config.header).toEqual((await visitor()).config.header);
  expect(preview.config.sections.map(s => s.section_public_id)).toEqual([screen]);
  for (const mode of ["section", "all"]) {
    const { status, json } = await call(db, "POST", "/api/admin/leadgen/variants/" + variant + "/preview", { mode, site_id: site });
    expect(status).toBe(200);
    expect(render.mock.lastCall![0].headerSlots, mode).toStrictEqual(visitorSlots);
    expect(json.preview).toMatchObject({ section_count: 1 });
  }
});

it("leaves all three frames unchanged without an active header and never selects the engine from its parts", async () => {
  const render = vi.spyOn(frame, "renderQuoteFrame");
  for (const [name, write] of Object.entries(writers)) {
    const before = await write();
    expect(render.mock.lastCall![0].headerSlots, name).toBeUndefined();
    save("header", header);
    expect(await write(), name).toEqual(before);
    db.prepare("DELETE FROM leadgen_dyn_quote_settings WHERE area = 'header'").run();
  }
  save("header", header);
  const draft = { section_public_id: header.section, content_json: { components: parts } };
  const classic = await sectionPreview(draft);
  expect(render.mock.lastCall![0].headerSlots).toBeUndefined();
  expect(classic).toEqual(await sectionPreview({ ...draft, engine: "classic" }));
  expect((await variantPreview()).dynamic).toBe(false);
  db.prepare("DELETE FROM leadgen_dyn_quote_settings WHERE area = 'header'").run();
  await markNewerEngine(db);
  for (const [name, write] of Object.entries(writers)) {
    const before = await write();
    save("header", { ...header, section: popup });
    expect(await write(), name).toEqual(before);
    expect(render.mock.lastCall![0].headerSlots, name).toBeUndefined();
    db.prepare("DELETE FROM leadgen_dyn_quote_settings WHERE area = 'header'").run();
  }
  save("header", header);
  db.prepare("UPDATE leadgen_funnels SET frame_config_json = json_set(frame_config_json, '$.header.enabled', json('false'))").run();
  for (const [name, write] of Object.entries(writers)) {
    const { html } = await write();
    expect(render.mock.lastCall![0].headerSlots, name).toBeUndefined();
    expect(parseHtml(html).querySelector("[data-lg-header-slot]"), name).toBeNull();
  }
});

it("places only the selected header's unsaved parts in its row and keeps the pop-up panel separate", async () => {
  await markNewerEngine(db);
  save("header", header);
  const draft = { section_public_id: header.section, content_json: { components: [
    { ...parts[0], props: { label: "Unsaved" } }, ...parts.slice(1),
  ] } };
  // Studio sends the section id even when it omits the display mode.
  for (const display_mode of [undefined, "header"]) {
    const { html } = await sectionPreview({ ...draft, display_mode });
    const doc = parseHtml(html);
    expect(doc.querySelector('[data-lg-header-slot="right"] button')?.textContent).toBe("Unsaved");
    expect(doc.querySelectorAll('[data-question-id="info"]')).toHaveLength(1);
    expect(doc.querySelector("[data-lg-section]")).toBeNull();
  }
  save("popups", { rules: [{ id: "details", popup, trigger: { kind: "manual" }, panel: "text_primary" }] });
  const panel = parseHtml((await sectionPreview({ ...draft, section_public_id: popup, display_mode: "popup" })).html);
  expect(panel.querySelector('[data-lg-header-slot="right"] button')?.textContent).toBe("Details");
  expect(panel.querySelector("[data-lg-section]")?.getAttribute("style")).toContain("--lg-dyn-role-text_primary");
  expect(panel.querySelector("[data-lg-section] button")?.textContent).toBe("Unsaved");
});
