import { createContext, runInContext } from "node:vm";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import type { ThemeRecord } from "../src/public/leadgen/designs/theme";
import { dynThemeCss, dynThemeCssVars } from "../src/public/leadgen/designs/theme-dyn";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import type { LgDynEngineApi, LgDynRuntime } from "../src/public/leadgen/dynamic/client/hooks";
import { popupsThemeGroup, popupThemeValues } from "../src/public/leadgen/dynamic/l7/theme-popups";
import {
  __resetDynamicRegistryForTests, dynThemeGroups, registerDynamicLanes, registerDynThemeGroup,
} from "../src/public/leadgen/dynamic/registry";
import { ACTION_CLOSE_POPUP, ACTION_OPEN_POPUP } from "../src/public/leadgen/dynamic/shared/actions";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const theme: ThemeRecord = {
  id: "thm_popup", name: "Pop-up frame",
  roles: { brand_primary: "#1B3A5C", accent: "#F5C518", page_bg: "#F4F6F9", card: "#FFFFFF",
    text: "#1A1F36", success: "#0E7C3A", error: "#B23A2C" },
  typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};
const saved = (popups: Record<string, unknown>) => ({ ...theme, dyn: { popups } });
const defaults = { shape: "card", corner: "large", shadow: "soft", backdrop: 60, toast_seconds: 4 };
const savedFrame = { shape: "sheet", corner: "small", shadow: "strong", backdrop: 37, toast_seconds: 2.5 };
const takesVar = "--lg-dyn-popups-takes";
const behindVar = "--lg-dyn-popups-page-behind";
let engineJs: string, popupJs: string;

beforeAll(async () => {
  const { engine, packs } = await buildDynamicRuntime();
  engineJs = engine.js;
  popupJs = packs.l7!.js;
});
beforeEach(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
});
afterEach(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it.each([
  { label: "no theme", record: null, settings: {}, values: defaults },
  { label: "a saved theme without pop-ups", record: theme, settings: {}, values: defaults },
  { label: "an existing pop-up frame", record: saved(savedFrame), settings: savedFrame, values: savedFrame },
])("preserves the settings and stylesheet bytes for $label", ({ record, settings, values }) => {
  // The five declarations from a1019481. Keep all other groups and the shared renderer at HEAD.
  const vars = {
    "--lg-dyn-popups-shape": values.shape, "--lg-dyn-popups-corner": values.corner,
    "--lg-dyn-popups-shadow": values.shadow, "--lg-dyn-popups-backdrop": String(values.backdrop),
    "--lg-dyn-popups-toast-seconds": String(values.toast_seconds),
  };
  expect(popupsThemeGroup.defaults).toStrictEqual(defaults);
  expect(JSON.stringify(popupThemeValues(settings))).toBe(JSON.stringify(values));
  expect(JSON.stringify(popupsThemeGroup.cssVars(settings))).toBe(JSON.stringify(vars));
  const stylesheet = dynThemeCss(record);
  const groups = [...dynThemeGroups()];
  __resetDynamicRegistryForTests();
  registerDynamicLanes([{ register() {
    for (const group of groups) {
      registerDynThemeGroup(group.key === "popups" ? { ...group, defaults, cssVars: () => vars, css: undefined } : group);
    }
  } }]);
  expect(stylesheet).toBe(dynThemeCss(record));
});

it.each([0.1, 0.3, 1, 2])("accepts %s seconds and emits the saved frame duration", takes => {
  expect(popupsThemeGroup.validate({ takes })).toEqual([]);
  expect(popupThemeValues({ takes })).toStrictEqual({ ...defaults, takes });
  expect(dynThemeCssVars(saved({ takes }))[takesVar]).toBe(takes + "s");
  expect(dynThemeCss(saved({ takes }))).toContain(takesVar + ":" + takes + "s");
});

it.each(["dims", "dims_blurs"])("accepts and emits the %s page treatment on its own", page_behind => {
  expect(popupsThemeGroup.validate({ page_behind })).toEqual([]);
  expect(popupThemeValues({ page_behind })).toStrictEqual({ ...defaults, page_behind });
  const vars = dynThemeCssVars(saved({ page_behind }));
  expect(vars[behindVar]).toBe(page_behind);
  expect(vars).not.toHaveProperty(takesVar);
});

it.each([
  { key: "takes", invalid: [0.09, 2.01, NaN, Infinity, "0.3", false, null], message: /0\.1.*2 seconds/i },
  { key: "page_behind", invalid: ["blur", "", false, null, 1], message: /dims.*dims and blurs/i },
])("rejects invalid $key values and omits them from the frame", ({ key, invalid, message }) => {
  for (const value of invalid) {
    const settings = { ...savedFrame, [key]: value };
    expect(popupsThemeGroup.validate(settings)).toEqual([{ path: key, code: "invalid_" + key, message: expect.stringMatching(message) }]);
    expect(popupThemeValues(settings)).toStrictEqual(savedFrame);
    expect(dynThemeCss(saved(settings))).toBe(dynThemeCss(saved(savedFrame)));
  }
});

function openPopup(settings: Record<string, unknown>, reduced = false) {
  vi.useFakeTimers();
  const record = saved(settings);
  const vars = dynThemeCssVars(record);
  const document = Object.assign(miniDocument('<html><head></head><body><main id="lg-funnel-root"><section data-lg-section data-lg-section-id="exit" hidden></section></main></body></html>'), {
    createComment: () => new MiniNode("#comment", 8),
  });
  const root = document.querySelector("main")!, panel = root.querySelector("section")!;
  Object.assign(root, { replaceChild(child: MiniNode, old: MiniNode) {
    child.parentNode?.removeChild(child);
    root.childNodes.splice(root.childNodes.indexOf(old), 1, child);
    child.parentNode = root;
    old.parentNode = null;
  } });
  document.createElement = tag => {
    const node = new MiniNode(tag);
    return Object.assign(node, { remove: () => node.parentNode?.removeChild(node) });
  };
  document.readyState = "loading";
  // Mini DOM has no CSS engine. Give the closing element a resolved duration
  // independent of the saved value, as a more specific visitor stylesheet could.
  const sandbox = createContext({
    document, Element: MiniNode, HTMLElement: MiniNode, CSS: { escape: String },
    window: { setTimeout, clearTimeout, matchMedia: () => ({ matches: reduced }) },
    getComputedStyle: (el: MiniNode) => ({
      getPropertyValue: (key: string) => vars[key] ?? "",
      animationDuration: el === panel ? "0.625s" : "0.2s",
    }),
  });
  const runtime: LgDynRuntime = runInContext(engineJs + "\nwindow.__LG_DYN__", sandbox);
  runtime.emit = vi.fn();
  runInContext(popupJs, sandbox);
  const section = { section_public_id: "exit", headline: "Exit offer", display_mode: "popup", components: [] };
  runtime.c("boot", { config: { sections: [section] }, current: () => 0, sectionEl: () => panel,
    answers: () => ({}), next: vi.fn() } as unknown as LgDynEngineApi);
  runtime.actions[ACTION_OPEN_POPUP]!({ section: "exit" });
  const host = document.querySelector("[data-lg-dyn-popup-open]")!;
  expect(panel.parentNode).toBe(host);
  return { host, panel, root, backdrop: host.querySelector(".lg-dyn-popup-backdrop"),
    css: dynThemeCss(record), close: () => runtime.actions[ACTION_CLOSE_POPUP]!({}) };
}

it.each([
  { shape: "card", takes: 0.3, page_behind: "dims" },
  { shape: "sheet", takes: 1, page_behind: "dims_blurs" },
])("opens a $shape for $takes seconds and uses the measured leave duration", settings => {
  const p = openPopup({ ...settings, backdrop: 37 });
  expect(p.host.classList.contains("lg-dyn-popup--" + settings.shape)).toBe(true);
  expect(p.backdrop!.style.backgroundColor).toBe("color-mix(in srgb, var(--lg-dyn-ink-backdrop,var(--lg-dyn-role-text_primary, #000)) 37%, transparent)");
  expect(Boolean(p.backdrop!.style.backdropFilter)).toBe(settings.page_behind === "dims_blurs");
  expect(p.css).toContain("[data-lg-dyn-popup-open]>[data-lg-section]{animation-duration:var(" + takesVar + ")}");
  expect(p.css).toContain(".lg-dyn-popup-backdrop{animation:lg-dyn-l7-backdrop-in var(" + takesVar + ")");
  expect(p.css).toContain("@keyframes lg-dyn-l7-backdrop-in{from{opacity:0}}");
  expect(p.css).toContain(".lg-dyn-popup-closing>:is([data-lg-section],.lg-dyn-popup-backdrop){animation:lg-dyn-l7-out var(" + takesVar + ")");
  p.close();
  expect(p.host.classList.contains("lg-dyn-popup-closing")).toBe(true);
  vi.advanceTimersByTime(624);
  expect(p.panel.parentNode).toBe(p.host);
  vi.advanceTimersByTime(1);
  expect(p.panel.parentNode).toBe(p.root);
  expect(p.panel.hidden).toBe(true);
});

it("keeps the existing timing and plain backdrop when neither field is stored", () => {
  const p = openPopup({});
  expect(p.css).not.toContain(takesVar);
  expect(p.css).not.toContain(behindVar);
  expect(p.css).not.toContain("lg-dyn-l7-backdrop-in");
  expect(p.backdrop!.style.backdropFilter).toBeFalsy();
  p.close();
  vi.advanceTimersByTime(199);
  expect(p.panel.parentNode).toBe(p.host);
  vi.advanceTimersByTime(1);
  expect(p.panel.parentNode).toBe(p.root);
});

it.each(["dims", "dims_blurs"])("opens with %s independently of the motion setting", page_behind => {
  const p = openPopup({ page_behind });
  expect(p.css).not.toContain(takesVar);
  expect(p.css).not.toContain("lg-dyn-l7-backdrop-in");
  expect(Boolean(p.backdrop!.style.backdropFilter)).toBe(page_behind === "dims_blurs");
  expect(p.backdrop!.style.backgroundColor).toContain("60%, transparent)");
});

it("applies Takes to a toast without adding a backdrop or changing its time on screen", () => {
  const p = openPopup({ shape: "toast", takes: 0.3, toast_seconds: 2 });
  expect(p.backdrop).toBeNull();
  vi.advanceTimersByTime(1999);
  expect(p.host.hasAttribute("data-lg-dyn-popup-open")).toBe(true);
  vi.advanceTimersByTime(1);
  expect(p.host.classList.contains("lg-dyn-popup-closing")).toBe(true);
  vi.advanceTimersByTime(624);
  expect(p.panel.parentNode).toBe(p.host);
  vi.advanceTimersByTime(1);
  expect(p.panel.parentNode).toBe(p.root);
});

it("keeps the blur with reduced motion and restores the panel immediately", () => {
  const p = openPopup({ takes: 2, page_behind: "dims_blurs" }, true);
  expect(p.backdrop!.style.backdropFilter).toMatch(/^blur\([1-9][\d.]*px\)$/);
  expect(p.panel.style.backdropFilter).toBeFalsy();
  expect(p.css).toMatch(/@media\s*\(prefers-reduced-motion:\s*no-preference\)\{[^@]*lg-dyn-l7-backdrop-in/);
  p.close();
  expect(p.panel.parentNode).toBe(p.root);
  expect(p.host.hidden).toBe(true);
});
