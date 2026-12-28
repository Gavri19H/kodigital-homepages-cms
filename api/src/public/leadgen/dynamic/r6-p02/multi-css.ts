import { PHONE_MAX } from "../l2/shared/choice-look-css";

// The script-free Studio canvas and the lazy visitor stylesheet share these rules.
// Specificity exceeds the base design's answer states. A per-answer colour stays above the part.
const card = ".lg-card-grid[data-component-type] > .lg-card-multi";
const selected = ':is(.lg-selected,[aria-checked="true"],[data-selected="true"])';
const buttons = '[data-multi-buttons]' + card;
const outline = '[data-multi-outline]' + card + ':not([data-multi-own-marker])';
const picked = '[data-multi-picked-colour]' + card + selected;
export const multiCss = `
[data-multi-buttons="stack"].lg-card-grid{display:flex;flex-direction:column}
@media (max-width:${PHONE_MAX}){[data-multi-buttons="stack"].lg-card-grid[data-l2-phone-cols]{display:grid}}
${buttons}{display:flex;align-items:center;justify-content:center;flex-direction:row;padding:.65em 1em;min-height:44px;border-radius:var(--lg-radius-md,8px)}
${outline} > :is(.lg-check-hollow,.lg-check-badge){display:none}
${outline}${selected}{border:2px solid var(--multi-picked,var(--lg-role-brand_primary,currentColor));background:var(--lg-answer-bg,var(--lg-role-card_background,transparent))}
${picked}{border-color:var(--multi-picked)}
[data-multi-picked-colour]:not([data-multi-outline])${card}${selected}{background:var(--lg-answer-bg,color-mix(in srgb,var(--multi-picked) 16%,var(--lg-role-card_background,white)))}
${picked} > .lg-check-badge{background:var(--multi-picked)}
@media (max-width:600px){[data-multi-icon-colour] .lg-l2-media[data-l2-media="icon"],[data-multi-icon-colour] .lg-card-icon{color:var(--multi-icon)}}
[data-multi-subtitles="hide"] > [data-lg-choice] > .lg-card-subtitle{display:none}
`;
