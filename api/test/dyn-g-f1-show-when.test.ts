// Review-4 F1 (R-a, R-b): a show-when saved through the Section Studio Rules tab
// (ui-section-studio.ts collectConditional: node.conditional = {when, op, value}
// for one condition, {match, conditions} for several) must hide the part on the
// visitor page at the start and show it once the answer matches - for every part
// the Rules tab is offered on (availableTabsFor pushes 'rules' for containers,
// Visuals, Texts and Images alike). Producer and consumer are real: the markup
// the server renders, the config the server projects, the built engine and the
// packs the server loads for that config.
import { createHash, webcrypto } from "node:crypto";
import { createContext, runInContext } from "node:vm";
import { setImmediate as tick } from "node:timers/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { buildPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { defaultVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests, packsFor, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { DYN_READY_GLOBAL, EVENT_VISUAL_FINISHED } from "../src/public/leadgen/dynamic/shared/actions";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

beforeEach(() => {
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
});
afterEach(__resetDynamicRegistryForTests);

type Rule = Record<string, unknown>;
// The two shapes collectConditional writes.
const single: Rule = { when: "country_f", op: "eq", value: "es" };
const group: Rule = { match: "all", conditions: [{ when: "country_f", op: "eq", value: "es" }, { when: "country_f", op: "neq", value: "fr" }] };

const text = (id: string, words: string): LeadgenComponentNode =>
  ({ type: "TextBlock", question_id: id, props: { role: "body", text: words } }) as LeadgenComponentNode;
const question = {
  type: "ButtonAnswerGroup", question_id: "q_country", question_key: "country", internal_field: "country_f",
  answer_type: "enum", required: false, props: { label: "Country" },
  choices: [{ label: "France", value: "fr", analytics_id: "fr" }, { label: "Spain", value: "es", analytics_id: "es" }],
} as unknown as LeadgenComponentNode;

// One part of each type the Rules tab is offered on, carrying the rule.
function part(type: string, conditional: Rule): LeadgenComponentNode {
  switch (type) {
    case "Stack":
    case "CardPanel":
    case "GridContainer":
    case "Columns":
    case "BackgroundPanel":
      return { type, question_id: "part", props: {}, conditional, children: [text("child", "Inside")] } as unknown as LeadgenComponentNode;
    case "Visual":
      return { type, question_id: "part", conditional, props: defaultVisualProps("bars") } as unknown as LeadgenComponentNode;
    case "Rating":
      return { type, question_id: "part", conditional, props: { stars: 5 } } as unknown as LeadgenComponentNode;
    case "ImageBlock":
      return { type, question_id: "part", conditional, props: { source: "media", logoMediaId: "", alt: "walk" } } as unknown as LeadgenComponentNode;
    default:
      return { ...text("part", "Shown on Spain"), conditional } as unknown as LeadgenComponentNode;
  }
}

function styleOf(el: MiniNode): Record<string, unknown> {
  const style = el.style as Record<string, unknown>;
  if (!style.setProperty) {
    Object.defineProperties(style, {
      setProperty: { value: (key: string, value: string) => { style[key] = value; } },
      removeProperty: { value: (key: string) => { delete style[key]; } },
      getPropertyValue: { value: (key: string) => (style[key] as string | undefined) ?? "" },
    });
  }
  return style;
}

const SCREEN = "lgs_01JF100000000000000000000S";

// The browser's MutationObserver for the hidden attribute (what l4 timing
// observes): changes are delivered once per microtask to observers of an ancestor.
function hiddenObservers(nodes: MiniNode[]) {
  const watching = new Set<{ root: MiniNode; callback: () => void; queued?: boolean }>();
  const notify = (el: MiniNode) => {
    for (const watch of watching) {
      let at: MiniNode | null = el;
      while (at && at !== watch.root) at = at.parentNode;
      if (!at || watch.queued) continue;
      watch.queued = true;
      queueMicrotask(() => { watch.queued = false; if (watching.has(watch)) watch.callback(); });
    }
  };
  for (const el of nodes) {
    const set = el.setAttribute.bind(el);
    const remove = el.removeAttribute.bind(el);
    el.setAttribute = (name: string, value: string) => { const had = el.hasAttribute(name); set(name, value); if (name === "hidden" && !had) notify(el); };
    el.removeAttribute = (name: string) => { const had = el.hasAttribute(name); remove(name); if (name === "hidden" && had) notify(el); };
  }
  return class {
    private watch?: { root: MiniNode; callback: () => void };
    constructor(private callback: () => void) {}
    observe(root: MiniNode) { this.watch = { root, callback: this.callback }; watching.add(this.watch); }
    disconnect() { if (this.watch) watching.delete(this.watch); }
    takeRecords() { return []; }
  };
}

// The visitor page for one screen holding the question and the ruled part.
// The quote as the server resolves it: one screen holding these parts.
function quoteWith(nodes: LeadgenComponentNode[], timing?: unknown) {
  const resolved = makeResolved([{ public_id: SCREEN, content_version: 1 }]);
  resolved.quote.public_id = "lgq_01JF100000000000000000000Q";
  resolved.funnel.public_id = "lgf_01JF100000000000000000000F";
  resolved.variant.public_id = "lgn_01JF100000000000000000000V";
  Object.assign(resolved.sections[0]!.section, {
    content_json: JSON.stringify({ components: nodes }), continue_mode: "button", headline_text: "",
    ...(timing !== undefined && { continue_timing_json: JSON.stringify(timing) }),
  });
  return resolved;
}

async function openPage(nodes: LeadgenComponentNode[], timing?: unknown, link = "", storage = new Map<string, string>()) {
  expect(validateSectionContent({ components: nodes }).errors).toEqual([]);
  // Producer: the live config builder and the section renderer.
  const config = buildPublicConfig(quoteWith(nodes, timing), getFunnelDesign());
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
    styleOf(el);
  }
  const computed = (el: MiniNode) => ({ display: el.hidden ? "none" : "block", direction: "ltr", getPropertyValue: () => "" });
  const events = new EventTarget();
  const plan = [{ section_public_id: SCREEN, page_id: SCREEN, slot_id: 1, assignment_reason: "fixed" }];
  const window = Object.assign(events, {
    [DYN_READY_GLOBAL]: {},
    location: new URL("https://example.test/quote" + link),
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
  const sandbox = createContext({
    ...(link && { sessionStorage: window.sessionStorage }),
    window, document, fetch: vi.fn(async () => Response.json({ unfilled: true })), Element: MiniNode, HTMLElement: MiniNode,
    HTMLInputElement: MiniNode, CSS: { escape: String }, Event, CustomEvent, URLSearchParams, URL, Date, Intl, TextEncoder,
    location: new URL("https://example.test/quote"), Node: { TEXT_NODE: 3 }, console, queueMicrotask, crypto: webcrypto,
    navigator: { userAgent: "test", platform: "test", maxTouchPoints: 0, language: "en-US" }, performance: { now: () => 0 },
    addEventListener: events.addEventListener.bind(events), dispatchEvent: events.dispatchEvent.bind(events),
    clearTimeout: vi.fn(), setTimeout: vi.fn(), requestAnimationFrame: () => 0, cancelAnimationFrame: () => {},
    matchMedia: () => ({ matches: false, addEventListener() {} }), getComputedStyle: computed,
    MutationObserver: hiddenObservers(document.root.all()),
    IntersectionObserver: class { observe() {} unobserve() {} disconnect() {} },
    ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
  });
  runInContext(LG_DYN_ENGINE_JS, sandbox);
  const packs = packsFor(config);
  for (const name of new Set([...packs.first, ...packs.later])) runInContext(LG_DYN_PACKS[name]!.js, sandbox);
  document.root.fire("DOMContentLoaded");
  for (let i = 0; i < 5; i++) await tick();
  const target = () => {
    const el = document.querySelector('[data-question-id="part"]') ?? document.querySelector('[data-lg-dyn-id]');
    return el!;
  };
  // Shown = neither the part nor any ancestor below the screen is hidden.
  const shown = () => {
    for (let at: MiniNode | null = target(); at && at.getAttribute("data-lg-index") === null; at = at.parentNode) {
      if (at.hidden) return false;
    }
    return true;
  };
  const choose = async (value: string) => {
    document.querySelector(`[data-lg-choice="${value}"]`)!.click();
    for (let i = 0; i < 5; i++) await tick();
  };
  const continueButton = document.querySelector("[data-lg-continue]")!;
  const finish = async (part: string) => {
    events.dispatchEvent(new CustomEvent(EVENT_VISUAL_FINISHED, { detail: { section: SCREEN, part } }));
    for (let i = 0; i < 5; i++) await tick();
  };
  const host = (part: string) => document.querySelector(`[data-lg-dyn-id="${part}"]`)!;
  return { shown, choose, document, continueButton, finish, host };
}

// A layout container publishes its own config entry only for its rule in a
// dynamic quote (config-dto.ts projectSectionComponents + buildPublicConfig).
const stars = { type: "Rating", question_id: "stars", props: { stars: 5 } } as unknown as LeadgenComponentNode;
const CONTAINERS = ["Stack", "CardPanel", "GridContainer", "Columns", "BackgroundPanel"];
const PARTS = ["Visual", "Rating", "TextBlock", "ImageBlock"];

describe("F1 show-when from the Rules tab hides each part at the start and shows it on a match", () => {
  for (const [name, rule] of [["one condition", single], ["a group", group]] as const) {
    it.each(PARTS)(`%s with ${name}`, async (type) => {
      const page = await openPage([question, part(type, rule)]);
      const atStart = page.shown();
      await page.choose("fr");
      const onOther = page.shown();
      await page.choose("es");
      const onMatch = page.shown();
      expect(JSON.stringify({ type, atStart, onOther, onMatch })).toBe(JSON.stringify({ type, atStart: false, onOther: false, onMatch: true }));
    });
    // A Rating elsewhere on the screen makes this a dynamic quote.
    it.each(CONTAINERS)(`%s with ${name} in a dynamic quote`, async (type) => {
      const page = await openPage([question, stars, part(type, rule)]);
      const atStart = page.shown();
      await page.choose("fr");
      const onOther = page.shown();
      await page.choose("es");
      const onMatch = page.shown();
      expect(JSON.stringify({ type, atStart, onOther, onMatch })).toBe(JSON.stringify({ type, atStart: false, onOther: false, onMatch: true }));
    });
  }
});

// MINOR-9: "Unlock Continue" ignores a Visual that a rule hides.
const unlock = { mode: "visual", after: "unlock" };
const visual = (id: string, conditional?: Rule) =>
  ({ type: "Visual", question_id: id, ...(conditional && { conditional }), props: defaultVisualProps("bars") }) as unknown as LeadgenComponentNode;

describe("F1 MINOR-9 Unlock Continue with a Visual a rule hides (built packs, real engine)", () => {
  it("leaves Continue working when the screen's only Visual is hidden by its rule", async () => {
    const page = await openPage([question, visual("bars", single)], unlock);
    expect(page.shown()).toBe(false);
    expect(page.continueButton.hasAttribute("aria-disabled")).toBe(false);
    expect(page.continueButton.hasAttribute("data-l2-wait")).toBe(false);
  });

  it("locks Continue when the answer shows the Visual and unlocks it when that Visual finishes", async () => {
    const page = await openPage([question, visual("bars", single)], unlock);
    const id = page.document.querySelector("[data-lg-dyn-id]")!.getAttribute("data-lg-dyn-id")!;
    await page.choose("es");
    expect(page.shown()).toBe(true);
    expect(page.continueButton.getAttribute("aria-disabled")).toBe("true");
    await page.finish(id);
    expect(page.continueButton.hasAttribute("aria-disabled")).toBe(false);
    await page.choose("fr");
    await page.choose("es");
    expect(page.continueButton.hasAttribute("aria-disabled")).toBe(false);
  });

  it("does not unlock when only the hidden Visual finishes", async () => {
    const page = await openPage([question, visual("shown_bars"), visual("ruled_bars", single)], unlock);
    const [shownId, ruledId] = page.document.querySelectorAll("[data-lg-dyn-id]").map(el => el.getAttribute("data-lg-dyn-id")!);
    expect(page.host(ruledId!).hidden).toBe(true);
    expect(page.continueButton.getAttribute("aria-disabled")).toBe("true");
    await page.finish(ruledId!);
    expect(page.continueButton.getAttribute("aria-disabled")).toBe("true");
    await page.finish(shownId!);
    expect(page.continueButton.hasAttribute("aria-disabled")).toBe(false);
  });

  it("keeps today's lock for a Visual with no rule", async () => {
    const page = await openPage([question, visual("bars")], unlock);
    expect(page.continueButton.getAttribute("aria-disabled")).toBe("true");
  });
});

// R9: a quote with no dynamic part keeps HEAD's config byte for byte, and does
// not start loading the dynamic engine or packs because a container has a rule.
// HEAD 1bf4753a's config-dto.ts printed this SHA-256 of config.sections for all
// ten quotes below (a layout flattened away, so every type and shape match).
const HEAD_SECTIONS_SHA256 = "445efae23936bba1170e828fbfea491a5f184632fa96352934bcf525c1b5efff";

describe("F1 R9 plain quote with a ruled container", () => {
  for (const [name, rule] of [["one condition", single], ["a group", group]] as const) {
    it.each(CONTAINERS)(`%s with ${name} keeps HEAD's config and the plain engine`, (type) => {
      const config = buildPublicConfig(quoteWith([question, part(type, rule)]), getFunnelDesign());
      const sections = JSON.stringify(config.sections);
      expect(createHash("sha256").update(sections).digest("hex")).toBe(HEAD_SECTIONS_SHA256);
      const unruled = { ...part(type, rule) } as Record<string, unknown>;
      delete unruled.conditional;
      expect(JSON.stringify(config)).toBe(JSON.stringify(buildPublicConfig(quoteWith([question, unruled as LeadgenComponentNode]), getFunnelDesign())));
      expect(usesDynamic(config)).toBe(false);
      expect(packsFor(config)).toEqual({ first: [], later: [] });
    });
  }
});

describe("B013 show-when on a ready-made value or an answer, without any other dynamic setting", () => {
  it.each(["TextBlock", "Stack"])("%s follows the browser's language and the number of answers", async (type) => {
    const language = await openPage([question, part(type, { when: "dyn:l1:ready_language", op: "eq", value: "en-US" })]);
    expect(language.shown()).toBe(true);
    const other = await openPage([question, part(type, { when: "dyn:l1:ready_language", op: "eq", value: "fr" })]);
    expect(other.shown()).toBe(false);
    const count = await openPage([question, part(type, { when: "dyn:l1:ready_questions_answered", op: "gte", value: 1 })]);
    expect(count.shown()).toBe(false);
    await count.choose("fr");
    expect(count.shown()).toBe(true);
    const answer = await openPage([question, part(type, { when: "dyn:l1:answer_country_f", op: "eq", value: "es" })]);
    expect(answer.shown()).toBe(false);
    await answer.choose("es");
    expect(answer.shown()).toBe(true);
  });
});

describe("a rule on a word of the visitor's link, in a funnel that keeps no ad details", () => {
  const rule: Rule = { when: "dyn:l1:ready_ad_latest_source", op: "eq", value: "news" };
  it("shows on the word, hides on another or none, and keeps the word for the visit", async () => {
    const visit = new Map<string, string>();
    const seen = [];
    for (const [link, tab] of [["", undefined], ["?utm_source=other", undefined], ["?utm_source=news", visit], ["?page=2", visit]] as const) {
      seen.push((await openPage([question, part("TextBlock", rule)], undefined, link, tab)).shown());
    }
    expect(seen).toEqual([false, false, true, true]);
  });
  it("adds its script only for such a rule", () => {
    const scripts = (conditional: Rule) => packsFor(buildPublicConfig(quoteWith([question, part("TextBlock", conditional)]), getFunnelDesign())).first;
    expect(scripts(rule)).toContain("l1-link");
    expect(scripts({ when: "dyn:l1:ready_device", op: "eq", value: "mobile" })).not.toContain("l1-link");
  });
});
