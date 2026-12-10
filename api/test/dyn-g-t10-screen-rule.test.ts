// Walk-funnel gap T10: conditional screen skipping. Quote > Flow > Screens gives each
// screen an optional picked "Show this screen only when" rule. When the page config
// is built, the server adds that rule to every published part of the screen (AND
// with the part's own rule), so the frozen engine skips the screen and returns to
// it exactly as for a fully hidden screen (runtime/dependencies.ts isSectionVisible).
//
// Live truth (scout/funnel): S18 shows only when a date was chosen on S17
// (src/client/controller.ts:1230-1231); live Back is always the previous step
// (src/domain/funnel.ts:161-166); S37 opens only with Back; S35/S36 are skipped
// for a known customer email. Producer and consumer are real: the walk screens as
// the builders saved them (B3a data-18/35/36/37.json), the live config builder,
// the section renderer, the built dynamic engine and the packs the server loads.
import { createHash, webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import { setImmediate as tick } from "node:timers/promises";
import { createContext, runInContext, runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerL12AdminRoutes } from "../src/admin/leadgen/dynamic/l12/flow-routes";
import { registerL12FlowTab } from "../src/admin/leadgen/dynamic/l12/flow-tab";
import { dynQuoteTabs } from "../src/admin/leadgen/dynamic/slots";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { buildPublicConfig, type PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import * as foundation from "../src/public/leadgen/dynamic/f";
import { flowArea, L12_AREA, type L12Settings } from "../src/public/leadgen/dynamic/l12/area";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import {
  __resetDynamicRegistryForTests, packsFor, registerDynamicLanes, registerDynRuleFieldProvider,
} from "../src/public/leadgen/dynamic/registry";
import { DYN_READY_GLOBAL } from "../src/public/leadgen/dynamic/shared/actions";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { call, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Rule = Record<string, unknown>;
type Walk = Record<"s18" | "s35" | "s36" | "s37", { public_id: string; components: LeadgenComponentNode[] }>;
const walk = JSON.parse(readFileSync(new URL("./fixtures/dyn-g-t10-walk-screens.json", import.meta.url), "utf8")) as Walk;

const OPENED = "dyn:l12:opened_with_back";
const CUSTOMER = "dyn:l11:already_customer";
const byBack: Rule = { when: OPENED, op: "eq", value: "yes" };
// S17 as the builders made it (B2-G2 steps.log:53-59): Buttons, stored yes / no.
const dateChoice = {
  type: "ButtonAnswerGroup", question_id: "q_date_choice", question_key: "target_date_choice", internal_field: "targetDateChoice",
  answer_type: "enum", required: true, props: { label: "Do you have a target date?" },
  choices: [{ label: "Yes, I have a date in mind", value: "yes", analytics_id: "yes" }, { label: "No specific date", value: "no", analytics_id: "no" }],
} as unknown as LeadgenComponentNode;
const text = (id: string, words: string) =>
  ({ type: "TextBlock", question_id: id, props: { role: "body", text: words } }) as LeadgenComponentNode;

const S = {
  s16: "lgs_t10_s16", s17: "lgs_t10_s17", s18: walk.s18.public_id, s19: "lgs_t10_s19", s34: "lgs_t10_s34",
  s35: walk.s35.public_id, s36: walk.s36.public_id, s37: walk.s37.public_id, s38: "lgs_t10_s38",
};
const ORDER = ["s16", "s17", "s18", "s19", "s34", "s35", "s36", "s37", "s38"] as const;
type Screen = (typeof ORDER)[number];
const CONTENT: Record<Screen, LeadgenComponentNode[]> = {
  s16: [text("t16", "Welcome")], s17: [dateChoice], s18: walk.s18.components, s19: [text("t19", "Your plan")],
  s34: [text("t34", "Email")], s35: walk.s35.components, s36: walk.s36.components, s37: walk.s37.components,
  s38: [text("t38", "Paywall")],
};

// The rows the investigation recommends (skip-investigation.md section 5).
const notCustomerOrBack: Rule = { match: "any", conditions: [{ when: CUSTOMER, op: "eq", value: "false" }, byBack] };
const WALK_FLOW = { v: 1, screens: [
  { section: S.s18, show_when: { match: "any", conditions: [{ when: "targetDateChoice", op: "eq", value: "yes" }, byBack] } },
  { section: S.s35, show_when: notCustomerOrBack },
  { section: S.s36, show_when: notCustomerOrBack },
  { section: S.s37, show_when: { match: "all", conditions: [byBack] } },
  { section: S.s38, report_name: "paywall" },
] } as unknown as L12Settings;

beforeEach(() => {
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
});
afterEach(__resetDynamicRegistryForTests);

// The quote as the resolver builds it: the sections in order, and the Flow
// settings projected by the Flow area (resolver.ts: def.project, then dyn.quote).
function quoteOf(screens: ReadonlyArray<readonly [id: string, nodes: readonly LeadgenComponentNode[]]>, flow: unknown) {
  const resolved = makeResolved(screens.map(([id]) => ({ public_id: id, content_version: 1 })));
  resolved.quote.public_id = "lgq_01JF100000000000000000000Q";
  resolved.funnel.public_id = "lgf_01JF100000000000000000000F";
  resolved.variant.public_id = "lgn_01JF100000000000000000000V";
  screens.forEach(([id, nodes], i) => Object.assign(resolved.sections[i]!.section, {
    content_json: JSON.stringify({ components: nodes }), continue_mode: "button", headline_text: id, subheadline_text: "Sub " + id,
  }));
  const projected = flow === undefined ? undefined : flowArea.project(flow);
  if (projected !== undefined) resolved.dyn = { quote: { flow: projected } };
  return resolved;
}

function walkQuote(flow: unknown, order: readonly Screen[] = ORDER) {
  const resolved = quoteOf(order.map(id => [S[id], CONTENT[id]] as const), flow);
  order.forEach((id, i) => Object.assign(resolved.sections[i]!.section, { headline_text: id, subheadline_text: "Sub " + id }));
  return resolved;
}

function leaves(components: readonly PublicSectionComponent[]): PublicSectionComponent[] {
  return components.flatMap(c => [c, ...leaves(c.children ?? [])]);
}

describe("T10 Flow > Screens > Show this screen only when: saved settings", () => {
  it("accepts a rule on a screen row, alone or with other choices, and publishes it", () => {
    expect(flowArea.validate(WALK_FLOW)).toEqual([]);
    expect(flowArea.project(WALK_FLOW)).toEqual(WALK_FLOW);
  });

  it("publishes only the keys each operator uses", () => {
    const rule = { match: "all", conditions: [
      { when: "age", op: "range", from: 18, to: 30 },
      { when: "plan", op: "in", values: ["a", "b"] },
      { when: "score", op: "gte", value: 3 },
    ] };
    expect(flowArea.project({ v: 1, screens: [{ section: "a", show_when: rule }] }))
      .toEqual({ v: 1, screens: [{ section: "a", show_when: rule }] });
  });

  const invalid: Array<[string, unknown, string]> = [
    ["a rule that is not an object", [], "screens[0].show_when"],
    ["an unknown match", { match: "some", conditions: [byBack] }, "screens[0].show_when.match"],
    ["no conditions", { match: "all", conditions: [] }, "screens[0].show_when.conditions"],
    ["too many conditions", { match: "all", conditions: Array.from({ length: 21 }, () => byBack) }, "screens[0].show_when.conditions"],
    ["an unknown rule key", { match: "all", conditions: [byBack], when: OPENED }, "screens[0].show_when.when"],
    ["a condition without a field", { match: "all", conditions: [{ op: "eq", value: "yes" }] }, "screens[0].show_when.conditions[0].when"],
    ["an unknown operator", { match: "all", conditions: [{ when: OPENED, op: "is", value: "yes" }] }, "screens[0].show_when.conditions[0].op"],
    ["a missing compare value", { match: "all", conditions: [{ when: OPENED, op: "eq" }] }, "screens[0].show_when.conditions[0].value"],
    ["a text bound for at least", { match: "all", conditions: [{ when: "score", op: "gte", value: "3" }] }, "screens[0].show_when.conditions[0].value"],
    ["a range without numbers", { match: "all", conditions: [{ when: "age", op: "range", from: 1 }] }, "screens[0].show_when.conditions[0]"],
    ["an empty one-of list", { match: "all", conditions: [{ when: "plan", op: "in", values: [] }] }, "screens[0].show_when.conditions[0].values"],
    ["an unknown condition key", { match: "all", conditions: [{ ...byBack, label: "x" }] }, "screens[0].show_when.conditions[0].label"],
  ];
  it.each(invalid)("refuses %s", (_name, rule, path) => {
    const issues = flowArea.validate({ v: 1, screens: [{ section: "a", show_when: rule }] });
    expect(issues.map(issue => issue.path)).toEqual([path]);
    expect(issues[0]!.message).toMatch(/^[A-Z]/);
  });
});

describe("T10 the page config carries the screen rule on every published part", () => {
  it("ANDs the screen rule into every part, container and grid child of a ruled screen only", () => {
    const config = buildPublicConfig(walkQuote(WALK_FLOW), getFunnelDesign());
    const plain = buildPublicConfig(walkQuote({ v: 1 }), getFunnelDesign());
    const ruleOf: Partial<Record<Screen, Rule>> = {};
    for (const row of WALK_FLOW.screens as unknown as Array<{ section: string; show_when?: Rule }>) {
      const id = ORDER.find(screen => S[screen] === row.section)!;
      if (row.show_when) ruleOf[id] = row.show_when;
    }
    const counts: Record<string, number> = {};
    ORDER.forEach((id, i) => {
      const before = leaves(plain.sections[i]!.components);
      const after = leaves(config.sections[i]!.components);
      expect(after.length).toBe(before.length);
      const rule = ruleOf[id];
      after.forEach((part, j) => {
        const own = before[j]!.conditional;
        const expected = rule === undefined ? own : own === undefined ? rule : { match: "all", conditions: [own, rule] };
        expect(part.conditional, `${id} ${part.question_id}`).toEqual(expected);
        expect({ ...part, conditional: undefined, children: undefined }).toEqual({ ...before[j]!, conditional: undefined, children: undefined });
      });
      if (rule) counts[id] = after.length;
    });
    // The published leaves the investigation counted (skip-investigation.md section 4).
    expect(counts).toEqual({ s18: 8, s35: 25, s36: 26, s37: 104 });
  });

  // R9: Flow settings without a screen rule keep today's config byte for byte.
  // HEAD 65388c5e's config-dto.ts printed this SHA-256 of JSON.stringify(config)
  // for this quote (screens with parts, a question, no ruled layout).
  const HEAD_CONFIG_SHA256 = "2647f3f666dc78cac384dec7932bade6572e46209bc8dd4a1a59fc84e81ac56b";
  it("keeps the config of a quote without a screen rule byte-identical", () => {
    const flow = { v: 1, screens: [{ section: S.s38, report_name: "paywall" }, { section: S.s19, back: S.s16 }] };
    const order = ["s16", "s17", "s19", "s34", "s38"] as const;
    const config = buildPublicConfig(walkQuote(flow, order), getFunnelDesign());
    const none = buildPublicConfig(walkQuote(undefined, order), getFunnelDesign());
    expect(JSON.stringify(config.sections)).toBe(JSON.stringify(none.sections));
    expect(createHash("sha256").update(JSON.stringify(config)).digest("hex")).toBe(HEAD_CONFIG_SHA256);
    expect(JSON.stringify(config.dyn)).toBe(JSON.stringify({ quote: { flow } }));
  });
});

function styleOf(el: MiniNode): void {
  const style = el.style as Record<string, unknown>;
  if (style.setProperty) return;
  Object.defineProperties(style, {
    setProperty: { value: (key: string, value: string) => { style[key] = value; } },
    removeProperty: { value: (key: string) => { delete style[key]; } },
    getPropertyValue: { value: (key: string) => (style[key] as string | undefined) ?? "" },
  });
}

// The visitor page: every screen rendered by the server renderer, the live
// config, the built dynamic engine and the packs the server loads for it. The
// customer lookup is the only stand-in: it answers "Email is already a customer"
// the way the account pack does (l11/client/core.ts:308, a boolean).
async function openWalk(flow: unknown, customer = false) {
  const page = await openPage(ORDER.map(id => [S[id], CONTENT[id]] as const), flow, customer);
  const at = (): Screen => ORDER[page.index()]!;
  return {
    ...page, at,
    onView: () => page.onView().map(i => ORDER[i]!),
    async walkTo(target: Screen, date = "no") {
      for (let guard = 0; at() !== target && guard < 12; guard++) {
        if (at() === "s17") await page.choose(date);
        await page.next();
      }
      expect(at()).toBe(target);
    },
  };
}

async function openPage(screens: ReadonlyArray<readonly [id: string, nodes: readonly LeadgenComponentNode[]]>, flow: unknown, customer = false) {
  const config = buildPublicConfig(quoteOf(screens, flow), getFunnelDesign());
  const markup = screens.map(([id, nodes], i) => {
    const own = nodes.some(node => node.type === "ContinueButton") ? "" : "<button class=\"lg-btn lg-continue\" data-lg-continue>Continue</button>";
    return `<section data-lg-section data-lg-section-id="${id}" data-lg-index="${i}"${i ? " hidden" : ""}>`
      + `${renderSectionComponents(nodes, getFunnelDesign())}${own}<button data-lg-back>Back</button></section>`;
  }).join("");
  const document = miniDocument(`<html lang="en-US"><head></head><body><main id="lg-funnel-root">
    <div data-lg-progress data-mode="step"></div>${markup}</main>
    <script id="lg-config" type="application/json">${JSON.stringify(config)}</script></body></html>`);
  document.readyState = "interactive";
  const createElement = document.createElement.bind(document);
  Object.assign(document, {
    head: { append: vi.fn() }, cookie: "", referrer: "",
    createElement: (tag: string) => tag === "style" ? { id: "", textContent: "" } : createElement(tag),
  });
  for (const el of document.root.all()) {
    Object.assign(el, {
      ownerDocument: document, type: el.getAttribute("type"), dispatchEvent: (event: Event) => el.fire(event.type),
      contains: (other: MiniNode) => other === el || el.all().includes(other),
    });
    Object.defineProperty(el, "dataset", { get: () => ({ lgDyn: el.getAttribute("data-lg-dyn") ?? undefined }) });
    styleOf(el);
  }
  const storage = () => {
    const map = new Map<string, string>();
    return {
      get length() { return map.size; },
      key: (index: number) => Array.from(map.keys())[index] ?? null,
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => { map.set(key, value); },
      removeItem: (key: string) => { map.delete(key); },
    };
  };
  const plan = screens.map(([id], i) => ({ section_public_id: id, page_id: id, slot_id: i + 1, assignment_reason: "fixed" }));
  const events = new EventTarget();
  const location = new URL("https://example.test/quote");
  const window = Object.assign(events, {
    [DYN_READY_GLOBAL]: {}, location, crypto: webcrypto, history: { state: null, replaceState() {}, pushState() {} },
    __LG_ENGINE__: undefined as undefined | { getState(): { section_index: number; back_stack: number[] } },
    __LG_DYN__: undefined as undefined | { register(lane: string, hooks: Record<string, unknown>): void },
    __LG_ATTEMPT_P__: { vid: config.funnel_variant_id, p: Promise.resolve({ funnel_attempt_id: "visit", page_plan: plan, ctx: {} }) },
    sessionStorage: storage(), localStorage: storage(),
  });
  const sandbox = createContext({
    window, document, fetch: vi.fn(async () => Response.json({ unfilled: true })), Element: MiniNode, HTMLElement: MiniNode,
    HTMLInputElement: MiniNode, CSS: { escape: String }, Event, CustomEvent, URLSearchParams, URL, Date, Intl, TextEncoder,
    location, Node: { TEXT_NODE: 3 }, console, queueMicrotask, crypto: webcrypto,
    navigator: { userAgent: "test", platform: "test", maxTouchPoints: 0, language: "en-US" }, performance: { now: () => 0 },
    addEventListener: events.addEventListener.bind(events), dispatchEvent: events.dispatchEvent.bind(events),
    clearTimeout: vi.fn(), setTimeout: vi.fn(), setInterval: vi.fn(), clearInterval: vi.fn(),
    requestAnimationFrame: () => 0, cancelAnimationFrame: () => {},
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    getComputedStyle: (el: MiniNode) => ({ display: el.hidden ? "none" : "block", direction: "ltr", getPropertyValue: () => "" }),
    MutationObserver: class { observe() {} disconnect() {} takeRecords() { return []; } },
    IntersectionObserver: class { observe() {} unobserve() {} disconnect() {} },
    ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
  });
  runInContext(LG_DYN_ENGINE_JS, sandbox);
  window.__LG_DYN__!.register("l11", { ruleValue: (id: string) => id === CUSTOMER ? customer : undefined });
  const packs = packsFor(config);
  for (const name of new Set([...packs.first, ...packs.later])) runInContext(LG_DYN_PACKS[name]!.js, sandbox);
  document.root.fire("DOMContentLoaded");
  const settle = async () => { for (let i = 0; i < 6; i++) await tick(); };
  await settle();
  const index = () => window.__LG_ENGINE__!.getState().section_index;
  const section = (i: number) => document.querySelector(`[data-lg-index="${i}"]`)!;
  const progress = () => {
    const bar = document.querySelector("[data-lg-progress]")!;
    return `${bar.getAttribute("data-lg-progress-current")}/${bar.getAttribute("data-lg-progress-total")}`;
  };
  return {
    config, index, progress, document,
    // The screens a visitor can see right now, by position.
    onView: () => screens.map((_, i) => i).filter(i => !section(i).hidden),
    async next() { section(index()).querySelector("[data-lg-continue]")!.click(); await settle(); },
    async back() { section(index()).querySelector("[data-lg-back]")!.click(); await settle(); },
    async choose(value: string) { section(index()).querySelector(`[data-lg-choice="${value}"]`)!.click(); await settle(); },
    async type(question: string, value: string) {
      const input = section(index()).querySelector(`[data-question-id="${question}"] input`)!;
      input.value = value;
      input.fire("input");
      input.fire("change");
      await settle();
    },
  };
}

describe("T10 walk screens skip and return on the built engine", () => {
  it("S18 is skipped when S17 = no and shown when S17 = yes", async () => {
    const no = await openWalk(WALK_FLOW);
    await no.walkTo("s17");
    await no.choose("no");
    await no.next();
    const afterNo = no.at();
    const yes = await openWalk(WALK_FLOW);
    await yes.walkTo("s17");
    await yes.choose("yes");
    await yes.next();
    expect({ afterNo, afterYes: yes.at(), onView: yes.onView() }).toEqual({ afterNo: "s19", afterYes: "s18", onView: ["s18"] });
  });

  it("Back from S19 opens the skipped S18 (Opened with Back), like the live previous step, and progress follows the screen", async () => {
    const page = await openWalk(WALK_FLOW);
    await page.walkTo("s17");
    const onS17 = page.progress();
    await page.choose("no");
    await page.next();
    const onS19 = page.progress();
    await page.back();
    const backTo = page.at();
    const onS18 = page.progress();
    await page.next();
    expect({ onS17, onS19, backTo, onS18, forwardAgain: page.at(), onView: page.onView() })
      .toEqual({ onS17: "2/9", onS19: "4/9", backTo: "s18", onS18: "3/9", forwardAgain: "s19", onView: ["s19"] });
  });

  it("S37 is skipped going forward and shown via Back with Opened with Back", async () => {
    const page = await openWalk(WALK_FLOW);
    await page.walkTo("s34");
    const forward: Screen[] = [];
    for (let i = 0; i < 3; i++) {
      await page.next();
      forward.push(page.at());
    }
    await page.back();
    const viaBack = page.at();
    const progressOnS37 = page.progress();
    await page.back();
    const thenBack = page.at();
    await page.next();
    await page.next();
    expect({ forward, viaBack, progressOnS37, thenBack, forwardAgain: page.at() })
      .toEqual({ forward: ["s35", "s36", "s38"], viaBack: "s37", progressOnS37: "8/9", thenBack: "s36", forwardAgain: "s38" });
  });

  it("S35 and S36 are skipped for a known customer email, and Back still walks the previous screens", async () => {
    const page = await openWalk(WALK_FLOW, true);
    await page.walkTo("s34");
    await page.next();
    const forward = page.at();
    const steps: Screen[] = [];
    for (let i = 0; i < 4; i++) {
      await page.back();
      steps.push(page.at());
    }
    expect({ forward, steps }).toEqual({ forward: "s38", steps: ["s37", "s36", "s35", "s34"] });
  });

  it("a new customer sees S35 and S36 going forward", async () => {
    const page = await openWalk(WALK_FLOW, false);
    await page.walkTo("s34");
    await page.next();
    const first = page.at();
    await page.next();
    expect([first, page.at()]).toEqual(["s35", "s36"]);
  });
});

describe("T10 Flow routes: the picker's fields and the saved rule", () => {
  let sqlite: SqliteDb;
  let db: D1Database;
  beforeEach(() => {
    sqlite = createDb("0084");
    db = env(sqlite).DB;
    __resetDynamicRegistryForTests();
    registerDynamicLanes([foundation, { register: registerL12AdminRoutes }, {
      register: () => registerDynRuleFieldProvider({ lane: "l11", fields: async () => [{
        internal_field: CUSTOMER, label: "Email is already a customer", group: "visitor",
        choices: [{ value: "true", label: "Yes" }, { value: "false", label: "No" }],
      }] }),
    }]);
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
  async function quote() {
    const made = await request<Entity & { funnels: Array<{ variants: Entity[] }> }>("POST", "/quotes",
      { quote_name: "Walk", activity: "quote_funnel", verticals: ["life"] }, 201);
    const screens: Entity[] = [];
    for (const [name, components] of [["Target date", [dateChoice]], ["Date", [text("d", "Your date")]], ["Paywall", [text("p", "Pay")]]] as const) {
      screens.push(await request<Entity>("POST", "/sections", {
        section_name: name, activity: "quote_funnel", vertical: "life", headline_text: name, content_json: { components },
      }, 201));
    }
    await request("PUT", `/variants/${made.funnels[0]!.variants[0]!.id}`, {
      pages: screens.map(section => ({ name: null, slots: [{ kind: "fixed", section_id: section.id }] })),
    });
    const [s17, s18, paywall] = screens as [Entity, Entity, Entity];
    // Like the walk quote, an App account connector answers "Email is already a
    // customer" (F6 m2: without one it is not offered; dyn-g-f6-flow-rules).
    await db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, 'connectors', ?)").bind(made.id, JSON.stringify({
      v: 1, plan: [], connectors: [{ id: "c1", name: "Accounts", kind: "app_account", app_account: { base_url: "https://account.example" } }],
    })).run();
    return { path: `/dyn/l12/flow?quote_id=${made.public_id}`, id: made.id, s17, s18, paywall };
  }

  it("lists every answer of the quote with the screens that ask it, the dynamic fields and Opened with Back", async () => {
    const { path, s17 } = await quote();
    const read = await request<{ rule_fields: Array<Record<string, unknown>> }>("GET", path);
    expect(read.rule_fields).toEqual([
      expect.objectContaining({
        internal_field: "targetDateChoice", group: "question", screens: [s17.public_id],
        stored_choices: [{ label: "Yes, I have a date in mind", stored: "yes" }, { label: "No specific date", stored: "no" }],
      }),
      { internal_field: CUSTOMER, label: "Email is already a customer", group: "visitor",
        choices: [{ value: "true", label: "Yes" }, { value: "false", label: "No" }] },
      { internal_field: OPENED, label: "Opened with Back", group: "visitor", choices: [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }],
        stored_choices: [{ label: "Yes", stored: "yes" }, { label: "No", stored: "no" }] },
    ]);
  });

  it("saves a rule on another screen's answer and refuses unknown fields, the screen's own answers and unknown answers", async () => {
    const { path, id, s17, s18, paywall } = await quote();
    const good = { v: 1, screens: [
      { section: s18.public_id, show_when: { match: "any", conditions: [{ when: "targetDateChoice", op: "eq", value: "yes" }, byBack] } },
      { section: paywall.public_id, show_when: { match: "all", conditions: [{ when: CUSTOMER, op: "in", values: ["false"] }] } },
    ] };
    expect(await request("PUT", path, good)).toEqual({ settings: good });
    const row = await db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = ?").bind(id, L12_AREA).first<{ json: string }>();
    expect(JSON.parse(row!.json)).toEqual(good);
    const bad = { v: 1, screens: [
      { section: s17.public_id, show_when: { match: "all", conditions: [{ when: "targetDateChoice", op: "eq", value: "yes" }] } },
      { section: s18.public_id, show_when: { match: "all", conditions: [
        { when: "typed_name", op: "eq", value: "x" }, { when: "targetDateChoice", op: "eq", value: "maybe" },
      ] } },
    ] };
    const refused = await request<{ issues: Array<{ path: string; code: string }> }>("PUT", path, bad, 400);
    expect(refused.issues.map(({ path: at, code }) => [at, code])).toEqual([
      ["screens[0].show_when.conditions[0].when", "own_screen_rule_field"],
      ["screens[1].show_when.conditions[0].when", "unknown_screen_rule_field"],
      ["screens[1].show_when.conditions[1].value", "unknown_screen_rule_value"],
    ]);
    expect(JSON.parse((await db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = ?").bind(id, L12_AREA).first<{ json: string }>())!.json)).toEqual(good);
  });
});

describe("T10 Flow tab: Show this screen only when", () => {
  const flowUrl = "/api/admin/leadgen/dyn/l12/flow?quote_id=41";
  const tabScreens = [{ public_id: "lgs_17", name: "Target date" }, { public_id: "lgs_18", name: "Date" }];
  const ruleFields = [
    { internal_field: "targetDateChoice", label: "Do you have a target date?", group: "question", screens: ["lgs_17"], known_on: ["lgs_18"],
      choices: [{ value: "yes", label: "Yes, I have a date in mind" }, { value: "no", label: "No specific date" }],
      stored_choices: [{ label: "Yes, I have a date in mind", stored: "yes" }, { label: "No specific date", stored: "no" }] },
    { internal_field: "dyn:l1:calc_weeks", label: "Weeks to target (calculation)", group: "question" },
    { internal_field: CUSTOMER, label: "Email is already a customer", group: "visitor",
      choices: [{ value: "true", label: "Yes" }, { value: "false", label: "No" }] },
    { internal_field: OPENED, label: "Opened with Back", group: "visitor", choices: [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }],
      stored_choices: [{ label: "Yes", stored: "yes" }, { label: "No", stored: "no" }] },
  ];

  async function open(settings: unknown) {
    __resetDynamicRegistryForTests();
    registerL12FlowTab();
    const tab = dynQuoteTabs().find(entry => entry.key === "flow")!;
    const html = await tab.render({ db: {} as D1Database, quoteId: 41 });
    const document = miniDocument(`<div data-quote-public-id="lgq_walk">${html}</div>`);
    // contract WC-10c: Save re-reads the stored record before writing, so the stand-in keeps what was saved.
    let stored = settings;
    const fetch = vi.fn(async (url: string, init: RequestInit = {}) => {
      if (url === flowUrl && (init.method ?? "GET") === "GET") {
        return Response.json({ settings: stored, screens: tabScreens, activations: [], has_signing_key: true, rule_fields: ruleFields });
      }
      if (url === flowUrl) return Response.json({ settings: stored = JSON.parse(String(init.body)) });
      return Response.json({ items: [] });
    });
    runInNewContext(tab.script!, { document, fetch, navigator: {} });
    await tick();
    __resetDynamicRegistryForTests();
    const panel = document.querySelector("section[data-l12-flow]")!;
    const save = async () => {
      panel.fire("input"); // set values register as typed edits (INT-F10: Save is on only after a change)
      panel.querySelectorAll("button").find(node => node.textContent === "Save flow settings")!.click();
      await tick();
      const puts = fetch.mock.calls.filter(([, init]) => init?.method === "PUT");
      return JSON.parse(String(puts[puts.length - 1]![1]!.body));
    };
    return { panel, save, tab };
  }
  const options = (select: MiniNode) => select.querySelectorAll("option").map(option => option.textContent);
  const set = (control: MiniNode, value: string) => { control.value = value; control.fire("change"); };

  it("builds a rule from picked fields, operators and answers, with Match ALL / ANY, and saves it", async () => {
    const { panel, save } = await open({ v: 1 });
    const row = panel.querySelectorAll("[data-l12-screen]")[1]!;
    expect(row.querySelector("legend")!.textContent).toBe("Show this screen only when");
    row.querySelectorAll("button").find(node => node.textContent === "+ Add condition")!.click();
    const first = row.querySelectorAll("[data-l12-rule]")[0]!;
    const fieldSelect = first.querySelector('[name="rule_field"]')!;
    // Another screen's answer, the dynamic fields, and never this screen's own answers.
    expect(options(fieldSelect)).toEqual(["Choose a field", "Do you have a target date?", "Weeks to target (calculation)",
      "Email is already a customer", "Opened with Back"]);
    expect(options(first.querySelector('[name="rule_op"]')!)).toEqual(["is", "is not", "greater than", "less than", "at least",
      "at most", "between", "one of", "not one of"]);
    set(fieldSelect, "targetDateChoice");
    expect(options(first.querySelector('[name="rule_value"]')!)).toEqual(["Yes, I have a date in mind", "No specific date"]);
    expect(first.querySelector('[name="rule_value"]')!.hidden).toBe(false);
    expect(first.querySelector('[name="rule_text"]')!.hidden).toBe(true);
    set(first.querySelector('[name="rule_value"]')!, "0");
    expect(row.querySelector('[name="show_match"]')!.hidden).toBe(true);
    row.querySelectorAll("button").find(node => node.textContent === "+ Add condition")!.click();
    expect(row.querySelector('[name="show_match"]')!.hidden).toBe(false);
    const second = row.querySelectorAll("[data-l12-rule]")[1]!;
    set(second.querySelector('[name="rule_field"]')!, OPENED);
    set(second.querySelector('[name="rule_value"]')!, "0");
    set(row.querySelector('[name="show_match"]')!, "any");
    expect(await save()).toEqual({ v: 1, screens: [{ section: "lgs_18", show_when: { match: "any", conditions: [
      { when: "targetDateChoice", op: "eq", value: "yes" }, { when: OPENED, op: "eq", value: "yes" },
    ] } }] });

    // A calculation compares with a typed number; one-of picks answers by ticking them.
    set(second.querySelector('[name="rule_field"]')!, "dyn:l1:calc_weeks");
    set(second.querySelector('[name="rule_op"]')!, "gte");
    expect(second.querySelector('[name="rule_value"]')!.hidden).toBe(true);
    second.querySelector('[name="rule_text"]')!.value = "4";
    set(first.querySelector('[name="rule_op"]')!, "in");
    const ticks = first.querySelectorAll('input[type="checkbox"]');
    expect(ticks.map(box => box.closest("label")!.textContent.trim())).toEqual(["Yes, I have a date in mind", "No specific date"]);
    ticks[1]!.checked = true;
    expect((await save()).screens[0].show_when.conditions).toEqual([
      { when: "targetDateChoice", op: "in", values: ["no"] }, { when: "dyn:l1:calc_weeks", op: "gte", value: 4 },
    ]);
    second.querySelectorAll("button").find(node => node.textContent === "Remove condition")!.click();
    first.querySelectorAll("button").find(node => node.textContent === "Remove condition")!.click();
    expect(await save()).toEqual({ v: 1 });
  });

  it("shows a saved rule and saves it back unchanged", async () => {
    const saved = { v: 1, screens: [
      { section: "lgs_18", back: "lgs_17", show_when: { match: "any", conditions: [
        { when: "targetDateChoice", op: "eq", value: "yes" }, { when: CUSTOMER, op: "eq", value: "false" },
        { when: "dyn:l1:calc_weeks", op: "range", from: 2, to: 8 }, { when: "gone_field", op: "eq", value: "x" },
      ] } },
    ] };
    const { panel, save } = await open(saved);
    const row = panel.querySelectorAll("[data-l12-screen]")[1]!;
    const rules = row.querySelectorAll("[data-l12-rule]");
    expect(rules).toHaveLength(4);
    expect(row.querySelector('[name="show_match"]')!.value).toBe("any");
    expect(rules[1]!.querySelector('[name="rule_value"]')!.querySelectorAll("option")
      .find(option => option.value === rules[1]!.querySelector('[name="rule_value"]')!.value)!.textContent).toBe("No");
    expect(rules[2]!.querySelector('[name="rule_from"]')!.value).toBe("2");
    // contract C28, L10-02
    expect(rules[3]!.querySelector('[name="rule_field"]')!.querySelectorAll("option")
      .find(option => option.value === "gone_field")!.textContent).toBe("Field no longer on this funnel");
    // INT-F10 ruling: no-op save writes nothing. A real edit elsewhere saves the rule back unchanged.
    panel.querySelector('[name="codes"]')!.checked = true;
    expect(await save()).toEqual({ ...saved, codes: true });
  });

  it("supplies an ES5 ASCII script", async () => {
    const { tab } = await open({ v: 1 });
    expect(/^[\x00-\x7f]*$/.test(tab.script!)).toBe(true);
    expect(tab.script!).not.toMatch(/=>|\blet\b|\bconst\b|`/);
  });
});

// Confirmation review N1 (G/confirm4-verdict.md): a required question inside a
// container whose show-when hides it kept the visitor on the screen ("This field
// is required" inside the hidden box). Every part inside a ruled container now
// carries the container's rule (AND), so the engine never requires a hidden
// question. Live engine, live config, real packs; the Rating makes the quote dynamic.
describe("T10 N1 a ruled container hides its questions from the required check", () => {
  const stars = { type: "Rating", question_id: "stars", props: { stars: 5 } } as unknown as LeadgenComponentNode;
  const pick = {
    type: "ButtonAnswerGroup", question_id: "q_pick", question_key: "pick", internal_field: "pick_f", answer_type: "enum",
    required: false, props: { label: "Pick" },
    choices: [{ label: "Alpha", value: "alpha", analytics_id: "alpha" }, { label: "Beta", value: "beta", analytics_id: "beta" }],
  } as unknown as LeadgenComponentNode;
  const onBeta: Rule = { when: "pick_f", op: "eq", value: "beta" };
  const number = (required: boolean, conditional?: Rule) => ({
    type: "NumberInputQuestion", question_id: "q_count", question_key: "count", internal_field: "count_f", answer_type: "number",
    required, props: { label: "How many?" }, ...(conditional && { conditional }),
  }) as unknown as LeadgenComponentNode;
  const box = (type: string, children: LeadgenComponentNode[], conditional?: Rule) =>
    ({ type, question_id: "box_" + type, props: {}, children, ...(conditional && { conditional }) }) as unknown as LeadgenComponentNode;

  async function afterAlpha(nodes: LeadgenComponentNode[]) {
    const page = await openPage([["lgs_n1_one", [stars, pick, ...nodes]], ["lgs_n1_two", [text("t2", "Two")]]], undefined);
    await page.choose("alpha");
    await page.next();
    return page.index() === 1;
  }

  it("containerRequired: the visitor picks the other answer, then Continue advances", async () => {
    expect(await afterAlpha([box("Stack", [number(true)], onBeta)])).toBe(true);
  });
  it("containerNotRequired", async () => {
    expect(await afterAlpha([box("Stack", [number(false)], onBeta)])).toBe(true);
  });
  it("rule on the question itself", async () => {
    expect(await afterAlpha([number(true, onBeta)])).toBe(true);
  });
  it("a nested container inside a ruled container", async () => {
    expect(await afterAlpha([box("Stack", [box("CardPanel", [number(true)])], onBeta)])).toBe(true);
    expect(await afterAlpha([box("Stack", [box("CardPanel", [number(true)], { when: "pick_f", op: "neq", value: "gamma" })], onBeta)])).toBe(true);
  });
  it("the question still shows and is required when the container shows", async () => {
    const page = await openPage([["lgs_n1_one", [stars, pick, box("Stack", [number(true)], onBeta)]], ["lgs_n1_two", [text("t2", "Two")]]], undefined);
    await page.choose("beta");
    await page.next();
    const blocked = page.index();
    await page.type("q_count", "3");
    await page.next();
    expect([blocked, page.index()]).toEqual([0, 1]);
  });
  it("a screen rule plus a container rule together", async () => {
    const yesNo = {
      type: "ButtonAnswerGroup", question_id: "q_more", question_key: "more", internal_field: "more_f", answer_type: "enum",
      required: false, props: { label: "More?" },
      choices: [{ label: "Yes", value: "yes", analytics_id: "yes" }, { label: "No", value: "no", analytics_id: "no" }],
    } as unknown as LeadgenComponentNode;
    const screens = [
      ["lgs_n1_one", [stars, pick]],
      ["lgs_n1_two", [yesNo, box("Stack", [number(true)], { when: "more_f", op: "eq", value: "yes" })]],
      ["lgs_n1_three", [text("t3", "Three")]],
    ] as const;
    const flow = { v: 1, screens: [{ section: "lgs_n1_two", show_when: { match: "all", conditions: [onBeta] } }] };
    const skipped = await openPage(screens, flow);
    await skipped.choose("alpha");
    await skipped.next();
    const shown = await openPage(screens, flow);
    await shown.choose("beta");
    await shown.next();
    const onTwo = shown.index();
    await shown.choose("no");
    await shown.next();
    expect({ alpha: skipped.index(), beta: onTwo, afterNo: shown.index() }).toEqual({ alpha: 2, beta: 1, afterNo: 2 });
  });
});
