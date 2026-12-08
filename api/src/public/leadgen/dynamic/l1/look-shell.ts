import { funnelChromeCss } from "../../designs/default-funnel/styles";
import type { FunnelDesign } from "../../designs/registry";
import { resolveTokens, type ThemeRecord } from "../../designs/theme";
import { dynThemeCss, type ThemeRecordDyn } from "../../designs/theme-dyn";

// The page-open switch for "Use this other theme when" (look.ts). The shell
// carries the picked theme's whole stylesheet, switched off (media="not all"),
// right after the base theme's own style tags (marked data-lg-look="base").
// The l1-look pack checks the rule once every pack has booted and switches one
// set off and the other on, so the cascade is exactly a page rendered with
// that theme. Until then <html data-lg-look-wait> keeps the body transparent,
// so no paint shows the wrong theme; if the script never runs, the body fades
// in with the base theme after LOOK_FALLBACK_SECONDS.
export const LOOK_BASE_ATTR = ' data-lg-look="base"';
export const LOOK_WAIT_ATTR = "data-lg-look-wait";
export const LOOK_FALLBACK_SECONDS = 3;
const LOOK_WAIT_CSS = `html[${LOOK_WAIT_ATTR}] body{opacity:0;animation:lg-look-wait 0s ${LOOK_FALLBACK_SECONDS}s forwards}` +
  "@keyframes lg-look-wait{to{opacity:1}}";

export type LookThemeRecord = ThemeRecord & ThemeRecordDyn;

// The base design, the chrome scope and the frame option are the ones the base
// stylesheet was built with; `dynamic` says whether the shell has a dynamic theme
// style to switch as well.
export function lookStyles(record: LookThemeRecord, design: FunnelDesign, scope: string, frameRegions: boolean, dynamic: boolean): string {
  const tokens = resolveTokens(design, null, null, record);
  const chrome = frameRegions ? funnelChromeCss(tokens.design, scope, { frameRegions: true }) : funnelChromeCss(tokens.design, scope);
  const css = (dynamic ? dynThemeCss(record, tokens.roles) : "") + chrome;
  return `<style data-lg-look="alt" media="not all">${css.replace(/</g, "\\3c ")}</style><style>${LOOK_WAIT_CSS}</style>`;
}
