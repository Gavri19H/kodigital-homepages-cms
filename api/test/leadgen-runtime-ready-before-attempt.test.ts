import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import type { LgComponentConfig, LgPublicConfig, LgSectionConfig } from "../src/public/leadgen/runtime/state";
import { LEADGEN_PREHYDRATE_JS as tapStub } from "../src/public/leadgen/serve";
import { miniDocument, MiniNode, parseHtml } from "./helpers/mini-dom";
import { computedStyle, parseDom, rulesFor, specIfMatches } from "./helpers/leadgen-visible-paint";

// Like the vehicle runtime suite, load the browser entry without importing DOM
// types into the Worker TypeScript project. Boot through the real inline config.
const engineModule = "../src/public/leadgen/runtime/engine";
let boot: () => Promise<void>;
beforeAll(async () => { ({ bootLeadgenRuntime: boot } = await import(/* @vite-ignore */ engineModule)); });
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const landing = new URL("https://site.test/lg/quote?utm_source=a%20b&sub1=c");
const vid = "lgn_entry";
const requestUrl = "/lg/attempt?vid=" + vid + "&u=" + encodeURIComponent(landing.href);
const getOptions = { method: "GET", headers: { accept: "application/json" }, credentials: "same-origin", cache: "no-store" } as const;
const identity = { funnel_attempt_id: "att_minted", signed_config_token: "v2.signed", session_id: "server-sid" };
const tuple = { funnel_variant_id: vid, content_version: 1, section_order_hash: "order" };
const notice = "We're having trouble loading the next step. Please check your connection and try again.";
const zip: LgComponentConfig = { question_id: "zip", type: "ZIPInputQuestion", internal_field: "zip", required: true, props: {} };

function section(index: number, components: LgComponentConfig[] = []): LgSectionConfig {
  return {
    section_index: index, section_public_id: "sec" + index, headline: "Step " + index, continue_mode: "button",
    section_mapping_version: 1, answer_mapping_version: "1", address_validation_enabled: false, components,
  };
}

function winner(sectionIndex: number, page = sectionIndex) {
  return { page_id: "page" + page, section_public_id: "sec" + sectionIndex, slot_id: sectionIndex + 1, assignment_reason: "fixed" };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((fulfill) => { resolve = fulfill; });
  return { promise, resolve };
}

type EventRow = Record<string, unknown>;
interface EngineWindow {
  __LG_ATTEMPT_P__?: { vid: string; p: Promise<unknown> };
  __LG_PREHYDRATE_QUEUE__?: { el: MiniNode }[];
  __LG_ENGINE__?: {
    getState(): { section_index: number; back_stack: number[]; funnel_attempt_id: string };
    getAnswers(): Record<string, unknown>;
  };
}

function setup(sections = [section(0, [zip]), section(1)], vehicle?: LgPublicConfig["vehicle"]) {
  const config: LgPublicConfig = {
    ...tuple, sections, vehicle, quote_id: "lgq_quote", funnel_id: "lgf_funnel", funnel_name: "Quote",
    funnel_design_id: "default", design_tokens: {}, ga4_measurement_id: null, funnel_ab_test_id: "split",
    funnel_ab_test_revision: 2, traffic_allocation_bp: 5000, variant_label: "A", assignment_reason: "ab_hash",
  };
  const markup = sections.map((s, i) => {
    const fields = s.components.map((c) => {
      const control = c.type === "TwoButtonYesNo" ? '<button data-lg-choice="yes">Yes</button>' : '<input data-lg-input>';
      return `<div data-lg-question="${c.question_id}" data-lg-field="${c.internal_field}">${control}
        <span data-lg-error-for="${c.internal_field}" hidden></span></div>`;
    }).join("");
    return `<section data-lg-section data-lg-index="${i}" data-lg-section-id="${s.section_public_id}" ${i ? "hidden" : ""}>
      ${fields}<button data-lg-continue>Continue</button></section>`;
  }).join("");
  const doc = miniDocument(`<main id="lg-funnel-root">${markup}
    <div data-lg-node="cta" data-lg-cta-condition hidden></div></main>
    <script id="lg-config" type="application/json">${JSON.stringify(config)}</script>`);
  const root = doc.getElementById("lg-funnel-root")!;
  for (const node of doc.root.all()) Object.assign(node, { ownerDocument: doc });
  Object.assign(root, { contains: (node: MiniNode) => node === root || root.all().includes(node) });
  const storage = new Map<string, string>();
  const win: EngineWindow & { sessionStorage: unknown } = { sessionStorage: {
    get length() { return storage.size; },
    key: (i: number) => [...storage.keys()][i] ?? null,
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  } };
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", Object.assign(doc, { cookie: "ko_sid=client-sid", referrer: "" }));
  vi.stubGlobal("location", landing);
  vi.stubGlobal("navigator", { language: "en" });
  for (const name of ["HTMLElement", "HTMLInputElement", "Element"]) vi.stubGlobal(name, MiniNode);

  const attempt = deferred<Response>();
  const checkpoint = deferred<Response>();
  const checkpoints: EventRow[] = [];
  const auctions: EventRow[] = [];
  const events: EventRow[] = [];
  const fetchMock = vi.fn(async (url: string, options?: RequestInit): Promise<Response> => {
    if (url.startsWith("/lg/attempt?")) return attempt.promise;
    const body = JSON.parse(String(options?.body)) as EventRow;
    if (url === "/lg/ck") { checkpoints.push(body); return checkpoint.promise; }
    if (url === "/lg/auction") { auctions.push(body); return Response.json({ unfilled: true }); }
    if (url !== "/lg/track") throw new Error("Unexpected request " + url);
    events.push(...body["events"] as EventRow[]);
    return new Response(null, { status: 204 });
  });
  vi.stubGlobal("fetch", fetchMock);
  function type(value: string, field = "zip") {
    const input = root.querySelector(`[data-lg-question="${field}"] [data-lg-input]`)!;
    input.value = value;
    input.fire("input");
    return input;
  }
  return {
    win, root, attempt, checkpoint, storage, checkpoints, auctions, events, fetchMock, type,
    api: () => win.__LG_ENGINE__!,
    next: (index = 0) => root.querySelector(`[data-lg-index="${index}"] [data-lg-continue]`)!.click(),
    gets: () => fetchMock.mock.calls.filter(([url]) => url.startsWith("/lg/attempt?")),
  };
}

// Use the fixture for the card markup and stylesheet in the paint test.
const pinnedPage = parseHtml(readFileSync(new URL("./fixtures/leadgen-legacy-pin/legacy-shell.html", import.meta.url), "utf8"));

function installTapStub(h: ReturnType<typeof setup>, onFrameRequest?: () => void) {
  const document = Object.assign(new EventTarget(), {
    querySelector: (selector: string) => h.root.parentNode!.querySelector(selector),
    activeElement: { blur() {} }, // The body has focus until a control is focused.
  });
  const frames: (() => void)[] = [];
  const timers: (() => void)[] = [];
  const CSS = { supports: () => false };
  const requestAnimationFrame = (fn: () => void) => {
    onFrameRequest?.();
    return frames.push(fn);
  };
  runInNewContext(tapStub, {
    document, window: Object.assign(h.win, { CSS, requestAnimationFrame }), CSS, requestAnimationFrame, performance, Date,
    setTimeout(fn: () => void, delay: number) { expect(delay).toBe(0); timers.push(fn); },
  });

  // Node delivers the actual document capture listeners in order. Any click
  // that gets through then bubbles from its element to the engine's root.
  const delivered: boolean[] = [];
  document.addEventListener("click", e => {
    const click = { target: e.target as unknown as MiniNode, isTrusted: e.isTrusted };
    delivered.push(click.isTrusted);
    click.target.fire("click", click);
  });
  function dispatch(type: "click" | "mousedown" | "input", target: MiniNode, isTrusted: boolean, pointer?: "touch" | "mouse") {
    const event = new Event(type, { cancelable: true });
    Object.defineProperties(event, { target: { value: target }, isTrusted: { value: isTrusted } });
    if (pointer) Object.defineProperty(event, "sourceCapabilities", { value: { firesTouchEvents: pointer === "touch" } });
    document.dispatchEvent(event);
    return event;
  }
  const elements = h.root.all();
  const nodes = parseDom(h.root.innerHTML);
  const dataAttribute = (key: string) => "data-" + key.replace(/[A-Z]/g, letter => "-" + letter.toLowerCase());
  for (const node of nodes) {
    const el = elements[node.index]!;
    if (node.prev !== null) Object.assign(elements[node.prev]!, { nextElementSibling: el });
    Object.assign(el, {
      // Reflect dataset writes into the attributes used by the real stylesheet.
      dataset: new Proxy({}, {
        get: (_, key: string) => el.getAttribute(dataAttribute(key)) ?? undefined,
        set: (_, key: string, value: string) => { el.setAttribute(dataAttribute(key), value); return true; },
        deleteProperty: (_, key: string) => { el.removeAttribute(dataAttribute(key)); return true; },
      }),
      type: el.getAttribute("type") ?? (node.tag === "input" ? "text" : node.tag),
      click: () => dispatch("click", el, false),
      closest(selector: string) {
        if (!selector.includes(":not(")) return MiniNode.prototype.closest.call(el, selector);
        // The paint harness supports :not(option) on real parsed markup.
        const match = [node.index, ...node.ancestors].find(i =>
          selector.split(",").some(part => specIfMatches(part, nodes[i]!, nodes) !== null));
        return match === undefined ? null : elements[match];
      },
    });
  }
  return {
    tap: (el: MiniNode) => dispatch("click", el, true),
    mousedown: (el: MiniNode, pointer?: "touch" | "mouse", trusted = true) => dispatch("mousedown", el, trusted, pointer),
    input(el: MiniNode) {
      dispatch("input", el, true);
      el.fire("input"); // Bubble to the engine after document capture.
    },
    document, frames, timers, delivered,
  };
}

function returningVisit(savedQuestion = zip) {
  const other = { ...zip, type: "FreeTextQuestion", question_id: "other", internal_field: "other" };
  const h = setup([section(0, [other]), section(1, [savedQuestion])]);
  const saved = { answer_source: "user_selected", answered_at: 1 };
  const snapshot = {
    v: 1, tuple, section_index: 1, back_stack: [0], saved_at: 1,
    answers: {
      zip: { ...saved, question_id: "zip", section_public_id: "sec1", value: "10001" },
      other: { ...saved, question_id: "other", section_public_id: "sec0", value: "keep" },
    },
  };
  h.storage.set("lg:old", JSON.stringify(snapshot));
  h.storage.set("lg:stale", JSON.stringify({ ...snapshot, tuple: { ...tuple, content_version: 2 } }));
  return h;
}

describe("quote input while /lg/attempt is in flight", () => {
  const choice: LgComponentConfig = { type: "TwoButtonYesNo", question_id: "own", internal_field: "own", props: {} };

  it("shows the Continue spinner in the tap frame and leaves the served card style alone", () => {
    const h = setup([section(0), section(1)]);
    const source = pinnedPage.querySelector("#lg-funnel-root")!;
    h.root.setAttribute("data-funnel-design", source.getAttribute("data-funnel-design")!);
    const step = h.root.querySelector("section")!;
    step.innerHTML = source.querySelector(".lg-card")!.closest("section")!.innerHTML;
    const shell = installTapStub(h);
    const rules = rulesFor(pinnedPage.querySelector("head style")!.textContent, "mobile");
    function style(className: string, property: string) {
      const nodes = parseDom(h.root.parentNode!.innerHTML);
      const target = nodes.find(node => node.classes.has(className))!;
      return computedStyle(rules, target, nodes).get(property);
    }

    const border = style("lg-card", "border-color");
    expect(border?.value).toBeDefined();
    const card = step.querySelector(".lg-card")!;
    shell.tap(card);
    expect(shell.delivered).toEqual([true]);
    expect(shell.frames).toHaveLength(0);
    expect(style("lg-card", "border-color")).toEqual(border);

    expect(style("lg-btn-spinner", "display")?.value).toBe("none");
    expect(style("lg-btn-label", "visibility")?.value).not.toBe("hidden");
    const next = step.querySelector("[data-lg-continue]")!;
    shell.tap(next);
    // A pending Continue replay must also let a second trusted answer through.
    shell.tap(card);
    expect(shell.delivered).toEqual([true, true]);
    expect(shell.frames).toHaveLength(1);
    shell.frames.shift()!();
    expect(style("lg-card", "border-color")).toEqual(border);
    expect(style("lg-btn-spinner", "display")?.value).toBe("inline-block");
    expect(style("lg-btn-label", "visibility")?.value).toBe("hidden");
    shell.timers.shift()!();
    expect(style("lg-btn-spinner", "display")?.value).toBe("none");
    expect(style("lg-btn-label", "visibility")?.value).not.toBe("hidden");
    expect(h.win.__LG_PREHYDRATE_QUEUE__?.map(item => item.el)).toEqual([card, card, next]);
  });

  it("prevents only a trusted touch mousedown on a Continue that will be deferred", () => {
    const h = setup([section(0), section(1)]);
    const step = h.root.querySelector("section")!;
    step.innerHTML = '<button data-lg-continue><span>Next</span></button>' +
      '<button class="lg-card" data-lg-choice="yes"><span>Yes</span></button>' +
      '<select data-lg-input><option data-lg-choice="one">One</option></select>' +
      '<a class="lg-banner"><span>View offer</span></a>';
    const shell = installTapStub(h);
    const next = step.querySelector("[data-lg-continue]")!;
    const nextLabel = next.querySelector("span")!;
    expect(shell.mousedown(nextLabel, "touch").defaultPrevented).toBe(true);
    expect(shell.mousedown(nextLabel, "touch", false).defaultPrevented).toBe(false);
    expect(shell.mousedown(nextLabel, "mouse").defaultPrevented).toBe(false);
    expect(shell.mousedown(nextLabel).defaultPrevented).toBe(false); // No sourceCapabilities.
    for (const selector of [".lg-card", "select", "option", "a.lg-banner"]) {
      const control = step.querySelector(selector)!;
      expect(shell.mousedown(control.querySelector("span") ?? control, "touch").defaultPrevented, selector).toBe(false);
    }
    expect(next.hasAttribute("data-loading")).toBe(false);
    expect(h.win.__LG_PREHYDRATE_QUEUE__).toEqual([]);
    expect(shell.frames).toHaveLength(0);
  });

  it.each([[300, false], [449, false], [450, true], [500, true]] as const)(
    "touch Continue mousedown %i ms after the last input has defaultPrevented=%s", (delay, prevented) => {
      const h = setup();
      const shell = installTapStub(h);
      const field = h.root.querySelector("[data-lg-input]")!;
      const next = h.root.querySelector("[data-lg-continue]")!;
      shell.input(field);
      vi.advanceTimersByTime(500);
      shell.input(field);
      vi.advanceTimersByTime(delay);
      expect(shell.mousedown(next, "touch").defaultPrevented).toBe(prevented);
    },
  );

  it("sends one answer_change after Continue when a mouse press spans the 400 ms debounce", async () => {
    const h = setup();
    const shell = installTapStub(h);
    h.attempt.resolve(Response.json({ ...identity, page_plan: [winner(0), winner(1)] }));
    await boot();
    const body = shell.document.activeElement;
    const field = h.root.querySelector("[data-lg-input]")!;
    const next = Object.assign(h.root.querySelector("[data-lg-continue]")!, {
      blur() { shell.document.activeElement = body; },
    });
    shell.document.activeElement = Object.assign(field, { blur() {
      field.fire("change");
      shell.document.activeElement = body;
    } });
    field.value = "90210";
    shell.input(field);
    await vi.advanceTimersByTimeAsync(300);
    if (!shell.mousedown(next, "mouse").defaultPrevented) {
      // The browser commits the edit as the default mousedown focuses Next.
      shell.document.activeElement.blur();
      shell.document.activeElement = next;
    }
    await vi.advanceTimersByTimeAsync(150);
    shell.tap(next);
    shell.frames.shift()!();
    expect(next.getAttribute("data-loading")).toBe("true");
    expect(shell.delivered).toEqual([]);
    shell.timers.shift()!();
    await vi.advanceTimersByTimeAsync(1200); // 400 ms debounce plus the 800 ms beacon flush.
    expect(h.events.map(e => e.event_type)).toEqual([
      "quote_view", "section_view", "continue_click", "section_continue", "section_view", "answer_change",
    ]);
    expect(h.api().getAnswers()).toEqual({ zip: "90210" });
  });

  it("keeps keyboard focus on Next after a replay blocked by validation", async () => {
    const h = setup();
    const shell = installTapStub(h);
    h.attempt.resolve(Response.json({ ...identity, page_plan: [winner(0), winner(1)] }));
    await boot();
    const body = shell.document.activeElement;
    const blur = vi.fn(() => { shell.document.activeElement = body; });
    const next = Object.assign(h.root.querySelector("[data-lg-continue]")!, { blur });
    shell.document.activeElement = next;
    shell.tap(next); // Enter and Space activate a focused button without a mousedown.
    shell.frames.shift()!();
    shell.timers.shift()!();
    expect(shell.delivered).toEqual([false]);
    expect(h.api().getState().section_index).toBe(0);
    expect(h.root.querySelector('[data-lg-error-for="zip"]')!.textContent).not.toBe("");
    expect(blur).not.toHaveBeenCalled();
    expect(shell.document.activeElement).toBe(next);
  });

  it("keeps the ZIP field focused through the spinner frame and commits it before replaying Continue once", async () => {
    const h = setup();
    const shell = installTapStub(h);
    h.attempt.resolve(Response.json({ ...identity, page_plan: [winner(0), winner(1)] }));
    await boot();
    const input = h.root.querySelector("[data-lg-input]")!;
    const next = h.root.querySelector("[data-lg-continue]")!;
    const body = shell.document.activeElement;
    const order: string[] = [];
    input.value = "90210";
    shell.document.activeElement = Object.assign(input, { blur() {
      expect(next.hasAttribute("data-loading")).toBe(false);
      // Model the browser committing a pending ZIP edit as focus leaves the field.
      shell.document.activeElement = body;
      input.fire("change");
      input.fire("blur");
    } });
    input.addEventListener("change", () => order.push("change"));
    input.addEventListener("blur", () => order.push("blur"));
    next.addEventListener("click", () => order.push("click"));

    shell.input(input);
    vi.advanceTimersByTime(500);
    expect(shell.mousedown(next, "touch").defaultPrevented).toBe(true);
    shell.tap(next);
    shell.frames.shift()!();
    expect(shell.document.activeElement).toBe(input);
    expect(next.getAttribute("data-loading")).toBe("true");
    expect(order).toEqual([]);
    shell.timers.shift()!();
    expect(order).toEqual(["change", "blur", "click"]);
    expect(shell.delivered).toEqual([false]);
    expect(h.api().getAnswers()).toEqual({ zip: "90210" });
    expect(h.api().getState()).toMatchObject({ section_index: 1, back_stack: [0] });
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.events.filter(e => e.event_type === "section_continue")).toHaveLength(1);
  });

  it.each([
    ["lg-btn lg-continue", null, false], ["lg-btn lg-continue", "false", true], ["lg-btn lg-continue", "", false],
    ["lg-btn lg-continue", "pending", false], ["lg-btn lg-continue", "true", false],
    ["lg-card", "pending", false], ["lg-card", null, true],
    ["lg-btn lg-btn-answer", null, false], ["lg-btn lg-btn-answer", "true", true],
  ] as const)("preserves %s state on delivery and defers only trusted Continue taps (loading %j, selected %s)", (baseClass, loading, selected) => {
    const h = setup([section(0, [choice]), section(1)]);
    const isContinue = baseClass === "lg-btn lg-continue";
    const button = h.root.querySelector(isContinue ? "[data-lg-continue]" : "[data-lg-choice]")!;
    button.className = baseClass + (selected ? " lg-selected" : "");
    if (loading !== null) button.setAttribute("data-loading", loading);
    const feedback = () => ({ loading: button.getAttribute("data-loading"), classes: button.className });
    const initial = feedback();
    const atFrameRequest = vi.fn(feedback);
    const shell = installTapStub(h, atFrameRequest);
    const classes = button.classList;
    vi.spyOn(button, "classList", "get").mockReturnValue(classes);
    const addClass = vi.spyOn(classes, "add");
    const removeClass = vi.spyOn(classes, "remove");
    const setAttribute = vi.spyOn(button, "setAttribute");
    const removeAttribute = vi.spyOn(button, "removeAttribute");

    button.click();
    expect(shell.delivered).toEqual([false]);
    expect(atFrameRequest).not.toHaveBeenCalled();
    expect(setAttribute).not.toHaveBeenCalled();
    expect(removeAttribute).not.toHaveBeenCalled();
    expect(addClass).not.toHaveBeenCalled();
    expect(removeClass).not.toHaveBeenCalled();

    const click = button.click.bind(button);
    const atReplay = vi.fn(feedback);
    vi.spyOn(button, "click").mockImplementation(() => {
      atReplay();
      return click();
    });
    shell.tap(button);
    if (isContinue) {
      const spinner = { ...initial, loading: "true" };
      expect(atFrameRequest).toHaveReturnedWith(spinner);
      shell.frames.shift()!();
      expect(feedback()).toEqual(spinner);
      expect(atReplay).not.toHaveBeenCalled();
      shell.timers.shift()!();
      expect(atReplay).toHaveReturnedWith(initial);
      expect(shell.delivered).toEqual([false, false]);
    } else {
      expect(shell.delivered).toEqual([false, true]);
      expect(feedback()).toEqual(initial);
      expect(setAttribute).not.toHaveBeenCalled();
      expect(atFrameRequest).not.toHaveBeenCalled();
      expect(shell.frames).toHaveLength(0);
      expect(shell.timers).toHaveLength(0);
      expect(atReplay).not.toHaveBeenCalled();
    }
    expect(h.win.__LG_PREHYDRATE_QUEUE__).toEqual([
      { el: button, t: expect.any(Number) }, { el: button, t: expect.any(Number) },
    ]);
    expect(addClass).not.toHaveBeenCalled();
    expect(removeClass).not.toHaveBeenCalled();
    const loadingWrites = setAttribute.mock.calls.filter(([key]) => key === "data-loading").map(([, value]) => value);
    if (isContinue && loading !== "true") {
      expect(loadingWrites).toEqual(loading === null ? ["true"] : ["true", loading]);
    } else {
      expect(loadingWrites).toEqual([]);
    }
    expect(removeAttribute.mock.calls).toEqual(isContinue && loading === null ? [["data-loading"]] : []);
  });

  it.each([
    ["Apple WebKit", { CSS: { supports: (): boolean => true }, requestAnimationFrame: vi.fn() }],
    ["missing CSS", { requestAnimationFrame: vi.fn() }],
    ["missing CSS.supports", { CSS: {}, requestAnimationFrame: vi.fn() }],
    ["throwing CSS.supports", { CSS: { supports(): never { throw new Error("unsupported probe"); } }, requestAnimationFrame: vi.fn() }],
    ["missing requestAnimationFrame", { CSS: { supports: (): boolean => false } }],
  ] as const)("keeps trusted clicks in the pre-hydration queue with %s", (_feature, globals) => {
    const document = Object.assign(new EventTarget(), { querySelector: () => null });
    const register = vi.spyOn(document, "addEventListener");
    const window = { ...globals, __LG_PREHYDRATE_QUEUE__: [] as { el: MiniNode }[] };
    runInNewContext(tapStub, { document, window, ...globals });
    expect(register.mock.calls.map(([type, , capture]) => [type, capture])).toEqual([["click", true]]);
    const button = new MiniNode("button");
    button.setAttribute("data-lg-continue", "");
    const answer = new MiniNode("button");
    answer.setAttribute("data-lg-choice", "yes");
    for (const [control, trusted] of [[button, true], [answer, true], [button, false], [answer, false]] as const) {
      const event = new Event("click");
      Object.defineProperties(event, { target: { value: { closest: () => control } }, isTrusted: { value: trusted } });
      const stop = vi.spyOn(event, "stopImmediatePropagation");
      document.dispatchEvent(event);
      expect(stop).not.toHaveBeenCalled();
    }
    expect(button.hasAttribute("data-loading")).toBe(false);
    expect(window.__LG_PREHYDRATE_QUEUE__.map(item => item.el)).toEqual([button, answer, button, answer]);
  });

  it.each(["before the tap", "after the timer", "between tap and timer"])("delivers a double Continue tap once when the engine hydrates %s", async hydration => {
    const h = setup([section(0), section(1), section(2)]);
    const button = h.root.querySelector("[data-lg-continue]")!;
    button.innerHTML = "<span>Next</span>";
    const shell = installTapStub(h);
    h.attempt.resolve(Response.json({ ...identity, page_plan: [winner(0), winner(1), winner(2)] }));
    if (hydration === "before the tap") await boot();

    shell.tap(button.querySelector("span")!);
    shell.tap(button);
    expect(shell.delivered).toEqual([]);
    expect(h.win.__LG_PREHYDRATE_QUEUE__).toEqual([]);
    expect(shell.frames).toHaveLength(1);
    expect(shell.timers).toHaveLength(0);
    shell.frames.shift()!();
    expect(shell.delivered).toEqual([]);
    expect(shell.timers).toHaveLength(1);
    if (hydration === "between tap and timer") await boot();
    shell.timers.shift()!();
    expect(shell.delivered).toEqual([false]);
    if (hydration === "after the timer") {
      expect(h.win.__LG_PREHYDRATE_QUEUE__?.map(item => item.el)).toEqual([button]);
      await boot();
    }
    expect(h.win.__LG_PREHYDRATE_QUEUE__).toEqual([]);
    expect(h.api().getState()).toMatchObject({ section_index: 1, back_stack: [0] });
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.events.filter(e => e.event_type === "continue_click")).toHaveLength(1);
    expect(h.events.filter(e => e.event_type === "section_continue")).toHaveLength(1);

    shell.tap(h.root.querySelector('[data-lg-index="1"] [data-lg-continue]')!);
    expect(shell.frames).toHaveLength(1);
    shell.frames.shift()!();
    shell.timers.shift()!();
    expect(h.api().getState().section_index).toBe(2);
  });

  it.each([false, true])("sends the original answer tap straight to the queue or engine (already hydrated %s)", async ready => {
    const h = setup([{ ...section(0, [choice]), continue_mode: "auto_advance" }, section(1)]);
    const button = h.root.querySelector("[data-lg-choice]")!;
    button.innerHTML = "<span>Yes</span>";
    const shell = installTapStub(h);
    h.attempt.resolve(Response.json({ ...identity, page_plan: [winner(0), winner(1)] }));
    if (ready) await boot();

    shell.tap(button.querySelector("span")!);
    expect(shell.delivered).toEqual([true]);
    expect(shell.frames).toHaveLength(0);
    expect(shell.timers).toHaveLength(0);
    expect(h.win.__LG_PREHYDRATE_QUEUE__?.map(item => item.el)).toEqual(ready ? [] : [button]);
    if (!ready) {
      expect(button.classList.contains("lg-selected")).toBe(false);
      await boot();
    }
    expect(h.win.__LG_PREHYDRATE_QUEUE__).toEqual([]);
    expect(h.api().getState()).toMatchObject({ section_index: 1, back_stack: [0] });
    expect(h.api().getAnswers()).toEqual({ own: "yes" });
    expect(button.classList.contains("lg-selected")).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.events.filter(e => e.event_type === "answer_click")).toHaveLength(1);
    expect(h.events.filter(e => e.event_type === "section_continue")).toHaveLength(1);
  });

  it.each([
    ["text", true], ["email", true], ["tel", true], ["number", true], ["search", true],
    ["url", true], ["password", true], ["textarea", true], ["select", false], ["range", false], ["date", false],
  ] as const)(
    "checks the first focus target in the following section (%s)", (type, keyboard) => {
      const h = setup([section(0), section(1)]);
      const following = h.root.querySelector('[data-lg-index="1"]')!;
      following.innerHTML = (type === "textarea" || type === "select"
        ? `<${type} data-lg-input></${type}>` : `<input type="${type}" data-lg-input>`) + "<input data-lg-input>";
      const shell = installTapStub(h);
      const button = h.root.querySelector("[data-lg-continue]")!;
      expect(shell.mousedown(button, "touch").defaultPrevented).toBe(!keyboard);
      shell.tap(button);
      expect(shell.delivered).toEqual(keyboard ? [true] : []);
      expect(h.win.__LG_PREHYDRATE_QUEUE__?.map(item => item.el)).toEqual(keyboard ? [button] : []);
      expect(shell.frames).toHaveLength(keyboard ? 0 : 1);
      expect(button.getAttribute("data-loading")).toBe(keyboard ? null : "true");
    },
  );

  it("matches the v21 keyboard guard for every input type", () => {
    const h = setup([section(0), section(1, [zip])]);
    const shell = installTapStub(h);
    const input = h.root.querySelector("[data-lg-input]")!;
    const next = h.root.querySelector("[data-lg-continue]")!;
    const previous = /^(text(area)?|email|tel|number|search|url|password)$/;
    for (const type of [
      "button", "checkbox", "color", "date", "datetime-local", "email", "file", "hidden", "image", "month",
      "number", "password", "radio", "range", "reset", "search", "submit", "tel", "text", "time", "url", "week",
      "select-one", "select-multiple", "textarea", undefined, "",
    ]) {
      Object.assign(input, { type });
      expect(shell.mousedown(next, "touch").defaultPrevented, String(type)).toBe(!previous.test(String(type)));
    }
  });

  it("accepts typing and validates immediately, then honors a valid first Continue exactly once", async () => {
    const h = setup();
    const bound = boot();
    expect(h.root.getAttribute("data-lg-ready")).toBe("1");
    expect(h.api().getState().section_index).toBe(0);
    expect(h.root.querySelector('[data-lg-index="0"]')!.hidden).toBe(false);
    expect(h.root.querySelector('[data-lg-index="1"]')!.hidden).toBe(true);
    expect(h.gets()).toEqual([[requestUrl, getOptions]]);
    h.next();
    expect(h.root.querySelector("[data-lg-input]")?.getAttribute("aria-invalid")).toBe("true");
    expect(h.type("90210").hasAttribute("aria-invalid")).toBe(false);
    expect(h.api().getAnswers()).toEqual({ zip: "90210" });
    h.next();
    h.next();
    await vi.advanceTimersByTimeAsync(1000); // answer_change and the beacon flush window
    expect(h.api().getState().funnel_attempt_id).toBe("");
    expect(h.events).toEqual([]);
    expect(h.storage.size).toBe(0);
    expect(h.checkpoints).toEqual([]);
    expect(h.auctions).toEqual([]);

    h.attempt.resolve(Response.json({ ...identity, page_plan: [winner(0), winner(1)] }));
    await bound;
    expect(h.api().getState()).toMatchObject({ section_index: 1, back_stack: [0] });
    expect(h.root.querySelector('[data-lg-index="1"]')?.hidden).toBe(false);
    expect(h.auctions).toEqual([]);
    await vi.advanceTimersByTimeAsync(800);
    expect(h.events.map((e) => e.event_type)).toEqual([
      "quote_view", "section_view", "continue_click", "validation_error", "continue_click", "continue_click",
      "answer_change", "section_continue", "section_view",
    ]);
    const bucket = createHash("sha256").update("split:2:client-sid").digest().readUInt32BE(0) % 10000;
    for (const event of h.events) {
      expect(event).toMatchObject({
        funnel_attempt_id: identity.funnel_attempt_id, session_id: identity.session_id,
        funnel_variant_id: vid, assignment_bucket: String(bucket), utm_source: "a b",
        page_id: event.section_id === "sec0" ? "page0" : "page1",
      });
    }
  });

  it("a tap confirms a default immediately and auto-advances once on the resolved single-section page", async () => {
    const choice: LgComponentConfig = {
      type: "TwoButtonYesNo", question_id: "choice", internal_field: "choice", props: {},
      default_answer: { value: "yes", answer_source: "default_applied" },
    };
    const h = setup([{ ...section(0, [choice]), continue_mode: "auto_advance" }, section(1)]);
    const bound = boot();
    h.root.querySelector("[data-lg-choice]")!.click();
    expect(h.api().getAnswers()).toEqual({ choice: "yes" });
    expect(h.root.querySelector("[data-lg-choice]")!.getAttribute("aria-checked")).toBe("true");
    h.attempt.resolve(Response.json({ ...identity, page_plan: [winner(0), winner(1)] }));
    await bound;
    expect(h.api().getState()).toMatchObject({ section_index: 1, back_stack: [0] });
    await vi.advanceTimersByTimeAsync(800);
    expect(h.events.map((e) => e.event_type)).toEqual([
      "answer_default_applied", "quote_view", "section_view", "answer_click", "section_continue", "section_view",
    ]);
    expect(h.events.find((e) => e.event_type === "answer_click")).toMatchObject({
      answer_source: "user_confirmed_default", funnel_attempt_id: identity.funnel_attempt_id, page_id: "page0",
    });
  });

  it("reveals a follow-up question from the inline config while the attempt is still pending", async () => {
    const followUp = { ...zip, question_id: "street", internal_field: "street", type: "FreeTextQuestion",
      conditional: { when: "zip", op: "eq" as const, value: "90210" } };
    const h = setup([section(0, [zip, followUp])]);
    const bound = boot();
    const field = h.root.querySelector('[data-lg-question="street"]')!;
    expect(field.hidden).toBe(true);
    h.type("90210");
    expect(field.hidden).toBe(false);
    h.type("Main St", "street");
    expect(h.api().getAnswers()).toEqual({ zip: "90210", street: "Main St" });
    expect(h.api().getState().funnel_attempt_id).toBe("");
    h.attempt.resolve(Response.json(identity));
    await bound;
    expect(h.api().getAnswers()).toEqual({ zip: "90210", street: "Main St" });
  });

  it.each([false, true])("the same shell has a different valid next step when its sections share a page (%s)", async (grouped) => {
    const h = setup(); // Both cases serialize the identical config and section markup.
    const bound = boot();
    h.type("90210");
    h.next();
    h.attempt.resolve(Response.json({ ...identity, page_plan: [winner(0), winner(1, grouped ? 0 : 1)] }));
    await bound;
    expect(h.api().getState().section_index).toBe(grouped ? 0 : 1);
    expect(h.root.querySelector('[data-lg-index="0"]')!.hidden).toBe(!grouped);
    expect(h.root.querySelector('[data-lg-index="1"]')!.hidden).toBe(false);
    expect(h.auctions).toEqual([]);
  });

  it("uses the shell's one GET and waits for both the mint and the checkpoint before submitting the auction", async () => {
    const h = setup([section(0, [zip])]);
    h.win.__LG_ATTEMPT_P__ = { vid, p: fetch(requestUrl, getOptions).then((r) => r.json()) };
    const bound = boot();
    expect(h.win.__LG_ATTEMPT_P__).toBeUndefined();
    h.type("90210");
    h.next();
    h.next();
    expect(h.checkpoints).toEqual([]);
    expect(h.auctions).toEqual([]);
    h.attempt.resolve(Response.json({ ...identity, page_plan: [winner(0)], cps: ["sec0"], cc: ["cta"] }));
    await bound;
    expect(h.root.querySelector("[data-lg-cta-condition]")?.hidden).toBe(false);
    expect(h.gets()).toEqual([[requestUrl, getOptions]]);
    expect(h.checkpoints).toEqual([{
      f: identity.funnel_attempt_id, k: identity.signed_config_token, s: identity.session_id,
      v: vid, a: { zip: { value: "90210", answer_source: "user_selected" } },
    }]);
    expect(h.auctions).toEqual([]);
    h.checkpoint.resolve(Response.json({
      sw: true, k: "v2.switched", v: "lgn_target", so: "targetOrder", cv: 2,
      ar: "routing_rule:target", pp: [winner(0)], r: "", cc: [],
    }));
    await vi.advanceTimersByTimeAsync(0);
    expect(h.root.querySelector("[data-lg-cta-condition]")?.hidden).toBe(true);
    expect(h.auctions).toHaveLength(1);
    expect(h.auctions[0]).toMatchObject({
      ...identity, signed_config_token: "v2.switched", funnel_variant_id: "lgn_target", content_version: 2,
      section_order_hash: "targetOrder", answers: { zip: { value: "90210", answer_source: "user_selected" } },
    });
  });

  it("an early final submit uses the newly bound id and token", async () => {
    const h = setup([section(0, [zip])]);
    const bound = boot();
    h.type("10001");
    h.next();
    expect(h.auctions).toEqual([]);
    h.attempt.resolve(Response.json(identity));
    await bound;
    expect(h.auctions).toHaveLength(1);
    expect(h.auctions[0]).toMatchObject({ ...identity, answers: { zip: { value: "10001" } } });
  });

  it("rechecks a pending submit if the visitor edits the answer again", async () => {
    const h = setup([section(0, [zip])]);
    const bound = boot();
    h.type("10001");
    h.next();
    const input = h.type("");
    h.attempt.resolve(Response.json(identity));
    await bound;
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(h.api().getAnswers()).toEqual({ zip: "" });
    expect(h.auctions).toEqual([]);
  });

  it("paints the saved step at readiness and re-keys its edited answers without switching sections", async () => {
    const h = returningVisit();
    const first = h.root.querySelector('[data-lg-index="0"]')!;
    const second = h.root.querySelector('[data-lg-index="1"]')!;
    h.win.__LG_PREHYDRATE_QUEUE__ = [{ el: first.querySelector("[data-lg-continue]")! }];
    const visibleAtReady: string[][] = [];
    vi.spyOn(h.root, "setAttribute").mockImplementation((name, value) => {
      MiniNode.prototype.setAttribute.call(h.root, name, value);
      if (name === "data-lg-ready" && value === "1") {
        visibleAtReady.push(h.root.querySelectorAll("[data-lg-section]")
          .filter((el) => !el.hidden).map((el) => el.getAttribute("data-lg-section-id")!));
      }
    });
    const showFirst = vi.spyOn(first, "removeAttribute");
    const hideSecond = vi.spyOn(second, "setAttribute");
    const old = h.storage.get("lg:old");
    const bound = boot();
    expect(visibleAtReady).toEqual([["sec1"]]);
    expect(h.api().getState()).toMatchObject({ section_index: 1, back_stack: [0], funnel_attempt_id: "" });
    expect(h.api().getAnswers()).toEqual({ zip: "10001", other: "keep" });
    const input = h.type("90210");
    expect(h.api().getAnswers()).toEqual({ zip: "90210", other: "keep" });
    expect(h.storage.get("lg:old")).toBe(old);
    expect(h.storage.has("lg:" + identity.funnel_attempt_id)).toBe(false);
    h.attempt.resolve(Response.json(identity));
    await bound;
    expect(h.api().getState()).toMatchObject({ section_index: 1, back_stack: [0], funnel_attempt_id: identity.funnel_attempt_id });
    expect(showFirst).not.toHaveBeenCalledWith("hidden");
    expect(hideSecond).not.toHaveBeenCalledWith("hidden", "");
    expect(h.api().getAnswers()).toEqual({ zip: "90210", other: "keep" });
    expect(input.value).toBe("90210");
    expect([...h.storage.keys()]).toEqual(["lg:" + identity.funnel_attempt_id]);
    expect(JSON.parse([...h.storage.values()][0]!)).toMatchObject({
      tuple, section_index: 1, back_stack: [0], answers: { zip: { value: "90210" }, other: { value: "keep" } },
    });
    expect(h.auctions).toEqual([]); // the first page's queued click cannot submit the restored second page
  });

  it("honors Continue on the restored step once its attempt is bound", async () => {
    const h = returningVisit();
    const bound = boot();
    h.type("90210");
    h.next(1);
    expect(h.auctions).toEqual([]);
    h.attempt.resolve(Response.json({ ...identity, page_plan: [winner(0), winner(1)] }));
    await bound;
    expect(h.auctions).toHaveLength(1);
    expect(h.auctions[0]).toMatchObject({
      ...identity,
      answers: {
        zip: { value: "90210", answer_source: "user_selected" },
        other: { value: "keep", answer_source: "user_selected" },
      },
    });
  });

  it("keeps the saved section in place while its field waits for visitor context", async () => {
    const h = returningVisit({ ...zip, conditional: { when: "__device", op: "eq", value: "phone" } });
    const bound = boot();
    const first = h.root.querySelector('[data-lg-index="0"]')!;
    const second = h.root.querySelector('[data-lg-index="1"]')!;
    const field = second.querySelector('[data-lg-question="zip"]')!;
    expect(first.hidden).toBe(true);
    expect(second.hidden).toBe(false);
    expect(field.hidden).toBe(true);
    h.attempt.resolve(Response.json({ ...identity, ctx: { device: "phone" } }));
    await bound;
    expect(first.hidden).toBe(true);
    expect(second.hidden).toBe(false);
    expect(field.hidden).toBe(false);
  });

  it("revalidates against the winning page, its required sibling and late visitor context", async () => {
    const phone = { ...zip, type: "FreeTextQuestion", question_id: "contact", internal_field: "contact",
      conditional: { when: "__device", op: "eq" as const, value: "phone" } };
    const h = setup([section(0, [zip]), section(1, [phone]), section(2)]);
    const bound = boot();
    h.type("90210");
    h.next();
    h.attempt.resolve(Response.json({ ...identity, ctx: { device: "phone" }, page_plan: [winner(0), winner(1, 0), winner(2)] }));
    await bound;
    expect(h.api().getState().section_index).toBe(0);
    expect(h.root.querySelector('[data-lg-index="1"]')?.hidden).toBe(false);
    expect(h.root.querySelector('[data-lg-index="0"] [data-lg-continue]')?.hidden).toBe(true);
    h.next(1);
    expect(h.root.querySelector('[data-lg-question="contact"] [data-lg-input]')?.getAttribute("aria-invalid")).toBe("true");
    h.type("555", "contact");
    h.next(1);
    expect(h.api().getState().section_index).toBe(2);
  });

  it("returns to the authoritative first section when late context makes it visible", async () => {
    const gated = { ...zip, conditional: { when: "__state", op: "eq" as const, value: "CA" } };
    const h = setup([section(0, [gated]), section(1)]);
    const bound = boot();
    expect(h.api().getState().section_index).toBe(1);
    h.next(1);
    h.attempt.resolve(Response.json({ ...identity, ctx: { state: "CA" } }));
    await bound;
    expect(h.api().getState().section_index).toBe(0);
    expect(h.root.querySelector('[data-lg-index="0"]')!.hidden).toBe(false);
    expect(h.auctions).toEqual([]);
  });

  it("keeps an edit to a losing slot out of routing until its own section is selected", async () => {
    const h = setup([section(0, [zip]), section(1), section(2)]);
    const bound = boot();
    const input = h.type("90210");
    h.next();
    h.attempt.resolve(Response.json({ ...identity, page_plan: [winner(1), winner(2)], cps: ["sec1"] }));
    await bound;
    expect(h.api().getState().section_index).toBe(1);
    expect(input.value).toBe("90210");
    expect(h.checkpoints).toEqual([]);
    h.next(1);
    expect(h.checkpoints).toHaveLength(1);
    expect(h.checkpoints[0]?.a).toEqual({});
    h.checkpoint.resolve(Response.json({
      sw: true, k: "target-token", v: "lgn_target", so: "new-order", cv: 2,
      ar: "routing_rule:target", pp: [winner(0)], r: "sec0",
    }));
    await vi.advanceTimersByTimeAsync(0);
    expect(h.api().getState().section_index).toBe(0);
    expect(h.api().getAnswers()).toEqual({ zip: "90210" });
    h.next();
    expect(h.auctions).toHaveLength(1);
    expect(h.auctions[0]).toMatchObject({
      funnel_attempt_id: identity.funnel_attempt_id, signed_config_token: "target-token",
      answers: { zip: { value: "90210", answer_source: "user_selected" } },
    });
  });

  it("editing the restored make before the attempt binds invalidates its saved model", async () => {
    const field = (name: string) => ({
      question_id: name, type: "FreeTextQuestion", internal_field: name, required: true, props: {},
    });
    const h = setup([section(0, [field("make")]), section(1, [field("model")])], { snapshot: "v1", base: "/lg/vehicles" });
    h.root.querySelector('[data-lg-field="make"]')!.setAttribute("data-lg-vehicle", "make");
    const model = h.root.querySelector('[data-lg-field="model"]')!;
    model.setAttribute("data-lg-vehicle", "model");
    model.setAttribute("data-lg-vmake", "make");
    const saved = { answer_source: "user_selected", answered_at: 1 };
    h.storage.set("lg:old", JSON.stringify({ v: 1, tuple, section_index: 0, back_stack: [], saved_at: 1,
      answers: {
        make: { ...saved, question_id: "make", section_public_id: "sec0", value: "Toyota" },
        model: { ...saved, question_id: "model", section_public_id: "sec1", value: "Camry" },
      },
    }));
    const bound = boot();
    expect(h.api().getAnswers()).toEqual({ make: "Toyota", model: "Camry" });
    h.type("Honda", "make");
    expect(h.api().getAnswers()).toEqual({ make: "Honda", make_snapshot: "v1" });
    h.attempt.resolve(Response.json(identity));
    await bound;
    expect(h.api().getAnswers()).toEqual({ make: "Honda", make_snapshot: "v1" });
  });

  it("keeps a mismatched shell promise and ignores a replacement even on retry", async () => {
    const h = setup();
    const other = { vid: "another", p: Promise.resolve({ funnel_attempt_id: "wrong" }) };
    h.win.__LG_ATTEMPT_P__ = other;
    h.fetchMock.mockResolvedValueOnce(new Response(null, { status: 503 }));
    const bound = boot();
    expect(h.win.__LG_ATTEMPT_P__).toBe(other);
    h.win.__LG_ATTEMPT_P__ = { vid, p: Promise.resolve({ funnel_attempt_id: "wrong-retry" }) };
    h.attempt.resolve(Response.json(identity));
    await vi.advanceTimersByTimeAsync(800);
    await bound;
    expect(h.api().getState().funnel_attempt_id).toBe(identity.funnel_attempt_id);
    expect(h.gets()).toEqual([[requestUrl, getOptions], [requestUrl, getOptions]]);
  });

  it.each([null, { funnel_attempt_id: 7 }, { funnel_attempt_id: "" }])("retries invalid prefetch JSON (%j) with a fresh GET", async (raw) => {
    const h = setup();
    h.win.__LG_ATTEMPT_P__ = { vid, p: Promise.resolve(raw) };
    const bound = boot();
    h.attempt.resolve(Response.json(identity));
    await vi.advanceTimersByTimeAsync(799);
    expect(h.gets()).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    await bound;
    expect(h.gets()).toEqual([[requestUrl, getOptions]]);
    expect(h.api().getState().funnel_attempt_id).toBe(identity.funnel_attempt_id);
  });

  it("retains input through the two backoffs and shows the existing failure notice", async () => {
    const h = setup([section(0, [zip])]);
    h.fetchMock.mockResolvedValue(new Response(null, { status: 503 }));
    const bound = boot();
    h.type("90210");
    h.next();
    await vi.advanceTimersByTimeAsync(799);
    expect(h.gets()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(2400);
    expect(h.gets()).toHaveLength(2);
    expect(h.root.querySelector('[role="alert"]')).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    await bound;
    expect(h.gets()).toHaveLength(3);
    expect(h.root.querySelector('[role="alert"]')?.textContent).toBe(notice);
    expect(h.root.getAttribute("data-lg-ready")).toBe("1");
    expect(h.api().getAnswers()).toEqual({ zip: "90210" });
    expect(h.fetchMock.mock.calls.some(([url]) => url === "/lg/ck" || url === "/lg/auction")).toBe(false);
  });

  it("keeps stored progress intact and retains this visit's edits on the failed-attempt fallback", async () => {
    const h = returningVisit();
    const original = new Map(h.storage);
    h.fetchMock.mockResolvedValue(new Response(null, { status: 503 }));
    const bound = boot();
    expect(h.api().getState().section_index).toBe(1);
    const input = h.type("90210");
    h.next(1);
    await vi.advanceTimersByTimeAsync(3200);
    await bound;
    expect(h.gets()).toHaveLength(3);
    expect(h.root.querySelector('[data-lg-index="0"] [role="alert"]')?.textContent).toBe(notice);
    expect(h.api().getState()).toMatchObject({ section_index: 0, back_stack: [], funnel_attempt_id: "" });
    expect(h.api().getAnswers()).toEqual({ zip: "90210" });
    expect(input.value).toBe("90210");
    expect(h.storage).toEqual(original);
    expect(h.fetchMock.mock.calls.some(([url]) => url === "/lg/ck" || url === "/lg/auction")).toBe(false);
  });

  it("clears the visible selection when a failed attempt discards a restored answer", async () => {
    const h = setup([section(0, [{ type: "TwoButtonYesNo", question_id: "insured", internal_field: "insured", props: {} }])]);
    h.storage.set("lg:old", JSON.stringify({
      v: 1, tuple, section_index: 0, back_stack: [], saved_at: 1,
      answers: {
        insured: { value: "yes", answer_source: "user_selected", question_id: "insured", section_public_id: "sec0", answered_at: 1 },
      },
    }));
    h.fetchMock.mockResolvedValue(new Response(null, { status: 503 }));
    const bound = boot();
    const choice = h.root.querySelector("[data-lg-choice]")!;
    expect(choice.getAttribute("aria-checked")).toBe("true");
    await vi.advanceTimersByTimeAsync(3200);
    await bound;
    expect(h.api().getAnswers()).toEqual({});
    expect(choice.getAttribute("aria-checked")).toBe("false");
    expect(choice.classList.contains("lg-selected")).toBe(false);
  });
});
