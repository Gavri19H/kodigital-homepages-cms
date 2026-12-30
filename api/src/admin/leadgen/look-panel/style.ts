// How the look panel sits, in the approved prototype's language (studio-prototype.html): one set of rules for its three
// places (part defaults of a funnel, Theme settings, the Style tab of a part). They are part of the inspector's own style
// sheet, so no place carries a copy. The columns follow the panel's own width: one in the Studio's side panel, more on a page.
// What exists and what is stored is decided in shell.ts and panel.ts, never here.
const ROW = ":is([data-look-key], [data-look-preset])";
// A row stands in its tab, or in the group of one state inside it.
const HOME = ":is([data-look-tab-body], [data-look-state-group])";
export const lookPanelStyles = `
[data-insp-root] [data-look-panel] > h3 { margin: 0 0 8px; font: 700 13px var(--insp-font); color: var(--insp-navy); }
[data-insp-root] [data-look-kinds] { display: grid; gap: 5px; }
[data-insp-root] [data-look-kind] { min-width: 0; border: 1px solid var(--insp-line); border-radius: 8px; background: #fff; }
[data-insp-root] [data-look-kind]:has(> [aria-expanded="true"]) { border-color: var(--insp-navy); box-shadow: inset 3px 0 0 var(--insp-navy); }
[data-insp-root] [data-look-strip] { display:flex; flex-wrap:nowrap; overflow-x:auto; gap:4px; min-width:0; }
[data-insp-root] [data-look-strip] > [data-look-kind-toggle][aria-expanded="true"] { background:var(--insp-navy); color:white; }
[data-insp-root] [data-look-strip] > [data-look-kind-toggle] { display: flex; justify-content: space-between; align-items: center; flex:none; white-space:nowrap; box-sizing: border-box; margin: 0; padding: 9px 12px; border: 0; background: none; font: 600 12px var(--insp-font); color: var(--insp-navy); text-align: left; cursor: pointer; }
[data-insp-root] [data-look-kind-toggle]::after { content: "›"; content: "›" / ""; font-size: 15px; line-height: 1; }
[data-insp-root] [data-look-kind-toggle][aria-expanded="true"]::after { transform: rotate(90deg); }
[data-insp-root] [data-look-kind-toggle]:focus-visible { outline: 2px solid var(--insp-navy); outline-offset: -2px; }
[data-insp-root] [data-look-kind-body] { padding: 0 12px; }
[data-insp-root] [data-look-footer] { position: sticky; bottom: 0; z-index: 1; background: #fff; display: flow-root; }
[data-insp-root] [data-look-save][data-look-save] { display: block; width: 100%; box-sizing: border-box; margin: 14px 0 10px; padding: 8px 16px; border: 1px solid var(--insp-navy); border-radius: 7px; background: var(--insp-navy); color: #fff; font: 600 12px var(--insp-font); text-align: center; box-shadow: 0 0 0 8px #fff; }
@media (max-width: 760px) {
  .studio-root:has([data-studio-module="different-here"]:not([hidden])) { overflow-x: clip; }
  [data-builder-studio] .studio-cell-inspector:has([data-studio-module="different-here"]:not([hidden])) { overflow: clip visible; }
}
.lg-qpanel.active[data-insp-templates-host]:has([data-insp-entry="part-defaults"]:not([hidden]) [data-look-kind]) { overflow: visible; }
[data-insp-root] [data-look-save][data-look-save]:disabled { border-color: var(--insp-line); background: #EEF1F6; color: #6B7486; opacity: 1; }
[data-insp-root] [data-look-status]:not(:empty) { display: block; margin: 0; padding: 4px 0 8px; background: #fff; font: 400 12px var(--insp-font); }
[data-insp-root] [data-look-tab-body]:not([hidden]) { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 140px), 1fr)); align-items: start; gap: 10px 18px; padding-top: 6px; }
[data-insp-root] [data-look-tab-body] > :not(${ROW}) { grid-column: 1 / -1; margin: 0; }
[data-insp-root] [data-look-tab-body] > .lg-look-head { margin-top: 6px; padding-top: 8px; border-top: 1px solid var(--insp-line); font: 700 11px var(--insp-font); color: var(--insp-navy); }
[data-insp-root] [data-look-tab-body] > .lg-look-head:first-child { margin-top: 0; padding-top: 0; border-top: 0; }
[data-insp-root] ${HOME} > ${ROW} { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; min-width: 0; margin: 0; }
[data-insp-root] ${HOME} > ${ROW} > span:not([data-look-input], [data-here-dot]) { flex: 1 0 calc(100% - 20px); font: 600 11px var(--insp-font); color: #6B7486; }
[data-insp-root] [data-look-tab-body] > [data-look-preset] { grid-column: 1 / -1; }
[data-insp-root] [data-look-input] { flex: 0 1 auto; min-width: 0; max-width: calc(100% - 34px); }
[data-insp-root] [data-look-input] [data-look-control="colour"] { display: flex; gap: 4px; }
[data-insp-root] [data-look-input] [data-look-control="colour"] > * { flex: 1 1 0; width: 0; min-width: 0; }
[data-insp-root] [data-look-input]:has([data-look-control="colour"]) { flex: 0 1 300px; }
[data-insp-root] [data-look-tab-body] > ${ROW}:has([data-look-control="colour"], [data-look-control="switch"], [data-look-control="object"]) { grid-column: 1 / -1; }
[data-insp-root] [data-look-input] [data-look-control="number"][data-look-control] > input[type="number"] + span:not([hidden]) { margin-left: 4px; }
[data-insp-root] [data-look-input] :is(input, select) { max-width: 100%; margin: 0; box-sizing: border-box; }
[data-insp-root] [data-look-control=colour] > [data-insp-swatch] { align-self:center; flex:none; width:16px }
[data-insp-root] [data-look-control=colour]:has(> [data-insp-swatch]) { flex-wrap:wrap }
[data-insp-root] [data-look-input] [data-look-control=colour] > [data-insp-swatch] + select { flex:1 1 150px }
[data-insp-root] [data-look-input] [data-look-control=colour] > [data-insp-swatch] ~ input { flex:1 1 78px }
[data-insp-root] [data-look-state-group] > ${ROW}:has([data-look-control=colour]) { grid-column:1/-1 }
[data-insp-root] [data-look-states] { display:flex; flex-wrap:nowrap }
[data-insp-root] [data-look-states] button { flex:1 1 auto; min-width:0; padding:5px 2px; font:600 10.5px var(--insp-font); white-space:nowrap }
[data-insp-root] [data-look-state-list] { display:flex; flex-wrap:wrap; align-items:center; gap:4px 6px; min-width:0; margin:0 }
[data-insp-root] [data-look-state-list] > span:not([data-look-input]) { flex:1 0 100%; font:600 11px var(--insp-font); color:#6B7486 }
[data-insp-root] [data-look-state-group]:not([hidden]) { display:contents }
[data-insp-root] [data-look-state-group] > span { grid-column:1/-1; font:400 10.5px var(--insp-font); color:#8A93A3 }
[data-insp-root] [data-look-padding] { display:grid; grid-template-areas:". top ." "left centre right" ". bottom ."; grid-template-columns:repeat(3,minmax(0,1fr)); padding:6px; background:#F7F9FC; border:1px solid var(--insp-line); border-radius:7px; text-align:center; align-items:center; font-size:11px }
[data-insp-root] [data-look-padding] > [data-look-key] { display:grid; justify-items:center; align-items:center; grid-template-columns:1fr 1fr; grid-template-rows:auto 42px 28px; min-width:0 }
[data-insp-root] [data-look-padding] > :is([data-look-key$=left], [data-look-key$=right]) { align-self:end }
[data-insp-root] [data-look-padding] [data-look-key] > span { grid-column:1/-1; max-width:100%; min-width:0 }
[data-insp-root] [data-look-padding] [data-look-control=number] { display:flex; align-items:center }
[data-insp-root] [data-look-padding] input[type=number] { min-width:0!important; width:55px }
[data-insp-root] [data-look-note] { display: block; margin-top: 3px; font: 400 11px/1.4 var(--insp-font); color: #6B7486; }
[data-insp-root] [data-look-tab-body] > [data-look-key="size.width"] > [data-look-input]:has(> [data-look-note]) { max-width:100% }
[data-insp-root] [data-look-key="size.width"] [data-look-note] { font-size:10.5px; color:#8A93A3 }
[data-insp-root] ${ROW} [data-look-desktop] { flex: none; width: 28px; height: 28px; margin: 0; padding: 0; border: 1px solid transparent; border-radius: 6px; background: none; font-size: 13px; line-height: 1; opacity: .6; }
[data-insp-root] ${ROW} [data-look-desktop]:is(:hover, :focus-visible) { border-color: var(--insp-line); opacity: 1; }
[data-insp-root] ${ROW} [data-look-desktop][aria-pressed="true"] { border-color: var(--insp-navy); background: #EAF0F6; opacity: 1; }
[data-insp-root] ${ROW} > [data-look-reset]:not([hidden]) { flex: none; margin: 0; padding: 4px 2px; border: 0; background: none; font: 600 11px var(--insp-font); color: var(--insp-navy); text-decoration: underline; }
[data-insp-root] [data-look-kind] [data-look-kind-body] :is(select, input:not([type=checkbox], [type=radio], [type=color], [type=range])) { padding-block: 6px !important; padding-left: 8px !important; border-radius: 7px !important; font-size: 11.5px !important; }
[data-insp-root] [data-look-kind] [data-look-kind-body] input:not([type=checkbox], [type=radio], [type=color], [type=range]) { padding-right: 8px !important; }
[data-insp-root] [data-look-kind] [data-look-control] > input + span { color: #6B7486 !important; }
`;
