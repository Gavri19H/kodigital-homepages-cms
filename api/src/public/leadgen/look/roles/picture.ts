// Look role "picture" (draw-api v1 §5, S5-4). Owner: "the sections are, in the CMS logic, a designless card, and the
// theme define the design language" — a picture is a designless element; the theme draws it, nothing here is a default.
// Picture part (components/presets.ts renderImageBlockMedia / renderImageBlockAutoLogo): the box `.lg-image-block`
// (also the "Image" / "Site logo" placeholder) carries today's Style › Shadow (dynamic/l2/media.ts picture shadow) and
// the Corner radius frame (dynamic/l3/options.ts picture_radius_px serverAttrs); the picture `.lg-image-block-img` (an
// img, or the video dynamic/l3/client/media.ts and r6-p05 draw with the same class) carries Corners, Fit and the radius.
// Before/after (dynamic/l3/client/compare.ts decorateComponent): the same box, the compare box `[data-lg-compare]` it
// wraps around both pictures (theme Shapes rounds it, designs/theme-dyn.ts partShapeCss), and both pictures (the right
// one copies the left's class, in a slider and side by side). Story: the slide's picture (dynamic/story/render.ts),
// not the logo shown on a photo slide. No states: a picture is never picked or hovered.
// CR-S5-3: none of the built-in `#lg-funnel-root …!important` rules targets the part elements above.
// An auto-logo ImageBlock and the frame can each wrap their own logo in a <picture> (presets.ts siteLogoImage).
import type { RoleDef } from "../roles";

export const role: RoleDef = {
  id: "picture", label: "Picture", owner: "S5",
  elements: [
    { part: "part-picture", selector: ".lg-image-block" },
    { part: "part-picture", selector: ".lg-image-block-img", inner: true },
    { part: "part-picture", selector: ".lg-image-block-logo img.lg-logo-img", inner: true },
    { part: "part-beforeafter", selector: ".lg-image-block" },
    { part: "part-beforeafter", selector: "[data-lg-compare]", inner: true },
    { part: "part-beforeafter", selector: ".lg-image-block-img", inner: true },
    { part: "part-story", selector: "[data-lg-story-slide] > img:not([data-lg-story-logo])" },
    // Only a text whose own size was typed since it is drawn (story/model.ts text_size_drawn).
    { part: "part-story", selector: '[data-lg-story-text="own"]', inner: true, only: ["text.size"] },
    { part: "frame", selector: ".lg-frame-header img.lg-logo-img" },
  ],
};
