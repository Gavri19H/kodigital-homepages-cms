import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ADD_PART_TYPES, searchParts } from "../src/admin/leadgen/studio/add-part";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import type { LeadgenComponentNode, LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { call, createDb, type SqliteDb } from "./helpers/x06-a2-sqlite";

const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
const sections = "/api/admin/leadgen/sections";
const fields = { section_name: "Part placement", headline_text: "Choose an answer", activity: "quote_funnel", vertical: "finance" };
const summary = { status: "ok" as const, publishable: true, required_missing_total: 0, required_mapped_total: 0, required_fields_total: 0 };
type Studio = {
  state(): { content: LeadgenSectionContent };
  selected(): LeadgenComponentNode | null;
  select(qid: string | null): void;
};
type Storage = { getItem(key: string): string | null; setItem(key: string, value: string): void };
let db: SqliteDb;
let groupSection: StudioSectionView, sliderSection: StudioSectionView;

beforeAll(async () => {
  db = createDb();
  const rows: { id: number; content_json: string }[] | null = existsSync(liveCopy) ? JSON.parse(readFileSync(liveCopy, "utf8")) : null;
  const fallback: LeadgenSectionContent = { components: [
    { type: "Stack", question_id: "contact", children: [{ type: "TextBlock", question_id: "intro", props: { text: "Contact details" } }] },
    { type: "NumberRangeQuestion", question_id: "amount", internal_field: "amount", props: { min: 0, max: 10 } },
    { type: "ContinueButton", question_id: "continue" },
  ] };
  async function draft(id: number): Promise<StudioSectionView> {
    const content = rows ? JSON.parse(rows.find(row => row.id === id)!.content_json) : fallback;
    const saved = await call(db, "POST", sections, { ...fields, content_json: content });
    expect(saved.status, JSON.stringify(saved.json.fields)).toBe(201);
    return { ...fields, public_id: String(saved.json.public_id), content: saved.json.content_json as LeadgenSectionContent,
      status: "draft", subheadline_text: null, continue_mode: "button", address_validation_enabled: false };
  }
  groupSection = await draft(43);
  sliderSection = await draft(11);
});
afterAll(() => db.close());

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value); } };
}

// Boot the served V2 script with the two real modules, Studio seeds, palette
// and canvas toolbar. Preview requests and paint timers stay local to the VM.
function mount(section = groupSection, localStorage = memoryStorage()) {
  const ctx = { sectionPublicId: section.public_id, quoteId: null, live: false };
  const page = miniDocument(renderSectionStudio(section, summary, "", false, 0, false, [], ctx));
  const data = JSON.stringify(section).replace(/</g, "\\u003c");
  const document = miniDocument(`<html><body><script type="application/json" id="lg-section-data">${data}</script></body></html>`);
  for (const selector of ['[data-studio-module="add-part"]', '[data-studio-module="outline"]', "[data-studio-library]",
    "[data-studio-canvas]", "#lg-component-seeds", "#lg-studio-meta"]) {
    document.body!.appendChild(page.querySelector(selector)!);
  }
  // mini-dom lacks insertBefore. Use the hidden-parts list's painted position
  // below the surface (updateCanvasHiddenList, ui-section-studio.ts:9219).
  document.querySelector("[data-studio-canvas]")!.appendChild(document.querySelector("[data-canvas-hidden]")!);
  const studio: Studio = runInNewContext(SECTION_STUDIO_SCRIPT + "\nwindow.__LG_INSPECTOR__.studio", {
    document, window: { document, localStorage, location: {}, addEventListener() {} },
    fetch: async () => ({ ok: true, status: 200, json: async () => ({ items: [], ok: true }) }),
    setTimeout() {}, clearTimeout() {},
  });
  const row = (part: LeadgenComponentNode) => document.querySelector(`[data-outline-qid="${part.question_id}"] button`)!;
  const chip = (where: string) => document.querySelector(`[data-part-where="${where}"]`)!;
  function add(name: string) {
    const { entryId } = searchParts(name)[0]!;
    document.querySelector(`[data-part-id="${entryId}"]`)!.click();
    return studio.selected()!;
  }
  return { document, studio, row, chip, add, content: () => studio.state().content };
}

function loadCanvasFrame(frame: MiniNode) {
  const doc = miniDocument('<html><body><div id="lg-studio-canvas-render"><input></div></body></html>');
  Object.assign(frame, { contentDocument: doc });
  frame.fire("load");
  return doc;
}

function key(target: MiniNode, key: string, modifiers: { metaKey?: boolean; ctrlKey?: boolean; defaultPrevented?: boolean } = {}) {
  return target.fire("keydown", { key, ...modifiers });
}

describe("contract C11, L2-03 — part placement and selection shortcuts", () => {
  it("adds body Text after the selected group, saves it there, and restores the exact deletion with Undo", async () => {
    const ui = mount();
    const original = groupSection.content;
    const index = original.components.findIndex(part => part.type === "Stack");
    const group = original.components[index]!;
    ui.row(group).click();
    expect(ui.document.querySelector("legend")?.textContent).toBe("New part lands");
    expect(ui.document.querySelectorAll("[data-part-where]").filter(chip => !chip.hidden).map(chip => chip.textContent))
      .toEqual(["After the selected part", "Before the selected part", "Inside the selected group", "At the end of the section"]);
    expect(ui.chip("after").getAttribute("aria-pressed")).toBe("true");
    const search = ui.document.querySelector("[data-part-search]")!;
    search.value = "Text";
    search.fire("input");
    key(search, "Enter");
    const text = ui.studio.selected()!;
    expect(text).toMatchObject({ type: "TextBlock", props: { role: "body" } });
    expect(ADD_PART_TYPES["part-headline"]).toEqual({ type: "QuestionHeadline" });
    const expected = [...original.components];
    expected.splice(index + 1, 0, text);
    expect(ui.content().components).toEqual(expected);
    const path = sections + "/" + groupSection.public_id;
    const saved = await call(db, "PATCH", path, { content_json: ui.content() });
    expect(saved.status, JSON.stringify(saved.json.fields)).toBe(200);
    expect((await call(db, "GET", path)).json.content_json).toEqual({ ...original, components: expected });

    expect(key(ui.row(text), "Delete").defaultPrevented).toBe(true);
    expect(ui.content()).toEqual(original);
    ui.document.querySelector("[data-studio-undo-toast] button")!.click();
    expect(ui.content().components).toEqual(expected);
  });

  // S0-0090, S0-0095: a new part starts without words or rows, is saved like that, and Checks says what it needs.
  it("adds Text and Fine print empty, names each in Checks and saves them", async () => {
    const ui = mount(), list = ui.document.createElement("ul");
    list.setAttribute("data-studio-validation-list", "");
    ui.document.body!.appendChild(list);
    ui.chip("end").click();
    const text = ui.add("Text"), legal = ui.add("Legal");
    expect([text.props?.text, legal.type, legal.props?.html]).toEqual(["", "LegalNote", ""]);
    const said = list.querySelectorAll("button").map(button => [button.getAttribute("data-focus-qid"), button.textContent]);
    for (const row of [[text.question_id, "This Text has no words yet. The page leaves it out until you type them."],
      [legal.question_id, "This Fine print has no words yet. The page leaves it out until you type them."]]) expect(said).toContainEqual(row);
    expect(said.filter(([qid]) => qid === legal.question_id), "said once").toHaveLength(1);
    const saved = await call(db, "POST", sections, { ...fields, content_json: ui.content() });
    expect(saved.status, JSON.stringify(saved.json.fields)).toBe(201);
    expect(saved.json.content_json).toEqual(ui.content());
  });

  it("places siblings before and after nested parts and sends End to the section root", () => {
    const ui = mount();
    const group = ui.content().components.find(part => part.type === "Stack")!;
    ui.row(group).click();
    ui.chip("inside").click();
    const nested = ui.add("Group");
    expect(group.children!.at(-1)).toBe(nested);
    ui.chip("after").click();
    const after = ui.add("Text");
    expect(group.children!.slice(-2)).toEqual([nested, after]);
    expect(nested.children ?? []).toEqual([]);
    ui.chip("before").click();
    const before = ui.add("Text");
    expect(group.children!.slice(-3)).toEqual([nested, before, after]);
    ui.chip("end").click();
    const end = ui.add("Text");
    expect(ui.content().components.at(-1)).toBe(end);
    expect(group.children).not.toContain(end);
  });

  it("remembers Inside across mounts, offers After for a leaf, and appends with no selection", () => {
    const storage = memoryStorage();
    const first = mount(groupSection, storage);
    const group = groupSection.content.components.find(part => part.type === "Stack")!;
    first.row(group).click();
    first.chip("inside").click();
    expect(first.content()).toEqual(groupSection.content);
    const ui = mount(groupSection, storage);
    ui.row(group).click();
    expect(ui.chip("inside").getAttribute("aria-pressed")).toBe("true");
    const leaf = ui.add("Text");
    expect(ui.studio.selected()).toBe(leaf);
    expect(ui.chip("inside").hidden).toBe(true);
    expect(ui.chip("after").getAttribute("aria-pressed")).toBe("true");
    const sibling = ui.add("Text");
    expect(ui.content().components.find(part => part.question_id === group.question_id)!.children!.slice(-2)).toEqual([leaf, sibling]);
    ui.studio.select(null);
    expect(ui.chip("inside").hidden).toBe(true);
    const end = ui.add("Text");
    expect(ui.content().components.at(-1)).toBe(end);
    ui.row(group).click();
    expect(ui.chip("inside").getAttribute("aria-pressed")).toBe("true");
  });

  it("keeps placement usable when browser storage is blocked", () => {
    const denied = () => { throw new Error("Storage unavailable"); };
    const ui = mount(groupSection, { getItem: denied, setItem: denied });
    const group = ui.content().components.find(part => part.type === "Stack")!;
    ui.row(group).click();
    expect(ui.chip("after").getAttribute("aria-pressed")).toBe("true");
    ui.chip("before").click();
    const added = ui.add("Text");
    expect(ui.content().components[ui.content().components.indexOf(group) - 1]).toBe(added);
  });

  it("adds sibling question groups with independent answers and extends a group only on explicit Inside", () => {
    const ui = mount();
    const layout = ui.content().components.find(part => part.type === "Stack")!;
    ui.row(layout).click();
    ui.chip("inside").click();
    const grid = ui.add("Question group");
    expect(layout.children!.at(-1)).toBe(grid);
    ui.chip("after").click();
    const sibling = ui.add("Question group");
    expect(layout.children!.slice(-2)).toEqual([grid, sibling]);
    const questions = [...grid.children!, ...sibling.children!];
    expect(questions.map(part => part.type)).toEqual(Array(4).fill("TwoButtonYesNo"));
    expect(new Set(questions.map(part => part.question_id)).size).toBe(4);
    expect(questions.every(part => !!part.internal_field)).toBe(true);
    expect(new Set(questions.map(part => part.internal_field)).size).toBe(4);
    ui.chip("inside").click();
    expect(ui.add("Question group")).toBe(sibling);
    expect(sibling.children!.slice(2).map(part => part.props?.label)).toEqual(["Question 1", "Question 2"]);
    ui.chip("before").click();
    const before = ui.add("Question group");
    expect(layout.children!.slice(-3)).toEqual([grid, before, sibling]);
    ui.chip("end").click();
    const end = ui.add("Question group");
    expect(ui.content().components.at(-1)).toBe(end);
    expect(before.children).toHaveLength(2);
  });

  it("duplicates a stored answer through the toolbar from outline, body, canvas surface and frame", () => {
    const ui = mount(sliderSection);
    const slider = ui.content().components.find(part => part.type === "NumberRangeQuestion")!;
    const original = structuredClone(slider);
    const frameDoc = loadCanvasFrame(ui.document.getElementById("lg-studio-canvas-frame")!);
    let toolbarClicks = 0;
    ui.document.querySelector('[data-studio-act="duplicate"]')!.addEventListener("click", () => { toolbarClicks++; });
    const fields = new Set([slider.internal_field]);
    const ids = new Set([slider.question_id]);
    for (const [target, modifiers] of [
      [() => ui.row(slider), { metaKey: true }], [() => ui.document.body!, { ctrlKey: true }],
      [() => ui.document.getElementById("lg-studio-canvas")!, { ctrlKey: true }], [() => frameDoc.body!, { metaKey: true }],
    ] as const) {
      ui.row(slider).click();
      const length = ui.content().components.length;
      expect(key(target(), "d", modifiers).defaultPrevented).toBe(true);
      const copy = ui.studio.selected()!;
      expect(ui.content().components).toHaveLength(length + 1);
      expect(ui.content().components[ui.content().components.indexOf(slider) + 1]).toBe(copy);
      expect(copy.type).toBe(slider.type);
      expect(copy.internal_field).toBeTruthy();
      expect(fields.has(copy.internal_field) || ids.has(copy.question_id)).toBe(false);
      fields.add(copy.internal_field);
      ids.add(copy.question_id);
    }
    expect(toolbarClicks).toBe(4);
    expect(slider).toEqual(original);
  });

  it("keeps Delete in a canvas field native and lets the canvas delete its own selection once", () => {
    const ui = mount();
    const group = ui.content().components.find(part => part.type === "Stack")!;
    ui.row(group).click();
    const frame = loadCanvasFrame(ui.document.getElementById("lg-studio-canvas-frame")!);
    const input = frame.querySelector("input")!;
    expect(key(input, "Delete").defaultPrevented).toBe(false);
    expect(key(input, "Backspace").defaultPrevented).toBe(false);
    expect(key(input, "d", { metaKey: true }).defaultPrevented).toBe(false);
    expect(ui.content()).toEqual(groupSection.content);
    expect(key(frame.body!, "Delete").defaultPrevented).toBe(true);
    expect(ui.content().components).toEqual(groupSection.content.components.filter(part => part.question_id !== group.question_id));
    key(ui.document.body!, "z", { ctrlKey: true });
    expect(ui.content()).toEqual(groupSection.content);
  });

  it("leaves field editing and consumed events alone and routes Backspace through one undoable deletion", () => {
    const ui = mount();
    const group = ui.content().components.find(part => part.type === "Stack")!;
    ui.row(group).click();
    const form = ui.document.createElement("div");
    form.innerHTML = '<input><textarea></textarea><select></select><div contenteditable="true"><span>Copy</span></div>';
    ui.document.querySelector(".studio-outline")!.appendChild(form);
    for (const target of [...form.querySelectorAll("input, textarea, select, span"), ui.document.querySelector("[data-part-search]")!]) {
      for (const name of ["Delete", "Backspace", "d"]) expect(key(target, name, { ctrlKey: name === "d" }).defaultPrevented).toBe(false);
    }
    key(ui.document.body!, "Delete", { defaultPrevented: true });
    key(ui.row(group), "d", { ctrlKey: true, defaultPrevented: true });
    expect(ui.content()).toEqual(groupSection.content);
    expect(key(ui.document.body!, "Backspace").defaultPrevented).toBe(true);
    expect(ui.content().components).toEqual(groupSection.content.components.filter(part => part.question_id !== group.question_id));
    expect(key(ui.document.body!, "Delete").defaultPrevented).toBe(false);
    key(ui.document.body!, "z", { ctrlKey: true });
    expect(ui.content()).toEqual(groupSection.content);
  });
});
