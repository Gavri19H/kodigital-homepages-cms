// The chip "No logo — set it in Site settings." as pages drew it for visitors until S0's ruling (REQUESTS 4046): it is for the editor only.
// Stored pages and the old renderer still hold it; a visitor page of today is the same page without it.
const CHIP = /<span class="lg-frame-logo-fallback"[^>]*><svg[\s\S]*?<\/svg><span>No logo — set it in Site settings\.<\/span><\/span>/g;
export const withoutLogoChip = (html: string): string => html.replace(CHIP, "");
