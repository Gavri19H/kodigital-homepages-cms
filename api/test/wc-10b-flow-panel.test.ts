// WC-10b (walk-critical): the whole Flow tab form, with its own "Save flow settings", moves into the
// inspector for Visits › Links to a screen (Screen, + Add a link), From the link › Answers from the link
// and A/B tests › Names. The inspector never writes the Flow record; the tab's own save path is unchanged.
// Proofs run on the walk (16) and walk-fit (17) stored Flow records from the production snapshot.
import { existsSync, readFileSync } from "node:fs";
import { createContext, runInContext, runInNewContext } from "node:vm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { dynQuoteTabs } from "../src/admin/leadgen/dynamic/slots";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { studioRecordsScript } from "../src/admin/leadgen/inspector/studio-records";
import { spec } from "../src/admin/leadgen/inspector/spec/screens-funnel";
import type { WidgetBinding } from "../src/admin/leadgen/inspector/types";
import "../src/admin/leadgen/inspector/widgets";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const snapshot = new URL("./fixtures/prod-config-fixture/", import.meta.url);
const hasSnapshot = existsSync(new URL("leadgen_dyn_quote_settings.json", snapshot));
type Row = Record<string, unknown>;
const table = (name: string): Row[] => JSON.parse(readFileSync(new URL(name + ".json", snapshot), "utf8"));
const storedFlow = (quote: number): string =>
  String(table("leadgen_dyn_quote_settings").find(row => row.quote_id === quote && row.area === "flow")!.json);

function loadSnapshot(db: SqliteDb): void {
  (db["exec"] as (sql: string) => void)("PRAGMA foreign_keys = OFF");
  for (const name of ["leadgen_quotes", "leadgen_funnels", "leadgen_funnel_variants", "leadgen_funnel_pages",
    "leadgen_funnel_page_slots", "leadgen_funnel_variant_sections", "leadgen_sections", "leadgen_section_answer_maps",
    "leadgen_funnel_ab_tests", "leadgen_dyn_quote_settings"]) {
    const columns = new Set((db.prepare(`PRAGMA table_info(${name})`).all() as { name: string }[]).map(c => c.name));
    for (const row of table(name)) {
      const keys = Object.keys(row).filter(key => columns.has(key));
      db.prepare(`INSERT INTO ${name} (${keys.join(", ")}) VALUES (${keys.map(() => "?").join(", ")})`)
        .run(...keys.map(key => row[key] as never));
    }
  }
}

// contract WC-10c: the block also covers Who can open it (per link row), Link per active site and Extra click ID names.
const visitsIds = ["fn-visits/links-to-a-screen/screen", "fn-visits/links-to-a-screen/who-can-open-it",
  "fn-visits/links-to-a-screen/link-per-active-site", "fn-visits/links-to-a-screen/btns-4",
  "fn-visits/from-the-link/answers-from-the-link", "fn-visits/from-the-link/extra-click-id-names"];
const namesId = "fn-ab/names/version-names-in-reports";
const hostOf = (id: string) =>
  Object.values(spec.bindings).find((b): b is WidgetBinding => b.kind === "widget" && b.covers.includes(id));

describe("Flow tab block bindings", () => {
  it("covers the link rows, link answers and A/B names with the moved Flow form, owning no inspector path", () => {
    for (const id of [...visitsIds, namesId]) {
      expect(hostOf(id), id).toMatchObject({
        widget: "funnel-board", owner: "quote-area:flow", owns: [], config: { selector: "[data-l12-flow]" },
      });
      expect(spec.pending).not.toContain(id);
    }
    expect(hostOf(visitsIds[0]!)!.covers).toEqual(visitsIds);
    expect(hostOf(namesId)!.covers).toEqual([namesId]);
  });

  it("moves the one Flow form, Save included, into whichever entry is opened and back again", () => {
    const html = renderInspectorV2({ quoteId: 16, live: true, sectionPublicId: null }, { entries: ["fn-visits", "fn-ab"] });
    const document = miniDocument(`<div id="tab">${dynFlowMarkup}</div>${html}`);
    const definitions = new Map<string, new () => MiniNode>();
    class HTMLElement extends MiniNode { constructor() { super("unknown"); } }
    const createElement = document.createElement;
    document.createElement = (tag: string) => {
      const ctor = definitions.get(tag);
      if (!ctor) return createElement(tag);
      const element = new ctor();
      element.tagName = tag.toUpperCase();
      return element;
    };
    const insertBefore = function (this: MiniNode, node: MiniNode, before: MiniNode | null) {
      if (!before) return this.appendChild(node);
      node.parentNode?.removeChild(node);
      this.childNodes.splice(this.childNodes.indexOf(before), 0, node);
      node.parentNode = this;
      return node;
    };
    Object.defineProperty(MiniNode.prototype, "insertBefore", { configurable: true, value: insertBefore });
    try {
      const customElements = { get: (tag: string) => definitions.get(tag), define: (tag: string, c: new () => MiniNode) => { definitions.set(tag, c); } };
      const window = { addEventListener() {}, HTMLElement, customElements, __LG_INSPECTOR__: undefined as unknown as {
        populate(entry: string, record: unknown, target: { owner: string }): void } };
      const context = createContext({ window, document, HTMLElement, customElements, MutationObserver: class { observe() {} disconnect() {} } });
      runInContext(inspectorClientScript(), context);
      const form = document.querySelector("[data-l12-flow]")!;
      const save = form.querySelector("[data-l12-save]")!;
      const slot = (id: string) => document.querySelector(`[data-insp-control="${id}"] [data-insp-widget-slot]`)!;
      const record = JSON.parse(storedFlowOr16());
      window.__LG_INSPECTOR__.populate("fn-visits", record, { owner: "quote-area:flow" });
      expect(form.parentNode === slot(visitsIds[0]!)).toBe(true);
      expect(save.closest("[data-l12-flow]") === form).toBe(true);
      window.__LG_INSPECTOR__.populate("fn-ab", record, { owner: "quote-area:flow" });
      expect(form.parentNode === slot(namesId)).toBe(true);
      window.__LG_INSPECTOR__.populate("fn-visits", record, { owner: "quote-area:flow" });
      expect(form.parentNode === slot(visitsIds[0]!)).toBe(true);
      expect(document.querySelectorAll("[data-l12-flow]")).toHaveLength(1);
      expect(document.getElementById("tab")!.querySelector("[data-l12-flow]")).toBeNull();
    } finally {
      Reflect.deleteProperty(MiniNode.prototype, "insertBefore");
    }
  });
});

// Minimal stand-in for the placed Flow tab markup (the real form is driven through the editor page below).
const dynFlowMarkup = '<section data-l12-flow data-quote-id="16"><fieldset><div data-l12-links></div>' +
  '<button type="button" data-l12-save>Save flow settings</button></fieldset></section>';
function row(form: MiniNode, attr: string, value: string): MiniNode {
  return form.querySelectorAll(`[${attr}]`).find(el => el.getAttribute(attr) === value)!;
}
function storedFlowOr16(): string { return hasSnapshot ? storedFlow(16) : '{"v":1}'; }

describe.skipIf(!hasSnapshot)("the moved Flow form saves the walk funnels' stored Flow records (prod snapshot 3)", () => {
  let db: SqliteDb;
  let environment: ReturnType<typeof env>;
  beforeEach(() => {
    db = createDb();
    loadSnapshot(db);
    environment = env(db);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    db.close();
  });
  const raw = (quote: number) => (db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = 'flow'")
    .get(quote) as { json: string }).json;
  const request = (url: string, init?: RequestInit) => admin.request(url, init, environment);

  async function openFlow(quote: number) {
    const publicId = String(table("leadgen_quotes").find(row => row.id === quote)!.public_id);
    const html = await (await request("/admin/leadgen/quotes/" + publicId + "/edit")).text();
    const document = miniDocument(html);
    const form = document.querySelector(String(hostOf(visitsIds[0]!)!.config!.selector))!;
    expect(form, "the Flow form on the real quote editor page").toBeTruthy();
    const tab = dynQuoteTabs().find(item => item.key === "flow")!;
    const puts: string[] = [];
    const fetch = async (url: string, init?: RequestInit) => {
      if (init?.method === "PUT") puts.push(String(init.body));
      return request(url, init);
    };
    runInNewContext(tab.script!, { document, fetch, navigator: {} });
    await vi.waitFor(() => expect(form.querySelector("fieldset")!.hasAttribute("disabled")).toBe(false));
    const save = async () => {
      form.querySelector("[data-l12-save]")!.click();
      await vi.waitFor(() => expect(form.querySelector("[data-l12-status]")!.textContent).toBe("Saved"));
    };
    return { form, save, puts };
  }

  it.each([16, 17])("quote %i: open and Save without edits keeps the stored Flow record byte-identical", async quote => {
    const before = raw(quote);
    expect(before).toBe(storedFlow(quote));
    const sql = vi.spyOn(db, "prepare");
    const ui = await openFlow(quote);
    // INT-M19 gate fix (INT-F10 9a3a7d73): an untouched Save stays off, so clicking it sends no request at all.
    const button = ui.form.querySelector("[data-l12-save]")!;
    expect(button.disabled).toBe(true);
    button.click();
    await Promise.resolve();
    expect(ui.form.querySelector("[data-l12-status]")!.textContent).toBe("");
    expect(ui.puts).toHaveLength(0);
    expect(sql.mock.calls.filter(([query]) => /\b(?:INSERT|UPDATE|DELETE)\b/i.test(query))).toEqual([]);
    expect(raw(quote)).toBe(before);
  });

  it("walk: picking another screen for the second link writes only links.1.section", async () => {
    const before = JSON.parse(raw(16)) as { links: Row[] };
    const ui = await openFlow(16);
    // mini-dom resolves an attribute-valued ancestor selector to the first row; pick the row by its id.
    const select = row(ui.form, "data-l12-link", "k2").querySelector('[name="section"]')!;
    const other = select.querySelectorAll("option").map(option => option.value)
      .find(value => value && value !== before.links[1]!.section && value !== before.links[0]!.section)!;
    select.value = other;
    select.fire("change");
    await ui.save();
    const expected = JSON.parse(storedFlow(16));
    expected.links[1].section = other;
    expect(raw(16)).toBe(JSON.stringify(expected));
  });

  it("walk: renaming one A/B version writes only that version's name", async () => {
    const ui = await openFlow(16);
    const variant = "lgn_01M9AHFZB8KW7CNE2BDYK8BNWT";
    const input = row(ui.form, "data-l12-version", variant).querySelector('[name="ab_name"]')!;
    expect(input.value).toBe("twelve_default");
    input.value = "twelve_weeks";
    input.fire("input");
    await ui.save();
    const expected = JSON.parse(storedFlow(16));
    expected.ab_names[1].name = "twelve_weeks";
    expect(raw(16)).toBe(JSON.stringify(expected));
  });
});

// Which of the form's parts the Flow tab <style> hides when the form sits in an inspector entry.
async function formIn(entry: string | null) {
  const tab = dynQuoteTabs().find(item => item.key === "flow")!;
  const html = await tab.render({ quoteId: 16, db: {} as D1Database });
  const document = miniDocument(entry === null ? `<div id="tab">${html}</div>`
    : `<div data-insp-entry="${entry}"><div data-insp-widget-slot>${html}</div></div>`);
  const css = document.querySelector("[data-l12-flow] style")!.textContent;
  const rules = [...css.matchAll(/([^{}]+)\{display:none\}/g)].flatMap(match => match[1]!.split(","));
  const hidden = new Set(rules.flatMap(selector => document.querySelectorAll(selector.trim())));
  const shown = (node: MiniNode) => { for (let at: MiniNode | null = node; at; at = at.parentNode) if (hidden.has(at)) return false; return true; };
  return { document, shown };
}

describe("the moved form shows only the catalogue rows of the entry it sits in", () => {
  const titles = async (entry: string | null) => {
    const { document, shown } = await formIn(entry);
    return document.querySelectorAll("[data-l12-flow] section.card").filter(shown).map(card => card.querySelector("h3")!.textContent);
  };
  it("Flow tab: unchanged, every card and control shows", async () => {
    expect(await titles(null)).toEqual(["Progress", "Links to a screen", "From the link", "Screens", "A/B version names in reports", "Test link"]);
    const { document, shown } = await formIn(null);
    expect(document.querySelectorAll("[data-l12-flow] input, [data-l12-flow] button").every(shown)).toBe(true);
  });
  it("Visits: link rows and From the link without the inspector's own Keep ad details and Apply codes", async () => {
    expect(await titles("fn-visits")).toEqual(["Links to a screen", "From the link"]);
    const { document, shown } = await formIn("fn-visits");
    const named = (name: string) => document.querySelector(`[data-l12-flow] [name="${name}"]`)!;
    for (const name of ["remember", "days", "ads", "codes", "test_all"]) expect(shown(named(name)), name).toBe(false);
    expect(shown(named("extra_click_ids"))).toBe(true);
    for (const attr of ["data-l12-add", "data-l12-prefill-add", "data-l12-save"]) {
      expect(shown(document.querySelector(`[${attr}]`)!), attr).toBe(true);
    }
  });
  it("A/B tests › Names: only the version names and Save", async () => {
    expect(await titles("fn-ab")).toEqual(["A/B version names in reports"]);
    const { document, shown } = await formIn("fn-ab");
    expect(shown(document.querySelector("[data-l12-save]")!)).toBe(true);
  });
});

describe.skipIf(!hasSnapshot)("form Save and inspector Save on the same walk Flow record keep each other's edits", () => {
  let db: SqliteDb;
  let environment: ReturnType<typeof env>;
  beforeEach(() => {
    db = createDb();
    loadSnapshot(db);
    environment = env(db);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    db.close();
  });
  const raw = () => JSON.parse((db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = 16 AND area = 'flow'")
    .get() as { json: string }).json);
  const request = (url: string, init?: RequestInit) => admin.request(url, init, environment);
  type Provider = { read(): unknown; write(record: unknown, paths: string[]): Promise<void> };

  // The settings panel's real Flow record provider (studio-records.ts), opened from a walk screen.
  async function inspectorFlow() {
    const section = String(table("leadgen_sections").find(row => row.section_name === "Walk 01 motivation")!.public_id);
    const document = miniDocument(renderInspectorV2({ quoteId: 16, sectionPublicId: section, live: true }, { entries: ["fn-visits"] }));
    const location = { search: "" };
    const window = { addEventListener() {}, location } as { addEventListener(): void; location: typeof location; __LG_INSPECTOR__: { records(owner: string, p: Provider): void } };
    const context = createContext({ document, window, location, URLSearchParams, fetch: request });
    runInContext(inspectorClientScript(), context);
    let flow: Provider | undefined;
    const register = window.__LG_INSPECTOR__.records;
    window.__LG_INSPECTOR__.records = (owner, provider) => {
      if (owner === "quote-area:flow") flow = provider;
      register(owner, provider);
    };
    runInContext(studioRecordsScript(), context);
    const opened = JSON.parse(JSON.stringify(await flow!.read())) as { remember: { days: number } };
    return { provider: flow!, opened };
  }

  async function openForm() {
    const publicId = String(table("leadgen_quotes").find(row => row.id === 16)!.public_id);
    const document = miniDocument(await (await request("/admin/leadgen/quotes/" + publicId + "/edit")).text());
    const form = document.querySelector("[data-l12-flow]")!;
    runInNewContext(dynQuoteTabs().find(item => item.key === "flow")!.script!, { document, fetch: request, navigator: {} });
    await vi.waitFor(() => expect(form.querySelector("fieldset")!.hasAttribute("disabled")).toBe(false));
    const status = form.querySelector("[data-l12-status]")!;
    const save = async (expected = "Saved") => {
      status.textContent = "";
      form.querySelector("[data-l12-save]")!.click();
      await vi.waitFor(() => expect(status.textContent).not.toBe(""));
      expect(status.textContent).toContain(expected);
    };
    const linkSelect = row(form, "data-l12-link", "k2").querySelector('[name="section"]')!;
    const other = linkSelect.querySelectorAll("option").map(option => option.value)
      .find(value => value && !["lgs_01M99E0ZY56BKHT7B44JAP2DJN", "lgs_01M99FA7Y68ZH5D1KBAK6NNRQ7"].includes(value))!;
    const pickLink = () => { linkSelect.value = other; linkSelect.fire("change"); };
    return { form, save, pickLink, other };
  }

  it("inspector Remember first, then the form's link edit: both are stored", async () => {
    const form = await openForm();
    const inspector = await inspectorFlow();
    await inspector.provider.write({ ...inspector.opened, remember: { days: 90 } }, ["remember.days"]);
    expect(raw().remember).toEqual({ days: 90 });
    form.pickLink();
    await form.save();
    const expected = JSON.parse(storedFlow(16));
    expected.remember = { days: 90 };
    expected.links[1].section = form.other;
    expect(raw()).toEqual(expected);
  });

  it("the form's link edit first, then inspector Remember: both are stored", async () => {
    const inspector = await inspectorFlow();
    const form = await openForm();
    form.pickLink();
    await form.save();
    expect(raw().links[1].section).toBe(form.other);
    await inspector.provider.write({ ...inspector.opened, remember: { days: 90 } }, ["remember.days"]);
    const expected = JSON.parse(storedFlow(16));
    expected.remember = { days: 90 };
    expected.links[1].section = form.other;
    expect(raw()).toEqual(expected);
  });

  it("refuses a form Save that changes a setting changed elsewhere since the form opened, keeping the other edit", async () => {
    const form = await openForm();
    const inspector = await inspectorFlow();
    await inspector.provider.write({ ...inspector.opened, remember: { days: 90 } }, ["remember.days"]);
    const days = form.form.querySelector('[name="days"]')!;
    days.value = "45";
    // INT-M19 gate fix (INT-F10 9a3a7d73): Save turns on from the operator's typing, as in the editor.
    days.fire("input");
    await form.save("Remember progress");
    expect(form.form.querySelector("[data-l12-status]")!.textContent).toBe(
      "These settings were changed elsewhere after this form opened: Remember progress. Reload the page to see them, then make your change again.");
    expect(raw().remember).toEqual({ days: 90 });
  });
});
