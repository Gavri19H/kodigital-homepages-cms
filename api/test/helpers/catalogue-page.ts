import type { Owner } from "../../src/admin/leadgen/inspector/types";
import type { LeadgenComponentNode as Part } from "../../src/public/leadgen/components/content-schema";
import { renderBanners, renderLeadSentBanner } from "../../src/public/leadgen/auction/banner";
import { getBannerDesign } from "../../src/public/leadgen/designs/registry";
import { renderSectionComponents } from "../../src/public/leadgen/components/presets";
import { projectSectionComponents, type LeadgenPublicConfig } from "../../src/public/leadgen/config-dto";
import { defaultFunnelDesign as design } from "../../src/public/leadgen/designs/default-funnel/tokens";
import { funnelChromeCss } from "../../src/public/leadgen/designs/default-funnel/styles";
import { resolveTokens, type ThemeRecord } from "../../src/public/leadgen/designs/theme";
import { effectiveFrame } from "../../src/public/leadgen/designs/frames";
import { renderQuoteFrame } from "../../src/public/leadgen/designs/frame";
import { dynFrameCss } from "../../src/public/leadgen/designs/dyn-frame";
import { dynamicPageCss } from "../../src/public/leadgen/serve";
import { resolveRedirectLook } from "../../src/public/leadgen/redirect/look";
import { renderRedirectMarkup } from "../../src/public/leadgen/redirect/screen";
import { projected } from "./catalogue-store";
import { sample, type Data } from "./catalogue-edits";

const ctx = { picture_branding: null, vehicle: {
  snapshot: "2026-10-05", makes: [{ make_id: 448, name: "Toyota", slug: "toyota" }, { make_id: 474, name: "Honda", slug: "honda" }],
  logos: {}, default_featured: [448, 474], sample: null,
}, headline_text: "Sample", subheadline_text: null };
const roles = resolveTokens(design).roles;
// Load the same optional stylesheets in both renders. Pulling in an entire
// static pack isn't evidence that the individual value made it into CSS.
const sharedStyles = ["l3-prefetch", "l4", "l3-stick", "l5", "r6-p03"];
// Contact inputs mint a UUID on every render. Check the accessible
// association before giving corresponding id / for pairs stable names.
function contactIds(html: string) {
  const names = new Map<string, number>();
  return html.replace(/lg-contact-[0-9a-f-]{36}/g, id => {
    if (!names.has(id)) {
      if (!html.includes('id="' + id + '"') || !html.includes('for="' + id + '"')) throw Error("Broken email label");
      names.set(id, names.size);
    }
    return "lg-contact-" + names.get(id);
  });
}
export function visitor(owner: Owner, value: Data, field = ""): { html: string; css: string; data: unknown; progress?: boolean } {
  if (owner === "lead-offer" && ["static_brand_name", "static_headline", "static_subheadline", "static_logo_url"].includes(field)) {
    // Isolate the edited column from other offer PATCHes. The lead-sent
    // banner uses the brand as its fallback when the headline is absent.
    const creative = { [field]: value[field] };
    return { html: renderLeadSentBanner({ banner_render_id: "sample", logo_url: creative.static_logo_url,
      headline: creative.static_headline ?? creative.static_brand_name, subheadline: creative.static_subheadline }),
      css: "", data: undefined };
  }
  if (owner === "offer-banner") {
    const { html, css } = renderBanners([{
      carrier: { carrier_key: "sample", carrier_key_source: "slug", carrier_name: "Sample", carrier_logo: "https://example.org/logo.png",
        headline: "Offer", subheadline: null, click_url: "https://example.org/offer", bid: 3, bid_currency: "USD", tracking_id: null,
        disclaimer: null, pricing_model: null },
      offer_public_id: "lgo_sample", slot: 1, source: "winner", bid: 3,
    }], {}, { ...value, mode: value.mode }, getBannerDesign(null), { mintId: () => "sample" });
    return { html, css, data: undefined };
  }
  if (owner === "quote-area:p13-paywall-checkout") return visitor("part", { ...sample("Checkout", ""), props: value });
  if (owner === "part" || owner === "section") {
    const nodes: Part[] = owner === "part" ? [value as Part] : value.content_json.components;
    if (owner === "part" && value.type && ["CardPanel", "Stack", "Columns", "GridContainer"].includes(value.type)) {
      nodes.unshift({ type: "TextBlock", question_id: "above", props: { text: "Previous part" } } as Part);
    }
    const html = renderSectionComponents(nodes, design, { ...ctx, ...(owner === "section" && { headline_text: value.headline_text, subheadline_text: value.subheadline_text, design_overrides: value.design_overrides, dyn: value.dyn }) });
    const components = projectSectionComponents(nodes, true);
    const data = owner === "part" ? components : projected(owner, value);
    const css = dynamicPageCss({ sections: [{ section_public_id: "lgs_01M99E5Y84CB1G8T114X6MBKRE", components,
      ...(owner === "section" && data as Data) }] } as LeadgenPublicConfig, null, roles, sharedStyles);
    return { html: contactIds(html), css, data: owner === "section" ? { ...data as Data, components } : data };
  }
  if (!["theme", "frame", "funnel-theme", "quote-area:progress"].includes(owner)) return { html: "", css: "", data: projected(owner, value) };
  const theme = owner === "theme" ? { ...value, id: "thm_inspector" } as ThemeRecord : null;
  const tokens = resolveTokens(design, theme ? { theme_id: theme.id } : owner === "funnel-theme" ? value : {}, null, theme);
  const progress = owner === "quote-area:progress";
  const settings = progress ? projected(owner, value) as Data : undefined;
  const stored = owner === "frame" ? value : progress ? { progress: { style: "dyn_sections" } } : {};
  const { frame } = effectiveFrame("centered", stored);
  const nodes = ["QuestionHeadline", "EmailInputQuestion", "ImageCardAnswerGrid", "ContinueButton"]
    .map((key, index) => ({ ...sample(key, ""), question_id: "field" + index })) as Part[];
  const sectionsHtml = renderSectionComponents(nodes, tokens.design as typeof design, { ...ctx, theme_controls: tokens.theme_controls });
  let html = renderQuoteFrame({ frame, effectiveTokens: tokens, siteBranding: null, sectionsHtml, bannersMountHtml: "", sectionCount: 8,
    progressCounter: settings?.counter,
    root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 } });
  for (const display of ["banner", "animation"] as const) html += renderRedirectMarkup({
    display, look: resolveRedirectLook(stored.redirect, tokens.design), seconds: 3, brand: "Sample", logo_url: null, cards_html: "",
    slot: 0, brid: "", faid: "", stay_mode: "none", stay_key: "",
  });
  const config = { sections: [{ components: projectSectionComponents(nodes, true) }] } as LeadgenPublicConfig;
  const css = dynamicPageCss(config, theme, tokens.roles, [], dynFrameCss(frame, design.breakpoints, tokens.design)) +
    funnelChromeCss(tokens.design, undefined, { frameRegions: true });
  return { html: contactIds(html), css, data: settings, progress };
}

// Include the production header and its layout rules. The counter changes
// columns depending on placement and the logo changes alignment on entry.
export function headerFrame(sectionsHtml: string, config: LeadgenPublicConfig, progress: Data) {
  const { frame } = effectiveFrame("centered", { progress: { style: "dyn_sections" } });
  const tokens = resolveTokens(design);
  const html = renderQuoteFrame({ frame, effectiveTokens: tokens,
    siteBranding: { site_name: "Demo", logo_url: "/media/brand.webp", tagline: null, legal_links: [], trust_logos: null },
    sectionsHtml, bannersMountHtml: "", sectionCount: config.sections.length, progressCounter: progress?.counter,
    headerScreen: { section: config.sections[0]!.section_public_id, step: 1, hasAlignment: true },
    root: { funnelId: "funnel", funnelVariantId: "version", quoteId: "quiz", contentVersion: 1 } });
  const css = dynamicPageCss(config, null, tokens.roles, [], dynFrameCss(frame, design.breakpoints, tokens.design)) +
    funnelChromeCss(tokens.design, undefined, { frameRegions: true });
  return "<style>" + css + "</style>" + html;
}
