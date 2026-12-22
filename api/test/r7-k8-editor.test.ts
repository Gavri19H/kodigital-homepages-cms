import { setImmediate as tick } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { afterAll, afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { dynQuoteTabs } from "../src/admin/leadgen/dynamic/slots";
import { checkoutInspector } from "../src/admin/leadgen/dynamic/l9/inspector";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { buildSectionStudioScript, renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { studioRecordsScript } from "../src/admin/leadgen/inspector/studio-records";
import { installPlayOffers } from "../src/admin/leadgen/studio/play";
import admin from "../src/admin/router";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { resolveCheckoutOffer } from "../src/public/leadgen/dynamic/l8/resolve";
import { productPrice, type OfferAnswer } from "../src/public/leadgen/dynamic/l9/client/price";
import { validateCheckout } from "../src/public/leadgen/dynamic/l9/model";
import { mediaUrl } from "../src/public/view-models/media-url";
import { miniDocument } from "./helpers/mini-dom";
import { loadSellSnapshot } from "./helpers/sell-snapshot";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => { vi.unstubAllGlobals(); });
let db: SqliteDb, environment: ReturnType<typeof env>;
beforeEach(() => {
  ensureDynamicRegistered();
  db = createDb();
  loadSellSnapshot(db);
  environment = { ...env(db), LEADGEN_CONFIG_SIGNING_KEY: "k8-fixture-signing-key" };
});
afterEach(() => db.close());

const api = "/api/admin/leadgen";
const request = (url: string, init?: RequestInit) => admin.request(url, init, environment);
function section(id: number) {
  const row = db.prepare("SELECT public_id, content_json, display_mode FROM leadgen_sections WHERE id=?").get(id) as
    { public_id: string; content_json: string; display_mode: string | null };
  return { ...row, content: JSON.parse(row.content_json) };
}
async function savePart(id: number, draft: object, part: object, edited: object, stored = edited) {
  const url = api + "/sections/" + section(id).public_id;
  const before = await request(url);
  const headers = new Headers({ "Content-Type": "application/json" });
  if (before.headers.has("etag")) headers.set("If-Match", before.headers.get("etag")!);
  if ("look" in part) headers.set("X-Lg-Look-Read-Back", "1");
  const content = (replacement: object) => JSON.stringify(draft, (_, value) => value === part ? replacement : value);
  const content_json = content(edited);
  const response = await request(url, { method: "PATCH", headers, body: JSON.stringify({ content_json }) });
  expect(response.status, await response.clone().text().then(t => t.slice(0, 180))).toBe(200);
  const reloaded = await (await request(url)).json() as { content_json: unknown };
  expect(reloaded.content_json).toEqual(JSON.parse(content(stored)));
}

function flow(id: number) {
  return JSON.parse((db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id=? AND area='flow'").get(id) as { json: string }).json);
}

it("A33 resolves walk-fit's shared first page from Sections and saves only the edited screen", async () => {
  const state = section(119);
  const location = new URL("https://studio.example/admin/leadgen/sections/" + state.public_id + "/edit?inspector=2");
  const document = miniDocument(renderInspectorV2({ sectionPublicId: state.public_id, quoteId: null, live: true }, { entries: ["screen-settings"] }));
  const window = { location, __LG_INSPECTOR__: undefined as unknown as {
    studio: object; funnelContext(): Promise<{ quote_id: number }>; populate(id: string, node: object, ctx: object): void;
    saveOwners(): Promise<{ saved: string[]; failed: unknown[] }>;
  } };
  const scope = { document, window, location, URLSearchParams, fetch: request, console };
  runInNewContext(inspectorClientScript(), scope);
  const client = window.__LG_INSPECTOR__;
  client.studio = { state: () => state };
  runInNewContext(studioRecordsScript(), scope);
  expect(await client.funnelContext()).toMatchObject({ quote_id: 17 });
  const before = flow(17);
  client.populate("screen-settings", { public_id: state.public_id }, { owner: "section" });
  await tick();
  const report = () => document.querySelector('[data-insp-control="screen-settings/flow/name-in-reports"] [data-insp-input]');
  await vi.waitFor(() => expect(report()?.value, document.querySelector('[data-insp-control="screen-settings/flow/name-in-reports"]')?.textContent.slice(0,160)).toBe("age"));
  const input = report()!;
  expect(await client.saveOwners()).toEqual({ saved: [], failed: [] });
  input.value = "Age range";
  input.fire("change");
  expect(await client.saveOwners()).toEqual({ saved: ["quote-area:flow"], failed: [] });
  before.screens[0].report_name = input.value;
  expect(flow(17)).toEqual(before);
});

it("A43 saves a triggered walk-fit popup with a retained unplaced row and rejects foreign screen edits", async () => {
  const path = api + "/dyn/l12/flow?quote_id=17";
  const put = (body: object) => request(path, { method: "PUT", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } });
  const draft = flow(17);
  // Recreate the hand build's 17th report row using the fixture's triggered popups.
  for (const id of [121, 125, 131, 122]) {
    const popup = section(id);
    expect(popup.display_mode).toBe("popup");
    draft.screens.push({ section: popup.public_id, report_name: "Popup " + id });
  }
  expect(draft.screens[16].section).toBe(section(122).public_id);
  db.prepare("UPDATE leadgen_dyn_quote_settings SET json=? WHERE quote_id=17 AND area='flow'").run(JSON.stringify(draft));
  // Take a regular screen off the board without deleting its saved Flow row.
  db.prepare("DELETE FROM leadgen_funnel_variant_sections WHERE section_id=129").run();
  draft.screens[0].back_button = "hide";
  expect((await put(draft)).status).toBe(200);
  Object.assign(draft.screens[16], { background: "role", background_role: "page_background" });
  const response = await put(draft);
  expect(response.status, await response.text()).toBe(200);
  expect(flow(17)).toEqual(draft);
  draft.screens[0].back = section(122).public_id;
  expect((await put(draft)).status).toBe(400);
  delete draft.screens[0].back;
  draft.screens.at(-1).section = section(103).public_id;
  expect((await put(draft)).status).toBe(400);
});

it("A25 opens A/B Names before visiting Flow, saves a name and keeps the rest of quote 16", async () => {
  const page = await (await request("/admin/leadgen/quotes/16/edit?inspector=2")).text();
  const tab = dynQuoteTabs().find(item => item.key === "flow")!;
  const markup = await tab.render({ db: environment.DB, quoteId: 16 });
  const document = miniDocument('<div class="lg-qpanel active" data-panel="ab"></div><div class="lg-qpanel" data-panel="dyn-flow"></div>' +
    '<div data-insp-entry="fn-ab">' + markup + '</div>');
  const block = page.match(/;\(function \(\) \{\s*var lgDynTabsStarted[\s\S]*?lgDynTabsWatch\(\); \}\s*\}\(\)\);/)![0];
  // Drive the quote page's actual lazy loader, omitting unrelated tabs' controllers.
  let loader = block;
  for (const other of dynQuoteTabs()) if (other !== tab && other.script) loader = loader.replace(other.script, "");
  const query = document.querySelector, queryAll = document.querySelectorAll;
  const selector = (s: string) => s.replace('[data-panel^="dyn-"]', '[data-panel="dyn-flow"]');
  document.querySelector = s => query(selector(s));
  document.querySelectorAll = s => queryAll(selector(s));
  const before = flow(16);
  runInNewContext(loader, { document, fetch: request, navigator: {}, MutationObserver: class { observe() {} disconnect() {} } });
  await tick();
  await vi.waitFor(() => expect(document.querySelectorAll('[name="ab_name"]').length, document.querySelector("[data-l12-status]")?.textContent).toBe(2));
  const inputs = document.querySelectorAll('[name="ab_name"]');
  expect(inputs.map(input => input.value)).toEqual(before.ab_names.map((row: { name: string }) => row.name));
  expect(document.querySelector("[data-l12-save]")!.disabled).toBe(true);
  inputs[1]!.value = "Longer plan";
  inputs[1]!.fire("input");
  document.querySelector("[data-l12-save]")!.click();
  await tick();
  before.ab_names[1].name = inputs[1]!.value;
  await vi.waitFor(() => expect(flow(16)).toEqual(before));
});

async function openAddon(id: number) {
  const state = section(id);
  // Studio opens the editor view. The plain GET in savePart checks the actual stored record.
  const view = await request(api + "/sections/" + state.public_id + "?look_view=1");
  state.content = (await view.json() as { content_json: object }).content_json;
  const nodes = state.content.components;
  const part = nodes.concat(nodes.flatMap((n: { children?: object[] }) => n.children ?? [])).find((n: { type: string }) => n.type === "Checkout");
  const document = miniDocument("<html><head></head><body><div id=\"legacy\">" + checkoutInspector.html() + "</div>" +
    renderInspectorV2({ quoteId: 16, sectionPublicId: state.public_id, live: true }, { entries: ["part-addon-offer"] }) + "</body></html>");
  const location = new URL("https://studio.example/admin/leadgen/sections/" + state.public_id + "/edit?inspector=2");
  const window = { location, __LG_INSPECTOR__: undefined as unknown as {
    select(node: object): void; collect(node: object): { changed: boolean; record: typeof part }; studio: object;
  }, __LG_STUDIO_DYN__: { _groups: {} as Record<string, unknown>, group(key: string, impl: unknown) { this._groups[key] = impl; } } };
  const scope = { document, window, location, URLSearchParams, fetch: request, console, Event, state, mediaSrc: mediaUrl };
  runInNewContext(checkoutInspector.v2Script!, scope);
  runInNewContext(inspectorClientScript(), scope);
  const client = window.__LG_INSPECTOR__;
  client.studio = { state: () => state, selected: () => part };
  // As in Studio, the legacy group starts this shared request before the inspector's own slot is selected.
  const legacy = window.__LG_STUDIO_DYN__._groups.checkout as { populate(node: object, root: object): void };
  legacy.populate(part, document.getElementById("legacy")!);
  client.select(part);
  const source = document.querySelector('[data-insp-control="part-addon-offer/content/offer-from"] #l9-source')!;
  await vi.waitFor(() => expect(source.querySelectorAll("option").some(o => o.textContent.includes("Walk checkout"))).toBe(true));
  return { source, client, part, document, state };
}

it.each([101, 102])("A34 shows the stored auction on one-tap section %i even with a pending source list", async id => {
  const { source, client, part, document, state } = await openAddon(id);
  expect(source.value).toBe("auction:" + part.props.source.auction);
  expect(source.querySelectorAll("option").find(o => o.value === source.value)?.textContent).toContain("Walk checkout");
  expect(client.collect(part)).toEqual({ changed: false, record: part });
  const text = document.querySelector('[data-insp-control="part-addon-offer/content/button-text"] [data-insp-input]')!;
  text.value = "Add this";
  text.fire("input");
  const result = client.collect(part);
  expect(result.record.props.source).toEqual(part.props.source);
  expect(result.record.props.texts.button).toBe("Add this");
  expect(validateCheckout(result.record)).toEqual([]);
  await savePart(id, state.content, part, result.record);
});

async function preview(id: number, extra: object = {}) {
  const state = section(id);
  const frame = db.prepare(`SELECT f.public_id funnel_public_id, v.public_id variant_public_id
    FROM leadgen_funnels f JOIN leadgen_funnel_variants v ON v.funnel_id=f.id WHERE v.id=43`).get();
  const body = { section_public_id: state.public_id, content_json: state.content_json, viewport: "mobile", frame_context: frame,
    match_live: true, studio_preview: true, ...extra };
  const response = await request(api + "/sections/preview", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  expect(response.status, await response.clone().text().then(t => t.slice(0, 130))).toBe(200);
  const result = (await response.json() as { preview: { html: string; css: string; chart_answers: Record<string, unknown>; studio_offers: Record<string, OfferAnswer> } }).preview;
  return result;
}

it("A39 renders one P1 goal and the selected P2 plan instead of every variant", async () => {
  const p1 = await preview(103);
  const p2 = await preview(113);
  expect(p1.html.match(/You were this close/g)).toHaveLength(1);
  expect(p2.html.match(/\$[\d.]+/g)).toEqual(["$9.29"]);
});

it("A26 uses the visitor text link on P2 and masks and reveals both password fields on 40", async () => {
  const state = section(113);
  const part = state.content.components.at(-1);
  const document = miniDocument(renderInspectorV2({ quoteId: 16, sectionPublicId: state.public_id, live: true }, { entries: ["part-button"] }));
  const window = { __LG_INSPECTOR__: undefined as unknown as {
    select(node: object): void; collect(node: object): { record: typeof part; changed: boolean };
  } };
  runInNewContext(inspectorClientScript(), { document, window, console });
  const client = window.__LG_INSPECTOR__;
  client.select(part);
  expect(client.collect(part).changed).toBe(false);
  document.querySelector('[data-insp-control="part-button/style/look"] [data-insp-option="Text link"]')!.click();
  const draft = client.collect(part);
  expect(draft.record.props.dyn.button_look.look).toBe("text_link");
  await savePart(113, state.content, part, draft.record);
  const p2 = await preview(113);
  const signup = await preview(100);
  expect(signup.html.match(/type="password"/g)).toHaveLength(2);
  expect(signup.html.includes("data-l2-secret-pending")).toBe(false);
  expect(p2.html.includes('data-l4-look="text_link"')).toBe(true);
  expect(p2.css.includes('[data-l4-look="text_link"]')).toBe(true);
});

it("A38 resolves 38 sale prices and the three 42 add-ons with their stored images", async () => {
  const buy = await preview(82);
  const upsell = await preview(102, { viewport: "desktop" });
  for (const price of ["$0.42", "$11.69", "$29.99"]) expect(buy.html.includes(price), price).toBe(true);
  expect(upsell.html.includes("$30")).toBe(true);
  expect(upsell.html.match(/\$24/g)).toHaveLength(2);
  const plans = miniDocument(upsell.html).querySelectorAll("[data-l9-priced] [data-l9-preview-plan]");
  expect(plans).toHaveLength(3);
  for (const row of plans) {
    expect(row.querySelector("img")?.getAttribute("src")).toMatch(/\.png$/);
    expect(row.querySelector('input[type="radio"]')).toBeTruthy();
  }
});

it("A38 the visitor's own Walk auction resolves an active sale and real add-on prices", async () => {
  const quote = db.prepare("SELECT public_id FROM leadgen_quotes WHERE id=16").get() as { public_id: string };
  const source = section(102).content.components.find((part: { type: string }) => part.type === "Checkout").props.source;
  const result = await resolveCheckoutOffer(environment, environment.DB, { quote: quote.public_id, source, visitor: "studio_preview", cf: {} }, new Date(), "public");
  expect(result.status).toBe(200);
  if (result.status !== 200) return;
  const offer = result.body as OfferAnswer;
  const prices = Object.fromEntries(offer.products.map(product => [product.key, productPrice(offer, product).cents]));
  expect(prices).toMatchObject({ "4_week": 1169, reset_bundle: 3000, sleep_reset_protocol: 2400, belly_reset_protocol: 2400 });
});

it("A39 chooses exactly one nested ending on Walk 36 and updates when sample answers change", async () => {
  const result = await preview(110, { studio_answers: { stressSymptoms: ["fatigue"] } });
  expect(result.html.match(/your energy comes back|sledeeper|cravings quiet down|feel the difference/g)).toEqual(["your energy comes back"]);
  const changed = await preview(110, { studio_answers: { stressSymptoms: ["night_cravings"] } });
  expect(changed.html.match(/your energy comes back|sledeeper|cravings quiet down|feel the difference/g)).toEqual(["cravings quiet down"]);
});

it("A39 supplies the selected funnel's chart answers to P1 and 37 without any passwords", async () => {
  const line = await preview(103);
  expect(line.chart_answers).toMatchObject({ q_q_mxdwpvs3_d4dk: 80, q_q_mxdwpvrh_6db9: 65 });
  const cycle = await preview(111, { studio_answers: { stressSymptoms: ["night_cravings"], password: "hidden" } });
  expect(cycle.html.includes('data-lg-dyn="Visual"')).toBe(true);
  expect(cycle.chart_answers).toMatchObject({ q_q_mxdxjicx_k7om: ["night_cravings"] });
  expect(JSON.stringify(cycle.chart_answers)).not.toContain("hidden");
});

it("A26 paints Walk 23 Square, Pill, Rounded using each current draft in order", async () => {
  const state = section(83);
  const part = state.content.components.find((node: { type: string }) => node.type === "IconCardAnswerGrid");
  const row = db.prepare("SELECT * FROM leadgen_sections WHERE id=83").get() as unknown as StudioSectionView;
  const view = { ...row, address_validation_enabled: false, content: state.content };
  const render = engine.renderInspectorV2;
  const panel = vi.spyOn(engine, "renderInspectorV2").mockImplementation(ctx => render(ctx, { entries: ["part-choice"] }));
  let html: string;
  try {
    html = renderSectionStudio(view, { status: "ok", publishable: true, required_fields_total: 1,
      required_mapped_total: 1, required_missing_total: 0 }, "", false, 0, true, [],
    { sectionPublicId: row.public_id, live: true, quoteId: 16 });
  } finally { panel.mockRestore(); }
  const document = miniDocument('<html><body>' + html + '<script id="lg-section-data" type="application/json">' +
    JSON.stringify(view).replace(/</g, "\\u003c") + "</script></body></html>");
  const window = { location: { search: "?inspector=2", href: "https://studio.example/" }, addEventListener() {} };
  const stop = SECTION_STUDIO_SCRIPT.indexOf("  // --- first paint");
  const client = runInNewContext(SECTION_STUDIO_SCRIPT.slice(0, stop) +
    "return { select: selectComponent, draft: window.__LG_INSPECTOR__.studio.draftSection }; }());",
    { document, window, URL, URLSearchParams, setTimeout() {}, clearTimeout() {}, fetch: async () => Response.json({}) });
  client.select(part.question_id);
  for (const [choice, corners, radius] of [["Square", "sharp", "0"], ["Pill", "pill", "20px"], ["Rounded", "rounded", "8px"]]) {
    document.querySelector('[data-insp-control="part-choice/style/corners"] [data-insp-option="' + choice + '"]')!.click();
    const draft = client.draft();
    expect(draft.content.components.find((n: { question_id: string }) => n.question_id === part.question_id)?.design_overrides.corners).toBe(corners);
    const result = await preview(83, { content_json: draft.content });
    expect(result.html.includes("border-radius:" + radius)).toBe(true);
  }
});

it("A26 drops a late Walk 23 paint while the newer corner is waiting for its response", () => {
  const row = section(83);
  const script = buildSectionStudioScript(true, undefined, false, false, true, {
    live: true, sectionPublicId: row.public_id, quoteId: 16,
  }, true);
  const gate = script.match(/  function acceptCanvasPaint\(rev\) \{[\s\S]+?\n  \}/)![0];
  const accept = runInNewContext(gate + "\nacceptCanvasPaint", { canvasModelRev: 3, canvasShownRev: 1 });
  expect(accept(2)).toBe(false);
  expect(accept(3)).toBe(true);
});

it("A38 Play supplies the checkout pack an unsigned offer without a network connection", async () => {
  const sectionPreview = await preview(82, { runtime: true, studio_preview: false, studio_play: true, frame_context: null });
  const source = section(82).content.components.find((n: { type: string }) => n.type === "Checkout").props.source;
  const scope = { Response, fetch: vi.fn() };
  runInNewContext("(" + installPlayOffers.toString() + ")(offers)", Object.assign(scope, { offers: sectionPreview.studio_offers }));
  const response = await scope.fetch("/lg/dyn/l8/offer", { body: JSON.stringify({ source }) });
  expect(response.status).toBe(200);
  const answer = await response.json();
  expect(answer.ticket).toBe("");
  expect(answer.products.map((p: { name: string }) => p.name)).toContain("4-Week");
  expect((await scope.fetch("/lg/dyn/l8/offer?reached=1")).status).toBe(404);
});

it("REVIEW Studio skips a corrupt checkout section before Walk 38 and still resolves the popup price", async () => {
  const bad = '{"components":[{"type":"Checkout"';
  db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE id = 84").run(bad);
  const p2 = await preview(113);
  expect(p2.html.match(/\$[\d.]+/g)).toEqual(["$9.29"]);
  expect(db.prepare("SELECT content_json FROM leadgen_sections WHERE id=84").get()).toMatchObject({ content_json: bad });
});

it("A38 Walk 42 saves an optional comparison in offer cents and shows the discount beside the existing badge", async () => {
  const state = section(102);
  const part = state.content.components.find((node: { type: string }) => node.type === "Checkout");
  const draft = structuredClone(part);
  draft.props.items.reset_bundle.compare_at_cents = 4800;
  expect(validateCheckout(draft)).toEqual([]);
  await savePart(102, state.content, part, draft);
  for (const viewport of ["mobile", "desktop"]) {
    const screen = await preview(102, { viewport });
    const rows = miniDocument(screen.html).querySelectorAll("[data-l9-priced] [data-l9-preview-plan]");
    expect(rows).toHaveLength(3);
    expect(rows[0]!.querySelector("s")?.textContent).toBe("$48");
    expect(rows[0]!.textContent).toContain("BEST VALUE");
    expect(rows[0]!.textContent).toContain("38% OFF");
    expect(rows[0]!.textContent).toContain("$30");
    expect(rows[1]!.querySelector("s")).toBeNull();
  }
  for (const invalid of [-1, 0, 1.1, "4800", 1e20]) {
    draft.props.items.reset_bundle.compare_at_cents = invalid;
    expect(validateCheckout(draft).some(issue => issue.path.endsWith(".compare_at_cents"))).toBe(true);
  }
});


it("A38 Walk 42 edits the bundle comparison, reloads it and clears only that field", async () => {
  const first = await openAddon(102);
  const input = ({ document }: typeof first) => document.querySelector(
    '[data-insp-control="part-addon-offer/content/compare-at-price"] input[data-l9-compare-at="reset_bundle"]')!;
  expect(first.client.collect(first.part)).toEqual({ changed: false, record: first.part });
  expect(input(first)).toBeTruthy();
  expect(input(first).value).toBe("");
  input(first).value = "48";
  input(first).fire("input");
  const saved = first.client.collect(first.part).record;
  const expected = structuredClone(first.part);
  expected.props.items.reset_bundle.compare_at_cents = 4800;
  expect(saved).toEqual(expected);
  await savePart(102, first.state.content, first.part, saved);
  const again = await openAddon(102);
  expect(input(again).value).toBe("48");
  expect(again.client.collect(again.part)).toEqual({ changed: false, record: again.part });
  input(again).value = "";
  input(again).fire("change");
  expect(again.client.collect(again.part).record).toEqual(first.part);
});

const badgeLook = { chip: { "box.fill.colour": "#ffedd5", "text.colour": "#c2410c" } };

it("Y2 A38 Walk 42 saves badge and text colours plus whole amounts and reopens all three controls", async () => {
  const first = await openAddon(102);
  const field = (view: typeof first, key: string) => view.document.querySelector('[data-insp-control="part-addon-offer/style/' + key + '"]')!;
  const compare = first.document.querySelector('[data-l9-compare-at="reset_bundle"]')!;
  compare.value = "48";
  compare.fire("input");
  for (const [key, value] of [["badge-colour", "#FFEDD5"], ["badge-text-colour", "#C2410C"]] as const) {
    const input = field(first, key)?.querySelector("[data-insp-hex]");
    expect(input, key).toBeTruthy();
    input!.value = value;
    input!.fire("change");
  }
  field(first, "whole-amounts").querySelector('[data-insp-option="Hide decimals"]')!.click();
  const saved = first.client.collect(first.part).record;
  expect(saved.props.plan_cards_look).toEqual({ badge_colour: "own_ffedd5", badge_text_colour: "own_c2410c", hide_zero_decimals: true });
  expect(saved.props.items.reset_bundle.compare_at_cents).toBe(4800);
  await savePart(102, first.state.content, first.part, saved, {
    ...saved, props: { ...saved.props, plan_cards_look: { hide_zero_decimals: true } }, look: badgeLook,
  });
  const again = await openAddon(102);
  expect(again.client.collect(again.part)).toEqual({ changed: false, record: { ...saved, look: badgeLook } });
  expect(field(again, "badge-colour").querySelector("[data-insp-hex]")!.value).toBe("#FFEDD5");
  expect(field(again, "badge-text-colour").querySelector("[data-insp-hex]")!.value).toBe("#C2410C");
  expect(field(again, "whole-amounts").querySelector('[aria-pressed="true"]')!.textContent).toBe("Hide decimals");
  const browser = await (await import("playwright")).chromium.launch();
  onTestFinished(() => browser.close());
  const page = await browser.newPage({ javaScriptEnabled: false });
  await page.route("**/*", route => route.abort());
  for (const viewport of ["mobile", "desktop"]) {
    const { html, css } = await preview(102, { viewport });
    const rows = miniDocument(html).querySelectorAll("[data-l9-preview-plan]");
    expect(rows.map(row => row.textContent.match(/\$[\d.]+/g)?.at(-1))).toEqual(["$48", "$24", "$24"]);
    expect(rows[0]!.textContent).toContain("$30");
    expect(rows[0]!.textContent).not.toContain("$30.00");
    expect(rows[0]!.querySelector("[data-l9-badge]")!.textContent).toBe("38% OFF");
    await page.setViewportSize({ width: viewport === "mobile" ? 390 : 1280, height: 900 });
    await page.setContent(`<style>${css}</style>${html}`);
    const badge = 'getComputedStyle(document.querySelector("[data-l9-preview-plan] [data-l9-badge]"))';
    expect(await page.evaluate(badge + ".backgroundColor")).toBe("rgb(255, 237, 213)");
    expect(await page.evaluate(badge + ".color")).toBe("rgb(194, 65, 12)");
  }
  for (const field of ["badge_text_colour", "hide_zero_decimals"]) {
    const bad = { ...saved, props: { ...saved.props, plan_cards_look: { [field]: "url(invalid)" } } };
    expect(validateCheckout(bad).some(issue => issue.path.endsWith("." + field))).toBe(true);
  }
  for (const key of ["badge-colour", "badge-text-colour"]) {
    const select = field(again, key).querySelector("select")!;
    select.value = select.querySelector("[data-insp-absent]")!.value;
    select.fire("change");
  }
  field(again, "whole-amounts").querySelector('[data-insp-option="Show decimals"]')!.click();
  const cleared = again.client.collect(again.part).record;
  const expected = structuredClone(first.part);
  expected.props.items.reset_bundle.compare_at_cents = 4800;
  expect(cleared).toEqual({ ...expected, look: badgeLook });
  await savePart(102, again.state.content, again.part, cleared, expected);
  expect((await preview(102)).html).toContain("$30.00");
});

it("Y2 A38 Walk 42 applies the badge colours to the existing badge without a comparison", async () => {
  const state = section(102);
  const part = state.content.components.find((node: { type: string }) => node.type === "Checkout");
  const draft = structuredClone(part);
  draft.props.plan_cards_look = { badge_colour: "own_ffedd5", badge_text_colour: "own_c2410c" };
  await savePart(102, state.content, part, draft, {
    ...draft, props: { ...draft.props, plan_cards_look: {} }, look: badgeLook,
  });
  const { html } = await preview(102);
  const plan = miniDocument(html).querySelector("[data-l9-preview-plan]")!;
  expect(plan.querySelector("[data-l9-badge]")?.textContent).toBe("BEST VALUE");
  expect(plan.querySelector("s")).toBeNull();
  expect(plan.textContent).toContain("$30.00");
  expect(html).toContain("color:var(--lg-dyn-ink-checkout-badge");
  expect(html).toContain("background:var(--lg-dyn-checkout-badge");
});

it("Y2 A38 Walk 42 the Play offer and visitor renderer drop only zero decimals after conversion", async () => {
  const part = section(102).content.components.find((n: { type: string }) => n.type === "Checkout");
  const play = await preview(102, { runtime: true, studio_preview: false, studio_play: true, frame_context: null });
  const answer = play.studio_offers[part.props.source.auction]!;
  const products = answer.products.filter(p => p.addon).map(p => ({ ...p, addon: false }));
  const original = structuredClone(products);
  const client = "../src/public/leadgen/dynamic/l9/client/";
  const { renderPlans } = await vi.importActual<{ renderPlans: (...args: unknown[]) => void }>(client + "plans");
  const { initOfferPage } = await vi.importActual<{ initOfferPage(quote: string): void }>(client + "offer");
  const document = miniDocument("<html><head></head><body></body></html>");
  const create = document.createElement.bind(document);
  document.createElement = tag => Object.assign(create(tag), { dataset: {} });
  vi.stubGlobal("document", document);
  try {
    vi.stubGlobal("location", new URL("https://example.invalid/walk"));
    initOfferPage("walk42");
    const host = Object.assign(document.createElement("div"), { dataset: { l9Look: "cards" } });
    Object.assign(host.style, { setProperty(key: string, value: string) { host.style[key] = value; } });
    const draw = (rate: number) => {
      host.textContent = "";
      const state = { key: "walk42", answer: { ...answer, products, currency: { ...answer.currency, rate } }, views: new Map() };
      renderPlans(host, part.props, state, "A", (s: string) => s);
      return host.querySelectorAll("[data-l9-price]").map(n => n.textContent);
    };
    expect(draw(1)).toEqual(["$30.00", "$24.00", "$24.00"]);
    part.props.plan_cards_look = { badge_colour: "own_ffedd5", badge_text_colour: "own_c2410c", hide_zero_decimals: true };
    part.props.items.reset_bundle.compare_at_cents = 4800;
    expect(draw(1)).toEqual(["$30", "$24", "$24"]);
    expect(host.querySelector("[data-l9-badge]")?.textContent).toBe("38% OFF");
    expect(host.style["--lg-dyn-checkout-badge"]).toBe("#ffedd5");
    expect(host.style["--lg-dyn-ink-checkout-badge"]).toBe("#c2410c");
    expect(draw(1.25)).toEqual(["$37.50", "$30", "$30"]);
    expect(products).toEqual(original);
    expect(products.map(p => p.regular_cents).sort()).toEqual([2400, 2400, 3000, 3000]);
    expect(products.filter(p => part.props.products.includes(p.key)).map(p => p.regular_cents).sort()).toEqual([2400, 2400, 3000]);
  } finally { vi.unstubAllGlobals(); vi.stubGlobal("__LG_DYN_LANES_OFF__", false); }
});
