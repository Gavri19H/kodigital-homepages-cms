import { isPendingMediaRef, mediaUrl } from "../../../view-models/media-url";
import { LEADGEN_ICONS, leadgenIconSvg } from "../../components/icons.generated";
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
  const { place, size, bleed, items, tile_size } = raw;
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
  if (!grid && !entries.length) return issue(issues, "items", "Choose media for at least one answer.");
  if (entries.length > 50) return issue(issues, "items", "Choose media for up to 50 answers.");

  const choices = Array.isArray(node.choices) ? node.choices.filter(isRecord) : [];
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

export const groups: DynOptionGroupDef[] = [
  {
    lane: "l2",
    key: L2_KEYS.media,
    forTypes: L2_CHOICE_TYPES,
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
];

function usesAnswerMedia(nodes: unknown, tilesOnly = false): boolean {
  if (!Array.isArray(nodes)) return false;
  return nodes.some(node => {
    if (!isRecord(node)) return false;
    const dyn = isRecord(node.props) && isRecord(node.props.dyn) ? node.props.dyn : undefined;
    if (dyn && Object.hasOwn(dyn, L2_KEYS.media) && (L2_CHOICE_TYPES as readonly unknown[]).includes(node.type)) {
      const value = dyn[L2_KEYS.media];
      if ((!tilesOnly || (isRecord(value) && value.tile_size !== undefined)) && readMedia(value, node, [])) return true;
    }
    return usesAnswerMedia(node.children, tilesOnly);
  });
}

function usesLook(nodes: unknown): boolean {
  return Array.isArray(nodes) && nodes.some(node => isRecord(node) && (usesChoiceLook(node) || usesLook(node.children)));
}

// Answer-media and answer-layout rules for a script-free admin preview of
// these components; "" when no component uses either.
export function answerMediaPreviewCss(nodes: unknown): string {
  const tiles = usesAnswerMedia(nodes, true);
  return (tiles || usesAnswerMedia(nodes) ? mediaCss(tiles) : "") + (usesLook(nodes) ? choiceLookCss() : "");
}
