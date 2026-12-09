import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { __resetDynamicRegistryForTests, type DynLane } from "../src/public/leadgen/dynamic/registry";

const fileSetting = globalThis.__LG_DYN_LANES_OFF__;
const packNames: readonly DynLane[] = [
  "highlight", "iconlist", "legal", "table", "trust", "reviews", "story", "plan-stages",
  "timer", "loading-steps", "inpage-progress", "get-app", "theme-page",
];

beforeEach(() => {
  globalThis.__LG_DYN_LANES_OFF__ = false;
});

afterEach(() => {
  globalThis.__LG_DYN_LANES_OFF__ = fileSetting;
  __resetDynamicRegistryForTests();
  vi.restoreAllMocks();
});

it("registers each planned pack once in order across repeated calls", async () => {
  const calls: DynLane[] = [];
  const spies = [];
  for (const name of packNames) {
    const pack: { register(): void } = await import(`../src/public/leadgen/dynamic/${name}/index.ts`);
    const spy = vi.spyOn(pack, "register").mockImplementation(() => { calls.push(name); });
    spies.push(spy);
  }

  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
  ensureDynamicRegistered();

  expect(calls).toEqual(packNames);
  for (const spy of spies) expect(spy).toHaveBeenCalledOnce();
});

it("registers the real packs through the dynamic index without throwing", () => {
  __resetDynamicRegistryForTests();
  expect(ensureDynamicRegistered).not.toThrow();
});
