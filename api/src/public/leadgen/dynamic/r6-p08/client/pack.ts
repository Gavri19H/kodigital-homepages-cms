import type { LgDynRuntime } from "../../client/hooks";

declare const window: Window & { __LG_DYN__?: LgDynRuntime };

function showStars(host: HTMLElement): void {
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  const layer = document.createElement("span");
  layer.setAttribute("aria-hidden", "true");
  layer.setAttribute("data-lg-scratch-stars", "");
  layer.style.cssText = "position:absolute;inset:0;z-index:4;pointer-events:none;overflow:hidden";
  for (let index = 0; index < 14; index++) {
    const star = document.createElement("span");
    star.textContent = "★";
    star.style.cssText = "position:absolute;inset:50% auto auto 50%;line-height:1;font-size:1.5rem;color:var(--lg-dyn-role-" +
      (index % 2 ? "brand_primary" : "accent") + ",currentColor)";
    layer.appendChild(star);
    const angle = index * Math.PI / 7;
    const radius = 50 + (index % 3) * 22;
    const travel = "translate(" + Math.round(Math.cos(angle) * radius) + "px," + Math.round(Math.sin(angle) * radius) + "px)";
    star.style.transform = travel;
    star.animate?.([{ transform: "translate(-50%,-50%) scale(.25)", opacity: 1 }, { transform: travel, opacity: 0 }],
      { duration: 800, easing: "ease-out", fill: "forwards" });
  }
  host.appendChild(layer);
  window.setTimeout(() => layer.remove(), 850);
}

const watched = new WeakSet<HTMLElement>();
window.__LG_DYN__?.register("r6-p08", {
  decorateComponent(component, host) {
    const dyn = (component as { dyn?: { scratch_stars?: boolean; scratch?: unknown } }).dyn;
    if (!dyn?.scratch_stars || !dyn.scratch || watched.has(host)) return;
    watched.add(host);
    // L3 marks the cover on both pointer and keyboard reveal. Watch this card only, including a cover mounted later.
    const observer = new MutationObserver(records => {
      if (records.some(({ target }) => target.parentNode === host && (target as Element).hasAttribute("data-lg-scratch-revealed"))) {
        observer.disconnect();
        showStars(host);
      }
    });
    observer.observe(host, { attributes: true, subtree: true, attributeFilter: ["data-lg-scratch-revealed"] });
  },
});
