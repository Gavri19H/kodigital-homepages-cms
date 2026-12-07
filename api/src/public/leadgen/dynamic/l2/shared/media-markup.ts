import { escapeHtml } from "../../../../../editor/sanitize";
import type { AnswerMedia, AnswerMediaItem } from "./types";

export const MEDIA_SIZE_PX = { s: 24, m: 32, l: 48, xl: 72 } as const satisfies Record<AnswerMedia["size"], number>;

export interface PublicMediaItem extends Pick<AnswerMediaItem, "kind" | "emoji" | "alt"> {
  svg?: string;
  src?: string;
}

export interface PublicAnswerMedia extends Omit<AnswerMedia, "items"> {
  items?: Record<string, PublicMediaItem>;
}

export function mediaHtml(item: PublicMediaItem, size: AnswerMedia["size"]): string {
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
      const px = MEDIA_SIZE_PX[size];
      content = `<img src="${escapeHtml(item.src)}" loading="lazy" decoding="async" width="${px}" height="${px}" alt="${escapeHtml(item.alt ?? "")}">`;
      break;
    }
    default:
      return "";
  }
  const hidden = item.kind !== "picture" || !item.alt?.trim();
  return content ? `<span class="lg-l2-media" data-l2-media="${item.kind}" aria-hidden="${hidden}">${content}</span>` : "";
}

export function mediaCss(): string {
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

  return sizes + `
${placed} > ${choice} {display:flex;flex-direction:row;align-items:center}
${sides} > ${choice}:dir(rtl) {flex-direction:row-reverse}
${sides} > ${choice}:has(> ${subtitle}) {flex-wrap:wrap}
${sides} > ${choice} > ${subtitle} {order:2;flex-basis:100%}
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
}
