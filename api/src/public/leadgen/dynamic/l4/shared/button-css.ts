const brand = "var(--lg-dyn-role-brand_primary,var(--lg-role-brand_primary,var(--lg-primary)))";
const wash = "var(--lg-dyn-ink-wash,var(--lg-dyn-role-surface_wash,var(--lg-role-surface_wash,var(--lg-primary-wash))))";
const onWash = "var(--lg-dyn-ink-on-wash,var(--lg-dyn-role-text_primary,var(--lg-role-text_primary,inherit)))";
const onFill = "var(--lg-dyn-ink-on-button_primary_bg,var(--lg-dyn-role-button_primary_text,var(--lg-role-button_primary_text,var(--lg-l4-preset-ink))))";
export const lookCss = `
.lg-continue .lg-l4-icon{display:inline-flex;flex:none}
.lg-btn.lg-continue[data-l4-look="fill"]{--lg-btn-bg:var(--lg-dyn-role-button_primary_bg,var(--lg-role-button_primary_bg));color:${onFill}!important;border:0}
.lg-btn.lg-continue[data-l4-look="outline"],.lg-btn.lg-continue[data-l4-look="text_link"]{background:transparent!important;color:${brand}!important}
.lg-btn.lg-continue[data-l4-look="outline"]{border:2px solid currentColor!important}
.lg-btn.lg-continue[data-l4-look="soft"]{background:${wash}!important;color:${onWash}!important;border:0}
.lg-btn.lg-continue[data-l4-look="text_link"]{border:0!important;box-shadow:none!important}
.lg-btn.lg-continue[data-l4-look="text_link"] .lg-btn-label{text-decoration:underline}
.lg-btn.lg-continue[data-l4-look="text_link"].lg-l4-tap-floor{min-height:44px}
.lg-btn.lg-continue[data-l4-look][data-loading="true"] .lg-btn-spinner{border-color:currentColor;border-top-color:transparent}
.lg-continue.lg-l4-with-sub-line{flex-wrap:wrap;row-gap:.125em}
.lg-continue .lg-l4-sub-line{flex-basis:100%;min-width:0;overflow-wrap:anywhere;font-size:.8em;color:inherit;opacity:.8}
.lg-btn.lg-continue[data-l4-letters="as_typed"]{text-transform:none;letter-spacing:normal}
.lg-btn.lg-continue[data-l4-letters="caps_spaced"]{text-transform:uppercase;letter-spacing:.16em}
.lg-btn.lg-continue[data-l4-width="fit"]{width:fit-content;max-width:100%}
.lg-btn.lg-continue[data-l4-width="full"]{width:100%;max-width:100%}
.lg-btn.lg-continue[data-l4-width="fit"][data-lg-stick-fixed]:not([data-lg-pin-sizing]){width:fit-content!important;max-width:var(--lg-stick-width)!important;right:calc(100% - var(--lg-stick-left) - var(--lg-stick-width));margin-inline:auto!important}
`;
