import { afterEach, beforeEach, expect, it } from "vitest";
import type { ThemeRecord } from "../src/public/leadgen/designs/theme";
import { dynThemeCss, dynThemeCssVars } from "../src/public/leadgen/designs/theme-dyn";
import { register } from "../src/public/leadgen/dynamic/l5";
import { validateToast } from "../src/public/leadgen/dynamic/l5/looks";
import {
  __resetDynamicRegistryForTests, dynThemeGroups, registerDynamicLanes, registerDynThemeGroup,
} from "../src/public/leadgen/dynamic/registry";

beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([{ register }]);
});
afterEach(__resetDynamicRegistryForTests);

const theme: ThemeRecord = {
  id: "thm_toast", name: "Short messages",
  roles: {
    brand_primary: "#163453", accent: "#389AFF", page_bg: "#F4F6F9", card: "#FFFFFF",
    text: "#242424", success: "#0E7C3A", error: "#B23A2C",
  },
  typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};

function withToast(toast: Record<string, unknown>) {
  return { ...theme, dyn: { toast } };
}

// The six declarations and empty toast rule from a1019481. Keep the other
// groups in their real registration order on both sides of the byte comparison.
const legacyVars = {
  "--lg-dyn-toast-bg": "var(--lg-dyn-role-surface_wash, #eef1f5)",
  "--lg-dyn-toast-fg": "var(--lg-dyn-role-text_primary, #1f2937)",
  "--lg-dyn-toast-border": "0",
  "--lg-dyn-toast-radius": "14px",
  "--lg-dyn-toast-shadow": "0 6px 18px color-mix(in srgb,var(--lg-dyn-role-text_primary, #1f2937) 10%,transparent)",
  "--lg-dyn-toast-place": "inline",
};
const legacyLook = { style: "outline", corner: "pill", place: "top" };

it.each([
  { label: "no theme", record: null, vars: legacyVars },
  { label: "a theme without toast settings", record: theme, vars: legacyVars },
  { label: "a saved toast look", record: withToast(legacyLook), vars: {
    ...legacyVars, "--lg-dyn-toast-bg": "transparent",
    "--lg-dyn-toast-border": "1.5px solid var(--lg-dyn-role-brand_primary, #1b3a5c)",
    "--lg-dyn-toast-radius": "999px", "--lg-dyn-toast-shadow": "none", "--lg-dyn-toast-place": "top",
  } },
])("keeps the stylesheet and variables byte-identical for $label", ({ record, vars }) => {
  const css = dynThemeCss(record);
  const variables = JSON.stringify(dynThemeCssVars(record));
  const groups = [...dynThemeGroups()];
  __resetDynamicRegistryForTests();
  for (const group of groups) {
    registerDynThemeGroup(group.key === "toast" ? { ...group, css: undefined, cssVars: () => vars } : group);
  }
  expect(css).toBe(dynThemeCss(record));
  expect(variables).toBe(JSON.stringify(dynThemeCssVars(record)));
});

const entering = "[data-l2-toast]:not([data-l2-toast-leaving])";
const leaving = "[data-l2-toast][data-l2-toast-leaving]";
const leaveHook = "--lg-dyn-toast-leave";

it.each([
  ["none", null],
  ["fade_up", "from{opacity:0;transform:translateY(.5rem)}to{opacity:1;transform:none}"],
  ["rise_bottom", "from{transform:translateY(100%)}to{transform:none}"],
  ["pop", "from{opacity:0;transform:scale(.92)}to{opacity:1;transform:none}"],
] as const)("renders the stored %s entrance on the answer toast", (appear, frames) => {
  const toast = { ...legacyLook, appear };
  expect(validateToast(toast)).toEqual([]);
  const css = dynThemeCss(withToast(toast));
  if (frames === null) {
    expect(css).toContain(`${entering}{animation:none}`);
    expect(css).not.toContain("@keyframes lg-dyn-toast-appear");
  } else {
    expect(css).toContain(`${entering}{animation:lg-dyn-toast-appear `);
    expect(css).toContain(`@keyframes lg-dyn-toast-appear{${frames}}`);
  }
  expect(css).not.toContain(leaving);
  expect(dynThemeCssVars(withToast(toast))).toEqual(dynThemeCssVars(withToast(legacyLook)));
});

it.each([
  ["fade_out", "from{opacity:1}to{opacity:0}"],
  ["drop_down", "from{transform:none}to{transform:translateY(100%)}"],
  ["stays", null],
] as const)("exposes %s to the page and styles only the leaving toast", (leave, frames) => {
  const record = withToast({ leave });
  expect(validateToast(record.dyn.toast)).toEqual([]);
  expect(dynThemeCssVars(record)[leaveHook]).toBe(leave);
  const css = dynThemeCss(record);
  expect(css).toContain(`${leaveHook}:${leave}`);
  expect(css).not.toContain(entering);
  if (frames === null) {
    expect(css).toContain(`${leaving}{animation:none}`);
    expect(css).not.toContain("@keyframes lg-dyn-toast-leave");
  } else {
    expect(css).toContain(`${leaving}{animation:lg-dyn-toast-leave `);
    expect(css).toContain(`@keyframes lg-dyn-toast-leave{${frames}}`);
  }
});

it("disables both authored animations when the visitor prefers reduced motion", () => {
  const toast = { appear: "rise_bottom", leave: "fade_out" };
  expect(validateToast(toast)).toEqual([]);
  const css = dynThemeCss(withToast(toast));
  for (const [selector, name] of [[entering, "appear"], [leaving, "leave"]]) {
    const normal = css.indexOf(`${selector}{animation:lg-dyn-toast-${name} `);
    expect(normal).toBeGreaterThanOrEqual(0);
    expect(css.indexOf(`@media (prefers-reduced-motion: reduce){${selector}{animation:none}}`)).toBeGreaterThan(normal);
  }
});

it.each([
  ["appear", ["fade_out", "stays", false, null, 1, ["pop"], "constructor"], "Rise from the bottom"],
  ["leave", ["none", "pop", false, null, 1, ["stays"], "constructor"], "Stays until the screen changes"],
] as const)("rejects invalid %s choices with a readable issue and emits nothing for them", (path, values, choice) => {
  const baseline = withToast(legacyLook);
  for (const value of values) {
    const toast = { ...legacyLook, [path]: value };
    expect(validateToast(toast)).toMatchObject([{ path, code: "invalid_setting", message: expect.stringContaining(choice) }]);
    expect(dynThemeCss(withToast(toast))).toBe(dynThemeCss(baseline));
    expect(dynThemeCssVars(withToast(toast))).toEqual(dynThemeCssVars(baseline));
  }
});
