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
  const list = '[data-component-type][data-l2-look="list_circles"]';
  const row = `${list} > button[data-lg-choice]`;
  const brand = "var(--lg-dyn-role-brand_primary,var(--lg-role-brand_primary,var(--lg-primary,currentColor)))";
  // The ring separates the brand dot from a selected answer with the same fill.
  const card = "var(--lg-dyn-role-card_background,var(--lg-role-card_background,var(--lg-card,transparent)))";
  // Any answer part: the label sits right before the marked part, before the
  // field box that holds it, or before a choice's unit switch.
  const hidden = "[data-l2-label=hidden]";
  return `
.lg-label:has(+${hidden},+*>${hidden},+[data-l2-choice-units]+${hidden}),.lg-label:has(+${group}[data-l2-label=hidden]){position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}
${row}:not([hidden]),${list} > button[data-lg-other-trigger]:not([hidden]){grid-column:1 / -1;display:flex;flex-direction:row;align-items:center;justify-content:flex-start;gap:var(--lg-space-sm,.5rem);min-height:2.75rem;padding:.5rem .75rem;text-align:start}
${row} > :is(.lg-check-hollow,.lg-check-badge,.lg-card-check,.lg-card-logo){position:absolute;visibility:hidden}
${row}::before{content:"";box-sizing:border-box;flex:none;width:1em;height:1em;border:2px solid var(--lg-dyn-role-border,var(--lg-role-border,var(--lg-border,currentColor)));border-radius:50%}
${row}[aria-checked="true"]::before{border-color:${brand};background-color:${brand};box-shadow:inset 0 0 0 2px ${card}}
@media (max-width:${PHONE_MAX}){
${cols}{grid-template-columns:repeat(var(--lg-l2-phone-cols),minmax(0,1fr))}
${cols}>*{grid-column-start:auto;grid-column-end:auto}
${group}[data-l2-phone-cols="1"]{--lg-l2-phone-cols:1}
${group}[data-l2-phone-cols="2"]{--lg-l2-phone-cols:2}
${list}[data-l2-phone-cols="2"] > button[data-lg-choice]{grid-column:auto}
}
${sub}:has(>.lg-l2-sub){flex-wrap:wrap}
${sub}>.lg-l2-sub{display:block;flex-basis:100%;font-size:.85em;font-weight:400;color:var(--lg-dyn-role-text_muted,var(--lg-role-text_muted,inherit))}
${sub}:is([aria-checked=true],[aria-pressed=true])>.lg-l2-sub{color:inherit}
`;
}
