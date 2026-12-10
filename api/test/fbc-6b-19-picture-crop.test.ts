import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderComponent, renderImageBlock } from "../src/public/leadgen/components/presets";
import { toPublicComponent, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import * as l2 from "../src/public/leadgen/dynamic/l2";
import { answerMediaPreviewCss, groups } from "../src/public/leadgen/dynamic/l2/media";
import { mediaCss } from "../src/public/leadgen/dynamic/l2/shared/media-markup";
import { packsFor, registerDynamicLanes, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const design = getFunnelDesign();
const media = "pictures/coast.png";
const focus = { x: 0.2, y: 0.3 };
const rectangle = { x: 0.1, y: 0, w: 0.8, h: 0.6 };
const settings = { crop: { ...rectangle, focus }, edge_to_edge: true };
const group = () => {
  const picture = groups.find(entry => entry.key === "picture");
  expect(picture, "the Picture option group").toBeDefined();
  return picture!;
};
function photo(picture?: unknown) {
  return {
    type: "ImageBlock" as const, question_id: "coast",
    props: { source: "media", logoMediaId: media, alt: "Coast", ...(picture !== undefined && { dyn: { picture } }) },
  };
}
function config(node: ReturnType<typeof photo>) {
  return { sections: [{ components: [toPublicComponent(node)] }] } as LeadgenPublicConfig;
}
// Use the real browser hooks with the rendered Picture and a controllable image load.
async function page(node: ReturnType<typeof photo>) {
  const doc = miniDocument(`<html><head></head><body>${renderComponent(node, design)}</body></html>`);
  vi.stubGlobal("document", doc);
  const box = doc.querySelector(".lg-image-block")!;
  const image = box.querySelector("img")!;
  const { pictureHooks } = await vi.importActual<{
    pictureHooks: { decorateComponent(component: object, host: MiniNode): void };
  }>("../src/public/leadgen/dynamic/l3/client/picture");
  Object.assign(box.style, {
    getPropertyValue: (key: string) => box.style[key] ?? "",
    setProperty(key: string, value: string) { box.style[key] = value; },
  });
  return { box, image, doc, decorate: () => pictureHooks.decorateComponent(toPublicComponent(node), box) };
}

beforeAll(() => registerDynamicLanes([l2]));
afterEach(() => vi.unstubAllGlobals());

it("registers the two Picture settings on ImageBlock and selects the existing picture pack", () => {
  expect(group()).toMatchObject({ lane: "l2", key: "picture", forTypes: ["ImageBlock"], packs: ["l3-picture"] });
  const node = photo(settings);
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  expect(group().validate(settings, node)).toEqual([]);
  expect(group().project(settings, node)).toEqual(settings);
  expect(toPublicComponent(node).dyn).toEqual({ picture: settings });
  expect(packsFor(config(node)).first).toContain("l3-picture");
  expect(usesDynamic(config(node))).toBe(true);
});

it("preserves the plain renderer, projection, preview and DOM when the group is absent", async () => {
  const node = photo();
  expect(group().validate(undefined, node)).toEqual([]);
  expect(group().project(undefined, node)).toBeUndefined();
  expect(group().serverAttrs!(undefined, node)).toEqual({});
  expect(toPublicComponent(node)).toEqual(node);
  expect(renderComponent(node, design)).toBe(renderImageBlock(node, design));
  expect(answerMediaPreviewCss([node])).toBe("");
  const choices = { type: "IconCardAnswerGrid", choices: [{ value: "a", icon: "star" }],
    props: { dyn: { answer_media: { place: "left", size: "m" } } } };
  expect(answerMediaPreviewCss([choices, node])).toBe(mediaCss());
  expect(usesDynamic(config(node))).toBe(false);
  expect(packsFor(config(node)).first).not.toContain("l3-picture");
  const ui = await page(node);
  const html = ui.doc.root.innerHTML;
  ui.decorate();
  expect(ui.doc.root.innerHTML).toBe(html);
  expect(ui.image.style).toEqual({});
  expect(ui.image.listeners.size).toBe(0);
});

it("accepts independent settings and keeps every unpicked field out of the public config", () => {
  for (const picture of [{ crop: rectangle }, { crop: { focus } }, { edge_to_edge: true }]) {
    const node = photo(picture);
    expect(group().validate(picture, node)).toEqual([]);
    expect(group().project(picture, node)).toEqual(picture);
  }
  const empty = photo({});
  expect(group().project({}, empty)).toBeUndefined();
  expect(group().serverAttrs!({}, empty)).toEqual({});
  expect(answerMediaPreviewCss([empty])).toBe("");
});

it("rejects incomplete or out-of-bounds rectangles, invalid points and a non-true edge setting", () => {
  for (const picture of [
    { crop: { w: 0.5 } }, { crop: { ...rectangle, w: 0 } }, { crop: { ...rectangle, h: -0.1 } },
    { crop: { ...rectangle, x: 0.7 } }, { crop: { ...rectangle, y: 0.9 } },
    { crop: { ...rectangle, h: Infinity } }, { crop: { ...rectangle, x: "0" } },
    { crop: { focus: { x: 0.5 } } }, { crop: { focus: { x: NaN, y: 1 } } },
    { crop: { focus: { x: 0, y: 1.1 } } }, { crop: [] }, { crop: {} }, { edge_to_edge: false }, { edge_to_edge: "true" },
  ]) {
    const node = photo(picture);
    expect(group().validate(picture, node).length).toBeGreaterThan(0);
    expect(group().project(picture, node)).toBeUndefined();
    expect(group().serverAttrs!(picture, node)).toEqual({});
    expect(answerMediaPreviewCss([node])).toBe("");
  }
  const bounds = { crop: { x: 0, y: 0, w: 1, h: 1, focus: { x: 0, y: 1 } } };
  expect(group().validate(bounds, photo(bounds))).toEqual([]);
});

it("reports unknown fields at their saved paths, including inside crop and focus", () => {
  const picture = { tint: "red", crop: { ...rectangle, label: "here", focus: { ...focus, zoom: 2 } } };
  const issues = group().validate(picture, photo(picture));
  expect(issues.map(issue => issue.path).sort()).toEqual(["crop.focus.zoom", "crop.label", "tint"]);
  for (const issue of issues) expect(issue.message).toMatch(/field|setting/i);
});

it("renders the crop and focus through the script-free preview while keeping all three served sizes", () => {
  const node = photo(settings);
  const sized = { ...node, logoDimensions: { [`/media/${media}`]: { width: 1200, height: 900 } } };
  const attrs = group().serverAttrs!(settings, sized);
  expect(attrs).toMatchObject({ "data-lg-picture-crop": "", "data-lg-picture-focus": "", "data-lg-picture-edge": "" });
  expect(attrs.style).toContain("--lg-picture-ratio:960 / 540");
  expect(attrs.style).toContain("--lg-picture-focus:20% 30%");
  expect(attrs.style).not.toMatch(/[{}<]|url\(/i);
  const ui = miniDocument(renderComponent(sized, design));
  const box = ui.querySelector(".lg-image-block")!;
  for (const [key, value] of Object.entries(attrs)) expect(box.getAttribute(key)).toBe(value);
  const plain = miniDocument(renderImageBlock(node, design)).querySelector("img")!;
  expect(box.querySelector("img")!.attrs).toEqual(plain.attrs);
  expect(plain.getAttribute("srcset")).toMatch(/640w, .*960w, .*1280w$/);
  const logo = { ...sized, props: { source: "auto_logo", logoUrl: media, dyn: { picture: settings } } };
  expect(miniDocument(renderComponent(logo, design)).querySelector(".lg-image-block-logo")!.getAttribute("style"))
    .toBe(attrs.style);
  const draftAttrs = group().serverAttrs!(settings, node);
  expect(draftAttrs.style).toContain("--lg-picture-rows:minmax(0,");
  expect(draftAttrs.style).not.toContain("--lg-picture-ratio");
  const css = answerMediaPreviewCss([{ type: "Stack", children: [sized] }]);
  expect(css).toContain("aspect-ratio:var(--lg-picture-ratio");
  expect(css).toContain("object-fit:cover");
  expect(css).toContain("object-position:var(--lg-picture-focus)");
  expect(css).not.toMatch(/100vw|url\(/);
  expect(answerMediaPreviewCss([{ ...sized, type: "TextBlock" }])).toBe("");
});

it.each(["loaded", "lazy"])("uses the %s image dimensions to shape the visitor box from its real public config", async state => {
  const ui = await page(photo(settings));
  if (state === "loaded") Object.assign(ui.image, { naturalWidth: 1200, naturalHeight: 900, complete: true });
  ui.decorate();
  ui.decorate();
  if (state === "lazy") {
    Object.assign(ui.image, { naturalWidth: 1200, naturalHeight: 900, complete: true });
    ui.image.fire("load");
  }
  expect(ui.box.style["--lg-picture-ratio"]).toBe("960 / 540");
  expect(ui.box.style["--lg-picture-focus"]).toBe("20% 30%");
  expect(ui.box.getAttribute("data-lg-picture-crop")).toBe("");
  expect(ui.doc.querySelectorAll("#lg-picture-crop")).toHaveLength(1);
  expect(ui.box.listeners.get("load")).toHaveLength(1);
  expect(ui.doc.head!.textContent).toContain("object-fit:cover");
  expect(ui.doc.head!.textContent).toContain("object-position:var(--lg-picture-focus)");
  expect(ui.image.getAttribute("srcset")).toMatch(/640w, .*960w, .*1280w$/);
});

it("applies focus alone and edge alone without adding a crop", async () => {
  for (const picture of [{ crop: { focus } }, { edge_to_edge: true }]) {
    const node = photo(picture);
    const attrs = group().serverAttrs!(picture, node);
    expect(attrs).toEqual(picture.crop
      ? { "data-lg-picture-focus": "", style: "--lg-picture-focus:20% 30%" }
      : { "data-lg-picture-edge": "" });
    const ui = await page(node);
    ui.decorate();
    expect(ui.box.hasAttribute("data-lg-picture-crop")).toBe(false);
    expect(ui.image.listeners.size).toBe(0);
    expect(ui.box.listeners.size).toBe(0);
    const css = answerMediaPreviewCss([node]);
    expect(css).toContain(picture.crop ? "object-position:var(--lg-picture-focus)" : "width:100%");
  }
});
