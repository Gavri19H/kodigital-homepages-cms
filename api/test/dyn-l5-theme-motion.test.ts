import { afterEach, beforeEach, expect, it, onTestFinished } from "vitest";
import admin from "../src/admin/router";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import type { ThemeRecord } from "../src/public/leadgen/designs/theme";
import { dynThemeCss, dynThemeCssVars } from "../src/public/leadgen/designs/theme-dyn";
import { LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { register } from "../src/public/leadgen/dynamic/l5";
import {
  MOTION_ENTER_FROM, MOTION_SCREEN_FROM, MOTION_SPEED_MS, MOTION_THEME_DEFAULTS, MOTION_THEME_OPTIONS,
  motionThemeCss, motionThemeCssVars, validateMotionTheme,
} from "../src/public/leadgen/dynamic/l5/theme-motion";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { createDb, env as sqliteEnv } from "./helpers/x06-a2-sqlite";

beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([{ register }]);
});
afterEach(__resetDynamicRegistryForTests);

const theme: ThemeRecord = {
  id: "thm_motion", name: "Motion",
  roles: {
    brand_primary: "#193A57", accent: "#F5C518", page_bg: "#F4F6F9", card: "#FAF4EC",
    text: "#1A1F36", success: "#0E7C3A", error: "#B23A2C",
  },
  typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};

it("registers the eight motion variables and merges a saved speed and entrance over the defaults", () => {
  expect(MOTION_THEME_DEFAULTS).toEqual({ speed: "normal", enter: "fade_up", screen: "fade", reduce: true });
  const { speed, enter, screen } = MOTION_THEME_DEFAULTS;
  const defaults = {
    "--lg-dyn-motion-ms": `${MOTION_SPEED_MS[speed]}ms`,
    "--lg-dyn-motion-ease": "cubic-bezier(.22,1,.36,1)",
    "--lg-dyn-motion-from": MOTION_ENTER_FROM[enter],
    "--lg-dyn-motion-from-opacity": "0",
    "--lg-dyn-motion-screen-from": MOTION_SCREEN_FROM[screen],
    "--lg-dyn-motion-screen-opacity": "0",
    "--lg-dyn-motion-screen-ms": `${MOTION_SPEED_MS[speed]}ms`,
    "--lg-dyn-motion-reduce": "1",
  };
  expect(motionThemeCssVars({})).toEqual(defaults);
  expect(dynThemeCssVars(null)).toMatchObject(defaults);
  expect(dynThemeCssVars(theme)).toMatchObject(defaults);
  const record = { ...theme, dyn: { motion: { speed: "quick", enter: "none" } } };
  expect(dynThemeCssVars(record)).toMatchObject({
    ...defaults,
    "--lg-dyn-motion-ms": `${MOTION_SPEED_MS.quick}ms`,
    "--lg-dyn-motion-screen-ms": `${MOTION_SPEED_MS.quick}ms`,
    "--lg-dyn-motion-from": MOTION_ENTER_FROM.none,
    "--lg-dyn-motion-from-opacity": "1",
  });
  expect(dynThemeCss(null)).toContain(motionThemeCss({}));
  const outline = { selected: "outline", reduce: false };
  expect(dynThemeCss({ ...theme, dyn: { motion: outline } })).toContain(motionThemeCss(outline));
});

it("resolves every entrance and screen transition, including a zero-duration screen change", () => {
  for (const enter of MOTION_THEME_OPTIONS.enter) {
    expect(motionThemeCssVars({ enter })).toMatchObject({
      "--lg-dyn-motion-from": MOTION_ENTER_FROM[enter],
      "--lg-dyn-motion-from-opacity": enter === "none" ? "1" : "0",
    });
  }
  for (const speed of MOTION_THEME_OPTIONS.speed) {
    for (const screen of MOTION_THEME_OPTIONS.screen) {
      expect(motionThemeCssVars({ speed, screen, reduce: false })).toMatchObject({
        "--lg-dyn-motion-ms": `${MOTION_SPEED_MS[speed]}ms`,
        "--lg-dyn-motion-screen-from": MOTION_SCREEN_FROM[screen],
        "--lg-dyn-motion-screen-opacity": screen === "none" ? "1" : "0",
        "--lg-dyn-motion-screen-ms": screen === "none" ? "0ms" : `${MOTION_SPEED_MS[speed]}ms`,
        "--lg-dyn-motion-reduce": "0",
      });
    }
  }
});

it("accepts an empty group and every combination of the motion options", () => {
  expect(validateMotionTheme({})).toEqual([]);
  let combinations: Record<string, unknown>[] = [{}];
  for (const [field, options] of Object.entries(MOTION_THEME_OPTIONS)) {
    combinations = combinations.flatMap(settings => options.map(option => ({ ...settings, [field]: option })));
  }
  for (const settings of combinations) expect(validateMotionTheme(settings), JSON.stringify(settings)).toEqual([]);
});

it.each([
  ["speed", "fast", "Calm, Normal or Quick"],
  ["enter", "fade", "Fade up, Slide, Pop or None"],
  ["screen", "pop", "Fade, Slide or None"],
  ["selected", "mark", "Filled, Outline or Tick"],
  ["reduce", "false", "true or false"],
  ["reduce", 0, "true or false"],
  ["duration", 250, "Speed, Enter, Screen, Selected answer or Reduce motion"],
  ["constructor", {}, "Speed, Enter, Screen, Selected answer or Reduce motion"],
] as const)("reports the field and allowed choices for %s = %j", (path, value, words) => {
  expect(validateMotionTheme({ [path]: value })).toEqual([
    { path, code: expect.any(String), message: expect.stringContaining(words) },
  ]);
});

it("reports invalid group shapes and falls back to defaults for malformed stored options", () => {
  for (const value of [null, [], false, "quick"]) {
    expect(validateMotionTheme(value)).toMatchObject([{ path: "" }]);
  }
  const malformed = { speed: "constructor", enter: {}, screen: "<", selected: "<", reduce: "false" };
  expect(validateMotionTheme(malformed).map(issue => issue.path)).toEqual(Object.keys(malformed));
  expect(motionThemeCssVars(malformed)).toEqual(motionThemeCssVars({}));
  expect(motionThemeCss(malformed)).toBe(motionThemeCss({}));
});

it("defines each animation once and connects the part, loop, screen and unarmed fallback states", () => {
  const css = motionThemeCss({});
  const names = Array.from(css.matchAll(/@keyframes\s+([\w-]+)/g), match => match[1]);
  expect(names.sort()).toEqual(["lg-dyn-enter", "lg-dyn-failsafe", "lg-dyn-float", "lg-dyn-pulse", "lg-dyn-screen", "lg-dyn-shine"]);
  expect(css).toContain('[data-lg-motion="pending"]{opacity:0}');
  expect(css).toContain('[data-lg-motion="pending"]:not([data-lg-motion-armed]){animation:lg-dyn-failsafe 0s 10s forwards}');
  expect(css).toContain("@keyframes lg-dyn-failsafe{to{opacity:1;transform:none}}");
  for (const [name, selector, opacity, from, ms] of [
    ["lg-dyn-enter", '[data-lg-motion="in"]', "from-opacity", "from", "ms"],
    ["lg-dyn-screen", "[data-lg-screen-in]", "screen-opacity", "screen-from", "screen-ms"],
  ]) {
    expect(css).toContain(`@keyframes ${name}{from{opacity:var(--lg-dyn-motion-${opacity});transform:var(--lg-dyn-motion-${from})}to{opacity:1;transform:none}}`);
    expect(css).toContain(`${selector}{animation:${name} var(--lg-dyn-motion-${ms}) var(--lg-dyn-motion-ease) both}`);
  }
  for (const [loop, duration, midpoint] of [["pulse", "1.6s", "scale(1.04)"], ["float", "3s", "translateY(-6px)"]]) {
    expect(css).toContain(`@keyframes lg-dyn-${loop}{50%{transform:${midpoint}}`);
    expect(css).toContain(`[data-lg-loop="${loop}"]{animation:lg-dyn-${loop} ${duration} ease-in-out infinite}`);
  }
  expect(css).toMatch(/@keyframes lg-dyn-shine\{from\{background-position:[^}]+\}to\{background-position:/);
  const shineHost = css.match(/\[data-lg-loop="shine"\]\{([^}]+)\}/)?.[1];
  expect(shineHost).toContain("position:relative");
  expect(shineHost).not.toMatch(/overflow|clip-path/);
  const shine = css.match(/\[data-lg-loop="shine"\]::after\{([^}]+)\}/)?.[1];
  expect(shine).toContain("linear-gradient(");
  expect(shine).toContain("color-mix(in srgb,var(--lg-dyn-role-button_primary_text, #fff) 50%,transparent)");
  expect(shine).toContain("border-radius:inherit");
  expect(shine).toContain("pointer-events:none");
  expect(shine).toContain("animation:lg-dyn-shine 2.4s ease-in-out infinite");
});

it("guards pending visibility before hydration for reduced motion and disabled scripting", () => {
  for (const reduce of [true, false]) {
    const css = motionThemeCss({ reduce });
    const guard = "@media (scripting: enabled)" + (reduce ? " and (prefers-reduced-motion: no-preference)" : "");
    const hidden = '[data-lg-motion="pending"]{opacity:0}';
    expect(css).toContain(guard + "{" + hidden);
    expect(css.replace(guard + "{" + hidden, "")).not.toContain(hidden);
  }
});

it("limits Outline to selected choices in non-Mark button, Yes/No and card groups", () => {
  const css = motionThemeCss({ selected: "outline" });
  const rules = Array.from(css.matchAll(/([^{}]+)\{([^{}]*box-shadow:[^{}]*)\}/g));
  expect(rules).toHaveLength(2);
  for (const [, selector, declarations] of rules) {
    expect(selector).toContain(':not([data-card-select="mark"])');
    expect(selector).toContain("[data-lg-choice]");
    for (const state of [".lg-selected", '[aria-checked="true"]', '[data-selected="true"]']) expect(selector).toContain(state);
    expect(declarations).toContain("background:var(--lg-answer-bg,");
    expect(declarations).toContain("box-shadow:inset 0 0 0 2px var(--lg-dyn-role-brand_primary, #1b3a5c)");
  }
  const button = rules.find(([, selector]) => selector!.includes(".lg-answer-group"));
  const card = rules.find(([, selector]) => selector!.includes(".lg-card-grid"));
  expect(button?.[2]).toContain("var(--lg-dyn-role-card_background");
  expect(card?.[2]).toContain(getFunnelDesign().iconCard.background);
});

it("emits Outline and reduced-motion rules only for their settings and keeps the stylesheet free of markup", () => {
  for (const selected of [undefined, ...MOTION_THEME_OPTIONS.selected]) {
    for (const reduce of [undefined, ...MOTION_THEME_OPTIONS.reduce]) {
      const css = motionThemeCss({ selected, reduce });
      expect(css.includes("box-shadow:inset")).toBe(selected === "outline");
      expect(css.includes("@media (prefers-reduced-motion: reduce)")).toBe(reduce !== false);
      expect(css).not.toContain("<");
    }
  }
  const reduced = motionThemeCss({}).split("@media (prefers-reduced-motion: reduce)")[1];
  for (const name of ["ms", "screen-ms"]) expect(reduced).toContain(`--lg-dyn-motion-${name}:1ms`);
  for (const name of ["from", "screen-from"]) expect(reduced).toContain(`--lg-dyn-motion-${name}:none`);
  expect(reduced).toContain('[data-lg-motion="in"],[data-lg-screen-in]');
  expect(reduced).toContain("[data-lg-loop],[data-lg-loop]::after{animation:none!important}");
});

it("rejects an invalid theme PATCH at dyn.motion.speed and reads a valid PATCH from the theme store", async () => {
  const db = createDb();
  onTestFinished(() => db.close());
  const { kv } = makeKvStub();
  const env = { ...sqliteEnv(db), CACHE: kv };
  const themes = "/api/admin/leadgen/themes";
  const item = `${themes}/${theme.id}`;
  function write(method: string, path: string, body: unknown) {
    return admin.request(path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, env);
  }
  expect((await write("POST", themes, theme)).status).toBe(201);
  const before = await kv.get(LEADGEN_THEMES_KV_KEY);
  const invalid = await write("PATCH", item, { dyn: { motion: { speed: "fast" } } });
  expect(invalid.status).toBe(400);
  expect(await invalid.json()).toMatchObject({ fields: { "dyn.motion.speed": "Speed must be Calm, Normal or Quick." } });
  expect(await kv.get(LEADGEN_THEMES_KV_KEY)).toBe(before);

  const dyn = { motion: { speed: "calm", selected: "outline", reduce: false } };
  expect((await write("PATCH", item, { dyn })).status).toBe(200);
  const read = await admin.request(item, {}, env);
  expect(read.status).toBe(200);
  expect(await read.json()).toEqual({ item: { ...theme, dyn } });
});
