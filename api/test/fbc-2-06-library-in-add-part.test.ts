import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { ADD_PART_TYPES, searchParts } from "../src/admin/leadgen/studio/add-part";
import { filterLibrary, type LibraryRow } from "../src/admin/leadgen/studio/library-box";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import type { LeadgenComponentNode, LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const api = "/api/admin/leadgen";
const summary = { status: "ok" as const, publishable: true, required_missing_total: 0, required_mapped_total: 0, required_fields_total: 0 };
type Entity = { id: number; public_id: string };
type Section = Entity & LibraryRow & { content_json: LeadgenSectionContent };
type Funnel = Entity & { variants: Entity[] };
type Page = {
  page_id: string;
  name: string | null;
  slots: {
    slot_id: number; slot_revision: number; kind: string; rules: unknown; allocations: unknown;
    candidates: { section_id: string }[];
  }[];
};
type Tree = { funnels: { public_id: string; active_variant_pages: Page[] }[]; shared_page: Page | null };
type SavedPlan = { pages: { name: string | null; slots: unknown[] }[] };
type Studio = {
  state(): { content: LeadgenSectionContent };
  select(id: string): void;
  selected(): LeadgenComponentNode;
  insert(type: string, target: { where: string; ref?: string }, children?: string[], props?: unknown): LeadgenComponentNode;
  openMediaPicker(picker: { input: MiniNode; onpick(): void }): void;
};
let db: SqliteDb;
let bindings: ReturnType<typeof env>;
beforeEach(() => { db = createDb(); bindings = env(db); });
afterEach(() => { vi.restoreAllMocks(); db.close(); });

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await admin.request(api + path, {
    method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  }, bindings);
  const json = await res.json();
  expect(res.status, method + " " + path + " " + JSON.stringify(json)).toBe(method === "POST" ? 201 : 200);
  return json as T;
}

function section(name: string, extra: Record<string, unknown> = {}) {
  return request<Section>("POST", "/sections", {
    section_name: name, headline_text: name, activity: "quote_funnel", vertical: "finance",
    content_json: { components: [{ type: "Stack", question_id: "group", children: [
      { type: "TextBlock", question_id: "body", props: { text: "Original" } },
    ] }] }, ...extra,
  });
}

const fixed = (s: Section) => ({ kind: "fixed", section_id: s.public_id });
async function fixture() {
  const quote = await request<Entity & { funnels: Funnel[] }>("POST", "/quotes", {
    quote_name: "Library placement", activity: "quote_funnel", verticals: ["finance", "Santé"],
  });
  const first = quote.funnels[0]!.variants[0]!;
  const currentFunnel = await request<Funnel>("POST", "/quotes/" + quote.public_id + "/funnels", { funnel_name: "Current funnel" });
  const variant = currentFunnel.variants[0]!;
  const a = await section("Standard");
  const b = await section("Extended");
  const current = await section("Current");
  const picked = await section("Prêt <em>rapide</em>", { vertical: "Santé" });
  const allocations = [{ section_id: b.public_id, bp: 6250 }, { section_id: a.public_id, bp: 3750 }];
  const cases = [
    { section_id: a.public_id, conditions: { groups: [{ field: "state", op: "eq", value: "CA" }] } },
    { section_id: b.public_id, conditions: { groups: [{ field: "device", op: "eq", value: "mobile" }] } },
  ];
  const pages = [
    { name: "P1", slots: [{ kind: "ab", allocations }] },
    { name: "P2", slots: [fixed(current), fixed(b)] },
    { name: "P3", slots: [{ kind: "ruled", cases, default_section_id: b.public_id }] },
    { name: null, slots: [] },
  ];
  await request("PUT", "/variants/" + first.public_id, { pages: [{ name: "Other funnel", slots: [fixed(a)] }] });
  await request("PUT", "/variants/" + variant.public_id, { pages });
  const tree = () => request<Tree>("GET", "/quotes/" + quote.public_id + "/structure");
  const screens = (data: Tree) => data.funnels.find(funnel => funnel.public_id === currentFunnel.public_id)!.active_variant_pages;
  return { quote, first, variant, current, picked, a, b, pages, tree, screens };
}

function mount(current: Section, context: { quoteId?: number; editorQuote?: number; query?: string } = {}) {
  const view: StudioSectionView = {
    ...current, content: current.content_json, headline_text: current.section_name, subheadline_text: null,
    status: "active", continue_mode: "button", address_validation_enabled: false,
  };
  const inspector = { sectionPublicId: current.public_id, quoteId: context.quoteId ?? null, live: false };
  const rendered = miniDocument(renderSectionStudio(view, summary, "", false, 0, false, [], inspector));
  const data = JSON.stringify(view).replace(/</g, "\\u003c");
  const document = miniDocument(`<html><body><div id="lg-section-editor"></div>
    <script type="application/json" id="lg-section-data">${data}</script></body></html>`);
  const editor = document.getElementById("lg-section-editor")!;
  if (context.editorQuote) editor.setAttribute("data-lg-quote-id", String(context.editorQuote));
  for (const selector of ['[data-studio-module="add-part"]', '[data-studio-module="library-box"]', "[data-studio-library]",
    "[data-studio-canvas]", "#lg-component-seeds", "#lg-studio-meta"]) editor.appendChild(rendered.querySelector(selector)!);
  // Use the canvas's already-painted order, as in fbc-2-03 (mini-dom has no insertBefore).
  document.querySelector("[data-studio-canvas]")!.appendChild(document.querySelector("[data-canvas-hidden]")!);
  const writes: { url: string; status: number; body: SavedPlan }[] = [];
  const reads: string[] = [];
  const fetch = async (url: string, init?: RequestInit) => {
    // Only the in-memory admin router services these requests.
    if (!url.startsWith(api + "/")) throw new Error("Unexpected URL " + url);
    const response = await admin.request(url, init, bindings);
    if (init?.method === "PUT") writes.push({ url, status: response.status, body: JSON.parse(String(init.body)) });
    else if (!init?.method || init.method === "GET") reads.push(url);
    return response;
  };
  const studio: Studio = runInNewContext(SECTION_STUDIO_SCRIPT + "\nwindow.__LG_INSPECTOR__.studio", {
    document, window: { document, location: { search: context.query ?? "" }, addEventListener() {} },
    fetch, crypto, TextEncoder, URLSearchParams, setTimeout() {}, clearTimeout() {},
  });
  const get = (selector: string) => document.querySelector(selector)!;
  const row = (s: Section) => get(`[data-library-section="${s.public_id}"]`);
  const status = get("[data-library-status]");
  async function open() {
    get("#lg-add-library-tab").click();
    await vi.waitFor(() => expect(get("[data-library-section]"), status.textContent).toBeTruthy());
  }
  return { document, get, row, studio, status, writes, reads, open, view };
}

function drag(tile: MiniNode) {
  const data = new Map<string, string>();
  const event = { defaultPrevented: false, dataTransfer: {
    effectAllowed: "", setData: (type: string, value: string) => data.set(type, value),
    getData: (type: string) => data.get(type) ?? "",
  } };
  const started = tile.fire("dragstart", event);
  return { event, data, started };
}

describe("L2-06 · add parts at the chosen place", () => {
  it("uses the real Group selection for click, Enter, and drop, including a dragged search result", async () => {
    const ui = mount(await section("Group"));
    const insert = vi.spyOn(ui.studio, "insert");
    const group = ui.studio.state().content.components[0]!;
    const children = JSON.stringify(group.children);
    const search = ui.get("[data-part-search]");
    search.value = "cards";
    search.fire("input");
    const id = searchParts("cards")[0]!.entryId;
    const tile = ui.get(`[data-part-results] [data-part-id="${id}"]`);
    for (const method of ["click", "Enter", "drag"]) {
      ui.studio.select("group");
      insert.mockClear();
      if (method === "click") tile.click();
      if (method === "Enter") search.fire("keydown", { key: "Enter" });
      if (method === "drag") {
        expect(tile.getAttribute("draggable")).toBe("true");
        const transfer = drag(tile);
        expect(transfer.data.get("text/plain")).toBe('add:' + JSON.stringify({ type: "IconCardAnswerGrid", where: "after", ref: "group" }));
        expect(insert).not.toHaveBeenCalled();
        const place = ui.get('[data-part-where="after"]');
        expect(place.fire("dragover", transfer.event).defaultPrevented).toBe(true);
        place.fire("drop", transfer.event);
        tile.fire("dragend");
      }
      expect(insert).toHaveBeenCalledExactlyOnceWith("IconCardAnswerGrid", { where: "after", ref: "group" }, undefined, undefined);
      expect(ui.studio.state().content.components[1]).toBe(ui.studio.selected());
      expect(JSON.stringify(group.children)).toBe(children);
    }
  });

  it("carries the contact children and the explicit place, and never hands a selected group to the implicit canvas starter", async () => {
    const ui = mount(await section("Starters"));
    const tile = ui.get('[data-part-id="part-contact"]');
    for (const where of ["after", "before", "inside", "end"]) {
      ui.studio.select("group");
      ui.get(`[data-part-where="${where}"]`).click();
      const transfer = drag(tile);
      const spec = JSON.parse(transfer.data.get("text/plain")!.slice(4));
      expect(spec).toEqual({ ...ADD_PART_TYPES["part-contact"], where, ...(where !== "end" && { ref: "group" }) });
      ui.get(`[data-part-where="${where}"]`).fire("drop", transfer.event);
      expect(ui.studio.selected().children?.map(node => node.type)).toEqual(ADD_PART_TYPES["part-contact"]!.childTypes);
    }
    ui.studio.select("group");
    ui.get('[data-part-where="after"]').click();
    const questions = ui.get('[data-part-id="part-question-group"]');
    questions.click();
    const grid = ui.studio.selected();
    const transfer = drag(questions);
    expect(JSON.parse(transfer.data.get("text/plain")!.slice(4))).toEqual({
      ...ADD_PART_TYPES["part-question-group"], where: "after", ref: grid.question_id,
    });
    ui.get('[data-part-where="after"]').fire("drop", transfer.event);
    expect(grid.children).toHaveLength(2);
    expect(ui.studio.state().content.components[ui.studio.state().content.components.indexOf(grid) + 1]).toBe(ui.studio.selected());
  });

  it("drops a tile after the Group on the canvas's visible after line", async () => {
    const ui = mount(await section("Canvas"));
    ui.studio.select("group");
    const group = ui.studio.selected();
    const tile = ui.get('[data-part-id="part-text"]');
    const transfer = drag(tile);
    const frame = miniDocument(ui.get("#lg-studio-canvas-frame").getAttribute("srcdoc")!);
    const host = frame.querySelector('[data-question-id="group"]')!;
    const surface = ui.get("#lg-studio-canvas");
    // The outer surface and the iframe use the same bindCanvasSurface handlers.
    surface.appendChild(host);
    Object.assign(surface, { contains: (el: MiniNode) => surface.all().includes(el) });
    const pointer = { ...transfer.event, clientY: host.getBoundingClientRect().bottom - 1 };
    host.fire("dragover", pointer);
    expect(host.classList.contains("studio-drop-after")).toBe(true);
    host.fire("drop", pointer);
    expect(ui.studio.state().content.components).toEqual([group, ui.studio.selected()]);
    expect(ui.studio.selected()).toMatchObject({ type: "TextBlock", props: { role: "body" } });
    expect(group.children?.map(part => part.question_id)).toEqual(["body"]);
  });

  it("gets a real picture choice before handing a comparison to the canvas", async () => {
    const ui = mount(await section("Pictures"));
    ui.studio.select("group");
    const picker = vi.spyOn(ui.studio, "openMediaPicker").mockImplementation(() => {});
    const tile = ui.get('[data-part-id="part-beforeafter"]');
    const initial = drag(tile);
    expect(initial.started.defaultPrevented).toBe(true);
    expect(initial.data.size).toBe(0);
    const pick = picker.mock.calls[0]![0];
    pick.input.value = "pictures/right.webp";
    pick.onpick();
    const transfer = drag(tile);
    expect(JSON.parse(transfer.data.get("text/plain")!.slice(4))).toMatchObject({
      type: "ImageBlock", where: "after", ref: "group", defaultProps: { dyn: { compare: { right: "pictures/right.webp" } } },
    });
    ui.get('[data-part-where="after"]').fire("drop", transfer.event);
    expect(ui.studio.selected().props?.dyn).toMatchObject({ compare: { right: "pictures/right.webp" } });
  });
});

describe("L2-06 · sections from the library in the same box", () => {
  it("keeps the new tabs and drag handlers behind Inspector V2", async () => {
    const ui = mount(await section("Classic"));
    const classic = renderSectionStudio(ui.view, summary, "", false, 0);
    expect(classic).toContain('data-studio-library aria-label="Component library"');
    expect(classic).not.toContain("lg-add-library-tab");
    expect(classic).not.toContain("data-library-box");
    expect(SECTION_STUDIO_SCRIPT).not.toContain("data-part-drop-ready");
    expect(SECTION_STUDIO_SCRIPT).not.toContain("data-library-gap");
  });

  it("filters real section rows by name, activity and vertical and shows only the quote's eligible screen sections", async () => {
    const f = await fixture();
    await section("Outside vertical", { vertical: "other" });
    await section("Outside activity", { activity: "activité" });
    await section("Archived", { status: "archived" });
    await section("Exit offer", { display_mode: "popup" });
    const { items } = await request<{ items: LibraryRow[] }>("GET", "/sections");
    for (const [q, v, names] of [
      ["PRE\u0302T", "All", [f.picked.section_name]], ["activite", "All", ["Outside activity"]],
      ["SANTE", "sante", [f.picked.section_name]], ["pRêt", "finance", []],
    ] as const) expect(filterLibrary(items, q, v).map(s => s.section_name)).toEqual(names);

    const ui = mount(f.current, { editorQuote: f.quote.id });
    const tabs = ui.document.querySelectorAll('[role="tab"]');
    // contract fn-add-part "Recent parts (this editor)", L2-07
    expect(tabs.map(tab => tab.textContent)).toEqual(["Parts", "Recent", "From the library"]);
    expect(ui.get("#lg-add-library-panel").hidden).toBe(true);
    expect(ui.reads.some(path => path.includes("/sections?"))).toBe(false);
    await ui.open();
    const box = ui.get('[data-studio-module="add-part"] [data-library-box]');
    expect(box.closest('[role="tabpanel"]')?.hidden).toBe(false);
    expect(box.querySelector("label")?.textContent).toBe("Search sections");
    expect(box.querySelector("input")?.getAttribute("placeholder")).toBe("Name, activity or vertical");
    expect(box.querySelector("legend")?.textContent).toBe("Vertical");
    expect(box.querySelector("h3")?.textContent).toBe("Sections");
    expect(box.querySelectorAll("[data-library-vertical]").map(chip => chip.textContent)).toEqual(["All", "Santé", "finance"]);
    expect(box.querySelectorAll("[data-library-section]").map(button => button.getAttribute("data-library-section")).sort())
      .toEqual([f.a, f.b, f.current, f.picked].map(s => s.public_id).sort());
    expect(ui.row(f.current).textContent).toContain("in this funnel");
    expect(ui.row(f.picked).querySelector("em")).toBeNull();
    ui.get('[data-library-vertical="Santé"]').click();
    const input = ui.get("#lg-library-search");
    input.value = "PrEt";
    input.fire("input");
    expect(box.querySelectorAll("[data-library-section]")).toEqual([ui.row(f.picked)]);
    ui.get('[data-library-vertical="finance"]').click();
    expect(ui.status.textContent).toBe("No sections found.");
    tabs[1]!.fire("keydown", { key: "ArrowLeft" });
    expect(tabs[0]!.getAttribute("aria-selected")).toBe("true");
    expect(ui.get("#lg-add-library-panel").hidden).toBe(true);
    expect(ui.writes).toEqual([]);
  });

  it("sends one successful pages PUT to the current funnel and preserves all other authored pages", async () => {
    const f = await fixture();
    // An existing label can predate trimming in the current authoring API.
    db.prepare("UPDATE leadgen_funnel_pages SET name = ? WHERE variant_id = ? AND position = 2").run("  P3  ", f.variant.id);
    const before = await f.tree();
    const oldPages = f.screens(before);
    expect(oldPages.map(p => p.name)).toEqual(["P1", "P2", "  P3  ", null]);
    const ui = mount(f.current, { query: "?inspector=2&quote_id=" + f.quote.public_id });
    await ui.open();
    // contract fn-add-part "Add it as", L2-07
    ui.get('[data-library-mode="shared"]').click();
    ui.row(f.picked).click();
    ui.row(f.picked).click();
    await vi.waitFor(() => expect(ui.status.textContent).toBe("Screen added."));
    expect(ui.writes).toHaveLength(1);
    expect(ui.writes[0]).toMatchObject({ url: api + "/variants/" + f.variant.public_id, status: 200 });
    expect(ui.writes[0]!.body.pages.map(p => p.slots)).toEqual([
      f.pages[0]!.slots, f.pages[1]!.slots, [fixed(f.picked)], f.pages[2]!.slots, [],
    ]);
    const after = await f.tree();
    expect(after.funnels[0]).toEqual(before.funnels[0]);
    const pages = f.screens(after);
    expect(pages).toHaveLength(oldPages.length + 1);
    expect(pages[2]).toMatchObject({ name: null, slots: [{ kind: "fixed", candidates: [{ section_id: f.picked.public_id }] }] });
    // ids are re-minted by every pages PUT (quotes-handlers.ts ~:4888), as on the board
    // At this HEAD the structural write is at :5044. Slot revisions and absolute page positions are server-managed too.
    const authored = (p: Page) => ({ name: p.name, slots: p.slots.map(({ slot_id, slot_revision, ...fields }) => fields) });
    expect(pages.filter((_, index) => index !== 2).map(authored)).toEqual(oldPages.map(authored));
    expect(ui.row(f.picked).textContent).toContain("in this funnel");
  });

  it("inserts a dragged library section at the indicated gap between two screens", async () => {
    const f = await fixture();
    const ui = mount(f.current, { quoteId: f.quote.id });
    await ui.open();
    // contract fn-add-part "Add it as", L2-07
    ui.get('[data-library-mode="shared"]').click();
    const transfer = drag(ui.row(f.picked));
    expect(ui.get("[data-library-gaps]").hidden).toBe(false);
    const gap = ui.get('[data-library-gap="1"]');
    expect(gap.textContent).toBe("After P1");
    expect(gap.fire("dragover", transfer.event).defaultPrevented).toBe(true);
    gap.fire("drop", transfer.event);
    await vi.waitFor(() => expect(ui.status.textContent).toBe("Screen added."));
    expect(ui.writes.map(write => write.status)).toEqual([200]);
    const pages = f.screens(await f.tree());
    expect(pages.map(p => p.name)).toEqual(["P1", null, "P2", "P3", null]);
    expect(pages[1]!.slots[0]!.candidates[0]!.section_id).toBe(f.picked.public_id);
  });

  it("lets the operator identify a reused current screen before writing", async () => {
    const f = await fixture();
    await request("PUT", "/variants/" + f.first.public_id, { pages: [{ name: "First funnel screen", slots: [fixed(f.current)] }] });
    const ui = mount(f.current, { quoteId: f.quote.id });
    await ui.open();
    expect(ui.row(f.picked).disabled).toBe(true);
    ui.row(f.picked).click();
    expect(ui.writes).toEqual([]);
    const select = ui.get("[data-library-screen]");
    const option = select.querySelectorAll("option").find(o => o.textContent.includes("Current funnel · P2"))!;
    select.value = option.value;
    select.fire("change");
    ui.row(f.picked).click();
    await vi.waitFor(() => expect(ui.status.textContent).toBe("Screen added."));
    expect(ui.writes.map(write => write.url)).toEqual([api + "/variants/" + f.variant.public_id]);
  });

  it("inserts the first variant screen after the quote's shared first page", async () => {
    const f = await fixture();
    const shared = await section("Welcome");
    await request("PUT", "/quotes/" + f.quote.public_id + "/shared-page", { name: "Welcome", slots: [fixed(shared)] });
    const before = await f.tree();
    const ui = mount(shared, { quoteId: f.quote.id });
    await ui.open();
    // contract fn-add-part "Add it as", L2-07
    ui.get('[data-library-mode="shared"]').click();
    const select = ui.get("[data-library-screen]");
    select.value = select.querySelectorAll("option").find(option => option.textContent.includes("Current funnel · Shared first page"))!.value;
    select.fire("change");
    ui.row(f.picked).click();
    await vi.waitFor(() => expect(ui.status.textContent).toBe("Screen added."));
    expect(ui.writes.map(write => write.status)).toEqual([200]);
    const after = await f.tree();
    expect(f.screens(after)[0]!.slots[0]!.candidates[0]!.section_id).toBe(f.picked.public_id);
    expect(f.screens(after).slice(1).map(p => p.name)).toEqual(f.screens(before).map(p => p.name));
    expect(after.shared_page).toEqual(before.shared_page);
  });

  it("refuses a stale plan and lets the operator refresh before retrying", async () => {
    const f = await fixture();
    const ui = mount(f.current, { quoteId: f.quote.id });
    await ui.open();
    const pages = f.pages.map((p, index) => index === 0 ? { ...p, name: "Renamed" } : p);
    await request("PUT", "/variants/" + f.variant.public_id, { pages });
    ui.row(f.picked).click();
    await vi.waitFor(() => expect(ui.status.textContent).toMatch(/pages changed/i));
    expect(ui.writes.map(write => write.status)).toEqual([412]);
    expect(f.screens(await f.tree()).map(p => p.name)).toEqual(pages.map(p => p.name));
    ui.get("[data-library-refresh]").click();
    await vi.waitFor(() => expect(ui.row(f.picked).disabled).toBe(false));
    ui.row(f.picked).click();
    await vi.waitFor(() => expect(ui.status.textContent).toBe("Screen added."));
    expect(f.screens(await f.tree()).map(p => p.name)).toEqual(["Renamed", "P2", null, "P3", null]);
  });

  it("lists every library page without a quote and explains on each row how to add screens", async () => {
    const current = await section("Earliest saved section");
    for (let i = 0; i < 100; i++) await section("Section " + i);
    const ui = mount(current);
    await ui.open();
    const buttons = ui.document.querySelectorAll("[data-library-section]");
    expect(buttons).toHaveLength(101);
    for (const button of buttons) {
      expect(button.disabled).toBe(true);
      expect(button.textContent).toContain("Open this section from a funnel to add screens.");
    }
    ui.row(current).click();
    expect(ui.writes).toEqual([]);
    expect(ui.reads.filter(path => path.includes("/sections?"))).toHaveLength(2);
    expect(ui.reads.some(path => path.endsWith("/structure"))).toBe(false);
  });
});
