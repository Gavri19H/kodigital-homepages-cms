import { funnelColourCss, isFunnelColour } from "../../../public/leadgen/designs/colour";
import type { LeadgenPublicConfig } from "../../../public/leadgen/config-dto";
import { flowArea, type L12PublicSettings } from "../../../public/leadgen/dynamic/l12/area";
import type { HeaderScreen } from "../../../public/leadgen/dynamic/l6/progress-types";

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

/** What this screen hides, for a drawing without scripts. The same targets as the visitor's page (dynamic/l6/client/progress.ts
 *  screenHeaderVisibility), and the editor's own link under a missing logo. */
export function screenHiddenCss(screen: Pick<HeaderScreen, "header" | "logo" | "back_button"> | undefined): string {
  const band = "#lg-funnel-root .lg-frame-header", hide: string[] = [];
  if (screen?.header === "hide") hide.push(band);
  else if (screen?.logo === "hide") hide.push(`${band}>:is(header.lg-header,.lg-frame-logo-fallback,.lg-frame-logo-fallback-link)`);
  if (screen?.back_button === "hide") hide.push('#lg-funnel-root [data-frame-region="back"]');
  return hide.length ? `${hide.join(",")}{display:none!important}` : "";
}

const lookFields = ["header", "logo", "logo_align", "back_button", "background", "background_role", "background_media"];

/** The config with one screen's look as the editor holds it, not saved yet. It passes the rules of a saved row, so a broken one
 *  draws as Theme. What else the saved row holds (Back, the counter, Keep on top) stays. */
export function withScreenLook(config: LeadgenPublicConfig, section: string, row: Record<string, unknown>): LeadgenPublicConfig {
  const own = lookFields.filter(key => row[key] !== undefined).map(key => [key, row[key]]);
  const look = flowArea.project({ v: 1, screens: [{ ...Object.fromEntries(own), section }] }) as L12PublicSettings | undefined;
  const flow = config.dyn?.quote?.flow as L12PublicSettings | undefined;
  const saved = flow?.screens?.find(screen => screen.section === section);
  const rest = Object.entries(saved ?? {}).filter(([key]) => key !== "background_url" && !lookFields.includes(key));
  const screens = (flow?.screens ?? []).filter(screen => screen !== saved);
  return { ...config, dyn: { ...config.dyn, quote: { ...config.dyn?.quote,
    flow: { v: 1, ...flow, screens: [...screens, { ...Object.fromEntries(rest), section, ...look?.screens?.[0] }] } } } } as LeadgenPublicConfig;
}
