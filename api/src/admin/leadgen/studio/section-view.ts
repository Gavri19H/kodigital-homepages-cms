import { escapeHtml } from "../../templates/layout";
import type { StudioSectionView } from "../ui-section-studio";
import { notFolds } from "../panel-pieces";

// WI-10a · the picked "Section" (approved prototype #v-studio and #v-timing): Content · Timing · Show when, and the full
// Timing view. The inspector engine draws the tabs with its own controls (inspector/render.ts sectionTabs); the section's
// own inputs keep their ids, because Save, the change watcher and the value pickers read them by id.

/** Where the engine leaves room for the section's own fields. */
export const SECTION_SLOTS = { titles: "<!--section-titles-->", place: "<!--section-place-->", timing: "<!--section-timing-->" } as const;

function studioSectionPicker(view: StudioSectionView, key: "activity" | "vertical", label: string, prompt: string) {
  const value = escapeHtml(view[key]);
  return `<div class="builder-pair">
      <label for="lg-section-${key}">${label}</label>
      <select id="lg-section-${key}" name="${key}" data-studio-${key} required>
        <option value="${value}" selected>${key === "activity" && value === "quote_funnel" ? "Quote funnel" : value || prompt}</option>
      </select>
      <button type="button" data-studio-new-${key} aria-label="Create a new ${key}" title="Create a new ${key}">+</button>
    </div>`;
}

function sectionTitleField(id: "headline" | "subheadline", label: string, value: string, required = "") {
  return `<div class="form-group">
      <div class="studio-title-row"><label for="lg-section-${id}">${label}</label>
        <label>Show <input type="checkbox" role="switch" data-bound-toggle="section_${id}" aria-label="Show ${label}" checked></label></div>
      <textarea id="lg-section-${id}" name="${id}_text" rows="1"${required}>${escapeHtml(value)}</textarea>
    </div>`;
}

export function fillSectionView(html: string, view: StudioSectionView, maps: boolean): string {
  const fill = {
    titles: `<form id="lg-section-form" novalidate>
      ${sectionTitleField("headline", "Title", view.headline_text, " required")}
      <small class="form-help">Titles can’t use lists. Add a Text part for lists.</small>
      ${sectionTitleField("subheadline", "Subtitle", view.subheadline_text ?? "")}
      <span data-vehicle-headline-tip hidden>Vehicle · {make} · {year}</span>
    </form>`,
    place: `${studioSectionPicker(view, "activity", "Activity", "Choose an activity")}
      ${studioSectionPicker(view, "vertical", "Vertical", "Choose a vertical")}
      <button type="button" data-answer-status aria-label="On answer status (read-only)">
        On answer · <span>${view.continue_mode === "auto_advance" ? "Go to next" : "Wait for Continue"}</span> ›
      </button>
      <span data-maps-strip-chip>Maps · ${maps ? "Connected" : "Offline"}</span>
      <div data-section-links>
        <button type="button" data-section-layout>Layout <span data-used-count></span> ›</button>
        <button type="button" data-section-auction>Rules ›</button>
      </div>`,
    // The bars that stood under the canvas (dynamic/l5/timeline.ts draws them). P04 replaces them and the list above.
    timing: `<details data-screen-timeline open><summary hidden>Screen timeline · <span data-timing-speed>Normal</span></summary><div data-timing-rows></div></details>
      <button type="button" class="studio-timing-link" data-timing-open>Open full timing ›</button>`,
  };
  return (Object.keys(fill) as (keyof typeof fill)[]).reduce((out, key) => out.replace(SECTION_SLOTS[key], () => fill[key]), html);
}

/** The top bar of the full Timing view. "‹ Sections" goes one step back, to the Studio; Save presses the Studio's own Save. */
export const timingBar = `<div class="studio-timing-bar" data-timing-bar hidden>
    <a href="/admin/leadgen/sections" data-timing-close>‹ Sections</a><b data-timing-name></b><span data-timing-status></span>
    <button type="button" data-timing-play>▶ Play</button>
    <button type="button" class="btn btn-primary" data-timing-save>Save</button>
  </div>`;

const sectionPanel = "[data-builder-studio] [data-insp-entry=section-settings]";
const screenPanel = "[data-builder-studio] [data-insp-entry=screen-settings]";
const studioPartRoot = "[data-builder-studio] [data-insp-root]";
const studioPanel = `${studioPartRoot} :is([data-insp-entry^=part-],[data-insp-entry=section-settings])`;
const studioShowWhenTab = `${studioPartRoot} [data-insp-entry^=part-] [data-insp-tab="Show when"]`;
// The full Timing view hides the "Used in ..." notice until Save asks: its "Save for all" and "Cancel" stand inside it.
export const sectionViewCss = `
${sectionPanel}>[data-insp-back],${sectionPanel}>.studio-tabs+[data-insp-back]{display:none}
${sectionPanel}[data-insp-entry]>.builder-group,${screenPanel}[data-insp-entry]>.builder-group{display:flex;align-items:center;gap:8px;margin:0 0 8px;font:600 13px/1.45 var(--a-font);letter-spacing:normal;text-transform:none;color:var(--a-ink)}
${screenPanel}>[data-insp-funnel-note]{margin:0 0 9px;font:400 10.5px/1.45 var(--a-font);color:var(--a-faint)}
${screenPanel} [data-insp-control$="/show-as"]>.form-label{margin-bottom:3px}
${sectionPanel}>.builder-group>span{display:grid;place-items:center;width:22px;height:22px;border-radius:6px;background:var(--a-tint);color:var(--a-navy);font-size:11px}
[data-builder-studio] [data-insp-entry^=part-]>.builder-group:has(>b){display:flex;align-items:center;gap:6px;margin:0 0 8px;font:400 12.5px/1.45 var(--a-font);letter-spacing:normal;text-transform:none;color:var(--a-ink)}
[data-builder-studio] [data-insp-entry^=part-]>.builder-group>span{display:grid;place-items:center;flex:none;width:22px;height:22px;border-radius:6px;background:var(--a-tint);color:var(--a-navy);font-size:12px}
[data-builder-studio] [data-insp-entry^=part-]>.builder-group>b{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[data-builder-studio] [data-insp-root] .studio-tabs [data-insp-tab-btn]{border-radius:6px;padding:3px 8px;font-weight:600}
[data-builder-studio] [data-insp-root] .lg-insp-chips button{max-width:100%}
${sectionPanel} :is(.lg-insp-control>.form-label,.form-group label,.builder-pair label){font-size:10.5px;letter-spacing:normal;text-transform:none}
${studioPartRoot}[data-insp-root] :is(label,.form-label,legend.form-label,.lg-choice-cell-label,.lg-choice-style-label,.lg-insp-label){font-size:10.5px;letter-spacing:normal;text-transform:none}
${studioShowWhenTab} [data-insp-control]>.form-label{display:block!important}
${studioShowWhenTab} :is([data-rules-summary-dot],[data-cond-sentence],legend,p.studio-cond-fullrow,[data-reqcond-closed]>:not(.studio-cond-sentence)){display:none!important}
${studioShowWhenTab} [data-insp-rule-summary],${studioShowWhenTab} [data-reqcond-sentence]{display:block;margin:0;padding:6px 8px;min-height:0;border:1px solid #E1E6EE;border-radius:7px;background:#fff;color:var(--a-ink);font:400 11.5px/1.45 var(--a-font)}
${studioShowWhenTab} :is([data-insp-rule-summary],[data-reqcond-sentence]){flex:1 1 100%;grid-column:1/-1;box-sizing:border-box;width:100%;cursor:pointer}
${studioShowWhenTab} [data-rules-always-row]{display:flex;gap:8px;margin:0;padding:0;border:0;background:none}
${studioShowWhenTab} :is(.studio-add-condition-btn,[data-rules-remove-condition]){margin:4px 0 0;padding:0;flex:none;justify-self:start;width:auto;text-align:left;min-height:0;border:0;background:none;color:var(--a-navy);font:600 11px/1.45 var(--a-font)}
${sectionPanel} #lg-section-form>.form-group,${sectionPanel} [data-insp-tab=Content]>[data-answer-status]{margin:0 0 8px}
${sectionPanel} #lg-section-form>.form-group>textarea{width:100%;min-height:0;resize:none;field-sizing:content}
${sectionPanel} #lg-section-form [data-l1-preview-for]:not([hidden],:has([data-l1-chip]~[data-l1-chip])){display:flex;align-items:center}
${sectionPanel} #lg-section-form [data-l1-preview-for]>span{white-space:pre}
${sectionPanel} #lg-section-form [data-l1-preview-for]:has([data-l1-chip]~[data-l1-chip])>span:not([data-l1-chip]){white-space:pre-wrap}
${sectionPanel} #lg-section-form [data-l1-preview-for]>span:first-child{flex:none}
${sectionPanel} #lg-section-form [data-l1-preview-for]>span:not(:first-child,[data-l1-chip]){flex:0 9999 auto;min-width:0;overflow:hidden;text-overflow:ellipsis}
${sectionPanel} #lg-section-form [data-l1-preview-for]>[data-l1-chip]{flex:0 1 auto;max-width:100%;box-sizing:border-box;margin:0 4px!important;white-space:normal;color:#5B3FD6!important;background:#EFEAFF!important;border-color:#EFEAFF!important}
${sectionPanel} #lg-section-form [data-l1-preview-for]>[data-l1-chip]+[data-l1-chip]{margin-left:0!important}
${sectionPanel} #lg-section-form [data-l1-preview-for]:has([data-l1-chip]~[data-l1-chip])>[data-l1-chip]{display:inline-block!important;margin-block:2px!important;vertical-align:middle}
${sectionPanel} .studio-title-row{display:flex;align-items:center;justify-content:space-between;gap:8px}
${sectionPanel} .studio-title-row label:last-child{display:flex;align-items:center;gap:6px}
${sectionPanel} [data-timing-inside]:not([aria-current],:has([data-timing-alert])),
${sectionPanel} [data-insp-tab=Timing] [data-insp-control$=screen-timeline-read-only]>:not(.form-label){display:none}
${sectionPanel} [data-timing-rows]>div{--timing-row:30px;max-height:calc(6 * var(--timing-row) + var(--timing-extra,0px));overflow-y:auto}
${sectionPanel} [data-timing-rows]>div>div{box-sizing:border-box;min-height:var(--timing-row);line-height:16px;padding:3px 5px;gap:4px;border-radius:6px;font-size:11.5px}
${sectionPanel} [data-timing-rows]>div>div>span:last-of-type,
${sectionPanel} [data-timing-rows] [data-timing-part]>[role=button]{font-size:11.5px}
[data-builder-studio] .studio-cell-inspector button.studio-timing-link{display:block;margin:8px 0 0;padding:0;min-height:0;border:0;background:none;color:#2a5d93;font:600 11px/1.45 var(--a-font);text-align:left}
[data-builder-studio][data-timing-view] [data-insp-entry][data-insp-entry]>.builder-group.builder-group,[data-builder-studio][data-timing-view] [data-insp-live-notice][data-insp-live-notice]:not(:has(:is([data-insp-save-all],[data-insp-save-cancel]):not([hidden]))),[data-builder-studio][data-timing-view] .studio-cell-inspector button[data-timing-open],[data-builder-studio] .studio-cell-inspector button.studio-timing-link[hidden]{display:none}
[data-builder-studio] .studio-timing-bar{display:flex;align-items:center;flex-wrap:wrap;gap:8px;padding:8px 12px;border-bottom:1px solid var(--a-line);background:#fff}
[data-builder-studio] .studio-timing-bar[hidden]{display:none}
[data-builder-studio] .studio-timing-bar a{font:600 11.5px/1.45 var(--a-font);color:var(--a-muted);background:var(--a-tint);padding:2px 8px;border-radius:6px;text-decoration:none}
[data-builder-studio] .studio-timing-bar button{font:600 11.5px/1.45 var(--a-font);border-radius:7px;padding:5px 12px;min-height:0}
[data-builder-studio] .studio-timing-bar b{font-size:13px;min-width:0;overflow-wrap:anywhere}
[data-builder-studio] [data-timing-status]{flex:1 1 0;min-width:0;min-height:1.45em;font:400 11px/1.45 var(--a-font);color:var(--a-muted);text-align:right}
@media(max-width:900px){[data-builder-studio] [data-timing-status]{order:1;flex-basis:100%;text-align:left}[data-builder-studio] [data-timing-status]:empty{display:none}[data-builder-studio] [data-timing-name]{flex:1 1 0}}
[data-builder-studio][data-timing-view] :is(.studio-topbar,.studio-cell-library,[data-studio-module=play]>:not([data-play-status])){display:none}
@media(min-width:901px){
 [data-builder-studio][data-timing-view] .builder-grid{grid-template-columns:minmax(0,1fr) 300px}
 [data-builder-studio][data-timing-view] .studio-cell-inspector{order:-1;border-left:0;border-right:1px solid var(--a-line)}
 [data-builder-studio][data-timing-view] .studio-cell-canvas{width:262px}
}
/* Only Studio's Section and part entries. */
${studioPanel}{--c-muted:#6B7486;font:400 12.5px/1.45 var(--insp-font);color:#1A1F36}
${studioPanel}>.studio-tabs{flex-wrap:nowrap;gap:0;max-width:none;margin:0 0 8px;padding:0 0 6px;overflow:visible}
${studioPanel}>.studio-tabs>[data-insp-tab-btn]{flex:none;white-space:nowrap;font:600 11px/1.45 var(--insp-font);padding:3px 8px;border-radius:6px;color:#8A93A3}
${studioPanel}>.studio-tabs>[aria-selected=true]{background:#EAF0F6;color:#1B3A5C}
${studioPanel} :is(.form-group,.lg-inspector-field){margin:0}
${studioPartRoot} [data-insp-funnel-pick]>.form-label,
${studioPanel} :is(label,legend,.form-label,.lg-insp-label,.lg-choice-cell-label,.lg-choice-style-label,[data-look-key]>span:first-child,[data-look-preset]>span:first-child,[data-part-start]){
 font:600 10.5px/1.45 var(--insp-font);color:#6B7486;text-transform:none;letter-spacing:normal}
${studioPanel} :is(.form-label,legend,.form-group>label,.studio-title-row){margin:var(--setting-gap) 0 var(--label-gap)}
${studioPanel} :is(.form-help,[data-look-note]){font:400 10.5px/1.45 var(--insp-font);color:#8A93A3}
${studioPanel} :where(${notFolds})>summary{padding:0!important;font:600 11px/1.45 var(--insp-font)!important;color:#1B3A5C;cursor:pointer}
${studioPartRoot} [data-insp-funnel-pick]>select,
${studioPanel} :is(select,textarea,input:not([type=radio],[type=checkbox],[type=color],[type=hidden],[type=range])){
 box-sizing:border-box;max-width:100%;min-width:0;min-height:0;height:auto;border:1px solid #E1E6EE;border-radius:7px;padding:6px 8px;background-color:white;font:400 11.5px/1.45 var(--insp-font)}
${studioPartRoot} [data-insp-funnel-pick]>select,
${studioPanel} select:not([multiple]){padding-right:24px}
${studioPanel} textarea:not([hidden]){display:block}
${studioPanel} textarea,${sectionPanel} #lg-section-form>.form-group>textarea{min-height:40px}
${studioPanel} :is(.lg-inspector-conditional:not([data-reqcond-closed]),[data-cond-extra-row],[data-reqcond-extra-row]):not(fieldset:has(>legend)){background:#F7F9FC;padding:6px 8px;border-radius:7px}
${studioPanel} :is(.lg-inspector-conditional:not([data-reqcond-closed]),[data-cond-extra-row],[data-reqcond-extra-row]) :is(select,input){border-radius:5px}
${studioPanel} button:where(:not([role=tab],.studio-timing-link,.studio-add-condition-btn,[data-rules-remove-condition],[data-look-chip],[data-insp-saved-colours] button)){
 font:600 11.5px/1.45 var(--insp-font);border-radius:7px;padding:5px 12px;min-height:0;max-width:100%}
${studioPanel} :is(a,button.studio-timing-link){color:#2A5D93;font:600 11px/1.45 var(--insp-font)}
${studioPanel} :is([data-insp-control$="/animation/starts"],[data-insp-control$="/animation/extra-wait-before-it-starts"],[data-insp-no-rule]){display:none!important}
${studioPanel} [data-part-start]{grid-column:1/-1;min-width:0;text-align:left}
${studioPanel} [data-part-start] [data-timing-wait]{display:flex;align-items:center;gap:4px}
${studioPanel} [data-part-start] [data-timing-wait] label{margin:0}
${studioPanel} [data-part-start] select{width:100%;order:0}
${studioPanel} [data-part-start] [role=alert]{flex:1 0 100%;display:flex;align-items:center;gap:4px;flex-wrap:wrap}
${studioPanel} [data-part-start] [data-timing-heading]{display:flex;align-items:center;width:100%;gap:4px}
${studioPanel} [data-insp-form=joined][data-insp-form]{display:flex;gap:0;flex-wrap:nowrap;border:1px solid #E4E8EF;border-radius:7px;overflow:hidden;padding:0;width:100%;box-sizing:border-box}
${studioPanel} [data-insp-form=joined][data-insp-form]>button{flex:1 1 auto;margin:0;border:0;border-radius:0;padding:5px 6px;min-width:0;font:600 10.5px/1.45 var(--insp-font);white-space:nowrap;background:white;color:#6B7486}
${studioPanel} [data-insp-form=joined][data-insp-form]>button[aria-pressed=true]{background:#1B3A5C;color:white;opacity:1}
${studioPanel} [data-insp-form=joined]>label:has(>input[type=radio]){flex:1 1 auto;min-width:0;margin:0;border:0;border-radius:0;padding:5px 6px;white-space:nowrap;font:600 10.5px/1.45 var(--insp-font)}
${studioPanel} [data-insp-form=joined]>label:has(>input[type=radio]:checked){background:#1B3A5C;color:white}
${studioPanel} [data-insp-form=list]>label:has(>input[type=radio]),${studioPanel} [role=radiogroup]:has([data-l4=move-on])>.form-help{display:none}
${studioPanel} [data-insp-form=list]>button[aria-pressed]:not([data-look-desktop]){display:none!important}
${studioPanel} [data-insp-list],${studioPanel} [data-look-control=chips]{width:100%}
${studioPanel} [data-look-control=chips]{display:flex;min-width:0}
${studioPanel} button[data-look-desktop]{padding:0;width:20px!important;height:20px!important;min-height:0!important}
${studioPanel} [data-look-input] [data-look-control=colour]>input[type=text]{width:0;min-width:0;flex:1 1 0}
${studioPanel} [data-insp-look-held]:not([hidden]){display:contents}
/* A restored switch has no label margin of its own. Its wrapper is the setting
   between the previous field and the next caption. */
${studioPanel} :is([data-insp-tab],.lg-insp-group)>[data-insp-look-held]:not([hidden]):has(>[data-insp-type=toggle]:not([hidden],[data-insp-empty],[data-insp-off],[data-studio-blank])){
 display:flow-root;margin-top:var(--setting-gap)}
${studioPanel} [data-single-choice]>[data-look-input]{display:none}
${studioPanel} [data-part-fold]{min-width:0}
${studioPanel} [data-insp-control$="/pull-up-over-the-part-above"][hidden]{display:none!important}
${studioPanel} [data-insp-control$="/fine-tune-position-up-to-48-px-each-way"] :is(output,[data-fh-placement-note],[data-r6-toast-extra=nudge],[data-p13-note]){display:block;flex-basis:100%;font:400 10.5px/1.45 var(--insp-font);color:#8A93A3}
body[data-lg-editor=studio] .lg-media-picker-panel :is(.btn,.studio-tab){font:600 11.5px/1.45 var(--a-font);padding:5px 8px;min-width:0;max-width:100%;border-radius:6px}
body[data-lg-editor=studio] .lg-media-picker-panel [data-library-drop]{display:block;margin:6px 0;color:#667085;font-size:11px}
${studioPanel} [data-part-shortcut]{order:-1;flex:1 0 100%}
${studioPanel} [data-part-shortcut]:not([data-insp-control$="/exact-card-height"])>.form-label,
${studioPanel} [data-part-shortcut=empty],
${studioPanel} [data-look-key]:is(:has(>[data-here-dot]),[data-look-editing*="@desktop"]) [data-part-shortcut=original],
${studioPanel} [data-look-key]:has([data-part-shortcut=original]:not([hidden])):not(:has(>[data-here-dot]),[data-look-editing*="@desktop"])>[data-look-input]{display:none}
${studioPanel} [data-insp-tab=Animation]:has([data-insp-control$="/count-up-when-shown"] input:not(:checked)) [data-look-key^="motion.count."]:not(:has([data-here-dot])){display:none}
${studioPanel} [data-studio-module=different-here] label{display:block}
${studioPanel} [data-studio-module=different-here] select{display:block;width:100%;margin-top:3px}
${studioPanel} :is([data-look-key],[data-look-preset]){display:flex;flex-wrap:wrap;align-items:center;gap:var(--label-gap) var(--action-gap);margin:var(--setting-gap) 0 0;min-width:0}
${studioPanel} [data-part-caption]{order:-2;flex:1 1 0;min-width:0;font:600 10.5px/1.45 var(--insp-font);color:#6B7486}
${studioPanel} [data-here-dot]{order:-2;color:#1B3A5C;margin:0;font-size:9px}
${studioPanel} [data-look-input],${studioPanel} [data-look-input]:has([data-look-control=colour]){flex:1 0 100%;min-width:0;max-width:100%}
${studioPanel} [data-look-input] select{width:100%}
${studioPanel} [data-look-input] input::placeholder,${studioPanel} [data-look-key]:not(:has([data-here-dot])) [data-look-input] select,${studioPanel} [data-one-control]:not(:has([data-here-dot]))>select{color:#8A93A3}
${studioPanel} [data-look-control=chips]{flex:1 0 100%}
${studioPanel} :is([data-look-key],[data-look-preset]) button[data-look-desktop]{order:-2;margin-left:auto;border:1px solid #E4E8EF;border-radius:7px;padding:0;opacity:1;color:#6B7486;font:600 11.5px/1 var(--insp-font);display:inline-grid;place-items:center}
${studioPanel} button:is([data-look-desktop],[data-timing-desktop])[aria-pressed=true]{background:#EAF0F6!important;border-color:#1B3A5C!important;color:#1B3A5C!important}
${studioPanel} :is([data-look-key] button[data-look-reset]:not([hidden]),[data-here-set]>button[data-look-reset],[data-insp-control$="/this-answer-s-own-style/btns-7"] button){order:-2;height:20px;background:none;border:0;text-decoration:none;color:#2A5D93;font:600 11px/1.45 var(--insp-font);padding:0 5px!important}
${studioPanel} [data-here-set]:not([hidden]){display:flex;flex-wrap:wrap;align-items:center;gap:0 var(--action-gap)!important}
${studioPanel} [data-here-set]::after{content:"";order:-1;flex:0 0 100%;height:var(--label-gap)}
${studioPanel} [data-here-set]>[data-here-dot]{order:-3;margin-block:-3px}
${studioPanel} [data-here-set]>[data-here-name]{order:-2;margin:0;flex:1 1 0;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
${studioPanel} [data-here-set]>:is(div,select,textarea){flex:1 0 100%;min-width:0;max-width:100%}
${studioPanel} [data-here-set]>button[data-look-reset]{margin:-3px 0}
${studioPanel} [data-look-status]:not(:empty){position:static;flex:1 0 100%;order:5;color:#1A1F36;font:400 10.5px/1.45 var(--insp-font)}
${studioPanel} [data-look-key]>[role=alert]{--refusal-gap:calc(4px - var(--label-gap))}
${studioPanel} [data-look-tabs] button[data-look-tab-toggle]{font:600 10.5px/1.45 var(--insp-font)!important;border-radius:6px!important;padding:3px 8px!important}
${studioPanel} [data-look-tabs] button[data-look-tab-toggle][aria-expanded=true]{background:#EAF0F6!important;color:#1B3A5C!important}
${studioPanel} .studio-segmented:not([data-insp-form],[data-studio-switches],[data-insp-several],.lg-insp-pics):has(>button.active){display:flex;gap:0;padding:0;border:1px solid #E4E8EF;border-radius:7px;overflow:hidden}
${studioPanel} .studio-segmented:not([data-insp-form],[data-studio-switches],[data-insp-several],.lg-insp-pics):has(>button.active)>button{flex:auto;font:600 10.5px/1.45 var(--insp-font);padding:5px 6px;border:0;border-radius:0}
${studioPanel} .studio-segmented>button.active{background:#1B3A5C;color:white}
${studioPanel} label:has(>input[type=checkbox]):not([hidden]){display:flex!important;flex-direction:row!important;align-items:center;gap:6px;padding:3px 0;border-bottom:1px solid #EEF1F6}
${studioPanel} label:has(>input[type=checkbox]),${studioPanel} label:has(>input[type=checkbox]) .form-label{font:400 11.5px/1.45 var(--insp-font);color:#1A1F36;margin:0}
${studioPanel} input[type=checkbox]{appearance:none;box-sizing:border-box;order:1;flex:none;margin:0 0 0 auto;border:0;border-radius:999px;padding:2px;width:26px;height:15px;background:#CFD6E1}
${studioPanel} input[type=checkbox]:checked{background:#1B3A5C}
${studioPanel} input[type=checkbox]::after{display:none}
${studioPanel} input[type=checkbox]::before{content:"";display:block;width:11px;height:11px;border-radius:50%;background:white}
${studioPanel} input[type=checkbox]:checked::before{transform:translateX(11px)}
${studioPanel} .lg-insp-colour:has([data-studio-colour]){display:block;border:0;padding:0}
${studioPanel} .lg-insp-colour:has([data-studio-colour]) [data-insp-swatch]{display:none}
${studioPanel} :is([data-studio-colour],[data-look-control=colour]){
 display:flex;position:relative;align-items:center;gap:4px;box-sizing:border-box;width:100%;min-width:0;min-height:30.67px;
 padding:6px 8px;background:#fff;border:1px solid #E1E6EE;border-radius:7px;font:400 11.5px/1.45 var(--insp-font)}
${studioPanel} [data-studio-colour]+output:not(:empty){display:block;margin-top:4px}
${studioPanel} :is([data-studio-colour],[data-look-control=colour])+output:empty{display:none}
${studioPanel} [data-studio-colour]:has(>select[hidden]){display:none}
${studioPanel} :is([data-studio-colour],[data-look-control=colour]) [data-insp-own]{display:contents}
${studioPanel} :is([data-studio-colour],[data-look-control=colour]) input[type=text]{flex:1 1 0;width:0;padding:0;margin:0;border:0;height:auto;font:inherit}
${studioPanel} :is([data-studio-colour],[data-look-control=colour]) select:not([multiple]){order:2;flex:0 0 16px;width:16px;min-width:0;padding:0;border:0;color:transparent;background-position:4px 50%,8px 50%}
${studioPanel} :is([data-studio-colour],[data-look-control=colour]) option{color:#1A1F36}
${studioPanel} :is([data-studio-colour],[data-look-control=colour]) input[type=color]{flex:0 0 16px!important;width:16px;height:16px;padding:0;margin:0;border:0;cursor:pointer}
${studioPanel} :is([data-studio-colour],[data-look-control=colour]) button[aria-expanded]{padding:0;border:0;line-height:1}
${studioPanel} [data-colour-menu]{position:absolute;right:0;top:100%;z-index:3;width:160px;background:white;padding:8px;border:1px solid #D6DDE8;border-radius:8px;box-shadow:0 4px 12px #1B3A5C20}
${studioPanel} :is([data-studio-colour],[data-look-control=colour]):has(output:not(:empty)){flex-wrap:wrap}
${studioPanel} :is([data-studio-colour],[data-look-control=colour]) output{order:3;flex-basis:100%}
${studioPanel} :is([data-studio-colour],[data-look-control=colour]) output:empty{display:none}
${sectionPanel} [data-insp-group$="/colours"] table{width:100%;table-layout:fixed;border-collapse:collapse}
${sectionPanel} [data-insp-group$="/colours"] :is(td,th){padding:3px 0;text-align:left;font:400 11.5px/1.45 var(--insp-font)}
${sectionPanel} [data-insp-group$="/colours"] th:first-child{width:38%}
${studioPanel} :is([data-studio-explanation],[data-studio-blank],[data-insp-drawing]){display:none!important}
${studioPanel} [data-switch-row]:has(>[data-insp-unavailable-reason]:not([data-studio-explanation])){flex-wrap:wrap}
${studioPanel} [data-switch-row]>[data-insp-unavailable-reason]:not([data-studio-explanation]){flex-basis:100%}
${studioPanel} [data-insp-form=joined]>[data-insp-list]{display:none}
${studioPanel} [data-insp-form=list]{display:block;min-width:0}
${studioPanel} [data-insp-form=joined]>button[aria-pressed=true] *{color:inherit}
${studioPanel} [data-insp-form=joined]>button{width:auto;height:auto}
${studioPanel} fieldset:has(>legend){margin:0;padding:0;border:0;background:none;box-shadow:none}
${studioPanel} fieldset>legend{float:none;position:static;padding:0;width:100%;margin-bottom:3px}
${studioPanel} [data-insp-type=toggle]:not([hidden]):has(>.form-label + [data-insp-widget-slot] input[type=checkbox]):not(:has([data-other-enabled])){
 display:flex;align-items:center;justify-content:space-between;gap:6px;padding:3px 0;border-bottom:1px solid #EEF1F6}
${studioPanel} [data-insp-type=toggle]:has(>[data-insp-widget-slot] input[type=checkbox])>.form-label{margin:0;font:400 11.5px/1.45 var(--insp-font);color:#1A1F36}
${studioPanel} [data-insp-type=toggle]>[data-insp-widget-slot]:has(input[type=checkbox]){flex:none}
${studioPanel} [data-insp-type=toggle]>[data-insp-widget-slot] label.lg-insp-toggle{padding:0;border:0}
/* Choice has its own switch and label. Keep the native fields available to collection. */
${studioPanel}[data-insp-entry=part-choice] [data-other-editor-block]>.studio-row-between,
${studioPanel}[data-insp-entry=part-choice] [data-other-fields]>:is(.form-label,[data-other-label]),
${studioPanel}[data-insp-entry=part-choice] [data-insp-control]:has([data-other-fields][hidden]){display:none!important}
${studioPanel} [data-entry-fields]{width:100%;min-width:0}
${studioPanel} [data-address-row]>details>div{display:flex;align-items:center;flex-wrap:wrap;gap:6px}
${studioPanel} [data-address-row]:has(details:not([open])){padding:3px 5px;border-radius:6px}
${studioPanel} [data-r6-reviews]{padding:0;margin:0;list-style:none}
${studioPanel} [data-r6-review]{padding:3px 0}
${studioPanel} :is(.lg-insp-buttons,.studio-pair,[data-section-links]) button,${studioPanel} button[data-picture-row-action]{white-space:nowrap}
${studioPanel} button[data-picture-row-action]{padding:5px 12px}
${studioPanel} li.studio-pair:has(button){display:flex;flex-wrap:wrap;gap:4px}
${studioPanel} :is([data-section-links],[data-maps-strip-chip],[data-answer-status]){white-space:nowrap}
${studioPanel} [data-maps-strip-chip]:not([hidden]){display:block;margin:3px 0}
${studioPanel} [data-section-links]{display:flex;gap:4px;flex-wrap:nowrap}
${studioPanel}>[data-insp-back]{float:right}
${studioPartRoot} [data-insp-funnel-pick]{display:block;margin-bottom:10px}
${studioPartRoot} [data-insp-funnel-pick]>.form-label{display:block;margin:0 0 3px}
${studioPartRoot} [data-insp-funnel-pick]>select{display:block;width:100%;margin:0}
${studioPanel}>.builder-group{min-height:28px}
${studioPanel}>.builder-group:has(>b){font:700 13px/1.45 var(--insp-font)}
${studioPanel}>.builder-group:has(>b){min-width:0;max-width:100%;flex-wrap:nowrap}
${studioPanel}>.builder-group>b{font-weight:700;display:block;flex:1 1 0;white-space:nowrap!important;overflow:hidden;text-overflow:ellipsis}
${studioPanel}>.builder-group>b:has([data-outline-words]){display:flex;gap:3px;align-items:baseline}
${studioPanel}>.builder-group>b [data-outline-words]{display:block;flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap!important}
${studioPanel}>.builder-group>b [data-outline-words]:has([data-outline-value]){white-space:normal!important;overflow-wrap:anywhere}
${studioPanel} select:not([multiple]){text-overflow:ellipsis;white-space:nowrap}
${studioPanel} [data-insp-control$="/per-a-b-version/versions"] :is(table,thead,tbody){display:block;width:100%}
${studioPanel} [data-insp-control$="/per-a-b-version/versions"] tr{display:grid;grid-template-columns:36% minmax(0,1fr);gap:4px 8px}
${studioPanel} [data-insp-control$="/per-a-b-version/versions"] table tr>:is(th,td){padding-inline:0!important;overflow-wrap:anywhere}
${studioPanel} [data-insp-control$="/per-a-b-version/versions"] th:last-child{display:none}
${studioPanel} [data-insp-control$="/per-a-b-version/versions"] td:last-child::before{content:"Picked first";display:block;font:600 10.5px/1.45 var(--insp-font);color:#6B7486}
${studioPanel} [data-insp-control$="/per-a-b-version/versions"] tr>:last-child{grid-column:1/-1;min-width:0}
${studioPanel} [data-part-fold="Gap after page"] [data-look-key]{margin-top:0;padding:3px 0;border-bottom:1px solid #EEF1F6}
${studioPanel} [data-part-fold="Gap after page"] [data-look-key]>[data-look-input]{flex:0 0 auto}
${studioPanel} [data-part-fold="Gap after page"] [data-part-caption]{flex-basis:75px}
${studioPanel} table:has([data-message-label],[data-p08-column]),
${studioPanel} table:has([data-message-label],[data-p08-column]) tbody{display:block;width:100%;min-width:0}
${studioPanel} table:has([data-message-label],[data-p08-column]) thead{display:none}
${studioPanel} tr:has([data-message-label],[data-p08-column]){display:block;padding:0 0 5px;border-bottom:1px solid #EEF1F6}
${studioPanel} tr:has([data-message-label],[data-p08-column]) :is(td,th){display:block;padding:0;border:0;width:100%;box-sizing:border-box}
${studioPanel} table th[data-message-label],${studioPanel} td[data-stage-label]::before{display:block;margin:var(--setting-gap) 0 var(--label-gap);font:600 10.5px/1.45 var(--insp-font)!important;color:#6B7486;text-align:left;text-transform:none;letter-spacing:normal}
${studioPanel} td[data-stage-label]::before{content:attr(data-stage-label)}
${studioPanel} tr:has([data-p08-column]) td:last-child{display:flex;gap:4px;align-items:center;margin-top:3px}
${studioPanel} tr:has([data-p08-column]) button{width:auto;flex:none;white-space:nowrap}
${studioPanel} :is([data-p08-column],th[data-message-label]+td>textarea){min-width:0;width:100%}
${sectionPanel} [data-insp-tab="Show when"] [data-insp-type=rule]>.form-label{display:none!important}
${studioPanel} [data-fold-repeat]{
 position:absolute!important;width:0!important;height:0!important;overflow:hidden!important;clip-path:inset(50%);white-space:nowrap;margin:0!important;padding:0!important}
${studioPartRoot} [data-insp-entry=part-checkout] [data-fold-repeat]{opacity:0}
${studioPanel} [data-look-key]:has([data-fold-repeat]):not(:has([data-look-desktop]))>[data-look-reset]:not([hidden]){margin-left:auto}
${studioPanel} th[data-message-label]+td{display:grid;grid-template-columns:max-content max-content minmax(0,1fr);gap:var(--control-gap) var(--action-gap)}
${studioPanel} th[data-message-label]+td>textarea{
 grid-area:1/1/2/-1;field-sizing:content;white-space:pre-wrap;overflow-wrap:anywhere;min-height:40px;max-height:none;overflow:hidden;
 padding:6px 8px}
${studioPanel} [data-insp-widget-slot="r6-p14-2"]>output{display:block;flex:0 0 100%;white-space:nowrap;font:400 10.5px/1.45 var(--insp-font);color:#8A93A3}
${studioPanel} .lg-choice-list{gap:var(--item-gap);margin-bottom:0}
${studioPanel} :is([data-inspector-choices],[data-other-values],[data-l2=after-popup-answers],[data-l2=sets-rows],[data-m07-rows],[data-l2=after-messages]){overflow-y:auto;overscroll-behavior:contain}
/* Six switch rows even when the pop-up fields were hidden during measurement. */
${studioPanel} [data-l2=after-popup-answers]{max-height:calc(6 * (11.5px * 1.45 + 7px))}
${studioPanel} :is([data-l2=sets-rows],[data-m07-rows],[data-l2=after-messages]){max-height:50vh}
${studioPanel} :is(.lg-choice-row,[data-l2=after-popup-answers]>label){flex-shrink:0}
${studioPanel} .lg-choice-row{padding-bottom:6px;row-gap:4px;border-bottom:1px solid #EEF1F6}
${studioPanel} .lg-choice-row>[data-answer-more]:not([open])>:not(summary){display:none!important}
${studioPanel} .lg-choice-row>[data-choice-thumb]{grid-area:1/1;cursor:pointer;align-self:start}
${studioPanel} .lg-choice-row:has(>[data-choice-thumb]:not([hidden]))>[data-choice-cell=label]{grid-row:1;margin-left:36px;width:auto}
/* In the short list keep the answer, emoji and More on one line.
   Opening More restores the full editing grid, including reorder. */
${studioPanel}:is([data-insp-entry=part-choice],[data-insp-entry=part-dropdown],[data-insp-entry=part-multi-select]) [data-inspector-choices]>.lg-choice-row:has(>[data-answer-more]:not([open])){
 grid-template-columns:minmax(0,1fr) auto auto;align-items:center;column-gap:4px}
${studioPanel}:is([data-insp-entry=part-choice],[data-insp-entry=part-dropdown],[data-insp-entry=part-multi-select]) [data-inspector-choices]>.lg-choice-row:has(>[data-answer-more]:not([open]))>[data-choice-cell=label]{grid-area:1/1}
${studioPanel}:is([data-insp-entry=part-choice],[data-insp-entry=part-dropdown],[data-insp-entry=part-multi-select]) [data-inspector-choices]>.lg-choice-row:has(>[data-answer-more]:not([open]))>[data-choice-cell=label]>.lg-choice-cell-label{position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}
${studioPanel}:is([data-insp-entry=part-choice],[data-insp-entry=part-dropdown],[data-insp-entry=part-multi-select]) [data-inspector-choices]>.lg-choice-row:has(>[data-answer-more]:not([open]))>[data-choice-cell=emoji]{grid-area:1/2}
${studioPanel}:is([data-insp-entry=part-choice],[data-insp-entry=part-dropdown],[data-insp-entry=part-multi-select]) [data-inspector-choices]>.lg-choice-row:has(>[data-answer-more]:not([open])):not(:has([data-choice-field=label]:focus))>.studio-choice-reorder{display:none}
${studioPanel}:is([data-insp-entry=part-choice],[data-insp-entry=part-dropdown],[data-insp-entry=part-multi-select]) [data-inspector-choices]>.lg-choice-row>[data-answer-more]:not([open]){grid-area:1/3;margin:0}
${studioPanel} .lg-insp-control>a[data-insp-view="part-answers-table"]{display:block;width:fit-content;margin-top:var(--setting-gap)}
${studioPanel} [data-choice-provider] [data-provider-state="custom"]{color:#1A1F36}
${studioPanel} [data-choice-provider]{grid-column:1/-1;display:block;min-width:0}
${studioPanel} [data-choice-provider-chip]{display:block;margin:0;max-width:100%;white-space:normal}
${studioPanel} [data-choice-provider-rows]:not([hidden]){margin-top:6px}
${studioPanel} .studio-provider-row{grid-template-columns:minmax(0,1fr) minmax(0,1.4fr)}
${studioPanel} .studio-provider-row--typed{grid-template-columns:repeat(3,minmax(0,1fr))}
${studioPanel} [data-answer-head]{display:grid;grid-template-columns:1fr 76px}
${studioPanel}[data-insp-entry=part-answers-table] [data-inspector-choices]>.lg-choice-row,
${studioPanel} :is([data-m07-rows]>.m07-row,[data-provider-offer]){padding-inline:6px}
${studioPanel}[data-insp-entry=part-answers-table] [data-inspector-choices] .studio-choice-reorder{width:76px;justify-content:flex-end}
${studioPanel} :is(.m07-answer,.studio-provider-name){font:600 11.5px/1.45 var(--insp-font)!important;color:#1A1F36}
${studioPanel} :is([data-answer-head],[data-provider-head],.m07-head)>span,
${studioPanel} [data-insp-control$="/ranked-list-order"] :is(.lg-insp-chips,.studio-segmented,[data-insp-form],div:has(>button[aria-pressed])){display:flex!important;align-items:stretch!important;flex-wrap:nowrap!important}
${studioPanel} [data-insp-control$="/ranked-list-order"] button[aria-pressed]{margin-block:0!important;min-width:0!important;flex:1 1 auto!important}
${studioPanel} table thead th{font:700 9.5px/1.45 var(--insp-font)!important;text-transform:uppercase;letter-spacing:.07em!important;color:#8A93A3!important;padding:5px 6px!important;overflow-wrap:anywhere}
${studioPanel} :is([data-m07-rows]>.m07-row,[data-provider-offer],[data-answer-head],.m07-head,[data-provider-head]){border-bottom:1px solid #EEF1F6;margin:0;padding-block:5px}
${studioPanel} :is([data-answer-head],[data-provider-head],.m07-head){padding-inline:6px}
${studioPanel} :is([data-answer-head],[data-provider-head],.m07-head)>span{margin-inline:-6px}
${studioPanel} [data-quickmap-notsent]{color:#1A1F36}
${studioPanel} [data-insp-control$="/value-sent-to-each-offer"] table tr>:is(th,td){padding-inline:6px!important}
${studioPanel} [data-l2=sets-rows] fieldset>label{display:block;width:100%}
${studioPanel} [data-other-editor-block]>.studio-row-between>.lg-check-label{display:none}
${studioPanel}:is([data-insp-entry=part-picture-answers],[data-insp-entry=part-answers-table]) [data-insp-control]:has([data-other-enabled]){position:relative;border-bottom:1px solid #EEF1F6;padding:4px 0}
${studioPanel} [data-insp-control]:has([data-other-enabled])>.form-label{margin:0;padding-right:32px}
${studioPanel} [data-other-editor-block]>.studio-row-between:not([hidden]){position:absolute;right:0;top:4px;padding:0!important;border:0!important}
${studioPanel} [data-other-editor-block] .lg-check:has([data-other-enabled]){padding:0!important;border:0!important;margin:0!important}
${studioPanel} [data-other-fields]>label.form-label{display:block}
${studioPanel} [data-other-fields]:not([hidden]){margin-top:var(--setting-gap)}
${studioPanel} [data-l2=after-popup-answers]>label{display:flex}
${studioPanel} [data-date-unit]{margin-top:4px}
${studioPanel} [data-inspector-vdate]+input:not([hidden]){margin-top:6px}
${studioPanel} [data-inspector-vprop][aria-invalid=true]{border-color:#C0392B!important}
${studioPanel} table{border-collapse:collapse}
${studioPanel} table :is(th,td){border-bottom:1px solid #EEF1F6}
${studioPanel} table th{text-align:left}
${studioPanel} table tbody th{font:700 9.5px/1.45 var(--insp-font);text-transform:uppercase;color:#6B7486}
${studioPanel} select:has(+[data-choice-bar]),${studioPanel} [data-choice-bar][hidden],${studioPanel} [data-insp-look-held][hidden]{display:none!important}
${studioPanel} [data-insp-form=joined]>button[aria-pressed=true],${studioPanel} [data-insp-form=joined]>button[aria-pressed=true] *{background-color:#1B3A5C!important;color:#fff!important}
${studioPanel} [data-insp-form=joined]>button+button{border-left:1px solid #EEF1F6}
${studioPanel} [data-insp-form=joined]>button:not([hidden]){display:flex;align-items:center;justify-content:center}
${studioPanel} :is([data-look-control=switch],[data-look-control=object]){display:block;min-width:0;width:100%}
${studioPanel} [data-look-control=colour]>[data-look-spot]{display:block;flex:0 0 16px;width:16px;height:16px;box-sizing:border-box;border:1px solid #E1E6EE;border-radius:5px;background:white}
${studioPanel} [data-look-input] [data-look-control=colour]>select:not([multiple]),${studioPanel} [data-studio-colour]>select:not([multiple]){flex:0 0 16px;color:transparent!important;width:16px;padding:0}
${studioPanel} [data-look-input] [data-look-control=colour]>input[type=text],${studioPanel} [data-studio-colour] input[data-insp-hex]{min-width:0;width:0;border:0;padding:0;flex:1 1 0;font:inherit}
${studioPanel} [data-look-input] [data-look-control=number]>input[type=number],${studioPanel} input[type=number]{width:55px;min-width:0!important;font:700 11.5px/1.45 var(--insp-font);border-radius:5px}
${studioPanel} input[type=number]+span:not([hidden]),${studioPanel} [data-look-control=number]>span{font:400 10.5px/1.45 var(--insp-font);color:#8A93A3}
${studioShowWhenTab} [data-insp-control]:has([data-reqcond-wrap]:not([hidden]))>.form-label{display:none!important}
${studioShowWhenTab} fieldset[data-reqcond-wrap]>legend.form-label{display:block!important}
${studioPanel} label.lg-insp-toggle:has(>input[type=checkbox]),${studioPanel} .studio-title-row label:has(>input[type=checkbox]){border-bottom:1px solid #EEF1F6!important}
${studioPanel} [data-insp-type=toggle]:has(>.form-label + [data-insp-widget-slot]) label.lg-insp-toggle:not(:has(>.form-label)){border-bottom:0!important}
${studioPanel} [data-insp-type=toggle]:not([hidden]):has(>.form-label):has(label.lg-insp-toggle>.form-label){display:block;padding:0;border:0!important}
${studioPanel} [data-insp-type=toggle]:has(label.lg-insp-toggle>.form-label)>.form-label{display:none!important}
${studioPanel} [data-insp-type=toggle] [data-insp-widget-slot]:has(label.lg-insp-toggle>.form-label){width:100%}
${studioPanel} [data-insp-type=toggle] [data-insp-widget-slot] label.lg-insp-toggle:has(>.form-label){padding:3px 0;border-bottom:1px solid #EEF1F6!important}
${studioPanel} [data-studio-remove]{color:#C0392B!important}
${studioPanel} [data-studio-heading]{font-weight:700!important}
${studioPanel} :is([data-vehicle-notice],[data-studio-note]){padding:0;margin:3px 0;border:0;background:none;color:#8A93A3;font:400 10.5px/1.45 var(--insp-font)}
${studioPanel} :is([data-dyn-var-target],[data-l1-value-button])+[data-l1-format-button]{margin-left:4px}
${studioPanel} :is(th[data-message-label]+td,.lg-choice-cell)>[data-l1-format-button]{margin-left:0}
${studioPanel} :is(input,textarea,[data-l1-box-chips])~:is([data-l1-value-button],[data-l1-format-button]){margin-top:6px}
${studioPanel} th[data-message-label]+td>:is([data-l1-value-button],[data-l1-format-button]){margin-top:0}
${studioPanel} table+button{margin-top:6px}
${sectionPanel} table:has([data-screen-role]) :is(th,td):nth-child(2){padding-left:8px!important}
${studioPanel} .lg-choice-row [data-choice-cell=label]>[data-answer-format]{margin-top:6px}
${studioPanel} .lg-choice-row:not(:has([data-answer-more][open])) [data-answer-format],${studioPanel} [data-answer-format]:empty{display:none}
${studioPanel} table:not(:has([data-stage-label],[data-message-label],[data-screen-role])) :is(td,th)+:is(td,th){padding-left:8px}
${studioPanel} table:not(:has([data-stage-label],[data-message-label])) th{text-align:left!important}
${studioPanel} :is([data-studio-colour],[data-look-control=colour]):has(:focus-visible):not(:has([data-colour-menu] :focus-visible)){outline:2px solid #1B3A5C;outline-offset:-2px}
${studioPanel} :is([data-studio-colour],[data-look-control=colour]) :focus-visible:not([data-colour-menu] *){outline:none!important}
${studioPanel} .lg-choice-row.studio-choice-row-current{outline:none!important;border-radius:0}
${studioPanel} :is([data-picture-row-actions],.studio-pair:has(>:is([data-picture-row-action],[data-ai-upload]))){display:flex;gap:var(--control-gap) var(--action-gap);align-items:center;flex-wrap:wrap;min-width:0}
${studioPanel} .studio-pair:has(>[data-ai-upload])>button{flex:none;margin:0}
${studioPanel} .studio-pair:has(>[data-picture-row-action]){gap:4px;flex-wrap:nowrap}
${studioPanel} .studio-pair:has(>[data-picture-row-action])>button{padding:5px 6px!important;min-width:0;white-space:nowrap}
${studioPanel} .lg-choice-image-row>[data-insp-media-thumb]{flex:none}
${studioPanel} :is(img,[data-picture-thumb],.studio-media-thumb){background:#EDF0F4}
${studioPanel} table[data-m06-table]{table-layout:fixed;width:100%}
${studioPanel} table[data-m06-table] td{padding:6px!important;font-size:11.5px;overflow-wrap:anywhere}
${studioPanel} table[data-m06-table] :is(td,th):first-child{width:33%}
${studioPanel} table[data-m06-table] td>:is(select,[data-choice-bar]){width:100%;box-sizing:border-box;margin:0!important}
${studioPanel} table[data-m06-table] [data-choice-bar]>button:first-child{margin-left:0!important}
${studioPanel} .studio-map-row{grid-template-columns:minmax(0,1fr) minmax(min(150px,65%),1.8fr)}
${studioPanel} .studio-map-status[data-map-state=complete]{color:#1A1F36;background:transparent}
${studioPanel} .studio-map-row>span:first-child{padding-top:7px;font:400 11.5px/1.45 var(--insp-font);overflow-wrap:anywhere}
${studioPanel} [data-l1-preview-for]:not([hidden]){display:flex;flex-wrap:wrap;align-items:center;min-width:0;overflow-wrap:anywhere}
${studioPanel} [data-l1-preview-for] [data-l1-chip]{max-width:100%;box-sizing:border-box}
${studioPanel} .studio-map-add{white-space:nowrap;padding-inline:12px!important}
${studioPanel} .studio-map-status{font:600 11px/1.45 var(--insp-font);overflow-wrap:anywhere}
${studioPanel} .studio-map-status[data-map-state=missing_required]{color:#C0392B}
${studioPanel} .studio-map-status[data-map-state=type_mismatch]{color:#8A5A00}
${studioPanel} table:has([data-account-input]){table-layout:fixed;width:100%}
${studioPanel} table:has([data-account-input]) :is(td,th){padding:3px 2px;font-size:11.5px}
${studioPanel} table:has([data-account-input]) :is(td,th):first-child{width:33%;white-space:normal;overflow-wrap:anywhere}
${studioPanel} table:has([data-account-input]) button{padding:5px 12px;overflow-wrap:anywhere}
${studioPanel} table:has([data-account-input]) input{width:100%}
${studioPanel} [data-insp-group$="/colours"] th[scope=row]{font:400 11.5px/1.45 var(--insp-font);text-transform:none;letter-spacing:normal}
${studioPanel} [data-insp-tab=Timing] li[draggable]{display:grid;grid-template-columns:minmax(0,1fr) auto auto;gap:4px;align-items:center}
${studioPanel} [data-insp-tab=Timing] li[draggable] button{padding:5px 12px!important}
${studioPanel} :is([data-section-links] button,button[data-answer-status]){padding:0;border:0;background:none;box-shadow:none;color:#2A5D93;font:600 11px/1.45 var(--insp-font)}
${studioPanel} [data-section-links]{gap:12px;margin:6px 0}
${studioPanel} :is([data-section-layout],[data-answer-status]){display:block;width:fit-content}
${studioPanel} details.lg-insp-group[data-insp-group$="/colours"][open]{padding-bottom:6px}
${studioPanel} :is([data-insp-entry],.studio-pair,fieldset,[data-insp-widget-slot],.lg-choice-cell,.lg-choice-row,li,li>label){min-width:0;max-width:100%;box-sizing:border-box}
${studioPanel} :is([data-insp-control$="/items"],[data-insp-control$="/plans-shown"]) :is(ul,ol){padding:0;margin:0;list-style:none}
${studioPanel} :is([data-insp-control$="/items"],[data-insp-control$="/plans-shown"]) .studio-pair{display:flex;flex-wrap:wrap;gap:4px}
${studioPanel} :is([data-insp-control$="/items"],[data-insp-control$="/plans-shown"]) .studio-pair>*{min-width:0;max-width:100%;box-sizing:border-box}
${studioPanel} [data-insp-control$="/plans-shown"] label:has(>input[type=checkbox]){flex:1 0 100%}

${studioPanel} [data-size-pixels]:not(:has([data-here-dot]))>[data-part-caption]{display:none}
${studioPanel} [data-part-pixels]{margin:4px 0 0!important}
${studioPanel} [data-look-key][data-look-editing*="@desktop"] [data-part-shortcut]{display:none}
${studioPanel} [data-insp-control$="/answers-come-from"] [data-vehicle-source-wrap]>.form-label:first-child{display:none}
${studioPartRoot} [data-insp-entry="part-car"] [data-insp-control$="/answers-come-from"] [data-vehicle-settings]>:is(label:has(+ [data-vehicle-asks-group]),[data-vehicle-asks-group]){display:none}
${studioPanel} [data-insp-control$="/upload-several"] [data-picture-upload] > div.form-label{display:none!important}
${studioPartRoot} :is([data-insp-entry=part-number],[data-insp-entry=part-free-text],[data-insp-entry=part-dropdown],[data-insp-entry=part-zip],[data-insp-entry=part-phone]) [data-insp-control$="/question-label-on-the-page"]:has([data-l2=look-label]) > .form-label{display:none!important}
${studioPanel}:has([data-insp-control$="/question-label-on-the-page"]:not([hidden]) [data-insp-option]) [data-insp-control="part-car/style/on-phones"] label:has([data-l2=look-label]),
${studioPanel}:has([data-insp-control$="/show-each-answer-s-small-line-under-its-label"]:not([hidden]) input) [data-insp-control="part-car/style/on-phones"] [data-l2=look-subtitles-field]{display:none!important}
${studioPanel} [data-insp-control="part-car/style/on-phones"]:has([data-l2=look-phone-cols-field]:not([hidden]))>.form-label{display:none}
${studioPanel} :is(.lg-choice-thumb,.studio-picture-preview){background:#EDF0F4}
${studioPanel} [data-insp-control] label:has(>input[type=checkbox]):not([hidden]){border-bottom:1px solid #EEF1F6}
${studioPanel} .lg-insp-buttons:not([data-insp-form=joined])>button:not([data-studio-jump],[data-insp-option],[role=switch]){background:white;color:#1B3A5C;border:1px solid #E4E8EF}
${studioPanel} :is(.lg-insp-buttons, .studio-pair) button:not([aria-pressed],[data-dyn-var-target],[data-l1-format-button]){border-color:#E4E8EF}
${studioPanel} [data-insp-control$="/this-answer-s-own-style/btns-7"] button{color:#2A5D93!important;border:0!important}
${studioPanel} [data-r6-review-photo] .studio-pair>button{width:auto;flex:none;margin:0;white-space:nowrap}
${studioPanel} [data-r6-review-photo] .studio-pair>button[data-r6-review-photo-remove]{flex-basis:100%}
${studioPanel} [data-maps-zero-job-banner]{color:#8A5A00!important;background:#FBF1DC!important;border:0}
${studioPanel} tr:has([data-p06-row-how]){display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px}
${studioPanel} tr:has([data-p06-row-how])>td:has(select){grid-column:1/-1;min-width:0;width:auto}
${studioPanel} tr:has([data-p06-row-how]) :is(select,input){width:100%;min-width:0;box-sizing:border-box}
${studioPanel} :is([role=group],.studio-pair,[data-picture-row-actions]):has(> [data-ai-upload],> [data-picture-row-action]){display:flex!important;flex-wrap:nowrap!important;gap:3px!important;min-width:0}
${studioPanel} :is([role=group],.studio-pair,[data-picture-row-actions]):has(> [data-ai-upload],> [data-picture-row-action])>button.btn{flex:0 1 auto!important;min-width:0!important;width:auto!important;padding:5px 3px!important;margin:0!important;white-space:nowrap}
${studioPanel} [data-picture-row-actions].studio-pair{display:flex;flex-wrap:nowrap!important;gap:4px;flex:1 0 100%;grid-column:1/-1;width:100%;min-width:0}
${studioPanel} [data-picture-row-actions] button[data-picture-row-action]{padding:5px 4px!important;white-space:nowrap;flex:1 1 auto;width:auto;margin:0}
${studioPartRoot} :is([data-insp-entry=part-picture],[data-insp-entry=part-picture-answers]) .studio-pair:has(>[data-ai-upload],>[data-picture-row-action]){flex-wrap:wrap!important;flex:1 1 0;min-width:0}
${studioPartRoot} [data-insp-entry=part-picture] .lg-choice-image-row>.studio-pair:has(>[data-ai-upload]){flex:1 0 max-content;max-width:100%}
${studioPartRoot} [data-insp-entry=part-picture] .lg-choice-image-row>.lg-choice-thumb{flex-shrink:1;min-width:0}
${studioPartRoot} :is([data-insp-entry=part-picture],[data-insp-entry=part-picture-answers]) .studio-pair:has(>[data-ai-upload],>[data-picture-row-action])>button.btn{flex:none!important;padding:5px 12px!important}
${studioPartRoot} [data-insp-entry=part-zip] .studio-maps-fill-row select{flex:1 1 0;min-width:0}
${studioPanel} [data-studio-switches] button[role=switch]::after{flex:none}
${studioPanel} [data-size-pixels]{margin-top:4px}
${studioPanel} [data-size-pixels]:not(:has([data-here-dot]))>[data-look-input]{flex:1;order:-3}
${studioPanel} [data-insp-form=list] select[data-insp-list]{min-width:0;max-width:100%;width:100%;font:400 11.5px/1.45 var(--insp-font);border:1px solid #E1E6EE;border-radius:7px;padding:6px 24px 6px 8px}
${studioPanel} [data-look-key] [data-part-shortcut]:not([hidden]){margin:0}
${studioPanel} [data-insp-control$="/count-up-when-shown"]:has(.lg-check)>.form-label{display:none}
${studioPanel} [data-insp-control$="/count-up-when-shown"]>[data-insp-widget-slot]:has(.lg-check){flex:1}
${studioPanel} .studio-row-between:has(>.lg-check>input[type=checkbox]){display:flex;align-items:center;justify-content:space-between;gap:4px;padding:3px 0;border-bottom:1px solid #EEF1F6}
${studioPanel} :is([data-p05-items],[data-plan-key]) :is(input:not([type=checkbox]),select,textarea){width:100%;min-width:0}
${studioPanel} table:has([data-p05-items],[data-plan-key]),${studioPanel} table:has([data-p05-items],[data-plan-key]) tbody{display:block;width:100%;min-width:0}
${studioPanel} table:has([data-p05-items],[data-plan-key]) thead{display:none}
${studioPanel} :is([data-p05-item],[data-plan-key]){display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-items:center;gap:4px;padding:5px 0;border-bottom:1px solid #EEF1F6}
${studioPanel} :is([data-p05-item],[data-plan-key]) td{padding:0;min-width:0;border:0}
${studioPanel} [data-p05-item] td:empty{display:none}
${studioPanel} [data-p05-item] td:nth-child(2){grid-column:1/-1}
${studioPanel} [data-item-options] .studio-pair{margin-top:6px}
${studioPanel} [data-plan-key]{grid-template-columns:minmax(0,1fr) 26px;column-gap:8px}
${studioPanel} table:has([data-plan-key]) [data-plan-key] td+td{padding-left:0}
${studioPanel} [data-plan-key] td:has([data-l1-value-button]){display:flex;flex-wrap:wrap;gap:var(--control-gap) var(--action-gap)}
${studioPanel} [data-plan-key] td>.form-label{flex-basis:100%}
${studioPanel} [data-plain-value]{white-space:normal;overflow-wrap:anywhere;font:400 11.5px/1.45 var(--insp-font)}
${studioPanel} [data-insp-control]:has(>[data-plain-value])>:is(.form-help,input){display:none}
${studioPanel} [data-plain-value] a{display:block}
${studioPanel} [data-value-label]{display:block;margin-top:var(--label-gap)}
${studioPanel} [data-value-label]:has(+ [hidden]){display:none!important}
${studioPanel} table[data-older-types]{width:100%;table-layout:fixed}
${studioPanel} table[data-older-types] td{vertical-align:top;white-space:normal;overflow-wrap:anywhere;text-transform:none}
${studioPanel} table[data-older-types] td+td{text-align:right}
${studioPanel} [data-l4-list-note][role=alert]{color:#C0392B}
${studioPanel} [data-answer-more] :is([data-choice-cell=title],[data-choice-cell=subtitle],.lg-choice-style){display:none!important}
${studioPanel} [data-insp-control$="/answer-details-open-a-row/btns-6"] .lg-insp-buttons{display:flex;gap:4px;flex-wrap:nowrap}
${studioPanel} [data-insp-control$="/answer-details-open-a-row/btns-6"] button{padding:5px 12px!important;margin:0}
${studioPanel} [data-insp-tab] [data-insp-control$="/saved-looks"] :is(.lg-insp-buttons,[data-m01-actions],div:has(>button+button)){display:flex;gap:4px;flex-wrap:wrap!important}
${studioPanel} [data-insp-control$="/saved-looks"] button{flex:0 0 auto!important;white-space:nowrap;background:#fff!important;color:#1B3A5C!important;border:1px solid #E1E6EE!important;padding:5px 12px!important;margin:0}
${studioPanel} table:has([data-p06-row-how]) :is(thead,tbody){display:block}
${studioPanel} table:has([data-p06-row-how]) tr{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px 8px}
${studioPanel} table:has([data-p06-row-how]) :is(th,td){padding:3px 0!important;min-width:0}
${studioPanel} table:has([data-p06-row-how]) tr>:first-child{grid-column:1/-1;display:flex;align-items:center;justify-content:space-between;gap:4px;overflow-wrap:anywhere}
${studioPanel} [data-number-tools]>.form-label,${studioPanel} [data-insp-control="part-highlight/content/the-number"] [data-insp-widget-slot=value-ref] select{display:none!important}
${studioPanel} [data-number-tools]{margin:6px 0 0!important}
${studioPanel} [data-number-tools] [data-p05-row]{display:flex;gap:4px;flex-wrap:wrap}
${studioPanel} [data-number-tools] button{margin:0!important}
${studioPanel} [data-number-tools] select{flex-basis:100%;order:1}
${studioPanel}:is([data-insp-entry=part-loading-steps],[data-insp-entry=part-timer]) [data-insp-control$="/values-from-answers"]:not(:has([data-l1-span])){display:none!important}
${studioPanel} [data-insp-control="part-rating/content/value"]{display:none!important}
${studioPanel} [data-tile-actions]{display:flex;gap:4px;margin-top:6px}
${studioPanel}[data-insp-entry=part-plan-cards] :is(td,[data-insp-widget-slot],div):has(> [data-l1-value-button]){display:flex;flex-wrap:wrap;gap:6px 4px}
${studioPanel}[data-insp-entry=part-plan-cards] :has(> [data-l1-value-button])>:is(input,textarea){flex-basis:100%;min-width:0}
${studioPanel}[data-insp-entry=part-plan-cards] :is([data-l1-value-button],[data-l1-format-button]){margin:0!important}

${studioPanel} [data-l6-rating-avatar] [aria-label="Inserted variables"]{flex:1 0 100%;order:-1}
${studioPanel} :is([data-plan-key] td,.lg-l6-actions)>:is([data-l1-value-button],[data-l1-format-button]){margin:0!important}
${studioPanel} :is([data-insp-control$="/values-from-answers/btns-1"],[data-insp-control="part-answer-toast/content/values-from-answers"]){display:none!important}
${studioPanel} [data-insp-control="part-highlight/content/or-a-value"] button+button{margin-left:4px}
${studioPanel} [data-insp-control="part-table/content/rows"] label:has(>[data-dyn-var-target]){display:flex;flex-wrap:wrap;gap:6px 4px}
${studioPanel} [data-insp-control="part-table/content/rows"] label:has(>[data-dyn-var-target])>:is(input,.form-label){flex-basis:100%;min-width:0}
${studioPanel} [data-insp-control="part-table/content/rows"] label>:is([data-l1-value-button],[data-l1-format-button]){margin:0!important}
${studioPanel} [data-plan-key] td:first-child{grid-area:1/2}
${studioPanel} [data-plan-key] td:nth-child(2){grid-area:1/1}
${studioPanel} [data-plan-key] td:nth-child(n+3){grid-column:1/-1}
${studioPanel} [data-plan-key]:not(:has([data-plan-copy][open])) td:nth-child(n+3){display:none}
${studioPanel} [data-plan-key] button[aria-pressed]{
 text-align:left;justify-content:start;border:0;background:none;color:#1A1F36!important;padding:0;font:600 11.5px/1.45 var(--insp-font);text-decoration:none!important}
${studioPanel} [data-insp-control$="/plans-shown"] [data-plan-add]{margin-top:4px}
${studioPanel} [data-plan-add]>button:disabled{display:none}
${studioPanel} [data-insp-tab=Timing] ol:has(>li[draggable]){--arrow-height:29px;padding:0;margin:0;width:100%;min-width:0;max-height:calc(6 * var(--arrow-height) + 5 * var(--item-gap));overflow-y:auto}
${studioPanel} [data-insp-tab=Timing] li[draggable]>span{font-size:11.5px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
${studioPanel} [data-insp-tab=Timing] li[draggable]>button{height:var(--arrow-height);width:auto;min-width:0;margin:0}
${studioPanel} :is(thead,thead tr,thead th){background:white!important}
${studioPanel} :is(.form-label,legend):not(:has(>input[type=checkbox])){color:#6B7486}
${studioPanel} :is(.studio-add-condition-btn,[data-rules-add-condition],[data-rules-add-row],[data-reqcond-add-row],[data-continuecond-add-row],[data-grid-add-question]){
 background:white!important;color:#1B3A5C!important;border:1px solid #E4E8EF!important;border-radius:7px!important;padding:5px 12px!important;font:600 11.5px/1.45 var(--insp-font)!important}
${studioPanel} [data-insp-tab="Show when"] select:not([multiple]){
 font:400 11.5px/1.45 var(--insp-font)!important;padding-right:24px!important;background-color:white!important}
${studioPanel} [data-studio-jump],${studioPanel} [data-studio-jump]>.form-label,${studioPartRoot} [data-developer-link]{
 font:600 11px/1.45 var(--insp-font)!important;padding:0!important;background:none!important;box-shadow:none!important;border:0!important;color:#2A5D93!important;text-decoration:none}
${studioPanel} [data-studio-switches]:not([hidden]){display:block!important;width:100%;background:white!important;border:0!important;padding:0!important}
${studioPanel} [data-studio-switches]>button[role=switch]:not([hidden]){
 display:flex!important;flex:1 0 100%!important;justify-content:space-between!important;align-items:center;width:100%!important;height:auto;min-height:0;
 background:white!important;color:#1A1F36!important;box-shadow:none!important;border:0!important;border-bottom:1px solid #EEF1F6!important;border-radius:0!important;
 padding:3px 0!important;margin:0!important;font:400 11.5px/1.45 var(--insp-font)!important}
${studioPanel} :is([data-switch-row],label:has(>input[type=checkbox]),.studio-row-between:has(>.lg-check>input[type=checkbox])):not([hidden],[data-insp-off],[data-insp-empty]){
 display:flex;align-items:center;justify-content:space-between;gap:6px;min-width:0;box-sizing:border-box;padding:3px 0;border-bottom:1px solid #EEF1F6}
${studioPanel} :is([data-switch-row],.studio-row-between:has(>.lg-check>input[type=checkbox]))>[data-insp-widget-slot]{flex:none}
${studioPanel} :is([data-switch-row]>.form-label,.studio-row-between:has(>.lg-check>input[type=checkbox])>label,label:has(>input[type=checkbox]),label:has(>input[type=checkbox])>span,[data-insp-type=toggle]:has(input[type=checkbox])>.form-label){
 color:#1A1F36!important;font:400 11.5px/1.45 var(--insp-font)!important;margin:0!important;text-transform:none}
${studioPanel} input[type=checkbox]{flex:0 0 26px!important;width:26px!important;height:15px!important;min-height:0!important;padding:2px!important;margin:0 0 0 auto!important}
${studioPanel} :is(.studio-title-row,label:has(>input[type=checkbox])){min-width:0}
${studioPanel} .studio-title-row:has([data-bound-toggle]){border-bottom:1px solid #EEF1F6}
${studioPanel} .studio-title-row label:has(>[data-bound-toggle]){border:0!important}
${studioPanel} .form-group:has(>#lg-l3-limit-gap)::after{content:" s";font-size:11.5px}
${studioPanel} #lg-l3-limit-gap{width:55px;border-radius:5px;padding:2px 4px;font-weight:700}
${studioPanel} .studio-panel-eyebrow{font:700 9.5px/1.45 var(--insp-font);color:#6B7486}
${studioPanel} :is([data-insp-widget-slot] small,.studio-inline-note,.lg-check-label){color:#6B7486}
${studioPanel} .studio-inline-note{background:none;padding:0}
${studioPanel} th{background:white!important}
${studioPanel} [data-insp-tab=Content] [data-studio-jump]{text-align:left}
${studioPanel} [data-l2=after-at-once-note]>span{display:block}
${studioPanel} [data-insp-widget-slot] :is([data-m03-note],[data-fh-placement-note],[data-m06-note],[data-l2=after-at-once-note]){font:400 10.5px/1.45 var(--insp-font);padding:0;color:#8A93A3}
${studioPanel} [data-insp-tab] :is(.lg-insp-chips,.studio-segmented,[data-plan-key]) button[aria-pressed]:not([role=switch]),
${studioPanel} [data-insp-tab] [data-insp-form=joined]>:is(button,label),
${studioPanel} [data-insp-tab] [data-insp-form=joined]>button span{font:600 10.5px/1.45 var(--insp-font)!important}
${studioPanel} [data-insp-tab="Show when"] :is([data-insp-rule-summary],[data-reqcond-sentence],.studio-cond-sentence){
 box-sizing:border-box;font:400 11.5px/1.45 var(--insp-font)!important;padding:6px 8px!important;border:1px solid #E1E6EE!important;border-radius:7px;background-color:white}
${studioPanel} [data-insp-tab="Show when"] :is([data-insp-rule-summary],[data-reqcond-sentence]){padding-right:24px!important;
 background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='8' height='4'%3E%3Cpath fill='%238A93A3' d='M0 0h8L4 4z'/%3E%3C/svg%3E");background-repeat:no-repeat;background-position:right 8px center}
${studioPanel} [data-address-drag-handle]{color:#8A93A3}
${studioPartRoot} [data-insp-entry=part-contact]{--c-surface-alt:#F7F9FC}
/* Shared inspector rhythm. Joined choices, colour boxes and menus are single controls. */
${studioPanel}{--action-gap:4px;--control-gap:4px;--label-gap:3px;--item-gap:8px;--setting-gap:9px}
/* The outer row owns space above a setting. Nested labels and grid tracks
   must not add another margin between the caption and its control. */
${studioPanel} [data-insp-widget-slot]>[data-insp-type]>.form-label:first-child{margin-top:0}
${studioPanel} [data-insp-tab] details[open]>[data-first-setting]:is([data-insp-type=toggle],[data-switch-row]){
 padding-top:0!important;align-items:flex-start!important}
${studioPanel} [data-insp-tab] details[open]>summary+* >label:has(>input[type=checkbox]):first-child,
${studioPanel} [data-first-setting]:is([data-insp-type=toggle],[data-switch-row]) :is(label:has(>input[type=checkbox]),.studio-row-between:has(>.lg-check)){
 padding-top:0!important}
${studioPanel}[data-insp-entry=part-zip] .studio-maps-job-row:has(>[data-maps-job]){border:0;border-bottom:1px solid #EEF1F6;border-radius:0}
${studioPanel}[data-insp-entry=part-zip] .studio-maps-job-row .lg-check-label{font:inherit!important;color:inherit!important}
${studioPanel}[data-insp-entry=part-zip] .studio-maps-job-row:has([data-maps-job=auction]) :is(.form-help,[data-open-auction-rules]){display:block;margin-top:var(--label-gap)}
${studioPanel} [data-insp-type=toggle]:has([data-maps-enabled-toggle]){flex-wrap:wrap}
${studioPanel} [data-insp-type=toggle]:has([data-maps-enabled-toggle])>[data-insp-widget-slot]{display:contents}
${studioPanel} [data-insp-widget-slot]:has([data-maps-enabled-toggle])>.studio-panel-eyebrow,
${studioPanel} .studio-row-between:has([data-maps-enabled-toggle])>.lg-check-label{display:none}
${studioPanel} .studio-row-between:has([data-maps-enabled-toggle]),${studioPanel} label:has(>[data-maps-enabled-toggle]){padding:0!important;border:0!important;margin:0}
${studioPanel} [data-insp-tab] :is(td,div,label):has(>.form-label):has(>[data-l1-value-button]){row-gap:var(--label-gap)!important}
${studioPanel}[data-insp-entry=part-plan-cards] :has(>[data-l1-value-button])>.form-label{margin-bottom:0}
${studioPanel} [data-insp-tab] :is(td,div,label):has(>.form-label)>:is(textarea,input:not([type=checkbox],[data-inspector-vdate]+input)){margin-top:0!important}
${studioPanel} [data-insp-tab] [data-insp-control] :is(div,span):has(>button[aria-pressed]+button[aria-pressed]):not([data-insp-form],[data-studio-switches],.studio-segmented,[data-look-control],[role]){display:flex;flex-wrap:wrap;gap:var(--control-gap) var(--action-gap)}

${studioPanel} [data-insp-tab] :is(label.lg-insp-toggle+label.lg-insp-toggle,[data-plan-editor]>button[role=switch]+button[role=switch]){margin-top:var(--control-gap)!important}
${studioPanel} .builder-pair{margin:var(--setting-gap) 0;row-gap:var(--label-gap);align-items:start}
${studioPanel} .builder-pair>:is(label,button,select){margin-block:0!important}
${studioPanel} .studio-row-between:has(>.form-label):not(:has(input)){margin-bottom:var(--label-gap)}
${studioPanel} .studio-row-between>.form-label{margin-bottom:0}
${studioPanel} [data-insp-tab] details[open]>summary+*>.form-label:first-child,
${studioPanel} tbody>tr:first-child>th[data-message-label]{margin-top:0}
${studioPanel} :is(.form-label,legend)+:is([data-insp-form],input,select,textarea){margin-top:0}
${studioPanel} [data-look-control=chips]+[data-look-input],
${studioPanel} [data-look-key]:has([data-part-shortcut=choices]:not([hidden]))>[data-look-input]{margin-top:calc(var(--control-gap) - var(--label-gap))}
${studioPanel} [data-look-control=switch]>span:has(>[data-look-control=number]),
${studioPanel} [data-look-input] :is([data-insp-form],select)+[data-look-control=number]{display:block;margin-top:var(--control-gap)}
${studioPanel} [data-one-control]>:is(select,[data-choice-bar]){flex:1 0 100%;min-width:0;max-width:100%;margin:0}
${studioPanel} [data-one-control]>[data-look-input]{margin-top:calc(var(--control-gap) - var(--label-gap))}
${studioPanel} [data-one-control]>[data-look-input]:not(:has(>:not([hidden]))){display:none}
${studioPanel} [data-one-control] [data-look-input] :is([data-look-control=number],:has([data-look-control=number])){margin-top:0}
${studioPanel} :is(div:has(>table:last-child),textarea+.form-help,ul+.form-help)+:is(button,.lg-insp-buttons){margin-top:var(--control-gap)}
${studioPanel} [data-insp-widget-slot]:has(>button+button):not([data-insp-form],[role],:has(>button:is([aria-pressed],[data-l1-value-button]))){
 display:flex;flex-wrap:wrap;gap:var(--control-gap) var(--action-gap)}
${studioPanel} [data-insp-widget-slot]>:is(small,p,output):not(:empty){flex-basis:100%}

${studioPanel} :is(.lg-insp-buttons,.studio-pair,.studio-row-between,[data-insp-widget-slot],li,td,details,fieldset,div):has(>button):not(.lg-choice-emoji-palette,[data-insp-form],[data-choice-bar],[role=menu],[data-look-control],[data-insp-own],[data-colour-menu],:has(>[data-l1-value-button])){
 gap:var(--control-gap) var(--action-gap)}
${studioPanel} :is(.lg-insp-buttons,.studio-pair,[data-insp-widget-slot],li,div):has(>button+button):not(.lg-choice-emoji-palette,.studio-pair,[draggable],[hidden],[role],[data-insp-form],[data-studio-switches],[data-insp-own],[data-colour-menu],.studio-segmented,.lg-insp-chips,:has(>:not(button,output)),:has(>button:is([role=tab],[aria-pressed],[data-l1-value-button]))){
 display:flex;align-items:center;flex-wrap:wrap}
${studioPanel} :is([data-insp-tab],.lg-insp-group)>:is(.lg-insp-control,[data-look-key],[data-look-preset]){margin-top:var(--setting-gap)}
${studioPanel} :is(.lg-insp-control,[data-look-key])>.form-label:is(:first-child,[data-lg-source]:where([hidden]:first-child)+*){margin-top:0}
${studioPanel} :is([data-look-key],[data-look-preset]):has(>button[data-look-desktop]){row-gap:var(--label-gap)!important}
${studioPanel} [data-part-start] [data-look-key]{flex-direction:column;align-items:stretch;gap:var(--label-gap);margin-top:var(--setting-gap)}
${studioPanel} [data-part-start] [data-timing-wait]{order:1}
${studioPanel} [data-part-start]>select{margin-top:var(--label-gap)}
${studioPanel} [data-part-start]>select+[data-timing-wait]{margin-top:var(--setting-gap)}
${studioPanel} [data-part-start]>[data-choice-bar]{margin-top:var(--label-gap)}
${studioPanel} [data-part-start]>[data-choice-bar]+[data-timing-wait]{margin-top:var(--setting-gap)}
${studioPanel} [data-timing-part][aria-current=true] [data-timing-track]{background:#fff}
${studioPanel} [data-part-start] [data-timing-wait] button[data-look-reset]:not([hidden]){order:1;margin-left:auto}
${studioPanel} [data-part-start] [role=alert]{flex:auto}
${studioPanel} [data-timing-rows] [role=button]{cursor:pointer;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
${studioPanel} [data-timing-rows] [data-timing-part][aria-current=true]>[role=button]{white-space:normal;overflow-wrap:anywhere;text-overflow:clip}
${studioPanel} [data-timing-part][aria-current=true]>span:last-of-type{align-self:start;white-space:nowrap}
${studioPanel} [data-timing-part]:has(>[data-timing-alert]){row-gap:var(--control-gap);padding-bottom:4px}
${studioPanel} [data-timing-alert]{--refusal-gap:0px;grid-column:1/-1;display:flex;align-items:center;gap:4px;flex-wrap:wrap}
${studioPanel} [data-part-start] [data-timing-wait]:has(>[data-timing-alert]){display:grid;grid-template-columns:auto 55px auto 1fr}
${studioPanel} [data-part-start] [data-timing-wait]:has(>[data-timing-alert]):has(>[data-here-dot]){grid-template-columns:auto auto 55px auto 1fr}
${studioPanel} [data-timing-wait]>[data-timing-alert]{grid-area:2/-4/3/-1}
[data-start-bar]{display:none}
[data-builder-studio][data-timing-view] [data-timing-starts]{display:none}
[data-builder-studio][data-timing-view] [data-start-bar],[data-phase-bar]{display:flex;max-width:100%;border:1px solid #E1E6EE;border-radius:7px;overflow:hidden}
[data-start-bar] button,[data-phase-bar] button{flex:1;min-width:0;border:0;padding:5px 2px;background:white;color:#1A1F36;font:600 10.5px Inter,sans-serif}
[data-start-bar] button[aria-pressed=true],[data-phase-bar] button[aria-pressed=true]{background:#1A1F36;color:white}
[data-timing-track] i{cursor:ew-resize;touch-action:none}
[data-builder-studio][data-timing-view] [data-insp-group="section-settings/timing/parts"],[data-builder-studio][data-timing-view] [data-insp-control]:is([data-insp-control$="/parts"],[data-insp-control$="/parts-appear"]){display:none}
${studioPanel} [data-part-start] :is(:disabled,[data-choice-bar] button[aria-pressed=true]:disabled){opacity:.55}
${studioPanel} [data-insp-tab] details:is(${notFolds})[open]>summary+*:not([hidden],summary){margin-top:var(--setting-gap)}
${studioPanel} :is([data-insp-widget-slot],.lg-insp-control,.form-group,li,td,fieldset,details,div):not([data-insp-form=joined],[role=menu],[data-look-control],[data-look-key],[data-look-preset],[data-studio-colour],.lg-l6-actions,.lg-choice-emoji-palette)
 >:is(input:not([type=hidden],[type=radio],[type=checkbox]),textarea,select,[data-insp-form],.studio-pair,ol,ul,table,[data-insp-list],.lg-choice-list,.lg-insp-buttons,[data-studio-colour],div:has(>button:last-child),div:has(>input:last-child)):not([hidden])
 +:is(input:not([type=hidden],[type=checkbox],[type=radio]),select,textarea,.studio-pair,.lg-insp-buttons,[data-insp-form],[data-studio-colour],button:not([data-l1-value-button],[data-l1-format-button],[data-dyn-var-target],[role=switch]),a[data-studio-jump]:not([data-insp-view="part-answers-table"])):not([hidden]){margin-top:var(--control-gap)}
${studioPanel} :is([data-insp-widget-slot],div,td,fieldset):has(>select+button+button):not([data-insp-form])>button+button{margin-left:var(--action-gap)}
${studioPanel} :is(ol,ul)>li+li,${studioPanel} :is([data-address-row],[data-grid-question-row],[data-r6-review])+*{margin-top:var(--item-gap)}
${studioPanel} li.studio-pair:has(>[data-part-name]){flex-wrap:nowrap}
${sectionPanel} [data-insp-control$="/parts-in-order-drag-here-or-in-the-outline"] :is(li,li>*:not(button)){font-size:11.5px}
${studioPanel} li.studio-pair>[data-part-name]{flex:1 1 0;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
${studioPanel} li.studio-pair>[data-part-name]~button{flex:none}
${studioPanel} .studio-choice-reorder{display:inline-flex;gap:var(--action-gap)}
${studioPanel} .lg-choice-emoji-palette[popover]:not(:popover-open){display:none!important}
${studioPanel} .lg-choice-emoji-palette:not([hidden], [popover]),${studioPanel} .lg-choice-emoji-palette:popover-open{z-index:30;background:white}
${studioPanel} [data-insp-widget-slot]:has(>ol)>ol{margin-bottom:0}
${studioPanel} [data-insp-tab] :is([data-look-key],[data-look-preset])>button:not([data-look-retry]){
 box-sizing:border-box;flex:none;align-self:center;height:20px!important;min-height:0!important;margin-block:0!important}
${studioPanel} [data-insp-tab] [data-look-key]>:is([data-part-caption],[data-here-dot]){margin:0;align-self:center}
${studioPanel} [data-insp-widget-slot]:has(>button[data-insp-option="← 4 px"]){display:flex;flex-wrap:wrap;gap:6px 4px}
${studioPanel} [data-insp-tab] :is(button.btn-primary:not([aria-pressed],[data-studio-jump]),[data-insp-widget-slot]:has(>button[data-insp-option="← 4 px"])>button[data-insp-option]){
 background:white!important;color:#1B3A5C!important;border:1px solid #E4E8EF!important;border-radius:7px!important;padding:5px 12px!important}
${studioPanel} [data-insp-tab] [data-insp-control] [data-insp-form=joined] label:has(input:checked){color:white!important}
${studioPanel} :is(td,fieldset,[data-insp-widget-slot],details,.form-group)>.lg-insp-control+.lg-insp-control,
${studioPanel} :is([data-l2=units-settings],[data-l2=sets-rows],.lg-insp-control)>fieldset+fieldset,
${studioPanel} [data-l2=units-settings]>.lg-insp-control:not([hidden]){margin-top:var(--setting-gap)}
${studioPanel} input[data-l9-compare-at]{flex:0 0 90px!important;width:90px!important;min-width:0}
${studioPanel} label:has(>[data-l9-compare-at]){display:flex;align-items:center;justify-content:space-between;gap:4px;margin:6px 0 0}
${studioPanel} .lg-insp-buttons>a[href]:not([data-studio-jump]){background:white!important;color:#2A5D93!important;border-color:#E1E6EE;display:block;width:fit-content}
${studioPanel} [data-insp-tab] .lg-insp-control:has([data-insp-list],.lg-choice-list)+[data-studio-jump],
${studioPanel} :is([data-insp-list],.lg-choice-list,ol,ul,table)+button+[data-studio-jump]{display:block;margin-top:var(--setting-gap)}
${studioPanel} [data-binary-card]:disabled,${studioPanel} [data-address-fieldset-block]>.studio-panel-eyebrow,
${studioPanel} :is([data-insp-control$="/earliest-date"],[data-insp-control$="/latest-date"]) [data-vprop]>.form-label{display:none!important}
${studioPanel} .studio-addr-cell-label{font:600 10.5px/1.45 var(--insp-font)!important;text-transform:none!important;letter-spacing:normal!important;color:#6B7486}
${studioPanel} [data-binary-answer][hidden]{display:none!important}
${studioPanel} [data-binary-answer]+[data-binary-answer]{margin-top:9px}
${studioPanel} [data-binary-answer]>legend.form-label{margin-top:0}
${studioPanel} [data-binary-answer] [hidden]{display:none!important}
${studioPanel} .lg-choice-row>[data-choice-cell=emoji]{z-index:2}
${studioPanel} [data-l2=sets-rows] fieldset>legend.form-label{font:700 9.5px/1.45 var(--insp-font);letter-spacing:.07em;text-transform:uppercase;color:#8A93A3}
${studioPanel} [data-l2=sets-rows] legend+label.form-label{margin-top:0}
${studioPanel} [data-l2=sets-rows] label>input{display:block;margin-top:var(--label-gap)}
${studioPanel} .lg-choice-row [data-answer-more]>summary{line-height:28px!important}
${studioPanel} textarea{field-sizing:content;height:auto;min-height:40px;max-height:none;overflow:hidden;resize:none}
${studioPanel} [data-insp-list] li:has(>.studio-pair+.studio-pair){display:grid;grid-template-columns:minmax(0,1fr);gap:var(--control-gap);padding:0}
${studioPanel} [data-insp-list] li>.studio-pair+.studio-pair{margin-top:0!important}
${studioPanel} [data-insp-list] li>.studio-pair:has(>input:only-of-type[data-insp-values]){display:grid;grid-template-columns:max-content max-content minmax(0,1fr)}
${studioPanel} [data-insp-list] li>.studio-pair>input:only-of-type[data-insp-values]{grid-column:1/-1;width:100%}
${studioPanel} [data-insp-list] li>.studio-pair{display:flex;flex-wrap:wrap;gap:var(--control-gap) var(--action-gap)}
${studioPanel} [data-insp-list] li>.studio-pair>button{margin:0!important}
${studioPanel} [data-insp-list] li>.studio-pair:has(>input:only-of-type[data-insp-values])>:is([data-l1-value-button],[data-l1-format-button]){grid-row:2}
${studioPanel} [data-insp-list] li>.studio-pair>[data-l1-preview-for]{grid-column:1/-1;order:1;margin:0}
${studioPanel} [data-insp-list] li>.studio-pair>input[type=text]:only-of-type{flex:1 0 100%}
${studioPanel} [data-insp-tab] input[type=number]:has(+span:not([hidden])){width:55px!important;flex:0 0 55px}
${studioPanel} [data-insp-form=joined]>label:has(>input[type=radio]){text-align:center}
${studioPanel} [data-insp-form=joined]>label:has(>input[type=radio]:checked) :is(span,b){color:white!important;font:inherit!important}
${studioPanel} [data-fold-items] table>caption,${studioPanel} [data-address-fieldset-block] :is([data-address-preset-plain],[data-address-add]){display:none!important}
${studioPartRoot} [data-insp-entry=part-contact] .studio-rules-always-row{background-color:#F7F9FC!important}

[data-builder-studio] .studio-cell-inspector.studio-cell-inspector:not([data-no-entry]){padding-block:10px}
${studioPanel} [data-insp-lock]:not([hidden]){display:block;margin-top:4px!important}
${studioPartRoot} [data-insp-entry=part-checkout] [data-insp-lock]>span+button{margin-left:6px!important}
${studioPanel} [data-insp-tab] input[type=number]{width:55px!important;min-width:0!important;min-height:0!important;max-width:100%;padding:2px 4px!important;border-radius:5px!important;font-weight:700!important}
${studioPanel} :is([data-l1-box-chips],[data-l1-box-chips] *,[data-l1-chip]){font-size:11.5px!important}
${studioPanel} :is(label,[data-section-reference])>[data-l1-box-chips]{padding:6px 8px;font:400 11.5px/1.45 var(--insp-font);color:#1A1F36;overflow-wrap:anywhere}
${studioPanel} [data-l1-box-chips]>span{background:#EFEAFF!important;color:#5B3FD6!important}
${studioPanel} [aria-label="Inserted variables"]:has(~[data-l1-box-chips]){display:none}
${studioPanel} :is([data-studio-colour],[data-look-control=colour],[data-insp-own]){align-items:center}
${studioPanel} :is([data-studio-colour],[data-look-control=colour],[data-insp-own])>*{margin-block:0!important}
${studioPanel} select{text-overflow:ellipsis}
${studioPanel} [data-answer-id-missing]{margin:4px 0 0;font:600 11.5px/1.45 var(--insp-font);color:#8A5A00}
${studioPanel} [data-answer-more]>:not(summary,[hidden]){margin-top:var(--setting-gap)}
${studioPanel} [data-plan-key] td>.form-label{margin:0}
${studioPanel} :is([data-grid-question-row],.lg-choice-row):last-child{margin-bottom:0}
${studioPanel} [data-answer-more]>button+label.form-label:has(>input[type=checkbox]){margin-top:var(--item-gap)!important}
${studioPanel} .lg-insp-buttons:has(>[data-m02-use]),${studioPanel} .lg-insp-buttons:has(>button[data-insp-action]+button[data-insp-action]):not([data-insp-form]){display:flex;flex-wrap:wrap;gap:6px 4px}
${studioPanel} [data-insp-control$="/look-for-the-whole-funnel"] :is(div,span):has(>button+button){display:flex;flex-wrap:wrap;gap:4px!important}
${studioPanel} [data-insp-control$="/look-for-the-whole-funnel"] button{margin:0!important}
${studioPanel} [data-insp-tab] .lg-choice-row [data-answer-more]>label.lg-check:has(>input[type=checkbox]){margin-top:var(--item-gap)!important}
${studioPanel} [data-plan-key] td:nth-child(n+4){margin-top:5px}
${studioPanel} [data-m08-plan-links]:not(:empty){margin-top:4px}
${studioPanel} [data-insp-tab] [data-insp-widget-slot]>ul+a[data-r6p09-event-plan]{display:block;width:fit-content;margin-top:6px!important}
${studioPanel} [data-insp-tab] :is([data-choice-range-fill],:is(select,[data-choice-bar])+[role=status]:empty+button){display:block;margin-top:6px!important}
${studioPanel} [data-insp-tab] [data-insp-widget-slot]:has(>[data-p06-outline]){display:flex;flex-direction:column;align-items:flex-start;gap:6px}
${studioPanel} [data-insp-widget-slot]>[data-p06-outline]{margin:0!important}
${studioPanel} [data-insp-tab] .lg-insp-control:has(>.form-label~[data-choice-bar]){row-gap:var(--label-gap)}
${studioPanel} [data-insp-tab] .lg-insp-control>.form-label+select+[data-choice-bar]{margin-top:0!important}
${studioPanel} [data-look-key]>button:not([data-look-desktop],[data-look-reset],[data-look-retry],[hidden]){order:-2;height:20px;padding:0 4px}
${studioPanel} [data-l2=units-settings]>.lg-insp-control+.lg-insp-control{margin-top:var(--item-gap)}
${studioPanel} [data-grid-questions-list]+[hidden]+.studio-add-ghost-row{margin-block:6px 0}
${studioPanel} img[data-preview-missing]{content:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%236B7486'%3E%3Crect x='5' y='6' width='14' height='12' rx='2'/%3E%3Cpath d='m5 16 4-4 3 3 3-4 4 5M4 4l16 16'/%3E%3C/svg%3E")}

`;

/** Runs inside the Studio island (studio/workspace.ts): its functions, state and inspectorApi are in reach. ES5. */
export const sectionViewScript = String.raw`
(function () {
  var shell = document.querySelector('[data-builder-studio]');
  if (!shell) return;
  function one(selector) { return shell.querySelector(selector); }
  function all(selector, fn) { Array.prototype.forEach.call(shell.querySelectorAll(selector), fn); }
  var panel = one('[data-insp-entry="section-settings"]');
  if (!panel) return;
  var studio = inspectorApi.studio;
  var root = one('[data-insp-root]');
  var notice = one('[data-insp-live-notice]');
  var timeline = one('[data-screen-timeline]');
  var timingTab = panel.querySelector('[data-insp-tab="Timing"]');
  var bar = one('[data-timing-bar]');
  var save = document.getElementById('lg-section-save');

  // Capture before a blur, a preview refresh or the modal can reset selection.
  function rememberCaret(button, field) {
    if (!field || typeof field.selectionStart !== 'number') return;
    button.studioSelection = { value:field.value, start:field.selectionStart, end:field.selectionEnd };
  }
  document.addEventListener('pointerdown', function (event) {
    var button = event.target.closest('[data-dyn-var-target]');
    if (!button || !root.contains(button)) return;
    var field = document.getElementById(button.dataset.dynVarTarget);
    if (field === document.activeElement || !button.studioSelection) rememberCaret(button, field);
  }, true);
  root.addEventListener('mousedown', function (event) {
    var button = event.target.closest('[data-dyn-var-target]');
    if (button && button.dataset.dynVarTarget === document.activeElement.id) event.preventDefault();
  }, true);
  root.addEventListener('keydown', function (event) {
    if (event.key !== 'Tab' || !event.target.id) return;
    root.querySelectorAll('[data-dyn-var-target]').forEach(function (button) {
      if (button.dataset.dynVarTarget === event.target.id) rememberCaret(button, event.target);
    });
  }, true);

  // --- the Show when tab as the prototype draws it: one box per rule; "Required when" opens its fields from its box
  all('[data-rules-add-condition],[data-rules-add-row],[data-reqcond-add-row],[data-continuecond-add-row]', function (button) { button.textContent = '+ Condition'; });
  var required = one('[data-reqcond-wrap]'), requiredBox = one('[data-reqcond-sentence]');
  function openRequired(open) {
    required[open ? 'removeAttribute' : 'setAttribute']('data-reqcond-closed', '');
    requiredBox.setAttribute('aria-expanded', String(open));
  }
  root.addEventListener('click', function (event) {
    var add = event.target.closest('[data-insp-rule-summary]') && one('[data-rules-add-condition]');
    if (add && !add.hidden) add.click();
  });
  if (required && requiredBox) {
    var legend = required.querySelector('legend');
    if (legend) legend.textContent = 'Required when';
    requiredBox.setAttribute('role', 'button');
    requiredBox.tabIndex = 0;
    openRequired(false);
    requiredBox.addEventListener('click', function () { openRequired(required.hasAttribute('data-reqcond-closed')); });
    requiredBox.addEventListener('keydown', function (event) {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      openRequired(required.hasAttribute('data-reqcond-closed'));
    });
    studio.on('select', function () { var node = selectedNode(); openRequired(!!node && node.type === 'QuestionGrid'); });
  }

  // --- opening the Section view, on a tab and at a part's row
  function openSection(tab, partId) {
    var colours = tab === 'Colours';
    if (colours) tab = 'Content';
    var record = sectionProvider.read();
    var row = one('[data-outline-current-section]');
    if (panel.hidden && row) row.click();
    if (panel.hidden && record) inspectorApi.populate('section-settings', record, { owner: 'section' });
    var button = panel.querySelector('[data-insp-tab-btn="' + tab + '"]');
    if (panel.hidden || !button) return false;
    button.click();
    if (colours) panel.querySelector('[data-insp-group="section-settings/content/colours"]').open = true;
    timingPart = tab === 'Timing' && partId;
    var ref = timingPart && findRef(timingPart);
    if (ref && inspectorApi.showRefusedTiming) inspectorApi.showRefusedTiming(ref.node);
    if (tab === 'Timing') {
      // Entering a part's Timing returns to the compact panel. Reordering
      // in Parts only refreshes the lists and leaves the fold alone.
      var order = timingTab.querySelector('[data-insp-group="section-settings/timing/parts"]');
      if (order && ref) order.open = false;
      drawTimeline(ref && ref.node);
    }
    if (ref) {
      var line = timeline && timeline.querySelector('[aria-current="true"]') || timeline;
      if (line && line.scrollIntoView) line.scrollIntoView({ block: 'nearest' });
    }
    return true;
  }
  // Save sends the value a part's panel still holds, whatever the Section's own field says: that panel is the place to correct it.
  function focusField(field) {
    for (var el = field.parentElement; el && el !== root; el = el.parentElement) {
      if (el.tagName === 'DETAILS') el.open = true;
    }
    field.focus();
  }
  function revealWaiting(key, landed) {
    var waiting = inspectorApi.changes().filter(function (change) { return change.path === key; })[0];
    var field = waiting && one('[data-insp-control="' + waiting.control + '"] [data-insp-input]');
    var home = field && field.closest('[data-insp-entry]');
    if (!home) return false;
    var entry = home.getAttribute('data-insp-entry'), opening;
    if (home.hidden) {
      var part = /^part-(sub)?headline$/.test(entry) && findBoundNode(key === 'subheadline_text' ? 'section_subheadline' : 'section_headline');
      if (part) studio.select(part.question_id);
      else if (entry === 'fn-outline') inspectorApi.openView(entry, studio.selected() || {}, { owner: 'part' });
      else if (entry === 'part-popup') inspectorApi.openView(entry, sectionProvider.read(), { owner: 'section' });
      else if (entry === 'part-exit-offer') opening = inspectorApi.openPopupRule(null);
      else return false;
    }
    Promise.resolve(opening).then(function () {
      var tab = field.closest('[data-insp-tab]');
      if (tab && tab.hidden) home.querySelector('[data-insp-tab-btn="' + tab.getAttribute('data-insp-tab') + '"]').click();
      focusField(field);
      if (landed) landed(field);
    });
    return true;
  }
  // A field that a message, a link or a failed save points at must be in sight. "landed" gets the box that has the cursor.
  function revealField(input, landed) {
    if (!input || !panel.contains(input)) return false;
    var funnel = one('[data-funnel-panel]');
    if (funnel && !funnel.hidden) funnel.querySelector('[data-panel-close]').click();
    if (revealWaiting(input.name, landed)) return true;
    var tab = input.closest('[data-insp-tab]');
    openSection(tab ? tab.getAttribute('data-insp-tab') : 'Content');
    focusField(input);
    if (landed) landed(input);
    return true;
  }
  window.__studio = window.__studio || {};
  window.__studio.openSection = openSection;
  window.__studio.revealField = revealField;

  // On a phone the panel sits below the canvas. Keep its lower edge in
  // sight when the list, the selected row or a refusal makes it taller.
  if (typeof ResizeObserver !== 'undefined') {
    var lastHeight = 0;
    new ResizeObserver(function () {
      var height = timingTab.offsetHeight;
      if (lastHeight && height > lastHeight && !shell.hasAttribute('data-timing-view') &&
          window.matchMedia?.('(max-width:900px)').matches && timingTab.getBoundingClientRect().top < window.innerHeight) {
        timingTab.scrollIntoView({ block: 'nearest' });
      }
      lastHeight = height;
    }).observe(timingTab);
  }

  // --- the timeline and each part's "Starts … › Timing" line
  var groups = window.__LG_STUDIO_DYN__ && window.__LG_STUDIO_DYN__._groups;
  var timing = groups && groups.motion_timeline;
  if (timeline && !timing) timeline.hidden = true;
  inspectorApi.commitOriginalTiming = function () { afterModelChange(); };
  var timingPart;
  function drawTimeline(node) {
    if (panel.hidden) timingPart = null;
    var ref = timingPart && findRef(timingPart);
    if (ref) node = ref.node;
    var active = document.activeElement;
    var current = timingTab.querySelector('[data-part-start]');
    if (ref && current && current.activePress && current.dataset.partStart === timingPart) return;
    if (ref && active && active.closest('[data-part-start]')?.dataset.partStart === timingPart) return;
    if (!timing || !timeline) return;
    timing.populate(node, timeline);
    var editor = timingTab.querySelector('[data-part-start]');
    if (editor) editor.remove();
    var line = timeline.querySelector('[aria-current="true"]');
    if (!ref || !line || !inspectorApi.partTiming) {
      if (editor) inspectorApi.renderTimingErrors?.();
      return;
    }
    editor = document.createElement('div');
    editor.setAttribute('data-part-start', node.question_id);
    var range = Array.from(timingTab.querySelectorAll('[data-timing-part]')).find(function (r) { return r.dataset.timingPart === node.question_id; })?.querySelector('span:nth-child(2)');
    if (range) {
      if (!range.dataset.original) range.dataset.original = range.textContent;
      range.textContent = startWords(node) + ' · ' + range.dataset.original;
    }
    editor.dataset.follows = String(!!timingTab.querySelector('[data-timing-part="' + CSS.escape(node.question_id) + '"][data-follows]'));
    editor.dataset.caption = editor.textContent = (window.__studio.partName ? window.__studio.partName(node) : 'Part') + ' starts';
    line.appendChild(editor);
    function original(before, draft) {
      inspectorApi.partTiming(draft || node, editor, function () {
        if (before) before();
        afterModelChange();
        drawTimeline(node);
      });
    }
    if (inspectorApi.partLookTiming) inspectorApi.partLookTiming(node, editor, original);
    else original();
  }
  function startWords(node) {
    var motion = node && (inspectorApi.partMotion ? inspectorApi.partMotion(node) : node.props && node.props.dyn && node.props.dyn.motion) || {};
    var wait = typeof motion.delay_s === 'number' && motion.delay_s > 0 ? motion.delay_s + ' s ' : '';
    if (motion.start === 'scroll') return wait ? wait + 'after scroll' : 'on scroll';
    if (motion.start === 'after_prev' || (motion.start === 'show' && timingTab.querySelector('[data-timing-part="' + CSS.escape(node.question_id) + '"][data-follows]'))) return 'After previous ' + wait;
    if (motion.start === 'delay' || wait) return 'At time ' + (wait || '0 s');
    return wait ? wait + 'after the screen' : 'with the screen';
  }
  function isHidden(node) { return !!(node && node.props && node.props.dyn && node.props.dyn.hidden === true); }
  function hiddenNote(el) { return el.closest('[data-insp-tab]').querySelector('[data-part-hidden-note]'); }
  // The page keeps a part's fields packed until its panel first opens, so the switch is bound there, once.
  function bindHidden(box) {
    if (box.studioBound) return;
    box.studioBound = true;
    // It writes the part at once, as one Undo step. The panel must not take the switch for a setting of its own.
    box.addEventListener('input', function (event) { event.stopPropagation(); });
    box.addEventListener('change', function (event) {
      event.stopPropagation();
      var node = selectedNode(), hide = box.checked;
      if (!node || isHidden(node) === hide) return;
      if (hide && inspectorApi.onlyWayOn(node)) {
        box.checked = false;
        hiddenNote(box).hidden = false;
        return;
      }
      if (inspectorApi.collect(node).changed) inspectorApi.select(node); // edits still in the panel go into the part first (swapType)
      if (hide) ensureObj(ensureObj(node, 'props'), 'dyn').hidden = true;
      else {
        delete node.props.dyn.hidden;
        cleanupEmpty(node.props, 'dyn');
        cleanupEmpty(node, 'props');
      }
      afterModelChange();
    });
  }
  function refreshLinks(node) {
    all('[data-part-timing]', function (link) {
      if (link.closest('[data-insp-entry]').hidden) return;
      link.hidden = !node;
      link.textContent = 'Starts ' + startWords(node) + ' › Timing';
    });
  }
  inspectorApi.refreshMotion = function () {
    var ref = timingPart && findRef(timingPart);
    if (timing && timeline && !document.activeElement?.closest('[data-part-start]')) {
      var editor = timingTab.querySelector('[data-part-start]');
      timing.populate(ref ? ref.node : selectedNode(), timeline);
      var line = timeline.querySelector('[aria-current=true]');
      if (editor && !editor.isConnected && line) line.appendChild(editor);
    }
    refreshLinks(selectedNode());
  };
  // A start from an older look can differ between phone and desktop: the row and the line follow the canvas.
  document.addEventListener('click', function (event) {
    if (!event.target.closest?.('[data-canvas-switch],[data-canvas-viewport]')) return;
    drawTimeline(selectedNode());
    refreshLinks(selectedNode());
  });
  // The reveal buttons update the draft on click without firing a change event.
  timingTab.addEventListener('click', function (event) {
    if (event.target.closest('[data-reveal-parts]')) inspectorApi.refreshMotion();
  });
  timingTab.addEventListener('change', function (event) {
    if (event.target.closest('[data-insp-control$="/gap-between-parts"]')) inspectorApi.refreshMotion();
  });
  function refresh() {
    var node = selectedNode();
    drawTimeline(node);
    refreshLinks(node);
    all('[data-part-hidden]', function (row) {
      if (row.closest('[data-insp-entry]').hidden) return;
      row.hidden = !node;
      var box = row.querySelector('input');
      bindHidden(box);
      box.checked = isHidden(node);
      hiddenNote(row).hidden = true;
    });
    // The section's own list says when a shown title is taken off the screen, and puts it back.
    all('[data-bound-toggle]', function (box) {
      var bind = box.getAttribute('data-bound-toggle');
      box.checked = findBoundNode(bind) !== null;
      if (box.checked) delete switchedOff[bind];
    });
  }
  // "Show" off keeps the part, so that on puts back the same part: in its card or group, after the part it stood after.
  function switchOff(bind, node) {
    var ref = findRef(node.question_id), parent = ref.parent && ref.parent.question_id;
    var before = ref.list.slice(0, ref.index).map(function (item) { return item.question_id; });
    // A title already hidden still has a place relative to this one.
    Object.values(switchedOff).forEach(function (other) {
      if (other.parent === parent && other.before.indexOf(node.question_id) < 0) before.push(other.node.question_id);
    });
    switchedOff[bind] = { node: node, parent: parent, before: before };
    // Leave the neighbours' row and phone settings intact until Show or an explicit layout edit.
    removeNode(node.question_id, true);
  }
  function switchOn(kept) {
    delete switchedOff[kept.node.bind];
    var parent = kept.parent && findRef(kept.parent), list = parent ? parent.node.children || (parent.node.children = []) : state.content.components;
    var at = list.length;
    while (at > 0 && kept.before.indexOf(list[at - 1].question_id) === -1) at--;
    var row = nodeRowId(kept.node), previous = nodeRowId(list[at - 1]);
    var adjacent = row && (previous === row || nodeRowId(list[at]) === row);
    var members = row && countRowMembersInList(list, row);
    var hiddenPeer = row && !members && Object.values(switchedOff).some(function (other) {
      return other.parent === kept.parent && nodeRowId(other.node) === row;
    });
    if ((kept.parent && !parent) || (!adjacent && !hiddenPeer) || members >= MAX_ROW_MEMBERS) {
      clearNodeRow(kept.node);
    }
    if (previous && previous !== nodeRowId(kept.node)) at = rowRunBounds(list, at - 1, previous).end + 1;
    list.splice(at, 0, kept.node);
    afterModelChange();
  }
  all('[data-bound-toggle]', function (box) {
    // On click: the input event that follows redraws this list and would put the old state back first.
    box.addEventListener('click', function () {
      var bind = box.getAttribute('data-bound-toggle'), node = findBoundNode(bind);
      if (!box.checked) { if (node) switchOff(bind, node); return; }
      if (!node && switchedOff[bind]) { switchOn(switchedOff[bind]); return; }
      if (node || !insertBoundNodeAtTop(bind) || bind !== 'section_subheadline') return;
      var list = state.content.components, title = findBoundNode('section_headline');
      if (title && list[1] === title) {
        var row = nodeRowId(title), end = row ? rowRunBounds(list, 1, row).end : 1;
        list.splice(end, 0, list.shift());
        afterModelChange();
      }
    });
  });

  // The Must be answered switch is a pending edit until Save, so "Required when" reads the switch, not the stored part.
  if (inspectorApi.on) inspectorApi.on('changes', function () {
    var node = selectedNode(), box = one('[data-insp-entry]:not([hidden]) [data-insp-control$="/must-be-answered"] input');
    if (node && box && typeof renderConditionSentences === 'function') renderConditionSentences(Object.assign({}, node, { required: box.checked }));
  });

  // --- the full Timing view
  function mirrorSave() { one('[data-timing-save]').disabled = save.disabled; }
  function fullTiming(open) {
    if (open === shell.hasAttribute('data-timing-view')) return;
    shell[open ? 'setAttribute' : 'removeAttribute']('data-timing-view', '');
    bar.hidden = !open;
    if (!open) {
      // A played screen covers the canvas; Refresh ends Play, so parts can be picked again.
      var redraw = one('.studio-play-host') && one('[data-preview-refresh]');
      if (redraw) redraw.click();
      return;
    }
    var name = document.getElementById('lg-section-name');
    one('[data-timing-name]').textContent = name && name.value.trim() || 'New section';
    mirrorSave();
    // The view opens at its tabs and Move on, not at the link that was pressed.
    one('.studio-cell-inspector').scrollTop = 0;
    if (bar.scrollIntoView) bar.scrollIntoView();
  }
  if (window.MutationObserver) new window.MutationObserver(mirrorSave).observe(save, { attributes: true, attributeFilter: ['disabled'] });
  shell.addEventListener('click', function (event) {
    var el = event.target;
    if (el.closest('[data-part-timing],[data-button-timing]')) {
      var node = selectedNode();
      if (node) openSection('Timing', node.question_id);
    }
    if (el.closest('[data-timing-open]')) fullTiming(true);
    if (el.closest('[data-timing-close]')) { event.preventDefault(); fullTiming(false); }
    if (el.closest('[data-timing-play]')) inspectorApi.playScreen(one('[data-timing-status]'));
    if (el.closest('[data-timing-save]')) save.click();
  });
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && !event.defaultPrevented) fullTiming(false);
  });

  // --- which panel is open
  function sectionReferences() {
    var entry = root.querySelector('[data-insp-entry]:not([hidden])');
    if (!entry) return;
    var kind = entry.getAttribute('data-insp-entry');
    var outline = kind === 'fn-outline';
    var node = selectedNode();
    var bound = node && (node.bind === 'section_headline' || node.bind === 'section_subheadline');
    if (!outline && !/^part-(sub)?headline$/.test(kind)) return;
    var selector = outline ? '[data-insp-control*="/section/"]'
      : '[data-insp-control$="/' + kind.slice(5) + '"]';
    var first;
    entry.querySelectorAll(selector).forEach(function (field) {
      var id = field.getAttribute('data-insp-control').split('/').pop();
      if (id.indexOf('used-in') === 0) {
        var label = field.querySelector('.form-label');
        if (label && label.textContent !== 'Used in') label.textContent = 'Used in';
        return;
      }
      if (outline && ['section-name','activity','vertical','title','subtitle'].indexOf(id) < 0) return;
      field.hidden = !outline && !bound ? false : true;
      if (!first) first = field;
    });
    var box = entry.querySelector('[data-section-reference]');
    if (!outline && !bound) { if (box) box.remove(); return; }
    if (!first) return;
    if (!box) {
      box = document.createElement('div');
      box.setAttribute('data-section-reference', '');
      first.before(box);
      var link = document.createElement('button');
      link.type = 'button';
      link.className = 'btn';
      link.textContent = 'Edit Section';
      link.addEventListener('click', function () {
        openSection('Content');
        focusField(one('#lg-section-' + (kind === 'part-subheadline' ? 'subheadline' : 'headline')));
      });
      box.appendChild(link);
    }
    box.querySelectorAll('div').forEach(function (line) { line.remove(); });
    (outline ? ['headline','subheadline','activity','vertical'] : [kind.slice(5)]).forEach(function (name) {
      var field = one('#lg-section-' + name);
      if (!field) return;
      var line = document.createElement('div');
      var label = { headline:'Title', subheadline:'Subtitle', activity:'Activity', vertical:'Vertical' }[name];
      line.textContent = label + ' · ';
      if (!field.paintValueReference || !field.paintValueReference(line)) {
        line.textContent += field.value === 'quote_funnel' ? 'Quote funnel' : field.value || '—';
      }
      box.insertBefore(line, box.lastChild);
    });
  }
  function panelChanged() {
    Promise.resolve().then(sectionReferences);
    var open = !panel.hidden;
    if (!open) fullTiming(false);
    if (notice && root && root.firstChild !== notice) {
      root.insertBefore(notice, root.firstChild);
      if (studio.syncLiveNotice) studio.syncLiveNotice();
    }
    refresh();
  }
  if (inspectorApi.on) inspectorApi.on('populate', panelChanged);
  studio.on('select', refresh);
  studio.on('change', refresh);

  // The Section is what the Studio opens on, as in the prototype; a link to one of its fields goes to that field.
  Promise.resolve().then(function () { return Promise.resolve(); }).then(function () {
    var target = window.location && /^#lg-section-\w+$/.test(window.location.hash || '') && document.getElementById(window.location.hash.slice(1));
    if (target && revealField(target)) return;
    var screens = inspectorApi.screens;
    // A check's Fix link names the Section's tab (dynamic/check/fix-links.ts). Without a part (q) it means the Section, even
    // though the Studio has picked the first question by itself.
    var search = window.location && window.location.search || '', tab = /[?&]tab=(content|timing|show%20when)(&|$)/.exec(search);
    if ((!tab || /[?&]q=/.test(search)) && (studio.selected() || !screens || screens.current() !== 'screen-settings')) return;
    openSection(!tab || tab[1] === 'content' ? 'Content' : tab[1] === 'timing' ? 'Timing' : 'Show when');
  });
}());`;
