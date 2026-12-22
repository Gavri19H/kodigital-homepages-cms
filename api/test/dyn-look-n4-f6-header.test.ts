import { beforeAll, expect, it } from "vitest";
import type { LeadgenPublicConfig, PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LOOK_SCOPE, themeLookSheet } from "../src/public/leadgen/look";
import { dynamicPageCss } from "../src/public/leadgen/serve";

beforeAll(ensureDynamicRegistered);

const design = getFunnelDesign();
const roles = resolveTokens(design).roles;
const header: NonNullable<LeadgenPublicConfig["header"]> = {
  section: "lgs_header", slots: ["right", "left", "centre"], components: [
    { type: "ContinueButton", question_id: "info", props: { label: "Info" } },
    { type: "ImageBlock", question_id: "mark", props: { source: "auto_logo" } },
    { type: "InPageProgress", question_id: "steps", props: { look: "bar", current_step_from: "screens" } },
  ],
};
const config = {
  header,
  sections: ["first", "second"].map(section_public_id => ({ section_public_id, components: [] as PublicSectionComponent[] })),
} as LeadgenPublicConfig;

it("keeps the sheet byte-identical for absent and empty slots, even with a header look", () => {
  const absent = { ...config, header: undefined };
  const empty = { ...config, header: { ...header, slots: [], components: [] } };
  const base = dynamicPageCss(absent, null, roles);
  expect(base).not.toContain(".lg-frame-header-slot");
  expect(dynamicPageCss(empty, null, roles)).toBe(base);
  const looks = { funnel: { header_row: { "box.fill.colour": "#246810" } } };
  const expected = base + themeLookSheet(LOOK_SCOPE, looks, design.breakpoints, { design });
  for (const page of [absent, empty]) {
    expect(dynamicPageCss(page, null, roles, [], "", undefined, design, looks)).toBe(expected);
  }
});

it("lays out saved slots in one row without any look", () => {
  const css = dynamicPageCss(config, null, roles);
  expect(css).toContain(`${LOOK_SCOPE} :where(.lg-frame-header:not([hidden]):has(>.lg-frame-header-slot)){display:flex;column-gap:${design.spacing.sm}}`);
  expect(css).toContain('[data-lg-header-slot="centre"]{flex:1 1 auto}');
  expect(css).toContain('[data-lg-header-slot="right"]{margin-inline-start:auto}');
  expect(css).toContain(".lg-frame-header-slot>:first-child{margin-top:0}");
});

it("lets a saved or funnel header layout and gap override the row defaults", () => {
  const base = dynamicPageCss(config, null, roles, [], "", undefined, design);
  const header_row = { "place.layout": "grid", "place.gap": 17 };
  for (const looks of [{ saved: { header_row } }, { funnel: { header_row } }]) {
    const sheet = themeLookSheet(LOOK_SCOPE, looks, design.breakpoints, { design });
    expect(sheet).toMatch(/\.lg-frame-region\.lg-frame-header:not\(\[hidden\]\)[^{]*\{display:grid\}/);
    expect(sheet).toContain("gap:17px!important");
    expect(dynamicPageCss(config, null, roles, [], "", undefined, design, looks)).toBe(base + sheet);
  }
});
