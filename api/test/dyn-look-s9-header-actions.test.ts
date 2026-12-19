import { afterEach, expect, it, vi } from "vitest";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { parseSectionComponents, projectSectionComponents, sectionDynPartId } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import type { LgDynEngineApi, LgDynRuntime } from "../src/public/leadgen/dynamic/client/hooks";
import { renderHeaderSlots } from "../src/public/leadgen/dynamic/header-area/render";
import { ACTION_CLOSE_POPUP, ACTION_OPEN_POPUP } from "../src/public/leadgen/dynamic/shared/actions";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function opener(question_id: string, popup: string) {
  return { type: "ContinueButton", question_id, props: { label: question_id, dyn: { button_action: { do: "popup_open", popup } } } };
}

async function page(withHeader = true) {
  vi.resetModules();
  const nodes = parseSectionComponents(JSON.stringify({ components: [
    opener("details", "lgs_details"),
    { type: "InPageProgress", props: { look: "bar", current_step_from: "screens" } },
    opener("help", "lgs_help"),
  ] }));
  const slots = ["right", "centre", "left"] as const;
  const partId = sectionDynPartId(nodes);
  const parts = nodes.map(node => renderComponent(node, defaultFunnelDesign, 1, undefined, partId));
  const row = renderHeaderSlots(parts, withHeader ? slots : []);
  const header = withHeader ? { section: "lgs_header", slots, components: projectSectionComponents(nodes, true) } : undefined;
  const sections = ["lgs_first", "lgs_second", "lgs_help", "lgs_details"].map((section_public_id, index) => ({
    section_public_id, section_index: index, components: [], ...(index >= 2 && { display_mode: "popup" }),
  }));
  const doc = Object.assign(miniDocument(`<html><head></head><body><main id="lg-funnel-root">
    <div class="lg-frame-header">${row.left ?? ""}${row.centre ?? ""}${row.right ?? ""}</div>
    ${sections.map((section, i) => `<section data-lg-section data-lg-section-id="${section.section_public_id}"
      data-lg-index="${i}"${i ? " hidden" : ""}>${i ? "" : '<button data-question-id="details" data-lg-continue>Next</button>'}</section>`).join("")}
  </main></body></html>`), { createComment: () => new MiniNode("#comment", 8) });
  const root = doc.root;
  const screens = root.querySelectorAll("[data-lg-section]");
  const win = Object.assign(new EventTarget(), {
    __LG_DYN__: undefined as LgDynRuntime | undefined, clearTimeout, matchMedia: () => ({ matches: true }),
  });
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("HTMLElement", MiniNode);
  vi.stubGlobal("CSS", { escape: String });
  vi.stubGlobal("__LG_DYN__", true);
  vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: (key: string) => key.endsWith("close-button") ? "none" : "" }));
  vi.spyOn(console, "warn").mockImplementation((...args) => { throw new Error(args.join(" ")); });

  await vi.importActual("../src/public/leadgen/dynamic/client/registry");
  await vi.importActual("../src/public/leadgen/dynamic/l4/client/pack");
  await vi.importActual("../src/public/leadgen/dynamic/inpage-progress/client/pack");
  await vi.importActual("../src/public/leadgen/dynamic/l7/client/pack");
  const { showPageSections } = await vi.importActual<{
    showPageSections(root: MiniNode, indices: number[]): void;
  }>("../src/public/leadgen/runtime/render");
  const runtime = win.__LG_DYN__!;
  runtime.emit = vi.fn();
  const open = vi.spyOn(runtime.actions, ACTION_OPEN_POPUP);
  let current = 0;
  const next = vi.fn();
  const engine = {
    config: { sections, header }, current: () => current, sectionEl: (i: number) => screens[i],
    answers: () => ({}), next, goTo: vi.fn(),
  };
  const boot = () => runtime.c("boot", engine as unknown as LgDynEngineApi);
  boot();
  doc.getElementById("lg-funnel-root")!.addEventListener("click", event => {
    if (event.target.closest("[data-lg-continue]")) next();
  });
  return {
    root, runtime, open, engine, boot,
    enter(index: number) {
      current = index;
      showPageSections(root, [index]);
    },
  };
}

it("dispatches once per header click even after another boot and never continues the screen", async () => {
  const { root, runtime, open, engine, boot } = await page();
  boot();
  const button = root.querySelector('[data-lg-header-slot="right"] button')!;
  expect(button.hasAttribute("data-lg-continue")).toBe(false);
  expect(button.getAttribute("type")).toBe("button");
  for (const count of [1, 2]) {
    expect(button.querySelector(".lg-btn-label")!.click().defaultPrevented).toBe(true);
    expect(open).toHaveBeenCalledTimes(count);
    runtime.actions[ACTION_CLOSE_POPUP]!({});
  }
  expect(engine.next).not.toHaveBeenCalled();
  expect(engine.goTo).not.toHaveBeenCalled();
  expect(engine.current()).toBe(0);
});

it("opens the configured pop-up for each slot and attributes the tap to the header", async () => {
  const { root, runtime, open, engine } = await page();
  for (const [slot, part] of [["left", "help"], ["right", "details"]]) {
    root.querySelector(`[data-lg-header-slot="${slot}"] button`)!.click();
    expect(open).toHaveBeenLastCalledWith({ section: `lgs_${part}`, via: "button" });
    expect(runtime.emit).toHaveBeenCalledWith("button_tapped", {
      section: "lgs_header", part, action: "popup_open", label: part,
    });
    expect(root.querySelector("[data-lg-dyn-popup-open] [data-lg-section]")?.getAttribute("data-lg-section-id")).toBe(`lgs_${part}`);
    expect(runtime.c("back")).toBe(true);
    expect(root.querySelector("[data-lg-dyn-popup-open]")).toBeNull();
  }
  root.querySelector("section button")!.click();
  expect(engine.next).toHaveBeenCalledTimes(1);
  expect(open).toHaveBeenCalledTimes(2);
});

it("keeps one progress view through forward, pop-up and back navigation, counting only screens", async () => {
  const { root, engine, enter } = await page();
  const progress = root.querySelector('[data-lg-header-slot="centre"] [data-lg-inpage-progress]')!;
  const fill = progress.querySelector("[data-lg-inpage-fill]")!;
  expect(progress.querySelectorAll("li")).toHaveLength(2);
  expect(fill.style.width).toBe("50%");
  enter(1);
  expect(fill.style.width).toBe("100%");
  root.querySelector('[data-lg-header-slot="left"] button')!.click();
  expect(progress.querySelector('[aria-current="step"]')?.textContent).toBe("lgs_second");
  enter(0);
  expect(progress.querySelector("[data-lg-inpage-fill]")).toBe(fill);
  expect(fill.style.width).toBe("50%");
  expect(engine.config.sections.map(s => s.section_public_id)).toEqual(["lgs_first", "lgs_second", "lgs_help", "lgs_details"]);
});

it("leaves an ordinary Continue button and navigation alone when there is no header", async () => {
  const { root, engine, enter, open } = await page(false);
  root.querySelector("section button")!.click();
  expect(engine.next).toHaveBeenCalledTimes(1);
  enter(1);
  expect(engine.current()).toBe(1);
  expect(root.querySelector("[data-lg-header-slot]")).toBeNull();
  expect(open).not.toHaveBeenCalled();
});
