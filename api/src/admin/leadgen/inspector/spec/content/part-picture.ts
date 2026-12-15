import { contentField, pixels } from "./fields";
import { std } from "../../engine";
import type { Binding, ControlId, WidgetBinding } from "../../types";
import { alignment, picture, columnSettings, imageKey, imageField, imageAlt, imageCorners, mediaPicker, pictureMedia } from "./shared";
import { mechanismRows } from "../pending/mechanisms";
import { pictureWidthBinding } from "../std/M05";
import { HEIGHT_OWNS, HEIGHT_WIDGET } from "../std/M04";
import { PICTURE_PX_MAX } from "../../../../../public/leadgen/dynamic/r6-p05/picture-size";

export const entry = "part-picture";

function pictureControl(mode: string, id: string, owns: string[]): WidgetBinding {
  return { kind: "widget", widget: "r6-p05-2", owner: "part", forTypes: ["ImageBlock"],
    config: { mode }, covers: [picture + "/" + id], owns };
}

export const bindings: Record<ControlId, Binding> = {
  ...columnSettings(entry),
  ...std(picture),
  [picture + "/style/corner-radius"]: contentField("01", pixels(0, 200)),
  [picture + "/content/show"]: pictureControl("show", "content/show", ["props.source", "props.dyn.media"]),
  // The picture's own Height reuses M04's Height widget (Auto / Small / Medium / Large / Custom (drag the edge): the
  // canvas bottom-edge handle), stored at design_overrides.size.height like Style › More placement › Height. The
  // ImageBlock renderer draws it on the picture (presets.ts case "ImageBlock" → dynamic/r6-p05/picture-display.ts).
  // Brief step 29 (C-15): Style › Height and Style › More placement › Height are the same field; one control draws it
  // (this row), covering the More placement row (std's own M04 binding for that row is removed below).
  [picture + "/style/height"]: {
    kind: "widget", widget: HEIGHT_WIDGET, covers: [picture + "/style/height", picture + "/style/more-placement/height"],
    owns: [...HEIGHT_OWNS],
    // X1 (review M2): the More placement row is this same field, so it is not drawn a second time (render.ts sameField).
    config: { sameField: [picture + "/style/more-placement/height"] },
  },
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
  // An unsized image uses its natural position. Centre must survive a save as an explicit alignment.
  [picture + "/style/alignment"]: { ...alignment, absentOption: "Auto" },
  // W2-B: the width preset is design_overrides.size.width (content-schema.ts:589 s/m/l/full); Edge to edge is K6b-13
  // props.dyn.picture.edge_to_edge (l2/media.ts:234, drawn by l3/client/picture.ts:117). Picking one clears the other.
  // R6 M05: the width widget (widgets/r6/m05.ts) also stores Custom (drag the edge) as the measured custom_px.
  [picture + "/style/width"]: pictureWidthBinding(),
  // The corresponding size widget owns the value for both the chips and number.
  [picture + "/style/exact-width"]: pictureControl("width", "style/exact-width", []),
  [picture + "/style/exact-height"]: pictureControl("height", "style/exact-height", []),
  [picture + "/style/allow-picture-past-padding"]: {
    ...imageKey("KR7-Y2-05"), forTypes: ["ImageBlock"], presence: { on: true }, pruneEmpty: true,
  },
  [picture + "/style/height-on-desktop"]: imageField("props.dyn.picture.desktop_height_px", {
    key: "KR7-Y2-01", forTypes: ["ImageBlock"], absentOption: "", number: { min: 1, max: PICTURE_PX_MAX, step: 1 }, pruneEmpty: true,
  }),
  [picture + "/animation/picture-motion"]: {
    ...imageKey("K7b-03"), absentOption: "None",
    valueMap: [{ option: "None", stored: "none" }, { option: "Slow zoom", stored: "slow_zoom" }],
  },
};

delete bindings[picture + "/style/more-placement/height"];

// Reasons of this entry's pending controls. Binding a control deletes its row here in the same commit.
export const pendingReasons: Record<ControlId, string> = mechanismRows(entry, {
}, "INLINE");
