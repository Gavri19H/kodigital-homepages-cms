import { ACTION_OPEN_POPUP } from "../src/public/leadgen/dynamic/shared/actions";
import { VEHICLE_LIVE_KEY, vehicleMakesKey } from "../src/leadgen/vehicles/format";
import { resetVehicleStoreMemo } from "../src/leadgen/vehicles/store";
import { addSite } from "./helpers/x06-a2-sqlite";
import { resolveSiteBranding } from "../src/leadgen/branding";
import { studioOffer } from "../src/public/leadgen/dynamic/l8/resolve";
import { bindChartCanvas } from "../src/public/leadgen/dynamic/r6-p10/canvas";
import { paintLayoutCanvas } from "../src/public/leadgen/dynamic/r6-p07/canvas";
import { rankBarCss, rankBarWidth } from "../src/public/leadgen/dynamic/l3/rank-bar";
import { valueCanvasScript } from "../src/public/leadgen/dynamic/r6-p06/preview-values";
import { buildSync } from "esbuild";
import { Hono } from "hono";
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser, type Frame, type Page } from "playwright";
import type { Env } from "../src/env";
import type { PublicSiteVariables } from "../src/public/middleware";
import type { LeadgenSectionRow } from "../src/admin/leadgen/db-types";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { studioDynClient } from "../src/admin/leadgen/dynamic/studio-slots";
import { STYLE_MATRIX, type StyleRow } from "../src/admin/leadgen/inspector/style-matrix";
import { module as play } from "../src/admin/leadgen/studio/play";
import { previewRequestBody } from "../src/admin/leadgen/studio/preview";
import { STYLE_TARGETS, stylePath } from "../src/public/leadgen/dynamic/exact-style/targets";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { LG_DYN_ENGINE_JS, LG_DYN_ENGINE_FILE } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { LEADGEN_RUNTIME_JS } from "../src/public/leadgen/runtime/engine-bundle.generated";
import { serveFunnelShell } from "../src/public/leadgen/serve";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { openCatalogue } from "./helpers/catalogue-store";
import { bindings, get, type Data } from "./helpers/catalogue-edits";
import { representative, fieldVariants, exitPlan } from "./helpers/style-records";

let db: Awaited<ReturnType<typeof openCatalogue>>;
let browser: Browser, inspector: Page, editor: Page, visitor: Page, canvas: Page;
const scripts = new Map(Object.entries(LG_DYN_PACKS).map(([name, p]) => [p.file, { name, js: p.js }]));
scripts.set(LG_DYN_ENGINE_FILE, { name: "dynamic", js: LG_DYN_ENGINE_JS });
scripts.set("23.js", { name: "23", js: LEADGEN_RUNTIME_JS });
const frame = { version: 1, template: "centered", progress: { style: "icon_on_track", icon: "custom", icon_media_id: "hero.webp" } };
let headerCase = "", offline = false, inTheme = false, currentFrame = "";
const siteId = "surface-test";
const offer = "lgpo_01ARZ3NDEKTSV4RRFFQ69G5FAV";
function frameFor(row: StyleRow) {
  if (headerCase) return { ...frame, progress: headerCase === "dynamic frame" ? { style: "dyn_counter" } : frame.progress, header: { enabled: true, brand_name_mode: "show", row_height_px: 72 } };
  if (row.entry === "part-older") return null;
  if (row.owner === "part") return frame;
  const { role } = row;
  const numbered = ["step", "stepLabel", "selected", "label"].includes(role);
  return {
    ...frame,
    ...(!popup(row) && { section_slot: { continue_placement: "below_unit" } }),
    progress: numbered ? { style: "numbered", show_label: true } : frame.progress,
    header: { enabled: true, ...(role === "brand" && { brand_name: "Sample" }), tagline: "Sample line", secure_badge: { enabled: true, text: "Secure" },
      cta: { enabled: true, label: "Start", href: "/start" } },
    back: { style: "button", position: "in_header" },
    background: { image_media_id: "hero.webp" },
    disclosure: { enabled: true, location: "top_bar", text: "Terms apply", link_label: "More" },
    trust_strip: { enabled: true, source: "manual", logos: [{ media_id: "hero.webp", alt: "Example" }], placement: "between_progress_and_unit", mobile: "scroll" },
    footer: { enabled: true, description: "Terms apply", trust_text: "Sample", show_logo: true,
      links_source: "manual", links: [{ label: "Terms", href: "/terms" }] },
  };
}
let funnel: string, variant: string, id: string, previous: Data, plan: Data;
let activeMode = "";
const popup = (row: StyleRow) => ["part-popup", "part-exit-offer", "theme-popups"].includes(row.entry);
const wordmark = (row: StyleRow) => row.entry === "part-picture" && row.role === "caption";
const progress = { counter: { place: "header", side: "right", format: "number", total: 7, start_offset: 1, hide_on: [] } };
const timer = () => ({ id: "t1", label: "Timer", start: id, seconds: 65 });
function popupSection() {
  const section = db.initial("section", "");
  section.display_mode = "popup";
  section.content_json.components.splice(2, 2, { type: "TextBlock", question_id: "legal", props: { role: "legal", text: "Terms" } });
  return section;
}
async function setup(row: StyleRow) {
  const mode = row.role === "back" ? "back" : popup(row) ? row.role === "price" ? "price" : "popup" :
    row.role === "counter" || headerCase === "quote counter" ? "counter" : row.entry === "part-timer" ? "timer" : "one";
  if (mode === activeMode) return;
  if (activeMode === "counter" || mode === "counter")
    await db.request("PUT", "/dyn/l6/progress?quote=" + db.quote.id, mode === "counter" ? progress : {});
  if (activeMode === "timer" || mode === "timer")
    await db.request("PUT", db.routes["quote-area:variables"]!, { v: 1, calcs: [], timers: mode === "timer" ? [timer()] : [], samples: {} });
  const lead = mode === "price" ? plan : mode === "back" || mode === "popup" ? previous : null;
  await db.request("PUT", "/variants/" + variant, { sections: [...(lead ? [{ section_id: lead.id }] : []), { section_id: db.section.id }] });
  activeMode = mode;
}
const errors: string[] = [];
beforeAll(async () => {
  db = await openCatalogue();
  id = db.section.public_id;
  funnel = db.quote.funnels[0].public_id;
  variant = db.variant.public_id;
  await db.request("PUT", "/variants/" + variant, { sections: [{ section_id: db.section.id }] });
  const snapshot = "2020-01-01";
  const makes = [448, 474, 513].map((make_id, i) => ({ make_id, name: "Sample " + i, slug: "m" + make_id }));
  const files: Data = { [VEHICLE_LIVE_KEY]: { snapshot }, [vehicleMakesKey(snapshot)]: { snapshot, makes } };
  resetVehicleStoreMemo();
  Object.assign(db.environment.MEDIA, { get: async (key: string) =>
    files[key] && !offline ? { text: async () => JSON.stringify(files[key]) } : null });
  for (const make of makes) db.db.prepare("INSERT INTO media(filename,storage_key,mime_type) VALUES (?,?,?)")
    .run("vehicle-logo-" + make.slug + ".png", make.slug + ".png", "image/png");
  addSite(db.db, "wordmark", "Example", "finance");
  addSite(db.db, siteId, "Example", "finance");
  db.db.prepare("INSERT INTO site_settings(site_id,key,value) VALUES (?, 'logo_media_id', 'hero.webp')").run(siteId);
  const product = db.db.prepare("INSERT INTO leadgen_dyn_product_offers(public_id,name,provider) VALUES (?, 'Example', 'stripe')")
    .run(offer).lastInsertRowid;
  const sale = db.db.prepare("INSERT INTO leadgen_dyn_price_lists(public_id,product_offer_id,key,name,kind) VALUES ('lgpr_sale',?, 'sale','Sale','sale')")
    .run(product).lastInsertRowid;
  for (const [index, key] of ["four_week", "guide"].entries()) {
    const item = db.db.prepare("INSERT INTO leadgen_dyn_products(product_offer_id, public_id, key, name, kind, interval_unit, interval_count, regular_cents) VALUES (?,?,?,?,'subscription','week',4,2999)")
      .run(product, "lgpi_" + key, key, "Sample " + index).lastInsertRowid;
    db.db.prepare("INSERT INTO leadgen_dyn_price_list_items(price_list_id,product_id,price_cents) VALUES (?,?,1169)").run(sale, item);
  }
  const create = (name: string, components: unknown[]) => db.request("POST", "/sections", {
    section_name: name, activity: "quote_funnel", vertical: "finance", headline_text: name, content_json: { components },
  });
  previous = await create("First", [{ type: "ContinueButton", question_id: "go" }]);
  plan = await create("Plans", [exitPlan()]);
}, 60000);

// Release detached Play documents and browser listeners between batches.
// A full catalogue pass creates several thousand independent navigations.
let sessions = 0;
async function openPages() {
  await browser?.close();
  browser = await chromium.launch({ args: ["--single-process"] });
  const context = await browser.newContext({ viewport: { width: 1420, height: 920 } });
  await context.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.hostname !== "surface.invalid") return route.abort();
    if (url.pathname === "/lg/attempt") return route.fulfill({ json: { funnel_attempt_id: "sample", ctx: {} } });
    if (url.pathname === "/lg/dyn/l8/offer") return route.fulfill({ json: await studioOffer(db.environment.DB, { offer }, db.quote.id, Date.now()) });
    if (url.pathname === "/api/admin/leadgen/dyn/r6-p10/exact.js") return route.fulfill({ contentType: "text/javascript", body: LG_DYN_PACKS["l6-exact"]!.js });
    if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: "<!doctype html>" });
    if (url.pathname.startsWith("/lg/runtime/")) {
      const source = scripts.get(url.pathname.split("/").at(-1)!);
      if (source) return route.fulfill({ contentType: "text/javascript", body: source.js });
    }
    if (req.resourceType() === "image") return route.fulfill({ contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="400"><rect width="800" height="400"/></svg>' });
    if (!url.pathname.startsWith("/api/admin/leadgen/")) return route.abort();
    try {
      const path = url.pathname.slice("/api/admin/leadgen".length) + url.search;
      return route.fulfill({ json: await db.request(req.method(), path, req.postDataJSON() ?? undefined) });
    } catch (err) {
      errors.push(String(err));
      return route.fulfill({ status: 400, json: {} });
    }
  });
  inspector = await context.newPage();
  await inspector.setContent(renderInspectorV2({ live: false, quoteId: null, sectionPublicId: null }, { entries: Object.keys(STYLE_TARGETS) }));
  await inspector.addScriptTag({ content: "var CHOICE_EMOJI_PALETTE=[];" + studioDynClient(true)!.script });
  await inspector.addScriptTag({ content: inspectorClientScript() });
  visitor = await context.newPage();
  await visitor.addInitScript(() => (globalThis as Data).sessionStorage.clear());
  canvas = await context.newPage();
  await canvas.goto("https://surface.invalid/");
  editor = await context.newPage();
  await editor.goto("https://surface.invalid/");
  await editor.setContent('<!doctype html><div data-studio-module="play">' +
    play.html({ sectionPublicId: id, quoteId: null, live: false }) + '</div><div data-studio-module="preview">' +
    '<input data-preview-site value="surface-test"><select data-preview-in><option selected>' + funnel + '</option></select><button data-preview-device="mobile" aria-pressed="true"></button></div>' +
    '<div class="studio-cell-canvas" style="width:1300px;height:800px"></div>');
  await editor.evaluate(() => {
    const w = globalThis as Data;
    w.__LG_INSPECTOR__ = {
      on() {},
      module: (key: string, impl: Data) => impl.mount(w.document.querySelector('[data-studio-module="' + key + '"]'), {
        state: () => w.draft, draftSection: () => structuredClone(w.draft), on() {},
      }),
    };
  });
  await editor.addScriptTag({ content: play.script });
}
afterAll(async () => { await browser?.close(); db?.close(); });

// Change the actual input, then leave the selection. populate flushes the
// inspector's pending paths into the original record through applyEdits.
async function apply(row: StyleRow, record: Data, values: Data, enabled = true) {
  if (sessions++ % 75 === 0) await openPages();
  const { entry, role, owner } = row;
  const controls: Data = {}, providers: Data = {};
  for (const key of Object.keys(values)) {
    const cell = row.cells[key]!;
    if (!("after" in cell) || cell.after === "HOLE") throw Error("Missing control " + key);
    if (cell.after.id !== cell.after.bindingId) controls[key] = cell.after.id;
  }
  if (owner === "theme") providers.frame = frame;
  if (owner === "section") for (const key of ["quote-area:flow", "quote-area:popup-rule", "quote-area:popups", "quote-area:progress"] as const) {
    providers[key] = db.initial(key, "");
  }
  const draft = await inspector.evaluate(({ entry, role, owner, record, values, controls, providers, id }) => {
    const w = globalThis as Data, api = w.__LG_INSPECTOR__;
    api.studio = owner === "section" ? { state: () => ({ public_id: id }), selected: () => null } : undefined;
    for (const [key, value] of Object.entries(providers)) api.records(key, { read: () => value });
    api.populate(entry, record, { owner });
    const opened = api.collect(record);
    if (opened.changed || JSON.stringify(opened.record) !== JSON.stringify(record)) throw Error("Dirty on open");
    const panel = w.document.querySelector('[data-insp-entry="' + entry + '"]');
    const picker = panel.querySelector('[data-insp-widget-slot="exact-style"]');
    function pick(host: any, label: string) { return host.querySelector('[aria-label="' + label + '"]'); }
    function set(el: any, value: unknown) {
      if (!el || el.disabled) throw Error("Missing input for " + value);
      el.value = String(value);
      if (el.value !== String(value)) throw Error("Rejected " + value);
      el.dispatchEvent(new w.Event("change", { bubbles: true }));
    }
    function show(field: any) {
      const tab = field.closest("[data-insp-tab]")?.getAttribute("data-insp-tab");
      if (tab) panel.querySelector('[data-insp-tab-btn="' + tab + '"]')?.click();
      for (let el = field; el && el !== panel; el = el.parentNode) if (el.tagName === "DETAILS") el.open = true;
    }
    show(picker);
    set(pick(picker, "Element"), role);
    for (const [key, v] of Object.entries(values)) {
      const base = key.replace(/Desktop$/, ""), menu = pick(picker, "Property");
      const listed = [...menu.options].some(o => o.value === base);
      const host = listed ? picker : panel.querySelector('[data-insp-control="' + controls[key] + '"]');
      if (!host) throw Error("Missing " + key);
      show(host);
      const custom = host.querySelector("[data-exact-custom]");
      if (listed) set(menu, base);
      else if (base === "align") {
        (host.querySelector('[data-exact-choice="' + v + '"]') ?? host.querySelector('[data-insp-option="Right"]')).click();
        continue;
      } else if (custom) {
        if (custom.getAttribute("aria-expanded") !== "true") custom.click();
      } else if (host.getAttribute("data-insp-type") === "color") {
        const own = host.querySelector("[data-insp-own]");
        own.open = true;
        set(own.querySelector("[data-insp-hex]"), (v as Data).hex);
        set(pick(own, "Colour opacity"), (v as Data).alpha);
        continue;
      }
      const desktop = [...host.querySelectorAll("[data-exact-property] button")].find(el => el.textContent === "Desktop");
      if (desktop && (desktop.getAttribute("aria-pressed") === "true") !== key.endsWith("Desktop")) desktop.click();
      const input = custom && host.querySelector('[data-inline-key="' + key + '"]');
      const group = input?.closest("[data-exact-property]") ?? host.querySelector("[data-exact-property]") ?? host;
      if (typeof v === "object") {
        const data = v as Data;
        if ("x" in data) { set(pick(group, "Horizontal"), data.x); set(pick(group, "Vertical"), data.y); }
        if ("blur" in data) { set(pick(group, "Blur"), data.blur); set(pick(group, "Spread"), data.spread); set(pick(group, "Shadow"), "inner"); }
        if ("hex" in data) {
          if (pick(group, "Border colour")?.tagName === "SELECT") {
            set(pick(group, "Border colour"), "own");
            set(pick(group, "Custom colour"), data.hex);
            set(host.querySelector('[data-inline-key="alpha"]'), data.alpha);
          } else {
            set(pick(group, "Hex colour"), data.hex);
            set(pick(group, "Colour opacity"), data.alpha);
          }
        }
      } else if (typeof v === "number") {
        if (input && base === "lineHeight") set(input.closest(".lg-exact-length").querySelector("select"), "px");
        set(input || group.querySelector("input"), v);
      } else if (typeof v === "string" && /(?:px|%)$/.test(v)) {
        const length = input?.closest(".lg-exact-length") ?? group;
        set(length.querySelector("select"), v.endsWith("%") ? "%" : "px");
        set(length.querySelector("input"), parseFloat(v));
      } else set(input || group.querySelector("select"), v);
    }
    if (!api.collect(record).changed) throw Error("No edits collected");
    api.populate("part-text", { type: "TextBlock", props: { text: "Next" } }, { owner: "part" });
    return record;
  }, { entry, role, owner, record, values, controls, providers, id });
  const layout = frameFor(row);
  if (JSON.stringify(layout) !== currentFrame) {
    if (!layout) db.db.prepare("UPDATE leadgen_funnels SET frame_config_json=NULL WHERE public_id=?").run(funnel);
    else await db.request("PUT", db.routes.frame!, { frame_config_json: layout });
    currentFrame = JSON.stringify(layout);
  }
  if (record.type === "Checkout") db.db.prepare("UPDATE leadgen_dyn_products SET addon=? WHERE public_id IN ('lgpi_four_week','lgpi_guide')").run(entry === "part-addon-offer" ? 1 : 0);
  if (entry === "part-car" || offline) {
    resetVehicleStoreMemo();
    offline = entry === "part-car" && role === "next";
  }
  const path = stylePath(entry);
  if (owner === "part") await db.request("PATCH", db.routes.section!, { design_overrides: {}, display_mode: "screen", continue_mode: entry === "part-car" && role === "next" ? "auto_advance" : "button" });
  if (owner === "theme") await db.save("section", popup(row) ? popupSection() : db.initial("section", ""), "");
  const saved = await db.save(owner, draft, path);
  if (owner === "theme") await db.save("funnel-theme", { theme_id: saved.id }, "");
  else if (inTheme) await db.save("funnel-theme", {}, "");
  inTheme = owner === "theme";
  if (enabled && entry === "part-button" && role === "disabled" || entry === "part-plan-stages" && role === "next") {
    const section = db.initial("section", "");
    section.content_json.components = entry === "part-button" ? [
      { type: "TwoButtonYesNo", question_id: "accept", internal_field: "accept", props: { label: "Accept", dyn: { tick_box: { must_tick: true } } } }, saved,
    ] : [saved, { type: "ContinueButton", question_id: "next" }];
    await db.save("section", section, "");
  }
  await setup(row);
  const group = get(saved, [path, entry, role].join("."));
  for (const [key, value] of Object.entries(values)) {
    const cell = row.cells[key]!;
    const native = "after" in cell && cell.after !== "HOLE" && cell.after.native;
    if (native && "after" in cell && cell.after !== "HOLE") expect(get(saved, cell.after.path), key).toEqual(value);
    else if (entry === "part-number" && role === "unit" && key === "size" && value === 32) {
      expect(group?.size ?? saved.props.dyn.field_appearance?.switch_size).toBe(32);
    } else expect(group?.[key], key).toEqual(value);
  }
  return saved;
}

async function paintCanvas(row: StyleRow, model: Data, preview: Data, viewport: string) {
  const chart = ["Visual", "Rating", "InPageProgress"].includes(model.content.components[0].type);
  const compare = row.entry === "part-beforeafter";
  const html = '<!doctype html><html><head><style>body{margin:0;overflow-wrap:anywhere}</style><style>' + preview.css +
    '</style></head><body><div id="lg-studio-canvas-render">' + preview.html + '</div></body></html>';
  if (chart || compare) await canvas.goto("https://surface.invalid/");
  await canvas.evaluate(({ model, html, viewport, paint, bar, css }) => {
    const w = globalThis as Data, doc = w.document;
    w.__LG_INSPECTOR__ = { studio: { state: () => model, draftSection: () => model } };
    const frame = doc.createElement("iframe");
    frame.id = "lg-studio-canvas-frame";
    frame.setAttribute("sandbox", "allow-same-origin");
    frame.setAttribute("data-canvas-frame-viewport", viewport);
    frame.style.cssText = "position:fixed;inset:0;width:100%;height:100%;border:0";
    return new Promise<void>(resolve => {
      frame.onload = () => {
        if (paint && !frame.contentDocument.querySelector("[data-studio-layout-cover],[data-lg-slide-track],[data-lg-rank]")) w.eval("(" + paint + ")")(frame.contentDocument, model.content.components, {}, w.eval("(" + bar + ")"), css);
        resolve();
      };
      frame.srcdoc = html;
      doc.body.replaceChildren(frame);
    });
  }, { model, html, viewport, paint: row.family === "dynamic-charts" || row.family === "screen-theme" ? paintLayoutCanvas.toString() : "",
    bar: rankBarWidth.toString(), css: rankBarCss });
  if (row.role === "more") {
    await canvas.evaluate(html => {
      const w = globalThis as Data, host = w.document.createElement("div");
      host.innerHTML = html;
      w.document.body.append(host);
      w.__LG_INSPECTOR__.module = (_: string, impl: Data) => impl.mount(host, { ...w.__LG_INSPECTOR__.studio, on() {} });
    }, play.html({ sectionPublicId: id, quoteId: null, live: false }));
    await canvas.addScriptTag({ content: play.script });
  }
  if (chart || compare) {
    await canvas.addScriptTag({ content: chart ? bindChartCanvas : "var inspector = window.__LG_INSPECTOR__;" + valueCanvasScript });
    await canvas.mainFrame().childFrames()[0]!.waitForSelector(chart ? model.content.components[0].type === "Rating" ? "#lg-p10-live-canvas" : "[data-p10-painted]" : "[data-p06-compare-preview]",
      { state: "attached", timeout: 8000 });
  }
}

// Mount the real payment controls at the offline provider boundary. No
// remote SDK or payment is involved in displaying these transient states.
const payment = buildSync({ stdin: { resolveDir: process.cwd(), contents: `
  import { createPayUI } from "./src/public/leadgen/dynamic/l10/client/ui";
  import { methodChoice } from "./src/public/leadgen/dynamic/l10/client/choice";
  window.drawPayment = (role, look) => {
    const slot = document.querySelector("[data-l9-pay]");
    if (!slot) return;
    const ui = methodChoice(createPayUI(slot, key => key, look), key => key);
    slot.querySelector('input[value="card"]').click();
    if (role === "status") ui.status("Processing");
    if (role === "total") ui.showTotal("Total");
    if (role === "error" || role === "retry") ui.showError("Try again", () => {});
  };
` }, bundle: true, write: false }).outputFiles[0]!.text + "; window.drawPayment";

async function surfaces(row: StyleRow, saved: Data, width: number) {
  errors.length = 0;
  const viewport = width === 390 ? "mobile" : "desktop";
  const stored = db.db.prepare("SELECT * FROM leadgen_sections WHERE public_id=?").get(id) as LeadgenSectionRow;
  const model = {
    public_id: id, content: JSON.parse(stored.content_json), headline_text: stored.headline_text,
    subheadline_text: stored.subheadline_text, design_overrides: JSON.parse(stored.design_overrides_json ?? "{}"),
    continue_mode: stored.continue_mode, display_mode: stored.display_mode, dyn: JSON.parse(stored.dyn_json ?? "{}"),
  };
  const resolved = makeResolved([{ public_id: id, content_version: 1 }]);
  resolved.funnel.public_id = funnel;
  resolved.variant.public_id = variant;
  resolved.quote.public_id = db.quote.public_id;
  resolved.funnel.frame_config_json = frameFor(row) ? currentFrame : null;
  const site = wordmark(row) ? "wordmark" : siteId;
  resolved.site_branding = await resolveSiteBranding(db.environment.DB, site);
  if (row.owner === "theme") resolved.funnel.theme_json = JSON.stringify({ theme_id: saved.id });
  resolved.sections[0]!.section = stored;
  if (row.role === "back" || popup(row)) {
    const before = activeMode === "price" ? plan : previous;
    const first = db.db.prepare("SELECT * FROM leadgen_sections WHERE id=?").get(before.id) as LeadgenSectionRow;
    resolved.sections[0]!.position = 1;
    resolved.sections.unshift({ section: first, position: 0 });
  }
  if (activeMode === "counter") resolved.dyn = { quote: { progress } };
  if (activeMode === "timer") resolved.dyn = { quote: { variables: { timers: [timer()] } } };
  const app = new Hono<{ Bindings: Env; Variables: PublicSiteVariables }>();
  app.get("/lg", c => {
    c.set("siteContext", { siteId: "site-1", site_id: "site-1", hostname: "surface.invalid",
      status: "active", vertical_slug: "health", content_version: 1, settings_version: 1 });
    return serveFunnelShell(c, null, { resolved, shell: { answerMapVersions: {}, themeRecord: row.owner === "theme" ? saved as any : null, clickEvents: false } });
  });
  const response = await app.request("/lg", {}, db.environment);
  expect(response.status).toBe(200);
  const url = "https://surface.invalid/lg";
  const body = await response.text();
  await visitor.route(url, route => route.fulfill({ contentType: "text/html", body }), { times: 1 });
  const first = model.content.components[0];
  const answer = first.type === "TwoButtonYesNo" ? true : first.choices?.[0]?.value;
  const sim = row.role === "picked" ? { state: "selected", answers: { [first.internal_field]: first.type === "MultiChoiceCardGroup" ? [answer] : answer } } :
    undefined;
  const { preview } = await db.request("POST", "/sections/preview", {
    ...previewRequestBody({ content: model.content, designOverrides: model.design_overrides, viewport,
      funnelPublicId: funnel, variantPublicId: variant, siteId: site }),
    display_mode: model.display_mode, section_public_id: id, headline: model.headline_text, subheadline: model.subheadline_text,
    continue_mode: model.continue_mode, design_overrides: model.design_overrides, studio_canvas: true, sim,
  });
  if (["Visual", "Rating"].includes(first.type)) {
    await Promise.all([visitor, editor, canvas].map(page => page.emulateMedia({ reducedMotion: "reduce" })));
  }
  await Promise.all([canvas, visitor].map(p => p.setViewportSize({ width, height: 800 })));
  if (row.role === "marker" && row.owner === "section") {
    // Play must use the current draft even if the persisted screen is still plain.
    await db.request("PATCH", db.routes.section!, { design_overrides: {} });
  }
  await Promise.all([
    visitor.goto(url),
    paintCanvas(row, model, preview, viewport),
    editor.evaluate(({ model, viewport, site, start }) => {
      const w = globalThis as Data;
      w.draft = model;
      w.document.querySelector("[data-preview-site]").value = site;
      w.document.querySelector("[data-preview-device]").setAttribute("data-preview-device", viewport);
      w.document.querySelector(start ? "[data-play-start]" : "[data-play-screen]").click();
    }, { model, viewport, site, start: row.role === "back" || activeMode === "price" }),
  ]);
  await editor.waitForFunction(() => (globalThis as Data).document.querySelector("[data-play-status]").textContent !== "Loading Play…",
    undefined, { timeout: 10000 });
  if (row.role === "marker" && row.owner === "section") {
    await db.request("PATCH", db.routes.section!, { design_overrides: model.design_overrides });
  }
  expect(errors).toEqual([]);
  expect(await editor.locator("[data-play-status]").textContent()).toBe("Playing");
  const played = editor.mainFrame().childFrames().find(f => f.childFrames().length)!.childFrames()[0]!;
  // Some packs replace their own host contents at boot. Read script tags
  // from the delivered response before hydration can remove them.
  const files = await visitor.evaluate(body => [...new (globalThis as Data).DOMParser().parseFromString(body, "text/html").scripts]
    .filter(s => s.src.includes("/lg/runtime/")).map(s => s.src.split("/").at(-1) as string), body);
  const live = files.map(file => scripts.get(file)!.name).sort();
  const loaded = await played.evaluate(() => [...(globalThis as Data).document.scripts].flatMap(s =>
    s.hasAttribute("data-lg-dyn-engine") ? ["dynamic"] : s.hasAttribute("data-lg-runtime-version") ? [s.dataset.lgRuntimeVersion] :
    s.hasAttribute("data-lg-dyn-pack") ? [s.dataset.lgDynPack] : []).sort());
  const pages = [visitor.mainFrame(), canvas.mainFrame().childFrames()[0]!, played];
  if (row.role === "back") for (const page of [visitor.mainFrame(), played]) {
    await page.locator("[data-lg-continue]").first().click({ force: true, timeout: 1800 });
    await page.waitForSelector('[data-lg-section-id="' + id + '"]:not([hidden])', { state: "attached", timeout: 5000 });
  }
  if (popup(row)) for (const page of [visitor.mainFrame(), played]) {
    if (activeMode === "price") await page.waitForSelector("[data-l9-state=ready]", { state: "attached", timeout: 7000 });
    if (page === visitor.mainFrame() || activeMode === "price")
      await page.evaluate(({ open, id }) => (globalThis as Data).__LG_DYN__.actions[open]({ section: id, via: "link" }), { open: ACTION_OPEN_POPUP, id });
  }
  if (row.role === "complete" && row.entry === "part-loading-steps") for (const page of [visitor.mainFrame(), played]) {
    await page.waitForFunction(() => (globalThis as Data).document.querySelectorAll('[aria-valuenow="100"] [data-lg-step-status]').length === 2, undefined, { timeout: 8000 });
  }
  if (first.type === "Checkout") for (const page of [visitor.mainFrame(), played]) {
    await page.waitForSelector("[data-l9-state=ready]", { state: "attached", timeout: 7000 });
    if (first.props.show.payment) await page.evaluate(({ source, role, look }) => {
      (globalThis as Data).eval(source)(role, look);
    }, { source: payment, role: row.role, look: first.props.pay_look });
  }
  return { pages, live, loaded };
}

const rows = STYLE_MATRIX.filter(r => !r.absent);
const find = (entry: string, role: string) => rows.find(r => r.entry === entry && r.role === role)!;

it("Play keeps the visitor runtime for CSS-only edits", async () => {
  const row = find("part-text", "body");
  const saved = await apply(row, representative(row), { padding: 36 });
  for (const width of [390, 1280]) {
    const { pages, live, loaded } = await surfaces(row, saved, width);
    expect(live).toEqual(["23"]);
    expect.soft(loaded, "Play at " + width).toEqual(live);
    for (const page of pages) expect(await page.locator(".lg-text-body").evaluate((el: any) =>
      el.ownerDocument.defaultView.getComputedStyle(el).padding)).toBe("36px");
  }
}, 60000);

for (const mode of ["static header", "dynamic frame", "quote counter"]) it("Play respects the visitor scripts for a " + mode, async () => {
  const row = find("part-text", "body");
  headerCase = mode;
  try {
    const saved = await apply(row, representative(row), { padding: 36 });
    for (const width of [390, 1280]) {
      const { pages, live, loaded } = await surfaces(row, saved, width);
      if (mode === "static header") expect(live).toEqual(["23"]);
      else expect(live).toContain("dynamic");
      expect.soft(loaded).toEqual(live);
      for (const page of pages) expect(await measure(page, row, { padding: 36 }, width)).toEqual({ padding: ["36px"] });
    }
  } finally { headerCase = ""; }
}, 60000);

it("Play shrinks uploaded artwork for a screen-only marker edit", async () => {
  const row = find("screen-settings", "marker");
  const saved = await apply(row, db.initial("section", ""), { fit: "scale-down" });
  for (const width of [390, 1280]) {
    const { pages, live, loaded } = await surfaces(row, saved, width);
    expect.soft(loaded).toEqual(live);
    for (const [i, page] of pages.entries()) {
      const fit = await page.locator(".lg-progress-fill").evaluate((el: any) => {
        const view = el.ownerDocument.defaultView, art = el.querySelector("img");
        return art && art.naturalWidth > art.width && art.checkVisibility() ? view.getComputedStyle(art).objectFit :
          "background " + view.getComputedStyle(el, "::before").backgroundSize;
      });
      expect.soft(fit, ["visitor","canvas","Play"][i] + " " + width).toBe("scale-down");
    }
  }
}, 60000);

for (const row of rows) for (const { mode, record, count } of fieldVariants(row)) {
  it(row.entry + "/" + row.role + "/" + mode, async () => {
    const tick = row.role === "valid", group = row.role === "units";
    const saved = await apply(row, record, group ? { padding: 9.25 } : { size: 32 });
    const selector = tick ? "[data-l2-valid-tick]" : group ? "[data-l2-units]" :
      '[data-l2-unit][aria-pressed="' + (row.role === "pickedUnit") + '"]';
    for (const width of [390, 1280]) {
      const { pages, live, loaded } = await surfaces(row, saved, width);
      expect.soft(loaded).toEqual(live);
      for (const [i, page] of pages.entries()) {
        const got = await page.evaluate(({ selector, tick, group, width }) => {
          const w = globalThis as Data, doc = w.document;
          if (w.innerWidth !== width) throw Error("Wrong viewport " + w.innerWidth);
          if (tick) for (const input of doc.querySelectorAll("input[data-lg-input]")) {
            const type = input.getAttribute("data-component-type");
            input.value = type === "PhoneInputQuestion" ? "2025550123" : type === "EmailInputQuestion" ? "sample@example.org" :
              type === "ZIPInputQuestion" || type === "CurrencyInputQuestion" ? "12345" : "Alex";
            input.dispatchEvent(new w.Event("input", { bubbles: true }));
            input.dispatchEvent(new w.Event("change", { bubbles: true }));
          }
          return [...doc.querySelectorAll(selector)].filter(el => el.checkVisibility({ visibilityProperty: true })).map(el => {
            const css = w.getComputedStyle(el);
            return { value: group ? css.padding : css.fontSize, text: el.textContent };
          });
        }, { selector, tick, group, width });
        const tag = ["visitor", "canvas", "Play"][i] + " " + width;
        expect.soft(got.map(e => e.value), tag).toEqual(Array(count).fill(group ? "9.25px" : "32px"));
        if (mode.startsWith("custom/") && count && group) expect.soft(got[0]?.text ?? "", tag).toMatch(/^km( · )?mi$/);
      }
    }
  }, 60000);
}

// Conditional controls can retain an exact edit through a change of mode.
function* optionalFields() {
  for (const picker of [undefined, "hidden", "flag_and_code"]) {
    const row = find("part-phone", "country"), record = start(row);
    record.props.dyn.phone_country.country.picker = picker;
    yield { row, record, mode: String(picker), count: Number(picker === "flag_and_code") };
  }
  const date = Object.values(bindings).find(b => b.kind === "scalar" && b.path === "props.dyn.date_look.look");
  if (date?.kind !== "scalar" || !date.valueMap) throw Error("Missing date options");
  for (const look of [undefined, ...date.valueMap.map(o => o.stored)]) for (const skip of [true, false]) {
    for (const role of ["option", "skip"]) {
      const row = find("part-date", role), record = start(row);
      record.props.dyn.date_look = { look, ...(skip && { add_no_specific: true }) };
      if (!look && !skip) delete record.props.dyn.date_look;
      const now = new Date();
      const days = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
      yield { row, record, mode: String(look) + "/" + skip, count: role === "skip" ? Number(skip) :
        look === "calendar_on_page" ? days + 2 : look === "scroll_wheels" ? 32 + 13 + 122 : 0 };
    }
  }
  for (const entry of ["part-free-text", "part-create-account"]) for (const mode of ["plain", "secret", "show"]) {
    yield { row: find(entry, "reveal"), mode, count: Number(mode === "show"), record: null };
  }
  const valid = bindings["part-email/animation/when-the-answer-is-valid"];
  if (valid?.kind !== "scalar" || !valid.valueMap) throw Error("Missing tick states");
  for (const mode of [undefined, ...valid.valueMap.map(o => o.stored)]) {
    yield { row: find("part-create-account", "valid"), mode, count: Number(mode === "tick_appears"), record: null };
  }
}

for (const { row, record: initial, mode, count } of optionalFields()) it("optional " + row.entry + "/" + row.role + "/" + mode, async () => {
  const record = initial ?? start(row);
  if (row.role === "reveal") {
    const field = row.owner === "part" ? record : record.content_json.components[3];
    if (mode === "plain") delete field.props.dyn.hidden_typing;
    if (mode === "secret") field.props.dyn.hidden_typing = { min_length: 1 };
    if (mode === "plain") delete field.props.dyn.secret;
  }
  if (row.role === "valid") {
    const field = record.content_json.components[2];
    if (mode) field.props.dyn.answer_motion = { valid: mode };
    else delete field.props.dyn.answer_motion;
  }
  const saved = await apply(row, record, { size: 32 });
  for (const width of [390, 1280]) {
    const { pages, live, loaded } = await surfaces(row, saved, width);
    expect.soft(loaded).toEqual(live);
    for (const [i, page] of pages.entries()) {
      const { size } = await measure(page, row, { size: 32 }, width);
      expect.soft(size, ["visitor","canvas","Play"][i] + " " + width).toEqual(Array(count).fill("32px"));
    }
  }
}, 60000);

function* conditionalElements() {
  const changes = bindings["part-timer/animation/digits-change"];
  if (changes?.kind !== "scalar" || !changes.valueMap) throw Error("Missing timer changes");
  for (const mode of [undefined, ...changes.valueMap.map(o => o.stored)]) {
    const row = find("part-timer", "slot"), record = start(row);
    record.props.digits_change = mode;
    yield { row, record, mode, count: mode && mode !== "tick" ? 4 : 0 };
  }
  for (const mode of ["off", "tick", "switch"]) {
    const row = find("part-tick-box", "tick"), record = start(row);
    if (mode === "off") delete record.props.dyn.tick_box;
    else record.props.dyn.tick_box = { must_tick: false, ...(mode === "switch" && { look: mode }) };
    yield { row, record, mode, count: Number(mode !== "off") };
  }
  for (const [entry, role] of [["part-button","disabled"], ["part-story","logo"]] as const) {
    const row = find(entry, role), record = start(row);
    if (role === "logo") delete record.props.logo_photo_slides;
    yield { row, record, mode: "off", count: 0 };
  }
}

for (const { row, record, mode, count } of conditionalElements()) it("conditional " + row.entry + "/" + row.role + "/" + mode, async () => {
  const saved = await apply(row, record, { width: "32px" }, false);
  for (const width of [390, 1280]) {
    const { pages, live, loaded } = await surfaces(row, saved, width);
    expect.soft(loaded).toEqual(live);
    for (const [i, page] of pages.entries()) {
      const got = await measure(page, row, { width: "32px" }, width);
      expect.soft(got.width, ["visitor","canvas","Play"][i] + " " + width).toEqual(Array(count).fill("32px"));
    }
  }
}, 60000);

// Inventory the authored properties independently of the CSS compiler. A
// shorthand gets a separate save so that the four edge edits cannot erase it.
const ink = { hex: "#3a7b5c", alpha: 60 };
const edits: Data = {
  width: "173.25px", height: "63.25px", minWidth: "47px", minHeight: "27px", maxWidth: "397px", maxHeight: "255px",
  widthDesktop: "203.25px", heightDesktop: "73.25px", minWidthDesktop: "71px", minHeightDesktop: "31px",
  maxWidthDesktop: "443px", maxHeightDesktop: "295px", padding: 13.25, paddingTop: 4, paddingBottom: 6, paddingLeft: 7,
  paddingRight: 11, above: 3.25, below: 17.25, gap: 11.25, align: "right", vertical: "end", position: "stickyBottom",
  offset: 9, background: ink, border: ink, borderWidth: 2.25, borderStyle: "dashed", corners: 13.5,
  shadow: { ...ink, x: -3, y: 6, blur: 9, spread: 2, inset: true }, opacity: 57,
  colour: ink, size: 17.25, weight: 350, lineHeight: 21.5, spacing: -0.35, capitals: "lowercase", fit: "scale-down",
  ratio: 1.625, place: { x: 27, y: 81 }, motion: "rise", duration: 723, delay: 153, distance: -14, easing: "ease-in",
};
function properties(row: StyleRow, values: Data, width: number) {
  const stroke = ["line","progress","area","point","rect"].includes(row.surface);
  const names: Record<string, string> = {
    above: "margin-top", below: "margin-bottom", align: row.surface === "glyph" ? "text-anchor" : "text-align",
    vertical: "align-self", offset: "bottom", background: stroke ? "fill" : "background-color",
    border: stroke ? "stroke" : "border-top-color", borderWidth: stroke ? "stroke-width" : "border-top-width",
    borderStyle: row.surface === "progress" ? "--lg-progress-pattern" : stroke ? "stroke-dasharray" : "border-top-style",
    corners: row.surface === "rect" ? "rx" : "border-top-left-radius", shadow: "box-shadow",
    colour: row.surface === "glyph" ? "fill" : "color", size: "font-size", weight: "font-weight",
    spacing: "letter-spacing", capitals: "text-transform", fit: "object-fit", ratio: "aspect-ratio", place: "object-position",
    motion: "animation-name", duration: "animation-duration", delay: "animation-delay", distance: "--lg-travel",
    easing: "animation-timing-function", padding: "padding-left", gap: "row-gap",
  };
  if (row.surface === "point") names.width = "r";
  const scope = row.owner === "theme" ? ":is(#lg-funnel-root,.lg-preview)" :
    row.owner === "section" ? "[data-lg-exact-screen]" : "[data-lg-exact]";
  return Object.keys(values).flatMap(key => {
    if (width === 390 ? key.endsWith("Desktop") : key + "Desktop" in values) return [];
    const name = key.replace(/Desktop$/, "");
    const prop = names[name] ?? name.replace(/[A-Z]/g, c => "-" + c.toLowerCase());
    const target = row.target!;
    const effects = ["motion","opacity","duration","delay","distance","easing"].includes(key) ||
      row.role === "cover" && ["colour","size","lineHeight","weight","spacing","capitals","align","fit","place"].includes(key);
    let sel = (effects && target.effects) || target.selector;
    if (target.backgroundImage && ["fit", "place"].includes(key)) sel = ".lg-progress-fill > [data-lg-marker-art]";
    else sel = sel.includes("&") ? sel.replaceAll("&", scope) : scope + " " + sel;
    return [{ key, prop, sel }];
  });
}

async function measure(page: Frame, row: StyleRow, values: Data, width: number) {
  return page.evaluate(async ({ columns, width, role }) => {
    const w = globalThis as Data, doc = w.document;
    if (w.innerWidth !== width) throw Error("Wrong viewport " + w.innerWidth);
    if (role === "picked" || role === "toast" || role === "toastText" || role === "toastIcon") doc.querySelector("[data-lg-choice]")?.click();

    if (role === "body") doc.querySelector("[data-lg-fold-toggle]")?.click();
    await Promise.resolve(); // The answer pack styles the new toast in a microtask.
    if (role === "valid") for (const input of doc.querySelectorAll("input[data-lg-input]")) {
      const type = input.getAttribute("data-component-type");
      input.value = type === "PhoneInputQuestion" ? "2025550123" : type === "EmailInputQuestion" ? "sample@example.org" :
        type === "ZIPInputQuestion" || type === "CurrencyInputQuestion" ? "12345" : "Alex";
      input.dispatchEvent(new w.Event("input", { bubbles: true }));
      input.dispatchEvent(new w.Event("change", { bubbles: true }));
    }
    for (const animation of doc.getAnimations()) if (animation instanceof w.CSSTransition) animation.finish();
    const result: Record<string, string[]> = {};
    const visible = (el: any) => el.checkVisibility({ visibilityProperty: true }) ||
      el instanceof w.SVGElement && el.getClientRects().length && w.getComputedStyle(el).visibility === "visible";
    const cache = new Map<string, any[]>();
    for (const { key, prop, sel } of columns) {
      let nodes = cache.get(sel);
      if (!nodes) {
        nodes = [...doc.querySelectorAll(sel)].filter(visible)
          .map(el => ({ el, pseudo: "" }));
        if (!nodes.length && sel.includes("::")) {
          const pseudo = sel.match(/::(?:after|before)/)?.[0];
          nodes = [...doc.querySelectorAll(sel.replace(/::(?:after|before)/g, ""))].filter(el =>
            visible(el) && w.getComputedStyle(el, pseudo).content !== "none")
            .map(el => ({ el, pseudo }));
        }
        if (!nodes.length) nodes = [...doc.querySelectorAll(sel)].map(el => ({ el, pseudo: "", hidden: true }));
        cache.set(sel, nodes);
      }
      result[key] = nodes.map(({ el, pseudo, hidden }) => {
        const css = w.getComputedStyle(el, pseudo);
        if (key === "background" && el.dataset.lgExactCover === "paint") return css.getPropertyValue("--lg-dyn-role-exact-cover").trim();
        return (hidden ? "hidden " : "") + (pseudo || prop.startsWith("--") ? css.getPropertyValue(prop) : String(el.computedStyleMap().get(prop)));
      }).sort();
    }
    return result;
  }, { columns: properties(row, values, width), width, role: row.role });
}

function start(row: StyleRow): Data {
  if (row.owner === "part") {
    const mark = row.role === "marker" && ["part-choice", "part-answers-table", "part-car"].includes(row.entry);
    const node = representative(mark ? { ...row, role: "badge" } : row);
    if (mark) { delete node.choices[0].badge; node.props.selected_marker = "mark"; }
    if (row.role === "error" && row.family === "answers-fields" && row.entry !== "part-question-group") node.required = true;
    if (row.entry === "part-divider" && row.role === "rule") delete node.props.dyn.divider_look;
    if (row.role === "toast") node.props.dyn.answer_toast = { height: "custom", height_px: 56 };
    return node;
  }
  const record = row.owner === "section" && popup(row) ? popupSection() : db.initial(row.owner, stylePath(row.entry));
  if (row.role === "decline") record.content_json.components.at(-1).props = { label: "Skip", dyn: { button_action: { do: "popup_close" } } };
  if (row.role === "price") record.content_json.components.at(-1).props = { label: "Claim", dyn: { button_action: { do: "price_list", list: "sale" } } };
  if (row.role === "continueArea") record.content_json.components.pop();
  if (row.entry === "part-create-account") {
    record.content_json.components.splice(2, 2,
      { type: "EmailInputQuestion", internal_field: "email", question_id: "email", required: true, props: { label: "Email", helper: "Hint", icon: "shield", dyn: { answer_motion: { valid: "tick_appears" } } } },
      { type: "FreeTextQuestion", internal_field: "password", question_id: "password", props: { label: "Password", dyn: { secret: true, hidden_typing: { show_hide: true } } } },
      { type: "TextBlock", question_id: "legal", props: { role: "legal", text: "Terms" } });
  }
  if (row.role === "pinnedButton") record.content_json.components.at(-1).props = { dyn: { stick: { to: "bottom" } } };
  return record;
}

for (const row of rows) it("catalogue " + row.entry + "/" + row.role, async () => {
  const values: Data = {};
  for (const [key, cell] of Object.entries(row.cells)) {
    if (!("after" in cell)) continue;
    if (cell.after === "HOLE" || !Object.hasOwn(edits, key)) throw Error("Missing input " + key);
    values[key] = edits[key];
    if (cell.after.id !== cell.after.bindingId) {
      if (key === "align") values[key] = row.entry === "part-contact" ? "end" : "stretch";
      if (["width","height","minHeight","heightDesktop"].includes(key)) values[key] = "71.25%";
    }
  }
  const { padding, ...separate } = values;
  for (const edit of padding === undefined ? [values] : [separate, { padding }]) {
    const saved = await apply(row, start(row), edit);
    for (const width of [390, 1280]) {
      const { pages, live, loaded } = await surfaces(row, saved, width);
      const [v, c, p] = await Promise.all(pages.map(page => measure(page, row, edit, width)));
      const label = (edit.padding ? "padding " : "") + width;
      expect.soft(loaded, label + " scripts").toEqual(live);
      for (const [name, output] of [["canvas", c], ["Play", p]] as const) {
        const mismatch = Object.keys(v!).filter(key => JSON.stringify(output![key]) !== JSON.stringify(v![key]));
        if (mismatch.length) {
          const first = mismatch[0]!;
          throw Error(label + " " + name + " " + first + " got " + JSON.stringify(output![first]) + " visitor " + JSON.stringify(v![first]));
        }
      }
      if (!Object.values(v!).some(v => v.length)) throw Error("No visible target " + label);
    }
  }
}, 60000);
