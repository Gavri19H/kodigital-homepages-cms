import { runInNewContext } from "node:vm";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type { BoardPage } from "../src/admin/leadgen/quotes-tabs/shared";
import { confirmEs5 } from "../src/admin/leadgen/studio/messages";
import { module as outline } from "../src/admin/leadgen/studio/outline";
import admin from "../src/admin/router";
import type { LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { call, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const api = "/api/admin/leadgen";
type Entity = { id: number; public_id: string };
type Section = Entity & { section_name: string; headline_text: string; content_json: LeadgenSectionContent };
type Copy = Section & { duplicated_from: Entity };
type Tree = { shared_page: BoardPage; funnels: { active_variant_pages: BoardPage[] }[] };
type SubmittedPage = { name?: string | null; slots: unknown[] };
let db: SqliteDb;
beforeEach(() => { db = createDb(); });
afterEach(() => db.close());

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await call(db, method, api + path, body);
  expect(response.status, method + " " + path + " " + JSON.stringify(response.json.fields)).toBe(method === "POST" ? 201 : 200);
  return response.json as T;
}

async function fixture(emptyOuterPages = false) {
  function createSection(name: string) {
    return request<Section>("POST", "/sections", {
      activity: "quote_funnel", vertical: "finance", section_name: name, headline_text: name,
      content_json: { components: [{ type: "TextBlock", question_id: "intro", props: { text: name } }] },
    });
  }
  const welcome = await createSection("Welcome");
  const details = await createSection("Details");
  const short = await createSection("Short plan");
  const long = await createSection("Long plan");
  const quote = await request<Entity & { funnels: { variants: Entity[] }[] }>("POST", "/quotes", {
    quote_name: "Screen actions", activity: "quote_funnel", verticals: ["finance"],
  });
  const quotePath = "/quotes/" + quote.public_id;
  const variantPath = "/variants/" + quote.funnels[0]!.variants[0]!.public_id;
  await request("PUT", quotePath + "/shared-page", { name: "Shared welcome", sections: [{ section_id: welcome.id }] });
  const fixed = (s: Section) => ({ kind: "fixed", section_id: s.public_id });
  const cases = [short, long].map((s, i) => ({
    conditions: { groups: [{ field: "state", op: "eq", value: i === 0 ? "CA" : "NY" }] }, section_id: s.public_id,
  }));
  const allocations = [{ section_id: long.public_id, bp: 7250 }, { section_id: short.public_id, bp: 2750 }];
  const submitted = [
    { name: "Start & qualify", slots: emptyOuterPages ? [] : [fixed(details)] },
    { name: "Plan <options>", slots: [
      fixed(details), { kind: "ruled", cases, default_section_id: details.public_id },
      { kind: "ab", allocations }, fixed(details),
    ] },
    { name: null, slots: emptyOuterPages ? [] : [fixed(long), fixed(details)] },
  ];
  await request("PUT", variantPath, { pages: submitted });
  const read = () => request<Tree>("GET", quotePath + "/structure");
  const initial = await read();
  expect(initial.funnels).toHaveLength(1);
  expect(initial.funnels[0]!.active_variant_pages).toHaveLength(3);
  return { quote, quotePath, variantPath, details, short, long, cases, submitted, initial, read };
}
type Fixture = Awaited<ReturnType<typeof fixture>>;

async function mount(f: Fixture) {
  const html = outline.html({ quoteId: f.quote.id, sectionPublicId: f.details.public_id, live: false });
  const document = miniDocument('<html><body><div data-studio-module="outline">' + html + '</div></body></html>');
  const root = document.querySelector('[data-studio-module="outline"]')!;
  // Track browser focus so the next keystroke is delivered where the action left it.
  let active = document.body!;
  Object.defineProperty(document, "activeElement", { get: () => active });
  function trackFocus(node: MiniNode) {
    node.focus = () => { active = node; };
    return node;
  }
  root.all().forEach(trackFocus);
  const create = document.createElement;
  // T229.2 uses the CMS question. Supply only the missing native dialog lifecycle.
  const questions: MiniNode[] = [];
  document.createElement = tag => {
    const node = trackFocus(create(tag));
    if (tag === "dialog") Object.assign(node, {
      showModal() { node.setAttribute("open", ""); questions.push(node); },
      close(returnValue: string) { Object.assign(node, { returnValue }); node.fire("close"); },
      remove() { node.parentNode!.removeChild(node); },
    });
    return node;
  };
  async function answer(choice: "Cancel" | "Delete", title?: string) {
    const dialog = document.querySelector("dialog[open]")!;
    const heading = dialog.querySelector("b")!.textContent;
    if (title) expect(heading).toBe(title);
    expect(dialog.getAttribute("aria-label")).toBe(heading);
    expect(dialog.querySelector("p")!.textContent).toBe("Only from this version of the funnel.");
    const buttons = dialog.querySelectorAll("button");
    expect(buttons.map(b => b.textContent)).toEqual(["Cancel", "Delete"]);
    buttons.find(b => b.textContent === choice)!.click();
    // T452.3 checks for changed screens before closing the question.
    await vi.waitFor(() => expect(document.querySelector("dialog") === null).toBe(true));
  }

  const reads: Tree[] = [], copies: Copy[] = [];
  const puts: { status: number; body: { pages: SubmittedPage[]; clear_all?: boolean }; tag: string | null }[] = [];
  const calls: string[] = [];
  const bindings = env(db);
  const fetch = async (path: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    calls.push(method + " " + path);
    const response = await admin.request(path, init, bindings);
    if (path === api + f.quotePath + "/structure") reads.push(await response.clone().json() as Tree);
    if (method === "PUT") puts.push({ status: response.status, body: JSON.parse(String(init?.body)), tag: new Headers(init?.headers).get("If-Match") });
    if (path.endsWith("/duplicate") && response.ok) copies.push(await response.clone().json() as Copy);
    return response;
  };
  const handlers = new Map<string, (detail: { qid: string | null }) => void>();
  const studio = {
    state: () => ({ content: f.details.content_json, public_id: f.details.public_id }),
    selected: () => null, select: (qid: string | null) => handlers.get("select")?.({ qid }),
    on: (name: string, handler: (detail: { qid: string | null }) => void) => handlers.set(name, handler),
    issues: () => [], undo: vi.fn(), redo: vi.fn(),
  };
  const confirmStep = runInNewContext("("+confirmEs5+")", { document });
  runInNewContext(outline.script, {
    window: { addEventListener() {}, __studio: { messages: { confirmStep } }, location: { search: "?quote_id=" + f.quote.public_id },
      __LG_INSPECTOR__: { module: (_name: string, impl: { mount(root: MiniNode, bridge: typeof studio): void }) => impl.mount(root, studio) } },
    document, fetch, TextEncoder, URLSearchParams, crypto, setTimeout() {}, clearTimeout() {},
  });
  const rows = () => root.querySelectorAll('[data-outline-row="screen"]');
  const pick = (row: MiniNode) => { row.focus(); row.click(); };
  const action = (name: string) => root.querySelector('[data-outline-screen-act="' + name + '"]')!;
  const name = root.querySelector("[data-outline-screen-name]")!;
  const key = (key: string, modifiers: { ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean } = {}) => active.fire("keydown", { key, ...modifiers });
  await vi.waitFor(() => expect(rows()).toHaveLength(4));
  return { f, root, rows, pick, action, name, key, active: () => active, questions, answer, puts, copies, reads, calls, studio };
}
type UI = Awaited<ReturnType<typeof mount>>;

function pageBytes(page: BoardPage) {
  return JSON.stringify({ name: page.name, slots: page.slots.map(({ slot_id, slot_revision, ...rest }) => rest) });
}
function expectPages(actual: BoardPage[], expected: BoardPage[]) {
  expect(actual.map(p => p.position)).toEqual(expected.map((_, i) => i));
  expect(actual.map(pageBytes)).toEqual(expected.map(pageBytes));
}

// Check the persisted structure AND the rail drawn by the module's own post-write GET.
async function saved(ui: UI, count: number) {
  await vi.waitFor(() => {
    expect(ui.puts).toHaveLength(count);
    expect(ui.calls.slice(ui.calls.lastIndexOf("PUT " + api + ui.f.variantPath) + 1)).toEqual(["GET " + api + ui.f.quotePath + "/structure"]);
    expect(ui.action("duplicate").disabled).toBe(false);
    expect(ui.root.querySelector("[data-outline-order-error]")!.hidden).toBe(true);
  });
  const tree = await ui.f.read();
  expect(ui.reads.at(-1)).toEqual(tree);
  expect(tree.shared_page).toEqual(ui.f.initial.shared_page);
  const pages = tree.funnels[0]!.active_variant_pages;
  const screens = [tree.shared_page, ...pages];
  expect(ui.rows().map(row => row.closest("li")!.getAttribute("data-outline-screen"))).toEqual(screens.map(p => p.page_id));
  for (const [i, row] of ui.rows().entries()) {
    const page = screens[i]!;
    expect(row.textContent).toBe(page.name ?? "Screen " + i);
    expect(row.closest("li")!.querySelectorAll("[data-outline-section]").map(s => s.getAttribute("data-outline-section")))
      .toEqual(page.slots.flatMap(s => s.candidates.map(c => c.section_id)));
  }
  expect(ui.puts.every(p => p.tag && p.status === 200)).toBe(true);
  expect(ui.calls.filter(c => c.startsWith("PUT "))).toEqual(Array(count).fill("PUT " + api + ui.f.variantPath));
  return pages;
}
function undo(ui: UI, redo = false) {
  expect(ui.active().getAttribute("data-outline-row")).toBe("screen");
  expect(ui.key(redo ? "Z" : "z", redo ? { ctrlKey: true, shiftKey: true } : { metaKey: true }).defaultPrevented).toBe(true);
  expect(ui.studio.undo).not.toHaveBeenCalled();
  expect(ui.studio.redo).not.toHaveBeenCalled();
}

describe("fn-outline Screen actions, L2-10", () => {
  it.each(["up", "down"] as const)("moves the selected screen %s and restores its slots with one undo", async direction => {
    const f = await fixture(), ui = await mount(f);
    const pages = f.initial.funnels[0]!.active_variant_pages;
    ui.pick(ui.rows()[0]!);
    expect(ui.name.disabled).toBe(true);
    for (const action of ["duplicate", "up", "down", "delete"]) {
      expect(ui.action(action).disabled).toBe(true);
      ui.action(action).click();
    }
    ui.pick(ui.rows()[1]!);
    expect(ui.action("up").disabled).toBe(true);
    ui.pick(ui.rows()[3]!);
    expect(ui.action("down").disabled).toBe(true);
    ui.pick(ui.rows()[2]!);
    expect(ui.root.querySelector("[data-outline-screen-tools]")!.closest("li")).toBe(ui.rows()[2]!.closest("li"));
    expect(ui.name.closest("label")!.textContent.trim()).toBe("Screen name");
    expect(["duplicate", "up", "down", "delete"].map(a => ui.action(a).textContent)).toEqual(["Duplicate screen", "Move up", "Move down", "Delete screen"]);
    expect(ui.puts).toHaveLength(0);
    ui.action(direction).click();
    const order = direction === "up" ? [1, 0, 2] : [0, 2, 1];
    expectPages(await saved(ui, 1), order.map(i => pages[i]!));
    expect(ui.puts[0]!.body.pages[order.indexOf(2)]).not.toHaveProperty("name");
    expect(ui.active().textContent).toBe("Plan <options>");
    undo(ui);
    expectPages(await saved(ui, 2), pages);
  });

  it.each([1, 2])("renames page %i in place, cancels on Esc and restores the exact author label on undo", async index => {
    const f = await fixture(), ui = await mount(f);
    const pages = f.initial.funnels[0]!.active_variant_pages;
    ui.pick(ui.rows()[index + 1]!);
    expect(ui.key("Enter").defaultPrevented).toBe(true);
    expect(ui.active()).toBe(ui.name);
    const original = pages[index]!.name;
    expect(ui.name.value).toBe(original ?? "");
    ui.name.value = "Discard this";
    ui.key("Escape");
    expect(ui.name.value).toBe(original ?? "");
    expect(ui.active()).toBe(ui.rows()[index + 1]);
    ui.key("Enter");
    ui.key("Enter");
    expect(ui.calls).toEqual(["GET " + api + f.quotePath + "/structure"]);
    ui.key("Enter");
    ui.name.value = "Creating your plan";
    ui.key("Enter");
    const renamed = pages.map((p, i) => i === index ? { ...p, name: "Creating your plan" } : p);
    expect(await saved(ui, 1)).toEqual(renamed); // A label-only PUT even keeps the server IDs and revisions.
    undo(ui);
    expect(await saved(ui, 2)).toEqual(pages);
    expect(ui.key("z", { ctrlKey: true }).defaultPrevented).toBe(false);
    expect(ui.calls.every(c => c.endsWith("/structure") || c === "PUT " + api + f.variantPath)).toBe(true);
  });

  it("asks which screen to delete, keeps its library sections and restores the page on undo", async () => {
    const f = await fixture(), ui = await mount(f);
    const [first, middle, last] = f.initial.funnels[0]!.active_variant_pages;
    const uniqueSectionPath = "/sections/" + f.short.public_id;
    const librarySection = await request("GET", uniqueSectionPath);
    ui.pick(ui.rows()[2]!);
    ui.action("delete").click();
    await ui.answer("Cancel", "Delete “Plan <options>”?");
    expect(await f.read()).toEqual(f.initial);
    expect(ui.puts).toHaveLength(0);
    ui.action("delete").click();
    await ui.answer("Delete");
    expectPages(await saved(ui, 1), [first!, last!]);
    expect(await request("GET", uniqueSectionPath)).toEqual(librarySection);
    undo(ui);
    expectPages(await saved(ui, 2), [first!, middle!, last!]);
    expect(ui.active().textContent).toBe("Plan <options>");
    expect(ui.questions).toHaveLength(2);
  });

  it("copies each distinct section, remaps every slot and reuses the same independent copies on redo", async () => {
    const f = await fixture(), ui = await mount(f);
    const [first, source, last] = f.initial.funnels[0]!.active_variant_pages;
    ui.pick(ui.rows()[2]!);
    ui.action("duplicate").click();
    const pages = await saved(ui, 1);
    expect(pages).toHaveLength(4);
    expectPages([pages[0]!, pages[1]!], [first!, source!]);
    expect(pageBytes(pages[3]!)).toBe(pageBytes(last!));
    const copy = pages[2]!;
    expect(copy.name).toBe(source!.name + " (copy)");
    expect(ui.active().textContent).toBe(copy.name);
    expect(ui.copies).toHaveLength(3);
    const copies = new Map(ui.copies.map(s => [s.duplicated_from.public_id, s]));
    for (const s of [f.details, f.short, f.long]) {
      const dup = copies.get(s.public_id)!;
      expect(dup.id).not.toBe(s.id);
      expect(dup.public_id).not.toBe(s.public_id);
      expect(dup.section_name).toBe(s.section_name + " (copy)");
      expect(dup.content_json).toEqual(s.content_json);
    }
    expect(copy.slots.map(s => s.kind)).toEqual(["fixed", "ruled", "ab", "fixed"]);
    for (const [i, slot] of copy.slots.entries()) {
      expect(slot.position).toBe(i);
      expect(slot.candidates).toEqual(source!.slots[i]!.candidates.map(c => {
        const dup = copies.get(c.section_id)!;
        return { ...c, section_id: dup.public_id, section_name: dup.section_name };
      }));
    }
    expect(copy.slots[1]!.rules).toEqual({
      cases: f.cases.map(c => ({ ...c, section_id: copies.get(c.section_id)!.id })),
      default_section_id: copies.get(f.details.public_id)!.id,
    });
    expect(copy.slots[2]!.allocations).toEqual([
      { section_id: copies.get(f.long.public_id)!.id, bp: 7250 }, { section_id: copies.get(f.short.public_id)!.id, bp: 2750 },
    ]);
    const dup = copies.get(f.short.public_id)!;
    await request("PATCH", "/sections/" + dup.public_id, { headline_text: "An independent edit" });
    expect((await request<Section>("GET", "/sections/" + f.short.public_id)).headline_text).toBe(f.short.headline_text);
    undo(ui);
    expectPages(await saved(ui, 2), [first!, source!, last!]);
    for (const s of ui.copies) expect((await request<Section>("GET", "/sections/" + s.public_id)).section_name).toBe(s.section_name);
    undo(ui, true);
    expectPages(await saved(ui, 3), pages);
    expect(ui.copies).toHaveLength(3);
    expect((await request<Section>("GET", "/sections/" + dup.public_id)).headline_text).toBe("An independent edit");
  });

  it("the sections of a duplicated screen name each other's new questions (REQUESTS row 2954)", async () => {
    const f = await fixture();
    const lanesOff = globalThis.__LG_DYN_LANES_OFF__;
    globalThis.__LG_DYN_LANES_OFF__ = false; // a text with an answer in it is a newer-engine part
    onTestFinished(() => { globalThis.__LG_DYN_LANES_OFF__ = lanesOff; });
    await markNewerEngine(db);
    await request("PATCH", "/sections/" + f.details.public_id, { content_json: { components: [
      { type: "FreeTextQuestion", question_id: "asks", internal_field: "goal", props: { label: "Goal" } }] } });
    await request("PATCH", "/sections/" + f.short.public_id, { content_json: { components: [
      { type: "HelperText", question_id: "says", props: { text: "{{v:s1}}", dyn: { vars: { spans: { s1: { var: "answer:q_asks" } } } } } }] } });
    const ui = await mount(f);
    ui.pick(ui.rows()[2]!);
    ui.action("duplicate").click();
    await saved(ui, 1);
    const content = async (s: Section) => {
      const copy = ui.copies.find(c => c.duplicated_from.public_id === s.public_id)!;
      return ((await request<Section>("GET", "/sections/" + copy.public_id)).content_json as { components: Record<string, any>[] }).components;
    };
    const asked = (await content(f.details))[0]!;
    expect(asked.internal_field).toMatch(/^goal_c[0-9a-z]{6}$/);
    expect((await content(f.short))[0]!.props.dyn.vars.spans.s1.var).toBe("answer:q_" + asked.question_id);
  });

  it("queues immediate Ctrl-Z while the sections are being duplicated", async () => {
    const f = await fixture(), ui = await mount(f);
    ui.pick(ui.rows()[2]!);
    expect(ui.key("d", { ctrlKey: true }).defaultPrevented).toBe(true);
    expect(ui.key("z", { ctrlKey: true }).defaultPrevented).toBe(true);
    expectPages(await saved(ui, 2), f.initial.funnels[0]!.active_variant_pages);
    expect(ui.reads[1]!.funnels[0]!.active_variant_pages[2]!.name).toBe("Plan <options> (copy)");
    expect(ui.copies).toHaveLength(3);
  });

  it("preserves a page whose archived section the pages PUT would refuse to restore", async () => {
    const f = await fixture(), ui = await mount(f);
    await request("PATCH", "/sections/" + f.short.public_id, { status: "archived" });
    const before = await f.read();
    const refused = await call(db, "PUT", api + f.variantPath, { pages: [...f.submitted, f.submitted[1]] });
    expect(refused.status).toBe(400);
    expect(JSON.stringify(refused.json.fields)).toContain("archived");
    ui.pick(ui.rows()[2]!);
    expect(ui.key("Delete").defaultPrevented).toBe(true);
    await ui.answer("Delete");
    await vi.waitFor(() => {
      expect(ui.root.querySelector("[data-outline-order-error]")!.textContent).toContain("Short plan");
      expect(ui.action("delete").disabled).toBe(false);
    });
    expect(ui.puts).toHaveLength(0);
    expect(await f.read()).toEqual(before);
  });

  it("keeps a newer board label after a stale duplicate and retries using the saved library copies", async () => {
    const f = await fixture(), ui = await mount(f);
    ui.pick(ui.rows()[2]!);
    await request("PUT", f.variantPath, { pages: f.submitted.map((p, i) => i === 0 ? { ...p, name: "New board label" } : p) });
    const latest = await f.read();
    ui.action("duplicate").click();
    await vi.waitFor(() => {
      expect(ui.puts.map(p => p.status)).toEqual([412]);
      expect(ui.rows()[1]!.textContent).toBe("New board label");
      expect(ui.action("duplicate").disabled).toBe(false);
    });
    expect(await f.read()).toEqual(latest);
    expect(ui.copies).toHaveLength(3);
    const error = ui.root.querySelector("[data-outline-order-error]")!;
    for (const copy of ui.copies) expect(error.textContent).toContain(copy.section_name);
    ui.action("duplicate").click();
    await vi.waitFor(() => expect(ui.rows()).toHaveLength(5));
    const inserted = (await f.read()).funnels[0]!.active_variant_pages;
    expect(inserted[0]!.name).toBe("New board label");
    expect(inserted[2]!.slots[0]!.candidates[0]!.section_id).toBe(ui.copies[0]!.public_id);
    undo(ui);
    await vi.waitFor(() => expect(ui.rows()).toHaveLength(4));
    expectPages((await f.read()).funnels[0]!.active_variant_pages, latest.funnels[0]!.active_variant_pages);
    expect(ui.copies).toHaveLength(3);
  });

  it("explicitly removes the last placement, guards the final page and undoes both deletions in order", async () => {
    const f = await fixture(true), ui = await mount(f);
    const [first, middle, last] = f.initial.funnels[0]!.active_variant_pages;
    ui.pick(ui.rows()[2]!);
    ui.action("delete").click();
    await ui.answer("Delete");
    expectPages(await saved(ui, 1), [first!, last!]);
    expect(ui.puts[0]!.body.clear_all).toBe(true);
    ui.action("delete").click();
    await ui.answer("Delete");
    expectPages(await saved(ui, 2), [first!]);
    expect(ui.action("delete").disabled).toBe(true);
    ui.action("delete").click();
    expect(ui.questions).toHaveLength(2);
    undo(ui);
    expectPages(await saved(ui, 3), [first!, last!]);
    undo(ui);
    expectPages(await saved(ui, 4), [first!, middle!, last!]);
  });
});
