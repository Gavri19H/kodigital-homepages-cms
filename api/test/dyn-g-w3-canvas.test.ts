// W3 item 1: the Studio canvas FIRST paint (server-rendered studioCanvasDocument,
// no script in the srcdoc) must already place answer media and show pictures
// from plain /media/, the same as every later canvas re-render.
import { describe, expect, it } from "vitest";
import { studioCanvasDocument, studioCanvasFrameSrcdoc } from "../src/admin/leadgen/ui-section-studio";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { mediaCss } from "../src/public/leadgen/dynamic/l2/shared/media-markup";
import { L2_KEYS } from "../src/public/leadgen/dynamic/l2/shared/types";

const photo = "2026/12/08/trail.png";

function iconCards(media?: Record<string, unknown>) {
  return {
    type: "IconCardAnswerGrid", question_id: "q_icons", question_key: "icons", internal_field: "icons",
    answer_type: "enum", props: { label: "Do you walk?", ...(media && { dyn: { [L2_KEYS.media]: media } }) },
    choices: ["Walking", "Hiking"].map((label, i) => ({ label, value: label, analytics_id: `icon_${i}`, icon: "shield" })),
  };
}

function imageCards(media?: Record<string, unknown>) {
  return {
    type: "ImageCardAnswerGrid", question_id: "q_images", question_key: "images", internal_field: "images",
    answer_type: "enum", props: { label: "Pick a reward", ...(media && { dyn: { [L2_KEYS.media]: media } }) },
    choices: ["Walking", "Hiking"].map((label, i) => ({
      label, value: label, analytics_id: `img_${i}`, imageMediaId: photo, image_alt: `${label} trail`,
    })),
  };
}

const design = getFunnelDesign("default");

describe("W3 item 1: Studio canvas first paint", () => {
  it("carries the answer-media rules when a part places its media", () => {
    const doc = studioCanvasDocument({ components: [iconCards({ place: "left", size: "m" })] } as never, design);
    expect(doc).toContain(mediaCss());
    expect(doc).toContain('data-l2-place="left"');
    const srcdoc = studioCanvasFrameSrcdoc({ components: [iconCards({ place: "left", size: "m" })] } as never, design);
    expect(srcdoc).toContain(mediaCss());
  });

  it("adds no answer-media rules when no part places its media", () => {
    const doc = studioCanvasDocument({ components: [iconCards()] } as never, design);
    expect(doc).not.toContain(mediaCss());
    expect(doc).not.toContain("data-l2-place");
  });

  it("shows answer-card pictures from plain /media/ while the visitor render keeps resized addresses", () => {
    const doc = studioCanvasDocument({ components: [imageCards()] } as never, design);
    expect(doc).toContain(`src="/media/${photo}"`);
    expect(doc).not.toContain("/cdn-cgi/");
    expect(renderComponent(imageCards() as never, design)).toContain("/cdn-cgi/image/");
  });
});
