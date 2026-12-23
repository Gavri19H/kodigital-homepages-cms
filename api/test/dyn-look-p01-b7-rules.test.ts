import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import type { ThemeRecord } from "../src/public/leadgen/designs/theme";
import type { Looks } from "../src/public/leadgen/look/index";
import { setup, teardown } from "./helpers/dyn-look-check7-pages";
import { parseHtml, type MiniNode } from "./helpers/mini-dom";
import { afterAll, expect, it } from "vitest";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { LOOK_SCOPE, lookCss } from "../src/public/leadgen/look/css";

const sheet = lookCss(LOOK_SCOPE, { input: {
  "box.pad.top": 5, "box.pad.bottom": 5, "box.pad.left": 5, "box.pad.right": 5,
  "box.corners.all": 9, "box.border.colour": "#7851A9", "box.border.width": 3,
  "box.border.style": "solid", "box.border.sides": "bottom",
} }, getFunnelDesign().breakpoints);

const underline = ".l1-contact-underline,[data-p03-look=underline],[data-lg-field-look=underline],[data-lg-field-look=underline] *";
const end = ":is(.l1-date-box,.l2-secret,[data-l2-valid-box]) > input";

for (const [side, except] of [
  ["top", ".l1-contact-inside input,[data-p03-look=label_inside],[data-lg-field-look=inside],[data-lg-field-look=inside] *,[data-account-label=inside] *"],
  ["bottom", ".l1-contact-inside input"],
  ["left", `.lg-field-box > .lg-field-icon + input,.lg-currency-input,${end}:dir(rtl)`],
  ["right", `.lg-dropdown,${end}:dir(ltr)`],
]) {
  it(`B7-7 · padding-${side} beats inline padding only on free edges`, () => {
    expect(sheet).toContain(`:not(${except}){padding-${side}:var(--lg-field-padding-${side})!important}`);
  });
}

for (const edge of ["top", "bottom"]) {
  for (const [side, input, picker] of [["left", "ltr", "rtl"], ["right", "rtl", "ltr"]]) {
    const property = `border-${edge}-${side}-radius`;
    it(`B7-7 · ${property} beats inline corners except on underlines and joined phone edges`, () => {
      const joined = `.l1-phone-country input:dir(${input}),.l1-phone-country>select:dir(${picker})`;
      expect(sheet).toContain(`:not(${underline},${joined}){${property}:var(--lg-field-${property})!important}`);
    });
  }
}

it("B7-7 · border readers keep normal priority and leave focus and wrong-answer colours free", () => {
  for (const property of ["border-width", "border-style", "border-top-style", "border-right-style", "border-left-style"]) {
    expect(sheet).toContain(`:not(${underline}){${property}:var(--lg-field-${property})}`);
  }
  expect(sheet).toContain("--lg-field-border:#7851A9!important");
  expect(sheet).not.toContain("border-color:");
});

afterAll(async () => { await teardown(); });

// Same single-section visitor page as B7, with the look stored on the funnel.
async function draw(part: "email" | "name" | "dropdown", looks: Looks,
  controls: Partial<ThemeRecord["controls"]>, props: Record<string, string>) {
  const h = await setup();
  const input = structuredClone(h.everyPart!.input);
  const screen = input.sections.find(s => s.section.section_name === `part-${part}`)!;
  input.sections = [{ ...screen, position: 0 }];
  delete input.pages;
  const content = JSON.parse(screen.section.content_json) as { components: LeadgenComponentNode[] };
  const node = content.components[1]!;
  node.props = { ...node.props, ...props };
  expect(validateSectionContent(content, "button").errors, part).toEqual([]);
  screen.section.content_json = JSON.stringify(content);
  const record: ThemeRecord = {
    id: h.themeId, name: "Sample",
    roles: { brand_primary: "#284460", accent: "#294FB7", error: "#C53142", success: "#168248",
      page_bg: "#FFFFFF", card: "#FFFFFF", text: "#202030" },
    typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
    controls: { field_height: "medium", button_size: "m", corners: "rounded", field_focus_role: "accent",
      ...controls },
  };
  input.funnel.theme_json = JSON.stringify({ theme_id: h.themeId, engine: "dyn", looks });
  const html = h.today.page(input, record);
  const css = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map(m => m[1]).join("");
  const doc = parseHtml(html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/g, ""));
  const fields = doc.querySelectorAll("[data-lg-section] .lg-input");
  expect(fields.length).toBeGreaterThan(0);
  return { fields, css };
}

// MiniNode handles descendants. Add the field rules' child and adjacent sibling
// combinators, working backwards from the real control on this LTR page.
function matches(field: MiniNode, selector: string): boolean {
  const chain = /^(.*)\s*([>+])\s*([^>+]+)$/.exec(selector);
  if (!chain) return field.closest(selector) === field;
  const [, before, op, last] = chain;
  const parent = field.parentNode;
  if (!parent || field.closest(last!) !== field) return false;
  const prev = op === ">" ? parent : parent.children[parent.children.indexOf(field) - 1];
  return !!prev && matches(prev, before!.trim());
}

function edges(css: string, field: MiniNode, property: string) {
  const readers: string[] = [];
  const theme: string[] = [];
  for (const [, raw, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = raw!.trim();
    const declaration = body!.split(";").find(d => d.startsWith(property + ":"));
    if (declaration?.includes(`var(--lg-field-${property})`)) {
      const [target, except] = selector.split(":not(");
      if (!matches(field, target!.replace(LOOK_SCOPE, "#lg-funnel-root").replace(/:where\(([^)]+)\)/, "$1"))) continue;
      const exclusions = except?.slice(0, -1).replace(end + ":dir(rtl)", "").split(",") ?? [];
      if (!exclusions.some(s => s && matches(field, s))) readers.push(declaration);
    } else if (selector.startsWith('[data-funnel-design="default-funnel"]') &&
      selector.split(",").some(s => matches(field, s))) {
      const key = property.endsWith("-radius") ? "border-radius" : property;
      theme.push(...body!.split(";").filter(d => d.startsWith(key + ":") && d.endsWith("!important")));
    }
  }
  // An important reader has an ID and beats both the theme's important rule
  // and normal inline padding. Assert its absence even if demoted.
  return { readers, theme };
}

for (const look of ["underline", "filled"] as const) {
  it(`B7-2 · ${look} with 19px corners`, async () => {
    const { fields, css } = await draw("email", { input: { "box.corners.all": 19 } }, { field_look: look }, {});
    for (const corner of ["top-left", "top-right", "bottom-right", "bottom-left"]) {
      const property = `border-${corner}-radius`;
      expect.soft(edges(css, fields[0]!, property)).toEqual(look === "underline"
        ? { readers: [], theme: ["border-radius:0 !important"] }
        : { readers: [`${property}:var(--lg-field-${property})!important`], theme: [] });
    }
  });
}

const vertical = { input: { "box.pad.top": 5, "box.pad.bottom": 5 } };
for (const [part, props] of [
  ["email", { label: "Email", icon: "lock" }], ["name", {}], ["dropdown", { label: "Choose" }],
] as const) {
  it(`B7-2 · ${part} leaves both edges to the inside label`, async () => {
    const { fields, css } = await draw(part, vertical, { field_label: "inside_field" }, props);
    for (const field of fields) {
      for (const [property, value] of [["padding-top", "1.375rem"], ["padding-bottom", "0.25rem"]] as const) {
        expect.soft(edges(css, field, property)).toEqual({ readers: [], theme: [`${property}:${value} !important`] });
      }
    }
  });
}

it("B7-2 · unlabelled email still reads both edges with inside labels enabled", async () => {
  const { fields, css } = await draw("email", vertical, { field_label: "inside_field" }, {});
  for (const property of ["padding-top", "padding-bottom"]) {
    expect(edges(css, fields[0]!, property)).toEqual({
      readers: [`${property}:var(--lg-field-${property})!important`], theme: [],
    });
  }
});

for (const icon of ["lock", "none"]) {
  it(`B7-2 · email with icon ${icon} and 12px left padding`, async () => {
    const { fields, css } = await draw("email", { input: { "box.pad.left": 12 } }, {}, { icon });
    const field = fields[0]!;
    if (icon === "lock") expect(field.getAttribute("style")).toContain("padding-left:42px");
    expect(edges(css, field, "padding-left").readers).toEqual(icon === "lock"
      ? [] : ["padding-left:var(--lg-field-padding-left)!important"]);
  });
}
