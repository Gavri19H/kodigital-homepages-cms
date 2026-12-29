import { runInNewContext } from "node:vm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { dynLibraryTiles } from "../src/admin/leadgen/dynamic/slots";
import { studioDynLibraryGroups, studioDynTilesByGroup } from "../src/admin/leadgen/dynamic/studio-slots";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { LEADGEN_PREVIEW_SIM_STATES } from "../src/admin/leadgen/preview-sim";
import { ADD_PART_TYPES, searchParts } from "../src/admin/leadgen/studio/add-part";
import { module as play } from "../src/admin/leadgen/studio/play";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import { validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { compareOption, showAsOption, stickOption } from "../src/public/leadgen/dynamic/l3/options";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { mapsNotices } from "./helpers/studio-maps-notices";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { addSite, call, createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

const api = "/api/admin/leadgen";
const ctx = { sectionPublicId: null, quoteId: null, live: false };
const summary = { status: "ok" as const, publishable: true, required_missing_total: 0, required_mapped_total: 0, required_fields_total: 0 };
const view: StudioSectionView = { public_id: null, section_name: "Screen", headline_text: "Screen", subheadline_text: null,
  status: "draft", activity: "quote_funnel", vertical: "finance", content: { components: [] }, continue_mode: "button", address_validation_enabled: false };
type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
type Studio = {
  state(): { public_id: string | null; content: LeadgenSectionContent };
  selected(): LeadgenComponentNode | null;
  applyMediaPick(key: string): void;
};
type Entity = { id: number; public_id: string };
type Quote = Entity & { funnels: { variants: Entity[] }[] };

beforeAll(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); ensureDynamicRegistered(); });
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });

// Run the shipped Studio insert, selection, picture picker and Recent handlers.
function palette(sectionId: string | null, fetch: Fetch) {
  const section = { ...view, public_id: sectionId };
  const page = miniDocument(renderSectionStudio(section, summary, "", false, 0, false, [], { ...ctx, sectionPublicId: sectionId }));
  const document = miniDocument('<html><body><script type="application/json" id="lg-section-data">' + JSON.stringify(section) + '</script></body></html>');
  for (const selector of [...mapsNotices, '[data-studio-module="add-part"]', '[data-studio-library]', '#lg-component-seeds', '#lg-studio-meta']) {
    document.body!.appendChild(page.querySelector(selector)!);
  }
  const confirm = vi.fn((_notice: string) => false);
  // The way without a question window (the small page has one now); the window itself is pressed in Chromium, dyn-t118-lake.
  Object.assign(document.querySelector("[data-part-card-confirm]") ?? {}, { showModal: undefined });
  const inspector = runInNewContext(SECTION_STUDIO_SCRIPT + "\nwindow.__LG_INSPECTOR__", {
    document, window: { document, location: {}, fetch, confirm, addEventListener() {} }, fetch, setTimeout() {}, clearTimeout() {},
  }) as { studio: Studio; seedNewPart(type: string): object };
  const get = (selector: string) => document.querySelector(selector)!;
  const tile = (id: string) => get(`[data-part-group] [data-part-id="${id}"]`);
  function search(term: string) {
    const input = get("[data-part-search]");
    input.value = term;
    input.fire("input");
    return get("[data-part-results] [data-part-id]");
  }
  return { get, search, tile, confirm, inspector, studio: inspector.studio };
}

it("groups every registered dynamic tile under its real catalogue entry while keeping the classic palette and island byte-identical", () => {
  const classic = renderSectionStudio(view, summary, "", false, 0);
  const script = String(SECTION_STUDIO_SCRIPT);
  const legacy = studioDynLibraryGroups();
  const groups = studioDynTilesByGroup();
  expect(Object.keys(groups)).toEqual([...new Set(CATALOGUE.filter(e => e.kind === "part" && !e.inside && !e.readOnly).map(e => e.group))]);
  const all = Object.values(groups).flat();
  expect(all).toHaveLength(dynLibraryTiles().length);
  expect(all.length).toBeGreaterThan(0);
  for (const tile of dynLibraryTiles()) {
    const result = searchParts(tile.label)[0]!;
    const entry = CATALOGUE.find(e => e.id === result.entryId)!;
    expect(ADD_PART_TYPES[entry.id]!.type).toBe(tile.defaultType);
    expect(groups[entry.group]).toContain(tile);
  }
  expect(legacy).toEqual([{ key: "dynamic", label: "Dynamic", defaultOpen: false,
    subcopy: "Animations, visuals, checkout and more — styled by the theme", tiles: dynLibraryTiles() }]);
  expect(renderSectionStudio(view, summary, "", false, 0)).toBe(classic);
  expect(SECTION_STUDIO_SCRIPT).toBe(script);
  expect(classic).toContain('id="lg-dependency-answers"');
  expect(classic + script).not.toMatch(/data-sample-questions|data-play-state|A card brings in shared fixes/);
  expect(classic + script).not.toMatch(/visitors see the card there|Visitors see it once you save/);
});

it("inserts the five catalogue tiles with the smallest validated option group, keeping independent inspector seeds", () => {
  const ui = palette(null, async () => Response.json({ items: [] }));
  // Another new-part seed shares props.dyn with the presentation selected by the tile.
  ui.inspector.seedNewPart = () => ({ dyn: { name: "New part" } });
  const right = "pictures/right.webp";
  const cases = [
    { query: "before/after", id: "part-beforeafter", type: "ImageBlock", group: compareOption, value: { right } },
    { query: "group", id: "part-group", type: "Stack" },
    { query: "carousel", id: "part-slides", type: "Stack", group: showAsOption, value: { mode: "slides" } },
    { query: "faq", id: "part-foldout", type: "Stack", group: showAsOption, value: { mode: "collapsible" } },
    { query: "sticky", id: "part-sticky", type: "Stack", group: stickOption, value: { to: "bottom" } },
  ];
  ui.get('[data-part-where="end"]').click();
  for (const { query, id, type, group, value } of cases) {
    const entry = CATALOGUE.find(e => e.id === id)!;
    for (const word of entry.find.split(" ")) expect(searchParts(word).some(r => r.entryId === id)).toBe(true);
    expect(searchParts(query)[0]).toEqual({ entryId: id, name: entry.name, group: entry.group });
    expect(ui.tile(id).closest("[data-part-group]")!.getAttribute("data-part-group")).toBe(entry.group);
    const first = ui.search(query);
    expect(first.getAttribute("data-part-id")).toBe(id);
    ui.get("[data-part-search]").fire("keydown", { key: "Enter" });
    if (group === compareOption) {
      expect(ui.studio.state().content.components).toHaveLength(0);
      ui.studio.applyMediaPick(right);
    }
    const node = ui.studio.selected()!;
    expect(node.type).toBe(type);
    const dyn = node.props!.dyn as Record<string, unknown>;
    expect(dyn).toEqual(group ? { name: "New part", [group.key]: value } : { name: "New part" });
    if (group) {
      expect(group.forTypes).toContain(node.type);
      expect(group.validate(dyn[group.key], node)).toEqual([]);
      expect(group.project(dyn[group.key], node)).toEqual(value);
    }
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  }
  expect(ui.studio.state().content.components).toHaveLength(cases.length);
});

let db: SqliteDb;
async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await call(db, method, api + path, body);
  expect(res.status, path + " " + JSON.stringify(res.json.fields)).toBe(method === "POST" ? 201 : 200);
  return res.json as T;
}
function createSection(key: string) {
  return request<Entity>("POST", "/sections", { section_name: key, headline_text: key, activity: "quote_funnel", vertical: "finance",
    content_json: { components: [{ type: "TwoButtonYesNo", question_id: key, internal_field: key, answer_type: "boolean" }, { type: "ContinueButton", question_id: "continue" }] } });
}
async function makeLive(shared: Entity, current: Entity) {
  const quote = await request<Quote>("POST", "/quotes", { quote_name: "Sample tools", activity: "quote_funnel", verticals: ["finance"] });
  await request("PUT", `/quotes/${quote.id}/shared-page`, { sections: [{ section_id: shared.id }] });
  const variant = quote.funnels[0]!.variants[0]!;
  await request("PUT", `/variants/${variant.id}`, { sections: [{ section_id: current.id }] });
  await request("PUT", `/quotes/${quote.id}/activation/main`, { enabled: true, slug: "sample-tools" });
  return variant;
}

describe.skipIf(!hasSqlite)("the Studio modules with the real admin routes", () => {
  beforeEach(() => { db = createDb(); addSite(db, "main", "Main", "finance"); });
  afterEach(() => db.close());

  it("reads current usage before adding Card from search, Recent and drag, and keeps cancellation out of the model", async () => {
    const section = await createSection("current");
    const replies: number[] = [];
    const ui = palette(section.public_id, async (url, init) => {
      const reply = await admin.request(url, init, env(db));
      if (url === api + "/sections/" + section.public_id + "/usage" && init?.cache === "no-store") {
        replies.push((await reply.clone().json() as { live_funnels: number }).live_funnels);
      }
      return reply;
    });
    ui.search("Card").click();
    await vi.waitFor(() => expect(ui.studio.selected()?.type).toBe("CardPanel"));
    expect(ui.confirm).not.toHaveBeenCalled();
    const original = structuredClone(ui.studio.state().content);
    await makeLive(await createSection("entry"), section);
    ui.get('#lg-add-recent-panel [data-part-id="part-card"]').click();
    const notice = "Live in 1 funnel. Visitors see it once you save.";
    await vi.waitFor(() => expect(ui.confirm).toHaveBeenCalledWith(notice));
    expect(ui.studio.state().content).toEqual(original);

    const tile = ui.tile("part-card");
    const transfer = { setData: vi.fn(), effectAllowed: "" };
    // A native transfer must carry no Card until usage is known.
    const cold = tile.fire("dragstart", Object.assign({ dataTransfer: transfer }, { defaultPrevented: false }));
    expect(cold.defaultPrevented).toBe(true);
    await vi.waitFor(() => expect(ui.get("[data-part-count]").textContent).toContain("Drag the card"));
    const drag = () => tile.fire("dragstart", Object.assign({ dataTransfer: transfer }, { defaultPrevented: false }));
    expect(drag().defaultPrevented).toBe(true);
    expect(transfer.setData).not.toHaveBeenCalled();
    expect(ui.studio.state().content).toEqual(original);
    ui.confirm.mockReturnValue(true);
    ui.get('[data-part-search]').fire("keydown", { key: "Enter" });
    await vi.waitFor(() => expect(ui.studio.state().content.components).toHaveLength(2));
    expect(replies).toEqual([0, 1, 1, 1]);
    expect(ui.confirm.mock.calls).toEqual([[notice], [notice], [notice]]);
  });

  it("retains the model when usage is unavailable and retries the add from the same tile", async () => {
    const section = await createSection("retry");
    let unavailable = true;
    const fetch: Fetch = async (url, init) => {
      if (unavailable && url.endsWith("/usage") && init?.cache === "no-store") {
        unavailable = false;
        return Response.json({ usage: {} });
      }
      return admin.request(url, init, env(db));
    };
    const ui = palette(section.public_id, fetch);
    ui.tile("part-card").click();
    // The count is hidden in Studio. Chromium checks the painted line in T118.
    const panel = ui.get('[data-studio-module="add-part"]');
    await vi.waitFor(() => {
      const lines = panel.querySelectorAll("*").filter(el =>
        !el.closest("[data-part-count],script,style,[hidden]") && !el.children.length
      ).map(el => el.textContent.trim()).filter(Boolean);
      expect(lines).toContain("Live check failed. Try again.");
    });
    expect(ui.studio.state().content.components).toHaveLength(0);
    ui.tile("part-card").click();
    await vi.waitFor(() => expect(ui.studio.selected()?.type).toBe("CardPanel"));
    expect(ui.confirm).not.toHaveBeenCalled();
  });

  it("applies the classic parser's typed answer object to Play and all six real preview states", async () => {
    const variant = await makeLive(await createSection("earlier"), await createSection("later"));
    const content: LeadgenSectionContent = { components: [{ type: "Stack", question_id: "nested", children: [
      { type: "QuestionHeadline", question_id: "intro", props: { text: "About you" } },
      { type: "ButtonAnswerGroup", question_id: "pick", internal_field: "age_band", props: { label: "Age group" },
        choices: [{ label: "40–49", value: "mid", analytics_id: "middle" }, { label: "50+", value: "older", analytics_id: "older" }] },
      { type: "TwoButtonYesNo", question_id: "covered", internal_field: "insured", props: { label: "Have cover?", noLabel: "Not yet" } },
      { type: "NumberInputQuestion", question_id: "number", internal_field: "weight", props: { label: "Current weight" } },
      { type: "FreeTextQuestion", question_id: "zip", internal_field: "postal", props: { label: "Postal <code>" } },
      { type: "MultiChoiceCardGroup", question_id: "interests", internal_field: "choices", props: { label: "Interests" },
        choices: [{ label: "One", value: 1, analytics_id: "one" }, { label: "Two", value: "two", analytics_id: "two" }] },
      { type: "NameFieldsGroup", question_id: "who", props: { label: "Your name", fields: ["given", "family"] } },
      { type: "NumberRangeQuestion", question_id: "rangeq", internal_field: "budget",
        props: { label: "Budget", min: 0, max: 100, slider_type: "from_to" } },
      { type: "AddressAutocompleteQuestion", question_id: "address", internal_field: "address",
        props: { label: "Address", fields: [{ field: "zip", mode: "manual" }] } },
      { type: "QuestionHeadline", question_id: "contact_title", props: { text: "How can we reach you?" } },
      { type: "FreeTextQuestion", question_id: "contact", internal_field: "contact_method" },
    ] }] };
    const before = structuredClone(content);
    renderSectionStudio({ ...view, content }, summary, "", false, 0);
    const classicScript = String(SECTION_STUDIO_SCRIPT);
    const document = miniDocument(play.html(ctx) + '<textarea id="lg-dependency-answers"></textarea><div class="studio-cell-canvas"></div>' +
      '<div data-studio-module="preview"><select data-preview-version><option value="' + variant.public_id + '">A</option></select></div>');
    const get = (selector: string) => document.querySelector(selector)!;
    const studio = { state: () => ({ public_id: null, content }), draftSection: () => ({ content }), on() {} };
    const bodies: Array<{ runtime?: boolean; sim?: { state?: string; answers?: unknown } }> = [];
    runInNewContext(play.script, {
      document, AbortController, DOMParser: class { parseFromString(html: string) { return miniDocument(html); } },
      window: { addEventListener() {}, __LG_INSPECTOR__: {
        module(_key: string, impl: { mount(root: MiniNode, s: typeof studio): void }) { impl.mount(document.root, studio); },
      }, fetch: async (url: string, init: RequestInit) => {
        const response = await admin.request(url, init, env(db));
        expect(response.status, JSON.stringify(await response.clone().json()).slice(0, 180)).toBe(200);
        if (init.body) bodies.push(JSON.parse(String(init.body)));
        return response;
      } },
    });
    const frame = () => get(".studio-play-surface iframe");
    get("#lg-test-tools-tab").click();
    await vi.waitFor(() => expect(frame(), get("[data-sample-status]").textContent).toBeTruthy());
    expect(frame().getAttribute("title")).toBe("Test tools preview");
    const catalogue = CATALOGUE.find(e => e.id === "fn-preview")!.controls.filter(c => c.tab === "Test tools");
    expect(get("legend").textContent).toBe(catalogue.find(c => c.t === "chips")!.label);
    expect(document.querySelectorAll("[data-play-state]").map(el => el.textContent))
      .toEqual(catalogue.find(c => c.t === "chips")!.options!.map(o => o.label));
    expect(document.querySelectorAll("thead th").map(el => el.textContent)).toEqual(catalogue.find(c => c.t === "table")!.cols);
    expect(document.querySelectorAll("[data-sample-questions] th").map(el => el.textContent))
      .toEqual(["Age group", "Have cover?", "Current weight", "Postal <code>", "Interests", "Your name", "Budget", "Address", "How can we reach you?"]);
    const field = (key: string) => get(`[data-sample-field="${key}"]`);
    const pick = (key: string, label: string) => {
      const select = field(key);
      select.value = select.querySelectorAll("option").find(o => o.textContent === label)!.value;
    };
    pick("age_band", "40–49");
    pick("insured", "Not yet");
    field("weight").value = "0";
    field("postal").value = "00123";
    field("given").value = "Ari";
    field("budget_max").value = "75";
    field("address_zip").value = "00462";
    for (const opt of field("choices").querySelectorAll("option")) Object.assign(opt, { selected: true });
    get("#lg-play-tab").click();
    get("#lg-test-tools-tab").click();
    await vi.waitFor(() => expect(frame()).toBeTruthy());
    expect(field("address_zip").value).toBe("00462");
    get("[data-sample-add]").click();
    const extra = get('[data-sample-extra] input[aria-label="Question"]');
    extra.value = "previous_answer";
    extra.fire("input");
    field("previous_answer").value = "false";
    await vi.waitFor(() => expect(document.querySelectorAll("#lg-sample-question-names option").map(o => o.value)).toContain("earlier"));
    get("[data-sample-add]").click();
    const earlier = document.querySelectorAll('[data-sample-extra] input[aria-label="Question"]')[1]!;
    earlier.value = "earlier";
    earlier.fire("input");
    pick("earlier", "Yes");
    get("[data-sample-apply]").click();
    await vi.waitFor(() => expect(frame()).toBeTruthy());
    const legacyInput = { value: '{"age_band":"mid","insured":false,"weight":0,"postal":"00123","choices":[1,"two"],"given":"Ari","budget_max":75,"address_zip":"00462","previous_answer":"false","earlier":true}' };
    const samples = runInNewContext(sliceFunction(classicScript, "trimStr") + "\n" + sliceFunction(classicScript, "sampleAnswers") + "\nsampleAnswers()",
      { document: { getElementById: () => legacyInput, querySelector: () => null } });
    expect(JSON.parse(get("#lg-dependency-answers").value)).toEqual(samples);
    for (const state of LEADGEN_PREVIEW_SIM_STATES) {
      get(`[data-play-state="${state}"]`).click();
      await vi.waitFor(() => expect(frame()).toBeTruthy());
      expect(get('[data-play-state][aria-pressed="true"]').getAttribute("data-play-state")).toBe(state);
      expect(bodies.at(-1)?.sim).toEqual({ state, answers: samples });
      if (state === "selected") expect(frame().getAttribute("srcdoc")).toContain('aria-checked="true"');
    }
    get("#lg-play-tab").click();
    get("[data-play-screen]").click();
    await vi.waitFor(() => expect(bodies.at(-1)?.runtime).toBe(true));
    expect(bodies.at(-1)?.sim).toEqual({ answers: samples });
    get('[data-play-mode="ask"]').click();
    const beforeAsk = bodies.length;
    get("[data-play-screen]").click();
    await vi.waitFor(() => expect(bodies).toHaveLength(beforeAsk + 1));
    expect(bodies.at(-1)).not.toHaveProperty("sim");
    expect(content).toEqual(before);
  });
});

function sliceFunction(script: string, name: string): string {
  const start = script.indexOf("function " + name + "(");
  expect(start).toBeGreaterThan(-1);
  const end = script.indexOf("\n  function ", start + 1);
  expect(end).toBeGreaterThan(start);
  return script.slice(start, end);
}
