import type { LgDynRuntime } from "../../client/hooks";

declare const window: Window & { __LG_DYN__?: LgDynRuntime };

// L3 owns the video markup and starts looped autoplay on screen entry. Keep the
// authored manual player out of that selector after giving it native controls.
function manualPlayer(host: HTMLElement): void {
  const image = host.querySelector<HTMLImageElement>('img[data-lg-media="moving"]');
  if (image && !image.closest("details[data-p05-manual-moving]")) {
    const player = document.createElement("details");
    player.setAttribute("data-p05-manual-moving", "");
    const play = document.createElement("summary");
    play.textContent = "Play moving picture";
    image.replaceWith(player);
    player.append(play, image);
  }
  const preview = host.querySelector<HTMLVideoElement>("video[data-p05-manual-video]");
  const generated = host.querySelector<HTMLVideoElement>('video[data-lg-media="video"]');
  if (preview && generated && generated !== preview) generated.remove();
  const video = preview ?? generated;
  if (!video || video.getAttribute("data-lg-media") === "manual-video") return;
  video.pause();
  video.autoplay = false;
  video.muted = false;
  video.defaultMuted = false;
  video.controls = true;
  video.removeAttribute("aria-hidden");
  video.removeAttribute("muted");
  video.setAttribute("data-lg-media", "manual-video");
  video.setAttribute("data-p05-manual-video", "");
  video.style.maxWidth = "100%";
  video.style.display = "block";
}
const observed = new WeakSet<HTMLElement>();
if (typeof window !== "undefined") window.__LG_DYN__?.register("r6-p05-picture", {
  decorateComponent(_part, host) {
    if (!host.hasAttribute("data-p05-manual")) return;
    manualPlayer(host);
    if (observed.has(host)) return;
    // Packs can finish loading in either order. L3 creates the original video.
    observed.add(host);
    const observer = new MutationObserver(() => manualPlayer(host));
    observer.observe(host, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-lg-media"] });
  },
  screenEnter(_index, _section, host) {
    host.querySelectorAll<HTMLElement>("[data-p05-manual]").forEach(manualPlayer);
  },
  screenLeave(index) {
    document.querySelectorAll<HTMLVideoElement>(`[data-lg-index="${index}"] video[data-lg-media="manual-video"]`).forEach(video => video.pause());
    document.querySelectorAll<HTMLDetailsElement>(`[data-lg-index="${index}"] details[data-p05-manual-moving]`).forEach(player => { player.open = false; });
  },
});
