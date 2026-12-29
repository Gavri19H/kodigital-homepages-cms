import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { BoardPage } from "../src/admin/leadgen/quotes-tabs/shared";
import { module as outline } from "../src/admin/leadgen/studio/outline";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import admin from "../src/admin/router";
import type { LeadgenComponentNode as Part, LeadgenSectionContent as Content } from "../src/public/leadgen/components/content-schema";
import { mapsNotices } from "./helpers/studio-maps-notices";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { call, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const base = "/api/admin/leadgen";
const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
const summary = { status: "ok" as const, publishable: true, required_missing_total: 0, required_mapped_total: 0, required_fields_total: 0 };
type Entity = { id: number; public_id: string };
type Section = Entity & Omit<StudioSectionView, "content" | "public_id"> & { content_json: Content };
type Funnel = Entity & { variants: Entity[] };
type Structure = { shared_page: BoardPage; funnels: { active_variant_public_id: string; active_variant_pages: BoardPage[] }[] };
type Studio = { state(): { content: Content }; selected(): Part | null; afterModelChange(): void };
let db: SqliteDb;
let section: Section;

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await call(db, method, base + path, body);
  expect(response.status, method + " " + path + " " + JSON.stringify(response.json.fields)).toBe(method === "POST" ? 201 : 200);
  return response.json as T;
}

function saveSection(name: string, content: Content = { components: [{ type: "TextBlock", question_id: "intro", props: { text: name } }] }) {
  return request<Section>("POST", "/sections", {
    section_name: name, headline_text: name, activity: "quote_funnel", vertical: "finance", content_json: content,
  });
}

beforeAll(async () => {
  db = createDb();
  let content: Content;
  if (existsSync(liveCopy)) {
    const rows: { id: number; content_json: string }[] = JSON.parse(readFileSync(liveCopy, "utf8"));
    content = JSON.parse(rows.find(row => row.id === 43)!.content_json);
  } else {
    content = { components: [
      { type: "Stack", question_id: "contact", children: [
        { type: "NameFieldsGroup", question_id: "name" },
        { type: "EmailInputQuestion", question_id: "email", internal_field: "email" },
        { type: "PhoneInputQuestion", question_id: "phone", internal_field: "phone" },
      ] },
      { type: "ContinueButton", question_id: "continue" },
    ] };
  }
  section = await saveSection("Contact information", content);
});
afterAll(() => db.close());

async function createFunnel() {
  const welcome = await saveSection("Start");
  const short = await saveSection("Short form");
  const long = await saveSection("Long form");
  const quote = await request<Entity & { funnels: Funnel[] }>("POST", "/quotes", {
    quote_name: "Outline drag", activity: "quote_funnel", verticals: ["finance"],
  });
  const path = "/quotes/" + quote.public_id;
  const other = await request<Funnel>("POST", path + "/funnels", { funnel_name: "Returning customers" });
  const primary = quote.funnels[0]!.variants[0]!.public_id;
  const variantPath = "/variants/" + primary;
  const fixed = (s: Section) => ({ kind: "fixed", section_id: s.public_id });
  await request("PUT", path + "/shared-page", { name: "Welcome", sections: [{ section_id: welcome.id }] });
  const pages = [
    { name: "Contact & details", slots: [fixed(section)] },
    { name: "Application", slots: [
      { kind: "ruled", cases: ["CA", "NY"].map((value, i) => ({
        conditions: { groups: [{ field: "state", op: "eq", value }] }, section_id: i ? long.public_id : short.public_id,
      })), default_section_id: section.public_id },
      { kind: "ab", allocations: [{ section_id: long.public_id, bp: 2750 }, { section_id: short.public_id, bp: 7250 }] },
    ] },
    { name: "Finish", slots: [fixed(long), fixed(short)] },
    { name: null, slots: [] },
  ];
  const variant = await request<{ pages: BoardPage[] }>("PUT", variantPath, { pages });
  await request("PUT", "/variants/" + other.variants[0]!.public_id, { pages: [{ name: "Other funnel", slots: [fixed(long)] }] });
  const structure = () => request<Structure>("GET", path + "/structure");
  return { quoteId: quote.public_id, variantPath, pages, variant, structure };
}

type Write = { url: string; body: { pages: { name: string | null }[] }; status: number; reply: { pages: BoardPage[] } };
function mount(quoteId?: string, draft = section) {
  const view = { ...draft, content: draft.content_json };
  const html = renderSectionStudio(view, summary, "", false, 0, false, [], {
    sectionPublicId: draft.public_id, quoteId: null, live: false,
  });
  const served = miniDocument(html);
  const data = JSON.stringify(view).replace(/</g, "\\u003c");
  const document = miniDocument('<html><body><script id="lg-section-data" type="application/json">' + data + '</script></body></html>');
  for (const selector of ['[data-studio-module="outline"]', '[data-studio-selection-toolbar]', "#lg-component-seeds", "#lg-studio-meta", ...mapsNotices]) {
    document.body!.appendChild(served.querySelector(selector)!);
  }
  // mini-dom records focus() on nodes but doesn't implement document.activeElement.
  let active = document.body!;
  Object.defineProperty(document, "activeElement", { get: () => active });
  function focusable(node: MiniNode) {
    node.focus = () => {
      if (node === active) return;
      active.focused = false;
      active = node;
      node.focused = true;
      node.fire("focusin");
    };
    return node;
  }
  document.root.all().forEach(focusable);
  const createElement = document.createElement;
  document.createElement = tag => focusable(createElement(tag));

  const writes: Write[] = [];
  const fetch = async (url: string, init?: RequestInit) => {
    if (init?.method === "PUT") {
      const response = await admin.request(url, init, env(db));
      writes.push({ url, body: JSON.parse(String(init.body)), status: response.status, reply: await response.clone().json() as Write["reply"] });
      return response;
    }
    if (url.split("?")[0]!.endsWith("/structure") || url.startsWith(base + "/variants/")) return admin.request(url, init, env(db));
    return Response.json({ items: [], ok: true });
  };
  const studio: Studio = runInNewContext(SECTION_STUDIO_SCRIPT + "\nwindow.__LG_INSPECTOR__.studio", {
    document, window: { document, location: { search: quoteId ? "?quote_id=" + quoteId : "" }, addEventListener() {} },
    fetch, URLSearchParams, Headers, TextEncoder, crypto, setTimeout() {}, clearTimeout() {},
  });
  const part = (n: Part) => document.querySelector('[data-outline-qid="' + n.question_id + '"] [data-outline-row="part"]')!;
  const screens = () => document.querySelectorAll('[data-outline-row="screen"]');
  const screen = (name: string) => screens().find(row => row.textContent === name)!;
  return { document, writes, studio, part, screens, screen, active: () => active, content: () => studio.state().content };
}
type UI = ReturnType<typeof mount>;

function contactParts(content: Content) {
  const group = content.components.find(p => p.type === "Stack")!;
  const child = (type: string) => group.children!.find(p => p.type === type)!;
  return { group, name: child("NameFieldsGroup"), email: child("EmailInputQuestion"), phone: child("PhoneInputQuestion"),
    button: content.components.find(p => p.type === "ContinueButton")! };
}

// Canvas vertical drops call leaveRow and moveNodeTo (ui-section-studio.ts:9117).
// Use the shipped move as the oracle. Only its repaint hook is omitted.
function referenceMove(ui: UI, from: Part, parent: Part | null, index: number) {
  const content = structuredClone(ui.content());
  function source(name: string) {
    const start = SECTION_STUDIO_SCRIPT.indexOf("\n  function " + name + "(");
    if (start < 0) throw new Error("Missing Studio function " + name);
    let depth = 0;
    for (let i = SECTION_STUDIO_SCRIPT.indexOf("{", start); i < SECTION_STUDIO_SCRIPT.length; i++) {
      if (SECTION_STUDIO_SCRIPT[i] === "{") depth++;
      else if (SECTION_STUDIO_SCRIPT[i] === "}" && --depth === 0) return SECTION_STUDIO_SCRIPT.slice(start, i + 1);
    }
    throw new Error("Unterminated Studio function " + name);
  }
  const meta = JSON.parse(ui.document.getElementById("lg-studio-meta")!.textContent);
  const dependencies = ["findRefIn", "findRef", "typeMeta", "typeLabel", "isContainerType", "isInSubtree", "subtreeMaxContainerDepth",
    "nodeRowId", "clearNodeRow", "cleanupLayout", "countRowMembersInList", "dissolveIfRemainder", "leaveRow", "moveNodeTo"];
  const moved = runInNewContext(dependencies.map(source).join("\n") + "\nleaveRow(qid);\nmoveNodeTo(qid, parent, index)", {
    state: { content }, studioMeta: meta, MAX_DEPTH: meta.max_depth,
    qid: from.question_id, parent: parent?.question_id ?? null, index, afterModelChange() {}, showRefusal() {},
  });
  expect(moved).toBe(true);
  return content;
}

function key(row: MiniNode, key: string, modifiers: { ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean } = {}) {
  return row.fire("keydown", { key, ...modifiers });
}

function pick(row: MiniNode) { row.focus(); row.click(); }

function grip(row: MiniNode) {
  const item = row.closest("li")!;
  const handle = item.querySelector("[data-outline-handle]")!;
  expect(handle?.closest("li")).toBe(item);
  expect(handle.textContent).toMatch(/^[▣▤▭▦◌Tt§▧→◇]$/u);
  return handle;
}

function drag(row: MiniNode) {
  const values = new Map<string, string>();
  const dataTransfer = { effectAllowed: "all", dropEffect: "none", setData: (key: string, v: string) => values.set(key, v),
    getData: (key: string) => values.get(key) ?? "", setDragImage() {} };
  function fire(target: MiniNode, type: string, y = 0) {
    const event = { target, clientY: target.getBoundingClientRect().top + y, dataTransfer };
    return target.fire(type, event);
  }
  const handle = grip(row);
  fire(handle, "dragstart");
  return { over: (to: MiniNode, y: number) => fire(to, "dragover", y), drop: (to: MiniNode, y: number) => fire(to, "drop", y),
    end: () => fire(handle, "dragend") };
}

function marked(ui: UI, target: MiniNode, where: string) {
  const markers = ui.document.querySelectorAll("[data-outline-drop]");
  expect(markers).toHaveLength(1);
  expect(markers[0]).toBe(target.closest("li"));
  expect(markers[0]!.getAttribute("data-outline-drop")).toBe(where);
}

function savedPages(pages: BoardPage[]) {
  // Page position is the new order. Everything in each slot, including its
  // ordinal, is compared byte-for-byte except server-generated identity.
  return pages.map(p => JSON.stringify({ name: p.name, slots: p.slots.map(({ slot_id, slot_revision, ...fields }) => fields) }));
}

describe("fn-outline — drag placement and keyboard, L2-09", () => {
  it("anchors the catalogue's purple 2px line to the item's edges and the group's child indent", () => {
    function styles(selector: string) {
      const rule = [...outline.css.matchAll(/([^{}]+)\{([^{}]+)\}/g)]
        .find(match => match[1]!.trim().split(",").includes(".studio-outline " + selector));
      expect(rule, selector).toBeDefined();
      return Object.fromEntries(rule![2]!.split(";").filter(Boolean).map(pair => pair.split(":")));
    }
    expect(styles("li")).toMatchObject({ position: "relative" });
    expect(styles("[data-outline-drop]::after")).toMatchObject({
      position: "absolute", height: "2px", background: "#5B3FD6", bottom: "0", "inset-inline": "0", "pointer-events": "none",
    });
    expect(styles('[data-outline-drop="before"]::after')).toMatchObject({ top: "0", bottom: "auto" });
    const children = styles("li>ul");
    const inset = parseInt(children["padding-inline-start"]!, 10) + parseInt(children["border-inline-start"]!, 10);
    expect(inset).toBeGreaterThan(0);
    expect(styles('[data-outline-drop="inside"]::after')["inset-inline-start"]).toBe(inset + "px");
  });

  it.each([
    ["button", "email", "before", 2],       // new parent, between nested siblings
    ["email", "button", "before", 2],       // out to the section root
    ["email", "group", "before", 2],        // level above the nested rows
    ["email", "group", "after", 18],        // after the entire subtree
    ["button", "group", "inside", 10],      // the last child of an expanded group
    ["email", "phone", "after", 18],        // downward within the same list
    ["phone", "email", "before", 2],        // upward within the same list
  ] as const)("drags %s to %s — %s", (source, target, where, y) => {
    const ui = mount();
    const original = structuredClone(ui.content());
    const nodes = contactParts(ui.content());
    const moving = nodes[source], anchor = nodes[target];
    const parent = where === "inside" ? anchor : nodes.group.children!.includes(anchor) ? nodes.group : null;
    const siblings = parent ? parent.children! : ui.content().components;
    const at = where === "inside" ? siblings.length : siblings.indexOf(anchor) + Number(where === "after");
    const expected = referenceMove(ui, moving, parent, at);
    const changed = vi.spyOn(ui.studio, "afterModelChange");
    const row = ui.part(anchor);
    // A group's label is one row high even when its LI spans many children.
    if (anchor === nodes.group) row.closest("li")!.getBoundingClientRect = () => ({
      top: 0, left: 0, bottom: 160, right: 100, width: 100, height: 160,
    });
    const gesture = drag(ui.part(moving));
    expect(gesture.over(row, y).defaultPrevented).toBe(true);
    marked(ui, row, where);
    expect(ui.content()).toEqual(original);
    gesture.drop(row, y);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(ui.content()).toEqual(expected);
    expect(ui.document.querySelector("[data-outline-drop]")).toBeNull();
    key(ui.part(moving), "z", { metaKey: true });
    expect(ui.content()).toEqual(original);
    key(ui.part(moving), "Z", { ctrlKey: true, shiftKey: true });
    expect(ui.content()).toEqual(expected);
  });

  it("clears the last line on cancellation and refuses descendants and unchanged positions", () => {
    const ui = mount();
    const { group, email, name, button } = contactParts(ui.content());
    const changed = vi.spyOn(ui.studio, "afterModelChange");
    const gesture = drag(ui.part(button));
    gesture.over(ui.part(group), 10);
    marked(ui, ui.part(group), "inside");
    gesture.end();
    expect(ui.document.querySelector("[data-outline-drop]")).toBeNull();
    const cycle = drag(ui.part(group));
    cycle.over(ui.part(email), 2);
    expect(ui.document.querySelector("[data-outline-drop]")).toBeNull();
    cycle.drop(ui.part(email), 2);
    const noChange = drag(ui.part(email));
    noChange.over(ui.part(name), 18);
    noChange.drop(ui.part(name), 18);
    expect(changed).not.toHaveBeenCalled();
    expect(ui.content()).toEqual(section.content_json);
  });

  it("keeps a saved side-by-side row contiguous and dissolves its remainder on a vertical move", async () => {
    const paired = structuredClone(section.content_json);
    const members = contactParts(paired);
    members.email.layout = { ...members.email.layout, row: "contact_pair", width: "m" };
    members.phone.layout = { ...members.phone.layout, row: "contact_pair" };
    const saved = await saveSection("Side-by-side contact fields", paired);
    const ui = mount(undefined, saved);
    const { group, email, phone, button } = contactParts(ui.content());
    const outsider = drag(ui.part(button));
    outsider.over(ui.part(email), 2);
    marked(ui, ui.part(email), "before");
    outsider.over(ui.part(phone), 18);
    marked(ui, ui.part(phone), "after");
    outsider.over(ui.part(phone), 2);
    expect(ui.document.querySelector("[data-outline-drop]")).toBeNull();
    outsider.drop(ui.part(phone), 2);
    expect(ui.content()).toEqual(saved.content_json);

    const expected = referenceMove(ui, email, null, ui.content().components.indexOf(group) + 1);
    const move = drag(ui.part(email));
    move.over(ui.part(group), 18);
    marked(ui, ui.part(group), "after");
    move.drop(ui.part(group), 18);
    expect(ui.content()).toEqual(expected);
    expect(email.layout).toEqual({ width: "m" });
    expect(phone.layout).toBeUndefined();
    key(ui.part(email), "z", { metaKey: true });
    expect(ui.content()).toEqual(saved.content_json);
    key(ui.part(email), "Z", { ctrlKey: true, shiftKey: true });
    const resaved = await request<Section>("PATCH", "/sections/" + saved.public_id, { content_json: ui.content() });
    expect(resaved.content_json).toEqual(expected);
  });

  it("preserves every stored field of a kept part when its editable row mate moves out", async () => {
    const paired = structuredClone(section.content_json);
    const { group, email } = contactParts(paired);
    email.layout = { row: "legacy_pair" };
    const kept: Part = { type: "ValidationError", question_id: "kept_error", internal_field: email.internal_field,
      layout: { row: "legacy_pair", nudge_x: 4 } };
    group.children!.splice(group.children!.indexOf(email) + 1, 0, kept);
    const saved = await saveSection("Kept validation message", paired);
    function keptBytes(content: Content) {
      const children = content.components.find(p => p.question_id === group.question_id)!.children!;
      return JSON.stringify(children.find(p => p.question_id === kept.question_id));
    }
    const original = keptBytes(saved.content_json);
    const ui = mount(undefined, saved);
    expect(grip(ui.part(kept)).getAttribute("draggable")).toBe("false");
    const move = drag(ui.part(email));
    move.over(ui.part(group), 18);
    marked(ui, ui.part(group), "after");
    move.drop(ui.part(group), 18);
    const at = ui.content().components.findIndex(p => p.question_id === group.question_id);
    expect(ui.content().components[at + 1]).toMatchObject({ question_id: email.question_id });
    expect(ui.content().components[at + 1]!.layout).toBeUndefined();
    expect(keptBytes(ui.content())).toBe(original);
    const resaved = await request<Section>("PATCH", "/sections/" + saved.public_id, { content_json: ui.content() });
    expect(keptBytes(resaved.content_json)).toBe(original);
  });

  it("walks visible rows with the arrows and selects the containing group with Esc", () => {
    const ui = mount();
    const { group, name, email } = contactParts(ui.content());
    pick(ui.part(group));
    const allRows = ui.document.querySelectorAll("[data-outline-row]");
    const start = allRows.indexOf(ui.part(group));
    expect(key(ui.active(), "ArrowDown").defaultPrevented).toBe(true);
    expect(ui.active()).toBe(allRows[start + 1]);
    expect(ui.studio.selected()).toBe(name);
    expect(key(ui.active(), "ArrowUp").defaultPrevented).toBe(true);
    expect(ui.active()).toBe(ui.part(group));
    // Hidden rows and their descendants cannot receive the next arrow press.
    ui.part(name).closest("li")!.hidden = true;
    key(ui.active(), "ArrowDown");
    expect(ui.active()).toBe(ui.part(email));
    expect(ui.studio.selected()).toBe(email);
    expect(key(ui.active(), "Escape").defaultPrevented).toBe(true);
    expect(ui.active()).toBe(ui.part(group));
    expect(ui.studio.selected()).toBe(group);
    expect(ui.content()).toEqual(section.content_json);
  });

  it.each([["Delete", { metaKey: true }], ["Backspace", { ctrlKey: true }]] as const)(
    "duplicates and deletes with %s, then undoes one part edit per keypress", (remove, modifier) => {
      const ui = mount();
      const { email } = contactParts(ui.content());
      pick(ui.part(email));
      expect(key(ui.part(email), "d", modifier).defaultPrevented).toBe(true);
      const copy = ui.studio.selected()!;
      expect(copy.type).toBe(email.type);
      expect(copy.question_id).not.toBe(email.question_id);
      const duplicated = structuredClone(ui.content());
      expect(key(ui.part(copy), remove).defaultPrevented).toBe(true);
      expect(ui.content()).toEqual(section.content_json);
      expect(key(ui.part(email), "z", modifier).defaultPrevented).toBe(true);
      expect(ui.content()).toEqual(duplicated);
      key(ui.part(email), "z", modifier);
      expect(ui.content()).toEqual(section.content_json);
      key(ui.part(email), "Z", { ...modifier, shiftKey: true });
      expect(ui.content()).toEqual(duplicated);
    });

  it("acts on the selected part when Tab moves focus to another outline heading", () => {
    const ui = mount();
    const { email } = contactParts(ui.content());
    const heading = () => ui.document.querySelector("[data-outline-current-section]")!;
    pick(ui.part(email));
    heading().focus();
    expect(ui.studio.selected()).toBe(email);
    expect(key(ui.active(), "d", { ctrlKey: true }).defaultPrevented).toBe(true);
    const copy = ui.studio.selected()!;
    expect(copy.type).toBe(email.type);
    expect(copy.question_id).not.toBe(email.question_id);
    heading().focus();
    expect(ui.studio.selected()).toBe(copy);
    expect(key(ui.active(), "Delete").defaultPrevented).toBe(true);
    expect(ui.content()).toEqual(section.content_json);
    pick(heading());
    expect(heading().hasAttribute("data-outline-selected")).toBe(true);
    expect(ui.studio.selected()).toBeNull();
    expect(key(ui.active(), "Delete").defaultPrevented).toBe(false);
  });

  it("keeps native typing and undo on inputs, textareas, selects, and nested contenteditable text", () => {
    const ui = mount();
    const { email } = contactParts(ui.content());
    pick(ui.part(email));
    key(ui.part(email), "d", { ctrlKey: true });
    const copy = ui.studio.selected()!;
    const before = structuredClone(ui.content());
    const form = ui.document.createElement("div");
    form.innerHTML = '<input><textarea></textarea><select></select><div contenteditable="true"><span>Editing</span></div>';
    ui.part(copy).closest("li")!.appendChild(form);
    Object.assign(form.querySelector("span")!, { isContentEditable: true });
    for (const field of form.querySelectorAll("input, textarea, select, span")) {
      for (const k of ["ArrowUp", "ArrowDown", "Escape", "Delete", "Backspace", "Enter", "d", "z", "Z"]) {
        expect(key(field, k, { ctrlKey: ["d", "z", "Z"].includes(k), shiftKey: k === "Z" }).defaultPrevented, field.tagName + " " + k).toBe(false);
      }
    }
    expect(ui.content()).toEqual(before);
    expect(ui.studio.selected()).toBe(copy);
  });

  it("reorders only the dragged variant and undoes and redoes the order with one real PUT each", async () => {
    const funnel = await createFunnel();
    const initial = await funnel.structure();
    const ui = mount(funnel.quoteId);
    await vi.waitFor(() => expect(ui.screens()).toHaveLength(6));
    for (const row of ui.document.querySelectorAll("[data-outline-row]")) grip(row);
    const names = () => ui.screens().map(s => s.textContent);
    const original = names();
    expect(original).toEqual(["Welcome", "Contact & details", "Application", "Finish", "Screen 4", "Other funnel"]);
    const desired = ["Welcome", "Finish", "Contact & details", "Application", "Screen 4", "Other funnel"];
    // A real part edit would also be undone if the screen handler bubbled.
    const { email } = contactParts(ui.content());
    pick(ui.part(email));
    key(ui.part(email), "d", { metaKey: true });
    const edited = structuredClone(ui.content());
    expect(edited).not.toEqual(section.content_json);

    const gesture = drag(ui.screen("Finish"));
    gesture.over(ui.screen("Application"), 18);
    gesture.over(ui.screen("Contact & details"), 2);
    marked(ui, ui.screen("Contact & details"), "before");
    gesture.drop(ui.screen("Contact & details"), 2);
    async function check(order: number[], visible: string[], writes: number) {
      await vi.waitFor(() => {
        expect(ui.writes).toHaveLength(writes);
        expect(names()).toEqual(visible);
      });
      const write = ui.writes[writes - 1]!;
      expect(write.url).toBe(base + funnel.variantPath);
      expect(write.status).toBe(200);
      expect(write.body.pages.map(p => p.name)).toEqual(order.map(i => funnel.pages[i]!.name));
      expect(savedPages(write.reply.pages)).toEqual(order.map(i => savedPages(funnel.variant.pages)[i]));
      const fresh = await funnel.structure();
      const baseline = initial.funnels[0]!.active_variant_pages;
      const pages = fresh.funnels[0]!.active_variant_pages;
      expect(savedPages(pages)).toEqual(order.map(i => savedPages(baseline)[i]));
      expect(pages.map(p => p.position)).toEqual(baseline.map(p => p.position));
      expect(fresh.shared_page).toEqual(initial.shared_page);
      expect(fresh.funnels[1]!.active_variant_pages).toEqual(initial.funnels[1]!.active_variant_pages);
      expect(ui.content()).toEqual(edited);
      expect(ui.active()).toBe(ui.screen("Finish"));
    }
    await check([2, 0, 1, 3], desired, 1);
    expect(key(ui.active(), "z", { metaKey: true }).defaultPrevented).toBe(true);
    await check([0, 1, 2, 3], original, 2);
    expect(key(ui.active(), "Z", { ctrlKey: true, shiftKey: true }).defaultPrevented).toBe(true);
    await check([2, 0, 1, 3], desired, 3);
  });

  it("keeps the shared screen and other funnels outside each variant's drop targets", async () => {
    const funnel = await createFunnel();
    const initial = await funnel.structure();
    const ui = mount(funnel.quoteId);
    await vi.waitFor(() => expect(ui.screens()).toHaveLength(6));
    const shared = ui.screen("Welcome");
    pick(shared);
    expect(key(ui.active(), "ArrowDown").defaultPrevented).toBe(true);
    expect(ui.active().getAttribute("data-outline-row")).toBe("section");
    expect(ui.active().closest("[data-outline-screen]")).toBe(shared.closest("li"));
    key(ui.active(), "ArrowDown");
    expect(ui.active()).toBe(ui.screen("Contact & details"));
    expect(grip(shared).getAttribute("draggable")).toBe("false");
    const fixed = drag(shared);
    fixed.over(ui.screen("Finish"), 18);
    fixed.drop(ui.screen("Finish"), 18);
    const gesture = drag(ui.screen("Contact & details"));
    gesture.over(ui.screen("Application"), 18);
    marked(ui, ui.screen("Application"), "after");
    for (const invalid of [shared, ui.screen("Other funnel")]) {
      gesture.over(invalid, 2);
      expect(ui.document.querySelector("[data-outline-drop]")).toBeNull();
    }
    gesture.drop(shared, 2);
    expect(await funnel.structure()).toEqual(initial);
    expect(ui.writes).toHaveLength(0);
  });

  it("queues immediate screen undo while the first pages PUT is pending", async () => {
    const funnel = await createFunnel();
    const before = await funnel.structure();
    const ui = mount(funnel.quoteId);
    await vi.waitFor(() => expect(ui.screens()).toHaveLength(6));
    const gesture = drag(ui.screen("Contact & details"));
    gesture.over(ui.screen("Finish"), 18);
    marked(ui, ui.screen("Finish"), "after");
    gesture.drop(ui.screen("Finish"), 18);
    expect(ui.active()).toBe(ui.screen("Contact & details"));
    expect(key(ui.active(), "z", { ctrlKey: true }).defaultPrevented).toBe(true);
    await vi.waitFor(() => expect(ui.writes.map(w => w.status)).toEqual([200, 200]));
    const fresh = await funnel.structure();
    expect(savedPages(fresh.funnels[0]!.active_variant_pages)).toEqual(savedPages(before.funnels[0]!.active_variant_pages));
    expect(fresh.shared_page).toEqual(before.shared_page);
  });

  it("sends one ordered PUT per rapid Undo and Redo across two screen moves", async () => {
    const funnel = await createFunnel();
    const ui = mount(funnel.quoteId);
    await vi.waitFor(() => expect(ui.screens()).toHaveLength(6));
    const original = ["Contact & details", "Application", "Finish", null];
    const first = ["Finish", "Contact & details", "Application", null];
    const second = ["Finish", "Application", "Contact & details", null];
    const orders: (string | null)[][] = [];
    async function check(...next: (string | null)[][]) {
      orders.push(...next);
      const last = next.at(-1)!;
      await vi.waitFor(() => {
        expect(ui.writes.map(w => w.body.pages.map(p => p.name))).toEqual(orders);
        expect(ui.screens().map(s => s.textContent)).toEqual(["Welcome", ...last.map(n => n ?? "Screen 4"), "Other funnel"]);
      });
      expect(ui.writes.every(w => w.status === 200 && w.url === base + funnel.variantPath)).toBe(true);
      expect((await funnel.structure()).funnels[0]!.active_variant_pages.map(p => p.name)).toEqual(last);
    }
    function move(from: string, to: string, y: number) {
      const gesture = drag(ui.screen(from));
      gesture.over(ui.screen(to), y);
      gesture.drop(ui.screen(to), y);
    }
    move("Finish", "Contact & details", 2);
    await check(first);
    move("Contact & details", "Application", 18);
    await check(second);
    for (let i = 0; i < 2; i++) expect(key(ui.active(), "z", { ctrlKey: true }).defaultPrevented).toBe(true);
    await check(first, original);
    for (let i = 0; i < 2; i++) expect(key(ui.active(), "Z", { metaKey: true, shiftKey: true }).defaultPrevented).toBe(true);
    await check(first, second);
  });

  it("preserves a newer board edit when a stale outline attempts to reorder screens", async () => {
    const funnel = await createFunnel();
    const ui = mount(funnel.quoteId);
    await vi.waitFor(() => expect(ui.screens()).toHaveLength(6));
    const newName = "Board's newer name";
    await request("PUT", funnel.variantPath, { pages: funnel.pages.map((p, i) => i ? p : { ...p, name: newName }) });
    const latest = await funnel.structure();
    const gesture = drag(ui.screen("Finish"));
    gesture.over(ui.screen("Contact & details"), 2);
    gesture.drop(ui.screen("Contact & details"), 2);
    await vi.waitFor(() => expect(ui.writes.map(w => w.status)).toEqual([412]));
    expect(await funnel.structure()).toEqual(latest);
    await vi.waitFor(() => expect(ui.screen(newName)).toBeTruthy());
    const error = ui.document.querySelector("[data-outline-order-error]")!;
    expect(error.hidden).toBe(false);
    expect(error.textContent).toContain("The pages changed");
  });
});
