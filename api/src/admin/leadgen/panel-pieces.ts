// The pieces that the side panel of the section editor and the Page frame share. builderStyles holds this sheet once.

/** Details of the side panel that aren't folds: rows that open, menus and the timeline keep their own look. */
export const notFolds = "[data-entry-fields],[data-insp-own],.builder-menu,[data-screen-timeline]";

// THE PLACES OF THE FOLD: one line each. The first one's id outweighs every rule of the side panel that isn't !important.
const foldPlaces = [
  ".lg-themes .lg-fold",
  "[data-insp-entry=theme-progress] .lg-insp-group",
  "[data-insp-entry=theme-templates] .lg-insp-group",
  ".l11-fold, [data-insp-entry*=connect] .lg-insp-group",
  "[data-insp-entry*=event] .lg-insp-group",
  "[data-insp-entry*=settings]:not([data-insp-entry=section-settings]) .lg-insp-group",
  "[data-insp-entry*=rule] .lg-insp-group",
  "[data-insp-entry*=offer]:not([data-insp-entry^=part-]) .lg-insp-group",
  "[data-insp-entry*=theme] .lg-insp-group",
  ".builder-theme>aside>details",
  ":is(.builder-theme,#lg-quote-editor) [data-insp-entry=part-defaults] details.lg-insp-group",
  ":is(.builder-theme,#lg-quote-editor) [data-insp-entry^=theme-] details.lg-insp-group",
  "#lg-quote-editor .lg-tpl2-right .lg-el-fold",
  `[data-builder-studio] [data-insp-root] :is([data-insp-entry^=part-],[data-insp-entry=section-settings]) details:not(${notFolds})`,
  "[data-builder-studio] [data-insp-root]>[data-insp-developer]",
  ".lg-fs-fold",
  "[data-l12-part=ab-names]>details",
  "[data-plan-names]",
  "[data-insp-entry*=offer] .lg-advanced-drawer",
];
const fold = `[data-builder] :is(${foldPlaces.join(",")})`;
// The More of an answer stands in a row with its arrows: no line and no space of its own.
const inRow = "[data-answer-more]";

// Rows that open an item, distinct from groups of settings.
const entry = "[data-builder] :is(#lg-quote-editor .lg-el-entry, [data-entry-fields], .lg-progress-step, details[data-open-row])";
// A row of a table that opens the row under it.
const entryLine = "[data-builder] #lg-quote-editor tr[data-open-row]";
const unit = "[data-builder] :is(#lg-quote-editor .lg-el-unit, .lg-themes .lg-el-unit, [data-look-control=number])";
const numberPlaces = [
  "[data-builder-studio] :is([data-insp-tab],[data-timing-wait],[data-screen-timeline])",
  "#lg-quote-editor [data-insp-root] [data-insp-entry=fn-values]",
  "#lg-quote-editor [data-insp-root] [data-insp-entry=fn-visits]",
];
const number = `[data-builder] :is(${numberPlaces.join(",")}) input[type=number]`;
const switches = [
  "#lg-quote-editor .lg-el-switch",
  "[data-studio-switches]>button[role=switch]",
  ".lg-insp-toggle",
  "[data-look-key]:has(>[data-look-input]>[data-look-control=toggle])",
  "[data-insp-entry*=connect] label:has(>input[role=switch])",
  "[data-insp-entry*=settings] label:has(>input[role=switch])",
  "[data-insp-entry*=rule] label:has(>input[role=switch])",
  "[data-insp-entry*=offer] label:has(>input[role=switch])",
  "[data-insp-entry=part-picture] label:has(>input[role=switch])",
  "[data-insp-entry=fn-board] label:has(>input[role=switch])",
  // Here the name stands beside the slot of its switch: the row is the control round both.
  ":is([data-insp-entry=theme-progress],[data-insp-entry*=offer],[data-insp-entry=part-checkout]) [data-insp-type=toggle]:has(>.form-label+[data-insp-widget-slot] input[role=switch])",
];
const sw = `[data-builder] :is(${switches.join(",")}):not([hidden])`;
// Boxes fill the width, so what follows a box, or a box after a button, stands under it: 6px above. Buttons stand beside
// each other: nothing above; the space of a bar shows only between its lines, when one wraps.
const box = ".form-control:not(button,[hidden])";
const boxUnder = `${box}+:is(.form-control,.btn):not([hidden],[data-insp-option],[aria-pressed]),:is(.btn,button):not([hidden])+${box}`;
// A closed fold has 6px under its words: as the last thing of a tab it needs 2px more, not the panel's 10px, or a full
// tab scrolls by those 10px alone.
const endsInFold = "[data-builder-studio] .studio-cell-inspector:has([data-insp-entry]:not([hidden])>[data-insp-tab]:not([hidden])>details.lg-insp-group:last-child:not([open],[hidden]))";
export const panelPieces = `
${entry}{margin:0;padding:0;border:0;border-bottom:1px solid #EEF1F6}
${entry}>summary{display:flex;align-items:center;gap:7px;box-sizing:border-box;height:32px!important;padding:0!important;list-style:none;cursor:pointer;font:600 11.5px/1.45 var(--a-font);color:var(--a-ink)}
${entry}>summary::-webkit-details-marker{display:none}
${entry}>summary::before,${fold}>summary::before{content:none!important}
${entry}>summary:hover{background:var(--a-tint);box-shadow:none}
${entry}>summary::after{content:"▸"!important;margin-left:auto;color:#6B7688;font-size:10px}
${entry}[open]>summary::after{content:"▾"!important}
${entryLine}{height:32px}
${entryLine}>*{padding-block:0!important;border-bottom:1px solid #EEF1F6!important;box-shadow:none!important}
${entryLine}+tr>*{box-shadow:none!important}
[data-builder] [data-l12-screen]:has(>[data-open-row]){border-bottom:0!important}
${unit}{display:inline-flex;align-items:center;gap:4px;flex:none;box-sizing:border-box;width:68px!important;border:1px solid #D6DDE8;border-radius:7px!important;padding:0 5px 0 8px;background:white;color:#6B7486;font:400 11.5px/1.45 var(--a-font)}
${unit}:focus-within{outline:2px solid var(--a-navy)}
${unit}>input[type=number]{-moz-appearance:textfield;flex:1;width:0!important;min-width:0!important;border:0!important;padding:6px 0!important;background:transparent;font:400 12px/1.45 var(--a-font)!important}
${unit}>input[type=number]::-webkit-inner-spin-button{display:none}
${number}{box-sizing:border-box;width:68px;min-width:0;min-height:0;max-width:100%;border-radius:7px;font-weight:400;padding:6px 5px 6px 8px}
${sw}{display:flex!important;align-items:center;justify-content:space-between;gap:6px;width:100%;min-height:30px!important;box-sizing:border-box;padding:0!important;margin:0!important;border-bottom:1px solid #EEF1F6!important;grid-column:1/-1}
${sw}>.form-label,${sw}>span:first-child:not([data-look-input]){order:-1;flex:1!important;margin:0}
${sw}>:is(input,[data-look-input]){order:2;margin:0}
${sw} [data-look-control=toggle],${sw}[role=switch]::after{content:"";appearance:none;flex:none;width:26px!important;height:15px!important;padding:0!important;border:0!important;border-radius:999px!important;background:radial-gradient(circle at 7.5px 50%,white 5.5px,transparent 6px) #CFD6E1!important}
${sw} [data-look-control=toggle]:checked,${sw}[aria-checked=true]::after{background:radial-gradient(circle at 18.5px 50%,white 5.5px,transparent 6px) #1B3A5C!important}
${sw}>.form-label{color:var(--a-ink);font:400 11.5px/1.45 var(--a-font)}
${sw}>[data-insp-widget-slot]{display:flex;flex:none;width:auto;min-height:0;padding:0!important;margin:0!important}
${sw}>[data-insp-widget-slot]>label{width:auto!important;min-height:0!important;border:0!important}
${sw}[data-part-hidden]{margin-top:9px!important}
[data-builder-studio] [data-insp-root] [data-insp-entry]>.studio-tabs{margin-inline:0!important;padding-inline:0!important}
[data-builder-studio] .studio-resize-handle{right:-13px}
${endsInFold}{padding-bottom:2px}
[data-builder-studio] [data-insp-live-notice]:not(:has([data-insp-save-cancel]:not([hidden]))){margin:0 0 3px;padding:2px 6px;min-height:0;font-size:11.5px;color:#8A5A00}

${fold}{margin:0;padding-top:0;border-top:1px solid var(--a-line)}
${fold}.lg-advanced-drawer{border-width:1px 0 0;border-radius:0;padding-inline:0}
${fold}>summary{display:flex;align-items:center;gap:6px;margin:0;padding:8px 0;color:var(--a-ink);font:600 11.5px/1.45 var(--a-font);list-style:none;cursor:pointer}
${fold}:where([data-builder-studio] [data-insp-root] *)>summary{padding-block:6px}
${fold}>summary::-webkit-details-marker{display:none}
${fold}>summary::after{content:"▸";margin-left:auto;color:#6B7688;font-size:10px}
${fold}[open]>summary::after{content:"▾"}
${fold}>summary:has(>[data-fs-set])::after{margin-left:0}
${fold}>summary:hover{box-shadow:none}
${fold}${inRow}{border-top:0}
${fold}${inRow}>summary{padding:0;line-height:16px}
${fold}.lg-el-fold>div{padding:2px 0}
${fold}:not(.lg-el-fold,${inRow})[open]>summary{padding-bottom:0;margin-bottom:0}
${fold}:not(.lg-el-fold,${inRow})[open]>:is([data-first-setting],.lg-insp-control,[data-colour-control],summary+*:not([hidden])){margin-block:9px 0}
${fold}:not(.lg-el-fold,${inRow})[open]>:is(.lg-insp-control,[data-colour-control])>.form-label:first-child{margin-top:0}
${fold}:not(${inRow})[open]>[data-first-setting]>.form-label:first-child{margin-top:0}
${fold}:not(${inRow})[open] :is(${boxUnder}){margin-top:6px}
[data-builder-studio] [data-insp-root] .form-input~[data-picture-row-actions]{margin-top:6px}
${fold}:not(${inRow})[open] :has(>.btn:first-child+.btn:not([aria-pressed])){row-gap:10px}
${fold}:is([data-after-setting],:not(.lg-insp-group,.lg-el-fold,[data-insp-developer],${inRow},:first-child,summary+*,details:not([open])+*)){margin-top:6px}
`;
