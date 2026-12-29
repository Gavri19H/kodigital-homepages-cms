import { runInNewContext } from "node:vm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { LeadgenSectionApi } from "../src/admin/leadgen/db-types";
import { pushRecent, RECENT_LIMIT } from "../src/admin/leadgen/studio/add-part";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT } from "../src/admin/leadgen/ui-section-studio";
import admin from "../src/admin/router";
import type { LeadgenComponentNode, LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { addSite, call, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const api = "/api/admin/leadgen";
const summary = { status: "ok" as const, publishable: true, required_missing_total: 0, required_mapped_total: 0, required_fields_total: 0 };
type Entity = { id: number; public_id: string };
type Section = LeadgenSectionApi & { content_json: LeadgenSectionContent };
type Funnel = Entity & { variants: Entity[] };
type Quote = Entity & { funnels: Funnel[] };
type Page = { name: string | null; slots: { kind: string; candidates: { section_id: string }[] }[] };
type Storage = { getItem(key: string): string | null; setItem(key: string, value: string): void };
type Studio = {
  state(): { content: LeadgenSectionContent };
  select(qid: string): void;
  selected(): LeadgenComponentNode;
};
let db: SqliteDb;
beforeAll(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });
beforeEach(() => { db = createDb(); });
afterEach(() => db.close());

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const reply = await call(db, method, api + path, body);
  expect(reply.status, method + " " + path + " " + JSON.stringify(reply.json)).toBe(method === "POST" ? 201 : 200);
  return reply.json as T;
}

function section(name: string) {
  return request<Section>("POST", "/sections", {
    section_name: name, headline_text: name, activity: "quote_funnel", vertical: "finance",
    content_json: { components: [{ type: "Stack", question_id: "group", children: [
      { type: "TwoButtonYesNo", question_id: "answer", internal_field: "answer", answer_type: "boolean" },
      { type: "ContinueButton", question_id: "continue" },
    ] }] },
  });
}

function storage(): Storage {
  const values = new Map<string, string>();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value); } };
}

function startDrag(tile: MiniNode) {
  const values = new Map<string, string>();
  const event = { defaultPrevented: false, dataTransfer: {
    effectAllowed: "", setData: (type: string, value: string) => values.set(type, value),
    getData: (type: string) => values.get(type) ?? "",
  } };
  tile.fire("dragstart", event);
  return event;
}

// Boot the served V2 island with its own seeds, palette and canvas, as in L2-06.
function mount(current: Section, options: { quoteId?: number; storage?: Storage } = {}) {
  const view = { ...current, content: current.content_json };
  const ctx = { sectionPublicId: current.public_id, quoteId: options.quoteId ?? null, live: false };
  const rendered = miniDocument(renderSectionStudio(view, summary, "", false, 0, false, [], ctx));
  const data = JSON.stringify(view).replace(/</g, "\\u003c");
  const document = miniDocument(`<html><body><div id="lg-section-editor"></div><script type="application/json" id="lg-section-data">${data}</script></body></html>`);
  const get = (selector: string) => document.querySelector(selector)!;
  const editor = get("#lg-section-editor");
  // T230 initializes both Maps notices when the inspector boots.
  for (const selector of ["[data-studio-maps-banner]", "[data-studio-maps-job-risk-banner]",
    '[data-studio-module="add-part"]', '[data-studio-module="library-box"]', "[data-studio-library]",
    "[data-studio-canvas]", "#lg-component-seeds", "#lg-studio-meta"]) editor.appendChild(rendered.querySelector(selector)!);
  expect(document.querySelector("[data-canvas-hidden]")).toBeNull();

  const bindings = env(db);
  const calls: { method: string; path: string; status: number; sent: unknown; reply: Record<string, unknown> }[] = [];
  const fetch = async (url: string, init?: RequestInit) => {
    if (!url.startsWith(api + "/")) throw new Error("Unexpected URL " + url);
    const response = await admin.request(url, init, bindings);
    const path = url.slice(api.length);
    if (path.endsWith("/usage") || path.endsWith("/duplicate") || path.startsWith("/variants/") || path.startsWith("/sections?")) {
      calls.push({ method: init?.method ?? "GET", path, status: response.status,
        sent: init?.body ? JSON.parse(String(init.body)) : undefined, reply: await response.clone().json() });
    }
    return response;
  };
  const confirm = vi.fn((_message: string) => false);
  const studio: Studio = runInNewContext(SECTION_STUDIO_SCRIPT + "\nwindow.__LG_INSPECTOR__.studio", {
    document, window: { document, localStorage: options.storage, location: {}, confirm, addEventListener() {} },
    fetch, crypto, TextEncoder, setTimeout() {}, clearTimeout() {},
  });
  const tile = (id: string) => get(`[data-part-group] [data-part-id="${id}"]`);
  const row = (item: Entity) => get(`[data-library-section="${item.public_id}"]`);
  const recent = (inTab = true) => get(inTab ? "#lg-add-recent-panel" : "[data-part-recent-group]")
    .querySelectorAll("[data-part-id]").map(button => button.getAttribute("data-part-id"));
  const input = get("[data-part-search]");
  function search(query: string) {
    input.value = query;
    input.fire("input");
    return get("[data-part-results]").querySelectorAll("[data-part-id]");
  }
  const status = get("[data-library-status]");
  async function openLibrary() {
    get("#lg-add-library-tab").click();
    await vi.waitFor(() => expect(row(current), status.textContent).toBeTruthy());
  }
  return { document, get, studio, tile, row, recent, search, input, status, openLibrary, calls, confirm };
}

describe("fn-add-part · Recent and keyboard additions", () => {
  it("prepends once, removes older duplicates and caps the list at six without changing its input", () => {
    const stored = Object.freeze(["a", "a", "b", "c", "d", "e", "f", "g"]);
    expect(RECENT_LIMIT).toBe(6);
    expect(pushRecent(stored, "b")).toEqual(["b", "a", "c", "d", "e", "f"]);
    expect(pushRecent(stored, "z")).toEqual(["z", "a", "b", "c", "d", "e"]);
    expect(stored).toEqual(["a", "a", "b", "c", "d", "e", "f", "g"]);
  });

  it("shows Text then Button newest first in both places and remembers the last six across editors", async () => {
    const browser = storage();
    const current = await section("Recent");
    const ui = mount(current, { storage: browser });
    expect(ui.recent()).toEqual([]);
    ui.tile("part-text").click();
    ui.tile("part-button").click();
    expect(ui.recent(false)).toEqual(["part-button", "part-text"]);
    expect(ui.get("[data-part-groups]").children[0]).toBe(ui.get("[data-part-recent-group]"));
    ui.get("#lg-add-parts-tab").fire("keydown", { key: "ArrowRight" });
    expect(ui.get("#lg-add-recent-panel").hidden).toBe(false);
    expect(ui.get("#lg-add-recent-panel h3").textContent).toBe("Recent parts");
    expect(ui.recent()).toEqual(ui.recent(false));
    ui.get('#lg-add-recent-panel [data-part-id="part-text"]').click();
    expect(ui.recent()).toEqual(["part-text", "part-button"]);
    ui.get("#lg-add-parts-tab").click();
    for (const id of ["part-email", "part-name", "part-phone", "part-group", "part-divider"]) ui.tile(id).click();
    const expected = ["part-divider", "part-group", "part-phone", "part-name", "part-email", "part-text"];
    expect(ui.recent(false)).toEqual(expected);
    const reopened = mount(await section("Another editor"), { storage: browser });
    expect(reopened.recent()).toEqual(expected);
    expect(reopened.recent(false)).toEqual(expected);
    expect(reopened.studio.state().content.components).toHaveLength(1);
  });

  it("keeps working with blocked storage and records only successful insertions", async () => {
    const blocked = () => { throw new Error("Storage blocked"); };
    const ui = mount(await section("Blocked storage"), { storage: { getItem: blocked, setItem: blocked } });
    ui.get('[data-part-where="end"]').click();
    ui.tile("part-headline").click();
    ui.tile("part-text").click();
    const components = structuredClone(ui.studio.state().content.components);
    ui.tile("part-headline").click(); // Studio refuses a second bound headline.
    // Covers Reviews while its pack is pending, and all other unavailable entries.
    const disabled = ui.document.querySelectorAll('[data-part-id][aria-disabled="true"]');
    expect(disabled.length).toBeGreaterThan(0);
    for (const tile of disabled) tile.click();
    expect(ui.studio.state().content.components).toEqual(components);
    expect(ui.recent()).toEqual(["part-text", "part-headline"]);
    ui.get("#lg-add-recent-tab").click();
    ui.get('#lg-add-recent-panel [data-part-id="part-text"]').click();
    expect(ui.studio.state().content.components).toHaveLength(components.length + 1);
    expect(ui.recent(false)).toEqual(ui.recent());
  });

  it("keeps search keys inside the palette and inserts the focused match before the group, then top matches after each selection", async () => {
    const ui = mount(await section("Keyboard"));
    const bubbled = vi.fn();
    ui.document.addEventListener("keydown", bubbled);
    ui.studio.select("group");
    ui.get('[data-part-where="before"]').click();
    const [first, picture] = ui.search("pict");
    const key = (node: MiniNode, key: string) => expect(node.fire("keydown", { key }).defaultPrevented).toBe(true);
    key(ui.input, "ArrowDown");
    expect(first!.focused).toBe(true);
    key(first!, "ArrowDown");
    expect(picture!.focused).toBe(true);
    key(picture!, "ArrowUp");
    key(first!, "ArrowDown");
    key(picture!, "Enter");
    expect(ui.studio.selected().type).toBe("ImageBlock");
    expect(ui.studio.state().content.components.map(node => node.type)).toEqual(["ImageBlock", "Stack"]);
    const added = [ui.studio.selected()];
    for (const [term, id] of [["consent", "part-tick-box"], ["kicker", "part-text"], ["helper", "part-text"]] as const) {
      expect(ui.search(term)[0]?.getAttribute("data-part-id")).toBe(id);
      key(ui.input, "Enter");
      expect(ui.recent()[0]).toBe(id);
      added.push(ui.studio.selected());
      expect(ui.studio.state().content.components.slice(0, -1)).toEqual(added);
    }
    expect(ui.studio.state().content.components.map(node => node.type))
      .toEqual(["ImageBlock", "TwoButtonYesNo", "TextBlock", "TextBlock", "Stack"]);
    expect(bubbled).not.toHaveBeenCalled();
  });

  it("records a canvas drop after insertion and leaves a cancelled drag out of Recent", async () => {
    const ui = mount(await section("Canvas drop"));
    ui.studio.select("group");
    const [tile] = ui.search("helper");
    startDrag(tile!);
    tile!.fire("dragend");
    expect(ui.recent()).toEqual([]);
    const frame = miniDocument(ui.get("#lg-studio-canvas-frame").getAttribute("srcdoc")!);
    const host = frame.querySelector('[data-question-id="group"]')!;
    const surface = ui.get("#lg-studio-canvas");
    surface.appendChild(host);
    Object.assign(surface, { contains: (node: MiniNode) => surface.all().includes(node) });
    const pointer = { ...startDrag(tile!), clientY: host.getBoundingClientRect().bottom - 1 };
    host.fire("dragover", pointer);
    expect(ui.recent()).toEqual([]);
    host.fire("drop", pointer);
    expect(ui.studio.selected().type).toBe("TextBlock");
    expect(ui.recent()).toEqual(["part-text"]);
  });

  it("adds Email and Name as single Questions with the Contact starter's seeds and saves them", async () => {
    const current = await section("Individual contact fields");
    const ui = mount(current);
    ui.get('[data-part-where="end"]').click();
    const nodes = ui.studio.state().content.components;
    for (const [id, label, type] of [
      ["part-email", "Email", "EmailInputQuestion"], ["part-name", "Name fields", "NameFieldsGroup"],
    ] as const) {
      const tile = ui.tile(id);
      expect(tile.closest("[data-part-group]")?.getAttribute("data-part-group")).toBe("Parts · Questions");
      expect(tile.textContent).toBe(label);
      const length = nodes.length;
      tile.click();
      expect(nodes).toHaveLength(length + 1);
      expect(nodes.at(-1)).toBe(ui.studio.selected());
      expect(ui.studio.selected().type).toBe(type);
    }
    const path = "/sections/" + current.public_id;
    await request("PATCH", path, { content_json: ui.studio.state().content });
    expect((await request<Section>("GET", path)).content_json.components).toEqual(nodes);
    ui.tile("part-contact").click();
    const children = ui.studio.selected().children!;
    expect(children.map(node => node.type)).toEqual(["NameFieldsGroup", "EmailInputQuestion", "PhoneInputQuestion"]);
    const seed = ({ question_id, internal_field, ...rest }: LeadgenComponentNode) => rest;
    expect(seed(nodes[1]!)).toEqual(seed(children[1]!));
    expect(seed(nodes[2]!)).toEqual(seed(children[0]!));
  });
});

function quote(name: string) {
  return request<Quote>("POST", "/quotes", { quote_name: name, activity: "quote_funnel", verticals: ["finance"] });
}

const fixed = (item: Entity) => ({ kind: "fixed", section_id: item.public_id });
async function libraryFixture() {
  const destination = await quote("Receiving funnel");
  const variant = destination.funnels[0]!.variants[0]!;
  const current = await section("Current");
  const source = await section("From the library");
  const last = await section("Last screen");
  const plan = [{ name: "P1", slots: [fixed(current)] }, { name: "P2", slots: [fixed(last)] }, { name: null, slots: [] }];
  const variantPath = "/variants/" + variant.public_id;
  await request("PUT", variantPath, { pages: plan });
  const pages = async () => {
    const tree = await request<{ funnels: { active_variant_pages: Page[] }[] }>("GET", "/quotes/" + destination.public_id + "/structure");
    return tree.funnels[0]!.active_variant_pages;
  };
  return { destination, variantPath, current, source, last, plan, pages };
}

async function useInTwoLiveFunnels(source: Section) {
  addSite(db, "main", "Main", "finance");
  const live = await quote("Live quote");
  const second = await request<Funnel>("POST", "/quotes/" + live.id + "/funnels", { funnel_name: "Second funnel" });
  const placed = await section("Live question");
  await request("PUT", "/quotes/" + live.id + "/shared-page", { sections: [{ section_id: source.id }] });
  for (const funnel of [live.funnels[0]!, second]) {
    await request("PUT", "/variants/" + funnel.variants[0]!.id, { sections: [{ section_id: placed.id }] });
  }
  const link = await request<{ enabled: boolean }>("PUT", "/quotes/" + live.id + "/activation/main", { enabled: true, slug: "live" });
  expect(link.enabled).toBe(true);
}

describe("fn-library · Add it as", () => {
  it("defaults to a copy and places the duplicate handler's new public ID between the authored screens", async () => {
    const f = await libraryFixture();
    await useInTwoLiveFunnels(f.source);
    const path = "/sections/" + f.source.public_id;
    const original = await request<Section>("GET", path);
    const ui = mount(f.current, { quoteId: f.destination.id });
    await ui.openLibrary();
    expect(ui.get(".studio-library-modes legend").textContent).toBe("Add it as");
    expect(ui.get('[data-library-mode="copy"]').getAttribute("aria-pressed")).toBe("true");
    expect(ui.get('[data-library-mode="copy"]').textContent).toBe("A copy for this funnel");
    expect(ui.calls.find(c => c.path.startsWith("/sections?"))?.reply.items).toContainEqual(expect.objectContaining({ public_id: f.source.public_id }));
    ui.row(f.source).click();
    ui.row(f.source).click();
    await vi.waitFor(() => expect(ui.status.textContent).toBe("Screen added."));
    const writes = ui.calls.filter(c => c.method !== "GET");
    expect(writes.map(c => [c.method, c.path, c.status])).toEqual([["POST", path + "/duplicate", 201], ["PUT", f.variantPath, 200]]);
    // The route keeps the questions' names only where this version doesn't ask them yet (REQUESTS row 2954).
    expect(writes[0]!.sent).toEqual({ into_variant: f.variantPath.split("/").pop() });
    const copy = writes[0]!.reply;
    expect(copy.public_id).toEqual(expect.any(String));
    expect(copy.public_id).not.toBe(f.source.public_id);
    expect(copy.duplicated_from).toMatchObject({ public_id: f.source.public_id });
    // This version's own screens ask "answer" too, so the copy's question has a new name.
    const copied = JSON.stringify((await request<Section>("GET", "/sections/" + copy.public_id)).content_json);
    expect(copied).toMatch(/"internal_field":"answer_c[0-9a-z]{6}"/);
    expect(JSON.parse(copied.replace(/_c[0-9a-z]{6}"/g, '"'))).toEqual(original.content_json);
    expect(await request("GET", path)).toEqual(original);
    const pages = await f.pages();
    expect(pages.map(p => p.name)).toEqual(["P1", null, "P2", null]);
    expect(pages.map(p => p.slots.flatMap(s => s.candidates.map(c => c.section_id)))).toEqual([
      [f.current.public_id], [copy.public_id], [f.last.public_id], [],
    ]);
    expect(JSON.stringify(writes[1]!.sent)).not.toContain('"name":null');
    expect(ui.confirm).not.toHaveBeenCalled();
  });

  it("checks real live usage before each shared add, preserves a cancellation and then places the original", async () => {
    const f = await libraryFixture();
    await useInTwoLiveFunnels(f.source);
    const before = await f.pages();
    const ui = mount(f.current, { quoteId: f.destination.id });
    await ui.openLibrary();
    const shared = ui.get('[data-library-mode="shared"]');
    expect(shared.textContent).toBe("The same section (changes reach every funnel)");
    shared.click();
    expect(shared.getAttribute("aria-pressed")).toBe("true");
    const usage = "/sections/" + f.source.public_id + "/usage";
    ui.row(f.source).click();
    await vi.waitFor(() => expect(ui.confirm).toHaveBeenCalledOnce());
    expect(ui.confirm.mock.calls[0]![0]).toContain("Used in 2 live funnels");
    expect(ui.calls.find(c => c.path === usage)?.reply).toMatchObject({ live_funnels: 2, usage: { variants: expect.any(Array) } });
    expect(ui.calls.filter(c => c.method !== "GET")).toEqual([]);
    expect(await f.pages()).toEqual(before);
    expect(ui.row(f.source).disabled).toBe(false);
    ui.confirm.mockReturnValueOnce(true);
    const transfer = startDrag(ui.row(f.source));
    ui.get('[data-library-gap="1"]').fire("drop", transfer);
    await vi.waitFor(() => expect(ui.status.textContent).toBe("Screen added."));
    expect(ui.confirm).toHaveBeenCalledTimes(2);
    expect(ui.calls.filter(c => c.path === usage)).toHaveLength(2);
    expect(ui.calls.filter(c => c.method !== "GET").map(c => [c.path, c.status])).toEqual([[f.variantPath, 200]]);
    expect((await f.pages())[1]!.slots).toMatchObject([{ kind: "fixed", candidates: [{ section_id: f.source.public_id }] }]);
  });

  it("reuses the saved copy when a concurrent page edit requires a refresh and retry", async () => {
    const f = await libraryFixture();
    const ui = mount(f.current, { quoteId: f.destination.id });
    await ui.openLibrary();
    await request("PUT", f.variantPath, { pages: f.plan.map((p, i) => i === 0 ? { ...p, name: "Renamed" } : p) });
    ui.row(f.source).click();
    const refresh = ui.get("[data-library-refresh]");
    await vi.waitFor(() => expect(refresh.hidden).toBe(false));
    expect(ui.status.textContent).toMatch(/pages changed/i);
    expect(ui.calls.filter(c => c.path === f.variantPath).map(c => c.status)).toEqual([412]);
    refresh.click();
    await vi.waitFor(() => expect(ui.row(f.source).disabled).toBe(false));
    ui.row(f.source).click();
    await vi.waitFor(() => expect(ui.status.textContent).toBe("Screen added."));
    const copies = ui.calls.filter(c => c.path.endsWith("/duplicate"));
    expect(copies).toHaveLength(1);
    const pages = await f.pages();
    expect(pages.map(p => p.name)).toEqual(["Renamed", null, "P2", null]);
    expect(pages[1]!.slots[0]!.candidates[0]!.section_id).toBe(copies[0]!.reply.public_id);
  });

  it("does not place a shared section when the usage read fails", async () => {
    const f = await libraryFixture();
    const before = await f.pages();
    const ui = mount(f.current, { quoteId: f.destination.id });
    await ui.openLibrary();
    const path = "/sections/" + f.source.public_id;
    await request("DELETE", path); // The section was removed after the picker loaded.
    ui.get('[data-library-mode="shared"]').click();
    ui.row(f.source).click();
    await vi.waitFor(() => expect(ui.get("[data-library-refresh]").hidden).toBe(false));
    expect(ui.calls.find(c => c.path === path + "/usage")?.status).toBe(404);
    expect(ui.calls.filter(c => c.method !== "GET")).toEqual([]);
    expect(ui.confirm).not.toHaveBeenCalled();
    expect(await f.pages()).toEqual(before);
  });
});
