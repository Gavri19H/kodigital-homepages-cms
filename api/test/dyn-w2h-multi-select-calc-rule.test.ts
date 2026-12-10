// W2-H item 3 (B/R4 B2-2b gaps: Walk 12 knee-pain line). The live walk page (GET /lg/walk,
// 2026-12-10) stores calc c17 = if physicalBarriers in [knee_pain, back_pain, foot_pain] then 1 else 0
// over a multi-select answer, and the parts "And zero impact on your joints." carry the Studio's
// rule { when: "dyn:l1:calc_c17", op: "eq", value: "1" } (the typed number saved as text).
// The calc reads 1 with Knee pain ticked, but the page compared 1 === "1" and kept the line hidden.
// Producer and consumer are real: server config builder + section renderer, the Variables projection,
// the built dynamic engine, and the l1 packs compiled from source.
import { webcrypto } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createContext, runInContext } from "node:vm";
import { setImmediate as tick } from "node:timers/promises";
import { buildSync } from "esbuild";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { buildPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { variablesArea } from "../src/public/leadgen/dynamic/l1/area";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests, packsFor } from "../src/public/leadgen/dynamic/registry";
import { DYN_READY_GLOBAL } from "../src/public/leadgen/dynamic/shared/actions";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

// The l1 packs under test, compiled from source the way the build compiles them.
function compile(entry: string): string {
  return buildSync({
    entryPoints: [fileURLToPath(new URL(`../src/public/leadgen/dynamic/l1/client/${entry}`, import.meta.url))],
    define: { __LG_DYN__: "true" }, bundle: true, format: "iife", platform: "browser", target: "es2019",
    minify: true, charset: "ascii", legalComments: "none", write: false, logLevel: "silent",
  }).outputFiles[0]!.text;
}
const SOURCE_PACKS: Record<string, string> = { l1: compile("pack.ts"), "l1-calc": compile("pack-calc.ts") };

const SCREEN = "lgs_01JF100000000000000000000S";
type Rule = Record<string, unknown>;
const now = Date.UTC(2026, 11, 8, 12);

beforeEach(() => {
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
  vi.useFakeTimers({ now, toFake: ["Date", "setInterval", "clearInterval"] });
});
afterEach(() => {
  vi.useRealTimers();
  __resetDynamicRegistryForTests();
});

const text = (id: string, words: string, conditional?: Rule) =>
  ({ type: "TextBlock", question_id: id, props: { role: "body", text: words }, ...(conditional && { conditional }) }) as unknown as LeadgenComponentNode;
const buttons = (id: string, key: string, values: string[]) => ({
  type: "ButtonAnswerGroup", question_id: id, question_key: key, internal_field: key, answer_type: "enum", required: false,
  props: { label: key }, choices: values.map(value => ({ label: value, value, analytics_id: value })),
}) as unknown as LeadgenComponentNode;

function quoteWith(nodes: LeadgenComponentNode[]) {
  const resolved = makeResolved([{ public_id: SCREEN, content_version: 1 }]);
  resolved.quote.public_id = "lgq_01JF100000000000000000000Q";
  resolved.funnel.public_id = "lgf_01JF100000000000000000000F";
  resolved.variant.public_id = "lgn_01JF100000000000000000000V";
  Object.assign(resolved.sections[0]!.section, {
    content_json: JSON.stringify({ components: nodes }), continue_mode: "button", headline_text: "",
  });
  return resolved;
}

async function openPage(nodes: LeadgenComponentNode[], settings: Record<string, unknown>) {
  const config = buildPublicConfig(quoteWith(nodes), getFunnelDesign()) as ReturnType<typeof buildPublicConfig> & { dyn?: unknown };
  const variables = variablesArea.project!({ v: 1, samples: {}, calcs: [], timers: [], ...settings });
  expect(variables).toBeDefined();
  config.dyn = { quote: { variables } };
  const markup = `<section data-lg-section data-lg-section-id="${SCREEN}" data-lg-index="0">${renderSectionComponents(nodes, getFunnelDesign())}<button class="lg-btn lg-continue" data-lg-continue>Continue</button></section>`;
  const document = miniDocument(`<html lang="en-US"><head></head><body><main id="lg-funnel-root">${markup}</main>
    <script id="lg-config" type="application/json">${JSON.stringify(config)}</script></body></html>`);
  document.readyState = "interactive";
  const createElement = document.createElement.bind(document);
  Object.assign(document, {
    head: { append: vi.fn() },
    createElement: (tag: string) => tag === "style" ? { id: "", textContent: "" } : createElement(tag),
  });
  for (const el of document.root.all()) {
    Object.assign(el, {
      ownerDocument: document, type: el.getAttribute("type"), dispatchEvent: (event: Event) => el.fire(event.type),
      contains: (other: MiniNode) => other === el || el.all().includes(other),
    });
    Object.defineProperty(el, "dataset", { get: () => ({ lgDyn: el.getAttribute("data-lg-dyn") ?? undefined }) });
  }
  const storage = new Map<string, string>();
  const events = new EventTarget();
  const plan = [{ section_public_id: SCREEN, page_id: SCREEN, slot_id: 1, assignment_reason: "fixed" }];
  const window = Object.assign(events, {
    [DYN_READY_GLOBAL]: {},
    location: new URL("https://example.test/quote"),
    crypto: webcrypto,
    history: { state: null, replaceState() {}, pushState() {} },
    __LG_ENGINE__: undefined as unknown,
    __LG_ATTEMPT_P__: { vid: config.funnel_variant_id, p: Promise.resolve({ funnel_attempt_id: "visit", page_plan: plan, ctx: {} }) },
    sessionStorage: {
      get length() { return storage.size; },
      key: (index: number) => Array.from(storage.keys())[index] ?? null,
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  });
  const warn = vi.fn();
  const sandbox = createContext({
    window, document, fetch: vi.fn(async () => Response.json({ unfilled: true })), Element: MiniNode, HTMLElement: MiniNode,
    HTMLInputElement: MiniNode, CSS: { escape: String }, Event, CustomEvent, URLSearchParams, URL, Date, Intl, TextEncoder,
    location: new URL("https://example.test/quote"), Node: { TEXT_NODE: 3 }, console: { ...console, warn }, queueMicrotask,
    crypto: webcrypto, navigator: { userAgent: "test", platform: "test", maxTouchPoints: 0, language: "en-US" },
    performance: { now: () => 0 }, setInterval, clearInterval,
    addEventListener: events.addEventListener.bind(events), dispatchEvent: events.dispatchEvent.bind(events),
    clearTimeout: vi.fn(), setTimeout: vi.fn(), requestAnimationFrame: () => 0, cancelAnimationFrame: () => {},
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    getComputedStyle: (el: MiniNode) => ({ display: el.hidden ? "none" : "block", direction: "ltr", getPropertyValue: () => "" }),
    MutationObserver: class { observe() {} disconnect() {} takeRecords() { return []; } },
    IntersectionObserver: class { observe() {} unobserve() {} disconnect() {} },
    ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
  });
  runInContext(LG_DYN_ENGINE_JS, sandbox);
  const packs = packsFor(config);
  const names = [...new Set([...packs.first, ...packs.later])];
  expect(names).toEqual(expect.arrayContaining(["l1", "l1-calc"]));
  for (const name of names) runInContext(SOURCE_PACKS[name] ?? LG_DYN_PACKS[name]!.js, sandbox);
  document.root.fire("DOMContentLoaded");
  for (let i = 0; i < 5; i++) await tick();
  const part = (id: string) => document.querySelector(`[data-question-id="${id}"]`)!;
  // Shown = neither the part nor any ancestor below the screen is hidden.
  const shown = (id: string) => {
    for (let at: MiniNode | null = part(id); at && at.getAttribute("data-lg-index") === null; at = at.parentNode) {
      if (at.hidden) return false;
    }
    return true;
  };
  const choose = async (value: string) => {
    document.querySelector(`[data-lg-choice="${value}"]`)!.click();
    for (let i = 0; i < 5; i++) await tick();
  };
  const runtime = (window as unknown as { __LG_DYN__: { c(name: string, field: string): unknown } }).__LG_DYN__;
  // Hook failures the registry reports for the l1 packs under test (other lanes' packs are theirs).
  const l1Warnings = () => warn.mock.calls.filter(([lane]) => /^l1(-|$)/.test(String(lane)));
  return { shown, choose, part, l1Warnings, rule: (field: string) => runtime.c("ruleValue", field) };
}


const multi = (id: string, key: string, values: string[]) => ({
  type: "MultiChoiceCardGroup", question_id: id, internal_field: key, answer_type: "array", required: true,
  props: { label: key, min: 1 }, choices: values.map(value => ({ label: value, value, analytics_id: value })),
  client_validation: { required: true, min: 1 }, dyn: { only_this: { values: ["none"] } },
}) as unknown as LeadgenComponentNode;

// Verbatim from the live walk page config (calcs[c17] and the Walk 12 parts' conditional).
const c17 = { id: "c17", label: "Has knee/back/foot pain", tree: { op: "if", cond: { groups: [
  { field: "physicalBarriers", op: "in", values: ["knee_pain", "back_pain", "foot_pain"] }] },
  args: [{ num: 1 }, { num: 0 }] } };
const knee = { when: "dyn:l1:calc_c17", op: "eq", value: "1" };
const noPain = { when: "dyn:l1:calc_c17", op: "eq", value: "0" };
const notKnee = { when: "dyn:l1:calc_c17", op: "neq", value: "1" };
const inList = { when: "dyn:l1:calc_c17", op: "in", values: ["1"] };

describe("W2-H: a rule on a calculation over a multi-select answer", () => {
  it("shows the knee-pain line once Knee pain is ticked (the stored eq \"1\" rule)", async () => {
    const page = await openPage([
      multi("q_mxdxnsnp_gsr6", "physicalBarriers", ["knee_pain", "back_pain", "foot_pain", "none"]),
      text("joints", "And zero impact on your joints.", knee),
      text("nopain", "No pain line", noPain),
      text("notknee", "Not-pain line", notKnee),
      text("inlist", "One-of line", inList),
    ], { calcs: [c17] });
    const seen = () => ({ joints: page.shown("joints"), nopain: page.shown("nopain"), notknee: page.shown("notknee"),
      inlist: page.shown("inlist"), c17: page.rule("dyn:l1:calc_c17") });
    const steps = [seen()];
    await page.choose("knee_pain");
    steps.push(seen());
    await page.choose("knee_pain");
    steps.push(seen());
    await page.choose("none");
    steps.push(seen());
    expect(steps).toEqual([
      { joints: false, nopain: true, notknee: true, inlist: false, c17: 0 },
      { joints: true, nopain: false, notknee: false, inlist: true, c17: 1 },
      { joints: false, nopain: true, notknee: true, inlist: false, c17: 0 },
      { joints: false, nopain: true, notknee: true, inlist: false, c17: 0 },
    ]);
    expect(page.l1Warnings()).toEqual([]);
  });
});
