import type { FunnelTokenRole } from "../../../designs/theme";

const photo = '[data-lg-story-look="full_screen_photo"]';
const card = '[data-lg-story-look="card"]';

export function roleColour(role: FunnelTokenRole): string {
  return `var(--lg-dyn-role-${role},var(--lg-role-${role}))`;
}

// The server's Big text layout is inline. Override it only on slides with a picked look.
export const storyLookCss = `
${photo}, ${card} {
  grid-template-columns: minmax(0, 1fr);
  box-sizing: border-box;
  max-width: 100%;
}
${photo} {
  position: relative;
  isolation: isolate;
  min-height: min(100svh, 40rem);
  align-content: end !important;
}
${photo} > img:not([data-lg-story-logo]) {
  position: absolute;
  inset: 0;
  z-index: -1;
  width: 100%;
  height: 100%;
  max-height: none !important;
  object-fit: cover !important;
}
${photo} > [data-lg-story-text], ${card} > [data-lg-story-text] {
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  padding: var(--lg-space-md);
}
${photo} > [data-lg-story-text] {
  padding-top: var(--lg-space-xl);
  color: var(--lg-story-photo-ink) !important;
  background: linear-gradient(to bottom, transparent, color-mix(in srgb, var(--lg-story-photo-shade) 92%, transparent) var(--lg-space-xl), var(--lg-story-photo-shade));
}
${card} {
  overflow: hidden;
  align-self: center;
  align-content: start !important;
  gap: 0 !important;
  background: ${roleColour("card_background")};
  border: 1px solid ${roleColour("border")};
  border-radius: var(--lg-radius-lg);
}
${card} > img:not([data-lg-story-logo]) {
  width: 100%;
  object-fit: cover !important;
}`;
