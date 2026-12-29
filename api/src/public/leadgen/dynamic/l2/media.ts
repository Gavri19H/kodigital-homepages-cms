import { iconListItemsCss } from "../iconlist/client/css";
import { cfTransform } from "../../../templates/responsive-img";
import { escAttr } from "../../../templates/esc";
import { isPendingMediaRef, mediaUrl } from "../../../view-models/media-url";
import { handFocusCss, isCropTo, pictureCropOptions, picturePosition, type CropTo, type PictureFocus } from "../../shared/cf-transform";
import { LEADGEN_ICONS, leadgenIconSvg } from "../../components/icons.generated";
import { MAP_ROWS, type MapRow } from "../../look/map/index";
import { validateLook } from "../../look/shape";
import { partLookRows, shownField } from "../../look/write-through";
import { L3_IMAGE_TYPES } from "../l3/options";
import { layoutFitCss, usesLayoutFit } from "../l3/layout-css";
import { picturePixels, PICTURE_PX_MAX } from "../r6-p05/picture-size";
import type { DynIssue, DynOptionGroupDef } from "../registry";
import { parseVarRef } from "../shared/variables";
import { trustPreviewCss } from "../trust/preview-css";
import { signalSvg } from "./shared/signal";
import { answerCardCss } from "./answer-cards";
import { choiceLookCss, usesChoiceLook } from "./choice-look";
import {
  MEDIA_SIZE_PX, TILE_SIZE_PX, mediaCss, mediaHtml, type PublicAnswerMedia, type PublicMediaItem, type TileSize,
} from "./shared/media-markup";
import { L2_CHOICE_TYPES, L2_KEYS, type AnswerMedia } from "./shared/types";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasText(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

function isPlace(value: unknown): value is AnswerMedia["place"] {
  return value === "left" || value === "right" || value === "top" || value === "background";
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
      const signal = signalSvg(icon, MEDIA_SIZE_PX[size]);
      if (signal) return { kind, svg: signal };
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

function readMedia(
  raw: unknown, node: Record<string, unknown>, issues: DynIssue[], rows: readonly MapRow[],
): PublicAnswerMedia | undefined {
  if (!isRecord(raw)) return issue(issues, "", "Choose how to display answer media.");
  // A mapped save moves only the edited leaf. Read it back for this group alone,
  // keeping the stored items and any explicit values (including invalid ones).
  const media = { ...raw };
  if (isRecord(node.look)) {
    for (const row of partLookRows(node, rows)) {
      // Place is now a scalar preset. A save moves it to the look even when size and items stay here.
      const placement = row.binding.kind === "scalar" && row.binding.path === "props.dyn.answer_media.place";
      if (!placement && !(row.binding.kind === "widget" && row.binding.path === "")) continue;
      if (!Object.hasOwn(node.look, row.role)) continue;
      const field = shownField(row, node, node.look);
      if (!field) continue;
      const key = (["place", "size", "bleed"] as const).find(k => field.path === `props.dyn.answer_media.${k}`);
      if (!key || Object.hasOwn(media, key) || validateLook({ [row.role]: field.look }, "part").length) continue;
      if (key === "place" && isPlace(field.stored)) media.place = field.stored;
      if (key === "size" && isSize(field.stored)) media.size = field.stored;
      if (key === "bleed" && field.stored === true) media.bleed = true;
    }
  }
  const yesNo = node.type === "TwoButtonYesNo";
  const props = yesNo && isRecord(node.props) ? node.props : undefined;
  const { place, size = yesNo ? "s" : undefined, bleed, items, tile_size } = media;
  if (yesNo) {
    if (isRecord(props?.dyn) && Object.hasOwn(props.dyn, L2_KEYS.tickBox)) {
      return issue(issues, "", "A tick box has no answer buttons to show media on.");
    }
    if (place !== "left" && place !== "right") return issue(issues, "place", "Choose left or right for Yes / No answer media.");
    if (tile_size !== undefined) return issue(issues, "tile_size", "Picture tiles are for Choice answers.");
  }
  const axes: Pick<PublicAnswerMedia, "tile_width" | "tile_height"> = {};
  for (const axis of ["tile_width", "tile_height"] as const) {
    const px = media[axis];
    if (px === undefined) continue;
    if (yesNo || typeof px !== "number" || !Number.isInteger(px) || px < 8 || px > 640) {
      return issue(issues, axis, "Use a whole picture tile size from 8 to 640 pixels on a choice.");
    }
    axes[axis] = px;
  }
  if (tile_size !== undefined && !isTileSize(tile_size)) {
    return issue(issues, "tile_size", "Choose Small, Medium, Large or Fill the row for the picture tiles.");
  }
  // Any tile axis can be the first setting saved. Supply a layout only
  // in the projection, so clearing the last axis restores the original.
  const tile = tile_size ?? (axes.tile_width || axes.tile_height ? "fill_row" : undefined);
  if ((place !== undefined || tile === undefined) && !isPlace(place)) {
    return issue(issues, "place", "Choose left, right, top or background for the answer media.");
  }
  if ((size !== undefined || tile === undefined) && !isSize(size)) {
    return issue(issues, "size", "Choose a small, medium, large or extra-large media size.");
  }
  if (bleed !== undefined && bleed !== true) return issue(issues, "bleed", "Turn picture bleed on or clear the setting.");
  if (items !== undefined && !isRecord(items)) return issue(issues, "items", "Choose media for each answer separately.");
  const entries = Object.entries(items ?? {});
  const grid = node.type === "IconCardAnswerGrid" || node.type === "ImageCardAnswerGrid";
  // FIX-W1 (M1): media settings with no answer media are "None", as on Yes / No. Walk 01, 05, 08, 19, 20, 22, 23 and
  // 32 store place + size with no items on a card grid; a Look change to Buttons keeps those stored bytes and must save.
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
  // Changing Icon cards to a button look keeps the authored glyphs in choices.
  // Explicit media items win, and no layout or glyph is written back on open.
  if (node.type === "ButtonAnswerGroup") {
    for (const choice of choices) {
      const key = String(choice.value);
      const glyph = hasText(choice.emoji) ? choice.emoji : choice.icon;
      if (Object.hasOwn(projected, key) || !hasText(glyph) || glyph === "none") continue;
      const px = MEDIA_SIZE_PX[size ?? "m"];
      const svg = Object.hasOwn(LEADGEN_ICONS, glyph) ? leadgenIconSvg(glyph, px) : signalSvg(glyph, px);
      if (svg) projected[key] = { kind: "icon", svg };
      else if ([...glyph].length <= 16) projected[key] = { kind: "emoji", emoji: glyph };
    }
  }
  // Keep a stored tile size for switching back, without forcing a photo band on side rows.
  const dyn = isRecord(node.props) && isRecord(node.props.dyn) ? node.props.dyn : {};
  const side = isRecord(dyn.choice_look) && dyn.choice_look.look === "picture_right";
  const layout = {
    ...(place && { place }),
    ...(size && { size }),
    ...(bleed === true && { bleed }),
    ...(!side && tile && { tile_size: tile, ...axes }),
  } satisfies PublicAnswerMedia;
  if (Object.keys(projected).length) return { ...layout, items: projected };
  if (grid && choices.some(choice => hasNativeMedia(node.type, choice))) return layout;
  return undefined;
}

type Crop = { x?: number; y?: number; w?: number; h?: number; focus?: PictureFocus };
type AnswerPicture = { answer: string; value: string | number | boolean; src: string; alt: string };
type Picture = { crop?: Crop; crop_to?: CropTo; edge_to_edge?: true; extend_to_frame?: true; column_width?: "content" | "edge"; column_inset?: number; desktop_height_px?: number; shadow?: "soft"; picture_changes?: true; per_answer?: AnswerPicture[] };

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

function pictureIssue(issues: DynIssue[], path: string, message: string): undefined {
  issues.push({ path, code: "invalid_picture", message });
  return undefined;
}

function readAnswerPictures(table: unknown, issues: DynIssue[], earlierAnswers?: ReadonlySet<string>): AnswerPicture[] | undefined {
  if (!Array.isArray(table) || table.length < 1 || table.length > 50) {
    return pictureIssue(issues, "per_answer", "Choose pictures for 1 to 50 answers.");
  }
  const before = issues.length;
  const pictures: AnswerPicture[] = [];
  const values = new Set<string>();
  let question: string | undefined;
  for (const [i, row] of table.entries()) {
    const path = `per_answer[${i}]`;
    if (!isRecord(row)) {
      pictureIssue(issues, path, "Choose an answer and a picture for this row.");
      continue;
    }
    pictureKeys(row, ["answer", "value", "media", "alt"], path + ".", issues);
    const { answer, value, media, alt } = row;
    const validAnswer = typeof answer === "string" && parseVarRef(answer)?.kind === "answer" &&
      (!earlierAnswers || earlierAnswers.has(answer));
    if (!validAnswer) pictureIssue(issues, path + ".answer", "Pick an earlier question from the answer list.");
    else if (question !== undefined && question !== answer) {
      pictureIssue(issues, path + ".answer", "Choose the same question for every row.");
    } else question = answer;

    const validValue = hasText(value) || typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value));
    if (!validValue) pictureIssue(issues, path + ".value", "Choose an answer value for this picture.");
    else if (values.has(String(value))) pictureIssue(issues, path + ".value", "Choose each answer value only once.");
    else values.add(String(value));

    const src = hasText(media) ? mediaUrl(media) : null;
    const key = src?.startsWith("/media/") ? src.slice("/media/".length) : undefined;
    if (!key || isPendingMediaRef(key)) pictureIssue(issues, path + ".media", "Choose a picture from the media library.");
    const validAlt = hasText(alt) && [...alt].length <= 200;
    if (!validAlt) pictureIssue(issues, path + ".alt", "Describe the picture in 1 to 200 characters.");
    if (validAnswer && validValue && src && validAlt) pictures.push({ answer, value, src, alt });
  }
  return issues.length === before ? pictures : undefined;
}

function readPicture(value: unknown, issues: DynIssue[], earlierAnswers?: ReadonlySet<string>): Picture | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) {
    issues.push({ path: "", code: "invalid_picture", message: "Choose picture settings or clear them." });
    return undefined;
  }
  pictureKeys(value, ["crop", "crop_to", "edge_to_edge", "extend_to_frame", "column_width", "column_inset", "desktop_height_px", "shadow", "picture_changes", "per_answer"], "", issues);
  const picture: Picture = {};
  if (value.desktop_height_px !== undefined) {
    const height = picturePixels({ custom_px: value.desktop_height_px }, {});
    if (height) picture.desktop_height_px = height;
    else pictureIssue(issues, "desktop_height_px", `Choose a whole height from 1 to ${PICTURE_PX_MAX} pixels.`);
  }
  if (isCropTo(value.crop_to)) picture.crop_to = value.crop_to;
  else if (value.crop_to !== undefined) pictureIssue(issues, "crop_to", "Choose Keep the face in frame, Centre or Top.");
  if (value.crop !== undefined) {
    const crop = readCrop(value.crop, issues);
    if (crop) picture.crop = crop;
  }
  if (value.column_width === "edge" || value.column_width === "content") picture.column_width = value.column_width;
  else if (value.column_width !== undefined) pictureIssue(issues, "column_width", "Choose inside padding or edge to edge.");
  if (value.column_inset !== undefined) {
    const px = value.column_inset;
    if (typeof px === "number" && Number.isInteger(px) && px >= 0 && px <= 320) picture.column_inset = px;
    else pictureIssue(issues, "column_inset", "Enter a whole side space from 0 to 320 pixels.");
  }
  if (value.extend_to_frame === true) picture.extend_to_frame = true;
  else if (value.extend_to_frame !== undefined) pictureIssue(issues, "extend_to_frame", "Allow the picture past padding or clear the setting.");
  if (value.edge_to_edge === true) picture.edge_to_edge = true;
  else if (value.edge_to_edge !== undefined) {
    issues.push({ path: "edge_to_edge", code: "invalid_picture", message: "Turn edge-to-edge width on or clear the setting." });
  }
  if (value.shadow === "soft") picture.shadow = value.shadow;
  else if (value.shadow !== undefined) pictureIssue(issues, "shadow", "Choose Soft or clear the shadow for None.");
  if (value.picture_changes === true) picture.picture_changes = true;
  else if (value.picture_changes !== undefined) {
    pictureIssue(issues, "picture_changes", "Turn on Picture changes with an answer or clear the setting.");
  }
  if (value.per_answer !== undefined) {
    if (picture.picture_changes) {
      const rows = readAnswerPictures(value.per_answer, issues, earlierAnswers);
      if (rows) picture.per_answer = rows;
    } else pictureIssue(issues, "per_answer", "Turn on Picture changes with an answer before adding pictures.");
  }
  return Object.keys(picture).length ? picture : undefined;
}

type PictureBox = { width: number; height: number };

function pixels(axis: unknown): number | undefined {
  return isRecord(axis) && typeof axis.custom_px === "number" && Number.isFinite(axis.custom_px) && axis.custom_px > 0
    ? Math.round(axis.custom_px) : undefined;
}

function originalPictureSize(node: Record<string, unknown>): PictureBox | undefined {
  const props = isRecord(node.props) ? node.props : {};
  const ref = props.source === "auto_logo" ? props.logoUrl : props.logoMediaId;
  const url = typeof ref === "string" ? mediaUrl(ref) : null;
  const size = url && isRecord(node.logoDimensions) ? node.logoDimensions[url] : undefined;
  if (isRecord(size) && typeof size.width === "number" && Number.isFinite(size.width) && size.width > 0 &&
      typeof size.height === "number" && Number.isFinite(size.height) && size.height > 0) {
    return { width: size.width, height: size.height };
  }
  return undefined;
}

function pictureBox(node: Record<string, unknown>): PictureBox {
  const layout = isRecord(node.layout) ? node.layout : {};
  const size = isRecord(node.design_overrides) && isRecord(node.design_overrides.size) ? node.design_overrides.size : {};
  // An unconstrained Picture has the catalogue's square crop. Its regular
  // 640/960/1280 responsive candidates are 1×, 1.5× and 2× of this width.
  const width = pixels(layout.width) ?? pixels(size.width) ?? 640;
  return { width, height: pixels(size.height) ?? width };
}

function croppedSources(url: string, picture: Picture, node: Record<string, unknown>, logoBox?: PictureBox) {
  const gravity = picture.crop_to ?? picture.crop?.focus;
  if (!gravity || !url.startsWith("/media/")) return undefined;
  const path = url.replace(/\s/g, encodeURIComponent);
  // An existing fractional rectangle measures its tracks from the original
  // aspect ratio. Preserve that ratio in the source used to measure it.
  const box = logoBox ?? pictureBox(node);
  const rect = picture.crop;
  let cropHeight: number | undefined = box.height;
  if (rect?.w && rect.h) {
    const original = originalPictureSize(node);
    if (!picture.crop_to) cropHeight = undefined;
    else if (original) cropHeight = box.width * original.height * rect.h / (original.width * rect.w);
  }
  const candidates = (logoBox ? [1, 2] : [1, 1.5, 2]).map(scale => {
    const width = Math.max(1, Math.round(box.width * scale));
    const height = cropHeight === undefined || !Number.isFinite(cropHeight * scale) ? undefined : Math.max(1, Math.round(cropHeight * scale));
    return { url: cfTransform(path, pictureCropOptions(width, height, gravity)), descriptor: logoBox ? scale + "x" : width + "w" };
  });
  const src = candidates[candidates.length - 1]!.url;
  if (src === path) return { src };
  const sizes = logoBox ? undefined : box.width === 640 ? "100vw" : `(max-width: ${box.width}px) 100vw, ${box.width}px`;
  return { src, srcset: candidates.map(c => c.url + " " + c.descriptor).join(", "), sizes };
}

/** Initial source attributes, before the HTML parser can request the picture. */
export function croppedPictureAttrs(node: Record<string, unknown>, url: string, alt: string, logoBox?: PictureBox): string | undefined {
  const dyn = isRecord(node.props) && isRecord(node.props.dyn) ? node.props.dyn : undefined;
  if (!dyn?.picture) return undefined;
  const picture = readPicture(dyn.picture, []);
  const sources = picture && croppedSources(url, picture, node, logoBox);
  if (!sources) return undefined;
  return `src="${escAttr(sources.src)}" alt="${escAttr(alt)}"` +
    (sources.srcset ? ` srcset="${escAttr(sources.srcset)}"` : "") +
    (sources.sizes ? ` sizes="${escAttr(sources.sizes)}"` : "") +
    (logoBox ? ` width="${Math.round(logoBox.width)}" height="${Math.round(logoBox.height)}"` : "");
}

function projectPicture(value: unknown, node: Record<string, unknown>) {
  const picture = readPicture(value, []);
  if (!picture?.per_answer) return picture;
  const rows = picture.per_answer.map(row => {
    const cropped = croppedSources(row.src, picture, node);
    if (cropped) return { ...row, ...cropped };
    // Match fluidImageAttrs and imageCandidate in presets.ts, including plain-media previews.
    const path = row.src.replace(/\s/g, encodeURIComponent);
    const candidates = [640, 960, 1280].map(width => ({
      width, url: cfTransform(path, `width=${width},fit=scale-down,format=auto,quality=75`),
    }));
    const src = candidates[candidates.length - 1]!.url;
    if (candidates.every(candidate => candidate.url === src)) return { ...row, src };
    return { ...row, src, srcset: candidates.map(({ url, width }) => `${url} ${width}w`).join(", ") };
  });
  return { ...picture, per_answer: rows };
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
    const size = originalPictureSize(node);
    if (size) {
      vars.push(`--lg-picture-ratio:${size.width * crop.w} / ${size.height * crop.h}`);
    } else if (picture.crop_to) {
      const box = pictureBox(node);
      vars.push(`--lg-picture-ratio:${box.width} / ${box.height}`);
    } else {
      // The first grid row measures the image at column width. A fractional
      // track keeps h/w of that height; a taller crop gets the rest in row two.
      // The image covers both rows, including in a script-free Studio draft.
      const scale = Math.min(crop.h / crop.w, Number.MAX_SAFE_INTEGER);
      vars.push(`--lg-picture-rows:minmax(0,${Math.min(1, scale)}fr) minmax(0,${Math.max(0, scale - 1)}fr)`);
      vars.push(`--lg-picture-height:${Math.max(1, scale) * 100}%`);
    }
  }
  const gravity = picture.crop_to ?? crop?.focus;
  if (gravity) {
    attrs["data-lg-picture-focus"] = "";
    vars.push(`--lg-picture-focus:${picturePosition(gravity)}`);
    if (!crop?.w && isRecord(node.props) && node.props.source !== "auto_logo") {
      const box = pictureBox(node);
      if (picture.crop_to) attrs["data-lg-picture-crop"] = "";
      if (picture.crop_to || box.width !== box.height) vars.push(`--lg-picture-ratio:${box.width} / ${box.height}`);
    }
  }
  if (picture.column_width) {
    attrs["data-lg-picture-column"] = picture.column_width;
    if (picture.column_width === "edge" && picture.column_inset) vars.push(`--lg-picture-inset:${picture.column_inset}px`);
  } else if (picture.edge_to_edge) {
    attrs["data-lg-picture-edge"] = "";
    if (picture.extend_to_frame) attrs["data-lg-picture-bleed"] = "";
  }
  if (picture.desktop_height_px) {
    attrs["data-lg-picture-desktop"] = "";
    vars.push(`--lg-picture-desktop-height:${picture.desktop_height_px}px`);
  }
  if (picture.shadow === "soft") vars.push("box-shadow:var(--lg-shadow-sm,none)");
  if (vars.length) attrs.style = vars.join(";");
  return attrs;
}

// The answer picker knows the preceding questions. A standalone section save
// has just the component, and can still validate the reference and table shape.
export function validatePicture(value: unknown, earlierAnswers?: ReadonlySet<string>): DynIssue[] {
  const issues: DynIssue[] = [];
  readPicture(value, issues, earlierAnswers);
  return issues;
}

const pictureOption: DynOptionGroupDef = {
  lane: "l2", key: "picture", forTypes: L3_IMAGE_TYPES, packs: ["l3-picture"],
  validate: value => validatePicture(value),
  project: projectPicture,
  serverAttrs: pictureAttrs,
};

const ANSWER_MEDIA_TYPES = [...L2_CHOICE_TYPES, "TwoButtonYesNo"];

export function answerMediaGroup(rows: readonly MapRow[] = MAP_ROWS): DynOptionGroupDef {
  return {
    lane: "l2",
    key: L2_KEYS.media,
    forTypes: ANSWER_MEDIA_TYPES,
    packs: ["l2-media"],
    validate(value, node) {
      const issues: DynIssue[] = [];
      readMedia(value, node, issues, rows);
      return issues;
    },
    project: (value, node) => readMedia(value, node, [], rows),
    // The Studio canvas and quote preview run no client script. The same
    // attributes the visitor hook sets let them place the media as chosen.
    serverAttrs(value, node): Record<string, string> {
      const media = readMedia(value, node, [], rows);
      if (!media) return {};
      return {
        ...(media.place && { "data-l2-place": media.place }),
        ...(media.size && { "data-l2-size": media.size }),
        ...(media.bleed === true && { "data-l2-bleed": "" }),
        ...(media.tile_size && { "data-l2-tile": media.tile_size }),
      };
    },
    // The Studio canvas and preview pane run no client script, so draw each
    // answer's emoji, icon or picture where client/media.ts puts it.
    previewMarkup(value, node, html) {
      const media = readMedia(value, node, [], rows);
      const items = media?.items;
      if (!items) return html;
      return html.replace(/(<button\b[^<>]*\sdata-lg-choice="([^"]*)"[^<>]*>)([\s\S]*?)(<\/button>)/g,
        (button, open: string, choice: string, inner: string, close: string) => {
          const key = Object.keys(items).find(k => escAttr(k) === choice);
          const markup = key === undefined || inner.includes("lg-l2-media") ? ""
            : mediaHtml(items[key]!, media.size ?? "m", media.tile_size);
          if (!markup) return button;
          return media.place === "right" ? open + inner + markup + close : open + markup + inner + close;
        });
    },
  };
}

export const groups: DynOptionGroupDef[] = [answerMediaGroup(), pictureOption];

function usesAnswerMedia(nodes: unknown, tilesOnly: boolean, rows: readonly MapRow[]): boolean {
  if (!Array.isArray(nodes)) return false;
  return nodes.some(node => {
    if (!isRecord(node)) return false;
    const dyn = isRecord(node.props) && isRecord(node.props.dyn) ? node.props.dyn : undefined;
    if (dyn && Object.hasOwn(dyn, L2_KEYS.media) && typeof node.type === "string" && ANSWER_MEDIA_TYPES.includes(node.type)) {
      const value = dyn[L2_KEYS.media];
      const media = readMedia(value, node, [], rows);
      if (media && (!tilesOnly || media.tile_size !== undefined)) return true;
    }
    return usesAnswerMedia(node.children, tilesOnly, rows);
  });
}

function usesLook(nodes: unknown): boolean {
  return Array.isArray(nodes) && nodes.some(node => isRecord(node) && (usesChoiceLook(node) || usesLook(node.children)));
}

function usesPictureCropOrEdge(nodes: unknown): boolean {
  return Array.isArray(nodes) && nodes.some(node => {
    if (!isRecord(node)) return false;
    const dyn = isRecord(node.props) && isRecord(node.props.dyn) ? node.props.dyn : undefined;
    const picture = node.type === "ImageBlock" ? readPicture(dyn?.picture, []) : undefined;
    return !!(picture?.crop || picture?.crop_to || picture?.edge_to_edge) || usesPictureCropOrEdge(node.children);
  });
}

const cropBox = ".lg-image-block[data-lg-picture-crop]";
const edgeBox = ".lg-image-block[data-lg-picture-edge]";
const picturePreviewCss =
  `${cropBox},${edgeBox}{box-sizing:border-box;width:100%;max-width:100%;min-width:0}` +
  `${edgeBox} :is(img,video):not([hidden]){display:block;width:100%!important;max-width:100%;height:auto;max-height:none!important}` +
  `${cropBox}{display:grid;grid-template-columns:minmax(0,1fr);grid-template-rows:var(--lg-picture-rows,minmax(0,1fr));aspect-ratio:var(--lg-picture-ratio,auto);overflow:hidden}` +
  `${cropBox} :is(img,video):not([hidden]){grid-area:1/1;display:block;width:100%!important;height:var(--lg-picture-height,100%);max-width:100%;max-height:none!important;object-fit:cover!important}` +
  ".lg-image-block[data-lg-picture-focus] :is(img,video){object-position:var(--lg-picture-focus)}" + handFocusCss;

// X5 (M5 red line): the flag-off Studio canvas keeps the choice rules it drew before the full editor (without the
// later Circle side rule and picture-tile <style> label rule). Cut here, server-side, so the visitor pack's own
// choiceLookCss stays as it is.
function classicChoiceLookCss(): string {
  return choiceLookCss(true)
    .replace(".lg-label:has(+style+[data-l2-label=hidden]),", "")
    .replace(/\n\[data-component-type\]\[data-l2-circle="right"\][^\n]*/, "");
}

// Only append a part's rules when the script-free canvas renders its settings. classic = the flag-off Studio canvas.
export function answerMediaPreviewCss(
  nodes: unknown, classic = false, theme?: import("../../designs/theme").EffectiveFunnelDesign,
  themeDyn?: import("../../designs/theme-dyn").ThemeDyn,
  // S2-T3d: the effective answer_card state.picked.tick look value, as serve.ts dynamicPageCss passes it.
  tick?: unknown,
  rows: readonly MapRow[] = MAP_ROWS,
  // false when dynamicPageCss already wrote the draft’s answer rules.
  sectionId?: string | false,
): string {
  const tiles = usesAnswerMedia(nodes, true, rows);
  return (tiles || usesAnswerMedia(nodes, false, rows) ? mediaCss(tiles, classic) : "") +
    (!classic && usesLayoutFit(nodes) ? layoutFitCss : "") +
    (usesLook(nodes) ? classic ? classicChoiceLookCss() : choiceLookCss() : "") +
    (usesPictureCropOrEdge(nodes) ? picturePreviewCss : "") + iconListItemsCss(nodes) + trustPreviewCss(nodes) + (classic || sectionId === false ? "" : answerCardCss(nodes, theme, sectionId, themeDyn, tick));
}
