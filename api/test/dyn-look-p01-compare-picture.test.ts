import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderImageBlock } from "../src/public/leadgen/components/presets";
import { toPublicComponent, type PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

beforeAll(ensureDynamicRegistered);
afterEach(() => vi.unstubAllGlobals());

const left = "2026/01/02/before.jpg";
function picture(right?: string) {
  return {
    type: "ImageBlock" as const, question_id: "pictures",
    props: { source: "media", logoMediaId: left, alt: "Before", dyn: { compare: right ? { right } : {} } },
  };
}

it.each(["jpg", "jpeg", "png", "webp", "svg", "gif", "avif", "JPG"])("Compare saves a .%s picture key", extension => {
  const right = "2026/01/02/after." + extension;
  const node = picture(right);
  expect(validateSectionContent({ components: [node] })).toMatchObject({ ok: true, errors: [] });
  expect(toPublicComponent(node)).toMatchObject({ dyn: { compare: { right } } });
});

it.each(["after.jfif", "after"])("Compare keeps a picture uploaded as %s", file => {
  const right = "2026/01/02/" + file;
  const node = picture(right);
  expect(validateSectionContent({ components: [node] })).toMatchObject({ ok: true, errors: [] });
  expect(toPublicComponent(node)).toMatchObject({ dyn: { compare: { right } } });
});

it.each(["clip.mp4", "clip.webm", "clip.MOV", "font.woff2", "../photo.png", undefined])(
  "Compare refuses %s at the right picture", file => {
    const result = validateSectionContent({ components: [picture(file && "2026/01/02/" + file)] });
    expect(result.ok).toBe(false);
    expect(result.errors).toContainEqual(expect.objectContaining({
      path: "components[0].props.dyn.compare.right", message: "Choose the right picture for Compare.",
    }));
  },
);

it("an old video stays stored and visitors see the left picture alone", async () => {
  const node = picture("2026/01/02/old.mp4");
  const stored = structuredClone(node);
  const document = miniDocument("<html><head></head><body>" + renderImageBlock(node, defaultFunnelDesign) + "</body></html>");
  const host = document.querySelector(".lg-image-block")!;
  vi.stubGlobal("document", document);
  vi.stubGlobal("window", { __LG_DYN__: {} });
  const { compareHooks } = await vi.importActual<{
    compareHooks: { decorateComponent(component: PublicSectionComponent, host: MiniNode): void };
  }>("../src/public/leadgen/dynamic/l3/client/compare");
  compareHooks.decorateComponent(toPublicComponent(node), host);
  expect(host.querySelectorAll("img").map(image => image.getAttribute("src"))).toEqual([expect.stringContaining("/media/" + left)]);
  expect(host.querySelector('[role="slider"]')).toBeNull();
  expect(node).toEqual(stored);
});
