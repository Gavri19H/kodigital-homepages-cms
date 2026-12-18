import { runInNewContext } from "node:vm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { module as addPart } from "../src/admin/leadgen/studio/add-part";
import { module as libraryBox, splitByKind, type LibraryKind, type LibraryRow } from "../src/admin/leadgen/studio/library-box";
import admin from "../src/admin/router";
import type { PopupsSettings } from "../src/public/leadgen/dynamic/l7/popups-model";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { call, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

const api = "/api/admin/leadgen";
type Section = LibraryRow & { id: number };
type Quote = { id: number; public_id: string; funnels: { variants: { public_id: string }[] }[] };
type ListedPopup = { section_public_id: string; name: string };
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

function saveSection(name: string, vertical: string, display_mode: "screen" | "popup") {
  return request<Section>("POST", "/sections", {
    section_name: name, headline_text: name, activity: "quote_funnel", vertical, display_mode,
    content_json: { components: [{ type: "TextBlock", question_id: "intro", props: { text: name } }] },
  });
}

async function fixture() {
  const page = await saveSection("Welcome", "finance", "screen");
  const popup = await saveSection("Exit offer", "insurance", "popup");
  const quote = await request<Quote>("POST", "/quotes", {
    quote_name: "Section library", activity: "quote_funnel", verticals: [page.vertical, popup.vertical],
  });
  const variantPath = "/variants/" + quote.funnels[0]!.variants[0]!.public_id;
  const pages = [{ name: "First screen", slots: [{ kind: "fixed", section_id: page.public_id }] }];
  await request("PUT", variantPath, { pages });
  const { items } = await request<{ items: ListedPopup[] }>("GET", "/dyn/l7/popups");
  expect(items).toEqual([{ section_public_id: popup.public_id, name: popup.section_name }]);
  return { page, popup, quote, listed: items[0]!, pages, variantPath };
}

async function openLibrary(current: Section, quoteId: number | null, query = "") {
  const ctx = { sectionPublicId: current.public_id, quoteId, live: false };
  const modules = [addPart, libraryBox];
  const document = miniDocument(modules.map(mod => `<div data-studio-module="${mod.key}">${mod.html(ctx)}</div>`).join(""));
  const get = (selector: string) => document.querySelector(selector)!;
  const studio = { state: () => ({ public_id: current.public_id }), selected: () => null };
  const inspector = {
    module(key: string, impl: { mount(root: MiniNode, api: typeof studio): void }) {
      impl.mount(get(`[data-studio-module="${key}"]`), studio);
    },
  };
  const bindings = env(db);
  const fetch = vi.fn(async (url: string, init?: RequestInit) => admin.request(url, init, bindings));
  const open = vi.fn();
  runInNewContext(modules.map(mod => mod.script).join("\n"), {
    document, window: { __LG_INSPECTOR__: inspector, location: { search: query }, open },
    fetch, crypto, TextEncoder, URLSearchParams,
  });
  get("#lg-add-library-tab").click();
  const status = get("[data-library-status]");
  await vi.waitFor(() => expect(get("[data-library-section]"), status.textContent).toBeTruthy());
  expect(get("#lg-add-library-panel").hidden).toBe(false);
  expect(fetch.mock.calls.every(([, init]) => (init?.method ?? "GET") === "GET")).toBe(true);
  fetch.mockClear();
  const kind = (value: LibraryKind) => get(`[data-library-kind="${value}"]`).click();
  const vertical = (value: string) => get(`[data-library-vertical="${value}"]`).click();
  function search(value: string) {
    const input = get("#lg-library-search");
    input.value = value;
    input.fire("input");
  }
  return { document, get, kind, vertical, search, status, fetch, open };
}

describe("L2-08 · page and pop-up sections in From the library", () => {
  it("partitions saved section rows using the same public ID as the pop-up list", async () => {
    const { page, popup, listed } = await fixture();
    const { items } = await request<{ items: LibraryRow[] }>("GET", "/sections");
    const groups = splitByKind(Object.freeze(items));
    expect(groups.page.map(row => row.public_id)).toEqual([page.public_id]);
    expect(groups.page[0]).not.toHaveProperty("display_mode");
    expect(groups.popup).toEqual([expect.objectContaining({
      display_mode: "popup", public_id: listed.section_public_id, section_name: listed.name,
    })]);
    const legacy = [{ ...page, display_mode: null }, { ...page, display_mode: "screen" }];
    expect(splitByKind([legacy[0]!, popup, legacy[1]!])).toEqual({ page: legacy, popup: [popup] });
  });

  it("starts on Sections and keeps the search and Vertical selection across Kind changes", async () => {
    const { page, quote, listed } = await fixture();
    const ui = await openLibrary(page, quote.id);
    const pages = ui.get("[data-library-page-group]");
    const popups = ui.get("[data-library-popup-group]");
    const chips = ui.document.querySelectorAll("[data-library-kind]");
    const pressed = () => chips.map(chip => chip.getAttribute("aria-pressed"));
    expect(ui.get("[data-library-kinds]").closest("fieldset")?.querySelector("legend")?.textContent).toBe("Kind");
    expect(chips.map(chip => chip.textContent)).toEqual(["Page sections", "Pop-up sections"]);
    expect(pressed()).toEqual(["true", "false"]);
    expect(pages.hidden).toBe(false);
    expect(pages.querySelector("h3")?.textContent).toBe("Sections");
    expect(popups.hidden).toBe(true);
    ui.search(page.activity); // Both saved rows match this text.
    expect(pages.querySelectorAll("li").map(row => row.textContent)).toEqual([expect.stringContaining(page.section_name)]);
    expect(pages.textContent).not.toContain(listed.name);
    ui.search("EXIT");
    expect(pages.querySelector("li")).toBeNull();
    expect(ui.status.textContent).toBe("No sections found.");

    ui.kind("popup");
    expect(pressed()).toEqual(["false", "true"]);
    expect(pages.hidden).toBe(true);
    expect(popups.hidden).toBe(false);
    expect(popups.querySelector("h3")?.textContent).toBe("Pop-up sections (their own group)");
    const pick = ui.get(`[data-library-popup="${listed.section_public_id}"]`);
    expect(popups.querySelectorAll("li")).toHaveLength(1);
    expect(pick.textContent).toContain(listed.name);
    expect(pick.querySelector("small")?.textContent).toBe("opens as a pop-up");
    expect(ui.document.querySelector("[data-library-section]")).toBeNull();
    ui.vertical(page.vertical);
    expect(popups.querySelector("li")).toBeNull();
    ui.vertical("insurance");
    expect(popups.querySelector("li")?.textContent).toContain(listed.name);
    ui.kind("page");
    ui.search("");
    expect(pages.querySelector("li")).toBeNull();
    ui.vertical(page.vertical);
    expect(pages.querySelector("li")?.textContent).toContain(page.section_name);
    expect(ui.fetch).not.toHaveBeenCalled();
  });

  it("opens the stored rule's section in a new tab without a screen drag, fetch, or page change", async () => {
    const { page, quote, listed } = await fixture();
    await markNewerEngine(db); // CR-S2-8: a stored pop-up rule (quote pop-up settings) is a newer-engine feature; the fixture's one funnel is the only one
    const settings = "/dyn/l7/settings?quote=" + quote.public_id;
    await request("PUT", settings, { rules: [{
      id: "authored-exit", popup: listed.section_public_id, trigger: { kind: "leave" }, where: [page.public_id], once: true,
    }] });
    const before = await request<PopupsSettings>("GET", settings);
    const structure = "/quotes/" + quote.public_id + "/structure";
    const original = await request("GET", structure);
    const ui = await openLibrary(page, quote.id);
    const transfer = { defaultPrevented: false, dataTransfer: { effectAllowed: "", setData: vi.fn() } };
    ui.get(`[data-library-section="${page.public_id}"]`).fire("dragstart", transfer);
    expect(transfer.dataTransfer.setData).toHaveBeenCalledWith("text/plain", "section:" + page.public_id);
    const gap = ui.get('[data-library-gap="1"]');
    expect(gap.textContent).toBe("After First screen");
    ui.kind("popup");
    const link = ui.get(`[data-library-popup="${listed.section_public_id}"]`);
    expect(link.getAttribute("draggable")).toBe("false");
    expect(link.hasAttribute("data-library-section")).toBe(false);
    transfer.dataTransfer.setData.mockClear();
    link.fire("dragstart", transfer);
    expect(transfer.dataTransfer.setData).not.toHaveBeenCalled();
    expect(ui.get("[data-library-gaps]").hidden).toBe(true);
    gap.fire("drop", transfer);

    const click = link.querySelector("small")!.click();
    expect(click.defaultPrevented).toBe(false);
    const destination = click.target.closest('a[target="_blank"]');
    expect(destination?.getAttribute("href")).toBe(`/admin/leadgen/quotes/${quote.id}/edit?popup=${before.rules[0]!.popup}#tab=dyn-popups`);
    expect(destination?.getAttribute("rel")).toBe("noopener");
    expect(await request("GET", structure)).toEqual(original);
    expect((await request<PopupsSettings>("GET", settings)).rules).toEqual(before.rules);
    expect(ui.fetch).not.toHaveBeenCalled();
  });

  it("hands off an unplaced pop-up using the editor's quote_id before any rule exists", async () => {
    const { popup, quote, listed } = await fixture();
    const ui = await openLibrary(popup, null, "?quote_id=" + quote.public_id);
    expect(ui.get("[data-library-section]").disabled).toBe(true);
    ui.kind("popup");
    const link = ui.get("[data-library-popups] a");
    expect(link.getAttribute("href")).toBe(`/admin/leadgen/quotes/${quote.public_id}/edit?popup=${listed.section_public_id}#tab=dyn-popups`);
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.click().defaultPrevented).toBe(false);
    expect((await request<PopupsSettings>("GET", "/dyn/l7/settings?quote=" + quote.id)).rules).toEqual([]);
    expect(ui.fetch).not.toHaveBeenCalled();
  });

  it("explains how to add a pop-up when opened outside a funnel", async () => {
    const { page, listed } = await fixture();
    const ui = await openLibrary(page, null);
    ui.kind("popup");
    const pick = ui.get(`[data-library-popup="${listed.section_public_id}"]`);
    expect(pick.tagName).toBe("BUTTON");
    expect(pick.hasAttribute("href")).toBe(false);
    pick.click();
    expect(ui.status.textContent).toBe("Open this section from a funnel to add a pop-up.");
    expect(ui.open).not.toHaveBeenCalled();
    expect(ui.fetch).not.toHaveBeenCalled();
  });

  it("keeps a saved copy out of screen placement if it became a pop-up before a retry", async () => {
    const { page, quote, pages, variantPath } = await fixture();
    const ui = await openLibrary(page, quote.id);
    await request("PUT", variantPath, { pages: [{ ...pages[0], name: "Renamed" }] });
    const pageRow = () => ui.get(`[data-library-section="${page.public_id}"]`);
    pageRow().click();
    const refresh = ui.get("[data-library-refresh]");
    await vi.waitFor(() => expect(refresh.hidden).toBe(false));
    expect(ui.status.textContent).toMatch(/pages changed/i);
    const { items } = await request<{ items: Section[] }>("GET", "/sections");
    const copy = items.find(row => row.section_name === page.section_name + " (copy)")!;
    await request("PATCH", "/sections/" + copy.public_id, { display_mode: "popup" });
    refresh.click();
    await vi.waitFor(() => expect(pageRow().disabled).toBe(false));
    ui.fetch.mockClear();
    pageRow().click();
    await vi.waitFor(() => expect(refresh.hidden).toBe(false));
    expect(ui.status.textContent).toContain("no longer available as a page section");
    expect(ui.fetch).not.toHaveBeenCalled();
  });
});
