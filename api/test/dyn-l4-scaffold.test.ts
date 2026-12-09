import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterEach, assert, beforeEach, expect, it, vi } from "vitest";
import type { LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import * as l4 from "../src/public/leadgen/dynamic/l4";
import { LG_DYN_PACK_MAX_BYTES, LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import {
  __resetDynamicRegistryForTests, dynAdminRoutes, dynCloneSteps, dynOptionGroups,
  dynSectionFields, packsFor, registerDynamicLanes,
} from "../src/public/leadgen/dynamic/registry";

beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l4]);
});
afterEach(__resetDynamicRegistryForTests);

it("registers the Continue button option, screen timing, quote copy step and screens route for L4", () => {
  expect(dynOptionGroups()).toContainEqual(expect.objectContaining({
    // contract K9a-37, L5b-32
    // contract E14, L5b-25
    // contract E14, L5b-27
    lane: "l4", key: "button_action", forTypes: ["ContinueButton", "GetApp", "ImageBlock", "Rating"], packs: ["l4"],
  }));
  expect(dynSectionFields()).toContainEqual(expect.objectContaining({
    lane: "l4", key: "continue_timing", packs: ["l4-timing"],
  }));
  expect(dynCloneSteps()).toContainEqual(expect.objectContaining({
    lane: "l4", name: "l4-screen-refs", onQuoteCopy: expect.any(Function),
  }));
  expect(dynAdminRoutes()).toContainEqual(expect.objectContaining({
    lane: "l4", method: "GET", path: "screens", handler: expect.any(Function),
  }));
});

it("loads L4 on the first screen when that screen opts into timing", () => {
  const fixture = new URL("./fixtures/leadgen-legacy-pin/legacy-variant-preview.json", import.meta.url);
  const { config }: { config: LeadgenPublicConfig } = JSON.parse(readFileSync(fixture, "utf8"));
  expect(packsFor(config)).toEqual({ first: [], later: [] });

  const first = config.sections[0];
  assert.isDefined(first);
  first.continue_timing = { mode: "timer", seconds: 2, fill: false };
  expect(packsFor(config)).toEqual({ first: ["l4-timing"], later: [] });
});

it.each(["l4", "l4-timing"])("registers the generated %s pack once and keeps its served bytes within budget", name => {
  const pack = LG_DYN_PACKS[name];
  assert.isDefined(pack);
  expect(Buffer.byteLength(pack.js)).toBe(pack.bytes);
  expect(pack.bytes).toBeLessThanOrEqual(LG_DYN_PACK_MAX_BYTES);

  const register = vi.fn();
  const document = { getElementById: () => null, createElement: () => ({}), head: { append: vi.fn() } };
  runInNewContext(pack.js, { window: { __LG_DYN__: { register } }, document });
  expect(register).toHaveBeenCalledExactlyOnceWith("l4", expect.any(Object));
});
