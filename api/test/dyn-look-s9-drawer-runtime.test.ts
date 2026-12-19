import { afterEach, expect, it, vi } from "vitest";
import type { LgDynEngineApi, LgDynRuntime } from "../src/public/leadgen/dynamic/client/hooks";
import { isPopupShape, popupShapes, projectPopups, validatePopups } from "../src/public/leadgen/dynamic/l7/popups-model";
import { popupsThemeGroup, popupThemeValues } from "../src/public/leadgen/dynamic/l7/theme-popups";
import { ACTION_CLOSE_POPUP, ACTION_OPEN_POPUP } from "../src/public/leadgen/dynamic/shared/actions";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const rule = { id: "help", popup: "lgs_help", trigger: { kind: "manual" }, where: [], once: false };
const shapes = ["sheet", "card", "toast", "sheet_card", "full", "side_drawer"] as const;

it("accepts and publishes every shape on a rule and as the theme default", () => {
  expect(popupShapes).toEqual(shapes);
  for (const shape of shapes) {
    const settings = { rules: [{ ...rule, shape }] };
    expect(isPopupShape(shape)).toBe(true);
    expect(validatePopups(settings)).toEqual([]);
    expect(projectPopups(settings)).toStrictEqual(settings);
    expect(popupsThemeGroup.validate({ shape })).toEqual([]);
    expect(popupThemeValues({ shape }).shape).toBe(shape);
    expect(popupsThemeGroup.cssVars({ shape })["--lg-dyn-popups-shape"]).toBe(shape);
  }
});

it("rejects unknown shapes on both paths and keeps them out of the projection", () => {
  for (const shape of ["drawer", "side-drawer", null, 1]) {
    const settings = { rules: [{ ...rule, shape }] };
    expect(isPopupShape(shape)).toBe(false);
    expect(validatePopups(settings)).toMatchObject([{ path: "rules[0].shape", code: "invalid_shape" }]);
    expect(projectPopups(settings)).toEqual({ rules: [] });
    expect(popupsThemeGroup.validate({ shape })).toMatchObject([{ path: "shape", code: "invalid_shape" }]);
    expect(popupsThemeGroup.cssVars({ shape })).toEqual(popupsThemeGroup.cssVars({}));
  }
});

it("preserves unshaped rule bytes and the original card theme", () => {
  expect(JSON.stringify(projectPopups({ rules: [rule] }))).toBe(
    '{"rules":[{"id":"help","popup":"lgs_help","trigger":{"kind":"manual"},"where":[],"once":false}]}');
  expect(popupThemeValues()).toStrictEqual({ shape: "card", corner: "large", shadow: "soft", backdrop: 60, toast_seconds: 4 });
  expect(popupsThemeGroup.cssVars({})["--lg-dyn-popups-shape"]).toBe("card");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("resolves rule over theme in the current client and slides a full-height drawer from inline end", async () => {
  vi.useFakeTimers();
  const doc = Object.assign(miniDocument(`<html><head></head><body><main id="lg-funnel-root">
    <button id="opener">Open</button>
    <section data-lg-section data-lg-section-id="${rule.popup}" hidden><button>Details</button></section>
  </main></body></html>`), { createComment: () => new MiniNode("#comment", 8), activeElement: null as MiniNode | null });
  doc.createElement = tag => {
    const node = new MiniNode(tag);
    return Object.assign(node, { remove: () => node.parentNode?.removeChild(node) });
  };
  const panel = doc.querySelector("section")!;
  const parent = panel.parentNode;
  const opener = doc.getElementById("opener")!;
  for (const node of [opener, panel.querySelector("button")!]) {
    node.focus = () => {
      if (doc.activeElement) doc.activeElement.focused = false;
      doc.activeElement = node;
      node.focused = true;
    };
  }
  opener.focus();
  let desktop = false;
  let vars = popupsThemeGroup.cssVars({});
  const win = {
    __LG_DYN__: undefined as LgDynRuntime | undefined, setTimeout, clearTimeout,
    matchMedia: (query: string) => ({ matches: query === "(prefers-reduced-motion: reduce)" || (desktop && query === "(min-width: 640px)") }),
  };
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("Element", MiniNode);
  vi.stubGlobal("HTMLElement", MiniNode);
  vi.stubGlobal("CSS", { escape: String });
  vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: (key: string) => vars[key] ?? "" }));

  // Run the current client sources, including the registered open and close actions.
  await vi.importActual("../src/public/leadgen/dynamic/client/registry");
  await vi.importActual("../src/public/leadgen/dynamic/l7/client/pack");
  const runtime = win.__LG_DYN__!;
  runtime.emit = vi.fn();
  const quote = { popups: projectPopups({ rules: [rule] }) };
  const section = { section_public_id: rule.popup, display_mode: "popup", components: [] };
  runtime.c("boot", {
    config: { sections: [section], dyn: { quote } }, sectionEl: () => panel, current: () => 0, answers: () => ({}),
  } as unknown as LgDynEngineApi);
  const open = () => {
    runtime.actions[ACTION_OPEN_POPUP]!({ section: rule.popup });
    return doc.querySelector("[data-lg-dyn-popup-open]")!;
  };
  expect(open().className).toBe("lg-dyn-popup-host lg-dyn-popup--card");
  runtime.actions[ACTION_CLOSE_POPUP]!({ section: rule.popup });
  for (desktop of [false, true]) {
    for (const shape of shapes) {
      const expected = shape === "sheet_card" ? (desktop ? "card" : "sheet") : shape;
      for (const [theme, override] of [[shape, undefined], [shape === "side_drawer" ? "sheet" : "side_drawer", shape]]) {
        vars = popupsThemeGroup.cssVars({ shape: theme });
        quote.popups = projectPopups({ rules: [override ? { ...rule, shape: override } : rule] });
        const host = open();
        expect(host.className).toBe("lg-dyn-popup-host lg-dyn-popup--" + expected);
        expect(panel.parentNode).toBe(host);
        if (shape === "side_drawer") {
          expect(panel.querySelector("button")!.focused).toBe(true);
          expect(host.querySelector("[data-lg-dyn-popup-x]")?.getAttribute("aria-label")).toBe("Close");
          expect(host.querySelector(".lg-dyn-popup-backdrop")).not.toBeNull();
        }
        if (shape === "side_drawer" && !override) host.querySelector(".lg-dyn-popup-backdrop")!.click();
        else runtime.actions[ACTION_CLOSE_POPUP]!({ section: rule.popup });
        expect(doc.activeElement).toBe(opener);
        expect(panel.parentNode).toBe(parent);
        expect(host.hidden).toBe(true);
      }
    }
  }

  const css = doc.getElementById("lg-dyn-l7")!.textContent;
  expect(css).toMatch(/\.lg-dyn-popup--side_drawer\s*\{[^}]*justify-content:flex-end/);
  const drawer = css.match(/\.lg-dyn-popup--side_drawer > \[data-lg-section\]\s*\{([^}]+)\}/)![1]!;
  expect(drawer).toMatch(/(?:^|;)\s*height:100%/);
  expect(drawer).toContain("max-height:none");
  expect(drawer).toMatch(/animation(?:-name)?:lg-dyn-l7-drawer-in\b/);
  expect(css).toMatch(/@keyframes lg-dyn-l7-drawer-in\s*\{\s*from\s*\{\s*transform:translateX\(var\(--lg-dyn-drawer-from,\s*100%\)\)/);
  expect(css).toMatch(/\.lg-dyn-popup--side_drawer:dir\(rtl\)\s*\{[^}]*--lg-dyn-drawer-from:-100%/);
  expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{[^}]*\.lg-dyn-popup-host > \[data-lg-section\]\s*\{\s*animation:none/);
});
