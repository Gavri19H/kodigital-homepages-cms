import { createRequire } from "node:module";
import { createContext, Script } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LEADGEN_PREHYDRATE_JS } from "../src/public/leadgen/serve";
import { LEADGEN_RUNTIME_JS } from "../src/public/leadgen/runtime/engine-bundle.generated";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

// Verbatim fixture from dcf49d59, api/src/public/leadgen/serve.ts. Keep this
// independent of the current renderer and available in shallow checkouts.
const productionSnippet =
  '(function(d,b){try{if(!CSS.supports("(-webkit-touch-callout:none) or (font:-apple-system-body)")&&requestAnimationFrame)l(function(x,e){' +
  'var a=x.dataset;if(a.lgContinue==null)return;' +
  // focusSection uses the first input. A textarea's native type is "textarea".
  'var n=x.closest("section[data-lg-section]"),f=n&&(n=n.nextElementSibling)&&n.tagName=="SECTION"&&n.querySelector("[data-lg-input]");' +
  'if(f&&/^(text(area)?|email|tel|number|search|url|password)$/.test(f.type))return;' +
  'e.stopImmediatePropagation();if(b)return;b=1;' +
  'var v=a.loading,p=v!="true";if(p)a.loading="true";' +
  'requestAnimationFrame(function(){setTimeout(function(){b=0;' +
  'if(p){if(v==null)delete a.loading;else a.loading=v}x.click()},0)})},1)}catch(_){}' +
  // A missing or throwing feature probe leaves the pre-hydration queue active.
  'var q=window.__LG_PREHYDRATE_QUEUE__=[];l(function(x){var r=d.getElementById("lg-funnel-root");' +
  'if(!r||r.getAttribute("data-lg-ready")!="1")q.push({el:x,t:Date.now()})});' +
  // Both listeners capture clicks on the same controls. Only the first requires a trusted event.
  'function l(f,t){d.addEventListener("click",function(e){var x=e.target;' +
  'if((!t||e.isTrusted)&&x&&typeof x.closest=="function"&&(x=x.closest("[data-lg-choice]:not(option),[data-lg-continue]")))f(x,e)},true)}})(document);';

const engine = new Script(LEADGEN_RUNTIME_JS);
const snippets = { production: new Script(productionSnippet), current: new Script(LEADGEN_PREHYDRATE_JS) };
const url = "https://matrix.test/lg/quote";
const zip = { question_id: "zip", type: "ZIPInputQuestion", internal_field: "zip", required: true, props: {} };
const sections = [[zip], []].map((components, index) => ({
  components, section_index: index, section_public_id: "sec" + index, continue_mode: "button",
  section_mapping_version: 1, answer_mapping_version: "1", address_validation_enabled: false,
}));
const config = {
  quote_id: "quote", funnel_id: "funnel", funnel_variant_id: "variant", content_version: 1,
  section_order_hash: "order", sections,
};
const markup = `<body><main id="lg-funnel-root">
  <section data-lg-section data-lg-index="0" data-lg-section-id="sec0">
    <div data-lg-question="zip" data-lg-field="zip"><input id="zip" type="text" data-lg-input>
      <span data-lg-error-for="zip" hidden></span></div><button id="next" data-lg-continue>Next</button>
  </section><section data-lg-section data-lg-index="1" data-lg-section-id="sec1" hidden></section>
  </main><script type="application/json" id="lg-config">${JSON.stringify(config)}</script></body>`;

type Pointer = "touch" | "mouse" | "unknown" | "keyboard";
type Scenario = { pointer: Pointer; gap: number; hold: number; apple?: boolean };
type TrackingEvent = Record<string, unknown> & { event_type: string };
type EngineWindow = {
  __LG_ENGINE__?: { getAnswers(): Record<string, unknown>; getState(): { section_index: number } };
};

// The API's dependency tree omits JSDOM. Node can resolve an existing installation
// via NODE_PATH. The same cases also run in a standalone checkout using mini-dom.
const require = createRequire(import.meta.url);
let jsdomPath: string | undefined;
try { jsdomPath = require.resolve("jsdom"); } catch (error) {
  if ((error as NodeJS.ErrnoException).code !== "MODULE_NOT_FOUND") throw error;
}

function jsdomPage(path: string) {
  const { JSDOM } = require(path);
  const win = new JSDOM(markup, { url }).window;
  const { document } = win;
  const field = document.getElementById("zip");
  const next = document.getElementById("next");
  const { implForWrapper } = createRequire(path)("./jsdom/living/generated/utils.js");
  function buttonEvent(type: string, pointer: Pointer) {
    const init = { bubbles: true, cancelable: true, key: "Enter" };
    const EventClass = type.startsWith("touch") ? win.Event : type === "keydown" ? win.KeyboardEvent : win.MouseEvent;
    const event = new EventClass(type, init);
    if (pointer === "mouse" || pointer === "touch") {
      Object.defineProperty(event, "sourceCapabilities", { value: { firesTouchEvents: pointer === "touch" } });
    }
    // Public dispatchEvent resets isTrusted. Use JSDOM's native-event dispatch
    // for the visitor action. The snippet's own HTMLElement.click() stays untrusted.
    const impl = implForWrapper(event);
    impl.isTrusted = true;
    implForWrapper(next)._dispatch(impl);
    return Boolean(event.defaultPrevented);
  }
  return {
    window: win as EngineWindow, document, field, next, buttonEvent,
    constructors: { Element: win.Element, HTMLElement: win.HTMLElement, HTMLInputElement: win.HTMLInputElement },
    fieldEvent: (type: string) => field.dispatchEvent(new win.Event(type, { bubbles: true })),
    close: () => win.close(),
  };
}

function miniPage() {
  const doc = miniDocument(markup);
  const document = Object.assign(doc, { activeElement: doc.body!, referrer: "", cookie: "" });
  const capture = new EventTarget();
  Object.assign(document, { addEventListener: capture.addEventListener.bind(capture) });
  const field = doc.getElementById("zip")!;
  const next = Object.assign(doc.getElementById("next")!, { dataset: { lgContinue: "", loading: undefined } });
  const root = doc.getElementById("lg-funnel-root")!;
  Object.assign(root, { contains: (n: MiniNode) => root.all().includes(n) });
  const [first, second] = root.querySelectorAll("section");
  Object.assign(first!, { nextElementSibling: second });
  function focus(node: MiniNode) {
    if (document.activeElement === node) return;
    const previous = document.activeElement;
    document.activeElement = node;
    previous.fire("blur");
  }
  for (const node of [field, next]) Object.assign(node, { focus: () => focus(node), blur: () => focus(doc.body!) });
  function dispatch(node: MiniNode, type: string, trusted: boolean, pointer?: Pointer) {
    const event = new Event(type, { cancelable: true });
    Object.defineProperties(event, { target: { value: node }, isTrusted: { value: trusted } });
    if (pointer === "mouse" || pointer === "touch") {
      Object.defineProperty(event, "sourceCapabilities", { value: { firesTouchEvents: pointer === "touch" } });
    }
    // A stopped document capture must never reach the engine's delegated listener.
    const bubble = () => node.fire(type, type === "keydown" ? { key: "Enter" } : {});
    capture.addEventListener(type, bubble);
    capture.dispatchEvent(event);
    capture.removeEventListener(type, bubble);
    return event.defaultPrevented;
  }
  Object.assign(next, { click: () => dispatch(next, "click", false) });
  return {
    window: {} as EngineWindow, document, field, next,
    constructors: { Element: MiniNode, HTMLElement: MiniNode, HTMLInputElement: MiniNode },
    buttonEvent: (type: string, pointer: Pointer) => dispatch(next, type, true, pointer),
    fieldEvent: (type: string) => dispatch(field, type, true),
    close: () => {},
  };
}

async function run(snippet: Script, { pointer, gap, hold, apple = false }: Scenario) {
  const page = jsdomPath ? jsdomPage(jsdomPath) : miniPage();
  const { field, next, document } = page;
  function focused() {
    if (document.activeElement === field) return "field";
    return document.activeElement === next ? "next" : "other";
  }
  const tracking: TrackingEvent[] = [];
  const eventTypes = () => tracking.map(event => event.event_type);
  document.cookie = "ko_sid=session";
  const context = createContext({
    window: page.window, document, ...page.constructors, location: new URL(url), navigator: { language: "en" },
    CSS: { supports: () => apple }, crypto, Date, performance, setTimeout, clearTimeout,
    requestAnimationFrame: (fn: () => void) => setTimeout(fn, 16),
    // Each run mints its own IDs and enqueue times. Compare every other field in order.
    __lgOnEvent: ({ event_id, page_view_id, timestamp, ...event }: TrackingEvent) => tracking.push(event),
    fetch: async (path: string) => {
      if (path.startsWith("/lg/attempt?")) return Response.json({
        funnel_attempt_id: "attempt", signed_config_token: "signed", session_id: "session",
        page_plan: sections.map(({ section_public_id }, i) => ({
          page_id: "page" + i, section_public_id, slot_id: i + 1, assignment_reason: "fixed",
        })),
      });
      if (path === "/lg/track") return new Response(null, { status: 204 });
      throw new Error("Unexpected runtime request " + path);
    },
  });
  const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms);
  try {
    snippet.runInContext(context);
    engine.runInContext(context);
    await tick(0);
    expect(eventTypes()).toEqual(["quote_view", "section_view"]);
    let prevented = false;
    if (pointer === "keyboard") {
      next.focus();
      expect(page.buttonEvent("keydown", pointer)).toBe(false);
    } else {
      field.focus();
      // gap is measured at mousedown. Touch starts hold ms before its mousedown,
      // so the final input can arrive before the press or while the finger is down.
      if (pointer === "touch") {
        setTimeout(() => page.buttonEvent("touchstart", pointer), Math.max(0, gap - hold));
        await tick(Math.max(0, hold - gap));
      }
      field.value = "90210";
      // Programmatic typing in a DOM test needs the browser's change-on-commit
      // default. Either a native focus move or the snippet's blur commits it once.
      const commit = () => {
        field.removeEventListener("blur", commit);
        page.fieldEvent("change");
      };
      field.addEventListener("blur", commit);
      page.fieldEvent("input");
      await tick(gap);
      if (pointer === "touch") page.buttonEvent("touchend", pointer);
      prevented = page.buttonEvent("mousedown", pointer);
      if (!prevented) next.focus(); // Default action of the native press.
    }
    const focusAtDown = focused();
    if (pointer === "mouse" || pointer === "unknown") {
      await tick(hold);
      page.buttonEvent("mouseup", pointer);
    }
    page.buttonEvent("click", pointer); // Keyboard activation also produces a trusted click.
    const immediate = eventTypes().includes("continue_click");
    await tick(16); // rAF has run. Its nested zero-delay replay runs on the next tick.
    const focusAtPaint = focused();
    const spinner = next.dataset.loading === "true";
    await tick(1250); // replay, the full change debounce, and the beacon flush
    const api = page.window.__LG_ENGINE__!;
    return { events: eventTypes(), tracking, prevented, immediate, focusAtDown, focusAtPaint, spinner,
      answers: api.getAnswers(), section: api.getState().section_index, nextFocused: document.activeElement === next };
  } finally {
    page.close();
    vi.clearAllTimers();
  }
}

const cases: Scenario[] = [];
const lateTouchReleases: Scenario[] = [];
for (const pointer of ["touch", "mouse"] as const) {
  for (let gap = 0; gap <= 1000; gap += 50) {
    for (const hold of [0, 100, 500]) {
      cases.push({ pointer, gap, hold });
      // Also cover every physical press 0..1000 ms after typing. Most release
      // times are already in the matrix, except the ends of these longer holds.
      if (pointer === "touch" && gap + hold > 1000) lateTouchReleases.push({ pointer, gap: gap + hold, hold });
    }
  }
}

describe(`Continue tracking against dcf49d59 (${jsdomPath ? "JSDOM" : "mini-dom"})`, () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  async function comparePointer(scenario: Scenario) {
    const live = await run(snippets.production, scenario);
    const current = await run(snippets.current, scenario);
    const keepsField = scenario.pointer === "touch" && scenario.gap >= 450;
    expect(live.events).toContain("answer_change");
    expect(live).toMatchObject({ prevented: false, immediate: false, focusAtPaint: "next", spinner: true,
      answers: { zip: "90210" }, section: 1 });
    expect(current.tracking).toEqual(live.tracking);
    expect(current).toMatchObject({ prevented: keepsField, immediate: false,
      focusAtDown: keepsField ? "field" : "next", focusAtPaint: keepsField ? "field" : "next",
      spinner: true, answers: live.answers, section: live.section });
    if (scenario.pointer === "mouse" && scenario.gap === 500 && scenario.hold === 500) {
      expect(live.events).toEqual(["quote_view", "section_view", "answer_change", "answer_change",
        "continue_click", "section_continue", "section_view"]);
    }
  }
  it.each(cases)("$pointer mousedown $gap ms after typing, held $hold ms", comparePointer);
  it.each(lateTouchReleases)("touch released $gap ms after typing following a $hold ms hold", comparePointer);

  it("keeps Apple touch activation synchronous with the production event order", async () => {
    const scenario: Scenario = { pointer: "touch", gap: 500, hold: 100, apple: true };
    const live = await run(snippets.production, scenario);
    expect(live).toMatchObject({ prevented: false, immediate: true, spinner: false, section: 1 });
    expect(await run(snippets.current, scenario)).toEqual(live);
  });

  it("keeps native mousedown focus when sourceCapabilities is absent", async () => {
    const scenario: Scenario = { pointer: "unknown", gap: 500, hold: 500 };
    const live = await run(snippets.production, scenario);
    expect(live).toMatchObject({ prevented: false, focusAtDown: "next", spinner: true, section: 1 });
    expect(await run(snippets.current, scenario)).toEqual(live);
  });

  it("keeps Enter focus on Next when validation blocks its replay", async () => {
    const scenario: Scenario = { pointer: "keyboard", gap: 0, hold: 0 };
    const live = await run(snippets.production, scenario);
    expect(live).toMatchObject({ immediate: false, focusAtPaint: "next", nextFocused: true, section: 0,
      events: ["quote_view", "section_view", "continue_click", "validation_error"] });
    expect(await run(snippets.current, scenario)).toEqual(live);
  });
});
