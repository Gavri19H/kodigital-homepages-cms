import { afterEach, expect, it, vi } from "vitest";
import type { ProgressSettings } from "../src/public/leadgen/dynamic/l6/progress-types";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

afterEach(() => vi.unstubAllGlobals());

async function draw(assigned = ["a", "c"], hideUnmapped = false) {
  const doc = miniDocument('<html><body>' +
    '<div data-frame-region="progress"><div data-lg-dyn-progress="dyn_sections"></div></div>' +
    '<div data-frame-region="progress"><div data-lg-dyn-progress="dyn_counter"></div></div>' +
    '</body></html>');
  vi.stubGlobal("window", { __LG_DYN__: {} });
  vi.stubGlobal("document", doc);
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "" }));

  const { progressHooks } = await vi.importActual<{
    progressHooks(): { boot(engine: object): void; screenEnter(index: number, section: object, node: MiniNode): void };
  }>("../src/public/leadgen/dynamic/l6/client/progress");
  const hooks = progressHooks();
  const sections = ["a", "b", "c"].map(section_public_id => ({ section_public_id }));
  const progress: ProgressSettings = {
    sections: { segments: [{ label: "First", screens: assigned }], hide_on: [], hide_unmapped: hideUnmapped },
  };
  let current = 0;
  hooks.boot({ config: { sections, dyn: { quote: { progress } } }, current: () => current });
  const host = doc.querySelector('[data-lg-dyn-progress="dyn_sections"]')!;
  const counter = doc.querySelector('[data-lg-dyn-progress="dyn_counter"]')!;
  return {
    host, region: host.parentNode!, counter,
    enter(index: number) {
      current = index;
      hooks.screenEnter(index, sections[index]!, doc.root);
    },
  };
}

it("leaves the progress region unmarked on an assigned screen", async () => {
  const { region, host } = await draw();
  expect(host.getAttribute("aria-label")).toBe("First");
  expect(region.hasAttribute("data-lg-no-step")).toBe(false);
  expect(region.hidden).toBe(false);
});

it("marks only the named progress region on a visible unassigned screen", async () => {
  const { region, host, counter, enter } = await draw();
  enter(1);
  expect(region.hasAttribute("data-lg-no-step")).toBe(true);
  expect(region.hidden).toBe(false);
  expect(host.hasAttribute("data-lg-no-step")).toBe(false);
  expect(counter.parentNode!.hasAttribute("data-lg-no-step")).toBe(false);
  expect(counter.getAttribute("aria-valuenow")).toBe("2");
});

it("clears the marker when navigation returns to an assigned screen", async () => {
  const { region, enter } = await draw(["a", "c"], true);
  for (const next of [2, 0]) {
    enter(1);
    expect(region.hasAttribute("data-lg-no-step")).toBe(true);
    expect(region.hidden).toBe(true);
    enter(next);
    expect(region.hasAttribute("data-lg-no-step")).toBe(false);
    expect(region.hidden).toBe(false);
  }
});

it("keeps the unmarked zero-progress fallback visible when every assignment is stale", async () => {
  const { region, host, enter } = await draw(["removed"], true);
  enter(1);
  expect(region.hasAttribute("data-lg-no-step")).toBe(false);
  expect(region.hidden).toBe(false);
  expect(host.getAttribute("aria-valuenow")).toBe("0");
});
