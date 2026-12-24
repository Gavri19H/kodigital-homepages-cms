// Lists and format pickers of the values part.
// R6B-29 "Lists do not offer Custom field or the password where they cannot work" · R7-216 "A note shows when the answer list cannot load"
import { createContext, runInContext, runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RULES_BUILDER_SCRIPT } from "../src/admin/leadgen/ui-rules-builder";
import { renderVarPickerButton, VAR_PICKER_SCRIPT } from "../src/admin/leadgen/dynamic/var-picker";
import { L1_IF_EDITOR_SCRIPT } from "../src/admin/leadgen/dynamic/l1/if-editor-script";
import { questionRuleFields } from "../src/admin/leadgen/rule-fields";
import admin from "../src/admin/router";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { readVariableSamples } from "../src/public/leadgen/dynamic/l1/samples";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const components = [
  { type: "FreeTextQuestion", question_id: "p1", question_key: "nick", internal_field: "nick", props: { label: "Nickname" } },
  { type: "FreeTextQuestion", question_id: "p2", question_key: "pin", internal_field: "pin", props: { label: "Password", dyn: { hidden_typing: { min_length: 4 } } } },
  { type: "FreeTextQuestion", question_id: "p3", question_key: "code", internal_field: "code", props: { label: "Code", dyn: { secret: true } } },
];
const labels = (host: MiniNode, tag: string) => host.querySelectorAll(tag).map(node => node.textContent);

describe("R6B-29 lists leave out what is always empty there", () => {
  let db: SqliteDb;
  beforeEach(() => {
    __resetDynamicRegistryForTests();
    ensureDynamicRegistered();
    db = createDb("0098");
    db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (9, 'lgq_9', 'Quote', 'quote_funnel', '[]')").run();
    db.prepare("INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json) VALUES (71, 'lgs_71', 'Screen', 'quote_funnel', 'life', 'Screen', ?)")
      .run(JSON.stringify({ components }));
    db.prepare("INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position) VALUES (9, 71, 1)").run();
  });
  afterEach(() => { db.close(); __resetDynamicRegistryForTests(); });

  async function picker(accepts = false, stored?: string) {
    const document = miniDocument(`<body><input id="copy">${renderVarPickerButton("copy", "9")}</body>`);
    const field = document.getElementById("copy")!;
    const place = (_at: string, row: MiniNode) => { row.parentNode = field.parentNode; field.parentNode!.childNodes.push(row); };
    Object.assign(field, { focus() {}, setSelectionRange() {}, setRangeText() {}, dispatchEvent: (event: Event) => field.fire(event.type), insertAdjacentElement: place });
    if (stored) { field.value = "{{v:s1}}"; field.setAttribute("data-dyn-spans", JSON.stringify({ s1: { var: stored } })); }
    const create = document.createElement;
    document.createElement = tag => {
      const node = create(tag);
      if (tag === "dialog") Object.assign(node, { showModal() {}, close() {} });
      return node;
    };
    const fetch = async (url: string) => url.includes("/dyn/variables") ? admin.request(url, {}, env(db)) : Response.json({ text: "" });
    runInNewContext(VAR_PICKER_SCRIPT, { document, fetch, Event });
    const button = document.querySelector("[data-dyn-var-target]")!;
    if (accepts) button.setAttribute("data-dyn-var-hidden-answers", "");
    button.click();
    const list = document.querySelector("[data-dyn-var-list]")!;
    await vi.waitFor(() => expect(list.textContent).toContain("Nickname"));
    return { document, list };
  }

  // Both ways a question hides its answer; the visitor's page never fills it into a text (l1/client/resolve.ts:70).
  it("does not offer a hidden answer as a value for a text", async () => {
    const { list } = await picker();
    expect(list.textContent).not.toContain("Password");
    expect(list.textContent).not.toContain("Code");
  });
  it("still names a stored hidden answer, and offers it where it does work", async () => {
    const { document } = await picker(false, "answer:pin");
    expect(document.querySelector('[aria-label="Inserted variables"]')!.textContent).toContain("Password");
    expect((await picker(true)).list.textContent).toContain("Password");
  });

  const fields = () => questionRuleFields([{ id: 71, section_name: "Screen", content_json: JSON.stringify({ components }) }]);
  function builder(options: object, stored: object = { groups: [] }) {
    const document = miniDocument('<body><div id="cards"></div></body>');
    const window = {} as { lgRulesBuilder: { mount(host: MiniNode, raw: string, out: MiniNode, options: object): void } };
    runInNewContext(RULES_BUILDER_SCRIPT, { document, window, Event });
    const host = document.getElementById("cards")!;
    window.lgRulesBuilder.mount(host, JSON.stringify(stored), document.createElement("input"), { fields: fields(), ...options });
    if (!host.querySelector(".lg-rb-field")) host.querySelectorAll("button").find(node => node.textContent === "+ Add condition")!.click();
    return host.querySelector(".lg-rb-field")!;
  }
  // The engine never receives a hidden answer. A typed name does work in a routing rule (a landing parameter).
  it("does not offer a hidden answer in a rule, and keeps the typed name for a routing rule", () => {
    expect(labels(builder({}), "option")).toEqual(["Nickname", "Custom field…"]);
  });
  it("offers only listed fields where a typed name can't work", () => {
    const select = builder({ listedFieldsOnly: true });
    expect(labels(select, "option")).toEqual(["Nickname"]);
    expect(select.parentNode!.querySelector(".lg-rb-field-custom")).toBeNull();
  });
  it("keeps and names a stored rule on a hidden answer", () => {
    const select = builder({}, { groups: [{ field: "pin", op: "eq", value: "x" }] });
    expect(select.querySelectorAll("option").find(node => node.value === "pin")?.textContent).toBe("Password");
  });

  it("leaves both out of a calculation's If, and keeps a stored hidden result", () => {
    const document = miniDocument('<body><div id="calc"></div></body>');
    const body = document.getElementById("calc")!;
    const mounted: object[] = [];
    const window = {
      __L1_VARS__: { settings: { calcs: [], timers: [] }, quoteId: 9, editors: {} as Record<string, { mount(body: MiniNode, calc: object | null): void }>, excludedCalcIds: () => new Set(), updateExample() {},
        data: { rule_fields: [], ready: [], answers: [{ id: "answer:nick", label: "Nickname" }, { id: "answer:pin", label: "Password", readOnly: true }] } },
      lgRulesBuilder: { mount(_host: MiniNode, _raw: string, _out: MiniNode, options: object) { mounted.push(options); return {}; } },
    };
    runInContext(L1_IF_EDITOR_SCRIPT, createContext({ window, document, Event, fetch: async () => new Response(null, { status: 503 }) }));
    const editor = window.__L1_VARS__.editors.ifelse!;
    editor.mount(body, null);
    expect(mounted[0]).toMatchObject({ listedFieldsOnly: true });
    expect(labels(body.querySelector("[data-l1-then]")!, "option")).toContain("Nickname");
    expect(labels(body.querySelector("[data-l1-then]")!, "option")).not.toContain("Password");
    editor.mount(body, { id: "c1", tree: { op: "if", cond: { groups: [] }, args: [{ var: "answer:pin" }, { num: 1 }] } });
    expect(body.querySelector("[data-l1-then] select")!.value).toBe("answer:pin");
  });

  it("says in one line why a calculation's If has nothing to compare, until there is a field", async () => {
    const line = "Nothing to compare yet: add a question to this funnel first.";
    const open = async (now: object[], later: object[]) => {
      const document = miniDocument('<body><div id="calc"></div></body>'), body = document.getElementById("calc")!;
      const window = {
        __L1_VARS__: { settings: { calcs: [], timers: [] }, quoteId: 9, editors: {} as Record<string, { mount(body: MiniNode, calc: object | null): void }>, excludedCalcIds: () => new Set(), updateExample() {},
          data: { rule_fields: now, ready: [], answers: [] } },
        lgRulesBuilder: { mount: () => ({}) },
      };
      runInContext(L1_IF_EDITOR_SCRIPT, createContext({ window, document, Event, fetch: async () => Response.json({ rule_fields: later }) }));
      window.__L1_VARS__.editors.ifelse!.mount(body, null);
      const at = body.querySelector("[data-l1-if-cond]")!, first = at.textContent;
      await new Promise(done => setTimeout(done, 20));
      return [first.includes(line), at.textContent.includes(line)];
    };
    const field = { internal_field: "nick", label: "Nickname", group: "question" };
    expect(await open([], [])).toEqual([true, true]);
    expect(await open([], [field])).toEqual([true, false]);
    expect(await open([field], [field])).toEqual([false, false]);
    expect(await open([{ ...field, hidden: true }], [{ ...field, hidden: true }])).toEqual([true, true]);
  });
});

// R6B-30 "some examples wrong": an untouched example stands for its own question, never for an instruction or a nameless text.
describe("R6B-30 example answers come from the question's own text", () => {
  const sample = async (node: object) => {
    const db = createDb("0098");
    db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (9, 'lgq_9', 'Quote', 'quote_funnel', '[]')").run();
    db.prepare("INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json) VALUES (71, 'lgs_71', 'Screen', 'quote_funnel', 'life', 'Screen', ?)")
      .run(JSON.stringify({ components: [{ question_id: "p1", question_key: "a", internal_field: "a", ...node }] }));
    db.prepare("INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position) VALUES (9, 71, 1)").run();
    try { return (await readVariableSamples(env(db).DB, 9, { v: 1, calcs: [], timers: [], samples: {} }, 0)).answers[0]!.example; } finally { db.close(); }
  };
  it.each([
    ["the label", { type: "FreeTextQuestion", props: { label: "Nickname" } }, "[Nickname]"],
    ["the label, not the hint in the box", { type: "FreeTextQuestion", props: { label: "Nickname", placeholder: "Type here" } }, "[Nickname]"],
    ["an address for an email question", { type: "EmailInputQuestion", props: { label: "Your email", placeholder: "Enter your email" } }, "name@example.com"],
    ["the hint when there is no label", { type: "FreeTextQuestion", props: { placeholder: "Alex" } }, "Alex"],
    ["a filled-in answer first", { type: "FreeTextQuestion", props: { label: "Nickname", defaultValue: "Sam" } }, "Sam"],
  ])("uses %s", async (_what, node, expected) => { expect(await sample(node)).toBe(expected); });
});
