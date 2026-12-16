import type { LeadgenComponentNode } from "../../components/content-schema";
import { escAttr } from "../../../templates/esc";
import { mediaUrl } from "../../../view-models/media-url";
import { validStyles } from "../exact-style/css";
import { pictureHeights, picturePixels, pictureWidths } from "./picture-size";

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function appendStyle(tag: string, rule: string): string {
  return tag.includes(' style="')
    ? tag.replace(/ style="([^"]*)"/, (_, prior) => ' style="' + prior + ";" + rule + '"')
    : tag.slice(0, -1) + ' style="' + rule + '">';
}

// Keep a desktop-only frame from resizing or cropping the phone image.
const wide = ".lg-image-block[data-lg-picture-wide]";
export const widePictureCss = `@media(min-width:640px){${wide} :is(img,video){display:block;width:100%;max-width:100%;box-sizing:border-box}` +
  `${wide}[data-lg-picture-wide="height"] :is(img,video){height:100%!important;max-height:100%!important;object-fit:cover}` +
  `${wide}.lg-image-block-logo[data-lg-picture-wide="height"] img{object-fit:contain}}`;

/** SSR supplies the same media to the visitor, script-free canvas and Play. */
export function renderAuthoredPicture(node: LeadgenComponentNode, html: string,
  appearance?: { "border-radius"?: string; "--lg-field-border"?: string },
  classic?: { width: boolean; height: boolean }): string {
  const dyn = node.props?.dyn;
  const media = object(dyn) && object(dyn.media) ? dyn.media : undefined;
  if (node.props?.source !== "auto_logo" && media?.kind === "video" && typeof media.video === "string") {
    const src = mediaUrl(media.video);
    if (src) {
      const poster = /<img\b[^<>]*\ssrc="([^"]+)"/.exec(html)?.[1];
      const manual = object(dyn) && dyn.picture_playback === false;
      const alt = typeof node.props?.alt === "string" ? ' aria-label="' + escAttr(node.props.alt) + '"' : "";
      // Brief step 29: with no size set the video fills the picture slot like the picture (not its intrinsic size).
      const video = '<video class="lg-image-block-img" data-lg-media="video" style="display:block;width:100%" playsinline preload="none"' +
        (manual ? " data-p05-manual-video controls" : " muted autoplay") + (media.loop === false ? "" : " loop") +
        (poster ? ' poster="' + poster + '"' : "") + alt + ' src="' + escAttr(src) + '"></video>';
      html = html.replace(/(<div\b[^<>]* data-component-type="ImageBlock"[^<>]*>)[\s\S]*?(<\/div>)$/, (_, open, close) => open + video + close);
    }
  } else if (media?.kind === "moving" && typeof node.props?.logoMediaId === "string") {
    const src = mediaUrl(node.props.logoMediaId);
    if (src) html = html.replace(/<img\b[^<>]*>/, tag => tag.replace(/ (?:srcset|sizes)="[^"]*"/g, "")
      .replace(/ src="[^"]*"/, ' data-lg-media="moving" src="' + escAttr(src) + '"'));
  }
  // Clip on the wrapper as well as the image so video and comparison
  // replacements keep the same outline. A typed radius takes precedence.
  const radius = object(dyn) && typeof dyn.picture_radius_px === "number" ? undefined : appearance?.["border-radius"];
  const border = appearance?.["--lg-field-border"];
  if (radius || border) {
    const rule = [radius && "border-radius:" + radius + "!important", border && "border:1px solid " + border,
      "overflow:hidden", "box-sizing:border-box"].filter(Boolean).join(";");
    html = html.replace(/^<div\b[^<>]*>/, tag => appendStyle(tag, rule));
  }
  // A saved preset can put !important directly on the media. Release
  // only the property the operator has explicitly replaced. The frame and
  // the picture still have independent dimensions (including on desktop).
  const look = object(dyn) && validStyles(dyn.exact_style, "part") ? dyn.exact_style["part-picture"] : undefined;
  if (look) {
    html = html.replace(/<(?:img|video|div)\b[^<>]*>/g, tag => {
      if (look.picture?.fit !== undefined) tag = tag.replace(/(object-fit:[^;"]+?)!important/g, "$1");
      if (look.picture?.corners !== undefined) tag = tag.replace(/(border-radius:[^;"]+?)!important/g, "$1");
      return tag;
    });
  }
  const size = node.design_overrides?.size;
  const settings = object(dyn) && object(dyn.picture) ? dyn.picture : undefined;
  // A responsive width parks the exact size. Keep height and fit independent.
  const edge = settings?.edge_to_edge === true || settings?.column_width === "edge" || settings?.column_width === "content";
  const width = edge || classic?.width === false ? undefined : picturePixels(size?.width, pictureWidths);
  const height = classic?.height === false ? undefined : picturePixels(size?.height, pictureHeights);
  const frameWidth = look?.root?.width;
  const frameHeight = look?.root?.height;
  const wideHeight = !frameHeight && look?.root?.heightDesktop;
  if (wideHeight || (!frameWidth && look?.root?.widthDesktop)) {
    html = html.replace(/^<div\b/, '<div data-lg-picture-wide="' + (wideHeight ? "height" : "width") + '"');
  }
  if (classic && !width && !height && !frameWidth && !frameHeight) return html;
  if (!height && !width && !edge && size?.width !== "full" && !frameWidth && !frameHeight) {
    // R7 K3: the placement wrapper aligns the slot. A smaller image must align inside it too.
    if (node.layout?.align) {
      const margin = node.layout.align === "center" ? "auto" : node.layout.align === "end" ? "auto 0" : "0 auto";
      html = html.replace(/<(?:img|video)\b[^<>]*>/, tag => appendStyle(tag, "display:block;margin-inline:" + margin));
    }
    return html;
  }

  const align = node.layout?.align;
  const margin = align === "start" ? "0 auto" : align === "end" ? "auto 0" : "auto";
  const box = width ? `width:${width}px;max-width:100%;margin-inline:${margin}` : classic ? "" : "width:100%";
  const fixedHeight = height ? `;height:${height}px;max-height:${height}px` : "";
  const fit = node.props?.image_fit === "contain" || node.props?.source === "auto_logo" ? "contain" : "cover";
  return html.replace(/^<div\b[^<>]*>|<(?:img|video)\b[^<>]*>/g, tag => {
    if (tag.startsWith("<div")) {
      const exact = width && typeof size?.width === "object" && object(dyn) &&
        object(dyn.picture) && dyn.picture.extend_to_frame === true;
      if (exact) tag = tag.replace("<div ", `<div data-lg-picture-width="${align ?? "center"}" `);
      return appendStyle(tag, (box && box + ";") + "box-sizing:border-box" + fixedHeight + (exact ? `;--lg-picture-width:${width}px` : ""));
    }
    // A fixed height without a width used to shrink the media to a thin strip.
    // Size the media as well as its box. Respect an explicit fit on the image.
    const mediaSize = "display:block;width:100%;max-width:100%;box-sizing:border-box" +
      (frameHeight ? ";height:100%;max-height:100%" : fixedHeight);
    return appendStyle(tag, (height || frameHeight) && !tag.includes("object-fit:") ? mediaSize + ";object-fit:" + fit : mediaSize);
  });
}
