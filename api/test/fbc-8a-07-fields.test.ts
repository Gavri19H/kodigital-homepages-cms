import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { require as requireTypeScript } from "tsx/cjs/api";
import { beforeAll, describe, expect, it } from "vitest";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent, renderSectionComponents } from "../src/public/leadgen/components/presets";
import { DEFAULT_FUNNEL_SCOPE, funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame } from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import {
  FUNNEL_TOKEN_ROLES, contrastRatioAA, followTheme, readFieldDefaults, resolveTokens,
  validateTheme, validateThemeControlsExtras, type EffectiveTokens, type ThemeRecord,
} from "../src/public/leadgen/designs/theme";
import liveThemes from "./fixtures/fbc-8a-live-themes.json";
import { computedStyle, parseDom, rulesFor } from "./helpers/leadgen-visible-paint";

const base = getFunnelDesign();
const dark: ThemeRecord = {
  id: "thm_a1_dark", name: "A1 Dark",
  roles: { page_bg: "#1C1F2F", card: "#383A4B", text: "#FFFFFF", brand_primary: "#A00101",
    accent: "#389150", success: "#0E7C3A", error: "#B23A2C" },
  extra_roles: { text_muted: "#8696A6", button_primary_bg: "#A00101" },
  typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};
const inside = { field_label: "inside_field", field_focus_role: "accent" } as const;

function saved(extras: Record<string, unknown> = {}): ThemeRecord {
  return { ...dark, controls: { ...dark.controls, ...extras } };
}

function resolveRecord(record: ThemeRecord) {
  return resolveTokens(base, { theme_id: record.id }, null, record);
}

const insideTokens = resolveRecord(saved(inside));
const scope = DEFAULT_FUNNEL_SCOPE;
const sheet = funnelChromeCss(insideTokens.design);
const sheetRules = rulesFor(sheet, "desktop");

describe("saved field controls", () => {
  it("accepts both labels and all fourteen theme colours, preserving only authored picks", () => {
    expect(FUNNEL_TOKEN_ROLES).toHaveLength(14);
    for (const field_label of ["above_field", "inside_field"]) {
      for (const field_focus_role of FUNNEL_TOKEN_ROLES) {
        const extras = { field_label, field_focus_role };
        expect(validateThemeControlsExtras(saved(extras).controls)).toEqual({ value: extras, errors: {} });
        const tokens = resolveRecord(saved(extras));
        expect(readFieldDefaults(tokens.design)).toEqual({ label: field_label, focusRole: field_focus_role });
        expect(tokens.design.input.focusBorderColor).toBe(tokens.roles[field_focus_role]);
      }
    }
    expect(validateThemeControlsExtras(dark.controls)).toEqual({ value: {}, errors: {} });
    expect(validateThemeControlsExtras({ field_label: null, field_focus_role: null })).toEqual({ value: {}, errors: {} });
    expect(readFieldDefaults(base)).toBeUndefined();
    expect(base.input.focusBorderColor).not.toBe(insideTokens.roles.accent);
  });

  it("rejects a misplaced label and a literal colour in operator language", () => {
    expect(validateThemeControlsExtras({ field_label: "beside", field_focus_role: "#ff0000" })).toEqual({
      value: {},
      errors: {
        "controls.field_label": "Choose Above the field or Inside the field for the label.",
        "controls.field_focus_role": "Choose a theme colour for the focused field.",
      },
    });
    // L8a-44 (1b356a3a) lets an inline theme keep field_defaults.label, so only an off-vocabulary label is refused.
    expect(validateTheme({ field_defaults: { label: "inside_field" } })).toEqual({
      theme: { field_defaults: { label: "inside_field" } }, problems: [],
    });
    expect(validateTheme({ field_defaults: { label: "beside" } })).toMatchObject({
      theme: null, problems: [{
        path: "theme.field_defaults.label", severity: "error",
        message: "Choose Above the field or Inside the field for the label.",
      }],
    });
  });

  it("applies each valid pick independently of its sibling and resolves a variant's focus colour", () => {
    const record = saved({ field_label: false, field_focus_role: "accent" });
    const tokens = resolveTokens(base, { theme_id: record.id }, { palette: { accent: "#2468AC" } }, record);
    expect(readFieldDefaults(tokens.design)).toStrictEqual({ focusRole: "accent" });
    expect(tokens.theme_controls).toEqual({ ...dark.controls, field_focus_role: "accent" });
    expect(record.controls.field_label).toBe(false);
    expect(tokens.design.input.focusBorderColor).toBe("#2468AC");
    expect(funnelChromeCss(tokens.design)).toContain("outline:2px solid #2468AC");
    expect(funnelChromeCss(tokens.design)).not.toContain(".lg-label:has(");
    const labelOnly = resolveRecord(saved({ field_label: "inside_field", field_focus_role: 42 }));
    expect(readFieldDefaults(labelOnly.design)).toStrictEqual({ label: "inside_field" });
    expect(labelOnly.design.input.focusBorderColor).toBe(base.input.focusBorderColor);
    expect(funnelChromeCss(labelOnly.design)).toContain(".lg-label:has(");
    expect(funnelChromeCss(labelOnly.design)).not.toContain(".lg-input:focus{outline:2px solid");
  });

  it("emits the original field CSS when the operator explicitly chooses Above the field", () => {
    const above = resolveRecord(saved({ field_label: "above_field" }));
    expect(readFieldDefaults(above.design)).toStrictEqual({ label: "above_field" });
    expect(funnelChromeCss(above.design)).toBe(funnelChromeCss(resolveRecord(dark).design));
  });
});

const typedParts = ["FreeTextQuestion", "NumberInputQuestion", "EmailInputQuestion", "PhoneInputQuestion",
  "DateQuestion", "ZIPInputQuestion", "DropdownQuestion"] as const;

describe("the authored label and focus ring on the rendered field", () => {
  it.each(typedParts)("%s keeps its caption and reserves space above its value", type => {
    const node: LeadgenComponentNode = {
      type, question_id: "field", internal_field: "answer", props: { label: "Your answer", placeholder: "Enter a value" },
    };
    const design = insideTokens.design as typeof base;
    for (const html of [renderComponent(node, design), renderSectionComponents([node], design)]) {
      const dom = parseDom(`<div data-funnel-design="${base.id}">${html}</div>`);
      const label = dom.find(el => el.classes.has("lg-label"))!;
      const field = dom.find(el => el.attrs.has("data-lg-input"))!;
      expect(label.text).toBe("Your answer");
      if (type === "NumberInputQuestion") expect(field.attrs.get("aria-label")).toBe(label.text);
      const padding = computedStyle(sheetRules, field, dom).get("padding-top")!;
      expect(padding.value).toBe("1.375rem");
      // The same adjacent-sibling path that matches the real input must also
      // match the label looking forward, including the slotted dropdown.
      const captionSelector = padding.selector.replace(" + ", ":has(+ ") + ")";
      expect(sheetRules.find(r => r.selectors.includes(captionSelector))?.decls.get("line-height")).toBe("1rem");
      expect(field.classes.has("lg-input")).toBe(true);
    }
    expect(sheet).toContain(`${scope} .lg-input:focus{outline:none;border-color:${dark.roles.accent}}`);
    expect(sheet).toContain(`${scope} .lg-input:focus{outline:2px solid ${dark.roles.accent};outline-offset:2px}`);
  });

  it("clears a leading icon and preserves the clickable email and phone labels", () => {
    for (const type of ["EmailInputQuestion", "PhoneInputQuestion"] as const) {
      const html = renderComponent({
        type, question_id: "contact", props: { label: "Contact me", icon: "mail", dyn: { label_for_input: true } },
        design_overrides: { size: { width: { preset: "s" } } },
      }, insideTokens.design as typeof base);
      const dom = parseDom(`<div data-funnel-design="${base.id}">${html}</div>`);
      const label = dom.find(el => el.tag === "label")!;
      const input = dom.find(el => el.tag === "input")!;
      const icon = dom.find(el => el.classes.has("lg-field-icon"))!;
      expect(label.attrs.get("for")).toBe(input.attrs.get("id"));
      expect(icon.parent).toBe(input.parent);
      expect(dom[icon.parent!]!.prev).toBe(label.index);
      expect(sheet).toContain(".lg-label:has(+ .lg-field-box > .lg-field-icon){padding-left:42px}");
      expect(computedStyle(sheetRules, input, dom).get("padding-top")?.value).toBe("1.375rem");
    }
  });

  it("keeps both contact names inside their native labels", () => {
    const html = renderComponent({
      type: "NameFieldsGroup", question_id: "names", props: { firstLabel: "First", lastLabel: "Last", lastIcon: "person" },
    }, insideTokens.design as typeof base);
    const dom = parseDom(`<div data-funnel-design="${base.id}">${html}</div>`);
    const inputs = dom.filter(el => el.attrs.has("data-name-field"));
    expect(inputs).toHaveLength(2);
    for (const input of inputs) {
      const label = input.ancestors.map(index => dom[index]!).find(el => el.tag === "label")!;
      expect(dom.find(el => el.parent === label.index && el.classes.has("lg-label"))?.text)
        .toBe(input.attrs.get("data-name-field") === "first" ? "First" : "Last");
      expect(computedStyle(sheetRules, input, dom).get("padding-top")?.value).toBe("1.375rem");
    }
  });

  it("accounts for the gap between a Stack's dropdown label and its error-slot wrapper", () => {
    const html = renderSectionComponents([{
      type: "Stack", question_id: "stack", props: { gap: "l" },
      children: [{ type: "DropdownQuestion", question_id: "select", internal_field: "answer", props: { label: "Choose" } }],
    }], insideTokens.design as typeof base);
    const dom = parseDom(html);
    const label = dom.find(el => el.text === "Choose")!;
    const stack = dom[label.parent!]!;
    expect(stack.classes.has("lg-stack")).toBe(true);
    expect(stack.inline.get("gap")).toBe(insideTokens.design.stack.gapL);
    const select = dom.find(el => el.tag === "select")!;
    expect(dom[select.parent!]!.prev).toBe(label.index);
    const selector = scope + " .lg-stack > .lg-label:has(+ .lg-field-boxed > .lg-dropdown)";
    expect(sheetRules.find(r => r.selectors.includes(selector))?.decls.get("row-gap")).toBe("inherit");
    expect(sheetRules.find(r => r.selectors.includes(selector + "::before"))?.decls.get("content")).toBe('""');
  });

  it("retains the invalid border while showing the chosen focus ring", () => {
    const html = renderComponent({ type: "FreeTextQuestion", question_id: "name" }, insideTokens.design as typeof base);
    const dom = parseDom(`<div data-funnel-design="${base.id}">${html}</div>`);
    const field = dom.find(el => el.tag === "input")!;
    field.attrs.set("aria-invalid", "true");
    // Model focus at the same specificity in the static CSS cascade.
    const focusedRules = rulesFor(sheet.replaceAll(".lg-input:focus{", ".lg-input[data-lg-input]{"), "desktop");
    const paint = computedStyle(focusedRules, field, dom);
    expect(paint.get("border-color")?.value).toBe(insideTokens.design.input.errorBorderColor);
    expect(paint.get("outline")?.value).toBe(`2px solid ${insideTokens.roles.accent}`);
  });

  it("leaves an unlabelled input and an answer group's question label in their original layout", () => {
    const design = insideTokens.design as typeof base;
    const html = renderSectionComponents([
      { type: "FreeTextQuestion", question_id: "empty", props: { helper: "Help" } },
      { type: "TwoButtonYesNo", question_id: "yn", props: { label: "Ready?" } },
    ], design);
    const dom = parseDom(`<div data-funnel-design="${base.id}">${html}</div>`);
    const field = dom.find(el => el.classes.has("lg-input"))!;
    expect(computedStyle(sheetRules, field, dom).get("padding-top")).toBeUndefined();
    const question = dom.find(el => el.classes.has("lg-label"))!;
    expect(question.text).toBe("Ready?");
    expect(dom.find(el => el.prev === question.index)?.classes.has("lg-answer-group")).toBe(true);
  });
});

function reference(revision: string) {
  const directory = "api/src/public/leadgen/designs";
  const scratch = mkdtempSync(join(tmpdir(), "field-defaults-"));
  try {
    const archive = execFileSync("git", ["archive", revision, directory], {
      cwd: new URL("../../", import.meta.url), maxBuffer: 4 * 1024 * 1024,
    });
    execFileSync("tar", ["-xf", "-", "-C", scratch], { input: archive });
    const load = (file: string) => requireTypeScript(join(scratch, directory, file), import.meta.url);
    return {
      base: load("registry.ts").getFunnelDesign() as typeof base,
      tokens: load("theme.ts").resolveTokens as typeof resolveTokens,
      css: load("default-funnel/styles.ts").funnelChromeCss as typeof funnelChromeCss,
    };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

describe("live visitor bytes", () => {
  let original: ReturnType<typeof reference>;
  beforeAll(() => { original = reference("a1019481"); });
  it.each([...liveThemes, { id: "absent", theme_json: null }])("matches a1019481 for $id", row => {
    const theme = row.theme_json === null ? null : JSON.parse(row.theme_json);
    const previous = original.tokens(original.base, theme);
    const actual = resolveTokens(base, theme);
    expect(followTheme(actual)).toBe(false);
    expect(readFieldDefaults(actual.design)).toBeUndefined();
    expect(JSON.stringify(actual)).toBe(JSON.stringify(previous));
    expect(funnelChromeCss(actual.design)).toBe(original.css(previous.design));
    expect(funnelChromeCss(actual.design, scope, { frameRegions: true }))
      .toBe(original.css(previous.design, scope, { frameRegions: true }));
  });
});

// CR-S8-14 (CONTRACT §8 B1): Newsreader, Inter and Roboto Mono are served when a saved theme picks them, so the
// current output adds their @font-face blocks; everything else is unchanged.
const withoutServedFaces = (s: string): string => s.replace(/(?:@font-face\{font-family:'(?:Newsreader|Inter|Roboto Mono)';[^}]*\})+\n?/g, "");

it("preserves saved record bytes apart from the active number's ink when field settings are absent or invalid", () => {
  const previous = reference("1647eddb"); // lane HEAD after L6b-02b
  const before = previous.tokens(previous.base, { theme_id: dark.id }, null, dark);
  const framed = previous.css(before.design, scope, { frameRegions: true });
  let expected = framed;
  for (const role of FUNNEL_TOKEN_ROLES) {
    const start = `${scope} .lg-frame-progress--role-${role}.lg-frame-progress--numbered .lg-step[data-active]{`;
    const oldRule = framed.split("\n").find(line => line.startsWith(start))!;
    expect(oldRule).toContain(`;color:${before.roles.card_background}}`);
    expected = expected.replace(oldRule, oldRule.replace(`;color:${before.roles.card_background}}`, `;color:${before.roles.button_primary_text}}`));
  }
  const stripped = resolveRecord(dark);
  for (const extras of [{}, { field_label: "beside", field_focus_role: "#ff0000" }, { field_label: null, field_focus_role: null }]) {
    const tokens = resolveRecord(saved(extras));
    expect(readFieldDefaults(tokens.design)).toBeUndefined();
    expect(tokens.design.input.focusBorderColor).toBe(before.design.input.focusBorderColor);
    expect(JSON.stringify(tokens)).toBe(JSON.stringify(stripped));
    expect(JSON.stringify(tokens)).toBe(JSON.stringify(before));
    expect(withoutServedFaces(funnelChromeCss(tokens.design))).toBe(previous.css(before.design));
    expect(withoutServedFaces(funnelChromeCss(tokens.design, scope, { frameRegions: true }))).toBe(expected);
  }
});

it("uses Button text on the active numbered step and preserves resting colours in both gate states", () => {
  const off = resolveTokens(base, { palette: { card_background: "#CCEEFF" } });
  const custom = resolveRecord({ ...dark, extra_roles: { ...dark.extra_roles, button_primary_text: "#FCF9ED" } });
  const ownButton = resolveTokens(base, { button_defaults: { text_role: "success" } }, null, dark);
  expect(ownButton.design.primaryButton.color).toBe(dark.roles.success);
  for (const tokens of [resolveRecord(dark), insideTokens, custom, ownButton, off]) {
    const { frame } = effectiveFrame({ template: "centered", progress: { style: "numbered", color_role: "brand_primary" } });
    const html = renderQuoteFrame({
      effectiveTokens: tokens, frame, sectionsHtml: "", bannersMountHtml: "", sectionCount: 2,
      root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 },
    });
    const dom = parseDom(html);
    const rules = rulesFor(funnelChromeCss(tokens.design, scope, { frameRegions: true }), "desktop");
    const [active, resting] = dom.filter(el => el.classes.has("lg-step"));
    expect(active?.attrs.has("data-active")).toBe(true);
    const paint = computedStyle(rules, active!, dom);
    expect(paint.get("color")?.value).toBe(tokens === off ? tokens.roles.card_background : tokens.roles.button_primary_text);
    expect(paint.get("background")?.value).toBe(tokens.roles.brand_primary);
    expect(computedStyle(rules, resting!, dom).get("background")?.value).toBe(tokens.roles.card_background);
    if (tokens === insideTokens) {
      expect(paint.get("color")?.value).toBe("#FFFFFF");
      expect(contrastRatioAA(paint.get("color")!.value, paint.get("background")!.value)?.ratio).toBe(8.4);
    }
  }
});
