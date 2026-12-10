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
  expect(packs(part("slides", { finish: "next" }))).toContain("r6-p07");
  expect(save(part("slides", { line_colour: "accent" })).length).toBeGreaterThan(0);
  expect(save(part("collapsible", { finish: "next" })).length).toBeGreaterThan(0);
  expect(save(part("collapsible", { line_colour: "#fff" })).length).toBeGreaterThan(0);
  expect(save(part("slides", { bogus: true })).length).toBeGreaterThan(0);
});
it.each(["next", "unlock"])("responds to completion of the selected deck only (%s)", async finish => {
  const doc = miniDocument('<html><head></head><body><section data-lg-section data-lg-index="0"><div id="deck"><div id="nested"></div></div><button data-lg-continue>Continue</button></section></body></html>');
  const screen = doc.querySelector("section")!;
  const host = doc.getElementById("deck")!;
  const next = vi.fn();
  const register = vi.fn();
  const runtime = { register };
  vi.stubGlobal("window", { __LG_DYN__: runtime });
  vi.stubGlobal("document", doc);
  try {
    vi.resetModules();
    await vi.importActual("../src/public/leadgen/dynamic/r6-p07/client/pack");
    expect(register).toHaveBeenCalledOnce();
    const hooks = register.mock.calls[0]![1];
    hooks.boot({ current: () => 0, sectionEl: () => screen, next });
    const comp = { type: "Stack", question_id: "deck", dyn: { show_as: { mode: "slides" }, display_details: { finish } } };
    hooks.decorateComponent(comp, host);
    hooks.screenEnter(0, { components: [comp] }, screen);
    const button = screen.querySelector("button")!;
    if (finish === "unlock") expect(button.getAttribute("aria-disabled")).toBe("true");
    function end(el: MiniNode, id: string) { el.fire("lg:slides-finished", { detail: { part: id } } as never); }
    end(doc.getElementById("nested")!, "other");
    expect(next).not.toHaveBeenCalled();
    if (finish === "unlock") expect(button.getAttribute("aria-disabled")).toBe("true");
    end(host, "deck");
    end(host, "deck");
    expect(next).toHaveBeenCalledTimes(finish === "next" ? 1 : 0);
    expect(button.getAttribute("aria-disabled")).toBeNull();
    hooks.screenLeave(0);
    end(host, "deck");
    expect(next).toHaveBeenCalledTimes(finish === "next" ? 1 : 0);
  } finally { vi.unstubAllGlobals(); vi.stubGlobal("__LG_DYN_LANES_OFF__", false); }
});

it("holds Continue when a hidden deck becomes visible and preserves other holds when it hides", async () => {
  const doc = miniDocument('<section hidden><div data-lg-deck-finish="unlock"></div><button data-lg-continue data-l2-wait="tick" aria-disabled="true"></button></section>');
  const screen = doc.querySelector("section")!, host = doc.querySelector("div")!, button = doc.querySelector("button")!;
  let changed = () => {};
  const register = vi.fn();
  vi.stubGlobal("window", { __LG_DYN__: { register } });
  vi.stubGlobal("MutationObserver", class {
    constructor(cb: () => void) { changed = cb; }
    observe() {}
    disconnect() {}
  });
  try {
    vi.resetModules();
    await vi.importActual("../src/public/leadgen/dynamic/r6-p07/client/pack");
    const hooks = register.mock.calls[0]![1];
    hooks.boot({ current: () => 0, sectionEl: () => screen });
    hooks.decorateComponent({ question_id: "deck", dyn: { display_details: { finish: "unlock" } } }, host);
    hooks.screenEnter(0, {}, screen);
    screen.removeAttribute("hidden"); changed();
    expect(button.getAttribute("data-l2-wait")).toBe("tick slides:deck");
    host.setAttribute("hidden", ""); changed();
    expect(button.getAttribute("data-l2-wait")).toBe("tick");
    expect(button.getAttribute("aria-disabled")).toBe("true");
    hooks.screenLeave(0);
  } finally { vi.unstubAllGlobals(); vi.stubGlobal("__LG_DYN_LANES_OFF__", false); }
});
