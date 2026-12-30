import { existsSync, readFileSync } from "node:fs";
import { chromium } from "playwright";
import { browserArgs } from "./helpers/browser-args";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { dynFrameCss } from "../src/public/leadgen/designs/dyn-frame";
import { renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame } from "../src/public/leadgen/designs/frames";
import { answerStyleCss } from "../src/public/leadgen/dynamic/r6-p01/answer-style-css";
import { Script } from "node:vm";
import { beforeAll, expect, it } from "vitest";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { flattenComponents, validateSectionContent, type LeadgenComponentNode as Part } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign as design } from "../src/public/leadgen/designs/default-funnel/tokens";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { answerMediaPreviewCss } from "../src/public/leadgen/dynamic/l2/media";
import { PICTURE_LOOKS } from "../src/public/leadgen/dynamic/r6-p01/answer-style-css";
import { dynamicPageCss } from "../src/public/leadgen/serve";
import { walk } from "./fixtures/prod-config-fixture/r7-render.json";
import { miniDocument } from "./helpers/mini-dom";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";

const rows: { section_name: string; content_json: string }[] = JSON.parse(readFileSync(PROD_CONFIG_DIR + "/leadgen_sections.json", "utf8"));
function screen(id: string): Part[] {
  return JSON.parse(rows.find(r => r.section_name.startsWith("Walk " + id + " "))!.content_json).components;
}
const ctx = { headline_text: "", subheadline_text: null, picture_branding: null };
function draw(node: Part) {
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  const components = projectSectionComponents([node], true);
  const config = { sections: [{ components }] } as LeadgenPublicConfig;
  const html = renderSectionComponents([node], design, ctx);
  return { html, sheets: [answerMediaPreviewCss([node]), dynamicPageCss(config, null, resolveTokens(design).roles)] };
}
beforeAll(ensureDynamicRegistered);

it.each(["27", "31"] as const)("honours exact Picture sizes inside the original section hierarchy %s", id => {
  const nodes = screen(id);
  const size = walk.pictures[id];
  const photos = flattenComponents(nodes).filter(p => p.type === "ImageBlock");
  expect(photos).toHaveLength(id === "27" ? 4 : 1);
  for (const photo of photos) Object.assign(photo, { design_overrides: { size } });
  expect(renderSectionComponents(nodes, design, ctx)).not.toContain('data-lg-picture-width="');
  for (const photo of photos) Object.assign(photo.props!, { dyn: { picture: { extend_to_frame: true } } });
  const html = renderSectionComponents(nodes, design, ctx);
  expect(html.match(/data-lg-picture-width="/g)).toHaveLength(photos.length);
  expect(html).toContain("--lg-picture-width:" + size.width.custom_px + "px");
  expect(html).toContain("height:" + size.height.custom_px + "px");
  expect(html).toContain("max-width:100cqi!important");
  expect(html).toContain("calc(50% - min(50cqi,var(--lg-picture-width) / 2))");
});

it.each(["picture", "video", "moving", "auto_logo"])("allows nested %s to cross padding while respecting real columns", mode => {
  const image = screen("31")[1]!;
  const dyn = { picture: { edge_to_edge: true }, ...(mode === "video" ? { media: { kind: "video", video: "sample.mp4" } }
    : mode === "moving" ? { media: { kind: "moving" } } : {}) };
  Object.assign(image.props!, { dyn, ...(mode === "auto_logo" ? { source: "auto_logo" } : {}) });
  const node = { type: "Stack", question_id: "group", children: [{ type: "CardPanel", question_id: "panel", children: [image] }] } as Part;
  const original = renderSectionComponents([node], design, ctx);
  expect(original).toContain("data-lg-picture-edge");
  expect(original).not.toContain("data-lg-picture-bleed");
  Object.assign(dyn.picture, { extend_to_frame: true });
  const html = renderSectionComponents([node], design, { ...ctx, picture_branding: { logo_url: "/media/test.png", site_name: "Example" } });
  expect(html).toContain(".lg-question-card .lg-image-block[data-lg-picture-edge]");
  expect(html).toContain("width:100cqi!important");
  expect(html).toContain(".lg-el-row,.lg-columns,.lg-grid-container");
  expect(renderSectionComponents([node], design)).not.toContain("width:100cqi");
});

function editor(node: Part, entry: string) {
  const panel = renderInspectorV2({ sectionPublicId: null, quoteId: null, live: false }, { entries: [entry] });
  const document = miniDocument("<body>" + panel + "</body>");
  const api = new Script(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__").runInNewContext({
    window: { addEventListener() {} }, document, Event, URL, selectedNode: () => node, fetch: async () => Response.json({ items: [], groups: [] }),
  });
  api.select(node);
  expect(api.collect(node)).toMatchObject({ changed: false, record: node });
  const field = (name: string) => document.querySelector('[data-insp-control="' + entry + '/style/' + name + '"]')!;
  const number = (name: string) => field(name).querySelector('input[type="number"]')!;
  function set(name: string, value: string) {
    const input = number(name);
    input.value = value;
    input.fire("input");
  }
  function save(): Part {
    const { record, changed } = api.collect(node);
    expect(changed).toBe(true);
    return JSON.parse(JSON.stringify(record));
  }
  return { number, set, save, field };
}

it("stores independent tile axes, keeps the old preset and clears back to the original drawing", () => {
  const node = screen("04").find(n => n.type === "ImageCardAnswerGrid")!;
  Object.assign(node.props!.dyn!, { answer_media: walk.age_media });
  const before = draw(node);
  const open = (part: Part) => editor(part, "part-picture-answers");
  const ui = open(node);
  ui.set("exact-tile-width", "100");
  ui.set("exact-tile-height", "125");
  const saved = ui.save();
  expect(saved.props!.dyn).toMatchObject({ answer_media: { tile_size: "small", tile_width: 100, tile_height: 125 } });
  for (const sheet of draw(saved).sheets) expect(sheet).toContain("width:100px!important;height:125px!important");
  const again = open(saved);
  expect(again.number("exact-tile-width").value).toBe("100");
  expect(again.number("exact-tile-height").value).toBe("125");
  again.set("exact-tile-width", "");
  again.set("exact-tile-height", "");
  expect(draw(again.save())).toEqual(before);
});

it.each([undefined, ...PICTURE_LOOKS])("applies a first tile edit to both sources in %s", look => {
  const node = screen("04").find(n => n.type === "ImageCardAnswerGrid")!;
  const items = { [String(node.choices![0]!.value)]: { kind: "picture", media: "other.png", alt: "Other" } };
  for (const axes of [{ tile_height: 127 }, { tile_width: 103 }, { tile_width: 103, tile_height: 127 }]) {
    Object.assign(node.props!.dyn!, { answer_media: { ...axes, items }, ...(look ? { answer_style: { look } } : {}) });
    for (const sheet of draw(node).sheets) {
      expect(sheet).toContain(":is(.lg-card-img,[data-l2-media=picture])");
      if (axes.tile_width) expect(sheet).toContain("width:103px!important");
      if (axes.tile_height) expect(sheet).toContain("height:127px!important");
    }
  }
});
it("rejects malformed dimensions and parks tile settings on the side layout", () => {
  const node = screen("04").find(n => n.type === "ImageCardAnswerGrid")!;
  for (const key of ["tile_width", "tile_height"]) for (const value of [0, 641, 1.5, "125"]) {
    Object.assign(node.props!.dyn!, { answer_media: { tile_size: "medium", [key]: value } });
    expect(validateSectionContent({ components: [node] }).errors.length).toBeGreaterThan(0);
  }
  Object.assign(node.props!.dyn!, { choice_look: { look: "picture_right" }, answer_media: { tile_width: 101, tile_height: 127 } });
  for (const css of draw(node).sheets) expect(css).not.toContain("height:127px!important");
});

// The recorded boxes on both viewports are 72px tall. 84/96 are the distance
// from one row start to the next, including answerGrid.gapMobile / gap.
it.each(["ButtonAnswerGroup", "ImageCardAnswerGrid", "IconCardAnswerGrid", "MultiChoiceCardGroup"] as const)(
  "keeps the minimum distinct from the grid gap on %s", type => {
    const node = screen("32").find(n => n.internal_field)!;
    Object.assign(node, { type, answer_type: type === "MultiChoiceCardGroup" ? "array" : "enum",
      design_overrides: { columns: 1, size: walk.reward_size } });
    const items = Object.fromEntries(node.choices!.map(c => [c.value, { kind: "picture", media: c.imageMediaId, alt: c.label }]));
    for (const c of node.choices!) c.icon = "★";
    Object.assign(node.props!.dyn!, { answer_media: { place: "right", size: "m", items }, choice_look: walk.reward_look });
    const entry = type === "MultiChoiceCardGroup" ? "part-multi-select" : type === "ImageCardAnswerGrid" ? "part-picture-answers" : "part-choice";
    const ui = editor(node, entry);
    ui.field("gap-between-answers").querySelector('[data-insp-option="None"]')!.click();
    const saved = ui.save();
    expect(saved.design_overrides?.gridGap).toBe("0px");
    for (const look of [undefined, "pills", "list_circles", "picture_right", ...(type === "MultiChoiceCardGroup" ? ["list_ticks"] : [])]) {
      Object.assign(saved.props!.dyn!, { choice_look: { ...walk.reward_look, look } });
      const view = draw(saved);
      expect(view.html).toContain("gap:0px");
      for (const css of view.sheets) {
        expect(css).toContain("min-height:72px!important");
        expect(css).toContain("width:72px!important;height:56px!important");
        expect(css).toContain("padding-block:0!important");
      }
    }
  });

function visitorDocument(nodes: Part[]) {
  const read = (file: string) => JSON.parse(readFileSync(PROD_CONFIG_DIR + "/" + file + ".json", "utf8"));
  const funnel = read("leadgen_funnels").find((f: {quote_id: number}) => f.quote_id === 16);
  const ref = JSON.parse(funnel.theme_json);
  const record = read("kv/lg-funnel-themes")[ref.theme_id];
  const theme = { ...record, button_defaults: walk.button_defaults, dyn: { ...record.dyn, shape: walk.shape } };
  const tokens = resolveTokens(design, ref, null, theme);
  const { frame } = effectiveFrame("centered", {
    ...JSON.parse(funnel.frame_config_json), section_slot: walk.section_slot, mobile: walk.mobile,
  });
  const components = projectSectionComponents(nodes, true);
  const css = dynamicPageCss({ sections: [{ components }] } as LeadgenPublicConfig, theme, tokens.roles, [],
    dynFrameCss(frame, design.breakpoints, tokens.design)) + funnelChromeCss(tokens.design, undefined, { frameRegions: true });
  const sectionsHtml = renderSectionComponents(nodes, tokens.design as typeof design, {
    ...ctx, theme_controls: tokens.theme_controls, continue_placement: frame.section_slot.continue_placement,
  });
  const html = renderQuoteFrame({ frame, effectiveTokens: tokens, siteBranding: null, sectionsHtml, bannersMountHtml: "",
    sectionCount: 43, root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 349 } });
  return "<!doctype html><style>body{margin:0}" + css + answerMediaPreviewCss(nodes) + answerStyleCss + "</style>" + html;
}

it.skipIf(!existsSync(chromium.executablePath()))("measures the saved media and row pitch on phone and desktop", async () => {
  const browser = await chromium.launch({ args: browserArgs });
  try {
    const page = await browser.newPage();
    await page.route("**/*", route => route.abort());
    const boxes = (selector: string) => page.locator(selector).evaluateAll(els => els.map(element => {
      const { width, height, x, y } = element.getBoundingClientRect();
      return { width, height, x, y };
    }));
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 1000 });
      for (const id of ["27", "31"] as const) {
        const nodes = screen(id);
        const size = walk.pictures[id];
        for (const part of flattenComponents(nodes)) if (part.type === "ImageBlock") {
          Object.assign(part, { design_overrides: { size } });
          Object.assign(part.props!, { dyn: { picture: { extend_to_frame: true } } });
        }
        await page.setContent(visitorDocument(nodes));
        const photos = await boxes(".lg-image-block-img");

        expect.soft(photos).toHaveLength(id === "27" ? 4 : 1);
        for (const photo of photos) expect.soft(photo).toMatchObject({
          width: size.width.custom_px, height: size.height.custom_px, x: (width - size.width.custom_px) / 2,
        });
      }
      const nested = screen("27");
      for (const picture of flattenComponents(nested)) if (picture.type === "ImageBlock") {
        Object.assign(picture.props!, { dyn: { picture: { edge_to_edge: true, extend_to_frame: true } } });
      }
      await page.setContent(visitorDocument(nested));
      const edgePhotos = await boxes(".lg-image-block-img");
      expect(edgePhotos).toHaveLength(4);
      for (const box of edgePhotos) {
        expect.soft(box.width).toBeGreaterThanOrEqual(390);
        expect.soft(box.x).toBe((width - box.width) / 2);
      }
      const age = screen("04").find(n => n.type === "ImageCardAnswerGrid")!;
      for (const look of [undefined, ...PICTURE_LOOKS]) {
        Object.assign(age.props!.dyn!, { answer_media: { ...walk.age_media, tile_width: 100, tile_height: 125 }, answer_style: look && { look } });
        await page.setContent(visitorDocument([age]));
        const tiles = await boxes(".lg-card-img");

        expect.soft(tiles).toHaveLength(4);
        for (const box of tiles) expect.soft(box, look).toMatchObject({ width: 100, height: 125 });
      }
      const node = screen("32").find(n => n.internal_field)!;
      Object.assign(node.props!.dyn!, { choice_look: walk.reward_look });
      Object.assign(node, { design_overrides: { columns: 1, gridGap: "0px", size: walk.reward_size } });
      await page.setContent(visitorDocument([node]));
      const answers = await boxes("[data-lg-choice]");

      expect.soft(answers.length).toBeGreaterThan(1);
      expect.soft(answers[0]?.height).toBe(72);
      expect.soft(answers[1]!.y - answers[0]!.y).toBe(72);
      const items = Object.fromEntries(node.choices!.map(c => [c.value, { kind: "picture", media: c.imageMediaId, alt: c.label }]));
      Object.assign(node.props!.dyn!, { answer_media: { place: "right", size: "m", items } });
      for (const gap of [undefined, "0px"]) {
        Object.assign(node, { type: "ButtonAnswerGroup", design_overrides: { columns: 1, gridGap: gap, size: walk.reward_size } });
        await page.setContent(visitorDocument([node]));
        const rows = await boxes("[data-lg-choice]");
        expect.soft(rows[0]!.height).toBe(72);
        expect.soft(rows[1]!.y - rows[0]!.y).toBe(gap ? 72 : width === 390 ? 84 : 96);
      }
    }
  } finally { await browser.close(); }
}, 60_000);

it.each(["ButtonAnswerGroup", "TwoButtonYesNo", "ImageCardAnswerGrid", "IconCardAnswerGrid", "MultiChoiceCardGroup"] as const)(
  "resolves section grid defaults before applying individual overrides for %s", type => {
    const node = screen("32").find(n => n.internal_field)!;
    Object.assign(node, { type, design_overrides: {} });
    const settings = { ...ctx, design_overrides: { columnsDefault: 1, gapDefault: "l" } };
    const inherited = renderSectionComponents([node], design, settings);
    expect(inherited).toContain("--lg-cols:1");
    expect(inherited).toContain("gap:" + design.gridContainer.gapL);
    Object.assign(node, { design_overrides: { gridGap: "0px", columns: 2 } });
    const own = renderSectionComponents([node], design, settings);
    expect(own).toContain("gap:0px");
    expect(own).toContain("--lg-cols:2");
  });

it.each(["ButtonAnswerGroup", "TwoButtonYesNo", "IconCardAnswerGrid", "ImageCardAnswerGrid", "MultiChoiceCardGroup"] as const)(
  "gives an explicitly picked Pills look a round end on %s unless the editor set a radius", type => {
    const node = screen("32").find(n => n.internal_field)!;
    Object.assign(node, { type, answer_type: type === "MultiChoiceCardGroup" ? "array" : "enum" });
    for (const choice of node.choices!) choice.icon = "★";
    if (type === "TwoButtonYesNo") {
      delete node.choices;
      node.answer_type = "boolean";
      node.props = { yesLabel: "Yes", noLabel: "No" };
    }
    for (const corner_radius of [undefined, 0, 13]) {
      Object.assign(node.props!, { dyn: { choice_look: { look: "pills", ...(corner_radius !== undefined && { corner_radius }) } } });
      // Binary questions expose the general corners presets, not card pixel radii.
      if (type === "TwoButtonYesNo" && corner_radius !== undefined) {
        expect(validateSectionContent({ components: [node] }).errors).toEqual([
          expect.objectContaining({ code: "invalid_choice_look", path: "components[0].props.dyn.choice_look.corner_radius" }),
        ]);
        node.props!.dyn = { choice_look: { look: "pills" } };
        node.design_overrides = { corners: corner_radius ? "rounded" : "sharp" };
        for (const css of draw(node).sheets) expect(css).not.toContain("border-radius:999px!important");
      } else {
        for (const css of draw(node).sheets) expect(css).toContain("border-radius:" + (corner_radius ?? 999) + "px!important");
      }
    }
  });
