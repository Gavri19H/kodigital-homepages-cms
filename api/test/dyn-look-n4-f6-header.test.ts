import { setImmediate } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { beforeAll, expect, it } from "vitest";
import { dynGroupScript, dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import type { LeadgenPublicConfig, PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LOOK_SCOPE, themeLookSheet } from "../src/public/leadgen/look";
import { dynamicPageCss } from "../src/public/leadgen/serve";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

beforeAll(ensureDynamicRegistered);

it("choosing Open a pop-up reveals the header button's destination and collects the selection", async () => {
  const button: LeadgenComponentNode = { type: "ContinueButton", question_id: "info", props: { label: "Info" } };
  const group = dynInspectorGroups().find(g => g.key === "button_action")!;
  const html = renderInspectorV2({ sectionPublicId: "lgs_header", quoteId: 1, live: false }, { entries: ["part-button"] });
  const document = miniDocument("<body>" + html + "</body>");
  const action = document.querySelector('select[data-l4="action"]')!;
  const slot = action.closest("[data-insp-widget-slot]")!;
  const copy = slot.querySelector('[data-l4="copy-text"]')!;
  Object.assign(copy, { dispatchEvent: (event: Event) => copy.fire(event.type) });
  type Edit = (node: LeadgenComponentNode, root: MiniNode) => void;
  let editor!: { populate: Edit; collect: Edit };
  runInNewContext(dynGroupScript(group, true), {
    document, Event, URL, URLSearchParams,
    state: { display_mode: "header", content: { components: [button] }, continue_mode: "button" },
    walkTree: (nodes: LeadgenComponentNode[], _depth: number, visit: (part: LeadgenComponentNode) => void) => nodes.forEach(visit),
    window: { location: { search: "?quote_id=1" }, __LG_STUDIO_DYN__: {
      group(_key: string, binding: typeof editor) { editor = binding; },
    } },
    fetch: async () => Response.json({ screens: [{ id: "lgs_details", name: "Details", popup: true }] }),
  });
  editor.populate(button, slot);
  const popup = document.querySelector('select[data-l4="popup"]')!;
  const settings = popup.closest("details[data-insp-group]")!;
  const row = popup.closest("[data-insp-control]")!;
  expect(row.hidden).toBe(true);
  action.value = "popup_open";
  action.fire("change");
  await setImmediate();
  expect(settings).toHaveProperty("open", true);
  expect(row.hidden).toBe(false);
  expect(popup.disabled).toBe(false);
  popup.value = "lgs_details";
  popup.fire("change");
  editor.collect(button, slot);
  expect(button.props?.dyn).toEqual({ button_action: { do: "popup_open", popup: "lgs_details" } });
  action.value = "continue";
  action.fire("change");
  expect(row.hidden).toBe(true);
  expect(settings).toHaveProperty("open", false);
});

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
