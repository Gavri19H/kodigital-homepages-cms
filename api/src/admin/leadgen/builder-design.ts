import { DIALOG_SHADE } from "./studio/messages";
import { LEADGEN_FONT_FACE_CSS } from "../../public/leadgen/designs/fonts.generated";
import { panelPieces } from "./panel-pieces";
import { formStyles } from "./builder-form";
import { FUNNEL_RULES } from "./inspector/screen-entries";

export function builderCount(total: number | null): string {
  return typeof total === "number" ? `<span class="lg-chip">${total} ${total === 1 ? "result" : "results"}</span>` : "";
}

// Use the real responsive width in the two standalone previews. The frame
// scales to fit its pane without changing the record, theme or preview URL.
export function builderDevices(selected: "mobile" | "desktop"): string {
  return `<div class="studio-preview-device" data-builder-devices role="group" aria-label="Device">
    <button type="button" data-builder-device="mobile" aria-pressed="${selected === "mobile"}">Phone</button>
    <button type="button" data-builder-device="desktop" aria-pressed="${selected === "desktop"}">Desktop</button>
  </div>`;
}

export const builderDeviceScript = `
(function () {
  var group = document.querySelector('[data-builder-devices]');
  var frame = document.querySelector('#lg-tpl-canvas-iframe, .builder-theme .tm-canvas-frame');
  if (!group || !frame) return;
  var buttons = group.querySelectorAll('[data-builder-device]');
  function fit() {
    var available = frame.parentNode.clientWidth;
    if (available) frame.style.zoom = String(Math.min(1, available / frame.offsetWidth));
  }
  function show(button) {
    Array.prototype.forEach.call(buttons, function (other) { other.setAttribute('aria-pressed', String(button === other)); });
    frame.setAttribute('data-builder-viewport', button.getAttribute('data-builder-device'));
    fit();
  }
  Array.prototype.forEach.call(buttons, function (button) {
    button.addEventListener('click', function () { show(button); });
    if (button.getAttribute('aria-pressed') === 'true') show(button);
  });
  if (typeof ResizeObserver === 'function') new ResizeObserver(fit).observe(frame.parentNode);
}());`;

// Editor chrome only. The visitor page supplies its own fonts and theme inside
// the device. The classic routes do not include this stylesheet.
// Inter 400, 600 and 700 for the two new editors, from this same address; swap: the words stand before the files do.
export const editorFontFaces = LEADGEN_FONT_FACE_CSS.Inter ?? "";

const slotWindow = "[data-builder] #lg-quote-editor :is([data-shared-ab-dialog],[data-shared-ruled-dialog])";
const pickRoot = "[data-builder] :is(#lg-quote-editor,#settings-editor-form)";

const conditionRows = ":is(#lg-qr-rail[data-qr-screens],#lg-frr-cond-mount[data-lg-frr-rows],[data-l1-if-cond],[data-l7-inline] #lg-l7-cond)";

export const builderStyles = `
[data-builder],body:has([data-builder])>:is(#lg-dyn-var-picker,.lg-tpl2-tpl-menu),body:has([data-builder])>.lg-board-guard,body:has([data-builder] #lg-quote-editor)>dialog[data-lg-own-values] {
  --a-bg:#EDF0F4;--a-line:#E4E8EF;--a-ink:#1A1F36;--a-muted:#6B7486;--a-faint:#8A93A3;--a-navy:#1B3A5C;--a-tint:#EAF0F6;
  --a-font:"Inter",ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;
  --c-primary:var(--a-navy);--c-muted:var(--a-muted);--c-text:var(--a-ink);--c-border:var(--a-line);--c-surface:#fff;
  font:13px/1.45 var(--a-font);color:var(--a-ink);color-scheme:light;background:var(--a-bg);min-width:0;
}
[data-builder] *,[data-builder] *::before,[data-builder] *::after{box-sizing:border-box}
/* These dialogs and menus mount on the document body, outside the editor. */
body:has([data-builder])>.lg-board-guard{background:${DIALOG_SHADE}}
body:has([data-builder])>.lg-tpl2-tpl-menu{background:white;border-radius:8px;padding:4px}
body:has([data-builder])>#lg-dyn-var-picker button,
body:has([data-builder])>.lg-tpl2-tpl-menu button{
  font:600 12px/1.45 var(--a-font);padding:5px 10px;color:var(--a-navy);background:white;border:1px solid var(--a-line);border-radius:8px;cursor:pointer}
body:has([data-builder])>.lg-board-guard button{font:600 11.5px/1.45 var(--a-font);padding:5px 12px;color:var(--a-navy);background:white;border:1px solid var(--a-line);border-radius:7px;cursor:pointer}
body:has([data-builder])>.lg-board-guard .lg-board-guard-panel{border-radius:9px}
body:has([data-builder])>.lg-board-guard .lg-board-guard-body{font-size:12.5px}
body:has([data-builder])>.lg-board-guard .btn-primary{background:var(--a-navy);color:white}
body:has([data-builder])>.lg-board-guard .lg-board-guard-foot,body:has([data-builder] #lg-quote-editor)>dialog[data-lg-own-values] .lg-board-guard-foot{background:white}
body:has([data-builder] #lg-quote-editor)>dialog[data-lg-own-values]{margin:auto;width:min(460px,92vw);padding:0;overflow:hidden;background:white;border:0;border-radius:9px;box-shadow:0 24px 64px rgba(20,28,46,.34);font-size:12.5px}
body:has([data-builder] #lg-quote-editor)>dialog[data-lg-own-values]::backdrop{background:${DIALOG_SHADE}}
body:has([data-builder] #lg-quote-editor)>dialog[data-lg-own-values] p{margin:0;padding:16px 18px;line-height:1.5}
body:has([data-builder] #lg-quote-editor)>dialog[data-lg-own-values] button{font:600 11.5px/1.45 var(--a-font);padding:5px 12px;margin:0;color:var(--a-navy);background:white;border:1px solid var(--a-line);border-radius:7px;cursor:pointer}
body:has([data-builder] #lg-quote-editor)>dialog[data-lg-own-values] .btn-primary{background:var(--a-navy);color:white}
body:has([data-builder])>.lg-tpl2-tpl-menu button{border:0;font-size:11.5px;padding:4px 7px}
body:has([data-builder])>:is(.lg-tpl2-tpl-menu,#lg-dyn-var-picker) button:hover{background:var(--a-tint)}
body:has([data-builder])>#lg-dyn-var-picker input{font:400 13px/1.45 var(--a-font);padding:7px 8px;border:1px solid var(--a-line);border-radius:8px}
/* The section and funnel editors' value window. Its own style sheet (var-picker.ts) comes later on the page, so each rule names the body too. */
body:has([data-builder])>#lg-dyn-var-picker{background:white;border:1px solid #D6DDE8;border-radius:9px}
/* Only the list scrolls. Every part has its own row, so a missing note, line or Preview moves nothing. */
body:has([data-builder])>#lg-dyn-var-picker{grid-template-rows:repeat(4,auto) minmax(0,1fr) auto}
body:has([data-builder])>#lg-dyn-var-picker>input{grid-row:2}
body:has([data-builder])>#lg-dyn-var-picker>[data-dyn-var-note]{grid-row:3;font:400 10.5px/1.45 var(--a-font);color:#8A93A3}
body:has([data-builder])>#lg-dyn-var-picker>p[role]{grid-row:4}
body:has([data-builder])>#lg-dyn-var-picker>[data-dyn-var-list]{grid-row:5;overflow-y:auto}
body:has([data-builder])>#lg-dyn-var-picker>[data-dyn-var-list]:not(:empty){margin-top:6px}
body:has([data-builder])>#lg-dyn-var-picker>[data-dyn-var-dialog-preview]{grid-row:6}
body:has([data-builder])>#lg-dyn-var-picker h2{font:700 13px/1.45 var(--a-font)}
body:has([data-builder])>#lg-dyn-var-picker button{font:600 11.5px/1.45 var(--a-font);padding:5px 12px;border:1px solid var(--a-line);border-radius:7px}
body:has([data-builder])>#lg-dyn-var-picker [data-dyn-var-list] button{display:block;white-space:normal;overflow-wrap:anywhere;height:auto;color:var(--a-navy)}
body:has([data-builder])>#lg-dyn-var-picker [data-dyn-var-list] button:has(.var-screen){display:flex}
body:has([data-builder])>#lg-dyn-var-picker [data-dyn-var-list] button:hover{background:var(--a-tint)}
body:has([data-builder])>#lg-dyn-var-picker button>span{min-width:40px;overflow:hidden;text-overflow:ellipsis}
body:has([data-builder])>#lg-dyn-var-picker .var-screen{flex-shrink:1000;font-size:11.5px;font-weight:400}
body:has([data-builder])>#lg-dyn-var-picker :is(fieldset,details){margin-top:10px;min-width:0}
#lg-dyn-var-picker details>summary{cursor:pointer;margin-bottom:4px}
body:has([data-builder])>#lg-dyn-var-picker fieldset:first-child{margin-top:4px}
body:has([data-builder])>#lg-dyn-var-picker :is(legend,summary){font:700 9.5px/1.45 var(--a-font);letter-spacing:.07em;text-transform:uppercase;color:var(--a-faint)}
body:has([data-builder])>#lg-dyn-var-picker :is(input,select){font:400 11.5px/1.45 var(--a-font);padding:6px 8px;color:var(--a-ink);background-color:white;border:1px solid #E1E6EE;border-radius:7px;box-shadow:none}
body:has([data-builder])>#lg-dyn-var-picker select{margin-top:3px;appearance:none;background-image:linear-gradient(45deg,transparent 50%,var(--a-faint) 50%),linear-gradient(135deg,var(--a-faint) 50%,transparent 50%);
  background-position:calc(100% - 12px) 50%,calc(100% - 8px) 50%;background-repeat:no-repeat;background-size:4px 4px;padding-right:24px;text-overflow:ellipsis}
body:has([data-builder])>#lg-dyn-var-picker :focus-visible{outline:2px solid var(--a-navy);outline-offset:-2px}
body:has([data-builder])>#lg-dyn-var-picker p{font-size:11.5px}
body:has([data-builder])>#lg-dyn-var-picker :is(p[role=alert],[data-sample-error]:not([hidden])){display:block;margin:4px 0 0;color:#C0392B;font:600 11.5px/1.45 var(--a-font)}
body:has([data-builder])>#lg-dyn-var-picker [data-dyn-var-preview]{margin-top:10px;font:400 11.5px/1.45 var(--a-font)}
body:has([data-builder])>#lg-dyn-var-picker [data-dyn-var-preview] :is(strong,label,div:has(>output)){margin:4px 0 0;font:600 10.5px/1.45 var(--a-font);color:var(--a-muted)}
body:has([data-builder])>#lg-dyn-var-picker [data-dyn-var-preview] output{font:400 11.5px/1.45 var(--a-font);color:var(--a-ink)}
[data-builder] [hidden],[data-builder] .lg-hidden{display:none!important}
/* The admin button transition would slide the ring through the edges of these scrollable lists and slots. */
[data-builder] .builder-theme .btn,[data-builder-studio] [data-l12-show-add],body:has([data-builder])>#lg-dyn-var-picker .btn{
  transition-property:background-color,border-color,color,box-shadow
}
/* The ring of the keyboard: the colour of the control's own words, 1px in from its edge. :focus-visible is repeated only for strength. */
[data-builder] :is(:focus-visible:not(input,select,textarea,[role=switch]),label:has(>input[type=radio]:focus-visible:focus-visible),.lg-override-switch>label:focus-within,.lg-pick-row:focus-within){outline:2px solid currentColor;outline-offset:-3px!important}
[data-builder] .lg-kebab-btn:focus-visible:focus-visible:focus-visible{outline-color:var(--a-navy)}
[data-builder] .lg-themes .lg-lib-card.in-current:focus-visible:focus-visible{outline-color:#fff}
/* Boxes and lists: navy at the edge. Switches: navy, 2px outside. */
[data-builder] :is(input,select,textarea):focus-visible:focus-visible:focus-visible{outline:2px solid var(--a-navy);outline-offset:-2px!important}
[data-builder] :is(input[type=checkbox],[role=switch]):focus-visible:focus-visible:focus-visible{outline:2px solid var(--a-navy);outline-offset:2px!important;scroll-margin:6px}
/* A name in Layers rings its whole row. */
[data-builder] .studio-outline-line:has(>[data-outline-row]:focus-visible){outline:2px solid currentColor;outline-offset:-3px}
[data-builder] .studio-outline-line>[data-outline-row]:focus-visible:focus-visible:focus-visible{outline:none}
/* Words without a margin: 1px outside them. */
[data-builder] :is(a:not([class]),summary:not([class]):not(:is(.builder-menu,.builder-context,.studio-check,[data-l12-screens]) *),.builder-name,a.form-help,.lg-add-section,.lg-col-title,
  .lg-progress-add,[data-insp-live-text],.lg-publish-why-fix,[data-part-warnings] li>button,
  .studio-timing-link,[data-timing-rows] [role=button],.studio-add-condition-btn,[data-rules-remove-condition],[data-section-links]>button,button[data-answer-status],
  [data-studio-jump],[data-developer-link],.lg-el-add,
  [data-check-again],[data-check-fix],[data-warning-fix]):focus-visible:focus-visible:focus-visible{outline-offset:1px!important;scroll-margin:5px}
/* Room for that ring in the side panel's boxes that would cut it; nothing moves. */
[data-builder-studio] [data-insp-widget-slot]:has(.studio-timing-link,.studio-add-condition-btn,[data-section-links],[data-studio-jump],[data-developer-link]){padding:4px!important;margin:-4px!important;max-width:none!important}
[data-builder] [data-insp-widget-slot]:is([data-insp-covers*="/answers"],[data-insp-covers^=theme-progress],[data-insp-covers^=fn-publish]){padding:0 4px 4px!important;margin:0 -4px -4px!important;max-width:none!important}
/* Every box of a part that holds a switch lets the ring out on every side; flow-root keeps its own margins inside, so nothing moves.
   Not the three boxes above, and not lists of rows, rules, reviews, tables and code: they can be wider than the panel and keep their own sideways bar, so they get the same room instead. */
[data-builder-studio] [data-insp-entry^=part-] [data-insp-widget-slot]:has(:is(input[type=checkbox],[role=switch])):not(:is([data-insp-covers*="/answers"],[data-insp-covers^=theme-progress],[data-insp-covers^=fn-publish]),[data-insp-widget-slot=list],[data-insp-widget-slot=rules],[data-insp-widget-slot^=r6-p11],:has(table,pre)){overflow:visible}
:where([data-builder-studio] [data-insp-entry^=part-] [data-insp-widget-slot]:has(:is(input[type=checkbox],[role=switch]))){display:flow-root}
[data-builder-studio] [data-insp-entry^=part-] [data-insp-widget-slot]:has(:is(input[type=checkbox],[role=switch])):is([data-insp-widget-slot=list],[data-insp-widget-slot=rules],[data-insp-widget-slot^=r6-p11],:has(table,pre)){padding:0 4px 4px!important;margin:0 -4px -4px!important;max-width:none!important}
[data-builder] :where(a){color:var(--a-navy);text-decoration:none}
[data-builder] :is(.btn,button,input[type=button],input[type=submit],.builder-menu>summary):where(:not([data-insp-option],[role=switch],.lg-qr-act,.lg-qr-segitem,.lg-qr-x,.lg-qr-newbtn)){
  display:inline-flex;justify-content:center;gap:5px;align-items:center;max-width:100%;min-height:0;
  padding:5px 12px;border:1px solid var(--a-line);border-radius:8px;background:#fff;color:var(--a-navy);
  font:600 13px/1.45 var(--a-font);text-decoration:none;cursor:pointer;box-shadow:none;white-space:normal
}
[data-builder] :is(.btn-primary,.btn.btn-primary,#lg-variant-save,[data-insp-host-save]){
  color:#fff;background:var(--a-navy);border:1px solid var(--a-navy)
}
[data-builder] :is(.btn-danger,#lg-section-archive,[data-outline-act=delete]){color:#A3302A;background:#fff}
[data-builder] :is(button,.btn,summary):where(:not(.lg-qr-act,.lg-qr-segitem,.lg-qr-x,.lg-qr-newbtn,.lg-qr-swi,[data-builder-studio] :is([data-insp-action=nudge],[data-insp-action=remove-from-row])[aria-disabled=true])):not(:disabled):hover{box-shadow:inset 0 0 0 1px #91a4ba;text-decoration:none}
[data-builder] :is(button,.btn):is(:disabled,[aria-disabled=true]){
  cursor:default;opacity:1!important;color:#2A3346!important;background:#EEF1F6!important;border-color:#D6DDE8!important;box-shadow:none!important
}
[data-builder] :is(input,select,textarea){min-width:0;max-width:100%;font-family:var(--a-font);accent-color:var(--a-navy)}
[data-builder] :is(select,textarea,input:not([type=checkbox],[type=radio],[type=button],[type=submit],[type=range],[type=color],[type=hidden])) {
  color:var(--a-ink);background-color:white;font:400 13px/1.45 var(--a-font);padding:5px 8px;
  min-height:36px;height:auto;border:1px solid #E1E6EE;border-radius:8px;box-shadow:none
}
[data-builder] select:not([multiple]){appearance:none;background-image:linear-gradient(45deg,transparent 50%,var(--a-faint) 50%),linear-gradient(135deg,var(--a-faint) 50%,transparent 50%);
  background-position:calc(100% - 12px) 50%,calc(100% - 8px) 50%;background-repeat:no-repeat;background-size:4px 4px;padding-right:24px;text-overflow:ellipsis}
[data-builder] textarea{width:100%;resize:vertical}
[data-builder] input[type=checkbox]{appearance:none;margin:0 3px 0 0;vertical-align:middle;cursor:pointer;
  width:26px;height:15px;flex:none;background:#cfd6e1;border:none;border-radius:9px;padding:2px}
[data-builder] input[type=checkbox]::before{content:"";display:block;width:11px;height:11px;background:white;border-radius:50%}
[data-builder] input[type=checkbox]:checked{background:var(--a-navy)}
[data-builder] input[type=checkbox]:checked::before{transform:translateX(11px)}
[data-builder] :is(input,select):disabled{opacity:.66}
[data-builder] :is(.form-group,fieldset,.lg-insp,.lg-insp-host,[data-insp-control],[data-insp-entry],[data-insp-tab],[data-insp-widget-slot]){min-width:0;max-width:100%;overflow-wrap:anywhere}
[data-builder] :is(.form-group,.lg-inspector-field){margin:0 0 12px}
[data-builder] :is(label,.form-label,legend,.lg-insp-label){font:600 11px/1.45 var(--a-font);color:var(--a-muted);text-transform:none;letter-spacing:normal}
[data-builder] :is(.form-label,legend){display:block;margin:8px 0 4px}
[data-builder] :is(.lg-insp-control>.form-label,.form-group>label,.lg-choice-cell-label,.lg-choice-style-label,.l8-grid .form-label,.lg-tpl2-field>label):where(:not(:has(input[type=checkbox],input[type=radio]))){
  display:block;font:600 11px/1.45 var(--a-font);color:var(--a-muted);letter-spacing:.05em;text-transform:uppercase;margin:0 0 4px
}
[data-builder] :is(.form-label,label) :is(input,select,textarea){text-transform:none;letter-spacing:normal}
[data-builder] .lg-insp-control>:is(input:not([type=checkbox],[type=radio],[type=color]),select,textarea){width:100%}
[data-builder] .form-help{font:400 11px/1.45 var(--a-font);color:var(--a-muted)}
[data-builder] :is(.builder-group,.studio-outline [data-outline-settings],.studio-parts [data-part-group]>summary){
  font:700 11px/1.45 var(--a-font);letter-spacing:.09em;text-transform:uppercase;color:var(--a-faint);margin:6px 2px;padding:0;background:none;border:0
}
[data-builder] :is(.studio-topbar,.lg-editor-head,.l8-header,.builder-workbar,.builder-head){
  display:flex;align-items:center;flex-wrap:wrap;gap:8px;min-height:44px;padding:8px 12px;
  background:white;border-bottom:1px solid var(--a-line);margin:0
}
[data-builder] :is(.builder-title,h1,h2,.lg-editor-title,.card-title,.builder-head b){font:700 16px/1.45 var(--a-font);margin:0;letter-spacing:normal;min-width:0;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[data-builder] :is(h3,h4){font:600 12px/1.45 var(--a-font);margin:8px 0 4px}
[data-builder] :is(.builder-crumb,.lg-editor-head>a:first-child,.lg-chip,.lg-editor-pubid,.builder-context>summary){
  background:var(--a-tint);font:400 11px/1.45 var(--a-font);border:0;border-radius:999px;padding:3px 8px;color:var(--a-muted)
}
[data-builder] :is(.badge,.studio-status-pill,[data-studio-mapping-badge],[data-insp-option]:not(.lg-insp-pics button),[data-part-where],[data-play-mode],[data-play-state]){
  font:400 11px/1.45 var(--a-font);border-radius:999px;padding:2px 8px;min-height:0
}
[data-builder] :is(.builder-spacer,.lg-editor-spacer){flex:1}
[data-builder] :is(.studio-tabs,.leadgen-tabs,.lg-qtabs,.studio-add-tabs,[data-play-tabs],.lg-insp-screens),
[data-builder] [data-insp-root] .studio-tabs{
  display:flex;align-items:center;flex-wrap:nowrap;gap:3px;background:white;border-bottom:1px solid var(--a-line);
  margin:0 0 12px;padding:0 0 8px;height:auto;min-height:0;min-width:0;max-width:100%;overflow-x:auto;scrollbar-width:thin
}
[data-builder] :is(.leadgen-tabs,.lg-qtabs,.lg-insp-screens){padding:8px 12px;margin-bottom:0}
[data-builder] :is(.studio-tabs,.lg-qtabs,.leadgen-tabs,.lg-insp-screens,.studio-add-tabs,[data-play-tabs],.builder-workbar)
  :is(.studio-tab,.lg-qtab,.leadgen-tab,[role=tab],[data-insp-screen],[data-studio-drawer-tab]){
  flex:none;white-space:nowrap;font:600 11px/1.45 var(--a-font);padding:4px 6px;border-radius:999px;border:0;
  background:transparent;color:var(--a-muted);min-height:0;margin:0
}
[data-builder] :is(.studio-tabs,.lg-qtabs,.leadgen-tabs,.lg-insp-screens,.studio-add-tabs,[data-play-tabs],.builder-workbar)
  :is(.active,[aria-selected=true],[aria-pressed=true]){
  background:var(--a-tint);color:var(--a-navy);font-weight:700;box-shadow:none
}
/* Layout and Settings: one joined bar, as Phone and Desktop. The second covers the row's 8 px gap and one line. */
[data-builder] .builder-workbar>[data-template-view]{flex:none;position:relative;margin:0;padding:5px 10px;border:1px solid #E1E6EE;border-radius:7px 0 0 7px;background:#fff;color:var(--a-muted);font:600 10.5px/1.45 var(--a-font);white-space:nowrap}
[data-builder] .builder-workbar>[data-template-view]+[data-template-view]{margin-left:-9px;border-radius:0 7px 7px 0}
[data-builder] .builder-workbar>[data-template-view][aria-pressed=true]{z-index:1;border-color:var(--a-navy);background:var(--a-navy);color:#fff;font-weight:600}
[data-builder] .builder-workbar>[data-template-view]:focus-visible{z-index:2}
[data-builder] :is([data-insp-option],[data-play-mode],[data-part-where],[data-play-state],[data-preview-device],[data-studio-overlay-toggle])[aria-pressed=true]{
  background:var(--a-navy);color:#fff;border-color:var(--a-navy)
}
[data-builder] :is(.card,.lg-insp-native,.lg-insp-host){border:1px solid var(--a-line);border-radius:9px;background:#fff;box-shadow:none;padding:12px;min-width:0;margin:0}
[data-builder] :is(.lg-insp-host,.lg-insp-native) .lg-insp-host{border:0;padding:0}
[data-builder] .lg-insp-host>[data-insp-root]{padding:10px 12px}
[data-builder] :is(.modal-content,dialog,.modal-panel){font:13px/1.45 var(--a-font);border:1px solid #cfd6e1;border-radius:11px;padding:12px;box-shadow:0 18px 40px rgba(20,35,60,.25)}
[data-builder] :is(.alert,[role=alert],[data-insp-live-notice]){font-size:13px;line-height:1.45;border:0;border-radius:8px;padding:6px 0;margin:4px 0 8px;overflow-wrap:anywhere}
[data-builder] :is(.alert,[role=alert]):where(.alert-error,.alert-warning,.alert-success,.studio-callout-blue,.studio-overrides-banner){padding-inline:8px}
/* Field and row refusals share one line style. Page banners and live-use notices keep their own layout. */
[data-builder] [role=alert]:not([hidden],:empty,[data-insp-live-notice],.alert-warning,.alert-success,.lg-rb-warning,[data-eligibility-banner],
  [data-insp-part-findings],[data-section-feedback] *,#lg-section-error,#lg-quote-error,
  #lg-tpl-bar-error,#lg-tpl-delete-guard,.studio-notice-stack *){
  color:#C0392B!important;font:600 11.5px/1.45 var(--a-font)!important;background:none!important;
  border:0!important;padding:0!important;margin:var(--refusal-gap,4px) 0 0!important;overflow-wrap:anywhere;white-space:normal}
[data-builder] [role=alert]:empty:not([data-insp-live-notice]){display:none}
[data-builder] :is(output,span)[role=alert]:not([hidden],:empty){display:block}
[data-builder] [role=alert]:not([hidden]):has(>button[data-look-retry]),
[data-builder] [data-studio-usage-list] p[role=alert]{display:flex;flex-wrap:wrap;align-items:center;gap:4px}
[data-builder] [role=alert]>button[data-look-retry]{flex:none;margin:0!important;align-self:center}
[data-builder] [data-insp-live-notice]{display:flex;gap:4px;align-items:center;flex-wrap:wrap;background:#FBF1DC;color:#8A5A00;padding:8px;font-size:11.5px}
[data-builder] [data-insp-live-notice] button[data-insp-live-text]{font:inherit;color:inherit;padding:0;background:none;border:0}
[data-builder-studio] [data-insp-live-notice] button[data-insp-live-text]{font-size:11.5px;font-weight:600}
[data-builder] [data-insp-live-text]:has(+ [data-insp-edit-copy]:not([hidden]))::after{content:" ·"}
/* Edit a copy asks for the funnel over the page, under Save, until it is answered. */
[data-builder] [data-insp-live-notice]:has([data-insp-save-cancel]:not([hidden])){position:fixed;z-index:45;top:54px;right:10px;width:min(340px,calc(100vw - 20px));margin:0;padding:12px;box-shadow:0 18px 40px rgba(20,35,60,.25),0 0 0 100vmax rgba(20,35,60,.35)}
[data-builder] [data-insp-live-notice] button[data-insp-live-text]:hover{text-decoration:underline;box-shadow:none}
/* Other code reads this list; Save and its own marks tell the operator what is waiting. */
[data-builder] section[aria-labelledby=lg-insp-changes-title],
[data-builder-studio] [data-insp-control="fn-outline/part/hidden-on-this-screen-its-text-is-kept"]{display:none}
[data-builder] :is([data-checkout-show],[data-insp-group="section-settings/content/screen-look"]) .lg-insp-toggle,
[data-builder] label.lg-check:has(>[data-site-enabled]){display:flex;flex:1 1 100%;flex-direction:row-reverse;align-items:center;justify-content:space-between;gap:8px;padding:6px 0;border-bottom:1px solid #EEF1F6}
[data-builder] :is([data-checkout-show],[data-insp-group="section-settings/content/screen-look"]) .lg-insp-toggle input,
[data-builder] label.lg-check>input[data-site-enabled]{flex:none;margin:0}
[data-builder] :is([data-insp-widget-slot],.table-wrapper,.lg-qpanel){overflow-x:auto;min-width:0}
/* T249: an auction's Offer rules, refused: the line under the rule's row and under the window's buttons. */
[data-builder] [data-lg-frr-body]{container-type:inline-size;overflow-x:auto}
[data-builder] [data-frr-refused] [role=alert]{--refusal-gap:0px;position:sticky;left:8px;width:max-content;max-width:calc(100cqw - 16px)}
[data-builder] .lg-frr-modal .toolbar{flex-flow:row wrap;align-items:center}
[data-builder] .lg-frr-modal .toolbar>[role=alert]{--refusal-gap:0px;flex:0 0 100%}
[data-builder] .builder-menu{position:relative;flex:none;margin:0;padding:0;border:0}
[data-builder] .builder-menu>summary{list-style:none;padding:4px 7px;min-width:24px}
[data-builder] .builder-menu>summary::-webkit-details-marker{display:none}
[data-builder] .builder-pop{position:absolute;top:calc(100% + 5px);right:0;z-index:35;display:grid;gap:8px;padding:10px;
  border:1px solid #d6dce6;border-radius:9px;box-shadow:0 8px 20px rgba(20,35,60,.14);width:min(290px,90vw);
  background:white;max-height:70vh;overflow:auto;font:400 13px/1.45 var(--a-font)}
[data-builder] .builder-pop :is(select,input:not([type=checkbox]),label){display:block;width:100%}
[data-builder] .builder-pop>button{justify-content:flex-start;text-align:left}
[data-builder] .builder-pop>button:not(.btn-primary){border:none;background:var(--a-tint)}
[data-builder] .builder-menu.builder-create>summary{font-size:13px;background:var(--a-navy);color:white;padding:5px 12px}
[data-builder] .builder-create .builder-pop{width:max-content;min-width:150px;max-width:calc(100vw - 16px);padding:4px;border-color:#D6DDE8;border-radius:8px}
[data-builder] .builder-create .lg-offer-create{display:grid;gap:0}
[data-builder] .builder-context>summary{gap:4px;background:var(--a-tint);color:var(--a-muted);padding:3px 8px;border:0;border-radius:999px;font:500 11px/1.45 var(--a-font)}
[data-builder] .builder-context :is([data-studio-status],.badge){text-transform:capitalize;color:inherit;background:none;padding:0;border:0}
[data-builder] .builder-context>summary [data-tm-name-label]{max-width:min(35vw,240px);text-overflow:ellipsis;white-space:nowrap;overflow:hidden}
[data-builder] .builder-context .builder-pop{left:0;right:auto}
[data-builder] .builder-context .builder-pop :is(a,button){font-size:13px;padding:4px 8px}
[data-builder] .builder-context .builder-pop :is(a,button:not(.btn-primary,[aria-pressed=true])){background:white;text-align:left;justify-content:flex-start}
[data-builder] .builder-context .builder-pop :is(a,button:not(.btn-primary,[aria-pressed=true])):hover{background:var(--a-tint)}
[data-builder] [data-studio-tools]{display:grid;gap:4px}
[data-builder] .builder-navigation summary{cursor:pointer;font-weight:600;color:var(--a-navy)}
[data-builder] .builder-navigation nav{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:3px;padding:6px 0;border-top:1px solid var(--a-line)}
[data-builder] .builder-navigation a{border-radius:7px;overflow-wrap:anywhere}
[data-builder] .builder-navigation .builder-crumb{display:block;overflow-wrap:anywhere}
[data-builder] .builder-pop fieldset{border:0;padding:0;margin:0}
[data-builder-studio]{display:flex;flex-direction:column;min-height:100dvh;max-width:100%}
[data-builder-studio] .studio-topbar[data-studio-topbar]{position:relative;z-index:20;flex-wrap:nowrap;font-size:12.5px}
[data-builder-studio] .studio-topbar{--bar-chip:600 11.5px/1.45 var(--a-font)}
[data-builder-studio] .studio-topbar .studio-back{flex:none;background:var(--a-tint);color:var(--a-muted);border-radius:7px;padding:5px 12px;font:var(--bar-chip);white-space:nowrap}
[data-builder-studio] #lg-section-name{font:400 11.5px/1.45 var(--a-font);field-sizing:content;min-width:0;max-width:min(32vw,360px);
  width:auto;min-height:0;border:0;border-radius:7px;background:none;padding:6px 8px;text-overflow:ellipsis}
[data-builder-studio] #lg-section-name:is(:hover,:focus,:placeholder-shown){box-shadow:0 0 0 1px var(--a-line)}
[data-builder-studio] #lg-section-name::placeholder{color:#8A93A3;opacity:1}
[data-builder] .studio-unsaved{flex:none;width:6px;height:6px;border-radius:50%;background:#C47A00;font-size:0;overflow:hidden}
[data-builder] .lg-editor-head>:has(+.studio-unsaved){margin-right:6px}
[data-builder] .lg-editor-head>.studio-unsaved{position:relative;left:-10px;margin-right:-14px}
[data-builder-studio] .studio-status,[data-builder-studio] .studio-topbar .studio-usage{flex:none;border:0;border-radius:999px;padding:2px 8px;font:600 10.5px/14px var(--a-font);white-space:nowrap}
[data-builder-studio] .studio-status{background:var(--a-tint);color:var(--a-muted)}
[data-builder-studio] .studio-status[data-studio-status=active]{background:#e3f4ec;color:#1f8a5b}
[data-builder-studio] .studio-topbar .studio-usage{background:var(--a-tint);color:var(--a-navy)}
[data-builder-studio] .studio-topbar :is([data-studio-validation-chip],.builder-context){flex:none;height:29px;padding:5px 12px;border:1px solid var(--a-line);border-radius:7px;background:#fff;color:var(--a-navy);font:var(--bar-chip);white-space:nowrap}
[data-builder-studio] .studio-topbar .builder-context{padding:0}
[data-builder-studio] .studio-topbar .builder-context>summary{height:100%;padding:0 12px;border-radius:6px;background:none;color:inherit;font:inherit}
[data-builder-studio] .studio-topbar .builder-pop button{border:0}
[data-builder-studio] .studio-topbar [data-preview-show],
[data-builder-studio] .studio-topbar #lg-section-save{flex:none;height:29px;padding:5px 12px;border-radius:7px;font:var(--bar-chip);white-space:nowrap}
[data-builder-studio] .studio-topbar [data-preview-show]{border-color:var(--a-line)}
[data-builder-studio] .studio-topbar .builder-context .builder-pop{left:auto;right:0;padding:4px;gap:4px;max-width:calc(100vw - 24px);max-height:calc(100dvh - 64px);overflow:auto}
[data-builder-studio] .studio-topbar .builder-context .builder-pop :is(a,button):not([data-studio-tools] button){display:flex;align-items:center;text-align:left;justify-content:flex-start;font:400 11.5px/1.45 var(--a-font);padding:4px 7px;border-radius:6px;white-space:nowrap}
[data-builder-studio] .studio-topbar .builder-pop>label:has(input){display:flex;align-items:center;gap:6px}
[data-builder-studio] .studio-topbar .builder-pop>label:has([data-preview-frame]){justify-content:space-between;font:400 11.5px/17px var(--a-font);padding:4px 7px;color:var(--a-ink);border-bottom:1px solid #EEF1F6}
[data-builder-studio] .studio-topbar .builder-pop input[data-preview-frame]{margin:0;width:26px;height:15px;box-sizing:border-box}
[data-builder-studio] .studio-topbar .builder-pop,[data-builder-studio] .studio-outline .builder-pop{border-color:#D6DDE8;border-radius:8px;font-size:12.5px}
[data-builder-studio] .studio-topbar .builder-context .builder-pop :is(button,select){font-size:11.5px;border-radius:7px}
[data-builder-studio] .studio-topbar [data-studio-tools]{display:flex;flex-wrap:wrap;gap:0;border:1px solid var(--a-line);border-radius:7px;overflow:hidden}
[data-builder-studio] .studio-topbar .builder-context .builder-pop [data-studio-tools] button{flex:auto;padding:4px 7px;border-radius:0;font:600 11.5px/1.45 var(--a-font);white-space:nowrap;justify-content:center}
[data-builder-studio] .studio-topbar .builder-pop [data-studio-tools] button+button{border-left:1px solid var(--a-line)}
[data-builder-studio] .studio-topbar [data-studio-tools] button[aria-pressed=true]{background:var(--a-navy);color:white}
[data-builder-studio] .studio-topbar .builder-pop label{font:600 10.5px/1.45 var(--a-font);color:var(--a-muted)}
[data-builder-studio] .studio-topbar .builder-pop label select{margin-top:3px;min-height:0;padding-block:6px}
[data-builder-studio] .studio-topbar .builder-pop{grid-template-columns:minmax(0,1fr);overflow-wrap:anywhere;white-space:normal}
[data-builder-studio] .studio-topbar .builder-context .builder-pop button.studio-usage[data-studio-usage]{padding:4px 7px;background:var(--a-tint);font:600 11.5px/14px var(--a-font);border-radius:999px;justify-self:start}
[data-builder-studio] .studio-topbar .builder-pop .studio-usage-list{position:static;width:100%;max-height:none;box-shadow:none;font-size:11.5px}
[data-builder-studio] .studio-usage-list{position:absolute;top:calc(100% - 4px);left:12px;z-index:35;width:min(320px,calc(100vw - 24px));max-height:60vh;overflow:auto;overflow-wrap:anywhere;padding:10px 12px;
  background:#fff;border:1px solid #D6DDE8;border-radius:8px;box-shadow:0 8px 20px rgba(20,35,60,.14);font-size:12.5px}
[data-builder-studio] .studio-topbar .studio-usage-list button{font:var(--bar-chip);padding:4px 7px;border-radius:7px}
@media(min-width:901px){[data-builder-studio] .studio-topbar .studio-usage-list>b+button{margin-inline-start:6px}}
[data-builder-studio] .studio-usage-list :is(p,ul){margin:4px 0 10px;padding:0;list-style:none;color:var(--a-muted)}
[data-builder-studio] [data-usage-failure]{display:flex;align-items:center;justify-content:flex-start;gap:8px;font:400 11.5px/1.45 var(--a-font)}
[data-builder-studio] [data-usage-failure] button{font:600 11.5px/1.45 var(--a-font);padding:4px 7px}
[data-builder-studio] [data-section-feedback]{flex:none}
@media(max-width:900px){
  [data-builder-studio] [data-insp-live-notice]:has([data-insp-save-cancel]:not([hidden])){
    top:var(--live-prompt-top,54px);max-height:calc(100dvh - var(--live-prompt-top,54px) - 10px);overflow:auto
  }
}
[data-builder-studio] [data-section-feedback] #lg-section-error,
[data-builder-studio] [data-section-feedback] > [role]{
  position:static;transform:none;box-shadow:none;margin:0;width:auto;max-width:none;border:0;border-radius:0;
  padding:6px 12px;background:white;color:#C0392B;font:600 11.5px/1.45 var(--a-font);overflow-wrap:anywhere}
[data-builder-studio] [data-section-feedback] > [role=status]{color:var(--a-navy)}
@media(max-width:400px){[data-builder-studio] [data-section-feedback] #lg-section-error{letter-spacing:-.3px}}
[data-builder-studio] [data-section-feedback]:has(#lg-section-error:not([hidden])) :is([data-usage-failure],[data-insp-save-status]),
[data-builder-studio] [data-section-feedback]:has([data-usage-failure]:not([hidden])) [data-insp-save-status]{display:none}
[data-builder-studio] #lg-section-name[aria-invalid=true]{outline:2px solid #C0392B}
/* A refused box keeps its red edge while it has the cursor. */
[data-builder-studio] :is([data-refused-box],#lg-section-name)[aria-invalid=true][data-refused-box]{outline:2px solid #C0392B!important;outline-offset:-2px!important}
/* Section prompts and notices can mount on body as well as in the workspace. */
body:has([data-builder-studio]) :is([data-part-card-confirm],.studio-reason,.studio-undo-toast,
  [data-card-usage-error]){
  font:400 11.5px/1.45 "Inter",sans-serif;color:#1A1F36;background:#fff;border:1px solid #E4E8EF;border-radius:9px
}
body:has([data-builder-studio]) :is([data-part-card-confirm]>p,.studio-preview-controls>[data-preview-status],
  .studio-topbar .studio-usage-list:has(>p+button)>p){font:400 11.5px/1.45 "Inter",sans-serif;color:#1A1F36}
body:has([data-builder-studio]) :is([data-part-card-confirm],.studio-reason,.studio-undo-toast,
  .studio-preview-controls) >button,
[data-builder-studio] [data-insp-live-notice] button:not([data-insp-live-text]){
  font:600 11.5px/1.45 "Inter",sans-serif;padding:5px 12px;border:1px solid #E4E8EF;border-radius:7px;
  color:#1B3A5C;background:#fff;min-height:0;cursor:pointer
}
body:has([data-builder-studio]) :is([data-part-card-confirm],.studio-reason) >button:is(.btn-primary,.is-main){background:#1B3A5C;color:#fff}
[data-builder-studio] .studio-canvas-switch.studio-preview-device{border-color:var(--a-line);flex:none;width:150px;margin:0;background:#fff;border-radius:7px}
[data-builder-studio] .studio-canvas-switch.studio-preview-device button{flex:1;padding:5px 2px;font:600 10.5px/1.45 var(--a-font);white-space:nowrap}
[data-builder-studio] [data-studio-dirty-indicator][data-dirty=false]{display:none}
[data-builder-studio] [data-studio-dirty-indicator]{display:inline-flex;align-items:center;gap:4px;flex:none;padding:2px 4px 2px 0;border-radius:4px;background:white;color:#8A5A00;font:600 11.5px/1.4 var(--a-font);white-space:nowrap}
[data-builder-studio] button.studio-usage-link{color:var(--a-blue,#2563eb);background:none;border:0;padding:0;cursor:pointer}
[data-builder-studio] button.studio-usage-link:hover{text-decoration:underline}
[data-builder-studio] [data-studio-module-region=top]{display:contents}
[data-builder] .studio-preview-in{
  display:inline-flex;flex-wrap:nowrap;align-items:center;gap:6px;padding:4px 8px;min-height:31px;border:1px solid var(--a-line);
  border-radius:8px;font:400 13px/1.45 var(--a-font);color:var(--a-ink);background:#fff;white-space:nowrap;max-width:100%
}
[data-builder] .studio-preview-in select{
  padding:0 16px 0 0;max-width:min(190px,48vw);field-sizing:content;width:auto;background-position:calc(100% - 5px) 50%,calc(100% - 1px) 50%;
  border:0;min-height:0;font-weight:700;white-space:nowrap;text-overflow:ellipsis
}
[data-builder] .studio-preview-device{display:inline-flex;flex-wrap:nowrap;gap:0;border:1px solid var(--a-line);border-radius:8px;overflow:hidden}
[data-builder] .studio-preview-device button{border:0;padding:5px 9px;border-radius:0;color:var(--a-muted);font-weight:400}
[data-builder-studio] :is([data-preview-status],[data-play-status]){font-size:11px;color:var(--a-muted);max-width:16em;overflow-wrap:anywhere;min-height:0}
[data-builder-studio] :is([data-play-status]:empty,[data-play-pause]:disabled){display:none}
[data-builder-studio] .builder-grid{display:grid;grid-template-columns:230px minmax(0,1fr) 270px;flex:1;min-height:0}
[data-builder-studio] :is(.studio-cell-library,.studio-cell-inspector){background:#fff;min-width:0;padding:12px 8px;overflow:auto;border-right:1px solid var(--a-line);font-size:13px}
[data-builder-studio] .studio-cell-inspector{padding:12px;border:0;border-left:1px solid var(--a-line)}
[data-builder-studio] .builder-desk,[data-builder] :is([data-tm-canvas],.lg-tpl2-center){
  background-color:var(--a-bg);background-image:radial-gradient(#d4dae4 1px,transparent 1px);background-size:14px 14px;
  display:flex;align-items:flex-start;justify-content:center;min-width:0;padding:16px 10px;overflow:auto}
[data-builder-studio] .builder-desk{flex-direction:column;align-items:center;justify-content:flex-start;gap:12px}
[data-builder-studio] [data-studio-module=play]{display:flex;align-items:center;justify-content:center;gap:8px;flex-wrap:wrap;max-width:100%}
[data-builder-studio] [data-studio-module=play] .builder-pop{top:auto;bottom:calc(100% + 8px);right:0;max-height:min(65dvh,480px)}
[data-builder-studio] .studio-cell-canvas{position:relative;flex:none;width:300px;max-width:100%;padding:0;border:6px solid #1d2230;border-radius:22px;overflow:auto;overscroll-behavior:contain;
  height:min(740px,calc(100dvh - 132px));min-height:470px;background:#fff;scrollbar-width:thin;box-shadow:0 10px 26px rgba(10,20,40,.18)}
[data-builder-studio] .studio-cell-canvas[data-device=desktop]{width:100%;max-width:560px;border-width:4px;border-radius:10px;height:auto;aspect-ratio:1280/900;min-height:0}
[data-builder-studio] .studio-cell-canvas.studio-play-host{overflow:hidden}
[data-builder-studio] .studio-cell-canvas.studio-play-host>:not(.studio-play-surface){display:none}
[data-builder-studio] #lg-studio-canvas{padding:0;border:0;position:relative;overflow:clip;max-height:none;background:#fff;border-radius:0}
[data-builder-studio] #lg-studio-canvas-frame{position:relative;transform-origin:top center}
[data-builder-studio] .studio-canvas-controls{position:relative;width:100%;flex:none;display:flex;align-items:center;justify-content:center;gap:8px;height:29px}
[data-builder-studio] [data-studio-selection-toolbar]{display:flex;align-items:center;gap:4px;min-width:0}
[data-builder-studio] [data-studio-selection-toolbar]:not(:has([data-toolbar-cluster]:not([hidden]),[data-add-question]:not([hidden]))){display:none}
[data-builder-studio] .builder-desk:has(.studio-play-host,[data-studio-canvas][hidden]) :is([data-studio-selection-toolbar],[data-toolbar-problems]),
[data-builder-studio] .builder-desk [data-toolbar-problems]:empty{display:none}
[data-builder-studio] .builder-desk [data-toolbar-problems]{max-width:100%;overflow-wrap:anywhere;color:#C0392B}
[data-builder-studio] .studio-canvas-controls [data-toolbar-cluster]{gap:4px;flex-wrap:nowrap;min-width:0}
[data-builder-studio] .studio-canvas-controls [data-choice-value-chip]{display:block;min-width:0;max-width:120px;text-overflow:ellipsis;overflow:hidden}
[data-builder-studio] .studio-canvas-controls [data-question-only] button:not([data-add-answer]){display:none}
/* Keep the device switch on its own line when choice tools need the width. */
[data-builder-studio] .builder-desk{container-type:inline-size;overflow-anchor:none}
@container (width < 760px){
 [data-builder-studio] .studio-canvas-controls{flex-wrap:wrap;row-gap:4px;height:auto;min-height:29px}
 [data-builder-studio] .studio-canvas-controls .studio-canvas-switch{height:29px}
 [data-builder-studio] .studio-canvas-controls [data-studio-selection-toolbar]:where(:has([data-toolbar-cluster=choice]:not([hidden]),[data-add-question]:not([hidden]))){
   display:flex;flex:0 0 100%;flex-wrap:nowrap;min-width:0;align-items:center;justify-content:center;gap:4px;background:var(--a-bg)}
 [data-builder-studio] .studio-canvas-controls [data-toolbar-cluster=choice]{flex-wrap:nowrap;justify-content:center}
}
[data-builder-studio] .studio-outline{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;padding:0}
[data-builder-studio] .studio-outline>:not(header,.studio-outline-tools),[data-builder-studio] [data-outline-screen-tools]{grid-column:1/-1;min-width:0}
[data-builder-studio] .studio-outline header{grid-column:1;grid-row:1}
[data-builder-studio] .studio-outline-tools[aria-label=Part]{grid-column:2;grid-row:1;padding:0;border:0;margin:0}
[data-builder-studio] .studio-outline-tools .builder-pop{width:180px;right:0}
[data-builder-studio] .studio-outline ul{margin:0;min-width:0}
[data-builder-studio] .studio-outline li>ul{padding-inline-start:12px;border:0}
[data-builder-studio] .studio-outline [data-outline-row]{
  display:block;margin:0;padding:4px 6px 4px 28px;width:100%;max-width:100%;min-width:0;border:0;border-radius:999px;
  font:400 13px/1.45 var(--a-font);text-align:left;color:inherit;background:none;overflow:hidden;text-overflow:ellipsis;white-space:nowrap
}
[data-builder-studio] .studio-outline [data-outline-path]>div{position:relative;display:flex;align-items:center;flex-wrap:nowrap;padding:3px 5px;border-radius:6px}
[data-builder-studio] .studio-outline [data-outline-row=part]{width:auto;flex:0 1 auto;max-width:100%;padding:4px 0}
[data-builder-studio] .studio-outline [data-outline-path]>div:has([data-outline-count]) [data-outline-row=part]{max-width:calc(100% - 40px)}
[data-builder-studio] .studio-outline [data-outline-handle]{inset-inline-start:6px;width:16px;font:500 13px/27px var(--a-font);color:var(--a-muted)}
[data-builder-studio] .studio-outline [data-outline-handle][draggable=false]{pointer-events:none}
[data-builder-studio] .studio-outline [data-outline-count]{color:var(--a-faint);white-space:nowrap;font-size:11.5px}
[data-builder-studio] .studio-outline :is([data-outline-row]:not([data-outline-row=part]),[data-outline-path]>div):hover{background:var(--a-tint);color:var(--a-navy)}
[data-builder-studio] .studio-outline button[data-outline-row]:hover{text-decoration:none;box-shadow:none}
[data-builder-studio] .studio-outline [data-outline-selected] :is([data-outline-handle],[data-outline-count]),
[data-builder-studio] .studio-outline [data-outline-selected]+[data-outline-handle]{color:#cfe0f2}
[data-builder-studio] .studio-outline [data-outline-issue]{padding:2px 6px;border:0;color:#A3302A;font-size:11px;text-align:left;max-width:100%;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
[data-builder-studio] [data-outline-parts]{max-height:48vh;overflow:auto;scrollbar-width:thin}
[data-builder-studio] .studio-part-tiles{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px}
[data-builder-studio] .studio-cell-library .studio-part-tiles [data-part-id]{font:400 10.5px/1.25 var(--a-font);padding:6px 5px;border:1px solid var(--a-line);border-radius:7px;background:white;color:var(--a-ink);text-align:center;justify-content:center;white-space:nowrap}
[data-builder-studio] .studio-cell-library .studio-add-tabs [role=tab]{padding:3px 8px;border-radius:6px;font:600 11px/17px var(--a-font)}
[data-builder-studio] .studio-cell-library .studio-parts [data-part-search]{padding:6px 8px;border:1px solid #E1E6EE;border-radius:7px;font:400 11.5px/1.45 var(--a-font)}
[data-builder-studio] .studio-cell-library .studio-parts [data-part-count]{font-size:10.5px;color:var(--a-faint)}
[data-builder-studio] .studio-cell-library .studio-parts details>summary{font:700 9.5px/1.45 var(--a-font);letter-spacing:.09em;text-transform:uppercase;color:var(--a-faint)}
[data-builder-studio] .studio-cell-library [data-part-location]{font:400 10.5px/15px var(--a-font);color:#8A93A3;white-space:nowrap}
[data-builder-studio] .studio-cell-library .studio-parts [data-card-usage-error]{padding:6px 8px;margin-bottom:9px}
@media(min-width:901px){
 [data-builder-studio] .studio-cell-library .studio-parts [data-card-usage-error][data-long-notice]{font-size:10.5px;letter-spacing:-.35px}
}
[data-builder-studio] .studio-parts{font-size:12.5px;margin-bottom:8px;padding:0 0 8px}
[data-builder-studio] :is([data-section-links],[data-frame-pill-picker]){display:flex;align-items:center;gap:5px;flex-wrap:wrap;margin-top:6px}
[data-builder-studio] :is([data-section-links],[data-frame-pill-picker]) :is(a,button){min-height:26px;font:600 11px/1.4 var(--a-font);padding:4px 8px;border-radius:999px;background:var(--a-tint);color:var(--a-navy);overflow-wrap:anywhere}
[data-builder-studio] .studio-parts [data-studio-callout-open]{display:block;color:#2A5D93;font:600 11.5px/1.45 var(--a-font)}
[data-builder-studio] .builder-pair{display:grid;align-items:center;gap:4px 6px;grid-template-columns:minmax(0,1fr) 32px}
[data-builder-studio] .builder-pair label{grid-column:1/-1;text-transform:uppercase}
[data-builder-studio] .builder-pair select{width:100%;min-height:32px}
[data-builder-studio] .builder-pair button{padding:4px;min-height:32px;font-size:16px;line-height:1;background:white;border:1px solid var(--a-line)}
[data-builder-studio] :is([data-maps-strip-chip],[data-vehicle-headline-tip]){font-size:11px;color:var(--a-muted)}
[data-builder-studio] [data-answer-status]{font-size:12px;justify-content:flex-start}
[data-builder-studio] :is([data-builder-scope],[data-toolbar-cluster],[data-studio-breadcrumb]){display:flex;gap:3px;flex-wrap:wrap;align-items:center}
[data-builder-studio] [data-studio-selection-toolbar] button{font:600 11.5px/1.4 var(--a-font);padding:5px 12px;border-radius:7px;white-space:nowrap}
[data-builder-studio] [data-builder-scope]{margin:4px 0}
[data-builder-studio] .studio-canvas-controls [data-toolbar-cluster=choice] button{padding:5px 12px}
[data-builder-studio] .studio-canvas-controls [data-toolbar-cluster=choice] button[data-choice-act=delete]{color:#C0392B}
[data-builder-studio] .studio-canvas-controls [data-answer-more]>summary{font:600 11.5px/1.4 var(--a-font);padding:5px 6px;border-radius:7px}
[data-builder-studio] .studio-canvas-controls .builder-menu .builder-pop{
  position:absolute;inset:calc(100% + 5px) 0 auto auto;margin:0;width:max-content;display:grid;grid-template-columns:1fr;
  gap:3px;padding:5px;border:1px solid #D6DDE8;border-radius:8px}
[data-builder-studio] .studio-canvas-controls .builder-menu .builder-pop>button{width:100%}
@container (width < 560px){
 [data-builder-studio] [data-studio-selection-toolbar]:has([data-add-question]:not([hidden])):has([data-add-answer]:not([hidden])) [data-toolbar-cluster=structure] span{display:none}
 [data-builder-studio] .studio-canvas-controls [data-toolbar-cluster=choice] :is([data-choice-act=left],[data-choice-act=right]){padding-inline:5px}
}
[data-builder-studio] [data-studio-selection-toolbar] button[aria-pressed=true]{background:var(--a-navy);color:white}
[data-builder-studio] .lg-choice-list{gap:12px}
[data-builder-studio] .lg-choice-row{
  display:grid;grid-template-columns:minmax(0,1fr) auto auto;gap:8px;align-items:start;min-width:0;
  padding-bottom:12px;border-bottom:1px solid var(--a-line)
}
[data-builder-studio] .lg-choice-row>[data-choice-cell=label]{grid-column:1/-1}
[data-builder-studio] .lg-choice-row>[data-choice-duplicate-note]{grid-column:1/-1}
[data-builder-studio] .lg-choice-row>[data-choice-cell=emoji]{grid-area:2/2;z-index:1}
[data-builder-studio] .lg-choice-row>.studio-choice-reorder{grid-area:2/3;z-index:1;display:flex;gap:4px}
[data-builder-studio] .lg-choice-row :is(.studio-choice-reorder button,[data-emoji-picker]){
  min-width:28px;height:28px;padding:0 6px;font-size:13px;border-radius:8px
}
[data-builder-studio] .lg-choice-row .lg-choice-cell{gap:0;min-width:0}
[data-builder-studio] .lg-choice-row .lg-choice-cell .form-input{flex:none;width:100%;min-height:36px}
[data-builder-studio] [data-answer-more]{grid-area:2/1/auto/-1;min-width:0}
[data-builder-studio] [data-answer-more]>summary{line-height:28px;width:max-content}
[data-builder-studio] [data-answer-more]>:not(summary){display:block;margin-top:12px}
[data-builder-studio] [data-answer-more]>[data-answer-format]:empty{display:none}
[data-builder-studio] [data-answer-more] :is(.lg-choice-valuebox,.lg-choice-image-row){display:grid;grid-template-columns:minmax(0,1fr);gap:8px}
/* A locked value: its sign in the colour of the panel's other signs, 6 px before "Unlock…", middle on middle. */
[data-builder-studio] [data-insp-lock]:not([hidden]){display:flex!important;flex-wrap:wrap;align-items:center;gap:4px 0!important;margin-top:4px}
[data-builder-studio] [data-insp-lock-sign]+button{margin-left:6px!important}
[data-builder-studio] :is([data-insp-lock-sign],[data-insp-offer-map-lock]){display:inline-flex;flex:none;color:#6B7688}
[data-builder-studio] [data-insp-offer-map-lock]{margin-right:6px;vertical-align:-2px}
/* Price list and Timer of "Discount while a timer runs": 3 px from the name to its box, as everywhere. */
[data-builder-studio] [data-insp-control$="/discount-while-a-timer-runs"] [data-plan-editor]>label{display:flex;flex-direction:column;align-items:stretch;gap:3px}
[data-builder-studio] [data-insp-control$="/discount-while-a-timer-runs"] [data-plan-editor]>label>*{margin-top:0;margin-bottom:0}
[data-builder-studio] [data-insp-lock]>.form-help{flex:1 1 100%;margin:0}
[data-builder-studio] [data-insp-lock]>.form-help:empty{display:none}
[data-builder-studio] [data-answer-more] [data-insp-lock] button{padding:2px 8px;font-size:11px}
[data-builder-studio] .lg-choice-row [data-choice-cell=emoji] .lg-choice-cell-label{display:none}
[data-builder-studio] [data-emoji-picker] .lg-choice-emoji-preview{font-size:14px;min-width:0}
[data-builder-studio] [data-choice-cell=emoji] .lg-choice-emoji-palette{
  display:grid;grid-template-columns:repeat(4,36px);gap:4px;padding:8px;margin:auto;
  border:1px solid var(--a-line);border-radius:12px;box-shadow:0 8px 24px #14233c26;background:white
}
[data-builder-studio] [data-choice-cell=emoji] .lg-choice-emoji-palette[popover]:not(:popover-open){display:none}
@supports (position-area:bottom){
 [data-builder-studio] .lg-choice-emoji-palette[popover]{position:fixed;inset:auto;position-area:bottom span-left;position-try-fallbacks:flip-block,flip-inline}
}
[data-builder-studio] [data-choice-cell=emoji] .lg-choice-emoji-palette:not([popover]){position:fixed;inset:0;width:max-content;height:max-content;z-index:30}
[data-builder-studio] .lg-choice-emoji-palette .lg-choice-emoji-btn{padding:0;font-size:16px;height:36px}
[data-builder-studio] .lg-choice-emoji-palette [data-choice-emoji-clear]{grid-column:1/-1}

[data-builder-studio] [data-studio-drawer]{position:fixed;z-index:40;top:54px;right:10px;width:min(760px,calc(100% - 20px));max-height:calc(100dvh - 66px);padding:12px;overflow:auto;
  background:white;border:1px solid var(--a-line);border-radius:10px;box-shadow:0 14px 30px rgba(20,35,60,.2)}
[data-builder-studio] [data-studio-drawer].studio-drawer-expanded{width:calc(100% - 20px);bottom:12px}
[data-builder-studio] [data-studio-drawer] .studio-drawer-panel{max-height:none;padding:8px 0 0}
[data-builder-studio] [data-studio-drawer] .builder-workbar{position:sticky;top:-12px;z-index:1;padding:6px 0}
@media(min-width:901px){
 [data-builder-studio]{height:100dvh}
 [data-builder-studio] .studio-parts [data-part-groups] details{margin-block:5px}
 [data-builder-studio] .builder-grid{overflow:hidden}
}
@media(max-width:900px){
 [data-builder-studio] .builder-grid{grid-template-columns:minmax(0,1fr)}
 [data-builder-studio] .studio-cell-library,[data-builder-studio] .studio-cell-inspector{border:0;border-top:1px solid var(--a-line)}
 [data-builder] .builder-menu:where(:not(.builder-create[open])) .builder-pop{position:fixed;top:12vh;left:5vw;right:5vw;width:auto;max-height:76vh}
 [data-builder-studio] .studio-cell-canvas{height:520px}
 /* Override the shared studio's narrow-screen border reset for each device. */
 [data-builder-studio] .builder-desk .studio-cell-canvas:not([data-device=desktop]){border-inline-width:6px !important;border-radius:22px !important}
 [data-builder-studio] .builder-desk .studio-cell-canvas[data-device=desktop]{border-inline-width:4px !important;border-radius:10px !important}
 [data-builder-studio] .studio-topbar :is(.studio-back,[data-preview-show]) span{display:none}
 [data-builder-studio] .studio-topbar .builder-context .builder-pop{left:5vw;right:5vw;top:52px;max-height:calc(100dvh - 60px);grid-auto-rows:max-content;box-sizing:border-box}
 /* Keep the actions in one row. Only the unsaved message gets a second line. */
 [data-builder-studio] .studio-topbar[data-studio-topbar]{flex-wrap:wrap;row-gap:0}
 [data-builder-studio] #lg-section-name{flex:1 1 0}
 [data-builder-studio] [data-studio-dirty-indicator]{order:1;flex-basis:100%;justify-content:flex-end}
 [data-builder-studio] .studio-topbar .builder-spacer{display:none}
 [data-builder-studio] .studio-topbar [data-studio-validation-chip]{margin-left:auto}
 [data-builder-studio] [data-studio-module=play] .builder-pop{bottom:auto;top:12vh;right:5vw}
}
[data-builder] .toolbar,[data-builder] .toolbar-filters{display:flex;align-items:center;flex-wrap:wrap;gap:6px;min-width:0;max-width:100%;margin:0}
[data-builder] .toolbar{padding:8px 12px;background:#fff;border-bottom:1px solid var(--a-line)}
[data-builder] .toolbar :is(select,input,.form-select){max-width:min(208px,100%);font-size:13px;min-width:0}
[data-builder] .toolbar-search{flex:1 1 165px;min-width:0}
[data-builder] .toolbar .toolbar-search input{width:100%;max-width:none}
[data-builder] .table{font:400 13px/1.45 var(--a-font);color:var(--a-ink);border-collapse:collapse;background:white}
[data-builder] .table :is(th,td){padding:7px 8px;border-color:var(--a-line);vertical-align:middle;font-size:13px}
[data-builder] .table th{display:table-cell;font-size:11px;color:var(--a-muted);background:#f6f8fb;text-transform:uppercase;letter-spacing:.05em}
[data-builder] .table tbody tr:hover{background:var(--a-tint)}
[data-builder] .table a{font-weight:600;color:var(--a-navy)}
[data-builder] .table a.btn-primary{color:#fff}
[data-builder] .toolbar+.card,[data-builder] .lg-insp-native,[data-builder] .lg-insp-host{padding:0;border:0;border-radius:0}
[data-builder] .lg-insp-host-save{display:flex;align-items:center;gap:6px}
[data-builder] .lg-insp-host-save p{margin:0;color:var(--a-muted);font-size:13px}
@media(max-width:640px){
  /* A lead offer's refusal at Save: a row of its own under the header's row, Save whole. */
  [data-builder] [data-insp-native=lead-offer] .lg-insp-host-save:has(>[role=alert]:not([hidden],:empty)){display:contents}
  [data-builder] [data-insp-native=lead-offer] .lg-insp-host-save>[role=alert]:not([hidden],:empty){order:1;flex:0 0 100%}
}
[data-builder] .builder-head>.lg-insp-screens{border:0;padding:0;min-width:0;gap:3px;flex:0 1 auto}
[data-builder] .lg-insp-native .lg-insp-screens:has([data-insp-screen]:only-child),
[data-builder] .lg-insp-host [data-insp-entry]>.builder-group,
[data-builder] [data-insp-native=offers-list] .lg-insp-host-save,
[data-builder] [data-insp-templates-host]:not([data-template-mode=settings])>[data-insp-host],
[data-builder] [data-insp-templates-host][data-template-mode=settings]>[data-template-layout]{display:none}
[data-builder] .lg-insp-host .lg-insp-group{border:0;border-top:1px solid var(--a-line);border-radius:0;padding:8px 0}
[data-builder] summary{cursor:pointer;font-size:13px;font-weight:600;color:var(--a-navy)}
[data-builder] .lg-insp-control>.form-label:empty{display:none}
[data-builder] [data-insp-native] [data-insp-tab]>.lg-insp-control:not(:has([data-insp-widget-slot])){max-width:540px}
[data-builder] [data-insp-native] [data-insp-tab]{min-width:0}
[data-builder] :is(.lg-insp-host,.studio-cell-inspector) .lg-insp-pics button{display:block;background:white}
[data-builder] .lg-insp-host .lg-insp-chips button{display:inline-flex}
[data-builder] .lg-insp [data-insp-covered-by]:not(:has(a,[data-insp-option],button,input,select,textarea)){display:none}
[data-builder] .lg-insp [data-insp-control]:has(>[data-insp-widget-slot]>.lg-qpanel)>.form-label{display:none}
[data-builder] #lg-quote-editor .lg-editor-head{position:relative;gap:8px;padding:8px 12px}
[data-builder] #lg-quote-editor .lg-editor-head .builder-why>summary{padding:0;border:0}
[data-builder] #lg-quote-editor .builder-why:not(:has(.lg-publish-why))>summary{cursor:default}
[data-builder] #lg-quote-editor .lg-publish-chip[data-publish-verdict=blocked]{background:#FBF1DC;color:#8A5A00}
[data-builder] #lg-quote-editor .lg-publish-chip[data-publish-verdict=ok]{background:#E9F4EE;color:#0E7C3A}
[data-builder] #lg-quote-editor .lg-editor-head :is(.builder-why,.lg-build-checklist){position:static}
[data-builder] #lg-quote-editor .lg-editor-head .lg-publish-why{position:static;padding:8px 0;margin:0;box-shadow:none;border:0}
[data-builder] #lg-quote-editor .lg-editor-head [data-checklist-body]{
  position:absolute;top:calc(100% + 3px);inset-inline-start:auto;right:12px;z-index:32;width:min(380px,92vw);max-height:65vh;overflow:auto;
  font-size:13px;color:var(--a-ink);background:white;padding:12px;border:1px solid var(--a-line);border-radius:9px;box-shadow:0 8px 20px rgba(20,35,60,.14)}
[data-builder] #lg-quote-editor .lg-insp-host-save:has([data-insp-host-save]:disabled):has([data-insp-host-status][hidden]){display:none}
[data-builder] #lg-quote-editor .lg-insp-screens[data-single-screen]{display:none}
[data-builder] #lg-quote-editor .builder-head:has(.lg-insp-screens[data-single-screen]):has([data-insp-host-save]:disabled):has([data-insp-host-status][hidden]){display:none}
[data-builder] #lg-quote-editor .builder-pop .lg-editor-pubid{overflow-wrap:anywhere}
[data-builder] .lg-insp-screens:has([data-insp-screen]:only-child){padding-block:0}
[data-builder] .builder-more{border:0;margin:8px 0 0}
[data-builder] .builder-more[open]>summary{margin-bottom:12px}
[data-builder] .l8-grid{display:grid;grid-template-columns:minmax(0,1fr);gap:12px}
[data-builder] .lg-tpl2-right .form-group{display:grid;grid-template-columns:minmax(0,1fr);gap:4px}
[data-builder] :is(.l8-grid,.l8-entry){max-width:540px}
[data-builder] .l8-grid label>:is(select,input:not([type=checkbox],[type=radio])){width:100%}
[data-builder] .lg-chip select{background-color:transparent;border:0;padding-block:0;min-height:0;font-weight:600}
[data-builder] .lg-board-shell,[data-builder] .lg-tpl2-shell,[data-builder] .tm-body.builder-theme{
  display:grid;grid-template-columns:220px minmax(0,1fr) 270px;align-items:stretch;gap:0;min-width:0;
  background:var(--a-bg);border:0;border-radius:0;padding:0;overflow:visible;height:auto}
[data-builder] :is(.lg-board-left,.lg-board-right,.lg-tpl2-left,.lg-tpl2-right,.builder-theme>aside){
  min-width:0;width:auto;max-width:none;overflow:auto;max-height:calc(100dvh - 115px);padding:10px 8px;background:white;border:1px solid var(--a-line);border-radius:0}
[data-builder] :is(.lg-board-center,.lg-tpl2-center){width:auto;min-width:0;overflow:auto}
[data-builder] .lg-tpl2-center{flex-direction:column;align-items:center;justify-content:flex-start}
[data-builder] .lg-tpl2-center>*{max-width:100%}
[data-builder] #lg-quote-editor{min-height:100dvh}
[data-builder] #lg-quote-editor .lg-editor-head{z-index:20}
[data-builder] #lg-quote-editor [data-insp-host]:has([data-insp-entry=fn-board]:not([hidden]))>[data-insp-root]{padding:0}
/* The bar over every tab of the funnel editor: one row at every width, and what opens under it. */
[data-builder] #lg-quote-editor .lg-editor-head{flex-wrap:nowrap;font-size:12.5px}
[data-builder] #lg-quote-editor #lg-quote-title{flex:0 1 auto;min-width:0;font:700 13px/1.45 var(--a-font)}
[data-builder] #lg-quote-editor .lg-editor-head>*{flex:none}
[data-builder] #lg-quote-editor .lg-editor-head>.lg-editor-spacer{flex:1 1 0}
[data-builder] #lg-quote-editor .lg-editor-head>:is(.lg-top-back,.badge){height:22px;border:0;background:var(--a-tint);color:var(--a-muted);white-space:nowrap}
[data-builder] #lg-quote-editor .lg-editor-head>.lg-top-back{padding:2px 8px;border-radius:6px;font:600 11.5px/18px var(--a-font)}
[data-builder] #lg-quote-editor .lg-editor-head>.badge{padding:2px 8px;border-radius:999px;font:600 10.5px/18px var(--a-font);text-transform:capitalize}
[data-builder] #lg-quote-editor .lg-editor-head>.badge-published{background:#E3F4EC;color:#1F8A5B}
[data-builder] #lg-quote-editor .lg-editor-head :is(.btn,.builder-context>summary){min-height:0;padding:5px 12px;border:1px solid #E4E8EF;border-radius:7px;background:#fff;
  color:var(--a-navy);font:600 11.5px/1.45 var(--a-font);white-space:nowrap}
[data-builder] #lg-quote-editor .lg-editor-head .btn.btn-primary{border-color:var(--a-navy);background:var(--a-navy);color:#fff}
[data-builder] #lg-quote-editor .lg-editor-head :is(.builder-context,.lg-build-checklist){position:static}
[data-builder] #lg-quote-editor .lg-editor-head :is(.builder-context .builder-pop,[data-checklist-body],[aria-label="Funnel preview"]){position:absolute;inset:calc(100% + 4px) 12px auto auto;z-index:35;
  width:min(300px,calc(100vw - 24px));max-height:calc(100dvh - 72px);margin:0;padding:10px 12px;overflow:auto;border:1px solid #D6DDE8;border-radius:8px;background:#fff;
  box-shadow:0 8px 20px rgba(20,35,60,.14);font:400 11.5px/1.45 var(--a-font);color:var(--a-ink)}
[data-builder] #lg-quote-editor .builder-context .builder-pop{gap:2px}
[data-builder] #lg-quote-editor .builder-context [data-quote-settings-title]{padding:3px 7px 6px;font:700 12.5px/1.45 var(--a-font);overflow-wrap:anywhere}
[data-builder] #lg-quote-editor .builder-context .builder-pop :is(button,a,summary){display:block;width:100%;min-height:0;padding:3px 5px;border:0;border-radius:6px;background:none;color:var(--a-navy);font:600 11.5px/1.45 var(--a-font);text-align:left}
[data-builder] #lg-quote-editor .builder-context .builder-pop :is(button,a,summary):hover{background:var(--a-tint);box-shadow:none}
[data-builder] #lg-quote-editor .builder-context :is(.lg-publish-chip,.lg-editor-pubid,.builder-crumb){padding:0;border-radius:0;background:none;font:400 11.5px/1.45 var(--a-font);color:var(--a-muted)}
[data-builder] #lg-quote-editor .builder-context .lg-publish-chip{font-weight:600}
[data-builder] #lg-quote-editor .builder-context .lg-publish-chip[data-publish-verdict=blocked]{background:none;color:#C0392B}
[data-builder] #lg-quote-editor .builder-context .lg-publish-chip[data-publish-verdict=ok]{background:none;color:#1F8A5B}
[data-builder] #lg-quote-editor .builder-context .builder-crumb{padding:3px 5px}
[data-builder] #lg-quote-editor .builder-context>.builder-pop>:is(button,a,.lg-editor-pubid),
[data-builder] #lg-quote-editor .builder-context>.builder-pop>details>summary{padding:4px 7px}
[data-builder] #lg-quote-editor .builder-context .lg-publish-why{padding:3px 5px;background:none;color:var(--a-ink);font-size:11.5px}
[data-builder] #lg-quote-editor .lg-editor-head .lg-build-checklist [data-checklist-body]{width:min(380px,calc(100vw - 24px));max-width:none}
[data-builder] #lg-quote-editor .lg-build-checklist li{padding:5px 0;border-color:#EEF1F6}
[data-builder] #lg-quote-editor .lg-build-checklist :is(strong,[data-checklist-state]){font-size:11.5px}
[data-builder] #lg-quote-editor .lg-build-checklist [data-checklist-state]{color:var(--a-muted);font-size:10.5px}
[data-builder] #lg-quote-editor .lg-build-checklist .lg-build-number{background:var(--a-faint);font-size:10.5px}
[data-builder] #lg-quote-editor .lg-build-checklist [data-status=done] .lg-build-number{background:#1F8A5B}
[data-builder] #lg-quote-editor .lg-build-checklist [aria-current=step] .lg-build-number{background:var(--a-navy)}
[data-builder] #lg-quote-editor .lg-build-checklist li>div{grid-area:1/2/2/4}
[data-builder] #lg-quote-editor .lg-build-checklist li>a{grid-area:1/3}
[data-builder] #lg-quote-editor .lg-build-checklist li a{color:#2A5D93;font:600 11.5px/1.45 var(--a-font)}
[data-builder] #lg-quote-editor #lg-preview{width:min(420px,calc(100vw - 24px));padding:10px;overflow:hidden;border-color:#141B2B;border-radius:9px;background:#141B2B;color:#fff}
[data-builder] #lg-quote-editor #lg-site-chip{display:flex;align-items:center;gap:8px;margin:0;color:#fff;font:600 10.5px/1.45 var(--a-font);white-space:nowrap}
[data-builder] #lg-quote-editor #lg-site-chip select{flex:1;width:auto;min-width:0;min-height:0;margin:0;padding:6px 20px 6px 8px;border:1px solid #E1E6EE;border-radius:7px;background:#fff url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='8' height='5'%3E%3Cpath d='M0 0h8L4 5z' fill='%238A93A3'/%3E%3C/svg%3E") calc(100% - 8px) 50%/8px 5px no-repeat;color:var(--a-ink);font:400 11.5px/1.45 var(--a-font)}
[data-builder] #lg-quote-editor #lg-preview [role=status]{margin:10px 0 0;color:#fff;font:400 11.5px/1.45 var(--a-font)}
[data-builder] #lg-quote-editor [data-preview-stage]{display:flex;justify-content:center;margin-top:10px;border-radius:7px;background:var(--a-tint)}
[data-builder] #lg-quote-editor [data-preview-stage]:empty{display:none}
[data-builder] #lg-quote-editor [data-preview-stage] iframe{box-sizing:content-box;flex:none;width:390px;margin:14px 0;border:9px solid #141B2B;border-radius:34px;background:#fff}
[data-builder] #lg-quote-editor>:is(#lg-quote-error,#lg-quote-ok){margin:0;padding:6px 12px;border-radius:0;background:#fff;color:#C0392B;font:600 11.5px/1.45 var(--a-font)}
[data-builder] #lg-quote-editor .lg-editor-head>#lg-quote-error{margin:0;padding:0;background:none;color:#C0392B;font:600 11.5px/1.45 var(--a-font);white-space:nowrap}
[data-builder] #lg-quote-editor #lg-quote-error [data-panel-warning=true],
[data-builder] #lg-quote-editor>#lg-quote-error[data-panel-warning=true]{color:#8A5A00}
@media (max-width:460px){[data-builder] #lg-quote-editor>#lg-quote-error[data-panel-warning=true]:has(>span){padding-inline:6px;font-size:10px;letter-spacing:-.025em}}
[data-builder] #lg-quote-editor>#lg-quote-ok{background:#E3F4EC;color:#1F8A5B}
[data-builder] #lg-quote-editor :is(.lg-board-inline-err:has(>[data-engine-way]),[data-funnel-col] .lg-board-inline-err){margin-bottom:6px!important}
[data-builder] .lg-board-inline-err [data-engine-way]{max-width:100%;white-space:normal}
/* 'Save allocations' says its line with the shares. */
[data-builder] #lg-quote-editor [data-ab-shares-line]{order:1;flex:0 0 100%;margin:-2px 0 0!important;padding:0;background:none;border:0;font:600 11.5px/1.45 var(--a-font)!important;color:#C0392B!important}
@media (max-width:560px){[data-builder] #lg-quote-editor [data-ab-shares-line]{order:0}}
[data-builder] #lg-quote-editor [data-ab-shares-line][data-good]{color:#1F8A5B!important}
[data-builder] #lg-quote-editor .lg-board-inline-err [data-engine-way],
[data-builder] #lg-quote-editor>#lg-quote-ok .btn{padding:5px 12px;border-radius:7px;font:600 11.5px/1.45 var(--a-font)}
[data-builder] #lg-quote-editor>[data-board-held]{margin:0;padding:6px 12px;background:var(--a-tint);color:var(--a-navy);font:600 11.5px/1.45 var(--a-font)}
/* Under Screens the Save on top stores these same fields; a second one would only push the row down. */
html:not([data-studio-embed]) [data-builder] #lg-quote-editor [data-insp-host]:has([data-insp-entry=fn-board]:not([hidden])) :is([data-insp-host-save],.builder-head:has([data-insp-host-status][hidden])){display:none}
[data-builder] #lg-quote-editor .lg-insp-host-save p{font:400 11.5px/1.45 var(--a-font)}
[data-builder] #lg-quote-editor .lg-insp-host-save>button{flex:none;white-space:nowrap}
/* On another tab than its own the message of that Save takes no room; it is only read out. */
[data-builder] #lg-quote-editor [data-insp-host-status][data-elsewhere],
html:not([data-studio-embed]) [data-builder] #lg-quote-editor [data-insp-host]:has([data-insp-entry=fn-board]:not([hidden])) .builder-head,
[data-builder] #lg-quote-editor .builder-head:has([data-elsewhere]):has(.lg-insp-screens[data-single-screen]):has([data-insp-host-save]:disabled){
  position:absolute;width:1px;height:1px;min-height:0;margin:0;padding:0;border:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
[data-builder] #lg-quote-editor [data-elsewhere]~[data-insp-host-save]:disabled{display:none}
/* The site is picked in Preview; the pickers of the two canvases follow it. */
html:not([data-studio-embed]) [data-builder] #lg-quote-editor :is(#lg-tpl-site-select,div:has(>span>#lg-theme-site-select)){display:none!important}
@media(max-width:640px){
 [data-builder] #lg-quote-editor .lg-editor-head>.builder-context{order:1}
 [data-builder] #lg-quote-editor .lg-editor-head :is(.lg-top-back,#lg-preview-show)>span{display:none}
 [data-builder] #lg-quote-editor .lg-editor-head [data-checklist-show]{display:none}
 [data-builder] #lg-quote-editor .lg-build-checklist{display:contents}
 /* The spacer takes back the gaps around it, so a long name goes on up to 8px before Preview. */
 [data-builder] #lg-quote-editor .lg-editor-head>.lg-editor-spacer{margin-left:-16px}
}
@media(min-width:641px){
 [data-builder] #lg-quote-editor .lg-editor-head .builder-context{position:relative}
 [data-builder] #lg-quote-editor .lg-editor-head :is(.builder-context .builder-pop,[aria-label="Funnel preview"]):not(section){right:auto;left:0}
 [data-builder] #lg-quote-editor .lg-editor-head .builder-context .builder-pop [data-top-checks]{display:none}
}
[data-builder] #lg-quote-editor [data-insp-entry=fn-board] [data-insp-tab="Name"] .lg-insp-control{margin:0 0 9px}
[data-builder] #lg-quote-editor [data-insp-entry=fn-board] [data-insp-tab="Name"] .form-label{display:block;margin:0 0 3px;color:var(--a-muted);font:600 10.5px/1.45 var(--a-font);letter-spacing:normal;text-transform:none}
[data-builder] #lg-quote-editor [data-insp-entry=fn-board] [data-insp-tab="Name"] :is(input:not([type=checkbox]),select){width:100%;min-height:0;margin:0;padding:6px 8px;border:1px solid #E1E6EE;border-radius:7px;font:400 11.5px/1.45 var(--a-font)}
[data-builder] #lg-quote-editor [data-insp-entry=fn-board] [data-insp-tab="Name"] .form-help{color:var(--a-faint);font:400 10.5px/1.45 var(--a-font)}
[data-builder] #lg-quote-editor [data-insp-entry=fn-board] [data-insp-tab="Name"] select{background:#fff url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='8' height='5'%3E%3Cpath d='M0 0h8L4 5z' fill='%238A93A3'/%3E%3C/svg%3E") calc(100% - 8px) 50%/8px 5px no-repeat}
[data-builder] #lg-quote-editor [data-insp-entry=fn-board] [data-insp-tab="Name"] .lg-insp-toggle input::before{content:none}
[data-builder] #lg-quote-editor [data-insp-entry=fn-board] [data-insp-tab="Name"] .lg-insp-toggle{display:flex;flex-direction:row;justify-content:space-between;align-items:center;margin:0;padding:6px 0;border-bottom:1px solid #EEF1F6}
[data-builder] #lg-quote-editor [data-insp-entry=fn-board] [data-insp-tab="Name"] .lg-insp-toggle .form-label{margin:0;color:var(--a-ink);font:400 11.5px/1.45 var(--a-font)}
/* The five tabs of the funnel editor and the row below; under Screens that row is the board's own strip, under Data the panel's own head. */
[data-builder] #lg-quote-editor .lg-qtabs{display:block;padding:0;border:0;overflow:visible}
[data-builder] #lg-quote-editor .lg-qgroups{display:flex;padding:0 10px;border-bottom:1px solid var(--a-line)}
[data-builder] #lg-quote-editor .lg-qgroup{flex:none;min-height:0;margin:0;padding:8px 12px;border:0;border-bottom:2px solid transparent;border-radius:0;
  background:none;color:var(--a-muted);font:600 12px/1.45 var(--a-font);white-space:nowrap}
[data-builder] #lg-quote-editor .lg-qgroup[aria-selected=true]{color:var(--a-navy);border-bottom-color:var(--a-navy)}
[data-builder] #lg-quote-editor .lg-qpanel[data-panel="dyn-connectors"] [data-insp-host]>.builder-head>.lg-insp-screens>[data-insp-screen]:hover,
[data-builder] #lg-quote-editor :is(.lg-qgroup,.lg-qtab,[data-insp-entry=fn-board]>.studio-tabs>.studio-tab):hover{box-shadow:none;color:var(--a-navy)}
[data-builder] #lg-quote-editor .lg-qpanel[data-panel="dyn-connectors"] [data-insp-host]>.builder-head,
[data-builder] #lg-quote-editor :is(.lg-qrow,[data-insp-entry=fn-board]>.studio-tabs){
  display:flex;flex-wrap:nowrap;align-items:center;gap:3px;margin:0;min-height:0;padding:6px 12px;background:#fff;border:0;border-bottom:1px solid var(--a-line);overflow:visible}
/* Data's head also holds Save settings and its message: it may wrap, and the button doesn't push the labels down. */
[data-builder] #lg-quote-editor .lg-qpanel[data-panel="dyn-connectors"] [data-insp-host]>.builder-head{flex-wrap:wrap;row-gap:8px}
[data-builder] #lg-quote-editor .lg-qpanel[data-panel="dyn-connectors"] [data-insp-host]>.builder-head>.lg-insp-host-save>button{margin-block:-5px}
@media(max-width:640px){
  [data-builder] #lg-quote-editor .lg-qpanel[data-panel="dyn-connectors"] [data-insp-host]>.builder-head>.lg-insp-host-save:has(>[role=alert]:not([hidden])){display:contents}
  [data-builder] #lg-quote-editor .lg-qpanel[data-panel="dyn-connectors"] [data-insp-host]>.builder-head>.lg-insp-host-save>[role=alert]:not([hidden],:has([data-l11-refused])){order:1;flex:1 0 100%;text-align:left}
}
[data-builder] #lg-quote-editor .lg-qpanel[data-panel="dyn-connectors"] [data-insp-host]>.builder-head>.lg-insp-screens>[data-insp-screen],
[data-builder] #lg-quote-editor :is(.lg-qrow .lg-qtab,[data-insp-entry=fn-board]>.studio-tabs>.studio-tab){
  flex:none;height:auto;min-height:0;margin:0;padding:3px 8px;border:0;border-radius:999px;background:none;color:var(--a-muted);
  font:600 11px/1.45 var(--a-font);white-space:nowrap}
[data-builder] #lg-quote-editor [data-insp-entry=fn-board]>.studio-tabs>.studio-tab{border-radius:6px}
[data-builder] #lg-quote-editor .lg-qpanel[data-panel="dyn-connectors"] [data-insp-host]>.builder-head>.lg-insp-screens>[data-insp-screen][aria-pressed=true],
[data-builder] #lg-quote-editor :is(.lg-qrow .lg-qtab.active,[data-insp-entry=fn-board]>.studio-tabs>.studio-tab[aria-selected=true]){background:var(--a-tint);color:var(--a-navy)}
[data-builder] #lg-quote-editor [data-insp-entry=fn-board] [data-insp-tab]:not(:has(.lg-board-shell)){padding:12px;max-width:640px;background:white;margin:14px auto;border-radius:9px}
[data-builder] #lg-quote-editor .lg-insp-control:has(.lg-board-shell){margin:0}
/* Look, Themes: sections, phone, settings. Each column scrolls by itself, so the phone stays in sight. */
[data-builder] #lg-quote-editor .lg-themes{display:grid;grid-template-columns:230px minmax(0,1fr) 270px;font-size:12.5px}
@media(min-width:900px){
 [data-builder] #lg-quote-editor:has(>[data-panel=themes].active){display:flex;flex-direction:column;height:100dvh}
 [data-builder] #lg-quote-editor:has(>[data-panel=themes].active)>*{flex:none}
 [data-builder] #lg-quote-editor>[data-panel=themes].active{flex:1 0 480px;display:grid;grid-template-rows:minmax(0,1fr)}
}
[data-builder] #lg-quote-editor .lg-themes>*{min-width:0;min-height:0;max-height:none;border:0}
[data-builder] #lg-quote-editor .lg-themes>.lg-board-left{display:flex;flex-direction:column;overflow:hidden;padding:10px 8px;background:#fff;border-right:1px solid var(--a-line)}
[data-builder] #lg-quote-editor .lg-themes>.lg-theme-rail{overflow:auto;padding:4px 12px 8px;background:#fff;border-left:1px solid var(--a-line);scrollbar-width:thin}
[data-builder] #lg-quote-editor .lg-themes .lg-panel-card{margin:0;padding:0;border:0;border-radius:0;background:none;box-shadow:none}
[data-builder] #lg-quote-editor .lg-themes .lg-lib-list{flex:1 1 0;min-height:0;margin-top:9px;padding:0;overflow:auto;scrollbar-width:thin}
[data-builder] #lg-quote-editor .lg-themes .lg-lib-card{padding:3px 5px;margin:0;border:0;border-radius:6px;box-shadow:none;opacity:1;cursor:pointer}
[data-builder] #lg-quote-editor .lg-themes .lg-lib-card:hover{background:var(--a-tint)}
[data-builder] #lg-quote-editor .lg-themes .lg-lib-card.in-current{background:var(--a-navy)}
[data-builder] #lg-quote-editor .lg-themes .lg-lc-name{font:400 11.5px/1.45 var(--a-font)}
[data-builder] #lg-quote-editor .lg-themes .lg-lc-meta{display:block;margin:0;padding:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;line-height:14px}
[data-builder] #lg-quote-editor .lg-themes .lg-chip-activity{display:inline;padding:0;background:none;color:var(--a-faint);font:400 10.5px/14px var(--a-font)}
[data-builder] #lg-quote-editor .lg-themes .lg-lib-card.in-current :is(.lg-lc-name,.lg-chip-activity){color:#fff}
[data-builder] #lg-quote-editor .lg-themes .lg-theme-canvas-pane{display:flex;flex-direction:column;padding:10px;background-color:var(--a-bg);background-image:radial-gradient(#d4dae4 1px,transparent 1px);background-size:14px 14px}
[data-builder] #lg-quote-editor .lg-themes .lg-phone-name{flex:none;margin:0 auto 6px;max-width:100%;overflow:hidden;color:var(--a-ink);font:600 11.5px/1.45 var(--a-font);text-overflow:ellipsis;white-space:nowrap}
[data-builder] #lg-quote-editor .lg-themes .lg-phone-stage{flex:1 1 0;min-height:0;display:flex;align-items:flex-start;justify-content:center;overflow:hidden}
[data-builder] #lg-quote-editor .lg-themes .lg-phone-stage iframe{box-sizing:content-box;flex:none;width:390px;min-height:0;border:9px solid #141B2B;border-radius:34px;background:#fff}
[data-builder] #lg-quote-editor .lg-themes .lg-phone-says{flex:none;margin:6px 0 0;color:var(--a-ink);font:400 11.5px/1.45 var(--a-font);text-align:center}
[data-builder] #lg-quote-editor .lg-themes .lg-phone-says:empty,[data-builder] #lg-quote-editor .lg-themes .form-help:empty{display:none}
[data-builder] #lg-quote-editor .lg-themes .lg-set{display:block;margin:0;padding:5px 0 0}
[data-builder] #lg-quote-editor .lg-themes .lg-set>.form-label{display:block;margin:0 0 3px;color:var(--a-muted);font:600 10.5px/14px var(--a-font);letter-spacing:normal;text-transform:none}
[data-builder] #lg-quote-editor .lg-themes :is(select,input){width:100%;min-height:0;margin:0;padding:6px 8px;border:1px solid #E1E6EE;border-radius:7px;color:var(--a-ink);font:400 11.5px/15px var(--a-font)}
[data-builder] #lg-quote-editor .lg-themes select,${pickRoot} .lg-pick-box{padding-right:22px;background:#fff url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='8' height='5'%3E%3Cpath d='M0 0h8L4 5z' fill='%238A93A3'/%3E%3C/svg%3E") calc(100% - 8px) 50%/8px 5px no-repeat}
[data-builder] #lg-quote-editor .lg-themes .lg-set-px{display:flex;align-items:center;justify-content:space-between}
[data-builder] #lg-quote-editor .lg-themes .lg-set-px>.form-label{margin:0}
[data-builder] #lg-quote-editor .lg-themes input[type=number]{flex:none;width:58px;padding:5px;border-radius:5px;font-weight:700;text-align:center;appearance:textfield}
[data-builder] #lg-quote-editor .lg-themes input[type=number]::-webkit-inner-spin-button{display:none}
[data-builder] #lg-quote-editor .lg-themes input[type=number]::placeholder{color:var(--a-faint);font-weight:400}
[data-builder] #lg-quote-editor .lg-themes .form-help{margin:9px 0 0;color:var(--a-faint);font:400 10.5px/1.45 var(--a-font)}
[data-builder] :is(#lg-quote-editor .lg-themes,main[data-p16-screen=scr-answer-offer-map]) :is(.lg-bar,.lg-override-switch){display:flex;flex-wrap:nowrap;gap:0;margin:0;padding:0;overflow:hidden;border:1px solid var(--a-line);border-radius:7px;background:#fff}
[data-builder] :is(#lg-quote-editor .lg-themes,main[data-p16-screen=scr-answer-offer-map]) :is(.lg-bar>button,.lg-override-switch>label){flex:1 1 auto;min-height:0;margin:0;padding:6px 7px;border:0;border-left:1px solid var(--a-line);border-radius:0;background:none;color:var(--a-muted);font:600 10.5px/15px var(--a-font);text-align:center;white-space:nowrap;box-shadow:none;cursor:pointer}
[data-builder] :is(#lg-quote-editor .lg-themes,main[data-p16-screen=scr-answer-offer-map]) :is(.lg-bar,.lg-override-switch)>:first-child{border-left:0}
[data-builder] :is(#lg-quote-editor .lg-themes,main[data-p16-screen=scr-answer-offer-map]) :is(.lg-bar>[aria-pressed=true],.lg-override-switch>label:has(:checked)){background:var(--a-navy);color:#fff}
[data-builder] #lg-quote-editor .lg-themes .lg-override-switch{flex-wrap:wrap;margin-top:8px}
[data-builder] #lg-quote-editor .lg-themes .lg-override-switch input{position:absolute;width:1px;height:1px;padding:0;border:0;opacity:0;appearance:none}
[data-builder] #lg-quote-editor .lg-themes .lg-override-note{flex:1 0 100%;padding:4px 8px;border-top:1px solid var(--a-line);color:var(--a-faint);font:400 10.5px/1.45 var(--a-font)}
[data-builder] #lg-quote-editor .lg-themes .lg-folds{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:0 14px;margin-top:8px;border-top:1px solid #EEF1F6}
[data-builder] #lg-quote-editor .lg-themes .lg-fold[open]{grid-column:1/-1}
[data-builder] #lg-quote-editor .lg-themes .lg-fold[open]>div{padding-bottom:10px}
[data-builder] #lg-quote-editor .lg-themes summary::-webkit-details-marker,${pickRoot} .lg-pick-box::-webkit-details-marker{display:none}
[data-builder] #lg-quote-editor .lg-themes .lg-acts{display:flex;align-items:center;flex-wrap:nowrap;gap:6px;margin-top:9px}
[data-builder] #lg-quote-editor .lg-themes .lg-acts>*{flex:0 1 auto;min-width:0}
[data-builder] #lg-quote-editor .lg-themes .lg-acts>.btn{flex:none;min-height:0;padding:5px 12px;border:1px solid var(--a-line);border-radius:7px;font:600 11.5px/17px var(--a-font);white-space:nowrap}
[data-builder] #lg-quote-editor .lg-themes .lg-link{display:inline-block;margin-top:9px;color:#2A5D93;font:600 11.5px/1.45 var(--a-font)}
/* One box, one menu: a funnel, a colour. */
${pickRoot} .lg-pick{margin:0;padding:0;border:0}
${pickRoot} .lg-pick-box{display:flex;align-items:center;gap:6px;min-height:0;padding:6px 22px 6px 8px;border:1px solid #E1E6EE;border-radius:7px;list-style:none;color:var(--a-ink);font:400 11.5px/15px var(--a-font);cursor:pointer;box-shadow:none}
[data-builder] #lg-quote-editor .lg-themes .lg-pick[open]>.lg-pick-box{border-color:var(--a-navy)}
[data-builder] #lg-quote-editor .lg-pick-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
${pickRoot} .lg-pick-says{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
${pickRoot} .lg-pick-dot{box-sizing:border-box;flex:none;width:14px;height:14px;border:1px solid #D6DDE8;border-radius:4px}
${pickRoot} .lg-pick-menu{position:fixed;z-index:40;box-sizing:border-box;max-height:calc(100dvh - 16px);overflow:auto;padding:5px;border:1px solid #D6DDE8;border-radius:8px;background:#fff;box-shadow:0 8px 20px rgba(20,35,60,.14)}
[data-builder] #lg-quote-editor .lg-pick-menu .lg-role-strip{display:block}
[data-builder] #lg-quote-editor .lg-pick-menu .lg-harmony-row{display:grid;grid-template-columns:1fr 1fr;gap:0;margin:4px 0 0;padding:4px 0 0;border-top:1px solid #EEF1F6}
${pickRoot} .lg-pick-menu .lg-pick-row{display:flex;align-items:center;justify-content:flex-start;gap:7px;min-height:0;padding:4px 7px;border:0;border-radius:6px;background:none;color:var(--a-ink);font:400 11.5px/17px var(--a-font);cursor:pointer;box-shadow:none}
${pickRoot} .lg-pick-menu .lg-pick-row:hover{background:var(--a-tint);box-shadow:none}
[data-builder] #lg-quote-editor .lg-pick-menu .lg-pick-row:has(.selected){background:var(--a-navy);color:#fff}
[data-builder] #lg-quote-editor .lg-pick-menu .lg-pick-row:has(>[data-role-reset]:disabled){background:none;color:#8A93A3;cursor:default}
[data-builder] #lg-quote-editor .lg-pick-menu .lg-pick-row>button{display:block;overflow:hidden;background:none;box-sizing:border-box;flex:none;width:14px;min-width:0;height:14px;min-height:0;padding:0;border:1px solid #D6DDE8;border-radius:4px;outline:0;box-shadow:none}
[data-builder] #lg-quote-editor .lg-pick-menu .lg-pick-row>button:not(.lg-role-swatch){border:0;border-radius:6px}
[data-builder] #lg-quote-editor .lg-pick-menu .lg-harmony-chip{display:block;box-sizing:border-box;width:14px;height:14px;border:1px solid #D6DDE8;border-radius:4px}
[data-builder] #lg-quote-editor .lg-pick-menu [data-frame-kept]{display:block;padding:4px 7px;color:var(--a-muted);font:400 11.5px/17px var(--a-font)}
[data-builder] #lg-quote-editor #lg-theme-advanced{margin:4px 0;padding:0 5px 4px;border:solid #EEF1F6;border-width:1px 0}
[data-builder] #lg-quote-editor #lg-theme-advanced .form-help{margin-top:3px}
[data-builder] #lg-quote-editor #lg-theme-advanced [data-refused=true]{color:#C0392B}
[data-builder] #lg-quote-editor .lg-pick-act{display:block;width:100%;min-height:0;padding:4px 7px;border:0;border-radius:6px;background:none;color:var(--a-ink);font:400 11.5px/17px var(--a-font);text-align:left;overflow-wrap:anywhere;box-shadow:none}
[data-builder] #lg-quote-editor .lg-pick-act:hover{background:var(--a-tint);box-shadow:none}
[data-builder] #lg-quote-editor .lg-pick-act[aria-checked=true]{background:var(--a-navy);color:#fff}
@media(max-width:899px){
 [data-builder] #lg-quote-editor .lg-themes{grid-template-columns:minmax(0,1fr);grid-template-rows:auto 250px auto;height:auto}
 [data-builder] #lg-quote-editor .lg-themes .lg-lib-card{box-sizing:border-box;height:40px;flex:none;scroll-snap-align:start}
 [data-builder] #lg-quote-editor .lg-themes #lg-theme-chooser-list{display:block;flex:none;max-height:160px;scroll-snap-type:y mandatory}
 [data-builder] #lg-quote-editor .lg-themes>.lg-board-left{height:auto;border:0;border-bottom:1px solid var(--a-line)}
 [data-builder] #lg-quote-editor .lg-themes>.lg-theme-rail{max-height:calc(100dvh - 250px);border:0;border-top:1px solid var(--a-line)}
 [data-builder] #lg-quote-editor .lg-themes .lg-theme-rail .lg-set{display:grid;grid-template-columns:104px minmax(0,1fr);align-items:center;padding-top:4px}
 [data-builder] #lg-quote-editor .lg-themes .lg-theme-rail .lg-set-px{grid-template-columns:minmax(0,1fr) auto}
 [data-builder] #lg-quote-editor .lg-themes .lg-theme-rail .lg-set>.form-label{margin:0}
}
[data-builder] .lg-board-shell{--lg-board-pad:0;--lg-col-w:242px;min-height:calc(var(--lg-view,100dvh) - 132px)}
[data-builder] .lg-board-shell :is(.lg-board-right,.lg-board-left){border-width:0 1px 0 0;max-height:max(530px,calc(var(--lg-view,100dvh) - 132px));padding:10px 8px}
[data-builder] .lg-board-shell .lg-board-right{border-width:0 0 0 1px;padding:12px}
[data-builder] .lg-board-center{padding:14px;gap:10px;background-color:var(--a-bg);background-image:radial-gradient(#d4dae4 1px,transparent 1px);background-size:14px 14px}
[data-builder] .lg-board-shell .lg-lib-head{padding:0 0 6px}
[data-builder] .lg-board-shell :is(.lg-lib-title,.lg-qr-title){font:700 11px/1.45 var(--a-font);letter-spacing:.09em;text-transform:uppercase;color:var(--a-faint);margin:6px 2px}
[data-builder] .lg-board-shell .lg-lib-search input[type=search]{padding:4px 6px 4px 32px;min-height:30px;font-size:12px}
[data-builder] .lg-board-shell .lg-filter-pill{border:1px solid var(--a-line);font-size:11px;border-radius:999px}
[data-builder] .lg-board-shell .lg-filter-pill.active{color:white;background:var(--a-navy)}
[data-builder] .lg-board-shell .lg-lib-list{padding:0 0 6px}
[data-builder] .lg-board-shell .lg-lib-card{padding:3px 5px;border:0;border-radius:6px;box-shadow:none;margin:0;opacity:1}
[data-builder] .lg-board-shell .lg-lib-card:is(:focus,:hover,[data-board-opener]){background:var(--a-tint)}
[data-builder] .lg-board-shell .lg-lc-top{gap:6px}
[data-builder] .lg-board-shell .lg-lc-name{font-weight:500}
[data-builder] .lg-board-shell .lg-lc-meta{margin-top:2px;gap:4px;padding-left:22px}
[data-builder] .lg-board-shell .lg-chip-activity{font-size:10.5px;font-weight:400;background:none;padding:0;color:var(--a-muted)}
[data-builder] .lg-board-shell .lg-col-shared{border:1px solid var(--a-line);border-radius:9px;padding:8px;gap:5px}
[data-builder] .lg-board-shell .lg-col-shared :is(.lg-col-tag,.lg-col-meta:empty){display:none}
[data-builder] .lg-board-shell .lg-col-shared .lg-page-card{padding:0;border:0}
[data-builder] .lg-board-shell .lg-col-head{padding:8px}
[data-builder] .lg-board-shell .lg-col-title{font-size:13px;font-weight:700}[data-builder] .lg-board-shell [data-funnel-name]:focus-visible{outline-offset:2px!important}
[data-builder] .lg-board-shell :is(.lg-col-meta,.lg-col-actions){margin-top:6px;gap:5px}
[data-builder] .lg-board-shell :is(.lg-pickchip,.lg-badge-ab,.lg-badge-default){font:600 11px/1.45 var(--a-font);padding:2px 8px;border-radius:999px;text-transform:none;letter-spacing:0}
[data-builder] .lg-board-shell :is(.lg-badge-ab,.lg-badge-default){color:var(--a-navy);background:var(--a-tint)}
[data-builder] .lg-board-shell .lg-col-funnel{background:#fff;max-height:max(405px,calc(var(--lg-view,100dvh) - 250px))}
[data-builder] .lg-board-shell .lg-col-body{padding:8px}
[data-builder] .lg-board-shell .lg-page-card{padding:8px;margin-bottom:6px;border:1px solid var(--a-line);border-radius:9px}
[data-builder] .lg-board-shell .lg-page-head{margin-bottom:6px}
[data-builder] .lg-board-shell .lg-page-num{font:600 11px/1.45 var(--a-font);text-transform:none;letter-spacing:0;color:var(--a-muted)}
[data-builder] .lg-board-shell .lg-sec-chip{gap:5px;border:1px solid var(--a-line);padding:4px 6px;margin-bottom:5px;background:#f8fafc;border-radius:6px}
[data-builder] .lg-board-shell .lg-sc-name{font-size:12px;font-weight:500;color:var(--a-ink)}
[data-builder] .lg-board-shell .lg-chip-edit{flex:0 0 24px;height:24px;display:inline-flex;align-items:center;justify-content:center;border-radius:4px;color:var(--a-navy);font-size:13px;line-height:1;text-decoration:none;cursor:pointer}
[data-builder] .lg-board-shell .lg-chip-edit:is(:hover,:focus-visible,[data-board-opener]){background:var(--a-tint)}
[data-builder] .lg-board-shell :is(.lg-add-page,.lg-add-section,.lg-col-preview){padding:3px 5px;font:600 11.5px/1.45 var(--a-font);color:var(--a-navy)}
[data-builder] .lg-board-shell :is(.lg-add-page,.lg-add-section,.lg-col-preview) svg{display:none}
[data-builder] .lg-board-shell .lg-stub-col{min-height:100px;align-self:flex-start;width:150px;flex-basis:150px;border-radius:9px;gap:4px}
[data-builder] .lg-board-shell .lg-stub-title{font-size:12px;font-weight:600}
[data-builder] .lg-board-shell .lg-plus-ring{display:none}
[data-builder] :is(.lg-board-right,[data-fm-rail]) :is(.lg-qr-head,.lg-qr-list){padding:0 0 8px}
[data-builder] :is(.lg-board-right,[data-fm-rail]) .lg-qr-colhead{display:none}
[data-builder] :is(.lg-board-right,[data-fm-rail]) .lg-qr-card{border:1px solid var(--a-line);margin:6px 0;padding:8px;border-radius:7px}
[data-builder] :is(.lg-board-right,[data-fm-rail]) .lg-qr-newbtn{padding:5px 12px;border-radius:8px;font-size:12px;margin-top:8px}
[data-builder] :is(.lg-board-right,[data-fm-rail]) .lg-qr-foot{flex-wrap:wrap}
@media(max-width:960px){
  [data-builder] .lg-board-shell .lg-board-left{max-height:330px}
  [data-builder] .lg-board-shell .lg-board-right{max-height:none}
  [data-builder] .lg-board-center{padding:10px}
}

[data-builder] .lg-board-cols{gap:10px}
[data-builder] .lg-board-shell :is(.card,.lg-col,.lg-board-col){border-radius:9px;border:1px solid var(--a-line);box-shadow:none}
[data-builder] :is(.lg-board-shell,.lg-tpl2-shell) :is(.btn,button){font-size:13px;padding:4px 8px}
/* The embedded manager fills its frame. Only the standalone page has admin padding above it. */
.admin-content:has(>[data-builder]>.tm-shell){padding-bottom:0;--tm-inset:24px}
@media(max-width:768px){.admin-content:has(>[data-builder]>.tm-shell){--tm-inset:16px}}
[data-builder] .tm-shell{background:var(--a-bg);font:13px/1.45 var(--a-font);min-width:0;height:100dvh;max-height:calc(100dvh - var(--tm-inset,0px))}
[data-builder] .tm-body.builder-theme{min-height:0}
@media(max-width:640px){
  [data-builder] .tm-shell:has(>.tm-topbar-v2 [data-insp-host-save]){height:auto;min-height:calc(100dvh - var(--tm-inset,0px));max-height:none;overflow:visible}
  [data-builder] .tm-shell:has(>.tm-topbar-v2 [data-insp-host-save]) .builder-theme>aside:last-child{overflow:visible}
}
[data-builder] .builder-themes{display:grid;gap:8px;margin-bottom:12px}
[data-builder] :is(.tm-library-nav,.lg-offer-chip-group){display:flex;gap:4px;align-items:center;flex-wrap:nowrap;min-width:0;max-width:100%;overflow-x:auto;scrollbar-width:thin}
[data-builder] :is(.tm-library-nav,.lg-offer-chip-group) a{flex:none;padding:4px 8px;border:0;border-radius:999px;font:600 11px/1.45 var(--a-font);background:white;color:var(--a-muted);text-decoration:none;box-shadow:none}
[data-builder] :is(.tm-library-nav,.lg-offer-chip-group) a[aria-current]{font-weight:700;background:var(--a-tint);color:var(--a-navy)}
[data-builder] .tm-device{gap:0}
[data-builder] .tm-device strong{margin-right:8px}
[data-builder] .tm-device a{color:var(--a-muted);padding:5px 8px;border:1px solid var(--a-line);border-radius:8px 0 0 8px}
[data-builder] .tm-device a:last-child{border-radius:0 8px 8px 0}
[data-builder] .tm-device a[aria-current]{background:var(--a-navy);color:#fff;box-shadow:none}
@media(min-width:901px){
[data-builder] #lg-quote-editor .lg-themes .lg-lib-card{box-sizing:border-box;height:40px;flex:none;scroll-snap-align:start}
[data-builder] #lg-quote-editor .lg-themes #lg-theme-chooser-list{display:block;flex:none;max-height:round(down,calc(100dvh - 280px),40px);scroll-snap-type:y mandatory}
}
[data-builder] :is(.builder-theme,#lg-quote-editor) [data-colour-control]>.form-label{font:700 9.5px/1.45 var(--a-font)}
[data-builder] .tm-topbar-v2.builder-head{flex-wrap:nowrap;gap:8px;padding:8px 12px;position:sticky;top:0;z-index:51;background:white}
[data-builder] .tm-topbar-v2 .builder-title{font-size:13px}
[data-builder] [data-insp-control="part-defaults/buttons/size"]{display:none!important}
[data-builder] [data-insp-entry=theme-colours] [data-colour-role]{margin:0}
[data-builder] [data-insp-entry=theme-colours] [data-colour-role]>.form-label{display:block;font:600 10.5px/1.35 var(--a-font);text-transform:none;letter-spacing:normal;margin:9px 0 3px}
[data-builder] [data-insp-entry=theme-colours] [data-colour-group]:not([open])>[data-colour-role]{display:none}
[data-builder] [data-insp-entry=theme-colours] [data-colour-group][open]>[data-colour-role]+[data-colour-role]{margin-top:0;padding-top:0}
[data-builder] [data-insp-entry=theme-colours] [data-theme-colour-box]>input[data-colour-code]{font:400 11.5px/1.35 var(--a-font);padding:6px 8px}
[data-builder] [data-insp-entry=part-defaults] .lg-insp-pics button{border-radius:7px}
[data-builder] [data-theme-colour-box]{display:flex;align-items:center;position:relative;gap:6px;min-width:0;width:100%;box-sizing:border-box;padding:5px 8px;border:1px solid #E1E6EE;border-radius:7px;background:white}
[data-builder] [data-theme-colour-box]>:is([data-colour-code],select){flex:1;min-width:0;border:0;padding-block:0;margin:0;box-shadow:none}
[data-builder] [data-theme-colour-box]>:is([data-colour-swatch],[data-insp-swatch]){width:16px;height:16px;flex:none;border-radius:4px}
[data-builder] [data-theme-colour-box]>[data-insp-own]{display:contents}
[data-builder] [data-theme-colour-box] select{order:0}
[data-builder] [data-theme-colour-box] [aria-expanded]{order:-1}
[data-builder] [data-theme-colour-box] [data-colour-menu]{position:absolute;right:0;top:100%;z-index:4;background:white;padding:8px;border:1px solid #D6DDE8;border-radius:8px;box-shadow:0 4px 12px #1B3A5C20}
[data-builder] [data-theme-colour-box] [data-colour-menu][hidden]{display:none}
[data-builder] [data-theme-colour-box] button:is([aria-expanded],[data-code-tools],[data-code-pick],[aria-label="Panel colour choices"]),[data-builder] #lg-quote-editor [data-exact-colour]{border:0;background:none;padding:0;font:600 11.5px var(--a-font);cursor:pointer}
[data-builder] #lg-quote-editor .lg-pick-menu :is(.lg-harmony-chip,[data-role-pick]){border-radius:4px!important}
[data-builder] .tm-topbar-v2 .builder-context{min-width:0;position:relative}
[data-builder] .tm-topbar-v2 .builder-context>summary{display:flex;gap:4px;white-space:nowrap}
[data-builder] .tm-topbar-v2 [data-tm-name-label]{overflow:hidden;text-overflow:ellipsis}
[data-builder] .tm-topbar-v2 .builder-pop{left:0;right:auto}
[data-builder] .tm-topbar-v2 :is([data-builder-devices],[data-insp-host-save]){flex:none;white-space:nowrap}
@media(max-width:640px){
 [data-builder] .tm-topbar-v2.builder-head{gap:4px;padding-inline:6px}
 [data-builder] .tm-topbar-v2 [data-builder-devices] button{padding-inline:5px}
 [data-builder] .tm-topbar-v2 .builder-spacer{display:none}
 [data-builder] #lg-quote-editor:has(.lg-themes:not([hidden])) .lg-editor-head{position:sticky;top:0;z-index:51;background:white}
}
[data-builder] #lg-quote-editor :is([data-l6-no-steps],[data-numbered-label],#lg-tpl-progress-numbered-note,[data-font-note]):not([hidden]),
[data-builder] .builder-theme [data-font-note]{display:block;font:400 11.5px/1.45 var(--a-font);margin:6px 0 0;padding:0;border:0;background:none;color:var(--a-muted)}
[data-builder] #lg-quote-editor [data-l6-no-steps]{color:#8A5A00}
[data-builder] #lg-quote-editor #lg-tpl-progress-numbered-note.lg-hidden{display:none}
[data-builder] .builder-theme [data-insp-host] .lg-insp-screens{display:block;width:100%;padding:0;overflow:auto;max-height:160px;border:0}
[data-builder] .builder-theme [data-insp-host] .lg-insp-screens>button[data-insp-screen]{display:block;width:100%;height:32px;padding:3px 8px;border:0;border-radius:6px;text-align:left;font:400 11.5px/26px var(--a-font)}
[data-builder] .builder-theme [data-insp-host] .lg-insp-screens>button[aria-pressed=true]{background:var(--a-navy);color:white}
[data-builder] .builder-themes>a{padding:8px!important;border-radius:8px!important;box-shadow:none!important}
[data-builder] .builder-themes [data-tm-name-label]{font:600 13px/1.45 var(--a-font)!important;overflow-wrap:anywhere}
[data-builder] .builder-theme [data-tm-canvas]>div{width:100%;min-width:0;text-align:center}
[data-builder] .builder-theme [data-tm-canvas]>div:has([data-builder-viewport=mobile]){max-width:300px}
[data-builder] .builder-theme iframe.tm-canvas-frame{height:800px;border-radius:22px!important;border:6px solid #1d2230!important;box-shadow:0 10px 26px rgba(10,20,40,.18)}
[data-builder] .lg-tpl2-canvas-shell{width:100%;min-width:0;height:auto}
[data-builder] .lg-tpl2-canvas-surface{padding:0;margin-top:16px;min-width:0}
/* The page inside is 390 or 1280 wide; the drawn border comes on top. */
[data-builder] iframe[data-builder-viewport]{box-sizing:content-box;flex:none;max-width:none;width:1280px!important;height:960px;min-height:0}
[data-builder] iframe[data-builder-viewport=mobile]{width:390px!important;height:800px;border:6px solid #1d2230;border-radius:22px}
[data-builder] .builder-theme iframe[data-builder-viewport=desktop]{height:960px;border-radius:12px!important}
[data-builder] [data-template-preview]{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
[data-builder] .builder-theme aside:last-child{padding:0}
[data-builder] .builder-theme aside:first-child details>div{padding:8px 0!important;border:0!important;overflow:auto}
[data-builder] .builder-theme .builder-head{padding:8px 10px}
[data-builder-studio]:has([data-insp-live-notice]:not([hidden])) .studio-funnel [data-insp-screen=existing-funnels]{display:none}
[data-builder-studio] .studio-funnel>details>summary{
  display:flex;align-items:center;gap:6px;list-style:none;white-space:nowrap;border-radius:8px;padding:4px 6px;
  font:400 13px/1.45 var(--a-font);color:var(--a-ink)
}
[data-builder-studio] .studio-funnel>details>summary::-webkit-details-marker{display:none}
[data-builder-studio] .studio-funnel>details>summary span:first-child{flex:none;width:16px;text-align:center;color:var(--a-muted)}
[data-builder-studio] .studio-funnel [data-theme-name]{overflow:hidden;text-overflow:ellipsis;color:var(--a-faint)}
[data-builder-studio] .studio-funnel [data-funnel-row]{
  display:flex;align-items:center;justify-content:flex-start;gap:6px;text-align:left;width:100%;padding:4px 6px 4px 18px;
  font:400 13px/1.45 var(--a-font);color:var(--a-ink);border:0;border-radius:6px;box-shadow:none}
[data-builder-studio] .studio-funnel [data-funnel-row]>span:first-child{width:16px;flex:none;text-align:center;color:var(--a-muted)}
[data-builder-studio] .studio-funnel :is([data-funnel-row],summary):hover{background:var(--a-tint);color:var(--a-navy);box-shadow:none}
[data-builder-studio] .studio-funnel [data-funnel-row][aria-pressed=true]{color:white;background:var(--a-navy)}
[data-builder-studio] .studio-funnel [data-funnel-row][aria-pressed=true]>span:first-child{color:#cfe0f2}
[data-builder-studio]:has([data-funnel-panel]:not([hidden])) .studio-funnel [data-insp-screen][aria-pressed=true]{background:transparent;color:var(--a-ink)}
[data-builder-studio]:has([data-funnel-panel]:not([hidden])) .studio-funnel [data-insp-screen][aria-pressed=true]>span:first-child{color:var(--a-muted)}
[data-builder-studio] .studio-cell-inspector:has([data-funnel-panel]:not([hidden]))>:not([data-funnel-panel]){display:none!important}
[data-builder-studio] [data-funnel-panel]{display:flex;flex-direction:column;min-width:0;height:100%;min-height:460px}
[data-builder-studio] [data-funnel-panel] header{display:flex;gap:8px;align-items:center;border-bottom:1px solid var(--a-line);padding-bottom:8px}
[data-builder-studio] [data-funnel-panel] header b{flex:1}
[data-builder-studio] [data-funnel-panel] header :is(button,a){font-size:15px;padding:1px 6px;color:var(--a-navy)}
[data-builder-studio] [data-panel-status]{margin:6px 0;color:var(--a-muted)}
[data-builder-studio] [data-panel-status]:empty{display:none}
[data-builder-studio] [data-funnel-panel] iframe{border:0;flex:auto;width:100%;min-height:420px;background:white}
@media(min-width:961px){
  [data-builder-studio] .builder-grid:has([data-funnel-panel]:not([hidden])){grid-template-columns:230px minmax(0,1fr) clamp(360px,36vw,560px)}
}
[data-studio-embed] :is(.admin-sidebar,.admin-header,.leadgen-tabs,.mobile-menu-btn,.tm-back,.tm-topbar-v2 [data-builder-devices],.builder-theme [data-tm-canvas]){display:none}
[data-studio-embed] :is(.admin-main,.admin-content){margin:0;padding:0;width:100%;min-width:0}
[data-studio-embed] [data-builder] .builder-theme>aside:first-child{max-height:180px}
[data-studio-embed] [data-builder] #lg-quote-editor>:is(.lg-editor-head,.lg-qtabs){display:none}
[data-studio-embed] [data-builder] [data-insp-templates-host] [data-template-view]{display:none}
[data-studio-embed] [data-builder] [data-insp-templates-host] .builder-workbar{display:none}
[data-builder] .studio-preview-device button[aria-pressed=true]{color:#fff;background:var(--a-navy)}
[data-builder] .studio-preview-device button[aria-pressed=false]{background:#fff}
[data-builder-studio] .studio-cell-library .studio-outline [data-outline-selected],[data-builder-studio] .studio-cell-library .studio-outline [data-outline-selected]:hover{background:var(--a-navy);color:white}
[data-builder-studio] .studio-outline .studio-outline-tools button{padding:3px 6px}
[data-builder-studio] .builder-pop [data-play-tabs]{order:-1}
[data-builder-studio] .builder-pop [data-play-controls]{order:0}
[data-builder-studio] .builder-pop [data-studio-events-panel]{order:1}
[data-builder] [data-insp-option="Faint fill"] .m-card{opacity:.38}
[data-builder-studio] [data-timing-rows]>div>div{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:5px;align-items:center;padding:5px;border-radius:7px;font-size:11px;overflow-wrap:anywhere}
[data-builder-studio] [data-timing-rows] [aria-current]{background:var(--a-tint);color:var(--a-navy)}
[data-builder-studio] [data-timing-rows] footer{font-size:11px;text-align:right;color:var(--a-muted)}
[data-builder-studio] [data-timing-track]{grid-column:1/-1;position:relative;background:var(--a-tint);border-radius:4px;height:4px}
[data-builder-studio] [data-timing-track] i{position:absolute;min-width:2px;height:100%;background:var(--a-navy);border-radius:4px}
[data-builder-studio] [data-timing-rows] span:last-of-type{font-weight:600;font-variant-numeric:tabular-nums}
[data-builder-studio] .builder-pop button{font-size:11px;padding:4px 7px}
/* The same action rows in the bar, Layers and canvas. Joined choices and the usage chip keep their own treatment. */
[data-builder-studio] :is(.studio-topbar .builder-context,.studio-outline .studio-outline-tools,.studio-canvas-controls .builder-menu) .builder-pop
  :is(button,a,[data-outline-group]>summary):not(.studio-usage,[data-studio-tools] *, .studio-usage-list *){
  font:600 11.5px/17px var(--a-font);color:var(--a-navy);text-align:left;white-space:nowrap;
  background:white;border:0;border-radius:6px;padding:4px 7px;box-shadow:none}
[data-builder-studio] :is(.studio-topbar .builder-context,.studio-outline .studio-outline-tools,.studio-canvas-controls .builder-menu) .builder-pop
  :is(button,a,[data-outline-group]>summary):not(:disabled,.studio-usage,[data-studio-tools] *, .studio-usage-list *):hover{background:var(--a-tint)}
[data-builder-studio] .studio-canvas-controls .builder-menu[data-answer-more] .builder-pop button[data-choice-act][aria-pressed=true]{background:var(--a-navy);color:white}
[data-builder-studio] .builder-menu .builder-pop :is(#lg-section-archive,[data-outline-act=delete],.btn-danger){color:#C0392B}
[data-builder-studio] .builder-menu .builder-pop :is(#lg-section-archive,[data-outline-act=delete],.btn-danger):enabled:hover{background:var(--a-tint)}
[data-builder-studio] .builder-pop :is(ol,table){max-width:100%;overflow-wrap:anywhere;font-size:11px}
[data-builder] :is([data-l1-value-button],[data-l1-format-button]){padding:2px 6px;background:#f2edff;color:#7041b7;border:0;border-radius:6px;font-size:11px}
@media(max-width:700px){
 [data-builder-studio] .studio-topbar :is(.studio-back,[data-preview-show]),
 [data-builder-studio] .studio-topbar .builder-context>summary{padding-inline:7px}
}
@media(max-width:1150px){
  [data-builder] :is(.lg-board-shell,.lg-tpl2-shell,.tm-body.builder-theme){grid-template-columns:180px minmax(0,1fr) 242px}
}
@media(max-width:960px){
  [data-builder] :is(.lg-board-shell,.lg-tpl2-shell,.tm-body.builder-theme){grid-template-columns:minmax(0,1fr)}
  [data-builder] :is(.lg-board-left,.lg-board-right,.lg-tpl2-left,.lg-tpl2-right,.builder-theme>aside){max-height:none}
  [data-builder] .builder-themes{grid-template-columns:repeat(auto-fit,minmax(144px,1fr))}
  [data-builder] :is(.lg-board-center,.lg-tpl2-center){order:-1}
}
/* Radio cards keep the original form controls and keyboard navigation. */
[data-builder] fieldset{border:0;padding:0;margin:0 0 12px;min-inline-size:0}
[data-builder] fieldset>legend.form-label{padding:0;margin:0 0 4px;letter-spacing:.05em;text-transform:uppercase}
[data-builder] input[type=radio]{appearance:none;flex:none;width:15px;height:15px;margin:0;vertical-align:middle;
  border:1px solid #a7b4c4;border-radius:50%;background:white;cursor:pointer}
[data-builder] input[type=radio]:checked{border:4px solid var(--a-navy)}
[data-builder] :is(label.lg-radio,label.lg-check,label.l8-choice,label.p16-radio):has(>input[type=radio]){
  position:relative;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;max-width:100%;
  color:var(--a-navy);background:white;border:1px solid var(--a-line);border-radius:8px;font:600 12px/1.45 var(--a-font);
  padding:6px 10px;margin:0 3px 4px 0;text-align:center;white-space:normal}
[data-builder] :is(label.lg-radio,label.lg-check,label.l8-choice,label.p16-radio)>input[type=radio]{
  position:absolute;inset:0;width:100%;height:100%;opacity:0}
[data-builder] :is(label.lg-radio,label.lg-check,label.l8-choice,label.p16-radio):has(>input[type=radio]:checked){
  background:var(--a-navy);border-color:var(--a-navy);color:white}
[data-builder] label:has(>input[type=radio]:disabled){opacity:.66;cursor:default}
[data-builder] fieldset:has(input[name=auction_mode]){display:grid;grid-template-columns:minmax(0,1fr);max-width:540px;gap:4px}
[data-builder] fieldset label.lg-radio:has(input[name=auction_mode]){margin:0;justify-content:flex-start;text-align:left;padding:8px 12px}
[data-builder] fieldset label.lg-radio:has(input[name=auction_mode])::after{content:"";margin-left:auto}
[data-builder] fieldset label.lg-radio:has(input[name=auction_mode]:checked)::after{content:"✓"}
@media(forced-colors:active){[data-builder] label:has(>input[type=radio]:checked){outline:2px solid Highlight;outline-offset:-3px}}
[data-builder] input[type=file]::file-selector-button{border:0;border-radius:6px;padding:4px 8px;cursor:pointer;
  background:var(--a-tint);color:var(--a-navy);font:600 12px/1.45 var(--a-font)}
[data-builder] input[type=color]{appearance:none;cursor:pointer;border:1px solid var(--a-line);background:#fff;border-radius:7px;padding:2px}
[data-builder] input[type=range]{appearance:none;height:5px;border:0;background:var(--a-line);border-radius:8px;cursor:pointer}
[data-builder] input[type=range]::-webkit-slider-thumb{appearance:none;background:var(--a-navy);width:15px;height:15px;border-radius:50%}
[data-builder] input[type=range]::-moz-range-thumb{background:var(--a-navy);width:15px;height:15px;border:0;border-radius:50%}
[data-builder] select[multiple]{appearance:none}
[data-builder] :is(.badge,.studio-status-pill,.lg-badge-default,.lg-badge-ab,.lg-qr-status,.lg-page-num,.lg-publish-chip,
  [data-studio-mapping-badge],.lg-qr-dot,.lg-chip,.builder-crumb){flex-shrink:0;white-space:nowrap;overflow-wrap:normal;word-break:normal}
[data-builder] .lg-badge-default .lg-tip{white-space:normal}
[data-builder] [data-insp-sources]{padding:10px 0 0;margin-top:12px;border-top:1px solid var(--a-line);background:#fff}
[data-builder] [data-insp-sources] .lg-insp-control{margin:0}
[data-builder] #lg-quote-editor [data-insp-root]>[data-insp-sources]{padding:10px 12px;margin:0}
[data-builder] #lg-quote-editor [data-insp-entry=fn-board] [data-insp-tab="Settings"]{border:1px solid var(--a-line)}
[data-builder] #lg-quote-editor [data-insp-entry=fn-board] [data-insp-tab="Settings"] .lg-board-guard-panel{border:0}
[data-builder] #lg-quote-editor [data-insp-entry=fn-board] [data-insp-tab="Settings"] :is(.lg-board-guard-head,.lg-fsettings-body,.lg-board-guard-foot){padding-inline:0}
[data-builder] [data-insp-native=traffic-split] .lg-insp-control:has(#lg-a-offer-results:empty),
[data-builder] [data-insp-native=traffic-split] [data-insp-control="scr-traffic-split/offers/offer-buttons"]>.form-label,
[data-builder] [data-insp-native=traffic-split] [data-insp-control="scr-traffic-split/offers/search"]>.form-label,
[data-builder] .lg-insp-control:not([data-insp-control$="/content/offer-from"]):has(>[data-insp-widget-slot]>fieldset>legend)>.form-label{display:none}
[data-builder] :is(.builder-theme,.lg-tpl2-right,.lg-insp-native) .lg-insp-screens,
[data-builder] [data-insp-root] .studio-tabs,[data-builder] .studio-tabs,[data-builder] .lg-qtabs,[data-builder] .leadgen-tabs{
  flex-wrap:wrap;row-gap:4px;overflow:visible}
[data-builder] :is(.lg-insp-screens,.studio-tabs) :is([data-insp-tab-btn],[data-insp-screen]){max-width:100%;white-space:normal}
[data-builder-studio] .studio-cell-inspector [data-insp-root] .studio-tabs:has([data-insp-tab-btn]:nth-child(4)):not(:has(:nth-child(5))){flex-wrap:nowrap;gap:0}
[data-builder-studio] .studio-cell-inspector [data-insp-root] .studio-tabs [data-insp-tab-btn]{font:600 11px/16px var(--a-font);padding:3px 8px;border-radius:6px;white-space:nowrap}
[data-builder-studio] .studio-cell-inspector table thead th{
  color:var(--a-faint)!important;font:700 9.5px/1.45 var(--a-font)!important;text-transform:uppercase;letter-spacing:.07em;border-bottom:1px solid var(--a-line)!important}
@media(min-width:901px){
 [data-builder-studio] .studio-cell-inspector [data-insp-root] .studio-tabs:has(:nth-child(4)) [data-insp-tab-btn]{letter-spacing:-.25px}
}
[data-builder-studio] .builder-pop [data-sample-error]:empty{display:none}
[data-builder-studio] .builder-pop [data-play-tabs]{margin-bottom:4px}
[data-builder-studio] #lg-test-tools legend{margin-top:0}
[data-builder-studio] #lg-test-tools table{width:100%;table-layout:fixed}
[data-builder-studio] #lg-test-tools th:first-child{width:38%}
[data-builder-studio] #lg-test-tools :is(input,select){width:100%}

/* Shared, in-place answer mapping, connection and rule panels. */
[data-builder] main.p16{max-width:760px;background:white;padding:16px}
[data-builder] .p16 :is(h1,h2){font-size:16px;white-space:normal;margin:0 0 12px}
[data-builder] .p16 :is(label.form-group,.form-label,.form-group>label){display:block}
[data-builder] .p16 :is(.form-label,label:not(.p16-radio)){font:600 11px/1.45 var(--a-font);color:var(--a-muted);
  text-transform:uppercase;letter-spacing:.05em;margin:0 0 4px}
[data-builder] .p16 label:has(>select){display:block;margin-bottom:12px}
[data-builder] .p16 :is(select,.form-input){width:100%;text-transform:none;letter-spacing:normal}
[data-builder] .p16 .form-group{margin:0 0 12px}
[data-builder] .p16 :is(.p16-choices,.p16-fields){display:grid;grid-template-columns:repeat(auto-fit,minmax(min(220px,100%),1fr));gap:0 12px}
[data-builder] .p16 :is(.p16-choices,.p16-fields)>*{min-width:0}
[data-builder] .p16 :is(.table-actions,.lg-rb-row,.lg-rb-val){display:flex;align-items:center;flex-wrap:wrap;gap:4px}
[data-builder] .p16 .table-actions [aria-pressed]{opacity:1;font:400 11px/1.45 var(--a-font);border-radius:999px;padding:2px 8px;color:var(--a-muted)}
[data-builder] .p16 .table-actions [aria-pressed=true]{background:var(--a-navy);color:white;border-color:var(--a-navy)}
[data-builder] .p16 .p16-destination{border:1px solid var(--a-line);border-radius:8px;margin:6px 0;padding:8px;min-width:0}
[data-builder] .p16 .p16-destination[data-selected]{border-color:var(--a-navy)}
[data-builder] .p16 .p16-destination>div{display:grid;grid-template-columns:64px minmax(0,1fr);gap:5px;align-items:baseline}
[data-builder] .p16 dt{font-size:11px;color:var(--a-muted)}
[data-builder] .p16 dd{margin:0;overflow-wrap:anywhere;font-size:12px}
[data-builder] .p16 .p16-destination>div:first-child dd{font-weight:700}
[data-builder] .p16 :is(a:not(.studio-tab),button){font-size:12px;font-weight:600;color:var(--a-navy)}
[data-builder] .p16 a:not(.studio-tab,.btn){color:#2A5D93}
[data-builder] [data-insp-entry="scr-funnel-offer-rules"] .p16{overflow:visible;overflow-wrap:anywhere}
[data-builder] .p16 button.btn-primary{color:#fff}
[data-builder] .p16 nav.table-actions a{color:var(--a-muted);padding:4px 8px;border-radius:999px;background:var(--a-tint)}
[data-builder] .p16 :is(.p16-error,[aria-invalid=true]){color:#A3302A}
[data-builder] .p16 [role=status]:empty{display:none}
[data-builder] .p16 form :is(input[type=password],select[name=setting]){margin-bottom:8px}
[data-builder] [data-insp-entry=scr-answer-offer-map] :is(pre,output){white-space:pre-wrap;overflow-wrap:anywhere}
[data-builder] .p16 pre{white-space:pre-wrap;overflow-wrap:anywhere;background:var(--a-tint);color:var(--a-ink);font-size:12px;padding:8px;border-radius:8px}
[data-builder] [data-insp-entry=scr-answer-offer-map] table{min-width:0;width:100%;table-layout:fixed;border-collapse:collapse}
[data-builder] [data-insp-entry=scr-answer-offer-map] :is(td,th){
  white-space:normal;overflow-wrap:anywhere;font-size:11px;padding:6px 4px;text-align:left;border-bottom:1px solid var(--a-line)}
[data-builder] [data-insp-entry=scr-answer-offer-map] .studio-mapping-table :is(thead,th){display:none}
[data-builder] [data-insp-entry=scr-answer-offer-map] :is(.studio-mapping-table,.studio-mapping-table tbody,.studio-mapping-table tr,.studio-mapping-table td){display:block;width:100%;min-width:0;max-width:100%}
[data-builder] [data-insp-entry=scr-answer-offer-map] .studio-mapping-table .studio-pair{display:flex;flex-wrap:wrap;gap:4px;align-items:center}
[data-builder] [data-insp-entry=scr-answer-offer-map] .studio-mapping-table :is(.btn,button){padding:3px 8px;font-size:11px}
[data-builder] [data-insp-entry=scr-answer-offer-map] .lg-insp-control:has(>[data-insp-widget-slot]>[data-studio-payload-preview]:empty){display:none}
/* T119 */
[data-builder-studio]>#lg-section-error:not([hidden]){position:static;transform:none;flex:none;width:auto;max-width:none;margin:0;padding:6px 12px;border:0;border-bottom:1px solid #EEF1F6;border-radius:0;box-shadow:none;background:#fff;color:#C0392B;font:600 11.5px/1.45 var(--a-font)}
[data-builder-studio] [data-studio-drawer]:has(>[data-studio-drawer-panel=validation]:not([hidden])){top:var(--checks-top,54px);right:var(--checks-right,10px);margin:0;padding:8px;border:1px solid #D6DDE8;border-radius:8px;box-shadow:0 8px 24px rgba(20,35,60,.16);overflow:hidden;max-height:calc(100dvh - var(--checks-top,54px) - 10px)}
[data-builder-studio] [data-studio-drawer]:has(>[data-studio-drawer-panel=validation]:not([hidden])):not(.studio-drawer-expanded){width:min(420px,calc(100% - 20px))}
[data-builder-studio] [data-studio-drawer]:has(>[data-studio-drawer-panel=validation]:not([hidden])):not([hidden]){display:flex;flex-direction:column}
[data-builder-studio] [data-studio-drawer]:has(>[data-studio-drawer-panel=validation]:not([hidden])).studio-drawer-expanded{right:10px;max-height:none}
[data-builder-studio] [data-studio-drawer]:has(>[data-studio-drawer-panel=validation]:not([hidden]))>.builder-workbar{position:static;flex:none;flex-wrap:nowrap;gap:4px;min-height:0;padding:0 0 8px;border-bottom:1px solid #EEF1F6}
[data-builder-studio] [data-studio-drawer]:has(>[data-studio-drawer-panel=validation]:not([hidden]))>.builder-workbar [data-studio-drawer-tab]{padding:3px 8px;border-radius:6px;font:600 11px/16px var(--a-font)}
[data-builder-studio] [data-studio-drawer]:has(>[data-studio-drawer-panel=validation]:not([hidden]))>.builder-workbar :is([data-studio-drawer-expand],[data-close-work]){flex:none;min-height:0;margin:0;padding:5px 12px;border:1px solid var(--a-line);border-radius:7px;background:#fff;color:var(--a-navy);font:600 11.5px/17px var(--a-font)}
[data-builder-studio] [data-studio-drawer]:has(>[data-studio-drawer-panel=validation]:not([hidden]))>[data-studio-drawer-panel=validation]{display:flex;flex-direction:column;min-height:0;padding:0;overflow:hidden}
:is([data-builder-studio] .studio-check,.studio-check[data-check-list]){display:flex;flex-direction:column;min-height:0;font:400 11.5px/17px var(--a-font);color:var(--a-ink)}
:is([data-builder-studio] .studio-check,.studio-check[data-check-list])[data-mounted]+[data-studio-validation-list]{display:none}
:is([data-builder-studio] .studio-check,.studio-check[data-check-list])>header{display:flex;flex:none;align-items:center;justify-content:space-between;gap:8px;padding:8px 7px 4px}
:is([data-builder-studio] .studio-check,.studio-check[data-check-list]) :is(h3,[data-check-head]){margin:0;color:var(--a-faint);font:700 9.5px/14px var(--a-font);letter-spacing:.09em;text-transform:uppercase}
:is([data-builder-studio] .studio-check,.studio-check[data-check-list]) :is([data-check-again],[data-check-fix],[data-warning-fix]){flex:none;min-height:0;margin:0;padding:0;border:0;background:none;color:#2A5D93;font:600 11.5px/17px var(--a-font);text-decoration:none;white-space:nowrap;cursor:pointer}
:is([data-builder-studio] .studio-check,.studio-check[data-check-list]) :is([data-check-again],[data-check-fix],[data-warning-fix]):hover{text-decoration:underline;box-shadow:none}
:is([data-builder-studio] .studio-check,.studio-check[data-check-list]) ul{min-width:0;margin:0;padding:0;list-style:none}
:is([data-builder-studio] .studio-check,.studio-check[data-check-list])>[data-check-rows]{flex:0 1 auto;min-height:0;overflow:hidden auto;overscroll-behavior:contain}
:is([data-builder-studio] .studio-check,.studio-check[data-check-list]) li{margin:0;border-top:1px solid #EEF1F6}
:is([data-builder-studio] .studio-check,.studio-check[data-check-list]) :is(li:not([data-check-fold]),summary,[data-check-status]){display:flex;align-items:center;gap:7px;min-width:0;margin:0;padding:4px 7px;font:inherit;color:inherit}
:is([data-builder-studio] .studio-check,.studio-check[data-check-list]) [data-check-status]:empty{display:none}
:is([data-builder-studio] .studio-check,.studio-check[data-check-list]) :is([data-check-none],[data-check-status]:not([data-lost])){color:var(--a-muted)}
:is([data-builder-studio] .studio-check,.studio-check[data-check-list]) li[data-check-head]{padding-top:8px;color:var(--a-faint);font:700 9.5px/14px var(--a-font)}
:is([data-builder-studio] .studio-check,.studio-check[data-check-list]) [data-check-said]{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
@media(max-width:900px){[data-builder-studio] .studio-check [data-check-said]:not(summary *){white-space:normal}}
:is([data-builder-studio] .studio-check,.studio-check[data-check-list]) [data-check-icon],:is([data-builder-studio] .studio-check,.studio-check[data-check-list]) [data-lost]::before{flex:none;width:14px;height:14px;border-radius:999px;background:#FBF1DC;color:#8A5A00;font:700 9.5px/14px var(--a-font);text-align:center}
:is([data-builder-studio] .studio-check,.studio-check[data-check-list]) [data-lost]::before{content:"!"}
:is([data-builder-studio] .studio-check,.studio-check[data-check-list]) [data-level=block] [data-check-icon]{background:#FCE8E6;color:#A3302A}
:is([data-builder-studio] .studio-check,.studio-check[data-check-list]) [data-level=ok] [data-check-icon]{background:#E3F4EC;color:#1F8A5B}
[data-builder-studio] .studio-check[data-part-warnings] li{gap:7px!important;margin:0!important;padding:3px 5px;color:#8A5A00}
[data-builder-studio] .studio-check[data-part-warnings] li:first-child{border-top:0}
[data-builder-studio] [data-insp-tab] .studio-check[data-part-warnings] li>:is(a,button){min-height:0!important;padding:0!important;font:600 11.5px/17px var(--a-font)!important}
:is([data-builder-studio] .studio-check,.studio-check[data-check-list]) summary{list-style:none;cursor:pointer}
:is([data-builder-studio] .studio-check,.studio-check[data-check-list]) summary::-webkit-details-marker{display:none}
:is([data-builder-studio] .studio-check,.studio-check[data-check-list]) summary::before{content:"▸";flex:none;width:14px;color:var(--a-faint);font-size:9.5px;text-align:center}
:is([data-builder-studio] .studio-check,.studio-check[data-check-list]) details[open]>summary::before{transform:rotate(90deg)}
:is([data-builder-studio] .studio-check,.studio-check[data-check-list]) summary [data-check-said]{flex:0 1 auto}
:is([data-builder-studio] .studio-check,.studio-check[data-check-list]) summary>:last-child{flex:none;margin-left:-7px;white-space:pre;color:var(--a-muted)}
:is([data-builder-studio] .studio-check,.studio-check[data-check-list]) details>ul{padding-left:14px}

/* The quote host moves beside some panels and inside others. Leave the header,
   visitor previews and Studio outside the panel control rules. */
@scope (#lg-quote-editor) to ([data-insp-entry=fn-board],.lg-board-center,.lg-tpl2-center,.lg-themes,.lg-theme-canvas-pane,.tm-preview,.builder-workbar,.lg-editor-head,[data-template-preview]) {
  :scope#lg-quote-editor :is(.lg-qpanel,[data-insp-host]) {
    font:400 12.5px/1.45 var(--a-font);
    & :is(.card-title,h2,h3){font:700 12.5px/1.45 var(--a-font);white-space:normal;overflow-wrap:anywhere;color:var(--a-ink)}
    & :is(label,.form-label,legend,.lg-insp-label){font:600 10.5px/1.45 var(--a-font);text-transform:none;letter-spacing:normal;color:var(--a-muted)}
    & :is(.form-label,legend){margin:9px 0 3px}
    & .form-help{font:400 10.5px/1.45 var(--a-font);color:var(--a-faint);margin:3px 0}
    & :is(select,textarea,input:not([type=checkbox],[type=radio],[type=button],[type=submit],[type=range],[type=color],[type=hidden])){
      font:400 11.5px/1.45 var(--a-font);color:var(--a-ink);background:white;padding:6px 8px;
      border:1px solid #E1E6EE;border-radius:7px;min-height:0;height:auto;min-width:0;max-width:100%;box-shadow:none}
    & textarea{min-height:40px}
    & select:not([multiple]){padding-right:23px;background: white url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='8' height='5'%3E%3Cpath fill='%236B7486' d='M0 0h8L4 5z'/%3E%3C/svg%3E") no-repeat right 8px center}
    & input[type=number]{width:68px;border-radius:5px;font-weight:700;padding:2px 5px}
    & :is(.btn,button):not([data-insp-option],[role=switch],[role=tab],[data-insp-screen],.lg-qr-act,.lg-qr-segitem,.lg-qr-x,.lg-qr-swi){
      font:600 11.5px/1.45 var(--a-font);padding:5px 12px;border-radius:7px}
    & .l11-rows [data-l11-bar]>button{font-size:10.5px;font-weight:600}
    & :is(.studio-tabs,.lg-insp-screens) button{font:600 11px/1.45 var(--a-font);border-radius:6px;padding:3px 8px}
    & label:has(>input[type=checkbox]){
      display:flex;flex-direction:row;align-items:center;justify-content:space-between;gap:8px;margin:0;padding:5px 0;
      border-bottom:1px solid #EEF1F6;color:var(--a-ink);font:400 11.5px/1.45 var(--a-font)}
    & .lg-insp-toggle .form-label{font:inherit;color:inherit;margin:0}
    & label>input[type=checkbox]{order:1;flex:none;margin:0 0 0 auto;appearance:none;width:26px;height:15px;min-height:0;
      border:0;border-radius:999px;padding:2px;background:#CFD6E1}
    & label>input[type=checkbox]:checked{background:var(--a-navy)}
    & label>input[type=checkbox]::after{content:none}
    & .lg-insp-chips:not(:has(>button:nth-child(6))){
      display:flex;gap:0;flex-wrap:nowrap;border:1px solid #E1E6EE;border-radius:7px;background:white;
      & button{flex:1 1 auto;min-width:0;border:0;border-radius:0;background:white;color:var(--a-muted);padding:5px 3px;font:600 10.5px/1.45 var(--a-font)}
      & button+button{border-left:1px solid #EEF1F6}
      & button:first-child{border-radius:6px 0 0 6px}
      & button:last-child{border-radius:0 6px 6px 0}
      & button[aria-pressed=true]{color:white;background:var(--a-navy)}
    }
    & table{width:100%;border-collapse:collapse;background:white;font-size:11.5px}
    & :is(td,th){background:white;font:400 11.5px/1.45 var(--a-font);padding:3px 5px;border-bottom:1px solid #EEF1F6;text-align:left;white-space:normal}
    & th{font-size:9.5px;font-weight:700;text-transform:uppercase;color:var(--a-muted);background:white;letter-spacing:.05em}
  }
}

#lg-quote-editor [data-panel="dyn-flow"] {
  &>[data-l12-flow]{display:none}
  & [data-insp-host]{max-width:660px;margin:12px auto;border:1px solid var(--a-line);border-radius:9px;background:white}
  & .builder-head{border-radius:9px 9px 0 0;gap:4px}
  & .lg-insp-host-save:has([data-insp-host-save]){display:none}
  &:has([data-l12-unloaded]) [data-insp-unavailable-reason]{display:none}
  & .lg-insp-host-save{min-width:0}
  & [data-l12-status]:empty{display:none}
  & .lg-flow-save:has([data-l12-status]:empty){flex:0 0 auto}
  & .lg-insp-host-save p{font-size:11.5px;overflow-wrap:anywhere}
  & .lg-insp-host-save:has(p:not([hidden],:empty)){flex:1 1 auto;justify-content:flex-end}
  @media(max-width:899px){
    & .lg-insp-host-save:has(p:not([hidden],:empty,[data-l12-saved])){flex-basis:100%;justify-content:space-between}
  }
  & [data-l12-save]{white-space:nowrap;flex:none}
  & .studio-tabs{flex-wrap:nowrap;margin-bottom:4px;padding-bottom:6px}
  & .studio-tabs button{white-space:nowrap}
  & .builder-head>.lg-insp-screens{flex-wrap:nowrap;gap:0;border:1px solid #E1E6EE;border-radius:7px;overflow:hidden}
  & .builder-head>.lg-insp-screens button[data-insp-screen]{white-space:nowrap;border:0;border-radius:0;background:white;
    color:var(--a-muted);padding:5px 8px;font:600 10.5px/1.45 var(--a-font)}
  & .builder-head>.lg-insp-screens button[data-insp-screen="scr-test-links"]{border-left:1px solid #EEF1F6}
  & .builder-head>.lg-insp-screens button[aria-pressed=true]{background:var(--a-navy);color:white}
  & .lg-insp-buttons [data-insp-action=test-link]:first-child{background:var(--a-navy);color:white;border-color:var(--a-navy)}
  & .lg-insp-control{margin:0 0 5px}
  & [data-insp-type=num]{display:flex;align-items:center;gap:5px}
  & [data-insp-host] [data-insp-type=num] .form-label{margin:0}
  & [data-insp-host] [data-insp-type=num] input[type=number]{width:55px;text-align:center}
  & :is(.lg-test-links,[data-fo-sites] .form-group,[data-l12-site-links] .form-group){
    display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;column-gap:6px;margin-bottom:6px;
    & input.form-input{width:100%;margin:0;opacity:1;-webkit-text-fill-color:currentColor}
    & button{margin:0;white-space:nowrap}
    & [role=status]{grid-column:1/-1}
  }
  & .lg-test-links{
    & >[data-insp-control]:not([hidden]), & .lg-insp-buttons{display:contents}
    &:not(:has([data-has-link])) :is([data-insp-readonly],.lg-insp-buttons>button:last-child){display:none}
    & [data-insp-type=btns]>.form-label, & [data-insp-readonly]>.form-help:not([data-fo-note]){display:none}
    & .lg-insp-buttons>button:first-child{grid-area:1/1/2/-1;justify-self:start}
    & [data-insp-type=btns]>[data-fo-note]{grid-row:2}
    & [data-insp-readonly]>.form-label{grid-area:3/1/4/-1}
    & [data-insp-input]{grid-area:4/1}
    & .lg-insp-buttons>button:last-child{grid-area:4/2}
    & [data-insp-readonly]>[data-fo-note]{grid-row:5}
    & [data-fo-sites], & [data-fo-sites] .form-label{grid-column:1/-1}
  }
  & [data-insp-entry=fn-visits] [data-insp-control]:has(>[data-insp-widget-slot="funnel-board"]):not([data-insp-unavailable]){display:none}
  & [data-insp-entry=fn-visits] [data-l12-flow] :is([data-l12-part=ads],[data-l12-part=codes]){display:none}
  & [data-insp-entry=fn-visits]:has([data-insp-tab="Progress"]:not([hidden])) [data-l12-part]:is([data-l12-part=screens],[data-l12-part=ab-names]){display:block}
  & [data-insp-entry=fn-visits]:not(:has([data-insp-tab="Links to a screen"]:not([hidden]))) [data-l12-part=links],
  & [data-insp-entry=fn-visits]:not(:has([data-insp-tab="From the link"]:not([hidden]))) [data-l12-part=from-link]{display:none}
}
#lg-quote-editor [data-insp-entry=fn-ab] [data-insp-control]:has([data-l12-flow])>.form-label{display:none}
#lg-quote-editor [data-l12-flow] {
  & [data-l12-part=from-link]:not(:has([name=ads]:checked)) > :is([for=l12-extra-click-ids],#l12-extra-click-ids,#l12-click-help){display:none}
  & [data-l12-part].card{padding:0;border:0;margin:8px 0}
  & [data-l12-part]:not([data-l12-part=screens])>.card-title{display:none}
  & :is([data-l12-part=from-link],[data-l12-part=screens],[data-l12-part=ab-names])>p:not([data-l12-no-questions],[data-l12-no-screens],[data-l12-no-versions],#l12-click-help){display:none}
  & [data-l12-screens]{margin:6px 0;max-height: min(450px,52dvh);overflow:auto;border:1px solid var(--a-line);border-radius:9px}
  & [data-l12-screen].card{padding:0 8px;border:0;border-radius:0;border-bottom:1px solid #EEF1F6}
  & [data-l12-screen]:last-child{border-bottom:0}
  & details[open]{padding-bottom:8px}
  & summary{display:flex;align-items:center;gap:6px;list-style:none;cursor:pointer;padding:3px 5px;
    font:600 11.5px/1.45 var(--a-font);color:var(--a-navy);border-radius:6px;overflow-wrap:anywhere}
  & summary::before{content:"▸"}
  & details[open]>summary::before{content:"▾"}
  & details[open]>summary,& summary:hover{background:var(--a-tint)}
  & :is([data-l12-screen-name],.lg-flow-state){white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  & [data-l12-screen-name]{font-weight:600;min-width:0}
  & details[open] [data-l12-screen-name]{white-space:normal;overflow-wrap:anywhere}
  & .lg-flow-when{display:inline-block;color:#5B3FD6;background:#EFEAFF;border-radius:999px;padding:2px 8px;font:600 10.5px/1.45 var(--a-font)}
  & .lg-flow-state{color:var(--a-faint);font:400 10.5px/1.45 var(--a-font)}
  & .lg-flow-state:empty,& details[open] .lg-flow-state{display:none}
  & :is(label,td)>:is(input:not([type=checkbox]),select),& #l12-extra-click-ids{display:block;width:100%;margin-top:3px}
  & [data-l12-show]{background:white;padding:0;border:0;margin:9px 0 0;min-inline-size:0}
  & [data-l12-prefill-add]{margin-top:6px}
  & [data-l12-show] [data-l12-rule] input[type=number]{padding-block:6px}
  & [data-l12-show] [data-l12-rule] select[name=rule_value]:has(+ [data-l12-back-choice]:not([hidden])){display:none}
  & [data-l12-show] [data-l12-rule] .lg-insp-chips[data-l12-back-choice]{
    flex:1 1 94px;min-width:0;align-self:stretch;border-color:#E4E8EF;
    & >button{flex:1;justify-content:center;align-items:center}
    &[hidden]{display:none}
  }
  & [data-l12-show] legend{margin:0 0 3px;padding:0}
  & [data-l12-rule]{display:flex;align-items:center;gap:5px;flex-wrap:wrap;padding:6px 8px;margin:3px 0;
    background:#F7F9FC;border:1px solid #E1E6EE;border-radius:7px}
  & [data-l12-show] [data-l12-rule] :is(select,input:not([type=checkbox])){border-radius:5px;flex:1 1 94px;width:0}
  & [data-l12-show] [data-l12-rule] select[name=rule_field]{flex-basis:155px}
  & [data-l12-show] {
    & select[name=show_match]:has(+ .lg-insp-chips),& [name=show_match][hidden]+.lg-insp-chips{display:none}
    & select[name=show_match]+.lg-insp-chips[role=group]{
      width:fit-content;border-color:#E4E8EF;
      & >button{padding:5px 8px;font:600 10.5px/1.45 var(--a-font);white-space:nowrap}
    }
    & [data-l12-rule-choices]:not([hidden]){
      order:1;flex:0 0 100%;min-width:0;
      &:has(>label:nth-child(7)){box-sizing:border-box;max-height:170px;overflow-y:auto;padding:4px;scroll-padding:4px}
      & >label.form-label{padding:4px 0;overflow-wrap:anywhere;cursor:pointer}
    }
  }
  & [data-l12-link]{padding:8px;margin-bottom:8px}
  & [data-l12-site-links] .form-group{
    row-gap:3px;
    & label{display:contents}
    & input{grid-area:2/1}
    & button{grid-area:2/2}
    & [role=status]:empty{display:none}
  }
  & table{table-layout:fixed;min-width:0}
  & :is(th,td):last-child{width:86px}
  & caption{display:table-caption;caption-side:top;text-align:left}
  & [data-l12-part=from-link] table:not(:has([data-l12-prefill] tr)){
    & thead{display:none}
    & caption.form-label{margin-bottom:0}
  }
  & [data-l12-prefill] td>:is(input,select,button){display:block;margin:0}
  & [data-l12-status]{font-size:11.5px;overflow-wrap:anywhere}
  & [data-l12-status]:empty{display:none}
}
@media(max-width:500px){
  #lg-quote-editor [data-panel=dyn-flow] [data-insp-host] .studio-tabs button{padding-inline:5px}
  #lg-quote-editor [data-l12-flow] [data-l12-show] [data-l12-rule] select[name=rule_field]{flex-basis:100%}
  #lg-quote-editor [data-l12-flow] [data-l12-rule-remove]{margin-left:auto}
  #lg-quote-editor [data-l12-flow] [data-l12-show] [data-l12-rule]:has([name=rule_from]:not([hidden])){
    & select[name=rule_op]{flex:1 1 96px;max-width:110px}
    & input[type=number]{flex:0 0 56px}
  }
}
/* T129: Connections. One white table, a line per connection, opened in its place. */
[data-builder] #lg-quote-editor:has(.lg-qpanel.active[data-fo-hosting=scr-event-plan]) .lg-editor-head #lg-variant-save{display:none}
.lg-qpanel[data-fo-hosting=scr-connections] :is([data-insp-root],[data-l11-plan]),
.lg-qpanel[data-fo-hosting=scr-event-plan] .l11-rows>:is([data-l11-list],[data-l11-picker],[data-l11-site]),
.lg-qpanel[data-fo-hosting=scr-event-plan] .l11-rows [data-l11-add]{display:none!important}
.l11-rows{display:block;background:#fff}
.l11-rows>:is([data-l11-list],[data-l11-picker],[data-l11-foot],[data-l11-site]){font:400 11.5px/1.45 var(--a-font);color:var(--a-ink)}
[data-builder] #lg-quote-editor .lg-qpanel:not([data-fo-hosting=scr-connections]) .l11-rows{padding:0;border:0;border-radius:0}
[data-builder] #lg-quote-editor .lg-qpanel[data-fo-hosting=scr-connections] .l11-rows{margin:10px 12px 12px}
[data-builder] #lg-quote-editor .l11-rows>[data-l11-list]>thead>tr>:nth-child(n+2){width:25%}
@media(max-width:640px){[data-builder] #lg-quote-editor .l11-rows>[data-l11-list]>thead>tr>:nth-child(n+2){width:108px}[data-builder] #lg-quote-editor .l11-rows>[data-l11-list]>thead>tr>:nth-child(3){width:98px}}
[data-builder] #lg-quote-editor .l11-rows>[data-l11-list]>tbody>tr:first-child{cursor:pointer}
[data-builder] #lg-quote-editor .l11-rows>[data-l11-list] [data-l11-edit][aria-expanded]{display:block;max-width:100%;min-height:0;margin:0;padding:0;border:0;border-radius:3px;background:none;color:inherit;font:inherit;text-align:left}
[data-builder] #lg-quote-editor .l11-rows>[data-l11-list] [data-l11-edit][aria-expanded]:hover{box-shadow:none}
[data-builder] #lg-quote-editor .l11-rows [data-l11-name]{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[data-builder] #lg-quote-editor .l11-rows>[data-l11-list] [data-l11-edit][aria-expanded=true] [data-l11-name]{white-space:normal;overflow-wrap:anywhere}
[data-builder] #lg-quote-editor .l11-rows .is-on{color:#1F8A5B}
[data-builder] #lg-quote-editor .l11-rows :is([data-l11-editor],[data-l11-picker]){padding:0 12px 10px}
[data-builder] #lg-quote-editor .l11-rows [data-l11-picker]{background:#F7F9FC}
[data-builder] #lg-quote-editor .l11-rows .l11-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 24px;align-items:start}
[data-builder] #lg-quote-editor .l11-rows .l11-wide{grid-column:1/-1;min-width:0}
[data-builder] #lg-quote-editor .l11-rows .l11-field,[data-builder] #lg-quote-editor .l11-rows .l11-link{min-width:0;margin:0}
[data-builder] #lg-quote-editor .l11-rows :where([data-l11-list],[data-l11-picker],[data-l11-foot],[data-l11-site]) .form-label{display:block;margin:9px 0 3px;padding:0;color:var(--a-muted);font:600 10.5px/1.45 var(--a-font);letter-spacing:0;text-transform:none}
[data-builder] #lg-quote-editor .l11-rows :where([data-l11-list],[data-l11-picker],[data-l11-foot],[data-l11-site]) :is(.form-input,.form-select){width:100%;height:30px;min-height:0;margin:0;padding:6px 8px;border:1px solid #E1E6EE;border-radius:7px;background-color:#fff;color:var(--a-ink);font:400 11.5px/16px var(--a-font)}
[data-builder] #lg-quote-editor .l11-rows :where([data-l11-list],[data-l11-picker],[data-l11-foot],[data-l11-site]) .form-select{padding-right:22px;text-overflow:ellipsis}
[data-builder] #lg-quote-editor .l11-rows :where([data-l11-list],[data-l11-picker],[data-l11-foot],[data-l11-site]) .form-input[aria-invalid]{border-color:#A3302A}
[data-builder] #lg-quote-editor .l11-rows :where([data-l11-list],[data-l11-picker],[data-l11-foot],[data-l11-site]) :where(.btn,.l11-fold button):where(:not([data-l11-bar] *,.l11-add,.l11-sends)){padding:5px 12px;border:1px solid #E4E8EF;border-radius:7px;background:#fff;color:var(--a-navy);font:600 11.5px/16px var(--a-font);white-space:nowrap}
[data-builder] #lg-quote-editor .l11-rows :where([data-l11-list],[data-l11-picker],[data-l11-foot],[data-l11-site]) .btn-primary{border-color:var(--a-navy);background:var(--a-navy);color:#fff}
[data-builder] #lg-quote-editor .l11-rows :where([data-l11-list],[data-l11-picker],[data-l11-foot],[data-l11-site]) .btn:disabled{opacity:.5;cursor:default}
[data-builder] #lg-quote-editor .l11-rows .l11-switch{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:0 8px;min-height:32px;margin-top:9px;border-bottom:1px solid #EEF1F6}
[data-builder] #lg-quote-editor .l11-rows .l11-switch>.form-label{margin:0;color:var(--a-ink);font:400 11.5px/1.45 var(--a-font)}
[data-builder] #lg-quote-editor .l11-rows .l11-switch>input{flex:none;width:26px;height:15px;margin:0;padding:2px;border:0;border-radius:999px;background:#CFD6E1}
[data-builder] #lg-quote-editor .l11-rows .l11-switch>input:checked{background:var(--a-navy)}
[data-builder] #lg-quote-editor .l11-rows .l11-side>.l11-switch+.l11-switch{margin-top:0}
[data-builder] #lg-quote-editor .l11-rows [data-l11-bar]{display:inline-flex;max-width:100%;border:1px solid #E4E8EF;border-radius:7px;background:#fff}
[data-builder] #lg-quote-editor .l11-rows [data-l11-bar]>button{min-height:0;margin:0;padding:6px 12px;border:0;border-left:1px solid #E4E8EF;border-radius:0;background:none;color:var(--a-muted);font:600 10.5px/16px var(--a-font);white-space:nowrap}
[data-builder] #lg-quote-editor .l11-rows [data-l11-bar]>button:first-child{border-left:0;border-radius:6px 0 0 6px}
[data-builder] #lg-quote-editor .l11-rows [data-l11-bar]>button:last-child{border-radius:0 6px 6px 0}
[data-builder] #lg-quote-editor .l11-rows [data-l11-bar]>button[aria-pressed=true]{background:var(--a-navy);color:#fff}
[data-builder] #lg-quote-editor .l11-rows [data-l11-bar]>button:focus-visible{position:relative;z-index:1;outline-offset:2px}
[data-builder] #lg-quote-editor .l11-rows .l11-keyrow{display:flex;flex-wrap:wrap;align-items:center;gap:0 6px}
[data-builder] #lg-quote-editor .l11-key-feedback{flex:0 0 100%;display:flex;flex-wrap:wrap;align-items:center;gap:4px}
[data-builder] #lg-quote-editor .l11-rows .l11-key-feedback [data-l11-line]{flex:0 1 auto}
[data-builder] #lg-quote-editor .l11-rows .l11-keyrow>.form-label{flex:0 0 100%}
[data-builder] #lg-quote-editor .l11-rows .l11-keyrow>:is(.form-input,.form-select){flex:1 1 0;width:0;min-width:0}
[data-builder] #lg-quote-editor .l11-rows .l11-key{flex:1 1 0;min-width:0;line-height:30px;letter-spacing:.02em}
[data-builder] #lg-quote-editor .l11-rows [data-l11-line]{flex:0 0 100%;margin:4px 0 0;padding:0;border:0;background:none;color:#A3302A;font:400 11.5px/1.45 var(--a-font)}
[data-builder] #lg-quote-editor .l11-rows [data-l11-line].is-good{color:#1F8A5B}
[data-builder] #lg-quote-editor .l11-rows :is([data-l11-line],[data-l11-editor-status],[data-l11-status]):empty{display:none}
[data-builder] #lg-quote-editor .l11-rows .l11-hint{margin:4px 0;color:var(--a-faint);font:400 10.5px/1.45 var(--a-font)}
[data-builder] #lg-quote-editor .l11-rows .l11-link{font-size:11.5px}
[data-builder] #lg-quote-editor .l11-rows :where([data-l11-list],[data-l11-picker],[data-l11-foot],[data-l11-site]) a{color:#2A5D93;font-weight:600}
[data-builder] #lg-quote-editor .l11-rows .l11-pixel{display:flex;flex-wrap:wrap;align-items:center;gap:0 6px}
[data-builder] #lg-quote-editor .l11-rows .l11-pixel+.l11-pixel{margin-top:6px}
[data-builder] #lg-quote-editor .l11-rows .l11-pixel>.form-input{flex:1 1 0;width:0;min-width:0}
[data-builder] #lg-quote-editor .l11-rows :is(.l11-add,[data-l11-add]){justify-content:flex-start;margin:6px 0 0 -5px;padding:3px 5px;border:0;border-radius:6px;background:none;color:var(--a-navy);font:600 11.5px/16px var(--a-font)}
[data-builder] #lg-quote-editor .l11-rows .l11-fold{margin:10px 0 0;padding:0;border:0;border-top:1px solid #E4E8EF}
[data-builder] #lg-quote-editor .l11-rows .l11-fold>summary{display:flex;align-items:center;gap:6px;padding:8px 0 0;border:0;list-style:none;color:var(--a-ink);font:600 11.5px/16px var(--a-font);box-shadow:none}
[data-builder] #lg-quote-editor .l11-rows .l11-fold>summary::-webkit-details-marker{display:none}
[data-builder] #lg-quote-editor .l11-rows .l11-fold>summary::before{content:"";flex:none;border:4px solid transparent;border-left:5px solid var(--a-faint);border-right:0}
[data-builder] #lg-quote-editor .l11-rows .l11-fold[open]>summary::before{transform:rotate(90deg)}
[data-builder] #lg-quote-editor .l11-rows .l11-header{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1.4fr) auto;gap:0 8px;align-items:start}
[data-builder] #lg-quote-editor .l11-rows .l11-header+.l11-header{margin-top:4px}
[data-builder] #lg-quote-editor .l11-rows .l11-header>button{margin-top:27px}
[data-builder] #lg-quote-editor .l11-rows .l11-value{min-width:0}
[data-builder] #lg-quote-editor .l11-rows .l11-header .l11-switch{margin:0}
[data-builder] #lg-quote-editor .l11-rows [data-l11-last]{display:flex;align-items:center;gap:6px;margin-top:12px}
[data-builder] #lg-quote-editor .l11-rows [data-l11-space]{flex:1}
[data-builder] #lg-quote-editor .l11-rows [data-l11-remove]{color:#C0392B}
[data-builder] #lg-quote-editor .l11-rows [data-l11-editor-status]{margin:10px 0 0;color:#A3302A}
[data-builder] #lg-quote-editor .l11-rows [data-l11-foot]{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:6px 8px;padding:8px 12px}
[data-builder] #lg-quote-editor .lg-qpanel[data-fo-hosting=scr-connections] [data-l11-foot]{padding-inline:0}
[data-builder] #lg-quote-editor .l11-rows [data-l11-foot]>[data-l11-add]{margin:0 auto 0 -6px}
[data-builder] #lg-quote-editor .l11-rows [data-l11-foot]>[data-l11-status]{flex:0 1 auto;margin:0;color:var(--a-muted)}
[data-builder] #lg-quote-editor .l11-rows [data-l11-foot]>[data-l11-status].is-bad,
[data-builder] #lg-quote-editor [data-insp-host-status] [data-l11-refused]{color:#C0392B;font:600 11.5px/1.45 var(--a-font)}
[data-builder] #lg-quote-editor [data-insp-entry=theme-templates] [data-theme-screen-status][data-theme-refused]{color:#C0392B;font:600 11.5px/1.45 var(--a-font)}
[data-builder] #lg-quote-editor [data-insp-host-status]:has([data-l11-refused]){margin:0!important;padding:0}
@media(max-width:640px){[data-builder] #lg-quote-editor .l11-rows [data-l11-foot]>[data-l11-status].is-bad{order:3;flex:1 0 100%}}
[data-builder] #lg-quote-editor .l11-rows [data-l11-foot]>[data-l11-status][data-l11-refused]{order:0;flex:0 1 auto;margin:0!important;padding:0}
/* Funnel connections and Event plan fill what the bar and its line leave of the window: the list or the table scrolls, Save stays whole. */
[data-builder] #lg-quote-editor:has(>[data-panel=dyn-connectors].active){display:flex;flex-direction:column;height:100dvh;
  &>*{flex-shrink:0}
  &>.lg-qpanel.active{display:flex;flex-direction:column;flex-shrink:1;min-height:0;
    &>*,& .l11-rows>*,& .event-plan>*{flex-shrink:0}
    &>.l11-rows{display:flex;flex-direction:column;flex-shrink:1;min-height:0}
    /* The connections are a table, and a table can't scroll itself: the card scrolls, between its heads and its foot. Both cover the card's own 10px edge. */
    &[data-fo-hosting=scr-connections]>.l11-rows{display:block;overflow:auto;
      &>[data-l11-list]>thead>tr>th{position:sticky;top:0;&::before{content:"";position:absolute;inset:-10px 0 100%;background:#fff}}
      &>[data-l11-foot]{position:sticky;bottom:-10px;z-index:4;background:#fff}
    }
    &[data-panel=dyn-connectors] :is(button[aria-pressed],button[role=tab],button[role=radio]){border-radius:6px}
    &[data-fo-hosting=scr-event-plan]{
      & :has(.plan-mounted),& .plan-mounted,& .event-plan{display:flex;flex-direction:column;flex-shrink:1;min-height:0}
      & .event-plan button{font-weight:600!important;padding:5px 12px!important}
      & .event-plan>.table-wrapper{flex-shrink:1;border-bottom:1px solid #E1E6EE}
      &>.l11-rows{flex-shrink:0}
    }
  }
}
/* On a phone Save settings keeps its place and its refusal stands under it. */
@media(max-width:640px){
  /* The panel keeps the height it has without a message, so the lower Save stays where it is.
     Only the scrolling table gives way as either Save grows to fit its message. */
  [data-builder] #lg-quote-editor .lg-qpanel.active[data-fo-hosting=scr-event-plan]:has([data-l11-refused]){
    display:flex;flex-direction:column;
    & :has(.plan-mounted),& .plan-mounted,& .event-plan{display:flex;flex-direction:column;min-height:0}
    & .builder-head{flex-shrink:0}
  }
  [data-builder] #lg-quote-editor .lg-insp-host-save:has([data-l11-refused]){display:contents}
  [data-builder] #lg-quote-editor .lg-insp-host-save>p:has([data-l11-refused]){order:1;flex:1 0 100%;text-align:right}
  /* The button extends 5px past its flex line. Leave room for the message's own line box. */
  [data-builder] #lg-quote-editor .lg-qpanel[data-panel="dyn-connectors"][data-fo-hosting=scr-event-plan] [data-insp-host]>.builder-head:has([data-l11-refused]){row-gap:10px}
  [data-builder] #lg-quote-editor [data-fo-hosting=scr-event-plan] [data-insp-host-status]>[data-l11-refused]{display:block;width:fit-content;margin-left:auto}
}
[data-builder] #lg-quote-editor .l11-rows :where([data-l11-list],[data-l11-picker],[data-l11-foot],[data-l11-site]) :is([data-l11-edit],summary):hover{box-shadow:none!important}
[data-builder] #lg-quote-editor .l11-rows [data-l11-picker]{padding-top:4px}
[data-builder] #lg-quote-editor .l11-rows [data-l11-tiles]{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;margin:6px 0 10px}
[data-builder] #lg-quote-editor .l11-rows [data-l11-tiles]>button{min-height:36px;padding:8px;border:1px solid #E4E8EF;border-radius:7px;background:#fff;color:var(--a-ink);font:600 11.5px/16px var(--a-font)}
[data-builder] #lg-quote-editor .l11-rows >[data-l11-site]{margin:0;padding:0}
[data-builder] #lg-quote-editor .l11-rows >[data-l11-site]>a{display:inline-block;margin-top:9px}
[data-builder] #lg-quote-editor .l11-rows .l11-postback{display:flex;justify-content:space-between;gap:8px;max-width:540px;padding:6px 0;border-bottom:1px solid #EEF1F6;color:var(--a-ink)}
[data-builder] #lg-quote-editor .l11-rows .l11-postback>:last-child{font-weight:600}
[data-builder] #lg-quote-editor .l11-rows :where([data-l11-list],[data-l11-picker],[data-l11-foot],[data-l11-site]) table{width:100%;margin:0;border:0;border-collapse:collapse;background:none;font:400 11.5px/1.45 var(--a-font)}
[data-builder] #lg-quote-editor .l11-rows :where([data-l11-list],[data-l11-picker],[data-l11-foot],[data-l11-site]) table caption{padding:0;margin:9px 0 3px;color:var(--a-muted);font:600 10.5px/1.45 var(--a-font);text-align:left}
[data-builder] #lg-quote-editor .l11-rows :where([data-l11-list],[data-l11-picker],[data-l11-foot],[data-l11-site]) table :is(th,td){padding:6px 8px 6px 0;border:0;border-bottom:1px solid #EEF1F6;background:none;color:var(--a-ink);font:400 11.5px/1.45 var(--a-font);letter-spacing:0;text-align:left;text-transform:none;vertical-align:top}
[data-builder] #lg-quote-editor .l11-rows :where([data-l11-list],[data-l11-picker],[data-l11-foot],[data-l11-site]) table thead th{color:var(--a-faint);font:700 9.5px/1.45 var(--a-font);letter-spacing:.05em;text-transform:uppercase}
[data-builder] #lg-quote-editor .l11-rows :where([data-l11-list],[data-l11-picker],[data-l11-foot],[data-l11-site]) table tbody tr:hover{background:none}
[data-builder] #lg-quote-editor .l11-rows [data-l11-unwired]{margin-top:6px}
[data-builder] #lg-quote-editor .l11-rows [data-l11-unwired]>summary{display:flex;align-items:center;gap:6px;list-style:none;color:var(--a-ink);font:400 11.5px/16px var(--a-font)}
[data-builder] #lg-quote-editor .l11-rows [data-l11-unwired]>summary::before{content:"";flex:none;border:4px solid transparent;border-left:5px solid var(--a-faint);border-right:0}
[data-builder] #lg-quote-editor .l11-rows [data-l11-unwired][open]>summary::before{transform:rotate(90deg)}
[data-builder] #lg-quote-editor .l11-rows [data-l11-unwired]>summary::-webkit-details-marker{display:none}
[data-builder] #lg-quote-editor .l11-rows .l11-cut{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--a-muted)}
[data-builder] #lg-quote-editor .l11-rows [data-l11-unwired] ul{margin:4px 0 0;padding:0 0 0 14px;list-style:none;color:var(--a-muted)}
[data-builder] #lg-quote-editor .l11-rows .l11-scroll{overflow-x:auto;margin:-4px;padding:4px}
[data-builder] #lg-quote-editor .l11-rows [data-l11-send-log] .l11-scroll{margin:0;padding:0;max-height:40vh;overflow:auto;max-width:100%}
[data-builder] #lg-quote-editor .l11-rows [data-l11-last]{flex-wrap:wrap}
[data-builder] #lg-quote-editor .l11-rows [data-l11-last] [data-l11-status]{margin:0;font-size:11.5px;color:var(--a-muted)}
[data-builder] #lg-quote-editor .l11-rows [data-l11-last] [data-l11-refused]{color:#C0392B}
[data-builder] #lg-quote-editor .l11-rows [data-l11-sends] button{padding:0;line-height:inherit;border:0;vertical-align:baseline}
[data-builder] #lg-quote-editor .l11-rows [data-l11-state]:not(.is-on){color:#8A93A3}
[data-builder] #lg-quote-editor .l11-rows .l11-calls table{table-layout:fixed}
[data-builder] #lg-quote-editor .l11-rows .l11-calls :is(th,td):first-child{width:130px}
[data-builder] #lg-quote-editor .l11-rows .l11-calls :is(th,td):nth-child(2){width:230px}
[data-builder] #lg-quote-editor .l11-rows .l11-sends{display:block;width:100%;min-height:0;padding:0;border:0;border-radius:3px;background:none;color:var(--a-ink);font:400 11.5px/1.45 var(--a-font);text-align:left;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[data-builder] #lg-quote-editor .l11-rows .l11-sends:hover{box-shadow:none}
[data-builder] #lg-quote-editor .l11-rows .l11-sends[aria-expanded=true]{white-space:normal;overflow-wrap:break-word}
@media(max-width:640px){
 [data-builder] #lg-quote-editor .l11-rows .l11-grid{grid-template-columns:minmax(0,1fr)}
 [data-builder] #lg-quote-editor .l11-rows .l11-header{grid-template-columns:auto minmax(0,1fr);gap:0 8px;padding-bottom:9px;border-bottom:1px solid #EEF1F6}
 [data-builder] #lg-quote-editor .l11-rows .l11-header>:is(.l11-field:first-child,.l11-value){grid-column:1/-1}
 [data-builder] #lg-quote-editor .l11-rows .l11-header>button{grid-area:2/2;justify-self:end}
 [data-builder] #lg-quote-editor .l11-rows .l11-calls thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
 [data-builder] #lg-quote-editor .l11-rows .l11-calls tbody,[data-builder] #lg-quote-editor .l11-rows .l11-calls caption{display:block}
 [data-builder] #lg-quote-editor .l11-rows .l11-calls table{display:block}
 [data-builder] #lg-quote-editor .l11-rows .l11-calls tr{display:grid;grid-template-columns:110px minmax(0,1fr);padding:6px 0;border-bottom:1px solid #EEF1F6}
 [data-builder] #lg-quote-editor .l11-rows .l11-calls tr>:is(th,td){width:auto!important;padding:0;border:0}
 [data-builder] #lg-quote-editor .l11-rows .l11-calls tr>[data-l11-sends]{grid-column:1/-1;color:var(--a-muted)}
}

/* T125 */
[data-builder] #lg-quote-editor [data-panel=templates] .lg-tpl-link{padding:3px 8px;border:0;background:none;color:#2A5D93;font:600 11.5px/1.45 var(--a-font);white-space:nowrap}
[data-builder] #lg-quote-editor .lg-tpl-funnel{display:flex;flex-wrap:nowrap;align-items:center;gap:6px;min-width:0;color:var(--a-muted);font:600 10.5px/1.45 var(--a-font)}
[data-builder] #lg-quote-editor [data-panel=templates] :is(.lg-tpl-funnel,.lg-tpl-bar,.lg-tpl2-dialog-panel) :is(select,.form-input){min-height:0;margin:0;padding:6px 8px;border:1px solid #E1E6EE;border-radius:7px;font:400 11.5px/15px var(--a-font);outline-offset:-2px}
[data-builder] #lg-quote-editor [data-panel=templates] :is(.lg-tpl-funnel,.lg-tpl-bar,.lg-tpl2-dialog-panel) select{padding-right:24px;overflow:hidden;white-space:nowrap}
[data-builder] #lg-quote-editor .lg-tpl-funnel select{width:200px}
[data-builder] #lg-quote-editor .lg-tpl-bar{display:flex;flex-wrap:nowrap;align-items:center;gap:8px;padding:8px 12px;border-bottom:1px solid var(--a-line);background:#fff}
[data-builder] #lg-quote-editor .lg-tpl-bar>[data-tpl-pick]{flex:0 1 230px;min-width:0}
[data-builder] #lg-quote-editor .lg-tpl-bar>select{flex:0 1 220px;min-width:0}
[data-builder] #lg-quote-editor .lg-tpl-bar .studio-preview-device{flex:none;border-radius:7px}
[data-builder] #lg-quote-editor .lg-tpl-bar .studio-preview-device button{padding:6px 10px;font:600 10.5px/15px var(--a-font)}
[data-builder] #lg-quote-editor [data-panel=templates] :is(.lg-tpl-bar,.lg-tpl-undo,.lg-tpl-acts) .btn{flex:none;min-height:0;padding:5px 12px;border-radius:7px;font:600 11.5px/17px var(--a-font);white-space:nowrap}
[data-builder] #lg-quote-editor .lg-tpl-bar .lg-pick-menu{width:min(360px,calc(100vw - 16px))!important}
[data-builder] #lg-quote-editor .lg-tpl-bar .lg-pick-act{color:var(--a-navy);font-weight:600}
[data-builder] #lg-quote-editor .lg-tpl-bar .lg-tpl-thumb{flex:none;box-sizing:border-box;width:28px;height:20px;min-height:0;padding:2px;gap:1px;border-radius:3px}
[data-builder] #lg-quote-editor .lg-tpl-bar .lg-tpl-band{height:2px;border-radius:1px}
[data-builder] #lg-quote-editor .lg-tpl-bar .lg-tpl-slot{height:7px}
[data-builder] #lg-quote-editor .lg-pick-box .lg-tpl-thumb{margin:-3px 0}
[data-builder] #lg-quote-editor .lg-tpl-row{display:flex;align-items:center;height:32px;border-radius:6px}
[data-builder] #lg-quote-editor .lg-tpl-row:hover{background:var(--a-tint)}
[data-builder] #lg-quote-editor .lg-tpl-row>button{flex:1 1 auto;min-width:0;height:100%;justify-content:flex-start;gap:7px;padding:3px 5px;border:0;background:none;color:var(--a-ink);font:400 11.5px/1.45 var(--a-font);box-shadow:none;outline-offset:-2px}
[data-builder] #lg-quote-editor .lg-tpl-row [data-tpl-name]{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[data-builder] #lg-quote-editor .lg-tpl-row :is([data-tpl-used],[data-tpl-default]){flex:none;color:var(--a-muted);font-size:10.5px;white-space:nowrap}
[data-builder] #lg-quote-editor .lg-tpl-row [data-tpl-default]{margin-left:auto;font-weight:600}
[data-builder] #lg-quote-editor .lg-tpl-row.is-picked{background:var(--a-navy)}
[data-builder] #lg-quote-editor .lg-tpl-row.is-picked :is(button,summary,[data-tpl-used],[data-tpl-default]):not(.builder-pop *){color:#fff}
[data-builder] #lg-quote-editor .lg-tpl-row summary{padding:4px 8px;border:0;background:none;box-shadow:none;outline-offset:-3px}
[data-builder] #lg-quote-editor .lg-tpl-row .builder-pop{position:fixed;inset:auto;width:150px;gap:0;padding:5px;border-color:#D6DDE8;border-radius:8px}
[data-builder] #lg-quote-editor .lg-tpl-row .builder-pop>button{padding:4px 7px;border-radius:6px;background:#fff;color:var(--a-ink);font:600 11.5px/17px var(--a-font);outline-offset:-2px}
[data-builder] #lg-quote-editor .lg-tpl-row .builder-pop>button:hover{background:var(--a-tint);box-shadow:none}
[data-builder] #lg-quote-editor .lg-tpl-form{padding:4px 7px 7px}
[data-builder] #lg-quote-editor [data-panel=templates] :is(.lg-tpl-form,.lg-tpl2-dialog-panel) .form-label{display:block;margin:9px 0 3px;color:var(--a-muted);font:600 10.5px/1.45 var(--a-font);letter-spacing:normal;text-transform:none}
[data-builder] #lg-quote-editor [data-panel=templates] :is(.lg-tpl-form input,.lg-tpl2-dialog-panel select){width:100%}
[data-builder] #lg-quote-editor .lg-tpl-acts{display:flex;gap:6px;margin-top:10px}
[data-builder] #lg-quote-editor .lg-tpl-says{margin:0;padding-bottom:0;background:#fff;color:#C0392B;font:600 11.5px/1.45 var(--a-font);overflow-wrap:anywhere}
[data-builder] #lg-quote-editor #lg-tpl-delete-guard{padding:6px 7px}
[data-builder] #lg-quote-editor #lg-tpl-name-error:not(.lg-hidden)+.lg-tpl-acts{margin-top:8px}
[data-builder] #lg-quote-editor #lg-tpl-bar-error{padding:6px 12px;border-bottom:1px solid var(--a-line)}
[data-builder] #lg-quote-editor .lg-tpl-says summary{padding:4px 0 0;color:var(--a-navy);font:600 11.5px/1.45 var(--a-font)}
[data-builder] #lg-quote-editor .lg-tpl-says details>div{overflow:hidden;color:var(--a-ink);font-weight:400;text-overflow:ellipsis;white-space:nowrap}
[data-builder] #lg-quote-editor .lg-tpl-undo{display:flex;align-items:center;gap:8px;padding:6px 12px;border-bottom:1px solid var(--a-line);background:#fff;font:400 11.5px/1.45 var(--a-font)}
[data-builder] #lg-quote-editor .lg-tpl-undo:empty{display:none}
[data-builder] #lg-quote-editor .lg-tpl2-shell{grid-template-columns:230px minmax(0,1fr) 270px;min-height:0}
[data-builder] #lg-quote-editor .lg-tpl2-shell>*{max-height:none;border:0}
[data-builder] #lg-quote-editor .lg-tpl2-left{padding:10px 8px;border-right:1px solid var(--a-line)}
[data-builder] #lg-quote-editor .lg-tpl2-right{padding:4px 12px 10px;border-left:1px solid var(--a-line);scrollbar-width:thin}
[data-builder] #lg-quote-editor .lg-tpl2-shell .lg-tplbox-grid{display:block}
[data-builder] #lg-quote-editor .lg-tpl2-shell .lg-tplbox-card{display:flex;flex-direction:row;justify-content:flex-start;gap:8px;width:100%;height:32px;min-height:0;margin:0;padding:3px 8px;border:0;border-radius:6px;background:none;color:var(--a-ink);font:400 11.5px/1.45 var(--a-font);box-shadow:none;outline-offset:-2px}
[data-builder] #lg-quote-editor .lg-tpl2-shell .lg-tplbox-card:hover{background:var(--a-tint)}
[data-builder] #lg-quote-editor .lg-tpl2-shell .lg-tplbox-card.selected{background:var(--a-navy);color:#fff}
[data-builder] #lg-quote-editor .lg-tpl-icon{flex:none;width:16px;color:var(--a-muted);text-align:center}
[data-builder] #lg-quote-editor .selected>.lg-tpl-icon{color:#CFE0F2}
[data-builder] #lg-quote-editor .lg-tpl2-shell :is(.lg-tplbox-editor,.lg-inspector-panel){margin:0;padding:0;border:0;border-radius:0;background:none;box-shadow:none}
[data-builder] #lg-quote-editor .lg-tpl2-shell .lg-inspector-panel>h3{margin:6px 0;font:700 12.5px/1.45 var(--a-font)}
[data-builder] #lg-quote-editor .lg-tpl2-right .form-label:not(:has(>[type=checkbox]),dialog *){color:var(--a-muted);font:600 10.5px/1.45 var(--a-font);letter-spacing:normal;text-transform:none}
[data-builder] #lg-quote-editor .lg-tpl2-right .form-label:has(>[type=checkbox]):not(dialog *){color:var(--a-ink);font:400 11.5px/1.45 var(--a-font);letter-spacing:normal;text-transform:none}
[data-builder] #lg-quote-editor .lg-tpl2-right :is(select,textarea,input:not([type=checkbox],[type=radio],[type=color],[type=range],[type=hidden])):not(dialog *){min-height:0;padding-top:6px;padding-bottom:6px;padding-left:8px;border-radius:7px;font:400 11.5px/1.45 var(--a-font)}
[data-builder] #lg-quote-editor .lg-tpl2-right :is(select,textarea,input:not([type=checkbox],[type=radio],[type=color],[type=range],[type=hidden])):not(dialog *):focus{outline-offset:-2px}
[data-builder] #lg-quote-editor .lg-tpl2-right .btn:not(dialog *){min-height:0;padding:5px 12px;border-radius:7px;font:600 11.5px/1.45 var(--a-font)}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-tpl2-eyebrow{font-weight:700}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-tpl2-switch-input:not(:checked)+.lg-tpl2-switch-track{background:#cfd6e1}
[data-builder] #lg-quote-editor .lg-tpl2-right #lg-tpl-progress-hidden-radio{display:none}
[data-builder] #lg-quote-editor .lg-tpl2-center{padding:12px 10px}
[data-builder] #lg-quote-editor .lg-tpl2-canvas-surface{flex:none;width:100%;margin:0;overflow:hidden}
[data-builder] #lg-quote-editor .lg-tpl2-canvas-iframe{border-radius:9px}
[data-builder] #lg-quote-editor .lg-tpl2-canvas-iframe[data-builder-viewport=mobile]{height:max(470px,calc(100dvh - 224px));border:9px solid #141B2B;border-radius:34px}
[data-builder] #lg-quote-editor #lg-tpl-canvas-status{margin:6px 0 0;font:400 11.5px/1.45 var(--a-font)}
[data-builder] #lg-quote-editor #lg-tpl-canvas-status:empty{display:none}
[data-builder] #lg-quote-editor .lg-tpl2-dialog-panel{max-width:440px;padding:16px;border-radius:9px;font:400 11.5px/1.45 var(--a-font)}
[data-builder] #lg-quote-editor .lg-tpl2-dialog-panel h3{margin:0 0 10px;font:700 13px/1.45 var(--a-font)}
[data-builder] #lg-quote-editor .lg-tpl2-dialog-panel p:not(.lg-tpl-says){margin:9px 0 0}
[data-builder] #lg-quote-editor .lg-tpl2-dialog-panel .lg-tpl-says{padding:9px 0 0}
[data-builder] #lg-quote-editor .lg-tpl2-dialog-panel ul{margin:0;padding:0;list-style:none}
[data-builder] #lg-quote-editor .lg-tpl2-dialog-panel :is(li,.lg-tpl-line){overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[data-builder] #lg-quote-editor .lg-tpl2-dialog-panel .lg-tpl-hint{color:var(--a-faint);font-size:10.5px}
[data-builder] #lg-quote-editor .lg-tpl2-dialog-panel .lg-tpl2-seg{border-radius:7px}
[data-builder] #lg-quote-editor .lg-tpl2-dialog-panel .lg-tpl2-seg-item{margin:0;padding:6px 7px;font:600 10.5px/15px var(--a-font)}
[data-builder] #lg-quote-editor .lg-tpl2-dialog-panel .lg-tpl2-seg-item.active{color:#fff}
[data-builder] #lg-quote-editor #lg-tpl-apply-choices{margin-top:8px}
[data-builder] #lg-quote-editor .lg-tpl2-apply-card{display:flex;align-items:center;justify-content:flex-start;gap:7px;width:100%;height:32px;min-height:0;padding:3px 5px;border:0;border-radius:6px;background:none;color:var(--a-ink);outline-offset:-2px}
[data-builder] #lg-quote-editor .lg-tpl2-apply-card:hover{background:var(--a-tint);box-shadow:none}
[data-builder] #lg-quote-editor .lg-tpl2-apply-card .lg-tpl-thumb{flex:none;box-sizing:border-box;width:28px;height:20px;min-height:0;padding:2px;gap:1px;border-radius:3px}
[data-builder] #lg-quote-editor .lg-tpl2-apply-card .lg-tpl-band{height:2px}
[data-builder] #lg-quote-editor .lg-tpl2-apply-card .lg-tpl-slot{height:7px}
[data-builder] #lg-quote-editor .lg-tpl2-apply-card .lg-tpl2-apply-name{flex:0 1 auto;min-width:0;margin:0;overflow:hidden;font:400 11.5px/1.45 var(--a-font);text-overflow:ellipsis;white-space:nowrap}
[data-builder] #lg-quote-editor .lg-tpl2-apply-card .lg-tpl2-apply-summary{flex:0 100 auto;min-width:0;overflow:hidden;font-size:10.5px;text-overflow:ellipsis;white-space:nowrap}
@media(min-width:900px){
 [data-builder] #lg-quote-editor:has(>[data-panel=templates].active:not([data-template-mode=settings])){display:flex;flex-direction:column;height:100dvh}
 [data-builder] #lg-quote-editor:has(>[data-panel=templates].active:not([data-template-mode=settings]))>*{flex:none}
 [data-builder] #lg-quote-editor>[data-panel=templates].active:not([data-template-mode=settings]){flex:1 0 480px;min-height:0;display:flex;flex-direction:column}
 [data-builder] #lg-quote-editor>[data-panel=templates].active:not([data-template-mode=settings])>[data-template-layout]{flex:1 1 0;min-height:0;display:flex;flex-direction:column}
 [data-builder] #lg-quote-editor [data-template-layout]>.lg-tpl2-shell{flex:1 1 0}
 [data-builder] #lg-quote-editor [data-template-layout]>.lg-tpl2-shell>*{min-height:0;overflow:auto}
}
@media(max-width:899px){
 [data-builder] #lg-quote-editor .lg-tpl-bar{flex-wrap:wrap}
 [data-builder] #lg-quote-editor .lg-tpl-bar>[data-tpl-pick]{flex:1 1 150px}
 [data-builder] #lg-quote-editor .lg-tpl-bar>.builder-spacer{display:none}
 [data-builder] #lg-quote-editor .lg-tpl-bar>:is(.studio-preview-device,select){order:1}
 [data-builder] #lg-quote-editor .lg-tpl-bar>select{flex:1 1 120px}
 [data-builder] #lg-quote-editor .lg-tpl2-shell{grid-template-columns:minmax(0,1fr)}
 [data-builder] #lg-quote-editor .lg-tpl2-shell>.lg-tpl2-center{order:0}
 [data-builder] #lg-quote-editor .lg-tpl2-shell>.lg-tpl2-left{border:0;border-bottom:1px solid var(--a-line)}
 [data-builder] #lg-quote-editor .lg-tpl2-shell>.lg-tpl2-right{border:0;border-top:1px solid var(--a-line)}
 [data-builder] #lg-quote-editor .lg-tpl-funnel select{width:120px}
}

/* T128 */
[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-list{padding:0}
[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-card{position:relative;margin:0 0 6px;padding:0;border:0;border-radius:9px;background:#fff;opacity:1}
[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-head{display:block;width:100%;min-height:0;margin:0;padding:8px 10px;border:1px solid #E4E8EF;border-radius:9px;background:none;white-space:normal;box-shadow:none;color:var(--a-ink);font:400 11.5px/1.45 var(--a-font);text-align:left;cursor:pointer}
[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-head:hover{background:#F7F9FC}
[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-top{display:flex;align-items:center;gap:6px;min-width:0}
[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-top>b{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:700 12px/1.45 var(--a-font)}
[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-status{display:inline-flex;align-items:center;gap:4px;padding:0;background:none;color:var(--a-faint);font:600 11.5px/1.45 var(--a-font)}
[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-status.active{color:#1F8A5B}
[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-dot{width:8px;height:8px;border-radius:50%;background:currentColor}
[data-builder] #lg-qr-rail[data-qr-screens] :is(.lg-qr-line,.lg-qr-warn,.lg-qr-card-err){display:block;margin:3px 0 0;padding:0;font:400 10.5px/1.45 var(--a-font);color:var(--a-muted);overflow-wrap:anywhere}
[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-warn{color:#8A5A00;font-size:11.5px}
[data-builder] #lg-qr-rail[data-qr-screens] :is(.lg-qr-card-err,.lg-qr-error){color:#C0392B}
[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-error{margin:4px 0 0;padding:0;border:0;background:none;font:400 11.5px/1.45 var(--a-font)}
[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-card .builder-pop{position:static;margin-top:4px;width:auto;max-height:none;gap:0;padding:4px;border:1px solid #D6DDE8;border-radius:8px}
[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-card .builder-pop[hidden]{display:none}
[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-card .builder-pop .lg-qr-act{display:flex;align-items:center;justify-content:space-between;width:100%;min-height:0;margin:0;border:0;background:none;text-align:left;cursor:pointer}
[data-builder] #lg-qr-rail[data-qr-screens] input[type=checkbox]{order:1;flex:none;width:26px;height:15px;min-height:0;margin:0 0 0 auto;padding:2px;border:0;border-radius:999px;background:#CFD6E1}
[data-builder] #lg-qr-rail[data-qr-screens] input[type=checkbox]:checked{background:var(--a-navy)}
[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-newbtn{margin:0;padding:3px 5px;border:0;border-radius:6px;background:none;color:var(--a-navy);font:600 11.5px/1.45 var(--a-font);cursor:pointer}
[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-list>.lg-qr-error{margin:0 0 6px}
[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-overlay{position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;padding:32px 10px;background:${DIALOG_SHADE}}
/* Screens slot dialogs share the New rule dimensions. Keep the actions in view. */
${slotWindow}{padding:10px}
${slotWindow} .lg-board-guard-panel{display:flex;flex-direction:column;width:560px;max-height:100%;border-radius:9px;font:400 11.5px/1.45 var(--a-font)}
${slotWindow} .lg-board-guard-head{padding:8px 12px;border-color:var(--a-line)}
${slotWindow} .lg-board-guard-head h3{margin:0;font:700 13px/1.45 var(--a-font)}
${slotWindow} .lg-fsettings-body{min-height:0;max-height:none;padding:10px 12px;font:inherit}
${slotWindow} .lg-board-guard-foot{align-items:center;flex-wrap:wrap;gap:6px;padding:8px 12px;border-color:var(--a-line);background:white}
${slotWindow} [role=alert]{--refusal-gap:0px;flex:1 1 200px}
${slotWindow} .btn{white-space:nowrap;padding:5px 12px;border-radius:7px;border-color:var(--a-line);font:600 11.5px/1.45 var(--a-font)}
${slotWindow} .btn-primary{border-color:var(--a-navy)}
${slotWindow} :is(select,input){width:100%;min-width:0;height:30px;min-height:0;margin:0;padding:6px 8px;border:1px solid #E1E6EE;border-radius:7px;background-color:white;font:400 11.5px/16px var(--a-font)}
${slotWindow} select{padding-right:22px;text-overflow:ellipsis}
${slotWindow} :is(.lg-ab-head,.lg-ab-arm){display:grid;grid-template-columns:minmax(0,1fr) 80px 72px;align-items:center;gap:4px}
${slotWindow} .lg-ab-head{margin-bottom:3px;color:var(--a-muted);font:600 10.5px/1.45 var(--a-font)}
${slotWindow} .lg-ab-arms{display:grid;gap:8px;margin-bottom:8px}
${slotWindow} .lg-alloc-pct{display:flex;align-items:center;gap:4px;margin:0;font:inherit}
${slotWindow} input[data-ab-arm-pct]{width:62px;border-radius:5px;font-weight:700;text-align:center;appearance:textfield}
${slotWindow} input[data-ab-arm-pct]::-webkit-inner-spin-button{appearance:none}
${slotWindow} :is([data-ab-arm-remove],[data-ruled-case-remove]){color:#C0392B}
${slotWindow} .lg-ab-total{margin:8px 0 0;font:inherit}
${slotWindow}[data-shared-ruled-dialog] .lg-fsettings-body>.form-help:first-child{margin:0 0 6px;color:var(--a-faint);font:400 10.5px/1.45 var(--a-font)}
${slotWindow} .lg-ruled-cases{display:grid;gap:8px;margin-bottom:8px}
${slotWindow} .lg-ruled-case{display:grid;grid-template-columns:1fr 1fr 1fr auto;gap:6px 4px;padding:6px 8px;border-radius:7px;background:#F7F9FC}
${slotWindow} .lg-ruled-case :is(select,input){border-radius:5px}
${slotWindow} .lg-ruled-show{grid-column:1/-1;display:flex;align-items:center;gap:4px;min-width:0}
${slotWindow} [data-ruled-add-case]+.form-group{margin:9px 0 0}
${slotWindow} :is(.lg-ruled-show,[for=lg-ruled-default-select]){margin:0;color:var(--a-muted);font:600 10.5px/1.45 var(--a-font);text-transform:none;letter-spacing:normal}
${slotWindow} [for=lg-ruled-default-select]{display:block;margin-bottom:3px}
@media(max-width:900px){
  ${slotWindow} [role=alert]{order:1;flex-basis:100%}
  ${slotWindow} .lg-ruled-case{grid-template-columns:1fr .5fr auto}
  ${slotWindow} :is([data-ruled-op],[data-ruled-value]){grid-column:span 2}
}
[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-modal{display:flex;flex-direction:column;width:560px;max-width:100%;max-height:100%;overflow:hidden;border-radius:9px;background:#fff;box-shadow:0 24px 64px rgba(20,28,46,.34);color:var(--a-ink);font:400 11.5px/1.45 var(--a-font)}
[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-modal-head{display:flex;align-items:center;justify-content:space-between;padding:8px 12px;border-bottom:1px solid #E4E8EF}
[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-modal-head h3{margin:0;font:700 13px/1.45 var(--a-font)}
[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-x{margin:0;padding:2px 7px;border:0;border-radius:6px;background:none;color:var(--a-muted);font:600 16px/1.2 var(--a-font);cursor:pointer}
[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-modal-body{flex:1 1 auto;min-height:0;overflow:auto;padding:4px 12px 12px}
[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-modal-foot{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:6px;padding:8px 12px;border-top:1px solid #E4E8EF}
[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-modal-foot .lg-qr-error{flex:0 0 100%;--refusal-gap:0px}
[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-modal-foot .btn{padding:5px 12px;border:1px solid #E4E8EF;border-radius:7px;font:600 11.5px/1.45 var(--a-font)}
[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-modal-foot .btn-primary{border-color:var(--a-navy)}
[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-modal :is(select,input:not([type=checkbox],[type=hidden])){width:100%;min-width:0;height:30px;min-height:0;margin:0;padding:6px 8px;border:1px solid #E1E6EE;border-radius:7px;font:400 11.5px/16px var(--a-font)}
[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-modal select{padding-right:22px}
[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-modal [aria-invalid=true]{border-color:#C0392B}
[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-names{display:grid;grid-template-columns:minmax(0,1fr) 68px;gap:0 8px}
[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-names label{display:block;margin:9px 0 3px;color:var(--a-muted);font:600 10.5px/1.45 var(--a-font)}
[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-hint{display:block;margin-top:3px;color:var(--a-faint);font:400 10.5px/1.45 var(--a-font)}
[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-part{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:12px 0 6px}
[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-part>.lg-qr-seg{flex:1 1 auto;width:auto;min-width:0}
[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-part>b{flex:none;white-space:nowrap;font:600 11.5px/1.45 var(--a-font)}
[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-seg{display:inline-flex;border:1px solid #E4E8EF;border-radius:7px;background:#fff}
[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-segitem{margin:0;padding:5px 10px;border:0;border-radius:6px;background:none;color:var(--a-muted);font:600 10.5px/16px var(--a-font);cursor:pointer}
[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-segitem.active{background:var(--a-navy);color:#fff}
[data-builder] #lg-qr-rail[data-qr-screens] :is(.lg-rb-sentence,.lg-rb-empty,.lg-rb-advanced){display:none}
[data-builder] ${conditionRows} .lg-rb-warning{margin:0;padding:6px 8px;border:0;border-radius:7px;background:#F7F9FC;color:var(--a-muted)}
[data-builder] ${conditionRows} .lg-rb-cluster{position:static;margin:0;padding:6px 8px;border:0;border-radius:7px;background:#F7F9FC}
[data-builder] ${conditionRows} :is(.lg-rb-andsep,.lg-rb-orsep){margin:4px 8px;color:var(--a-faint);font:700 9.5px/1.45 var(--a-font);opacity:1}
[data-builder] ${conditionRows} .lg-rb-orsep{margin:4px 0}
[data-builder] ${conditionRows} .lg-rb-row{position:relative;display:flex;flex-wrap:wrap;align-items:flex-start;gap:6px;margin:0}
[data-builder] ${conditionRows} .lg-rb-row :is(select,input){min-width:0;border-radius:5px;background-color:#fff}
[data-builder] ${conditionRows} .lg-rb-row>:is(.lg-rb-field,.lg-rb-field-custom){flex:1 1 110px;width:0}
[data-builder] ${conditionRows} .lg-rb-row>.lg-rb-op{flex:0 0 104px;width:104px}
[data-builder] ${conditionRows} .lg-rb-row>.lg-rb-val{display:flex;flex:1 1 150px;flex-wrap:wrap;gap:6px;min-width:0}
[data-builder] ${conditionRows} .lg-rb-row>.lg-rb-val:empty{display:none}
[data-builder] ${conditionRows} .lg-rb-val>:is(select,input){flex:1 1 70px;width:0}
[data-builder] ${conditionRows} .lg-rb-chips:empty{display:none}
[data-builder] ${conditionRows} .lg-rb-chip{border:0;border-radius:6px;padding:2px 4px 2px 7px;background:var(--a-tint);font-size:11.5px}
[data-builder] ${conditionRows} .lg-rb-chip button{min-height:0;padding:0 4px;border:0;background:none}
[data-builder] ${conditionRows} .lg-rb-row>.btn-danger{flex:none;height:30px;padding:0 4px;border:0;background:none;color:#C0392B;font:600 11.5px/1.45 var(--a-font)}
[data-builder] ${conditionRows} .lg-rb-row>:is(.form-help,.form-error,.lg-qr-error){flex:0 0 100%;margin:0;font:400 10.5px/1.45 var(--a-font)}
[data-builder] ${conditionRows} .lg-rb-val .btn{padding:5px 12px;border-radius:7px;font:600 11.5px/18px var(--a-font)}
[data-builder] ${conditionRows} :is(.lg-rb-clusteractions,.lg-rb-cardactions){margin:4px 0 0}
[data-builder] ${conditionRows} :is(.lg-rb-clusteractions,.lg-rb-cardactions) .btn{margin-left:-5px;padding:3px 5px;border:0;border-radius:6px;background:none;color:var(--a-navy);font:600 11.5px/1.45 var(--a-font)}
[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-arow{padding:0 0 6px;border:0;border-bottom:1px solid #EEF1F6}
[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-swrow{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0;padding:6px 0 0;border:0;color:var(--a-ink);font:400 11.5px/1.45 var(--a-font);cursor:pointer}
[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-abox{margin-top:6px}
[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-abox>.lg-qr-seg{margin-bottom:6px}
[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-more>summary{display:flex;align-items:center;justify-content:flex-start;gap:6px;margin:0;padding:8px 0;border:0;background:none;box-shadow:none;list-style:none;color:var(--a-ink);font:600 11.5px/1.45 var(--a-font);cursor:pointer}
[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-more>summary::-webkit-details-marker{display:none}
[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-more>summary::before{content:"";flex:none;border:4px solid transparent;border-left:5px solid var(--a-faint);border-right:0}
[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-more[open]>summary::before{transform:rotate(90deg)}
[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-sentence{margin:10px 0 0;padding:0;background:none;color:var(--a-muted);font:400 11.5px/1.45 var(--a-font);overflow-wrap:anywhere}
@media(max-width:640px){[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-overlay{padding:10px}[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-modal-foot .lg-qr-error{flex-basis:100%}}
/* T229: the one question window (studio/messages.ts confirmStep) on every newer page. Red where it deletes or removes. */
body:has([data-builder])>dialog.studio-confirm:not([data-part-card-confirm]){
  box-sizing:border-box;margin:auto;width:min(360px,calc(100vw - 32px));max-width:none;padding:16px;border:1px solid #E4E8EF;border-radius:9px;
  background:#fff;color:#1A1F36;color-scheme:light;font:400 11.5px/1.45 "Inter",ui-sans-serif,system-ui,sans-serif;overflow-wrap:anywhere;
  &::backdrop{background:${DIALOG_SHADE}}
  &>b{display:block;font-size:13px;font-weight:700}
  &>p{margin:4px 0 0;font:inherit;color:inherit}
  &>.studio-confirm-items{max-height:45dvh;overflow:auto;white-space:pre-line}
  &>p:empty{display:none}
  /* A warning of its own stands on one line where the screen has the room. */
  &:has([data-insp-save-findings]:not([hidden])){width:fit-content;min-width:min(360px,calc(100vw - 32px));max-width:min(600px,calc(100vw - 32px))}
  &[data-warns]>p{color:#8A5A00}
  &>div{margin:4px 0 0}
  & [data-insp-live-text]{padding:0;border:0;background:none;color:#2A5D93;font:inherit;font-weight:600;cursor:pointer}
  & [data-insp-live-text]:hover{text-decoration:underline}
  & [data-insp-save-findings]>div{margin:8px 0 0;color:#8A5A00;white-space:normal;overflow-wrap:anywhere}
  &>button.studio-message-button{display:inline-block;min-height:0;margin:12px 6px 0 0;padding:5px 12px;border:1px solid #E4E8EF;border-radius:7px;
    background:#fff;color:#1B3A5C;font:inherit;font-weight:600;cursor:pointer}
  &>button.studio-message-button.is-main{margin-right:0;background:#1B3A5C;color:#fff}
  &:is([aria-label^="Delete "],[aria-label^="Remove "])>button.studio-message-button.is-main{background:#fff;color:#C0392B}
  &>button.studio-message-button:focus{outline:2px solid #1B3A5C;outline-offset:1px}
}
/* T234: Launch, one row per site */
[data-builder] #lg-quote-editor #lg-activation-list{
  max-width:660px;
  & .lg-site-row{margin:0;padding:0;border:0;border-bottom:1px solid #EEF1F6;border-radius:0;background:none}
  & .lg-site-row>summary{display:flex;align-items:center;gap:7px;box-sizing:border-box;height:32px;margin:0;padding:3px 5px;border-radius:6px;color:var(--a-ink);font:400 11.5px/1.45 var(--a-font);list-style:none;cursor:pointer}
  & .lg-site-row>summary::-webkit-details-marker{display:none}
  & .lg-site-row>summary::before{content:none}
  & .lg-site-row>summary:hover{background:var(--a-tint);box-shadow:none}
  & .lg-site-row>summary::after{content:"▸";margin-left:auto;color:#6B7688;font-size:10px}
  & .lg-site-row[open]>summary::after{content:"▾"}
  & [data-site-name]{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}
  & .lg-site-row[open]>summary{height:auto;min-height:32px}
  & .lg-site-row[open] [data-site-name]{overflow:visible;overflow-wrap:anywhere;white-space:normal}
  & [data-site-state]{flex:none;color:#8A93A3;font-weight:600}
  & [data-site-state=on]{color:#1F8A5B}
  & [data-site-saved]{flex:none;color:var(--a-muted)}
  & .lg-site-body{padding:0 5px 12px}
  & .lg-site-switch{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:30px;margin:0 0 9px;padding:5px 0;border-bottom:1px solid #EEF1F6;color:var(--a-ink);font:400 11.5px/1.45 var(--a-font);cursor:pointer}
  & .lg-site-switch>input{margin:0}
  & .lg-site-field{display:flex;flex-direction:column;align-items:stretch;gap:3px;margin:0 0 9px;color:var(--a-muted);font:600 10.5px/1.45 var(--a-font)}
  & .lg-site-field>[data-address-off]{align-self:flex-start;color:var(--a-ink);font:400 11.5px/1.45 var(--a-font);overflow-wrap:anywhere}
  & .lg-site-field>input{width:100%;margin:0}
  & .lg-site-field>input::placeholder{color:#8A93A3;opacity:1}
  & a{align-self:flex-start;color:#2A5D93;font:600 11.5px/1.45 var(--a-font);overflow-wrap:anywhere}
  & dl{display:block;margin:0 0 6px;padding:0;font:400 11.5px/1.45 var(--a-font)}
  & dl>div{display:flex;gap:8px;padding:3px 0}
  & dt{flex:0 0 92px;margin:0;color:var(--a-muted);font-weight:400}
  & dd{min-width:0;margin:0;color:var(--a-ink);overflow-wrap:anywhere}
  & [data-branding-status]{margin:0 0 6px;color:var(--a-muted);font:400 11.5px/1.45 var(--a-font)}
  & .lg-site-acts{display:flex;align-items:center;gap:6px;margin-top:12px}
  & .lg-site-acts>button{flex:none}
  @media(min-width:641px){& .lg-site-acts{--refusal-gap:0px}}
  & [data-site-line]{min-width:0;margin:0 0 0 4px;color:#C0392B;font:600 11.5px/1.45 var(--a-font)}
  @media(max-width:640px){& .lg-site-acts{flex-wrap:wrap}& [data-site-line]{flex:0 0 100%;margin:0}}
}
/* T272: Launch, Check and Funnel status in one row each, the findings between them. The inspector empties the cards. */
[data-builder] [data-panel=activation]:has(#lg-publish-check)>.card{display:none}
[data-builder] #lg-quote-editor .lg-insp-control:not([hidden]):has(#lg-publish-check,#lg-publish-status){
  display:flex;flex-wrap:wrap;align-items:center;gap:0 8px;box-sizing:border-box;max-width:660px;min-height:32px;margin:0;padding:0;border-bottom:1px solid #EEF1F6;
  & [data-insp-widget-slot],& #lg-publish-check{display:contents}
  & .form-label{flex:none;margin:0;line-height:31px}
  & output{color:var(--a-ink);font:400 11.5px/31px var(--a-font);white-space:nowrap}
  & #lg-publish-check:has(>[data-preflight-state=blocked])>output{color:#C0392B}
  & #lg-publish-check:has(>[data-preflight-state=pass] [data-level=warning])>output{color:#8A5A00}
  & [data-check-toggle]{flex:none;min-height:0;margin:0 0 0 auto;padding:0;border:0;background:none;color:#2A5D93;font:600 11.5px/31px var(--a-font);white-space:nowrap;cursor:pointer}
  & [data-check-toggle]:hover{text-decoration:underline;box-shadow:none}
  & #lg-publish-status{flex:none;width:auto;margin:0 0 0 auto}
  & [data-status-line]{flex:0 0 100%;margin:0;color:#C0392B;font:600 11.5px/1.45 var(--a-font)}
  & #lg-publish-status>button{flex:none;width:auto;min-height:0;margin:0;padding:4px 12px}
}
[data-builder] #lg-quote-editor #lg-preflight-panel[data-check-list]{
  flex:0 0 100%;min-width:0;max-width:660px;
  &[hidden]{display:none}
  & [data-check-rows]{overflow:visible;overscroll-behavior:auto}
  & li:not([data-check-fold]),& summary{padding:3px 5px}
  & .lg-preflight-block{flex-wrap:nowrap;border:0;border-top:1px solid #EEF1F6;border-radius:0;background:none;color:inherit;font:inherit}
  & [data-level=block] [data-check-icon]{background:#fff;color:#C0392B}
  & summary>[data-check-said]{flex:0 1 auto;margin:0;color:inherit;white-space:nowrap}
  & summary::before{order:1;width:auto;margin-left:auto}
  & [data-level=warning] [data-check-said]{color:#8A5A00}
  & [data-check-wrap] [data-check-said]{white-space:normal;overflow-wrap:anywhere;overflow:visible}
  & button[data-lander-info]{padding:0;border:0;background:none;color:#2A5D93;cursor:pointer;font:16px/17px var(--a-font)}
  & button[data-lander-info]::before{content:"ⓘ"}
  & .lg-problem-msg[popover]{max-width:min(38em,90vw);padding:12px;border:1px solid #EEF1F6;border-radius:8px;font:400 13px/1.5 var(--a-font)}
  & [data-check-unavailable]{color:#C0392B;font-weight:600}
  & button[data-check-fix]{display:block;padding:0;border-radius:0;font:600 11.5px/17px var(--a-font)}
}
/* T280: Launch, Live funnel: the question before publishing, or the one line that says how to get it. */
[data-builder] #lg-quote-editor #lg-publish-confirm{
  box-sizing:border-box;max-width:660px;padding:12px;border-color:#E1E6EE;color:var(--a-ink);
  & h3{margin:0;color:inherit;font:700 13px/1.45 var(--a-font);overflow-wrap:break-word}
  & ul{margin:4px 0 12px;padding:0;list-style:none}
  & li{margin:0;padding:2px 0;font:400 11.5px/17px var(--a-font);overflow-wrap:anywhere}
  & [data-publish-answers]{display:flex;justify-content:flex-end;gap:6px}
  & [data-publish-answers]>button{flex:none;width:auto;min-height:0;margin:0;padding:5px 12px;border:1px solid #E4E8EF;border-radius:7px;font:600 11.5px/1.45 var(--a-font);white-space:nowrap}
  & [data-publish-cancel]{background:#fff;color:var(--a-navy)}
  & button[data-publish-anyway]{border-color:var(--a-navy);background:var(--a-navy);color:#fff}
}
[data-builder] #lg-quote-editor [data-publish-empty]{margin:0;color:var(--a-muted);font:400 11.5px/17px var(--a-font)}
[data-builder] #lg-quote-editor :has(>#lg-publish-confirm:not([hidden]))>[data-publish-empty]{display:none}
/* T127 */
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-inspector-panel>h3{display:flex;align-items:center;gap:7px;margin:6px 0 9px;font:700 12.5px/1.45 var(--a-font)}
[data-builder] #lg-quote-editor .lg-tpl2-right h3>.lg-tpl-icon{display:grid;place-items:center;width:22px;height:22px;border-radius:6px;background:var(--a-tint);color:var(--a-navy);font-size:11.5px}
[data-builder] #lg-quote-editor .lg-tpl2-right .form-group{gap:3px;margin:0 0 9px}
[data-builder] #lg-quote-editor .lg-tpl2-right .form-group .form-label{margin:0}
[data-builder] #lg-quote-editor .lg-tpl2-right .form-group:has(>:is(select,input,textarea).lg-hidden){display:none}
[data-builder] #lg-quote-editor .lg-tpl2-right :is(select,textarea,input:not([type=checkbox],[type=radio],[type=color],[type=hidden])){width:100%;margin:0}
[data-builder] #lg-quote-editor .lg-tpl2-right select{padding-right:24px;overflow:hidden;white-space:nowrap}
[data-builder] #lg-quote-editor .lg-tpl2-right textarea{min-height:52px}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-el-switch>span{min-width:0;overflow:hidden;text-overflow:ellipsis}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-el-switch>input{margin:0}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-el-switch:has(>input:not(:checked))+.lg-el-under:not(:has(.lg-el-refused)){display:none}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-el-hint{color:var(--a-faint);font:400 10.5px/1.45 var(--a-font)}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-el-hint:empty{display:none}
[data-builder] #lg-quote-editor .lg-tpl2-right p.lg-el-hint{margin:6px 0 0}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-el-refused{margin:0;color:#C0392B;font:600 11.5px/1.45 var(--a-font)}
[data-builder] #lg-quote-editor .lg-tpl2-right [role=alert]:not(.lg-hidden){margin:4px 0 0;color:#C0392B;font:600 11.5px/1.45 var(--a-font)}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-tpl2-seg{border:1px solid #E1E6EE;border-radius:7px;background:#fff}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-tpl2-seg-item{font-size:10.5px!important;display:block;flex:1 1 auto;min-width:0;min-height:0;margin:0;padding:6px 4px;border:0;border-left:1px solid #E1E6EE;border-radius:0;background:none;color:var(--a-muted);font:600 10.5px/15px var(--a-font);text-align:center;white-space:nowrap;box-shadow:none}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-tpl2-seg-item:first-child{border-left:0}
[data-builder] #lg-quote-editor .lg-tpl2-right [data-el-bar]>button.lg-tpl2-seg-item{border-radius:0!important}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-tpl2-seg-item:is(:has(:checked),[aria-pressed=true]){background:var(--a-navy);color:#fff}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-tpl2-seg-item:is(:has(:checked),[aria-pressed=true]) span{color:inherit!important}
[data-builder] #lg-quote-editor .lg-tpl2-right select[data-bar]{display:none}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-el-colour{position:relative}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-el-colour>[data-el-spot]{position:absolute;top:7px;left:8px;width:16px;height:16px;border:1px solid #E1E6EE;border-radius:4px;background:#fff;pointer-events:none}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-el-colour>select{padding-left:8px!important;text-indent:23px}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-el-colour:has(>[data-insp-own])>select{width:calc(100% - 32px)}
[data-builder] #lg-quote-editor .lg-tpl2-right [data-insp-own]{margin:0;padding:0;border:0}
[data-builder] #lg-quote-editor .lg-tpl2-right [data-insp-own]>summary{position:absolute;top:0;right:0;display:grid;place-items:center;width:28px;height:31px;padding:0;border:1px solid #E1E6EE;border-radius:7px;background:#fff;color:var(--a-navy);font:600 11.5px/1 var(--a-font);list-style:none;cursor:pointer}
[data-builder] #lg-quote-editor .lg-tpl2-right [data-insp-own]>summary::-webkit-details-marker{display:none}
[data-builder] #lg-quote-editor .lg-tpl2-right [data-insp-own]>summary::before{content:none}
[data-builder] #lg-quote-editor .lg-tpl2-right [data-insp-own]>summary::after{content:none}
[data-builder] #lg-quote-editor .lg-tpl2-right [data-insp-own][open]>:is(input,button){vertical-align:middle;margin-top:6px}
[data-builder] #lg-quote-editor .lg-tpl2-right [data-insp-own]>input[type=color]{width:31px;height:31px;margin-right:4px;padding:3px;border:1px solid #E1E6EE;border-radius:7px;background:#fff}
[data-builder] #lg-quote-editor .lg-tpl2-right [data-insp-own]>input[data-insp-hex]{display:inline-block;width:78px;margin-right:4px}
[data-builder] #lg-quote-editor .lg-tpl2-right [data-insp-own]>[data-insp-add-colour]{padding:6px 8px;border-radius:7px;font:600 11.5px/17px var(--a-font)}
[data-builder] #lg-quote-editor .lg-tpl2-right [data-insp-own]>[data-insp-saved-colours]{display:flex;flex-wrap:wrap;gap:4px;margin-top:4px}
[data-builder] #lg-quote-editor .lg-tpl2-right [data-insp-saved-colours]:empty{display:none}
[data-builder] #lg-quote-editor .lg-tpl2-right [data-insp-saved-colours]>button{width:22px;height:22px;padding:0;border-radius:5px}
[data-builder] #lg-quote-editor .lg-tpl2-right [data-insp-own]>output{display:block;color:var(--a-muted);font:400 10.5px/1.45 var(--a-font)}
${panelPieces}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-el-add{padding:4px 0!important;border:0;background:none;color:var(--a-navy);font:600 11.5px/1.45 var(--a-font);box-shadow:none}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-el-list:not(:empty)+template+.lg-el-add{margin-top:4px}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-el-add+:is(.form-group,.lg-el-switch,[data-bl-upload-btn]){margin-top:4px}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-el-add[aria-expanded=true]{display:none}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-el-remove{padding:4px 2px!important;border:0;background:none;color:#C0392B;font:600 11.5px/1.45 var(--a-font);box-shadow:none}
[data-builder] #lg-quote-editor .lg-tpl2-right [data-el-name]{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-el-body{padding:6px 0 8px}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-el-acts{display:flex;align-items:center;gap:6px;margin-top:6px}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-el-acts>.lg-el-remove{margin-left:auto}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-el-acts>.btn{white-space:nowrap}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-tpl2-rd-actions>.btn{flex:1 1 0;padding:5px 4px!important;font-size:10.5px!important}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-tpl2-rd-actions>[aria-pressed=true]{border-color:var(--a-navy);background:var(--a-tint);color:var(--a-navy)}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-el-line{display:flex;flex-wrap:nowrap;gap:4px;margin:0 0 6px}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-el-line>:is(input,select){flex:1 1 0;min-width:0}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-el-line>select{flex:0 0 84px}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-el-line>.lg-el-remove{flex:none;width:22px}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-tplbox-pagetarget{margin:0;padding:0;border:0}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-el-add+[data-bl-upload-btn]{margin-left:12px}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-el-range{display:none;align-items:center;gap:6px;margin:0 0 9px;font:400 11.5px/1.45 var(--a-font)}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-el-range>input{width:52px;border-radius:5px;font-weight:700}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-el-pages{display:none;margin:0 0 9px}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-tplbox-pagetarget:has(option[value=range]:checked)>.lg-el-range{display:flex}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-tplbox-pagetarget:has(option[value=list]:checked)>.lg-el-pages{display:block}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-tplbox-toolbar{display:flex;gap:4px;margin:0 0 6px}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-tplbox-toolbar>.btn{padding:4px 9px}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-tplbox-toolbar>[aria-label=Italic]{font-style:italic}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-tplbox-block{margin:0 0 6px;padding:0 0 6px;border:0;border-bottom:1px solid #EEF1F6;border-radius:0}
[data-builder] #lg-quote-editor .lg-tpl2-right [data-ft-block-row]:not(:has([data-ft-block-type]>option[value=heading]:checked))>[data-ft-heading-level]{display:none}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-tplbox-cond{margin:0 0 9px;padding:8px;border:0;border-radius:7px;background:#F7F9FC}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-el-when{padding:2px 8px;border-radius:999px;background:#EFEAFF;color:#5B3FD6;font:600 10.5px/1.45 var(--a-font)}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-tplbox-cond:not(:has([data-cta-cond-row]~[data-cta-cond-row]))>.form-group{display:none}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-el-cond{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:4px;margin:6px 0}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-el-cond>:is(select,input){border-radius:5px}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-el-cond>.lg-el-remove{justify-self:end}
[data-builder] #lg-quote-editor .lg-tpl2-right .form-group:has([data-frame-key="back.style"]>option[value=hidden]:checked)+.lg-el-back{display:none}
[data-builder] #lg-quote-editor .lg-tpl2-right [data-el-if=logo-file]{display:none}
[data-builder] #lg-quote-editor .lg-tpl2-right .form-group:has([data-frame-key="header.logo_source"]>option[value=manual]:checked)+[data-el-if=logo-file]{display:block}
[data-builder] #lg-quote-editor .lg-tpl2-right [data-el-links]{display:none}
[data-builder] #lg-quote-editor .lg-tpl2-right .form-group:has([data-footer-block-linksource]>option[value=manual]:checked)~[data-el-links=manual]{display:block}
[data-builder] #lg-quote-editor .lg-tpl2-right .form-group:has([data-footer-block-linksource]>option[value=picked]:checked)~[data-el-links=picked]{display:block}
[data-builder] #lg-quote-editor .lg-tpl2-right .form-group:has([data-footer-block-logosource]>option[value=manual]:checked)~[data-el-links=own]{display:block}
[data-builder] #lg-quote-editor .lg-tpl2-right .form-group:has([data-footer-social-source]>option[value=manual]:checked)~[data-el-links=manual]{display:block}
[data-builder] #lg-quote-editor .lg-tpl2-right [data-footer-block-row]:not(:has([data-footer-block-type]>option[value=socials]:checked)) [data-el-social]{display:none}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-media-field{display:flex;flex-wrap:nowrap;gap:6px}
[data-builder] #lg-quote-editor .lg-tpl2-right .lg-media-thumb{flex:none;border-color:#E1E6EE;border-radius:5px}
/* T127 B */
[data-builder] #lg-quote-editor [data-insp-templates-host][data-template-mode=settings]>[data-insp-host]{display:grid;grid-template-columns:230px 290px;align-items:stretch;min-height:calc(var(--lg-view,100dvh) - 162px);padding:0;background:#fff;border:0;border-radius:0}
[data-builder] #lg-quote-editor [data-insp-templates-host][data-template-mode=settings]>[data-insp-host]>.builder-head{display:block;padding:10px 8px;border:0;border-right:1px solid var(--a-line);background:none}
[data-builder] #lg-quote-editor [data-insp-templates-host][data-template-mode=settings]>[data-insp-host]>.builder-head>.builder-spacer{display:none}
[data-builder] #lg-quote-editor [data-insp-templates-host][data-template-mode=settings]>[data-insp-host]>.builder-head>.lg-insp-screens{display:block;width:100%;padding:0;border:0;border-radius:0;overflow:visible}
[data-builder] #lg-quote-editor [data-insp-templates-host][data-template-mode=settings]>[data-insp-host] .lg-insp-screens>button{display:block;box-sizing:border-box;width:100%;height:32px;min-height:0;margin:0;padding:3px 8px;overflow:hidden;border:0;border-radius:6px;background:none;color:var(--a-ink);font:400 11.5px/26px var(--a-font);text-align:left;text-overflow:ellipsis;white-space:nowrap;box-shadow:none;outline-offset:-2px}
[data-builder] #lg-quote-editor [data-insp-templates-host][data-template-mode=settings]>[data-insp-host] .lg-insp-screens>button[hidden]{display:none}
[data-builder] #lg-quote-editor [data-insp-templates-host][data-template-mode=settings]>[data-insp-host] .lg-insp-screens>button[data-insp-lead]{color:#2A5D93;font-weight:600}
[data-builder] #lg-quote-editor [data-insp-templates-host][data-template-mode=settings]>[data-insp-host] .lg-insp-screens>button:hover{background:var(--a-tint)}
[data-builder] #lg-quote-editor [data-insp-templates-host][data-template-mode=settings]>[data-insp-host] .lg-insp-screens>button[aria-pressed=true]{background:var(--a-navy);color:#fff}
[data-builder] #lg-quote-editor [data-insp-templates-host][data-template-mode=settings]>[data-insp-host] .lg-insp-host-save{margin:10px 0 0;padding:10px 8px 0;border-top:1px solid var(--a-line)}
[data-builder] #lg-quote-editor [data-insp-templates-host][data-template-mode=settings]>[data-insp-host]>[data-insp-root]{box-sizing:border-box;width:100%;min-width:0;margin:0;padding:10px 12px;border:0;border-right:1px solid var(--a-line);border-radius:0}
[data-builder] #lg-quote-editor [data-progress-place]>[data-insp-root]{margin:0;padding:0;border:0;background:none}
[data-builder] #lg-quote-editor [data-progress-place] .studio-tabs{margin-bottom:5px;padding:0 0 2px}
[data-builder] #lg-quote-editor [data-insp-entry=theme-progress] [data-progress-off],[data-builder] #lg-quote-editor [data-insp-entry=theme-progress][data-progress-none] .studio-tabs,[data-builder] #lg-quote-editor [data-insp-entry=theme-progress][data-progress-none] [data-insp-tab=Style]>:not([data-insp-control$="/style/style"],[data-progress-counter]){display:none!important}
[data-builder] #lg-quote-editor [data-progress-place] .builder-group{display:none}
/* The bar in Layout has the templates; here stays what goes back to the inherited one. */
[data-builder] #lg-quote-editor [data-insp-entry=theme-templates] :is([data-insp-control$="/btns-2"],[data-insp-control$="-templates"],[data-insp-type=note]){display:none}
[data-builder] #lg-quote-editor [data-insp-entry=theme-templates] .lg-insp-group{margin:4px 0 0;padding:4px 0 0;border:0;border-top:1px solid #EEF1F6}
[data-builder] #lg-quote-editor [data-insp-entry=theme-progress] [data-insp-control]{margin:0}
[data-builder] #lg-quote-editor [data-insp-entry=theme-progress] [data-insp-control]>.form-label{display:block;margin:9px 0 0;color:var(--a-muted);font:600 10.5px/1.45 var(--a-font)}
[data-builder] #lg-quote-editor [data-insp-entry=theme-progress] [data-insp-tab]>[data-insp-control]:first-child>.form-label{margin-top:3px}
[data-builder] #lg-quote-editor [data-insp-entry=theme-progress] [data-insp-control$="/style/style"]>.form-label{display:none}
[data-builder] #lg-quote-editor [data-insp-entry=theme-progress][data-progress-none] [data-insp-control$="/style/style"]>.form-label{display:block}
[data-builder] #lg-quote-editor [data-insp-entry=theme-progress] [role=group][hidden]{display:none!important}
[data-builder] #lg-quote-editor [data-insp-entry=theme-progress] select{width:100%}
[data-builder] #lg-quote-editor [data-progress-place] [data-insp-option][aria-pressed=true]{color:#fff;background:var(--a-navy)}
[data-builder] #lg-quote-editor [data-progress-place] [data-insp-option][aria-pressed=true] span{color:inherit}
[data-builder] #lg-quote-editor [data-progress-place] [data-insp-control$="/position-on-phones"] select[data-progress-list]{color:#fff;background-color:var(--a-navy)}
[data-builder] #lg-quote-editor [data-progress-place] [data-progress-list] option{color:var(--a-ink);background:white}
[data-builder] #lg-quote-editor [data-progress-place] [data-progress-list] option:checked{color:#fff;background:var(--a-navy)}
[data-builder] #lg-quote-editor [data-insp-entry=theme-progress] .lg-insp-group{margin:4px 0 0;padding:4px 0 0;border:0;border-top:1px solid #EEF1F6}
[data-builder] #lg-quote-editor [data-insp-entry=theme-progress] .lg-insp-group>summary+[data-insp-control]>.lg-insp-toggle{margin-top:4px}
[data-builder] #lg-quote-editor [data-insp-entry=theme-progress] [data-insp-tab]>[data-insp-control]>[data-insp-widget-slot]>[data-progress-for]>.form-label{margin:9px 0 0}
[data-builder] #lg-quote-editor [data-insp-entry=theme-progress] [role=group]:has(>[data-insp-option="Follow the template"][aria-pressed=true])>[aria-pressed=true]:not([data-insp-option="Follow the template"]){background:#fff;color:var(--a-muted)}
[data-builder] #lg-quote-editor [data-insp-entry=theme-progress] :is([data-insp-control$="/hide-on-screens-that-are-in-no-step"],[data-insp-control$="/count-the-current-screen-as-done"]){display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 0;border-bottom:1px solid #EEF1F6}
[data-builder] #lg-quote-editor [data-insp-entry=theme-progress] :is([data-insp-control$="/hide-on-screens-that-are-in-no-step"],[data-insp-control$="/count-the-current-screen-as-done"]):not(:has(>.form-label)){display:block}
[data-builder] #lg-quote-editor [data-insp-entry=theme-progress] :is([data-insp-control$="/hide-on-screens-that-are-in-no-step"],[data-insp-control$="/count-the-current-screen-as-done"]) .lg-insp-toggle{padding:0;border:0}
[data-builder] #lg-quote-editor [data-insp-entry=theme-progress] :is([data-insp-control$="/hide-on-screens-that-are-in-no-step"],[data-insp-control$="/count-the-current-screen-as-done"]) input{margin:0}
[data-builder] #lg-quote-editor [data-insp-entry=theme-progress] :is([data-insp-control$="/hide-on-screens-that-are-in-no-step"],[data-insp-control$="/count-the-current-screen-as-done"])>.form-label{margin:0;color:var(--a-ink);font:400 11.5px/1.45 var(--a-font)}
[data-builder] #lg-quote-editor [data-insp-entry=theme-progress] [data-insp-control$="/step-look"]>.form-label{display:none}
[data-builder] #lg-quote-editor [data-insp-entry=theme-progress] [data-insp-type=num]{display:flex;flex-wrap:wrap;align-items:center;gap:3px 6px}
[data-builder] #lg-quote-editor [data-insp-entry=theme-progress] [data-insp-type=num]>.form-label{flex:0 0 100%}
[data-builder] #lg-quote-editor [data-insp-entry=theme-progress] [data-insp-type=num]>input{width:90px}
[data-builder] #lg-quote-editor [data-insp-entry=theme-progress] .lg-progress-step{border-bottom:1px solid #EEF1F6}
[data-builder] #lg-quote-editor [data-insp-entry=theme-progress] .lg-progress-step>summary{display:flex;align-items:center;gap:8px;height:32px;box-sizing:border-box;padding:3px 0;list-style:none;cursor:pointer;outline-offset:-2px}
[data-builder] #lg-quote-editor [data-insp-entry=theme-progress] .lg-progress-step>summary::-webkit-details-marker{display:none}
[data-builder] #lg-quote-editor [data-insp-entry=theme-progress] .lg-progress-step>summary::after{content:"▸";color:#6B7688;font-size:10px}
[data-builder] #lg-quote-editor [data-insp-entry=theme-progress] .lg-progress-step[open]>summary::after{content:"▾"}
[data-builder] #lg-quote-editor [data-insp-entry=theme-progress] .lg-progress-step b{flex:1 1 auto;min-width:0;overflow:hidden;color:var(--a-ink);font:600 11.5px/1.45 var(--a-font);text-overflow:ellipsis;white-space:nowrap}
[data-builder] #lg-quote-editor [data-insp-entry=theme-progress] .lg-progress-step small{flex:none;color:var(--a-muted);font:400 10.5px/1.45 var(--a-font)}
[data-builder] #lg-quote-editor [data-insp-entry=theme-progress] .lg-progress-step[open]{padding-bottom:6px}
[data-builder] #lg-quote-editor [data-insp-entry=theme-progress] .lg-progress-step input[type=text]{width:100%;margin-bottom:6px}
[data-builder] #lg-quote-editor [data-insp-entry=theme-progress] .lg-progress-step .form-label{margin:9px 0 3px;color:var(--a-muted);font:600 10.5px/1.45 var(--a-font)}
[data-builder] #lg-quote-editor [data-insp-entry=theme-progress] .lg-progress-step>summary+.form-label{margin-top:9px}
[data-builder] #lg-quote-editor [data-insp-entry=theme-progress] .lg-progress-wrong{margin:0 0 6px;color:#C0392B;font:600 11.5px/1.45 var(--a-font)}
[data-builder] #lg-quote-editor [data-insp-entry=theme-progress] .lg-progress-screens{max-height:196px;overflow:auto;color:var(--a-faint);font:400 10.5px/1.45 var(--a-font)}
[data-builder] #lg-quote-editor [data-insp-entry=theme-progress] .lg-progress-screens label{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:28px;margin:0;border-bottom:1px solid #EEF1F6;color:var(--a-ink);font:400 11.5px/1.45 var(--a-font)}
[data-builder] #lg-quote-editor [data-insp-entry=theme-progress] .lg-progress-screens label>span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[data-builder] #lg-quote-editor [data-insp-entry=theme-progress] .lg-progress-screens input{margin:0 2px}
[data-builder] #lg-quote-editor [data-insp-entry=theme-progress] .lg-progress-acts{display:flex;gap:6px;margin-top:4px}
[data-builder] #lg-quote-editor [data-insp-entry=theme-progress] .lg-progress-acts [data-progress-remove]{margin-left:auto;color:#C0392B}
[data-builder] #lg-quote-editor [data-insp-entry=theme-progress] .lg-progress-acts>.lg-progress-add{padding:3px 0!important;border:0;background:none;color:var(--a-navy);font:600 11.5px/1.45 var(--a-font);box-shadow:none}
[data-builder] #lg-quote-editor [data-insp-entry=theme-progress] .lg-progress-add+.lg-progress-add{margin-left:auto;color:#2A5D93}
[data-builder] #lg-quote-editor [data-insp-entry=theme-progress] .lg-insp-toggle{display:flex;flex-direction:row-reverse;align-items:center;justify-content:space-between;gap:8px;margin:0;padding:6px 0;border-bottom:1px solid #EEF1F6}
@media(max-width:899px){
 [data-builder] #lg-quote-editor [data-insp-templates-host][data-template-mode=settings]>[data-insp-host]{grid-template-columns:minmax(0,1fr);min-height:0}
 [data-builder] #lg-quote-editor [data-insp-templates-host][data-template-mode=settings]>[data-insp-host]>.builder-head{border-right:0;border-bottom:1px solid var(--a-line)}
 [data-builder] #lg-quote-editor [data-insp-templates-host][data-template-mode=settings]>[data-insp-host]>[data-insp-root]{border-right:0}
}
/* THE ONE TABLE of the CMS (PARTS.md, Table). .one-card is the white card, .one-table the table in it.
   A line is the upper edge of the row under it, drawn inside each cell: where rows end between two
   pixels no neighbour can cover it. The heads' line lies over the rows. The last line is one piece at the
   table's end, over the sticky first cells (2, and later in the page) and under the sticky heads (3).
   td.one-open is the row under an opened one, with its settings.
   The unused id only lends its weight against the older table rules. */
[data-builder] .one-card.one-card:is(*,#one-card){min-width:0;padding:10px 12px;border:1px solid #E1E6EE;border-radius:9px;background:white}
[data-builder] .one-table.one-table:is(*,#one-table){
  width:100%;margin:0;border:0;border-spacing:0;border-collapse:separate;table-layout:fixed;background:none;
  &:has(>tbody:not([hidden])>tr:not([hidden])){position:relative;padding-bottom:1px;&::after{content:"";position:absolute;z-index:2;inset:auto 0 0;height:1px;background:#EEF1F6;pointer-events:none}}
  &>:is(thead,tbody)>tr>:is(td,th){padding:6px;border:0;background:white;color:var(--a-ink);font:400 11.5px/1.45 var(--a-font);letter-spacing:normal;text-align:left;text-transform:none;vertical-align:middle;white-space:normal}
  &>tbody>tr>:is(td,th){box-shadow:inset 0 1px #EEF1F6}
  /* The heads draw the line over the first row: a second one stands beside it where the table starts between two pixels. */
  &>tbody:nth-child(1 of tbody:not([hidden]))>:nth-child(1 of :not([hidden]))>:is(td,th){box-shadow:none}
  &>tbody>tr>:first-child:not([colspan]){font-weight:600}
  &>thead>tr>th{position:relative;z-index:3;padding:5px 6px;box-shadow:0 1px var(--a-line);color:var(--a-faint);font:700 9.5px/1.45 var(--a-font);letter-spacing:.07em;text-transform:uppercase}
  &>tbody>tr>td>.one-arrow{float:right;color:#6B7688;font-size:10px}
  &>tbody>tr>td.one-open{padding:0;background:#F7F9FC}
}
/* T140 */
[data-builder] #lg-quote-editor .l11-rows [data-l11-foot]>[data-l11-status].is-bad{white-space:pre-line}
#lg-quote-editor .plan-mounted>:is(.studio-tabs,section){display:none!important}
[data-builder] #lg-quote-editor .plan-mounted .event-plan{
  color:var(--a-ink);font:400 11.5px/1.45 var(--a-font);
  & .plan-tools,& .tbl th>div,& [data-l11-cell-body]>.table-actions{display:flex;align-items:center;gap:6px;margin:0}
  & .plan-tools{margin-bottom:10px;color:var(--a-muted);font:600 10.5px var(--a-font)}
  & .plan-tools>span{white-space:nowrap}
  & .plan-tools .studio-segmented{display:flex;width:min(280px,100%);min-width:0}
  & [data-l11-open-copy]{margin-left:auto;flex:none}
  & [data-insp-form=joined]{border-color:var(--a-line)}
  & [data-insp-form=joined]>button{font:600 10.5px var(--a-font);padding:5px 4px;border:0;border-radius:0;background:white;color:var(--a-muted)}
  & [data-insp-form=joined]>button[aria-pressed=true]{background:var(--a-navy);color:white}
  & p:empty,& .tbl [role=img]:not(:has(+span)){display:none}
  /* Two pixels of room under the table's last line: it stays whole wherever the area is cut between two pixels.
     It is the table's own edge, no padding of the area: that would lift an opened event's sticky foot off the area's edge. */
  & >.table-wrapper{box-sizing:border-box;container-type:inline-size;max-height:calc(100dvh - 292px);min-height:280px;overflow:auto;border:none;margin:0;padding:0}
  & [data-l11-copy] table{border-spacing:0;border-collapse:separate;width:100%;margin:0;table-layout:fixed}
  & [data-l11-copy] table :is(td,th){padding:calc(6px - var(--plan-tight,0px)) 6px;text-align:left;vertical-align:middle;border:0;border-bottom:1px solid #EEF1F6;background:white;white-space:normal;color:var(--a-ink);font:400 11.5px/1.45 var(--a-font)}
  & [data-l11-copy] table thead th{position:sticky;top:0;z-index:3;font:700 9.5px/1.45 var(--a-font);text-transform:uppercase;letter-spacing:.07em;color:var(--a-faint);padding:5px 6px;border-color:var(--a-line)}
  & .tbl{min-width:calc(var(--columns) * 150px);border-bottom:2px solid transparent}
  & select:has(+[data-choice-bar]){display:none}
  & [data-choice-bar][data-insp-form]{display:flex;margin-top:3px}
  & [data-choice-bar][data-insp-form]>button{min-height:29px}
  & .tbl thead th{position:sticky;top:0}
  & .tbl th>div{justify-content:space-between}
  & .tbl thead th>div{flex-wrap:nowrap;gap:4px}
  & .tbl thead th>div>span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  & [data-l11-cell-body]>.plan-event{grid-column:auto;min-width:0}
  & [data-l11-event]+[data-l11-cell-status]{margin:4px 0 0}
  & td[data-l11-connector]>div:has(.plan-when){display:inline-grid;grid-template-columns:minmax(0,auto) auto;align-items:center;gap:4px;max-width:calc(100% - 4px)}
  & .plan-when~p{grid-column:1/-1}
  & .plan-when{color:#5B3FD6;background:#EFEAFF;border-radius:999px;padding:2px 8px;font-size:10.5px;font-weight:600}
  & #l11-popup-moments{position:sticky;left:8px;display:inline-block}
  & .tbl th:first-child{position:sticky;left:0;z-index:2}
  & .tbl thead th:first-child{z-index:4}
  & .tbl th:has(details[open]){z-index:5}
  & .tbl th:has(.builder-menu){overflow:visible}
  & .tbl tbody th>div>span{min-width:0}
  & .tbl td[data-l11-connector] button[data-l11-cell-key]{padding:5px 12px;font-weight:600;max-width:100%;min-width:0;white-space:normal;overflow-wrap:anywhere;height:auto}
  & .builder-menu{order:1}
  & .builder-menu summary{padding:2px 4px;font-size:11.5px;border-radius:7px}
  & .builder-pop{position:fixed;inset:auto;width:max-content;padding:4px;border-radius:8px;border-color:#D6DDE8}
  & .builder-pop input{border:none;padding:4px 7px;font:600 11.5px/1.45 var(--a-font);text-align:left}
  & td[data-l11-connector]>div{display:inline-block;max-width:100%;vertical-align:middle;margin:calc(2px - var(--plan-tight,0px)) 4px calc(2px - var(--plan-tight,0px)) 0}
  & td[data-l11-connector] button{display:inline-block;vertical-align:middle;padding:3px 6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font:600 11.5px/1.45 var(--a-font);border-radius:7px}
  & td[data-l11-connector]>button{border:none;color:#2A5D93}
  & summary{cursor:pointer;font:600 11.5px/1.45 var(--a-font);color:var(--a-navy)}
  & >details{margin-top:10px}
  & [data-l11-cell]{position:sticky;left:0;width:100cqw;padding:10px 12px;box-sizing:border-box}
  & [data-l11-cell-body],& [data-l11-cell-field],& [data-l11-cell-body] fieldset{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;align-items:start}
  & [data-l11-cell-body]>.plan-browser,& [data-l11-cell-body]>*:not(label),& [data-l11-cell-body] fieldset>*,& [data-l11-cell-field]>details{grid-column:1/-1}
  & [data-l11-cell-body] :is(fieldset,legend,h3,.card,label){border:0;background:none;margin:0;padding:0;min-width:0;box-shadow:none}
  & [data-l11-cell-body] h3{font:700 12.5px var(--a-font);color:var(--a-ink)}
  & [data-l11-cell-body] :is(label,legend){display:block;font:600 10.5px/1.45 var(--a-font);color:var(--a-muted)}
  & [data-l11-cell-body] legend{margin-bottom:6px}
  & [data-l11-cell-body] :is(input[type=text],select){width:100%;min-height:0;height:auto;font:400 11.5px/1.45 var(--a-font);padding:6px 8px;border-radius:7px;margin:3px 0 0}
  & [data-l11-cell-body] select{padding-right:24px}
  & [data-l11-cell-body] label:has(>input[type=checkbox]){display:flex;align-items:center;flex-direction:row;justify-content:space-between;font:400 11.5px/1.45 var(--a-font);padding:5px 0;border-bottom:1px solid #EEF1F6;color:var(--a-ink)}
  & [data-l11-cell-body] button:not([data-insp-form] button):not([data-l11-add-field]){font:600 11.5px/1.45 var(--a-font);padding:5px 12px;border-radius:7px}
  & [data-l11-variable] [data-dyn-var-target]{margin-top:3px;min-height:31px}
  & [data-l11-cell-field]{grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
  & [data-l11-cell-field]>[data-l11-cell-status]{grid-column:1/-1}
  & [data-l11-cell-field]+[data-l11-cell-field]{margin-top:8px}
  & [data-l11-cell-field]>details{grid-column:1/3}
  & [data-l11-cell-field]>details[open]{grid-column:1/-1}
  & [data-l11-cell-field]>details:not([open]){align-self:center}
  & [data-l11-cell-body] details[open]>*,& [data-l11-changes] button{margin-top:6px}
  & [data-l11-cell-body] details>summary{margin:0}
  & [data-l11-cell-body] details[open]>summary+*{margin-top:9px}
  & [data-l11-cell-body] label>input[type=checkbox]{order:1;margin:0}
  & [data-l11-cell-body] [data-l11-variable] .badge{display:inline-block;font:600 10.5px/1.45 var(--a-font);max-width:calc(100% - 4px);white-space:normal;overflow-wrap:anywhere;background:#EFEAFF;color:#5B3FD6;margin:4px 4px 0 0}
  & [data-l11-variable] [data-dyn-var-clear]{margin-right:-4px}
  & [data-l11-cell-body] [data-l11-add-field]{justify-self:start;color:#2A5D93;border:0;padding:3px 0;background:none}
  & [data-l11-cell-body]>.table-actions{justify-content:flex-end}
  & [data-l11-remove-cell]{margin-right:auto;color:#C0392B}
  & [data-l11-remove-field]{grid-column:-2/-1;justify-self:end;color:#C0392B}
  & [data-l11-cell-body] .table-actions{position:sticky;bottom:0;background:#F7F9FC;padding-block:5px}
  & [data-l11-cell-body] :is(input,select,button,summary){scroll-margin-block:52px}
  & .plan-switches{max-height:168px;overflow:auto}
  /* T145: the Copy plan window. Matches and table scroll, title and buttons stay. */
  & [data-insp-control]:has(>* .plan-copy[open]){display:contents}
  & [data-insp-control]:has(>* .plan-copy[open])>.form-label{display:none}
  & .plan-copy{box-sizing:border-box;width:min(640px,calc(100vw - 32px));max-width:none;max-height:90dvh;margin:auto;padding:16px;overflow:hidden;border:1px solid #D6DDE8;border-radius:9px;background:white;color:var(--a-ink);font:400 11.5px/1.45 var(--a-font)}
  & .plan-copy[open]{display:flex;flex-direction:column}
  & .plan-copy>*{flex:none}
  & .plan-copy h3{margin:0;font:700 13px/1.45 var(--a-font);color:var(--a-ink)}
  & .plan-copy>label{display:block;margin:9px 0 0;color:var(--a-muted);font:600 10.5px/1.45 var(--a-font)}
  & .plan-copy select{display:block;width:100%;min-height:0;margin:0;padding:6px 24px 6px 8px;border-radius:7px;font:400 11.5px/1.45 var(--a-font)}
  & .plan-copy>label select{margin-top:3px}
  & .plan-copy .plan-matches{flex:0 1 auto;min-height:0;overflow:auto}
  & .plan-copy :is(.plan-group,caption){margin:0;padding:12px 0 6px;color:var(--a-faint);font:700 9.5px/1.45 var(--a-font);letter-spacing:.07em;text-align:left;text-transform:uppercase}
  & .plan-match{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);align-items:center;gap:8px}
  & .plan-match+.plan-match{margin-top:6px}
  & .plan-copy :is(.plan-match>span,td){overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  & .plan-copy .table-wrapper{max-height:35dvh;margin:0;padding:0;border:0;overflow:auto}
  & .plan-copy :is(table,thead,tbody,caption){display:block}
  & .plan-copy thead{position:sticky;top:0;z-index:1}
  & .plan-copy tr{display:grid;grid-template-columns:repeat(4,minmax(0,1fr))}
  & .plan-copy td:first-child{font-weight:600}
  & .plan-copy td:nth-child(5){grid-column:1/-1;overflow:visible;white-space:normal;overflow-wrap:anywhere}
  & .plan-copy td:nth-child(5):empty{display:none}
  & .plan-copy tr:has(td:nth-child(5):not(:empty)) td:not(:nth-child(5)){border-bottom:0}
  & .plan-copy .table-actions{display:flex;align-items:center;justify-content:flex-end;gap:6px;margin:12px 0 0}
  & .plan-copy .table-actions>p{flex:1;min-width:0;margin:0}
  & .plan-copy .table-actions>[role=status]{color:var(--a-faint);font:400 10.5px/1.45 var(--a-font)}
  & .plan-copy .table-actions>button{flex:none;margin:0;padding:5px 12px;border-radius:7px;font:600 11.5px/1.45 var(--a-font)}
  & .plan-copy .table-actions>.btn-primary:disabled{opacity:.5}
}
@media(max-width:900px){
  [data-builder] #lg-quote-editor .plan-mounted .event-plan .tbl{min-width:calc(var(--columns) * (100cqw / 3))}
  [data-builder] #lg-quote-editor .plan-mounted .event-plan [data-l11-cell-field]{grid-template-columns:repeat(2,minmax(0,1fr))}
  [data-builder] #lg-quote-editor .plan-mounted .event-plan [data-l11-cell-field]>details:not([open]){grid-column:1}
  [data-builder] #lg-quote-editor .plan-mounted .event-plan [data-l11-cell-field]>:is([data-l11-fixed],[data-l11-event-detail],[data-l11-variable]){grid-column:1/-1}
}
/* T138 */
[data-builder] #lg-quote-editor .lg-insp-buttons:has(>[data-insp-action=p15-board-navigation]){padding-inline:12px}
[data-builder] #lg-quote-editor .lg-board-shell {
  --lg-col-w:245px;--board-limit:max(340px,calc(var(--lg-view,100dvh) - 150px));
  grid-template-columns:minmax(0,max-content) 275px;
  gap:10px;padding:12px;min-height:calc(var(--lg-view,100dvh) - 117px);align-content:start;
  &:has(#lg-screen-library:not([hidden])){grid-template-columns:230px minmax(0,max-content) 275px}
  /* Keep the funnels on one scrolling line. Only + Funnel may move below it. */
  @media(min-width:901px){
    .lg-board-cols{--funnels-width:calc(var(--funnel-count) * (var(--lg-col-w) + 10px) - 10px);flex-wrap:wrap;align-content:stretch;min-width:var(--funnels-width)}
    &:has(#lg-screen-library:not([hidden])) .lg-board-cols{width:max(100px,var(--funnels-width))}
  }
  .lg-board-center{order:0;flex-direction:row;padding:0;background:none}
  .lg-board-cols{align-items:stretch}
  .lg-board{min-width:0}
  .lg-board>[data-page-conflict]{--refusal-gap:0px}
  .lg-board>[data-page-conflict]+.lg-board-cols{margin-top:6px}
  @media(min-width:901px){
    .lg-board:has(>[data-page-conflict]){min-width:410px}
    .lg-board>[data-page-conflict]+.lg-board-cols{--board-limit:max(317px,calc(var(--lg-view,100dvh) - 173px));min-height:calc(100% - 23px)}
  }
  :is(.lg-board-left,.lg-board-right,.lg-col-shared,.lg-col-funnel,.lg-stub-col){
    background:white;border:1px solid #E1E6EE;border-radius:9px;max-height:var(--board-limit)}
  .lg-board-right{padding:8px}
  .lg-col-shared{display:block;flex:0 0 190px;min-width:0;padding:0;overflow:auto}
  .lg-col-head{border:0;min-width:0;padding:8px 8px 6px}
  .lg-col-block:is([data-col-block=shared],[data-col-block=funnel]){
    margin-top:6px;gap:4px;padding:0;border:0;background:none;color:#8A5A00;
    font:600 11.5px/17px var(--a-font);white-space:nowrap}
  .lg-col-title{font:700 11.5px/17px var(--a-font);padding:0}
  .lg-col-shared .lg-col-meta{display:none}
  :is(.lg-badge-default,.lg-badge-ab,.lg-pickchip){font:600 10.5px/15px var(--a-font);padding:2px 8px}
  .lg-page-num{font:700 9.5px/14px var(--a-font);letter-spacing:.07em;text-transform:uppercase;white-space:nowrap}
  .lg-empty-col-body{padding:0 8px 8px;gap:6px}
  .lg-empty-hint{border:1px dashed var(--a-line);border-radius:7px;padding:6px 8px;color:var(--a-muted);font:400 11.5px/17px var(--a-font)}
  .lg-tip{right:0;left:auto;width:max-content;text-transform:none;background:white;color:var(--a-ink);border:1px solid #D6DDE8;border-radius:8px;box-shadow:0 6px 18px rgba(20,32,54,.12)}
  .lg-col-body{display:block;padding:0 8px 8px}
  .lg-page-card{display:block;padding:5px;border:1px solid #E1E6EE;border-radius:9px;margin:0 0 6px}
  .lg-page-head{height:14px;gap:4px;margin:0}
  .lg-page-num{color:var(--a-faint);border:0;background:none;height:auto;justify-content:start;flex:0 0 auto;width:auto;padding:0 4px}
  .lg-chip-list{flex-direction:column;flex-wrap:nowrap;gap:4px;margin-top:4px}
  .lg-sec-chip{background:var(--a-tint);padding:3px 5px;border:0;gap:4px;margin:0;height:23px;scroll-margin-bottom:24px}
  .lg-sc-name{font:600 11.5px/17px var(--a-font);color:var(--a-navy)}
  .lg-sec-chip .lg-sc-name,.lg-pickchip{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;max-width:100%}
  .lg-chip-edit{font-weight:600;order:2;flex-basis:17px;height:17px;font-size:11.5px}
  .lg-chip-kebab{order:1}
  :is(.lg-grip,.lg-kebab-btn,.lg-lib-search-ico){color:var(--a-faint)}
  :is(.lg-chip-kebab,.lg-page-kebab,.lg-grip) svg{width:12px;height:14px}
  .lg-add-section{position:absolute;right:25px;top:5px;padding:0;font:600 10.5px/14px var(--a-font)}
  [data-add-shared-section]{right:5px}
  .lg-add-page,button[data-toggle-library]{display:inline-flex;justify-content:start;border:0;width:auto;background:none;color:var(--a-navy);padding:3px 5px;font:600 11.5px/17px var(--a-font)}
  .lg-add-page,#lg-qr-rail[data-qr-screens] .lg-qr-newbtn{border-radius:7px}
  .lg-stub-col,.lg-col-preview{border:1px solid var(--a-line);border-radius:7px;padding:5px 12px}
  [data-pages-retry] button{font:600 11.5px/1.45 var(--a-font);border-radius:7px;padding:5px 12px}
  .lg-stub-col{flex:0 0 100px;width:100px;min-height:0}
  .lg-stub-title{font-size:11.5px}
  .lg-page-card:not(:hover,:focus-within,:has([data-board-opener])) :is(.lg-page-grip,.lg-page-kebab,.lg-add-section),
  .lg-sec-chip:not(:hover,:focus-within,:has([data-board-opener])) :is(.lg-chip-grip,.lg-chip-kebab,.lg-map-dot){
    position:absolute;width:0;height:0;overflow:hidden;padding:0;opacity:0;pointer-events:none}
  #lg-screen-library[hidden]{display:none}
  .lg-lib-title,.lg-qr-title{font:700 11.5px/17px var(--a-font);letter-spacing:0;text-transform:none;color:var(--a-ink);margin:0 0 6px}
  .lg-lib-search input[type=search],.lg-lib-vertical select{width:100%;min-height:0;background-color:white;border:1px solid #E1E6EE;border-radius:7px;font:400 11.5px/17px var(--a-font);padding:6px 8px}
  .lg-lib-search input[type=search]{padding-left:32px}
  .lg-lib-vertical{display:block;font:600 10.5px/15px var(--a-font)}
  .lg-lib-vertical select{display:block;margin-top:3px;padding-right:24px}
  /* Reserve the library header and panel insets, then show whole 23px rows. */
  .lg-lib-list{padding:0;max-height:round(down,var(--board-limit) - 139px,23px);scroll-snap-type:y proximity}
  .lg-lib-card{scroll-snap-align:start;display:flex;align-items:center;gap:4px}
  /* Keep the expanded drag target inside the row and clear of its name. */
  .lg-lib-card .lg-grip::after{inset:-3px -4px}
  .lg-lib-empty{color:var(--a-faint);font:400 10.5px/15px var(--a-font);padding:3px 5px}
  .lg-lc-top{flex:1;min-width:0;gap:4px}
  .lg-lc-name{font:600 11.5px/17px var(--a-font)}
  .lg-lc-meta{padding:0;margin:0}
  :is(.lg-chip-inuse-here,.lg-chip-inuse){font:400 10.5px/15px var(--a-font);letter-spacing:0;padding:0;color:var(--a-muted);background:none}
  @media(max-width:900px){
    &, &:has(#lg-screen-library:not([hidden])){grid-template-columns:minmax(0,1fr)}
    .lg-board-center,.lg-board-cols{flex-direction:column}
    .lg-board,.lg-board-center,.lg-col-body{overflow:visible}
    /* The stacked funnels share the board height with any alert above them. */
    .lg-board>.lg-board-inline-err+.lg-board-cols{min-height:0}
    .lg-board>[data-page-conflict]+.lg-board-cols{margin-top:10px}
    :is(.lg-col-shared,.lg-col-funnel,.lg-stub-col,.lg-board-right){width:100%;flex:auto;max-height:none}
    .lg-board-left{--board-limit:330px}
  }
}
/* Screens menus */
[data-builder] #lg-quote-editor :is([data-board],[data-board-menus],[data-template-menu],#lg-screen-library) [aria-disabled=true]{opacity:.6;cursor:not-allowed}
[data-builder] #lg-quote-editor .lg-board-loading{flex:none;width:calc(100% - 16px);max-width:220px;align-self:center}
[data-builder] #lg-quote-editor :is([data-board-menu],.lg-section-list-menu){
  border:1px solid #D6DDE8;border-radius:8px;box-shadow:0 6px 18px rgba(20,32,54,.12);
  padding:4px;max-height:calc(100dvh - 16px);overflow:auto;
  .lg-menu-item{display:block}
  .lg-menu-sep{margin:3px 7px}
}
[data-builder] #lg-quote-editor [data-board-menu=funnel]{
  min-width:150px;width:max-content;max-width:min(280px,calc(100vw - 16px));
  .lg-menu-item:has(.lg-menu-name){display:flex;gap:8px}
  .lg-menu-name{white-space:nowrap;margin-left:auto;min-width:0;color:var(--a-faint);font:400 10.5px/17px var(--a-font);overflow:hidden;text-overflow:ellipsis}
}
[data-builder] #lg-quote-editor .lg-section-list-menu{
  width:min(230px,calc(100vw - 16px));max-height:min(360px,calc(100dvh - 16px));
  .lg-target-info{padding:4px 7px;font:400 11.5px/17px var(--a-font);color:var(--a-muted);border-bottom:1px solid #EEF1F6}
  .lg-target-info :is(strong,span){display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .lg-target-info strong{color:var(--a-ink);font-weight:600;margin-bottom:4px}
}
[data-builder] .builder-create .lg-offer-create .lg-kebab-item,
[data-builder] #lg-quote-editor :is([data-board-menu],.lg-section-list-menu) .lg-menu-item,
[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-card .builder-pop .lg-qr-act{
  padding:4px 7px;border-radius:6px;color:var(--a-ink);font:600 11.5px/17px var(--a-font);
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;
  &:is(:hover,:focus){background:var(--a-tint)}
  &:is(.danger,.del){color:#C0392B}
}

@media(max-width:640px){[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-overlay{padding:10px}[data-builder] #lg-qr-rail[data-qr-screens] .lg-qr-modal-foot .lg-qr-error{flex-basis:100%}}
/* Keep the first row and its toggle above the open drawer. */
[data-builder] :is(.leadgen-tabs,[data-builder-top])>button.mobile-menu-btn{flex:none;box-sizing:border-box;width:32px;height:28px;min-height:0;margin-block:-2px;padding:6px 8px;border:1px solid #E1E6EE;border-radius:7px;background:white;color:var(--a-navy)}
[data-builder] :is(.leadgen-tabs,[data-builder-top])>button.mobile-menu-btn svg{display:block;width:14px;height:14px}
@media(min-width:769px){[data-builder] button.mobile-menu-btn{display:none}}
@media(max-width:768px){
 .admin-layout:has([data-builder] .mobile-menu-btn)>.admin-sidebar{top:64px;height:calc(100dvh - 64px)}
 [data-builder][data-builder] .leadgen-tabs:has(>.mobile-menu-btn){gap:0;padding-inline:3px}
 [data-builder][data-builder] .leadgen-tabs:has(>.mobile-menu-btn)>button.mobile-menu-btn{width:28px;margin-right:2px;padding:6px 8px}
 [data-builder][data-builder] .leadgen-tabs:has(>.mobile-menu-btn)>button.mobile-menu-btn svg{width:10px}
}
/* T148, T282, T303 — product and lead offer headers and tabs */
[data-builder] #l8-offer .l8-head{position:sticky;top:0;z-index:20;display:flow-root;background:white}
[data-builder] #l8-offer :is(input,select,textarea,button,summary,[role=alert]){scroll-margin-top:80px}
[data-builder] :is(#l8-offer :is([data-insp-native=product-offer],[data-l8-new]),#lg-offer-editor [data-insp-native=lead-offer]){
  & .builder-head{flex-wrap:nowrap;gap:8px;min-height:0;padding:8px 12px}
  & .builder-head :is(.lg-insp-host-save,[data-insp-host-save]){flex:none;white-space:nowrap}
  & .builder-head b{font:700 13px/1.4 var(--a-font);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  & .lg-top-back{order:0;flex:none;padding:2px 8px;border-radius:6px;font:600 11.5px/18px var(--a-font)}
  & .offer-state{position:relative;flex:none;font:600 10.5px/1.4 var(--a-font);border-radius:999px;background:#E3F4EC;color:#1F8A5B;padding:2px 8px}
  & [data-insp-tab-btn]{border-radius:6px;padding:3px 8px;font:600 11px/1.45 var(--a-font)}
  & .studio-tabs{flex-wrap:nowrap;gap:4px;margin:0;padding:0 0 8px}
}
/* T303 — lead offer: the head's row, its menu, the tabs that stand in the menu on a phone */
[data-builder] #lg-editor-status{display:none}
[data-builder] #lg-offer-editor [data-insp-native=lead-offer]{
  /* Only a refusal may take a row of its own; the name gives way before that. */
  & .builder-head{flex-wrap:wrap}
  & .builder-head>.builder-spacer{display:none}
  & .studio-tabs{margin-bottom:9px}
  & .offer-head{display:flex;align-items:center;gap:8px;flex:1 1 320px;min-width:0}
  & .builder-head .lg-insp-host-save{flex:0 1 auto;max-width:100%;white-space:normal}
  & .builder-head [data-insp-host-save]{padding:5px 12px;min-height:0;border-radius:7px;font:600 11.5px/1.4 var(--a-font)}
  & .offer-state:not([data-state=active]){background:var(--a-tint);color:var(--a-muted)}
  & .builder-context>summary{padding:4px 8px;border:1px solid #E1E6EE;border-radius:7px;background:white;color:var(--a-navy);font:600 11.5px/1.4 var(--a-font);white-space:nowrap}
  & .builder-context[open]>summary{background:var(--a-tint)}
  & .builder-context .builder-pop{position:absolute;top:calc(100% + 5px);right:auto;bottom:auto;display:block;
    width:max-content;max-width:min(280px,calc(100vw - 16px));padding:4px;border:1px solid #D6DDE8;border-radius:8px;box-shadow:0 6px 18px rgba(20,32,54,.12)}
  & .builder-context .builder-pop button{display:block;width:100%;min-height:0;margin:0;padding:4px 7px;border:0;border-radius:6px;background:white;color:var(--a-ink);font:600 11.5px/17px var(--a-font);text-align:left;white-space:nowrap;box-shadow:none}
  & .builder-context .builder-pop button:is(:hover,:focus){background:var(--a-tint)}
  & .builder-context .builder-pop button.danger{color:#C0392B}
  & .builder-context .builder-pop button[hidden],& .offer-menu-tabs{display:none}
}
@media(max-width:900px){
  [data-builder] #lg-offer-editor [data-insp-native=lead-offer]{
    & .offer-head{flex-basis:0}
    & [data-tab-more][aria-selected=false]{display:none}
    & [data-tab-more]{order:1;flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis}
    & .offer-menu-tabs{display:block;margin-bottom:3px;padding-bottom:3px;border-bottom:1px solid #EEF1F6}
    & .offer-menu-tabs>p{margin:0;padding:4px 7px;color:var(--a-muted);font:400 11.5px/17px var(--a-font);overflow-wrap:anywhere}
  }
}
/* A line at Save stands beside it where it fits whole, else in a row of its own under the head; Save keeps its corner.
   A short word (Saved.) always fits: 60px. Right: Save, 53.2px wide, and its gaps. */
[data-builder] #lg-offer-editor [data-insp-native=lead-offer] .builder-head:has(.lg-insp-host-save>[data-insp-host-status]:not([hidden],:empty)){
  position:relative;padding-right:71.2px;
  & .offer-head{flex-basis:min(320px,calc(100% - 60px));min-height:28.1px}
  & .lg-insp-host-save{display:contents}
  & .lg-insp-host-save>[data-insp-host-status]{flex:0 1 auto;min-width:0}
  & [data-insp-host-save]{position:absolute;top:8px;right:12px}
}
/* On a phone a refusal always has that row, as wide as the head. */
@media(max-width:640px){
  [data-builder] #lg-offer-editor [data-insp-native=lead-offer] .builder-head:has(.lg-insp-host-save>[role=alert]:not([hidden],:empty)){
    padding-right:12px;
    & .offer-head{flex-basis:0}
    & .lg-insp-host-save>[role=alert]{flex:0 0 100%}
    & [data-insp-host-save]{position:static}
  }
}
/* T148, T282 — offer controls and cards */
[data-builder] :is(#l8-offer :is([data-insp-native=product-offer],[data-l8-new]),#lg-offer-modal,#lg-offer-editor [data-insp-tab]:where(:not([data-insp-tab=Partner],[data-insp-tab=Request])),#lg-offer-editor .lg-insp-group:where([data-insp-tab=Partner]>*),#lg-offer-editor .lg-insp-control:where([data-insp-tab=Partner]>*)){
  font:400 12.5px/1.45 var(--a-font);color:var(--a-ink);
  & [data-insp-host-status]{margin:6px 12px 0!important;font-size:11.5px}
  & [data-insp-tab]{max-width:540px}
  & .lg-insp-control{margin:9px 0 0}
  & :is(.form-label,legend){margin:0 0 3px;padding:0;letter-spacing:normal;text-transform:none;font:600 10.5px/1.45 var(--a-font)}
  & :is(.form-input,.form-select,select,input:not([type=checkbox],[type=radio],[type=hidden])){width:100%;min-height:0;height:auto;padding:6px 8px;border-radius:7px;font:400 11.5px/1.4 var(--a-font)}
  & select.form-select{padding-right:24px}
  & :is(button.btn,[data-insp-host-save]){padding:5px 12px;min-height:0;border-radius:7px;font:600 11.5px/1.4 var(--a-font)}
  & button.btn-secondary{border-color:var(--a-line);background:white}
  & [data-l8-action^=remove]{color:#C0392B}
  & .card{border-color:#E1E6EE;padding:10px 12px;border-radius:9px}
  & .card-title{margin:0;font:700 12.5px/1.45 var(--a-font)}
  & .l8-header{min-height:0;padding:0 0 8px;margin:0;flex-wrap:nowrap}
  & .l8-entry{margin-top:10px;padding-top:9px}
  & #l8-products>.l8-entry:first-child{margin:0;border:0}
  & .l8-grid{gap:9px;align-items:start}
  & [data-l8-product]>.l8-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
  & [data-l8-product]>.l8-grid>label:not(:has([name=regular],[name=first])){grid-column:1/-1}
  & [data-l8-product] details>.l8-grid{grid-template-columns:minmax(85px,1fr) minmax(195px,2fr)}
  & [data-l8-product] details>.l8-grid>label:not(:has([name=count],[name=unit])){grid-column:1/-1}
  & [data-l8-product]>.form-help{margin-top:4px}
  & .l8-grid>label{display:block;min-width:0;margin:0}
  & .l8-actions{gap:6px;margin-top:9px;flex-wrap:nowrap}
  & .l8-actions [role=status]:empty{display:none}
  & .form-help{font:400 10.5px/1.45 var(--a-font);color:var(--a-faint);margin:6px 0 0}
  & .l8-issue{display:block;margin:4px 0 0}
  & .l8-grid>.l8-issue{grid-column:1/-1;--refusal-gap:-5px}
  & .l8-grid>:is([data-l8-action=remove-rate],[data-l8-action=remove-product-label]){justify-self:start}
  & .builder-more{margin:6px 0 0;padding:0;border:0}
  & .card>.builder-more{margin:0}
  & .builder-more>summary{font:600 11.5px/1.45 var(--a-font);margin:0;padding:0}
  & .builder-more[open]>summary{margin-bottom:6px}
  & [data-l8-price-plan]{grid-column:1/-1;font:600 11.5px/1.45 var(--a-font);overflow-wrap:anywhere}
  & :is([data-l8-product],[data-l8-pricelist])>.builder-more[open]>summary{margin-bottom:9px}
  & :is([data-l8-product],[data-l8-pricelist]) [data-l8-id-menu]{flex-wrap:wrap}
  & :is([data-l8-product],[data-l8-pricelist]) [data-l8-list-tools]:not([hidden]){display:flex;gap:6px}
  & .builder-more>.l8-grid{margin-top:0}
  & :is([data-l8-settings],[data-lg-quote-id])>.card+.card{margin-top:8px}
  & :is([data-l8-settings],[data-lg-quote-id])>.card:has(>.builder-more){padding:8px 12px}
  & [data-l8-issue-path=payment_settings]>.builder-more[open]>summary{margin-bottom:9px}
  & [data-l8-issue-path=payment_settings] .l8-grid>.form-help{margin-top:-3px}
  & [data-l8-issue-path=payment_settings]>.builder-more>.l8-entry{margin-top:10px}
  & [data-lg-quote-id] .form-group>button.btn{margin-top:6px}
  & :is([data-insp-control$="/plans/plans"],[data-insp-control$="/prices/price-lists"],[data-insp-control$="/prices/codes"],[data-insp-control$="/payment/apple-pay"],[data-insp-control$="/payment/fallback-offer"],[data-insp-control$="/keys-and-test/publishable-key"])>.form-label,
  &:where(:not([data-l8-new])) label:has(> :is([name=plan_source],[name=identity],[name=app_api_base])),
  & [data-l8-plan-rule]:not([role=alert]){display:none}
  & .l8-choices:has(input[type=checkbox]){display:block}
  & label.l8-choice:has(input[type=checkbox]){display:flex;flex-direction:row-reverse;justify-content:space-between;align-items:center;margin:0;padding:5px 0;border-bottom:1px solid #EEF1F6;color:var(--a-ink);font:400 11.5px/1.45 var(--a-font)}
  & input[type=checkbox]{margin:0}
  & .l8-group{margin:9px 0 0}
  & .l8-group .l8-choices,& [data-insp-form=joined]{display:flex;gap:0;flex-wrap:nowrap;border:1px solid var(--a-line);border-radius:7px;overflow:hidden}
  & .l8-group label.l8-choice{flex:1;justify-content:center;padding:5px 2px;margin:0;border:0;border-radius:0;font:600 10.5px var(--a-font)}
  & select:has(+[data-choice-bar]){position:absolute;width:1px;height:1px;opacity:0;pointer-events:none}
  & select:focus-visible+[data-choice-bar]{outline:2px solid var(--a-navy);outline-offset:1px}
}
@media(max-width:900px){
  [data-builder] #l8-offer :is([data-insp-native=product-offer],[data-l8-new]) .lg-top-back>span{display:none}
}

/* T342 — saved product offer: six folds of one kind in Payment; the keys' lines and the ID check */
[data-builder] #l8-offer [data-insp-native=product-offer]{
  & [data-insp-group$="/apple-pay-domain-file-per-site"]{margin:8px 0;padding:8px 12px;border:1px solid #E1E6EE;border-radius:9px;background:white;&>summary{margin:0;font:600 11.5px/1.45 var(--a-font)}}
  & :is(.card>.builder-more,[data-insp-group$="/apple-pay-domain-file-per-site"])[open]>summary{margin-bottom:9px}
  & :is([data-l8-settings],[data-lg-quote-id])>.card{& .form-group{margin:0}& .l8-header{padding-bottom:4px}& .l8-header~*{margin-top:9px}}
  & [data-insp-control$="/payment/fallback-offer"]{margin-top:8px}
  & [data-l8-settings] .form-group+.l8-grid{margin-top:9px}
  & #l8-rates:empty{display:none}
  & [data-l8-action=remove-static-label]{justify-self:start}
  & [data-l8-key-status]{margin:4px 0 0;font:400 11.5px/1.45 var(--a-font)}
  & [data-l8-key-status]>.builder-more{margin:0;&>summary{margin:0;font-weight:400;color:inherit}}
  & .one-table[data-l8-id-check] td{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  & .table-wrapper:has(>[data-l8-id-check]){container-type:inline-size}
  & .one-table[data-l8-id-check]{
    --plan:max(32cqw,122px);--id:clamp(64px,40cqw - 58px,26cqw);
    & th{white-space:nowrap;&:first-child{width:var(--plan)}&:nth-child(2){width:var(--id)}}
    & td:last-child{overflow:visible}
    & tr:has(details){cursor:pointer}
    & tr:has([open])>td{vertical-align:top}
    & [data-l8-id-line]{display:inline-flex;max-width:100%;vertical-align:bottom;&>span{white-space:pre}&>:first-child{min-width:0;overflow:hidden;text-overflow:ellipsis}&>:last-child:not(:first-child){flex:none}}
    & .builder-more{margin:0;&>summary{margin:0;overflow:hidden;font-weight:400;color:inherit;&>span{max-width:calc(100% - 15px)}}}
    & .builder-more>div{box-sizing:border-box;width:100cqw;margin:4px 0 0 calc(-6px - var(--plan) - var(--id));padding:0 6px;white-space:normal;overflow-wrap:anywhere;cursor:auto;&>p{margin:0;font:inherit;color:inherit}}
  }
}

/* T346 — one line at Save, including the reading's own button */
[data-builder] :is([data-insp-native=lead-offer],[data-insp-native=traffic-split]) .lg-insp-host-save [data-insp-host-status],
[data-builder] #lg-offer-editor :is([data-version-line],#lg-parse-errors){
  font:600 11.5px/1.45 var(--a-font);
  &[role=alert]{color:#C0392B}
  &[role=status]{color:var(--a-muted)}
}
[data-builder] #lg-offer-editor #lg-parse-errors:not(:empty){margin-top:6px;text-align:right}

/* T356 — embedded offer controls */
[data-builder] #lg-offer-editor [data-insp-tab]:not([data-insp-tab=Partner],[data-insp-tab=Request]){
  &:not([data-insp-tab=List]) .lg-insp-control{max-width:540px}
  & .lg-offer-chip-group{flex-wrap:wrap;overflow:visible;gap:3px;font-size:11px;color:var(--a-muted)}
  & .lg-offer-chip-group b{min-width:100px;font-weight:600;white-space:nowrap}
  & .lg-offer-chip-group a{padding:5px 9px;max-width:100%;overflow-wrap:anywhere}
  & .lg-offer-chip-group a[aria-current]{background:var(--a-navy);color:white}
  & .lg-insp-control:has(.leadgen-offers-list){overflow-x:auto}
  @media(max-width:960px){& .leadgen-offers-list{min-width:960px}}
  & .leadgen-offers-list td{overflow-wrap:normal}
  & .lg-insp-group[open]>summary{margin-bottom:9px}
  & [data-insp-control$="/daily-cap"]:has(input:not(:checked)) ~ [data-insp-control$="/count"]{display:none}
  & #lg-pb-tree{max-height:240px;padding:2px}
  & .lg-pb-node{gap:4px;font-size:11.5px;white-space:nowrap}
  & .lg-pb-selected{background:var(--a-tint);outline-color:var(--a-navy)}
  & .lg-pb-children{margin-left:6px;padding-left:3px}
  & .lg-pb-node-label{display:block;flex:1 1 30px;min-width:0;padding-inline:0;text-align:left;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:11.5px}
  & .lg-pb-path-tail{display:none}
  & .lg-pb-node:is(:hover,.lg-pb-selected,:focus-within)+.lg-pb-path-tail{display:block;padding:3px 5px;white-space:normal;overflow-wrap:anywhere;font:400 10.5px var(--a-font)}
  & .lg-pb-badge{white-space:nowrap;flex:none;padding:0 4px}
  & .lg-pb-caret[disabled]{display:none}
  & .lg-pb-node-actions{flex:none}
  & :is(.lg-pb-node-actions button,#lg-link-reply-values .macro-chip,#lg-test-chips .macro-chip){min-width:0;min-height:0;padding:5px;border-radius:7px;font:600 11.5px/1.4 var(--a-font)}
  & :is(#lg-link-reply-values,#lg-test-chips) .macro-chip{padding-inline:12px}
  /* The action row supplies its own gap, including inside an open fold. */
  & #lg-pb-editor .lg-pb-editor-actions>button.btn{margin-top:0}
  @media(max-width:540px){
    & .lg-pb-node{gap:2px;padding-inline:1px}
    & .lg-pb-node-words{gap:3px}
    & .lg-pb-icon{min-width:0;padding-inline:1px}
    & .lg-pb-badge{padding-inline:1px}
    & :is(.lg-pb-badge-mapped,.lg-pb-badge-note){border-inline:0}
    & .lg-pb-children{margin-left:2px;padding-left:0}
    & .lg-pb-editor-actions,& .lg-insp-buttons:has([data-insp-action=p17-offer-schema]){display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
    & [data-insp-action=p17-offer-schema]:first-child{grid-column:1/-1}
  }
  & .lg-pb-badge-mapped{color:#1F8A5B;background:#E3F4EC;border-color:#E3F4EC}
  & .lg-pb-badge-note{color:#8A5A00;background:#FBF1DC;border-color:transparent}
  & .lg-pb-badge-error{color:#C0392B;background:white;border-color:#E4E8EF}
  & #lg-pb-editor details p[class="form-help"]:not([hidden],[data-pb-freetext-note],[data-pb-valuemap-empty],[data-pb-date-invalid-note],[data-pb-outputformat-invalid-note],[data-pb-outputformat-type-note],[data-pb-default-loose],[data-pb-fallback-loose],:has(.lg-pb-chip)){display:none}
  & #lg-pb-editor [data-pb-panel]{margin-top:9px}
  & .lg-pb-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
  & :is(.lg-pb-grid,.lg-pb-grid-2)>*{min-width:0}
  & textarea.form-textarea{width:100%;padding:6px 8px;border-radius:7px;font:400 11.5px/1.4 var(--a-font)}
  & [data-pb-open-test],& fieldset:has(#lg-cap-fallback-search) legend{display:none}
  & .card:has(>#lg-region-rows)>.card-header,& [data-region-scope-help],& [data-region-order-help]{display:none}
  & [data-pb-answer-mapped] .alert-warning{padding:5px 8px;background:#FBF1DC;color:#8A5A00;font-size:11.5px}
  & .lg-pb-issue{overflow-wrap:anywhere;font-size:11.5px}
  & [data-insp-action="p17-offer-test-visit"]{background:white;color:var(--a-navy);border-color:var(--a-line)}
  & [data-insp-control$="/test/run"]>.form-label,& [data-test-env-help]+.form-help{display:none}
  & .toolbar-search>label{display:block;margin:0 0 3px;font:600 10.5px/1.45 var(--a-font);text-transform:none;letter-spacing:normal}
  & #lg-test-results>.form-label{margin-top:9px}
  & .lg-test-grid>*{min-width:0}
  & #lg-test-chips{gap:4px}
  & #lg-test-chips .macro-chip{overflow-wrap:anywhere}
}
[data-builder] #lg-offer-modal{
  & [data-placement-remove]{flex:none;white-space:nowrap}
  & #lg-offer-modal-status:empty{display:none}
  & #lg-offer-form>fieldset{margin-bottom:9px}
  & .lg-mode-description{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
}

/* T294 — lead offer, Facebook click event */
[data-builder] #lg-offer-editor [data-insp-tab=Partner]>.lg-insp-group{
  max-width:540px;
  &>summary{font:600 11.5px/1.45 var(--a-font)}
  &>summary:focus-visible{outline-offset:1px!important}
  & .lg-insp-control:has(>.lg-insp-toggle){margin-top:4px}
  & .lg-insp-toggle{display:flex;flex-direction:row-reverse;justify-content:space-between;align-items:center;margin:0;padding:5px 0;border-bottom:1px solid #EEF1F6}
  & .lg-insp-toggle .form-label{margin:0;color:var(--a-ink);font:400 11.5px/1.45 var(--a-font)}
  & .lg-insp-toggle input::before{content:none}
  & [data-insp-control$="/facebook-status"]>:not(.form-label){font:400 11.5px/1.45 var(--a-font)}
  & :is([data-insp-control$="/value-multiplier"],[data-insp-control$="/fixed-value-per-click"]){
    & input{width:50%}
    & input+.form-help{margin:0 0 0 4px;white-space:nowrap}
  }
}

/* T292 — lead offer, Card before its fold */
[data-builder] :is(#lg-offer-editor [data-insp-tab=Card]>.lg-insp-control,#lg-test-results){
  max-width:540px;margin:9px 0 0;
  &[data-insp-control$="/insert-a-value-into-the-link"]>.form-label{display:none}
  & #lg-link-values-label{display:block}
  & textarea{display:block;min-height:0;padding:6px 8px;border-radius:7px;font:400 11.5px/1.4 var(--a-font)}
  & .lg-pb-actions-row{display:flex;flex-wrap:wrap;gap:6px;margin:0;padding:0}
  & .macro-chips{gap:4px;margin:6px 0 0}
  & .macro-chip{padding:2px 8px;border:1px solid var(--a-line);border-radius:7px;background:white;color:var(--a-navy);font:600 10.5px/1.4 var(--a-font)}
}

/* T288 — lead offer, Partner, the open settings */
[data-builder] :is(#lg-offer-editor [data-insp-tab=Partner]>.lg-insp-control,#lg-offer-form){
  max-width:540px;margin:9px 0 0;
  & fieldset{margin:0}
  & fieldset:has([name=auction_mode]){display:flex;flex-wrap:wrap;gap:0}
  & label:has([name=auction_mode]){flex:1 1 auto;justify-content:center;margin:0;padding:3px 2px;border-color:var(--a-line);border-left-color:#EEF1F6;border-right-width:0;border-radius:0;color:var(--a-muted);font:600 10.5px/16.8px var(--a-font);white-space:nowrap}
  & label:has([name=auction_mode])::after{content:none}
  & legend+label:has([name=auction_mode]){border-left-color:var(--a-line);border-radius:7px 0 0 7px}
  & label:has(#lg-edit-mode-2,#lg-offer-mode-2){border-right-width:1px;border-radius:0 7px 7px 0}
  & label:has([name=auction_mode]:checked){color:white}
  & [data-placement-remove]{color:#C0392B}
  & .lg-placement-row{flex-wrap:wrap}
  & .lg-placement-row>input{flex:1 1 0;width:0;min-width:0}
  & [data-placement-needs-value-hint]{flex:0 0 100%}
  & label:has([name=placement_default]){margin:0;padding:5px 12px;border-radius:7px;font:600 11.5px/1.4 var(--a-font)}
  & label:has([name=placement_default]:checked){background:var(--a-tint);border-color:var(--a-line);color:var(--a-navy)}
}

/* T287 — lead offer, Reading the reply */
[data-builder] #lg-offer-editor .lg-insp-group:has(#lg-parse-rows){
  & [data-insp-control$="/where-the-list-of-cards-is"]>.form-label,& .card>.card-header{display:none}
  & .card{max-width:540px;padding:0;border:0}
  & [data-insp-control]{margin:0}
  & .card>.form-help,& #lg-parse-chips .form-help{margin:0}
  & .form-group,& .lg-parse-row{display:block;margin:9px 0 0}
  & .lg-parse-row .form-label{display:block;margin:0 0 3px}
  & h4.form-label{margin:9px 0 3px}
  & .modal-actions{margin:9px 0 0;padding:0}
  &[open]>summary{margin-bottom:6px}
}

/* T133 */
[data-builder] #lg-quote-editor [data-funnel-col] :is(.lg-col-meta,.lg-col-actions)[hidden]{display:none}
[data-builder] #lg-quote-editor .lg-col-title-row .lg-badge-ab{cursor:default}
[data-builder] #lg-quote-editor [data-funnel-name]{min-width:36px}
[data-builder] #lg-quote-editor .lg-kebab-btn[data-funnel-kebab]{flex:none;display:inline-flex;align-items:center;justify-content:center;width:auto;height:auto;margin:0;padding:2px 7px;border:1px solid var(--a-line);border-radius:7px;background:#fff;color:var(--a-navy);font:600 11.5px/1.45 var(--a-font)}
[data-builder] #lg-quote-editor [data-board-guard] .lg-board-guard-panel{width:360px;border-radius:9px}
[data-builder] #lg-quote-editor [data-board-guard] .lg-board-guard-head{padding:10px 12px;border-bottom:1px solid #EEF1F6}
[data-builder] #lg-quote-editor [data-board-guard] h3{margin:0;color:var(--a-ink);font:700 13px/1.45 var(--a-font);overflow-wrap:anywhere}
[data-builder] #lg-quote-editor [data-board-guard] .lg-board-guard-body{display:grid;gap:6px;padding:10px 12px;max-height:60vh;overflow:auto}
[data-builder] #lg-quote-editor [data-board-guard] .lg-guard-blocker{display:block;margin:0;padding:0;border:0;border-radius:0;background:none;color:var(--a-ink);font:400 11.5px/1.45 var(--a-font);overflow-wrap:anywhere}
[data-builder] #lg-quote-editor [data-board-guard][data-refused] .lg-guard-blocker{color:#C0392B;font-weight:600}
[data-builder] #lg-quote-editor [data-board-guard] .lg-board-guard-foot{gap:6px;padding:10px 12px;background:#fff}
[data-builder] #lg-quote-editor :is([data-board-guard],[data-funnel-settings]) .btn{min-height:0;margin:0;padding:5px 12px;border-radius:7px;font:600 11.5px/1.45 var(--a-font)}
[data-builder] #lg-quote-editor [data-board-guard] .btn-danger{border:1px solid var(--a-line);background:#fff;color:#C0392B}
[data-builder] #lg-quote-editor [data-insp-entry=fn-board] [data-insp-tab="Settings"]:not(:has(.lg-board-shell)),[data-builder] #lg-quote-editor [data-insp-entry=fn-board] [data-insp-tab="Name"]:not(:has(.lg-board-shell)){box-sizing:border-box;max-width:290px;margin:14px auto;padding:10px 12px;border:1px solid var(--a-line);border-radius:9px;background:#fff}
[data-builder] #lg-quote-editor [data-insp-entry=fn-board] [data-insp-tab="Settings"] :is(.lg-insp-control,[data-insp-widget-slot],[data-funnel-settings],.lg-board-guard-panel,.lg-fsettings-body){overflow:visible}
[data-builder] #lg-quote-editor [data-insp-entry=fn-board] [data-insp-tab="Settings"] .lg-insp-control{margin:0;padding:0;border:0}
[data-builder] #lg-quote-editor [data-insp-entry=fn-board] [data-insp-tab="Settings"] .lg-board-guard-panel{width:auto;max-width:none;border:0;border-radius:0;overflow:visible}
[data-builder] #lg-quote-editor [data-funnel-settings] .lg-board-guard-head{padding:0 0 6px;border-bottom:1px solid #EEF1F6}
[data-builder] #lg-quote-editor [data-funnel-settings] h3{margin:0;color:var(--a-ink);font:700 13px/1.45 var(--a-font);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[data-builder] #lg-quote-editor [data-funnel-settings] .lg-fsettings-body{max-height:none;padding:0;overflow:visible}
[data-builder] #lg-quote-editor [data-funnel-settings] .form-group{margin:9px 0 0}
[data-builder] #lg-quote-editor [data-funnel-settings] .form-label{display:block;margin:0 0 3px;color:var(--a-muted);font:600 10.5px/1.45 var(--a-font);letter-spacing:normal;text-transform:none}
[data-builder] #lg-quote-editor [data-funnel-settings] :is(.form-input,.form-select){box-sizing:border-box;width:100%;height:auto;min-height:0;margin:0;padding:6px 8px;border:1px solid #E1E6EE;border-radius:7px;font:400 11.5px/1.45 var(--a-font)}
[data-builder] #lg-quote-editor [data-funnel-settings] .form-select{padding-right:22px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[data-builder] #lg-quote-editor #lg-auction-rules{display:inline-block;margin-top:6px;color:#2A5D93;font:600 11.5px/1.45 var(--a-font)}
[data-builder] #lg-quote-editor #lg-auction-rules[hidden]{display:none}
[data-builder] #lg-quote-editor [data-fs-fold]{overflow:visible;margin:9px 0 0;padding:0;border:0;border-top:1px solid #EEF1F6;background:none}
[data-builder] #lg-quote-editor [data-fs-fold]>summary{display:flex;align-items:center;gap:6px;margin:4px -4px 0;padding:4px;color:var(--a-ink);font:600 11.5px/1.45 var(--a-font);list-style:none;cursor:pointer}
[data-builder] #lg-quote-editor [data-fs-fold]>summary::-webkit-details-marker{display:none}
[data-builder] #lg-quote-editor [data-fs-fold]>summary::before{content:none}
[data-builder] #lg-quote-editor [data-fs-fold]>summary::after{content:"▸";color:#6B7688;font-size:10px}
[data-builder] #lg-quote-editor [data-fs-fold][open]>summary::after{content:"▾"}
[data-builder] #lg-quote-editor [data-fs-set]{margin-left:auto;color:var(--a-faint);font:400 10.5px/1.45 var(--a-font)}
[data-builder] #lg-quote-editor [data-funnel-settings] .lg-check{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0;padding:6px 0;border-bottom:1px solid #EEF1F6;color:var(--a-ink);font:400 11.5px/1.45 var(--a-font)}
[data-builder] #lg-quote-editor [data-fs-fold]>.lg-check:last-child{border-bottom:0}
[data-builder] #lg-quote-editor [data-funnel-settings] .lg-check input{flex:none;margin:0}
[data-builder] #lg-quote-editor [data-fs-picture]{margin-top:9px}
[data-builder] #lg-quote-editor [data-fs-picture] .lg-insp-buttons{display:flex;flex-wrap:wrap;gap:4px;margin:0}
[data-builder] #lg-quote-editor [data-fs-picture] .lg-insp-buttons .btn{padding:5px 12px;border:1px solid var(--a-line);background:#fff;color:var(--a-navy);white-space:nowrap}
[data-builder] #lg-quote-editor [data-fs-picture] img.lg-media-thumb{display:block;max-width:100%;margin:0 0 6px;border-radius:7px}
[data-builder] #lg-quote-editor [data-fs-picture] img.lg-media-thumb[hidden],[data-builder] #lg-quote-editor [data-fs-picture] p:empty{display:none}
[data-builder] #lg-quote-editor [data-fs-picture] [role=status]{margin:6px 0 0;color:var(--a-faint);font:400 10.5px/1.45 var(--a-font)}
[data-builder] #lg-quote-editor [data-funnel-settings] .lg-board-guard-foot{--refusal-gap:0px;display:flex;flex-wrap:wrap-reverse;align-items:center;justify-content:flex-end;gap:6px;margin-top:10px;padding:10px 0 0;border-top:1px solid #EEF1F6;background:#fff}
[data-builder] #lg-quote-editor [data-funnel-settings] [data-fs-error]{margin:3px 0 0}
[data-builder] #lg-quote-editor [data-funnel-settings] .lg-board-guard-foot [data-fs-error]{flex:0 1 auto}
[data-builder] #lg-quote-editor [data-funnel-settings] .lg-board-guard-foot>span{display:flex;flex:none;gap:6px}
[data-builder] #lg-quote-editor [data-insp-entry=fn-board] [data-insp-tab="Name"] .lg-insp-control:has([data-ref-copy]){display:flex;align-items:center;gap:6px;margin:0;color:var(--a-faint)}
[data-builder] #lg-quote-editor [data-insp-entry=fn-board] [data-insp-tab="Name"] .lg-insp-control:has([data-ref-copy])>.form-label{flex:none;margin:0;color:var(--a-faint);font-weight:400}
[data-builder] #lg-quote-editor [data-insp-entry=fn-board] [data-insp-tab="Name"] .lg-insp-control:has([data-ref-copy])>[data-insp-widget-slot]{display:flex;flex:1;align-items:center;gap:6px;min-width:0}
[data-builder] #lg-quote-editor [data-insp-entry=fn-board] [data-insp-tab="Name"] [data-ref-code]{flex:1;min-width:0;overflow:hidden;color:var(--a-faint);font:400 10.5px/1.45 var(--a-font);text-overflow:ellipsis;white-space:nowrap}
[data-builder] #lg-quote-editor [data-insp-entry=fn-board] [data-insp-tab="Name"] [data-ref-copy]{flex:none;min-height:0;margin:0;padding:5px 12px;border:1px solid var(--a-line);border-radius:7px;background:#fff;color:var(--a-navy);font:600 11.5px/1.45 var(--a-font)}
[data-builder] #lg-quote-editor [data-insp-entry=fn-board] [data-insp-tab="Name"] .lg-insp-toggle .form-label{min-width:0;overflow-wrap:anywhere}
[data-builder] #lg-quote-editor [data-board-guard] .btn-danger:is(:hover,:active){border-color:var(--a-line);background:#fff;box-shadow:none}
[data-builder] #lg-quote-editor [data-board-guard][data-again] .btn-danger{color:var(--a-navy)}
[data-builder] #lg-quote-editor .lg-guard-name{display:inline-block;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;vertical-align:bottom}
/* Logic uses the same short rows and field spacing as Routing rules. */
[data-builder] #lg-quote-editor :is([data-l7-inline],[data-l1-vars]){
  min-width:0;font:400 11.5px/1.45 var(--a-font);color:var(--a-ink);
  & [hidden]{display:none!important}
  & :is(.btn,button){font:600 11.5px/1.45 var(--a-font);border-radius:7px}
  & :is(.btn-danger,[data-l7-remove],[data-l1-chain] .btn,[data-l1-calc-body] td button){color:#C0392B}
  & :is(label,legend,.form-label,[data-l7-cell-label]){font:600 10.5px/1.45 var(--a-font);color:var(--a-muted);margin:0}
  & :is(input:not([type=checkbox],[type=hidden]),select,textarea){width:100%;min-width:0;box-sizing:border-box;padding:6px 8px;min-height:30px;font:400 11.5px/16px var(--a-font);border:1px solid #E1E6EE;border-radius:7px}
  & select{padding-right:24px}
  & label>:is(input:not([type=checkbox]),select,textarea){display:block;margin:3px 0 0}
  & .table-actions{display:flex;align-items:center;flex-wrap:wrap;gap:6px;margin:0}
  & :is([data-l1-status],[data-l7-status]):not(:empty){margin:6px 0 0;font-size:11.5px}
  & :is([data-l1-status],[data-l7-status],.form-error):empty{display:none}
  & :is([data-l7-fields],[data-l1-calc-editor],[data-l1-timer-editor])>.table-actions{margin-top:8px}
  & :is([data-l7-fields],[data-l1-calc-editor],[data-l1-timer-editor])>.table-actions .btn-primary{margin-left:auto}
}
[data-builder] #lg-quote-editor [data-l7-inline]{
  & .table-wrapper{overflow:visible}
  & :is([data-l7-table],[data-l7-rows],[data-l7-parts]){display:block;width:100%;margin:0}
  & :is([data-l7-caption],[data-l7-table]>thead){display:none}
  & [data-l7-table] tr{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;margin-bottom:6px;padding:8px 10px;border:1px solid #E4E8EF;border-radius:8px;background:white}
  & [data-l7-table] td{display:block;min-width:0;padding:0;border:0;overflow-wrap:anywhere}
  & [data-l7-summary]{display:grid;grid-template-columns:1fr auto;gap:2px 8px;width:100%;border:0;background:none;padding:0;text-align:left;white-space:normal}
  & [data-l7-summary] b{font:700 12px/1.45 var(--a-font);color:var(--a-ink)}
  & [data-l7-summary] small{grid-row:2;font:400 10.5px/1.45 var(--a-font);color:var(--a-muted)}
  & [data-l7-summary]::after{content:'›';grid-area:1/2/3/3;align-self:center}
  & [data-l7-summary][aria-expanded=true]::after{transform:rotate(90deg)}
  & [data-l7-rule] td:not(:first-child){display:grid;gap:6px;align-content:start}
  & [data-l7-cell-label]{display:block}
  & [data-l7-params]:empty,& [data-l7-show-when]:empty,& [data-l7-saved-popup]:empty{display:none}
  & [data-l7-show-when]{display:flex;align-items:center;flex-wrap:wrap;gap:6px}
  & :is([data-l7-params],[data-l7-show-when])>.form-help{font:400 10.5px/1.45 var(--a-font);margin:0}
  & #lg-l7-cond{flex:0 0 100%;min-width:0;margin-top:6px}
  & #lg-l7-cond>.table-actions{margin-top:8px;justify-content:flex-end}
  & [data-l7-screens] summary{cursor:pointer;padding:6px 8px;border:1px solid #E1E6EE;border-radius:7px;font:600 11.5px/1.45 var(--a-font)}
  & [data-l7-screens]>div{max-height:min(260px,40vh);overflow:auto;overscroll-behavior:contain;padding:0 6px}
  & [data-l7-screens] label{display:flex;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid #EEF1F6;color:var(--a-ink);font:400 11.5px/1.45 var(--a-font)}
  & [data-l7-screens] input{order:1;flex:none;margin-left:auto}
  & [data-l7-remove]{justify-self:end}
  & [data-l7-parts] tr{grid-template-columns:repeat(auto-fit,minmax(min(190px,100%),1fr));background:#F7F9FC}
}
[data-builder] #lg-quote-editor [data-insp-tab=Opens] [data-l7-rule]>td:nth-child(n+3):not(:last-child),
[data-builder] #lg-quote-editor [data-insp-tab=When] [data-l7-rule]>td:is(:nth-child(2),:nth-child(4),:nth-child(5)),
[data-builder] #lg-quote-editor [data-insp-tab=Where] [data-l7-rule]>td:is(:nth-child(2),:nth-child(3)){display:none}
[data-builder] #lg-quote-editor [data-l1-vars]{
  container-type:inline-size;padding:0;border:0;box-shadow:none;
  & .card-title{margin:0 0 6px;font:700 12px/1.45 var(--a-font)}
  & [data-l1-ready] summary{padding:8px 0;cursor:pointer;font-weight:600;border-bottom:1px solid #EEF1F6}
  & :is([data-l1-row],.l1-columns){padding:7px 0;gap:8px;font-size:11.5px}
  & .l1-columns{font:600 10.5px/1.45 var(--a-font);background:none;color:var(--a-muted)}
  & [data-l1-row]>.table-actions{justify-content:flex-end}
  & [data-l1-row]>.table-actions .btn{padding-inline:8px}
  & [data-l1-calc-body] .lg-rb-row>:is(.lg-rb-field,.lg-rb-op),& .lg-rb-val :is(input,select){width:0;min-width:0;border-radius:5px}
  & [data-l1-calc-body] .lg-rb-row>.btn-danger{border:none;background:none;padding-inline:4px}
  & [data-l1-calc-body] .lg-rb-row .lg-rb-vtype{flex:0 0 82px}
  & [data-l1-calc-body] .lg-rb-advanced{margin-top:6px}
  & [data-l1-calc-body] [data-l1-if-cond]>strong{display:block;margin-bottom:4px}
  & [data-l1-calc-body] [data-l1-if-cond] .lg-rb-sentence{opacity:1}
  & [data-l1-row]>label{display:grid;grid-template-columns:minmax(0,1fr);min-width:0}
  & [data-l1-row]>label>span:first-child{display:none}
  & [data-l1-row]>label:has(select){position:relative}
  & [data-l1-selection]{pointer-events:none}
  & [data-l1-row]>label>select{position:absolute;inset:0;height:100%;margin:0;cursor:pointer;background:none;color:transparent;border-color:transparent}
  & [data-l1-row]>label>select option{color:var(--a-ink)}
  & [data-l1-selection]{padding:6px 24px 6px 8px;font:400 11.5px/16px var(--a-font);color:var(--a-ink);border:1px solid #E1E6EE;border-radius:7px;overflow-wrap:anywhere}
  & [data-l1-selection]::after{content:'▾';position:absolute;right:8px;color:var(--a-muted)}
  & select:focus-visible+[data-l1-selection]{outline:2px solid var(--a-navy)}
  & [data-l1-save]{display:block;margin:12px 0 0 auto}
  & :is([data-l1-calc-editor],[data-l1-timer-editor]){display:grid;grid-column:1/-1;gap:10px;min-width:0;padding:12px;margin:6px 0;border:1px solid #E4E8EF;border-radius:9px;box-shadow:none}
  & :is([data-l1-calc-body],[data-l1-chain],[data-l1-operand],fieldset){display:grid;gap:8px;min-width:0;border:0;padding:0;margin:0}
  & :is([data-l1-calc-body],[data-l1-chain],[data-l1-operand],fieldset)>*{min-width:0}
  & [data-l1-calc-body] :is(.lg-list-row,[data-l1-then],[data-l1-else]){display:flex;flex-wrap:wrap;align-items:end;gap:8px;padding:0;margin:0}
  & [data-l1-calc-body] :is(.lg-list-row>label,[data-l1-operand],[data-l1-then]>label,[data-l1-else]>label){flex:1 1 180px;min-width:0}
  & [data-l1-calc-body] :is([data-l1-then],[data-l1-else])>strong{flex-basis:100%;font:600 10.5px/1.45 var(--a-font);color:var(--a-muted)}
  & [data-l1-calc-body] :is([data-l1-then],[data-l1-else])>select{flex:2 1 210px}
  & [data-l1-calc-body] button{justify-self:start}
  & [data-l1-calc-body] :is(td,th){padding:4px;white-space:normal;overflow-wrap:anywhere}
  & [data-l1-calc-body] :is(td,th):last-child{width:84px}
  & :is([data-l1-expression],[data-l1-calc-example]){margin:0;overflow-wrap:anywhere}
  & [data-l1-bar]{display:flex;border:1px solid #E4E8EF;border-radius:7px;margin-top:3px}
  & [data-l1-bar] button{flex:1 0 auto;padding:5px 8px;border:0;background:none;border-radius:6px;color:var(--a-muted);font:600 10.5px/16px var(--a-font);white-space:nowrap}
  & [data-l1-bar] button[aria-pressed=true]{background:var(--a-navy);color:white}
  & [data-l1-bar]+select{display:none}
  & label{min-width:0}
  & .lg-rb-val select{min-width:0;text-overflow:ellipsis}
  & .lg-rb-sentence{font:400 11.5px/1.45 var(--a-font);margin:4px 0 6px}
  @container (max-width: 510px){
    & [data-l1-bar]{display:none}
    & [data-l1-bar]+select{display:block;margin-top:3px}
    & .l1-columns{display:none}
    & [data-l1-row]{grid-template-columns:repeat(2,minmax(0,1fr))}
    & [data-l1-row]>:nth-child(3){grid-column:1/-1}
    & :is([data-l1-ready],[data-l1-answers]) [data-l1-row]{grid-template-columns:minmax(0,1fr);gap:5px}
    & [data-l1-row]>label,& [data-l1-example]::before{font:600 10.5px/1.45 var(--a-font);color:var(--a-muted)}
    & [data-l1-row]>label>span:first-child{display:block;margin-bottom:3px}
    & [data-l1-example]::before{content:'Example';display:block}
    & [data-l1-row]>.table-actions{justify-content:flex-start}
    & .lg-rb-row>.lg-rb-val{flex:1 1 calc(100% - 68px)}
    & .lg-rb-row>.lg-rb-val:has(.lg-rb-vtype) {flex:1 1 100%}
    & .lg-rb-row>.btn-danger{order:-1}
    & .lg-rb-row>:is(.lg-rb-field,.lg-rb-op){order:-2}
    & .lg-rb-row>.lg-rb-op{flex-basis:90px}
  }
}
[data-header-save] :is([data-l11-save],[data-l12-save],#lg-save-allocations,[data-funnel-settings-save]){display:none!important}
[data-builder] #lg-quote-editor [data-funnel-settings] [data-engine-way]{display:table;margin:6px 0 0 auto!important;border:1px solid var(--a-line)!important;background:#fff;color:var(--a-navy)}
[data-builder] #lg-quote-editor [data-insp-entry=fn-board]:has(:is([data-insp-tab="Settings"],[data-insp-tab="Name"]):not([hidden])){display:flow-root;background:var(--a-bg)}
@media(max-width:900px){
 [data-builder] #lg-quote-editor [data-insp-entry=fn-board] [data-insp-tab="Settings"]:not(:has(.lg-board-shell)),[data-builder] #lg-quote-editor [data-insp-entry=fn-board] [data-insp-tab="Name"]:not(:has(.lg-board-shell)){max-width:none;margin:0;border-width:0 0 1px;border-radius:0}
}
`;

// Form-help is also used for actual data (including an auction's IF clause).
// Match only the instructional copy in shared forms. Keep warnings as compact
// facts and leave records, errors, labels, actions and live regions alone.
const builderHints: ReadonlyArray<[string, string]> = [
  ["Dates are in UTC.", "UTC"],
  ["Branding is edited in", ""], ["The same condition builder", ""],
  ["The number in Meta Events Manager", "Meta pixel ID"],
  ["Back returns to", ""], ["The mark that travels", ""], ["Your own image, from", "Default · Dot"],
  ["Independent of the main", ""], ["Must include {n}", "Required · {n} seconds"],
  ["Choose a template to preview", ""], ["Forks the current variant", "New A/B variant"],
  ["The gap between one answer", ""], ["The space inside the card", ""], ["The space above and below", ""],
  ["A link word fills", "Empty answers only · Excludes hidden typing"], ["Back goes to", ""],
  ["Show this screen only when", ""], ['The value of the "A/B version name', ""],
  ["Choose a box above", "No selection"],
  ["No traffic tags used", "No traffic tags"],
  ["Letters, digits, underscore", "1–64 characters · A–Z, a–z, 0–9, _, - · Other characters → -"],
  ["1 = highest priority", "1 highest · 100 lowest"], ["Only hosts on the site allowlist", "Allowed hosts only"],
  ["Derived from the conditions", ""], ["Sources: answer fields", ""],
  ["Turn the funnel on for a site", "Active site required"],
  ["Place typed-answer questions", "No typed answers"], ["Place screens on", "No screens"],
  ["Add a funnel to the board", "No versions"], ["Separate URL parameter names", "Comma-separated · msclkid"],
  ["Send events and update", "Events & profiles"], ["Send events to the Facebook", "Pixel events"],
  ["Send events to your Google", "Collection address"], ["Update a contact and send", "Contact & event"],
  ["Create an app account", "Account, answers, checkout & password"],
  ["Every time a visitor clicks this offer", "Every click · Pixel + server · Shared event ID · Bid × multiplier or fixed value"],
  ["Revenue does not depend on this switch", "Facebook only · All CPC clicks count as revenue"],
  ["From Meta Events Manager → Test events", "Test events count in Meta · Clear after testing"],
  ["Required — two offers", "Unique provider feed ID required"],
  ["These values feed the SAME runtime", "Live auction defaults"],
  ["Production runs ask for", "Confirmation required"],
  ["At most one enabled root", "One active root per site"],
  ["The first placement becomes", "First placement · Default"],
  ["Cap amount / timezone", "Cap, time zone & count"],
  ["At least one placement", "One placement required"],
  ["Add (or enable) participating", "No active offers"],
  ["The full winner logic", ""], ["Fill in the New split fields", ""],
  ["Enter a sample session", ""],
  ["Create a Section to build", ""], ["Create an Auction to", ""],
  ["Changing how it gets a price", ""], ["Every funnel starts", ""],
  ["What a visitor sees on this", ""], ["The value sent with each", ""],
  ["When set, every click", ""], ["To test: set the test event", ""],
  ["The link can use", ""],
  ["Split shared-page traffic", "Total · 100%"], ["Show a different section based", "First match wins"],
  ["The JSON key.", ""], ["Free text: the value-map", ""], ["Text that is too long", ""],
  ["A value the map misses", ""], ["Optional for text fields", ""], ["Typed by the field", ""],
  ["Stored as the transform", ""], ["A group of nested fields", ""], ["Computed and split-string", ""],
  ["The multi-select answer", ""], ["Item objects ride", ""], ["The computed value is", ""],
  ["Copies that field", ""], ["Inputs always match", ""], ["Maps the provider", ""],
  ["The generated form", ""], ["The stored field", ""], ["The full schema object", ""],
  ["Map the CSV columns", ""], ["One input per answer", ""], ["Runs server-side", ""],
  ["Build the provider", ""], ["Builds the payload", ""], ["Click a chip to", ""],
  ["The look of both", ""], ["No extra fields", ""],
  ["The funnel's page background", ""], ["The header logo", ""], ["A row or grid", ""],
  ["A preset is", ""], ["Author paragraph", ""], ["Bottom-of-page block", ""],
  ["Free text and company", ""], ["How the results page", ""], ["Individually placed", ""],
  ["Per-location advert", ""], ["Placeable call/link", ""], ["Shows visitors how", ""],
  ["Sits at the bottom", ""], ["The redirect banner", ""], ["Or generate an AI", ""],
  ["Exact sizes for the", ""], ["Display sets headline", ""], ["Field height, padding", ""],
  ["Or pick a color from", ""], ["Three independent looks", ""], ["Custom colors skip", ""],
  ["A default pre-selects", ""], ["Add a component from", ""], ["Any color, not just", ""],
  ["Where the logo sits", ""], ["A link takes precedence", "Link overrides phone"],
  ["Everywhere except the footer", ""], ["The text that opens", ""], ["Beside the progress bar puts", ""],
  ["The words on the button", ""], ['Use "Show progress bar', ""], ["Aligns the progress unit", ""],
  ["Applies to every gap", ""], ["Fill-ins: {brand}", "{brand} · Offer name / {n} · Seconds left"],
  ['"Logo on a bar" shows', ""], ["The animation-only screen", ""],
  ["Relocated from the funnel", ""],
  ["Pick a quote, funnel", ""], ["Maps ONLY the canonical", "Carrier fields → Banner slots"],
  ["Shown on every card", "Default · VIEW MY RATE"], ["The pill on the top card", "Default · BEST MATCH FOR YOU"],
  ["The funnel's own rules", "Funnel rules first"],
  ["Hold Ctrl/Cmd to", "Multi-select · Ctrl / ⌘"], ["Create a funnel", ""],
  ["The text is kept", ""], ["Shown when Continue", ""], ["These makes show", ""],
  ["How answering advances", ""], ["Inherit follows", ""], ["For developers.", ""],
  ["Turn this on when", ""], ["Each question answers", ""], ["Where the slider starts", ""],
];

// These hints have their own script hooks. Retain each element and any
// following live status, replacing just its static text.
const panelHints: Record<string, string> = {
  'class="alert alert-warning" role="note" data-l6-no-steps hidden': 'No named steps · Default bar “Progress”',
  'class="lg-region-note lg-hidden" id="lg-tpl-progress-numbered-note"': "Step labels required",
  'class="form-help" id="l12-test-validity"': "7 days",
  "data-l7-empty hidden": "No pop-up rules",
  "data-colour-record-note": "Funnel theme · Colour links",
};

// r6-p16/page emits a complete main, without the screen host. Give these
// bookmarks the same form sheet, Rules grid, table and tabs as the opened pages.
// Picker text and names here are already HTML-escaped by the renderer.
function standaloneForm(html: string, entry: string): string {
  const rules = entry === "scr-funnel-offer-rules" && !html.includes('id="p16-rule"');
  const content = html
    .replace('data-p16-screen=', `data-insp-entry="${entry}" data-p16-screen=`)
    .replace('<h1>Funnel eligibility and redirect rules</h1>', `<h1>${FUNNEL_RULES}</h1>`)
    .replace(/(<main [^>]+>)(.*?)<h1>([^<"]+)<\/h1>/, (_, main, back, heading) =>
      main + '<header class="builder-head">' + back.replace('<a ', '<a class="builder-crumb" ')
      + '<h1 title="' + heading + '">' + heading + '</h1></header><div class="card"' + (rules ? ' data-insp-tab="Rules"' : '') + '>')
    .replace('</main>', '</div></main>')
    .replace(/<select [^>]*data-picker=[^>]*>[\s\S]*?<\/select>/g, picker => {
      const name = /<option [^>]* selected>([^<"]*)</.exec(picker)?.[1];
      return name ? picker.replace('<select ', () => `<select data-personal-list title="${name}" `) : picker;
    })
    .replaceAll('<table class="table">', '<table class="table one-table">')
    .replace(/<nav class="table-actions">.*?<\/nav>/, nav =>
      nav.replace('table-actions', 'studio-tabs').replaceAll('<a ', '<a class="studio-tab" '))
    .replace(/<div class="table-actions">(?=<button [^>]*aria-pressed=)/g, '<div class="lg-bar">')
    .replace('>Open the part to edit ›</a>', '>Edit part ›</a>')
    .replace('>Open the lead offer’s test panel ›</a>', '>Test offer ›</a>')
    .replace(/<div class="form-label">([^<]+)<\/div>/g, (element, name) =>
      Object.hasOwn(standaloneLabels, name) ? `<div class="form-label">${standaloneLabels[name]}</div>` : element);
  const page = rules ? content.replace(/(<tr><td>[^<]*<\/td>)<td>([^<"]*)<\/td>/g,
    '$1<td><span class="rule-name" title="$2">$2</span></td>') : content;
  return `<style>${formStyles}
[data-builder] main.p16[data-p16-screen]{
  padding:8px;background:var(--a-bg);min-height:100dvh;
  & .builder-head{border:0;border-radius:9px;margin-bottom:8px}
  & .builder-head h1{margin:0;white-space:nowrap}
  & .card:not([data-insp-tab]){
    display:grid;grid-template-columns:minmax(0,1fr);gap:9px;
    & :is(.form-group,label:has(>select),.studio-tabs){margin:0}
    & .form-label{margin:0 0 3px}
  }
  & :is(.p16-choices,.p16-fields){row-gap:9px}
  & .p16-choices{align-items:end}
  & .card>a{justify-self:start}
  & label>select:only-child{margin-top:3px}
  & a:not(.studio-tab){font-size:11.5px;white-space:nowrap}
  & .p16-destination{margin:6px 0 0;border-radius:9px}
  & .p16-destination dd{font-size:11.5px}
  & pre{font-family:var(--a-font)}
  & .lg-bar button:disabled{opacity:1;cursor:default}
  & [data-insp-control$="/rules/rules"]{
    & th:nth-child(1){width:54px}
    & th:nth-child(3){width:148px}
    & th:nth-child(4){width:58px}
    & th:last-child{width:36px}
    & .rule-name{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}
    & .table-wrapper{margin-bottom:6px}
    @media(max-width:900px){
      & .one-table:is(*,#one-table){
        &, & thead, & tbody{display:block}
        & tr{display:grid;grid-template-columns:54px minmax(0,1fr) 58px 36px}
        & th{width:auto}
        & th:nth-child(3){display:none}
        & td:nth-child(2){min-width:0;padding-bottom:0}
        & td:nth-child(3){grid-area:2/2;padding-top:0;box-shadow:none;color:var(--a-muted)}
      }
    }
  }
}
</style>${page}${entry === "scr-connections" ? connectionTabs : ""}`;
}

// These tabs load another page. The fragment returns focus to the open tab.
const connectionTabs = `<script>
(function () {
  var nav = document.querySelector('main[data-p16-screen="scr-connections"] nav.studio-tabs');
  if (!nav) return;
  var tabs = nav.querySelectorAll('a.studio-tab');
  var name = new URL(window.location.href).searchParams.get('tab');
  var active = Array.prototype.find.call(tabs, function (tab) { return tab.textContent === name; }) || tabs[1];
  nav.setAttribute('role', 'tablist');
  tabs.forEach(function (tab, index) {
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-selected', String(tab === active));
    tab.tabIndex = tab === active ? 0 : -1;
    tab.hash = 'connection-tab';
    if (tab === active) tab.id = 'connection-tab';
    tab.addEventListener('keydown', function (event) {
      var next;
      if (event.key === 'ArrowLeft') next = (index + tabs.length - 1) % tabs.length;
      else if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = tabs.length - 1;
      else if (event.key === ' ') next = index;
      else return;
      event.preventDefault();
      tabs[next].click();
    });
  });
}());
</script>`;

const standaloneLabels: Record<string, string> = {
  "Where this answer goes": "Destination",
  "Car make sent as": "Car make format",
  "When the answer is empty, send": "Empty answer",
  "What the partner receives": "Partner receives",
};

export function builderContent(html: string): string {
  const standalone = /^<main class="p16" data-p16-screen="(scr-funnel-offer-rules|scr-answer-offer-map|scr-connections)">/.exec(html);
  if (standalone) html = standaloneForm(html, standalone[1]!);
  // Skip raw code, data blocks, template content and textareas in one pass.
  return html.replace(
    /<(script|style|textarea|template)\b[^>]*>[\s\S]*?<\/\1>|<(p|span|div) class="(form-help|lg-tpl2-toggle-help|lg-qr-desc|lg-qr-adesc|lg-qr-help|lg-region-note|lg-hint-neutral|lg-col-help|lg-stub-sub|studio-inline-note)"( data-test-env-help| data-qr-feed-(?:rule|help)| data-l12-no-\w+ hidden| id="(?:lg-tplbox-hint|l12-click-help)"(?: hidden)?)?>[^<]+<\/\2>|<p ([^>]+)>[^<]+(?=<)|<td data-row-name>([^<"]+)<\/td>/gi,
    (element, raw, tag, kind, attrs, panel, rowName) => {
      if (raw) return element;
      if (rowName) return `<td data-row-name title="${rowName}">${rowName}</td>`;
      if (panel) return Object.hasOwn(panelHints, panel) ? `<p ${panel}>${panelHints[panel]}` : element;
      if (attrs === " data-test-env-help") return '<p class="form-help" data-test-env-help>Live eligibility · Production only</p>';
      if (kind !== "form-help" && kind !== "lg-qr-help") return "";
      const copy = element.slice(element.indexOf(">") + 1).replace(/&quot;/g, '"').replace(/&#39;/g, "'");
      const match = builderHints.find(([start]) => copy.startsWith(start));
      if (!match) return element;
      return match[1] || attrs ? `<${tag} class="${kind}"${attrs ?? ""}>${match[1]}</${tag}>` : "";
    },
  );
}
