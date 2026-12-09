// F6 Flow > Screens > "Show this screen only when":
//   m1  an answer asked only on a LATER screen is never known when the screen
//       shows (the rule would skip it for everyone): left out of the picker and
//       refused on save, like the screen's own answers;
//   m2  "Email is already a customer" is offered and accepted only when the
//       quote has an App account connector;
//   m3  a condition left on "Choose a field" stops Save with a message naming
//       the screen (it was silently dropped).
// Server: the real admin router, the real l11 rule field provider and the real
// Connectors save route, on SQLite built from the migrations. Tab: the shipped
// Flow script in mini-dom.
import { setImmediate as tick } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerL12AdminRoutes } from "../src/admin/leadgen/dynamic/l12/flow-routes";
import { registerL12FlowTab } from "../src/admin/leadgen/dynamic/l12/flow-tab";
import { dynQuoteTabs } from "../src/admin/leadgen/dynamic/slots";
import * as foundation from "../src/public/leadgen/dynamic/f";
import * as l11 from "../src/public/leadgen/dynamic/l11";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { miniDocument } from "./helpers/mini-dom";
import { call, createDb, type SqliteDb } from "./helpers/x06-a2-sqlite";

const CUSTOMER = "dyn:l11:already_customer";
const OPENED = "dyn:l12:opened_with_back";
const choice = (field: string, label: string) => ({
  type: "ButtonAnswerGroup", question_id: "q_" + field, question_key: field, internal_field: field,
  answer_type: "enum", required: true, props: { label },
  choices: [{ label: "Yes", value: "yes", analytics_id: "yes" }, { label: "No", value: "no", analytics_id: "no" }],
});
const text = (id: string) => ({ type: "TextBlock", question_id: id, props: { role: "body", text: id } });
const rule = (when: string, value: string) => ({ match: "all", conditions: [{ when, op: "eq", value }] });

describe("F6 Flow routes: screen rule fields", () => {
  let sqlite: SqliteDb;
  beforeEach(() => {
    sqlite = createDb("0084");
    __resetDynamicRegistryForTests();
    registerDynamicLanes([foundation, { register: registerL12AdminRoutes }, l11]);
  });
  afterEach(() => {
    __resetDynamicRegistryForTests();
    sqlite.close();
  });

  type Entity = { id: number; public_id: string };
  async function request<T>(method: string, path: string, body?: unknown, status = 200): Promise<T> {
    const result = await call(sqlite, method, "/api/admin/leadgen" + path, body);
    expect(result.status, JSON.stringify(result.json)).toBe(status);
    return result.json as T;
  }
  // Screens First (asks first_q), Second (asks second_q), Last; Shared (asks
  // shared_q) on the shared first page when asked for.
  async function quote(opts: { shared?: boolean } = {}) {
    const made = await request<Entity & { funnels: Array<{ variants: Entity[] }> }>("POST", "/quotes",
      { quote_name: "Walk", activity: "quote_funnel", verticals: ["life"] }, 201);
    const make = (name: string, components: unknown[]) => request<Entity>("POST", "/sections", {
      section_name: name, activity: "quote_funnel", vertical: "life", headline_text: name, content_json: { components },
    }, 201);
    const first = await make("First", [choice("first_q", "First question")]);
    const second = await make("Second", [choice("second_q", "Second question")]);
    const last = await make("Last", [text("t_last")]);
    await request("PUT", `/variants/${made.funnels[0]!.variants[0]!.id}`, {
      pages: [first, second, last].map(section => ({ name: null, slots: [{ kind: "fixed", section_id: section.id }] })),
    });
    let shared: Entity | null = null;
    if (opts.shared) {
      shared = await make("Shared", [choice("shared_q", "Shared question")]);
      await request("PUT", `/quotes/${made.id}/shared-page`, { slots: [{ kind: "fixed", section_id: shared.id }] });
    }
    return { quote: made, path: `/dyn/l12/flow?quote_id=${made.public_id}`, first, second, last, shared };
  }
  const connectors = (quotePublicId: string, ...list: unknown[]) =>
    request("PUT", `/dyn/l11/quotes/${quotePublicId}/connectors`, { v: 1, connectors: list, plan: [] });
  const appAccount = { id: "8a1d9d62-6f4b-4f43-9b4e-6f0e4f1b2c01", name: "Accounts", kind: "app_account", preset: "app_account", app_account: { base_url: "https://account.example" } };
  const webHook = {
    id: "8a1d9d62-6f4b-4f43-9b4e-6f0e4f1b2c02", name: "Partner", kind: "web",
    web: { method: "POST", url: "https://partner.example/hook", headers: [], body: "json" },
  };
  type Field = { internal_field: string; screens?: string[]; known_on?: string[] };
  const fieldsOf = async (path: string) => (await request<{ rule_fields: Field[] }>("GET", path)).rule_fields;

  it("m1: each answer lists the screens it is already given on; never its own or an earlier screen", async () => {
    const { path, first, second, last } = await quote();
    const byId = new Map((await fieldsOf(path)).map(field => [field.internal_field, field]));
    expect(byId.get("first_q")).toMatchObject({ screens: [first.public_id], known_on: [second.public_id, last.public_id] });
    expect(byId.get("second_q")).toMatchObject({ screens: [second.public_id], known_on: [last.public_id] });
    expect(byId.get(OPENED)!.known_on).toBeUndefined();
  });

  it("m1: an answer on the shared first page is known on every version screen", async () => {
    const { path, first, second, last, shared } = await quote({ shared: true });
    const byId = new Map((await fieldsOf(path)).map(field => [field.internal_field, field]));
    expect(byId.get("shared_q")).toMatchObject({ screens: [shared!.public_id], known_on: [first.public_id, second.public_id, last.public_id] });
  });

  it("m1: saving refuses a later screen's answer, and still accepts an earlier one", async () => {
    const { path, first, second, last } = await quote();
    const refused = await request<{ issues: Array<{ path: string; code: string; message: string }> }>("PUT", path, { v: 1, screens: [
      { section: first.public_id, show_when: rule("second_q", "yes") },
      { section: second.public_id, show_when: rule("second_q", "yes") },
    ] }, 400);
    expect(refused.issues.map(({ path: at, code }) => [at, code])).toEqual([
      ["screens[0].show_when.conditions[0].when", "later_screen_rule_field"],
      ["screens[1].show_when.conditions[0].when", "own_screen_rule_field"],
    ]);
    expect(refused.issues[0]!.message).toBe(
      "Choose an answer from an earlier screen for condition 1: this answer is only asked after this screen, so it is never known when the screen shows.");
    const good = { v: 1, screens: [
      { section: second.public_id, show_when: rule("first_q", "yes") },
      { section: last.public_id, show_when: rule("second_q", "no") },
    ] };
    expect(await request("PUT", path, good)).toEqual({ settings: good });
  });

  it("m2: 'Email is already a customer' is offered only with an App account connector", async () => {
    const { quote: made, path } = await quote();
    expect((await fieldsOf(path)).map(field => field.internal_field)).not.toContain(CUSTOMER);
    await connectors(made.public_id, webHook);
    expect((await fieldsOf(path)).map(field => field.internal_field)).not.toContain(CUSTOMER);
    await connectors(made.public_id, webHook, appAccount);
    expect((await fieldsOf(path)).find(field => field.internal_field === CUSTOMER)).toEqual({
      internal_field: CUSTOMER, label: "Email is already a customer", group: "visitor",
      choices: [{ value: "true", label: "Yes" }, { value: "false", label: "No" }],
    });
  });

  it("m2: saving refuses the customer rule without an App account connector and accepts it with one", async () => {
    const { quote: made, path, last } = await quote();
    const settings = { v: 1, screens: [{ section: last.public_id, show_when: rule(CUSTOMER, "false") }] };
    const refused = await request<{ issues: Array<{ path: string; code: string; message: string }> }>("PUT", path, settings, 400);
    expect(refused.issues).toEqual([{
      path: "screens[0].show_when.conditions[0].when", code: "no_app_account_screen_rule_field",
      // contract C28, L10-02
      message: "\"Email is already a customer\" needs an App account connector on this funnel (Connectors tab) for condition 1.",
    }]);
    await connectors(made.public_id, appAccount);
    expect(await request("PUT", path, settings)).toEqual({ settings });
  });
});

describe("F6 Flow tab: Show this screen only when", () => {
  const flowUrl = "/api/admin/leadgen/dyn/l12/flow?quote_id=41";
  const tabScreens = [{ public_id: "lgs_1", name: "First" }, { public_id: "lgs_2", name: "Second" }, { public_id: "lgs_3", name: "Last" }];
  const ruleFields = [
    { internal_field: "first_q", label: "First question", group: "question", screens: ["lgs_1"], known_on: ["lgs_2", "lgs_3"],
      choices: [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }] },
    { internal_field: "second_q", label: "Second question", group: "question", screens: ["lgs_2"], known_on: ["lgs_3"],
      choices: [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }] },
    { internal_field: OPENED, label: "Opened with Back", group: "visitor", choices: [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }] },
  ];

  async function open() {
    __resetDynamicRegistryForTests();
    registerL12FlowTab();
    const tab = dynQuoteTabs().find(entry => entry.key === "flow")!;
    const html = await tab.render({ db: {} as D1Database, quoteId: 41 });
    const document = miniDocument(`<div data-quote-public-id="lgq_walk">${html}</div>`);
    const fetch = vi.fn(async (url: string, init: RequestInit = {}) => {
      if (url === flowUrl && (init.method ?? "GET") === "GET") {
        return Response.json({ settings: { v: 1 }, screens: tabScreens, activations: [], has_signing_key: true, rule_fields: ruleFields });
      }
      if (url === flowUrl) return Response.json({ settings: JSON.parse(String(init.body)) });
      return Response.json({ items: [] });
    });
    runInNewContext(tab.script!, { document, fetch, navigator: {} });
    await tick();
    __resetDynamicRegistryForTests();
    const panel = document.querySelector("section[data-l12-flow]")!;
    const row = (i: number) => panel.querySelectorAll("[data-l12-screen]")[i]!;
    const addCondition = (i: number) => {
      row(i).querySelectorAll("button").find(node => node.textContent === "+ Add condition")!.click();
      const rules = row(i).querySelectorAll("[data-l12-rule]");
      return rules[rules.length - 1]!;
    };
    const save = async () => {
      panel.querySelectorAll("button").find(node => node.textContent === "Save flow settings")!.click();
      await tick();
      await tick();
    };
    const puts = () => fetch.mock.calls.filter(([, init]) => init?.method === "PUT").map(([, init]) => JSON.parse(String(init!.body)));
    const status = () => panel.querySelector("[data-l12-status]")!.textContent;
    return { panel, addCondition, save, puts, status };
  }
  const options = (rule: { querySelector(sel: string): { querySelectorAll(sel: string): Array<{ textContent: string }> } | null }) =>
    rule.querySelector('[name="rule_field"]')!.querySelectorAll("option").map(option => option.textContent);

  it("m1: the picker offers only answers from earlier screens", async () => {
    const tab = await open();
    expect(options(tab.addCondition(0))).toEqual(["Choose a field", "Opened with Back"]);
    expect(options(tab.addCondition(1))).toEqual(["Choose a field", "First question", "Opened with Back"]);
    expect(options(tab.addCondition(2))).toEqual(["Choose a field", "First question", "Second question", "Opened with Back"]);
  });

  it("m3: a condition left on 'Choose a field' blocks Save and names the screen", async () => {
    const tab = await open();
    const picked = tab.addCondition(2);
    const field = picked.querySelector('[name="rule_field"]')!;
    field.value = "first_q";
    field.fire("change");
    tab.addCondition(2);
    await tab.save();
    expect(tab.puts()).toEqual([]);
    expect(tab.status()).toBe('Screen "Last": choose a field for condition 2 in "Show this screen only when", or remove the condition.');
    // Removing the empty condition lets the same rule save.
    tab.panel.querySelectorAll("[data-l12-screen]")[2]!.querySelectorAll("[data-l12-rule]")[1]!
      .querySelectorAll("button").find(node => node.textContent === "Remove condition")!.click();
    await tab.save();
    expect(tab.puts()).toEqual([{ v: 1, screens: [{ section: "lgs_3", show_when: { match: "all", conditions: [{ when: "first_q", op: "eq", value: "yes" }] } }] }]);
  });
});
