import { std } from "../../engine";
import type { Binding, ControlId } from "../../types";
import { alignment, picture, imageKey, imageField, imageAlt, imageCorners, mediaPicker, pictureMedia } from "./shared";
import { mechanismRows } from "../pending/mechanisms";

export const entry = "part-picture";

export const bindings: Record<ControlId, Binding> = {
  ...std(picture),
  // ui-section-studio.ts:3758–3767,16776–16790 provides one picker. dynamic/l3/options.ts:185–208 accepts its video settings.
  [picture + "/content/picture"]: mediaPicker("props.logoMediaId", pictureMedia, true),
  [picture + "/content/description-for-screen-readers"]: imageAlt,
  [picture + "/style/fit"]: {
    ...imageKey("K6b-12"),
    valueMap: [{ option: "Fill the box", stored: "cover" }, { option: "Whole picture", stored: "contain" }],
  },
  [picture + "/style/corners"]: {
    ...imageCorners, valueMap: [...imageCorners.valueMap!, { option: "Round", stored: "pill" }],
  },
  // content-schema.ts:565,2363–2370. These are the three border roles accepted on a node.
  [picture + "/style/border"]: imageField("design_overrides.border_color", {
    absentOption: "None", valueMap: [
      { option: "Neutral", stored: "neutral" }, { option: "Brand", stored: "brand" }, { option: "Accent", stored: "accent" },
    ],
  }),
  [picture + "/style/alignment"]: alignment,
  // W2-B: the width preset is design_overrides.size.width (content-schema.ts:589 s/m/l/full), as Before / after stores
  // it; Edge to edge is K6b-13 props.dyn.picture.edge_to_edge (l2/media.ts:234, drawn by l3/client/picture.ts:117).
  // Picking one clears the other. A custom pixel width reads as Custom (kept) until a preset is picked.
  [picture + "/style/width"]: imageField("design_overrides.size.width", {
    valueMap: [
      { option: "Small", stored: "s" }, { option: "Medium", stored: "m" }, { option: "Large", stored: "l" },
      { option: "Full", stored: "full" }, { option: "Edge to edge", stored: true, path: imageKey("K6b-13").path },
    ],
    unavailable: ["Custom (drag the edge)"],
  }),
  [picture + "/animation/picture-motion"]: {
    ...imageKey("K7b-03"), absentOption: "None",
    valueMap: [{ option: "None", stored: "none" }, { option: "Slow zoom", stored: "slow_zoom" }],
  },
};

// Reasons of this entry's pending controls. Binding a control deletes its row here in the same commit.
export const pendingReasons: Record<ControlId, string> = mechanismRows(entry, {
  [picture + "/content/show"]: "NEEDS: one source editor for Site logo (props.source) and Video / Moving picture (props.dyn.media), including the video file.",
  [picture + "/content/create-with-ai/make"]: "NEEDS: L6b-18 picture sets in the shared AI picker. Sets currently require answer rows.",
  [picture + "/content/create-with-ai/pictures-in-the-set"]: "NEEDS: L6b-18 set count in the shared AI picker. Its count comes from answer choices.",
  [picture + "/content/create-with-ai/shape"]: "NEEDS: L6b-18 shape selection in the shared AI picker. Its square size is read-only.",
  [picture + "/content/crop"]: "NEEDS: L1-G4-2 / K6b-08 crop and focus editor in the shared picker.",
  [picture + "/content/picture-changes-with-an-answer"]: "NEEDS: L6b-20 / K6b-09 in the ImageBlock picture validator.",
  [picture + "/content/picture-for-each-answer"]: "NEEDS: L6b-20 / K6b-10 and L4-03b for picked answer and media rows.",
  [picture + "/content/video-and-moving-picture/sound-off-plays-by-itself"]: "NEEDS: a stored sound and autoplay choice. Videos always play muted.",
  [picture + "/style/height"]: "NEEDS: the pixel measurement for Custom (drag the edge).",
  [picture + "/style/shadow"]: "NEEDS: L6b-20 / K6b-11 in the ImageBlock picture validator.",
  [picture + "/action/on-tap"]: "NEEDS: a button_action target editor for ImageBlock. Open a link requires links.other and Open a pop-up requires popup.",
}, "INLINE");
