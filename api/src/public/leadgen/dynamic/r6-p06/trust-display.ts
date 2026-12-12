import { mediaUrl } from "../../../view-models/media-url";
import { ownColourHex } from "../../designs/colour";
import type { TrustLook } from "../trust/model";

export const TRUST_DISPLAY_CSS = `
[data-lg-trust-show] {flex-wrap:wrap}
[data-lg-trust-show="logos"] > :is(.lg-badge-icon,.lg-badge-text,.lg-secure-badge-icon,.lg-secure-badge-text,.lg-trustbar-item),
[data-lg-trust-show="badges"] > :is(.lg-logo-strip-img,.lg-trust-logo-title,.lg-trust-logo-window,.lg-trust-extra-logos) {display:none!important}
[data-lg-trust-show="logos"]:is(.lg-badge,.lg-secure-badge) {border:0!important;background:none!important;padding:0!important}
.lg-trust-extra-logos,.lg-trust-extra-badges {display:flex;align-items:center;justify-content:center;gap:var(--lg-space-sm);flex-wrap:wrap;flex:1 0 100%;max-width:100%}
.lg-trust-extra-badges {order:-1}
[data-lg-trust-logo-colour="greyed_out"] .lg-trust-extra-logos img {filter:grayscale(1)}
.lg-trust-extra-logos .lg-logo-strip-img {height:24px;width:auto;max-width:100%;object-fit:contain}
[data-lg-trust-height="s"] {--lg-trust-strip-height:24px}
[data-lg-trust-height="m"] {--lg-trust-strip-height:32px}
[data-lg-trust-height="l"] {--lg-trust-strip-height:48px}
[data-lg-trust-height] .lg-logo-strip-img {height:var(--lg-trust-strip-height)!important;max-height:var(--lg-trust-strip-height)!important;width:auto;max-width:100%;object-fit:contain}`;

function escape(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function trustDisplayMarkup(look: TrustLook, type: string, iconColour?: string | null): string {
  if (type === "LogoStrip" && look.badges?.length && look.show !== "logos") {
    const colour = ownColourHex(iconColour);
    const style = colour ? ` style="color:${colour}"` : "";
    const badges = look.badges.map(({ icon, text }) => {
      const glyph = icon ? `<span class="lg-trustbar-icon"${style} aria-hidden="true">${escape(icon)}</span>` : "";
      return `<span class="lg-trustbar-item">${glyph}<span class="lg-trustbar-text">${escape(text)}</span></span>`;
    });
    return `<span class="lg-trust-extra-badges">${badges.join("")}</span>`;
  }
  if (type === "LogoStrip" || look.show === "badges" || !look.logos?.length) return "";
  const logos = look.logos.map(logo =>
    `<img class="lg-logo-strip-img" src="${escape(mediaUrl(logo.mediaId)!)}" alt="${escape(logo.alt)}" loading="lazy">`);
  return `<span class="lg-trust-extra-logos">${logos.join("")}</span>`;
}
