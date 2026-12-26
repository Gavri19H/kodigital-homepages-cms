import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynRuntime } from "../../client/hooks";
import type { TrustLook } from "../model";

declare const window: Window & { __LG_DYN__?: LgDynRuntime };
type TrustPart = LgComponentConfig & { dyn?: { trust_look?: TrustLook } };

function installStyle(id: string, css: string): void {
  if (document.getElementById(id)) return;
  const sheet = document.createElement("style");
  sheet.setAttribute("id", id);
  sheet.textContent = css;
  document.head.appendChild(sheet);
}

installStyle("lg-dyn-trust-style", '.lg-logo-strip[data-lg-trust-logo-colour="greyed_out"] .lg-logo-strip-img{filter:grayscale(1)}');

const scrollingStrip = '.lg-logo-strip[data-lg-trust-logos-motion="scroll_loop"]';
// The small subheadline is 15px in default-funnel/styles.ts:1292.
const looksCss = `
.lg-trustbar[data-lg-trust-badges-look="pills"] .lg-trustbar-item {
  max-width:100%;box-sizing:border-box;overflow-wrap:anywhere;
  padding:var(--lg-space-xs) var(--lg-space-sm);border-radius:var(--lg-radius-full);
  border:1px solid var(--lg-dyn-role-border,var(--lg-border));
  background-color:var(--lg-dyn-role-card_background,var(--lg-card));
}
.lg-logo-strip .lg-trust-logo-title {
  flex:0 0 100%;min-width:0;margin:0;text-align:center;overflow-wrap:anywhere;
  font-size:15px;color:var(--lg-dyn-role-text_muted,var(--lg-role-text_muted));
}
${scrollingStrip} {min-width:0;max-width:100%}
${scrollingStrip} > .lg-logo-strip-img {max-width:100%}
.lg-trust-logo-window {
  width:100%;min-width:0;max-width:100%;overflow:hidden;contain:inline-size;
}
.lg-trust-logo-track {
  display:grid;grid-template-columns:repeat(2,1fr);width:max-content;min-width:200%;
}
.lg-trust-logo-set {
  display:flex;align-items:center;justify-content:space-around;gap:var(--lg-space-lg);
  padding-inline:calc(var(--lg-space-lg) / 2);
}
.lg-trust-logo-track:dir(rtl) {--lg-trust-loop-end:50%}
@keyframes lg-trust-logo-loop {to {transform:translateX(var(--lg-trust-loop-end,-50%))}}
@media (prefers-reduced-motion: no-preference) {
  ${scrollingStrip} {width:100%;box-sizing:border-box}
  .lg-trust-logo-track {animation:lg-trust-logo-loop linear infinite}
}`;

function div(className: string): HTMLDivElement {
  const el = document.createElement("div");
  el.className = className;
  return el;
}

function syncLoop(strip: HTMLElement, reduced: boolean): void {
  const viewport = strip.querySelector<HTMLElement>(".lg-trust-logo-window");
  if (reduced) {
    if (viewport) {
      const originals = viewport.querySelector(".lg-trust-logo-set")!;
      for (const logo of Array.from(originals.children)) strip.appendChild(logo);
      strip.removeChild(viewport);
    }
    return;
  }
  if (viewport) return;
  const logos = strip.querySelectorAll(".lg-logo-strip-img");
  if (!logos.length) return;

  const clip = div("lg-trust-logo-window");
  const track = div("lg-trust-logo-track");
  const originals = div("lg-trust-logo-set");
  logos.forEach(logo => originals.appendChild(logo));
  const copy = originals.cloneNode(true) as HTMLElement;
  copy.setAttribute("aria-hidden", "true");
  // Two equal grid columns make half a track exactly one set, even when all
  // the logos together are narrower than the column displaying the strip.
  track.appendChild(originals);
  track.appendChild(copy);
  track.style.animationDuration = `${Math.max(40, logos.length * 8)}s`;
  clip.appendChild(track);
  strip.appendChild(clip);
}

let motionPreference: MediaQueryList | undefined;
function watchLogoMotion(strip: HTMLElement): void {
  if (typeof matchMedia !== "function") return;
  if (!motionPreference) {
    // Same preference check and change notification as l5/client/motion.ts:155–162.
    const preference = matchMedia("(prefers-reduced-motion: reduce)");
    preference.addEventListener("change", () => {
      document.querySelectorAll<HTMLElement>(scrollingStrip).forEach(el => syncLoop(el, preference.matches));
    });
    motionPreference = preference;
  }
  syncLoop(strip, motionPreference.matches);
}

if (typeof window !== "undefined") window.__LG_DYN__?.register("trust", {
  decorateComponent(part: TrustPart, el) {
    const look = part.dyn?.trust_look;
    if (!look || !(look.badges_look || look.logos_title || look.logos_motion)) return;
    installStyle("lg-dyn-trust-looks", looksCss);
    if (part.type !== "LogoStrip") return;
    if (look.logos_title && !el.querySelector(".lg-trust-logo-title")) {
      const title = document.createElement("p");
      title.className = "lg-trust-logo-title";
      title.textContent = look.logos_title;
      el.prepend(title);
    }
    if (look.logos_motion === "scroll_loop") watchLogoMotion(el);
  },
});
