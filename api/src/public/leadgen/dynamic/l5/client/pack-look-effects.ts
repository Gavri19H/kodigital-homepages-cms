// State selectors start each effect on entry and release it on exit.
const style = document.createElement("style");
style.textContent = `
@keyframes lg-look-state-pop{0%{scale:.94}45%{scale:1.07}100%{scale:1}}
@keyframes lg-look-state-glow{50%{filter:drop-shadow(0 0 6px currentColor)}}
@keyframes lg-look-state-tick{0%{rotate:-4deg;scale:.9}55%{rotate:3deg;scale:1.03}100%{rotate:0deg;scale:1}}
@keyframes lg-look-state-shake{25%,75%{translate:-4px}50%{translate:4px}}
@keyframes lg-look-state-pulse{50%{scale:1.04;opacity:.7}}
@keyframes lg-look-state-zoom{from{scale:.8}to{scale:1}}`;
document.head.appendChild(style);

// A second tap restarts the hold, including keyboard activation of a tile.
const taps = new WeakMap<Element, Animation>();
document.addEventListener("click", event => {
  const tile = event.target instanceof Element && event.target.closest("[data-lg-choice]");
  if (!tile) return;
  for (const image of Array.from(tile.querySelectorAll(".lg-card-img,.lg-card-img-placeholder,.lg-card-icon"))) {
    const css = getComputedStyle(image);
    if (css.getPropertyValue("--lg-look-tap-filter").trim() !== "invert") continue;
    const duration = Number(css.getPropertyValue("--lg-look-tap-ms").trim() || "300");
    taps.get(image)?.cancel();
    if (duration) taps.set(image, image.animate({ filter: ["invert(1)", "invert(1)"] }, duration));
  }
}, true);

export {};
