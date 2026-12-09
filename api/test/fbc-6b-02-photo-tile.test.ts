import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { buildSync } from "esbuild";
import { beforeAll, expect, it } from "vitest";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { parseSectionComponents, projectSectionComponents, type PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import * as l2 from "../src/public/leadgen/dynamic/l2";
import { answerMediaPreviewCss, groups } from "../src/public/leadgen/dynamic/l2/media";
import { mediaCss, TILE_SIZE_PX } from "../src/public/leadgen/dynamic/l2/shared/media-markup";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { MiniNode, parseHtml } from "./helpers/mini-dom";

beforeAll(() => registerDynamicLanes([l2]));
const group = groups[0]!;
const layout = { place: "right", size: "m", bleed: true } as const;
const photo = "2026/12/coast.png";
function pictureQuestion(media?: Record<string, unknown>) {
  return {
    type: "ImageCardAnswerGrid", question_id: "q_place", question_key: "place", internal_field: "place", answer_type: "enum",
    props: { label: "Where would you go?", ...(media && { dyn: { answer_media: media } }) },
    choices: ["Coast", "Lake"].map(label => ({
      label, value: label, analytics_id: label.toLowerCase(), imageMediaId: photo, image_alt: label,
    })),
  };
}

function renderQuestion(node: ReturnType<typeof pictureQuestion>) {
  const components = parseSectionComponents(JSON.stringify({ components: [node] }));
  const component = projectSectionComponents(components)[0]!;
  const html = renderComponent(components[0]!, getFunnelDesign("default"));
  const grid = parseHtml(html).querySelector(".lg-card-grid")!;
  Object.assign(grid.style, {
    getPropertyValue: (key: string) => grid.style[key] ?? "",
    setProperty: (key: string, value: string) => { grid.style[key] = value; },
  });
  Object.assign(grid, {
    toggleAttribute(key: string, on: boolean) { if (on) grid.setAttribute(key, ""); else grid.removeAttribute(key); },
  });
  return { component, grid };
}

// Run the source pack without writing generated assets. Its entry installs the stylesheet
// before registering the hook, in the same order as on a public page.
const sourcePack = buildSync({
  entryPoints: [fileURLToPath(new URL("../src/public/leadgen/dynamic/l2/client/pack-media.ts", import.meta.url))],
  bundle: true, format: "iife", target: "es2019", write: false,
}).outputFiles[0]!.text;

function loadPack(js: string) {
  type Hooks = { decorateComponent(component: PublicSectionComponent, el: MiniNode): void };
  let hooks!: Hooks;
  let sheet!: { id: string; textContent: string };
  runInNewContext(js, {
    document: {
      createElement: () => ({}),
      head: { append(style: typeof sheet) { sheet = style; } },
      getElementById: (id: string) => sheet.id === id ? sheet : null,
    },
    window: { __LG_DYN__: { register(_name: string, value: Hooks) { hooks = value; } } },
    getComputedStyle: () => ({ paddingTop: "12px", paddingLeft: "12px", paddingRight: "12px" }),
  });
  return { sheet, decorate: hooks.decorateComponent };
}

it.each(["small", "medium", "large", "fill_row"] as const)("saves, projects and decorates %s picture tiles", tile_size => {
  const media = { ...layout, tile_size };
  const node = pictureQuestion(media);
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  const { component, grid } = renderQuestion(node);
  expect(component.dyn?.answer_media).toEqual(media);
  expect(grid.getAttribute("data-l2-tile")).toBe(tile_size);
  expect(grid.querySelectorAll("img.lg-card-img")).toHaveLength(2);
  const original = grid.innerHTML;

  grid.removeAttribute("data-l2-tile");
  const pack = loadPack(sourcePack);
  pack.decorate(component, grid);
  pack.decorate(component, grid);
  expect(grid.getAttribute("data-l2-tile")).toBe(tile_size);
  expect(grid.innerHTML).toBe(original);
  expect(pack.sheet.textContent).toBe(mediaCss(true));
  expect(answerMediaPreviewCss([pictureQuestion(layout), { type: "Stack", children: [node] }])).toBe(pack.sheet.textContent);
});

it("can save a tile size on its own without inventing a media placement or icon size", () => {
  const media = { tile_size: "fill_row" };
  const node = pictureQuestion(media);
  expect(group.validate(media, node)).toEqual([]);
  expect(group.project(media, node)).toEqual(media);
  expect(group.serverAttrs!(media, node)).toEqual({ "data-l2-tile": "fill_row" });
  const { component, grid } = renderQuestion(node);
  loadPack(sourcePack).decorate(component, grid);
  expect(grid.getAttribute("data-l2-tile")).toBe("fill_row");
  expect(grid.hasAttribute("data-l2-place")).toBe(false);
  expect(grid.hasAttribute("data-l2-size")).toBe(false);
});

it("rejects other tile sizes and omits their projection, attributes and preview CSS", () => {
  for (const tile_size of ["xl", "Fill the row", "", "constructor", null, 120, false, {}]) {
    const media = { ...layout, tile_size };
    const node = pictureQuestion(media);
    expect(group.validate(media, node)).toEqual([{
      code: "invalid_answer_media", path: "tile_size", message: "Choose Small, Medium, Large or Fill the row for the picture tiles.",
    }]);
    expect(group.project(media, node)).toBeUndefined();
    expect(group.serverAttrs!(media, node)).toEqual({});
    expect(answerMediaPreviewCss([node])).toBe("");
  }
});

it("keeps the exact native-media projection, attributes and installed CSS when tile size is absent", () => {
  const node = pictureQuestion(layout);
  const { component, grid } = renderQuestion(node);
  // A native picture needs no projected items. The legacy reader returns just the saved layout.
  expect(JSON.stringify(group.project(layout, node))).toBe(JSON.stringify(layout));
  const published = loadPack(LG_DYN_PACKS["l2-media"]!.js);
  const plain = renderQuestion(pictureQuestion()).grid;
  published.decorate(component, plain);
  const originalAttrs = Object.fromEntries([...plain.attrs].filter(([name]) => name.startsWith("data-l2-")));
  expect(JSON.stringify(group.serverAttrs!(layout, node))).toBe(JSON.stringify(originalAttrs));
  expect(mediaCss()).toBe(published.sheet.textContent);
  expect(answerMediaPreviewCss([node])).toBe(published.sheet.textContent);

  const pack = loadPack(sourcePack);
  pack.decorate(component, grid);
  expect(grid.hasAttribute("data-l2-tile")).toBe(false);
  expect(pack.sheet.textContent).toBe(published.sheet.textContent);
  expect(pack.sheet.textContent).not.toContain("data-l2-tile");
});

it("sizes a picture added by the hook and keeps the answer's native label and value", () => {
  const items = { Coast: { kind: "picture", media: photo, alt: "Waves on the shore" } };
  const { component, grid } = renderQuestion(pictureQuestion({ ...layout, items, tile_size: "large" }));
  const coast = grid.querySelector('[data-lg-choice="Coast"]')!;
  Object.assign(coast, {
    insertAdjacentHTML(position: string, html: string) {
      expect(position).toBe("beforeend");
      coast.appendChild(parseHtml(html).children[0]!);
    },
  });
  const pack = loadPack(sourcePack);
  pack.decorate(component, grid);
  pack.decorate(component, grid);
  const overrides = coast.querySelectorAll('[data-l2-media="picture"]');
  expect(overrides).toHaveLength(1);
  const [image] = overrides[0]!.children;
  expect(image?.tagName).toBe("IMG");
  expect(image!.getAttribute("width")).toBe(String(TILE_SIZE_PX.large));
  expect(image!.getAttribute("height")).toBe(String(TILE_SIZE_PX.large));
  expect(image!.getAttribute("alt")).toBe(items.Coast.alt);
  expect(coast.querySelector(".lg-card-title")?.textContent).toBe(coast.getAttribute("data-lg-choice"));
});

it("scopes square photos, responsive widths and the theme-coloured label bar to tiled groups", () => {
  const tileCss = mediaCss(true).slice(mediaCss().length);
  const rules = [...tileCss.matchAll(/([^{}]+)\{([^{}]+)\}/g)];
  expect(rules.length).toBeGreaterThan(0);
  for (const [, selector] of rules) expect(selector).toContain("[data-l2-tile");
  for (const [size, px] of Object.entries(TILE_SIZE_PX)) {
    const width = size === "fill_row" ? "100%" : `${px}px`;
    expect(rules.find(([, selector]) => selector!.includes(`[data-l2-tile=${size}]`))?.[2]).toContain(`--lg-l2-tile-width:${width}`);
  }
  const photoRule = rules.find(([, selector, body]) => selector!.includes(".lg-card-img") && body!.includes("aspect-ratio:1"));
  expect(photoRule?.[2]).toContain("max-height:none");
  expect(photoRule?.[2]).toContain("object-fit:cover");
  const bar = rules.find(([, selector, body]) => selector!.includes(".lg-card-title") && body!.includes("background:"));
  expect(bar?.[2]).toContain("background:var(--lg-dyn-role-brand_primary,");
  expect(bar?.[2]).toContain("color:var(--lg-dyn-role-button_primary_text,");
});
