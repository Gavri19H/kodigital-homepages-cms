// P01 answer looks. Shared by the lazy "r6-p01" pack (visitor pages, Play) and the script-free Studio previews.
export const PICTURE_LOOKS = ["photo_band", "round_pop", "label_over", "label_under", "small_icon"] as const;
export type PictureLook = typeof PICTURE_LOOKS[number];

const root = "[data-component-type][data-r6-answer-look]";
const card = "button[data-lg-choice]:not([hidden])";
const photo = ":is(.lg-card-img,.lg-card-img-placeholder,.lg-card-icon,.lg-l2-media)";
const look = (name: string) => `${root}[data-r6-answer-look="${name}"] > ${card}`;
const tile = `${root}:not([data-r6-answer-look="tall_cards"]) > ${card}`;
const band = look("photo_band");
const round = look("round_pop");
const over = look("label_over");
const under = look("label_under");
const icon = look("small_icon");
const tall = look("tall_cards");
const picked = 'button[data-lg-choice]:is([aria-checked="true"],[data-selected="true"],.lg-selected)';
const brand = "var(--lg-dyn-role-brand_primary,var(--lg-primary,#1b3a5c))";
const ink = "var(--lg-dyn-role-button_primary_text,var(--lg-card,#fff))";
const bandColour = `var(--lg-r6-band,${brand})`;
const pickedColour = `var(--lg-r6-picked,${brand})`;

// Look is a layout preset; "Answers per row" still owns an authored column count.
export const answerStyleCss = `
${root}[data-r6-answer-look="tall_cards"]:not([style*="--lg-cols"]){grid-template-columns:repeat(auto-fit,minmax(6.5rem,1fr))}
${tall}{display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:8.75rem;gap:.5rem;white-space:normal;text-align:center}
${tall}{flex-wrap:nowrap!important}
${tall}>:is(.lg-l2-sub,.lg-tscard-subtitle,.lg-card-desc){flex-basis:auto!important;max-width:100%}
${tile}{box-sizing:border-box;min-width:0;max-width:100%;overflow-wrap:anywhere}
${band},${round},${over},${under},${icon}{display:grid;grid-template-columns:minmax(0,1fr);position:relative;isolation:isolate;gap:0;padding:0;overflow:hidden}
${tile}:has(>.lg-l2-media)>:is(.lg-card-img,.lg-card-img-placeholder,.lg-card-icon){display:none}
${tile}>.lg-l2-media>img{width:100%;height:100%;max-height:none}
${band}>${photo},${over}>${photo},${under}>${photo}{display:block;grid-row:1;grid-column:1;position:static;justify-self:stretch;width:100%;height:auto;max-height:none;aspect-ratio:4/3;object-fit:cover;margin:0}
${band}>.lg-card-title,${over}>.lg-card-title,${round}>.lg-card-title{box-sizing:border-box;max-width:100%;min-width:0;white-space:normal;overflow-wrap:anywhere;font-weight:700}
${band}>.lg-card-title{display:block;grid-row:2;grid-column:1;align-self:stretch;justify-self:stretch;width:100%;margin:0;padding:.5rem .75rem;border-radius:0;background:${bandColour};color:${ink};text-align:center}
${round}{overflow:visible;align-content:end;background:none;border-color:transparent;box-shadow:none}
${round}::before{content:"";grid-area:1/1;align-self:end;justify-self:center;width:100%;aspect-ratio:1;border-radius:50%;background:var(--lg-dyn-role-surface_wash,#eef1f5);pointer-events:none}
${round}>${photo}{display:block;grid-area:1/1;align-self:end;justify-self:center;position:relative;width:100%;height:auto;max-height:none;aspect-ratio:1/1.1;object-fit:contain!important;object-position:center bottom;margin:0}
${round}>.lg-card-title{grid-area:2/1;justify-self:center;position:relative;z-index:1;max-width:94%;margin:0;padding:.35em .75em;border-radius:999px;transform:translateY(-30%);background:${bandColour};color:${ink}}
${over}{align-content:start}
${over}>.lg-card-title{grid-area:1/1;align-self:end;justify-self:stretch;position:relative;z-index:1;margin:.35rem;padding:.4rem;border-radius:.25rem;background:var(--lg-dyn-role-card_background,#fff);color:var(--lg-dyn-role-text_primary,#1f2937);text-align:center}
${under}>.lg-card-title{grid-row:2;grid-column:1;margin:0;padding:.4rem;background:transparent;color:inherit;text-align:center}
${icon}{align-content:center;justify-items:center;gap:.25rem;padding:.5rem}
${icon}>${photo}{display:block;grid-row:1;grid-column:1;position:static;width:2rem;height:2rem;aspect-ratio:1;object-fit:contain!important;margin:0}
${icon}>.lg-card-title{grid-row:2;grid-column:1;margin:0;text-align:center}
${root} > ${card} > :is(.lg-card-desc,.lg-card-badge,.lg-card-check){grid-column:1}
[data-r6-fit="contain"] button[data-lg-choice] :is(.lg-l2-media img,.lg-l2-media video,.lg-card-img),[data-r6-fit="contain"] button[data-lg-choice] > .lg-card-img{object-fit:contain!important}
[data-r6-fit="cover"] button[data-lg-choice] :is(.lg-l2-media img,.lg-l2-media video),[data-r6-fit="cover"] button[data-lg-choice] > .lg-card-img{object-fit:cover!important}
[data-component-type][data-r6-hide-subtitles] button[data-lg-choice] :is(.lg-tscard-subtitle,.lg-card-desc,.lg-l2-sub){display:none!important}
[data-component-type][data-r6-picked-colour] > ${picked}{border-color:${pickedColour}!important}
[data-component-type][data-r6-picked-colour]:not([data-r6-answer-picked]) > ${picked}:not(:has(>.lg-card-check,>.lg-check-badge)){background:${pickedColour}!important;color:var(--lg-r6-picked-ink,inherit)}
[data-component-type][data-r6-picked-colour] > ${picked} > :is(.lg-card-check,.lg-check-badge){background:${pickedColour};color:var(--lg-r6-picked-ink,inherit)}
[data-component-type][data-r6-answer-picked="outline"] > ${picked}:not([data-r6-own-marker]){background:var(--lg-answer-bg,var(--lg-dyn-role-card_background,var(--lg-card,#fff)));color:var(--lg-dyn-role-text_primary,inherit);border-color:${pickedColour};box-shadow:inset 0 0 0 2px ${pickedColour}}
[data-component-type][data-r6-answer-picked="outline"] > button[data-lg-choice]:not([data-r6-own-marker]) > :is(.lg-card-check,.lg-check-badge){display:none!important}
[data-component-type][data-r6-band] > button[data-lg-choice] > .lg-card-img + .lg-card-title{--lg-dyn-role-brand_primary:var(--lg-r6-band)}
[data-r6-search] > .lg-r6-picture-search{grid-column:1/-1;display:block;min-width:0;width:100%;box-sizing:border-box}
[data-r6-search] > .lg-r6-picture-search input{width:100%;box-sizing:border-box}
[data-r6-search] > [data-r6-filtered]{display:none!important}
`;
