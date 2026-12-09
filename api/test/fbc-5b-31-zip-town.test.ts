import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { GOOGLE_MAPS_SERVER_KEY, validateAddress, ZIP_CACHE_NAMESPACE } from "../src/leadgen/maps";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { buildPublicConfig, projectSectionComponents, type PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import * as l1 from "../src/public/leadgen/dynamic/l1";
import { __resetDynamicRegistryForTests, packsFor, registerDynamicLanes, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { renderVariantSectionsHtml } from "../src/public/leadgen/serve";
import { makeKvStub, makeResolved } from "./helpers/leadgen-analytics-harness";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { addSite, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const path = "/lg/dyn/l1/zip-town";
const showTown = { zip_town: { show_town_under: true } };
const newYork = { city: "New York", state: "NY" };
const beverlyHills = { city: "Beverly Hills", state: "CA" };
const ip = "192.0.2.1";
let sqlite: SqliteDb;
let classicHtml: string;

function question(dyn?: Record<string, unknown>, props?: Record<string, unknown>): LeadgenComponentNode {
  return {
    type: "ZIPInputQuestion", question_id: "q_zip", question_key: "home_zip", internal_field: "postal",
    answer_type: "string", required: true, props: { ...props, ...(dyn && { dyn }) },
  };
}

function screen(node: LeadgenComponentNode) {
  const resolved = makeResolved(["zip", "next"].map(public_id => ({ public_id, content_version: 1 })));
  resolved.quote.public_id = "lgq_01JF100000000000000000000Q";
  resolved.funnel.public_id = "lgf_01JF100000000000000000000F";
  resolved.variant.public_id = "lgn_01JF100000000000000000000V";
  Object.assign(resolved.sections[0]!.section, {
    continue_mode: "button", content_json: JSON.stringify({ components: [node, { type: "ContinueButton", question_id: "next" }] }),
  });
  const design = getFunnelDesign();
  return { html: renderVariantSectionsHtml(resolved.sections, design, null), config: buildPublicConfig(resolved, design) };
}

beforeAll(() => {
  __resetDynamicRegistryForTests();
  vi.stubGlobal("__LG_DYN_LANES_OFF__", true);
  classicHtml = screen(question()).html;
  vi.unstubAllGlobals();
  registerDynamicLanes([l1]);
  sqlite = createDb("0084");
  addSite(sqlite, "zip", "ZIP lookup", "health");
  sqlite.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('zip', 'zip.example', 'active')").run();
});
afterAll(() => { sqlite.close(); __resetDynamicRegistryForTests(); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); vi.restoreAllMocks(); });

function route(withKey = true) {
  const { kv, store } = makeKvStub();
  const bindings = { ...env(sqlite), CACHE: kv, ...(withKey && { [GOOGLE_MAPS_SERVER_KEY]: "test-only" }) };
  const get = (url: string) => leadgenPublicRouter.request("https://zip.example" + url, {
    headers: { "CF-Connecting-IP": ip, "User-Agent": "Mozilla/5.0" },
  }, bindings);
  return { get, store, bindings };
}

function geocode() {
  return Response.json({ results: [{ address_components: [
    { types: ["locality"], long_name: newYork.city },
    { types: ["administrative_area_level_1"], long_name: "New York", short_name: newYork.state },
    { types: ["postal_code"], long_name: "10001" },
    { types: ["route"], long_name: "Broadway" },
  ] }] });
}

it("returns only city and state from one Maps check and warms the existing validation cache", async () => {
  const api = route();
  const google = vi.fn().mockResolvedValue(geocode());
  vi.stubGlobal("fetch", google);
  const res = await api.get(path + "?zip=10001");
  expect(res.status).toBe(200);
  expect(res.headers.get("Cache-Control")).toBe("no-store");
  expect(await res.json()).toEqual(newYork);
  expect(await validateAddress(api.bindings, { zip: "10001" })).toMatchObject({ ...newYork, cached: true });
  expect(google).toHaveBeenCalledTimes(1);
  expect(new URL(google.mock.calls[0]![0]).searchParams.get("address")).toBe("10001");
});

it("reads a ZIP already cached by Maps without a Google request", async () => {
  const api = route();
  api.store.set(ZIP_CACHE_NAMESPACE + "90210", JSON.stringify(beverlyHills));
  const google = vi.fn();
  vi.stubGlobal("fetch", google);
  expect(await (await api.get(path + "?zip=90210")).json()).toEqual(beverlyHills);
  expect(google).not.toHaveBeenCalled();
});

it("returns empty JSON for a missing server key and rejects malformed or missing ZIPs before geocoding", async () => {
  const google = vi.fn();
  vi.stubGlobal("fetch", google);
  const api = route();
  for (const query of ["", "?zip=", "?zip=1000", "?zip=100001", "?zip=1A001", "?zip=%2010001", "?address=10001"]) {
    const res = await api.get(path + query);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({});
  }
  const noKey = await route(false).get(path + "?zip=10001");
  expect(noKey.status).toBe(200);
  expect(await noKey.json()).toEqual({});
  expect(google).not.toHaveBeenCalled();
});

it("returns empty JSON for an unresolved ZIP or an unavailable geocoder", async () => {
  const google = vi.fn()
    .mockResolvedValueOnce(Response.json({ results: [] }))
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(Response.json({ results: [null] }));
  vi.stubGlobal("fetch", google);
  const api = route();
  for (const zip of ["00000", "10001", "02108"]) {
    const res = await api.get(path + "?zip=" + zip);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({});
  }
  expect(google).toHaveBeenCalledTimes(3);
});

it("applies the live LeadGen IP limit before the Maps check", async () => {
  const api = route();
  vi.spyOn(Date, "now").mockReturnValue(60_000);
  api.store.set("lg_rl:" + ip + ":1", "120");
  const google = vi.fn();
  vi.stubGlobal("fetch", google);
  const res = await api.get(path + "?zip=10001");
  expect(res.status).toBe(429);
  expect(await res.json()).toEqual({});
  expect(google).not.toHaveBeenCalled();
});

it("accepts the boolean setting on ZIP alone and selects the existing inputs pack", () => {
  const zip = question(showTown);
  expect(validateSectionContent({ components: [zip] }).errors).toEqual([]);
  expect(projectSectionComponents([zip])[0]!.dyn).toEqual(showTown);
  expect(packsFor(screen(zip).config)).toEqual({ first: ["l1-inputs"], later: [] });
  for (const invalid of [question({ zip_town: { show_town_under: "yes" } }), question({ zip_town: { unknown: true } }),
    { ...zip, type: "FreeTextQuestion" as const }]) {
    expect(validateSectionContent({ components: [invalid] }).ok).toBe(false);
    expect(projectSectionComponents([invalid])[0]!.dyn).toBeUndefined();
  }
});

type Hooks = { decorateComponent(part: PublicSectionComponent, host: MiniNode): void };
type Engine = { getAnswers(): Record<string, unknown>; getState(): { section_index: number } };

async function visit(node: LeadgenComponentNode) {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const { html, config } = screen(node);
  const doc = miniDocument("<main>" + html + "</main>");
  const input = doc.querySelector("input[data-lg-input]")!;
  const box = input.closest(".lg-field-box") ?? input;
  // MiniNode implements appendChild, but lacks the native sibling insertion method.
  Object.assign(box, { after(line: MiniNode) {
    const parent = box.parentNode!;
    parent.childNodes.splice(parent.childNodes.indexOf(box) + 1, 0, line);
    line.parentNode = parent;
  } });
  const win = { __LG_ENGINE__: undefined as Engine | undefined };
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("location", new URL("https://zip.example/"));
  for (const name of ["Element", "HTMLElement", "HTMLInputElement"]) vi.stubGlobal(name, MiniNode);
  const { LgEngine } = await vi.importActual<{
    LgEngine: new (root: MiniNode, cfg: typeof config, preview: boolean) => { init(): Promise<void> };
  }>("../src/public/leadgen/runtime/engine");
  await new LgEngine(doc.querySelector("main")!, config, true).init();
  const original = doc.root.innerHTML;
  const { hooks } = await vi.importActual<{ hooks: Hooks }>("../src/public/leadgen/dynamic/l1/client/inputs");
  const part = config.sections[0]!.components[0]!;
  const host = doc.querySelector('[data-question-id="q_zip"]')!;
  hooks.decorateComponent(part, host);
  hooks.decorateComponent(part, host);
  return {
    doc, html, config, original, input, box, engine: win.__LG_ENGINE__!,
    line: () => doc.querySelector(".lg-helper"),
    edit(value: string) { input.value = value; input.fire("input"); },
    next: () => doc.querySelector("[data-lg-continue]")!.click(),
  };
}

it("leaves classic ZIP markup, pack selection and typing intact when the key is absent or off", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  for (const dyn of [undefined, { zip_town: {} }, { zip_town: { show_town_under: false } }]) {
    const page = await visit(question(dyn));
    expect(page.html).toBe(classicHtml);
    expect(usesDynamic(page.config)).toBe(false);
    expect(packsFor(page.config)).toEqual({ first: [], later: [] });
    expect(page.doc.root.innerHTML).toBe(page.original);
    page.edit("10001");
    await vi.advanceTimersByTimeAsync(1000);
    expect(page.line()).toBeNull();
    expect(page.engine.getAnswers()).toEqual({ postal: "10001" });
  }
  expect(fetch).not.toHaveBeenCalled();
});

it("debounces complete ZIPs, shows the real route's town under the icon box, and clears it immediately on edit", async () => {
  const api = route();
  const google = vi.fn(geocode);
  const lookup = vi.fn(api.get);
  vi.stubGlobal("fetch", (url: string) => url.startsWith("/lg/dyn/") ? lookup(url) : google());
  const page = await visit(question(showTown, { icon: "location", helper: "Five digits" }));
  expect(page.box.classList.contains("lg-field-box")).toBe(true);
  for (const zip of ["1", "10", "100", "1000", "1000x"]) {
    page.edit(zip);
    await vi.advanceTimersByTimeAsync(1000);
  }
  page.edit("90210");
  page.edit("10001");
  page.input.fire("change");
  expect(lookup).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1000);
  expect(lookup.mock.calls).toEqual([[path + "?zip=10001"]]);
  expect(google).toHaveBeenCalledTimes(1);
  const line = page.line()!;
  expect(line.textContent).toBe("New York, NY");
  expect(line.hidden).toBe(false);
  const siblings = page.box.parentNode!.children;
  expect(siblings[siblings.indexOf(page.box) + 1]).toBe(line);
  expect(page.engine.getAnswers()).toEqual({ postal: "10001" });
  page.edit("02108");
  expect(page.line()?.textContent ?? "").toBe("");
  page.edit("1000");
  expect(line.textContent).toBe("");
  expect(page.input.value).toBe("1000");
  await vi.advanceTimersByTimeAsync(1000);
  expect(lookup).toHaveBeenCalledTimes(1);
});

it("ignores a slow earlier response and displays the newer town as plain text", async () => {
  let finish!: (response: Response) => void;
  const slow = new Promise<Response>(resolve => { finish = resolve; });
  const literal = "Beverly <Hills> & Park";
  const lookup = vi.fn().mockReturnValueOnce(slow).mockResolvedValueOnce(Response.json({ city: literal, state: "CA" }));
  vi.stubGlobal("fetch", lookup);
  const page = await visit(question(showTown));
  page.edit("10001");
  await vi.advanceTimersByTimeAsync(1000);
  page.edit("90210");
  await vi.advanceTimersByTimeAsync(1000);
  const line = page.line()!;
  expect(line.textContent).toBe(literal + ", CA");
  expect(line.children).toHaveLength(0);
  finish(Response.json(newYork));
  await vi.advanceTimersByTimeAsync(0);
  expect(line.textContent).toBe(literal + ", CA");
  expect(page.engine.getAnswers()).toEqual({ postal: "90210" });
  expect(lookup).toHaveBeenCalledTimes(2);
});

it("allows Continue while the current ZIP lookup is still pending", async () => {
  let finish!: (response: Response) => void;
  const lookup = vi.fn(() => new Promise<Response>(resolve => { finish = resolve; }));
  vi.stubGlobal("fetch", lookup);
  const page = await visit(question(showTown));
  page.edit("02108");
  await vi.advanceTimersByTimeAsync(1000);
  expect(lookup).toHaveBeenCalledTimes(1);
  page.next();
  expect(page.engine.getState().section_index).toBe(1);
  finish(Response.json({ city: "Boston", state: "MA" }));
  await vi.advanceTimersByTimeAsync(0);
  expect(page.engine.getAnswers()).toEqual({ postal: "02108" });
});

it.each([
  ["no town", () => Promise.resolve(Response.json({}))],
  ["incomplete town", () => Promise.resolve(Response.json({ state: "NY" }))],
  ["rate limit", () => Promise.resolve(Response.json(newYork, { status: 429 }))],
  ["offline", () => Promise.reject(new Error("offline"))],
] as const)("keeps Continue available and the ZIP answer intact after %s", async (_name, reply) => {
  const lookup = vi.fn(reply);
  vi.stubGlobal("fetch", lookup);
  const page = await visit(question(showTown));
  page.edit("02108");
  await vi.advanceTimersByTimeAsync(1000);
  expect(lookup).toHaveBeenCalledTimes(1);
  expect(page.line()?.textContent ?? "").toBe("");
  page.next();
  expect(page.engine.getState().section_index).toBe(1);
  expect(page.engine.getAnswers()).toEqual({ postal: "02108" });
});
