import { readFileSync } from "node:fs";
import { Script } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { projectSectionComponents } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { cardLookCss, validateCardLook } from "../src/public/leadgen/dynamic/l5/card-look";
import { projectPopups, validatePopups } from "../src/public/leadgen/dynamic/l7/popups-model";
import { projectCheckout, validateCheckout } from "../src/public/leadgen/dynamic/l9/model";
import { checkoutThemeGroup } from "../src/public/leadgen/dynamic/l9/theme";
import { featureColour } from "../src/public/leadgen/dynamic/r6-p12/settings";
import { dynComponents, dynOptionGroups } from "../src/public/leadgen/dynamic/registry";
import { withPlainMediaUrls } from "../src/public/templates/responsive-img";
import { miniDocument } from "./helpers/mini-dom";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => vi.unstubAllGlobals());
ensureDynamicRegistered();

const blue = "own_005cab", tint = "own_fff3e6";
const sections: { id: number; public_id: string; content_json: string }[] =
  JSON.parse(readFileSync(PROD_CONFIG_DIR + "/leadgen_sections.json", "utf8"));
function saved(id: number, qid: string): LeadgenComponentNode {
  const tree = (nodes: LeadgenComponentNode[]): LeadgenComponentNode[] => nodes.flatMap(n => [n, ...tree(n.children ?? [])]);
  const nodes = tree(JSON.parse(sections.find(row => row.id === id)!.content_json).components);
  return nodes.find(node => node.question_id === qid)!;
}
function withOption(node: LeadgenComponentNode, key: string, settings: object) {
  return { ...node, props: { ...node.props, dyn: { ...node.props?.dyn as object, [key]: settings } } };
}

it.each([
  [85, "q_mxdwzz9f_khjl", "answer_style", { picked_colour: blue, band_colour: tint }, "--lg-r6-picked:#005cab", "--lg-r6-band:#fff3e6"],
  [119, "q_mxeqj46m_6vbq", "answer_style", { band_colour: blue }, "--lg-r6-band:#005cab"],
  [91, "q_mxdxjicx_k7om", "multi_style", { icon_colour: blue, picked_colour: tint }, "--multi-icon:#005cab", "--multi-picked:#fff3e6"],
  [100, "q_mxdxro6j_3l0k", "binary_look", { tick_role: blue, link_role: tint }, "--lg-binary-tick:#005cab", "--lg-binary-link:#fff3e6"],
  [78, "q_mxdwr5ua_jzba", "field_appearance", { icon_colour: blue }, "--lg-p04-ink:#005cab"],
  [82, "q_mxegklcs_69h7", "display_details", { line_colour: blue }, "--lg-fold-line:#005cab"],
  [118, "q_mxeqh3ma_eryi", "legal", { link_colour: blue }, "--lg-legal-link-colour:#005cab"],
] as const)("draws the stored colour on section %i, %s, %s", (id, qid, key, settings, ...css) => {
  const node = withOption(saved(id, qid), key, settings);
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  expect(projectSectionComponents([node])[0]?.dyn?.[key]).toEqual(settings);
  const visitor = renderComponent(node, defaultFunnelDesign);
  const canvas = withPlainMediaUrls(() => renderComponent(node, defaultFunnelDesign));
  for (const html of [visitor, canvas]) {
    for (const declaration of css) expect(html).toContain(declaration);
    expect(html).not.toContain("-role-own_");
    expect(html).not.toContain("-ink-on-own_");
  }
});

it("targets the sibling icon on Walk-fit's email field in the script-free preview", () => {
  const node = withOption(saved(118, "q_mxeqgyun_gjdr"), "field_appearance", { icon_colour: blue });
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  const canvas = withPlainMediaUrls(() => renderComponent(node, defaultFunnelDesign));
  expect(canvas).toContain('data-p03-ink="own_005cab"');
  expect(canvas).toContain(".lg-field-icon { color:#005cab }");
});

it.each([
  [107, "q_mxdy87iq_9bt6", { line_start_colour: blue, line_end_colour: tint }],
  [117, "q_mxeqgy83_6cxk", { bar_ends: { first: blue, last: tint } }],
  [136, "q_mxesay89_en1m", { ring_track_colour: tint }],
] as const)("projects the chart colours in section %i", (id, qid, chart) => {
  const node = withOption(saved(id, qid), "chart", chart);
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  expect(projectSectionComponents([node])[0]?.dyn?.chart).toEqual(chart);
});

it("reads both saved bar endpoints and keeps the second through a first-colour edit", () => {
  const node = withOption(saved(117, "q_mxeqgy83_6cxk"), "chart", { bar_ends: { first: blue, last: tint } });
  const { field, collect } = openWidget(node, "part-bars-chart", "style/first-last");
  expect(field.querySelectorAll("[data-insp-hex]").map(input => input.value.toLowerCase())).toEqual(["#005cab", "#fff3e6"]);
  expect(collect()).toEqual({ changed: false, record: node });
  const first = field.querySelector("select")!;
  first.value = "success";
  first.fire("change");
  expect(collect().record.props).toMatchObject({ dyn: { chart: { bar_ends: { first: "success", last: tint } } } });
});

it("reopens a custom rating colour without changing Walk's stars or avatar", () => {
  const base = saved(88, "q_mxegrnkl_6por");
  const node = { ...base, props: { ...base.props, colour: blue } };
  const { field, collect } = openWidget(node, "part-rating", "style/star-colour");
  expect(field.querySelector("[data-insp-hex]")!.value.toLowerCase()).toBe("#005cab");
  expect(field.querySelector("[data-p10-rating-colour]")!.value).toBe(blue);
  expect(collect()).toEqual({ changed: false, record: node });
});

function openWidget(node: LeadgenComponentNode, entry: string, suffix: string) {
  const document = miniDocument(renderInspectorV2({ live: true, quoteId: null, sectionPublicId: null }, { entries: [entry] }));
  const client: {
    select(record: LeadgenComponentNode): void;
    collect(record: LeadgenComponentNode): { changed: boolean; record: LeadgenComponentNode };
  } = new Script(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__")
    .runInNewContext({ document, window: { addEventListener() {} }, selectedNode: () => node });
  client.select(node);
  const field = document.querySelector('[data-insp-control="' + entry + '/' + suffix + '"]')!;
  return { field, collect: () => client.collect(node) };
}

it("uses literal paints in the visitor chart and checkout packs and keeps role fallbacks", async () => {
  // Browser code is type-checked separately under tsconfig.runtime.json.
  const path = "../src/public/leadgen/dynamic/";
  const { barEffects } = await vi.importActual<{
    barEffects: { barColour(options: object, item: object, index: number, count: number): string };
  }>(path + "r6-p10/client/bars");
  const { visualEffects } = await vi.importActual<{ visualEffects: { lineColour(c: string): string } }>(path + "r6-p10/client/visuals");
  const { role } = await vi.importActual<{ role(c: string): string }>(path + "l9/client/style");
  expect(barEffects.barColour({ bar_colour: "per_bar" }, { colour: blue }, 0, 1)).toBe("#005cab");
  expect(barEffects.barColour({ bar_ends: { first: blue, last: tint } }, {}, 1, 3)).toBe("color-mix(in srgb, #005cab 50%, #fff3e6)");
  expect(visualEffects.lineColour(blue)).toBe("#005cab");
  expect(visualEffects.lineColour("accent")).toBe("var(--lg-dyn-role-accent)");
  expect(role(blue)).toBe("#005cab");
  expect(role("accent")).toBe("var(--lg-role-accent,var(--lg-dyn-role-accent))");
});

it("renders the number and panel independently on a Highlight added to Walk P2", () => {
  const content = JSON.parse(sections.find(row => row.id === 113)!.content_json);
  const props = { number: { num: 72 }, look: "solid_panel", panel_colour: tint, dyn: { highlight_style: { number_colour: blue } } };
  const node = { type: "BigNumber", question_id: "discount_stat", props };
  content.components.push(node);
  expect(validateSectionContent(content).errors).toEqual([]);
  expect(dynComponents().find(def => def.type === node.type)!.renderServer!(node)).toContain("background-color:#fff3e6;color:#000");
  const look = dynOptionGroups().find(group => group.key === "highlight_style")!;
  expect(look.serverAttrs!(props.dyn.highlight_style, node).style).toContain("--hl-number-colour:#005cab");
  expect(look.valuePacks!(props.dyn.highlight_style, node)).toContain("r6-p05-highlight");
});

it("renders custom timer text, background and progress colours and keeps legacy feature hex", () => {
  const face = { colour: blue, background: tint };
  const node = { type: "Timer", props: { dyn: { timer_face: face } } };
  expect(dynOptionGroups().find(group => group.key === "timer_face")!.validate(face, node)).toEqual([]);
  const html = dynComponents().find(def => def.type === node.type)!.renderServer!(node);
  expect(html).toContain("color:#005cab");
  expect(html).toContain("background:#fff3e6");
  expect(featureColour({ design_overrides: { featureColor: blue } })).toBe("#005cab");
  expect(featureColour({ design_overrides: { featureColor: "#abc" } })).toBe("#abc");
});

it("preserves the custom panel on Walk P2 and the existing paired theme roles", () => {
  const popup = sections.find(row => row.id === 113)!.public_id;
  const rule = { id: "exit", trigger: { kind: "manual" }, popup };
  for (const panel of [blue, "button_primary_bg"]) {
    const settings = { rules: [{ ...rule, panel }] };
    expect(validatePopups(settings)).toEqual([]);
    expect(projectPopups(settings).rules[0]?.panel).toBe(panel);
  }
});

it("keeps Walk-fit plan and summary colours and uses literals in theme defaults", () => {
  const plans = saved(117, "q_mxeqm86s_8hy0"), summary = saved(121, "q_mxeqpkvw_4k0y");
  const plan_cards_look = { ribbon_colour: blue, crossed_colour: blue, badge_colour: tint };
  const summary_look = { discount_save_colour: blue };
  for (const node of [plans, summary]) {
    const change = node === plans ? { plan_cards_look } : { summary_look };
    const edited = { ...node, props: { ...node.props, ...change } };
    expect(validateCheckout(edited)).toEqual([]);
    expect(projectCheckout(edited).props).toMatchObject(change);
  }
  const checkout = { badge: tint, crossed_colour: blue };
  expect(checkoutThemeGroup.validate(checkout)).toEqual([]);
  expect(checkoutThemeGroup.cssVars(checkout)).toMatchObject({
    "--lg-dyn-checkout-badge": "#fff3e6", "--lg-dyn-checkout-crossed-colour": "#005cab",
  });
  const look = { label: "band", selected_band: blue };
  expect(validateCardLook(look)).toEqual([]);
  expect(cardLookCss(look)).toContain("background:#005cab");
});

it.each(["#005cab", "own_123", "own_005cab;", "own_005cab;background:red", "own_12345678", "own_g00bad"])(
  "rejects untagged, malformed and unsafe colours in role fields (%s)", value => {
    const node = saved(119, "q_mxeqj46m_6vbq");
    const look = dynOptionGroups().find(group => group.key === "answer_style")!;
    expect(look.validate({ band_colour: value }, node)).toHaveLength(1);
    expect(look.serverAttrs!({ band_colour: value }, node)).toEqual({});
    expect(validateCardLook({ selected_band: value })).toHaveLength(1);
    expect(checkoutThemeGroup.validate({ badge: value })).toHaveLength(1);
    expect(checkoutThemeGroup.validate({ selected: blue })).toHaveLength(1);
  },
);
