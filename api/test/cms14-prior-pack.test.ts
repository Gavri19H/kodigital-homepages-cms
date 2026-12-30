// #14 Stream A: the l1-prior pack ("Show earlier answers in later boxes" + the ZIP part's fills on any screen),
// the shared ZIP lookup, and the packsFor line. The engine and every pack are compiled in memory from source and
// run against real rendered markup, as in fbc-5b-02-same-screen.test.ts. The page runs as a live (non-preview)
// visit so saved answers survive a reload, and the results request and beacons are captured as sent.
import { webcrypto } from "node:crypto";
import { setImmediate as tick } from "node:timers/promises";
import { createContext, runInContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { buildPublicConfig, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { __resetDynamicRegistryForTests, packsFor, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { LEADGEN_RUNTIME_JS } from "../src/public/leadgen/runtime/engine-bundle.generated";
import { renderVariantSectionsHtml } from "../src/public/leadgen/serve";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

let assets: Awaited<ReturnType<typeof buildDynamicRuntime>>;
beforeAll(async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
  assets = await buildDynamicRuntime(); // compile the sources in memory, including the new l1-prior pack
});
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });

const NOW = 1_765_000_000_000;
const proceed = (id: string): LeadgenComponentNode => ({ type: "ContinueButton", question_id: id, props: { label: "Continue" } });
const text = (id: string, field: string): LeadgenComponentNode =>
  ({ type: "FreeTextQuestion", question_id: id, internal_field: field, props: { label: field } });
const address = (id: string): LeadgenComponentNode =>
  ({ type: "AddressAutocompleteQuestion", question_id: id, internal_field: "addr", props: { label: "Address" } });
const dropdown = (id: string, field: string): LeadgenComponentNode => ({
  type: "DropdownQuestion", question_id: id, internal_field: field, answer_type: "enum", props: { label: field },
  choices: [{ value: "NY", label: "New York", analytics_id: "ny" }, { value: "TX", label: "Texas", analytics_id: "tx" }],
});
const zipPart = (maps: Record<string, unknown> | undefined, dyn?: Record<string, unknown>): LeadgenComponentNode => ({
  type: "ZIPInputQuestion", question_id: "q_zip", internal_field: "home_zip", answer_type: "string",
  props: { label: "ZIP", ...(maps && { maps }), ...(dyn && { dyn }) },
});
const newMaps = (fills: Record<string, string>) => ({ enabled: true, jobs: { validate: true }, fills });
const allFills = { city: "addr_city", state: "addr_state", zip: "addr_zip" };

type Reply = (zip: string) => Promise<Response>;
const found: Reply = async zip => Response.json(zip === "90210" ? { city: "Beverly Hills", state: "CA" } : { city: "New York", state: "NY" });

interface Options {
  /** The funnel setting: page settings carry dyn.prior_answers: true (default on). */
  setting?: boolean;
  /** Leave l1-prior out of the served packs while keeping the same page settings (the control run). */
  withoutPrior?: boolean;
  /** Shared sessionStorage, so a second visit is a reload of the first. */
  storage?: Map<string, string>;
  zip?: Reply;
  /** Hands the pack an engine whose answers() throws. */
  answersThrow?: boolean;
  /** Extra page-settings keys. */
  dyn?: Record<string, unknown>;
}

function pageConfig(screens: LeadgenComponentNode[][], setting = true, dyn?: Record<string, unknown>) {
  const resolved = makeResolved(screens.map((_, i) => ({ public_id: "lgs_screen_" + i, content_version: 1 })));
  resolved.quote.public_id = "lgq_01JF100000000000000000000Q";
  resolved.funnel.public_id = "lgf_01JF100000000000000000000F";
  resolved.variant.public_id = "lgn_01JF100000000000000000000V";
  screens.forEach((components, i) => {
    Object.assign(resolved.sections[i]!.section, {
      content_json: JSON.stringify({ components: [...components, proceed("next_" + i)] }), continue_mode: "button",
    });
  });
  const design = getFunnelDesign();
  const config = buildPublicConfig(resolved, design);
  // Stream C writes this key from the funnel row; the pack only reads the page settings.
  if (setting || dyn) {
    const own = (config as { dyn?: Record<string, unknown> }).dyn;
    Object.assign(config, { dyn: { ...own, ...dyn, ...(setting && { prior_answers: true }) } });
  }
  return { config, markup: renderVariantSectionsHtml(resolved.sections, design, null) };
}

async function open(screens: LeadgenComponentNode[][], options: Options = {}) {
  const { config, markup } = pageConfig(screens, options.setting ?? true, options.dyn);
  const document = miniDocument(`<html lang="en"><head></head><body>
    <main id="lg-funnel-root">${markup}</main>
    <script id="lg-config" type="application/json">${JSON.stringify(config)}</script></body></html>`);
  Object.assign(document, { readyState: "loading", activeElement: null, cookie: "", referrer: "" });
  const head = document.head!;
  Object.assign(head, { append: (node: MiniNode) => head.appendChild(node) });
  const createElement = document.createElement;
  const events: { type: string; target: MiniNode }[] = [];
  const shim = (el: MiniNode) => Object.assign(el, {
    ownerDocument: document, dataset: {}, type: el.getAttribute("type"),
    contains: (child: MiniNode) => el === child || el.all().includes(child),
    dispatchEvent: (event: Event) => { el.fire(event.type); return true; },
    after(next: MiniNode) {
      const parent = el.parentNode!;
      next.parentNode?.removeChild(next);
      parent.childNodes.splice(parent.childNodes.indexOf(el) + 1, 0, next);
      next.parentNode = parent;
    },
    replaceChild(next: MiniNode, old: MiniNode) {
      const index = el.childNodes.indexOf(old);
      el.removeChild(old);
      el.childNodes.splice(index, 0, next);
      next.parentNode = el;
    },
  });
  document.createElement = tag => {
    const node = shim(createElement(tag));
    Object.defineProperty(node, "id", {
      get: () => node.getAttribute("id") || "",
      set: (value: string) => node.setAttribute("id", value),
    });
    return node;
  };
  for (const el of document.root.all()) shim(el);
  for (const type of ["input", "change"]) document.addEventListener(type, ev => events.push({ type, target: ev.target }));

  const storage = options.storage ?? new Map<string, string>();
  const timers: (() => void)[] = [];
  const sent: { url: string; body: unknown }[] = [];
  const zipCalls: string[] = [];
  const reply = options.zip ?? found;
  const fetch = vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
    if (url.startsWith("/lg/dyn/l1/zip-town")) {
      zipCalls.push(url);
      return reply(new URL(url, "https://example.test").searchParams.get("zip") ?? "");
    }
    if (init?.method === "POST") sent.push({ url, body: JSON.parse(init.body ?? "null") });
    return Response.json(url === "/lg/ck" ? { sw: false } : { unfilled: true });
  });
  const crypto = {
    subtle: webcrypto.subtle,
    getRandomValues: <T extends ArrayBufferView>(bytes: T) => { new Uint8Array(bytes.buffer).fill(7); return bytes; },
    randomUUID: () => "00000000-0000-4000-8000-000000000007",
  };
  const window = Object.assign(new EventTarget(), {
    crypto, location: new URL("https://example.test/lg/target"), history: { replaceState() {}, pushState() {} },
    __LG_ATTEMPT_P__: { vid: config.funnel_variant_id, p: Promise.resolve({ funnel_attempt_id: "att_visit" }) },
    sessionStorage: {
      get length() { return storage.size; },
      key: (index: number) => Array.from(storage.keys())[index] ?? null,
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  });
  const warn = vi.fn();
  class FixedDate extends Date {
    constructor(...args: []) { super(...((args.length ? args : [NOW]) as [])); }
    static override now() { return NOW; }
  }
  const sandbox = createContext({
    window, document, location: window.location, crypto, navigator: { userAgent: "test", language: "en" }, fetch, Date: FixedDate,
    Node: { TEXT_NODE: 3 }, Element: MiniNode, HTMLElement: MiniNode, HTMLInputElement: MiniNode, HTMLSelectElement: MiniNode,
    CSS: { escape: String }, URL, URLSearchParams, TextEncoder, Event, CustomEvent, Blob, console: { ...console, warn }, queueMicrotask,
    addEventListener: window.addEventListener.bind(window), dispatchEvent: window.dispatchEvent.bind(window),
    performance: { now: () => 0 }, setTimeout: (fn: () => void) => timers.push(fn), clearTimeout() {}, requestAnimationFrame: () => 0,
    getComputedStyle: () => ({ direction: "ltr", getPropertyValue: () => "" }),
  });
  const packs = packsFor(config);
  const names = [...packs.first, ...packs.later].filter(name => !(options.withoutPrior && name === "l1-prior"));
  runInContext(usesDynamic(config) ? assets.engine.js : LEADGEN_RUNTIME_JS, sandbox);
  if (options.answersThrow) {
    runInContext(`(() => { const runtime = window.__LG_DYN__, register = runtime.register;
      runtime.register = (lane, hooks) => register(lane, lane !== "l1-prior" ? hooks : { ...hooks,
        boot: api => hooks.boot({ ...api, answers() { throw new Error("answers failed"); } }) });
    })()`, sandbox);
  }
  for (const name of names) runInContext(assets.packs[name]!.js, sandbox);
  document.root.fire("DOMContentLoaded");
  await tick();
  const root = document.getElementById("lg-funnel-root")!;
  expect(root.getAttribute("data-lg-ready")).toBe("1");
  expect(warn.mock.calls.filter(([lane]) => /^l1(?:-|$)/.test(String(lane)))).toEqual([]);

  const engine = () => (window as unknown as { __LG_ENGINE__: {
    getAnswers(): Record<string, unknown>; getState(): { section_index: number };
  } }).__LG_ENGINE__;
  const screen = (i: number) => document.querySelector(`[data-lg-index="${i}"]`)!;
  // The box the engine saves under this field: the same closest("[data-lg-field]") lookup as engine.ts handleInputEvent.
  const box = (i: number, field: string) =>
    screen(i).querySelectorAll("[data-lg-input]").find(el => el.closest("[data-lg-field]")?.getAttribute("data-lg-field") === field)!;
  async function settle() {
    for (let round = 0; round < 5; round++) {
      await tick();
      while (timers.length) timers.shift()!();
    }
    await tick();
  }
  return {
    config, names, document, storage, sent, zipCalls, fetch, events, screen, box, settle,
    answers: () => engine().getAnswers(),
    current: () => engine().getState().section_index,
    /** A visitor typing, then leaving the box (commits a change). */
    type(el: MiniNode, value: string) {
      el.value = value;
      el.fire("input");
      el.fire("change");
    },
    choose(el: MiniNode, value: string) {
      el.value = value;
      el.fire("change");
    },
    next(i: number) { screen(i).querySelector("[data-lg-continue]")!.click(); },
    /** Every box's shown value on a screen, in page order. */
    shown: (i: number) => screen(i).querySelectorAll("input, select").map(el => el.value),
    pagehide: () => window.dispatchEvent(new Event("pagehide")),
  };
}

const screen1 = [text("q_city1", "addr_city"), text("q_nick1", "nickname"), dropdown("q_state1", "addr_state")];
const screen2 = [address("q_addr2"), text("q_nick2", "nickname"), dropdown("q_state2", "addr_state")];

async function answerScreen1(options: Options = {}) {
  const page = await open([screen1, screen2, [text("q_last", "last_note")]], options);
  page.type(page.box(0, "addr_city"), "Austin");
  page.type(page.box(0, "nickname"), "Ace");
  page.choose(page.box(0, "addr_state"), "TX");
  page.next(0);
  await page.settle();
  expect(page.current()).toBe(1);
  return page;
}

// ---------------------------------------------------------------- A4 · the loader line

it("A4: names l1-prior only for page settings with prior_answers true, and leaves every other list as today", () => {
  const screens = [[text("q_a", "a")], [zipPart(newMaps({ city: "addr_city" }), { zip_town: { show_town_under: true } })]];
  const on = pageConfig(screens, true).config;
  const off = pageConfig(screens, false).config;
  expect(packsFor(on).first).toContain("l1-prior");
  const offPacks = packsFor(off);
  expect([...offPacks.first, ...offPacks.later]).not.toContain("l1-prior");
  // The setting only adds l1-prior to the first list; nothing else moves.
  const onPacks = packsFor(on);
  expect({ first: onPacks.first.filter(name => name !== "l1-prior"), later: onPacks.later }).toEqual(offPacks);
  for (const value of [false, "true", 1, null, undefined]) {
    const config = { ...off, dyn: { ...(off as { dyn?: object }).dyn, prior_answers: value } } as LeadgenPublicConfig;
    expect([...packsFor(config).first, ...packsFor(config).later]).not.toContain("l1-prior");
  }
  // A classic page stays classic and gets no packs at all.
  const classic = pageConfig([[text("q_a", "a")]], false).config;
  expect(usesDynamic(classic)).toBe(false);
  expect(packsFor(classic)).toEqual({ first: [], later: [] });
});

// ---------------------------------------------------------------- A1 · the repaint

it("A1: a later Address, text box and dropdown show the saved answers when their screen opens, and after a reload", async () => {
  const page = await answerScreen1();
  expect(page.names).toContain("l1-prior");
  expect(page.box(1, "addr_city").value).toBe("Austin");
  expect(page.box(1, "nickname").value).toBe("Ace");
  expect(page.box(1, "addr_state").value).toBe("TX");
  expect(page.box(1, "addr_street").value).toBe("");
  expect(page.answers()).toEqual({ addr_city: "Austin", nickname: "Ace", addr_state: "TX" });

  const reload = await open([screen1, screen2, [text("q_last", "last_note")]], { storage: page.storage });
  expect(reload.current()).toBe(1);
  expect(reload.box(1, "addr_city").value).toBe("Austin");
  expect(reload.box(1, "nickname").value).toBe("Ace");
  expect(reload.box(1, "addr_state").value).toBe("TX");
  expect(reload.answers()).toEqual({ addr_city: "Austin", nickname: "Ace", addr_state: "TX" });
});

it("A1 refuse: without the pack (setting off) the later boxes open empty, on the classic engine as today", async () => {
  const page = await answerScreen1({ setting: false });
  expect(page.names).toEqual([]);
  expect(page.box(1, "addr_city").value).toBe("");
  expect(page.box(1, "nickname").value).toBe("");
  expect(page.box(1, "addr_state").value).toBe("");
  expect(page.answers()).toEqual({ addr_city: "Austin", nickname: "Ace", addr_state: "TX" });
});

it("A1 refuse: saved answers, beacons and the results request are identical with and without the pack", async () => {
  async function run(withoutPrior: boolean) {
    const page = await answerScreen1({ withoutPrior });
    page.next(1);
    await page.settle();
    page.type(page.box(2, "last_note"), "done");
    page.next(2);
    await page.settle();
    page.pagehide();
    await page.settle();
    return page;
  }
  const control = await run(true);
  const page = await run(false);
  expect(control.box(1, "addr_city").value).toBe("");
  expect(page.box(1, "addr_city").value).toBe("Austin");
  expect(page.sent.some(({ url }) => url === "/lg/auction")).toBe(true);
  expect(page.sent.filter(({ url }) => url !== "/lg/auction").length).toBeGreaterThan(0);
  expect(page.sent).toEqual(control.sent);
  expect(page.answers()).toEqual(control.answers());
  expect([...page.storage]).toEqual([...control.storage]);
  // The repaint fires no input or change event: the only events are the visitor's own.
  expect(page.events.map(({ type, target }) => [type, target.getAttribute("data-lg-field") ?? target.closest("[data-lg-field]")?.getAttribute("data-lg-field")]))
    .toEqual(control.events.map(({ type, target }) => [type, target.getAttribute("data-lg-field") ?? target.closest("[data-lg-field]")?.getAttribute("data-lg-field")]));
});

it("A1 refuse: never overwrites the box being typed in; the same re-entry repaints a box that is not focused", async () => {
  const page = await answerScreen1();
  const city = page.box(1, "addr_city");
  const nickname = page.box(1, "nickname");
  city.value = "Dal"; // typed, not yet committed
  nickname.value = "";
  Object.assign(page.document, { activeElement: city });
  const section = page.screen(1) as MiniNode & { lgShow(shown: boolean): void };
  section.lgShow(true); // the engine's own screen-enter call
  expect(city.value).toBe("Dal");
  expect(nickname.value).toBe("Ace");
  expect(page.answers()).toEqual({ addr_city: "Austin", nickname: "Ace", addr_state: "TX" });
});

it("A1 refuse: a dropdown with an unknown saved value stays on its placeholder", async () => {
  const page = await open([[text("q_s", "addr_state")], [dropdown("q_state2", "addr_state")]]);
  page.type(page.box(0, "addr_state"), "Ohio");
  page.next(0);
  await page.settle();
  expect(page.current()).toBe(1);
  const select = page.box(1, "addr_state");
  expect(select.value).toBe("");
  // The option the list shows, not the "selected" attribute of the markup: since T455.1 the engine itself draws stored answers on a screen that
  // opens, and for one the list doesn't offer it goes back to the placeholder. A list without any shown option gives [false, false, false].
  expect(select.selectedIndex).toBe(0);
  expect(select.querySelectorAll("option").map(option => [option.value, option.selected])).toEqual([["", true], ["NY", false], ["TX", false]]);
  expect(page.answers()).toEqual({ addr_state: "Ohio" });
});

it("A1: a masked phone keeps its scaffold and an amount box shows its formatted value with the same saved number", async () => {
  const phone = (id: string): LeadgenComponentNode => ({
    type: "PhoneInputQuestion", question_id: id, internal_field: "phone", props: { label: "Phone", phone_format: { mask: { pattern: "(3) 3-4" } } },
  });
  const amount = (id: string): LeadgenComponentNode => ({
    type: "CurrencyInputQuestion", question_id: id, internal_field: "price", props: { label: "Price", dyn: { input_look: { format: "thousands" } } },
  });
  async function run(withoutPrior: boolean) {
    const page = await open([[phone("q_p1"), amount("q_a1")], [phone("q_p2"), amount("q_a2")]], { withoutPrior });
    page.type(page.box(0, "phone"), "5551234567");
    const proxy = (i: number) => page.screen(i).querySelectorAll(".lg-currency input").find(el => !el.hasAttribute("data-lg-input"))!;
    Object.assign(proxy(0), { selectionStart: 6, setSelectionRange() {} }); // caret support mini-dom lacks
    proxy(0).value = "250000";
    proxy(0).fire("input");
    proxy(0).fire("change");
    page.next(0);
    await page.settle();
    expect(page.current()).toBe(1);
    return { page, phone: page.box(1, "phone"), amount: proxy(1) };
  }
  const control = await run(true);
  const { page, phone: phoneBox, amount: amountBox } = await run(false);
  expect(page.names).toEqual(expect.arrayContaining(["l1-inputs", "l1-prior"]));
  expect(phoneBox.getAttribute("data-lg-mask-scaffold")).toBe("(___) ___-____");
  expect(phoneBox.value).toBe(control.phone.value);
  expect(amountBox.value).toBe("250,000");
  expect(amountBox.value).toBe(control.amount.value);
  expect(page.box(1, "price").value).toBe("250000");
  expect(page.answers()).toEqual(control.page.answers());
  expect(page.answers().price).toBe(control.page.answers().price);
});

it("A1 refuse: with api.answers throwing, the screen opens exactly as without the pack", async () => {
  const control = await answerScreen1({ withoutPrior: true });
  const page = await answerScreen1({ answersThrow: true });
  expect(page.names).toContain("l1-prior");
  expect(page.shown(1)).toEqual(control.shown(1));
  expect(page.box(1, "addr_city").value).toBe("");
  expect(page.answers()).toEqual(control.answers());
});

// ---------------------------------------------------------------- A2 · the ZIP fill

const zipFunnel = (maps: Record<string, unknown> | undefined, later: LeadgenComponentNode[] = [address("q_addr2")]) =>
  [[zipPart(maps)], later];

it("A2: a found ZIP fills the picked City, State and ZIP boxes on a later screen, records them, and refills on a new ZIP", async () => {
  const page = await open(zipFunnel(newMaps(allFills)));
  const zip = page.box(0, "home_zip");
  page.type(zip, "10001");
  await page.settle();
  expect(page.zipCalls).toEqual(["/lg/dyn/l1/zip-town?zip=10001"]);
  expect([page.box(1, "addr_city").value, page.box(1, "addr_state").value, page.box(1, "addr_zip").value]).toEqual(["New York", "NY", "10001"]);
  expect(page.box(1, "addr_street").value).toBe("");
  expect(page.answers()).toMatchObject({ home_zip: "10001", addr_city: "New York", addr_state: "NY", addr_zip: "10001" });
  // One change event per target per ZIP change.
  const fills = () => page.events.filter(({ type, target }) => type === "change" && target !== zip).length;
  expect(fills()).toBe(3);

  page.type(zip, "90210");
  await page.settle();
  expect([page.box(1, "addr_city").value, page.box(1, "addr_state").value, page.box(1, "addr_zip").value]).toEqual(["Beverly Hills", "CA", "90210"]);
  expect(page.answers()).toMatchObject({ home_zip: "90210", addr_city: "Beverly Hills", addr_state: "CA", addr_zip: "90210" });
  expect(page.zipCalls).toHaveLength(2);
  expect(fills()).toBe(6);
  page.next(0);
  await page.settle();
  expect(page.box(1, "addr_city").value).toBe("Beverly Hills");
});

it("A2: fills a State dropdown with a matching option, and reads the old editor's flat names", async () => {
  const page = await open(zipFunnel(newMaps({ state: "addr_state" }), [dropdown("q_state2", "addr_state")]));
  page.type(page.box(0, "home_zip"), "10001");
  await page.settle();
  expect(page.box(1, "addr_state").value).toBe("NY");
  expect(page.answers()).toMatchObject({ addr_state: "NY" });

  const old = await open(zipFunnel({ validate_zip: true, enable_autocomplete: true, autofill_city: "addr_city" }));
  old.type(old.box(0, "home_zip"), "10001");
  await old.settle();
  expect(old.box(1, "addr_city").value).toBe("New York");
  expect(old.answers()).toMatchObject({ addr_city: "New York" });
});

it("A2 refuse: no request for a 4-digit ZIP, a ZIP part without fills, or Maps off", async () => {
  const short = await open(zipFunnel(newMaps(allFills)));
  short.type(short.box(0, "home_zip"), "1000");
  await short.settle();
  for (const maps of [newMaps({}), { enabled: true, jobs: { validate: true } }, undefined, { ...newMaps(allFills), enabled: false }]) {
    const page = await open(zipFunnel(maps));
    expect(page.names).toContain("l1-prior");
    page.type(page.box(0, "home_zip"), "10001");
    await page.settle();
    expect(page.zipCalls).toEqual([]);
    expect(page.box(1, "addr_city").value).toBe("");
  }
  expect(short.zipCalls).toEqual([]);
  expect(short.box(1, "addr_city").value).toBe("");
});

it.each([
  ["a 400 for an invalid ZIP", async () => Response.json({}, { status: 400 })],
  ["a 200 with no town", async () => Response.json({})],
  ["a network error", async () => { throw new TypeError("offline"); }],
] as const)("A2 refuse: %s fills nothing", async (_name, reply) => {
  const page = await open(zipFunnel(newMaps(allFills)), { zip: reply });
  page.type(page.box(0, "home_zip"), "10001");
  await page.settle();
  expect(page.zipCalls).toHaveLength(1);
  expect(page.shown(1).every(value => value === "")).toBe(true);
  expect(page.answers()).toEqual({ home_zip: "10001" });
});

it("A2 refuse: a slow 10001 answer arriving after 90210 was typed fills nothing", async () => {
  let finish!: (response: Response) => void;
  const page = await open(zipFunnel(newMaps(allFills)), {
    zip: zip => zip === "10001" ? new Promise<Response>(resolve => { finish = resolve; }) : found(zip),
  });
  const zip = page.box(0, "home_zip");
  page.type(zip, "10001");
  await page.settle();
  page.type(zip, "90210");
  await page.settle();
  expect(page.box(1, "addr_city").value).toBe("Beverly Hills");
  finish(Response.json({ city: "New York", state: "NY" }));
  await page.settle();
  expect([page.box(1, "addr_city").value, page.box(1, "addr_state").value, page.box(1, "addr_zip").value]).toEqual(["Beverly Hills", "CA", "90210"]);
  expect(page.answers()).toMatchObject({ home_zip: "90210", addr_city: "Beverly Hills", addr_state: "CA", addr_zip: "90210" });
});

it("A2 refuse: a fill name that is not a valid selector fills nothing and does not throw", async () => {
  const page = await open(zipFunnel(newMaps({ city: 'bad"]field', state: "addr_state" })));
  page.type(page.box(0, "home_zip"), "10001");
  await page.settle();
  expect(page.box(1, "addr_city").value).toBe("");
  expect(page.box(1, "addr_state").value).toBe("NY");
  expect(page.answers()).toEqual({ home_zip: "10001", addr_state: "NY" });
});

it("A2 refuse (review #285): a State dropdown with no matching option keeps the visitor's answer", async () => {
  const page = await open(zipFunnel(newMaps({ state: "addr_state" }), [dropdown("q_state2", "addr_state")]));
  const state = page.box(1, "addr_state");
  page.choose(state, "TX");
  await page.settle();
  const before = page.events.filter(({ type, target }) => type === "change" && target === state).length;
  page.type(page.box(0, "home_zip"), "90210"); // the town is in "CA": the dropdown lists only NY and TX
  await page.settle();
  expect(page.zipCalls).toEqual(["/lg/dyn/l1/zip-town?zip=90210"]);
  expect(state.value).toBe("TX");
  expect(page.answers()).toMatchObject({ home_zip: "90210", addr_state: "TX" });
  expect(page.events.filter(({ type, target }) => type === "change" && target === state)).toHaveLength(before);
});

it("A2 (review #285, Tal): a State dropdown takes the option that lists the full name or the code, ignoring case", async () => {
  const states = (id: string, choices: { value: string; label: string }[]): LeadgenComponentNode => ({
    type: "DropdownQuestion", question_id: id, internal_field: "addr_state", answer_type: "enum", props: { label: "State" },
    choices: choices.map(choice => ({ ...choice, analytics_id: choice.value.toLowerCase().replace(/\W/g, "") })),
  });
  // full names: matched on the shown text, with a value that is neither form
  const named = await open(zipFunnel(newMaps({ state: "addr_state" }), [states("q_s", [
    { value: "st_ny", label: "New York" }, { value: "st_ca", label: "CALIFORNIA" }])]));
  named.type(named.box(0, "home_zip"), "90210");
  await named.settle();
  expect(named.box(1, "addr_state").value).toBe("st_ca");
  expect(named.answers()).toMatchObject({ addr_state: "st_ca" });
  // full names as values
  const valued = await open(zipFunnel(newMaps({ state: "addr_state" }), [states("q_s", [
    { value: "New York", label: "New York" }, { value: "California", label: "California" }])]));
  valued.type(valued.box(0, "home_zip"), "90210");
  await valued.settle();
  expect(valued.answers()).toMatchObject({ addr_state: "California" });
  // codes, lower case
  const coded = await open(zipFunnel(newMaps({ state: "addr_state" }), [states("q_s", [
    { value: "ny", label: "NY" }, { value: "ca", label: "CA" }])]));
  coded.type(coded.box(0, "home_zip"), "90210");
  await coded.settle();
  expect(coded.answers()).toMatchObject({ addr_state: "ca" });
});

it("A2 refuse (review #285): two ZIP parts that fill each other stop after one fill; each records once", async () => {
  const zipOf = (id: string, field: string, other: string): LeadgenComponentNode => ({
    type: "ZIPInputQuestion", question_id: id, internal_field: field, answer_type: "string",
    props: { label: field, maps: newMaps({ zip: other }) },
  });
  const page = await open([[zipOf("q_home", "home_zip", "work_zip")], [zipOf("q_work", "work_zip", "home_zip")]]);
  const home = page.box(0, "home_zip");
  const work = page.box(1, "work_zip");
  page.type(home, "10001");
  await page.settle();
  const changes = (el: MiniNode) => page.events.filter(({ type, target }) => type === "change" && target === el).length;
  expect(work.value).toBe("10001");
  expect([changes(home), changes(work)]).toEqual([1, 1]);
  expect(page.zipCalls).toEqual(["/lg/dyn/l1/zip-town?zip=10001"]);
  expect(page.answers()).toMatchObject({ home_zip: "10001", work_zip: "10001" });
});

// ---------------------------------------------------------------- A3 · one shared ZIP lookup

it("A3: with Show the town and fills both on, one ZIP change makes one request; the town line still reads New York, NY", async () => {
  let finish!: (response: Response) => void;
  const page = await open([[zipPart(newMaps(allFills), { zip_town: { show_town_under: true } })], [address("q_addr2")]], {
    zip: () => new Promise<Response>(resolve => { finish = resolve; }),
  });
  expect(page.names).toEqual(expect.arrayContaining(["l1-inputs", "l1-prior"]));
  const zip = page.box(0, "home_zip");
  zip.value = "10001";
  zip.fire("input");
  await page.settle(); // the town line's debounce asks first
  zip.fire("change"); // the fill asks while that request is still out
  await page.settle();
  finish(Response.json({ city: "New York", state: "NY" }));
  await page.settle();
  expect(page.zipCalls).toEqual(["/lg/dyn/l1/zip-town?zip=10001"]);
  expect(page.screen(0).querySelector(".lg-helper")?.textContent).toBe("New York, NY");
  expect([page.box(1, "addr_city").value, page.box(1, "addr_state").value]).toEqual(["New York", "NY"]);
  expect(page.events.filter(({ type, target }) => type === "change" && target !== zip)).toHaveLength(3);
});
