// X1 item 2: Flow > "Fill answers from the link" (live screen 34 fills its email
// field from ?email=). Rows of (link parameter name -> picked question). On page
// load a question with no answer is filled when its parameter is in the link;
// hidden-typing (password) questions are never filled.
import { setImmediate as settleRequests } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerL12AdminRoutes } from "../src/admin/leadgen/dynamic/l12/flow-routes";
import { registerL12FlowTab } from "../src/admin/leadgen/dynamic/l12/flow-tab";
import { dynQuoteTabs } from "../src/admin/leadgen/dynamic/slots";
import admin from "../src/admin/router";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import type { Env } from "../src/env";
import { mintPublicId } from "../src/leadgen/ids";
import * as foundation from "../src/public/leadgen/dynamic/f";
import { flowArea } from "../src/public/leadgen/dynamic/l12/area";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import * as invalidation from "../src/public/leadgen/invalidate";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env as sqliteEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";

describe("Flow settings: prefill rows", () => {
  it("accepts rows of link parameter -> picked question and keeps them in the visitor config", () => {
    const value = { v: 1, prefill: [{ param: "email", question: "answer:email" }, { param: "utm.name", question: "answer:first_name" }] };
    expect(flowArea.validate(value)).toEqual([]);
    expect(flowArea.project(value)).toEqual(value);
  });

  it("refuses a typed name that is not a URL parameter name, a typed question, a repeated question and extra keys", () => {
    const issues = flowArea.validate({ v: 1, prefill: [
      { param: "e mail", question: "answer:email" },
      { param: "email", question: "email" },
      { param: "mail", question: "answer:email" },
      { param: "x", question: "answer:other", extra: 1 },
    ] });
    expect(issues.map(issue => issue.code)).toEqual([
      "invalid_prefill_param", "invalid_prefill_question", "duplicate_prefill_question", "unknown_prefill_setting",
    ]);
  });

  it("caps the list at 20 rows", () => {
    const rows = Array.from({ length: 21 }, (_, i) => ({ param: `p${i}`, question: `answer:q${i}` }));
    expect(flowArea.validate({ v: 1, prefill: rows }).map(issue => issue.code)).toEqual(["too_many_prefill"]);
  });
});

describe("Flow routes: the question picker and the save check", () => {
  const quoteId = 31;
  const publicId = mintPublicId("quote");
  let sqlite: SqliteDb;
  let bindings: Env;
  let ctx: ExecutionContext;

  beforeEach(() => {
    sqlite = createDb("0084");
    bindings = sqliteEnv(sqlite);
    ctx = ctxCapture().ctx;
    sqlite.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json)
      VALUES (?, ?, 'Walk', 'quote_funnel', '[]')`).run(quoteId, publicId);
    __resetDynamicRegistryForTests();
    registerDynamicLanes([foundation, { register: registerL12AdminRoutes }]);
    vi.spyOn(invalidation, "invalidateOnQuoteActivation").mockImplementation(async (_, siteId) => ({
      site_id: siteId, cache_keys_deleted: 0,
    }));
    const content = { components: [
      { type: "FreeTextQuestion", question_id: "q-email", question_key: "email", internal_field: "email",
        answer_type: "string", props: { label: "Email" } },
      { type: "FreeTextQuestion", question_id: "q-pass", question_key: "password", internal_field: "password",
        answer_type: "string", props: { label: "Password", dyn: { hidden_typing: { min_length: 8 }, secret: true } } },
      { type: "TwoButtonYesNo", question_id: "q-yes", question_key: "insured", internal_field: "insured", answer_type: "boolean" },
    ] };
    sqlite.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json)
      VALUES (1, ?, 'Your plan is ready', 'quote_funnel', 'life', 'Ready', ?)`).run(mintPublicId("section"), JSON.stringify(content));
    sqlite.prepare("INSERT INTO leadgen_funnel_variant_sections (section_id, quote_id, variant_id, position) VALUES (1, ?, NULL, 0)").run(quoteId);
  });
  afterEach(() => {
    __resetDynamicRegistryForTests();
    vi.restoreAllMocks();
    sqlite.close();
  });

  function request(method: string, body?: unknown) {
    return admin.request(`/api/admin/leadgen/dyn/l12/flow?quote_id=${publicId}`, {
      method, headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    }, bindings, ctx);
  }

  it("offers this quote's typed-answer questions, never the hidden-typing one or a choice question", async () => {
    const res = await request("GET");
    expect(res.status).toBe(200);
    const body = await res.json() as { questions: Array<{ id: string; label: string }> };
    expect(body.questions).toEqual([{ id: "answer:email", label: "Email" }]);
  });

  it("saves a picked question and refuses the hidden-typing one and a question of no quote", async () => {
    const ok = await request("PUT", { v: 1, prefill: [{ param: "email", question: "answer:email" }] });
    expect(ok.status).toBe(200);
    const hidden = await request("PUT", { v: 1, prefill: [{ param: "pw", question: "answer:password" }] });
    expect(hidden.status).toBe(400);
    expect((await hidden.json() as { issues: Array<{ code: string }> }).issues.map(i => i.code)).toEqual(["hidden_prefill_question"]);
    const unknown = await request("PUT", { v: 1, prefill: [{ param: "x", question: "answer:nowhere" }] });
    expect(unknown.status).toBe(400);
    expect((await unknown.json() as { issues: Array<{ code: string }> }).issues.map(i => i.code)).toEqual(["unknown_prefill_question"]);
  });
});

describe("Flow tab: the Fill answers from the link rows", () => {
  const flowUrl = "/api/admin/leadgen/dyn/l12/flow?quote_id=41";
  const questions = [{ id: "answer:email", label: "Email" }, { id: "answer:first_name", label: "First name" }];

  async function openTab(settings: Record<string, unknown>) {
    __resetDynamicRegistryForTests();
    registerL12FlowTab();
    const tab = dynQuoteTabs().find(item => item.key === "flow")!;
    const html = await tab.render({ db: {} as D1Database, quoteId: 41 });
    const document = miniDocument(`<div id="lg-quote-editor" data-quote-public-id="lgq_walk">${html}</div>`);
    const panel = document.querySelector("section[data-l12-flow]")!;
    const fetch = vi.fn(async (url: string, init: RequestInit = {}) => {
      const method = init.method ?? "GET";
      if (url === flowUrl && method === "GET") {
        return Response.json({ settings, screens: [], activations: [], has_signing_key: true, versions: [], questions });
      }
      if (url === flowUrl && method === "PUT") return Response.json({ settings: JSON.parse(String(init.body)) });
      if (method === "GET") return Response.json({ items: [] });
      throw new Error(`Unexpected request ${method} ${url}`);
    });
    runInNewContext(tab.script!, { document, fetch, navigator: {} });
    await settleRequests();
    const puts = () => fetch.mock.calls.filter(([, init]) => init?.method === "PUT").map(([, init]) => JSON.parse(String(init?.body)));
    __resetDynamicRegistryForTests();
    return { panel, puts, script: tab.script! };
  }
  function buttonNamed(scope: MiniNode, name: string) {
    const found = scope.querySelectorAll("button").filter(node => node.textContent === name);
    expect(found, name).toHaveLength(1);
    return found[0]!;
  }

  it("adds a row: the operator types the link's parameter name and picks the question; Save sends prefill", async () => {
    const { panel, puts, script } = await openTab({ v: 1 });
    expect(/^[\x00-\x7f]*$/.test(script)).toBe(true);
    // contract fn-visits, L10-19
    expect(panel.textContent).toContain("Answers from the link");
    buttonNamed(panel, "Add a link answer").click();
    const row = panel.querySelector("[data-l12-prefill-row]")!;
    const select = row.querySelector('select[name="prefill_question"]')!;
    expect(select.querySelectorAll("option").map(option => [option.value, option.textContent])).toEqual([
      ["", "Choose a question"], ["answer:email", "Email"], ["answer:first_name", "First name"],
    ]);
    row.querySelector('input[name="prefill_param"]')!.value = " email ";
    select.value = "answer:email";
    panel.fire("input"); // set values register as typed edits (INT-F10: Save is on only after a change)
    buttonNamed(panel, "Save flow settings").click();
    await settleRequests();
    expect(puts()).toEqual([{ v: 1, prefill: [{ param: "email", question: "answer:email" }] }]);
  });

  it("shows saved rows and drops a removed row from the next save", async () => {
    const { panel, puts } = await openTab({ v: 1, prefill: [{ param: "email", question: "answer:email" }] });
    const row = panel.querySelector("[data-l12-prefill-row]")!;
    expect(row.querySelector('input[name="prefill_param"]')!.value).toBe("email");
    expect(row.querySelector('select[name="prefill_question"]')!.value).toBe("answer:email");
    buttonNamed(row, "Remove").click();
    panel.fire("input"); // set values register as typed edits (INT-F10: Save is on only after a change)
    buttonNamed(panel, "Save flow settings").click();
    await settleRequests();
    expect(puts()).toEqual([{ v: 1 }]);
  });
});

// ---- the visitor pack: the BUILT l12 pack in node:vm, on the screen the visitor
// page's own renderer draws (data-lg-question sits on the <input> itself) ----------
const HTMLInputElement = class { static [Symbol.hasInstance](node: unknown) { return (node as MiniNode)?.tagName === "INPUT"; } };
const HTMLTextAreaElement = class { static [Symbol.hasInstance](node: unknown) { return (node as MiniNode)?.tagName === "TEXTAREA"; } };

type Part = Record<string, unknown>;
const emailPart = { type: "EmailInputQuestion", question_id: "q-email", question_key: "email", internal_field: "email", props: {} };
const passwordPart = { type: "FreeTextQuestion", question_id: "q-pass", question_key: "password", internal_field: "password",
  props: {}, dyn: { hidden_typing: { min_length: 8 }, secret: true } };

// Renders the screen, loads the built pack on a page whose link is `search`, then boots it on that screen.
function visit(rows: Array<{ param: string; question: string }>, search: string, parts: Part[],
  prepare: (input: (id: string) => MiniNode) => void = () => undefined, answers: Record<string, unknown> = {}) {
  const html = renderSectionComponents(parts as never, defaultFunnelDesign);
  const document = Object.assign(miniDocument(
    `<section data-lg-index="0">${html}</section><script id="lg-config"></script>`), {
    readyState: "interactive", visibilityState: "visible", referrer: "", cookie: "",
  });
  const screen = document.querySelector('[data-lg-index="0"]')!;
  const input = (id: string) => screen.querySelector(`[data-lg-question="${id}"]`)!;
  const events: string[] = [];
  // DOM properties the mini page does not reflect on its own: input.type and dispatchEvent.
  for (const node of screen.querySelectorAll("input")) {
    Object.defineProperty(node, "type", { get: () => node.getAttribute("type") ?? "text" });
    Object.assign(node, { dispatchEvent: (event: Event) => { events.push(`${event.type}:${String(event.bubbles)}`); node.fire(event.type); return true; } });
  }
  prepare(input);
  const config = { quote_id: "lgq_walk", funnel_variant_id: "lgn_1", sections: [{ section_public_id: "lgs_ready", components: parts }],
    dyn: { quote: { flow: { v: 1, prefill: rows } } } };
  document.getElementById("lg-config")!.textContent = JSON.stringify(config);
  const location = new URL("https://quote.example/lg/walk" + search);
  const target = new EventTarget();
  let hooks: { boot?: (engine: unknown) => void } = {};
  const memory = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } }; };
  const window = {
    localStorage: memory(), sessionStorage: memory(), location,
    history: { state: null, replaceState: () => undefined },
    __LG_DYN__: { register: (_lane: string, h: typeof hooks) => { hooks = h; } },
    addEventListener: target.addEventListener.bind(target), dispatchEvent: target.dispatchEvent.bind(target),
    crypto: { randomUUID: () => "test-visitor" },
  };
  const timers: Array<() => void> = [];
  runInNewContext(LG_DYN_PACKS.l12!.js, {
    ...window, window, document, Date, URL, URLSearchParams, CustomEvent, Event, console: { warn: () => undefined },
    setTimeout: (fn: () => void) => { timers.push(fn); return timers.length; },
    HTMLInputElement, HTMLTextAreaElement, CSS: { escape: (v: string) => v },
  });
  hooks.boot?.({ config, answers: () => answers, sectionEl: (i: number) => (i === 0 ? screen : null), current: () => 0 });
  for (const run of timers.splice(0)) run();
  return { booted: hooks.boot !== undefined, input, events };
}

describe("visitor pack: fills an empty question from the link on page load", () => {
  const rows = [{ param: "email", question: "answer:email" }];

  it("types the link value into the empty question through the engine's input event", () => {
    const page = visit(rows, "?email=a%40b.co&utm_source=fb", [emailPart]);
    expect(page.input("q-email").value).toBe("a@b.co");
    expect(page.events).toEqual(["input:true"]);
  });

  it("does nothing when the parameter is not in the link, and adds no boot hook without prefill rows", () => {
    const page = visit(rows, "?name=Dana", [emailPart]);
    expect(page.booted).toBe(false);
    expect(page.input("q-email").value).toBe("");
    expect(visit([], "?email=a%40b.co", [emailPart]).booted).toBe(false);
  });

  it("never fills a question that already has an answer or a typed value", () => {
    const answered = visit(rows, "?email=a%40b.co", [emailPart], undefined, { email: "kept@x.co" });
    expect(answered.input("q-email").value).toBe("");
    const typed = visit(rows, "?email=a%40b.co", [emailPart], input => { input("q-email").value = "typed@x.co"; });
    expect(typed.input("q-email").value).toBe("typed@x.co");
    expect(typed.events).toEqual([]);
  });

  it("never fills a hidden-typing (password) question, before or after it is decorated", () => {
    const plain = visit([{ param: "pw", question: "answer:password" }], "?pw=secret123", [passwordPart]);
    expect(plain.input("q-pass").value).toBe("");
    const pending = visit(rows, "?email=x", [emailPart], input => { input("q-email").setAttribute("data-l2-secret-pending", ""); });
    expect(pending.input("q-email").value).toBe("");
    const pw = visit(rows, "?email=x", [emailPart], input => { input("q-email").setAttribute("type", "password"); });
    expect(pw.input("q-email").value).toBe("");
  });

  it("matches a question without a key by its id name", () => {
    const noKey = { type: "FreeTextQuestion", question_id: "abc", internal_field: "f1", props: {} };
    const page = visit([{ param: "note", question: "answer:q_abc" }], "?note=Hello", [noKey]);
    expect(page.input("abc").value).toBe("Hello");
  });
});
