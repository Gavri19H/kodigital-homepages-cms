import { isFunnelColour, ownColourInk } from "../../designs/colour";
import type { LookRoleExtra } from "../../look/extras";

/** A badge colour chosen on the plans brings its own words' colour, as l9/badge.ts does for the older setting: black or
 *  white on an own colour, on a theme colour the ink the theme picked to be read on it. Without it the words keep the ink
 *  of the THEME's badge colour. A badge text colour the part stores itself (l9/badge.ts) wins. The theme's own badge colour is not touched, so only a part's rule qualifies. */
export const planBadgeExtra: LookRoleExtra = {
  role: "chip",
  css(values, selectors) {
    const fill = values["box.fill.colour"];
    if (fill === undefined || values["text.colour"] !== undefined) return "";
    const badges = selectors.filter(selector => selector.includes("[data-lg-look=") && selector.endsWith("[data-l9-badge]"));
    const ink = typeof fill !== "string" ? undefined : ownColourInk(fill.replace(/^#/, "own_")) ?? (isFunnelColour(fill) ? `var(--lg-dyn-ink-on-${fill})` : undefined);
    return badges.length ? `${badges.join(",")}{--lg-dyn-ink-checkout-badge:var(--lg-dyn-own-badge-ink${ink ? `,${ink}` : ""})}` : "";
  },
};
