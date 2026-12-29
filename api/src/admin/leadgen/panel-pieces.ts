// The pieces that the side panel of the section editor and the Page frame share. builderStyles holds this sheet once.

/** Details of the side panel that aren't folds: rows that open, menus and the timeline keep their own look. */
export const notFolds = "[data-entry-fields],[data-insp-own],.builder-menu,[data-screen-timeline]";

// THE PLACES OF THE FOLD: one line each. The first one's id outweighs every rule of the side panel that isn't !important.
const foldPlaces = [
  ".builder-theme>aside>details",
  ":is(.builder-theme,#lg-quote-editor) [data-insp-entry=part-defaults] details.lg-insp-group",
  ":is(.builder-theme,#lg-quote-editor) [data-insp-entry^=theme-] details.lg-insp-group",
  "#lg-quote-editor .lg-tpl2-right .lg-el-fold",
  `[data-builder-studio] [data-insp-root] :is([data-insp-entry^=part-],[data-insp-entry=section-settings]) details:not(${notFolds})`,
  "[data-builder-studio] [data-insp-root]>[data-insp-developer]",
];
const fold = `[data-builder] :is(${foldPlaces.join(",")})`;
// The More of an answer stands in a row with its arrows: no line and no space of its own.
const inRow = "[data-answer-more]";

export const panelPieces = `
${fold}{margin:0;padding-top:0;border-top:1px solid var(--a-line)}
${fold}>summary{display:flex;align-items:center;gap:6px;margin:0;padding:8px 0;color:var(--a-ink);font:600 11.5px/1.45 var(--a-font);list-style:none;cursor:pointer}
${fold}>summary::-webkit-details-marker{display:none}
${fold}>summary::after{content:"▸";margin-left:auto;color:#6B7688;font-size:10px}
${fold}[open]>summary::after{content:"▾"}
${fold}>summary:hover{box-shadow:none}
${fold}${inRow}{border-top:0}
${fold}${inRow}>summary{padding:0;line-height:16px}
${fold}.lg-el-fold>div{padding:2px 0}
${fold}:not(.lg-el-fold,${inRow})[open]>summary{padding-bottom:0;margin-bottom:0}
${fold}:not(.lg-el-fold,${inRow})[open]>:is([data-first-setting],.lg-insp-control,[data-colour-control],summary+*:not([hidden])){margin-block:9px 0}
${fold}:not(.lg-el-fold,${inRow})[open]>:is(.lg-insp-control,[data-colour-control])>.form-label:first-child{margin-top:0}
${fold}:not(${inRow})[open]>[data-first-setting]>.form-label:first-child{margin-top:0}
${fold}:not(${inRow})[open] :is(.form-control,.btn,button):not([hidden])+:is(.form-control,.btn):not([hidden],[data-insp-option]){margin-top:6px}
${fold}:is([data-after-setting],:not(.lg-insp-group,.lg-el-fold,[data-insp-developer],${inRow},:first-child,summary+*,details:not([open])+*)){margin-top:6px}
`;
