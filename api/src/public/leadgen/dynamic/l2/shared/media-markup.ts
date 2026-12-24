import { escapeHtml } from "../../../../../editor/sanitize";
import type { AnswerMedia, AnswerMediaItem } from "./types";

export const MEDIA_SIZE_PX = { s: 24, m: 32, l: 48, xl: 72 } as const satisfies Record<AnswerMedia["size"], number>;
// Side pictures have larger last two steps than icons. A native photo without
// separate media settings uses the Picture answers catalogue's Large preset.
export function sidePicturePixels(size: unknown): number {
  return size === "s" || size === "m" ? MEDIA_SIZE_PX[size] : size === "xl" ? 96 : 56;
}
// Fill uses the column's actual width in CSS. Its intrinsic image size is the default funnel content width.
export const TILE_SIZE_PX = { small: 96, medium: 160, large: 240, fill_row: 600 } as const;
export type TileSize = keyof typeof TILE_SIZE_PX;

export interface PublicMediaItem extends Pick<AnswerMediaItem, "kind" | "emoji" | "alt"> {
  svg?: string;
  src?: string;
}

export interface PublicAnswerMedia extends Partial<Omit<AnswerMedia, "items">> {
  tile_size?: TileSize;
  tile_width?: number;
  tile_height?: number;
  items?: Record<string, PublicMediaItem>;
}

export function mediaHtml(item: PublicMediaItem, size: AnswerMedia["size"], tileSize?: TileSize): string {
  let content: string;
  switch (item.kind) {
    case "emoji":
      content = escapeHtml(item.emoji ?? "");
      break;
    case "icon":
      // Only the worker's icon catalogue supplies SVG to the public projection.
      content = item.svg ?? "";
      break;
    case "picture": {
      if (!item.src) return "";
      const px = tileSize === undefined ? MEDIA_SIZE_PX[size] : TILE_SIZE_PX[tileSize];
      content = `<img src="${escapeHtml(item.src)}" loading="lazy" decoding="async" width="${px}" height="${px}" alt="${escapeHtml(item.alt ?? "")}">`;
      break;
    }
    default:
      return "";
  }
  const hidden = item.kind !== "picture" || !item.alt?.trim();
  return content ? `<span class="lg-l2-media" data-l2-media="${item.kind}" aria-hidden="${hidden}">${content}</span>` : "";
}

export function mediaCss(includeTiles = false, classic = false): string {
  const group = ":is(.lg-answer-group,.lg-card-grid)";
  const media = ":is(.lg-l2-media,.lg-card-icon:not(:empty),.lg-card-img)";
  const picture = ":is([data-l2-media=picture],.lg-card-img)";
  const choice = `[data-lg-choice]:has(> ${media})`;
  const placed = `${group}[data-l2-place]`;
  const sides = `${group}:is([data-l2-place=left],[data-l2-place=right])`;
  const subtitle = ":is(.lg-card-desc,.lg-tscard-subtitle)";
  const background = `${group}[data-l2-place=background]`;
  const bleed = `${group}[data-l2-bleed]`;
  const sizes = Object.entries(MEDIA_SIZE_PX).map(([size, px]) =>
    `${group}[data-l2-size=${size}]{--lg-l2-size:${px}px}`,
  ).join("");

  // Side media makes a theme card a row: the label starts beside the media and the
  // row takes its height from its content, not the stacked card's minimum. An
  // answer button does not inherit the page font, so the theme font is passed on.
  const sidePhoto = `${sides}:where(:not([data-r6-answer-look]))`;
  const row = `${sidePhoto} > [data-lg-choice]:has(> ${picture})`;
  // "Picture on the right" has columns of its own (choice-look-css.ts).
  const iconSides = `${sides}:where(:not([data-l2-look="picture_right"]))`;
  const iconRow = `${iconSides}[data-component-type="IconCardAnswerGrid"] > .lg-card[data-lg-choice]:has(> .lg-card-desc)`;
  const sideRules = classic ? "" : `
${group}[data-l2-size=l]{--lg-picture-size:${sidePicturePixels("l")}px}
${group}[data-l2-size=xl]{--lg-picture-size:${sidePicturePixels("xl")}px}
${row} > ${picture},${group}[data-component-type][data-l2-size][data-l2-look="picture_right"] > button:is(.lg-card,.lg-btn-answer)[data-lg-choice]:not([hidden]) > ${picture}{
  width:var(--lg-picture-size,var(--lg-l2-size,2rem));height:var(--lg-picture-size,var(--lg-l2-size,2rem));object-fit:cover
}
${row} > [data-l2-media=picture] > img{width:100%;height:100%}
${sidePhoto}[data-component-type="MultiChoiceCardGroup"][data-l2-size=l] > button > [data-l2-media=picture]{background:var(--lg-dyn-role-surface_wash,var(--lg-role-surface_wash,var(--lg-primary-wash)));border-radius:.5rem;overflow:hidden}
${sidePhoto}[data-l2-bleed][data-component-type] > button[data-lg-choice]:has(> ${picture}):not([hidden]){padding-block:0}
${sidePhoto}[data-l2-bleed][data-l2-place=right] > button[data-lg-choice]:has(> ${picture}):not([hidden]){padding-right:0}
${sidePhoto}[data-l2-bleed][data-l2-place=left] > button[data-lg-choice]:has(> ${picture}):not([hidden]){padding-left:0}
${sidePhoto}[data-l2-bleed] > [data-lg-choice] > ${picture}{margin:0}
${sidePhoto}[data-l2-place=right] > [data-lg-choice] > ${picture}{margin-left:auto}
${iconRow}{display:grid;grid-template-columns:auto minmax(0,1fr);grid-template-rows:auto auto;align-content:center;row-gap:.2rem}
${iconRow} > ${media}{grid-area:1/1/3/2}
${iconSides}[data-l2-place=right][data-component-type="IconCardAnswerGrid"] > .lg-card[data-lg-choice]:has(> .lg-card-desc){grid-template-columns:minmax(0,1fr) auto}
${iconSides}[data-l2-place=right][data-component-type="IconCardAnswerGrid"] > .lg-card[data-lg-choice]:has(> .lg-card-desc) > ${media}{grid-area:1/2/3/3}
`;
  const css = sizes + `
${placed} > ${choice} {display:flex;flex-direction:row;align-items:center}
${sides} > ${choice}:dir(rtl) {flex-direction:row-reverse}
${sides} > ${choice}:has(> ${subtitle}) {flex-wrap:wrap}
${sides} > ${choice} > ${subtitle} {order:2;flex-basis:100%}
${sides} > .lg-card${choice} {justify-content:flex-start;column-gap:.75rem;min-height:0;text-align:start}
${placed} > button[data-lg-choice] {font-family:inherit}
${group}[data-l2-place=top] > ${choice} {flex-direction:column}
${placed} > [data-lg-choice] > ${media} {
  display:inline-flex;align-items:center;justify-content:center;flex:none;order:-1;
  font-size:var(--lg-l2-size);line-height:1;height:var(--lg-l2-size);max-height:none;pointer-events:none
}
${group}[data-l2-place=right] > [data-lg-choice] > ${media} {order:1}
${sides} > [data-lg-choice] > ${picture} {max-width:50%}
${placed} ${media} > svg {width:var(--lg-l2-size);height:100%}
${placed} .lg-l2-media img {display:block;height:100%;width:auto;max-width:100%;object-fit:cover}
${placed} [data-lg-choice]:has(> .lg-l2-media) > :is(.lg-card-icon,.lg-card-img,.lg-card-img-placeholder) {display:none}

${bleed} > [data-lg-choice]:has(> ${picture}) {overflow:hidden}
${bleed}:is([data-l2-place=left],[data-l2-place=right]) > [data-lg-choice] > ${picture} {
  margin-block:calc(-1 * var(--lg-l2-pad, 12px))
}
${bleed}[data-l2-place=left] > [data-lg-choice] > ${picture} {margin-left:calc(-1 * var(--lg-l2-side-pad, 12px));margin-right:auto}
${bleed}[data-l2-place=right] > [data-lg-choice] > ${picture} {margin-right:calc(-1 * var(--lg-l2-side-pad, 12px));margin-left:auto}
${bleed}[data-l2-place=top] > [data-lg-choice] > ${picture} {margin-top:calc(-1 * var(--lg-l2-pad, 12px));margin-bottom:auto}

${background} > ${choice} {position:relative;isolation:isolate;overflow:hidden;flex-direction:column}
${background} > [data-lg-choice] > ${media} {
  position:absolute;inset:0;z-index:-1;box-sizing:border-box;padding:inherit;
  width:100%;height:100%;opacity:var(--lg-dyn-media-bg-opacity,.22)
}
${background}[data-l2-bleed] > [data-lg-choice] > ${media} {padding:0}
${background} ${media} > :is(svg,img) {width:100%;height:100%}
${background} .lg-card-img {object-fit:cover!important}
`;
  if (!includeTiles) return css + sideRules;

  const tiled = `${group}[data-l2-tile]`;
  // A per-answer override replaces the native image, even if the override is an icon.
  const withPhoto = ":is(:has(> [data-l2-media=picture]),:has(> .lg-card-img):not(:has(> .lg-l2-media)))";
  const photoChoice = `:is(.lg-card,.lg-btn)[data-lg-choice]${withPhoto}`;
  const tile = `${tiled} > ${photoChoice}`;
  const title = ":is(.lg-card-title,.lg-tscard-title)";
  // Keep a theme's selected-band colour more specific than the resting bar.
  const bar = `${tiled} > :where(${photoChoice}) > ${title}`;
  const textButton = `${tile}.lg-btn-answer:not(.lg-tscard)`; // Its label is a bare text node.
  const widths = Object.entries(TILE_SIZE_PX).map(([size, px]) =>
    `${group}[data-l2-tile=${size}]{--lg-l2-tile-width:${size === "fill_row" ? "100%" : `${px}px`}}`,
  ).join("");
  // A list button style stacks answers one per row. Photo tiles keep the part's
  // own answers per row beside a phone (the phone count is the choice look's).
  return css + sideRules + widths + `
@media (min-width:481px){${tiled}[data-btn-layout=list][data-btn-layout=list]{grid-template-columns:repeat(var(--lg-cols,1),minmax(0,1fr))}}
${tiled} > button[data-lg-choice] {font-family:inherit}
${tile} {
  display:flex;flex-flow:column nowrap;align-items:stretch;justify-content:flex-start;justify-self:center;
  box-sizing:border-box;width:var(--lg-l2-tile-width);min-width:0;max-width:100%;padding:0;gap:0;overflow:hidden
}
${tile} > ${picture} {
  position:relative;inset:auto;z-index:auto;opacity:1;order:-1;flex:none;box-sizing:border-box;
  width:100%;max-width:100%;height:auto;max-height:none;aspect-ratio:1;margin:0;padding:0;object-fit:cover!important
}
${tile} > [data-l2-media=picture] > img {position:absolute;inset:0;display:block;width:100%;height:100%;object-fit:cover}
${tiled} > [data-lg-choice]:has(> .lg-l2-media) > :is(.lg-card-icon,.lg-card-img,.lg-card-img-placeholder) {display:none}
${bar},${textButton} {
  background:var(--lg-dyn-role-brand_primary,var(--lg-role-brand_primary,var(--lg-primary)));
  color:var(--lg-dyn-role-button_primary_text,var(--lg-role-button_primary_text,var(--lg-card)));
  text-align:center;white-space:normal;overflow-wrap:anywhere
}
${tile} > ${title} {box-sizing:border-box;width:100%;padding:.5em .75em}
${textButton} {row-gap:.5em;padding-bottom:.5em}
`;
}
