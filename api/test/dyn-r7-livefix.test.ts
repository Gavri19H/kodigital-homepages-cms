// The committed snapshot predates the edits in the R7 read-backs. Overlay only
// the relevant fields, leaving the snapshot used by the byte pins unchanged.
import { readFileSync } from "node:fs";
import { parse } from "postcss";
import { beforeAll, expect, it } from "vitest";
import { flattenComponents, type LeadgenComponentNode as Part } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { defaultFunnelDesign as base } from "../src/public/leadgen/designs/default-funnel/tokens";
import { dynFrameCss } from "../src/public/leadgen/designs/dyn-frame";
import { renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame, type StoredFrameConfig } from "../src/public/leadgen/designs/frames";
import { resolveTokens, type ThemeRecord } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { dynamicPageCss } from "../src/public/leadgen/serve";
import { walk } from "./fixtures/prod-config-fixture/r7-render.json";
import { computedStyle, parseDom, type Rule } from "./helpers/leadgen-visible-paint";
import { miniDocument } from "./helpers/mini-dom";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";

const read = (file: string) => JSON.parse(readFileSync(PROD_CONFIG_DIR + "/" + file + ".json", "utf8"));
const funnels: { quote_id: number; frame_config_json: string; theme_json: string }[] = read("leadgen_funnels");
const sections: { section_name: string; content_json: string }[] = read("leadgen_sections");
const funnel = funnels.find(f => f.quote_id === 16)!;
const saved = read("kv/lg-funnel-themes")[JSON.parse(funnel.theme_json).theme_id] as ThemeRecord;
const theme = { ...saved, button_defaults: walk.button_defaults, dyn: { ...saved.dyn, shape: walk.shape } };
const stored = { ...JSON.parse(funnel.frame_config_json), section_slot: walk.section_slot, mobile: walk.mobile } as StoredFrameConfig;
beforeAll(ensureDynamicRegistered);

function page(nodes: Part[], record: ThemeRecord = theme, patch: StoredFrameConfig = stored) {
  const tokens = resolveTokens(base, JSON.parse(funnel.theme_json), null, record);
  const { frame, problems } = effectiveFrame("centered", patch);
  expect(problems).toEqual([]);
  const config = { sections: [{ components: projectSectionComponents(nodes) }] } as LeadgenPublicConfig;
  const css = dynamicPageCss(config, record, tokens.roles, [], dynFrameCss(frame, base.breakpoints, tokens.design)) +
    funnelChromeCss(tokens.design, undefined, { frameRegions: true });
  const sectionsHtml = renderSectionComponents(nodes, tokens.design as typeof base, {
    picture_branding: null, headline_text: "", subheadline_text: null, theme_controls: tokens.theme_controls,
    continue_placement: frame.section_slot.continue_placement,
  });
  const html = renderQuoteFrame({
    frame, effectiveTokens: tokens, siteBranding: null, sectionsHtml, bannersMountHtml: "", sectionCount: 43,
    root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 349 },
  });
  const els = parseDom(html);
  const rules: Rule[] = [];
  parse([css, ...els.filter(el => el.tag === "style").map(el => el.text)].join("\n")).walkRules(rule => {
    if (rule.parent?.type === "atrule" && rule.parent.params.includes("min-width:")) return;
    const decls = new Map<string, string>();
    rule.walkDecls(d => { decls.set(d.prop, d.value + (d.important ? "!important" : "")); });
    rules.push({ selectors: rule.selectors, decls });
  });
  const style = (name: string) => computedStyle(rules, els.find(el => el.classes.has(name))!, els);
  function fixBottom(name: string) {
    els.find(el => el.classes.has(name))!.attrs.set("data-lg-stick-fixed", "bottom");
    return style("lg-continue");
  }
  return { html, css, style, fixBottom };
}
function button(screen: string) {
  const row = sections.find(r => r.section_name.startsWith("Walk " + screen + " "))!;
  const parts = flattenComponents(JSON.parse(row.content_json).components);
  const node = parts.find(p => p.type === "ContinueButton")!;
  if (["03", "24", "34"].includes(screen)) {
    Object.assign(node, { design_overrides: walk.large });
    Object.assign(node.props!.dyn!, { button_look: screen === "24" ? walk.button_look : walk.label_only });
  }
  return node;
}

it.each(["03", "24", "27", "29", "31", "34"])("Walk %s draws the exact Continue defaults above the Large preset and general shape", screen => {
  const node = button(screen);
  const nodes = screen === "03" ? [{ ...walk.stack, children: [node] } as Part] : [node];
  const { style, fixBottom, html } = page(nodes);
  const btn = style("lg-continue");
  expect(btn.get("min-height")?.value).toBe("62px");
  expect(btn.get("border-radius")?.value).toBe("18px");
  if (["03", "24", "34"].includes(screen)) {
    expect(btn.get("font-size")?.value).toBe("17px");
    expect(btn.get("font-weight")?.value).toBe("700");
  }
  if (screen === "24") {
    expect(html).toContain("data-lg-pin-fade");
    expect(btn.get("--lg-pin-inset")?.value).toBe("20px");
    expect(btn.get("--lg-pin-bottom")?.value).toBe("16px");
    expect(btn.get("--lg-pin-max")?.value).toBe("448px");
  } else {
    const fixed = fixBottom(screen === "03" ? "lg-stack" : "lg-continue");
    const inset = style("lg-frame-slot--card").get("--lg-pin-card-inset")?.value;
    expect(inset).toBe("20px");
    expect(fixed.get("max-width")?.value).toContain("var(--lg-stick-width,100%) - 2 * var(--lg-pin-inset,var(--lg-pin-card-inset))");
    expect(fixed.get("margin-inline")?.value).toBe("auto");
    if (screen !== "03") {
      expect(fixed.get("left")?.value).toBe("0");
      expect(fixed.get("right")?.value).toBe("0");
    }
  }
});

it.each(["03", "27", "29", "31", "34"])("Walk %s honours the saved inset, fade and label in its pin location", screen => {
  const node = button(screen);
  const stack = screen === "03";
  const { inset_px, max_width_px } = walk.button_look;
  Object.assign(node.props!.dyn!, { button_look: stack ? { ...walk.label_only, inset_px, max_width_px } : walk.button_look });
  const { html, style, fixBottom } = page(stack ? [{ ...walk.stack, children: [node] } as Part] : [node]);
  const btn = fixBottom(stack ? "lg-stack" : "lg-continue");
  expect(btn.get("min-height")?.value).toBe("62px");
  expect(btn.get("border-radius")?.value).toBe("18px");
  expect(btn.get("font-size")?.value).toBe("17px");
  expect(btn.get("font-weight")?.value).toBe("700");
  expect(btn.get("--lg-pin-inset")?.value).toBe("20px");
  expect(btn.get("--lg-pin-max")?.value).toBe("448px");
  if (stack) {
    expect(style("lg-stack").get("background")?.value).toContain("linear-gradient(to bottom,transparent");
    expect(btn.get("max-width")?.value).toContain("var(--lg-pin-inset");
  } else {
    expect(html).toContain("data-lg-pin-fade");
    expect(btn.get("--lg-pin-bottom")?.value).toBe("16px");
  }
});

it("keeps deliberate part overrides and the old preset when exact defaults are absent", () => {
  const node = button("24");
  const original = page([node], saved);
  expect(original.style("lg-continue").get("min-height")?.value).toBe("60px");
  expect(original.css).not.toContain("--lg-pin-card-inset");
  Object.assign(node, { design_overrides: { size: { height: "small" } } });
  expect(page([node]).style("lg-continue").get("min-height")?.value).toBe("44px");
  Object.assign(node, { design_overrides: { size: { height: { custom_px: 72 } }, corners: "pill" } });
  Object.assign(node.props!.dyn!, { button_look: { inset_px: 0, label_px: 19, label_weight: 400, fade: false } });
  const { style, html } = page([node]);
  const btn = style("lg-continue");
  expect(btn.get("min-height")?.value).toBe("72px");
  expect(btn.get("border-radius")?.value).toBe("20px");
  expect(btn.get("--lg-pin-inset")?.value).toBe("0px");
  expect(btn.get("font-size")?.value).toBe("19px");
  expect(html).not.toContain("data-lg-pin-fade");
});

it("leaves the sticky row outside the grid that centres the question, with unchanged classic CSS", () => {
  const ctx = { headline_text: "", subheadline_text: null, design_overrides: { verticalAlign: "center" as const } };
  const normal = renderSectionComponents([button("27")], base, { ...ctx, picture_branding: null });
  expect(normal).toContain("grid-template-rows:1fr auto 1fr");
  expect(normal).not.toContain("lg-frame-progress--sticky");
  const dynamic = renderSectionComponents([button("27")], base, { ...ctx, picture_branding: null, custom_sticky_row: true });
  expect(dynamic).toContain(":not(:has(>.lg-frame-progress--sticky)){display:grid");
  expect(dynamic).toContain(".lg-content>.lg-frame-progress:not(.lg-frame-progress--sticky){position:absolute");
  const classic = renderSectionComponents([button("27")], base, ctx);
  expect(classic).toContain("grid-template-rows:1fr auto 1fr");
  expect(classic).not.toContain("lg-frame-progress--sticky");
});

it("keeps the enabled named steps at the top in a 62px row and respects sticky off", () => {
  const progress = { ...stored.progress, row_height_px: 62, row_margin_top_px: 0, row_padding_px: 0 };
  const view = page([], theme, { ...stored, progress });
  const row = view.style("lg-frame-progress");
  expect(row.get("position")?.value).toBe("sticky");
  expect(row.get("top")?.value).toBe("0");
  expect(row.get("min-height")?.value).toBe("62px");
  expect(row.get("margin-top")?.value).toBe("0px");
  expect(row.get("padding-block")?.value).toBe("0px");
  expect(page([]).css).not.toContain(".lg-frame-progress.lg-frame-progress--sticky{");
  const resized = page([], theme, { ...stored, progress: { ...stored.progress, row_height_px: 89 } });
  expect(resized.css).toContain("sticky{min-height:89px;align-content:center;box-sizing:border-box;flex-shrink:0;width:100%}");
  const spaced = page([], theme, { ...stored, progress: { ...stored.progress, row_margin_top_px: 13, row_padding_px: 5 } });
  expect(spaced.css).toContain("sticky{margin-top:13px;padding-block:5px;flex-shrink:0;width:100%}");
  for (const sticky of [false, undefined]) {
    const off = page([], theme, { ...stored, progress: { ...progress, sticky } });
    expect(off.style("lg-frame-progress").get("position")?.value).toBe("relative");
  }
});

it("retains the live accessible label and hides it visually for a saved round Back button", () => {
  const view = page([], theme, { ...stored, back: { ...stored.back, style: "round_icon", label: "Back" } });
  const back = miniDocument(view.html).querySelector("[data-lg-back]")!;
  expect(back.getAttribute("aria-label")).toBe("Back");
  expect(back.textContent).toContain("Back");
  expect(view.style("lg-back").get("font-size")?.value).toBe("0");
});

it.each(["round_icon", "arrow_only", "icon_text"] as const)("keeps Back accessible in the %s look", style => {
  const view = page([], theme, { ...stored, back: { ...stored.back, style, label: style === "round_icon" ? "" : "Back" } });
  const back = miniDocument(view.html).querySelector("[data-lg-back]")!;
  expect(back.getAttribute("aria-label")).toBe("Back");
  if (style === "icon_text") expect(back.textContent).toContain("Back");
  else expect(back.textContent.trim()).toBe("");
});
