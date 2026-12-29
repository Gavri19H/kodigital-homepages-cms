import { funnelColourCss, isFunnelColour } from "../../designs/colour";
import type { LookRoleExtra } from "../../look/extras";

// Match pinnedButtonCss in default-funnel/styles.ts. It still owns the white fallback and all geometry.
const bottomButton = ':is([data-lg-pin="bottom"],[data-lg-pin][data-lg-stick-fixed="bottom"])';
const visibleFade = '[data-lg-pin-fade]:not([hidden],[data-lg-stick-hidden],[data-l4-wait-hidden],[data-l4-answer-hidden],[data-lg-motion="pending"])';

// Only the button among pinned_bar's elements. Keep the entire scope before it, and either
// form of the part tag inside :has(). The scriptless canvas has the server pin but never
// gets the client's data-lg-stick, so the bottom pin is the test in both places.
const buttonEnd = /(?:^| )((?:\[data-lg-look=[^\]]+\] )?)(\.lg-continue\[data-lg-stick\]|\[data-lg-pin="bottom"\])(\[data-lg-look=[^\]]+\])?$/;

export const pinFadeExtra: LookRoleExtra = {
  role: "pinned_bar",
  css(values, selectors) {
    const value = values["box.overlay.colour"];
    const height = values["box.overlay.height"], stop = values["box.overlay.stop"];
    if (!value && height === undefined && stop === undefined) return "";
    const colour = typeof value !== "string" ? "#fff" : isFunnelColour(value) ? funnelColourCss(value) : value;
    const targets: string[] = [], footers: string[] = [];
    for (const selector of selectors) {
      const match = buttonEnd.exec(selector);
      if (!match) continue;
      const scope = selector.slice(0, match.index);
      const [, ancestor, button, self] = match;
      const pin = button === ".lg-continue[data-lg-stick]" ? ".lg-continue" : "";
      footers.push(`${scope} [data-lg-pin-footer]:has(${ancestor}${pin}${bottomButton}${self ?? ""})::before`);
      const host = `:is(${scope} [data-lg-section],${scope}.lg-preview:not(#lg-funnel-root))`;
      targets.push(`${host}:has(${ancestor}${pin}${bottomButton}${self ?? ""}${visibleFade})::before`);
    }
    const size = typeof height === "number" ? `height:${height}px!important;` : "";
    return targets.length ? `${[...footers, ...targets].join(",")}{${size}background-image:linear-gradient(transparent,${colour} ${stop ?? 32}px)!important}` : "";
  },
};
