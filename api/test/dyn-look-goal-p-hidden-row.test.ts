import { afterEach, expect, it, vi } from "vitest";
import type { ProgressSettings } from "../src/public/leadgen/dynamic/l6/progress-types";
import { miniDocument } from "./helpers/mini-dom";

afterEach(() => vi.unstubAllGlobals());

async function frame(kind: "dyn_sections" | "dyn_counter") {
  const doc = miniDocument(`<html><head></head><body>
    <div data-frame-region="progress" class="lg-frame-progress--with-back">
      <div data-frame-region="back"><button class="lg-back" data-lg-back hidden></button></div>
      <div class="lg-frame-progress-main"><div data-lg-dyn-progress="${kind}"></div></div>
    </div>
  </body></html>`);
  const row = doc.querySelector('[data-frame-region="progress"]')!;
  const wrapper = row.querySelector('[data-frame-region="back"]')!;
  const back = wrapper.querySelector(".lg-back")!;
  // MiniNode supports selector lists. Expand :is() into two selectors with the same prefix.
  const closest = back.closest.bind(back);
  back.closest = selector => closest(selector.replace(/^(.+):is\(([^,]+),([^)]+)\)$/, "$1$2,$1$3"));

  vi.stubGlobal("window", { __LG_DYN__: {} });
  vi.stubGlobal("document", doc);
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "" }));
  const { progressHooks } = await vi.importActual<{
    progressHooks(): { boot(engine: object): void; screenEnter(): void };
  }>("../src/public/leadgen/dynamic/l6/client/progress");
  const ids = ["a", "b", "c"];
  const sections = ids.map(section_public_id => ({ section_public_id }));
  const hide_on = ["b", "c"];
  const progress: ProgressSettings = kind === "dyn_sections"
    ? { sections: { segments: [{ label: "", screens: ids }], hide_on, hide_unmapped: false } }
    : { counter: { hide_on } };
  const flow = { screens: [{ section: "a", back_button: "hide" }, { section: "b", back_button: "hide" }] };
  const hooks = progressHooks();
  let current = 0;
  hooks.boot({ config: { sections, dyn: { quote: { progress, flow } } }, current: () => current });
  return {
    row, wrapper, back, css: doc.head!.textContent,
    async enter(index: number, hasHistory = true) {
      current = index;
      hooks.screenEnter();
      back.hidden = !hasHistory; // The engine updates the button after screen entry.
      await Promise.resolve();
    },
  };
}

it.each(["dyn_sections", "dyn_counter"] as const)("%s collapses only when neither progress nor Back shows", async kind => {
  const { row, wrapper, back, enter } = await frame(kind);
  await enter(1);
  expect(wrapper.hasAttribute("data-lg-screen-hidden")).toBe(true);
  expect(back.hidden).toBe(false);
  expect(row.hidden).toBe(true);
  expect(row.style.display).toBe("none");

  await enter(2);
  expect(wrapper.hasAttribute("data-lg-screen-hidden")).toBe(false);
  expect(row.hidden).toBe(true);
  expect(row.style.display).toBe("");

  wrapper.hidden = true;
  await enter(2);
  expect(row.style.display).toBe("none");
  wrapper.hidden = false;
  await enter(2, false);
  expect(row.style.display).toBe("none");

  await enter(0, false);
  expect(row.hidden).toBe(false);
  expect(row.style.display).toBe("");
  await enter(2);
  expect(row.style.display).toBe("");
});

it("keeps the flex row CSS scoped to visible Back buttons and hides the bars separately", async () => {
  const { css } = await frame("dyn_sections");
  const row = '[data-frame-region="progress"][hidden]';
  const hiddenWrapper = '[data-frame-region="back"]:is([hidden],[data-lg-screen-hidden])';
  expect(css).toContain(row + ">.lg-frame-progress-main{display:none}");
  expect(css).toContain(`${row}:not(:has(.lg-back:not([hidden]):not(${hiddenWrapper} .lg-back))){display:none!important}`);
});
