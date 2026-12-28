// The look of the opened pages (a form, no list and no funnel): New product offer, an auction's product split and
// its Offer rules. Same values as the saved product offer in builder-design.ts. leadgenPageShell adds it last, and only
// for form: true. The doubled attribute outranks the shared rules of builderStyles.
export const formStyles = `
/* T289: the window of an offer rule, as the routing rules' window (T128). :where(...) leaves the boxes of the conditions alone. */
[data-builder][data-builder] #lg-frr-modal{
  padding:32px 10px;background:rgba(26,31,54,.42);
  & .lg-frr-modal{max-width:560px;padding:10px 12px;border:0;border-radius:9px;background:#fff;box-shadow:0 24px 64px rgba(20,28,46,.34)}
  & #lg-frr-modal-title{margin:0;color:var(--a-ink);font:700 13px/19px var(--a-font)}
  & .lg-frr-two{display:grid;grid-template-columns:minmax(0,1fr) 76px;gap:0 8px}
  & .form-group:where(:not(#lg-frr-cond-mount *)){margin:0;min-width:0}
  & .form-label:where(:not(#lg-frr-cond-mount *)){display:block;margin:9px 0 3px}
  & .form-help:where(:not(#lg-frr-cond-mount *)){margin:3px 0 0;color:var(--a-faint)}
  & :is(select,input:not([type=checkbox])):where(:not(#lg-frr-cond-mount *)){width:100%;min-width:0;height:30px;margin:0;border-color:#E1E6EE;line-height:16px;text-overflow:ellipsis}
  & .lg-frr-part{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:10px 0 6px}
  & .lg-frr-part>b{color:var(--a-ink);font:600 11.5px/1.45 var(--a-font)}
  & .lg-frr-two .lg-frr-seg~.form-help{margin-top:5px}
  & .lg-frr-seg{display:flex;width:max-content;max-width:100%;border:1px solid #E4E8EF;border-radius:7px;background:#fff}
  & .lg-frr-segitem{min-height:0;margin:0;padding:5px 10px;border:0;border-radius:6px;background:none;color:var(--a-muted);font:600 10.5px/16px var(--a-font);white-space:nowrap;cursor:pointer}
  & .lg-frr-segitem[aria-pressed=true]{background:var(--a-navy);color:#fff}
  & .lg-frr-fold{margin:0;padding:0;border:0;background:none}
  & .lg-frr-fold>summary{display:flex;align-items:center;gap:6px;margin:0;padding:8px 0;border:0;background:none;list-style:none;color:var(--a-ink);font:600 11.5px/17px var(--a-font);cursor:pointer}
  & .lg-frr-fold>summary::-webkit-details-marker{display:none}
  & .lg-frr-fold>summary::before{content:"";flex:none;border:4px solid transparent;border-left:5px solid var(--a-faint);border-right:0}
  & .lg-frr-fold[open]>summary::before{transform:rotate(90deg)}
  & [data-lg-frr-more]{margin-top:7px}
  & [data-lg-frr-more][open]>summary{padding-bottom:3px}
  & [data-lg-frr-more] .form-group{padding-bottom:14px}
  & [data-lg-frr-more] .form-label{margin-top:0}
  & label.lg-check:where(:not(#lg-frr-cond-mount *)){display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0;padding:6px 0;border-bottom:1px solid #EEF1F6;color:var(--a-ink);font:400 11.5px/1.45 var(--a-font)}
  & :is(#lg-frr-allowlisted,[data-lg-frr-answer]){flex:none;width:26px;height:15px;min-height:0;margin:0;padding:2px;border:0;border-radius:999px;background:#CFD6E1}
  & :is(#lg-frr-allowlisted,[data-lg-frr-answer]):checked{background:var(--a-navy)}
  & .lg-frr-modal>.toolbar{gap:6px;margin:7px 0 0;padding:0;border:0;background:none}
  /* T302: the rows of the conditions look as in Routing rules (builder-design.ts); here stands what this window has more. */
  & [data-lg-frr-rows]{
    & :is(.lg-rb-sentence,.lg-rb-advanced:not(.lg-frr-fold)){display:none}
    & .lg-rb-empty{margin:0;color:var(--a-faint);opacity:1}
    & .lg-rb-warning{padding:0;background:none;color:var(--a-faint);font:400 10.5px/1.45 var(--a-font)}
    & .lg-rb-row :is(select,input:not([type=checkbox])){height:30px;margin:0;border-color:#E1E6EE;line-height:16px;text-overflow:ellipsis}
    & .lg-rb-row select{padding-right:22px}
    & .lg-rb-joiner{flex:none;color:var(--a-faint);font:400 10.5px/30px var(--a-font)}
    & .lg-rb-hint{flex:0 0 100%;margin:0;color:var(--a-faint)}
    & .lg-rb-row:has(.lg-rb-from,.lg-rb-field-custom:not([hidden]))>:is(.lg-rb-field,.lg-rb-field-custom){flex-basis:84px}
    & .lg-rb-row:has(.lg-rb-from,.lg-rb-chips)>.lg-rb-op{flex-basis:92px;width:92px}
    & .lg-rb-row:has(.lg-rb-from)>.lg-rb-val{flex-grow:4}
    & .lg-rb-row:has(.lg-rb-chips)>.lg-rb-val{flex:0 0 100%}
    & .lg-rb-chips{display:flex;flex:0 0 100%;flex-wrap:wrap;gap:4px}
    & .lg-rb-chip{max-width:100%;overflow-wrap:anywhere}
    & .lg-frr-answers{
      flex:0 0 100%;min-width:0;
      &:has(>label:nth-child(7)){box-sizing:border-box;max-height:170px;overflow-y:auto;padding-right:6px}
      & >label{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0;padding:6px 0;border-bottom:1px solid #EEF1F6;color:var(--a-ink);font:400 11.5px/1.45 var(--a-font);cursor:pointer}
      & span{min-width:0;overflow-wrap:anywhere}
    }
    & .lg-rb-json{box-sizing:border-box;max-height:240px;margin:0;padding:6px 8px;overflow:auto;border-radius:7px;background:#F7F9FC;color:var(--a-ink);font-size:11px;line-height:1.45;white-space:pre-wrap;overflow-wrap:anywhere}
  }
}
[data-builder][data-builder]{
  font:400 12.5px/1.45 var(--a-font);
  & :is(.leadgen-tabs,.studio-tabs,.lg-insp-screens,.lg-atabs){gap:4px}
  & :is(.leadgen-tab,.studio-tab,.lg-atab,[role=tab],[data-insp-screen]){border:0;margin:0;border-radius:6px;padding:3px 8px;font:600 11px/1.45 var(--a-font)}
  & :is(.leadgen-tab,.studio-tab,.lg-atab,[role=tab],[data-insp-screen]):is(.active,[aria-selected=true],[aria-pressed=true]){background:var(--a-tint);color:var(--a-navy);font-weight:600}
  & .builder-head{flex-wrap:nowrap;min-height:0}
  & :is(.builder-head,.l8-header)>.builder-crumb{order:-1}
  & :is(.builder-crumb,.lg-editor-head>a:first-child){flex:none;padding:2px 8px;border-radius:6px;font:600 11.5px/18px var(--a-font)}
  & .builder-head :is(.lg-insp-host-save,[data-insp-host-save]){flex:none;white-space:nowrap}
  & :is(.card-title,.card h3,h2,h3,h4){font:700 12.5px/1.45 var(--a-font)}
  & :is(.builder-head b,.builder-head h1,.lg-editor-title){font:700 13px/1.4 var(--a-font)}
  & .card{border-color:#E1E6EE;padding:10px 12px}
  & .card .l8-header{min-height:0;padding:0 0 8px}
  & :is(.form-label,legend,label,.lg-insp-label,.p16 .form-label):where(:not(.lg-insp-toggle *)){letter-spacing:normal;text-transform:none;color:var(--a-muted);font:600 10.5px/1.45 var(--a-font)}
  & .form-help{font:400 10.5px/1.45 var(--a-font)}
  & :is(select,textarea,input:not([type=checkbox],[type=radio],[type=button],[type=submit],[type=range],[type=color],[type=hidden])){min-height:0;padding:6px 8px;border-color:#E1E6EE;border-radius:7px;font:400 11.5px/1.4 var(--a-font)}
  & select:not([multiple]){padding-right:24px}
  & :is(.btn,button,input[type=submit]):where(:not([role=tab],[role=switch],.studio-tab,.lg-atab,[data-insp-screen],[data-insp-option],[data-l8-rule-action],[data-insp-live-text],.lg-rb-chip *,.lg-dw *)){padding:5px 12px;border-radius:7px;font:600 11.5px/1.4 var(--a-font)}
  & .lg-dw :is(.btn,button){border-radius:7px;font:600 11.5px/1.4 var(--a-font)}
  & label:is(.l8-choice,.lg-radio,.lg-check,.p16-radio):has(>input[type=radio]){padding:5px 12px;border-radius:7px;font:600 11.5px/1.4 var(--a-font)}
  & :is(.btn-danger,#lg-frr-root .btn-danger,[data-frr-delete],[data-l8-action^=remove],[data-insp-control$="/used-by/delete"] button,[data-l8-remove-member],[data-l8-remove-rule],.lg-rb-chip button){color:#C0392B}
  & summary{font:600 11.5px/1.45 var(--a-font)}
  & :is(th,.table th):where(:not(.lg-dw *)){padding:5px 6px;border-color:#EEF1F6;background:none;color:var(--a-faint);font:700 9.5px/1.45 var(--a-font);letter-spacing:.05em;text-transform:uppercase}
  & :is(td,.table td):where(:not(.lg-dw *)){padding:6px;border-color:#EEF1F6;font-size:11.5px}
  & .table--sticky-edges :is(th:first-child,th:last-child){background:white}
  & :is(.table td .btn,.badge,.lg-frr-pill){white-space:nowrap}
  & :is(.badge.badge,.lg-frr-pill,.lg-frr-chip,.lg-rb-chiplet,.lg-sim-eligible,.lg-sim-excluded,.lg-elig-warn){border:0;padding:2px 8px;font:600 10.5px/1.4 var(--a-font)}
  & :is(.badge-published,.lg-frr-pill:not(.off)){background:#E3F4EC;color:#1F8A5B}
  & :is(.badge-draft,.lg-frr-pill.off){background:var(--a-tint);color:var(--a-muted);opacity:1}
  & .lg-rb-sentence{font-size:11.5px}
  & :is(.lg-rb-clusteractions,.lg-rb-cardactions){display:flex;flex-wrap:wrap;gap:6px;margin:6px 0 0}
  & .lg-rb-advanced{margin:6px 0 0}
  & .lg-rb-chip button{padding:0 4px;border:0;background:none;font:600 11.5px/1.4 var(--a-font)}
}
@media(max-width:640px){
  [data-builder][data-builder]{
    & .leadgen-tabs{padding-inline:8px}
    & #l8-members-form :is(tbody tr,td){border-color:#EEF1F6;background:white}
    & #l8-members-form td::before{color:var(--a-muted);font:600 10.5px/1.45 var(--a-font)}
  }
}
/* T285: the list of an auction's Offer rules: one line a rule in one white card; without room for a line, a card a rule.
   Bound to the list itself: the window #lg-frr-modal beside it keeps its look. */
[data-builder][data-builder] #lg-frr-root>[data-lg-frr-body]{
  padding:10px 12px;border:1px solid #E1E6EE;border-radius:9px;background:white;
  & .lg-frr-table{margin:0}
  & th{letter-spacing:.07em}
  & [data-frr-row]>td{white-space:nowrap}
  & :is(th,[data-frr-row]>td):nth-child(2){width:100%}
  & [data-frr-row]>td:nth-child(2){max-width:0;overflow:hidden;text-overflow:ellipsis;font-weight:600}
  & .form-help{white-space:normal}
  & .lg-frr-chip{box-sizing:border-box;max-width:160px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;vertical-align:top;background:var(--a-tint);color:var(--a-navy)}
  & [data-frr-row]:has(+[data-frr-refused])>td{border-bottom-color:transparent}
  & [data-frr-refused]>td{padding-top:0}
  & .toolbar{flex-flow:row wrap;justify-content:flex-start;margin:6px 0 0;padding:0;border:0;background:none}
  & [data-lg-frr-new]{padding:5px 6px;border:0;background:none;color:var(--a-navy)}
}
/* Up to 1100: the menu of the CMS and a redirect rule's label leave the name of a line no room. */
@media(max-width:1100px){
  [data-builder][data-builder] #lg-frr-root>[data-lg-frr-body]{
    padding:0;border:0;border-radius:0;background:none;
    & .lg-frr-table{display:block;position:relative}
    & thead{display:block;position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden;white-space:nowrap}
    & tbody{display:grid;grid-template-columns:minmax(0,1fr);gap:6px}
    & [data-frr-row]{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:baseline;gap:4px 8px;padding:8px 10px;border:1px solid #E1E6EE;border-radius:9px;background:white}
    & :is([data-frr-row],[data-frr-refused])>td{display:block;min-width:0;padding:0;border:0}
    & [data-frr-row]>td:nth-child(1){grid-area:2/1;color:var(--a-muted)}
    & [data-frr-row]>td:nth-child(1)::before{content:"Priority "}
    & [data-frr-row]>td:nth-child(2){grid-area:1/1/auto/3;width:auto;max-width:none}
    & [data-frr-row]>td:nth-child(3){grid-area:2/2/auto/4;color:var(--a-muted)}
    & [data-frr-row]>td:nth-child(4){grid-area:1/3}
    & [data-frr-row]>td:nth-child(5){grid-area:3/1/auto/4;display:flex;flex-wrap:wrap;gap:4px}
    & [data-frr-refused]{display:block}
    & [data-frr-refused] [role=alert]{position:static;width:auto;max-width:none}
  }
}
/* T305: the red line above that list keeps its distance to the first card or the table's box, also when it is scrolled into sight. */
[data-builder][data-builder] #lg-frr-root>#lg-frr-toplevel-error:not([hidden]){margin-bottom:6px!important;scroll-margin-top:8px}
/* T290: what stands above that list: names 3 above their box, settings 9 apart. Bound to the tab Rules while it is shown: the tab Rule
   beside it has the same fields, and the window #lg-frr-modal lies inside; both keep their look. */
[data-builder][data-builder] [data-insp-entry="scr-funnel-offer-rules"] [data-insp-tab="Rules"]:not([hidden]){
  display:grid;grid-template-columns:minmax(0,1fr);gap:9px;
  & :is(.form-group,[data-insp-widget-slot]):not(#lg-frr-modal *){margin:0;padding:0}
  & [data-insp-widget-slot]>.form-group+.form-group:not(#lg-frr-modal *){margin-top:9px}
  & .form-label:not(#lg-frr-modal *){margin:0 0 3px}
  & .lg-frr-picker:empty:not(#lg-frr-modal *){margin:0}
}
/* T297: the head of an auction stands in one row: its two tabs never break. On the phone only ‹ of the way back is seen (the word keeps
   its place for a screen reader), the name takes the free room, and what Save says gets a line of its own under the row;
   on wider windows a long refusal breaks into lines beside Save. */
[data-builder][data-builder] [data-insp-native="traffic-split"] .builder-head{
  &>.lg-insp-screens{flex:none;flex-wrap:nowrap}
  & [data-insp-screen]{white-space:nowrap}
  &>.lg-insp-host-save{flex:0 1 auto;min-width:0}
  & [data-insp-host-status]{min-width:0;white-space:normal}
}
@media(max-width:640px){
  [data-builder][data-builder] [data-insp-native="traffic-split"] .builder-head{
    flex-wrap:wrap;
    &>.builder-crumb>span{font-size:0;line-height:0}
    &>b{flex:1 1 0}
    &>.builder-spacer{display:none}
    &>.lg-insp-host-save{display:contents}
    & [data-insp-host-status]{order:1;flex:0 0 100%;white-space:normal}
  }
}
/* T343: New funnel. The way back, the name and Create funnel in one row; what the server says beside the button, on the phone under the row. */
[data-builder][data-builder] .lg-new-head{
  & #lg-quote-new-error{flex:1 1 0;min-width:0;color:#C0392B;font:600 11.5px/1.45 var(--a-font);text-align:right}
  & #lg-quote-new-save{flex:none;margin:-3px 0 -3px auto;border-color:var(--a-navy);white-space:nowrap}
  & #lg-quote-new-save[aria-disabled=true]{opacity:.55;cursor:default}
}
[data-builder][data-builder] #lg-quote-new-form{
  & .card{display:grid;grid-template-columns:minmax(0,1fr);gap:9px;max-width:540px;margin:0}
  & .form-group{margin:0;min-width:0}
  & .form-label{display:block;margin:0 0 3px}
  & :is(input,select){width:100%;min-width:0;height:30px;margin:0;line-height:16px;text-overflow:ellipsis}
  & #lg-q-activity-new{margin-top:6px}
  & #lg-q-verticals{display:flex;flex-wrap:wrap;gap:6px}
  & #lg-q-verticals:empty{display:none}
  & #lg-q-verticals button{max-width:100%;font-size:10.5px;border:1px solid #E1E6EE;background:#fff;color:var(--a-ink);overflow-wrap:anywhere;text-align:left;cursor:pointer}
  & #lg-q-verticals button[aria-pressed=true]{border-color:var(--a-navy);background:var(--a-navy);color:#fff}
  & .lg-new-add{display:flex;gap:6px;max-width:280px;margin-top:6px}
  & .lg-new-add button{flex:none;height:30px;white-space:nowrap}
  & .lg-new-line{margin:3px 0 0;color:#C0392B;font:600 11.5px/1.45 var(--a-font)}
}
@media(max-width:640px){
  [data-builder][data-builder] .lg-new-head{flex-wrap:wrap}
  [data-builder][data-builder] .lg-new-head #lg-quote-new-error{order:1;flex:0 0 100%;text-align:left}
}
`;
