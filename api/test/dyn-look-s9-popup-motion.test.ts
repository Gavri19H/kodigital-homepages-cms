import { afterEach, expect, it, vi } from "vitest";
import { popupsThemeGroup } from "../src/public/leadgen/dynamic/l7/theme-popups";
import { LOOK_SCOPE, lookCss } from "../src/public/leadgen/look/css";
import type { LookValues } from "../src/public/leadgen/look/shape";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.resetModules();
});

async function page() {
  vi.useFakeTimers();
  const doc = Object.assign(miniDocument(`<html><head></head><body><main id="lg-funnel-root">
    <section data-lg-section data-lg-section-id="notice" hidden></section>
  </main></body></html>`), { createComment: () => new MiniNode("#comment", 8) });
  const panel = doc.querySelector("section")!;
  const parent = panel.parentNode!;
  doc.createElement = tag => {
    const node = new MiniNode(tag);
    return Object.assign(node, { remove: () => node.parentNode?.removeChild(node) });
  };
  let reduced = false;
  let theme: Record<string, string> = {};
  let properties = new Map<string, string>();
  const computed = (el: MiniNode) => ({
    animationDuration: el === panel ? "0.625s" : "0.2s",
    getPropertyValue(key: string) {
      if (el === panel && panel.parentNode?.classList.contains("lg-dyn-popup-host")) return properties.get(key) ?? "";
      return el === doc.documentElement ? theme[key] ?? "" : "";
    },
  });
  const runtime = { c: vi.fn(), emit: vi.fn() };
  vi.stubGlobal("window", { __LG_DYN__: runtime, setTimeout, clearTimeout, getComputedStyle: computed,
    matchMedia: (query: string) => ({ matches: reduced && query === "(prefers-reduced-motion: reduce)" }) });
  vi.stubGlobal("document", doc);
  vi.stubGlobal("HTMLElement", MiniNode);
  vi.stubGlobal("CSS", { escape: String });
  vi.stubGlobal("getComputedStyle", computed);
  const source = "../src/public/leadgen/dynamic/l7/client/popup";
  const { popupHooks, open, close } = await import(/* @vite-ignore */ source);
  const section = { section_public_id: "notice", display_mode: "popup", components: [] };
  popupHooks.boot({ config: { sections: [section] }, current: () => 0, sectionEl: () => panel, answers: () => ({}) });

  function show(shape: string, values: LookValues = {}, settings: Record<string, unknown> = {}, reduce = false) {
    reduced = reduce;
    theme = popupsThemeGroup.cssVars({ shape, ...settings });
    // The pack l5-look hands each --lg-look-play-* value over as --lg-look-motion-* (RQ-P04-31).
    // Mini DOM has no cascade. Supply the real writer's declarations on the mounted panel only.
    const css = lookCss(LOOK_SCOPE, { popup: values }, { desktopMin: "640px" }, {
      roles: [{ id: "popup", owner: "S5", label: "Pop-up", elements: [{ part: "page", selector: ".lg-dyn-popup-host > [data-lg-section]" }] }],
    });
    properties = new Map(Array.from(css.matchAll(/--lg-look-play-([\w-]+):([^!]+)!important/g), m => ["--lg-look-motion-" + m[1]!, m[2]!] as const));
    expect(open("notice", "button")).toBe(true);
    const host = panel.parentNode!;
    const rules = () => host.querySelectorAll("style").map(node => node.textContent).join("")
      .replace(/var\((--lg-look-motion-[\w-]+)\)/g, (_, key) => properties.get(key) ?? "");
    return { host, rules, base: doc.getElementById("lg-dyn-l7")!.textContent };
  }
  function dismiss(ms: number, reason = "escape", earlyEnd = false) {
    const host = panel.parentNode!;
    runtime.c.mockClear();
    runtime.emit.mockClear();
    close(reason);
    if (earlyEnd) {
      const end = { type: "animationend", animationName: "lg-dyn-l7-out" };
      panel.fire("animationend", end);
    }
    if (ms) {
      vi.advanceTimersByTime(ms - 1);
      expect(panel.parentNode).toBe(host);
      expect(runtime.c).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
    }
    expect(panel.parentNode).toBe(parent);
    expect(panel.hidden).toBe(true);
    expect(host.hidden).toBe(true);
    expect(host.querySelector("style")).toBeNull();
    expect(runtime.c).toHaveBeenCalledExactlyOnceWith("screenLeave", 0, section);
    expect(runtime.emit).toHaveBeenCalledExactlyOnceWith("popup_closed", { popup: "notice", source: "button", reason });
    expect(vi.getTimerCount()).toBe(0);
  }
  return { show, dismiss };
}

it("uses the mounted panel's entrance values and slides drawers from inline end and sheets from below", async () => {
  const { show, dismiss } = await page();
  for (const shape of ["card", "sheet", "side_drawer"]) {
    const { rules, base } = show(shape, {
      "motion.in.type": "slide", "motion.in.distance": 37, "motion.in.duration_ms": 415,
      "motion.in.delay_ms": 82, "motion.in.curve": [0.2, 0, 0.3, 1],
    }, { enter_ms: 710 });
    const drawer = shape === "side_drawer";
    const name = drawer ? "lg-dyn-l7-drawer-in" : "lg-dyn-l7-sheet-in";
    expect(rules()).toContain("prefers-reduced-motion:no-preference");
    expect(rules()).toContain(name);
    expect(rules()).toContain("37px");
    expect(rules()).toContain("415ms");
    expect(rules()).toContain("82ms");
    expect(rules()).toContain("cubic-bezier(0.2,0,0.3,1)");
    expect(base.split("@keyframes " + name)[1]!.split("}")[0]).toContain(drawer ? "translateX(" : "translateY(");
    expect(rules()).toContain("animation-fill-mode:both");
    if (drawer) {
      expect(base).toMatch(/:dir\(rtl\)\s*\{[^}]*--lg-dyn-drawer-sign:-1/);
      expect(rules()).toContain("--lg-dyn-drawer-from:calc(var(--lg-dyn-drawer-sign,1) * 37px)");
    }
    dismiss(200);
  }
});

it("waits for the stored exit delay and duration or a longer sheet backdrop before cleanup", async () => {
  const { show, dismiss } = await page();
  for (const [shape, type, name] of [
    ["card", "fade", "lg-dyn-l7-out"], ["full", "scale", "lg-dyn-l7-card-out"],
    ["sheet", "slide", "lg-dyn-l7-sheet-out"], ["side_drawer", "slide", "lg-dyn-l7-drawer-out"],
  ] as const) {
    const { rules, base } = show(shape, {
      "motion.in.type": "fade", "motion.in.duration_ms": 45,
      "motion.out.type": type, "motion.out.duration_ms": 270, "motion.out.delay_ms": 53,
      "motion.out.curve": "linear", ...(type === "slide" && { "motion.out.distance": -26 }),
    }, { takes: 0.9, exit_ms: 710, backdrop_ms: 364 });
    expect(rules()).toContain("animation-name:lg-dyn-l7-shade-in");
    const exit = rules().match(/\.lg-dyn-popup-closing > \[data-lg-section-id=[^\]]+\]\{([^}]+)\}/)?.[1] ?? "";
    expect(exit).toContain(name);
    expect(exit).toContain("270ms");
    expect(exit).toContain("53ms");
    expect(exit).toContain("linear");
    if (type === "slide") {
      expect(exit).toContain("-26px");
      expect(base.split("@keyframes " + name)[1]!.split("}")[0]).toContain(shape === "side_drawer" ? "translateX(" : "translateY(");
    }
    dismiss(shape === "sheet" ? 364 : 323, "escape", true);
  }
  const partial = show("sheet", { "motion.in.type": "scale", "motion.out.delay_ms": 63 }, { enter_ms: 151, exit_ms: 280 });
  expect(partial.rules()).toContain("animation-name:lg-dyn-l7-card-in");
  expect(partial.rules()).toContain("animation-duration:151ms");
  dismiss(343);
  const blurred = show("side_drawer", { "motion.in.type": "none", "motion.out.delay_ms": 29 }, { page_behind: "dims_blurs" });
  expect(blurred.rules()).toContain("animation-name:none");
  dismiss(654);
});

it("preserves unset timing on reused dialogs, explicit zero, no animation and reduced motion", async () => {
  const { show, dismiss } = await page();
  for (const shape of ["card", "sheet", "sheet_card", "side_drawer", "toast"]) {
    show(shape, { "motion.out.duration_ms": 0, "motion.out.delay_ms": 31 });
    dismiss(31);
    expect(show(shape).rules()).toBe("");
    dismiss(200);
    show(shape, {}, { takes: 0.8 });
    dismiss(625);
    show(shape, { "motion.out.type": "none", "motion.out.duration_ms": 900 });
    dismiss(0);
    show(shape, { "motion.in.type": "slide", "motion.out.delay_ms": 900 }, {}, true);
    dismiss(0);
  }
  const { rules } = show("sheet", {}, { enter_ms: 352, exit_ms: 289, backdrop_ms: 228 });
  expect(rules()).toContain("animation-duration:352ms");
  expect(rules()).toContain("lg-dyn-l7-sheet-out 289ms");
  dismiss(289);
  for (const reason of ["screen", "replaced"]) {
    show("side_drawer", { "motion.out.type": "slide", "motion.out.duration_ms": 525 });
    dismiss(0, reason);
  }
});
