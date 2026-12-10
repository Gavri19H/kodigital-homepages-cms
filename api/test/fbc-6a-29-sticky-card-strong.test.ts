// L6a-29 (K6a-19, K6a-29, K6a-30, K6a-04): part-sticky › Style › Background / Shadow /
// Inner space take the Card part's own settings (Stack `background` / `shadow` /
// `padding`, the CardPanel vocabularies), See-through stays see-through when stuck,
// and part-subheadline › Style › Look "Strong". Real save gate, real renderer, real
// public config and the real stickHooks in the mini DOM.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const design = getFunnelDesign();
type Fields = Record<string, unknown>;
const sticky = (props: Fields = {}): LeadgenComponentNode => ({
  type: "Stack", question_id: "bar", props: { ...props, dyn: { stick: { to: "bottom" } } },
  children: [{ type: "TextBlock", question_id: "note", props: { role: "body", text: "Claim my discount" } }],
}) as LeadgenComponentNode;
const card = (props: Fields): LeadgenComponentNode => ({ type: "CardPanel", question_id: "bar", props }) as LeadgenComponentNode;
// The first element's inline style as a map (no regex needed).
function styleOf(html: string): Record<string, string> {
  const start = html.indexOf('style="');
  const tagEnd = html.indexOf(">");
  if (start < 0 || start > tagEnd) return {};
  const body = html.slice(start + 7, html.indexOf('"', start + 7));
  return Object.fromEntries(body.split(";").filter(Boolean)
    .map(rule => [rule.slice(0, rule.indexOf(":")), rule.slice(rule.indexOf(":") + 1)]));
}
const errors = (node: LeadgenComponentNode) => validateSectionContent({ components: [node] }).errors;

// Not a dyn-*.test.ts file: switch the dynamic lanes on (test/setup-dyn-lanes.ts).
beforeAll(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
beforeEach(() => {
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
});
afterEach(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  vi.useRealTimers();
});

describe("K6a-19 / K6a-29 / K6a-30 the Sticky area draws the Card part's settings", () => {
  it("saves and publishes Card colour, Soft shadow and each inner space", () => {
    for (const padding of ["s", "m", "l"]) {
      const node = sticky({ background: "card", shadow: "sm", padding });
      expect(errors(node)).toEqual([]);
      expect(toPublicComponent(node).props).toEqual({ background: "card", shadow: "sm", padding });
    }
    expect(errors(sticky({ shadow: "huge" })).map(e => e.path)).toEqual(["components[0].props.shadow"]);
  });

  it("renders the shadow and inner space with the Card part's values", () => {
    for (const padding of ["s", "m", "l"]) {
      const bar = styleOf(renderComponent(sticky({ background: "card", shadow: "sm", padding }), design));
      const panel = styleOf(renderComponent(card({ background: "card", shadow: "sm", padding }), design));
      for (const key of ["background", "box-shadow", "padding"]) expect(bar[key], `${padding} ${key}`).toBe(panel[key]);
    }
    expect(styleOf(renderComponent(sticky({ shadow: "sm" }), design))["box-shadow"]).toBe(design.cardPanel.shadowSm);
    expect(styleOf(renderComponent(sticky({ padding: "l" }), design)).padding).toBe(design.cardPanel.paddingL);
  });

  it("leaves a Group background (L6a-19) and a Stack without the props unchanged", () => {
    const plain = { type: "Stack", question_id: "bar", props: {}, children: sticky().children } as LeadgenComponentNode;
    expect(renderComponent(sticky(), design)).toBe(renderComponent(plain, design));
    expect(styleOf(renderComponent(sticky(), design))).toEqual({ gap: styleOf(renderComponent(plain, design)).gap });
    const group = styleOf(renderComponent(sticky({ background: "wash" }), design));
    expect(group).toEqual({
      gap: group.gap, background: design.cardPanel.backgroundWash, border: design.cardPanel.border,
      "border-radius": design.cardPanel.radiusLg, padding: design.cardPanel.paddingM,
    });
  });
});

const { stickHooks } = await vi.importActual<{
  stickHooks: {
    decorateComponent(component: object, el: MiniNode): void;
    screenEnter(index: number, section: object, root: MiniNode): void;
    screenLeave(index: number, section: object): void;
  };
}>("../src/public/leadgen/dynamic/l3/client/stick");

function stuck(node: LeadgenComponentNode) {
  const doc = miniDocument(`<html><head></head><body><section data-lg-section>${renderComponent(node, design)}</section></body></html>`);
  const section = doc.querySelector("[data-lg-section]")!;
  const bar = section.querySelector('[data-question-id="bar"]')!;
  const attr = (key: string) => "data-" + key.replace(/[A-Z]/g, c => "-" + c.toLowerCase());
  const styleKey = (key: string) => key.startsWith("--") ? key : key.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
  function element(el: MiniNode) {
    Object.defineProperties(el, { parentElement: { get: () => el.parentNode?.nodeType === 1 ? el.parentNode : null } });
    Object.assign(el, {
      dataset: new Proxy({}, {
        get: (_, key: string) => el.getAttribute(attr(key)) ?? undefined,
        set: (_, key: string, value: string) => { el.setAttribute(attr(key), value); return true; },
      }),
      toggleAttribute(key: string, force: boolean) {
        if (force) el.setAttribute(key, "");
        else el.removeAttribute(key);
        return force;
      },
    });
    Object.assign(el.style, {
      getPropertyPriority: () => "",
      setProperty(key: string, value: string) { el.style[styleKey(key)] = value; },
      removeProperty(key: string) { delete el.style[styleKey(key)]; },
    });
    el.getBoundingClientRect = () => ({ top: 0, left: 16, right: 359, bottom: 52, width: 343, height: 52 });
    return el;
  }
  doc.root.all().forEach(element);
  const create = doc.createElement;
  doc.createElement = tag => element(create(tag));
  const screen = Object.assign(new EventTarget(), { innerWidth: 375, innerHeight: 812, scrollY: 0 });
  vi.stubGlobal("window", screen);
  vi.stubGlobal("document", doc);
  // The rendered Stack style decides what the page computes for its background.
  const filled = styleOf(renderComponent(node, design)).background === design.cardPanel.backgroundCard;
  const computed = (el: MiniNode) => ({
    overflow: "visible", overflowX: "visible", overflowY: "visible", backgroundImage: "none",
    backgroundColor: el === bar && filled ? "rgb(255, 255, 255)" : "rgba(0, 0, 0, 0)",
    paddingTop: "0px", paddingBottom: "0px",
  });
  vi.stubGlobal("getComputedStyle", computed);
  Object.assign(screen, { getComputedStyle: computed, matchMedia: () => ({ matches: false }) });
  vi.useFakeTimers();
  vi.stubGlobal("requestAnimationFrame", (draw: () => void) => setTimeout(draw, 0));
  vi.stubGlobal("cancelAnimationFrame", clearTimeout);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("MutationObserver", class { observe() {} disconnect() {} });
  const config = { section_index: 0, components: [toPublicComponent(node)] };
  stickHooks.decorateComponent(config.components[0]!, bar);
  stickHooks.screenEnter(0, config, section);
  vi.runAllTimers();
  const result = { fixed: bar.getAttribute("data-lg-stick-fixed"), surface: bar.hasAttribute("data-lg-stick-surface") };
  stickHooks.screenLeave(0, config);
  return result;
}

describe("K6a-19 See-through when stuck (real stickHooks)", () => {
  it("a stuck See-through Sticky area is not given the page colour; Page colour (absent) still is", () => {
    expect(stuck(sticky({ background: "transparent" }))).toEqual({ fixed: "bottom", surface: false });
    expect(stuck(sticky())).toEqual({ fixed: "bottom", surface: true });
    expect(stuck(sticky({ background: "card" }))).toEqual({ fixed: "bottom", surface: false });
  });
});

describe("K6a-04 Subheadline look Strong", () => {
  const subheadline = (dyn?: Fields): LeadgenComponentNode => ({
    type: "Subheadline", question_id: "sub", props: { text: "Your plan is ready", ...(dyn && { dyn }) },
  }) as LeadgenComponentNode;

  it("draws Strong in the text role at weight 600; Muted line and absent are unchanged", () => {
    const strong = subheadline({ text_look: { look: "strong" } });
    expect(errors(strong)).toEqual([]);
    expect(styleOf(renderComponent(strong, design))).toMatchObject({ color: "var(--lg-dyn-role-text_primary)", "font-weight": "600" });
    expect(renderComponent(subheadline({ text_look: { look: "plain" } }), design)).toBe(renderComponent(subheadline(), design));
  });
});
