// The look of the opened pages (a form, no list and no funnel): New product offer, an auction's product split and
// its Offer rules. Same values as the saved product offer in builder-design.ts. leadgenPageShell adds it last, and only
// for form: true. The doubled attribute outranks the shared rules of builderStyles.
export const formStyles = `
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
`;
