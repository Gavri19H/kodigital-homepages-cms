import { std } from "../../engine";
import type { Binding, ControlId, WidgetBinding } from "../../types";
import { alignment, picture, imageKey, imageField, imageAlt, imageCorners, mediaPicker, pictureMedia } from "./shared";
import { mechanismRows } from "../pending/mechanisms";

export const entry = "part-picture";

function pictureControl(mode: string, id: string, owns: string[]): WidgetBinding {
  return { kind: "widget", widget: "r6-p05-2", owner: "part", forTypes: ["ImageBlock"],
    config: { mode }, covers: [picture + "/" + id], owns };
}

export const bindings: Record<ControlId, Binding> = {
  ...std(picture),
  [picture + "/content/create-with-ai/make"]: pictureControl("make", "content/create-with-ai/make", ["props.dyn.picture_ai.make"]),
  [picture + "/content/create-with-ai/pictures-in-the-set"]: {
    ...imageKey("KR6-P05-07"), absentOption: "4", number: { min: 1, max: 8, step: 1 },
  },
  [picture + "/content/create-with-ai/shape"]: {
    ...imageKey("KR6-P05-08"), absentOption: "16:9", valueMap: [
      { option: "Square", stored: "square" }, { option: "4:3", stored: "4_3" },
      { option: "16:9", stored: "16_9" }, { option: "Tall 3:4", stored: "tall_3_4" },
    ],
  },
  [picture + "/content/crop"]: pictureControl("crop", "content/crop", [imageKey("K6b-08").path]),
  [picture + "/content/picture-changes-with-an-answer"]: pictureControl("changes", "content/picture-changes-with-an-answer", [
    imageKey("K6b-09").path, imageKey("K6b-10").path,
  ]),
  [picture + "/content/picture-for-each-answer"]: pictureControl("rows", "content/picture-for-each-answer", [imageKey("K6b-10").path]),
  [picture + "/content/video-and-moving-picture/sound-off-plays-by-itself"]: pictureControl("sound", "content/video-and-moving-picture/sound-off-plays-by-itself", ["props.dyn.picture_playback"]),
  [picture + "/style/shadow"]: {
    ...imageKey("K6b-11"), forTypes: ["ImageBlock"], absentOption: "None", valueMap: [{ option: "Soft", stored: "soft" }],
  },
  [picture + "/action/on-tap"]: pictureControl("tap", "action/on-tap", ["props.dyn.button_action"]),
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
  [picture + "/content/show"]: "NEEDS: pass the resolved site's logo to the ImageBlock renderer and render video in script-free previews.",
  [picture + "/style/height"]: "NEEDS: the ImageBlock renderer must consume design_overrides.size.height for both the site logo and media.",
}, "INLINE");
