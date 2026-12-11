// W2-I 4: a Picture swapped for a video (dynamic/l3/client/media.ts) copied only the picture's class, so the
// picture's own Corners (inline border-radius on the img, drawn on themed funnels) were lost on the video.
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderImageBlock } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

describe("W2-I 4: a video that replaces a picture keeps the picture's corners", () => {
  beforeAll(ensureDynamicRegistered);
  afterEach(() => vi.unstubAllGlobals());

  it("copies the picture's inline corner radius onto the video", async () => {
    const { mediaHooks } = await vi.importActual<{
      mediaHooks: { decorateComponent(comp: object, el: MiniNode): void };
    }>("../src/public/leadgen/dynamic/l3/client/media");
    const node = {
      type: "ImageBlock" as const, question_id: "clip", design_overrides: { corners: "rounded" },
      props: { source: "media", logoMediaId: "2026/12/07/poster.gif", alt: "", dyn: { media: { kind: "video", video: "2026/12/07/a.webm" } } },
    } as unknown as LeadgenComponentNode;
    const document = miniDocument(`<html><head></head><body><section>${renderImageBlock(node, defaultFunnelDesign)}</section></body></html>`);
    vi.stubGlobal("document", { ...document, createElement: (tag: string) => {
      const el = document.createElement(tag);
      return tag === "video" ? Object.assign(el, { play: vi.fn(async () => {}), pause: vi.fn() }) : el;
    } });
    const block = document.querySelector(".lg-image-block")!;
    const img = block.querySelector("img")!;
    // The themed funnel's Picture corners ride the img's inline style (W2-A, presets.ts renderImageBlockMedia).
    img.style.borderRadius = "16px";
    mediaHooks.decorateComponent(toPublicComponent(node), block);
    const video = block.querySelector("video")!;
    expect(video.style.borderRadius).toBe("16px");
  });
});
