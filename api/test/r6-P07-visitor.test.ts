import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { toPublicComponent, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { packsFor } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import screens from "./fixtures/dyn-g-t10-walk-screens.json";

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
beforeAll(ensureDynamicRegistered);
afterAll(() => vi.unstubAllGlobals());
const grid = screens.s35.components.find(node => node.type === "GridContainer") ??
  screens.s37.components.find(node => node.type === "GridContainer")!;
function part(mode: string, details?: Record<string, unknown>) {
  return { ...structuredClone(grid), props: { ...grid.props, dyn: { show_as: { mode }, ...(details && { display_details: details }) } } } as LeadgenComponentNode;
}
const save = (node: LeadgenComponentNode) => validateSectionContent({ components: [node] }).errors;
const packs = (node: LeadgenComponentNode) => packsFor({ sections: [{ components: [toPublicComponent(node)] }] } as LeadgenPublicConfig).first;
it.each(["GridContainer", "Stack", "Columns", "CardPanel"])("projects and draws only the picked fold details on %s, retaining its real children", type => {
  const node = { ...part("collapsible", { title_size: "large", line_colour: "accent" }), type } as LeadgenComponentNode;
  expect(save(node)).toEqual([]);
  expect(toPublicComponent(node).dyn?.display_details).toEqual({ title_size: "large", line_colour: "accent" });
  const html = renderComponent(node, getFunnelDesign());
  expect(html).toContain('data-lg-fold-size="large"');
  expect(html).toContain("--lg-fold-line:var(--lg-dyn-role-accent)");
  for (const child of node.children!) expect(html).toContain(child.question_id);
});
it("loads the slice pack only for a projected setting, and validates the display mode", () => {
  expect(packs(part("slides"))).not.toContain("r6-p07");
  expect(packs(part("collapsible", { title_size: "large" }))).toContain("r6-p07");
  // C-20: the retired part key display_details.finish is refused; the setting is the section's continue_timing.
  expect(save(part("slides", { finish: "next" })).length).toBeGreaterThan(0);
  expect(save(part("slides", { finish: "unlock" })).length).toBeGreaterThan(0);
  expect(save(part("slides", { line_colour: "accent" })).length).toBeGreaterThan(0);
  expect(save(part("collapsible", { finish: "next" })).length).toBeGreaterThan(0);
  expect(save(part("collapsible", { line_colour: "#fff" })).length).toBeGreaterThan(0);
  expect(save(part("slides", { bogus: true })).length).toBeGreaterThan(0);
});

// C-20: When the slides finish runs in the l4 timing hooks (l4/client/timing.ts) from the section's continue_timing.
// Decks are marked by l3/client/slides.ts (data-lg-show-as="slides" with data-lg-slide children) and dispatch
// lg:slides-finished, which bubbles to window.
async function l4(markup: string) {
  const doc = miniDocument("<html><head></head><body>" + markup + "</body></html>");
  for (const el of doc.root.all()) Object.assign(el, { matches: (selector: string) => el.closest(selector) === el });
  const screen = doc.querySelector("section")!;
  const next = vi.fn();
  const listeners: ((event: unknown) => void)[] = [];
  let changed = () => {};
  vi.stubGlobal("window", { addEventListener: (type: string, fn: (event: unknown) => void) => { if (type === "lg:slides-finished") listeners.push(fn); } });
  vi.stubGlobal("document", doc);
  vi.stubGlobal("CSS", { escape: String });
  vi.stubGlobal("MutationObserver", class {
    constructor(cb: () => void) { changed = cb; }
    observe() {}
    disconnect() {}
  });
  vi.resetModules();
  // Browser code (tsconfig.runtime.json): typed loosely here so the worker-lib program does not pull it in.
  type Hooks = { boot(api: unknown): void; screenEnter(index: number, section: unknown, el: unknown): void;
    screenLeave(index: number): void; beforeNext(index: number): boolean | void };
  const { hooks } = await vi.importActual<{ hooks: Hooks }>("../src/public/leadgen/dynamic/l4/client/" + "timing");
  hooks.boot({ current: () => 0, sectionEl: () => screen, next });
  const enter = (timing: unknown) => hooks.screenEnter(0, { section_public_id: "s", components: [], continue_timing: timing }, screen);
  const end = (el: MiniNode) => listeners.forEach(fn => fn({ type: "lg:slides-finished", target: el, detail: { part: el.getAttribute("id") } }));
  return { doc, screen, hooks, next, enter, end, changed: () => changed(), button: doc.querySelector("[data-lg-continue]")! };
}
const decks = '<div id="deck" data-lg-show-as="slides"><div data-lg-slide>1</div><div data-lg-slide><div id="nested">x</div></div></div>';
it.each([["Move on", { mode: "slides" }], ["Turn on Continue", { mode: "slides", after: "unlock" }]])(
  "responds to the deck's finish only, once per visit (%s)", async (_name, timing) => {
    try {
      const ui = await l4('<section data-lg-section data-lg-index="0">' + decks + "<button data-lg-continue>Continue</button></section>");
      ui.enter(timing);
      const unlock = "after" in timing;
      if (unlock) expect(ui.button.getAttribute("aria-disabled")).toBe("true");
      expect(ui.hooks.beforeNext(0)).toBe(unlock ? false : undefined);
      if (!unlock) ui.enter(timing);
      // Turn on Continue releases only when the screen's decks finish, not on another part's finish event.
      if (unlock) ui.end(ui.doc.getElementById("nested")!);
      expect(ui.next).not.toHaveBeenCalled();
      if (unlock) expect(ui.button.getAttribute("aria-disabled")).toBe("true");
      ui.end(ui.doc.getElementById("deck")!);
      ui.end(ui.doc.getElementById("deck")!);
      expect(ui.next).toHaveBeenCalledTimes(unlock ? 0 : 1);
      expect(ui.button.getAttribute("aria-disabled")).toBeNull();
      ui.hooks.screenLeave(0);
      ui.end(ui.doc.getElementById("deck")!);
      expect(ui.next).toHaveBeenCalledTimes(unlock ? 0 : 1);
    } finally { vi.unstubAllGlobals(); vi.stubGlobal("__LG_DYN_LANES_OFF__", false); }
  });

it("holds Continue when a hidden deck becomes visible and preserves other holds when it hides", async () => {
  try {
    const ui = await l4('<section data-lg-section><div id="wrap" hidden>' + decks + '</div><button data-lg-continue data-l2-wait="tick" aria-disabled="true"></button></section>');
    ui.enter({ mode: "slides", after: "unlock" });
    expect(ui.button.getAttribute("data-l2-wait")).toBe("tick");
    ui.doc.getElementById("wrap")!.removeAttribute("hidden"); ui.changed();
    expect(ui.button.getAttribute("data-l2-wait")).toBe("tick visual");
    ui.doc.getElementById("wrap")!.setAttribute("hidden", ""); ui.changed();
    expect(ui.button.getAttribute("data-l2-wait")).toBe("tick");
    expect(ui.button.getAttribute("aria-disabled")).toBe("true");
    ui.hooks.screenLeave(0);
  } finally { vi.unstubAllGlobals(); vi.stubGlobal("__LG_DYN_LANES_OFF__", false); }
});

it("counts a deck that finished while its screen entered, and forgets it when the screen is left", async () => {
  try {
    const ui = await l4('<section data-lg-section>' + decks + "<button data-lg-continue>Continue</button></section>");
    ui.end(ui.doc.getElementById("deck")!); // a one-slide deck finishes inside l3's screenEnter, before l4's entry exists
    ui.enter({ mode: "slides", after: "unlock" });
    expect(ui.button.getAttribute("aria-disabled")).toBeNull();
    ui.hooks.screenLeave(0);
    ui.enter({ mode: "slides", after: "unlock" });
    expect(ui.button.getAttribute("aria-disabled")).toBe("true");
    ui.hooks.screenLeave(0);
    expect(ui.button.getAttribute("aria-disabled")).toBeNull();
  } finally { vi.unstubAllGlobals(); vi.stubGlobal("__LG_DYN_LANES_OFF__", false); }
});
