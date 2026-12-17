// #14 Stream D: the ZIP part's "Also fill these questions" panel and the question list the server feeds it.
// D1: the real section editor serves `maps_fill_fields` (only with a quote). D2: the Studio's Maps panel, run from
// the served page in the mini DOM, hides "Suggest while typing" on a ZIP, shows the fill block with Maps on, and
// leaves the Address part exactly as it was.
import { Script } from "node:vm";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";

vi.setConfig({ testTimeout: 30_000 });
import admin from "../src/admin/router";
import { questionRuleFields, type RuleBuilderField } from "../src/admin/leadgen/rule-fields";
import { renderSectionStudio, renderStudioSeedData, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import { mintPublicId } from "../src/leadgen/ids";
import { validateSectionContent, type LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { __resetDynamicRegistryForTests, dynRuleFieldProviders, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { MiniNode, miniDocument } from "./helpers/mini-dom";
import { createDb, env, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

let db: SqliteDb;
beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([]);
  db = createDb("0084");
});
afterEach(() => {
  db.close();
  __resetDynamicRegistryForTests();
});

const zipNode = { type: "ZIPInputQuestion", question_id: "q_zip", internal_field: "zip", answer_type: "string" };
const addressNode = {
  type: "AddressAutocompleteQuestion", question_id: "q_addr", internal_field: "addr", props: { label: "Where do you live?" },
};
const zipContent = { components: [zipNode] };

function quote(name: string): number {
  return Number(db.prepare("INSERT INTO leadgen_quotes (public_id, quote_name, activity, verticals_json) VALUES (?, ?, 'quote_funnel', '[]')")
    .run(mintPublicId("quote"), name).lastInsertRowid);
}
function section(name: string, content: object): { id: number; publicId: string } {
  const publicId = mintPublicId("section");
  const row = db.prepare(`INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json)
    VALUES (?, ?, 'quote_funnel', 'life', '', ?)`).run(publicId, name, JSON.stringify(content));
  return { id: Number(row.lastInsertRowid), publicId };
}
function onQuote(quoteId: number, sectionId: number, position: number): void {
  db.prepare("INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position) VALUES (?, ?, ?)").run(quoteId, sectionId, position);
}
function onFunnel(quoteId: number, sectionId: number): void {
  const funnel = db.prepare("INSERT INTO leadgen_funnels (public_id, quote_id, funnel_name) VALUES (?, ?, 'Plan')")
    .run(mintPublicId("funnel"), quoteId).lastInsertRowid;
  const variant = db.prepare("INSERT INTO leadgen_funnel_variants (public_id, funnel_id, variant_label) VALUES (?, ?, 'A')")
    .run(mintPublicId("funnel_variant"), funnel).lastInsertRowid;
  db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position) VALUES (?, ?, 0)").run(variant, sectionId);
}
const editUrl = (publicId: string, query = "") => `/admin/leadgen/sections/${publicId}/edit${query}`;
const metaOf = (html: string) => JSON.parse(miniDocument(html).getElementById("lg-studio-meta")!.textContent) as Record<string, unknown>;

// ---- D1: the question list from the server ------------------------------------------------------------------

it("D1 allow: the real section editor of a ZIP screen lists the quote's other screens' questions by their plain labels", async () => {
  const q = quote("Health");
  const zip = section("ZIP", zipContent);
  const home = section("Home", { components: [addressNode] });
  onQuote(q, zip.id, 0);
  onQuote(q, home.id, 1);
  const fields = metaOf(await page(db, editUrl(zip.publicId, "?quote_id=" + q)))["maps_fill_fields"] as RuleBuilderField[];
  const byKey = new Map(fields.map(f => [f.internal_field, f.label]));
  expect(byKey.get("addr_city")).toBe("Where do you live? — City");
  expect(byKey.get("addr_state")).toBe("Where do you live? — State");
  expect(byKey.get("addr_zip")).toBe("Where do you live? — ZIP");
  // it is exactly what the rule pickers' question list gives for those screens
  expect(fields).toEqual(questionRuleFields([
    { id: 1, section_name: "ZIP", content_json: JSON.stringify(zipContent) },
    { id: 2, section_name: "Home", content_json: JSON.stringify({ components: [addressNode] }) },
  ]));
});

it("D1 allow: a screen reached through the quote's funnel variants counts too, and another quote's screens never do", async () => {
  const q = quote("Health");
  const other = quote("Auto");
  const zip = section("ZIP", zipContent);
  const viaFunnel = section("Home", { components: [addressNode] });
  const elsewhere = section("Car", { components: [{ type: "FreeTextQuestion", question_id: "q_car", internal_field: "car_model", answer_type: "string", props: { label: "Car model" } }] });
  onQuote(q, zip.id, 0);
  onFunnel(q, viaFunnel.id);
  onQuote(other, elsewhere.id, 0);
  const keys = ((metaOf(await page(db, editUrl(zip.publicId, "?quote_id=" + q)))["maps_fill_fields"] ?? []) as RuleBuilderField[]).map(f => f.internal_field);
  expect(keys).toContain("addr_city");
  expect(keys).not.toContain("car_model");
});

it("D1 refuse: without a quote there is no maps_fill_fields key, and the seed blob is today's, byte for byte", async () => {
  const q = quote("Health");
  const zip = section("ZIP", zipContent);
  onQuote(q, zip.id, 0);
  onQuote(q, section("Home", { components: [addressNode] }).id, 1);
  expect(metaOf(await page(db, "/admin/leadgen/sections/new"))).not.toHaveProperty("maps_fill_fields");
  // empty lists add nothing: the blob is the one the function gave before the new parameter existed
  expect(renderStudioSeedData(undefined, [], [])).toBe(renderStudioSeedData());
  expect(renderStudioSeedData()).not.toContain('"maps_fill_fields"');
  const view = studioView(zipContent);
  const summary = { status: "ok" as const, publishable: true, required_fields_total: 0, required_mapped_total: 0, required_missing_total: 0 };
  expect(renderSectionStudio(view, summary, "", false, 0, false, [], undefined, undefined, []))
    .toBe(renderSectionStudio(view, summary, "", false, 0, false, [], undefined, undefined));
  // a quote whose screens ask nothing else: still no key
  const lonely = quote("Lonely");
  const alone = section("Alone", { components: [] });
  onQuote(lonely, alone.id, 0);
  expect(metaOf(await page(db, editUrl(alone.publicId, "?quote_id=" + lonely)))).not.toHaveProperty("maps_fill_fields");
});

it("D1 best effort: if the question list cannot be read, the editor still opens, without the key", async () => {
  const q = quote("Health");
  const zip = section("ZIP", zipContent);
  onQuote(q, zip.id, 0);
  const bindings = env(db);
  const real = bindings.DB.prepare.bind(bindings.DB);
  (bindings.DB as { prepare: unknown }).prepare = (sql: string) => {
    if (sql.includes("SELECT DISTINCT s.id AS id, s.section_name")) throw new Error("boom");
    return real(sql);
  };
  const res = await admin.request("https://cms.example" + editUrl(zip.publicId, "?quote_id=" + q), {}, bindings);
  expect(res.status).toBe(200);
  expect(metaOf(await res.text())).not.toHaveProperty("maps_fill_fields");
});

it("D1 refuse (review #285): the classic editor (?inspector=1) opened WITH a quote_id never reads the question list and serves its old bytes", async () => {
  // The real lanes, as live: their rule-field providers are what make the classic editor read the quote at all.
  const lanesOff = globalThis.__LG_DYN_LANES_OFF__;
  globalThis.__LG_DYN_LANES_OFF__ = false;
  __resetDynamicRegistryForTests();
  onTestFinished(() => { globalThis.__LG_DYN_LANES_OFF__ = lanesOff; });
  const q = quote("Health");
  const zip = section("ZIP", zipContent);
  onQuote(q, zip.id, 0);
  onQuote(q, section("Home", { components: [addressNode] }).id, 1);
  const url = "https://cms.example" + editUrl(zip.publicId, "?quote_id=" + q + "&inspector=1");
  const render = async (block: boolean) => {
    const bindings = env(db);
    const real = bindings.DB.prepare.bind(bindings.DB);
    let asked = 0;
    (bindings.DB as { prepare: unknown }).prepare = (sql: string) => {
      if (sql.includes("SELECT DISTINCT s.id AS id, s.section_name")) { asked++; if (block) throw new Error("not for the classic editor"); }
      return real(sql);
    };
    const res = await admin.request(url, {}, bindings);
    expect(res.status).toBe(200);
    return { html: await res.text(), asked };
  };
  const open = await render(false);
  expect(dynRuleFieldProviders().length).toBeGreaterThan(0); // else this test proves nothing
  expect(open.asked).toBe(0);
  expect(metaOf(open.html)).not.toHaveProperty("maps_fill_fields");
  // the question list adds nothing: the same page as when it cannot be read at all (the editor before #14)
  expect(open.html).toBe((await render(true)).html);
  // the default editor, same quote: it does read it
  expect(metaOf(await page(db, editUrl(zip.publicId, "?quote_id=" + q)))).toHaveProperty("maps_fill_fields");
});

// ---- D2: the Maps panel, run from the served page -----------------------------------------------------------

function studioView(content: object): StudioSectionView {
  return {
    public_id: "section_x", section_name: "Screen", status: "draft", activity: "", vertical: "", headline_text: "Screen",
    subheadline_text: null, continue_mode: "button", address_validation_enabled: false, content: content as LeadgenSectionContent,
  };
}

// The other screen holds the Address part "addr"; the ZIP's own key and an on-screen question are listed too.
const served: RuleBuilderField[] = [
  ...questionRuleFields([{ id: 2, section_name: "Home", content_json: JSON.stringify({ components: [addressNode] }) }]),
  { internal_field: "zip", label: "Your ZIP", group: "question" },
  { internal_field: "town", label: "Town again", group: "question" },
];
const sameScreenText = { type: "FreeTextQuestion", question_id: "q_town", internal_field: "town", answer_type: "string" };
const withMaps = (node: object, maps: object) => ({ ...node, props: { ...((node as { props?: object }).props ?? {}), maps } });
const on = { enabled: true, jobs: { validate: true, auction: false, autocomplete: false } };
const ZIP_HELP = 'When the ZIP is found, these questions fill, on any screen, in funnels with "Show earlier answers in later boxes" on.';
const ADDRESS_HELP = "When the visitor picks a suggestion, these fields fill automatically. Pick an existing field or create the default one.";

// The default editor (inspector) is the only build with the new ZIP panel; `classic` is the ?inspector=1 fallback.
function open(content: { components: object[] }, mapsFillFields: readonly RuleBuilderField[] = served, classic = false) {
  const html = renderSectionStudio(studioView(content), { status: "ok", publishable: true, required_fields_total: 0,
    required_mapped_total: 0, required_missing_total: 0 }, "", false, 0, false, [],
  classic ? undefined : { sectionPublicId: "section_x", live: false, quoteId: null }, undefined, mapsFillFields);
  const data = JSON.stringify(studioView(content)).replace(/</g, "\\u003c");
  const document = miniDocument(`<html><body>${html}<script id="lg-section-data" type="application/json">${data}</script></body></html>`);
  const query = document.querySelectorAll;
  document.querySelectorAll = selector => selector.endsWith(" > *")
    ? query(selector.slice(0, -4)).flatMap(parent => parent.children) : query(selector);
  const end = SECTION_STUDIO_SCRIPT.indexOf("  // --- first paint");
  expect(end).toBeGreaterThan(0);
  const api = new Script(SECTION_STUDIO_SCRIPT.slice(0, end) + `
    return { select: selectComponent, save: collectSection, node: function (id) { return findRef(id).node; } }; }());`).runInNewContext({
    document, Event, URL, URLSearchParams, setTimeout() {}, clearTimeout() {},
    fetch: async () => Response.json({}), window: { location: { search: classic ? "?inspector=1" : "" }, addEventListener() {} },
  }) as { select(id: string): void; save(): { content_json: string }; node(id: string): { props?: { maps?: unknown } } };
  const q = (selector: string) => document.querySelector(selector)!;
  const fill = (slot: string) => q(`[data-maps-fill-slot="${slot}"]`);
  return {
    ...api, q, fill,
    autocompleteRowHidden: () => q('[data-maps-job="autocomplete"]').closest(".studio-maps-job-row")!.hidden,
    fillRowHidden: (slot: string) => fill(slot).closest("label")!.hidden,
    options: (slot: string) => fill(slot).querySelectorAll("option").map(o => [o.value, o.textContent, !!o.disabled]),
    pick(slot: string, value: string) { fill(slot).value = value; fill(slot).fire("change"); },
    saved: () => JSON.parse(api.save().content_json) as { components: Array<{ question_id: string; props?: { maps?: unknown } }> },
  };
}

beforeEach(() => {
  Object.assign(MiniNode.prototype, {
    dispatchEvent(this: MiniNode, event: Event) { return this.fire(event.type); },
  });
});
afterEach(() => { Reflect.deleteProperty(MiniNode.prototype, "dispatchEvent"); });

it("D2 allow: a ZIP with Maps on hides Suggest while typing, shows the fill block with the new line and no Street row", () => {
  const ui = open({ components: [withMaps(zipNode, on), sameScreenText] });
  ui.select("q_zip");
  expect(ui.autocompleteRowHidden()).toBe(true);
  expect(ui.q("[data-maps-fills-block]").hidden).toBe(false);
  expect(ui.q("[data-maps-fills-explainer]").textContent).toBe(ZIP_HELP);
  expect(ui.fillRowHidden("street")).toBe(true);
  for (const slot of ["city", "state", "zip"]) expect(ui.fillRowHidden(slot), slot).toBe(false);
  // the zero-job banner and the other two jobs are untouched
  expect(ui.q('[data-maps-job="validate"]').closest(".studio-maps-job-row")!.hidden).toBeFalsy();
});

it("D2 allow: the City picker offers this screen's questions, then the other screens' by their labels, never its own key or a 'create' option", () => {
  const ui = open({ components: [withMaps(zipNode, on), sameScreenText] });
  ui.select("q_zip");
  const city = ui.options("city");
  expect(city[0]).toEqual(["", "Don’t fill", false]);
  expect(city.find(o => o[0] === "addr_city")).toEqual(["addr_city", "Where do you live? — City", false]);
  const values = city.map(o => o[0]);
  expect(values).not.toContain("zip_city");               // no "create the default field"
  expect(values).not.toContain("zip");                     // the part's own key is not offered
  expect(values.filter(v => v === "town")).toHaveLength(1); // already listed from this screen: not offered twice
  expect(city.find(o => o[0] === "town")![1]).toBe("town");  // this screen's own option keeps its plain key text
  expect(city.findIndex(o => o[0] === "town")).toBeLessThan(city.findIndex(o => o[0] === "addr_city"));
  expect(city.some(o => String(o[1]).startsWith("Create"))).toBe(false);
});

it("D2 allow: picking another screen's City saves fills.city, validates, and a stored 'Suggest while typing' is not rewritten", () => {
  const ui = open({ components: [withMaps(zipNode, { enabled: true, jobs: { validate: true, auction: true, autocomplete: true } })] });
  ui.select("q_zip");
  ui.pick("city", "addr_city");
  const content = ui.saved();
  expect(content.components[0]!.props!.maps).toEqual({
    enabled: true, jobs: { validate: true, auction: true, autocomplete: true }, fills: { city: "addr_city" },
  });
  expect(validateSectionContent(content).errors).toEqual([]);
  // the same, starting from jobs the way D3 toggles them
  const fresh = open({ components: [withMaps(zipNode, { enabled: true, jobs: { validate: true, auction: true, autocomplete: false } })] });
  fresh.select("q_zip");
  fresh.pick("city", "addr_city");
  fresh.pick("state", "addr_state");
  expect(fresh.saved().components[0]!.props!.maps).toEqual({
    enabled: true, jobs: { validate: true, auction: true, autocomplete: false }, fills: { city: "addr_city", state: "addr_state" },
  });
});

it("D2 allow: a stored pick from another screen stays selected; a key nobody has any more shows as missing; a taken one is not offered twice", () => {
  const stored = withMaps(zipNode, { ...on, fills: { city: "addr_city", state: "gone_field", zip: "addr_zip" } });
  const ui = open({ components: [stored] });
  ui.select("q_zip");
  expect(ui.fill("city").querySelectorAll("option").find(o => (o as unknown as { selected: boolean }).selected)!.value).toBe("addr_city");
  expect(ui.options("state").find(o => o[0] === "gone_field")![1]).toBe("gone_field (missing)");
  // City already holds addr_city, so State sees it, named, and cannot pick it
  expect(ui.options("state").find(o => o[0] === "addr_city")).toEqual(["addr_city", "Where do you live? — City — already filled by City", true]);
});

it("D2 allow: without the server's list, a ZIP's picker is this screen's own options only", () => {
  const ui = open({ components: [withMaps(zipNode, on), sameScreenText] }, []);
  ui.select("q_zip");
  expect(ui.options("city").map(o => o[0])).toEqual(["", "town"]);
  expect(ui.q("[data-maps-fills-block]").hidden).toBe(false);
});

it("D2 refuse: Maps off on a ZIP shows no fill block", () => {
  const ui = open({ components: [zipNode, sameScreenText] });
  ui.select("q_zip");
  expect(ui.q("[data-maps-fills-block]").hidden).toBe(true);
  const off = open({ components: [withMaps(zipNode, { enabled: false, jobs: { validate: true } })] });
  off.select("q_zip");
  expect(off.q("[data-maps-fills-block]").hidden).toBe(true);
});

it("D2 refuse: the Address part keeps Suggest while typing, its Street row, its old help line and its old picker", () => {
  const addr = { ...addressNode, props: { label: "Where do you live?", maps: { enabled: true, jobs: { validate: false, auction: false, autocomplete: true } } } };
  const ui = open({ components: [addr, sameScreenText] });
  ui.select("q_addr");
  expect(ui.autocompleteRowHidden()).toBeFalsy();
  expect(ui.q("[data-maps-fills-block]").hidden).toBe(false);
  expect(ui.q("[data-maps-fills-explainer]").textContent).toBe(ADDRESS_HELP);
  for (const slot of ["street", "city", "state", "zip"]) expect(ui.fillRowHidden(slot), slot).toBeFalsy();
  const city = ui.options("city");
  expect(city.map(o => o[0])).toEqual(["", "addr_city", "town"]);          // "create the default field", then this screen only
  expect(city[1]![1]).toBe('Create "addr_city"');
  // the other screens' questions are never offered on an Address, and it needs the job, not just Maps on
  expect(city.some(o => String(o[1]).includes("Where do you live?"))).toBe(false);
  const noJob = open({ components: [{ ...addr, props: { ...addr.props, maps: on } }] });
  noJob.select("q_addr");
  expect(noJob.q("[data-maps-fills-block]").hidden).toBe(true);
  expect(noJob.autocompleteRowHidden()).toBeFalsy();
});

it("D2 refuse: moving from a ZIP to an Address and back restores each part's own panel", () => {
  const addr = { ...addressNode, props: { maps: { enabled: true, jobs: { validate: false, auction: false, autocomplete: true } } } };
  const ui = open({ components: [withMaps(zipNode, on), addr, sameScreenText] });
  ui.select("q_zip");
  expect([ui.autocompleteRowHidden(), ui.fillRowHidden("street"), ui.q("[data-maps-fills-explainer]").textContent]).toEqual([true, true, ZIP_HELP]);
  ui.select("q_addr");
  expect([!!ui.autocompleteRowHidden(), !!ui.fillRowHidden("street"), ui.q("[data-maps-fills-explainer]").textContent]).toEqual([false, false, ADDRESS_HELP]);
  expect(ui.options("street").some(o => String(o[1]).startsWith("Create"))).toBe(true);
  ui.select("q_zip");
  expect([ui.autocompleteRowHidden(), ui.fillRowHidden("street"), ui.q("[data-maps-fills-explainer]").textContent]).toEqual([true, true, ZIP_HELP]);
});

it("D2 refuse: the classic editor (?inspector=1) keeps a ZIP's Suggest while typing, Street row, old help line and old picker", () => {
  const zipOn = withMaps(zipNode, { enabled: true, jobs: { validate: true, auction: false, autocomplete: true } });
  const ui = open({ components: [zipOn, sameScreenText] }, served, true);
  ui.select("q_zip");
  expect(ui.autocompleteRowHidden()).toBeFalsy();
  expect(ui.q("[data-maps-fills-block]").hidden).toBe(false);
  expect(ui.q("[data-maps-fills-explainer]").textContent).toBe(ADDRESS_HELP);
  expect(ui.fillRowHidden("street")).toBeFalsy();
  const city = ui.options("city");
  expect(city.map(o => o[0])).toEqual(["", "zip_city", "town"]);          // create-default, then this screen only
  // and with only Maps on (no Suggest while typing) the classic editor still shows no fill block
  const noJob = open({ components: [withMaps(zipNode, on)] }, served, true);
  noJob.select("q_zip");
  expect(noJob.q("[data-maps-fills-block]").hidden).toBe(true);
});
