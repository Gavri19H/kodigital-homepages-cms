// The chip "No logo — set it in Site settings." as pages drew it for visitors until S0's ruling (REQUESTS 4046): it is for the editor only.
// Stored pages and the old renderer still hold it; a visitor page of today is the same page without it.
const CHIP = /<span class="lg-frame-logo-fallback"[^>]*><svg[\s\S]*?<\/svg><span>No logo — set it in Site settings\.<\/span><\/span>/g;
export const withoutLogoChip = (html: string): string => html.replace(CHIP, "");
export const LOGO_CHIP = '<span class="lg-frame-logo-fallback" data-frame-region="logo" style="display:inline-flex;align-items:center;gap:8px;font-size:13px;color:#5A6470;background:#F6F8FB;border:1px dashed #E1E6EE;border-radius:20px;padding:7px 14px"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="3" y="6" width="18" height="13" rx="2" stroke="#8A93A3" stroke-width="1.8"/><path d="M3 9h18" stroke="#8A93A3" stroke-width="1.8"/></svg><span>No logo — set it in Site settings.</span></span>';
/** The page of then from the page of today, for a recorded fingerprint: the chip back into the empty header. Only for a page without a
 *  saved theme: a page that follows one never had the chip. */
export const withLogoChip = (html: string): string => html.replace(/(<div class="lg-frame-region lg-frame-header[^>]*data-frame-region="(?:logo|header)">)(<\/div>|<div class="lg-frame-header-extras">)/,
  `$1${LOGO_CHIP}$2`);
