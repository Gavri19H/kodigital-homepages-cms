import { afterEach, expect, it, vi } from "vitest";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import * as registry from "../src/public/leadgen/dynamic/registry";

const fileSetting = globalThis.__LG_DYN_LANES_OFF__;

afterEach(() => {
  globalThis.__LG_DYN_LANES_OFF__ = fileSetting;
  registry.__resetDynamicRegistryForTests();
  vi.restoreAllMocks();
});

it("registers the real foundation and feature lanes for this dyn test file", () => {
  expect(fileSetting).toBe(false);
  ensureDynamicRegistered();
  expect(registry.dynAdminRoutes()).toContainEqual(expect.objectContaining({ lane: "f" }));
  expect(registry.dynOptionGroups()).toContainEqual(expect.objectContaining({ lane: "l1" }));
});

it("skips all lane registrations for the existing section studio test file", async () => {
  const { setDynamicLanesForTestFile } = await import("./setup-dyn-lanes");
  setDynamicLanesForTestFile(new URL("./leadgen-section-studio-ui.test.ts", import.meta.url).pathname);

  const register = vi.spyOn(registry, "registerDynamicLanes");
  ensureDynamicRegistered();
  expect(register).not.toHaveBeenCalled();
  expect(registry.dynAdminRoutes()).toHaveLength(0);
  expect(registry.dynOptionGroups()).toHaveLength(0);
});

it("registers lanes when the Worker has no test flag", () => {
  globalThis.__LG_DYN_LANES_OFF__ = undefined;
  ensureDynamicRegistered();
  expect(registry.dynOptionGroups()).toContainEqual(expect.objectContaining({ lane: "l1" }));
});
