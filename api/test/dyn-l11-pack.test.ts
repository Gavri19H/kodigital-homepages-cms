import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createContext, runInContext } from "node:vm";
import ts from "typescript";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import type { LgDynEngineApi, LgDynRuntime } from "../src/public/leadgen/dynamic/client/hooks";
import { buildCellRequests, type EventContext } from "../src/public/leadgen/dynamic/l11/server/build";
import type { Cell, CellField, Connector } from "../src/public/leadgen/dynamic/l11/shared/model";
import { PRESETS } from "../src/public/leadgen/dynamic/l11/shared/presets";
import { projectConnectorsArea, type PublicConnectorsPlan } from "../src/public/leadgen/dynamic/l11/shared/project";
import { LG_DYN_PACK_MAX_BYTES, LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import {
  __resetDynamicRegistryForTests, dynComponents, dynOptionGroups, dynSectionFields, packsFor, usesDynamic,
} from "../src/public/leadgen/dynamic/registry";
import { DYN_READY_GLOBAL } from "../src/public/leadgen/dynamic/shared/actions";
import { DYN_MOMENTS } from "../src/public/leadgen/dynamic/shared/moments";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const golden = new URL("./fixtures/dyn-f-shell-golden/legacy.html", import.meta.url);
const plainConfig: LeadgenPublicConfig = JSON.parse(
  miniDocument(readFileSync(golden, "utf8")).getElementById("lg-config")!.textContent,
);
const isL11Pack = (name: string) => name === "l11" || name.startsWith("l11-");
const l11Packs = Object.keys(LG_DYN_PACKS).filter(isL11Pack);
const runtimeGlobal = "__LG_DYN__";
const legacyPixelGlobals = ["__lgOnEvent", "fbq"] as const;

beforeAll(ensureDynamicRegistered);
afterAll(__resetDynamicRegistryForTests);

function selectedPacks(config: LeadgenPublicConfig) {
  const { first, later } = packsFor(config);
  return [...first, ...later].filter(isL11Pack);
}

function withPlan(connectors: PublicConnectorsPlan): LeadgenPublicConfig {
  return { ...plainConfig, dyn: { quote: { connectors } } };
}

function bootPacks(config: LeadgenPublicConfig, names = selectedPacks(config), answers: Record<string, unknown> = {}) {
  const document = Object.assign(miniDocument("<html><head></head><body></body></html>"), { cookie: "", referrer: "" });
  const documentListeners = vi.spyOn(document, "addEventListener");
  const createElement = vi.spyOn(document, "createElement");
  const events = new EventTarget();
  const windowListeners = vi.fn(events.addEventListener.bind(events));
  const emit: LgDynRuntime["emit"] = (name, detail) => { events.dispatchEvent(new CustomEvent(name, { detail })); };
  const register = vi.fn<LgDynRuntime["register"]>();
  const loadPack = vi.fn<LgDynRuntime["loadPack"]>().mockResolvedValue(undefined);
  const fetch = vi.fn(async (_url: string, _init: { method: string; body: string }) => ({ ok: true }));
  const sendBeacon = vi.fn(() => true);
  const storage = new Map<string, string>();
  const ready: Record<string, unknown> = {};
  const globals = {
    [DYN_READY_GLOBAL]: ready,
    [runtimeGlobal]: { register, actions: Object.create(null), emit, vars: () => undefined, loadPack },
    document, location: new URL("https://quote.example/visit"), URL, AbortController, crypto: { randomUUID }, fetch, navigator: { sendBeacon },
    addEventListener: windowListeners, dispatchEvent: events.dispatchEvent.bind(events), CustomEvent, Blob, setTimeout, clearTimeout,
    sessionStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  };
  const legacyAccess = vi.fn();
  const pixel = vi.fn();
  for (const name of legacyPixelGlobals) {
    Object.defineProperty(globals, name, {
      get() { legacyAccess(name, "read"); return pixel; },
      set() { legacyAccess(name, "write"); },
    });
  }
  // The deferred scripts share the same window, including unqualified browser globals.
  const context = createContext(Object.assign(globals, { window: globals }));
  for (const name of names) {
    const pack = LG_DYN_PACKS[name]!;
    runInContext(pack.js, context, { filename: pack.file });
  }
  const hooks = register.mock.calls.find(([lane]) => lane === "l11")?.[1];
  if (!hooks?.boot) throw new Error("The generated L11 pack did not register a boot hook");
  const engine = { config, current: () => 0, sectionEl: () => null, answers: () => answers, goTo() {}, next() {} };
  for (const [, registered] of register.mock.calls) registered.boot?.(engine);
  return { document, location: globals.location, documentListeners, createElement, events, windowListeners,
    emit, hooks, loadPack, fetch, sendBeacon, legacyAccess, pixel, ready };
}

function expectNoScripts(page: ReturnType<typeof bootPacks>) {
  expect(page.document.querySelectorAll("script")).toHaveLength(0);
  expect(page.createElement.mock.calls.map(([tag]) => tag.toLowerCase())).not.toContain("script");
  expect(page.loadPack).not.toHaveBeenCalled();
}

it("ships the L11 pack and keeps each generated L11 asset ASCII and within its byte budget", () => {
  expect(LG_DYN_PACKS.l11).toBeDefined();
  for (const name of l11Packs) {
    const { js, bytes } = LG_DYN_PACKS[name]!;
    expect(Buffer.byteLength(js), name).toBe(bytes);
    expect(bytes, name).toBeLessThanOrEqual(LG_DYN_PACK_MAX_BYTES);
    expect(js, name).not.toMatch(/[^\x00-\x7f]/);
  }
});

it.each([0, 1])("reports only the section visible after boot restores index %i, then follows navigation immediately", async initial => {
  const document = miniDocument("<html><body><section></section><section hidden></section></body></html>");
  document.readyState = "loading";
  const elements = document.querySelectorAll("section") as (MiniNode & { lgShow(shown: boolean): void })[];
  const config = withPlan({ m: {} });
  config.sections = ["Goal", "Results"].map((name, index) => ({
    ...plainConfig.sections[0]!, headline: name, section_public_id: name, section_index: index, components: [],
  }));
  const context = createContext({ window: new EventTarget(), document, crypto: { randomUUID }, queueMicrotask });
  const runtime: LgDynRuntime = runInContext(LG_DYN_ENGINE_JS + "\nwindow.__LG_DYN__", context);
  const emit = runtime.emit = vi.fn<LgDynRuntime["emit"]>();
  runInContext(LG_DYN_PACKS.l11!.js, context);
  let current = initial;
  runtime.c("boot", {
    config, current: () => current, answers: () => ({}), sectionEl: (i: number) => elements[i],
    goTo() {}, next() {},
  } as unknown as LgDynEngineApi);

  // The engine calls lgShow before it updates the element's hidden attribute.
  function show(index: number) {
    current = index;
    elements.forEach((el, i) => {
      const visible = i === index;
      if (el.hidden === visible) el.lgShow(visible);
      el.hidden = !visible;
    });
  }
  const seen = (index: number) => ["screen_seen", {
    screen_id: config.sections[index]!.section_public_id, screen_name: config.sections[index]!.headline, position: index + 1,
  }];
  show(initial);
  const duringBoot = emit.mock.calls.slice();
  await Promise.resolve();
  expect(emit.mock.calls).toEqual([["quote_started", {}], seen(initial)]);
  expect(duringBoot).toEqual([["quote_started", {}]]);

  emit.mockClear();
  const next = 1 - initial;
  show(next);
  expect(emit.mock.calls.filter(([moment]) => moment === "screen_seen")).toEqual([seen(next)]);
  expect(emit.mock.calls.filter(([moment]) => moment === "time_on_screen")).toHaveLength(1);
});

it("uses the L1 formatter for account and pixel picks and sends the same choices and units to the Worker", async () => {
  const fb: Connector = { id: "fb", name: "Facebook", kind: "facebook",
    facebook: { pixel_ids: ["12345"], browser: true, server: true, api_version: "v20.0" } };
  const account: Connector = { id: "account", name: "App", kind: "app_account", app_account: { base_url: "https://app.example" } };
  const fields: CellField[] = [
    { name: "content_name", source: { template: "{{v:raw}} / {{v:goal}} / {{v:height}} / {{v:date}}", spans: {
      raw: { var: "answer:goal" }, goal: { var: "answer:goal", format: "words" },
      height: { var: "answer:height", format: "unit_visitor" }, date: { var: "ready:m_day", format: "date_md_long" },
    } } },
    { name: "order_id", source: { template: "{{v:id}}", spans: { id: { var: "ready:m_order", format: "dec2" } } } },
  ];
  const fbCell: Cell = { key: "fb-view", connector_id: fb.id, event: "ViewContent", fields, rules: {} };
  const appCell: Cell = { key: "register", connector_id: account.id, event: "", op: "register", rules: {},
    fields: [...fields, { name: "email", source: { const: "visitor@example.com" } }] };
  const plan = projectConnectorsArea({ v: 1, connectors: [fb, account], plan: [{ moment: "screen_seen", cells: [fbCell, appCell] }] })!;
  const config = withPlan(plan);
  config.sections = [{ ...config.sections[0]!, components: [
    { type: "ButtonAnswerGroup", question_id: "q1", question_key: "goal", internal_field: "goal_value", props: {}, choices: [
      { value: "build_strength", label: "Build strength", analytics_id: "strength" },
      { value: "stamina", label: "Improve stamina", analytics_id: "stamina" },
    ] },
    { type: "NumericInputQuestion", question_id: "q2", question_key: "height", internal_field: "height_cm", props: {},
      dyn: { units: { pair: "cm_ftin", base: "cm", alt: "in", factor: 1 / 2.54 } } },
  ] }];
  const names = packsFor(config).first.filter(name => name === "l1" || isL11Pack(name));
  const page = bootPacks(config, names, { goal_value: "build_strength", height_cm: 180 });
  page.ready["ready:unit_height_cm"] = "alt";
  page.emit("screen_seen", { day: "2027-03-01", order: 0 });
  await new Promise<void>(resolve => setImmediate(resolve));
  const expected = { content_name: "build_strength / Build strength / 5 ft 11 in / March 1", order_id: "0.00" };
  const calls = new Map(page.fetch.mock.calls.map(([url, init]) => [url, JSON.parse(init.body)]));
  expect(calls.get("https://app.example/auth/register")).toMatchObject(expected);
  expect(page.pixel).toHaveBeenCalledWith("trackSingle", "12345", "ViewContent", expected, { eventID: expect.any(String) });
  const post: EventContext = calls.get("/lg/dyn/events");
  expect(post.values["answer:goal"]).toBe("build_strength");
  expect(post.formatContexts?.["answer:goal"]?.choices).toEqual([{ value: "build_strength", label: "Build strength" }]);
  const [built] = await buildCellRequests(fb, fbCell, post);
  expect(JSON.parse(built!.body!).data[0].custom_data).toEqual(expected);
});

it("delivers the Amplitude and GA4 envelope IDs even when neither cell maps an ID field", async () => {
  const amp: Connector = { id: "amp", name: "Amplitude", kind: "web", preset: "amplitude" };
  const ga: Connector = { id: "ga", name: "GA4", kind: "web", preset: "ga4_server",
    web: { ...PRESETS.ga4_server.defaults, url: "https://ga.example/g/collect" } };
  const cell = (connector: Connector): Cell => ({ key: connector.id, connector_id: connector.id, event: "view", fields: [], rules: {} });
  const plan = projectConnectorsArea({ v: 1, connectors: [amp, ga], plan: [{ moment: "screen_seen", cells: [cell(amp), cell(ga)] }] })!;
  const config = withPlan(plan);
  const page = bootPacks(config, packsFor(config).first.filter(name => name === "l1" || isL11Pack(name)));
  Object.assign(page.ready, { "ready:visitor_id": "device-1", "ready:app_user_id": "account-1" });
  page.emit("screen_seen", {});
  const post: EventContext = JSON.parse(page.fetch.mock.calls[0]![1].body);
  const session = page.ready["ready:session_id"];
  expect(session).toEqual(expect.any(String));
  expect(post.values).toEqual({ "ready:device_id": "device-1", "ready:app_user_id": "account-1", "ready:session_id": session });
  const [event] = await buildCellRequests(amp, cell(amp), post, PRESETS.amplitude);
  expect(JSON.parse(event!.body!).events[0]).toMatchObject({ device_id: "device-1", user_id: "account-1" });
  const [collect] = await buildCellRequests(ga, cell(ga), post, PRESETS.ga4_server);
  expect(collect!.method).toBe("POST");
  expect(collect!.body).toBeUndefined();
  expect(Object.fromEntries(new URL(collect!.url).searchParams)).toMatchObject({ cid: session, "ep.session_id": session, uid: "account-1" });
});

it("reads the current page and referrer from L1 for connector picks and redacts test-link tokens", () => {
  const config = withPlan({ m: { screen_seen: [{ c: "s", k: "links", v: ["ready:page_url", "ready:referrer"] }] } });
  const page = bootPacks(config, packsFor(config).first.filter(name => name === "l1" || isL11Pack(name)));
  page.location.search = "?utm_source=mail&lg_screen=next&lg_test=current-token";
  page.document.referrer = "https://source.example/?lg_test=referrer-token&campaign=signup";
  page.emit("screen_seen", {});
  const body = page.fetch.mock.calls[0]![1].body;
  expect(JSON.parse(body).values).toEqual({
    "ready:page_url": "https://quote.example/visit?utm_source=mail",
    "ready:referrer": "https://source.example/?lg_test=&campaign=signup",
  });
  expect(body).not.toMatch(/current-token|referrer-token/);
  expect(page.ready).not.toHaveProperty("ready:page_url");
  expect(page.ready).not.toHaveProperty("ready:referrer");
});

it("selects no L11 assets without a connectors plan and registers no part, option or section field", () => {
  expect(usesDynamic(plainConfig)).toBe(false);
  expect(selectedPacks(plainConfig)).toEqual([]);
  expect(selectedPacks({ ...plainConfig, dyn: { quote: {} } })).toEqual([]);
  for (const entries of [dynComponents(), dynOptionGroups(), dynSectionFields()]) {
    expect(entries.filter(entry => entry.lane === "l11")).toEqual([]);
  }
});

it("keeps even explicitly evaluated L11 assets dormant on a plain quote", async () => {
  const page = bootPacks(plainConfig, l11Packs);
  page.hooks.answer?.("k", "yes");
  page.emit("quote_started", {});
  page.events.dispatchEvent(new Event("pagehide"));
  await new Promise<void>(resolve => setImmediate(resolve));
  expect(page.windowListeners).not.toHaveBeenCalled();
  expect(page.documentListeners).not.toHaveBeenCalled();
  expectNoScripts(page);
  expect(page.fetch).not.toHaveBeenCalled();
  expect(page.sendBeacon).not.toHaveBeenCalled();
  expect(page.legacyAccess).not.toHaveBeenCalled();
});

it("posts both server cells together once per moment without loading a pixel or touching the legacy hooks", async () => {
  const plan: PublicConnectorsPlan = { m: {} };
  for (const moment of DYN_MOMENTS) {
    plan.m[moment] = [{ c: "s", k: moment + "-a" }, { c: "s", k: moment + "-b" }];
  }
  const page = bootPacks(withPlan(plan));
  // Boot emits quote_started. Drive the remaining moments through the same event target.
  for (const moment of DYN_MOMENTS) {
    if (moment !== "quote_started") page.emit(moment, { transaction_id: "txn-" + moment });
  }
  await new Promise<void>(resolve => setImmediate(resolve));
  page.events.dispatchEvent(new Event("pagehide"));
  const posts = page.fetch.mock.calls.map(([url, { method, body }]) => {
    const { envelope, cells } = JSON.parse(body);
    return { url, method, moment: envelope.moment, cells };
  });
  expect(posts).toEqual(DYN_MOMENTS.map(moment => ({
    url: "/lg/dyn/events", method: "POST", moment, cells: [moment + "-a", moment + "-b"],
  })));
  expectNoScripts(page);
  expect(page.sendBeacon).not.toHaveBeenCalled();
  expect(page.legacyAccess).not.toHaveBeenCalled();
});

it("leaves both legacy globals alone when a non-Facebook browser pixel runs", () => {
  const page = bootPacks(withPlan({
    gads: { tag_id: "AW-12345" },
    m: { purchase: [{ k: "google", c: "gads", e: "sale", f: [{ n: "transaction_id", s: { event: "event_id" } }] }] },
  }));
  page.emit("purchase", { transaction_id: "txn-google" });
  expect(page.document.querySelectorAll("script").map(script => script.getAttribute("src")))
    .toEqual(["https://www.googletagmanager.com/gtag/js?id=AW-12345"]);
  expect(page.legacyAccess).not.toHaveBeenCalled();
});

it("keeps the public and admin L11 modules independent of the legacy shell module", () => {
  const src = fileURLToPath(new URL("../src/", import.meta.url));
  const shell = join(src, "public/leadgen/serve.ts");
  for (const side of ["public", "admin"]) {
    const files = ts.sys.readDirectory(join(src, side, "leadgen/dynamic/l11"), [".ts"]);
    expect(files.length, side).toBeGreaterThan(0);
    for (const file of files) {
      const { importedFiles } = ts.preProcessFile(readFileSync(file, "utf8"), true, true);
      for (const { fileName } of importedFiles) {
        const { resolvedModule } = ts.resolveModuleName(fileName, file, { moduleResolution: ts.ModuleResolutionKind.Bundler }, ts.sys);
        expect(resolvedModule?.resolvedFileName, file + " imports " + fileName).not.toBe(shell);
      }
    }
  }
});
