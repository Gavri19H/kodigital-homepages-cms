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
import { spec } from "../src/admin/leadgen/inspector/spec/screens-funnel";
import type { WidgetBinding } from "../src/admin/leadgen/inspector/types";
import "../src/admin/leadgen/inspector/widgets";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const snapshot = new URL("../../../kodigital-homepages-cms-dynfunnel-evidence/F/prod-snapshot-3/", import.meta.url);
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

const visitsIds = ["fn-visits/links-to-a-screen/screen", "fn-visits/links-to-a-screen/btns-4",
  "fn-visits/from-the-link/answers-from-the-link"];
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
      const window = { HTMLElement, customElements, __LG_INSPECTOR__: undefined as unknown as {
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
    await ui.save();
    expect(ui.puts).toHaveLength(1);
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
