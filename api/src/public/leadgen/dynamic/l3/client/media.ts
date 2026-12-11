import { mediaUrl } from "../../../../view-models/media-url";
import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynHooks } from "../../client/hooks";

type MediaComponent = LgComponentConfig & {
  dyn?: { media?: { kind: "moving" | "video"; video?: string; loop?: boolean } };
};

const videoSelector = 'video[data-lg-media="video"]';
const entered = new Map<number, HTMLElement>();

function installVideoStyle(): void {
  if (document.getElementById("lg-l3-video")) return;
  const style = document.createElement("style");
  style.setAttribute("id", "lg-l3-video");
  style.textContent = `${videoSelector}{display:block;max-width:100%;height:auto}`;
  document.head.appendChild(style);
}

export function originalMediaPath(src: string): string {
  return src.replace(/^\/cdn-cgi\/image\/[^/?#]+\//, "/");
}

export const mediaHooks: Partial<LgDynHooks> = {
  decorateComponent(comp: MediaComponent, el) {
    const media = comp.dyn?.media;
    if (!media) return;
    const img = el.querySelector("img");
    const poster = img?.getAttribute("src");
    if (media.kind === "moving") {
      if (img && poster) {
        const original = originalMediaPath(poster);
        if (poster !== original) img.setAttribute("src", original);
        img.removeAttribute("srcset");
        img.removeAttribute("sizes");
        img.setAttribute("data-lg-media", "moving");
      }
      return;
    }

    const src = mediaUrl(media.video);
    if (!src || el.querySelector(videoSelector)) return;
    installVideoStyle();
    const video = document.createElement("video");
    video.setAttribute("data-lg-media", "video");
    video.setAttribute("muted", "");
    video.muted = true;
    video.playsInline = true;
    video.autoplay = true;
    video.preload = "none";
    video.loop = media.loop !== false;
    video.className = img?.className ?? "lg-image-block-img";
    if (poster) video.setAttribute("poster", poster);
    const alt = img?.getAttribute("alt");
    if (alt) video.setAttribute("aria-label", alt);
    else video.setAttribute("aria-hidden", "true");

    // An ImageBlock with no poster yet has a text placeholder instead of an img.
    const placeholder = img ? null : el.firstChild;
    if (placeholder) video.appendChild(placeholder);
    // Brief step 29: with no picture size to copy the video fills the picture slot, as the picture does.
    if (!img || img.getAttribute("width") === null) video.style.width = "100%";
    if (img) {
      for (const dimension of ["width", "height"]) {
        const value = img.getAttribute(dimension);
        if (value !== null) video.setAttribute(dimension, value);
      }
      video.style.aspectRatio = img.style.aspectRatio;
      video.style.objectFit = img.style.objectFit;
      video.style.objectPosition = img.style.objectPosition;
      // The picture's own Corners ride its inline style (presets.ts renderImageBlockMedia), not its class.
      video.style.borderRadius = img.style.borderRadius;
      img.hidden = true;
    }
    video.addEventListener("error", () => {
      if (placeholder) el.appendChild(placeholder);
      video.remove();
      if (img) img.hidden = false;
    }, { once: true });
    video.setAttribute("src", src);
    el.appendChild(video);
    // Autoplay can override preload. Leave hidden screens paused until entry.
    if (el.closest("[hidden]")) video.pause();
  },
  screenEnter(index, _section, el) {
    const videos = el.querySelectorAll<HTMLVideoElement>(videoSelector);
    if (videos.length) entered.set(index, el);
    videos.forEach(video => { void video.play().catch(() => {}); });
  },
  screenLeave(index) {
    entered.get(index)?.querySelectorAll<HTMLVideoElement>(videoSelector).forEach(video => video.pause());
    entered.delete(index);
  },
};
