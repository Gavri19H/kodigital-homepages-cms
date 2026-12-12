import { funnelColourCss, isFunnelColour, isFunnelTokenRole, ownColourHex } from "../../designs/colour";

// The Studio's script-free snapshot and the visitor pack read the same frame.
export function progressColours(classes: string, lineFallback?: string) {
  const tokens = classes.split(/\s+/);
  const label = (key: string) => {
    const value = tokens.find(item => item.startsWith(key))?.slice(key.length);
    return isFunnelColour(value) ? funnelColourCss(value) : undefined;
  };
  const fill = /(?:^|\s)lg-frame-progress--role-([a-zA-Z0-9_]+)(?:\s|$)/.exec(classes)?.[1];
  return {
    active: label("lg-frame-progress--active-"),
    upcoming: label("lg-frame-progress--upcoming-"),
    line: isFunnelTokenRole(fill) && fill !== "brand_primary"
      ? `var(--lg-dyn-role-${fill}${lineFallback ? ", " + lineFallback : ""})` : ownColourHex(fill),
  };
}

export function stepLabelColours(current: boolean, fallback: string, colours?: { active?: string; upcoming?: string }) {
  return {
    color: (current ? colours?.active : colours?.upcoming) ?? fallback,
    opacity: current || colours?.upcoming ? "1" : "0.6",
  };
}
