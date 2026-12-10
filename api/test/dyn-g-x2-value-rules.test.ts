// X2 (B4 drive problems 2 and 3): show rules that read a calculation or a timer.
// P2: S17 "Yes, I have a date" + a date -> parts with `targetDateChoice = yes AND
// calc_c7 > 5.5` never showed, though ruleValue("dyn:l1:calc_c7") was 14.
// P3: S38 countdown digit rows (`Timer minutes < 2` / `>= 2`) both stayed hidden.
// The rules are saved exactly as the B4 page carried them (B4/ctl/J2.out.7): the
// Studio stores the typed number as text ("5.5"). Producer and consumer are real:
// the server's config builder and section renderer, the Variables area projection,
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

// S17: weeks from today's fixture date to the picked date, as the B4 page's calc_c7.
const weeksTree = { op: "div", args: [{ op: "days_between", args: [{ date: "2026-12-08" }, { var: "answer:target" }] }, { num: 7 }] };
const yes = { when: "targetDateChoice", op: "eq", value: "yes" };
const datePath = (op: string) => ({ match: "all", conditions: [yes, { when: "dyn:l1:calc_c7", op, value: "5.5" }] });

describe("X2 P2: a rule on a calculation follows the date the visitor picks", () => {
  it("shows the weeks line on yes + a date 14 weeks out, and the warning on a date 2 weeks out", async () => {
    const page = await openPage([
      buttons("q_choice", "targetDateChoice", ["yes", "no"]),
      buttons("q_date", "target", ["2027-03-16", "2026-12-22"]),
      text("weeks", "That's N weeks from today", datePath("gt")),
      text("warning", "That's less than 6 weeks away", datePath("lt")),
    ], { calcs: [{ id: "c7", label: "Weeks to date", tree: weeksTree }] });
    const seen = () => ({ weeks: page.shown("weeks"), warning: page.shown("warning"), c7: page.rule("dyn:l1:calc_c7") });
    const steps = [seen()];
    await page.choose("yes");
    steps.push(seen());
    await page.choose("2027-03-16");
    steps.push(seen());
    await page.choose("2026-12-22");
    steps.push(seen());
    await page.choose("no");
    steps.push(seen());
    expect(steps).toEqual([
      { weeks: false, warning: false, c7: undefined },
      { weeks: false, warning: false, c7: undefined },
      { weeks: true, warning: false, c7: 14 },
      { weeks: false, warning: true, c7: 2 },
      { weeks: false, warning: false, c7: 2 },
    ]);
    expect(page.l1Warnings()).toEqual([]);
  });
});

// S38: "Timer minutes" = whole part of (Offer timer / 60); blue row >= 2, red row < 2.
const minutesTree = { op: "trunc", args: [{ op: "div", args: [{ var: "timer:t1" }, { num: 60 }] }] };
// The words under the digits have no rule (on S38 they stayed visible).
const countdown = (bound: unknown) => [
  text("words", "minutes"),
  text("blue", "Blue digits", { when: "dyn:l1:calc_c2", op: "gte", value: bound }),
  text("red", "Red digits", { when: "dyn:l1:calc_c2", op: "lt", value: bound }),
];
const timerSettings = {
  calcs: [{ id: "c2", label: "Timer minutes", tree: minutesTree }],
  timers: [{ id: "t1", label: "Offer timer", start: SCREEN, seconds: 180 }],
};

describe("X2 P3: countdown rows on a timer calculation switch while the timer runs", () => {
  it.each([["as the Studio saves it (text)", "2"], ["as a number", 2]])("bound %s", async (_name, bound) => {
    const page = await openPage(countdown(bound), timerSettings);
    const seen = () => ({ blue: page.shown("blue"), red: page.shown("red"), mins: page.rule("dyn:l1:calc_c2") });
    const steps = [seen()];
    vi.advanceTimersByTime(59_000);
    steps.push(seen());
    vi.advanceTimersByTime(2_000);
    steps.push(seen());
    vi.advanceTimersByTime(120_000);
    steps.push(seen());
    expect(steps).toEqual([
      { blue: true, red: false, mins: 3 },
      { blue: true, red: false, mins: 2 },
      { blue: false, red: true, mins: 1 },
      { blue: false, red: true, mins: 0 },
    ]);
    expect(page.l1Warnings()).toEqual([]);
  });

  it("touches the rows only when the minutes value changes, not on every second", async () => {
    const page = await openPage(countdown(2), timerSettings);
    const writes: string[] = [];
    for (const id of ["blue", "red"]) {
      const el = page.part(id);
      const set = el.setAttribute.bind(el);
      const remove = el.removeAttribute.bind(el);
      el.setAttribute = (name: string, value: string) => { if (name === "hidden") writes.push(id + " hide"); set(name, value); };
      el.removeAttribute = (name: string) => { if (name === "hidden") writes.push(id + " show"); remove(name); };
    }
    // 70 ticks of the 180 s timer: minutes is 2 from 1 s and 1 from 61 s.
    const at: Record<number, string[]> = {};
    for (let second = 1; second <= 70; second++) {
      vi.advanceTimersByTime(1000);
      if (writes.length) at[second] = writes.splice(0);
    }
    // Rows are re-checked on those two changes only; the second one flips them.
    expect(at).toEqual({ 1: ["blue show", "red hide"], 61: ["blue hide", "red show"] });
  });
});
