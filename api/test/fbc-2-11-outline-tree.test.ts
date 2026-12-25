import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { entryForNode } from "../src/admin/leadgen/inspector/engine";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import admin from "../src/admin/router";
import { LEADGEN_MAX_ROW_MEMBERS, type LeadgenComponentNode, type LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { call, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Part = LeadgenComponentNode;
type Content = LeadgenSectionContent;
type Entity = { id: number; public_id: string };
type Section = Entity & Omit<StudioSectionView, "content" | "public_id"> & { content_json: Content };
type Funnel = Entity & { variants: Entity[] };
type Quote = Entity & { funnels: Funnel[] };
type Screen = { page_id: string; name: string | null; slots: { candidates: { section_id: string; section_name: string }[] }[] };
type Structure = { shared_page: Screen; funnels: { active_variant_pages: Screen[] }[] };
type Studio = {
  state(): { content: Content };
  selected(): Part | null;
  select(qid: string): void;
  duplicate(qid: string): Part | null;
  undo(): boolean;
  redo(): boolean;
  afterModelChange(): void;
};

const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
const summary = { status: "ok" as const, publishable: true, required_missing_total: 0, required_mapped_total: 0, required_fields_total: 0 };
const base = "/api/admin/leadgen";
let db: SqliteDb;
let current: Section, welcome: Section, quote: Quote;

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
        { type: "EmailInputQuestion", question_id: "email", internal_field: "email", props: { label: "E-mail" } },
      ] },
      { type: "ContinueButton", question_id: "send", props: { label: "Submit" } },
    ] };
  }
  current = await saveSection("Personal details", content);
  welcome = await saveSection("Welcome");
  const short = await saveSection("Short <form>");
  const long = await saveSection("Long form");
  quote = await request<Quote>("POST", "/quotes", { quote_name: "Applications", activity: "quote_funnel", verticals: ["finance"] });
  const quotePath = "/quotes/" + quote.public_id;
  const second = await request<Funnel>("POST", quotePath + "/funnels", { funnel_name: "Returning applicants" });
  const fixed = (s: Section) => ({ kind: "fixed", section_id: s.public_id });
  await request("PUT", quotePath + "/shared-page", { name: "Start here", sections: [{ section_id: welcome.id }] });
  await request("PUT", "/variants/" + quote.funnels[0]!.variants[0]!.public_id, { pages: [
    { name: "Contact", slots: [fixed(current)] },
    { name: "Application", slots: [{ kind: "ab", allocations: [
      { section_id: short.public_id, bp: 4000 }, { section_id: long.public_id, bp: 6000 },
    ] }] },
  ] });
  await request("PUT", "/variants/" + second.variants[0]!.public_id, { pages: [
    { name: "Confirm details", slots: [fixed(long), fixed(current)] }, { name: null, slots: [] },
  ] });
});
afterAll(() => db.close());

// Independent VMs mint the same IDs. This lets the comparison cover every
// stored field, including the wrapper/copy and its children's real IDs.
function idClock() {
  let n = 0;
  return {
    Math: Object.assign(Object.create(Math), { random: () => ++n / 1024 }),
    Date: class extends Date { static override now() { return 1_800_000_000_000; } },
  };
}

function mount(s = current, source: { query?: string; attribute?: string; context?: number } = {}) {
  const view = { ...s, content: s.content_json, section_settings_loaded: true };
  const rendered = miniDocument(renderSectionStudio(view, summary, "", false, 0, false, [], {
    sectionPublicId: s.public_id, quoteId: source.context ?? null, live: false,
  }));
  const data = JSON.stringify(view).replace(/</g, "\\u003c");
  const document = miniDocument('<html><body><div id="lg-section-editor"></div><script type="application/json" id="lg-section-data">'
    + data + "</script></body></html>");
  const get = (selector: string) => document.querySelector(selector)!;
  const editor = get("#lg-section-editor");
  if (source.attribute) editor.setAttribute("data-lg-quote-id", source.attribute);
  for (const selector of ['[data-studio-module="outline"]', "#lg-component-seeds", "#lg-studio-meta",
    "[data-studio-topbar]", "[data-studio-drop-refusal]", '[data-studio-act="undo"]', '[data-studio-act="redo"]']) {
    const node = rendered.querySelector(selector);
    if (node) editor.appendChild(node);
  }
  const reads: string[] = [];
  const fetch = async (url: string, init?: RequestInit) => {
    if (url.endsWith("/structure")) {
      reads.push(url);
      return admin.request(url, init, env(db));
    }
    return Response.json({ items: [] });
  };
  const script = SECTION_STUDIO_SCRIPT;
  const studio: Studio = runInNewContext(script + "\nwindow.__LG_INSPECTOR__.studio", {
    // The bar brings its Preview controls along; their own requests stay unanswered here.
    document, window: { document, location: { search: source.query || "" }, addEventListener() {}, fetch: () => new Promise(() => {}) },
    fetch, URLSearchParams, crypto, TextEncoder, setTimeout() {}, clearTimeout() {}, ...idClock(),
  });
  const row = (qid: string) => get('[data-outline-qid="' + qid + '"]');
  const pick = (qid: string) => row(qid).querySelector(".studio-outline-name")!.click();
  const action = (name: string) => get('[data-outline-act="' + name + '"]');
  // Design: approved prototype #v-studio, top bar (tools/p10/checklists/D-01-topbar.json) and #v-studio, Layers: Undo and Redo stand in the
  // top bar's ⋯, not over the rows (PLAN-P07 WI-01, WI-05). The shortcuts are unchanged.
  const history = (name: "Undo" | "Redo") => {
    const said = (button: MiniNode) => [button.textContent.trim(), button.getAttribute("aria-label")];
    expect(get('[data-studio-module="outline"]').querySelectorAll("button").filter(button => said(button).includes(name)), name + " in Layers").toEqual([]);
    const button = get("[data-studio-topbar]").querySelectorAll("button").find(item => said(item).includes(name));
    expect(button, name + " in the top bar's ⋯").toBeTruthy();
    button!.click();
  };
  const wrap = (type: string) => get('[data-outline-wrap="' + type + '"]').click();
  const move = get("[data-outline-move-into]");
  const into = (qid: string) => { move.value = qid; move.fire("change"); };
  const content = () => studio.state().content;
  return { document, get, row, pick, action, history, wrap, move, into, studio, content, reads, script };
}
type Outline = ReturnType<typeof mount>;

// Slice the shipped island functions as in leadgen-section-studio-ui.test.ts.
// Only repaint/history are omitted on the reference side. The outline side
// runs the full Studio, including its real history stack and selection events.
function sliceFunction(script: string, name: string) {
  const start = script.indexOf("\n  function " + name + "(");
  if (start < 0) throw new Error("Missing Studio function " + name);
  let depth = 0;
  for (let i = script.indexOf("{", start); i < script.length; i++) {
    if (script[i] === "{") depth++;
    if (script[i] === "}" && --depth === 0) return script.slice(start, i + 1);
  }
  throw new Error("Unterminated Studio function " + name);
}

function island(ui: Outline) {
  const state = { content: structuredClone(ui.content()) };
  const meta = JSON.parse(ui.get("#lg-studio-meta").textContent);
  const functions = [
    "findRefIn", "findRef", "isContainerType", "typeMeta", "typeLabel", "subtreeMaxContainerDepth", "isInSubtree",
    "nodeRowId", "clearNodeRow", "cleanupLayout", "countRowMembersInList", "dissolveIfRemainder", "leaveRow", "rowRunBounds",
    "trimStr", "cloneJson", "newQuestionId", "regenerateIds", "walkTree", "fieldExists", "uniqueFieldName", "bindNoun", "stripInputFor",
    "duplicateNode", "wrapSelection", "ungroupSelection", "moveIntoTargets", "moveNodeTo", "moveIntoContainer", "moveOutOfContainer",
  ];
  const ops: {
    duplicateNode(qid: string): Part | null;
    wrapSelection(qid: string, type: string): Part | null;
    ungroupSelection(qid: string): Part[] | null;
    moveIntoTargets(qid: string): { qid: string }[];
    moveIntoContainer(qid: string, target: string): boolean;
    moveOutOfContainer(qid: string): boolean;
  } = runInNewContext(functions.map(f => sliceFunction(ui.script, f)).join("\n") +
    "\n;({duplicateNode, wrapSelection, ungroupSelection, moveIntoTargets, moveIntoContainer, moveOutOfContainer})", {
    state, studioMeta: meta, MAX_DEPTH: meta.max_depth, MAX_ROW_MEMBERS: LEADGEN_MAX_ROW_MEMBERS,
    document: ui.document, selectedQuestionId: null, afterModelChange() {}, showRefusal() {}, ...idClock(),
  });
  return { content: state.content, ...ops };
}

function parts(content: Content) {
  const group = content.components.find(n => n.type === "Stack")!;
  return { group, email: group.children!.find(n => n.type === "EmailInputQuestion")!,
    button: content.components.find(n => n.type === "ContinueButton")! };
}

function checkHistory(ui: Outline, before: Content, after: Content) {
  expect(ui.content()).toEqual(after);
  const previous = ui.content();
  ui.history("Undo");
  expect(ui.content()).toEqual(before);
  expect(ui.content()).not.toBe(previous);
  ui.history("Redo");
  expect(ui.content()).toEqual(after);
}

describe("fn-outline, L2-11", () => {
  // Design: approved prototype #v-studio, Layers (tools/p10/checklists/D-02-layers.json): Layers shows the open section and its parts, never the
  // rest of the funnel. The funnel's screens and its other sections stand in Quote › Screens (PLAN-P07 WI-05; WI-19 and WI-36).
  const settled = () => new Promise(resolve => setTimeout(resolve, 200)); // a late reply may not bring the other screens back
  const only = (ui: Outline, s: Section) => {
    const layers = ui.get('[data-studio-module="outline"]');
    expect(ui.document.querySelectorAll("[data-outline-screen]")).toEqual([]);
    expect(layers.querySelectorAll("a[href]")).toEqual([]);
    const rows = ui.document.querySelectorAll("[data-outline-section]");
    expect(rows.map(r => r.getAttribute("data-outline-section"))).toEqual([s.public_id]);
    const heading = ui.get("[data-outline-current-section]");
    expect(heading.textContent).toContain("Section");
    expect(heading.textContent).toContain(s.section_name);
    expect(ui.document.querySelectorAll("[aria-current]").map(row => row.textContent)).toEqual([heading.textContent]);
    return { layers, row: rows[0]!, heading };
  };

  it("shows the open section once with its tree, and no other screen or section, for a section placed in two funnels", async () => {
    const tree = await request<Structure>("GET", "/quotes/" + quote.public_id + "/structure");
    const pages = [tree.shared_page, ...tree.funnels.flatMap(f => f.active_variant_pages)];
    expect(tree.funnels).toHaveLength(2);
    expect(pages.map(p => p.name)).toEqual(["Start here", "Contact", "Application", "Confirm details", null]);
    expect(pages.filter(p => p.slots.some(slot => slot.candidates.some(c => c.section_id === current.public_id)))).toHaveLength(2);
    const ui = mount(current, { query: "?inspector=2&quote_id=" + quote.public_id });
    await settled();
    const { layers, row, heading } = only(ui, current);
    const others = pages.flatMap(p => p.slots.flatMap(slot => slot.candidates)).filter(c => c.section_id !== current.public_id).map(c => c.section_name);
    expect(new Set(others)).toEqual(new Set(["Welcome", "Short <form>", "Long form"]));
    for (const name of ["Start here", "Application", "Confirm details", ...others]) expect(layers.textContent, name).not.toContain(name);
    expect(layers.textContent).not.toMatch(/Screen \d/);
    const { email, group } = parts(ui.content());
    const groupItem = row.querySelector('[data-outline-qid="' + group.question_id + '"]')!.closest("li")!;
    expect(groupItem.querySelector('[data-outline-qid="' + email.question_id + '"]')).toBeTruthy();
    ui.pick(email.question_id);
    expect(ui.studio.selected()).toBe(email);
    ui.studio.select(group.question_id);
    expect(ui.document.querySelectorAll("[data-outline-selected]").map(r => r.getAttribute("data-outline-qid"))).toEqual([group.question_id]);
    heading.click();
    expect(ui.studio.selected()).toBeNull();
    // The Section row is highlighted after its part selection clears.
    expect(ui.document.querySelectorAll("[data-outline-qid][data-outline-selected]")).toHaveLength(0);
    expect(ui.document.querySelectorAll("[data-outline-selected]")).toEqual([heading]);
    expect(heading.getAttribute("aria-pressed")).toBe("true");
    expect(ui.content()).toEqual(current.content_json);
  });

  it("shows the same single section with the editor's quote attribute and without a quote", async () => {
    const shared = mount(welcome, { attribute: String(quote.id) });
    await settled();
    only(shared, welcome);
    const alone = mount();
    await settled();
    expect(alone.reads).toEqual([]);
    only(alone, current);
  });

  it("needs no funnel: the section stands complete and says nothing when the structure request would fail", async () => {
    const ui = mount(current, { context: 999999 });
    await settled();
    only(ui, current);
    expect(ui.get("[data-outline-load-error]")?.hidden ?? true, "no funnel message in Layers").toBe(true);
    ui.pick(parts(ui.content()).group.question_id);
    expect(ui.studio.selected()?.type).toBe("Stack");
    expect(ui.content()).toEqual(current.content_json);
  });

  it("duplicates a group through studio.duplicate with the island's exact IDs and fields, then undoes and redoes it", () => {
    const ui = mount();
    const ref = island(ui);
    const { group } = parts(ui.content());
    const duplicate = vi.spyOn(ui.studio, "duplicate");
    const undo = vi.spyOn(ui.studio, "undo"), redo = vi.spyOn(ui.studio, "redo");
    ui.pick(group.question_id);
    const copy = ref.duplicateNode(group.question_id)!;
    ui.action("duplicate").click();
    expect(duplicate).toHaveBeenCalledExactlyOnceWith(group.question_id);
    expect(ui.studio.selected()).toEqual(copy);
    checkHistory(ui, current.content_json, ref.content);
    expect(undo).toHaveBeenCalledTimes(1);
    expect(redo).toHaveBeenCalledTimes(1);
    ui.pick(copy.question_id);
    ui.action("delete").click();
    checkHistory(ui, ref.content, current.content_json);
  });

  it.each(["Stack", "CardPanel", "GridContainer", "Columns"])("groups as %s and ungroups exactly as the Studio does", type => {
    const ui = mount();
    const ref = island(ui);
    const { email } = parts(ui.content());
    ui.pick(email.question_id);
    const changed = vi.spyOn(ui.studio, "afterModelChange");
    const wrapper = ref.wrapSelection(email.question_id, type)!;
    ui.wrap(type);
    expect(ui.studio.selected()).toEqual(wrapper);
    expect(changed).toHaveBeenCalledTimes(1);
    const grouped = structuredClone(ref.content);
    checkHistory(ui, current.content_json, grouped);
    ui.pick(wrapper.question_id);
    const children = ref.ungroupSelection(wrapper.question_id)!;
    ui.action("ungroup").click();
    expect(ui.studio.selected()).toEqual(children[0]);
    expect(changed).toHaveBeenCalledTimes(2);
    checkHistory(ui, grouped, ref.content);
  });

  // B174, through the list's own handler and the real Studio.
  it("the list puts a text into an item of a Fold-out, and out of the whole Fold-out; a lone part stays open with the reason", () => {
    const words = (id: string) => ({ type: "TextBlock", question_id: id, props: { role: "body", text: id } });
    const item = (id: string) => ({ type: "Stack", question_id: id, children: [words(id + "_title"), words(id + "_body")] });
    const fold = (id: string, ...children: object[]) => ({ type: "Stack", question_id: id, props: { dyn: { show_as: { mode: "collapsible" } } }, children });
    const ui = mount();
    const picture = { type: "ImageBlock", question_id: "q_picture", props: {} };
    ui.content().components.splice(0, Infinity, ...[fold("q_fold", item("q_one"), item("q_two")), fold("q_empty"), words("q_move"), words("q_lone"), picture] as any[]);
    ui.studio.afterModelChange();
    const node = (id: string): any => { const find = (list: any[]): any => { for (const n of list) { const hit = n.question_id === id ? n : find(n.children ?? []); if (hit) return hit; } }; return find(ui.content().components); };
    const ids = (id: string) => node(id).children.map((n: any) => n.question_id);
    const note = ui.get("[data-studio-drop-refusal]");
    ui.pick("q_move"); ui.into("q_fold");
    expect([ids("q_fold"), ids("q_two")]).toEqual([["q_one", "q_two"], ["q_two_title", "q_two_body", "q_move"]]);
    expect(note.hidden).toBe(true);
    ui.pick("q_move"); ui.action("move-out").click();
    expect(ui.content().components.map((n: any) => n.question_id).slice(0, 2)).toEqual(["q_fold", "q_move"]);
    ui.pick("q_picture"); ui.into("q_empty");
    expect([ids("q_empty"), note.hidden, note.textContent]).toEqual([["q_picture"], false, "This part stays open: a Fold-out needs a title. Put a text into it."]);
    ui.pick("q_lone"); ui.into("q_empty");
    expect([ids("q_empty"), note.hidden]).toEqual([["q_picture", "q_lone"], true]);
  });

  it("moves the original part into a group and out after it, with one history step per move", () => {
    const ui = mount();
    const ref = island(ui);
    const { button, group } = parts(ui.content());
    ui.pick(button.question_id);
    expect(ui.move.querySelectorAll("option").slice(1).map(o => o.value))
      .toEqual(ref.moveIntoTargets(button.question_id).map(t => t.qid));
    expect(ref.moveIntoContainer(button.question_id, group.question_id)).toBe(true);
    ui.into(group.question_id);
    expect(ui.studio.selected()).toBe(button);
    const inside = structuredClone(ref.content);
    checkHistory(ui, current.content_json, inside);
    ui.pick(button.question_id);
    expect(ref.moveOutOfContainer(button.question_id)).toBe(true);
    ui.action("move-out").click();
    checkHistory(ui, inside, ref.content);
  });

  it("preserves row cleanup and other layout properties when dissolving nested rows", async () => {
    const content = structuredClone(current.content_json);
    const { group, email } = parts(content);
    const mate: Part = { type: "TextBlock", question_id: "mate", props: { text: "Contact" }, layout: { row: "outer" } };
    content.components.splice(content.components.indexOf(group), 0, mate);
    group.layout = { row: "outer" };
    group.children![0]!.layout = { row: "inner" };
    email.layout = { row: "inner", width: "m" };
    const draft = await saveSection("Contact rows", content);
    const ui = mount(draft);
    const ref = island(ui);
    ui.pick(group.question_id);
    expect(ref.ungroupSelection(group.question_id)).toBeTruthy();
    ui.action("ungroup").click();
    checkHistory(ui, draft.content_json, ref.content);
    const saved = await request<Section>("PATCH", "/sections/" + draft.public_id, { content_json: ui.content() });
    expect(saved.content_json).toEqual(ref.content);
  });

  it("offers the island's eligible groups and refuses wrapping beyond its nesting limit", () => {
    const content = structuredClone(current.content_json);
    content.components.push({ type: "QuestionGrid", question_id: "questions", children: [] });
    const ui = mount({ ...current, content_json: content });
    const ref = island(ui);
    const { group, email, button } = parts(ui.content());
    function checkTargets(qid: string) {
      ui.pick(qid);
      expect(ui.move.querySelectorAll("option").slice(1).map(o => o.value)).toEqual(ref.moveIntoTargets(qid).map(t => t.qid));
    }
    checkTargets(email.question_id);
    expect(ui.move.querySelector('option[value="questions"]')).toBeTruthy();
    checkTargets(button.question_id);
    expect(ui.move.querySelector('option[value="questions"]')).toBeNull();
    const maxDepth = JSON.parse(ui.get("#lg-studio-meta").textContent).max_depth;
    for (let depth = 1; depth < maxDepth; depth++) {
      checkTargets(group.question_id);
      const wrapper = ref.wrapSelection(group.question_id, "Stack")!;
      ui.wrap("Stack");
      expect(ui.studio.selected()).toEqual(wrapper);
    }
    checkTargets(group.question_id);
    expect(ref.wrapSelection(group.question_id, "Stack")).toBeNull();
    expect(ui.get("[data-outline-group]").hidden).toBe(true);
    ui.wrap("Stack");
    expect(ui.content()).toEqual(ref.content);
  });

  it("uses the catalogue's conditional part names and opens kept rows read-only", () => {
    const content = structuredClone(current.content_json);
    const { group } = parts(content);
    group.props = { dyn: { show_as: { mode: "slides" }, stick: { to: "bottom" } } };
    const kept: Part = { type: "ReassuranceBadge", question_id: "kept", props: { text: "Stored reassurance" } };
    content.components.push(kept);
    const ui = mount({ ...current, content_json: content });
    const entry = CATALOGUE.find(e => e.id === entryForNode(group))!;
    expect(entry.id).toBe("part-slides");
    expect(ui.row(group.question_id).querySelector("button")!.textContent).toBe(entry.name);
    const row = ui.row(kept.question_id);
    expect(CATALOGUE.find(e => e.id === entryForNode(kept))?.readOnly).toBe(true);
    expect(row.hasAttribute("data-outline-kept")).toBe(true);
    ui.pick(kept.question_id);
    expect(ui.studio.selected()).toEqual(kept);
    expect(ui.get("[data-outline-group]").hidden).toBe(true);
    expect(ui.move.disabled).toBe(true);
    for (const action of ["duplicate", "ungroup", "move-out", "delete"]) {
      expect(ui.action(action).disabled).toBe(true);
      ui.action(action).click();
    }
    row.fire("keydown", { key: "Delete" });
    ui.wrap("CardPanel");
    expect(ui.content()).toEqual(content);
  });

  it("emits the outline markup and its script only with the V2 Studio flag", () => {
    const view = { ...current, content: current.content_json };
    const classic = renderSectionStudio(view, summary, "", false, 0);
    expect(classic).not.toContain("data-outline-screen");
    expect(classic).not.toContain('data-studio-module="outline"');
    expect(SECTION_STUDIO_SCRIPT).not.toContain("data-outline-act");
    mount();
    expect(SECTION_STUDIO_SCRIPT).toContain("data-outline-act");
  });
});
