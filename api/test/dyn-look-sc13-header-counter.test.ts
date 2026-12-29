import { afterEach, expect, it, vi } from "vitest";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { LG_BANNERS_MOUNT_HTML, renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame } from "../src/public/leadgen/designs/frames";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { withDynProgressPreview } from "../src/public/leadgen/dynamic/l6/progress-preview";
import { roleRegistry, THEME_ONLY_PARTS } from "../src/public/leadgen/look/roles";
import { role } from "../src/public/leadgen/look/roles/header_counter";
import { miniDocument, parseHtml, type MiniNode } from "./helpers/mini-dom";

ensureDynamicRegistered();
afterEach(() => vi.unstubAllGlobals());

it.each(["step_words", "number"] as const)("declares one theme-only %s counter through updates and preview", async format => {
  const registry = roleRegistry([role], [role.id]);
  expect(role).toMatchObject({ id: "header_counter", label: "Header counter", owner: "S5" });
  expect(role.elements).toEqual([]);
  const elements = registry.declareElements("frame");
  expect(elements.some(el => el.role === "header_counter")).toBe(false);
  const selector = ".lg-frame-header-counter";

  const screens = ["a", "b", "c"];
  const counter = { place: "header" as const, format, total: 7, hide_on: ["b"], bar_hide_on: ["c"] };
  const frame = effectiveFrame("minimal", { progress: { style: "dyn_counter", show_label: false } }).frame;
  const draw = (section: string, step: number) => renderQuoteFrame({
    root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 },
    frame, effectiveTokens: resolveTokens(defaultFunnelDesign), progressCounter: counter,
    headerScreen: { section, step }, sectionCount: screens.length,
    sectionsHtml: "<section data-lg-section></section>", bannersMountHtml: LG_BANNERS_MOUNT_HTML,
  });

  function host(root: MiniNode, step: number) {
    const matches = root.querySelectorAll(selector);
    expect(matches).toHaveLength(1);
    const node = matches[0]!;
    expect(node.parentNode).toBe(root.querySelector(".lg-frame-header"));
    expect(node.closest(".lg-frame-progress")).toBeNull();
    expect(node.hasAttribute("data-lg-progress")).toBe(true);
    expect(node.getAttribute("data-lg-progress-current")).toBe(String(step));
    expect(node.getAttribute("data-lg-progress-total")).toBe("7");
    expect(node.getAttribute("aria-valuetext")).toBe(`Step ${step} of 7`);
    const label = node.querySelector("[data-lg-progress-label]");
    if (format === "number") {
      expect(label?.hidden).toBe(true);
      expect(label!.closest(selector)).toBe(node);
    } else {
      expect(label).toBeNull();
      expect(node.textContent).toBe(`Step ${step} of 7`);
    }
    return node;
  }

  const html = draw("a", 1);
  expect(html.includes(`${selector}::before{content:attr(data-lg-progress-current) " / " attr(data-lg-progress-total)}`))
    .toBe(format === "number");
  const doc = miniDocument(html);
  const original = host(doc.root, 1);
  vi.stubGlobal("window", Object.assign(new EventTarget(), { __LG_DYN__: {} }));
  vi.stubGlobal("document", doc);
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "" }));
  const { progressHooks } = await vi.importActual<{
    progressHooks(): { boot(engine: object): void; screenEnter(): void };
  }>("../src/public/leadgen/dynamic/l6/client/progress");
  const hooks = progressHooks();
  const config = { sections: screens.map(section_public_id => ({ section_public_id })), dyn: { quote: { progress: { counter } } } };
  let current = 0;
  hooks.boot({ config, current: () => current });
  for (const [index, section] of screens.entries()) {
    current = index;
    hooks.screenEnter();
    const step = index + 1;
    const display = section === "b" ? "none" : "inline";
    expect(host(doc.root, step)).toBe(original);
    expect(original.style.display).toBe(display);
    expect(doc.querySelector("[data-lg-progress-track]")!.hidden).toBe(section === "c");
    const preview = parseHtml(withDynProgressPreview(draw(section, step), { counter }, screens, section));
    expect(host(preview, step).getAttribute("style")).toBe(`display:${display}`);
    expect(preview.querySelector("[data-lg-progress-track]") !== null).toBe(section !== "c");
  }
});

it("the registered header counter finds Step 2 of 7 in the frame", () => {
  const elements = roleRegistry([role], [role.id]).declareElements("frame");
  const counters = elements.filter(element => element.role === role.id);
  expect(counters).toHaveLength(1);
  const frame = effectiveFrame("minimal", { progress: { style: "dyn_counter", show_label: false } }).frame;
  const html = renderQuoteFrame({
    root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 },
    frame, effectiveTokens: resolveTokens(defaultFunnelDesign),
    progressCounter: { place: "header", format: "step_words", total: 7, hide_on: [], bar_hide_on: [] },
    headerScreen: { section: "b", step: 2 }, sectionCount: 7,
    sectionsHtml: "<section data-lg-section></section>", bannersMountHtml: LG_BANNERS_MOUNT_HTML,
  });
  const matches = miniDocument(html).root.querySelectorAll(counters[0]!.selector);
  expect(matches.map(el => el.textContent)).toEqual(["Step 2 of 7"]);
});
