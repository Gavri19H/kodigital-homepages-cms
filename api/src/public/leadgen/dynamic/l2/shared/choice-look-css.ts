// The answer-layout option key. Kept out of L2_KEYS (types.ts) so the packs
// that read L2_KEYS build byte-identical.
export const CHOICE_LOOK_KEY = "choice_look";

// The default theme's phone breakpoint (designs/default-funnel/tokens.ts
// breakpoints.mobileMax). A test keeps the two equal.
export const PHONE_MAX = "480px";

// Layout rules for the answer-layout settings. The attributes come from the
// server markup, so these rules also serve a script-free preview.
export function choiceLookCss(): string {
  const group = ":is(.lg-answer-group,.lg-card-grid)";
  const cols = `${group}[data-l2-phone-cols][data-l2-phone-cols]`;
  const sub = "[data-l2-subtitles]>[data-lg-choice]";
  // Any answer part: the label sits right before the marked part, before the
  // field box that holds it, or before a choice's unit switch.
  const hidden = "[data-l2-label=hidden]";
  return `
.lg-label:has(+${hidden},+*>${hidden},+[data-l2-choice-units]+${hidden}),.lg-label:has(+${group}[data-l2-label=hidden]){position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}
@media (max-width:${PHONE_MAX}){
${cols}{grid-template-columns:repeat(var(--lg-l2-phone-cols),minmax(0,1fr))}
${cols}>*{grid-column-start:auto;grid-column-end:auto}
${group}[data-l2-phone-cols="1"]{--lg-l2-phone-cols:1}
${group}[data-l2-phone-cols="2"]{--lg-l2-phone-cols:2}
}
${sub}:has(>.lg-l2-sub){flex-wrap:wrap}
${sub}>.lg-l2-sub{display:block;flex-basis:100%;font-size:.85em;font-weight:400;color:var(--lg-dyn-role-text_muted,var(--lg-role-text_muted,inherit))}
${sub}:is([aria-checked=true],[aria-pressed=true])>.lg-l2-sub{color:inherit}
`;
}
