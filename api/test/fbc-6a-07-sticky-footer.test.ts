import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { mintPublicId } from "../src/leadgen/ids";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { buildPublicConfig } from "../src/public/leadgen/config-dto";
import { DEFAULT_FUNNEL_SCOPE, dynamicPartCss, funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { LG_BANNERS_MOUNT_HTML, renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame } from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { __resetDynamicRegistryForTests, packsFor, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { renderVariantSectionsHtml } from "../src/public/leadgen/serve";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

let stickJs: string;
beforeAll(async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
  stickJs = (await buildDynamicRuntime()).packs["l3-stick"]!.js;
});
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });

type Hooks = {
  decorateComponent(component: object, el: MiniNode): void;
  screenEnter(index: number, section: object, el: MiniNode): void;
  screenLeave(index: number, section: object): void;
};

const themeGap = 8;
const safeArea = 6;

function visit(sticky = true, sectionCount = 1, edge = "bottom_after_first") {
  const resolved = makeResolved(Array.from({ length: sectionCount }, () => ({
    public_id: mintPublicId("section"), content_version: 1,
  })));
  resolved.quote.public_id = mintPublicId("quote");
  resolved.funnel.public_id = mintPublicId("funnel");
  resolved.variant.public_id = mintPublicId("funnel_variant");
  const content = { components: [
    { type: "CardPanel", question_id: "stats", children: [
      { type: "TextBlock", question_id: "last", props: { text: "Goal weight" } },
    ] },
    { type: "ContinueButton", question_id: "next", props: sticky ? { dyn: { stick: { to: edge } } } : {} },
  ] satisfies LeadgenComponentNode[] };
  expect(validateSectionContent(content).errors).toEqual([]);
  for (const { section } of resolved.sections) Object.assign(section, {
    headline_text: "Your plan", continue_mode: "button", content_json: JSON.stringify(content),
  });
  const tokens = resolveTokens(getFunnelDesign());
  const config = buildPublicConfig(resolved, tokens.design);
  const frame = effectiveFrame("centered", { footer: { enabled: true, show_on: "all", trust_text: "Member support" } }).frame;
  const html = renderQuoteFrame({
    effectiveTokens: tokens, frame, sectionCount, bannersMountHtml: LG_BANNERS_MOUNT_HTML,
    sectionsHtml: renderVariantSectionsHtml(resolved.sections, tokens.design, frame),
    root: { funnelId: config.funnel_id, funnelVariantId: config.funnel_variant_id, quoteId: config.quote_id, contentVersion: 1 },
  });
  const doc = miniDocument(`<html><head></head><body>${html}</body></html>`);
  const page = doc.getElementById("lg-funnel-root")!;
  const sections = page.querySelectorAll("[data-lg-section]");
  const slot = page.querySelector('[data-frame-region="section_slot"]')!;
  const footer = page.querySelector('[data-frame-region="footer"]')!;
  const buttons = sections.map(el => el.querySelector("[data-lg-continue]")!);
  const heights = buttons.map((_, i) => 52 + 10 * i);

  for (const el of doc.root.all()) {
    Object.defineProperty(el, "parentElement", { get: () => el.parentNode?.nodeType === 1 ? el.parentNode : null });
    const attr = (key: string) => "data-" + key.replace(/[A-Z]/g, letter => "-" + letter.toLowerCase());
    Object.assign(el, { dataset: new Proxy({}, {
      get: (_, key: string) => el.getAttribute(attr(key)) ?? undefined,
      set: (_, key: string, value: string) => { el.setAttribute(attr(key), value); return true; },
    }) });
    const prop = (key: string) => key.startsWith("--") ? key : key.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
    Object.assign(el.style, {
      setProperty(key: string, value: string) { el.style[prop(key)] = value; },
      getPropertyPriority: () => "",
      removeProperty(key: string) { delete el.style[prop(key)]; },
    });
  }
  // The first card has scrolled above the viewport, so delayed fixed bars are active.
  for (const section of sections) {
    const first = section.querySelector("[data-component-type],[data-lg-dyn]")!;
    const bounds = first.getBoundingClientRect();
    first.getBoundingClientRect = () => ({ ...bounds, height: 80, bottom: 0 });
  }
  buttons.forEach((button, i) => {
    const rect = button.getBoundingClientRect();
    button.getBoundingClientRect = () => ({ ...rect, height: heights[i]! });
  });

  // Supply the CSSOM measurements Node lacks. The tests below independently
  // check the pack's actual inset declaration and its use of the measured inset.
  const register = vi.fn<(lane: string, hooks: Hooks) => void>();
  const win = Object.assign(new EventTarget(), { __LG_DYN__: { register } });
  class Observer { observe() {} disconnect() {} }
  runInNewContext(stickJs, {
    document: doc, window: win, ResizeObserver: Observer, MutationObserver: Observer,
    requestAnimationFrame: () => 1, cancelAnimationFrame() {},
    getComputedStyle: (el: MiniNode) => ({
      ...doc.defaultView.getComputedStyle(el), paddingTop: "0px", paddingBottom: "0px", backgroundColor: "transparent", backgroundImage: "none",
      bottom: (themeGap + safeArea + parseFloat(el.style["--lg-stick-offset"] ?? "0")) + "px", ...el.style,
    }),
  });
  const hooks = register.mock.calls[0]![1];
  const section = sections[0]!;
  for (const [i, entry] of config.sections.entries()) {
    const button = entry.components.find(part => part.question_id === "next")!;
    expect(button.dyn?.stick).toEqual(sticky ? { to: edge } : undefined);
    hooks.decorateComponent(button, buttons[i]!);
  }
  return {
    config, doc, page, section, slot, footer, button: buttons[0]!, heights, win,
    css: () => doc.getElementById("lg-l3-stick")?.textContent ?? "",
    enter(i = 0) { sections[i]!.hidden = false; hooks.screenEnter(i, config.sections[i]!, sections[i]!); },
    leave(i = 0) { hooks.screenLeave(i, config.sections[i]!); sections[i]!.hidden = true; },
  };
}

it("keeps an immediately pinned Continue in its own sticky footer with a safe bottom inset", () => {
  const v = visit(true, 1, "bottom");
  v.enter();
  const wrapper = v.button.parentNode!;
  expect(wrapper.hasAttribute("data-lg-pin-footer")).toBe(true);
  const css = dynamicPartCss(packsFor(v.config).first);
  expect(css).toMatch(/\[data-lg-pin-footer\]\{position:sticky;z-index:20;bottom:calc\(var\(--lg-pin-bottom,var\(--lg-space-sm,\.5rem\)\) \+ env\(safe-area-inset-bottom,0px\)\)/);
  expect(css).toContain('[data-lg-pin-footer] > .lg-continue[data-lg-pin="bottom"]{position:relative!important');
  expect(v.button.hasAttribute("data-lg-stick-fixed")).toBe(false);
  expect(v.section.contains(wrapper)).toBe(true);
  expect(v.page.style["--lg-stick-room"]).toBeUndefined();
  v.leave();
});

it("raises the rendered section slot above its later footer only while a bottom part is fixed", () => {
  const v = visit();
  const frameCss = funnelChromeCss(getFunnelDesign(), DEFAULT_FUNNEL_SCOPE, { frameRegions: true });
  expect(frameCss).toContain(".lg-frame-region{position:relative;z-index:1}");
  expect(v.footer.textContent).toContain("Member support");
  expect(v.page.children.indexOf(v.footer)).toBeGreaterThan(v.page.children.indexOf(v.slot));
  expect(v.slot.querySelector("[data-lg-stick-fixed=bottom]")).toBeNull();
  v.enter();
  expect(v.slot.querySelector("[data-lg-stick-fixed=bottom]")).toBe(v.button);
  const layer = v.css().match(/\.lg-frame-slot:has\(\[data-lg-stick-fixed=bottom\]\)\{z-index:(\d+)/);
  expect(Number(layer?.[1]), "slot stacking level above footer level 1").toBeGreaterThan(1);
  v.leave();
  expect(v.slot.querySelector("[data-lg-stick-fixed=bottom]")).toBeNull();
});

it("puts a theme spacing step and the safe area outside the button's unpadded border box", () => {
  const v = visit();
  v.enter();
  expect(v.button.style["--lg-stick-pad"]).toBe("0px");
  const inset = v.css().match(/\[data-lg-stick-fixed=bottom\]\{bottom:([^;!}]+)/)?.[1];
  expect(inset).toContain("var(--lg-space-sm");
  expect(inset).toContain("env(safe-area-inset-bottom");
  expect(parseFloat(getFunnelDesign().spacing.sm)).toBeGreaterThan(0);
  v.leave();
});

it("reserves the full bottom stack and inset for nested content and for the end of the frame", () => {
  const v = visit();
  v.section.style.paddingBottom = "5px";
  expect(v.section.querySelector('[data-question-id="stats"] [data-question-id="last"]')).not.toBeNull();
  v.enter();
  for (const height of [52, 76]) {
    v.heights[0] = height;
    v.win.dispatchEvent(new Event("resize"));
    const room = height + themeGap + safeArea;
    expect(v.section.style.paddingBottom).toBe(5 + room + "px");
    expect(v.page.style["--lg-stick-room"]).toBe(room + "px");
    expect(v.css()).toMatch(/::after\{[^}]*height:var\(--lg-stick-room\)/);
  }
  v.leave();
  expect(v.section.style.paddingBottom).toBe("5px");
  expect(v.page.style["--lg-stick-room"]).toBeUndefined();
});

it("keeps the other visible section's clearance when one of two sticky sections leaves", () => {
  const v = visit(true, 2);
  v.enter(0);
  v.enter(1);
  expect(v.page.style["--lg-stick-room"]).toBe(62 + themeGap + safeArea + "px");
  v.leave(1);
  expect(v.page.style["--lg-stick-room"]).toBe(52 + themeGap + safeArea + "px");
  v.leave(0);
  expect(v.page.style["--lg-stick-room"]).toBeUndefined();
});

it("loads no stick pack and leaves the rendered page alone for an ordinary Continue", () => {
  const v = visit(false);
  expect(usesDynamic(v.config)).toBe(false);
  expect(packsFor(v.config)).toEqual({ first: [], later: [] });
  const html = v.page.innerHTML;
  v.enter();
  expect(v.css()).toBe("");
  expect(v.page.innerHTML).toBe(html);
  expect(v.page.style["--lg-stick-room"]).toBeUndefined();
});
