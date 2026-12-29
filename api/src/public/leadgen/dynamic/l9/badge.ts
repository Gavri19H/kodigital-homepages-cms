import { funnelColourCss, ownColourInk, type FunnelColour } from "../../designs/colour";

// The canvas and the live offer scope these overrides to one checkout.
export function badgeColours(look?: { badge_colour?: FunnelColour; badge_text_colour?: FunnelColour }): [string, string | undefined][] {
  const fill = look?.badge_colour;
  const text = look?.badge_text_colour;
  return [
    ["--lg-own-badge-text", text && funnelColourCss(text)],
    ["--lg-dyn-checkout-badge", fill && funnelColourCss(fill)],
    ["--lg-dyn-ink-checkout-badge", text ? funnelColourCss(text) : fill && (ownColourInk(fill) ?? "initial")],
  ];
}
