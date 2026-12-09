import { isPendingMediaRef, mediaUrl } from "../../../view-models/media-url";
import { LEADGEN_ICONS, leadgenIconSvg } from "../../components/icons.generated";
import { L3_IMAGE_TYPES } from "../l3/options";
import type { DynIssue, DynOptionGroupDef } from "../registry";
import { choiceLookCss, usesChoiceLook } from "./choice-look";
import {
  MEDIA_SIZE_PX, TILE_SIZE_PX, mediaCss, type PublicAnswerMedia, type PublicMediaItem, type TileSize,
} from "./shared/media-markup";
import { L2_CHOICE_TYPES, L2_KEYS, type AnswerMedia } from "./shared/types";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasText(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

function isSize(value: unknown): value is AnswerMedia["size"] {
  return typeof value === "string" && Object.hasOwn(MEDIA_SIZE_PX, value);
}

function isTileSize(value: unknown): value is TileSize {
  return typeof value === "string" && Object.hasOwn(TILE_SIZE_PX, value);
}

function issue(issues: DynIssue[], path: string, message: string): undefined {
  issues.push({ path, code: "invalid_answer_media", message });
  return undefined;
}

function readItem(
  raw: unknown, size: AnswerMedia["size"], path: string, label: string, issues: DynIssue[],
): PublicMediaItem | undefined {
  const invalid = (field: string, message: string) =>
    issue(issues, field ? `${path}.${field}` : path, `For “${label}”, ${message}`);
  if (!isRecord(raw)) return invalid("", "choose an emoji, an icon or a picture.");
  const { kind, emoji, icon, media, alt } = raw;
  const filled = [emoji, icon, media].filter(field => typeof field === "string" ? hasText(field) : field !== undefined);
  if (filled.length !== 1) return invalid("", "choose exactly one emoji, icon or picture.");
  if (alt !== undefined && (typeof alt !== "string" || [...alt].length > 200)) {
    return invalid("alt", "use up to 200 characters for the picture description.");
  }
  switch (kind) {
    case "emoji":
      if (!hasText(emoji) || [...emoji].length > 16) return invalid("emoji", "enter an emoji of up to 16 characters.");
      return { kind, emoji };
    case "icon": {
      if (typeof icon !== "string" || !Object.hasOwn(LEADGEN_ICONS, icon)) return invalid("icon", "choose an icon from the library.");
      const svg = leadgenIconSvg(icon, MEDIA_SIZE_PX[size]);
      return svg ? { kind, svg } : undefined;
    }
    case "picture": {
      if (!hasText(media)) return invalid("media", "choose a picture from the media library.");
      if (!hasText(alt)) return invalid("alt", "describe the picture for visitors who use a screen reader.");
      const src = isPendingMediaRef(media) ? null : mediaUrl(media);
      return src === null ? undefined : { kind, src, alt };
    }
    default:
      return invalid("kind", "choose an emoji, an icon or a picture.");
  }
}

function hasNativeMedia(type: unknown, choice: Record<string, unknown>): boolean {
  if (type === "ImageCardAnswerGrid" && hasText(choice.imageMediaId)) {
    return !isPendingMediaRef(choice.imageMediaId);
  }
  // renderCardGrid passes the first nonempty emoji or the icon to its single glyph slot.
  const glyph = typeof choice.emoji === "string" && choice.emoji !== "" ? choice.emoji : choice.icon;
  return hasText(glyph) && glyph !== "none";
}

function readMedia(raw: unknown, node: Record<string, unknown>, issues: DynIssue[]): PublicAnswerMedia | undefined {
  if (!isRecord(raw)) return issue(issues, "", "Choose how to display answer media.");
  const yesNo = node.type === "TwoButtonYesNo";
  const props = yesNo && isRecord(node.props) ? node.props : undefined;
  const { place, size = yesNo ? "s" : undefined, bleed, items, tile_size } = raw;
  if (yesNo) {
    if (isRecord(props?.dyn) && Object.hasOwn(props.dyn, L2_KEYS.tickBox)) {
      return issue(issues, "", "A tick box has no answer buttons to show media on.");
    }
    if (place !== "left" && place !== "right") return issue(issues, "place", "Choose left or right for Yes / No answer media.");
    if (tile_size !== undefined) return issue(issues, "tile_size", "Picture tiles are for Choice answers.");
  }
  if (tile_size !== undefined && !isTileSize(tile_size)) {
    return issue(issues, "tile_size", "Choose Small, Medium, Large or Fill the row for the picture tiles.");
  }
  // Tile size can be the first setting saved on a native picture grid.
  if ((place !== undefined || tile_size === undefined)
    && place !== "left" && place !== "right" && place !== "top" && place !== "background") {
    return issue(issues, "place", "Choose left, right, top or background for the answer media.");
  }
  if ((size !== undefined || tile_size === undefined) && !isSize(size)) {
    return issue(issues, "size", "Choose a small, medium, large or extra-large media size.");
  }
  if (bleed !== undefined && bleed !== true) return issue(issues, "bleed", "Turn picture bleed on or clear the setting.");
  if (items !== undefined && !isRecord(items)) return issue(issues, "items", "Choose media for each answer separately.");
  const entries = Object.entries(items ?? {});
  const grid = node.type === "IconCardAnswerGrid" || node.type === "ImageCardAnswerGrid";
  if (!yesNo && !grid && !entries.length) return issue(issues, "items", "Choose media for at least one answer.");
  if (entries.length > 50) return issue(issues, "items", "Choose media for up to 50 answers.");

  // renderTwoButtonYesNo uses the fixed boolean pair, even when its labels are renamed.
  const choices = yesNo ? [
    { value: true, label: hasText(props?.yesLabel) ? props.yesLabel : "Yes" },
    { value: false, label: hasText(props?.noLabel) ? props.noLabel : "No" },
  ] : Array.isArray(node.choices) ? node.choices.filter(isRecord) : [];
  const labels = new Map<string, string>();
  for (const { value, label } of choices) {
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      labels.set(String(value), hasText(label) ? label : String(value));
    }
  }
  const projected: Record<string, PublicMediaItem> = Object.create(null);
  for (const [key, item] of entries) {
    const label = labels.get(key);
    const path = `items.${key}`;
    if (label === undefined) {
      issue(issues, path, `No answer has the saved value “${key}”. Choose an answer from this question.`);
      continue;
    }
    const result = readItem(item, size ?? "m", path, label, issues);
    if (result) projected[key] = result;
  }
  const layout = {
    ...(place && { place }),
    ...(size && { size }),
    ...(bleed === true && { bleed }),
    ...(tile_size && { tile_size }),
  } satisfies PublicAnswerMedia;
  if (Object.keys(projected).length) return { ...layout, items: projected };
  if (grid && choices.some(choice => hasNativeMedia(node.type, choice))) return layout;
  return undefined;
}

type Point = { x: number; y: number };
type Crop = { x?: number; y?: number; w?: number; h?: number; focus?: Point };
type Picture = { crop?: Crop; edge_to_edge?: true };

function fraction(n: unknown): n is number {
  return typeof n === "number" && n >= 0 && n <= 1;
}

function pictureKeys(value: Record<string, unknown>, keys: readonly string[], prefix: string, issues: DynIssue[]): void {
  for (const key of Object.keys(value)) {
    if (!keys.includes(key)) issues.push({ path: prefix + key, code: "invalid_picture", message: `Remove the unknown picture setting “${key}”.` });
  }
}

function readCrop(value: unknown, issues: DynIssue[]): Crop | undefined {
  if (!isRecord(value) || !Object.keys(value).length) {
    issues.push({ path: "crop", code: "invalid_picture", message: "Choose a crop rectangle or a focus point." });
    return undefined;
  }
  pictureKeys(value, ["x", "y", "w", "h", "focus"], "crop.", issues);
  const { x, y, w, h, focus } = value;
  const crop: Crop = {};
  if ([x, y, w, h].some(n => n !== undefined)) {
    if (fraction(x) && fraction(y) && fraction(w) && fraction(h) && w > 0 && h > 0 && x + w <= 1 && y + h <= 1) {
      Object.assign(crop, { x, y, w, h });
    } else {
      issues.push({ path: "crop", code: "invalid_picture", message: "Choose a rectangle with width and height inside the picture." });
    }
  }
  if (focus !== undefined) {
    if (isRecord(focus)) pictureKeys(focus, ["x", "y"], "crop.focus.", issues);
    if (isRecord(focus) && fraction(focus.x) && fraction(focus.y)) crop.focus = { x: focus.x, y: focus.y };
    else issues.push({ path: "crop.focus", code: "invalid_picture", message: "Choose a focus point inside the picture." });
  }
  return Object.keys(crop).length ? crop : undefined;
}

function readPicture(value: unknown, issues: DynIssue[]): Picture | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) {
    issues.push({ path: "", code: "invalid_picture", message: "Choose picture settings or clear them." });
    return undefined;
  }
  pictureKeys(value, ["crop", "edge_to_edge"], "", issues);
  const picture: Picture = {};
  if (value.crop !== undefined) {
    const crop = readCrop(value.crop, issues);
    if (crop) picture.crop = crop;
  }
  if (value.edge_to_edge === true) picture.edge_to_edge = true;
  else if (value.edge_to_edge !== undefined) {
    issues.push({ path: "edge_to_edge", code: "invalid_picture", message: "Turn edge-to-edge width on or clear the setting." });
  }
  return Object.keys(picture).length ? picture : undefined;
}

function pictureAttrs(value: unknown, node: Record<string, unknown>): Record<string, string> {
  const picture = readPicture(value, []);
  if (!picture) return {};
  const attrs: Record<string, string> = {};
  const vars: string[] = [];
  const crop = picture.crop;
  if (crop?.w && crop.h) {
    attrs["data-lg-picture-crop"] = "";
    // Shell media metadata is indexed by the resolved URL (presets.ts, logoWidth).
    const props = isRecord(node.props) ? node.props : {};
    const ref = props.source === "auto_logo" ? props.logoUrl : props.logoMediaId;
    const url = typeof ref === "string" ? mediaUrl(ref) : null;
    const size = url && isRecord(node.logoDimensions) ? node.logoDimensions[url] : undefined;
    if (isRecord(size) && typeof size.width === "number" && Number.isFinite(size.width) && size.width > 0 &&
        typeof size.height === "number" && Number.isFinite(size.height) && size.height > 0) {
      vars.push(`--lg-picture-ratio:${size.width * crop.w} / ${size.height * crop.h}`);
    } else {
      // The first grid row measures the image at column width. A fractional
      // track keeps h/w of that height; a taller crop gets the rest in row two.
      // The image covers both rows, including in a script-free Studio draft.
      const scale = Math.min(crop.h / crop.w, Number.MAX_SAFE_INTEGER);
      vars.push(`--lg-picture-rows:minmax(0,${Math.min(1, scale)}fr) minmax(0,${Math.max(0, scale - 1)}fr)`);
      vars.push(`--lg-picture-height:${Math.max(1, scale) * 100}%`);
    }
  }
  if (crop?.focus) {
    attrs["data-lg-picture-focus"] = "";
    vars.push(`--lg-picture-focus:${crop.focus.x * 100}% ${crop.focus.y * 100}%`);
  }
  if (picture.edge_to_edge) attrs["data-lg-picture-edge"] = "";
  if (vars.length) attrs.style = vars.join(";");
  return attrs;
}

const pictureOption: DynOptionGroupDef = {
  lane: "l2", key: "picture", forTypes: L3_IMAGE_TYPES, packs: ["l3-picture"],
  validate(value) {
    const issues: DynIssue[] = [];
    readPicture(value, issues);
    return issues;
  },
  project: value => readPicture(value, []),
  serverAttrs: pictureAttrs,
};

const ANSWER_MEDIA_TYPES = [...L2_CHOICE_TYPES, "TwoButtonYesNo"];

export const groups: DynOptionGroupDef[] = [
  {
    lane: "l2",
    key: L2_KEYS.media,
    forTypes: ANSWER_MEDIA_TYPES,
    packs: ["l2-media"],
    validate(value, node) {
      const issues: DynIssue[] = [];
      readMedia(value, node, issues);
      return issues;
    },
    project: (value, node) => readMedia(value, node, []),
    // The Studio canvas and quote preview run no client script. The same
    // attributes the visitor hook sets let them place the media as chosen.
    serverAttrs(value, node): Record<string, string> {
      const media = readMedia(value, node, []);
      if (!media) return {};
      return {
        ...(media.place && { "data-l2-place": media.place }),
        ...(media.size && { "data-l2-size": media.size }),
        ...(media.bleed === true && { "data-l2-bleed": "" }),
        ...(media.tile_size && { "data-l2-tile": media.tile_size }),
      };
    },
  },
  pictureOption,
];

function usesAnswerMedia(nodes: unknown, tilesOnly = false): boolean {
  if (!Array.isArray(nodes)) return false;
  return nodes.some(node => {
    if (!isRecord(node)) return false;
    const dyn = isRecord(node.props) && isRecord(node.props.dyn) ? node.props.dyn : undefined;
    if (dyn && Object.hasOwn(dyn, L2_KEYS.media) && typeof node.type === "string" && ANSWER_MEDIA_TYPES.includes(node.type)) {
      const value = dyn[L2_KEYS.media];
      if ((!tilesOnly || (isRecord(value) && value.tile_size !== undefined)) && readMedia(value, node, [])) return true;
    }
    return usesAnswerMedia(node.children, tilesOnly);
  });
}

function usesLook(nodes: unknown): boolean {
  return Array.isArray(nodes) && nodes.some(node => isRecord(node) && (usesChoiceLook(node) || usesLook(node.children)));
}

function usesPicture(nodes: unknown): boolean {
  return Array.isArray(nodes) && nodes.some(node => {
    if (!isRecord(node)) return false;
    const dyn = isRecord(node.props) && isRecord(node.props.dyn) ? node.props.dyn : undefined;
    return (node.type === "ImageBlock" && !!readPicture(dyn?.picture, [])) || usesPicture(node.children);
  });
}

const cropBox = ".lg-image-block[data-lg-picture-crop]";
const edgeBox = ".lg-image-block[data-lg-picture-edge]";
const picturePreviewCss =
  `${cropBox},${edgeBox}{box-sizing:border-box;width:100%;max-width:100%;min-width:0}` +
  `${edgeBox} :is(img,video):not([hidden]){display:block;width:100%!important;max-width:100%;height:auto;max-height:none!important}` +
  `${cropBox}{display:grid;grid-template-columns:minmax(0,1fr);grid-template-rows:var(--lg-picture-rows,minmax(0,1fr));aspect-ratio:var(--lg-picture-ratio,auto);overflow:hidden}` +
  `${cropBox} :is(img,video):not([hidden]){grid-area:1/1;display:block;width:100%!important;height:var(--lg-picture-height,100%);max-width:100%;max-height:none!important;object-fit:cover!important}` +
  ".lg-image-block[data-lg-picture-focus] :is(img,video){object-position:var(--lg-picture-focus)}";

// Only append a part's rules when the script-free canvas renders its settings.
export function answerMediaPreviewCss(nodes: unknown): string {
  const tiles = usesAnswerMedia(nodes, true);
  return (tiles || usesAnswerMedia(nodes) ? mediaCss(tiles) : "") + (usesLook(nodes) ? choiceLookCss() : "") +
    (usesPicture(nodes) ? picturePreviewCss : "");
}
