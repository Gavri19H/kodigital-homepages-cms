import { afterEach, beforeEach, expect, it, onTestFinished } from "vitest";
import admin from "../src/admin/router";
import type { ThemeRecord } from "../src/public/leadgen/designs/theme";
import { dynThemeCss, dynThemeCssVars } from "../src/public/leadgen/designs/theme-dyn";
import { getThemeRecord, LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { register } from "../src/public/leadgen/dynamic/l5";
import {
  NUMBER_LOOK_DEFAULTS, TOAST_DEFAULTS, TOAST_RADII, TOAST_STYLES, validateNumberLook, validateToast,
} from "../src/public/leadgen/dynamic/l5/looks";
import { __resetDynamicRegistryForTests, dynThemeGroups, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { createDb, env as sqliteEnv } from "./helpers/x06-a2-sqlite";

beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([{ register }]);
});
afterEach(__resetDynamicRegistryForTests);

const theme: ThemeRecord = {
  id: "thm_walk", name: "Walk",
  roles: {
    brand_primary: "#163453", accent: "#389AFF", page_bg: "#F4F6F9", card: "#FFFFFF",
    text: "#242424", success: "#0E7C3A", error: "#B23A2C",
  },
  typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};

it("emits the nine registered L5 defaults on the dynamic stylesheet without a saved look", () => {
  expect(TOAST_DEFAULTS).toEqual({ style: "soft", corner: "rounded", place: "inline" });
  expect(NUMBER_LOOK_DEFAULTS).toEqual({ look: "field" });
  expect(dynThemeGroups()).toEqual(expect.arrayContaining([
    expect.objectContaining({ lane: "l5", key: "toast", defaults: TOAST_DEFAULTS }),
    expect.objectContaining({ lane: "l5", key: "number_look", defaults: NUMBER_LOOK_DEFAULTS }),
  ]));
  const style = TOAST_STYLES[TOAST_DEFAULTS.style];
  const defaults = {
    "--lg-dyn-toast-bg": style.bg,
    "--lg-dyn-toast-fg": style.fg,
    "--lg-dyn-toast-border": style.border,
    "--lg-dyn-toast-radius": TOAST_RADII[TOAST_DEFAULTS.corner],
    "--lg-dyn-toast-shadow": style.shadow,
    "--lg-dyn-toast-place": TOAST_DEFAULTS.place,
    "--lg-dyn-number-look": NUMBER_LOOK_DEFAULTS.look,
    "--lg-dyn-number-size": "48px",
    "--lg-dyn-number-weight": "700",
  };
  expect(dynThemeCssVars(null)).toMatchObject(defaults);
  expect(dynThemeCssVars(theme)).toMatchObject(defaults);
  const css = dynThemeCss(null);
  for (const [name, value] of Object.entries(defaults)) expect(css).toContain(`${name}:${value}`);
});

const text = "var(--lg-dyn-role-text_primary, #1f2937)";
const brand = "var(--lg-dyn-role-brand_primary, #1b3a5c)";
const shadow = `0 6px 18px color-mix(in srgb,${text} 10%,transparent)`;

it.each([
  { style: "soft", corner: "rounded", place: "inline", look: "field",
    bg: "var(--lg-dyn-role-surface_wash, #eef1f5)", fg: text, border: "0", radius: "14px", shadow },
  { style: "solid", corner: "pill", place: "top", look: "big",
    bg: brand, fg: "var(--lg-dyn-role-button_primary_text, #fff)", border: "0", radius: "999px", shadow },
  { style: "outline", corner: "square", place: "bottom", look: "field",
    bg: "transparent", fg: text, border: "1.5px solid " + brand, radius: "4px", shadow: "none" },
])("applies a $style toast with $corner corners at $place and the $look number look", row => {
  const toast = { style: row.style, corner: row.corner, place: row.place };
  const number_look = { look: row.look };
  expect(validateToast(toast)).toEqual([]);
  expect(validateNumberLook(number_look)).toEqual([]);
  expect(dynThemeCssVars({ ...theme, dyn: { toast, number_look } })).toMatchObject({
    "--lg-dyn-toast-bg": row.bg,
    "--lg-dyn-toast-fg": row.fg,
    "--lg-dyn-toast-border": row.border,
    "--lg-dyn-toast-radius": row.radius,
    "--lg-dyn-toast-shadow": row.shadow,
    "--lg-dyn-toast-place": row.place,
    "--lg-dyn-number-look": row.look,
    "--lg-dyn-number-size": "48px",
    "--lg-dyn-number-weight": "700",
  });
});

it.each([
  ["toast", "style", "bright", ["soft", "solid", "outline"]],
  ["toast", "corner", 14, ["rounded", "pill", "square"]],
  ["toast", "place", "middle", ["inline", "top", "bottom"]],
  ["toast", "constructor", "soft", ["style", "corner", "place"]],
  ["number_look", "look", "large", ["field", "big"]],
  ["number_look", "size", "48px", ["look"]],
] as const)("reports %s.%s at its own key and lists the allowed choices", (group, path, value, words) => {
  const validate = group === "toast" ? validateToast : validateNumberLook;
  const issues = validate({ [path]: value });
  expect(issues.map(issue => issue.path)).toEqual([path]);
  for (const word of words) expect(issues[0]!.message).toContain(word);
});

it("allows omitted options and falls back per field when stored choices are malformed", () => {
  for (const validate of [validateToast, validateNumberLook]) {
    expect(validate({})).toEqual([]);
    for (const value of [null, [], "big"]) expect(validate(value)).toMatchObject([{ path: "" }]);
  }
  const dyn = { toast: { style: "constructor", corner: false, place: "bottom" }, number_look: { look: 1 } };
  expect(dynThemeCssVars({ ...theme, dyn })).toEqual({ ...dynThemeCssVars(null), "--lg-dyn-toast-place": "bottom" });
});

it("rejects an invalid toast PATCH at dyn.toast.place and renders a valid partial PATCH from storage", async () => {
  const db = createDb();
  onTestFinished(() => db.close());
  const { kv } = makeKvStub();
  const env = { ...sqliteEnv(db), CACHE: kv };
  await kv.put(LEADGEN_THEMES_KV_KEY, JSON.stringify({ [theme.id]: theme }));
  function patch(dyn: unknown) {
    return admin.request(`/api/admin/leadgen/themes/${theme.id}`, {
      method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ dyn }),
    }, env);
  }
  const invalid = await patch({ toast: { place: "middle" } });
  expect(invalid.status).toBe(400);
  expect(await invalid.json()).toMatchObject({ fields: { "dyn.toast.place": expect.stringContaining("bottom") } });
  expect(await getThemeRecord(kv, theme.id)).toEqual(theme);

  const dyn = { toast: { corner: "pill" }, number_look: { look: "big" } };
  expect((await patch(dyn)).status).toBe(200);
  const stored = await getThemeRecord(kv, theme.id);
  expect(stored).toEqual({ ...theme, dyn });
  expect(dynThemeCssVars(stored)).toEqual({
    ...dynThemeCssVars(null), "--lg-dyn-toast-radius": TOAST_RADII.pill, "--lg-dyn-number-look": "big",
  });
});
