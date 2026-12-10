// INT-ENG: the dynamic engine no longer bundles Places address autocomplete
// (runtime/maps.ts). It calls runtime.maps at the same point of init, and the
// l1-inputs pack (or l1-maps, when l1-inputs is not served) supplies it. The
// classic runtime keeps maps.ts built in.
import { createContext, runInContext } from "node:vm";
import { afterEach, expect, it } from "vitest";
import type { LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import * as l1 from "../src/public/leadgen/dynamic/l1";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests, packsFor, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { LEADGEN_RUNTIME_JS } from "../src/public/leadgen/runtime/engine-bundle.generated";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

afterEach(__resetDynamicRegistryForTests);

const SDK_HOST = "maps.googleapis.com/maps/api/js";

it("keeps the Maps loader in the classic runtime and moves it out of the dynamic engine", () => {
  expect(LEADGEN_RUNTIME_JS).toContain(SDK_HOST);
  expect(LG_DYN_ENGINE_JS).not.toContain(SDK_HOST);
  // init still calls runtime.maps right after binding the listeners, as the classic runtime does.
  expect(LG_DYN_ENGINE_JS).toMatch(/this\.bindListeners\(\),\(\w+=\w+\.maps\)==null\|\|\w+\.call\(/);
  for (const name of ["l1-inputs", "l1-maps"]) expect(LG_DYN_PACKS[name]!.js, name).toContain(SDK_HOST);
});

function config(components: unknown[][]): LeadgenPublicConfig {
  return { sections: components.map((list, i) => ({ section_public_id: "s" + i, components: list })) } as unknown as LeadgenPublicConfig;
}

it("serves l1-maps to a dynamic page with an address or ZIP question only when l1-inputs is not served", () => {
  const address = { type: "AddressAutocompleteQuestion", question_id: "a", dyn: {} };
  const zip = { type: "ZIPInputQuestion", question_id: "z", dyn: {} };
  const text = { type: "FreeTextQuestion", question_id: "t", dyn: {} };
  expect(packsFor(config([[text], [address]]))).toEqual({ first: ["l1-maps"], later: [] });
  expect(packsFor(config([[zip]]))).toEqual({ first: ["l1-maps"], later: [] });
  expect(packsFor(config([[text]]))).toEqual({ first: [], later: [] });
  // A classic page (no dynamic setting) gets no packs: it runs /lg/runtime/23.js.
  expect(packsFor(config([[{ type: "AddressAutocompleteQuestion", question_id: "a" }]]))).toEqual({ first: [], later: [] });
  registerDynamicLanes([l1]);
  const withInputs = packsFor(config([[{ ...zip, dyn: { zip_town: { show_town_under: true } } }], [address]]));
  expect(withInputs.first).toContain("l1-inputs");
  expect([...withInputs.first, ...withInputs.later]).not.toContain("l1-maps");
});

it.each(["l1-inputs", "l1-maps"])("%s gives the engine the same Maps wiring the classic runtime runs", (name) => {
  const document = miniDocument(
    '<html><head></head><body><div data-lg-mount><span data-lg-maps=\'{"autocomplete":true}\'>' +
    "<input data-lg-input></span></div></body></html>",
  );
  const register: string[] = [];
  const window = Object.assign(new EventTarget(), {
    __LG_MAPS_KEY__: "browser-key",
    __LG_DYN__: { register: (lane: string) => register.push(lane) } as { register(lane: string): void; maps?: unknown },
  });
  const sandbox = createContext({
    window, document, navigator: { language: "en-US", userAgent: "test" }, CSS: { escape: String },
    Element: MiniNode, HTMLElement: MiniNode, CustomEvent, console, queueMicrotask, setTimeout, clearTimeout,
  });
  runInContext(LG_DYN_PACKS[name]!.js, sandbox);
  const maps = window.__LG_DYN__.maps as (root: unknown, hooks: { emit(): void }) => number;
  expect(typeof maps).toBe("function");
  const root = document.querySelector("[data-lg-mount]");
  // No Places yet: nothing is wired now, and the SDK is requested once with the page's key.
  expect(maps(root, { emit() {} })).toBe(0);
  const scripts = document.querySelectorAll("script");
  expect(scripts).toHaveLength(1);
  expect((scripts[0] as unknown as { src: string }).src).toBe(
    "https://" + SDK_HOST + "?key=browser-key&libraries=places&loading=async&callback=__LG_MAPS_ON_READY__");
  expect(scripts[0]!.getAttribute("data-lg-maps-sdk")).toBe("1");
  maps(root, { emit() {} });
  expect(document.querySelectorAll("script")).toHaveLength(1);
});
