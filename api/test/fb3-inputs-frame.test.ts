import { afterEach, expect, it, vi } from "vitest";
import { projectSectionComponents } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens, validateTheme, validateThemeTypographyExtras, type ThemeRecord } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { delayField } from "../src/public/leadgen/dynamic/l4/continue-timing";
import { progressArea } from "../src/public/leadgen/dynamic/l6/progress-area";
import { dynProgressPreview } from "../src/public/leadgen/dynamic/l6/progress-preview";
import { popupsThemeGroup } from "../src/public/leadgen/dynamic/l7/theme-popups";
import { dynSectionFields } from "../src/public/leadgen/dynamic/registry";
import { dynamicPageCss } from "../src/public/leadgen/serve";
import type { LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import funnels from "./fixtures/prod-config-fixture/leadgen_funnels.json";
import themes from "./fixtures/prod-config-fixture/kv/lg-funnel-themes.json";
import areas from "./fixtures/prod-config-fixture/leadgen_dyn_quote_settings.json";
import sections from "./fixtures/prod-config-fixture/leadgen_sections.json";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
ensureDynamicRegistered();
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const design = getFunnelDesign();
const ids: string[] = JSON.parse(areas.find(row => row.quote_id === 17 && row.area === "flow")!.json)
  .screens.map((row: { section: string }) => row.section);
const [logo, fifth, barOnly, countOnly] = ids as [string, string, string, string];
const counter = { place: "header", format: "number", total: 52, start_offset: 3,
  hide_on: [logo, barOnly], bar_hide_on: [logo, countOnly] };

it("P4.09 keeps 5 / 52 and independently hides the counter and bar without steps", () => {
  expect(progressArea.validate({ counter })).toEqual([]);
  const settings = progressArea.project({ counter });
  const preview = (id: string) => dynProgressPreview("dyn_counter", settings, ids, id);
  expect(preview(logo).hidden).toBe(true);
  expect(preview(fifth).inner).toContain(">5</span>");
  expect(preview(fifth).inner).toContain(" / 52");
  expect(preview(fifth).inner).toContain("height:6px");
  expect(preview(barOnly).hidden).toBe(false);
  expect(preview(barOnly).inner).not.toContain("data-lg-dyn-counter");
  expect(preview(barOnly).inner).toContain("height:6px");
  expect(preview(countOnly).hidden).toBe(true); // Its counter lives in the header.
  const inline = progressArea.project({ counter: { hide_on: [barOnly], bar_hide_on: [countOnly] } });
  const inlineCount = dynProgressPreview("dyn_counter", inline, ids, countOnly);
  expect(inlineCount.hidden).toBe(false);
  expect(inlineCount.inner).not.toContain("height:6px");
  expect(inlineCount.inner).toContain("data-lg-dyn-counter");
  const named = { sections: { segments: [{ label: "Goals", screens: ids }], hide_on: [countOnly], hide_unmapped: false } };
  expect(dynProgressPreview("dyn_sections", named, ids, countOnly).hidden).toBe(true);
  expect(dynProgressPreview("dyn_sections", named, ids, fifth).inner).toContain("Goals");
  expect(dynProgressPreview("dyn_counter", { counter: { hide_on: [logo] } }, ids, logo).hidden).toBe(true);
});

it("P4.09 keeps the header count across a bar-only override, Back and a jump to a logo-only screen", async () => {
  const doc = miniDocument('<html><head></head><body><div class="lg-frame-header"><span class="lg-frame-header-counter"></span></div>' +
    '<div data-frame-region="progress"><div data-lg-dyn-progress="dyn_counter"></div></div></body></html>');
  vi.stubGlobal("document", doc);
  vi.stubGlobal("window", Object.assign(new EventTarget(), { __LG_DYN__: {} }));
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "" }));
  const module = "../src/public/leadgen/dynamic/l6/client/progress";
  const { progressHooks } = await import(/* @vite-ignore */ module);
  const hooks = progressHooks();
  const config = { sections: ids.map(section_public_id => ({ section_public_id })), dyn: { quote: { progress: { counter } } } };
  const header = doc.querySelector(".lg-frame-header-counter")!;
  const host = doc.querySelector("[data-lg-dyn-progress]")!;
  let current = 0;
  hooks.boot({ config, current: () => current });
  for (current of [0, 1, 2, 3, 2, 1, 0]) {
    hooks.screenEnter(current, config.sections[current], doc.root);
    expect(header.style.display).toBe(current === 0 || current === 2 ? "none" : "inline");
    expect(host.children[1]!.hidden).toBe(current === 0 || current === 3);
    expect(header.getAttribute("aria-valuetext")).toBe("Step " + (current + 4) + " of 52");
  }
});

it("P4.07 resolves inherited fonts again on heading changes and keeps explicit overrides", () => {
  const ref = JSON.parse(funnels.find(row => row.quote_id === 17)!.theme_json!);
  const saved = structuredClone((themes as unknown as Record<string, ThemeRecord>)[ref.theme_id]!);
  const extra = { body_follows_heading: true };
  expect(validateThemeTypographyExtras(extra).value).toEqual(extra);
  expect(validateThemeTypographyExtras({ body_follows_heading: "yes" }).errors).toHaveProperty(["typography.body_follows_heading"]);
  expect(validateThemeTypographyExtras({ body_follows_heading: false }).value).toEqual({ body_follows_heading: false });
  Object.assign(saved.typography, extra);
  for (const headline_font of ["Roboto", "Lexend"] as const) {
    saved.typography.headline_font = headline_font;
    const t = resolveTokens(design, ref, null, saved).typography;
    expect(t.body).toBe(t.display);
    expect(t.body).toContain(headline_font);
  }
  const explicit = (themes as unknown as Record<string, ThemeRecord>)[ref.theme_id]!;
  expect(resolveTokens(design, ref, null, explicit).typography.body).toContain(explicit.typography.body_font);
  const inline = { version: 1, typography: { display: "roboto", body: "lexend", ...extra } };
  const valid = validateTheme(inline);
  expect(valid.theme).toEqual(inline);
  expect(resolveTokens(design, valid.theme).typography.body).toContain("Roboto");
});

it("P3.24 projects sheet-only motion and loads Lexend just for Walk P1", () => {
  const sheet = { backdrop_ms: 200, enter_ms: 350, exit_ms: 280, font: "lexend" };
  const popup = sections.find(row => row.id === 103)!;
  expect(popup.display_mode).toBe("popup");
  const group = dynSectionFields().find(field => field.key === "popup_sheet")!;
  expect(group).toBeDefined();
  expect(group.validate(sheet)).toEqual([]);
  expect(group.project(sheet)).toEqual(sheet);
  for (const invalid of [{ font: "unsafe" }, { exit_ms: -1 }, { enter_ms: 9.4 }, { backdrop_ms: 99999 }]) {
    expect(group.validate(invalid).length).toBeGreaterThan(0);
    expect(group.project(invalid)).toBeUndefined();
  }
  const section = { section_public_id: popup.public_id, display_mode: "popup", components: [], dyn: { popup_sheet: sheet } };
  const sheetCss = (list: unknown[]) => dynamicPageCss({ sections: list } as LeadgenPublicConfig, null, resolveTokens(design).roles);
  const css = sheetCss([section]);
  expect(css).toContain("lexend-400");
  expect(css).toContain(popup.public_id);
  expect(css).toContain("font-family:'Lexend'");
  expect(sheetCss([{ ...section, dyn: {} }])).not.toContain("lexend-400");
});

it.each([true, false])("P1.45 enables 600 ms from visible reveal on branch %s, waits for a tap and resets on Back", async branch => {
  expect(delayField.validate(0.6)).toEqual([]);
  expect(delayField.project(0.6)).toBe(0.6);
  expect(delayField.validate(-0.1).length).toBeGreaterThan(0);
  vi.useFakeTimers();
  const fixture = sections.find(row => row.id === 104)!;
  const { components } = JSON.parse(fixture.content_json!);
  const part = components.find((node: { type: string }) => node.type === "Stack").children[1];
  // Apply the hand build's reveal and glow to the fixture's nested button.
  part.props.dyn.motion = { enter: "fade", start: "delay", delay_s: 3.6, turns: "glow" };
  const section = { section_public_id: fixture.public_id, dyn: { continue_delay_s: 0.6 }, components: projectSectionComponents([part], true) };
  const doc = miniDocument('<html><head></head><body><section><div><button data-lg-continue>Continue</button></div></section></body></html>');
  const el = doc.querySelector("section")!;
  const button = doc.querySelector("button")!;
  const stack = doc.querySelector("div")!;
  const next = vi.fn();
  Object.assign(button, { dispatchEvent: (event: Event) => button.fire(event.type) });
  Object.assign(button.style, {
    setProperty(key: string, value: string) { button.style[key] = value; },
    removeProperty(key: string) { delete button.style[key]; },
  });
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("document", doc);
  vi.stubGlobal("matchMedia", () => Object.assign(new EventTarget(), { matches: false }));
  vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "", animationName: "none" }));
  // Deliver mutation records to L4 for the entrance and L5 for the release.
  type Delivery = (changes: { oldValue: string | null }[]) => void;
  const subs = new Map<MiniNode, Delivery>();
  vi.stubGlobal("MutationObserver", class {
    target?: MiniNode;
    constructor(private cb: Delivery) {}
    observe(target: MiniNode) { this.target = target; subs.set(target, this.cb); }
    disconnect() { if (this.target) subs.delete(this.target); }
  });
  const timingModule = "../src/public/leadgen/dynamic/l4/client/timing";
  const motionModule = "../src/public/leadgen/dynamic/l5/client/motion";
  const { hooks } = await import(/* @vite-ignore */ timingModule);
  const { motionHooks } = await import(/* @vite-ignore */ motionModule);
  const engine = { config: { sections: [section] }, current: () => 0, sectionEl: () => el, next };
  hooks.boot(engine);
  motionHooks.boot(engine);
  motionHooks.decorateComponent(section.components[0], button);
  for (const back of [false, true]) {
    if (branch) stack.setAttribute("hidden", "");
    hooks.screenEnter(0, section, el);
    motionHooks.screenEnter(0, section, el);
    await vi.advanceTimersByTimeAsync(3599);
    expect(button.getAttribute("data-lg-motion")).toBe("pending");
    expect(hooks.beforeNext(0)).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    stack.removeAttribute("hidden");
    expect(button.getAttribute("data-lg-motion")).toBe("in");
    subs.get(el)!([{ oldValue: "pending" }]);
    const oldValue = button.getAttribute("aria-disabled");
    expect(oldValue).toBe("true");
    await vi.advanceTimersByTimeAsync(599);
    expect(hooks.beforeNext(0)).toBe(false);
    expect(button.hasAttribute("data-lg-turn-on")).toBe(false);
    if (back) {
      await vi.advanceTimersByTimeAsync(1);
      expect(button.hasAttribute("aria-disabled")).toBe(false);
      subs.get(button)!([{ oldValue }]);
      expect(button.getAttribute("data-lg-turn-on")).toBe("glow");
      await vi.advanceTimersByTimeAsync(9000);
      expect(next).not.toHaveBeenCalled();
      expect(hooks.beforeNext(0)).not.toBe(false);
    }
    hooks.screenLeave(0, section);
    motionHooks.screenLeave(0);
  }
});

it("P3.24 validates optional sheet defaults and applies the theme font only to sheets without an override", () => {
  expect(popupsThemeGroup.validate({ font: "lexend", enter_ms: 0, exit_ms: 5000, backdrop_ms: 200 })).toEqual([]);
  for (const invalid of [{ font: "unsafe" }, { exit_ms: -1 }, { enter_ms: 9.4 }, { backdrop_ms: 5001 }]) {
    expect(popupsThemeGroup.validate(invalid)).toHaveLength(1);
  }
  const section = { section_public_id: "demo", display_mode: "popup", components: [] };
  const stored = (themes as unknown as Record<string, ThemeRecord>)["thm_new-theme-3"]!;
  const css = (font?: string) => dynamicPageCss({ sections: [
    section, { ...section, section_public_id: "override", dyn: { popup_sheet: { font: "roboto" } } },
  ] } as unknown as LeadgenPublicConfig, { ...stored, dyn: { popups: { font } } }, resolveTokens(design).roles);
  expect(css("lexend")).toContain("lexend-400");
  expect(css("lexend")).toContain('.lg-dyn-popup--sheet > [data-lg-section-id="demo"]');
  expect(css("lexend")).toContain('[data-lg-section-id="override"]');
  expect(css("lexend")).not.toContain('.lg-dyn-popup--sheet > [data-lg-section-id="override"]');
  expect(css()).not.toContain("lexend-400");
});

it.each(["section", "theme", "override"])("P3.24 opens and dismisses the authored sheet with %s motion and honours reduced motion", async source => {
  vi.useFakeTimers();
  const id = sections.find(row => row.id === 103)!.public_id;
  const doc = Object.assign(miniDocument(`<html><head></head><body><main id="lg-funnel-root"><section data-lg-section data-lg-section-id="${id}"></section></main></body></html>`),
    { createComment: () => new MiniNode("#comment", 8) });
  const main = doc.querySelector("main")!;
  const root = doc.querySelector("section")!;
  Object.assign(main, {
    replaceChild(child: MiniNode, old: MiniNode) {
      child.parentNode?.removeChild(child);
      main.childNodes.splice(main.childNodes.indexOf(old), 1, child);
      child.parentNode = main;
      old.parentNode = null;
    },
  });
  doc.createElement = tag => Object.assign(new MiniNode(tag), { focus() {}, dataset: {} });
  let reduced = false;
  vi.stubGlobal("window", { __LG_DYN__: { c: vi.fn(), emit: vi.fn() }, setTimeout, clearTimeout,
    matchMedia: () => ({ matches: reduced }) });
  vi.stubGlobal("document", doc);
  vi.stubGlobal("HTMLElement", MiniNode);
  vi.stubGlobal("CSS", { escape: (v: string) => v });
  const motion = { enter_ms: 350, exit_ms: 280, backdrop_ms: 200 };
  const vars = popupsThemeGroup.cssVars({ shape: "sheet", close_button: "none",
    ...(source === "section" ? {} : motion), ...(source === "override" && { exit_ms: 400 }) });
  vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: (k: string) => vars[k] ?? "" }));
  const module = "../src/public/leadgen/dynamic/l7/client/popup";
  const { popupHooks, open, close } = await import(/* @vite-ignore */ module);
  const section = { section_public_id: id, display_mode: "popup", components: [],
    dyn: { popup_sheet: source === "theme" ? undefined : source === "override" ? { exit_ms: 280 } : motion } };
  popupHooks.boot({ config: { sections: [section] }, current: () => 0, sectionEl: () => root, answers: () => ({}) });
  expect(open(id, "manual")).toBe(true);
  const host = root.parentNode!;
  const style = host.querySelector("style")!.textContent;
  expect(style).toContain("prefers-reduced-motion:no-preference");
  expect(style).toContain("animation-duration:350ms");
  expect(style).toContain("lg-dyn-l7-shade-in 200ms");
  expect(style).toContain("lg-dyn-l7-sheet-out 280ms");
  close("escape");
  vi.advanceTimersByTime(279);
  expect(host.hidden).toBe(false);
  vi.advanceTimersByTime(1);
  expect(host.hidden).toBe(true);
  expect(root.parentNode).toBe(main);
  expect(host.querySelector("style")).toBeNull();
  reduced = true;
  expect(open(id, "manual")).toBe(true);
  close("escape");
  expect(host.hidden).toBe(true);
  expect(root.parentNode).toBe(main);
});
