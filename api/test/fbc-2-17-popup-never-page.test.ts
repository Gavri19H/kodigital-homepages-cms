import { runInNewContext } from "node:vm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { popupsQuoteTab } from "../src/admin/leadgen/dynamic/l7/popups-tab";
import { ADD_PART_TYPES, module as addPart, searchParts } from "../src/admin/leadgen/studio/add-part";
import { filterLibrary, isPopupRow, module as libraryBox, splitByKind, type LibraryRow } from "../src/admin/leadgen/studio/library-box";
import admin from "../src/admin/router";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { call, createDb, env, page, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

const api = "/api/admin/leadgen";
const recentKey = "lg-studio-recent-parts";
type Quote = { id: number; public_id: string; funnels: { variants: { public_id: string }[] }[] };
type Popup = { section_public_id: string; name: string };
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

async function fixture() {
  function section(name: string, vertical: string, display_mode: "screen" | "popup") {
    return request<LibraryRow>("POST", "/sections", {
      section_name: name, headline_text: name, vertical, display_mode, activity: "quote_funnel",
      content_json: { components: [{ type: "TextBlock", question_id: "intro", props: { text: name } }] },
    });
  }
  const page = await section("C27 welcome", "finance", "screen");
  const popup = await section("C27 reminder", "insurance", "popup");
  const changing = await section("C27 follow-up", "insurance", "screen");
  const quote = await request<Quote>("POST", "/quotes", {
    quote_name: "Section kinds", activity: page.activity, verticals: [page.vertical, popup.vertical],
  });
  await request("PUT", "/variants/" + quote.funnels[0]!.variants[0]!.public_id, {
    pages: [{ name: "Welcome", slots: [{ kind: "fixed", section_id: page.public_id }] }],
  });
  const tree = () => request("GET", "/quotes/" + quote.public_id + "/structure");
  const before = await tree();
  const popups = async () => (await request<{ items: Popup[] }>("GET", "/dyn/l7/popups")).items;
  expect(await popups()).toEqual([{ section_public_id: popup.public_id, name: popup.section_name }]);
  const switchToPopup = () => request<LibraryRow>("PATCH", "/sections/" + changing.public_id, { display_mode: "popup" });
  return { page, popup, changing, quote, before, tree, popups, switchToPopup };
}
type Fixture = Awaited<ReturnType<typeof fixture>>;

function mount(f: Fixture, recentIds: string[] = []) {
  const ctx = { sectionPublicId: f.page.public_id, quoteId: f.quote.id, live: false };
  const modules = [addPart, libraryBox];
  const document = miniDocument(modules.map(mod => `<div data-studio-module="${mod.key}">${mod.html(ctx)}</div>`).join(""));
  const get = (selector: string) => document.querySelector(selector)!;
  const stored = new Map([[recentKey, JSON.stringify(recentIds)]]);
  const localStorage = { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => stored.set(key, value) };
  let saved: ((event: { body: LibraryRow }) => void) | undefined;
  const studio = {
    on(event: string, handler: typeof saved) { if (event === "saved") saved = handler; },
    state: () => ({ public_id: f.page.public_id, content: { components: [] } }),
    selected: () => null, select: vi.fn(), insert: vi.fn(() => ({ question_id: "inserted" })),
  };
  const inspector = {
    module(key: string, impl: { mount(root: MiniNode, api: typeof studio): void }) {
      impl.mount(get(`[data-studio-module="${key}"]`), studio);
    },
  };
  const bindings = env(db);
  const route = async (url: string, init?: RequestInit) => admin.request(url, init, bindings);
  const fetch = vi.fn(route);
  runInNewContext(modules.map(mod => mod.script).join("\n"), {
    document, window: { __LG_INSPECTOR__: inspector, localStorage }, fetch, crypto, TextEncoder,
  });
  function search(selector: string, value: string) {
    const input = get(selector);
    input.value = value;
    input.fire("input");
    return input;
  }
  const pageRow = (row: LibraryRow) => get(`[data-library-section="${row.public_id}"]`);
  const ready = () => vi.waitFor(() => expect(pageRow(f.page)?.disabled).toBe(false));
  async function open() { get("#lg-add-library-tab").click(); await ready(); }
  async function expectNoPageAdd(...excluded: LibraryRow[]) {
    for (const row of excluded) {
      expect(pageRow(row)).toBeNull();
      expect(get("[data-library-sections]").textContent).not.toContain(row.section_name);
    }
    expect(await f.tree()).toEqual(f.before);
    expect(fetch.mock.calls.filter(([, options]) => (options?.method ?? "GET") !== "GET")).toEqual([]);
  }
  return { document, get, stored, studio, route, fetch, search, pageRow, ready, open, expectNoPageAdd,
    saved(body: LibraryRow) { expect(saved).toBeTypeOf("function"); saved!({ body }); } };
}

function drag(row: MiniNode) {
  const event = { defaultPrevented: false, dataTransfer: { setData: vi.fn(), effectAllowed: "" } };
  row.fire("dragstart", event);
  return event;
}

// Delay delivery after the local handler has produced its real response.
function holdResponse() {
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  let received!: () => void;
  const started = new Promise<void>(resolve => { received = resolve; });
  return { started, release, async hold(response: Promise<Response>) {
    const result = await response;
    received();
    await wait;
    return result;
  } };
}

describe("C27 · pop-up sections are added only through Funnel tools › Pop-ups", () => {
  it("uses the saved kind for the page list, search, Vertical and the pop-up rule link", async () => {
    const f = await fixture();
    const { items } = await request<{ items: LibraryRow[] }>("GET", "/sections");
    const groups = splitByKind(items);
    const popupIds = (await f.popups()).map(row => row.section_public_id);
    expect(items.filter(isPopupRow).map(row => row.public_id)).toEqual(popupIds);
    expect(groups.page.find(row => row.public_id === f.page.public_id)).not.toHaveProperty("display_mode");
    expect(filterLibrary(groups.page, "C27", "insurance").map(row => row.public_id)).toEqual([f.changing.public_id]);

    const ui = mount(f);
    await ui.open();
    expect(ui.pageRow(f.changing).disabled).toBe(false);
    await ui.expectNoPageAdd(f.popup);
    ui.get('[data-library-vertical="insurance"]').click();
    ui.search("#lg-library-search", "C27");
    expect(ui.document.querySelectorAll("[data-library-section]")).toEqual([ui.pageRow(f.changing)]);
    const search = ui.search("#lg-library-search", f.popup.section_name);
    for (const key of ["ArrowDown", "ArrowUp", "Enter"]) search.fire("keydown", { key });
    expect(ui.get("[data-library-status]").textContent).toBe("No sections found.");
    await ui.expectNoPageAdd(f.popup);

    ui.get('[data-library-kind="popup"]').click();
    const group = ui.get("[data-library-popup-group]");
    expect(group.hidden).toBe(false);
    expect(group.querySelector("h3")!.textContent).toBe("Pop-up sections (their own group)");
    const pick = group.querySelector(`[data-library-popup="${popupIds[0]}"]`)!;
    expect(pick.getAttribute("draggable")).toBe("false");
    expect(pick.hasAttribute("data-part-seed")).toBe(false);
    expect(drag(pick).dataTransfer.setData).not.toHaveBeenCalled();
    expect(ui.get("[data-library-gaps]").hidden).toBe(true);
    expect(ui.get("[data-part-drop-ready]")).toBeNull();
    expect(pick.click().defaultPrevented).toBe(false);
    expect(pick.getAttribute("href")).toBe(`/admin/leadgen/quotes/${f.quote.id}/edit?popup=${f.popup.public_id}#tab=dyn-popups`);
    expect(JSON.parse(ui.stored.get(recentKey)!)).toEqual([]);
    expect(ui.studio.insert).not.toHaveBeenCalled();
    await ui.expectNoPageAdd(f.popup);
  });

  it("follows a library pick into Funnel tools and writes only the rule the operator saves", async () => {
    const f = await fixture();
    await markNewerEngine(db); // CR-S2-8: a pop-up rule (quote pop-up settings) is a newer-engine feature; the fixture's one funnel is the only one
    const ui = mount(f);
    await ui.open();
    ui.get('[data-library-kind="popup"]').click();
    const pick = ui.get(`[data-library-popup="${f.popup.public_id}"]`);
    const location = new URL(pick.getAttribute("href")!, "http://studio.test");
    const html = await page(db, location.pathname + location.search);
    expect(html).toContain(popupsQuoteTab.script);
    const document = miniDocument(html);
    const fetch = vi.fn(ui.route);
    runInNewContext(popupsQuoteTab.script!, { document, window: { location }, URLSearchParams, fetch });
    const save = document.querySelector("[data-l7-save]")!;
    await vi.waitFor(() => expect(save.disabled).toBe(false));
    const draft = document.querySelector("[data-l7-rule]")!;
    expect(draft.querySelector('[name="popup"]')!.value).toBe(f.popup.public_id);
    const trigger = draft.querySelector('[name="kind"]')!;
    trigger.value = "leave";
    trigger.fire("change");
    const settings = "/dyn/l7/settings?quote=" + f.quote.public_id;
    expect((await request<{ rules: unknown[] }>("GET", settings)).rules).toEqual([]);
    save.click();
    await vi.waitFor(() => expect(document.querySelector("[data-l7-status]")!.textContent).toBe("Saved.")); // T354.4.1
    expect(fetch.mock.calls.map(([url, init]) => [init?.method ?? "GET", url])).toEqual([
      ["GET", api + settings], ["PUT", api + settings],
    ]);
    expect((await request<{ rules: unknown[] }>("GET", settings)).rules).toEqual([{
      id: draft.getAttribute("data-l7-rule"), popup: f.popup.public_id, trigger: { kind: "leave" }, where: [], once: true,
    }]);
    await ui.expectNoPageAdd(f.popup);
  });

  it("keeps library IDs out of part search, keyboard insertion, starters and both Recent lists", async () => {
    const f = await fixture();
    const ui = mount(f, [f.popup.public_id, "part-button", f.changing.public_id]);
    await ui.open();
    for (const list of ui.document.querySelectorAll("[data-part-recent-list]")) {
      expect(list.children.map(node => node.getAttribute("data-part-id"))).toEqual(["part-button"]);
    }
    ui.get("#lg-add-parts-tab").click();
    const input = ui.search("[data-part-search]", f.popup.section_name);
    expect(ui.get("[data-part-results]").children).toHaveLength(0);
    input.fire("keydown", { key: "Enter" });

    const part = "Pop-up inside a section";
    expect(searchParts(part)[0]?.entryId).toBe("part-popup");
    ui.search("[data-part-search]", part);
    const link = ui.get('[data-part-results] [data-part-id="part-popup"]');
    input.fire("keydown", { key: "ArrowDown" });
    expect(link.focused).toBe(true);
    link.fire("keydown", { key: "Enter" });
    // INT-M19 gate fix: R1-toast 3ff22619 made "Pop-up inside a section" a palette button that opens the
    // Pop-up view on a pop-up section (otherwise it points to Funnel tools › Pop-ups); it never inserts.
    expect(link.tagName.toLowerCase()).toBe("button");
    expect(link.hasAttribute("href")).toBe(false);
    expect(link.getAttribute("data-part-hint")).toContain("Funnel tools › Pop-ups");
    expect(ui.studio.insert).not.toHaveBeenCalled();
    await ui.expectNoPageAdd(f.popup);

    ui.search("[data-part-search]", "");
    for (const id of ["part-contact", "part-question-group"]) {
      ui.get(`[data-part-groups] [data-part-id="${id}"]`).click();
      expect(ui.studio.insert).toHaveBeenLastCalledWith(ADD_PART_TYPES[id]!.type, { where: "end" }, ADD_PART_TYPES[id]!.childTypes, undefined);
    }
    await ui.expectNoPageAdd(f.popup);
    ui.get("#lg-add-recent-tab").click();
    const recent = ["part-question-group", "part-contact", "part-button"];
    expect(JSON.parse(ui.stored.get(recentKey)!)).toEqual(recent);
    for (const list of ui.document.querySelectorAll("[data-part-recent-list]")) {
      expect(list.children.map(node => node.getAttribute("data-part-id"))).toEqual(recent);
    }
    const button = ui.get('#lg-add-recent-panel [data-part-id="part-button"]');
    button.fire("keydown", { key: "Enter" });
    expect(ui.studio.insert).toHaveBeenLastCalledWith(ADD_PART_TYPES["part-button"]!.type, { where: "end" }, undefined, undefined);
    await ui.expectNoPageAdd(f.popup);
  });

  it("withdraws the old screen and its active drag immediately on save and reloads its kind", async () => {
    const f = await fixture();
    const ui = mount(f);
    ui.saved(f.page);
    expect(ui.fetch).not.toHaveBeenCalled(); // The library is still unopened.
    await ui.open();
    const oldRow = ui.pageRow(f.changing);
    const transfer = drag(oldRow);
    expect(transfer.dataTransfer.setData).toHaveBeenCalledWith("text/plain", "section:" + f.changing.public_id);
    const gaps = ui.get("[data-library-gaps]");
    const gap = ui.get('[data-library-gap="1"]');
    expect(gaps.hidden).toBe(false);
    ui.saved(await f.switchToPopup());
    expect(ui.pageRow(f.changing)).toBeNull();
    expect(gaps.hidden).toBe(true);
    gaps.fire("drop", { ...transfer, target: gap });
    oldRow.click();
    await ui.ready();
    expect(ui.document.querySelectorAll("[data-library-section]")).toEqual([ui.pageRow(f.page)]);
    ui.search("#lg-library-search", f.changing.section_name).fire("keydown", { key: "Enter" });
    expect(ui.get("[data-library-status]").textContent).toBe("No sections found.");
    await ui.expectNoPageAdd(f.popup, f.changing);
    ui.get('[data-library-kind="popup"]').click();
    ui.search("#lg-library-search", "");
    const expected = (await f.popups()).map(row => row.section_public_id).sort();
    expect(expected).toEqual([f.changing.public_id, f.popup.public_id].sort());
    expect(ui.document.querySelectorAll("[data-library-popup]").map(el => el.getAttribute("data-library-popup")).sort()).toEqual(expected);
    expect(drag(ui.get(`[data-library-popup="${f.changing.public_id}"]`)).dataTransfer.setData).not.toHaveBeenCalled();
    await ui.expectNoPageAdd(f.popup, f.changing);
  });

  it("discards a list response read before a save, even when the save arrives on first load", async () => {
    const f = await fixture();
    const ui = mount(f);
    const list = holdResponse();
    ui.fetch.mockImplementationOnce(ui.route).mockImplementationOnce((url, init) => list.hold(ui.route(url, init)));
    ui.get("#lg-add-library-tab").click();
    await list.started;
    ui.saved(await f.switchToPopup());
    list.release();
    await ui.ready();
    expect(ui.fetch.mock.calls.filter(([url]) => url.startsWith(api + "/sections?"))).toHaveLength(2);
    await ui.expectNoPageAdd(f.popup, f.changing);
  });

  it("keeps the stale choices unavailable when the refresh fails and recovers on retry", async () => {
    const f = await fixture();
    const ui = mount(f);
    await ui.open();
    ui.fetch.mockImplementationOnce(ui.route).mockRejectedValueOnce(new Error("Section list unavailable"));
    ui.saved(await f.switchToPopup());
    const refresh = ui.get("[data-library-refresh]");
    await vi.waitFor(() => expect(refresh.hidden).toBe(false));
    expect(ui.get("[data-library-status]").textContent).toBe("Section list unavailable");
    ui.search("#lg-library-search", "C27");
    await ui.expectNoPageAdd(f.popup, f.changing);
    refresh.click();
    await ui.ready();
    await ui.expectNoPageAdd(f.popup, f.changing);
  });

  it("stops a pending shared placement if the chosen screen becomes a pop-up during the usage check", async () => {
    const f = await fixture();
    const ui = mount(f);
    await ui.open();
    const usage = holdResponse();
    ui.fetch.mockImplementationOnce((url, init) => usage.hold(ui.route(url, init)));
    ui.get('[data-library-mode="shared"]').click();
    ui.pageRow(f.changing).click();
    await usage.started;
    expect(ui.fetch.mock.calls.at(-1)?.[0]).toBe(api + "/sections/" + f.changing.public_id + "/usage");
    ui.saved(await f.switchToPopup());
    usage.release();
    await ui.ready();
    await ui.expectNoPageAdd(f.popup, f.changing);
  });
});
