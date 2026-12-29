import { createContext, runInContext } from "node:vm";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import type { LgDynEngineApi, LgDynRuntime } from "../src/public/leadgen/dynamic/client/hooks";
import { projectPopups, validatePopups } from "../src/public/leadgen/dynamic/l7/popups-model";
import { popupsThemeGroup, popupThemeValues } from "../src/public/leadgen/dynamic/l7/theme-popups";
import { ACTION_OPEN_POPUP } from "../src/public/leadgen/dynamic/shared/actions";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const defaults = { shape: "card", corner: "large", shadow: "soft", backdrop: 60, toast_seconds: 4 };
const rule = { id: "exit", popup: "notice", trigger: { kind: "manual" }, where: [], once: false };
let engineJs: string, popupJs: string;
beforeAll(async () => {
  const { engine, packs } = await buildDynamicRuntime();
  engineJs = engine.js;
  popupJs = packs.l7!.js;
});
afterEach(() => vi.useRealTimers());

it.each([
  ["close_button", "none", "none"], ["close_button", "top_right", "top_right"],
  ["tap_outside_closes", false, "false"], ["tap_outside_closes", true, "true"],
  ["width_desktop", 280, "280px"], ["width_desktop", 400, "400px"], ["width_desktop", 720, "720px"],
  ["width_desktop", 721, "721px"], ["width_desktop", 960, "960px"],
  ["shape", "full", "full"],
] as const)("validates and publishes %s = %s from the saved theme", (key, value, cssValue) => {
  const settings = { [key]: value };
  expect(popupsThemeGroup.validate(settings)).toEqual([]);
  expect(popupThemeValues(settings)).toStrictEqual({ ...defaults, ...settings });
  expect(popupsThemeGroup.cssVars(settings)["--lg-dyn-popups-" + key.replaceAll("_", "-")]).toBe(cssValue);
});

it.each([
  { key: "close_button", values: ["right", true, null], message: /none.*top right/i },
  { key: "tap_outside_closes", values: ["false", 0, 1, null], message: /tap.*outside/i },
  { key: "width_desktop", values: [279, 961, 400.5, "400", NaN, Infinity, null], message: /^Enter a desktop width of 280 to 960 pixels\.$/ },
  { key: "shape", values: ["fullscreen", "", 1], message: /full screen/i },
])("rejects invalid $key choices with a correction and the original projection", ({ key, values, message }) => {
  for (const value of values) {
    const settings = { [key]: value };
    expect(popupsThemeGroup.validate(settings)).toEqual([
      { path: key, code: "invalid_" + key, message: expect.stringMatching(message) },
    ]);
    expect(popupThemeValues(settings)).toStrictEqual(defaults);
    expect(popupsThemeGroup.cssVars(settings)).toStrictEqual(popupsThemeGroup.cssVars({}));
  }
});

it("keeps the original theme and rule bytes when no frame option is stored", () => {
  const saved = { ...defaults, shape: "sheet", corner: "small", backdrop: 37 };
  expect(popupsThemeGroup.defaults).toStrictEqual(defaults);
  expect(popupsThemeGroup.validate(saved)).toEqual([]);
  expect(JSON.stringify(popupThemeValues(saved))).toBe(JSON.stringify(saved));
  expect(popupsThemeGroup.cssVars(saved)).toStrictEqual({
    "--lg-dyn-popups-shape": "sheet", "--lg-dyn-popups-corner": "small", "--lg-dyn-popups-shadow": "soft",
    "--lg-dyn-popups-backdrop": "37", "--lg-dyn-popups-toast-seconds": "4",
  });
  expect(popupsThemeGroup.css?.(saved)).toBe("");
  expect(validatePopups({ rules: [rule] })).toEqual([]);
  expect(JSON.stringify(projectPopups({ rules: [rule] }))).toBe(JSON.stringify({ rules: [rule] }));
});

it("publishes full on a rule and rejects an unknown shape", () => {
  const settings = { rules: [{ ...rule, shape: "full" }] };
  expect(validatePopups(settings)).toEqual([]);
  expect(projectPopups(settings)).toStrictEqual(settings);
  expect(validatePopups({ rules: [{ ...rule, shape: "fullscreen" }] })).toEqual([
    { path: "rules[0].shape", code: "invalid_shape", message: expect.stringMatching(/full screen/i) },
  ]);
});

function visit(settings: Record<string, unknown> = {}, ruleSettings: Record<string, unknown> = {}, width = 1280) {
  vi.useFakeTimers();
  const vars = popupsThemeGroup.cssVars(settings);
  const document = Object.assign(miniDocument(`<html><head></head><body><main id="lg-funnel-root">
    <section data-lg-section data-lg-section-id="notice" hidden><div class="lg-question-card">
      <div data-lg-question="offer" data-lg-field="offer"><button data-lg-choice="yes">Yes</button></div>
      <button data-lg-continue>Continue</button>
    </div></section></main></body></html>`), { createComment: () => new MiniNode("#comment", 8) });
  document.readyState = "loading";
  document.createElement = tag => {
    const node = new MiniNode(tag);
    return Object.assign(node, { remove: () => node.parentNode?.removeChild(node) });
  };
  const root = document.querySelector("main")!, panel = root.querySelector("section")!;
  Object.assign(root, { replaceChild(child: MiniNode, old: MiniNode) {
    child.parentNode?.removeChild(child);
    root.childNodes.splice(root.childNodes.indexOf(old), 1, child);
    old.parentNode = null;
    child.parentNode = root;
  } });
  const matchMedia = (query: string) => {
    const min = /^\(min-width:\s*(\d+)px\)$/.exec(query);
    return { matches: min ? width >= Number(min[1]) : query === "(prefers-reduced-motion: reduce)" };
  };
  const sandbox = createContext({
    document, window: { matchMedia, setTimeout, clearTimeout }, Element: MiniNode, HTMLElement: MiniNode,
    CSS: { escape: String }, getComputedStyle: (el: MiniNode) => ({
      getPropertyValue: (key: string) => key === "--lg-bp-desktop-min" && el === panel ? "800px" : vars[key] ?? "",
    }),
  });
  const runtime: LgDynRuntime = runInContext(engineJs + "\nwindow.__LG_DYN__", sandbox);
  const emit = runtime.emit = vi.fn();
  runInContext(popupJs, sandbox);
  const section = { section_public_id: "notice", display_mode: "popup", components: [{
    type: "ButtonAnswerGroup", question_id: "offer", internal_field: "offer", answer_type: "enum", props: {},
  }] };
  const answers: Record<string, string> = {};
  const choice = panel.querySelector("[data-lg-choice]")!;
  // The engine's root delegate records the choice before L7's document listener submits it.
  root.addEventListener("click", event => {
    if (event.target === choice) answers.offer = choice.getAttribute("data-lg-choice")!;
  });
  runtime.c("boot", {
    config: { sections: [section], dyn: { quote: { popups: projectPopups({ rules: [{ ...rule, ...ruleSettings }] }) } } },
    current: () => 0, sectionEl: () => panel, answers: () => answers,
  } as unknown as LgDynEngineApi);
  const open = () => runtime.actions[ACTION_OPEN_POPUP]!({ section: "notice" });
  open();
  const host = root.querySelector("[data-lg-dyn-popup-open]")!;
  expect(panel.parentNode).toBe(host);
  return { document, root, panel, host, choice, answers, open, emit, runtime, matchMedia,
    backdrop: host.querySelector(".lg-dyn-popup-backdrop"), x: host.querySelector("[data-lg-dyn-popup-x]") };
}

it("opens the original card with its close button and backdrop dismissal when nothing is stored", () => {
  const p = visit();
  expect(p.host.className).toBe("lg-dyn-popup-host lg-dyn-popup--card");
  expect(p.x?.getAttribute("aria-label")).toBe("Close");
  expect(p.host.querySelector("style")).toBeNull();
  p.backdrop!.click();
  // contract B21, L7b-19
  expect(p.emit).toHaveBeenLastCalledWith("popup_closed", { popup: "notice", source: "button", reason: "backdrop" });
});

it.each(["answer", "continue", "escape", "back"] as const)("still closes on %s with both frame exits turned off", reason => {
  const p = visit({ close_button: "none", tap_outside_closes: false });
  expect(p.x).toBeNull();
  p.backdrop!.click();
  expect(p.host.hasAttribute("data-lg-dyn-popup-open")).toBe(true);
  if (reason === "answer") p.choice.click();
  if (reason === "continue") p.panel.querySelector("[data-lg-continue]")!.click();
  if (reason === "escape") p.document.root.fire("keydown", { key: "Escape" });
  if (reason === "back") expect(p.runtime.c("back")).toBe(true);
  expect(p.panel.parentNode).toBe(p.root);
  // contract B21, L7b-19
  expect(p.emit).toHaveBeenLastCalledWith(reason === "answer" ? "lg-dyn-popup-ended" : "popup_closed", { popup: "notice", source: "button", reason });
  if (reason === "answer") expect(p.answers.offer).toBe("yes");
});

it("uses the explicit top-right close button independently of backdrop dismissal", () => {
  const p = visit({ close_button: "top_right", tap_outside_closes: false });
  p.backdrop!.click();
  expect(p.host.hasAttribute("data-lg-dyn-popup-open")).toBe(true);
  expect(p.x?.getAttribute("aria-label")).toBe("Close");
  p.x!.click();
  // contract B21, L7b-19
  expect(p.emit).toHaveBeenLastCalledWith("popup_closed", { popup: "notice", source: "button", reason: "x" });
  p.open();
  expect(p.host.querySelectorAll("[data-lg-dyn-popup-x]")).toHaveLength(1);

  const toast = visit({ shape: "toast", close_button: "top_right" });
  expect(toast.backdrop).toBeNull();
  expect(toast.x?.getAttribute("aria-label")).toBe("Close");
  vi.advanceTimersByTime(defaults.toast_seconds * 1000);
  // contract B21, L7b-19
  expect(toast.emit).toHaveBeenLastCalledWith("popup_closed", { popup: "notice", source: "button", reason: "timeout" });
});

it("can dismiss by tapping outside with the close button hidden", () => {
  const p = visit({ close_button: "none", tap_outside_closes: true });
  expect(p.x).toBeNull();
  expect(p.host.querySelector("style")!.textContent).toMatch(/padding:\s*var\(--lg-space-md/);
  p.backdrop!.click();
  // contract B21, L7b-19
  expect(p.emit).toHaveBeenLastCalledWith("popup_closed", { popup: "notice", source: "button", reason: "backdrop" });
});

it.each([390, 799, 800, 1280])("applies a saved width from the section's desktop breakpoint at %ipx", width => {
  const p = visit({ shape: "sheet_card", width_desktop: 400 }, {}, width);
  expect(p.host.classList.contains("lg-dyn-popup--" + (width >= 800 ? "card" : "sheet"))).toBe(true);
  // The browser evaluates the media condition on resize as well as when the dialog opens.
  const sheet = p.host.querySelector("style[media]");
  expect(sheet?.getAttribute("media")).toBe("(min-width: 800px)");
  expect(p.matchMedia(sheet!.getAttribute("media")!).matches).toBe(width >= 800);
  expect(sheet!.textContent).toContain("width:var(--lg-dyn-popups-width-desktop)");
});

it.each([
  { source: "theme", theme: { shape: "full" }, rule: {}, width: 390 },
  { source: "rule", theme: { shape: "sheet" }, rule: { shape: "full", panel: "page_background" }, width: 1280 },
])("opens full screen from the $source with safe-area padding and restores the section", testCase => {
  const p = visit({ ...testCase.theme, width_desktop: 400 }, testCase.rule, testCase.width);
  expect(p.host.classList.contains("lg-dyn-popup--full")).toBe(true);
  expect(p.panel.style.borderRadius).toBe("0");
  expect(p.host.querySelector("style[media]")).toBeNull();
  const css = p.host.querySelector("style")!.textContent;
  expect(css).toMatch(/\bwidth:\s*100%/);
  expect(css).toMatch(/\bheight:\s*100%/);
  expect(css).toMatch(/max-width:\s*none/);
  expect(css).toMatch(/max-height:\s*none/);
  for (const edge of ["top", "right", "bottom", "left"]) expect(css).toContain("env(safe-area-inset-" + edge);
  expect(p.x?.style.top).toContain("env(safe-area-inset-top");
  expect(p.x?.style.right).toContain("env(safe-area-inset-right");
  expect(p.document.getElementById("lg-dyn-l7")!.textContent).toContain("background:var(--lg-card)");
  if (testCase.rule.panel) expect(p.panel.style.backgroundColor).toBe("var(--lg-dyn-role-page_background,var(--lg-card))");
  p.x!.click();
  expect(p.panel.parentNode).toBe(p.root);
  expect(p.panel.style.borderRadius).toBeUndefined();
  expect(p.host.querySelector("style")).toBeNull();
});

it("uses a rule's card over a full-screen theme and applies the card's desktop width", () => {
  const p = visit({ shape: "full", width_desktop: 720 }, { shape: "card" });
  expect(p.host.classList.contains("lg-dyn-popup--card")).toBe(true);
  expect(p.host.querySelector("style[media]")).not.toBeNull();
});
