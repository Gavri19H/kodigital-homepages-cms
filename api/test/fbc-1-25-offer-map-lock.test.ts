import { Script } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { fixUrl } from "../src/admin/leadgen/dynamic/check/fix-links";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import * as specs from "../src/admin/leadgen/inspector/spec";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { addSite, call, createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

const entry = "scr-answer-offer-map";
const buttons = entry + "/mapping/btns-10";
const valueTable = entry + "/mapping/value-per-answer-allstate";
const prefix = "/api/admin/leadgen/";
type Id = { id: number; public_id: string };
type Quote = Id & { funnels: { variants: Id[] }[] };
type Choice = { label: string; value: string | number };
type Question = { question_id: string; choices: Choice[] };
type Section = Id & { content_json: { components: Question[] }; answer_maps: { question_id: string; output_value_map: Record<string, string> }[] };
type MappedQuestion = Question & { section_public_id: string; output_value_map: Record<string, string> };
type Rows = (question: MappedQuestion) => { rows: string[][] };
type Client = {
  populate(entry: string, question: MappedQuestion): void;
  readonly(name: string, rows: Rows): void;
  collect(record: MappedQuestion): { record: MappedQuestion; changed: boolean };
  changes(): unknown[];
  lock: {
    isLocked(qid: string, field: string, value: string): boolean;
    unlock(qid: string, field: string, value: string): Promise<boolean>;
    feeds(qid: string, field: string, value: string): Promise<unknown[]>;
  };
};
let db: SqliteDb;
let quote: Quote;
let placed: MappedQuestion;
let draft: MappedQuestion;
let shared: MappedQuestion;

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const result = await call(db, method, prefix + path, body);
  expect(result.status, method + " " + path + " " + JSON.stringify(result.json)).toBe(method === "POST" ? 201 : 200);
  return result.json as T;
}

async function savedMapping(name: string, qid: string, offer: Id) {
  const created = await request<Id>("POST", "sections", {
    section_name: name, headline_text: "Choose coverage", activity: "quote_funnel", vertical: "finance",
    content_json: { components: [{
      type: "ButtonAnswerGroup", question_id: qid, question_key: "coverage_report", internal_field: "coverage", answer_type: "enum",
      choices: [{ label: "Individual", value: 0, analytics_id: "individual" },
        { label: "Family", value: "family & friends", analytics_id: "family" }],
    }, { type: "ContinueButton", question_id: "continue" }] },
    selected_offers: [offer.id], answer_maps: [{
      offer_id: offer.id, offer_payload_field_path: "data.coverage", question_id: qid,
      provider_expected_type: "string", output_value_map: { "0": "I", "family & friends": "F" },
    }],
  });
  const saved = await request<Section>("GET", "sections/" + created.public_id);
  const map = saved.answer_maps[0]!;
  const question = saved.content_json.components.find(part => part.question_id === map.question_id)!;
  return { ...question, section_public_id: saved.public_id, output_value_map: map.output_value_map };
}

const mappedRows: Rows = question => ({
  rows: question.choices.map(choice => [choice.label, String(choice.value), question.output_value_map[choice.value] ?? ""]),
});

type Read = (path: string, init: RequestInit) => Promise<Response>;
const read: Read = async (path, init) => admin.request(path, init, env(db));

function screen(quoteId: number | null, hostLive: boolean, readUsage: Read = read, search = "") {
  const html = renderInspectorV2({ sectionPublicId: null, quoteId, live: hostLive }, { entries: [entry] });
  const document = miniDocument("<html><body>" + html + "</body></html>");
  const table = document.querySelector('[data-insp-control="' + valueTable + '"]')!;
  const slot = document.querySelector('[data-insp-widget-slot="lock"]')!;
  const window = { addEventListener() {}, location: new URL("https://cms.example/admin/leadgen/offers" + search) } as { addEventListener(): void; location: URL; __LG_INSPECTOR__: Client };
  const requests: [string, string][] = [];
  const fetch = (path: string, init: RequestInit = {}) => {
    requests.push([init.method ?? "GET", path]);
    return readUsage(path, init);
  };
  // mini-dom delivers the table's child-list change explicitly in the redraw test.
  let tableChanged = () => {};
  class MutationObserver {
    constructor(private callback: () => void) {}
    observe(target: MiniNode) { if (target === table) tableChanged = this.callback; }
    disconnect() { tableChanged = () => {}; }
  }
  new Script(inspectorClientScript()).runInNewContext({ document, window, fetch, URL, URLSearchParams, MutationObserver });
  const client = window.__LG_INSPECTOR__;
  client.readonly("Mapped answers", mappedRows);
  const unlock = vi.spyOn(client.lock, "unlock");
  const feeds = vi.spyOn(client.lock, "feeds");
  return { client, slot, document, requests, unlock, feeds, tableChanged: () => tableChanged(),
    populate: (question: MappedQuestion) => client.populate(entry, question),
    cells: () => table.querySelector("tbody")!.children.map(row => row.children.map(cell => {
      // T343.3 replaced the lock character with one labelled SVG before the value.
      const signs = cell.querySelectorAll("[data-insp-offer-map-lock]");
      if (!signs.length) return cell.textContent;
      expect(signs).toHaveLength(1);
      expect(cell.firstChild).toBe(signs[0]);
      expect(signs[0]!.getAttribute("role")).toBe("img");
      expect(signs[0]!.querySelectorAll("svg")).toHaveLength(1);
      return { sign: signs[0]!.getAttribute("aria-label"), value: cell.textContent };
    })),
    settled: () => vi.waitFor(() => expect(slot.querySelector('[role="status"]')?.textContent).toBe("")),
  };
}

function usagePath(question: MappedQuestion) {
  return prefix + "sections/" + question.section_public_id + "/usage";
}

function expectNavigation(ui: ReturnType<typeof screen>, question: MappedQuestion, quoteId: number | null) {
  const links = ui.slot.querySelectorAll("a");
  expect(links.map(link => link.textContent)).toEqual(["Unlock a value… (opens the part)", "Open the part to edit ›"]);
  const action = fixUrl({ rule: entry, key: buttons, level: "warning", message: "", section: question.section_public_id,
    qid: question.question_id, tab: "action" }, { quote: { ...quote, name: "Coverage" }, funnels: [], screens: [], areas: {}, live: true });
  const original = JSON.stringify(question);
  for (const link of links) {
    const href = link.getAttribute("href")!;
    expect(href).toBe(action + (quoteId === null ? "" : "&quote_id=" + quoteId));
    const url = new URL(href, "https://cms.example");
    expect(url.pathname).toBe("/admin/leadgen/sections/" + question.section_public_id + "/edit");
    expect(url.searchParams.get("inspector")).toBeNull();
    expect(url.searchParams.get("q")).toBe(question.question_id);
    expect(link.click().defaultPrevented).toBe(false);
  }
  expect(ui.document.querySelector("dialog")).toBeNull();
  expect(ui.unlock).not.toHaveBeenCalled();
  expect(ui.feeds).not.toHaveBeenCalled();
  expect(ui.client.collect(question)).toMatchObject({ record: question, changed: false });
  expect(ui.client.changes()).toEqual([]);
  expect(JSON.stringify(question)).toBe(original);
}

describe.skipIf(!hasSqlite)("L1-25 read-only offer-map locks", () => {
  beforeAll(async () => {
    db = createDb();
    addSite(db, "coverage", "Coverage", "finance");
    const offer = await request<Id>("POST", "offers", {
      offer_name: "Policy", activity: "quote_funnel", vertical: "finance", placements: ["default"],
      offer_type: "cpl", conversion_tracking_method: "s2s_postback", calls_provider_api: false, bid_source: "static", cap_enabled: false,
    });
    await request("POST", `offers/${offer.id}/payload-schemas`, { schema_json: { version: 1, root: { type: "object",
      children: [{ name: "coverage", path: "data.coverage", type: "string", source: "answer", internal_field: "coverage" }] } } });
    placed = await savedMapping("Published coverage", "q_plan_A", offer);
    draft = await savedMapping("Draft coverage", "q_plan-B", offer);
    const intro = await request<Section>("POST", "sections", {
      section_name: "Introduction", headline_text: "Ready?", activity: "quote_funnel", vertical: "finance",
      content_json: { components: [{ type: "ButtonAnswerGroup", question_id: placed.question_id, internal_field: "ready", answer_type: "enum",
        choices: [{ label: "Later", value: 0, analytics_id: "later" }, { label: "Ready", value: 1, analytics_id: "ready" }] }, { type: "ContinueButton", question_id: "continue" }] },
    });
    shared = { ...intro.content_json.components[0]!, section_public_id: intro.public_id, output_value_map: {} };
    const quoteBody = { quote_name: "Coverage", activity: "quote_funnel", verticals: ["finance"] };
    quote = await request<Quote>("POST", "quotes", quoteBody);
    await request("PUT", `quotes/${quote.id}/shared-page`, { sections: [{ section_id: intro.id }] });
    await request("PUT", `variants/${quote.funnels[0]!.variants[0]!.id}`, { sections: [{ section_id: placed.section_public_id }] });
    const activation = await request<{ enabled: boolean }>("PUT", `quotes/${quote.id}/activation/coverage`, { enabled: true, slug: "coverage" });
    expect(activation.enabled).toBe(true);
    const inactive = await request<Quote>("POST", "quotes", { ...quoteBody, quote_name: "Unpublished" });
    await request("PUT", `variants/${inactive.funnels[0]!.variants[0]!.id}`, { sections: [{ section_id: draft.section_public_id }] });
    db.prepare("PRAGMA query_only = ON").run();

    // Exercise L9b-28's binding on the catalogue screen before that spec lands.
    vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([{ lane: "9b", entries: [entry], pending: [], bindings: {
      [buttons]: { kind: "widget", widget: "lock", covers: [buttons], owns: [], config: { view: "offer-map" } },
      [valueTable]: { kind: "readonly", source: "computed", describe: "Mapped answers" },
    } }]);
    Object.assign(MiniNode.prototype, { insertBefore(this: MiniNode, child: MiniNode, before: MiniNode | null) {
      if (!before) return this.appendChild(child);
      child.parentNode?.removeChild(child);
      const index = this.childNodes.indexOf(before);
      if (index < 0) throw new Error("Missing reference node");
      this.childNodes.splice(index, 0, child);
      child.parentNode = this;
      return child;
    } });
  });
  afterAll(() => {
    vi.restoreAllMocks();
    Reflect.deleteProperty(MiniNode.prototype, "insertBefore");
    db.close();
  });

  it("marks each live saved value and takes both actions to the question in its quote", async () => {
    const ui = screen(quote.id, false);
    const isLocked = vi.spyOn(ui.client.lock, "isLocked");
    ui.populate(placed);
    await ui.settled();
    expect(ui.document.querySelector('[data-insp-control="' + valueTable + '"]')!.querySelector("thead")!.textContent).toBe("AnswerSaved valueSent");
    expect(ui.cells()).toEqual([["Individual", { sign: "Locked", value: "0" }, "I"], ["Family", { sign: "Locked", value: "family & friends" }, "F"]]);
    expect(isLocked.mock.calls).toEqual(placed.choices.map(choice => [placed.question_id, "value", String(choice.value)]));
    expectNavigation(ui, placed, quote.id);
    expect(ui.requests).toEqual([["GET", usagePath(placed)]]);
    expect(ui.client.lock.isLocked(placed.question_id, "value", "0")).toBe(false); // original part context
  });

  it("leaves values unmarked on a placed but inactive section and opens the part without a quote", async () => {
    const usage = await request<{ live_funnels: number; usage: { variants: unknown[] } }>("GET", "sections/" + draft.section_public_id + "/usage");
    expect(usage.usage.variants.length).toBeGreaterThan(0);
    expect(usage.live_funnels).toBe(0);
    const ui = screen(null, true);
    ui.populate(draft);
    await ui.settled();
    expect(ui.cells()).toEqual(mappedRows(draft).rows);
    expectNavigation(ui, draft, null);
    expect(ui.requests).toEqual([["GET", usagePath(draft)]]);
    expect(ui.client.lock.isLocked(draft.question_id, "value", "0")).toBe(true);
  });

  it("ignores the old section's delayed usage when the selected section changes", async () => {
    let release!: () => void;
    const hold = new Promise<void>(resolve => { release = resolve; });
    const ui = screen(null, false, async (path, init) => {
      const response = await read(path, init);
      if (path === usagePath(placed)) await hold;
      return response;
    }, "?quote_id=" + quote.id);
    ui.populate(placed);
    ui.populate(draft);
    await ui.settled();
    release();
    await new Promise(resolve => setImmediate(resolve));
    expect(ui.cells()).toEqual(mappedRows(draft).rows);
    expectNavigation(ui, draft, quote.id);
    expect(ui.requests).toEqual([["GET", usagePath(placed)], ["GET", usagePath(draft)]]);
  });

  it("checks each replacement row with the shared lock API and keeps a single badge per locked value", async () => {
    const ui = screen(quote.id, false);
    ui.populate(placed);
    await ui.settled();
    const isLocked = vi.spyOn(ui.client.lock, "isLocked").mockImplementation((_qid, _field, value) => value === "0");
    ui.client.readonly("Mapped answers", question => ({ rows: mappedRows(question).rows.reverse() }));
    ui.tableChanged();
    ui.tableChanged();
    expect(ui.cells()).toEqual([["Family", "family & friends", "F"], ["Individual", { sign: "Locked", value: "0" }, "I"]]);
    expect(isLocked).toHaveBeenCalledWith(placed.question_id, "value", "0");
    expect(ui.requests).toEqual([["GET", usagePath(placed)]]);
  });

  it("honours a confirmed Studio grant only in its section, even when two live sections share a question ID and value", async () => {
    const ui = screen(null, true);
    Object.assign(ui.client, { studio: { on: vi.fn(), selected: () => placed, state: () => ({
      public_id: placed.section_public_id, content: { components: [placed] },
    }) } });
    const approved = ui.client.lock.unlock(placed.question_id, "value", "0");
    await vi.waitFor(() => expect(ui.document.querySelector("dialog[open]")).not.toBeNull());
    ui.document.querySelector("[data-insp-lock-confirm]")!.click();
    expect(await approved).toBe(true);
    ui.unlock.mockClear();
    const beforeMap = ui.requests.length;

    ui.populate(placed);
    await ui.settled();
    expect(ui.cells()).toEqual([["Individual", "0", "I"], ["Family", { sign: "Locked", value: "family & friends" }, "F"]]);
    ui.populate(shared);
    await ui.settled();
    expect(ui.cells()).toEqual([["Later", { sign: "Locked", value: "0" }, ""], ["Ready", { sign: "Locked", value: "1" }, ""]]);
    expectNavigation(ui, shared, null);
    expect(ui.requests.slice(beforeMap)).toEqual([["GET", usagePath(placed)], ["GET", usagePath(shared)]]);
    expect(ui.client.lock.isLocked(placed.question_id, "value", "0")).toBe(false);
  });

  it("keeps values locked and the Studio links available when usage cannot be read", async () => {
    const ui = screen(null, false, (_path, init) => read(prefix + "sections/999999/usage", init));
    ui.populate(placed);
    await vi.waitFor(() => expect(ui.slot.querySelector('[role="alert"]')?.textContent).toContain("Could not check"));
    expect(ui.cells()).toEqual([["Individual", { sign: "Locked", value: "0" }, "I"], ["Family", { sign: "Locked", value: "family & friends" }, "F"]]);
    expectNavigation(ui, placed, null);
    expect(ui.requests).toEqual([["GET", usagePath(placed)]]);
  });
});
