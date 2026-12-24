import { readFileSync } from "node:fs";
import { createContext, runInContext, runInNewContext } from "node:vm";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { module as play } from "../src/admin/leadgen/studio/play";
import { module as preview } from "../src/admin/leadgen/studio/preview";
import admin from "../src/admin/router";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { bindChartCanvas } from "../src/public/leadgen/dynamic/r6-p10/canvas";
import { ctxCapture, makeKvStub } from "./helpers/leadgen-analytics-harness";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";
import { loadSellSnapshot } from "./helpers/sell-snapshot";
import { createDb, env } from "./helpers/x06-a2-sqlite";

const db = createDb();
const environment = env(db);
const themes = readFileSync(PROD_CONFIG_DIR + "/kv/lg-funnel-themes.json", "utf8");
async function request(url: string, init?: RequestInit) {
  const { ctx, promises } = ctxCapture();
  Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
  const result = await admin.request(url, init, environment, ctx);
  await Promise.all(promises);
  return result;
}
beforeAll(() => {
  ensureDynamicRegistered();
  loadSellSnapshot(db);
  // PR1 A17 used the named steps and an authored fill.
  db.prepare("UPDATE leadgen_funnels SET frame_config_json=json_set(frame_config_json,'$.progress.color_role','own_dde9f5') WHERE id=41").run();
});
// A flow save purges the stub cache. Each preview starts with the stored themes.
beforeEach(() => {
  const { kv, store } = makeKvStub();
  store.set("lg-funnel-themes", themes);
  environment.CACHE = Object.assign(kv, {
    async getWithMetadata(key: string) { return { value: store.get(key) ?? null, metadata: null }; },
  });
});
afterAll(() => db.close());

function screen(id: number, quoteId = 16) {
  const row = db.prepare("SELECT * FROM leadgen_sections WHERE id=?").get(id) as {
    public_id: string; content_json: string; headline_text: string; subheadline_text: string | null; continue_mode: string;
    display_mode: string | null; continue_timing_json: string | null; dyn_json: string | null;
  };
  const frame = db.prepare(`SELECT f.public_id AS funnel, v.public_id AS variant FROM leadgen_funnels f
    JOIN leadgen_funnel_variants v ON v.funnel_id=f.id WHERE f.quote_id=? AND v.variant_label='A'`).get(quoteId) as
    { funnel: string; variant: string };
  return { ...row, ...frame, quoteId, content: JSON.parse(row.content_json), design_overrides: {},
    continue_timing: JSON.parse(row.continue_timing_json ?? "null"), dyn: JSON.parse(row.dyn_json ?? "null") };
}
type Draft = ReturnType<typeof screen>;
const context = (row: Draft) => ({ sectionPublicId: row.public_id, quoteId: row.quoteId, live: true });
const studio = (row: Draft) => ({ on() {}, state: () => row, draftSection: () => row });

// Exercise the actual V2 request builders, including their opt-ins. Only the
// catalogue menu is abbreviated. The renderer and Play use the admin routes.
async function canvas(row: Draft, answers = {}, editHtml = "") {
  const document = miniDocument('<div data-module>' + preview.html(context(row)) +
    '</div><div class="studio-cell-canvas"><div data-studio-canvas><iframe id="lg-studio-canvas-frame"></iframe></div></div><textarea id="lg-dependency-answers"></textarea>');
  const edit = document.getElementById("lg-studio-canvas-frame")!;
  const editDoc = miniDocument('<html><head></head><body><div id="lg-studio-canvas-render">' + editHtml + '</div></body></html>');
  if (editHtml) Object.assign(edit, { contentDocument: editDoc });
  document.getElementById("lg-dependency-answers")!.value = JSON.stringify(answers);
  const frame = document.querySelector("iframe")! as MiniNode & { chartRequest: object; chartAnswers: Record<string, unknown> };
  const fetch = (url: string, init: RequestInit) => {
    if (url.endsWith("/sections/preview")) return request(url, init);
    if (url.endsWith("/usage")) return Promise.resolve(Response.json({ usage: { variants: [] } }));
    if (url.includes("/quotes?")) return Promise.resolve(Response.json({ items: [{ public_id: "q" }] }));
    if (url.endsWith("/funnels")) return Promise.resolve(Response.json({ items: [
      { public_id: row.funnel, variants: [{ public_id: row.variant, status: "active" }] },
    ] }));
    return Promise.resolve(Response.json({ sites: [], funnels: [] }));
  };
  runInNewContext(preview.script, { document, setTimeout, clearTimeout, window: { fetch, __LG_INSPECTOR__: {
    module(_key: string, impl: { mount(root: MiniNode, api: ReturnType<typeof studio>): void }) {
      impl.mount(document.querySelector("[data-module]")!, studio(row));
    },
  } } });
  await vi.waitFor(() => expect(frame.getAttribute("srcdoc"), document.querySelector("[data-preview-status]")!.textContent).toBeTruthy());
  const html = frame.getAttribute("srcdoc")!;
  return { doc: miniDocument(html), html, frame, editDoc, document };
}

async function playScreen(row: Draft, answers = {}) {
  const document = miniDocument(`<div data-play>${play.html(context(row))}</div>
    <div data-studio-module="preview"><select data-preview-in><option value="${row.funnel}">Preview</option></select>
    <button data-preview-device="mobile" aria-pressed="true"></button></div>
    <div class="studio-cell-canvas"></div><textarea id="lg-dependency-answers"></textarea>`);
  document.getElementById("lg-dependency-answers")!.value = JSON.stringify(answers);
  let played!: ReturnType<typeof miniDocument>;
  class DOMParser {
    parseFromString(html: string) {
      const doc = miniDocument(html);
      // Inspect the final document as Play serializes it for its sandbox.
      Object.defineProperty(doc.documentElement, "outerHTML", { get() { played = doc; return doc.root.innerHTML; } });
      const mount = doc.querySelector("[data-lg-mount]");
      if (mount) Object.assign(mount, { insertBefore(node: MiniNode, before: MiniNode) {
        node.parentNode?.removeChild(node);
        mount.childNodes.splice(mount.childNodes.indexOf(before), 0, node);
        node.parentNode = mount;
      } });
      return doc;
    }
  }
  runInNewContext(play.script, { document, DOMParser, AbortController, window: {
    fetch: request, addEventListener() {}, __LG_INSPECTOR__: {
      on() {}, module(_key: string, impl: { mount(root: MiniNode, api: ReturnType<typeof studio>): void }) {
        impl.mount(document.querySelector("[data-play]")!, studio(row));
      },
    },
  } });
  document.querySelector("[data-play-screen]")!.click();
  await vi.waitFor(() => expect(played, document.querySelector("[data-play-status]")!.textContent).toBeDefined(), { timeout: 5000 });
  const el = played.querySelector("[data-lg-section]")!;
  expect(el.getAttribute("data-lg-section-id")).toBe(row.public_id);
  return { doc: played, el, config: JSON.parse(played.getElementById("lg-config")!.textContent) };
}

function pinned() {
  const row = screen(95);
  row.design_overrides = { verticalAlign: "center" };
  Object.assign(row.content.components.at(-1).props.dyn, { stick: { to: "bottom" },
    button_look: { inset_px: 20, bottom_px: 16, max_width_px: 448, fade: true, label_px: 17, label_weight: 700 } });
  return row;
}

it("F1 the dynamic WF 02 draft still draws its chosen height with no picture or button look", async () => {
  const row = screen(123, 17);
  const choices = row.content.components.at(-1);
  choices.design_overrides = { size: { height: "large" } };
  const { doc } = await canvas(row);
  const rule = '[data-question-id="' + choices.question_id + '"] > button[data-lg-choice]';
  expect(doc.querySelectorAll("style").some(style => style.textContent.includes(rule + '{box-sizing:border-box;min-height:96px!important}'))).toBe(true);
});

it.each(["canvas", "Play"])("A9 Walk 06 %s paints the draft button with its pinned insets, label and fade", async surface => {
  const row = pinned();
  const { doc } = surface === "canvas" ? await canvas(row) : await playScreen(row);
  const button = doc.querySelector("[data-lg-continue]")!;
  expect(button.getAttribute("data-lg-pin")).toBe("bottom");
  for (const css of ["--lg-pin-inset:20px", "--lg-pin-bottom:16px", "--lg-pin-max:448px", "font-size:17px", "font-weight:700"]) {
    expect(button.getAttribute("style")).toContain(css);
  }
  expect(button.hasAttribute("data-lg-pin-fade")).toBe(true);
  expect(doc.querySelectorAll("style").some(style => /data-lg-pin-fade[^{}]*\{[^}]*linear-gradient/.test(style.textContent))).toBe(true);
});

it("A17 Play keeps Walk 06 progress above the centred mount", async () => {
  const { doc, el } = await playScreen(pinned());
  expect(el.querySelector('[data-lg-vertical="center"]')).toBeTruthy();
  const progress = doc.querySelector('[data-frame-region="progress"]')!;
  expect(!!progress).toBe(true);
  expect(!!progress.closest("[data-lg-mount]")).toBe(false);
  expect(!!progress.closest(".lg-frame-slot")).toBe(false);
});

it("A41 Play pins WF 05 before the visitor scripts run", async () => {
  const { el, doc } = await playScreen(screen(127, 17));
  expect(el.querySelector("[data-lg-continue]")!.getAttribute("data-lg-pin")).toBe("bottom");
  expect(doc.querySelectorAll("style").some(s => /data-lg-pin[^{}]*\{[^}]*position:fixed/.test(s.textContent))).toBe(true);
});

it("A11 Walk 10 canvas starts dimmed and respects a valid selection and the Hidden option", async () => {
  const row = screen(96);
  row.continue_timing = { mode: "valid_answers", wait: "dimmed" };
  const button = async (answers = {}) => (await canvas(row, answers)).doc.querySelector("[data-lg-continue]")!;
  const start = await button();
  expect(start.hasAttribute("disabled")).toBe(true);
  expect(start.getAttribute("aria-disabled")).toBe("true");
  expect((await button({ physicalBarriers: ["knee_pain"] })).hasAttribute("disabled")).toBe(false);
  row.continue_timing.wait = "hidden";
  expect((await button()).hidden).toBe(true);
});

it("A11 WF 05 canvas honours the nested answer gate until the height is valid", async () => {
  const row = screen(127, 17);
  row.dyn = { continue_timing: { mode: "valid_answers" } };
  row.continue_timing = { mode: "visual" };
  const invalid = await canvas(row, { height_cm: 10 });
  expect(invalid.doc.querySelector("[data-lg-continue]")?.hasAttribute("disabled")).toBe(true);
  expect(invalid.html).toContain('.lg-btn[aria-disabled="true"]{opacity:.4}');
  expect((await canvas(row, { height_cm: 170 })).doc.querySelector("[data-lg-continue]")?.hasAttribute("disabled")).toBe(false);
});

it("A37 Walk 43 canvas keeps fitted outline buttons with store icons", async () => {
  const row = screen(109);
  row.content.components.filter((p: { type: string }) => p.type === "ContinueButton").slice(0, 2)
    .forEach((p: { props: { dyn: any } }, i: number) => {
      p.props.dyn.button_action.icon = { name: i ? "google-play" : "apple", place: "left" };
      p.props.dyn.button_look = { look: "outline", width: "fit" };
    });
  const { doc } = await canvas(row);
  expect(doc.querySelectorAll('[data-l4-look="outline"][data-l4-width="fit"] .lg-l4-icon svg')).toHaveLength(2);
});

it("A37 Walk P2 canvas keeps Claim capitals", async () => {
  const row = screen(113);
  row.content.components.at(-2).props.dyn.button_look = { letters: "caps_spaced" };
  const { doc } = await canvas(row);
  expect(doc.querySelector('[data-l4-letters="caps_spaced"]')?.textContent).toContain("Claim");
});

it("A26 Walk 42 canvas renders a primary Add button and unbroken amounts", async () => {
  const { doc } = await canvas(screen(102));
  expect(doc.querySelector("[data-l9-priced] button.lg-btn")?.textContent).toBe("Add to my plan");
  const plans = doc.querySelectorAll("[data-l9-preview-plan]");
  expect(plans).toHaveLength(3);
  expect(plans.map(plan => {
    const row = plan.children.at(-1)!;
    expect(row.className).toBe("l9-row");
    expect(row.children.at(-1)!.className).toBe("l9-amount");
    return row.children.at(-1)!.textContent;
  })).toEqual(["$30.00", "$24.00", "$24.00"]);
  expect(doc.querySelectorAll("style").some(s => /data-l9-preview-plan[^{}]*\{[^}]*white-space:nowrap/.test(s.textContent))).toBe(true);
});

it("A30 Walk 22 canvas fixes the toast at the requested bottom edge", async () => {
  const row = screen(81);
  row.content.components.at(-1).props.dyn.answer_toast = { position: "bottom", look: "solid",
    bar_colour: "brand_primary", icon_colour: "own_1a7ad9", text_size_px: 13 };
  const { doc } = await canvas(row);
  const toast = doc.querySelector('[data-r6-toast-preview="bottom"]')!;
  expect(toast.textContent).toContain("building");
  expect(toast.getAttribute("style")).toContain("position:fixed");
  expect(toast.getAttribute("style")).toContain("bottom:max(");
});

it("A39 Play picks one Walk P1 headline and follows the sample answer", async () => {
  const first = await playScreen(screen(103));
  expect(first.el.textContent.match(/You were this close/g)).toHaveLength(1);
  expect(first.el.textContent).toContain("feeling confident again");
  const changed = await playScreen(screen(103), { primaryGoal: "health_energy" });
  expect(changed.el.textContent.match(/You were this close/g)).toHaveLength(1);
  expect(changed.el.textContent).not.toContain("feeling confident again");
});

it("A39 Play picks the selected plan's single price on Walk P2", async () => {
  const { el } = await playScreen(screen(113));
  expect(el.textContent.match(/\$[\d.]+/g)).toEqual(["$9.29"]);
  const where = " WHERE quote_id=16 AND area='variables'";
  const { json } = db.prepare("SELECT json FROM leadgen_dyn_quote_settings" + where).get() as { json: string };
  const update = db.prepare("UPDATE leadgen_dyn_quote_settings SET json=?" + where);
  const vars = JSON.parse(json);
  vars.samples["ready:chosen_plan"] = "12-Week";
  update.run(JSON.stringify(vars));
  try {
    const changed = await playScreen(screen(113));
    expect(changed.el.textContent.match(/\$[\d.]+/g)).toEqual(["$23.99"]);
  } finally {
    update.run(json);
  }
});

it("A39 Play picks one nested goal card on Walk 37", async () => {
  const { el } = await playScreen(screen(111), { primaryGoal: "clothes_fit" });
  expect(el.textContent.match(/You deserve to feel|Your health and energy|Those clothes|Better sleep and lower stress/g)).toEqual(["Those clothes"]);
});

it("A39 Play resolves Walk 36's nested ending once, including the parent slide deck", async () => {
  const { el, config } = await playScreen(screen(110), { stressSymptoms: ["night_cravings"] });
  expect(el.textContent.match(/your energy comes back|sledeeper|cravings quiet down|feel the difference/g)).toEqual(["cravings quiet down"]);
  expect(config.sections[0].components.filter((c: { conditional?: unknown }) => c.conditional)).toEqual([]);
});

it("A39 a later P1 keeps its live conditions on each headline when playing from Walk 06", async () => {
  const { config } = await playScreen(pinned());
  const id = screen(103).public_id;
  const popup = config.sections.find((part: { section_public_id: string }) => part.section_public_id === id);
  const headlines = popup.components.filter((part: { props: { text?: string } }) => part.props?.text?.includes("You were this close"));
  expect(headlines).toHaveLength(5);
  for (const part of headlines) expect(part.conditional?.when).toBe("dyn:l1:calc_c23");
});

it("A43 Play projects a triggered WF P5 screen's page background", async () => {
  const row = screen(133, 17);
  const path = "/api/admin/leadgen/dyn/l12/flow?quote_id=17";
  const { settings } = await (await request(path)).json() as { settings: { screens: object[] } };
  settings.screens.push({ section: row.public_id, report_name: "Popup", background: "role", background_role: "page_background" });
  const save = await request(path, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(settings) });
  expect(save.status).toBe(200);
  const { config, doc } = await playScreen(row);
  expect(config.dyn.quote.flow?.screens.find((r: { section: string }) => r.section === row.public_id)?.background_role).toBe("page_background");
  expect(doc.querySelectorAll("style").some(tag => /--lg-dyn-role-page_background:\s*#f5f7fa/i.test(tag.textContent))).toBe(true);
  const still = await canvas(row);
  expect(still.doc.querySelector("[data-lg-section]")?.getAttribute("style")).toContain("background-color:var(--lg-dyn-role-page_background");
});

it.each(["canvas", "Play"])("A27 Walk 18 %s formats each projected axis value in the source question's unit", async surface => {
  const draft = screen(107);
  let doc;
  if (surface === "canvas") {
    const { frame } = await canvas(draft);
    expect(frame.chartRequest, "the chart is redrawn from the same draft as the canvas (S0, REQUESTS 4075 (c))").toMatchObject({ look_read_back: true });
    const result = await request("/api/admin/leadgen/sections/preview", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(frame.chartRequest),
    });
    const { preview } = await result.json() as { preview: { events_html: string } };
    doc = miniDocument(preview.events_html);
    expect(Object.values(frame.chartAnswers)).toEqual(expect.arrayContaining([80, 65]));
  } else doc = (await playScreen(draft)).doc;
  const config = JSON.parse(doc.getElementById("lg-config")!.textContent);
  const chart = config.sections[0].components.find((c: { type: string }) => c.type === "Visual").props;
  doc.readyState = "loading";
  const scope = createContext({ window: new EventTarget(), document: doc, CustomEvent });
  for (const id of ["script[data-lg-dyn-engine]", 'script[data-lg-dyn-pack="l1"]', 'script[data-lg-dyn-pack="l6-text"]']) {
    runInContext(doc.querySelector(id)!.textContent, scope);
  }
  const runtime = scope.window.__LG_DYN__;
  runtime.c("boot", { config, sectionEl: () => null, answers: () => ({}), current: () => 0 });
  expect([chart.start, chart.end].map((endpoint, i) =>
    runtime.l6Text.format([80, 65][i], endpoint.format, endpoint.var, runtime, config, true))).toEqual(["80 kg", "65 kg"]);
});

it("A40 canvas boots the visitor stepper in Walk 40's existing host", async () => {
  const draft = screen(100);
  const names = ["Create account", "Add offer", "Get the app"];
  draft.content.components.push({ type: "InPageProgress", question_id: "stepper",
    props: { look: "filled_circles", labels: "above", step_names: names, current_step_from: "fixed", current: 1 } });
  const { doc, frame } = await canvas(draft);
  const host = doc.querySelector('[data-lg-dyn="InPageProgress"]')!;
  expect(!!host).toBe(true);
  for (const node of doc.querySelectorAll("[data-question-id],[data-lg-dyn-id]")) {
    Object.assign(node, { dataset: { lgDyn: node.getAttribute("data-lg-dyn") } });
  }
  Object.assign(doc.body!, { contains: (node: MiniNode) => doc.body!.all().includes(node) });
  Object.assign(doc, { contains: (node: MiniNode) => doc.root.all().includes(node) });
  Object.assign(frame, { contentDocument: doc });
  // As on the editor page, scripts run in a separate helper and render into the scriptless canvas.
  const helper = miniDocument("<html><head></head><body></body></html>");
  helper.readyState = "loading";
  const win = Object.assign(new EventTarget(), { parent: {} });
  const scope = { window: win, document: helper, CSS: { escape: String }, matchMedia: () => ({ matches: true }),
    dispatchEvent: win.dispatchEvent.bind(win), addEventListener: win.addEventListener.bind(win),
    location: new URL("about:srcdoc"), console, queueMicrotask, setTimeout, clearTimeout, Event, CustomEvent, URLSearchParams };
  helper.head!.appendChild = script => {
    if (script.tagName === "SCRIPT") runInNewContext(script.textContent, scope);
    return script;
  };
  const parent = miniDocument("<html><body></body></html>");
  const iframe = Object.assign(new MiniNode("iframe"), { contentDocument: helper, contentWindow: win });
  parent.createElement = () => iframe;
  parent.body!.appendChild = node => { node.fire("load"); return node; };
  class DOMParser {
    parseFromString(html: string) {
      const parsed = miniDocument(html);
      parsed.querySelectorAll = selector => parsed.root.querySelectorAll(selector.replaceAll(" > ", " "));
      return parsed;
    }
  }
  const inspector = { studio: studio(draft), bindPreviewCharts: (_frame: MiniNode) => {} };
  runInNewContext(bindChartCanvas, { document: parent, window: { __LG_INSPECTOR__: inspector }, fetch: request,
    MutationObserver: class { observe() {} disconnect() {} }, AbortController, DOMParser, setTimeout, clearTimeout });
  inspector.bindPreviewCharts(frame);
  await vi.waitFor(() => expect(host.querySelectorAll("[data-lg-inpage-label]").map(n => n.textContent)).toEqual(names));
  expect(host.querySelectorAll("[data-lg-inpage-marker]").map(n => n.textContent)).toEqual(["1", "2", "3"]);
  expect(host.querySelector('[aria-current="step"]')?.textContent).toContain("Create account");
});

it("Walk 42 Studio events frame resolves the add-on locally without a public offer POST", async () => {
  const row = screen(102);
  const result = await request("/api/admin/leadgen/sections/preview", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content_json: row.content_json, section_public_id: row.public_id, runtime: true,
      picture_editor: true, picture_quote: 16, viewport: "mobile", sim: { state: "default" } }),
  });
  const { preview } = await result.json() as { preview: { events_html: string } };
  const doc = miniDocument(preview.events_html);
  const network = vi.fn(() => Response.json({}, { status: 503 }));
  const scope = { Response, fetch: network as unknown as typeof fetch };
  for (const script of doc.querySelectorAll("script")) {
    if (script.hasAttribute("data-lg-dyn-engine")) break;
    if (script.getAttribute("type") !== "application/json") runInNewContext(script.textContent, scope);
  }
  const source = row.content.components.find((part: { type: string }) => part.type === "Checkout").props.source;
  const get = (source: object) => scope.fetch("/lg/dyn/l8/offer", { method: "POST", body: JSON.stringify({ source }) });
  const offer = await get(source);
  expect(network).not.toHaveBeenCalled();
  expect(offer.status).toBe(200);
  expect(await offer.json()).toMatchObject({ ticket: "" });
  expect((await get({ offer: "unavailable" })).status).toBe(404);
});

// Y1. The canvas runs no visitor scripts. Supply layout measurements only,
// then dispatch the same load event as the actual Phone/Desktop iframe.
async function loadPinned(row: Draft, viewport: number, width: number, bottom: number) {
  const { doc, frame } = await canvas(row);
  const section = doc.querySelector("[data-lg-section]")!;
  const pin = section.querySelector("[data-lg-pin]")!;
  Object.assign(frame, { contentDocument: doc, offsetWidth: viewport, offsetHeight: 750 });
  Object.assign(doc, { defaultView: { getComputedStyle: () => ({ bottom: bottom + "px" }) } });
  Object.assign(section, { getBoundingClientRect: () => ({ left: (viewport - width) / 2, width }) });
  Object.assign(pin, { getBoundingClientRect: () => ({ height: 60 }) });
  Object.assign(section.style, { setProperty(name: string, value: string) { section.style[name] = value; } });
  frame.fire("load");
  return { section, pin };
}

it("Y1 A41 WF 05 canvas uses the measured section for the default pinned width", async () => {
  const row = screen(127, 17);
  for (const [viewport, width] of [[390, 358], [1280, 372]] as const) {
    const { section, pin } = await loadPinned(row, viewport, width, 8);
    expect(pin.hasAttribute("data-lg-pin-sizing")).toBe(false);
    expect(section.style["--lg-stick-left"]).toBe((viewport - width) / 2 + "px");
    expect(section.style["--lg-stick-width"]).toBe(width + "px");
  }
});

it("Y1 A9 Walk 06 canvas settles the delayed pin and sizes the white fade above it", async () => {
  const row = pinned();
  for (const [viewport, width] of [[390, 358], [1280, 372]] as const) {
    const { section, pin } = await loadPinned(row, viewport, width, 16);
    expect(pin.getAttribute("data-lg-motion")).not.toBe("pending");
    expect(pin.hasAttribute("data-lg-pin-fade")).toBe(true);
    expect(section.style["--lg-fade-height"]).toBe("76px");
    expect(pin.getAttribute("style")).toContain("--lg-pin-inset:20px");
  }
  expect((await playScreen(row)).el.querySelector("[data-lg-pin]")?.getAttribute("data-lg-motion")).toBe("pending");
});

it("Y1 A17 Play keeps default Walk progress and Back on 05, 06, 07, 10 and 37 without an authored colour", { timeout: 60_000 }, async () => {
  const { frame_config_json } = db.prepare("SELECT frame_config_json FROM leadgen_funnels WHERE id=41").get() as { frame_config_json: string };
  const setFrame = db.prepare("UPDATE leadgen_funnels SET frame_config_json=? WHERE id=41");
  const frame = JSON.parse(frame_config_json);
  delete frame.progress.color_role;
  setFrame.run(JSON.stringify(frame));
  try {
    for (const id of [74, 95, 91, 96, 111]) {
      const row = id === 95 ? pinned() : screen(id);
      const { doc, config } = await playScreen(row);
      const region = doc.querySelector('[data-frame-region="progress"]');
      expect(!!region, row.public_id).toBe(true);
      expect(!!region!.closest("[data-lg-mount]")).toBe(false);
      expect(region!.querySelectorAll('[data-lg-dyn-progress="dyn_sections"]')).toHaveLength(1);
      expect(region!.querySelectorAll(".lg-frame-back--round_icon [data-lg-back]")).toHaveLength(1);
      expect(region!.querySelectorAll("[data-play-back-preview]")).toHaveLength(1);
      expect(doc.querySelectorAll('script[data-lg-dyn-pack="l6-progress"]')).toHaveLength(1);
      expect(config.preview_progress_before.length).toBeGreaterThan(0);
      expect(config.preview_progress_before).not.toContain(row.public_id);
    }
  } finally { setFrame.run(frame_config_json); }
});

it("Y1 A17 A41 WF 05 Play uses the full viewport with its frame and earlier progress", async () => {
  const { doc, el, config } = await playScreen(screen(127, 17));
  expect(doc.head!.textContent.includes("body{margin:0")).toBe(true);
  expect(doc.querySelectorAll('.lg-frame-progress [data-lg-dyn-progress="dyn_counter"]')).toHaveLength(1);
  expect(doc.querySelectorAll(".lg-frame-progress [data-play-back-preview]")).toHaveLength(1);
  expect(!!el.closest(".lg-frame-slot")).toBe(true);
  expect(el.querySelectorAll("[data-lg-pin]")).toHaveLength(1);
  expect(config.preview_progress_before.length).toBeGreaterThan(0);
});

it("Y1 A13 Walk 13 Play gives the unit pack one source and no static switch", async () => {
  const row = screen(71);
  const number = row.content.components[2];
  delete number.props.dyn.number_look;
  number.props.dyn.field_appearance = { look: "underline", underline_weight: 3, unit_position: "beside",
    underline_colour: "brand_primary", unit_size: 20, unit_colour: "text_muted" };
  number.layout = { align: "center" };
  number.design_overrides = { size: { width: "s" } };
  expect((await canvas(row)).doc.querySelectorAll("[data-l2-units]")).toHaveLength(1);
  const { doc, el, config } = await playScreen(row);
  expect(el.querySelectorAll("[data-lg-input]")).toHaveLength(1);
  expect(el.querySelectorAll(".l2-number")).toHaveLength(0);
  expect(el.querySelectorAll("[data-l2-proxy]")).toHaveLength(0);
  expect(doc.querySelectorAll('script[data-lg-dyn-pack="l2-units"]')).toHaveLength(1);
  expect(config.sections[0].components.find((p: { internal_field: string }) => p.internal_field === "heightCm").dyn.units.pair).toBe("cm_ftin");
});

it("Y1 A27 Walk 18 chart helper receives Play's Walk line, goal and label colours", async () => {
  const row = screen(107);
  const { frame } = await canvas(row);
  const result = await request("/api/admin/leadgen/sections/preview", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(frame.chartRequest),
  });
  const { preview } = await result.json() as { preview: { events_html: string } };
  const helper = miniDocument(preview.events_html);
  const play = await playScreen(row);
  for (const doc of [play.doc, helper]) {
    const css = doc.head!.textContent.toLowerCase().replaceAll(/:\s+/g, ":");
    for (const value of ["--lg-dyn-visuals-line:accent", "--lg-accent:#369fff", "--lg-dyn-visuals-good:#4ade80", "--lg-dyn-visuals-labels:#7a90ab"]) {
      expect(css.includes(value), (doc === helper ? "helper " : "Play ") + value).toBe(true);
    }
  }
});

it.each([false, true])("Y1 A26 A38 Walk 42 canvas draws add-on cards with visitor pills, radios and prices (comparison %s)", async compare => {
  const row = screen(102);
  if (compare) row.content.components[3].props.items.reset_bundle.compare_at_cents = 4800;
  const { doc } = await canvas(row);
  const plans = doc.querySelector('[data-l9-priced] [role="radiogroup"]');
  expect(!!plans).toBe(true);
  expect(plans!.className).toBe("l9-plans l9-list");
  expect(plans!.parentNode!.getAttribute("data-l9-selected")).toBe("outline");
  expect(plans!.getAttribute("aria-label")).toBe("Plans");
  expect(plans!.textContent.includes("Plans")).toBe(false);
  expect(plans!.querySelectorAll("[data-l9-plan]")).toHaveLength(3);
  expect(plans!.querySelectorAll('[aria-checked="true"] input.l9-dot[checked]')).toHaveLength(1);
  expect(plans!.querySelectorAll('input.l9-dot[disabled]')).toHaveLength(0);
  expect(plans!.querySelector(".l9-ribbons [data-l9-popular]")?.textContent).toBe(compare ? "BEST VALUE" : "Most popular");
  expect(plans!.querySelector(".l9-ribbons [data-l9-badge]")?.textContent).toBe(compare ? "38% OFF" : "BEST VALUE");
  expect(plans!.querySelectorAll(".l9-amount [data-l9-price]").map(n => n.textContent)).toEqual(["$30.00", "$24.00", "$24.00"]);
  expect(plans!.querySelector("[data-l9-crossed]")?.textContent).toBe(compare ? "$48" : undefined);
  const css = doc.querySelectorAll("style").map(n => n.textContent).join("");
  expect(/\[data-l9-price\][^{]*\{[^}]*font-size:1\.4em/.test(css)).toBe(true);
  expect(/--lg-dyn-checkout-badge:\s*var\(--lg-dyn-role-success\)/.test(css)).toBe(true);
  expect(/--lg-dyn-ink-checkout-badge:\s*var\(--lg-dyn-ink-on-success\)/.test(css)).toBe(true);
});

it("Y1 Walk 42 edit canvas shows the product pictures on opening, and a hidden frame asks for none", async () => {
  const row = screen(102);
  const result = await request("/api/admin/leadgen/sections/preview", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
      content_json: row.content_json, section_public_id: row.public_id, studio_canvas: true, picture_editor: true,
      studio_funnel: row.funnel, studio_variant: row.variant, theme_id: "thm_new-theme-2",
      viewport: "desktop", sim: { state: "selected", answers: {} },
    }),
  });
  const { preview } = await result.json() as { preview: { html: string; css: string } };
  const { editDoc, doc, document } = await canvas(row, {}, preview.html);
  const images = (root: typeof doc) => root.querySelectorAll("[data-l9-priced] img[src]").map(n => n.getAttribute("src"));
  expect(images(doc)).toHaveLength(3);
  // Design: the canvas is always editable; there is no "Edit on canvas" switch, ▶ Preview is the read-only view (INT §24.2; PLAN-P07 WI-01,
  // approved prototype #v-studio, tools/p10/checklists/D-01-topbar.json).
  expect(document.querySelector(".studio-preview-edit")).toBeNull();
  expect(document.querySelector("[data-studio-canvas]")!.hidden).toBe(false);
  expect(images(editDoc)).toEqual(images(doc));
  const hidden = document.querySelectorAll("iframe").filter(frame => frame.closest("[hidden]"));
  expect(hidden.flatMap(frame => images(miniDocument(frame.getAttribute("srcdoc") ?? "")))).toEqual([]); // no duplicate product requests
  expect(/--lg-dyn-checkout-badge:\s*var\(--lg-dyn-role-success\)/.test(preview.css)).toBe(true);
});
