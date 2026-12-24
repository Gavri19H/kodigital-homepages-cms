import { ownColourInk } from "../../designs/colour";
import type { LookRoleExtra } from "../../look/extras";

/** A badge colour chosen on the plans brings its own words' colour, as l9/badge.ts does for the older setting: black or
 *  white on an own colour, the theme's button text on a theme colour. Without it the words keep the ink of the THEME's
 *  badge colour. The theme's own badge colour is not touched, so only a part's rule qualifies. */
export const planBadgeExtra: LookRoleExtra = {
  role: "chip",
  css(values, selectors) {
    const fill = values["box.fill.colour"];
    if (fill === undefined || values["text.colour"] !== undefined) return "";
    const badges = selectors.filter(selector => selector.includes("[data-lg-look=") && selector.endsWith("[data-l9-badge]"));
    const ink = typeof fill === "string" ? ownColourInk(fill.replace(/^#/, "own_")) : undefined;
    return badges.length ? `${badges.join(",")}{--lg-dyn-ink-checkout-badge:${ink ?? "initial"}}` : "";
  },
};
