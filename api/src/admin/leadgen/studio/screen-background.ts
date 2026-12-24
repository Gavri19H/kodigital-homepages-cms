import { funnelColourCss, isFunnelColour } from "../../../public/leadgen/designs/colour";
import type { L12PublicSettings } from "../../../public/leadgen/dynamic/l12/area";

const css = (value: string) => value.replace(/[^\w\-./:]/g, c => `\\${c.codePointAt(0)!.toString(16)} `);

/** Each screen's own Background (Flow > Screen look) for the editor's drawings, while that screen shows. Visitors get it from the
 *  page's script (dynamic/l3/client/stick.ts applyScreenFrame, the same two targets); the canvas runs no scripts and Play does not
 *  load that one. A pop-up is moved out of the mount when it opens, so it never paints the page behind it. */
export function screenBackgroundCss(flow: L12PublicSettings | undefined): string {
  return (flow?.screens ?? []).map(({ section, background, background_role, background_url }) => {
    const paint = background === "role" && isFunnelColour(background_role) ? funnelColourCss(background_role)
      : background === "image" && background_url ? `url("${css(background_url)}") center/cover no-repeat` : "";
    if (!paint) return "";
    const root = `#lg-funnel-root:has([data-lg-mount]>[data-lg-section-id="${css(section)}"]:not([hidden]))`, layer = '[data-frame-region="background"]';
    return `${root} ${layer}{background:${paint}}${root} ${layer} .lg-frame-bg-img{display:none}` +
      `${root}:not(:has(${layer})){background:${paint};background-attachment:fixed}`;
  }).join("");
}
