import type { LeadgenComponentNode } from "../../components/content-schema";
import { escAttr } from "../../../templates/esc";
import { mediaUrl } from "../../../view-models/media-url";

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function heightStyle(tag: string, height: string): string {
  const rule = "height:" + height + ";max-height:" + height;
  return tag.includes(' style="')
    ? tag.replace(/ style="([^"]*)"/, (_, prior) => ' style="' + prior + ";" + rule + '"')
    : tag.slice(0, -1) + ' style="' + rule + '">';
}

/** SSR supplies the same media to the visitor, script-free canvas and Play. */
export function renderAuthoredPicture(node: LeadgenComponentNode, html: string, height?: string): string {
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
  if (height) html = html.replace(/^<div\b[^<>]*>|<(?:img|video)\b[^<>]*>/g, tag => heightStyle(tag, height));
  return html;
}
