// Walk 16 and 17. Exercise the shipped engine and lazy packs with the saved components and calculation rules.
import { readFileSync } from "node:fs";
import { webcrypto } from "node:crypto";
import { createContext, runInContext } from "node:vm";
import { setImmediate as tick } from "node:timers/promises";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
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

const SCREEN = "lgs_01JF100000000000000000000S";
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
  const create = document.createElement.bind(document);
  Object.assign(document, {
    createElement: (tag: string) => tag === "style" ? { id: "", textContent: "", setAttribute() {} } : create(tag),
    head: { append: vi.fn(), appendChild: vi.fn() },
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
  for (const name of names) runInContext(LG_DYN_PACKS[name]!.js, sandbox);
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
  return { document, shown, choose, part, l1Warnings, rule: (field: string) => runtime.c("ruleValue", field) };
}

const sections: { id: number; content_json: string }[] = JSON.parse(readFileSync(
  new URL("./fixtures/prod-config-fixture/leadgen_sections.json", import.meta.url), "utf8"));
const settings: { quote_id: number; area: string; json: string }[] = JSON.parse(readFileSync(
  new URL("./fixtures/prod-config-fixture/leadgen_dyn_quote_settings.json", import.meta.url), "utf8"));
const variables = JSON.parse(settings.find(row => row.quote_id === 16 && row.area === "variables")!.json);
function screen(id: number): LeadgenComponentNode[] {
  return JSON.parse(sections.find(section => section.id === id)!.content_json).components;
}

it("A15 Yes reveals the default target date and weeks sentence, with Continue available", async () => {
  const nodes = screen(79);
  const date = nodes.find(node => node.type === "DateQuestion")!;
  date.props = { ...date.props, dyn: { date_look: { default_weeks: 12 } } };
  const page = await openPage(nodes, variables);
  const line = nodes.find(node => node.type === "Stack")!;
  expect(page.shown(date.question_id)).toBe(false);
  expect(page.shown(line.question_id)).toBe(false);
  await page.choose("yes");
  expect(page.shown(date.question_id)).toBe(true);
  expect(page.part(date.question_id).value).toBe("2027-03-02");
  expect(page.rule("dyn:l1:calc_c7")).toBe(12);
  expect(page.shown(line.question_id)).toBe(true);
  expect(page.document.querySelector("[data-lg-continue]")!.disabled).toBe(false);
  expect(page.l1Warnings()).toEqual([]);
  await page.choose("no");
  expect(page.shown(date.question_id)).toBe(false);
  expect(page.shown(line.question_id)).toBe(false);
});

it("A35 the saved Age panel appears only after a year greater than 1900", async () => {
  const nodes = screen(78);
  const page = await openPage(nodes, variables);
  const year = page.part(nodes.find(node => node.type === "DropdownQuestion")!.question_id);
  const age = nodes.find(node => node.type === "Stack")!.question_id;
  expect(page.shown(age)).toBe(false);
  year.value = "1985";
  year.fire("change");
  for (let i = 0; i < 5; i++) await tick();
  expect(page.shown(age)).toBe(true);
  expect(page.l1Warnings()).toEqual([]);
});
