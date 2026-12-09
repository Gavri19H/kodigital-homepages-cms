import { afterEach, expect, it, vi } from "vitest";
import { renderImageBlock } from "../src/public/leadgen/components/presets";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { miniDocument } from "./helpers/mini-dom";

const { imageFitCss, prefetchHooks } = await vi.importActual<{
  imageFitCss: string;
  prefetchHooks: { boot(): void };
}>("../src/public/leadgen/dynamic/l3/client/prefetch");

afterEach(() => vi.unstubAllGlobals());

it("installs a 100% width cap on both the published ImageBlock and its responsive image", () => {
  const markup = renderImageBlock({
    type: "ImageBlock", question_id: "panorama",
    props: { source: "media", logoMediaId: "pictures/panorama.png" },
  }, defaultFunnelDesign);
  const document = miniDocument(`<html><head></head><body>${markup}</body></html>`);
  vi.stubGlobal("document", document);
  prefetchHooks.boot();

  expect(document.head?.querySelector("style#lg-l3-image-fit")?.textContent).toBe(imageFitCss);
  const cappedElements = [...imageFitCss.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, , declarations]) => /(?:^|;)\s*max-width\s*:\s*100%\s*(?:;|$)/.test(declarations!))
    .flatMap(([, selectors]) => document.querySelectorAll(selectors!));
  const block = document.querySelector(".lg-image-block");
  expect(cappedElements).toContain(block);
  expect(cappedElements).toContain(block?.querySelector('img.lg-image-block-img[sizes="100vw"]'));
});
