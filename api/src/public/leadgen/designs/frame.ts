// LeadGen v2.5 QUOTE-FRAME RENDERER (redesign-contract-v2.5 13 §13.1 + 11 +
// 10 §10.2 + 04 §4.3). PURE: no DB, no Hono, no admin imports, no Date/random
// — pure over inputs (pinned locale) → visitor-invariant, cacheable. The ONE
// composition path shared by runtime serve, both preview endpoints, and the
// Quote Builder canvas (13 §13.4 "parity by construction — same functions,
// never a fork"; the serve.ts swap is a LATER slice — this module only
// renders).
//
// Owns:
//   - renderQuoteFrame — the composed page body (the #lg-funnel-root div and
//     everything inside it): regions per the effective frame + template
//     arrangement (04 §4.3 order), each region wrapper stamped
//     `data-frame-region="header|logo|disclosure|progress|back|background|
//     trust_strip|benefit_bar|footer|section_slot"` (admin canvas + tests key
//     on it; harmless at runtime). Region renderers REUSE the existing chrome
//     presets by SYNTHESIZING component nodes from config (renderProgressBar /
//     renderStepIndicator / renderHeaderLogo / renderBackButton /
//     renderDisclosureLink / renderSecureFormBadge / renderTrustBar /
//     renderLogoStrip / renderFooterBar) — reuse, never duplicated markup
//     logic. Emits the SAME engine hooks as today (`data-lg-progress`,
//     `data-lg-back`, `data-lg-banners`; the sections list goes inside the
//     section_slot untouched). Exactly ONE frame-owned progress mount + ONE
//     frame-owned back mount per page (11 §11.1/§11.2; legacy per-section
//     hooks inside sectionsHtml may coexist in the DOM — the engine already
//     drives every mount it finds).
//   - renderLegacyShell — `frame === null` (legacy funnels): byte-compatible
//     with the CURRENT serve.ts body structure (serve.ts renderFunnelShell
//     root-div construction mirrored 1:1; regression-pinned by
//     test/leadgen-frame-render.test.ts against the committed
//     leadgen-legacy-pin fixture).
//
// Chrome CSS for the frame regions lives in default-funnel/styles.ts
// (funnelChromeCss `frameRegions` opt — still ONE <style> block in the shell).
//
// The Continue control (`section_slot.continue_placement`, 11 §11.5) is
// rendered INSIDE the section subtree by the presets — ANOTHER slice's work;
// this module passes sectionsHtml through untouched.

import { escapeHtml } from "../../../editor/sanitize";
import { sanitizeFrameInlineHtml } from "../../../lib/inline-sanitizer";
import { leadgenIconSvg } from "../components/icons.generated";
import { mediaUrl } from "../../view-models/media-url";
import { srcsetWidths } from "../../templates/responsive-img";
import {
  fluidImageAttrs,
  funnelImageAttrs,
  funnelImagePixels,
  logoWidth,
  type LogoDimensions,
  renderBackButton,
  renderDisclosureLink,
  renderFooterBar,
  renderHeaderLogo,
  renderLogoStrip,
  renderProgressBar,
  renderSecureFormBadge,
  renderStepIndicator,
  renderTrustBar,
} from "../components/presets";
import type { ComponentType } from "../components/presets";
import type { LeadgenComponentNode } from "../components/content-schema";
import { headerCount, type HeaderScreen, type ProgressSettings } from "../dynamic/l6/progress-types";
import { isVisualColour } from "../dynamic/l6/theme-visuals";
import type { DefaultFunnelDesign } from "./default-funnel/tokens";
import { FUNNEL_DESIGN_SCOPE_ATTR, frameBackExtrasRules, frameProgressStickyRules } from "./default-funnel/styles";
import type { FunnelDesign } from "./registry";
import type { EffectiveTokens } from "./theme";
// R2 P3 (element J) — THEME_RECORD_FONT_STACKS is theme.ts's OWN closed
// enum -> pre-vetted CSS-stack lookup (the SAME table headline_font/
// body_font already render through); the footer's independent font family
// reuses it rather than inventing a second lookup.
import { drawnRole, isFunnelColour, ownColourHex, ownColourInk, pageColour } from "./colour";
import { baseTokenForRole, followTheme, themeFooterPalette, THEME_RECORD_FONT_STACKS } from "./theme";
import type {
  EffectiveFrameConfig,
  FrameBackgroundConfig,
  FrameBenefitBarConfig,
  FrameBrandLogosConfig,
  FrameCtaSlotConfig,
  FrameDisclosureConfig,
  FrameFooterBlock,
  FrameFooterConfig,
  FrameFreeTextBlock,
  FrameFreeTextEntry,
  FrameImageItem,
  FramePageTarget,
  FrameHeaderConfig,
  FrameHeaderCtaConfig,
  FrameProgressIconId,
  FrameTemplateId,
  FrameTrustRowConfig,
  FrameTrustStripConfig,
  FrameTypographyOverride,
} from "./frames";
// R2 P3 (element J, contract R2 minor-6) — the ONE SAFE_HREF_RE instance
// (frames.ts's STORE-time gate); every footer href THIS module renders
// re-checks it too (defense in depth), never a re-declared copy.
import { FRAME_FOOTER_BLOCK_GAPS, HEADER_ROW_MIN_PX, isFramePixelCount, registeredFrameProgressStyle, SAFE_HREF_RE } from "./frames";
import type { FunnelSiteBranding as SiteBranding } from "../resolver";

// ---------------------------------------------------------------------------
// §10.2/§10.4 CMS fallback mark — the terminal leg of the logo ladder (site
// media → site url → site_name text mark → CMS placeholder). A configured
// env/media placeholder is a serve-slice concern (a pure module reads no env);
// this code constant is the ladder's guaranteed-non-empty floor.
// ---------------------------------------------------------------------------

export const CMS_FALLBACK_LOGO_TEXT = "Kodigital";

// Rework §8.8 (#11A), Appendix A-8: the header logo ladder's fallback used to
// render the bare site_name as text (`logoNodeProps`'s "site" default leg,
// below) — a real live-rendering defect (ground truth #11A: "'cc' is the
// site's name" on an actual page), not merely an admin-preview cosmetic gap.
// This is the verbatim baseline string asserted in CI after P0.
export const LOGO_FALLBACK_CHIP_TEXT = "No logo — set it in Site settings.";

// OWNER 2026-09-16: "between the last massage and the banners there is no
// baffering screen. look here- <the reference funnel he linked> to understand
// how the basic buffering screen should look like, and validate it is shown
// as a default in all funnels."
//
// THE REFERENCE, read from its source in the legacy a2z repo
// (funnel-steps-short.ts + funnel-styles-components.ts): the buffer is a real
// STEP appended to EVERY variant's step list
// (['1'…'9','loading'] for short/medium/long alike) — a 48px spinner over a
// 1.125rem primary line and a 0.875rem muted subline, shown on entering the
// step and BEFORE the provider call fires (funnel-handlers-core.ts: `if
// (nextStepId === 'loading') fetchListings()`), with no back button.
//
// LeadGen has no step list to append to — sections are the operator's content
// and a synthetic one would show up in their editor, their progress count and
// their section_view stream. So the equivalent is ONE SSR-baked,
// hidden-by-default mount that ships with the completion region: every funnel
// gets it with no per-funnel config and no migration, and the engine only
// toggles `hidden` (render.ts showBufferingState / hideBuffering).
//
// It rides `LG_BANNERS_MOUNT_HTML` — the single literal serve.ts (live), the
// legacy shell and BOTH admin previews already pass as `bannersMountHtml` —
// so there is exactly one place for it to be missing from, and none.
// APPENDED, never prepended: the banners div stays the first tag of this
// constant (leadgen-hidden-visibility.test.ts parses it as such).
export const LG_BUFFERING_MOUNT_HTML =
  '<div class="lg-buffering" data-lg-buffering hidden role="status" aria-live="polite">' +
  '<span class="lg-buffering-spinner" aria-hidden="true"></span>' +
  '<p class="lg-buffering-text">Matching you with top providers\u2026</p>' +
  '<p class="lg-buffering-subtext">Checking our partner network for your best options</p>' +
  "</div>";

// OWNER 2026-10-01 (Eligibility rules gate who gets offers; review: "an
// ineligible visitor sees a blank page"): the completion region's message when
// the auction ends with NO offers — a visitor the funnel's rules turned away,
// or one no provider matched. The engine stamps data-lg-auction="unfilled" for
// both, and CSS alone reveals this (default-funnel styles), so the engine
// bundle stays inside its byte budget.
export const LG_NO_MATCH_MOUNT_HTML =
  '<div class="lg-no-match" data-lg-no-match hidden role="status">' +
  '<p class="lg-no-match-text">Thanks for your answers!</p>' +
  '<p class="lg-no-match-subtext">We couldn\u2019t find a match for you right now.</p>' +
  "</div>";

// The 03 §3.3 auction-mount markup serve.ts bakes today — exported so callers
// and tests share one literal for the `bannersMountHtml` input. Carries the
// buffering and no-match mounts as hidden siblings (all live in the
// completion region; at most one is ever visible).
export const LG_BANNERS_MOUNT_HTML =
  '<div class="lg-banners" data-lg-banners hidden></div>' + LG_BUFFERING_MOUNT_HTML + LG_NO_MATCH_MOUNT_HTML;

// ---------------------------------------------------------------------------
// Inputs
// ---------------------------------------------------------------------------

// The #lg-funnel-root identity attributes, exactly the values serve.ts
// interpolates today (funnel_id lgf_ / funnel_variant_id lgn_ ride as DISTINCT
// attributes — G4; content_version is the cache-axis integer).
export interface FrameRootIdentity {
  funnelId: string;
  funnelVariantId: string;
  quoteId: string;
  contentVersion: number | string;
}

export type ScreenLinks = { remembers: boolean; by: Record<string, 0 | 1> };

export interface RenderQuoteFrameInput {
  effectiveTokens: EffectiveTokens; // resolveTokens(design, theme, overrides) (09 §9.2)
  frame: EffectiveFrameConfig; // effectiveFrame(template ⊕ funnel ⊕ variant) (13 §13.2)
  siteBranding?: SiteBranding | null; // 10 §10.1; may be ABSENT → ladder floor (§10.2)
  sectionsHtml: string; // the server-rendered <section data-lg-section> list, untouched
  bannersMountHtml: string; // the existing [data-lg-banners] mount
  // Progress total = the Funnel Variant's section-order length (11 §11.1 —
  // "progress counts the slides of this funnel variant").
  sectionCount: number;
  progressCounter?: ProgressSettings["counter"];
  headerScreen?: HeaderScreen & { step: number; hasAlignment?: boolean; staticPreview?: boolean; barHiddenOn?: string[] };
  root: FrameRootIdentity;
  // The page the engine runs on, opening on the first screen. The previews without a script leave it out and keep Back.
  visitorPage?: boolean;
  // The funnel remembers its visitors: the section_order_hash their saved visit is found by.
  remembered?: string;
  // Its links that open a screen (?lg_screen=), by screen: 1 = for anyone, 0 = for returning visitors.
  screenLinks?: ScreenLinks;
  // Admin previews show the missing-logo chip even on frames that follow the theme.
  adminPreview?: boolean;
  // An admin preview can supply the site's settings URL alongside the chip.
  siteSettingsHref?: string | null;
  // CR-S9-4 (draw-api v1 §10, S9's header area): HTML put in the header row — left first, centre after the logo (and
  // step counter), right last. Absent or "" → bytes unchanged. Drawn only where the header row is (header enabled).
  headerSlots?: { left?: string; centre?: string; right?: string };
}

export interface RenderLegacyShellInput {
  designId: string; // the FUNNEL_DESIGN_SCOPE_ATTR value (design.id)
  funnelId: string;
  funnelVariantId: string;
  quoteId: string;
  contentVersion: number | string;
  sectionsHtml: string;
  bannersMountHtml: string;
}

// ---------------------------------------------------------------------------
// renderLegacyShell — 13 §13.1 `frame === null` byte-compatible fallback.
// Mirrors serve.ts renderFunnelShell's body construction 1:1 (the pinned
// portion: `<div id="lg-funnel-root" …>` through `</main></div>`); the
// legacy-pin test proves byte identity against the committed fixture.
// ---------------------------------------------------------------------------

export function renderLegacyShell(input: RenderLegacyShellInput): string {
  return (
    `<div id="lg-funnel-root" ${FUNNEL_DESIGN_SCOPE_ATTR}="${escapeHtml(input.designId)}"` +
    ` data-funnel-id="${escapeHtml(input.funnelId)}"` +
    ` data-funnel-variant-id="${escapeHtml(input.funnelVariantId)}"` +
    ` data-quote-id="${escapeHtml(input.quoteId)}"` +
    ` data-content-version="${escapeHtml(String(input.contentVersion))}">` +
    '<main class="lg-content" data-lg-mount>' +
    input.sectionsHtml +
    input.bannersMountHtml +
    "</main>" +
    "</div>"
  );
}

// ---------------------------------------------------------------------------
// Region plumbing
// ---------------------------------------------------------------------------

export type FrameRegionId =
  | "header"
  | "logo"
  | "disclosure"
  | "progress"
  | "back"
  | "background"
  | "trust_strip"
  | "benefit_bar"
  | "footer"
  | "section_slot"
  // Round-4 P5a authorable elements.
  | "free_text"
  | "brand_logos"
  | "cta"
  | "trust_row"
  // Round-4 P5a follow-on (10G / Image24).
  | "image";

// §4.3 arrangement: whether the template's top band is a bare "logo" region
// (centered / full-background rows) or a "header" region (site-header rows).
// Same renderer either way — the stamp is the canvas/selection identity.
const TEMPLATE_HEADER_REGION: Record<FrameTemplateId, "header" | "logo"> = {
  centered: "logo",
  "header-footer": "header",
  "header-cta": "header",
  "full-background": "logo",
  "white-trust": "header",
  minimal: "header",
};

// A synthesized chrome node (13 §13.1 "region renderers REUSE existing presets
// by synthesizing nodes from config"). Frame-namespaced question_ids keep the
// hydration attrs harmless: chrome presets have catalog produces=null, so no
// data-lg-question is ever emitted for them.
function frameNode(
  type: ComponentType,
  id: string,
  props: Record<string, unknown>,
): LeadgenComponentNode {
  return { type, question_id: id, props };
}

// §3.3 mobile group (sparse overrides) → root modifier classes, consumed by
// the frameRegions-gated CSS at the base design's mobile breakpoint (NO
// engine cost — pure class emission + media-query rules in styles.ts):
//   * logo_size          → `lg-frame--m-logo-{s|m|l}` (re-steps the header
//     logo at the breakpoint, same token/structural steps as desktop);
//   * trust_strip_mobile → `lg-frame--m-trust-{wrap|scroll|hide}` (overrides
//     the strip's OWN `trust_strip.mobile` mode at the breakpoint);
//   * progress_position  → `lg-frame--m-progress-{pos}` (flex-order region
//     re-arrangement at the breakpoint). Emitted only when it actually MOVES
//     the mount: a value equal to the desktop position is a no-op, and a
//     desktop `in_card` mount lives INSIDE the section slot where CSS cannot
//     lift it out (that leg stays with the D-phase engine consumer). A
//     MOBILE `in_card` target approximates as "immediately above the unit"
//     (same CSS order as above_unit — a class cannot re-parent the mount).
//   * hide_footer is consumed by renderFooterRegion (lg-frame-footer--m-hide).
function mobileFrameClasses(frame: EffectiveFrameConfig): string {
  const m = frame.mobile;
  let out = "";
  if (m.logo_size !== undefined) out += ` lg-frame--m-logo-${m.logo_size}`;
  if (m.trust_strip_mobile !== undefined) out += ` lg-frame--m-trust-${m.trust_strip_mobile}`;
  if (
    m.progress_position !== undefined &&
    m.progress_position !== frame.progress.position &&
    frame.progress.position !== "in_card"
  ) {
    out += ` lg-frame--m-progress-${m.progress_position}`;
  }
  return out;
}

// One region wrapper. `hookAttrs` lets a wrapper itself carry an engine hook
// (the dots-style progress mount below); it is "" everywhere else.
function region(
  name: FrameRegionId,
  classes: string,
  inner: string,
  hookAttrs = "",
): string {
  return `<div class="lg-frame-region ${classes}" data-frame-region="${name}"${hookAttrs}>${inner}</div>`;
}

// ---------------------------------------------------------------------------
// §10.2 header logo ladder → renderHeaderLogo props
// ---------------------------------------------------------------------------

// logo_source ladder (10 §10.2/§10.4): "site" = branding.logo_url image →
// site_name text mark → CMS mark; "cms_fallback" = the CMS mark always;
// "manual" = header.logo_media_id through mediaUrl(), degrading down the
// "site" ladder when the media ref is absent/unresolvable. siteBranding may
// be ABSENT on the resolved object → the ladder floors at the CMS mark.
function logoNodeProps(
  header: FrameHeaderConfig,
  branding: SiteBranding | null,
): { logoUrl?: string; siteName: string; logoMediaId?: string } {
  if (header.logo_source === "cms_fallback") {
    return { siteName: CMS_FALLBACK_LOGO_TEXT };
  }
  if (header.logo_source === "manual" && header.logo_media_id !== null) {
    const url = mediaUrl(header.logo_media_id);
    if (url !== null) {
      return {
        logoUrl: url,
        siteName: branding !== null && branding.site_name.trim() !== "" ? branding.site_name : CMS_FALLBACK_LOGO_TEXT,
        logoMediaId: header.logo_media_id,
      };
    }
  }
  // "site" (default) + the manual-without-media degrade leg.
  if (branding !== null) {
    if (branding.logo_url !== null && branding.logo_url !== "") {
      return { logoUrl: branding.logo_url, siteName: branding.site_name };
    }
    if (branding.site_name.trim() !== "") {
      return { siteName: branding.site_name };
    }
  }
  return { siteName: CMS_FALLBACK_LOGO_TEXT };
}

// ---------------------------------------------------------------------------
// Region renderers (config → synthesized preset nodes)
// ---------------------------------------------------------------------------

function renderHeaderBackgroundStyle(header: FrameHeaderConfig): string {
  if (!header.enabled || !isFunnelColour(header.background_role)) return "";
  const band = "#lg-funnel-root .lg-frame-header";
  return `<style>${band},${band} .lg-header,${band} .lg-frame-header-extras{background-color:${ownColourHex(header.background_role) ?? `var(--lg-role-${header.background_role})`}}</style>`;
}

function renderHeaderBrandName(
  stored: string | undefined,
  branding: SiteBranding | null,
  logo: ReturnType<typeof logoNodeProps>,
): string {
  if (typeof stored !== "string") return "";
  const siteName = branding?.site_name;
  const name = stored || (isNonEmptyStr(siteName) ? siteName : CMS_FALLBACK_LOGO_TEXT);
  // HeaderLogo uses mediaUrl to choose its image or text mark (presets.ts:1085).
  // A missing URL takes the frame's separate preview-chip path below.
  if (logo.logoUrl !== undefined && mediaUrl(logo.logoUrl) === null && logo.siteName === name) return "";
  return `<span class="lg-frame-brand-name">${escapeHtml(name)}</span>`;
}

function renderHeaderBrandNameStyle(header: FrameHeaderConfig, design: DefaultFunnelDesign): string {
  const row = "#lg-funnel-root .lg-frame-header > .lg-header > .lg-header-inner";
  const align = { left: "flex-start", center: "center", right: "flex-end" }[header.logo_align];
  const { logoColor, logoFontFamily, logoFontWeight } = design.header;
  return `<style>${row}{min-width:0;flex-wrap:nowrap;justify-content:${align};gap:${design.spacing.sm}}` +
    `${row}>:not(:last-child){min-width:0;max-width:50%;overflow:hidden}${row}>picture img{max-width:100%}` +
    `${row}>.lg-frame-brand-name{min-width:0;white-space:normal;overflow-wrap:anywhere;` +
    `color:${logoColor};font-family:${logoFontFamily};font-weight:${logoFontWeight}}</style>`;
}

// Header call-CTA (§3.3 header.cta {label, href|tel}) — href derivation
// mirrors renderHeaderBar's CTA leg (tel: prefixed when the raw tel lacks it);
// the anchor itself is frame chrome (no standalone CTA preset exists) styled
// by the token-driven .lg-frame-header-cta rule.
// Round-4 P-10d (row R4-36): a phone-only config (tel set, label left blank)
// used to render NOTHING — the empty label silently canceled the whole CTA
// even though a valid tel: href existed. Default the label to "Call now"
// whenever a tel is present and the author left it blank; an href-only CTA
// with neither label nor tel still renders nothing (no sensible default text
// exists for an arbitrary link) — that leg is unchanged. Exported (only this
// function's visibility changed) so test-ui/__p1d-lists.spec.ts AC-4 can
// exercise it directly as a unit, without constructing a full
// EffectiveFrameConfig/EffectiveTokens tree just to reach one region renderer.
export function renderHeaderCta(cta: FrameHeaderCtaConfig): string {
  if (!cta.enabled) return "";
  const tel = cta.tel !== null && cta.tel.trim() !== "" ? cta.tel.trim() : null;
  const href =
    cta.href !== null && cta.href.trim() !== ""
      ? cta.href.trim()
      : tel !== null
        ? tel.toLowerCase().startsWith("tel:")
          ? tel
          : `tel:${tel}`
        : null;
  if (href === null) return "";
  const label = cta.label.trim() !== "" ? cta.label.trim() : tel !== null ? "Call now" : "";
  if (label === "") return "";
  return `<a class="lg-frame-header-cta" href="${escapeHtml(href)}">${escapeHtml(label)}</a>`;
}

// The DisclosureLink preset node (11 §11.4 header/top_bar/modal legs all reuse
// the SAME link+hidden-panel markup; the modal leg differs only in CSS).
function disclosureNode(d: FrameDisclosureConfig, design: DefaultFunnelDesign): string {
  return renderDisclosureLink(
    frameNode("DisclosureLink", "frame_disclosure", { label: d.link_label, panelHtml: d.text }),
    design,
  );
}

// Reuse the theme's grid when a screen overrides alignment. The logo needs
// matching side tracks to stay centred with a counter or a Back button.
type CounterSide = "left" | "right" | undefined;
function headerGrid(back: boolean, side: CounterSide, centered: boolean): string {
  const equal = "minmax(max-content,1fr) minmax(0,max-content) minmax(max-content,1fr)";
  if (back && side === "left") return '"back counter logo" / auto auto minmax(0,1fr)';
  if (back) return `"back logo ${side ? "counter" : "."}" / ${centered ? equal : "auto minmax(0,1fr) auto"}`;
  const otherEdge = centered ? "." : "";
  const areas = (side === "left" ? `counter logo ${otherEdge}` : `${otherEdge} logo counter`).trim();
  const tracks = centered ? equal : side === "left" ? "auto minmax(0,1fr)" : "minmax(0,1fr) auto";
  return `"${areas}" / ${tracks}`;
}

// Screen ids come from the quote. Escape them for a CSS string in inline HTML (l5/theme-motion.ts:93).
const shownScreens = (ids: string[]) => ids.map(id => {
  const cssId = id.replace(/[^a-zA-Z0-9_-]/gu, char => `\\${char.codePointAt(0)!.toString(16)} `);
  return `[data-lg-section-id="${cssId}"]:not([hidden])`;
}).join(",");

function renderHeaderCounter({ frame, progressCounter, sectionCount, headerScreen }: RenderQuoteFrameInput, design: DefaultFunnelDesign) {
  if (progressCounter?.place !== "header" || !progressCounter.format ||
      frame.progress.style === "numbered" || frame.progress.show_label) return;

  const count = Math.max(1, Math.round(sectionCount));
  const authored = headerCount(progressCounter, headerScreen?.step ?? 1, count, headerScreen?.counter_number);
  const { current, total } = authored ?? { current: 1, total: count };
  const stepText = `Step ${current} of ${total}`;
  const numeric = progressCounter.format === "number";
  const side = progressCounter.side === "left" ? "left" : "right";
  const bandClass = `lg-frame-header--counter-${side}`;
  const band = `.${bandClass}`;
  const counter = ".lg-frame-header-counter";
  const grid = headerGrid(false, side, frame.header.logo_align === "center");
  // render.ts updateProgress stamps both attributes and sends its step wording to the label if present.
  const label = numeric ? '<span data-lg-progress-label hidden></span>' : stepText;
  const html = `<span class="lg-frame-header-counter lg-progress-text" data-lg-progress data-mode="step"` +
    ` data-lg-progress-current="${current}" data-lg-progress-total="${total}" role="progressbar" aria-label="Progress"` +
    ` aria-valuemin="0" aria-valuenow="${current}" aria-valuemax="${total}" aria-valuetext="${stepText}">${label}</span>`;

  const hiddenCounter = progressCounter.hide_on.length
    // Once Counter + bar is mounted, its region follows the engine's current section even on a multi-section page.
    ? `#lg-funnel-root:not(:has(.lg-frame-progress--dyn_counter [data-lg-dyn-counter])):has(${shownScreens(progressCounter.hide_on)}) ${counter},` +
      `#lg-funnel-root:has(.lg-frame-progress--dyn_counter[hidden]) ${counter}{display:none}`
    : "";
  const width = frame.section_slot.max_width_px;
  const maxWidth = isFramePixelCount(width, 1) ? width + "px" : design.content.maxWidth;
  const style = `<style>${band}{display:grid;grid-template:${grid};background-color:${design.header.backgroundColor};` +
    `max-width:${maxWidth};width:100%;margin-inline:auto;box-sizing:border-box}` +
    `${band}>*{grid-column:1/-1}${band}>.lg-header,${band}>.lg-frame-logo-fallback{grid-area:logo;min-width:0}` +
    `${band}>${counter}{grid-area:counter;align-self:center;justify-self:${side === "left" ? "start" : "end"};margin:0;padding:0 1rem;white-space:nowrap}` +
    (numeric ? `${band}>${counter}::before{content:attr(data-lg-progress-current) " / " attr(data-lg-progress-total)}` : "") +
    // The Counter + bar pack draws its number inside this child (l6/client/progress.ts:101). Keep the bar.
    `#lg-funnel-root .lg-frame-progress--dyn_counter [data-lg-dyn-counter]{display:none}` +
    hiddenCounter + "</style>";
  return { bandClass, style, html, side: progressCounter.side ?? "right" };
}

// W3: back.position "in_header" puts the back region first in the header row, in its own grid column at the
// start; the logo keeps its place and a header counter keeps the far side. Emitted only for that position.
function headerBackStyle(counterSide: CounterSide, centered: boolean): string {
  const band = ".lg-frame-header.lg-frame-header--back";
  return `<style>${band}{display:grid;grid-template:${headerGrid(true, counterSide, centered)};align-items:center}` +
    `${band}>*{grid-column:1/-1}${band}>.lg-frame-back{grid-area:back;justify-self:start;margin:0;max-width:none}` +
    `${band}>.lg-header,${band}>.lg-frame-logo-fallback{grid-area:logo;min-width:0}` +
    `${band}>.lg-frame-header-counter{grid-area:counter}` +
    // The engine hides Back on the first screen; the logo stays where it is.
    `${band}>.lg-frame-back .lg-back[hidden]{display:inline-flex;visibility:hidden}</style>`;
}

// Only frames opting in get the compact row. Extras keep their own space below the logo.
function headerRowStyle(
  { frame, headerScreen }: RenderQuoteFrameInput, design: DefaultFunnelDesign, back: boolean, side: CounterSide,
): string {
  const band = "#lg-funnel-root .lg-frame-header";
  const height = frame.header.row_height_px;
  let css = "";
  if (isFramePixelCount(height, HEADER_ROW_MIN_PX)) {
    const width = frame.section_slot.max_width_px;
    const maxWidth = isFramePixelCount(width, 1) ? width + "px" : design.content.maxWidth;
    css += `${band}{min-height:${height}px;max-width:${maxWidth};width:100%;margin-inline:auto;box-sizing:border-box}` +
      `${band}>.lg-header{min-height:${height}px;padding-block:0;box-shadow:none;box-sizing:border-box}` +
      `${band}>.lg-header,${band}>.lg-frame-back,${band}>.lg-frame-header-counter{padding-inline:1rem}` +
      `${band} .lg-logo-img{max-width:100%}` +
      `${band}+.lg-frame-progress{margin-top:0;padding-top:0}`;
    if (height < 44) {
      // The large logo and Back button can each be 44px tall, even while Back is invisible.
      css += `${band} .lg-logo-img{max-height:${height}px!important}`;
      if (back) {
        const round = frame.back.style === "round_icon";
        const size = round ? Math.min(height, 36) : height;
        css += `:where(${band})>.lg-frame-back{display:flex;align-items:center}` +
          `${band}>.lg-frame-back .lg-back{min-height:${size}px;max-height:${size}px;box-sizing:border-box}`;
        if (round) css += `${band}>.lg-frame-back--round_icon .lg-back{max-width:${size}px}`;
      }
    }
    if (frame.progress.width === "content") css += `${band}+.lg-frame-progress{padding-inline:1rem}`;
  }
  if (headerScreen?.hasAlignment || headerScreen?.logo_align) {
    // The pack changes the attribute on entry, including Back. No attribute
    // means the theme applies again, even on an unconfigured screen.
    for (const align of ["left", "center", "right"]) {
      const selector = `${band}[data-lg-logo-align="${align}"]`;
      const justify = align === "center" ? "center" : align === "left" ? "flex-start" : "flex-end";
      css += `${selector} .lg-header-inner{justify-content:${justify}}`;
      if (back || side) css += `${selector}{grid-template:${headerGrid(back, side, align === "center")}}`;
    }
    css += `${band}:is(.lg-frame-header--left,[data-lg-logo-align="left"])>.lg-frame-back:has(.lg-back[hidden]){display:none}`;
  }
  // The script-free Studio canvas never receives screenEnter or setBackVisible.
  if (headerScreen?.staticPreview && (css || frame.back.style === "arrow_only" || frame.header.brand_name_mode)) {
    if (headerScreen.header === "hide") css += `${band}{display:none}`;
    else if (headerScreen.logo === "hide") css += `${band}>:is(.lg-header,.lg-frame-logo-fallback){display:none}`;
    if (headerScreen.step === 1 || headerScreen.back_button === "hide") css += "#lg-funnel-root .lg-frame-back{display:none}";
  }
  return css ? `<style>${css}</style>` : "";
}

function renderHeaderRegion(
  input: RenderQuoteFrameInput, design: DefaultFunnelDesign, branding: SiteBranding | null, backHtml = "",
): string {
  const { frame, effectiveTokens } = input;
  const h = frame.header;
  if (!h.enabled) return "";
  // P15: "No logo" draws neither the image nor the fallback mark; logo_alt replaces the image's alt text.
  const showLogo = h.logo_source !== "none";
  const logoProps = logoNodeProps(h, branding);
  const accessibleLogo = logoProps.logoUrl !== undefined && h.logo_alt !== undefined ? { ...logoProps, siteName: h.logo_alt } : logoProps;
  const heights = { s: 24, m: funnelImagePixels(design.headerBar.logoMaxHeight, 32), l: 44 };
  let logo = !showLogo ? "" :
    logoProps.logoUrl !== undefined
      ? renderHeaderLogo(
          { ...frameNode("HeaderLogo", "frame_logo", accessibleLogo), logoDimensions: branding?.logoDimensions }, design,
          heights[h.logo_size], heights[frame.mobile.logo_size ?? h.logo_size],
        )
      : renderLogoFallbackChip(input.adminPreview === true, input.siteSettingsHref ?? null);
  const brandName = h.brand_name_mode === "none" ? "" :
    renderHeaderBrandName(h.brand_name ?? (h.brand_name_mode === "show" ? "" : undefined), branding, logoProps);
  if (brandName !== "") {
    // Insert into HeaderLogo's flex row after its complete image or picture.
    // The fallback has no header shell. Keep its chip and settings link together.
    logo = showLogo && logoProps.logoUrl !== undefined
      ? logo.replace("</div></header>", () => brandName + "</div></header>")
      : `<div class="lg-header"><div class="lg-header-inner">${logo ? `<div>${logo}</div>` : ""}${brandName}</div></div>`;
  }
  const extras: string[] = [];
  const tagline = h.tagline_source === "site" ? branding?.tagline : h.tagline;
  if (isNonEmptyStr(tagline)) {
    extras.push(`<p class="lg-frame-tagline">${escapeHtml(tagline)}</p>`);
  }
  if (h.secure_badge.enabled) {
    const text =
      h.secure_badge.text !== null && h.secure_badge.text.trim() !== ""
        ? { text: h.secure_badge.text }
        : {};
    extras.push(renderSecureFormBadge(frameNode("SecureFormBadge", "frame_secure", text), design));
  }
  const cta = renderHeaderCta(h.cta);
  if (cta !== "") extras.push(cta);
  // §11.4 location "header" = link in header; header.disclosure_link is the
  // §4.4 independent header toggle (adds the link when the panel lives
  // elsewhere). Both reuse the DisclosureLink preset, stamped as the
  // disclosure region for canvas selection.
  // OWNER 2026-08-23 — same "no text, no link" guard as the top_bar/modal legs
  // (see their comment): a header disclosure link that opens an empty panel is
  // the defect he reported, not a feature.
  if (
    frame.disclosure.enabled &&
    frame.disclosure.text.trim() !== "" &&
    (frame.disclosure.location === "header" || h.disclosure_link)
  ) {
    extras.push(
      `<span class="lg-frame-header-disclosure" data-frame-region="disclosure">` +
        disclosureNode(frame.disclosure, design) +
        `</span>`,
    );
  }
  const extrasHtml = extras.length > 0 ? `<div class="lg-frame-header-extras">${extras.join("")}</div>` : "";
  // Round-4 P5a (10C / A-6): a header_right CTA rides its OWN right-aligned
  // container (styles.ts) so it no longer inherits the hard-centered extras band;
  // the extras band itself now respects logo_align (styles.ts). ABSENT (no
  // header_right cta_slots) → headerRightHtml is "" and the class is unchanged.
  const headerRight = renderCtasAtSlot(frame, "header_right");
  const headerRightHtml = headerRight !== "" ? `<div class="lg-frame-header-right">${headerRight}</div>` : "";
  const counter = renderHeaderCounter(input, design);
  const classes =
    `lg-frame-header lg-frame-header--${h.logo_align} lg-frame-header--logo-${h.logo_size}` +
    (counter ? ` ${counter.bandClass}` : "") +
    (headerRight !== "" ? " lg-frame-header--has-right" : "") +
    (backHtml !== "" ? " lg-frame-header--back" : "") +
    (h.sticky ? " lg-frame-header--sticky" : " lg-frame-header--static");
  const brandStyle = brandName !== "" ? renderHeaderBrandNameStyle(h, design) : "";
  const backStyle = backHtml !== ""
    ? headerBackStyle(counter?.side, h.logo_align === "center")
    : "";
  const align = input.headerScreen?.logo_align;
  const slots = input.headerSlots;
  return brandStyle + (counter?.style ?? "") + backStyle + headerRowStyle(input, design, !!backHtml, counter?.side) +
    region(TEMPLATE_HEADER_REGION[frame.template], classes, (slots?.left ?? "") + backHtml + logo + (counter?.html ?? "") +
      (slots?.centre ?? "") + extrasHtml + headerRightHtml + (slots?.right ?? ""),
      align ? ` data-lg-logo-align="${escapeHtml(align)}"` : "");
}

// 11 §11.1 progress — rendered ONCE at frame_config.progress.position; style
// bar/dots/numbered/percent maps to renderProgressBar/renderStepIndicator with
// config-derived props. Exactly one frame-owned engine mount for every
// non-hidden style:
//   bar/numbered → the ProgressBar preset root ([data-lg-progress]
//     data-mode="step", aria-valuemax = the variant section count; `bar`
//     hides the auto step label via the --no-label chrome rule unless
//     show_label; `numbered` IS the label, always shown);
//   percent      → ProgressBar percent mode (initial width/aria derived from
//     step 1 of sectionCount; label only when show_label);
//   dots         → the StepIndicator preset renders the visual (it carries no
//     engine hook of its own), so the REGION WRAPPER carries the mount
//     (data-lg-progress data-mode="step") plus a hidden
//     [data-lg-progress-label] sink — the CURRENT engine's updateProgress
//     then stamps aria/data + writes its text into the hidden sink instead of
//     wiping the dots (render.ts falls back to el.textContent only when a
//     mount has neither bar nor label). Engine-driven dot advancement is the
//     integration slice's engine-audit leg (11 §11.6).
function renderProgressRegion(
  frame: EffectiveFrameConfig,
  design: DefaultFunnelDesign,
  sectionCount: number,
  branding: SiteBranding | null,
  // Gap-fix G row 1: back.position "beside_progress" - the back region opens
  // the progress row. "" (every other position) leaves this region's markup
  // byte-identical.
  leadBackHtml = "",
  track?: string,
  hiddenOn: string[] = [],
): string {
  const p = frame.progress;
  if (p.style === "hidden") return "";
  const styleKey = escapeHtml(p.style);
  const total = Math.max(1, Math.round(sectionCount));
  let classes =
    `lg-frame-progress lg-frame-progress--${styleKey} lg-frame-progress--w-${p.width}` +
    ` lg-frame-progress--th-${p.thickness} lg-frame-progress--role-${p.color_role}`;
  // Round-4 P5a (10D): optional alignment of the unit within its width band.
  if (isFunnelColour(p.label_active)) classes += ` lg-frame-progress--active-${p.label_active}`;
  if (isFunnelColour(p.label_upcoming)) classes += ` lg-frame-progress--upcoming-${p.label_upcoming}`;
  if (p.align !== undefined) classes += ` lg-frame-progress--align-${p.align}`;
  let inner: string;
  let hookAttrs = "";
  // R2 P8 (M1, re-measured): the three align values DO emit three distinct
  // classes, but the only rules keyed on them are `text-align:left|right`
  // (default-funnel/styles.ts), which move the LABEL TEXT and cannot move the
  // track — `.lg-frame-progress--w-content` centres the unit with
  // `margin-left/right:auto`, and text-align has no effect on that block box.
  // The band's own margins are per-instance layout, so they ride the SAME
  // inline style attribute this region already uses for the icon URL (a rule
  // in the shared sheet would have to fight the width-band rule's specificity
  // for a value only this element can know). `center` keeps emitting nothing —
  // it IS the width-band default, so every stored config renders as before.
  const alignMargins = p.align === "left" ? "margin-left:0;margin-right:auto" : p.align === "right" ? "margin-left:auto;margin-right:0" : "";
  // Every per-instance declaration this region needs (the icon image URL and
  // the alignment margins) joins ONE style attribute — two `style=` attributes
  // on one element would silently drop the second.
  const styleDecls: string[] = [];
  if (registeredFrameProgressStyle(p.style)) {
    // Read by both drawers of the steps (l6/client/progress.ts, l6/progress-preview.ts).
    if (styleKey === "dyn_sections" && p.show_step_names === false) classes += " lg-frame-progress--no-label";
    inner = `<div class="lg-progress" data-lg-dyn-progress="${styleKey}"></div>`;
  } else if (p.style === "dots") {
    // Round-4 P5a label honesty: the label sink is hidden ONLY when !show_label
    // (dots stop force-hiding). Default (show_label false) stays byte-identical.
    inner =
      renderStepIndicator(
        frameNode("StepIndicator", "frame_progress", { steps: total, current: 1 }),
        design,
      ) +
      `<span class="lg-frame-progress-label" data-lg-progress-label${p.show_label ? "" : " hidden"}></span>`;
    hookAttrs = ` data-lg-progress data-mode="step"`;
  } else if (p.style === "numbered") {
    // Round-4 P5a (B-4.7): numbered is no longer a fake alias of bar — it renders
    // REAL numbered step circles (advanced live by the engine's .lg-step pass)
    // plus a visible "Step 1 of N" label (the pinned label + aria come from
    // here). data-mode="step" on the region wrapper is the single engine mount.
    inner =
      renderNumberedIndicator(total, 1) +
      `<div class="lg-progress-text lg-frame-progress-label" data-lg-progress-label>Step 1 of ${total}</div>`;
    hookAttrs = ` data-lg-progress data-mode="step"`;
    // R2 P8 F1 (M1) — RULED, and the ruling is "leave this renderer alone".
    // Re-measured: "Show label" ON and OFF render byte-identically for
    // `numbered` alone (sha 1038b0777ceb both, 3 sections; bar/dots/percent/
    // icon_on_track all honour the switch). The label is unconditional HERE
    // because the numbered step label IS the style — pinned by
    // test/leadgen-frame-progress-back.test.ts:98 ('"numbered" always shows the
    // step label (that IS the style)'), on the DEFAULT config, where show_label
    // is false. So a switch that removes it is a control that cannot be
    // coherently honoured, and §4 R3's corollary says such a control must not
    // be OFFERED: quotes-tabs/templates.ts now hides "Show label" for
    // `numbered` exactly as it hides "Marker icon" for the non-icon styles.
    // Nothing about this render changes; the dead control is gone from the UI.
  } else if (p.style === "percent") {
    const pct = Math.round((1 / total) * 100);
    const props: Record<string, unknown> = { mode: "percent", percent: pct };
    if (p.show_label) props["label"] = `${pct}%`;
    inner = renderProgressBar(frameNode("ProgressBar", "frame_progress", props), design);
  } else {
    // bar | icon_on_track — step semantics carry the section-order total; the
    // icon thumb riding the fill edge is a CSS pseudo-element pair on the fill
    // (styles.ts), so the ProgressBar markup here is byte-identical for both
    // styles and the ENGINE's existing `bar.style.width` write is what makes
    // the mark travel — zero added runtime bytes, and quotes-handlers.ts's
    // exact-substring advanceFrameProgress swap keeps matching unchanged.
    inner = renderProgressBar(
      frameNode("ProgressBar", "frame_progress", { mode: "step", step: 1, totalSteps: total }),
      design,
    );
    if ((p.style === "bar" || p.style === "icon_on_track") && !p.show_label) {
      classes += " lg-frame-progress--no-label";
    }
    if (p.style === "icon_on_track") {
      // R2 P7 (owner #D2: "where is the icon on track??? how do I define it????")
      // — WHICH mark rides the track is authored in the I·Progress panel. The
      // chosen glyph rides as a region class styles.ts paints; `site_logo`
      // additionally needs the per-site image URL, which no static rule can
      // know, so it rides as a custom property on this same region element.
      //
      // R2 P8 F1 (M1/R7, the SAME owner sentence) — `custom` is the operator's
      // OWN picked image (progress.icon_media_id, resolved through the canonical
      // mediaUrl prefixer every other media ref on this frame uses). It rides
      // the EXACT path site_logo rides: same custom property, same pseudo pair
      // (styles.ts emits that pair for both ids from one loop), same fail-safe.
      // Only the URL's source differs, so there is one mark renderer, not two.
      const icon: FrameProgressIconId = p.icon ?? "dot";
      classes += ` lg-frame-progress--icon-${icon}`;
      if (icon === "site_logo" || icon === "custom") {
        const url = icon === "site_logo" ? brandingMarkUrl(branding) : cssSafeMarkUrl(mediaUrl(p.icon_media_id ?? null));
        // No resolvable mark → fall back to the plain thumb rather than emit an
        // empty url() (a blank marker is worse than the default dot). An
        // operator who picks "My own image" and never picks the image therefore
        // sees the pre-P7 dot, never an empty hole.
        if (url === null) classes = classes.replace(` lg-frame-progress--icon-${icon}`, " lg-frame-progress--icon-dot");
        else styleDecls.push(`--lg-progress-icon-url:url(&quot;${escapeHtml(url)}&quot;)`);
      }
    }
  }
  if (alignMargins !== "") styleDecls.push(alignMargins);
  if (styleDecls.length > 0) hookAttrs += ` style="${styleDecls.join(";")}"`;
  if (leadBackHtml !== "") {
    classes += " lg-frame-progress--with-back";
    inner = leadBackHtml + `<div class="lg-frame-progress-main">${inner}</div>`;
  }
  // Gap-fix G2 row 2: "Stick progress row". Absent/false adds nothing, so
  // every stored config keeps its bytes (rule: renderProgressStickyStyle).
  if (p.sticky === true) classes += " lg-frame-progress--sticky";
  // Thin bar has no progress pack. Use the same palette names, current text colour and literal hex.
  if (p.style === "bar" && isVisualColour(track)) {
    const paint = track === "text" ? "currentColor" : track.startsWith("#") ? track : `var(--lg-${track})`;
    inner += `<style>#lg-funnel-root .lg-frame-progress--bar .lg-progress-track{background-color:${paint}}</style>`;
  }
  const fill = ownColourHex(p.color_role);
  if (fill && !registeredFrameProgressStyle(p.style)) {
    const scope = "#lg-funnel-root .lg-frame-progress";
    const marker = p.style === "icon_on_track" && !/lg-frame-progress--icon-(site_logo|custom)\b/.test(classes)
      ? `,${scope} .lg-progress-fill::after` : "";
    inner += `<style>${scope} .lg-progress-fill${marker}{background-color:${fill}!important}` +
      `${scope} .lg-step[data-active]{background:${fill};border-color:${fill};color:${ownColourInk(p.color_role)}}</style>`;
  }
  // A phone position makes the page a flex column (styles.ts, mobile.progress_position), where a row centred with
  // automatic margins shrinks to its content: the bar has none and vanished. Only this row is widened: the header, Back and
  // the footer of such a page stay where they stand today.
  if (mobileFrameClasses(frame).includes(" lg-frame--m-progress-")) {
    inner += `<style>@media (max-width: ${design.breakpoints.mobileMax}){#lg-funnel-root>.lg-frame-progress{width:100%;box-sizing:border-box}}</style>`;
  }
  // The script-drawn styles hide themselves (l6/client/progress.ts). As there, a showing Back beside the bar stays.
  if (hiddenOn.length && !registeredFrameProgressStyle(p.style)) {
    const row = `#lg-funnel-root:has(${shownScreens(hiddenOn)}) .lg-frame-progress`;
    inner += `<style>${row}${leadBackHtml ? `:not(:has(.lg-back:not([hidden]))),${row}>.lg-frame-progress-main` : ""}{display:none!important}</style>`;
  }
  return region("progress", classes, inner, hookAttrs);
}

// R2 P7 — the site mark the `site_logo` progress icon rides. Deliberately
// STRICTER than the header ladder's isSafeUrl gate: this value is interpolated
// into a CSS `url("…")` token, so any character that could terminate the
// string/declaration (quote, parenthesis, backslash, semicolon, brace, control
// char, whitespace) disqualifies the URL outright instead of being escaped —
// escapeHtml protects the ATTRIBUTE, this protects the STYLESHEET.
const CSS_URL_SAFE_RE = /^(?:https?:\/\/|\/)[^"'()\\;{}<>\s]+$/;
// R2 P8 F1: the one gate BOTH mark sources pass through, so the operator's own
// image can never reach the stylesheet under weaker rules than the site's.
function cssSafeMarkUrl(url: string | null): string | null {
  return url !== null && CSS_URL_SAFE_RE.test(url) ? url : null;
}
function brandingMarkUrl(branding: SiteBranding | null): string | null {
  if (branding === null) return null;
  return cssSafeMarkUrl(branding.logo_url);
}

const BACK_ROUND_CHEVRON_SVG =
  '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18" fill="none"><path d="M11 4L6 9L11 14" ' +
  'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

// Only the browser knows whether the page opens with Back. This line stands right behind the button and decides before
// the first paint as the engine does (engine.ts historyFallbackArmed and setBackVisible): this funnel's saved visit has
// a screen to go back to, or, with history_fallback, the visitor came from a page of this site. Then it takes itself
// off the page. The funnel's public id (lgn_…) is all that is written into it, and only letters, digits, _ and -: with any
// other id the line keeps ID_ON_ROOT and reads it from the page. Every byte rides on every visitor page:
// CAME_FROM_HERE stands only on a page with history_fallback, and stays outside the storage's reach: when it is true the
// storage isn't read, and it can't throw (a referrer is "" or a whole address, so the site's own starts with origin + "/").
// A funnel that remembers its visitors adds BACK_REMEMBERED: in a tab without a visit of its own the visit is restored
// from this browser's saved one (l12/client/progress.ts restoreBeforeBoot), found by the order of screens on the tag.
const CAME_FROM_HERE = 'document.referrer.startsWith(location.origin+"/")||';
const ID_ON_ROOT = '\'+s.closest("#lg-funnel-root").dataset.funnelVariantId+\'';
const BACK_FIRST_PAINT = "<script>{let s=document.currentScript,v;try{v=" + CAME_FROM_HERE +
  'Object.values(sessionStorage).some(x=>x.includes(\'"funnel_variant_id":"' + ID_ON_ROOT + '"\')&&/"back_stack":\\[\\d/.test(x))}catch{}' +
  's.previousSibling.hidden=!v;s.remove()}</script>';
const BACK_REMEMBERED =
  'try{let d=s.closest("#lg-funnel-root").dataset,o=\'"section_order_hash":"\'+s.dataset.order+\'"\',e=localStorage.getItem("lgd:p:"+d.quoteId);' +
  'v=v||!Object.values(sessionStorage).some(x=>x.includes(o))&&e.includes(o)&&(e=JSON.parse(e)).exp>Date.now()&&' +
  'e.v.tuple.content_version==d.contentVersion&&e.v.back_stack.length>0}catch{}';
// A funnel with links to a screen has backLinked in its place: such a link gives the visit it opens a screen to go back to.
// If it doesn't remember its visitors, only such a link brings a saved visit back.
const backLinked = (remembers: boolean): string =>
  'try{let d=s.closest("#lg-funnel-root").dataset,o=\'"section_order_hash":"\'+s.dataset.order+\'"\',e,' +
  'k=JSON.parse(s.dataset.links)[new URLSearchParams(location.search).get("lg_screen")];' +
  'v=v||!Object.values(sessionStorage).some(x=>x.includes(o))&&(k===1||(e=localStorage.getItem("lgd:p:"+d.quoteId)).includes(o)&&' +
  '(e=JSON.parse(e)).exp>Date.now()&&e.v.tuple.content_version==d.contentVersion&&' + (remembers ? "(k===0||e.v.back_stack.length>0)" : "k===0") + ')}catch{}';
const withId = (line: string, variantId: string): string => /^[A-Za-z0-9_-]+$/.test(variantId) ? line.replace(ID_ON_ROOT, variantId) : line;
const backFirstPaint = (line: string, remembered?: string, links?: ScreenLinks): string => remembered === undefined ? line
  : line.replace("<script>", () => `<script data-order="${escapeHtml(remembered)}"${links ? ` data-links="${escapeHtml(JSON.stringify(links.by))}"` : ""}>`)
    .replace("s.previousSibling", () => (links ? backLinked(links.remembers) : BACK_REMEMBERED) + "s.previousSibling");

// 11 §11.2 back — one affordance per frame_config.back; the BackButton preset
// emits the engine's [data-lg-back] hook. On the visitor's page BACK_FIRST_PAINT
// opens it in the state setBackVisible will give it, so nothing moves when the
// engine starts.
// history_fallback rides as a data attribute for the engine's additive tweak.
function renderBackRegion(frame: EffectiveFrameConfig, tokens: EffectiveTokens, variantId: string, visitorPage = false, remembered?: string, links?: ScreenLinks): string {
  const { back, background, footer, progress } = frame;
  if (back.style === "hidden") return "";
  const { design } = tokens;
  let surface;
  if (followTheme(tokens)) {
    // Even in_card is outside the question card. The frame's background
    // layer shows through unless the containing region paints its own fill.
    const role = background.style === "flat" ? pageColour(background.role) : "brand_primary";
    const backgrounds = [baseTokenForRole(design, role)];
    if (back.position === "beside_progress" && progress.style !== "hidden" && progress.sticky) {
      backgrounds.push(design.page.backgroundColor);
    }
    if (back.position === "footer" && footer.enabled && footer.show_on !== "never" &&
        (footer.blocks?.length || footer.palette_scope || footer.typography_scope)) {
      const palette = themeFooterPalette(tokens.roles, footer.palette_scope);
      backgrounds.push(baseTokenForRole(design, palette.background));
    }
    surface = { backgrounds, roles: tokens.roles, cardFilled: back.style === "button" || back.style === "round_icon" };
  }
  const arrowOnly = back.style === "arrow_only" || (back.style === "icon_text" && !back.label.trim());
  // Round icons already hide the original label via CSS. Only omit its
  // markup when the operator explicitly cleared it, retaining an accessible name.
  const round = back.style === "round_icon" && !back.label.trim() && registeredFrameProgressStyle(progress.style);
  let btn = renderBackButton(frameNode("BackButton", "frame_back", { label: back.label }), design, surface, round ? "round" : arrowOnly);
  if (back.style === "round_icon") btn = btn.replace(/<\/button>$/, `${BACK_ROUND_CHEVRON_SVG}</button>`);
  if (visitorPage) btn += backFirstPaint(withId(back.history_fallback ? BACK_FIRST_PAINT : BACK_FIRST_PAINT.replace(CAME_FROM_HERE, ""), variantId), remembered, links);
  const classes = `lg-frame-back lg-frame-back--${back.style} lg-frame-back--pos-${back.position}`;
  return region("back", classes, btn, ` data-history-fallback="${back.history_fallback ? "true" : "false"}"`);
}

// Gap-fix G row 1 - the rules behind the two additive back values, emitted
// once per frame and ONLY when the frame uses one of them (styles.ts
// frameBackExtrasRules). Scoped to the frame root's id so they out-rank the
// shared sheet's `.lg-back` rules. "" for every existing frame.
function renderBackExtrasStyle(frame: EffectiveFrameConfig, design: DefaultFunnelDesign): string {
  const back = frame.back;
  if (back.style === "hidden") return "";
  const use = {
    roundIcon: back.style === "round_icon",
    besideProgress: back.position === "beside_progress" && frame.progress.style !== "hidden",
  };
  const arrow = back.style === "arrow_only"
    ? "#lg-funnel-root .lg-frame-back--arrow_only .lg-back{min-width:44px;line-height:1}" : "";
  if (!use.roundIcon && !use.besideProgress && !arrow) return "";
  return `<style>${frameBackExtrasRules("#lg-funnel-root", design, use).join("")}${arrow}</style>`;
}

// Gap-fix G2 row 2 - the "Stick progress row" rule, emitted once per frame
// and ONLY when the frame sets progress.sticky and shows a progress row
// (styles.ts frameProgressStickyRules). "" for every existing frame.
function renderProgressStickyStyle(frame: EffectiveFrameConfig, design: DefaultFunnelDesign): string {
  if (frame.progress.sticky !== true || frame.progress.style === "hidden") return "";
  return `<style>${frameProgressStickyRules("#lg-funnel-root", design).join("")}</style>`;
}

// 11 §11.3 trust strip — LogoStrip preset over the config logos (media_ids
// resolved through the canonical mediaUrl prefixer; alt REQUIRED per §3.3).
// source:"site_logo_set" renders from the SiteBranding projection's
// trust_logos (the additive `site_settings.trust_logo_media_ids` list, urls
// pre-resolved by the SAME mediaUrl helper in branding.ts). AUTHORING CAVEAT:
// that settings list carries media ids ONLY — no alt copy — so alt text falls
// back to "<site name> logo <n>"; operators who need real alt copy use
// source:"manual" (alt REQUIRED there, §3.3). An absent/null/empty projection
// renders nothing — never a broken strip (unchanged fail-safe).
function trustStripLogos(t: FrameTrustStripConfig, branding: SiteBranding | null) {
  const siteMark =
    branding !== null && branding.site_name.trim() !== "" ? branding.site_name : CMS_FALLBACK_LOGO_TEXT;
  return t.source === "manual"
    ? t.logos
        .map((l) => ({ mediaId: mediaUrl(l.media_id), alt: l.alt }))
        .filter((l): l is { mediaId: string; alt: string } => l.mediaId !== null)
    : (branding?.trust_logos ?? []).map((l, i) => ({
        mediaId: l.url,
        alt: `${siteMark} logo ${i + 1}`,
      }));
}

function renderTrustStripRegion(
  t: FrameTrustStripConfig,
  design: DefaultFunnelDesign,
  branding: SiteBranding | null,
): string {
  if (!t.enabled) return "";
  const logos = trustStripLogos(t, branding);
  if (logos.length === 0) return "";
  const strip = renderLogoStrip({
    ...frameNode("LogoStrip", "frame_trust", { logos }), logoDimensions: branding?.logoDimensions,
  }, design);
  const classes = `lg-frame-trust lg-frame-trust--${t.mobile} lg-frame-trust--pos-${t.placement}`;
  return region("trust_strip", classes, strip);
}

// 11 §11.3 benefit bar — icon/text pairs are exactly the TrustBar preset's
// structured items (C7: same renderers, scope disambiguated by labeling).
function renderBenefitRegion(b: FrameBenefitBarConfig, design: DefaultFunnelDesign): string {
  if (!b.enabled || b.items.length === 0) return "";
  const bar = renderTrustBar(
    frameNode("TrustBar", "frame_benefit", { items: b.items.map((i) => ({ icon: i.icon, text: i.text })) }),
    design,
  );
  return region("benefit_bar", `lg-frame-benefit lg-frame-benefit--pos-${b.placement}`, bar);
}

// §10.2 footer logo (footer.show_logo): the site's image mark, else its text
// mark, else the CMS mark — frame chrome (FooterBar has no logo slot).
function renderFooterLogo(branding: SiteBranding | null, height: number): string {
  if (branding !== null && branding.logo_url !== null && branding.logo_url !== "") {
    const width = logoWidth(branding.logo_url, height, branding.logoDimensions);
    return `<img class="lg-frame-footer-logo" ${funnelImageAttrs(branding.logo_url, branding.site_name, width, height)} loading="lazy" decoding="async">`;
  }
  const mark = branding !== null && branding.site_name.trim() !== "" ? branding.site_name : CMS_FALLBACK_LOGO_TEXT;
  return `<span class="lg-frame-footer-logo-text">${escapeHtml(mark)}</span>`;
}

// 11 §11.3 footer — the FooterBar preset over config-derived props.
// links_source:"site" renders siteBranding.legal_links; a missing/empty
// source OMITS the links group (never empty anchors, 10 §10.2). show_on rides
// as a data attribute + class ("never" renders nothing at all). `extraInner`
// carries the footer-placed sub-regions (trust strip / disclosure text /
// back link).
//
// SSR visibility bake (DEV-57): the rendered page IS step 1, so the engine's
// step-1 verdict is baked into the markup — show_on:"final" arrives `hidden`
// whenever the funnel has more than one Section (step 1 is never final);
// a single-Section funnel's step 1 IS final, so it stays visible.
// show_on:"first"/"all" stay visible (step 1 IS first). Without the bake a
// "final" footer flashes until hydration and shows permanently with JS off.
// The engine (render.ts updateFooterVisibility) re-derives visibility on
// every step change exactly as before.
function renderFooterRegion(
  frame: EffectiveFrameConfig,
  design: DefaultFunnelDesign,
  branding: SiteBranding | null,
  extraInner: string,
  sectionCount: number,
  themePalette?: FrameFooterConfig["palette_scope"],
): string {
  const f = frame.footer;
  if (!f.enabled || f.show_on === "never") return "";
  // Round-4 P5a (10H) footer v2: when blocks/scope are authored, render the block
  // model with its own palette/typography scope. ABSENT → the legacy FooterBar
  // composition below is byte-identical.
  if ((f.blocks ?? []).length > 0 || f.palette_scope !== undefined || f.typography_scope !== undefined) {
    return renderFooterV2(frame, design, branding, extraInner, sectionCount, footerScopeStyle(f, themePalette));
  }
  const hideMobile = f.hide_on_mobile || frame.mobile.hide_footer === true;
  const classes =
    `lg-frame-footer lg-frame-footer--show-${f.show_on}` + (hideMobile ? " lg-frame-footer--m-hide" : "");
  const bakedHidden = f.show_on === "final" && sectionCount > 1 ? " hidden" : "";
  return region(
    "footer",
    classes,
    renderFooterLegacyInner(f, design, branding) + extraInner,
    ` data-show-on="${f.show_on}"${bakedHidden}${themePalette ? footerScopeStyle(f, themePalette) : ""}`,
  );
}

// R2 P7 owner defect B3 — the footer's LEGACY composition (optional §10.2 logo
// + the FooterBar preset over trust_text / links / description), extracted
// VERBATIM from renderFooterRegion so BOTH footer render paths compose the
// SAME content. Owner A.2 asks the footer to "use different color, font and
// sizes then the main template"; a typography or palette scope is the control
// that grants that, and it must restyle the footer that is there — never
// replace it with an empty region (see renderFooterV2's own note). Callers
// with neither blocks nor a scope get byte-identical output to pre-fix.
function renderFooterLegacyInner(
  f: FrameFooterConfig,
  design: DefaultFunnelDesign,
  branding: SiteBranding | null,
): string {
  const links = (f.links_source === "site" ? (branding?.legal_links ?? []) : f.links).filter(
    (l) => l.label.trim() !== "" && l.href.trim() !== "",
  );
  const props: Record<string, unknown> = {};
  if (f.trust_text !== null && f.trust_text.trim() !== "") props["trustMessages"] = [f.trust_text];
  if (links.length > 0) props["links"] = links.map((l) => ({ label: l.label, href: l.href }));
  if (f.description !== null && f.description.trim() !== "") props["legalHtml"] = f.description;
  const bar = renderFooterBar(frameNode("FooterBar", "frame_footer", props), design);
  const logo = f.show_logo ? renderFooterLogo(branding, funnelImagePixels(design.logoStrip.logoMaxHeight, 32)) : "";
  return logo + bar;
}

// §3.3 background — the page-background layer, selected by ROLE + STYLE
// classes only (no raw CSS values in markup; the funnelChromeCss frame rules
// resolve each role/style class to token values). An image_media_id renders
// the BackgroundPanel cover-image idiom under the frame's own class.
function renderBackgroundRegion(bg: FrameBackgroundConfig): string {
  let img = "";
  if (bg.image_media_id !== null) {
    const url = mediaUrl(bg.image_media_id);
    if (url !== null) {
      // The fixed layer covers the viewport. CSS owns both axes as it resizes.
      img = `<img class="lg-frame-bg-img" ${fluidImageAttrs(url, "", srcsetWidths(960), "100vw")}` +
        ` width="960" height="540" loading="eager" decoding="async">`;
    }
  }
  // An own colour is a rule like the theme colours', so the phone rule and a screen's own background still win.
  // It sits inside the layer because the editor copies the layer into its Play.
  const role = pageColour(bg.role);
  const own = bg.style === "flat" ? ownColourHex(role) : undefined;
  const rule = own ? `<style>.lg-frame-background.lg-frame-bg-role-${role}{background:${own}}</style>` : "";
  return (
    `<div class="lg-frame-background lg-frame-bg-role-${role} lg-frame-bg-style-${bg.style}"` +
    ` data-frame-region="background" aria-hidden="true">${rule}${img}</div>`
  );
}

// Only the card's padding changes. Its side margins cancel the content inset at each breakpoint.
function renderSlotPaddingStyle(frame: EffectiveFrameConfig): string {
  if (frame.section_slot.padding !== "none") return "";
  return "<style>#lg-funnel-root .lg-frame-slot--pad-none .lg-question-card{padding:0}</style>";
}

function renderSlotSizeStyle(frame: EffectiveFrameConfig, design: DefaultFunnelDesign): string {
  const width = frame.section_slot.max_width_px;
  const margin = frame.mobile.side_margin_px;
  const slot = "#lg-funnel-root .lg-frame-slot";
  const content = `${slot} > .lg-content`;
  let rules = "";
  if (isFramePixelCount(width, 1)) {
    // Both the size class on the slot and the cap on the inner main limit the card.
    rules += `@media (min-width: ${design.breakpoints.desktopMin}){` +
      `${slot},${content}{max-width:${width}px}}`;
  }
  if (isFramePixelCount(frame.progress.width_desktop_px, 1) && frame.progress.style !== "hidden") {
    // As strong as the same number stored as a look: a page with its content in the middle sets the row to 100%.
    rules += `@media (min-width: ${design.breakpoints.desktopMin}){` +
      `#lg-funnel-root [data-frame-region="progress"]{width:${frame.progress.width_desktop_px}px!important}}`;
  }
  if (isFramePixelCount(margin, 0)) {
    // Inset the centered slot so the gutter survives the card's padding cancellation.
    rules += `@media (max-width: ${design.breakpoints.mobileMax}){` +
      `${slot}{max-width:calc(100% - 2 * ${margin}px)}` +
      `${content}{padding-left:${margin}px;padding-right:${margin}px}` +
      `${content} .lg-question-card{margin-left:${-margin}px;margin-right:${-margin}px}}`;
  }
  return rules === "" ? "" : `<style>${rules}</style>`;
}

// §3.3 section_slot — the swapped-section area: config classes on the wrapper,
// the engine's data-lg-mount <main> inside it, sectionsHtml UNTOUCHED, the
// [data-lg-banners] mount after the sections exactly as today. in_card chrome
// (progress/back) renders INSIDE the wrapper, OUTSIDE the swapped sections —
// still one mount each (11 §11.1).
function renderSlotRegion(
  frame: EffectiveFrameConfig,
  sectionsHtml: string,
  bannersMountHtml: string,
  inCardChrome: string,
): string {
  const s = frame.section_slot;
  const classes =
    `lg-frame-slot lg-frame-slot--${s.card} lg-frame-slot--w-${s.max_width}` +
    ` lg-frame-slot--pad-${s.padding} lg-frame-slot--off-${s.offset_y}` +
    ` lg-frame-slot--t-${s.transition} lg-frame-slot--align-${s.align}`;
  return region(
    "section_slot",
    classes,
    inCardChrome + '<main class="lg-content" data-lg-mount>' + sectionsHtml + bannersMountHtml + "</main>",
  );
}

// ---------------------------------------------------------------------------
// Round-4 P5a — authorable frame elements v2 (10C/10E/10F/10G/10H). ALL
// server-rendered; ZERO runtime-engine bytes (this module is not in the client
// bundle). Every element renders ONLY when the (optional) config key is
// present, so a pre-P5a frame produces byte-identical markup.
// ---------------------------------------------------------------------------

// Page targeting (10E/10F/10G). `all`/`first` ride the EXISTING engine toggle
// (render.ts updateFooterVisibility selects EVERY [data-show-on] on the root,
// with first = step<=1) — zero new bytes, live-correct. `range`/`list` bake the
// page-1 visibility verdict here and stamp `data-frame-pages` for the follow-on
// engine leg that would compare the current page live (a runtime-owned seam —
// NOT P5a); a first-only range/list also gets data-show-on="first" so it toggles
// live today. When the target excludes page 1 the element bakes `hidden` (safe
// default: never wrongly shown on a cached shell).
function pageTargetGating(pages: FramePageTarget | undefined): { hidden: boolean; attrs: string } {
  if (pages === undefined || pages.mode === "all") return { hidden: false, attrs: "" };
  if (pages.mode === "first") return { hidden: false, attrs: ` data-show-on="first"` };
  const list = pages.mode === "list" && Array.isArray(pages.pages) ? pages.pages : [];
  const from = pages.from ?? 1;
  const to = pages.to ?? 1;
  const includesFirst = pages.mode === "range" ? from <= 1 && to >= 1 : list.indexOf(1) !== -1;
  const firstOnly =
    pages.mode === "range" ? from <= 1 && to <= 1 : list.length === 1 && list[0] === 1;
  const spec = pages.mode === "range" ? `range:${from}-${to}` : `list:${list.join(",")}`;
  const showOn = firstOnly ? ` data-show-on="first"` : "";
  return { hidden: !includesFirst, attrs: ` data-frame-pages="${escapeHtml(spec)}"${showOn}` };
}

// Alignment + typography → token-resolved classes (styles.ts owns the values).
// typography.align (10E) wins over the element-level align when both are set.
function elementClasses(
  base: string,
  align: "left" | "center" | "right" | undefined,
  typo?: FrameTypographyOverride,
): string {
  const a = typo?.align ?? align;
  let cls = base;
  if (a !== undefined) cls += ` lg-frame-el--align-${a}`;
  if (typo?.size !== undefined) cls += ` lg-frame-el--size-${typo.size}`;
  if (typo?.color !== undefined) cls += ` lg-frame-el--color-${typo.color}`;
  return cls;
}

// 10E free-text inline model. SECURITY (adversarial review MAJOR-1, Round-4
// P5a fix): author rich text on `html` (and each list `item` string) flows
// through lib/inline-sanitizer.ts's ALLOWLIST re-serializer — NOT
// editor/sanitize.ts's sanitizeHtml (a strip/blocklist sanitizer the
// reviewer broke live on THIS sink with five payloads; see the module header
// there for the full corpus + root causes). Every item/html string is
// ALWAYS run through the allowlist sanitizer regardless of its apparent
// content — mixing a legitimate tag with an injected dangerous one in the
// SAME string (e.g. `<strong>Free quote</strong><img onerror=...>`) can
// never selectively bypass it the way the old pre-check-then-blocklist
// gate could. Plain copy on `text` is a straight escape (that field is
// contractually never markup). NEVER raw either way.
function frameInlineBody(block: FrameFreeTextBlock): string {
  if (typeof block.html === "string" && block.html.trim() !== "") return sanitizeFrameInlineHtml(block.html);
  return escapeHtml(block.text ?? "");
}
function frameInlineItem(item: string): string {
  return sanitizeFrameInlineHtml(item);
}
function renderFreeTextBlock(block: FrameFreeTextBlock): string {
  if (block.type === "heading") {
    const level = Math.min(6, Math.max(1, Math.trunc(block.level ?? 2)));
    return `<h${level} class="lg-frame-freetext-h">${frameInlineBody(block)}</h${level}>`;
  }
  if (block.type === "list") {
    const style = block.style ?? "unordered";
    const tag = style === "ordered" ? "ol" : "ul";
    const checkCls = style === "check" ? " lg-frame-freetext-list--check" : "";
    const items = Array.isArray(block.items) ? block.items : [];
    const li = items.map((it) => `<li>${frameInlineItem(String(it))}</li>`).join("");
    return `<${tag} class="lg-frame-freetext-list${checkCls}">${li}</${tag}>`;
  }
  return `<p class="lg-frame-freetext-p">${frameInlineBody(block)}</p>`;
}
function renderFreeTextEntry(entry: FrameFreeTextEntry): string {
  const inner = (entry.blocks ?? []).map(renderFreeTextBlock).join("");
  if (inner === "") return "";
  const gating = pageTargetGating(entry.pages);
  const classes = elementClasses("lg-frame-freetext", entry.align, entry.typography);
  // A theme colour saved before has only its class, and .lg-frame-freetext wins over it: that funnel keeps its drawing.
  const role = drawnRole(entry.typography?.color);
  const ink = role ? `var(--lg-role-${role})` : ownColourHex(entry.typography?.color);
  return region(
    "free_text",
    classes,
    inner,
    `${attrKV("data-free-text-id", entry.id)}${ink ? ` style="color:${ink}"` : ""}${gating.attrs}${gating.hidden ? " hidden" : ""}`,
  );
}

// 10F brand-logos — reuses the existing LogoStrip preset (media ids resolved
// through mediaUrl; safe url refs pass straight through — SVG upload pipeline
// is P5c). Desktop row / mobile grid presets are CSS (styles.ts) keyed off the
// layout class. Page targeting + alignment as for free text.
function brandLogoItems(cfg: FrameBrandLogosConfig) {
  // R2 F-2 — CARRY the per-logo `size`. It was saved by the admin's Logo-size
  // select and hydrated back into it, but this map dropped it before
  // renderLogoStrip ever saw it, so the operator's Small/Medium/Large chose
  // nothing. `size` now rides through to the strip's per-image modifier class
  // (presets.ts logoStripLogos); an item with no size is unchanged.
  return (cfg.items ?? [])
    .map((it): { mediaId: string; alt: string; size?: string } | null => {
      const src = isNonEmptyStr(it.media_id)
        ? mediaUrl(it.media_id as string)
        : isNonEmptyStr(it.url)
          ? (it.url as string)
          : null;
      return src === null ? null : { mediaId: src, alt: it.alt, size: it.size };
    })
    .filter((l): l is { mediaId: string; alt: string; size?: string } => l !== null);
}

function renderBrandLogos(cfg: FrameBrandLogosConfig, design: DefaultFunnelDesign, dimensions?: LogoDimensions): string {
  const logos = brandLogoItems(cfg);
  if (logos.length === 0) return "";
  const lazy = cfg.slot !== "above_header" && cfg.slot !== "above_section";
  const strip = renderLogoStrip({
    ...frameNode("LogoStrip", "frame_brand_logos", { logos }), logoDimensions: dimensions,
  }, design, true, lazy);
  const gating = pageTargetGating(cfg.pages);
  const classes = `lg-frame-brand-logos lg-frame-brand-logos--${cfg.layout}` + alignClass(cfg.align);
  return region("brand_logos", classes, strip, `${gating.attrs}${gating.hidden ? " hidden" : ""}`);
}

// 10G trust/benefit rows — authored Tabler-icon + text items, CSS-only hover
// tooltip. A11Y: the tooltip rides a focusable [tabindex="0"] span with a
// title + an aria-describedby target so keyboard + AT users reach it (no JS).
function renderTrustRow(row: FrameTrustRowConfig): string {
  const items = (row.items ?? [])
    .map((it, i) => {
      const svg = leadgenIconSvg(it.icon, 20);
      const iconHtml = svg !== "" ? `<span class="lg-frame-trustrow-icon" aria-hidden="true">${svg}</span>` : "";
      const hasTip = it.tooltip !== null && it.tooltip !== undefined && String(it.tooltip).trim() !== "";
      const tipId = `lg-tip-${i}`;
      const tip = hasTip
        ? ` tabindex="0" aria-describedby="${tipId}" title="${escapeHtml(String(it.tooltip))}"`
        : "";
      const tipEl = hasTip
        ? `<span class="lg-frame-trustrow-tip" role="tooltip" id="${tipId}">${escapeHtml(String(it.tooltip))}</span>`
        : "";
      return (
        `<span class="lg-frame-trustrow-item"${tip}>` +
        iconHtml +
        `<span class="lg-frame-trustrow-text">${escapeHtml(it.text)}</span>` +
        tipEl +
        `</span>`
      );
    })
    .join("");
  if (items === "") return "";
  const gating = pageTargetGating(row.pages);
  return region("trust_row", `lg-frame-trustrow${alignClass(row.align)}`, items, `${gating.attrs}${gating.hidden ? " hidden" : ""}`);
}

// Round-4 P5a follow-on (10G / Image24) — a first-class PLACED IMAGE. P5c's AI
// persona-image generator (generatePersonaImage -> R2) had no dedicated place
// to land; it was riding a brand_logos item, which is semantically wrong (a
// logo STRIP renders N logos; a persona portrait is ONE placed visual,
// optionally with a mouse-over caption). Reuses mediaUrl() so BOTH a storage-
// key `media_id` (e.g. the persona endpoint's `storage_key`) and a direct
// `url` (its `url: "/media/<key>"` response field) resolve identically — the
// SAME dual-shape as renderBrandLogos above. The hover caption is the SAME
// CSS-only pattern as renderTrustRow (title + focusable [tabindex="0"] +
// role="tooltip", no JS). Independently slotted + page-targeted per item
// (mirrors renderFreeTextEntry), never emitted with no resolvable src.
// Only a picked side and a newly typed caption have rules of their own; an image saved before has neither.
function imageSide(item: FrameImageItem): "left" | "right" | undefined {
  return item.align === "at_left" ? "left" : item.align === "at_right" ? "right" : undefined;
}
function imageTipWraps(item: FrameImageItem): boolean {
  return item.tooltip_wrap === true || imageSide(item) !== undefined;
}
function renderImagePlaceStyle(frame: EffectiveFrameConfig, design: DefaultFunnelDesign): string {
  const images = frame.images ?? [];
  const image = "#lg-funnel-root .lg-frame-image";
  let rules = "";
  for (const side of ["left", "right"] as const) {
    if (images.some((item) => imageSide(item) === side)) {
      rules += `${image}--at-${side}{text-align:${side}}${image}--at-${side} .lg-frame-image-tip{margin-${side}:0!important}`;
    }
  }
  if (images.some((item) => isNonEmptyStr(item.tooltip) && imageTipWraps(item))) {
    // The caption is as wide as the content allows. It opens towards the questions, so its first line never leaves the page.
    const tip = '[class*="lg-frame-image--tip-"]', inset = design.content.paddingDesktop, gap = design.spacing.xs;
    rules += `#lg-funnel-root ${tip}{position:relative}` +
      `#lg-funnel-root ${tip}:is(:hover,:focus-within){z-index:6}#lg-funnel-root ${tip} .lg-frame-image-wrap{position:static}` +
      `#lg-funnel-root ${tip} .lg-frame-image-tip{left:${inset};right:${inset};width:fit-content;margin:${gap} auto;` +
      `transform:none;white-space:normal;overflow-wrap:anywhere;text-align:left}` +
      `${image}--tip-under .lg-frame-image-tip{top:100%;bottom:auto}`;
  }
  return rules === "" ? "" : `<style>${rules}</style>`;
}

function renderImageElement(item: FrameImageItem): string {
  const src = isNonEmptyStr(item.media_id)
    ? mediaUrl(item.media_id as string)
    : isNonEmptyStr(item.url)
      ? (item.url as string)
      : null;
  if (src === null) return "";
  const size = item.size ?? "m";
  const side = { s: 96, m: 160, l: 240 }[size];
  const hasTip = isNonEmptyStr(item.tooltip);
  const tipId = `lg-img-tip-${item.id}`;
  const wrapAttrs = hasTip
    ? ` tabindex="0" aria-describedby="${escapeHtml(tipId)}" title="${escapeHtml(String(item.tooltip))}"`
    : "";
  const tipEl = hasTip
    ? `<span class="lg-frame-image-tip" role="tooltip" id="${escapeHtml(tipId)}">${escapeHtml(String(item.tooltip))}</span>`
    : "";
  const inner =
    `<span class="lg-frame-image-wrap"${wrapAttrs}>` +
    `<img class="lg-frame-image-img" ${funnelImageAttrs(src, item.alt, side, side, "width")} loading="lazy">` +
    tipEl +
    `</span>`;
  const gating = pageTargetGating(item.pages);
  const at = imageSide(item);
  const classes = `lg-frame-image lg-frame-image--${size}` + (at ? ` lg-frame-image--at-${at}` : alignClass(item.align)) +
    (hasTip && imageTipWraps(item) ? ` lg-frame-image--tip-${item.slot.startsWith("above") ? "under" : "over"}` : "");
  return region(
    "image",
    classes,
    inner,
    `${attrKV("data-image-id", item.id)}${gating.attrs}${gating.hidden ? " hidden" : ""}`,
  );
}

// 10C CTA/phone slot. tel: derivation mirrors renderHeaderCta (a bare number
// gets a tel: prefix; a phone-only slot defaults the label to "Call now").
// CONDITIONAL DISPLAY (roast MAJOR-2): a slot with a `condition` server-renders
// HIDDEN and carries the EXISTING evaluator's hideable hook `data-lg-node="<id>"`
// (render.ts applyComponentVisibility toggles [data-lg-node] against the
// per-scope visibility list; presets.ts hydration emits the same hook for
// in-section conditional non-producing nodes) PLUS the compiled group on
// `data-lg-cta-condition`. The cached public shell can never render per-user
// variants, so the initial state is HIDDEN and the client reveals it. WIRING
// SEAM (NOT P5a-owned): the engine only evaluates PER-SECTION dependency
// conditionals today (engine.ts dependencyState + applyComponentVisibility(
// sectionEl, …)); a frame-scope pass over the merged answers+__ctx that reads
// data-lg-cta-condition and toggles these hooks lives in runtime/engine.ts +
// config-dto.ts — reported as a seam.
function ctaHref(slot: FrameCtaSlotConfig): string | null {
  const tel = isNonEmptyStr(slot.tel) ? String(slot.tel).trim() : null;
  if (isNonEmptyStr(slot.href)) return String(slot.href).trim();
  if (tel !== null) return tel.toLowerCase().startsWith("tel:") ? tel : `tel:${tel}`;
  return null;
}
function renderCtaSlot(slot: FrameCtaSlotConfig, index: number): string {
  const href = ctaHref(slot);
  if (href === null) return "";
  const tel = isNonEmptyStr(slot.tel);
  const label = slot.label.trim() !== "" ? slot.label.trim() : tel ? "Call now" : "";
  if (label === "") return "";
  const conditional = slot.condition !== null && slot.condition !== undefined;
  const id = isNonEmptyStr(slot.id) ? String(slot.id) : `frame_cta_${slot.slot}_${index}`;
  const condAttrs = conditional
    ? ` data-lg-node="${escapeHtml(id)}" data-lg-cta-condition="${escapeHtml(JSON.stringify(slot.condition))}" hidden`
    : "";
  const classes = `lg-frame-cta lg-frame-cta--${slot.slot}${alignClass(slot.align)}`;
  return region(
    "cta",
    classes,
    `<a class="lg-frame-cta-link" href="${escapeHtml(href)}">${escapeHtml(label)}</a>`,
    condAttrs,
  );
}

// 10H-adjacent disclosure v2 — per-location entries. `full` prints the copy
// inline; `hover` prints a focusable trigger with a CSS-only tooltip (title +
// [tabindex] + role="tooltip" target). Reads frame.disclosure.entries; the
// legacy single-location render is untouched when entries is absent.
function renderDisclosureEntry(
  entry: { location: string; text: string; mode: string; align?: string; link_label?: string },
  fallbackLabel: string,
  idx: number,
): string {
  if (entry.text.trim() === "") return "";
  if (entry.mode === "hover") {
    const tipId = `lg-disc-tip-${entry.location}-${idx}`;
    const label = isNonEmptyStr(entry.link_label) ? String(entry.link_label) : fallbackLabel;
    return (
      `<span class="lg-frame-disc2 lg-frame-disc2--hover" tabindex="0" aria-describedby="${tipId}"` +
      ` title="${escapeHtml(entry.text)}"${alignAttr(entry.align)}>` +
      `<span class="lg-frame-disc2-trigger">${escapeHtml(label)}</span>` +
      `<span class="lg-frame-disc2-tip" role="tooltip" id="${tipId}">${escapeHtml(entry.text)}</span>` +
      `</span>`
    );
  }
  return `<div class="lg-frame-disc2 lg-frame-disc2--full"${alignAttr(entry.align)}>${escapeHtml(entry.text)}</div>`;
}
function renderDisclosureEntriesAt(d: FrameDisclosureConfig, location: "top" | "bottom"): string {
  const entries = d.entries ?? [];
  const inner = entries
    .filter((e) => e.location === location)
    .map((e, i) => renderDisclosureEntry(e, d.link_label, i))
    .join("");
  if (inner === "") return "";
  return region("disclosure", `lg-frame-disc2-region lg-frame-disc2-region--${location}`, inner);
}

// 10H footer v2 — block model with an own palette/typography SCOPE (CSS custom
// properties on the footer element only). Renders when footer.blocks is present;
// the legacy FooterBar composition (renderFooterRegion) is untouched otherwise.
function footerScopeStyle(f: FrameFooterConfig, ps = f.palette_scope): string {
  const pairs: string[] = [];
  if (ps?.background !== undefined) pairs.push(`--lg-footer-bg:${ownColourHex(ps.background) ?? `var(--lg-role-${ps.background})`}`);
  if (ps?.text !== undefined) pairs.push(`--lg-footer-fg:${ownColourHex(ps.text) ?? `var(--lg-role-${ps.text})`}`);
  if (ps?.link !== undefined) pairs.push(`--lg-footer-link:${ownColourHex(ps.link) ?? `var(--lg-role-${ps.link})`}`);
  const size = f.typography_scope?.size;
  if (size !== undefined) pairs.push(`--lg-footer-size:var(--lg-footer-size-${size})`);
  // R2 P3 (element J) — the owner's "different color, font and sizes than
  // the main template" independent font family. THEME_RECORD_FONT_STACKS is
  // the SAME closed enum -> pre-vetted CSS-stack table headline_font/
  // body_font already render through (never an unconstrained string — see
  // theme.ts's own "P0 STORED-XSS FIX" comment on why); the lookup key was
  // already validated at frames.ts's STORE-time gate (oneOf(THEME_RECORD_
  // FONT_NAMES)), so this is a closed-table read, never an interpolated
  // author string. NOTE: default-funnel/styles.ts's existing
  // `.lg-frame-footer2` rule consumes --lg-footer-bg/-fg/-size today but has
  // no font-family declaration yet — this custom property is set here but
  // needs ONE more line there to visibly apply (see this slice's handoff).
  const fontFamily = f.typography_scope?.font_family;
  if (fontFamily !== undefined && fontFamily in THEME_RECORD_FONT_STACKS) {
    pairs.push(`--lg-footer-font:${THEME_RECORD_FONT_STACKS[fontFamily]}`);
  }
  // R2 P3 FIX-FIRST (MAJOR-5) — the footer's own underline-links axis (the
  // owner's Image45 pin). A CLOSED two-value property (the literal token
  // `underline`, emitted only for `=== true`), never an author string — the
  // same closed-table discipline as --lg-footer-font above. Absent → the
  // styles.ts rule's own `none` fallback, i.e. today's behavior.
  if (f.link_underline === true) pairs.push("--lg-footer-link-decoration:underline");
  // OWNER 2026-08-23 — the block-spacing axis. Same closed-table discipline as
  // --lg-footer-font/-link-decoration above: the authored value is a token STEP
  // (validated oneOf(FRAME_FOOTER_BLOCK_GAPS) at store time) and what lands in
  // CSS is a var() reference to styles.ts's own token, never an author length.
  // Absent → the rule's own default, i.e. today's widest gap.
  const blockGap = f.block_gap;
  if (blockGap !== undefined && FRAME_FOOTER_BLOCK_GAPS.includes(blockGap)) {
    pairs.push(`--lg-footer-block-gap:var(--lg-footer-gap-${blockGap})`);
  }
  return pairs.length > 0 ? ` style="${pairs.join(";")}"` : "";
}
// R2 P3 (element J) — about_paragraph/disclosure/heading share ONE rich-text
// body: author html (RE-sanitized here — defense in depth; frames.ts's
// validateFooterBlocks already sanitized it at STORE time, mirrors
// frameInlineBody's own render-time re-invocation above) when present, else
// the plain escaped text — byte-identical to pre-J output for every block
// that never authors html (the ONLY new sink is `html` itself; `text` is
// still a straight escape, contractually never markup).
function footerInlineBody(block: FrameFooterBlock): string {
  if (typeof block.html === "string" && block.html.trim() !== "") return sanitizeFrameInlineHtml(block.html);
  return escapeHtml(block.text ?? "");
}
// R2 P3 (element J) — the "logo" block's OWN source: "site" (unchanged
// default, the existing renderFooterLogo ladder) or "manual" (a media-
// library ref or a SAFE_HREF_RE-gated direct URL — R2 minor-6 defense in
// depth over frames.ts's STORE-time gate on the SAME field).
function manualFooterLogoUrl(block: FrameFooterBlock): string | null {
  if (block.logo_source !== "manual") return null;
  const mediaResolved = mediaUrl(block.logo_media_id ?? null);
  const fromMedia = isNonEmptyStr(mediaResolved) && SAFE_HREF_RE.test(mediaResolved.trim()) ? mediaResolved : null;
  const rawUrl = block.logo_url;
  const fromUrl = isNonEmptyStr(rawUrl) && SAFE_HREF_RE.test(rawUrl.trim()) ? rawUrl : null;
  return fromMedia ?? fromUrl;
}

// Use the same effective frame and source ladders as the four logo regions.
export function frameLogoUrls(frame: EffectiveFrameConfig, branding: SiteBranding | null): (string | null)[] {
  const urls: (string | null)[] = [];
  if (frame.header.enabled) {
    const { logoUrl } = logoNodeProps(frame.header, branding);
    if (typeof logoUrl === "string") urls.push(logoUrl);
  }
  if (frame.trust_strip.enabled) {
    for (const logo of trustStripLogos(frame.trust_strip, branding)) urls.push(logo.mediaId);
  }
  if (frame.brand_logos?.enabled) {
    for (const logo of brandLogoItems(frame.brand_logos)) urls.push(mediaUrl(logo.mediaId));
  }
  const footer = frame.footer;
  if (footer.enabled && footer.show_on !== "never") {
    const siteLogo = branding?.logo_url ?? null;
    if (footer.blocks?.length) {
      for (const block of footer.blocks) {
        if (block.type === "logo") urls.push(manualFooterLogoUrl(block) ?? siteLogo);
      }
    } else if (footer.show_logo) {
      urls.push(siteLogo);
    }
  }
  return urls;
}

function renderFooterBlockLogo(block: FrameFooterBlock, branding: SiteBranding | null, height: number): string {
  const src = manualFooterLogoUrl(block);
  if (src !== null) {
    const alt = isNonEmptyStr(block.logo_alt) ? block.logo_alt : branding?.site_name ?? CMS_FALLBACK_LOGO_TEXT;
    return `<img class="lg-frame-footer2-logo-img" ${funnelImageAttrs(src, alt, logoWidth(src, height, branding?.logoDimensions), height)} loading="lazy" decoding="async">`;
  }
  return renderFooterLogo(branding, height);
}
function renderFooterBlock(block: FrameFooterBlock, branding: SiteBranding | null, footer: FrameFooterConfig, design: DefaultFunnelDesign): string {
  const alignA = alignAttr(block.align);
  switch (block.type) {
    case "about_paragraph":
      return footerInlineBody(block).trim() !== ""
        ? `<p class="lg-frame-footer2-about"${alignA}>${footerInlineBody(block)}</p>`
        : "";
    case "disclosure":
      return footerInlineBody(block).trim() !== ""
        ? `<div class="lg-frame-footer2-disclosure"${alignA}>${footerInlineBody(block)}</div>`
        : "";
    // R2 P3 (element J) — heading/list/address handlers match the free-text
    // renderer's structure: level clamp 1..6, ordered-vs-unordered tag choice,
    // check-style list support. The list_style:"check" case emits the class and
    // reuses the freetext-flavoured check CSS (the checkmark glyph logic is
    // shared globally).
    case "heading": {
      const level = Math.min(6, Math.max(1, Math.trunc(block.level ?? 3)));
      const body = footerInlineBody(block);
      return body.trim() !== "" ? `<h${level} class="lg-frame-footer2-heading"${alignA}>${body}</h${level}>` : "";
    }
    case "list": {
      const style = block.list_style ?? "unordered";
      const tag = style === "ordered" ? "ol" : "ul";
      const checkCls = style === "check" ? " lg-frame-footer2-list--check" : "";
      const items = Array.isArray(block.items) ? block.items : [];
      const li = items.map((it) => `<li>${sanitizeFrameInlineHtml(String(it))}</li>`).join("");
      return li === "" ? "" : `<${tag} class="lg-frame-footer2-list${checkCls}"${alignA}>${li}</${tag}>`;
    }
    case "address":
      return isNonEmptyStr(block.text)
        ? `<address class="lg-frame-footer2-address"${alignA}>${escapeHtml(String(block.text))}</address>`
        : "";
    case "logo": {
      const image = renderFooterBlockLogo(block, branding, funnelImagePixels(design.logoStrip.logoMaxHeight, 32));
      // P15: an optional link destination around the logo (validated by SAFE_HREF_RE; absent = no link).
      const href = typeof block.logo_href === "string" ? block.logo_href.trim() : "";
      const content = href && SAFE_HREF_RE.test(href) ? `<a href="${escapeHtml(href)}">${image}</a>` : image;
      return `<div class="lg-frame-footer2-logo"${alignA}>${content}</div>`;
    }
    // OWNER 2026-08-23 — a divider between blocks. An <hr> is the element that
    // MEANS this, so a screen reader announces the separation the sighted
    // operator drew. No fields, no align (a rule spans the band either way):
    // the line takes the footer's own text colour in styles.ts, so it lands
    // correctly on any background without a colour control to keep in sync.
    case "divider":
      return `<hr class="lg-frame-footer2-divider">`;
    case "link_row": {
      // R2 P3 (element J) D2 — "picked" resolves the SAME way "site" does:
      // leadgen/branding.ts resolveSiteBranding's 3rd arg REPLACES
      // branding.legal_links with the per-serving-site resolution before
      // this module ever runs, so both sources read the ALREADY-RESOLVED
      // list here — no render-path change needed to consume S3b's D2 leg.
      const fromBranding = block.links_source === "site" || block.links_source === "picked";
      // R2 minor-6 — re-check SAFE_HREF_RE at render time too (defense in
      // depth): branding.legal_links is resolver-built from a stored slug or
      // an already-gated manual_url fallback, and block.links is already
      // gated at frames.ts STORE time, but an authored J link must never
      // depend solely on a caller's discipline.
      const links = (fromBranding ? (branding?.legal_links ?? []) : (block.links ?? [])).filter(
        (l) => l.label.trim() !== "" && l.href.trim() !== "" && SAFE_HREF_RE.test(l.href.trim()),
      );
      if (links.length === 0) return "";
      // R2 P3 FIX-FIRST (MINOR-8) — the owner's Image28 pin puts " | " BETWEEN
      // the legal links. The separator is the footer's own authored text,
      // ESCAPED (never a markup sink), rendered as an aria-hidden span between
      // anchors only — never before the first or after the last, never inside
      // an anchor. Absent/blank → the pre-fix anchors-only join, byte-identical.
      const rawSep = footer.link_separator;
      const sep =
        typeof rawSep === "string" && rawSep !== ""
          ? `<span class="lg-frame-footer2-link-sep" aria-hidden="true">${escapeHtml(rawSep)}</span>`
          : "";
      const anchors = links
        .map((l) => `<a class="lg-frame-footer2-link" href="${escapeHtml(l.href)}">${escapeHtml(l.label)}</a>`)
        .join(sep);
      return `<div class="lg-frame-footer2-links"${alignA}>${anchors}</div>`;
    }
    case "socials":
      if (block.socials_source === "site" && branding?.social_links?.length) {
        const socials = branding.social_links.map(({ label, href }) => ({ platform: label, url: href }));
        const siteHtml = renderSocials({ ...block, socials }, alignA);
        if (siteHtml) return siteHtml;
      }
      return renderSocials(block, alignA);
    default:
      return "";
  }
}
function renderSocials(block: FrameFooterBlock, alignA: string): string {
  // R2 minor-6 — SAFE_HREF_RE re-check at render time (see the link_row case
  // comment above for why, verbatim rationale).
  const items = (block.socials ?? []).filter(
    (s) => s.platform.trim() !== "" && s.url.trim() !== "" && SAFE_HREF_RE.test(s.url.trim()),
  );
  if (items.length === 0) return "";
  const anchors = items
    .map(
      (s) =>
        `<a class="lg-frame-footer2-social" href="${escapeHtml(s.url)}" aria-label="${escapeHtml(s.platform)}">${escapeHtml(s.platform)}</a>`,
    )
    .join("");
  return `<div class="lg-frame-footer2-socials"${alignA}>${anchors}</div>`;
}
function renderFooterV2(
  frame: EffectiveFrameConfig,
  design: DefaultFunnelDesign,
  branding: SiteBranding | null,
  extraInner: string,
  sectionCount: number,
  scopeStyle: string,
): string {
  const f = frame.footer;
  if (!f.enabled || f.show_on === "never") return "";
  const blocks = f.blocks ?? [];
  // R2 P7 owner defect B3 — CONTENT PRESERVATION (data loss, owner A.2).
  // renderFooterRegion enters this scoped wrapper for EITHER authored blocks
  // OR an authored palette/typography scope, because this wrapper is what
  // carries footerScopeStyle + the `.lg-frame-footer2` rule that consumes
  // --lg-footer-bg / -fg / -size / -font. Pre-fix, `inner` was ONLY the block
  // map: an operator whose footer content is the legacy trust/links/legal bar
  // (Contact / Privacy policy / Terms) picked a footer font or text size and
  // the typography control silently DELETED the footer — every one of the 11
  // fonts and 4 sizes rendered the region EMPTY, because setting the scope
  // flipped the render path to a block model that had zero blocks. With no
  // blocks authored the scoped wrapper now composes the very footer it was
  // asked to restyle, so typography changes the typography and keeps the
  // content. Blocks authored ⇒ byte-identical to pre-fix.
  const inner =
    blocks.length > 0
      ? blocks.map((b) => renderFooterBlock(b, branding, f, design)).join("")
      : renderFooterLegacyInner(f, design, branding);
  const hideMobile = f.hide_on_mobile || frame.mobile.hide_footer === true;
  // OWNER 2026-08-23 — the one-gap stack applies to the BLOCK model only. A
  // footer with no authored blocks renders the legacy trust/links/logo bar in
  // this same wrapper (the B3 content-preservation path above), and that
  // composition owns its own spacing — so the class rides `blocks.length > 0`
  // and every legacy footer stays byte-identical.
  const classes =
    `lg-frame-footer lg-frame-footer2 lg-frame-footer--show-${f.show_on}` +
    (blocks.length > 0 ? " lg-frame-footer2--blocks" : "") +
    (hideMobile ? " lg-frame-footer--m-hide" : "");
  const bakedHidden = f.show_on === "final" && sectionCount > 1 ? " hidden" : "";
  return (
    `<div class="lg-frame-region ${classes}" data-frame-region="footer"` +
    ` data-show-on="${f.show_on}"${bakedHidden}${scopeStyle}>` +
    inner +
    extraInner +
    `</div>`
  );
}

// The §8.8 chip is a sentence for the editor: admin previews only, with or without a theme (S0, REQUESTS 4046).
function renderLogoFallbackChip(adminPreview: boolean, siteSettingsHref: string | null): string {
  if (!adminPreview) return "";
  const icon =
    `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">` +
    `<rect x="3" y="6" width="18" height="13" rx="2" stroke="#8A93A3" stroke-width="1.8"/>` +
    `<path d="M3 9h18" stroke="#8A93A3" stroke-width="1.8"/>` +
    `</svg>`;
  // Literal, theme-independent colors (studio-panels.html pin 8.8-logo-
  // fallback's own .logo-fallback-chip rule) — an honest SYSTEM message, not
  // a themed UI element, so it deliberately never reads from the funnel's
  // own color roles.
  const chip =
    `<span class="lg-frame-logo-fallback" data-frame-region="logo"` +
    ` style="display:inline-flex;align-items:center;gap:8px;font-size:13px;color:#5A6470;` +
    `background:#F6F8FB;border:1px dashed #E1E6EE;border-radius:20px;padding:7px 14px">` +
    icon +
    `<span>${escapeHtml(LOGO_FALLBACK_CHIP_TEXT)}</span>` +
    `</span>`;
  const link =
    adminPreview && siteSettingsHref !== null && siteSettingsHref.trim() !== ""
      ? `<div class="lg-frame-logo-fallback-link" data-admin-preview-hint="1" style="text-align:center;margin-top:8px">` +
        `<a href="${escapeHtml(siteSettingsHref)}" style="font-size:11.5px;font-weight:700;color:#1B3A5C;` +
        `border-bottom:1px solid #9DBCDD;text-decoration:none">Open Site settings &rarr;</a>` +
        `</div>`
      : "";
  return chip + link;
}

// Small attribute + class helpers (byte-trim; mirror presets' attr()/style()).
function isNonEmptyStr(v: unknown): v is string {
  return typeof v === "string" && v.trim() !== "";
}
function attrKV(name: string, value: string | undefined | null): string {
  return value === undefined || value === null || value === "" ? "" : ` ${name}="${escapeHtml(value)}"`;
}
function alignClass(align: string | undefined): string {
  return align === undefined ? "" : ` lg-frame-el--align-${align}`;
}
function alignAttr(align: string | undefined): string {
  return align === undefined ? "" : ` data-align="${escapeHtml(align)}"`;
}

// Collect all free-text / brand-logos / trust-row elements targeting a slot.
function renderSlotElements(
  frame: EffectiveFrameConfig,
  design: DefaultFunnelDesign,
  slot: FrameFreeTextEntry["slot"],
  dimensions?: LogoDimensions,
): string {
  const parts: string[] = [];
  for (const ft of frame.free_text ?? []) if (ft.slot === slot) parts.push(renderFreeTextEntry(ft));
  const bl = frame.brand_logos;
  if (bl !== undefined && bl.enabled && (bl.slot ?? "below_section") === slot) parts.push(renderBrandLogos(bl, design, dimensions));
  for (const tr of frame.trust_rows ?? []) if ((tr.slot ?? "below_section") === slot) parts.push(renderTrustRow(tr));
  // Round-4 P5a follow-on (10G / Image24): first-class placed images.
  for (const img of frame.images ?? []) if (img.slot === slot) parts.push(renderImageElement(img));
  return parts.join("");
}
function renderCtasAtSlot(frame: EffectiveFrameConfig, slot: FrameCtaSlotConfig["slot"]): string {
  return (frame.cta_slots ?? [])
    .filter((c) => c.slot === slot)
    .map((c, i) => renderCtaSlot(c, i))
    .join("");
}

// Numbered progress (10D / B-4.7) — REAL distinct markup: .lg-step circles that
// CARRY their step number (dots keep the empty renderStepIndicator circles), so
// the engine's .lg-step data-active advance (render.ts updateProgress) drives
// them AND CSS renders them as numbered badges. A11y + the pinned label
// (leadgen-frame-progress-back.test.ts) come from the .lg-steps aria + a visible
// data-lg-progress-label the engine re-stamps.
function renderNumberedIndicator(total: number, current: number): string {
  let circles = "";
  for (let i = 1; i <= total; i++) {
    circles += `<span class="lg-step"${i === current ? ` data-active="true"` : ""}>${i}</span>`;
  }
  return (
    `<div class="lg-steps lg-steps--numbered" role="progressbar"` +
    ` aria-valuemin="1" aria-valuemax="${total}" aria-valuenow="${current}"` +
    ` aria-valuetext="${escapeHtml(`Step ${current} of ${total}`)}">` +
    circles +
    `</div>`
  );
}

// ---------------------------------------------------------------------------
// renderQuoteFrame — 13 §13.1 the one composition path.
//
// Canonical order (all six §4.3 arrangements fall out of it because the
// template DEFAULTS in frames.ts encode the per-template positions):
//   background → disclosure(top_bar) → progress(top) → header/logo →
//   progress(under_header) → back(under_header_left) →
//   trust(between_progress_and_unit) → progress(above_unit) →
//   section_slot[progress(in_card) + back(in_card) + sections + banners] →
//   back(below_card) → trust(below_unit) → benefit(below_unit) →
//   footer[trust(footer) + disclosure(footer) + back(footer)] →
//   benefit(bottom) → disclosure(modal).
// ---------------------------------------------------------------------------

export function renderQuoteFrame(input: RenderQuoteFrameInput): string {
  const { effectiveTokens, frame, sectionsHtml, bannersMountHtml, sectionCount, root } = input;
  // EffectiveFunnelDesign keeps the FunnelDesign STRUCTURE (theme.ts §9.2) —
  // the presets consume it unchanged; the assertion narrows widened leaves
  // back onto the literal shape the frozen preset signatures declare.
  const design = effectiveTokens.design as FunnelDesign;
  const branding = input.siteBranding ?? null;

  // Round-4 P5a — authorable element slots (all "" when unauthored → the
  // composition below is byte-identical for a pre-P5a frame).
  const aboveHeaderEls = renderSlotElements(frame, design, "above_header", branding?.logoDimensions);
  const aboveSectionEls = renderSlotElements(frame, design, "above_section", branding?.logoDimensions);
  const belowSectionEls = renderSlotElements(frame, design, "below_section", branding?.logoDimensions);
  const belowFooterEls = renderSlotElements(frame, design, "below_footer", branding?.logoDimensions);
  const ctaUnderHeader = renderCtasAtSlot(frame, "under_header");
  const ctaSectionBottom = renderCtasAtSlot(frame, "section_bottom");
  const ctaFooter = renderCtasAtSlot(frame, "footer");
  const discV2Top = renderDisclosureEntriesAt(frame.disclosure, "top");
  const discV2Bottom = renderDisclosureEntriesAt(frame.disclosure, "bottom");

  // Position-keyed slots: each chrome piece renders ONCE at its configured
  // position; every other slot of that piece stays empty.
  const progressAt: Record<EffectiveFrameConfig["progress"]["position"], string> = {
    top: "",
    under_header: "",
    above_unit: "",
    in_card: "",
  };
  const backAt: Record<EffectiveFrameConfig["back"]["position"], string> = {
    under_header_left: "",
    in_card: "",
    below_card: "",
    footer: "",
    beside_progress: "",
    in_header: "",
  };
  const backFrame: EffectiveFrameConfig = input.headerScreen?.staticPreview &&
    input.headerScreen.back_button === "arrow_only" && frame.back.style !== "hidden"
    ? { ...frame, back: { ...frame.back, style: "arrow_only" } } : frame;
  const backHtml = renderBackRegion(backFrame, effectiveTokens, root.funnelVariantId, input.visitorPage, input.remembered, input.screenLinks);
  // Gap-fix G row 1: "Beside the progress bar" puts the back region at the
  // start of the progress row. With no progress bar shown there is no row, so
  // the button keeps the nearest standalone place: under the header.
  const besideProgress = frame.back.position === "beside_progress" && frame.progress.style !== "hidden";
  if (frame.back.position === "beside_progress" && !besideProgress) backAt.under_header_left = backHtml;
  // W3: with the header off, "In the header" keeps the nearest standalone place too.
  else if (frame.back.position === "in_header" && !frame.header.enabled) backAt.under_header_left = backHtml;
  else backAt[frame.back.position] = backHtml;
  progressAt[frame.progress.position] = renderProgressRegion(
    frame, design, sectionCount, branding, besideProgress ? backHtml : "", effectiveTokens.progressTrack, input.headerScreen?.barHiddenOn,
  );

  const trustAt: Record<EffectiveFrameConfig["trust_strip"]["placement"], string> = {
    below_unit: "",
    footer: "",
    between_progress_and_unit: "",
  };
  trustAt[frame.trust_strip.placement] = renderTrustStripRegion(frame.trust_strip, design, branding);

  const benefitAt: Record<EffectiveFrameConfig["benefit_bar"]["placement"], string> = {
    bottom: "",
    below_unit: "",
  };
  benefitAt[frame.benefit_bar.placement] = renderBenefitRegion(frame.benefit_bar, design);

  const d = frame.disclosure;
  // OWNER 2026-08-23 — the OTHER half of "it's not working": his funnel stores
  // `text: ""`, so the link opened onto an empty panel. The footer leg below has
  // always required non-empty text; the toggle legs did not, so they painted a
  // link with nothing behind it. DRIVEN on his live page: the panel existed and
  // was empty. One guard, the same one, on every leg — no text, no link.
  const discHasText = d.text.trim() !== "";
  const discTopBar =
    d.enabled && discHasText && d.location === "top_bar"
      ? region("disclosure", "lg-frame-disclosure lg-frame-disclosure--top_bar", disclosureNode(d, design))
      : "";
  const discModal =
    d.enabled && discHasText && d.location === "modal"
      ? region("disclosure", "lg-frame-disclosure lg-frame-disclosure--modal", disclosureNode(d, design))
      : "";
  // §11.4 footer location = inline text (no toggle).
  const discFooter =
    d.enabled && d.location === "footer" && d.text.trim() !== ""
      ? `<div class="lg-frame-footer-disclosure" data-frame-region="disclosure">${escapeHtml(d.text)}</div>`
      : "";

  const footer = renderFooterRegion(
    frame,
    design,
    branding,
    trustAt.footer + discFooter + backAt.footer + ctaFooter,
    sectionCount,
    followTheme(effectiveTokens) ? themeFooterPalette(effectiveTokens.roles, frame.footer.palette_scope) : undefined,
  );
  // A footer-positioned back/trust must not vanish with a disabled footer —
  // exactly one affordance per config (§11.2): fall back to standalone regions
  // at the footer slot position.
  const footerOrphans = footer === "" ? trustAt.footer + backAt.footer + ctaFooter : "";

  return (
    `<div id="lg-funnel-root" class="lg-frame lg-frame--${frame.template}${mobileFrameClasses(frame)}"` +
    ` ${FUNNEL_DESIGN_SCOPE_ATTR}="${escapeHtml(design.id)}"` +
    ` data-funnel-id="${escapeHtml(root.funnelId)}"` +
    ` data-funnel-variant-id="${escapeHtml(root.funnelVariantId)}"` +
    ` data-quote-id="${escapeHtml(root.quoteId)}"` +
    ` data-content-version="${escapeHtml(String(root.contentVersion))}"` +
    ` data-frame-template="${escapeHtml(frame.template)}">` +
    renderHeaderBackgroundStyle(frame.header) +
    renderBackExtrasStyle(backFrame, design) +
    renderProgressStickyStyle(frame, design) +
    renderSlotPaddingStyle(frame) +
    renderSlotSizeStyle(frame, design) +
    renderImagePlaceStyle(frame, design) +
    renderBackgroundRegion(frame.background) +
    discTopBar +
    discV2Top +
    progressAt.top +
    aboveHeaderEls +
    renderHeaderRegion(input, design, branding, backAt.in_header) +
    progressAt.under_header +
    ctaUnderHeader +
    backAt.under_header_left +
    trustAt.between_progress_and_unit +
    progressAt.above_unit +
    aboveSectionEls +
    renderSlotRegion(frame, sectionsHtml, bannersMountHtml, progressAt.in_card + backAt.in_card) +
    belowSectionEls +
    ctaSectionBottom +
    backAt.below_card +
    trustAt.below_unit +
    benefitAt.below_unit +
    footer +
    footerOrphans +
    belowFooterEls +
    benefitAt.bottom +
    discV2Bottom +
    discModal +
    `</div>`
  );
}
