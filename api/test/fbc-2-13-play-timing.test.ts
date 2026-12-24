import { createContext, runInContext, runInNewContext, Script } from "node:vm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { module as play } from "../src/admin/leadgen/studio/play";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { createDb, env, hasSqlite, page, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine, markOlderEngine } from "./helpers/dyn-look-engine-marker";

const api = "/api/admin/leadgen";
const timer = (seconds: number) => ({ mode: "timer", seconds, fill: false });
const reveal = (gap_s: number) => ({ reveal: { reveal: "one_by_one", gap_s } });
const content = { components: [{ type: "ContinueButton", question_id: "next", props: { label: "Continue" } }] };
type RecordData = Record<string, unknown>;
type Entity = { id: number; public_id: string };
type Quote = Entity & { funnels: (Entity & { variants: Entity[] })[] };
type Fetch = (url: string, init: RequestInit) => Promise<Response>;
type Message = { source: unknown; data: unknown };

// Supply the browser's HTML serialization for the VM. Script/style text is
// raw text in a document. The shared mini DOM's innerHTML escapes all text.
function parseDocument(html: string) {
  const doc = miniDocument(html);
  Object.defineProperty(doc.documentElement, "outerHTML", { get() {
    return doc.root.innerHTML.replace(/(<(script|style)\b[^>]*>)([\s\S]*?)(<\/\2>)/gi,
      (_, start, _tag, raw: string, end) => start + raw.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&") + end);
  } });
  const mount = doc.querySelector("[data-lg-mount]");
  if (mount) Object.assign(mount, { insertBefore(node: MiniNode, before: MiniNode) {
    node.parentNode?.removeChild(node);
    mount.childNodes.splice(mount.childNodes.indexOf(before), 0, node);
    node.parentNode = mount;
  } });
  return doc;
}

function mountPlay(id: string | null, draft: RecordData, fetch: Fetch, funnel = "") {
  const document = miniDocument('<div data-studio-module="play">' +
    play.html({ sectionPublicId: id, quoteId: null, live: false }) + '</div>' +
    '<div data-studio-module="preview"><select data-preview-in><option></option></select>' +
    '<button data-preview-device="desktop" aria-pressed="true"></button></div>' +
    '<div class="studio-cell-canvas"><iframe id="editor"></iframe></div><ol data-studio-events-list></ol>');
  const picker = document.querySelector("[data-preview-in]")!;
  picker.firstChild!.value = funnel;
  picker.value = funnel;
  const changes = new Map<string, () => void>();
  const studio = {
    state: () => ({ public_id: id, content }),
    draftSection: vi.fn(() => structuredClone(draft)),
    on: (event: string, cb: () => void) => changes.set(event, cb),
  };
  const requests = vi.fn(fetch);
  let message!: (event: Message) => void;
  runInNewContext(play.script, { document, AbortController, DOMParser: class { parseFromString = parseDocument; },
    window: {
      fetch: requests,
      addEventListener: (_: string, cb: typeof message) => { message = cb; },
      __LG_INSPECTOR__: {
        module: (key: string, impl: { mount(root: MiniNode, api: typeof studio): void }) =>
          impl.mount(document.querySelector('[data-studio-module="' + key + '"]')!, studio),
        on: (event: string, cb: () => void) => changes.set(event, cb),
      },
    },
  });
  const frame = () => document.querySelector(".studio-play-surface iframe");
  const status = () => document.querySelector("[data-play-status]")!.textContent;
  const click = (which: string) => document.querySelector("[data-play-" + which + "]")!.click();
  async function receiveFrame() {
    await vi.waitFor(() => expect(frame(), status()).not.toBeNull());
    const sender = { postMessage: vi.fn() };
    Object.assign(frame()!, { contentWindow: sender });
    message({ source: sender, data: { type: "lg-play-ready" } });
    const sent = sender.postMessage.mock.calls[0]![0];
    expect(sent.type).toBe("lg-play-document");
    return { sender, html: sent.html as string, runtime: miniDocument(sent.html) };
  }
  return { document, click, receiveFrame, changes, requests, studio, frame, message, status };
}

async function runVisitor(document: ReturnType<typeof miniDocument>) {
  // Boot the returned inline scripts in document order. Only DOM primitives,
  // the clock and outbound transports are supplied by the VM.
  document.readyState = "interactive";
  Object.assign(document, { createComment: () => new MiniNode("#comment", 8) });
  for (const node of document.root.all()) {
    const dataset = Object.fromEntries([...node.attrs].filter(([name]) => name.startsWith("data-"))
      .map(([name, value]) => [name.slice(5).replace(/-([a-z])/g, (_, c: string) => c.toUpperCase()), value]));
    Object.assign(node, { ownerDocument: document, dataset, type: node.getAttribute("type"),
      dispatchEvent: (event: Event) => node.fire(event.type),
      replaceChild(child: MiniNode, previous: MiniNode) {
        child.parentNode?.removeChild(child);
        node.childNodes.splice(node.childNodes.indexOf(previous), 1, child);
        child.parentNode = node;
        previous.parentNode = null;
      } });
    Object.assign(node.style, { setProperty(name: string, value: string) { node.style[name] = value; } });
  }
  const fetch = vi.fn(async () => { throw new Error("Unexpected frame request"); });
  const navigator = { sendBeacon: vi.fn() };
  const parent = { postMessage: vi.fn() };
  const location = new URL("about:srcdoc");
  const window = Object.assign(new EventTarget(), { parent, crypto, location, navigator, fetch,
    setTimeout, clearTimeout, setInterval, clearInterval,
    __LG_ENGINE__: undefined as undefined | { preview: boolean; getState(): { section_index: number; auction: { status: string } } },
  });
  const context = createContext({
    document, window, location, navigator, fetch, crypto, URL, URLSearchParams, CSS: { escape: String },
    Element: MiniNode, HTMLElement: MiniNode, HTMLInputElement: MiniNode, Event, CustomEvent,
    addEventListener: window.addEventListener.bind(window), dispatchEvent: window.dispatchEvent.bind(window),
    getComputedStyle: () => ({ getPropertyValue: () => "", visibility: "visible" }),
    matchMedia: () => ({ matches: true }),
    Date, performance: { now: Date.now }, setTimeout, clearTimeout, setInterval, clearInterval,
    requestAnimationFrame: (frame: (time: number) => void) => setTimeout(() => frame(Date.now()), 10),
    cancelAnimationFrame: clearTimeout,
  });
  for (const script of document.querySelectorAll("script")) {
    if (script.getAttribute("type") !== "application/json") runInContext(script.textContent, context);
  }
  document.root.fire("DOMContentLoaded");
  await vi.advanceTimersByTimeAsync(0);
  expect(window.__LG_ENGINE__?.preview).toBe(true);
  return { state: () => window.__LG_ENGINE__!.getState(), parent, fetch, navigator };
}

describe.skipIf(!hasSqlite)("L2-13 Play through the real section save and preview routes", () => {
  let db: SqliteDb;
  let fetch: Fetch;
  beforeAll(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
  afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });
  beforeEach(() => {
    db = createDb();
    const bindings = env(db);
    fetch = async (url, init) => {
      const { ctx, promises } = ctxCapture();
      Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
      const reply = await admin.request(url, init, bindings, ctx);
      await Promise.all(promises);
      return reply;
    };
  });
  afterEach(() => { db.close(); vi.useRealTimers(); });
  async function save<T = Entity>(path: string, body: RecordData, method = "POST"): Promise<T> {
    const reply = await fetch(api + path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const json = await reply.json();
    expect(reply.ok, path + " " + JSON.stringify(json)).toBe(true);
    return json as T;
  }
  function saveSection(name: string, extra: RecordData = {}) {
    return save("/sections", { section_name: name, activity: "quote_funnel", vertical: "finance",
      headline_text: name, content_json: content, ...extra });
  }

  it.each(["in_header", "beside_progress", "in_card", "below_card", "footer"])(
    "K5 plays Back %s and keeps the selected version's header counter on a later screen", async position => {
    const quote = await save<Quote>("/quotes", { quote_name: "Play header", activity: "quote_funnel", verticals: ["finance"] });
    const funnel = quote.funnels[0]!, variant = funnel.variants[0]!;
    await markNewerEngine(db, funnel.public_id); // CR-S2-6: the counter/back frame is a newer-engine feature
    const first = await saveSection("Welcome"), current = await saveSection("Goals");
    await save("/variants/" + variant.public_id, { sections: [first, current].map(s => ({ section_id: s.id })) }, "PUT");
    const frame = { version: 1, template: "centered", header: { logo_source: "manual", logo_media_id: "brand.png",
      brand_name: "Duplicate", brand_name_mode: "none", logo_align: "left", row_height_px: 48 },
      back: { style: "arrow_only", position }, progress: { style: "dyn_counter", position: "under_header" } };
    await save("/funnels/" + funnel.public_id + "/frame", { frame_config_json: frame }, "PUT");
    const counter = { place: "header", format: "number", total: 52, start_offset: 3, hide_on: [first.public_id] };
    await save("/dyn/l6/progress?quote=" + quote.public_id, { counter }, "PUT");
    await save("/dyn/l12/flow?quote_id=" + quote.public_id, { v: 1,
      screens: [{ section: current.public_id, logo_align: "center" }] }, "PUT");
    const view = mountPlay(current.public_id, { content, headline_text: "Goals" }, fetch, funnel.public_id);
    view.click("screen");
    const { runtime } = await view.receiveFrame();
    expect(runtime.querySelector(".lg-frame-header .lg-logo-img")?.getAttribute("src")).toContain("brand.png");
    expect(runtime.querySelector(".lg-frame-brand-name")).toBeNull();
    expect(runtime.querySelectorAll("[data-lg-back]")).toHaveLength(1);
    const back = runtime.querySelector(".lg-frame-back--pos-" + position)!;
    expect(back.querySelector("[data-lg-back] svg")).not.toBeNull();
    if (position === "in_card") expect(runtime.querySelector(".lg-frame-slot .lg-frame-back")).toBe(back);
    if (position === "below_card") {
      const shell = runtime.querySelector("#lg-funnel-root")!.innerHTML;
      expect(shell.indexOf("data-lg-mount")).toBeLessThan(shell.indexOf("data-lg-back"));
    }
    expect(runtime.querySelectorAll('[data-lg-dyn-pack="l6-progress"]')).toHaveLength(1);
    vi.useFakeTimers();
    const visitor = await runVisitor(runtime);
    expect(runtime.querySelector(".lg-frame-header")?.getAttribute("data-lg-logo-align")).toBe("center");
    expect(runtime.querySelector(".lg-frame-header-counter")?.getAttribute("aria-valuetext")).toBe("Step 5 of 52");
    expect(visitor.fetch).not.toHaveBeenCalled();
  });

  it("X4 A19 Play this screen shows the selected arrow without a previous screen in its history", async () => {
    const fixtures = (await import("./fixtures/prod-config-fixture/leadgen_funnels.json")).default;
    const frame = JSON.parse(fixtures.find(f => f.quote_id === 16)!.frame_config_json!);
    const quote = await save<Quote>("/quotes", { quote_name: "Walk Back", activity: "quote_funnel", verticals: ["finance"] });
    const funnel = quote.funnels[0]!, variant = funnel.variants[0]!;
    await markNewerEngine(db, funnel.public_id); // CR-S2-6: the walk frame draws on the newer engine
    const first = await saveSection("Before"), current = await saveSection("Plan");
    await save("/variants/" + variant.public_id, { sections: [first, current].map(s => ({ section_id: s.id })) }, "PUT");
    await save("/funnels/" + funnel.public_id + "/frame", { frame_config_json: frame }, "PUT");
    await save("/dyn/l12/flow?quote_id=" + quote.public_id, { v: 1,
      screens: [{ section: current.public_id, back_button: "arrow_only" }] }, "PUT");
    const view = mountPlay(current.public_id, { content, headline_text: "Plan" }, fetch, funnel.public_id);
    view.click("screen");
    const { runtime } = await view.receiveFrame();
    vi.useFakeTimers();
    await runVisitor(runtime);
    const arrow = runtime.querySelector(".lg-frame-back--arrow_only [data-lg-back]")!;
    expect(arrow?.querySelector("svg")).toBeTruthy();
    expect(runtime.querySelectorAll("[data-lg-back]")).toHaveLength(1);
    expect(arrow.hidden).toBe(true);
    expect(runtime.querySelector('.lg-frame-back--arrow_only [data-play-back-preview][aria-hidden="true"] svg')).toBeTruthy();
    expect(runtime.head!.textContent).toContain("[data-lg-back][hidden]+[data-play-back-preview]{display:inline-flex!important}");
  });

  // Design: proto-1280-studio.png draws nothing under the canvas; 01-INTEGRATION §5 "Developer tools: a separate developer page, linked from Advanced".
  it("serves the test tools on the developer page only, and nothing under the Studio canvas", async () => {
    const section = await saveSection("Studio controls");
    const path = "/admin/leadgen/sections/" + section.public_id + "/edit";
    const classic = await page(db, path + "?inspector=1");
    expect(classic).not.toContain("data-play-controls");
    expect(classic).not.toContain("lg-play-document");
    const inspector = miniDocument(await page(db, path + "?inspector=2"));
    const tools = ["[data-play-screen]", "[data-play-controls]", "[data-studio-events-panel]", "[data-sample-questions]", "[data-studio-overlay-toggle]"];
    for (const tool of tools.slice(0, 4)) expect(inspector.querySelector('[data-studio-module-region="canvas"] ' + tool), tool).toBeNull();
    expect(inspector.querySelector("[data-studio-overlay-toggle]")).toBeNull();
    const developer = miniDocument(await page(db, "/admin/leadgen/developer?section=" + section.public_id));
    for (const tool of tools) expect(developer.querySelector(tool), tool).not.toBeNull();
    expect(inspector.querySelector('[data-studio-topbar] [data-play-screen]')).toBeNull();
    expect(inspector.getElementById("lg-preview-frame")).toBeNull();
    expect(inspector.querySelectorAll("iframe.studio-preview-canvas")).toHaveLength(1);
    expect(inspector.getElementById("lg-events-probe-frame")).toBeNull();
    expect(developer.getElementById("lg-events-probe-frame")!.hidden).toBe(true);
    const script = developer.querySelectorAll("script").find(tag => tag.textContent.includes("lg-play-document"));
    expect(() => new Script(script!.textContent)).not.toThrow();
  }, 30000);

  it("boots the server's preview with unsaved draft fields and advances at 5,000 ms", async () => {
    const saved = await saveSection("Loading", { continue_timing: timer(12), dyn: reveal(2), display_mode: "popup" });
    expect(saved).toMatchObject({ continue_timing: timer(12), dyn: reveal(2), display_mode: "popup" });
    const draft = { content: { components: [
      { type: "LoadingSteps", question_id: "progress", props: { steps: ["Prepare", "Check"], step_seconds: [1.5, 2.5] } },
      ...content.components,
    ] }, headline_text: "Unsaved <plan>", continue_mode: "button", display_mode: "screen",
      continue_timing: timer(5), dyn: reveal(0.5) };
    let serverHtml = "";
    const view = mountPlay(saved.public_id, draft, async (url, init) => {
      const reply = await fetch(url, init);
      const result = await reply.clone().json() as { preview: { events_html: string } };
      serverHtml = result.preview.events_html;
      return reply;
    });
    view.click("screen");
    const { runtime } = await view.receiveFrame();
    expect(view.studio.draftSection).toHaveBeenCalledOnce();
    expect(view.requests.mock.calls.map(([url]) => url)).toEqual([api + "/sections/preview"]);
    expect(JSON.parse(String(view.requests.mock.calls[0]![1].body))).toEqual({
      content_json: JSON.stringify(draft.content), look_read_back: true, runtime: true, section_public_id: saved.public_id,
      headline: draft.headline_text, viewport: "desktop", continue_mode: "button",
      continue_timing: timer(5), dyn: reveal(0.5), display_mode: "screen",
    });
    const server = miniDocument(serverHtml);
    const config = JSON.parse(runtime.getElementById("lg-config")!.textContent);
    expect(config).toEqual(JSON.parse(server.getElementById("lg-config")!.textContent));
    expect(config.sections[0]).toMatchObject({ section_public_id: saved.public_id, continue_timing: timer(5), dyn: reveal(0.5) });
    expect(config.sections[0]).not.toHaveProperty("display_mode");
    expect(config.sections[0].components[0].props.step_seconds).toEqual([1.5, 2.5]);
    expect(runtime.getElementById("lg-funnel-root")!.getAttribute("data-lg-preview")).toBe("1");
    for (const selector of ["[data-lg-dyn-engine]", '[data-lg-dyn-pack="l4-timing"]', '[data-lg-dyn-pack="loading-steps"]']) {
      expect(runtime.querySelector(selector)!.textContent).toBe(server.querySelector(selector)!.textContent);
    }
    vi.useFakeTimers();
    const visitor = await runVisitor(runtime);
    const bars = runtime.querySelectorAll('[role="progressbar"]');
    await vi.advanceTimersByTimeAsync(1500);
    expect(bars.map(bar => bar.getAttribute("aria-valuenow"))).toEqual(["100", "0"]);
    await vi.advanceTimersByTimeAsync(2499);
    expect(Number(bars[1]!.getAttribute("aria-valuenow"))).toBeLessThan(100);
    await vi.advanceTimersByTimeAsync(1);
    expect(bars[1]!.getAttribute("aria-valuenow")).toBe("100");
    await vi.advanceTimersByTimeAsync(999);
    expect(visitor.state().auction.status).toBe("idle");
    await vi.advanceTimersByTimeAsync(1);
    expect(visitor.state().auction.status).toBe("unfilled");
    expect(visitor.fetch).not.toHaveBeenCalled();
    expect(visitor.navigator.sendBeacon).not.toHaveBeenCalled();
    expect(visitor.parent.postMessage.mock.calls.some(([m]) => m.type === "lg-preview-event")).toBe(true);
  });

  it("A21 Play keeps the named steps and their authored colours when starting at a later screen", async () => {
    const quote = await save<Quote>("/quotes", { quote_name: "Step colours", activity: "quote_funnel", verticals: ["finance"] });
    const funnel = quote.funnels[0]!, version = funnel.variants[0]!;
    await markNewerEngine(db, funnel.public_id); // CR-S2-6: named steps are a newer-engine feature
    const first = await saveSection("Start"), current = await saveSection("Details"), last = await saveSection("Next");
    await save("/quotes/" + quote.public_id + "/shared-page", { sections: [{ section_id: first.id }] });
    await save("/variants/" + version.public_id, { sections: [{ section_id: current.id }, { section_id: last.id }] }, "PUT");
    await save("/funnels/" + funnel.public_id + "/frame", { frame_config_json: {
      version: 1, template: "header-footer", progress: { style: "dyn_sections", color_role: "own_dde9f5",
        label_active: "own_0f1f3d", label_upcoming: "own_7a90ab" },
    } }, "PUT");
    const segments = [first, current, last].map((s, i) => ({ label: ["About you", "Your body", "Your plan"][i], screens: [s.public_id] }));
    await save("/dyn/l6/progress?quote=" + quote.public_id, { sections: { segments, hide_on: [], hide_unmapped: true } }, "PUT");
    const draft = { content, headline_text: "Details", continue_mode: "button", display_mode: "screen" };
    const view = mountPlay(current.public_id, draft, fetch, funnel.public_id);
    view.click("screen");
    const { runtime } = await view.receiveFrame();
    expect(runtime.querySelectorAll('[data-lg-dyn-progress="dyn_sections"]')).toHaveLength(1);
    expect(runtime.querySelectorAll('[data-lg-dyn-pack="l6-progress"]')).toHaveLength(1);
    vi.useFakeTimers();
    await runVisitor(runtime);
    const labels = runtime.querySelectorAll("[data-lg-dyn-seg]").map(s => s.children[0]!);
    expect(labels.map(node => [node.textContent, node.style.color, node.style.opacity, node.style.fontWeight])).toEqual([
      ["About you", "#0f1f3d", "1", "600"], ["Your body", "#0f1f3d", "1", "700"], ["Your plan", "#7a90ab", "1", "500"],
    ]);
  });

  it("starts at the picked funnel's shared first screen, keeps the later draft and includes its real timed pop-up", async () => {
    const quote = await save<Quote>("/quotes", { quote_name: "Play timings", activity: "quote_funnel", verticals: ["finance"] });
    const funnel = quote.funnels[0]!, version = funnel.variants[0]!;
    await markNewerEngine(db, funnel.public_id); // CR-S2-8: timers, a reveal and a pop-up rule are newer-engine features
    const first = await saveSection("Welcome", { continue_timing: timer(5) });
    const current = await saveSection("Details", { continue_timing: timer(12), dyn: reveal(2) });
    const popup = await saveSection("Reminder", { display_mode: "popup" });
    await save("/quotes/" + quote.public_id + "/shared-page", { sections: [{ section_id: first.id }] });
    await save("/variants/" + version.public_id, { sections: [{ section_id: current.id }] }, "PUT");
    const rule = { id: "remind", popup: popup.public_id, where: [first.public_id], once: false,
      trigger: { kind: "time_on_screen", seconds: 2 } };
    await save("/dyn/l7/settings?quote=" + quote.public_id, { rules: [rule] }, "PUT");
    await save("/dyn/l1/variables?quote_id=" + quote.public_id, { v: 1, calcs: [], samples: {},
      timers: [{ id: "t1", label: "Offer", start: first.public_id, seconds: 7 }] }, "PUT");
    const draft = { content, headline_text: "Draft details", continue_timing: null, dyn: {}, display_mode: "screen" };
    const view = mountPlay(current.public_id, draft, fetch, funnel.public_id);
    view.click("start");
    const { runtime } = await view.receiveFrame();
    const config = JSON.parse(runtime.getElementById("lg-config")!.textContent);
    expect(config.sections.map((s: RecordData) => s.section_public_id)).toEqual([first.public_id, current.public_id, popup.public_id]);
    expect(config.sections[0].continue_timing).toEqual(timer(5));
    expect(config.sections[1].headline).toBe("Draft details");
    expect(config.sections[1]).not.toHaveProperty("continue_timing");
    expect(config.sections[1]).not.toHaveProperty("dyn");
    expect(config.sections[2].display_mode).toBe("popup");
    expect(config.dyn.quote.popups.rules).toEqual([rule]);
    expect(config.dyn.quote.variables).toEqual({ timers: [{ id: "t1", start: first.public_id, seconds: 7 }] });
    expect(runtime.querySelectorAll("[data-lg-section]").map(s => [s.getAttribute("data-lg-index"), s.hidden]))
      .toEqual([["0", false], ["1", true], ["2", true]]);
    for (const selector of ["[data-lg-dyn-engine]", '[data-lg-dyn-pack="l7"]', '[data-lg-dyn-pack="l7-triggers"]']) {
      expect(runtime.querySelectorAll(selector)).toHaveLength(1);
    }
    expect(runtime.querySelector("[data-lg-runtime-version]")).toBeNull();
    expect(view.requests.mock.calls.filter(([url]) => url === api + "/sections/" + current.public_id)).toHaveLength(0);
    for (const [, init] of view.requests.mock.calls.filter(([url]) => url === api + "/sections/preview")) {
      expect(JSON.parse(String(init.body))).not.toHaveProperty("frame_context");
    }
    vi.useFakeTimers();
    const visitor = await runVisitor(runtime);
    await vi.advanceTimersByTimeAsync(1999);
    expect(runtime.querySelector("[data-lg-dyn-popup-open]")).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    expect(runtime.querySelector("[data-lg-dyn-popup-open] [data-lg-section]")?.getAttribute("data-lg-section-id")).toBe(popup.public_id);
    expect(visitor.fetch).not.toHaveBeenCalled();
    expect(visitor.navigator.sendBeacon).not.toHaveBeenCalled();
  });

  it("R7-341: pop-up rules and values nobody can read stop no Play: a visitor gets the page without them", async () => {
    const quote = await save<Quote>("/quotes", { quote_name: "Broken records", activity: "quote_funnel", verticals: ["finance"] }), funnel = quote.funnels[0]!;
    await markNewerEngine(db, funnel.public_id);
    const first = await saveSection("Welcome");
    await save("/variants/" + funnel.variants[0]!.public_id, { sections: [{ section_id: first.id }] }, "PUT");
    for (const area of ["popups", "variables"]) db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, ?, '{\"rules\":[{')").run(quote.id, area);
    const view = mountPlay(first.public_id, { content, headline_text: "Welcome" }, fetch, funnel.public_id);
    view.click("start");
    const { runtime } = await view.receiveFrame();
    const config = JSON.parse(runtime.getElementById("lg-config")!.textContent);
    expect(config.sections.map((s: RecordData) => s.section_public_id)).toEqual([first.public_id]);
    expect(config.dyn?.quote?.popups ?? null).toBeNull();
  });

  it("FULL-FD step 16: playing a pop-up opens it with its own rule (Shape, Panel colour) and no trigger fires it again", async () => {
    const quote = await save<Quote>("/quotes", { quote_name: "Pop-up shape", activity: "quote_funnel", verticals: ["finance"] });
    const funnel = quote.funnels[0]!, version = funnel.variants[0]!;
    await markNewerEngine(db, funnel.public_id); // CR-S2-8: a pop-up rule (quote pop-up settings) is a newer-engine feature
    const first = await saveSection("Welcome");
    const popup = await saveSection("Reminder", { display_mode: "popup" });
    await save("/variants/" + version.public_id, { sections: [{ section_id: first.id }] }, "PUT");
    const rule = { id: "remind", popup: popup.public_id, where: [first.public_id], once: true, shape: "full",
      trigger: { kind: "time_on_screen", seconds: 2 } };
    await save("/dyn/l7/settings?quote=" + quote.public_id, { rules: [rule] }, "PUT");
    const view = mountPlay(popup.public_id, { content, display_mode: "popup" }, fetch, funnel.public_id);
    view.click("screen");
    const { runtime } = await view.receiveFrame();
    const config = JSON.parse(runtime.getElementById("lg-config")!.textContent);
    expect(config.sections.map((s: RecordData) => s.section_public_id)).toEqual([popup.public_id]);
    expect(config.dyn.quote.popups.rules).toEqual([{ ...rule, trigger: { kind: "manual" }, where: [], once: false }]);
    vi.useFakeTimers();
    await runVisitor(runtime);
    const open = runtime.querySelector("[data-lg-dyn-popup-open]");
    expect(open?.querySelector("[data-lg-section]")?.getAttribute("data-lg-section-id")).toBe(popup.public_id);
    expect(open?.getAttribute("class")).toContain("lg-dyn-popup--full");
  });

  it("FULL-FD step 16: with no funnel picked, the pop-up opened from its funnel (quote_id) still plays with its own rule", async () => {
    const quote = await save<Quote>("/quotes", { quote_name: "Pop-up alone", activity: "quote_funnel", verticals: ["finance"] });
    await markNewerEngine(db, quote.funnels[0]!.public_id); // CR-S2-8: a pop-up rule (quote pop-up settings) is a newer-engine feature
    const first = await saveSection("Welcome");
    const popup = await saveSection("Reminder", { display_mode: "popup" });
    await save("/variants/" + quote.funnels[0]!.variants[0]!.public_id, { sections: [{ section_id: first.id }] }, "PUT");
    const rule = { id: "remind", popup: popup.public_id, where: [first.public_id], once: true, shape: "sheet",
      trigger: { kind: "time_on_screen", seconds: 2 } };
    await save("/dyn/l7/settings?quote=" + quote.public_id, { rules: [rule] }, "PUT");
    const view = mountPlay(popup.public_id, { content, display_mode: "popup" }, fetch, "");
    const root = view.document.createElement("div");
    root.setAttribute("data-insp-root", "");
    root.setAttribute("data-insp-quote-id", String(quote.id));
    view.document.querySelector('[data-studio-module="play"]')!.appendChild(root);
    view.click("screen");
    const { runtime } = await view.receiveFrame();
    const config = JSON.parse(runtime.getElementById("lg-config")!.textContent);
    expect(config.dyn.quote.popups.rules).toEqual([{ ...rule, trigger: { kind: "manual" }, where: [], once: false }]);
    vi.useFakeTimers();
    await runVisitor(runtime);
    expect(runtime.querySelector("[data-lg-dyn-popup-open]")?.getAttribute("class")).toContain("lg-dyn-popup--sheet");
  });

  it("FULL-FK: a played pop-up with no look of its own shows the picked funnel's pop-up look (part_looks); its own keys win", async () => {
    const quote = await save<Quote>("/quotes", { quote_name: "Pop-up look", activity: "quote_funnel", verticals: ["finance"] });
    const funnel = quote.funnels[0]!, version = funnel.variants[0]!;
    await markNewerEngine(db, funnel.public_id); // CR-S2-8: a pop-up rule and the funnel's pop-up look are newer-engine features
    const first = await saveSection("Welcome");
    const popup = await saveSection("Reminder", { display_mode: "popup" });
    await save("/variants/" + version.public_id, { sections: [{ section_id: first.id }] }, "PUT");
    await save("/dyn/l7/settings?quote=" + quote.public_id, { rules: [{ id: "remind", popup: popup.public_id,
      where: [first.public_id], once: true, shape: "full", trigger: { kind: "time_on_screen", seconds: 2 } }] }, "PUT");
    await save("/dyn/r6-m02/part-looks?quote=" + quote.public_id,
      { entry: "part-popup", look: { "dyn.popup_part.button_look": "soft" } }, "PUT");
    async function played(draft: RecordData) {
      const view = mountPlay(popup.public_id, { content, display_mode: "popup", ...draft }, fetch, funnel.public_id);
      view.click("screen");
      const { runtime } = await view.receiveFrame();
      const config = JSON.parse(runtime.getElementById("lg-config")!.textContent);
      return { runtime, section: config.sections.find((s: RecordData) => s.section_public_id === popup.public_id) };
    }
    // No look of its own: the funnel's Button look reaches the played pop-up, and its look pack draws it.
    const plain = await played({});
    expect(plain.section.dyn.popup_part).toEqual({ button_look: "soft" });
    expect(plain.runtime.querySelector('script[data-lg-dyn-pack="r6-p09"]')).not.toBeNull();
    // Its own key wins; the funnel fills only what it does not set.
    const own = await played({ dyn: { popup_part: { button_look: "outline", width: "s" } } });
    expect(own.section.dyn.popup_part).toEqual({ button_look: "outline", width: "s" });
  });

  it("FULL-FK: with no funnel picked, a pop-up opened from its funnel (quote_id) plays with that funnel's pop-up look", async () => {
    const quote = await save<Quote>("/quotes", { quote_name: "Pop-up look alone", activity: "quote_funnel", verticals: ["finance"] });
    await markNewerEngine(db, quote.funnels[0]!.public_id); // CR-S2-8: the funnel's pop-up look (part_looks) is a newer-engine feature
    const popup = await saveSection("Reminder", { display_mode: "popup" });
    await save("/dyn/r6-m02/part-looks?quote=" + quote.public_id,
      { entry: "part-popup", look: { "dyn.popup_part.width": "l" } }, "PUT");
    const view = mountPlay(popup.public_id, { content, display_mode: "popup" }, fetch, "");
    const root = view.document.createElement("div");
    root.setAttribute("data-insp-root", "");
    root.setAttribute("data-insp-quote-id", String(quote.id));
    view.document.querySelector('[data-studio-module="play"]')!.appendChild(root);
    view.click("screen");
    const { runtime } = await view.receiveFrame();
    const config = JSON.parse(runtime.getElementById("lg-config")!.textContent);
    expect(config.sections[0].dyn.popup_part).toEqual({ width: "l" });
  });

  it("starts on the edited screen and shows the following screen when the draft's five seconds expire", async () => {
    const quote = await save<Quote>("/quotes", { quote_name: "Middle screen", activity: "quote_funnel", verticals: ["finance"] });
    const funnel = quote.funnels[0]!, variant = funnel.variants[0]!;
    await markNewerEngine(db, funnel.public_id); // CR-S2-8: a timed screen (continue_timing) is a newer-engine feature
    const first = await saveSection("First"), edited = await saveSection("Wait", { continue_timing: timer(12) });
    const last = await saveSection("Last");
    await save("/variants/" + variant.public_id, { sections: [first, edited, last].map(s => ({ section_id: s.id })) }, "PUT");
    const view = mountPlay(edited.public_id, { content, continue_timing: timer(5), display_mode: "screen" }, fetch, funnel.public_id);
    view.click("screen");
    const { runtime } = await view.receiveFrame();
    vi.useFakeTimers();
    const visitor = await runVisitor(runtime);
    const visible = () => runtime.querySelectorAll("[data-lg-section]").filter(el => !el.hidden).map(el => el.getAttribute("data-lg-section-id"));
    expect(visible()).toEqual([edited.public_id]);
    await vi.advanceTimersByTimeAsync(4999);
    expect(visible()).toEqual([edited.public_id]);
    await vi.advanceTimersByTimeAsync(1);
    expect(visible()).toEqual([last.public_id]);
    expect(visitor.fetch).not.toHaveBeenCalled();
    expect(visitor.navigator.sendBeacon).not.toHaveBeenCalled();
  });

  it("runs a quote timer that goes to the next screen even when both section previews use the classic engine", async () => {
    const quote = await save<Quote>("/quotes", { quote_name: "Offer timer", activity: "quote_funnel", verticals: ["finance"] });
    const funnel = quote.funnels[0]!, variant = funnel.variants[0]!;
    await markOlderEngine(db, funnel.public_id); // the subject is a classic funnel; a new one is born on the newer engine
    const first = await saveSection("Offer"), next = await saveSection("Review");
    await save("/variants/" + variant.public_id, { sections: [{ section_id: first.id }, { section_id: next.id }] }, "PUT");
    // CR-S2-8 (S0 X24): a classic funnel with a quote timer can no longer be saved (the engine guard refuses it), but
    // stored ones keep drawing as today (§6 rule 5): the timer goes straight into the test database, as the save stores it.
    db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) SELECT id, 'variables', ? FROM leadgen_quotes WHERE public_id = ?")
      .run(JSON.stringify({ v: 1, calcs: [], samples: {},
        timers: [{ id: "t1", label: "Switch", start: first.public_id, seconds: 2, at_zero: "go_screen", at_zero_screen: next.public_id }] }), quote.public_id);
    const view = mountPlay(first.public_id, { content, display_mode: "screen" }, async (url, init) => {
      const reply = await fetch(url, init);
      if (url === api + "/sections/preview") {
        const { preview } = await reply.clone().json() as { preview: { events_html: string } };
        expect(miniDocument(preview.events_html).querySelector("script[data-lg-runtime-version]")).not.toBeNull();
      }
      return reply;
    }, funnel.public_id);
    view.click("screen");
    const { runtime } = await view.receiveFrame();
    vi.useFakeTimers();
    const visitor = await runVisitor(runtime);
    await vi.advanceTimersByTimeAsync(1999);
    expect(visitor.state().section_index).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(visitor.state().section_index).toBe(1);
    expect(visitor.fetch).not.toHaveBeenCalled();
    expect(visitor.navigator.sendBeacon).not.toHaveBeenCalled();
  });
});

const samplePage = '<!doctype html><html><head></head><body><div id="lg-funnel-root" data-lg-preview="1">' +
  '<main data-lg-mount><section data-lg-section></section><div data-lg-banners></div></main></div>' +
  '<script id="lg-config" type="application/json">{"sections":[{"section_public_id":"lgs_preview"}]}</script></body></html>';

it("keeps the events list local to the active frame and replaces its running screen on Pause", async () => {
  const view = mountPlay(null, { content }, async () => Response.json({ preview: { events_html: samplePage } }));
  // contract fn-preview "Answers while playing", L2-12
  expect(view.document.querySelectorAll("[data-play-controls] button").map(button => button.textContent))
    .toEqual(["Play from the start", "Ask me", "Use sample answers"]);
  expect(view.document.querySelector("[data-play-screen]")!.textContent).toBe("▶ Play");
  expect(view.document.querySelector("[data-play-pause]")!.textContent).toBe("Pause");
  expect(view.document.querySelector("[data-play-controls] p")).toBeNull();
  view.click("screen");
  const { sender, html } = await view.receiveFrame();
  const outer = view.frame()!;
  expect(outer.getAttribute("sandbox")).toBe("allow-scripts");
  const shell = miniDocument(outer.getAttribute("srcdoc")!);
  const policy = shell.querySelector('meta[http-equiv="Content-Security-Policy"]')!.getAttribute("content")!;
  for (const directive of ["connect-src 'none'", "frame-src about:", "form-action 'none'"]) expect(policy).toContain(directive);
  const old = shell.querySelector("iframe")!;
  const child = { postMessage: vi.fn() };
  Object.assign(old, { contentWindow: child });
  Object.assign(shell.body!, { replaceChild(replacement: MiniNode, previous: MiniNode) {
    shell.body!.removeChild(previous);
    shell.body!.appendChild(replacement);
  } });
  const parent = { postMessage: (data: unknown) => view.message({ source: sender, data }) };
  let relay!: (event: Message) => void;
  runInNewContext(shell.querySelector("script")!.textContent, { document: shell, window: {
    parent, addEventListener: (_: string, cb: typeof relay) => { relay = cb; },
  } });
  const event = { type: "lg-preview-event", events: [{ event_type: "section_view", section: "Loading" }] };
  view.message({ source: {}, data: event });
  relay({ source: {}, data: event });
  expect(view.document.querySelectorAll("[data-event-type]")).toHaveLength(0);
  relay({ source: child, data: { type: "lg-play-running" } });
  relay({ source: child, data: event });
  expect(view.document.querySelector('[data-event-type="section_view"]')!.textContent).toContain("Loading");
  view.click("pause");
  expect(sender.postMessage).toHaveBeenLastCalledWith("lg-play-pause", "*");
  relay({ source: parent, data: "lg-play-pause" });
  expect(child.postMessage).toHaveBeenCalledWith("lg-play-pause", "*");
  const live = parseDocument(html);
  live.querySelector("[data-lg-section]")!.innerHTML = "<p>Last painted step</p><textarea>Example</textarea>";
  live.querySelector("textarea")!.value = "Typed while playing";
  let freeze!: (event: Message) => void;
  const innerParent = { postMessage: (data: unknown) => relay({ source: child, data }) };
  runInNewContext(live.querySelectorAll("script").at(-1)!.textContent, { document: live, window: {
    parent: innerParent, addEventListener: (_: string, cb: typeof freeze) => { freeze = cb; },
  } });
  freeze({ source: innerParent, data: "lg-play-pause" });
  expect(old.parentNode).toBeNull();
  const still = shell.querySelector("iframe")!;
  expect(still.getAttribute("sandbox")).toBe("");
  const snapshot = miniDocument(still.getAttribute("srcdoc")!);
  expect(snapshot.querySelector("p")!.textContent).toBe("Last painted step");
  expect(snapshot.querySelector("textarea")!.textContent).toBe("Typed while playing");
  expect(snapshot.querySelector("script")).toBeNull();
  expect(view.status()).toBe("Paused");
  view.changes.get("change")!();
  expect(view.frame()).toBeNull();
  expect(view.document.getElementById("editor")).not.toBeNull();
  view.message({ source: sender, data: event });
  expect(view.document.querySelectorAll("[data-event-type]")).toHaveLength(1);
});

it("cancels loading on an inspector edit and discards the late runtime response", async () => {
  let release!: (value: Response) => void;
  const view = mountPlay(null, { content }, () => new Promise(resolve => { release = resolve; }));
  view.click("start");
  expect(view.requests).not.toHaveBeenCalled();
  expect(view.status()).toContain("Choose a funnel");
  view.click("screen");
  view.changes.get("changes")!();
  expect(view.requests.mock.calls[0]![1].signal!.aborted).toBe(true);
  release(Response.json({ preview: { events_html: samplePage } }));
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(view.frame()).toBeNull();
  expect(view.status()).toBe("");
});
