import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { require as requireTypeScript } from "tsx/cjs/api";
import { beforeAll, describe, expect, it } from "vitest";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { DEFAULT_FUNNEL_SCOPE, funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { dynThemeCss } from "../src/public/leadgen/designs/theme-dyn";
import {
  contrastRatioAA, readFieldDefaults, resolveTokens, validateTheme, validateThemeControlsExtras, type ThemeRecord,
} from "../src/public/leadgen/designs/theme";
import liveThemes from "./fixtures/fbc-8a-live-themes.json";
import { computedStyle, parseDom, rulesFor, visiblePage } from "./helpers/leadgen-visible-paint";

const base = getFunnelDesign();
const light: ThemeRecord = {
  id: "field_light", name: "Light",
  roles: { page_bg: "#FFFFFF", card: "#FAFBFC", text: "#14283F", brand_primary: "#234C78",
    accent: "#A64E19", success: "#0E7C3A", error: "#AA2633" },
  extra_roles: { surface_wash: "#ABC0C8" },
  typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};
const dark: ThemeRecord = {
  ...light, id: "field_dark", name: "Dark",
  roles: { ...light.roles, page_bg: "#1C1F2F", card: "#383A4B", text: "#FFFFFF" },
  extra_roles: { text_muted: "#8696A6" },
};
const labelAndFocus = { field_label: "inside_field", field_focus_role: "brand_primary" } as const;

function withControls(record: ThemeRecord, extras: Record<string, unknown>): ThemeRecord {
  return { ...record, controls: { ...record.controls, ...extras } };
}

function resolveRecord(record: ThemeRecord) {
  return resolveTokens(base, { theme_id: record.id }, null, record);
}

describe("saved Field look", () => {
  it.each(["outline", "filled", "underline"])("accepts %s alongside Label and Focus colour", field_look => {
    const extras = { field_look, ...labelAndFocus };
    const record = withControls(light, extras);
    expect(validateThemeControlsExtras(record.controls)).toEqual({ value: extras, errors: {} });
    const tokens = resolveRecord(record);
    expect(readFieldDefaults(tokens.design)).toEqual({ look: field_look, label: "inside_field", focusRole: "brand_primary" });
    expect(record.controls.field_look).toBe(field_look);
  });

  it.each(["boxed", 2])("rejects %j and keeps valid siblings on a malformed record", field_look => {
    const record = withControls(light, { field_look, ...labelAndFocus });
    expect(validateThemeControlsExtras(record.controls)).toEqual({
      value: labelAndFocus, errors: { "controls.field_look": "Choose Outline, Filled or Underline for the field look." },
    });
    const expected = resolveRecord(withControls(light, labelAndFocus));
    const tokens = resolveRecord(record);
    expect(readFieldDefaults(tokens.design)).toEqual(readFieldDefaults(expected.design));
    expect(JSON.stringify(tokens)).toBe(JSON.stringify(expected));
    expect(funnelChromeCss(tokens.design)).toBe(funnelChromeCss(expected.design));
  });

  it("clears a null look and keeps Field look exclusive to saved controls", () => {
    expect(validateThemeControlsExtras({ field_look: null })).toEqual({ value: {}, errors: {} });
    expect(readFieldDefaults(resolveRecord(withControls(light, { field_look: null })).design)).toBeUndefined();
    const inline = { version: 1, field_defaults: { min_height: "medium", field_look: "filled" } } as const;
    expect(validateTheme(inline)).toMatchObject({
      theme: null, problems: [{ path: "theme.field_defaults.field_look", severity: "error" }],
    });
    expect(readFieldDefaults(resolveTokens(base, inline).design)).toBeUndefined();
  });
});

const parts = ["FreeTextQuestion", "NumberInputQuestion", "CurrencyInputQuestion", "EmailInputQuestion",
  "PhoneInputQuestion", "DateQuestion", "ZIPInputQuestion", "DropdownQuestion", "NumberRangeQuestion"] as const;

describe.each(["filled", "underline"] as const)("%s typed fields", field_look => {
  const tokens = resolveRecord(withControls(light, { field_look }));
  const sheet = funnelChromeCss(tokens.design);
  it.each(parts)("paints the field emitted by %s", type => {
    const range = type === "NumberRangeQuestion";
    const html = renderSectionComponents([{
      type, question_id: "field", internal_field: "answer",
      props: range ? { slider_type: "from_to" } : { label: "Answer" },
      design_overrides: { border_color: "accent" },
    }], tokens.design as typeof base);
    const page = visiblePage(sheet, `<main data-funnel-design="${base.id}">${html}</main>`);
    const fields = page.visible.filter(({ el }) => el.attrs.has("data-lg-input") && el.attrs.get("type") !== "range");
    expect(fields).toHaveLength(range ? 2 : 1);
    if (range) {
      expect(fields[0]!.el.classes.has("lg-range-from")).toBe(true);
      expect(fields[1]!.el.classes.has("lg-range-to")).toBe(true);
    }
    for (const { el, style } of fields) {
      expect(el.classes.has("lg-input")).toBe(true);
      expect(style.get("border-style")?.value).toBe("none none solid");
      expect(style.get("border-color")?.value).toBe(range ? tokens.roles.border : tokens.roles.accent);
      expect(style.get("background-color")?.value).toBe(field_look === "filled" ? light.extra_roles!.surface_wash : "transparent");
      expect(style.get("border-radius")?.value).toBe(field_look === "underline" ? "0" : tokens.design.input.borderRadius);
      if (type === "DropdownQuestion") expect(style.get("background-image")?.value).toContain("url(");
    }
  });

  it("keeps the inside label and paints the focus and error colours even on a borderless theme", () => {
    const record = withControls({ ...light, dyn: { shape: { border: "none" } } }, { field_look, ...labelAndFocus });
    const themed = resolveRecord(record);
    const html = renderSectionComponents([{
      type: "FreeTextQuestion", question_id: "name", props: { label: "Name" },
      design_overrides: { border_color: "accent", corners: "pill" },
    }], themed.design as typeof base);
    const dom = parseDom(`<main id="lg-funnel-root" data-frame-template="centered" data-funnel-design="${base.id}">${html}</main>`);
    const field = dom.find(el => el.tag === "input")!;
    // Represent :focus with an attribute of the same specificity in the static cascade.
    const css = dynThemeCss(record, themed.roles).replaceAll("}", "}\n") + funnelChromeCss(themed.design);
    const rules = rulesFor(css.replaceAll(".lg-input:focus{", ".lg-input[data-test-focus]{"), "desktop");
    const paint = () => computedStyle(rules, field, dom);
    expect(dom.find(el => el.classes.has("lg-label"))?.text).toBe("Name");
    expect(paint().get("padding-top")?.value).toBe("1.375rem");
    expect(paint().get("border-bottom-width")?.value).toBe("1px");
    expect(paint().get("border-radius")?.value).toBe(field_look === "underline" ? "0" : field.inline.get("border-radius"));
    expect(paint().get("border-color")?.value).toBe(`var(--lg-field-border, ${themed.roles.border})`);
    field.attrs.set("data-test-focus", "");
    expect(paint().get("border-color")?.value).toBe(themed.roles.brand_primary);
    field.attrs.set("aria-invalid", "true");
    expect(paint().get("border-color")?.value).toBe(themed.roles.error);
    expect(paint().get("outline")?.value).toBe(`2px solid ${themed.roles.brand_primary}`);
    field.attrs.delete("data-test-focus");
    expect(paint().get("border-color")?.value).toBe(themed.roles.error);
  });
});

it("uses the readable theme wash on dark pages, including an explicitly chosen dark wash", () => {
  for (const [record, wash] of [
    [dark, dark.roles.page_bg],
    [{ ...dark, extra_roles: { surface_wash: "#273447", text_muted: "#BCCCDD" } }, "#273447"],
  ] as const) {
    const { design, roles } = resolveRecord(withControls(record, { field_look: "filled" }));
    const html = renderSectionComponents([{ type: "FreeTextQuestion", question_id: "name" }], design as typeof base);
    const field = visiblePage(funnelChromeCss(design), `<main data-funnel-design="${base.id}">${html}</main>`)
      .visible.find(({ el }) => el.tag === "input")!;
    expect(field.style.get("background-color")?.value).toBe(wash);
    expect(contrastRatioAA(roles.text_primary, wash)?.passes).toBe(true);
  }
});

const current = { base, resolveTokens, funnelChromeCss };
function reference(revision: string): typeof current {
  const directory = "api/src/public/leadgen/designs";
  const scratch = mkdtempSync(join(tmpdir(), "field-look-"));
  try {
    const archive = execFileSync("git", ["archive", revision, directory], {
      cwd: new URL("../../", import.meta.url), maxBuffer: 4 * 1024 * 1024,
    });
    execFileSync("tar", ["-xf", "-", "-C", scratch], { input: archive });
    const load = (file: string) => requireTypeScript(join(scratch, directory, file), import.meta.url);
    return {
      base: load("registry.ts").getFunnelDesign(),
      resolveTokens: load("theme.ts").resolveTokens,
      funnelChromeCss: load("default-funnel/styles.ts").funnelChromeCss,
    };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

// CR-S8-14 (CONTRACT §8 B1): Newsreader, Inter and Roboto Mono are served when a saved theme picks them, so the
// current output adds their @font-face blocks; everything else is unchanged.
const withoutServedFaces = (s: string): string => s.replace(/(?:@font-face\{font-family:'(?:Newsreader|Inter|Roboto Mono)';[^}]*\})+\n?/g, "");
function bytes(api: typeof current, theme: Parameters<typeof resolveTokens>[1], record?: ThemeRecord) {
  const tokens = api.resolveTokens(api.base, theme, null, record);
  return [JSON.stringify(tokens), api.funnelChromeCss(tokens.design),
    api.funnelChromeCss(tokens.design, DEFAULT_FUNNEL_SCOPE, { frameRegions: true })];
}

describe("serialized tokens and complete stylesheets", () => {
  let liveBaseline: typeof current;
  let recordBaseline: typeof current;
  beforeAll(() => {
    liveBaseline = reference("a1019481");
    recordBaseline = reference("11e0ed74"); // includes the earlier saved-theme palette and field changes
  });

  it.each([...liveThemes, { id: "no theme", theme_json: null }])("matches a1019481 for $id", row => {
    const theme = row.theme_json === null ? null : JSON.parse(row.theme_json);
    expect(bytes(current, theme)).toEqual(bytes(liveBaseline, theme));
  });

  it.each([light, dark])("preserves $name saved-theme bytes for inherited and explicit Outline", record => {
    const ref = { theme_id: record.id };
    for (const original of [record, withControls(record, labelAndFocus)]) {
      const expected = bytes(recordBaseline, ref, original);
      expect(bytes(current, ref, original).map(withoutServedFaces)).toEqual(expected);
      expect(bytes(current, ref, withControls(original, { field_look: "outline" })).map(withoutServedFaces)).toEqual(expected);
    }
  });
});
