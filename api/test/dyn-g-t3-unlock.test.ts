// Walk-fit gap fix G8 (walkfit-gap-plan.md section 3, task T3): on the loading
// screen the bars fill, the CONTINUE stays disabled "until all bars done", then
// "CONTINUE becomes enabled (no auto-advance)" (walkfit/after-email/catalogue.md
// cards 036 and 042). "When a visual finishes" now offers Move on / Unlock Continue.
import { createContext, runInContext, Script } from "node:vm";
import { setImmediate as tick } from "node:timers/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { studioDynClient, studioDynInspectorPanels } from "../src/admin/leadgen/dynamic/studio-slots";
import { SECTION_STUDIO_SCRIPT } from "../src/admin/leadgen/ui-section-studio";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { projectSectionComponents } from "../src/public/leadgen/config-dto";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { defaultVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import * as l4 from "../src/public/leadgen/dynamic/l4";
import * as l6 from "../src/public/leadgen/dynamic/l6";
import { field } from "../src/public/leadgen/dynamic/l4/continue-timing";
import { parseTiming } from "../src/public/leadgen/dynamic/l4/shared/timing-plan";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { EVENT_SLIDES_FINISHED, EVENT_VISUAL_FINISHED } from "../src/public/leadgen/dynamic/shared/actions";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l4, l6]);
});
afterEach(__resetDynamicRegistryForTests);

const unlock = { mode: "visual", after: "unlock" };
const slidesUnlock = { mode: "slides", after: "unlock" };

describe("G8 setting", () => {
  it("parses, validates and publishes Unlock Continue and keeps Move on as today's shape", () => {
    expect(parseTiming(unlock)).toEqual(unlock);
    expect(field.validate(unlock)).toEqual([]);
    expect(field.project(unlock)).toEqual(unlock);
    expect(parseTiming({ mode: "visual" })).toEqual({ mode: "visual" });
  });

  // C-20: "When the slides finish › Turn on Continue" is this same section setting on slides.
  it("parses, validates and publishes Turn on Continue after the slides and keeps slides Move on as today's shape", () => {
    expect(parseTiming(slidesUnlock)).toEqual(slidesUnlock);
    expect(field.validate(slidesUnlock)).toEqual([]);
    expect(field.project(slidesUnlock)).toEqual(slidesUnlock);
    expect(parseTiming({ mode: "slides" })).toEqual({ mode: "slides" });
    expect(field.validate({ mode: "slides" })).toEqual([]);
  });

  it.each([
    ["a typed value", { mode: "visual", after: "later" }],
    ["an explicit move on", { mode: "visual", after: "move" }],
    ["an explicit move on after the slides", { mode: "slides", after: "move" }],
    ["a typed value after the slides", { mode: "slides", after: "later" }],
    ["extra fields on slides", { mode: "slides", after: "unlock", part: "deck" }],
    ["unlock on a timer", { mode: "timer", seconds: 2, after: "unlock" }],
    ["unlock on valid answers", { mode: "valid_answers", after: "unlock" }],
  ])("rejects %s", (_name, value) => {
    expect(parseTiming(value)).toBeNull();
    expect(field.validate(value)).toContainEqual(expect.objectContaining({ path: "mode" }));
  });
});

// The real engine, the pack the server loads for continue_timing, and the
// server-rendered loading screen.
// The loading screen holds a real loading-bars Visual unless a case leaves it out.
const bars = { type: "Visual", question_id: "bars", props: defaultVisualProps("bars") } as unknown as LeadgenComponentNode;

async function openQuote(timing: unknown, withVisual = true, decks = "") {
  const ids = ["loading", "result"];
  const nodes = ids.map((_, i) => i === 0 && withVisual ? [bars] : []);
  const sections = ids.map((id, i) => ({
    section_public_id: id, section_index: i, continue_mode: "button", components: projectSectionComponents(nodes[i]!),
    ...(i === 0 && { continue_timing: timing }),
  }));
  const tuple = { funnel_variant_id: "variant", content_version: 1, section_order_hash: "order" };
  const markup = sections.map((section, i) =>
    `<section data-lg-section data-lg-section-id="${section.section_public_id}" data-lg-index="${i}" ${i ? "hidden" : ""}>
      ${renderSectionComponents(nodes[i]!, defaultFunnelDesign)}${i === 0 ? decks : ""}<button class="lg-btn lg-continue" data-lg-continue>Continue</button></section>`).join("");
  const document = miniDocument(`<head></head><main id="lg-funnel-root">${markup}</main>
    <script id="lg-config" type="application/json">${JSON.stringify({ sections, ...tuple })}</script>`);
  document.readyState = "interactive";
  // Packs mount their stylesheet once; keep that out of the mini DOM.
  const createElement = document.createElement.bind(document);
  Object.assign(document, {
    head: { append: vi.fn() },
    createElement: (tag: string) => tag === "style" ? { id: "", textContent: "" } : createElement(tag),
  });
  for (const el of document.root.all()) Object.assign(el, {
    ownerDocument: document, dataset: {}, type: el.getAttribute("type"), dispatchEvent: (event: Event) => el.fire(event.type),
    matches: (selector: string) => el.closest(selector) === el,
  });
  const plan = ids.map((id, i) => ({ section_public_id: id, page_id: id, slot_id: i + 1, assignment_reason: "fixed" }));
  const storage = new Map<string, string>();
  const events = new EventTarget();
  // l3/client/slides.ts dispatches the slides finish on the deck and it bubbles to window: keep window's
  // listeners so a test can deliver that event with the deck as its target.
  const listeners = new Map<string, ((event: unknown) => void)[]>();
  const listen = events.addEventListener.bind(events);
  const window = Object.assign(events, {
    addEventListener(type: string, fn: (event: unknown) => void, options?: boolean | { once?: boolean }) {
      listeners.set(type, [...listeners.get(type) ?? [], fn]);
      listen(type, fn as never, options);
    },
    __LG_ENGINE__: undefined as { getState(): { section_index: number } } | undefined,
    __LG_ATTEMPT_P__: { vid: tuple.funnel_variant_id, p: Promise.resolve({ funnel_attempt_id: "visit", page_plan: plan, ctx: {} }) },
    sessionStorage: {
      get length() { return storage.size; },
      key: (index: number) => Array.from(storage.keys())[index] ?? null,
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  });
  const fetch = vi.fn(async () => Response.json({ unfilled: true }));
  const sandbox = createContext({
    window, document, fetch, Element: MiniNode, HTMLElement: MiniNode, HTMLInputElement: MiniNode,
    CSS: { escape: String }, Event, CustomEvent, URLSearchParams, location: new URL("https://example.test/quote"),
    navigator: { userAgent: "test", platform: "test", maxTouchPoints: 0 }, performance,
    addEventListener: events.addEventListener.bind(events), dispatchEvent: events.dispatchEvent.bind(events),
    clearTimeout: vi.fn(), setTimeout: vi.fn(),
  });
  runInContext(LG_DYN_ENGINE_JS, sandbox);
  const pack = LG_DYN_PACKS[field.packs[0]!];
  expect(pack).toBeDefined();
  runInContext(pack!.js, sandbox);
  document.root.fire("DOMContentLoaded");
  await tick();
  expect(document.querySelectorAll('[data-lg-index="0"] [data-lg-dyn="Visual"]')).toHaveLength(withVisual ? 1 : 0);
  const continueButton = document.querySelector('[data-lg-index="0"] [data-lg-continue]')!;
  const finish = () => events.dispatchEvent(new CustomEvent(EVENT_VISUAL_FINISHED, { detail: { section: "loading", part: "bars" } }));
  const finishDeck = (id: string) => {
    const deck = document.getElementById(id)!;
    for (const fn of listeners.get(EVENT_SLIDES_FINISHED) ?? []) fn({ type: EVENT_SLIDES_FINISHED, target: deck, detail: { part: id } });
  };
  return { continueButton, finish, finishDeck, document, state: () => window.__LG_ENGINE__!.getState() };
}

describe("G8 Unlock Continue (built pack, real engine)", () => {
  it("keeps Continue disabled until the visual finishes, then waits for the visitor's tap", async () => {
    const quote = await openQuote(unlock);
    expect(quote.continueButton.getAttribute("aria-disabled")).toBe("true");
    quote.continueButton.click();
    await tick();
    expect(quote.state().section_index).toBe(0);
    quote.finish();
    await tick();
    expect(quote.continueButton.hasAttribute("aria-disabled")).toBe(false);
    expect(quote.state().section_index).toBe(0);
    quote.continueButton.click();
    await tick();
    expect(quote.state().section_index).toBe(1);
  });

  it("keeps a lock set by another part (L2 tick box) when the visual finishes", async () => {
    const quote = await openQuote(unlock);
    expect(quote.continueButton.getAttribute("data-l2-wait")).toBe("visual");
    quote.continueButton.setAttribute("data-l2-wait", "visual tick");
    quote.finish();
    expect(quote.continueButton.getAttribute("data-l2-wait")).toBe("tick");
    expect(quote.continueButton.getAttribute("aria-disabled")).toBe("true");
  });

  it("leaves Continue working as today when the screen has no visual to finish", async () => {
    const quote = await openQuote(unlock, false);
    expect(quote.continueButton.hasAttribute("aria-disabled")).toBe(false);
    expect(quote.continueButton.hasAttribute("data-l2-wait")).toBe(false);
    quote.continueButton.click();
    await tick();
    expect(quote.state().section_index).toBe(1);
  });

  it("still moves on by itself for today's When a visual finishes", async () => {
    const quote = await openQuote({ mode: "visual" });
    expect(quote.continueButton.hasAttribute("aria-disabled")).toBe(false);
    quote.finish();
    await tick();
    expect(quote.state().section_index).toBe(1);
  });
});

// C-20: "When the slides finish › Turn on Continue" ({ mode: "slides", after: "unlock" }) greys Continue until every
// shown stepped deck on the screen finishes (decks as l3/client/slides.ts marks them: data-lg-show-as="slides").
const deck = (id: string, inner = "<div data-lg-slide>1</div><div data-lg-slide>2</div>") =>
  `<div id="${id}" data-lg-show-as="slides">${inner}</div>`;

describe("C-20 Turn on Continue when the slides finish (built pack, real engine)", () => {
  it("keeps Continue disabled until the deck finishes, then waits for the visitor's tap", async () => {
    const quote = await openQuote(slidesUnlock, false, deck("deck"));
    expect(quote.continueButton.getAttribute("aria-disabled")).toBe("true");
    quote.continueButton.click();
    await tick();
    expect(quote.state().section_index).toBe(0);
    quote.finishDeck("deck");
    await tick();
    expect(quote.continueButton.hasAttribute("aria-disabled")).toBe(false);
    expect(quote.state().section_index).toBe(0);
    quote.continueButton.click();
    await tick();
    expect(quote.state().section_index).toBe(1);
  });

  it("waits for every shown deck, skips a deck inside a slide that is not showing and keeps other holds", async () => {
    const nested = '<div data-lg-slide>1</div><div data-lg-slide inert>' + deck("inner") + "</div>";
    const quote = await openQuote(slidesUnlock, false, deck("one") + deck("two", nested) + '<div hidden>' + deck("ruled") + "</div>");
    expect(quote.continueButton.getAttribute("data-l2-wait")).toBe("visual");
    quote.continueButton.setAttribute("data-l2-wait", "visual tick");
    quote.finishDeck("one");
    expect(quote.continueButton.getAttribute("data-l2-wait")).toBe("visual tick");
    quote.finishDeck("two");
    expect(quote.continueButton.getAttribute("data-l2-wait")).toBe("tick");
    expect(quote.continueButton.getAttribute("aria-disabled")).toBe("true");
  });

  it("does not wait for a looping Story's inner deck, and leaves Continue as today without a deck", async () => {
    for (const markup of ['<div data-lg-show-as="story-loop">' + deck("loop") + "</div>", ""]) {
      const quote = await openQuote(slidesUnlock, false, markup);
      expect(quote.continueButton.hasAttribute("aria-disabled")).toBe(false);
      quote.continueButton.click();
      await tick();
      expect(quote.state().section_index).toBe(1);
    }
  });

  it("still moves on by itself for today's When the slides finish (Move on)", async () => {
    const quote = await openQuote({ mode: "slides" }, false, deck("deck"));
    expect(quote.continueButton.hasAttribute("aria-disabled")).toBe(false);
    quote.finishDeck("deck");
    await tick();
    expect(quote.state().section_index).toBe(1);
  });
});

// Studio: the sub-choice appears under "When a visual finishes" and is picked.
type Section = { continue_mode?: "button" | "auto_advance"; continue_timing?: unknown };
const legacyWriter = new Script(SECTION_STUDIO_SCRIPT.match(/  function setContinueMode\(mode\) \{[\s\S]*?\n  \}/)![0]
  + "\nsetContinueMode");

function studio(state: Section) {
  // X5: the full editor (?inspector=2) draws this group with its v2 script; the flag-off Studio keeps its bytes.
  const document = miniDocument(`<body><aside id="lg-studio-inspector">${studioDynInspectorPanels(true).content}</aside></body>`);
  const markDirty = vi.fn();
  const writer = legacyWriter.runInNewContext({
    document, state, markDirty, sectionAutoAdvanceEligibility: () => ({ eligible: true }), updateCanvasToolbar: vi.fn(),
  }) as (mode: string) => void;
  const controls = new Script([studioDynClient(true)!.script, "({ populateDynGroups, collectDynGroups })"].join("\n"))
    .runInNewContext({
      document, window: {}, state, setContinueMode: writer, markDirty, cloneJson: structuredClone,
      selectedNode: () => null, currentInspectorTab: "content", populateInspector: () => undefined,
    }) as { populateDynGroups(node: null, tab: string): void; collectDynGroups(node: null): { continue_timing?: unknown } };
  const root = document.querySelector('[data-dyn-group="continue_timing"]')!;
  controls.populateDynGroups(null, "content");
  const pick = (selector: string, value: string) => {
    const radios = root.querySelectorAll(selector);
    for (const radio of radios) radio.checked = radio.value === value;
    radios.find(radio => radio.checked)!.fire("change");
  };
  return {
    root,
    after: () => root.querySelector("[data-l4-visual]")!,
    label: (value: string) => root.querySelector(`[data-l4="visual-after"][value="${value}"]`)!.closest("label")!.textContent.trim(),
    choose: (mode: string) => pick('[data-l4="move-on"]', mode),
    chooseAfter: (value: string) => pick('[data-l4="visual-after"]', value),
    checkedAfter: () => root.querySelectorAll('[data-l4="visual-after"]').filter(radio => radio.checked).map(radio => radio.value),
    collect: () => controls.collectDynGroups(null),
  };
}

describe("studio choice for G8", () => {
  it("shows Move on / Unlock Continue only under When a visual finishes and saves the pick", () => {
    const state: Section = { continue_mode: "button" };
    const ui = studio(state);
    expect(ui.after().hidden).toBe(true);
    expect([ui.label("move"), ui.label("unlock")]).toEqual(["Move on", "Unlock Continue"]);
    ui.choose("visual");
    expect(ui.after().hidden).toBe(false);
    expect(ui.checkedAfter()).toEqual(["move"]);
    expect(state.continue_timing).toEqual({ mode: "visual" });
    ui.chooseAfter("unlock");
    expect(state.continue_timing).toEqual(unlock);
    ui.chooseAfter("move");
    expect(state.continue_timing).toEqual({ mode: "visual" });
    ui.choose("timer");
    expect(ui.after().hidden).toBe(true);
  });

  it("restores a saved Unlock Continue", () => {
    const state: Section = { continue_mode: "button", continue_timing: unlock };
    const ui = studio(state);
    expect(ui.after().hidden).toBe(false);
    expect(ui.checkedAfter()).toEqual(["unlock"]);
    expect(ui.collect().continue_timing).toEqual(unlock);
  });
});

describe("studio choice for C-20", () => {
  it("shows a stored Turn on Continue after the slides as When the slides finish, with a note, and an untouched collect keeps it", () => {
    const state: Section = { continue_mode: "button", continue_timing: { ...slidesUnlock } };
    const ui = studio(state);
    expect(ui.root.querySelectorAll('[data-l4="move-on"]').filter(radio => radio.checked).map(radio => radio.value)).toEqual(["slides"]);
    const note = ui.root.querySelector("[data-l4-move-note]")!;
    expect(note.hidden).toBe(false);
    expect(note.textContent).toContain("Continue turns on when the slides finish");
    expect(ui.collect().continue_timing).toEqual(slidesUnlock);
    ui.choose("tap");
    expect(state.continue_timing).toBeUndefined();
    ui.choose("slides");
    expect(state.continue_timing).toEqual({ mode: "slides" });
    expect(note.hidden).toBe(true);
  });
});
